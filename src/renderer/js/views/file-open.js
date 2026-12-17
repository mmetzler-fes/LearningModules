import { escapeHtml, escapeAttr, generateId } from '../utils.js';
import { topicEntries } from '../target-tree.js';
import { mountTargetTree } from './pick-target.js';
import { isDocumentFile, fileToSpec, askConvertOptions } from './attachment-convert.js';
import { openDocViewer, openZlmFile } from './zlm-viewer.js';

// ==================== DATEIEN „ÖFFNEN MIT“ ====================
//
// Am PC (installierte App, Chrome/Edge) gibt der Explorer Dateien an
// LernModule: rechte Maustaste → „Öffnen mit“ (manifest.webmanifest,
// file_handlers; app.js: launchQueue). .zlm zeigt der Betrachter sofort.
// Writer, Word, Folien (.odp, .odg, .pptx), PDF und Xournal++ (.xopp mit ihrem PDF – fehlt es, sucht
// xopp-folder.js im Ordner der .xopp) wandelt der Server um
// – dafür braucht es die Anmeldung; bis dahin warten die Dateien. Angezeigt
// wird das Dokument (bei .xopp mit der Handschrift), „📓 Im Notizbuch
// ablegen“ macht daraus ein Modul „Dokument“ in einem Lernthema.

let pending = [];
const ext = (f) => (/\.([a-z0-9]+)$/i.exec(f?.name || '')?.[1] || '').toLowerCase();
const base = (name) => String(name || '').replace(/\.[^.]+$/, '').toLowerCase();

/** Dateien vom Explorer annehmen. Ohne Anmeldung als Lehrkraft warten sie (takePendingFiles). */
export async function handleOpenedFiles(app, files) {
  for (const f of files.filter((x) => ext(x) === 'zlm')) await openZlmFile(app, f);
  const rest = files.filter((x) => ext(x) !== 'zlm');
  if (!rest.length) return;
  const user = app.state.currentUser;
  if (!user || (user.role !== 'teacher' && user.role !== 'admin')) {
    pending.push(...rest);
    app.showToast(`Bitte anmelden – danach öffnet sich ${rest.length === 1 ? `„${rest[0].name}“` : `${rest.length} Dateien`}.`, 'info');
    return;
  }
  await openConverted(app, rest);
}

/** Wie handleOpenedFiles, wartet aber auch mit einer .zlm auf die Anmeldung: Ablegen geht erst dann. */
export async function openWhenSignedIn(app, file) {
  const user = app.state.currentUser;
  if (user?.role === 'teacher' || user?.role === 'admin') { await handleOpenedFiles(app, [file]); return; }
  pending.push(file);
  app.showToast(`Bitte anmelden – danach öffnet sich „${file.name}“.`, 'info');
}

/** Nach der Anmeldung: die wartenden Dateien. */
export function takePendingFiles() {
  const files = pending;
  pending = [];
  return files;
}

/** Datei wählen (z. B. das PDF zur .xopp) – im Klick, sonst blockt der Browser. */
function chooseFile(accept) {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.addEventListener('change', () => resolve(input.files[0] || null));
    input.addEventListener('cancel', () => resolve(null));
    input.click();
  });
}

