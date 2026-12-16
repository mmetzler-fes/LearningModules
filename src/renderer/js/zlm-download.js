// Ein gespeichertes Modul als .zlm herunterladen (Dokument mit Quizzen, Bildern und eigener Beschriftung,
// oder ein Lernmodul ohne Dokument). Die Datei öffnet der lm-editor auch offline; „📂 Datei öffnen“ holt sie zurück.
import { downloadBlob } from './api.js';

const token = () => sessionStorage.getItem('lm_token') || localStorage.getItem('lm_token');

/**
 * Kopfzeile der Druckvorlage mit in die Datei: Ohne Server kennt der lm-editor die Vorlage nicht, also kommt
 * sie als Bild mit (manifest.templateHead) – gezeichnet wie im Stift-Editor aus einem Blatt ohne Inhalt.
 */
async function withTemplateHead(bytes, moduleId, templateId) {
  const { readZlm, writeZlm, setTemplateHead } = await import('../lm-editor/src/zlm/zlm.js');
  const doc = readZlm(bytes);
  if (doc.manifest.kind === 'module') return bytes; // Quiz ohne Dokument: keine Vorlage
  const [{ docPointsTotal }, { computePageMap }, { headStripFromPdf }] = await Promise.all([
    import('../lm-editor/src/doc/docspec.js'), import('../lm-editor/src/doc/page-map.js'), import('../lm-editor/src/ink/template-head.js'),
  ]);
  const total = docPointsTotal(doc.spec);
  const PUNKTE = total > 0 ? String(total).replace('.', ',') : '';
  const title = doc.manifest.title || '';
  const post = async (path, body) => {
    const res = await fetch(path, {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...(token() ? { Authorization: `Bearer ${token()}` } : {}) }, body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).message || `HTTP ${res.status}`);
    return res;
  };
  // „(1/N)“: so viele leere Seiten, wie das Dokument im Druck hat.
  let pages = 1;
  try {
    const ctx = await (await post('/api/worksheets/context', { moduleId, title, templateId, meta: { PUNKTE } })).json();
    if (ctx?.page?.measured) pages = (await computePageMap(doc.spec, ctx.page, { refs: ctx.refs || undefined }))?.pages || 1;
  } catch (_) { /* dann (1/1) */ }
  const blank = Array.from({ length: Math.min(99, pages) }, (_x, i) => [...(i ? [{ type: 'pagebreak' }] : []), { type: 'spacer', lines: 1 }]).flat();
  const pdf = await post('/api/worksheets/render', {
    spec: { ...doc.spec, content: blank, meta: { ...(doc.spec.meta || {}), PUNKTE } }, title, output: 'pdf', moduleId, templateId,
  });
  setTemplateHead(doc, await headStripFromPdf(await pdf.arrayBuffer()));
  return writeZlm(doc, { generator: doc.manifest.generator, now: new Date(doc.manifest.modified) });
}

/**
 * → true bei Erfolg; sonst Error mit der Meldung des Servers. `templateId`: im Modul-Editor gewählte, noch nicht
 * gespeicherte Vorlage. Klappt nur die Kopfzeile nicht, kommt die Datei ohne sie (`onWarning`).
 */
export async function downloadModuleZlm(moduleId, { templateId, onWarning = () => {} } = {}) {
  const res = await fetch(`/api/github-backup/zlm?id=${encodeURIComponent(moduleId)}`, { headers: token() ? { Authorization: `Bearer ${token()}` } : {} });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.data) throw new Error(data?.message || '.zlm ließ sich nicht erstellen.');
  let bytes = Uint8Array.from(atob(data.data), (c) => c.charCodeAt(0));
  try { bytes = await withTemplateHead(bytes, moduleId, templateId); } catch (err) {
    onWarning(`Die .zlm ist ohne Kopfzeile der Vorlage gespeichert: ${err.message}`);
  }
  downloadBlob(new Blob([bytes], { type: 'application/vnd.lm-editor.zlm+zip' }), data.fileName || 'Lernmodul.zlm');
  return true;
}
