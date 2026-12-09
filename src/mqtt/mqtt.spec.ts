import * as http from 'http';
import WebSocket from 'ws';
import { deviceExpiry, issueSession, mayPublish, newDeviceSecret, parseDeviceToken, readSession, secretMatches, subscribeTarget } from './mqtt-auth';
import { createBroker } from './mqtt-broker';

// ---------- MQTT 3.1.1 von Hand (nur was der Test braucht) ----------
const str = (s: string) => { const b = Buffer.from(s, 'utf8'); return Buffer.concat([Buffer.from([b.length >> 8, b.length & 255]), b]); };
const len = (n: number) => { const out: number[] = []; do { let d = n % 128; n = Math.floor(n / 128); if (n) d |= 128; out.push(d); } while (n); return Buffer.from(out); };
const pkt = (type: number, body: Buffer) => Buffer.concat([Buffer.from([type]), len(body.length), body]);
const connect = (password: string) => pkt(0x10, Buffer.concat([str('MQTT'), Buffer.from([4, 0xc2, 0, 60]), str(`t${Math.random().toString(36).slice(2, 10)}`), str('lm'), str(password)]));
const subscribe = (topic: string) => pkt(0x82, Buffer.concat([Buffer.from([0, 1]), str(topic), Buffer.from([0])]));
const publish = (topic: string, payload: string) => pkt(0x30, Buffer.concat([str(topic), Buffer.from(payload)]));