/** Umwandeln und nacheinander anzeigen. */
async function openConverted(app, files) {
  if (!(app.state.currentUser?.features || []).includes('worksheets')) {
    app.showToast('Dokumente sind für dein Konto nicht freigeschaltet (Administration → Benutzer: „Arbeitsblätter“).', 'error');
    return;
  }
  // Jupyter-Notebooks wandelt der Browser selbst um; Bilder daneben gehören zu ihnen.
  const notebooks = files.filter((f) => ext(f) === 'ipynb');
  if (notebooks.length) {
    const images = files.filter((f) => IMAGE_EXT.has(ext(f)));
    for (const nb of notebooks) await openNotebook(app, nb, images);
    files = files.filter((f) => ext(f) !== 'ipynb' && !IMAGE_EXT.has(ext(f)));
    if (!files.length) return;
  }
  const { readXoppFile, xoppToDocument } = await import('../xopp-import.js');
  const { pdfFromKnownFolder, pickPdfNear, canReadFolder } = await import('../xopp-folder.js');
  // .xopp mit ihrem PDF paaren: über den Namen in der .xopp, sonst gleicher Name.
  const pdfs = files.filter((f) => ext(f) === 'pdf');
  const used = new Set();
  const jobs = [];
  for (const f of files.filter((x) => ext(x) === 'xopp')) {
    let xopp;
    try { xopp = await readXoppFile(f); } catch (err) { app.showToast(`${f.name}: ${err.message}`, 'error'); continue; }
    let pdf = null;
    if (xopp.needsPdf) {
      const want = String(xopp.pdfName || '').toLowerCase();
      pdf = pdfs.find((p) => !used.has(p) && p.name.toLowerCase() === want)
        || pdfs.find((p) => !used.has(p) && base(p.name) === base(want))
        || pdfs.find((p) => !used.has(p) && base(f.name).startsWith(base(p.name)))
        || null;
      // Sonst im Ordner der .xopp (xopp-folder.js) – ohne Dialog, wenn er schon freigegeben ist.
      if (!pdf) pdf = await pdfFromKnownFolder(f, xopp);
      if (!pdf) {
        const ok = await app.appConfirm(canReadFolder(f)
          ? `„${f.name}“ beschriftet das PDF „${xopp.pdfName || '…'}“ – es steckt nicht in der .xopp-Datei.\n\nIm Ordner der .xopp danach suchen? (Der Browser fragt einmal, ob die App den Ordner lesen darf.)`
          : `„${f.name}“ beschriftet das PDF „${xopp.pdfName || '…'}“ – es steckt nicht in der .xopp-Datei.\n\nJetzt das PDF auswählen?`);
        pdf = ok ? await pickPdfNear(f, xopp, { confirm: (m) => app.appConfirm(m), fallback: chooseFile }) : null;
        if (!pdf) continue;
      }
      used.add(pdf);
    }
    jobs.push({ kind: 'xopp', file: f, xopp, pdf });
  }
  for (const f of files) {
    if (ext(f) === 'xopp' || used.has(f)) continue;
    if (isDocumentFile(f, true)) jobs.push({ kind: 'doc', file: f });
    else app.showToast(`${f.name}: Geöffnet werden .odt, .docx, .odp, .odg, .pptx, .pdf, .xopp, .ipynb und .zlm.`, 'error');
  }
  if (!jobs.length) return;
  let pdfChoice = null;
  if (jobs.some((j) => (j.kind === 'doc' && ext(j.file) === 'pdf') || (j.kind === 'xopp' && j.xopp.needsPdf))) {
    try {
      pdfChoice = await askConvertOptions({ count: jobs.length, heading: '📄 PDF öffnen', intro: 'Wie soll das PDF zum Dokument werden?' });
    } catch (err) { app.showToast(err.message, 'error'); return; }
    if (!pdfChoice) return;
  }
  for (const job of jobs) {
    const busy = `${job.file.name} wird umgewandelt …`;
    app.showToast(busy, 'info');
    let doc;
    try {
      doc = job.kind === 'xopp'
        ? await xoppToDocument(job.xopp, { name: job.file.name, pdfFile: job.pdf, pdf: pdfChoice })
        : { ...(await fileToSpec(job.file, { pdf: pdfChoice })), stand: null, count: 0 };
    } catch (err) {
      app.showToast(`${job.file.name}: ${err.message}`, 'error');
      continue;
    }
    if (doc.warnings?.length) app.showToast(doc.warnings.slice(0, 3).join(' · '), 'info');
    await openDocViewer(app, {
      title: doc.title,
      subtitle: `${job.file.name}${job.pdf ? ` + ${job.pdf.name}` : ''}${doc.count ? ` · ✍️ ${doc.count} Striche` : ''} · noch nicht gespeichert`,
      spec: doc.spec, stand: doc.stand, landscape: doc.spec?.orientation === 'landscape',
      actions: [{
        label: '📓 Im Notizbuch ablegen…', primary: true,
        title: 'Als Modul „Dokument“ in ein Lernthema – die Handschrift wird deine Beschriftung (nur für dich)',
        onClick: async (close) => { if (await fileIntoNotebook(app, doc)) close(); },
      }],
    });
  }
}

