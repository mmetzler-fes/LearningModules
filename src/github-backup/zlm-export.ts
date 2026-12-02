import AdmZip from 'adm-zip';
import * as crypto from 'crypto';
import { contentOf, embeddedQuizIds } from '../core/public/student-view';
import { inlineRemoteImages, loadRemoteImage, LocalImage } from '../core/share/remote-images';

/**
 * Ein Dokument-Modul als .zlm – die Datei des lm-editors
 * (src/renderer/lm-editor/docs/FORMAT.md), damit sich das Backup auch ohne
 * Server öffnen lässt: eingebettete Quizze in modules/, Bilder in media/,
 * die Beschriftung der Lehrkraft als Ebene „teacher“.
 *
 * Gleicher Inhalt ergibt dieselben Bytes (feste Zeitstempel, feste
 * Reihenfolge, nichts gepackt) – sonst lüde jedes Backup alles neu hoch.
 * Ungepackt lässt Git die Stände außerdem als Differenz speichern.
 */

export const ZLM_MIME = 'application/vnd.lm-editor.zlm+zip';
const GENERATOR = 'LearningModules';
/** Zeitstempel der ZIP-Einträge – fest, damit die Bytes gleich bleiben. */
const ZIP_TIME = new Date(2020, 0, 1);
const EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/svg+xml': 'svg' };

export interface ZlmSource {
  doc: { id: string; title?: string; content?: any; createdAt?: Date; updatedAt?: Date };
  /** Module des Themas – darunter die im Dokument eingebetteten Quizze samt Untermodulen. */
  modules: Array<{ id: string; parentId?: string | null; type: string; title?: string; description?: string; content?: any }>;
  /** Stand des Stift-Editors der Lehrkraft (document_inks.data) oder null – bei `student` der des Schülers. */
  ink?: { data: any; updatedAt?: Date } | null;
  /**
   * Schülerfassung (Speichern über einen Link): `doc.content.spec` ist schon ohne Lösungen, die Ebene heißt
   * „student“, das Manifest `variant: 'student'` und eine eigene Kennung (sonst träfe der lm-editor auf
   * einem gemeinsamen Gerät den Entwurf der Lehrkraft). Lehrerlösung und Lösungen kommen nie hinein.
   */
  student?: boolean;
}

/** Art im lm-editor: Klassenarbeit, Arbeitsblatt, sonst Text. */
export function zlmKind(kind: unknown) {
  if (kind === 'klassenarbeit') return 'exam';
  if (kind === undefined || kind === null || kind === 'arbeitsblatt') return 'worksheet';
  return 'text';
}

/** Kennung fürs Manifest (a–z, 0–9, 8–64 Zeichen) aus der Modul-ID. */
export function zlmId(id: string) {
  const plain = String(id).replace(/[^a-z0-9]/gi, '').toLowerCase();
  return /^[a-z0-9]{8,64}$/.test(plain) ? plain : crypto.createHash('sha1').update(String(id)).digest('hex').slice(0, 32);
}

/**
 * Stand des Stift-Editors → Ebene der Datei (wie layerOf im lm-editor, mit den eingefügten Feldern und den
 * Eingaben in den Quizzen, `forms`). Null, wenn nichts darauf ist.
 */
export function teacherLayer(stand: any, { id = 'teacher', role = 'teacher' }: { id?: string; role?: string } = {}) {
  if (!stand || typeof stand !== 'object') return null;
  const blocks = stand.layer?.blocks && typeof stand.layer.blocks === 'object' ? stand.layer.blocks : {};
  const inserts = Array.isArray(stand.layer?.inserts) ? stand.layer.inserts : [];
  const pages = Array.isArray(stand.pages) ? stand.pages : [];
  const forms = stand.forms && typeof stand.forms === 'object' && !Array.isArray(stand.forms) && Object.keys(stand.forms).length ? stand.forms : null;
  const empty = !Object.keys(blocks).length && !inserts.length && !forms && !pages.some((p: any) => p?.items?.length);
  if (empty) return null;
  return {
    id,
    role,
    blocks,
    ...(inserts.length ? { inserts } : {}),
    ...(forms ? { forms } : {}),
    editor: { bg: stand.bg || 'paper', ruler: stand.ruler, pages: pages.length ? pages : [{ items: [] }] },
  };
}

function parseDataUrl(src: string) {
  const m = /^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/i.exec(src);
  if (!m || !EXT[m[1].toLowerCase()]) return null;
  return { type: m[1].toLowerCase(), data: Buffer.from(m[2], 'base64') };
}

