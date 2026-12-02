import { request as httpRequest } from 'http';
import { request as httpsRequest } from 'https';

/**
 * draw.io (jgraph/drawio, Apache 2.0) für die Grafikbereiche im Dokument-Editor – vom eigenen Server:
 * Der Container läuft nur im internen Netz (DRAWIO_URL, z. B. http://drawio:8080), die App reicht
 * /drawio/… an ihn weiter. So bleibt der Editor auf derselben Adresse wie die App (kein eigener
 * Hostname, kein Zertifikat), und keine Zeichnung verlässt den Server. Ohne DRAWIO_URL gibt es /drawio
 * nicht, die Knöpfe fehlen dann (GET /api/drawio/config).
 */
export function drawioUrl(): string | null {
  const raw = String(process.env.DRAWIO_URL || '').trim().replace(/\/+$/, '');
  return /^https?:\/\/[^/]+/i.test(raw) ? raw : null;
}

/** Nur Lesen: draw.io im Einbettungsmodus braucht keine anderen Aufrufe. */
const METHODS = new Set(['GET', 'HEAD']);
/** Kopfzeilen, die von draw.io durchgereicht werden. */
const PASS = ['content-type', 'content-length', 'etag', 'last-modified', 'cache-control', 'expires', 'content-encoding'];

export function drawioProxy(): ((req: any, res: any, next: any) => void) | null {
  const base = drawioUrl();
  if (!base) return null;
  const target = new URL(base);
  const send = target.protocol === 'https:' ? httpsRequest : httpRequest;
  return (req, res, next) => {
    if (!METHODS.has(req.method)) { res.statusCode = 405; res.end(); return; }
    // /drawio → /drawio/ (draw.io lädt seine Dateien relativ zur Seite)
    const rest: string = req.url || '/';
    if (req.originalUrl === '/drawio' || req.originalUrl?.startsWith('/drawio?')) {
      res.redirect(301, `/drawio/${rest.startsWith('/?') ? rest.slice(1) : ''}`);
      return;
    }
    if (rest.includes('..')) { res.statusCode = 400; res.end(); return; }
    const up = send({
      protocol: target.protocol, hostname: target.hostname, port: target.port,
      path: `${target.pathname.replace(/\/$/, '')}${rest}`, method: req.method,
      headers: {
        accept: req.headers.accept || '*/*',
        'accept-encoding': req.headers['accept-encoding'] || '',
        ...(req.headers['if-none-match'] ? { 'if-none-match': req.headers['if-none-match'] } : {}),
        ...(req.headers['if-modified-since'] ? { 'if-modified-since': req.headers['if-modified-since'] } : {}),
      },
      timeout: 20000,
    }, (r) => {
      res.statusCode = r.statusCode || 502;
      for (const h of PASS) if (r.headers[h] !== undefined) res.setHeader(h, r.headers[h] as any);
      // Nur in der App einbetten, nicht auf fremden Seiten.
      res.setHeader('Content-Security-Policy', "frame-ancestors 'self'");
      r.pipe(res);
    });
    up.on('timeout', () => up.destroy(new Error('timeout')));
    up.on('error', () => {
      if (res.headersSent) { res.end(); return; }
      res.statusCode = 502;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.end('draw.io ist gerade nicht erreichbar.');
    });
    up.end();
    void next;
  };
}