const IMAGE_EXT = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg']);

/**
 * Jupyter-Notebook (.ipynb) ansehen und gleich ausführen (🐍 ▶), dann „📓 Im Notizbuch ablegen…“:
 * Markdown wird Text, Code ausführbares Python (lm-editor/src/doc/ipynb.js). Bilder aus dem Ordner
 * daneben kommen mit, wenn sie mit ausgewählt bzw. mit hereingezogen wurden.
 */
async function openNotebook(app, file, imageFiles) {
  const { ipynbToSpec, imageKey } = await import('../../lm-editor/src/doc/ipynb.js');
  let nb;
  try { nb = JSON.parse(await file.text()); } catch (_) { app.showToast(`${file.name} ist kein gültiges Notebook (JSON).`, 'error'); return; }
  const readData = (f) => new Promise((resolve) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result || ''));
    r.onerror = () => resolve('');
    r.readAsDataURL(f);
  });
  const images = new Map();
  for (const f of imageFiles) {
    let data = await readData(f);
    if (ext(f) === 'svg') data = data.replace(/^data:[^;,]*/, 'data:image/svg+xml');
    if (data) images.set(imageKey(f.name), data);
  }
  let result;
  try { result = ipynbToSpec(nb, { images }); } catch (err) { app.showToast(`${file.name}: ${err.message}`, 'error'); return; }
  const doc = { title: result.title || base(file.name).replace(/^./, (c) => c.toUpperCase()) || 'Notebook', spec: result.spec, stand: null, count: 0 };
  if (!result.title) doc.title = file.name.replace(/\.ipynb$/i, '');
  if (result.warnings.length) app.showToast(result.warnings.slice(0, 3).join(' · '), 'info');
  const runnable = result.spec.content.filter((b) => b.type === 'code' && b.run).length;
  await openDocViewer(app, {
    title: doc.title,
    subtitle: `${file.name}${images.size ? ` + ${images.size} Bild${images.size === 1 ? '' : 'er'}` : ''} · ${runnable} Python-Zelle${runnable === 1 ? '' : 'n'} · noch nicht gespeichert`,
    spec: doc.spec, viewerId: `ipynb:${file.name}`,
    actions: [{
      label: '📓 Im Notizbuch ablegen…', primary: true,
      title: 'Als Modul „Dokument“ in ein Lernthema – die Code-Zellen bleiben ausführbar (🐍 ▶)',
      onClick: async (close) => { if (await fileIntoNotebook(app, doc)) close(); },
    }],
  });
}

/**
 * Ziel wählen und das Dokument dort anlegen; true, wenn es geklappt hat.
 * `doc`: `{ title, spec, stand, kind?, modules? }` – `modules` sind die eingebetteten
 * Quizze einer .zlm; sie bekommen neue IDs (die alten können schon woanders liegen).
 */