/**
 * Bilder des Dokuments (jedes `src` im Spec, also Bild und Bildgruppe) nach
 * media/ – aus data:-Adressen und Links. Was sich nicht holen lässt, bleibt
 * ein Link. Gleiches Bild → eine Datei (Name aus dem Inhalt).
 */
async function extractMedia(spec: any, load: (url: string) => Promise<{ type: string; data: Buffer } | null>) {
  const media = new Map<string, Buffer>();
  const cache = new Map<string, Promise<string | null>>();
  const toMedia = async (src: string) => {
    const img = src.startsWith('data:') ? parseDataUrl(src) : await load(src);
    if (!img || !EXT[img.type]) return null;
    const name = `img-${crypto.createHash('sha1').update(img.data).digest('hex').slice(0, 16)}.${EXT[img.type]}`;
    media.set(name, img.data);
    return `media/${name}`;
  };
  const visit = async (v: any): Promise<void> => {
    if (Array.isArray(v)) { for (const x of v) await visit(x); return; }
    if (!v || typeof v !== 'object') return;
    for (const [k, x] of Object.entries(v)) {
      if (k === 'src' && typeof x === 'string' && /^(data:image\/|https?:\/\/)/i.test(x.trim())) {
        const src = x.trim();
        if (!cache.has(src)) cache.set(src, toMedia(src));
        const path = await cache.get(src)!;
        if (path) v[k] = path;
      } else await visit(x);
    }
  };
  await visit(spec);
  return media;
}

/**
 * Bytes der .zlm. `local`: Bilder dieses Servers ohne HTTP-Umweg (Nextcloud). `appHtml`: HTML einer
 * eingebetteten HTML-App zur Kennung auf dem Server – dann liegt sie in media/ und läuft auch im lm-editor
 * (ohne: bleibt der Verweis, wie im Backup). `source`: Adresse des Dokuments in LearningModules
 * (manifest.source) – der lm-editor verweist dorthin, wo etwas nur online läuft.
 */
export async function buildZlm(src: ZlmSource, opts: { fetchImpl?: typeof fetch; local?: LocalImage; appHtml?: (fileId: string) => Promise<string | null>; source?: string | null } = {}) {
  const fetchImpl = opts.fetchImpl || fetch;
  const content = contentOf(src.doc);
  const spec = structuredClone(content.spec && typeof content.spec === 'object' ? content.spec : { content: [] });
  const media = await extractMedia(spec, (url) => loadRemoteImage(url, fetchImpl, opts.local));

  // Eingebettete Quizze samt ihren Untermodulen; verlinkte Bilder darin als data:.
  const wanted = new Set(embeddedQuizIds({ type: 'document', content }));
  for (const m of src.modules) if (m.parentId && wanted.has(String(m.parentId))) wanted.add(String(m.id));
  const picked = src.modules
    .filter((m) => wanted.has(String(m.id)) && /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(String(m.id)))
    .map((m) => ({ id: String(m.id), ...(m.parentId ? { parentId: String(m.parentId) } : {}), type: m.type, title: m.title || '', description: m.description || '', content: contentOf(m) }));
  const appMedia = new Map<string, Buffer>();
  if (opts.appHtml) {
    for (const m of picked as any[]) {
      const fileId = m.type === 'htmlApp' ? m.content?.app?.fileId : null;
      const html = fileId ? await opts.appHtml(String(fileId)) : null;
      if (!html) continue;
      const data = Buffer.from(html, 'utf-8');
      const name = `app-${crypto.createHash('sha1').update(data).digest('hex').slice(0, 16)}.html`;
      appMedia.set(name, data);
      const { fileId: _f, ...app } = m.content.app;
      m.content = { ...m.content, app: { ...app, file: `media/${name}` } };
    }
  }
  const { modules } = await inlineRemoteImages(picked, fetchImpl, opts.local);
  for (const [name, data] of appMedia) media.set(name, data);

  const times = [src.doc.updatedAt, src.ink?.updatedAt].filter((d): d is Date => d instanceof Date).map((d) => d.getTime());
  const created = src.doc.createdAt instanceof Date ? src.doc.createdAt : new Date(Math.min(...times, Date.UTC(2020, 0, 1)));
  const manifest = {
    format: 'zlm',
    version: 1,
    id: zlmId(src.student ? `${src.doc.id}student` : src.doc.id),
    title: src.doc.title || spec.titel || 'Dokument',
    kind: zlmKind(content.kind),
    ...(src.student ? { variant: 'student' } : {}),
    ...(opts.source ? { source: opts.source } : {}),
    lang: 'de',
    created: created.toISOString(),
    modified: new Date(times.length ? Math.max(...times) : created.getTime()).toISOString(),
    generator: GENERATOR,
  };

  const zip = new AdmZip(undefined, { noSort: true });
  const add = (name: string, data: Buffer) => {
    zip.addFile(name, data);
    const entry = zip.getEntry(name)!;
    entry.header.method = 0; // gespeichert, nicht gepackt
    entry.header.time = ZIP_TIME;
  };
  const json = (v: any) => Buffer.from(JSON.stringify(v, null, 1), 'utf-8');
  add('mimetype', Buffer.from(ZLM_MIME));
  add('manifest.json', json(manifest));
  add('document.json', json({ spec }));
  for (const m of [...modules].sort((a, b) => a.id.localeCompare(b.id))) add(`modules/${m.id}.json`, json(m));
  for (const name of [...media.keys()].sort()) add(`media/${name}`, media.get(name)!);
  const layer = src.student ? teacherLayer(src.ink?.data, { id: 'student', role: 'student' }) : teacherLayer(src.ink?.data);
  if (layer) add(`layers/${layer.id}.json`, json(layer));
  return zip.toBuffer();
}

