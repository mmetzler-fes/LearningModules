import * as crypto from 'crypto';

/**
 * Anmeldung am MQTT-Broker (docs/mqtt.md).
 *
 * - Browser: Wer in LM angemeldet ist (Lehrkraft mit JWT, Schüler über das Klassennotizbuch), holt sich
 *   ein kurzlebiges Sitzungstoken `s1.<payload>.<mac>` und gibt es als MQTT-Passwort mit.
 * - Geräte (Node-RED, ESP32): Gerätetoken `d1.<id>.<geheim>` aus der Datenbank (MqttDevice), zurückziehbar.
 *
 * Jeder Benutzer hat einen eigenen Themenbereich: Lehrkraft `lm/u/<userId>/…`, Schüler `lm/s/<studentId>/…`.
 */

const SECRET = `${process.env.JWT_SECRET || 'secretKey'}:mqtt`;
export const SESSION_LIFETIME_MS = 12 * 60 * 60 * 1000;

export type OwnerKind = 'u' | 's';

export interface MqttIdentity {
  kind: OwnerKind;
  /** userId (u) bzw. Schüler-ID (s) */
  id: string;
  /** Schüler: Klasse */
  classId?: string | null;
  /** Gerätezugang: seine ID (für „zuletzt gesehen“) */
  deviceId?: string;
}

export const topicBase = (who: Pick<MqttIdentity, 'kind' | 'id'>) => `lm/${who.kind}/${who.id}`;

const sign = (payload: string) => crypto.createHmac('sha256', SECRET).update(payload).digest('base64url');

export function issueSession(who: MqttIdentity, now = Date.now()): { token: string; expiresAt: number } {
  const e = now + SESSION_LIFETIME_MS;
  const payload = Buffer.from(JSON.stringify({ k: who.kind, i: who.id, ...(who.classId ? { c: who.classId } : {}), e })).toString('base64url');
  return { token: `s1.${payload}.${sign(payload)}`, expiresAt: e };
}

export function readSession(token: unknown, now = Date.now()): MqttIdentity | null {
  const [v, payload, mac] = String(token ?? '').split('.');
  if (v !== 's1' || !payload || !mac) return null;
  const expected = sign(payload);
  if (mac.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(expected))) return null;
  try {
    const d = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!(d.e > now) || (d.k !== 'u' && d.k !== 's') || !d.i) return null;
    return { kind: d.k, id: String(d.i), ...(d.c ? { classId: String(d.c) } : {}) };
  } catch {
    return null;
  }
}

/** Neues Gerätegeheimnis: Token zum Anzeigen (nur einmal) und Hash zum Speichern. */
export function newDeviceSecret(id: string): { token: string; hash: string } {
  const secret = crypto.randomBytes(24).toString('base64url');
  return { token: `d1.${id}.${secret}`, hash: hashSecret(secret) };
}
export const hashSecret = (secret: string) => crypto.createHash('sha256').update(`mqtt-device:${secret}`).digest('base64url');

export function parseDeviceToken(token: unknown): { id: string; secret: string } | null {
  const m = /^d1\.([A-Za-z0-9-]{8,64})\.([A-Za-z0-9_-]{16,128})$/.exec(String(token ?? ''));
  return m ? { id: m[1], secret: m[2] } : null;
}

export function secretMatches(secret: string, hash: string): boolean {
  const a = Buffer.from(hashSecret(secret));
  const b = Buffer.from(String(hash));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Gerätezugänge gelten bis zum Ende des Schuljahres (31. Juli), mindestens aber 30 Tage. */
export function deviceExpiry(now = new Date()): Date {
  const y = now.getMonth() >= 6 ? now.getFullYear() + 1 : now.getFullYear(); // ab Juli: bis Juli nächsten Jahres
  let end = new Date(y, 6, 31, 12, 0, 0); // mittags: in jeder Zeitzone noch der 31. Juli
  if (end.getTime() - now.getTime() < 30 * 86400000) end = new Date(y + 1, 6, 31, 12, 0, 0);
  return end;
}

// ---------- Rechte ----------

export const MAX_TOPIC = 200;
export const MAX_PAYLOAD = 1024;

/** Veröffentlichen: nur im eigenen Bereich, ohne Platzhalter. */
export function mayPublish(who: Pick<MqttIdentity, 'kind' | 'id'>, topic: string): boolean {
  const base = `${topicBase(who)}/`;
  return typeof topic === 'string' && topic.length <= MAX_TOPIC && topic.startsWith(base) && topic.length > base.length && !/[+#\u0000]/.test(topic);
}

/**
 * Abonnieren: im eigenen Bereich (auch mit + und #). Lehrkräfte zusätzlich in Bereichen von Schülern
 * (`lm/s/<id>/…`) – ob der Schüler in einer ihrer Klassen ist, prüft der Aufrufer (`studentOf`).
 */
export function subscribeTarget(who: Pick<MqttIdentity, 'kind' | 'id'>, filter: string): { ok: true } | { student: string } | null {
  if (typeof filter !== 'string' || filter.length > MAX_TOPIC || filter.includes('\u0000')) return null;
  const base = topicBase(who);
  if (filter === `${base}/#` || filter.startsWith(`${base}/`)) return { ok: true };
  if (who.kind === 'u') {
    const m = /^lm\/s\/([^/+#]+)\/./.exec(filter);
    if (m) return { student: m[1] };
  }
  return null;
}