export async function fileIntoNotebook(app, doc) {
  const place = await pickPlace(app, doc.title);
  if (!place) return false;
  let topicId = place.topicId;
  if (!topicId) {
    const topic = await app.api.saveTopic({ title: place.newTitle, description: '' });
    if (!topic?.id) throw new Error(topic?.message || 'Lernthema konnte nicht angelegt werden.');
    topicId = topic.id;
    if (place.nodeId) await app.api.moveInNotebook('topic', topicId, place.nodeId, null);
  }
  const id = generateId();
  const now = new Date().toISOString();
  const modules = Array.isArray(doc.modules) ? doc.modules : [];
  const newId = new Map(modules.map((m) => [String(m.id), generateId()]));
  const relink = (v) => {
    if (Array.isArray(v)) return v.map(relink);
    if (!v || typeof v !== 'object') return v;
    const out = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, relink(x)]));
    if (out.type === 'quiz' && newId.has(String(out.module))) out.module = newId.get(String(out.module));
    return out;
  };
  const res = await app.api.saveModule(topicId, {
    id, type: 'document', title: doc.title || 'Dokument', description: '',
    content: { kind: doc.kind || 'arbeitsblatt', spec: relink(doc.spec) }, moduleSelected: true, createdAt: now, updatedAt: now,
  });
  if (!res?.success) throw new Error(res?.message || 'Speichern fehlgeschlagen');
  // Hatte das gewählte Lernthema schon ein Dokument, liegt dieses in einem eigenen dahinter – die Quizze mit.
  const ownTopic = res.topicId && res.topicId !== topicId;
  if (res.topicId) topicId = res.topicId;
  // Eingebettete Quizze: erst die obersten, dann ihre Untermodule.
  const ordered = [...modules.filter((m) => !m.parentId), ...modules.filter((m) => m.parentId)];
  let missing = 0;
  for (const m of ordered) {
    const saved = await app.api.saveModule(topicId, {
      id: newId.get(String(m.id)), type: m.type, title: m.title || '', description: m.description || '', content: m.content,
      ...(m.parentId && newId.has(String(m.parentId)) ? { parentId: newId.get(String(m.parentId)) } : {}),
      moduleSelected: true, createdAt: now, updatedAt: now,
    }).catch(() => null);
    if (!saved?.success) missing++;
  }
  if (missing) app.showToast(`${missing} eingebettete${missing === 1 ? 's Quiz' : ' Quizze'} ließ${missing === 1 ? '' : 'en'} sich nicht anlegen.`, 'error');
  if (doc.stand) {
    const { saveTeacherInk } = await import('../xopp-import.js');
    if (!(await saveTeacherInk(id, doc.stand))) app.showToast('Die Handschrift ließ sich nicht speichern.', 'error');
  }
  await app.loadTopics?.();
  app.showToast(ownTopic
    ? `„${doc.title}“ hat ein eigenes Lernthema direkt hinter „${place.label}“ (ein Dokument je Lernthema).`
    : `„${doc.title}“ liegt jetzt in „${place.label}“.`, 'success');
  if (await app.appConfirm(`„${doc.title}“ ist abgelegt.\n\nGleich bearbeiten?`)) {
    await app.modulesView.openFrom('teacher-notebooks', topicId, { id });
  }
  return true;
}

/**
 * .zlm der Art „module“ (Quiz, Übung oder HTML-App ohne Dokument) in ein
 * Lernthema: alle Module mit neuen IDs, die Datei einer HTML-App wird
 * hochgeladen (und dabei geprüft). true, wenn es geklappt hat.
 */
export async function fileModuleIntoNotebook(app, doc) {
  const main = doc.modules?.[doc.manifest.module];
  if (!main) throw new Error('Die Datei enthält kein Lernmodul.');
  const place = await pickPlace(app, doc.manifest.title);
  if (!place) return false;
  let topicId = place.topicId;
  if (!topicId) {
    const topic = await app.api.saveTopic({ title: place.newTitle, description: '' });
    if (!topic?.id) throw new Error(topic?.message || 'Lernthema konnte nicht angelegt werden.');
    topicId = topic.id;
    if (place.nodeId) await app.api.moveInNotebook('topic', topicId, place.nodeId, null);
  }
  const all = Object.entries(doc.modules || {}).map(([key, m]) => ({ ...m, id: String(m?.id ?? key) }));
  const newId = new Map(all.map((m) => [m.id, generateId()]));
  const now = new Date().toISOString();
  const contentOf = async (m) => {
    const file = m.content?.app?.file;
    if (m.type !== 'htmlApp' || typeof file !== 'string' || !file.startsWith('media/')) return m.content;
    const bytes = doc.media?.[file.slice(6)];
    if (!bytes) throw new Error('Die Datei der HTML-App fehlt in der .zlm.');
    const up = await app.api.uploadHtmlApp(new TextDecoder().decode(bytes));
    if (!up?.fileId) throw new Error(up?.message || 'Die HTML-App ließ sich nicht hochladen.');
    const { file: _f, ...rest } = m.content.app;
    return { ...m.content, app: { ...rest, fileId: up.fileId, manifest: up.manifest ?? null, size: up.size } };
  };
  const ordered = [...all.filter((m) => !m.parentId), ...all.filter((m) => m.parentId)];
  for (const m of ordered) {
    const res = await app.api.saveModule(topicId, {
      id: newId.get(m.id), type: m.type, title: m.title || '', description: m.description || '', content: await contentOf(m),
      ...(m.parentId && newId.has(String(m.parentId)) ? { parentId: newId.get(String(m.parentId)) } : {}),
      moduleSelected: true, createdAt: now, updatedAt: now,
    });
    if (!res?.success) throw new Error(res?.message || `„${m.title || m.id}“ ließ sich nicht speichern.`);
  }
  await app.loadTopics?.();
  app.showToast(`„${doc.manifest.title}“ liegt jetzt in „${place.label}“.`, 'success');
  return true;
}