interface Conn { ws: WebSocket; packets: Buffer[]; next(type: number, ms?: number): Promise<Buffer | null>; closed: Promise<void> }
function open(port: number): Promise<Conn> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/mqtt`, 'mqtt');
    const packets: Buffer[] = [];
    let waiters: Array<() => void> = [];
    // Ein Paket kann über mehrere WebSocket-Nachrichten verteilt ankommen: sammeln und zerlegen.
    let buf = Buffer.alloc(0);
    ws.on('message', (d: Buffer) => {
      buf = Buffer.concat([buf, Buffer.from(d)]);
      for (;;) {
        let i = 1, n = 0, mul = 1;
        for (;;) { if (i >= buf.length) return; const b = buf[i++]; n += (b & 127) * mul; mul *= 128; if (!(b & 128)) break; }
        if (buf.length < i + n) return;
        packets.push(buf.subarray(0, i + n));
        buf = buf.subarray(i + n);
        waiters.forEach((w) => w());
      }
    });
    const closed = new Promise<void>((r) => ws.on('close', () => { r(); waiters.forEach((w) => w()); }));
    const next = (type: number, ms = 1000) => new Promise<Buffer | null>((res) => {
      const look = () => { const i = packets.findIndex((p) => (p[0] & 0xf0) === type); if (i >= 0) { const p = packets.splice(i, 1)[0]; res(p); return true; } return false; };
      if (look()) return;
      const t = setTimeout(() => { waiters = waiters.filter((w) => w !== check); res(null); }, ms);
      const check = () => { if (look()) { clearTimeout(t); waiters = waiters.filter((w) => w !== check); } };
      waiters.push(check);
    });
    ws.on('open', () => resolve({ ws, packets, next, closed }));
    ws.on('error', reject);
  });
}
const topicOf = (p: Buffer) => { let i = 1; while (p[i] & 128) i++; i++; const n = (p[i] << 8) | p[i + 1]; return { topic: p.subarray(i + 2, i + 2 + n).toString(), payload: p.subarray(i + 2 + n).toString() }; };

describe('MQTT: Token und Rechte', () => {
  it('Sitzungstoken: gültig, abgelaufen, verfälscht', () => {
    const { token } = issueSession({ kind: 's', id: 'st1', classId: 'k1' }, 1000);
    expect(readSession(token, 2000)).toEqual({ kind: 's', id: 'st1', classId: 'k1' });
    expect(readSession(token, 1000 + 13 * 3600 * 1000)).toBeNull();
    expect(readSession(token.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A')), 2000)).toBeNull();
    expect(readSession('d1.x.y')).toBeNull();
  });
  it('Gerätetoken: nur der Hash wird gespeichert', () => {
    const { token, hash } = newDeviceSecret('0b8c2f4e-1111-2222-3333-444455556666');
    const p = parseDeviceToken(token)!;
    expect(p.id).toBe('0b8c2f4e-1111-2222-3333-444455556666');
    expect(secretMatches(p.secret, hash)).toBe(true);
    expect(secretMatches(`${p.secret}x`, hash)).toBe(false);
    expect(hash).not.toContain(p.secret);
  });
  it('Ablauf am Schuljahresende, mindestens 30 Tage', () => {
    expect(deviceExpiry(new Date(2026, 11, 9)).getFullYear()).toBe(2027);
    expect(deviceExpiry(new Date(2027, 6, 20)).getFullYear()).toBe(2028);
    expect(deviceExpiry(new Date(2027, 2, 1)).getMonth()).toBe(6);
  });
  it('Veröffentlichen nur im eigenen Bereich', () => {
    const me = { kind: 's' as const, id: 'st1' };
    expect(mayPublish(me, 'lm/s/st1/Q0.0')).toBe(true);
    expect(mayPublish(me, 'lm/s/st1/')).toBe(false);
    expect(mayPublish(me, 'lm/s/st2/Q0.0')).toBe(false);
    expect(mayPublish(me, 'lm/s/st1x/Q0.0')).toBe(false);
    expect(mayPublish(me, 'lm/s/st1/#')).toBe(false);
  });
  it('Abonnieren: eigener Bereich; Lehrkraft auch Schülerbereiche (Prüfung beim Aufrufer)', () => {
    expect(subscribeTarget({ kind: 's', id: 'st1' }, 'lm/s/st1/#')).toEqual({ ok: true });
    expect(subscribeTarget({ kind: 's', id: 'st1' }, 'lm/s/st2/#')).toBeNull();
    expect(subscribeTarget({ kind: 's', id: 'st1' }, '#')).toBeNull();
    expect(subscribeTarget({ kind: 's', id: 'st1' }, 'lm/+/st1/#')).toBeNull();
    expect(subscribeTarget({ kind: 'u', id: 't1' }, 'lm/s/st1/#')).toEqual({ student: 'st1' });
    expect(subscribeTarget({ kind: 'u', id: 't1' }, 'lm/s/+/#')).toBeNull();
  });
});

describe('MQTT: Broker über WebSocket', () => {
  let server: http.Server;
  let broker: ReturnType<typeof createBroker>;
  let port = 0;
  const conns: Conn[] = [];
  const tokens: Record<string, any> = { A: { kind: 's', id: 'A' }, B: { kind: 's', id: 'B' }, T: { kind: 'u', id: 'T' } };

  beforeAll(async () => {
    broker = createBroker({
      authenticate: async (pw) => tokens[pw] || null,
      teacherSeesStudent: async (t, s) => t === 'T' && s === 'A',
    });
    server = http.createServer();
    broker.attach(server);
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    port = (server.address() as any).port;
  });
  afterAll(async () => {
    conns.forEach((c) => c.ws.terminate());
    await broker.close();
    await new Promise((r) => server.close(r));
  });
  const login = async (pw: string) => {
    const c = await open(port);
    conns.push(c);
    c.ws.send(connect(pw));
    const ack = await c.next(0x20);
    return { c, code: ack ? ack[3] : -1 };
  };

  it('falsches Passwort: abgelehnt (Code 4)', async () => {
    const { code } = await login('falsch');
    expect(code).toBe(4);
  });

  it('eigener Bereich geht hin und her, fremder nicht; Lehrkraft sieht ihren Schüler', async () => {
    const a = (await login('A')).c;
    const b = (await login('B')).c;
    const t = (await login('T')).c;
    a.ws.send(subscribe('lm/s/A/#'));
    expect((await a.next(0x90))![4]).toBe(0);
    b.ws.send(subscribe('lm/s/A/#'));
    expect((await b.next(0x90))![4]).toBe(0x80); // abgelehnt
    t.ws.send(subscribe('lm/s/A/#'));
    expect((await t.next(0x90))![4]).toBe(0);
    t.ws.send(subscribe('lm/s/B/#'));
    expect((await t.next(0x90))![4]).toBe(0x80);

    a.ws.send(publish('lm/s/A/Q0.0', '1'));
    expect(topicOf((await a.next(0x30))!)).toEqual({ topic: 'lm/s/A/Q0.0', payload: '1' });
    expect(topicOf((await t.next(0x30))!)).toEqual({ topic: 'lm/s/A/Q0.0', payload: '1' });
    expect(await b.next(0x30, 200)).toBeNull();
  });

  it('Veröffentlichen in fremdem Bereich trennt die Verbindung', async () => {
    const b = (await login('B')).c;
    b.ws.send(publish('lm/s/A/Q0.0', '1'));
    await Promise.race([b.closed, new Promise((r) => setTimeout(r, 1500))]);
    expect(b.ws.readyState).not.toBe(WebSocket.OPEN);
  });
});