export interface ModuleZlmSource {
  /** Das Lernmodul (Quiz, Übung, HTML-App) und seine Untermodule (`parentId`). */
  module: { id: string; type: string; title?: string; description?: string; content?: any; createdAt?: Date; updatedAt?: Date };
  children?: Array<{ id: string; parentId?: string | null; type: string; title?: string; description?: string; content?: any }>;
  /** HTML der App, wenn das Modul eine HTML-App ist. */
  appHtml?: string | null;
}

const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

/**
 * Ein Lernmodul ohne Dokument als .zlm der Art `module` (FORMAT.md im lm-editor):
 * document.json mit nur seinem Quiz-Baustein, das Modul samt Untermodulen in
 * modules/, bei einer HTML-App ihre Datei in media/ (statt der Kennung auf dem
 * Server). Gleicher Inhalt ergibt dieselben Bytes.
 */
export async function buildModuleZlm(src: ModuleZlmSource, opts: { fetchImpl?: typeof fetch; local?: LocalImage } = {}) {
  const fetchImpl = opts.fetchImpl || fetch;
  const m = src.module;
  if (!NAME_RE.test(String(m.id))) throw new Error(`Modul-Kennung „${m.id}“ passt nicht in eine .zlm.`);
  const plain = (x: ModuleZlmSource['module'] & { parentId?: string | null }) => ({
    id: String(x.id), ...(x.parentId ? { parentId: String(x.parentId) } : {}), type: x.type, title: x.title || '', description: x.description || '', content: contentOf(x),
  });
  const media = new Map<string, Buffer>();
  const main: any = plain(m);
  if (main.type === 'htmlApp' && src.appHtml) {
    const data = Buffer.from(src.appHtml, 'utf-8');
    const name = `app-${crypto.createHash('sha1').update(data).digest('hex').slice(0, 16)}.html`;
    media.set(name, data);
    const { fileId: _f, ...app } = main.content?.app || {};
    main.content = { ...main.content, app: { ...app, file: `media/${name}` } };
  }
  const kids = (src.children || []).filter((c) => NAME_RE.test(String(c.id))).map((c) => plain(c as any));
  const { modules } = await inlineRemoteImages([main, ...kids], fetchImpl, opts.local);

  const created = m.createdAt instanceof Date ? m.createdAt : new Date(Date.UTC(2020, 0, 1));
  const manifest = {
    format: 'zlm',
    version: 1,
    id: zlmId(m.id),
    title: m.title || 'Lernmodul',
    kind: 'module',
    module: String(m.id),
    lang: 'de',
    created: created.toISOString(),
    modified: (m.updatedAt instanceof Date ? m.updatedAt : created).toISOString(),
    generator: GENERATOR,
  };
  const spec = { titel: manifest.title, content: [{ id: `q${zlmId(m.id).slice(0, 15)}`, type: 'quiz', module: String(m.id) }] };

  const zip = new AdmZip(undefined, { noSort: true });
  const add = (name: string, data: Buffer) => {
    zip.addFile(name, data);
    const entry = zip.getEntry(name)!;
    entry.header.method = 0;
    entry.header.time = ZIP_TIME;
  };
  const json = (v: any) => Buffer.from(JSON.stringify(v, null, 1), 'utf-8');
  add('mimetype', Buffer.from(ZLM_MIME));
  add('manifest.json', json(manifest));
  add('document.json', json({ spec }));
  for (const x of [...modules].sort((a, b) => a.id.localeCompare(b.id))) add(`modules/${x.id}.json`, json(x));
  for (const name of [...media.keys()].sort()) add(`media/${name}`, media.get(name)!);
  return zip.toBuffer();
}
