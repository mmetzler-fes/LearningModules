import { createServer, request, Server } from 'http';
import express from 'express';
import { AddressInfo } from 'net';
import { drawioProxy, drawioUrl } from './drawio-proxy';

const listen = (s: Server) => new Promise<number>((ok) => s.listen(0, '127.0.0.1', () => ok((s.address() as AddressInfo).port)));
const fetchText = (url: string, method = 'GET') => new Promise<{ status: number; body: string; headers: any }>((ok, no) => {
  const req = request(url, { method }, (res) => {
    let body = '';
    res.on('data', (c) => { body += c; });
    res.on('end', () => ok({ status: res.statusCode || 0, body, headers: res.headers }));
  });
  req.on('error', no);
  req.end();
});

describe('draw.io über /drawio', () => {
  let upstream: Server;
  let app: Server;
  let base = '';
  const seen: string[] = [];
  const before = process.env.DRAWIO_URL;

  beforeAll(async () => {
    upstream = createServer((req, res) => {
      seen.push(req.url || '');
      res.setHeader('Content-Type', req.url?.endsWith('.js') ? 'application/javascript' : 'text/html');
      res.setHeader('X-Secret', 'nicht weiterreichen');
      res.end(`drawio:${req.url}`);
    });
    const up = await listen(upstream);
    process.env.DRAWIO_URL = `http://127.0.0.1:${up}/`;
    const e = express();
    e.use('/drawio', drawioProxy()!);
    app = createServer(e);
    base = `http://127.0.0.1:${await listen(app)}`;
  });
  afterAll(() => {
    upstream.close();
    app.close();
    if (before === undefined) delete process.env.DRAWIO_URL; else process.env.DRAWIO_URL = before;
  });

  it('reicht Dateien samt Abfrage durch, ohne fremde Kopfzeilen', async () => {
    const r = await fetchText(`${base}/drawio/?embed=1&proto=json`);
    expect(r.status).toBe(200);
    expect(r.body).toBe('drawio:/?embed=1&proto=json');
    expect(r.headers['x-secret']).toBeUndefined();
    expect(r.headers['content-security-policy']).toBe("frame-ancestors 'self'");
    expect((await fetchText(`${base}/drawio/js/app.min.js`)).body).toBe('drawio:/js/app.min.js');
  });

  it('liefert den Service Worker für draw.io ohne Netz selbst', async () => {
    const r = await fetchText(`${base}/drawio/lm-offline.js`);
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toMatch(/javascript/);
    expect(r.body).toContain("importScripts('service-worker.js')");
    expect(r.body).toContain('js/PreConfig.js');
    expect(() => new Function(r.body)).not.toThrow();
  });

  it('leitet /drawio auf /drawio/ um', async () => {
    const r = await fetchText(`${base}/drawio?embed=1`);
    expect(r.status).toBe(301);
    expect(r.headers.location).toBe('/drawio/?embed=1');
  });

  it('lässt nur Lesen zu', async () => {
    expect((await fetchText(`${base}/drawio/`, 'POST')).status).toBe(405);
  });

  it('ohne DRAWIO_URL gibt es keine Weiterleitung', () => {
    const keep = process.env.DRAWIO_URL;
    delete process.env.DRAWIO_URL;
    expect(drawioUrl()).toBeNull();
    expect(drawioProxy()).toBeNull();
    process.env.DRAWIO_URL = 'kein-link';
    expect(drawioUrl()).toBeNull();
    process.env.DRAWIO_URL = keep;
  });
});
