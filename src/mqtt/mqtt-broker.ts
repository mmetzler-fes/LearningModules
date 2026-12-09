import type { IncomingMessage, Server } from 'http';
import type { Duplex } from 'stream';
import { WebSocketServer, createWebSocketStream } from 'ws';
import { MAX_PAYLOAD, MqttIdentity, mayPublish, subscribeTarget } from './mqtt-auth';

// aedes 0.51 ist CommonJS (ab 1.x nur noch ESM).
// eslint-disable-next-line @typescript-eslint/no-require-imports
const createAedes = require('aedes');

export interface BrokerHooks {
  /** Passwort (Sitzungs- oder Gerätetoken) → Identität, sonst null. */
  authenticate(password: string): Promise<MqttIdentity | null>;
  /** Darf die Lehrkraft `teacherId` in den Bereich des Schülers schauen? */
  teacherSeesStudent(teacherId: string, studentId: string): Promise<boolean>;
}

export const MQTT_PATH = '/mqtt';
const MAX_CONNECTIONS_PER_OWNER = 20;
const MAX_MESSAGES_PER_SECOND = 100;

/**
 * MQTT-Broker im LM-Server: Aedes hinter WebSocket auf `/mqtt` (über den https-Proxy, auch am iPad).
 * Nur QoS 0, keine gehaltenen Nachrichten, kleine Nachrichten – für Signale wie `…/Q0.0 = 1`.
 */
export function createBroker(hooks: BrokerHooks) {
  const aedes = createAedes({ maxClientsIdLength: 64, heartbeatInterval: 60000 });
  const perOwner = new Map<string, number>();
  const who = (client: any): MqttIdentity | null => client?.lm || null;
  const ownerKey = (w: MqttIdentity) => `${w.kind}:${w.id}`;

  aedes.authenticate = (client: any, _username: string, password: Buffer | undefined, done: (err: any, ok: boolean) => void) => {
    const fail = () => {
      const err: any = new Error('Anmeldung abgelehnt');
      err.returnCode = 4; // falscher Benutzername oder falsches Passwort
      done(err, false);
    };
    if (!password) return fail();
    hooks.authenticate(password.toString('utf8')).then((w) => {
      if (!w) return fail();
      const key = ownerKey(w);
      if ((perOwner.get(key) || 0) >= MAX_CONNECTIONS_PER_OWNER) {
        const err: any = new Error('Zu viele Verbindungen');
        err.returnCode = 3; // Dienst nicht verfügbar
        return done(err, false);
      }
      client.lm = w;
      client.lmRate = { second: 0, count: 0 };
      client.lmSees = new Map<string, boolean>();
      perOwner.set(key, (perOwner.get(key) || 0) + 1);
      done(null, true);
    }, () => fail());
  };

  aedes.on('clientDisconnect', (client: any) => {
    const w = who(client);
    if (!w || client.lmCounted === false) return;
    client.lmCounted = false;
    const key = ownerKey(w);
    const n = (perOwner.get(key) || 1) - 1;
    if (n > 0) perOwner.set(key, n); else perOwner.delete(key);
  });

  aedes.authorizePublish = (client: any, packet: any, done: (err?: Error | null) => void) => {
    const w = who(client);
    if (!w) return done(new Error('nicht angemeldet'));
    if (!mayPublish(w, packet.topic)) return done(new Error('Thema außerhalb des eigenen Bereichs'));
    if (packet.payload && packet.payload.length > MAX_PAYLOAD) return done(new Error('Nachricht zu groß'));
    const sec = Math.floor(Date.now() / 1000);
    if (client.lmRate.second !== sec) client.lmRate = { second: sec, count: 0 };
    if (++client.lmRate.count > MAX_MESSAGES_PER_SECOND) return done(new Error('Zu viele Nachrichten'));
    packet.retain = false; // nichts dauerhaft im Broker
    packet.qos = 0;
    done(null);
  };

  aedes.authorizeSubscribe = (client: any, sub: any, done: (err: Error | null, sub?: any) => void) => {
    const w = who(client);
    const target = w ? subscribeTarget(w, sub.topic) : null;
    if (!w || !target) return done(null, null); // abgelehnt (SUBACK 0x80), Verbindung bleibt
    const qos0 = { ...sub, qos: 0 };
    if ('ok' in target) return done(null, qos0);
    const cached = client.lmSees.get(target.student);
    if (cached !== undefined) return done(null, cached ? qos0 : null);
    hooks.teacherSeesStudent(w.id, target.student).then((ok) => {
      client.lmSees.set(target.student, ok);
      done(null, ok ? qos0 : null);
    }, () => done(null, null));
  };

  // Nur angemeldete Clients bekommen etwas; $SYS-Nachrichten gehen niemanden etwas an.
  aedes.authorizeForward = (client: any, packet: any) => (who(client) && !String(packet.topic).startsWith('$SYS') ? packet : null);

  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024, handleProtocols: (protocols) => (protocols.has('mqtt') ? 'mqtt' : protocols.has('mqttv3.1') ? 'mqttv3.1' : false) });

  /** An den HTTP-Server hängen: Upgrade auf `/mqtt` geht an den Broker. */
  function attach(server: Server) {
    server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
      const path = String(req.url || '').split('?')[0];
      if (path !== MQTT_PATH) return;
      wss.handleUpgrade(req, socket, head, (ws) => {
        const stream = createWebSocketStream(ws);
        stream.on('error', () => stream.destroy());
        aedes.handle(stream, req);
      });
    });
  }

  /** Zahl der Verbindungen je Benutzer (für die Übersicht). */
  const connections = (kind: string, id: string) => perOwner.get(`${kind}:${id}`) || 0;

  function close(): Promise<void> {
    return new Promise((resolve) => {
      for (const c of wss.clients) c.terminate();
      wss.close();
      aedes.close(() => resolve());
    });
  }

  return { aedes, attach, connections, close };
}