/**
 * Wohin im Notizbuch: ein eigenes Lernthema (das Dokument kommt dazu) oder
 * ein Ordner bzw. „Unsortiert“ (dort entsteht ein neues Lernthema).
 * `{ topicId }` oder `{ nodeId, newTitle }`, dazu `label` – oder null.
 *
 * Der Baum steht wie überall (pick-target.js); offen ist der Ordner, in den
 * man im Lernnotizbuch hineingewechselt ist.
 */
async function pickPlace(app, title) {
  const tree = await app.api.getNotebooks();
  if (!tree || tree.statusCode >= 400) throw new Error(tree?.message || 'Notizbuch nicht abrufbar');
  const nodes = new Map((tree.nodes || []).map((n) => [n.id, n]));
  const pathOf = (id) => {
    const out = [];
    for (let n = nodes.get(id); n && out.length < 20; n = nodes.get(n.parentId)) out.unshift(n.title);
    return out.join(' › ');
  };
  let focus;
  try { focus = localStorage.getItem('lm_nb_focus') || undefined; } catch (_) { /* ohne Speicher: alles zu */ }
  const entries = topicEntries(tree, {
    here: focus,
    node: (n) => ({ heading: true, extra: { label: '＋ Neues Lernthema', value: { newIn: n?.id || null } } }),
  });
  return new Promise((resolve) => {
    const overlay = document.createElement('div');
    overlay.className = 'confirm-overlay';
    overlay.innerHTML = `<div class="import-modules-card nb-dialog" role="dialog" aria-modal="true">
        <h3>📓 Im Notizbuch ablegen</h3>
        <p class="hint">Ein Lernthema 📘 wählen – das Dokument kommt dazu. Oder bei einem Ordner <strong>＋ Neues Lernthema</strong>: Dort entsteht ein Lernthema mit diesem Namen:</p>
        <input type="text" class="search-input fo-title" maxlength="200" value="${escapeAttr(title || 'Dokument')}" aria-label="Name des neuen Lernthemas">
        <div class="pt-box"></div>
        <div class="confirm-actions"><button type="button" class="btn btn-secondary fo-cancel">Abbrechen</button></div>
      </div>`;
    document.body.appendChild(overlay);
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); done(null); } };
    const done = (v) => { overlay.remove(); document.removeEventListener('keydown', onKey, true); resolve(v); };
    document.addEventListener('keydown', onKey, true);
    overlay.querySelector('.fo-cancel').addEventListener('click', () => done(null));
    mountTargetTree(overlay.querySelector('.pt-box'), entries, (v, e) => {
      if (typeof v === 'string') { done({ topicId: v, label: e.label }); return; }
      const name = overlay.querySelector('.fo-title').value.trim() || title || 'Dokument';
      done({ nodeId: v.newIn, newTitle: name, label: v.newIn ? `${pathOf(v.newIn)} › ${name}` : name });
    }).focus();
  });
}
