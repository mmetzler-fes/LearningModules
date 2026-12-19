/**
 * Editor für den Modultyp „Dokument“ (Feld `docspec` in content-editors.js).
 *
 * Reiter: ✏️ Bearbeiten (Tiptap-Fläche aus docspec-tiptap.js / lm-editor), Markdown
 * und YAML (mit Vorschau daneben); darüber der Druck über den Renderer (.odt/.pdf,
 * auch Lösungsblatt). Gespeichert wird JSON: Der
 * versteckte Input hält immer den letzten lesbaren Stand – ein Tippfehler im
 * YAML macht das Modul also nicht leer.
 *
 * content-editors.js ist ein klassisches Skript; dieses Modul hängt sich
 * deshalb an window.DocSpecEditor.
 */
import { load as yamlLoad, dump as yamlDump } from './vendor/js-yaml.js';
import { validateDocSpec, renderDocSpecHtml, docRefSlugs, KARO_MAX_WIDTH_CM, docPointsTotal, latexToMathml, starmathToLatex, CODE_SIZES, CODE_SIZE_PT } from '../lm-editor/src/doc/docspec.js';
import { downloadBlob } from './api.js';
import { escapeHtml } from './utils.js';
import { htmlToDocSpec } from '../lm-editor/src/doc/docspec-html.js';
import { mathmlToLatex, mathmlForEditing, looksLikeMathml } from '../lm-editor/src/doc/mathml-latex.js';
import { ensureBlockIds, stampBlockIds } from '../lm-editor/src/doc/ids.js';
import { newlineIndent, shiftLines, reindentPaste, insertAfterItem } from './yaml-edit.js';
import { pickQuiz as pickQuizFrom } from './quiz-picker.js';
import { pickInclude, openIncludeDialog, fetchIncludeStatus } from './include-picker.js';
import { pickPdfBlocks } from './views/attachment-convert.js';
import { arrangeGroup } from './image-arrange.js';
import { markPageBreaks } from '../lm-editor/src/doc/page-breaks.js';
import { computePageMap, withPageBreaks, pdfPageCount, areaPagesLabel, areaVars } from '../lm-editor/src/doc/page-map.js';
import { applyMeasuredStyles } from '../lm-editor/src/doc/page-layout.js';
import { lmHost } from './lm-host.js';
import { templateHeadDefault } from './views/print-dialog.js';
import { pasteAsMarkdown } from '../lm-editor/src/doc/paste.js';
import { askTable } from '../lm-editor/src/editor/block-dialog.js';
import { openTableProps } from '../lm-editor/src/editor/table-props.js';
import { specToPm, pmToSpec } from '../lm-editor/src/doc/pm-convert.js';
import { pmToMarkdown, markdownToPm } from '../lm-editor/src/doc/pm-markdown.js';

/** Startinhalt eines neuen Dokuments – zeigt das Format an einem Beispiel. */
const STARTER = `content:
  - type: section
    text: Worum es geht
  - type: text
    text: Kurze Einführung in das Thema.
  - type: task
    title: Erste Aufgabe
    text: Aufgabenstellung
    blocks:
      - type: karo
        lines: 4
      - type: solution
        blocks:
          - type: text
            text: Musterlösung
`;

/** Welches Modul gerade bearbeitet wird – setzt app.js (useModuleSource). */
let moduleSource = () => null;
export function useModuleSource(fn) {
  moduleSource = fn;
}

/** Lernthema, in dem das Dokument liegt – Zeichnungen aus .odt landen in seinem Nextcloud-Ordner (app.js). */
let topicSource = () => null;
export function useTopicSource(fn) {
  topicSource = fn;
}

/** ID des Dokuments – auch eines neuen, noch nicht gespeicherten (app.js); für die Beschriftung aus .xopp. */
let documentId = () => null;
export function useDocumentId(fn) {
  documentId = fn;
}

/** Module des Lernthemas, in dem das Dokument liegt – für „Quiz einfügen“ (app.js). */
let topicModules = () => [];
export function useTopicModules(fn) {
  topicModules = fn;
}

/** Quiz-Baustein im Editor: (box, block) → läuft dort, mit ✏️ in den Quiz-Editor (app.js). */
let quizView = null;
export function useQuizView(fn) {
  quizView = fn;
}

/** Hat das Konto den Stift-Editor (Freischaltung 'inkEditor')? Dann ✍️ über der Vorschau (app.js). */
let inkAllowed = () => false;
export function useInkAllowed(fn) {
  inkAllowed = fn;
}

function token() {
  return sessionStorage.getItem('lm_token') || localStorage.getItem('lm_token');
}

function toYaml(value) {
  if (!value || typeof value !== 'object' || !Array.isArray(value.content)) return STARTER;
  return yamlDump(value, { lineWidth: -1, noRefs: true });
}

// ---- Feste Kopfzeile des Modul-Editors (index.html, #editorDocRows) ----
// Reiter, Titel, Modultyp, Tags und die Werkzeuge (✍️, Drucken, Lösungen, Formatvorlage) stehen
// beim Dokument oben in der Kopfzeile und bleiben beim Scrollen stehen. Umgesetzt werden die
// Elemente selbst (ihre Ereignisse bleiben); an ihrer alten Stelle bleibt ein Platzhalter, über
// den releaseModuleHeader() sie zurückbringt – bei anderem Modultyp oder neuem Editor.
let adopted = [];

export function releaseModuleHeader() {
  for (const { node, mark } of adopted.reverse()) {
    if (mark.parentNode) mark.replaceWith(node); else node.remove();
  }
  adopted = [];
  const rows = document.getElementById('editorDocRows');
  if (rows) rows.hidden = true;
  document.getElementById('view-create-module')?.classList.remove('editor-doc-mode');
}

/** Wann der Modul-Editor kompakt ist – wie in styles.css (Touch-Geräte, schmale Fenster). */
const COMPACT_EDITOR = '(pointer: coarse), (max-width: 1000px)';

function adoptModuleHeader(root) {
  releaseModuleHeader();
  const rows = document.getElementById('editorDocRows');
  const form = root.closest('#moduleForm');
  if (!rows || !form) return;
  const move = (node, place) => {
    if (!node) return;
    const mark = document.createComment('kopfzeile');
    node.replaceWith(mark);
    adopted.push({ node, mark });
    place(node);
  };
  const tabsRow = document.getElementById('editorDocTabsRow');
  const toolsRow = document.getElementById('editorDocToolsRow');
  const tabs = root.querySelector('.ds-mode');
  const bar = root.querySelector('.ds-preview-bar');
  move(document.getElementById('moduleTagsFold'), (n) => rows.before(n));
  move(tabs, (n) => tabsRow.append(n));
  const importBtn = tabs?.querySelector('.ds-import-odt');
  move(form.querySelector('.module-header-title'), (n) => (importBtn ? importBtn.before(n) : tabs.append(n)));
  move(form.querySelector('.module-header-type'), (n) => (importBtn ? importBtn.before(n) : tabs.append(n)));
  move(bar, (n) => toolsRow.append(n));
  const pages = bar?.querySelector('.ds-preview-pages');
  move(document.getElementById('moduleSolutionsToggle'), (n) => (pages ? pages.before(n) : bar.append(n)));
  move(document.getElementById('moduleFormatWrap'), (n) => (pages ? pages.before(n) : bar.append(n)));
  // „Kopfzeile im Druck: …“ klein in die Werkzeugzeile, vor die Seitenzahl.
  move(root.querySelector('.ds-editor-header'), (n) => (pages ? pages.before(n) : bar.append(n)));
  // Kompakt (iPad, schmal): „Übernehmen…“ in dieselbe Zeile wie „Drucken…“ – eine Zeile weniger.
  if (importBtn && window.matchMedia?.(COMPACT_EDITOR).matches) {
    move(importBtn, (n) => {
      const print = bar.querySelector('.ds-print-menu');
      if (print) print.after(n); else bar.prepend(n);
    });
  }
  rows.hidden = false;
  // Ohne Rahmen und Abstand: Formatleiste bzw. Textfeld schließen direkt an die Kopfzeile an.
  document.getElementById('view-create-module')?.classList.add('editor-doc-mode');
}

export function mountDocSpecEditor(parent, { name, label, value }) {
  const root = document.createElement('div');
  root.className = 'form-group ds-editor';
  root.innerHTML = `
    <div class="ds-editor-header hint" hidden></div>
    <div class="ds-editor-included hint" hidden></div>
    <div class="ds-editor-panes">
      <div class="ds-editor-left">
        <div class="ds-mode admin-tabs">
          <button type="button" class="admin-tab" data-mode="visual">✏️ Bearbeiten</button>
          <button type="button" class="admin-tab" data-mode="markdown">Ⓜ Markdown</button>
          <button type="button" class="admin-tab" data-mode="yaml">⌨ YAML</button>
          <button type="button" class="btn btn-secondary btn-sm ds-import-odt" title="Writer- oder Word-Dokument (.odt, .docx), Folien (.odp, .pptx), PDF oder Jupyter-Notebook (.ipynb, mit seinen Bildern) übernehmen" style="margin-left: auto;">📄 Übernehmen…</button>
        </div>
        <div class="ds-preview-bar">
          <button type="button" class="btn btn-secondary btn-sm ds-print-menu" title="Arbeitsblatt oder Lösung als PDF oder .odt – Quizze mit Druckfassung oder nur als QR-Code">🖨 Drucken…</button>
          <span class="ds-preview-pages hint"></span>
        </div>
        <div class="ds-editor-status hint"></div>
        <div class="ds-pm-box"></div>
        <div class="ds-ybar" hidden>
          <select class="ds-yinsert" title="Baustein hinter dem Block einfügen, in dem die Schreibmarke steht">
            <option value="">➕ Einfügen …</option><option value="karo">Schreibfeld (Karo, Linien)</option><option value="quiz">🧩 Quiz aus dem Lernnotizbuch</option><option value="solution">Lösung</option>
            <option value="formula">Formel</option><option value="code">Code</option><option value="table">Tabelle</option>
            <option value="box">Kasten</option><option value="spacer">Platz (unsichtbar)</option><option value="pagebreak">Seitenumbruch</option>
          </select>
          <span class="hint">Enter rückt passend ein, Tab / Umschalt+Tab rücken markierte Zeilen, eingefügter Text passt sich der Einrückung an.</span>
        </div>
        <textarea class="ds-yaml" spellcheck="false" aria-label="Inhalt als YAML"></textarea>
        <textarea class="ds-yaml ds-markdown" spellcheck="false" aria-label="Inhalt als Markdown" hidden></textarea>
      </div>
      <div class="ds-editor-right">
        <div class="ds-preview module-description-content"></div>
      </div>
    </div>
    <div class="ds-editor-errors" role="status"></div>
    <input type="hidden" name="${escapeHtml(name)}">`;
  parent.appendChild(root);

  // Die Reiter wandern in die Kopfzeile (adoptModuleHeader) – deshalb hier einmal festhalten.
  const modeButtons = [...root.querySelectorAll('.ds-mode [data-mode]')];
  const textarea = root.querySelector('.ds-yaml');
  const preview = root.querySelector('.ds-preview');
  const errorsEl = root.querySelector('.ds-editor-errors');
  const hidden = root.querySelector('input[type="hidden"]');
  const status = root.querySelector('.ds-editor-status');
  const showSolutions = document.getElementById('moduleShowSolutions') || root.querySelector('.ds-show-solutions');
  const headerEl = root.querySelector('.ds-editor-header');
  const titleInput = document.getElementById('moduleTitle');
  const moduleId = moduleSource();

  // Quelle eingebundener Dokumente: sagen, wo sie überall steht – Änderungen hier kommen dort an (Stufe C).
  void (async () => {
    const st = await fetchIncludeStatus(topicSource());
    const used = st?.usedIn || [];
    const el = root.querySelector('.ds-editor-included');
    if (!used.length || !el) return;
    el.hidden = false;
    el.innerHTML = `🔗 Eingebunden in ${used.map((u) => `„${escapeHtml(u.title || 'Lernthema')}“${u.exam ? ' (Klassenarbeit)' : ''}`).join(', ')} – Änderungen kommen dort beim Speichern an${used.some((u) => u.exam) ? '; zugewiesene Klassenarbeiten behalten ihren Stand, bis du dort übernimmst' : ''}.`;
  })();

  // Platz im Notebook: Nummer, Kopfzeile, Verweisziele (nur für gespeicherte Module).
  let ctx = null;
  let contextRetry = 0;
  let contextTries = 0;
  /** {{PUNKTE}}: Summe der Aufgabenpunkte, wie sie in die Kopfzeile kommt. */
  const pointsText = () => {
    const total = docPointsTotal(spec || {});
    return total > 0 ? String(total).replace('.', ',') : '';
  };

  // ---- Seitenrechnung (lm-editor page-map.js): eine Karte für Bearbeitungsfeld, Vorschau und Kopfzeile ----
  let pageMap = null;
  let pageMapTimer = 0;
  let pageMapRun = 0;
  let lastPoints = null;
  const schedulePageMap = () => { clearTimeout(pageMapTimer); pageMapTimer = setTimeout(runPageMap, 500); };
  const runPageMap = async () => {
    const run = ++pageMapRun;
    if (!spec || !ctx?.page?.measured) { pageMap = null; showPageMap(); return; }
    let map = null;
    try { map = await computePageMap(spec, ctx.page, { refs: ctx.refs || undefined }); } catch (_) { map = null; }
    if (run !== pageMapRun) return;
    pageMap = map;
    showPageMap();
    // Punkte geändert: Kopfzeile dieses Dokuments neu messen lassen.
    const pts = pointsText();
    if (lastPoints !== null && pts !== lastPoints) loadContext();
    lastPoints = pts;
  };
  const showPageMap = () => {
    try { pm?.markPageStarts?.(pageMap); } catch (_) { /* Editor noch nicht bereit */ }
    decoratePreview();
    void showTemplateHead();
  };
  const loadContext = async () => {
    // Neues Dokument: nur die Seite einer ausdrücklich gewählten Vorlage.
    if (!moduleId && !templateSelect?.value) {
      if (ctx) {
        ctx = null;
        if (spec) delete spec.orientation;
        update();
      }
      return;
    }
    try {
      const res = await fetch('/api/worksheets/context', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token() ? { Authorization: `Bearer ${token()}` } : {}) },
        // Vorlage aus dem Feld darüber, auch ungespeichert ('' = wie im Ordner).
        // meta.PUNKTE: Die Kopfzeile dieses Dokuments wird mit ihren Punkten gemessen (Seitenrechnung).
        body: JSON.stringify({ moduleId, title: titleInput?.value.trim() || '', templateId: templateSelect ? templateSelect.value : undefined, meta: { PUNKTE: pointsText() } }),
      });
      if (!res.ok) return;
      ctx = await res.json();
      // Messung der Vorlage bzw. dieser Kopfzeile läuft noch im Hintergrund: gleich noch einmal fragen.
      clearTimeout(contextRetry);
      if ((ctx.page && (!ctx.page.measured || ctx.page.headPending)) && contextTries++ < 6) contextRetry = setTimeout(loadContext, 3000);
      else if (ctx.page?.measured && !ctx.page.headPending) contextTries = 0;
      schedulePageMap();
      headerEl.hidden = !ctx.header;
      headerEl.textContent = ctx.header ? `Kopfzeile im Druck: ${ctx.header}` : '';
      headerEl.title = headerEl.textContent; // in der Kopfzeile gekürzt – voller Text beim Darüberfahren
      update();
      void showTemplateHead();
    } catch (_) { /* ohne Kontext bleibt die Vorschau ohne Nummern */ }
  };
  // Andere Vorlage: andere Seite (A4 quer …) – Blatt und Umbrüche der Vorschau passen sich an.
  const templateSelect = root.closest('form')?.querySelector('select[name="content_templateId"]') || document.querySelector('select[name="content_templateId"]');
  templateSelect?.addEventListener('change', loadContext);
  let titleTimer = null;
  titleInput?.addEventListener('input', () => { clearTimeout(titleTimer); titleTimer = setTimeout(loadContext, 600); });

  let spec = null;
  // Beispielinhalt eines neuen Dokuments, wie er im Feld steht (mit IDs) – noch unberührt?
  let starterYaml = STARTER;
  const update = () => {
    let parsed;
    try {
      parsed = yamlLoad(textarea.value) ?? { content: [] };
    } catch (err) {
      const where = err.mark ? `Zeile ${err.mark.line + 1}: ` : '';
      errorsEl.innerHTML = `<p class="ds-error">⚠️ YAML ${escapeHtml(where + (err.reason || err.message))}</p>`;
      return; // Vorschau und gespeicherter Stand bleiben beim letzten lesbaren.
    }
    // Die Vorlage entscheidet über hoch oder quer; so folgen Ansicht, Stift und .zlm (die Vorschau liest die Seite selbst).
    const landscape = ctx?.page ? ctx.page.width > ctx.page.height : (parsed.orientation ?? spec?.orientation) === 'landscape';
    if (landscape) parsed.orientation = 'landscape';
    else delete parsed.orientation;
    // Auch die Bearbeitungsfläche: Dort folgen Schreibfelder und Bilder in ganzer Breite der Vorlage.
    pm?.el.classList.toggle('ds-landscape', landscape);
    pm?.el.classList.toggle('lm-landscape', landscape);
    spec = parsed;
    fitPmPaper(landscape);
    // Feste Block-IDs – an ihnen hängen die Striche der Schüler. Neue Blöcke
    // bekommen ihre ID ins YAML, sobald dort niemand tippt (sonst beim Verlassen).
    if (document.activeElement !== textarea && ensureBlockIds(spec)) textarea.value = toYaml(spec);
    hidden.value = JSON.stringify(spec);
    const errors = validateDocSpec(spec);
    const missing = ctx?.refs ? docRefSlugs(spec).filter((s) => !ctx.refs[s]) : [];
    errorsEl.innerHTML = errors.map((e) => `<p class="ds-error">⚠️ ${escapeHtml(e)}</p>`).join('')
      + (missing.length ? `<p class="ds-error">⚠️ Verweis auf fehlende Blätter: ${escapeHtml(missing.join(', '))}</p>` : '');
    renderPreview();
    schedulePageMap();
    // Punkte geändert? Dann die Kopfzeile neu (sonst nichts). Später: showTemplateHead steht weiter unten.
    queueMicrotask(() => { void showTemplateHead(); });
  };

  // Vorschau auf einem A4-Blatt wie im Stift-Editor, mit den Seitenumbrüchen
  // (page-breaks.js) – verkleinert auf die Breite der Spalte.
  const pagesEl = root.querySelector('.ds-preview-pages');
  let sheetWrap = null;
  const fitSheet = () => {
    if (!sheetWrap) return;
    const sheet = sheetWrap.firstElementChild;
    const room = preview.clientWidth - parseFloat(getComputedStyle(preview).paddingLeft) - parseFloat(getComputedStyle(preview).paddingRight);
    // offsetWidth: Breite des Blatts ohne Zoom.
    const width = sheet.offsetWidth;
    if (room > 0 && width > 0) sheetWrap.style.zoom = String(Math.min(1, room / width));
  };
  let unmeasured = false;
  const measurePages = (top = preview.scrollTop) => {
    if (!sheetWrap?.isConnected) return;
    sheetWrap.style.zoom = '1';
    const sheet = sheetWrap.firstElementChild;
    // Noch verborgen (Reiter, Einklappen): messen, sobald die Spalte sichtbar wird.
    unmeasured = !sheet.offsetHeight;
    const page = ctx?.page;
    // Mit gemessener Vorlage zeigt die Vorschau die Seitenkarte (decoratePreview), sonst die alte Schätzung.
    const pages = page?.measured ? (pageMap?.pages || 1) : markPageBreaks(sheet, page
      ? { bodyCm: page.height - page.margin.top - page.margin.bottom - (page.header || 0) - (page.footer || 0) }
      : { landscape: sheet.classList.contains('lm-landscape') });
    measuredShape = sheet.offsetHeight / (sheet.offsetWidth || 1);
    pagesEl.textContent = `${sheet.classList.contains('lm-landscape') ? 'A4 quer' : 'A4'} · ${pages} ${pages === 1 ? 'Seite' : 'Seiten'}${page?.measured ? (pageMap ? ' (wie im Druck)' : ' (wird berechnet …)') : ' (Umbrüche ungefähr wie im Druck)'}`;
    fitSheet();
    preview.scrollTop = top;
  };
  // Höhe zu Breite des Blatts beim letzten Messen – bleibt beim Verkleinern gleich.
  let measuredShape = 0;
  let sheetObserver = null;
  let measureTimer = null;
  const remeasure = () => { clearTimeout(measureTimer); measureTimer = setTimeout(() => measurePages(), 150); };
  const renderPreview = () => {
    if (!spec) return;
    const top = preview.scrollTop;
    sheetWrap = document.createElement('div');
    sheetWrap.className = 'ds-sheet-wrap';
    // Seite der Druckvorlage (Server, /api/worksheets/context): Größe, Ränder, Kopfzeile –
    // ohne sie (neues Dokument) A4 nach paper.css.
    const page = ctx?.page;
    const pageStyle = page
      ? ` style="width:${page.width}cm;min-height:${page.height}cm;padding:${page.margin.top + (page.header || 0)}cm ${page.margin.right}cm ${page.margin.bottom + (page.footer || 0)}cm ${page.margin.left}cm"` : '';
    sheetWrap.innerHTML = `<div class="lm-paper${(page ? page.width > page.height : spec.orientation === 'landscape') ? ' lm-landscape' : ''}"${pageStyle}>${renderDocSpecHtml(spec, { showSolutions: !!showSolutions?.checked, showPageBreaks: true, blockIds: true, refs: ctx?.refs || undefined })}</div>`;
    // Gemessene Vorlage: Blatt wie im Druck (Schrift, Abstände, Beginn des Textes).
    areaVars(sheetWrap.firstElementChild, page);
    if (page?.measured) {
      applyMeasuredStyles(sheetWrap.firstElementChild, page.measured);
      sheetWrap.firstElementChild.style.paddingTop = `${page.measured.bodyTopCm}cm`;
    }
    preview.replaceChildren(sheetWrap);
    measurePages(top);
    decoratePreview();
    // Bilder (auch nachgeladene oder ersetzte), Schriften, Formeln: Ändert sich
    // die Höhe des Blatts, verschieben sich die Umbrüche – neu messen.
    sheetObserver?.disconnect();
    const sheet = sheetWrap.firstElementChild;
    sheetObserver = new ResizeObserver(() => {
      if (Math.abs(sheet.offsetHeight / (sheet.offsetWidth || 1) - measuredShape) > 0.002) remeasure();
    });
    sheetObserver.observe(sheet);
  };
  /** Seitenwechsel der Karte in der Vorschau: an Baustein bzw. Absatz, mitten darin mit --lm-page-at. */
  const decoratePreview = () => {
    const sheet = sheetWrap?.firstElementChild;
    if (!sheet || !ctx?.page?.measured) return;
    sheet.querySelectorAll('[data-page-start]').forEach((el) => { el.removeAttribute('data-page-start'); el.style.removeProperty('--lm-page-at'); });
    sheet.querySelectorAll('.ds-pagebreak [data-page]').forEach((el) => el.removeAttribute('data-page'));
    const seen = new Set();
    for (const b of pageMap?.breaks || []) {
      const key = `${b.id}#${b.para || 0}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const wrap = sheet.querySelector(`.ds-b[data-bid="${CSS.escape(b.id)}"]`);
      if (!wrap) continue;
      const prev = wrap.previousElementSibling;
      if (!(b.at > 0) && prev?.dataset?.btype === 'pagebreak') { prev.querySelector('.ds-pagebreak span')?.setAttribute('data-page', String(b.page)); continue; }
      const el = b.para !== undefined ? (wrap.querySelectorAll('p')[b.para] || wrap) : wrap;
      el.setAttribute('data-page-start', String(b.page));
      if (b.at > 0) el.style.setProperty('--lm-page-at', `${(b.at * 100).toFixed(2)}%`);
    }
    // Bereiche hoch/quer: ihre Seiten an der Beschriftung.
    sheet.querySelectorAll(':scope > .docspec > .ds-b[data-btype="orientation"]').forEach((w) => {
      const label = areaPagesLabel(pageMap, w.dataset.bid);
      const area = w.querySelector('.ds-orientation');
      if (label) area?.setAttribute('data-pages', label); else area?.removeAttribute('data-pages');
    });
    pagesEl.textContent = pagesEl.textContent.replace(/· \d+ Seiten? \((wie im Druck|wird berechnet …)\)/, `· ${pageMap?.pages || 1} ${(pageMap?.pages || 1) === 1 ? 'Seite' : 'Seiten'} (${pageMap ? 'wie im Druck' : 'wird berechnet …'})`);
  };
  // Bilder laden nach – dann verschieben sich die Umbrüche.
  preview.addEventListener('load', remeasure, true);
  new ResizeObserver(() => (unmeasured ? remeasure() : fitSheet())).observe(preview);
  document.fonts?.ready.then(remeasure).catch(() => {});

  let timer = null;
  textarea.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(update, 250); });
  textarea.addEventListener('blur', () => { clearTimeout(timer); update(); });
  // YAML lebt von Einrückung (yaml-edit.js): Tab rückt ein statt das Feld
  // zu verlassen, Enter übernimmt die Einrückung, Eingefügtes passt sich an.
  const replaceYaml = (text, start, end = start) => {
    textarea.value = text;
    textarea.setSelectionRange(start, end);
    textarea.dispatchEvent(new Event('input'));
  };
  textarea.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    const { selectionStart: a, selectionEnd: b, value } = textarea;
    if (e.key === 'Tab') {
      e.preventDefault();
      if (a === b && !e.shiftKey) {
        textarea.setRangeText('  ', a, b, 'end');
        textarea.dispatchEvent(new Event('input'));
        return;
      }
      const res = shiftLines(value, a, b, e.shiftKey ? -1 : 1);
      replaceYaml(res.text, a === b ? Math.max(res.start, a - 2) : res.start, a === b ? Math.max(res.start, a - 2) : res.end);
    } else if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      const line = value.slice(value.lastIndexOf('\n', a - 1) + 1, a);
      textarea.setRangeText(`\n${newlineIndent(line)}`, a, b, 'end');
      textarea.dispatchEvent(new Event('input'));
    }
  });
  textarea.addEventListener('paste', (e) => {
    const text = e.clipboardData?.getData('text/plain') || '';
    const a = textarea.selectionStart;
    const before = textarea.value.slice(textarea.value.lastIndexOf('\n', a - 1) + 1, a);
    if (!text.includes('\n') || before.trim()) return;
    e.preventDefault();
    textarea.setRangeText(reindentPaste(text, before.length), a, textarea.selectionEnd, 'end');
    textarea.dispatchEvent(new Event('input'));
  });
  root.querySelector('.ds-yinsert').addEventListener('change', async (e) => {
    const what = e.target.value;
    e.target.value = '';
    if (!what) return;
    const pos = textarea.selectionStart;
    const blocks = what === 'pdf' ? await insertPdfBlocks() : [what === 'quiz' ? await pickQuiz() : what === 'table' ? await askTable() : STARTERS[what]];
    if (!blocks?.[0]) return;
    const item = yamlDump(blocks, { lineWidth: -1, noRefs: true });
    const res = insertAfterItem(textarea.value, pos, item);
    if (res) { replaceYaml(res.text, res.pos); textarea.focus(); return; }
    let current;
    try { current = yamlLoad(textarea.value) ?? {}; } catch (_) { status.textContent = 'Erst den YAML-Fehler beheben, dann einfügen.'; return; }
    if (!Array.isArray(current.content)) current.content = [];
    current.content.push(...blocks);
    replaceYaml(toYaml(current), 0);
  });
  showSolutions?.addEventListener('change', update);
  // „Arbeitsblatt | Lösung“ gilt auch beim Bearbeiten: Bei „Arbeitsblatt“ schrumpft jede Lösung auf
  // einen Balken – Antippen schaltet auf „Lösung“, dann lässt sie sich bearbeiten.
  const editSolutions = () => root.classList.toggle('ds-edit-hide-solutions', !!showSolutions && !showSolutions.checked);
  showSolutions?.addEventListener('change', editSolutions);
  editSolutions();
  const revealSolutions = () => {
    showSolutions.checked = true;
    showSolutions.dispatchEvent(new Event('change'));
  };
  root.addEventListener('click', (e) => {
    if (!root.classList.contains('ds-edit-hide-solutions') || !e.target.closest?.('.ds-pm-surface .ds-pm-solution') || !showSolutions) return;
    revealSolutions();
  });
  // Mit den Pfeiltasten in eine ausgeblendete Lösung: zeigen, statt unsichtbar darin zu tippen.
  root.addEventListener('keyup', () => {
    if (!root.classList.contains('ds-edit-hide-solutions') || !showSolutions) return;
    const at = window.getSelection?.()?.anchorNode;
    const el = at && (at.nodeType === 1 ? at : at.parentElement);
    if (el?.closest?.('.ds-pm-surface .ds-pm-solution') && root.contains(el)) revealSolutions();
  });

  /** Übernommenes Dokument einsetzen – in beiden Reitern sichtbar. */
  const applyImported = (imported, title, warnings) => {
    textarea.value = toYaml(imported);
    if (titleInput && !titleInput.value.trim()) titleInput.value = title || '';
    update();
    if (mode === 'visual') showInSurface();
    status.innerHTML = `✅ Übernommen: ${imported.content.length} Blöcke.` + (warnings.length ? ` ${warnings.map((w) => `⚠️ ${escapeHtml(w)}`).join(' ')}` : '');
  };

  /** Darf dieses Konto PDFs übernehmen (Freischaltung 'pdfImport')? Bestimmt Knopf und Dateiauswahl. */
  const workerStatus = () => fetch('/api/worksheets/status', { headers: token() ? { Authorization: `Bearer ${token()}` } : {} }).then((r) => r.json()).catch(() => ({}));
  const importButton = root.querySelector('.ds-import-odt');
  let pdfAllowed = false;
  workerStatus().then((info) => {
    pdfAllowed = !!info.pdfImport;
    if (pdfAllowed) {
      // „PDF einfügen“ nur mit Freischaltung (hidden an <option> kennt Safari nicht).
      root.querySelectorAll('.ds-vinsert option[value="quiz"], .ds-yinsert option[value="quiz"]')
        .forEach((o) => o.after(new Option('📄 PDF an dieser Stelle', 'pdf')));
      importButton.textContent = '📄 Übernehmen…';
      importButton.title = 'Writer- oder Word-Dokument (.odt, .docx), Folien (.odp, .odg, .pptx), PDF oder Jupyter-Notebook (.ipynb, mit seinen Bildern) übernehmen';
    }
  });

  /** Wie ein PDF übernommen wird – je nach eingerichteten Diensten (GET /api/worksheets/status). */
  const askPdfMode = async () => {
    const info = await workerStatus();
    const choices = [
      { mode: 'text', label: '📝 Text mit Struktur', hint: 'Überschriften, Absätze, Listen, Tabellen, Code, Bilder – zum Weiterbearbeiten. Gut für Blätter aus Writer oder Word.', ok: !!info.configured },
      { mode: 'pages', label: '🖼 Seiten als Bilder', hint: 'Sieht genau aus wie das PDF, lässt sich aber nicht bearbeiten.', ok: !!info.configured },
      { mode: 'ai', label: '🤖 KI-Erkennung', hint: 'Trainierte Modelle auf dem Server (docling): besser bei Tabellen, Spalten und Scans, dafür langsamer.', ok: !!info.pdfAi?.ok,
        missing: info.pdfAi ? 'Der KI-Dienst (pdf-ai) antwortet gerade nicht.' : 'Auf diesem Server nicht eingerichtet (Dienst pdf-ai, siehe pdf-ai/README.md).' },
    ];
    if (!choices.some((c) => c.ok)) { status.textContent = '❌ Für PDFs ist auf diesem Server kein Dienst eingerichtet (Renderer bzw. pdf-ai).'; return null; }
    return new Promise((resolve) => {
      const overlay = document.createElement('div');
      overlay.className = 'confirm-overlay';
      overlay.innerHTML = `<div class="import-modules-card ds-pdf-dialog">
          <h3>📄 PDF übernehmen</h3>
          <div class="ds-pdf-choices">${choices.map((c) => `
            <button type="button" class="btn btn-secondary ds-pdf-choice" data-mode="${c.mode}" ${c.ok ? '' : 'disabled'}>
              <strong>${c.label}</strong><small>${escapeHtml(c.ok ? c.hint : c.missing || 'Auf diesem Server nicht eingerichtet.')}</small>
            </button>`).join('')}</div>
          ${info.pdfAi?.ok ? '<label class="ds-pdf-ocr"><input type="checkbox"> Gescanntes PDF – Text erkennen (OCR, nur KI-Erkennung)</label>' : ''}
          <p class="hint">Danach im Editor prüfen: Formeln, Karos und Lösungsfelder lassen sich aus einem PDF nur ungefähr erkennen.</p>
          <div class="confirm-actions"><button type="button" class="btn btn-secondary ds-pdf-cancel">Abbrechen</button></div>
        </div>`;
      document.body.appendChild(overlay);
      const done = (v) => { overlay.remove(); resolve(v); };
      overlay.querySelector('.ds-pdf-cancel').addEventListener('click', () => done(null));
      overlay.querySelectorAll('.ds-pdf-choice').forEach((b) => b.addEventListener('click', () => done({
        mode: b.dataset.mode, ocr: !!overlay.querySelector('.ds-pdf-ocr input')?.checked,
      })));
    });
  };

  /** Eine Datei wählen lassen (z. B. das PDF zur .xopp). */
  const pickFile = (accept) => new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.onchange = () => resolve(input.files[0] || null);
    input.click();
  });

  /**
   * Xournal++ (.xopp): Das PDF dahinter läuft durch den gewohnten Import
   * (bearbeitbar), die Striche werden die Beschriftung der Lehrkraft im
   * Stift-Editor – je Seite eine Gruppe, ungefähr an der Stelle im PDF
   * (`_pos` der Bausteine), zunächst nur für sie sichtbar.
   */
  const importXopp = async (xoppFile, pdfFile) => {
    const { readXoppFile, xoppToDocument, saveTeacherInk } = await import('./xopp-import.js');
    let xopp;
    try { xopp = await readXoppFile(xoppFile); } catch (err) { status.textContent = `❌ ${err.message}`; return; }
    const docId = documentId();
    if (!docId) { status.textContent = '❌ Die Beschriftung braucht ein Dokument – bitte das Modul neu öffnen.'; return; }
    const ask = window.appConfirm || ((m) => Promise.resolve(window.confirm(m)));
    if (xopp.needsPdf && !pdfAllowed) { status.textContent = '❌ Die .xopp beschriftet ein PDF – PDF-Import ist für dein Konto nicht freigeschaltet.'; return; }
    if (xopp.needsPdf && !pdfFile) {
      if (!(await ask(`Die .xopp beschriftet das PDF „${xopp.pdfName || '…'}“ – es steckt nicht in der .xopp-Datei.\n\nJetzt das PDF auswählen?`))) return;
      pdfFile = await pickFile('.pdf,application/pdf');
      if (!pdfFile) return;
    }
    const empty = !spec || !Array.isArray(spec.content) || !spec.content.length || textarea.value === starterYaml;
    const choice = xopp.needsPdf ? await askPdfMode() : null;
    if (xopp.needsPdf && !choice) return;
    if (!empty && !(await ask('Den bisherigen Inhalt durch das Dokument ersetzen?'))) return;
    status.textContent = choice?.mode === 'ai' ? 'KI-Erkennung läuft – das kann je Seite einige Sekunden dauern …' : 'Wird übernommen …';
    let result;
    try {
      result = await xoppToDocument(xopp, { name: xoppFile.name, pdfFile, pdf: choice });
    } catch (err) {
      status.textContent = `❌ Übernahme fehlgeschlagen: ${err.message}`;
      return;
    }
    const saved = result.stand ? await saveTeacherInk(docId, result.stand) : true;
    applyImported(result.spec, result.title, result.warnings);
    status.innerHTML += result.count
      ? (saved ? ` ✍️ ${result.count} Striche und Textfelder sind deine Beschriftung (nur für dich, je Seite eine Gruppe) – nach dem Speichern unter „✍️ Mit Stift bearbeiten“.`
        : ' ⚠️ Die Beschriftung ließ sich nicht speichern.')
      : ' (Die .xopp enthält keine Beschriftung.)';
  };

  /**
   * Jupyter-Notebook (.ipynb): Markdown wird Text, Code ausführbares Python (🐍 ▶ im Blatt). Bilder aus
   * dem Ordner daneben kommen mit, wenn sie mit ausgewählt sind (lm-editor/src/doc/ipynb.js).
   */
  const importNotebook = async (nbFile, others) => {
    const { ipynbToSpec, imageKey } = await import('../lm-editor/src/doc/ipynb.js');
    let nb;
    try { nb = JSON.parse(await nbFile.text()); } catch (_) { status.textContent = `❌ ${nbFile.name} ist kein gültiges Notebook (JSON).`; return; }
    const readData = (file) => new Promise((resolve) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result || ''));
      r.onerror = () => resolve('');
      r.readAsDataURL(file);
    });
    const images = new Map();
    for (const f of others.filter((x) => /\.(png|jpe?g|gif|webp|svg)$/i.test(x.name))) {
      let data = await readData(f);
      if (/\.svg$/i.test(f.name)) data = data.replace(/^data:[^;,]*/, 'data:image/svg+xml');
      if (data) images.set(imageKey(f.name), data);
    }
    let result;
    try { result = ipynbToSpec(nb, { images }); } catch (err) { status.textContent = `❌ ${err.message}`; return; }
    const ask = window.appConfirm || ((m) => Promise.resolve(window.confirm(m)));
    const empty = !spec || !Array.isArray(spec.content) || !spec.content.length || textarea.value === starterYaml;
    if (!empty && !(await ask('Den bisherigen Inhalt durch das Notebook ersetzen?'))) return;
    applyImported(result.spec, result.title || nbFile.name.replace(/\.ipynb$/i, ''), result.warnings);
  };

  importButton.addEventListener('click', () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true; // .xopp zusammen mit ihrem PDF
    input.accept = '.odt,.ott,.fodt,.docx,.doc,.rtf,application/vnd.oasis.opendocument.text,'
      + 'application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/msword,.xopp'
      + ',.odp,.odg,.pptx,.ppt,application/vnd.oasis.opendocument.presentation,application/vnd.oasis.opendocument.graphics,'
      + 'application/vnd.openxmlformats-officedocument.presentationml.presentation,application/vnd.ms-powerpoint'
      + (pdfAllowed ? ',.pdf,application/pdf' : '')
      // Jupyter-Notebook, dazu die Bilder aus seinem Ordner (mehrere Dateien wählen).
      + ',.ipynb,.png,.jpg,.jpeg,.gif,.webp,.svg';
    input.onchange = async () => {
      const files = [...input.files];
      const nbFile = files.find((f) => /\.ipynb$/i.test(f.name));
      if (nbFile) { await importNotebook(nbFile, files.filter((f) => f !== nbFile)); return; }
      if (files.length && files.every((f) => /\.(png|jpe?g|gif|webp|svg)$/i.test(f.name))) {
        status.textContent = 'Bilder allein lassen sich hier nicht übernehmen – zusammen mit einem Jupyter-Notebook (.ipynb) auswählen, sonst über ➕ → 🖼 Bild.';
        return;
      }
      const xoppFile = files.find((f) => /\.xopp$/i.test(f.name));
      if (xoppFile) { await importXopp(xoppFile, files.find((f) => /\.pdf$/i.test(f.name)) || null); return; }
      const file = files[0];
      if (!file) return;
      const isPdf = /\.pdf$/i.test(file.name) || file.type === 'application/pdf';
      if (isPdf && !pdfAllowed) { status.textContent = '❌ PDF-Import ist für dein Konto nicht freigeschaltet.'; return; }
      const ask = window.appConfirm || ((m) => Promise.resolve(window.confirm(m)));
      const empty = !spec || !Array.isArray(spec.content) || !spec.content.length || textarea.value === starterYaml;
      const choice = isPdf ? await askPdfMode() : null;
      if (isPdf && !choice) return;
      if (!empty && !(await ask('Den bisherigen Inhalt durch das Dokument ersetzen?'))) return;
      status.textContent = isPdf && choice.mode === 'ai' ? 'KI-Erkennung läuft – das kann je Seite einige Sekunden dauern …'
        : /\.(docx|doc|rtf|pptx|ppt)$/i.test(file.name) ? 'Datei wird mit LibreOffice umgewandelt und übernommen – das dauert einige Sekunden …'
          : 'Wird übernommen …';
      try {
        const form = new FormData();
        form.append('file', file);
        if (!isPdf && topicSource()) form.append('topicId', topicSource());
        // Probe (⚙️ Einstellungen): überlappende Bilder, Zeichnungen und Textrahmen als ein Zeichenrahmen.
        if (!isPdf && window.appSettings?.get?.()?.importLayouts) form.append('layouts', '1');
        if (isPdf) {
          form.append('mode', choice.mode);
          if (choice.ocr) form.append('ocr', 'true');
        }
        const res = await fetch(isPdf ? '/api/worksheets/import-pdf' : '/api/interchange/odt-to-html', { method: 'POST', headers: token() ? { Authorization: `Bearer ${token()}` } : {}, body: form });
        const data = await res.json();
        if (isPdf) {
          if (!res.ok || !data.spec) throw new Error(data.message || `HTTP ${res.status}`);
          applyImported(data.spec, data.title || file.name.replace(/\.pdf$/i, ''), data.warnings || []);
          return;
        }
        if (!res.ok || !data.success) throw new Error(data.message || `HTTP ${res.status}`);
        const { spec: imported, warnings } = htmlToDocSpec(data.html);
        applyImported(imported, data.title, [...(data.warnings || []), ...warnings]);
      } catch (err) {
        status.textContent = `❌ Übernahme fehlgeschlagen: ${err.message}`;
      }
    };
    input.click();
  });

  root.querySelector('.ds-print-menu').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const { openPrintDialog } = await import('./views/print-dialog.js');
    const choice = await openPrintDialog({
      heading: '🖨 Drucken',
      templateHead: true,
      extras: [{ label: '⬇ .zlm', title: 'Für den lm-editor: gespeicherter Stand mit Quizzen und Beschriftung', run: downloadZlm },
        { label: '⬇ .ipynb', title: 'Als Jupyter-Notebook: Python-Blöcke werden Code-Zellen, alles andere Markdown (Stand im Editor, auch ungespeichert)', run: downloadNotebook }],
    });
    if (choice) print(choice.output, btn, choice.quizzes, choice.templateHead);
  });

  /** Stand im Editor als Jupyter-Notebook (ipynb-export.js). */
  async function downloadNotebook() {
    update();
    if (!spec) return;
    try {
      const { downloadIpynb } = await import('./ipynb-export.js');
      const n = await downloadIpynb(spec, titleInput?.value.trim() || 'Dokument');
      status.textContent = `⬇ Jupyter-Notebook mit ${n} Code-Zelle${n === 1 ? '' : 'n'} – Quizze und Schreibfelder stehen darin nur als Hinweis.`;
    } catch (err) {
      status.textContent = `❌ .ipynb: ${err.message}`;
    }
  }

  /** Gespeichertes Dokument als .zlm – der Server packt Quizze, Bilder und die eigene Beschriftung dazu. */
  async function downloadZlm() {
    const docId = documentId();
    if (!docId) { status.textContent = '⬇ .zlm gibt es für gespeicherte Dokumente – bitte erst speichern.'; return; }
    status.textContent = '.zlm wird erstellt …';
    try {
      const res = await fetch(`/api/github-backup/zlm?id=${encodeURIComponent(docId)}`, { headers: token() ? { Authorization: `Bearer ${token()}` } : {} });
      const data = await res.json();
      if (!res.ok || !data.data) throw new Error(data.message || `HTTP ${res.status}`);
      const bytes = Uint8Array.from(atob(data.data), (c) => c.charCodeAt(0));
      downloadBlob(new Blob([bytes], { type: 'application/vnd.lm-editor.zlm+zip' }), data.fileName || 'Dokument.zlm');
      status.textContent = `⬇ ${data.fileName} – öffnet sich im lm-editor; Änderungen, die noch nicht gespeichert sind, fehlen darin.`;
    } catch (err) {
      status.textContent = `❌ .zlm: ${err.message}`;
    }
  }

  async function print(output, btn, quizzes = 'print', templateHead = true) {
    update();
    if (!spec) return;
    const errors = validateDocSpec(spec);
    if (errors.length) { status.textContent = 'Erst die markierten Fehler beheben.'; return; }
    const isPdf = output.endsWith('pdf');
    // Fenster sofort öffnen – nach dem await ließe der Popup-Blocker es nicht mehr zu.
    const win = isPdf ? window.open('', '_blank') : null;
    btn.disabled = true;
    status.textContent = 'Wird erzeugt …';
    try {
      const title = document.getElementById('moduleTitle')?.value.trim() || 'Dokument';
      // Seitenkarte (Stufe 4): Der Druck übernimmt die Umbrüche vor ganz verschobenen Bausteinen. Nur, wenn die
      // Rechnung zu diesem Druck passt: gemessene Vorlage, mit Kopfzeile, ohne Quizze (die setzt der Druck anders),
      // nicht für die Lösung – Lösungen und Code sind noch nicht kalibriert (Klassenarbeit: 11 statt 9 Seiten).
      const solution = output.startsWith('loesung');
      const hasQuiz = JSON.stringify(spec.content || []).includes('"type":"quiz"');
      let map = null;
      if (ctx?.page?.measured && templateHead !== false && !solution) {
        try { map = await computePageMap(spec, ctx.page, { refs: ctx.refs || undefined, showSolutions: solution }); } catch (_) { map = null; }
      }
      const sendSpec = map && !hasQuiz ? withPageBreaks(spec, map) : spec;
      const res = await fetch('/api/worksheets/render', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token() ? { Authorization: `Bearer ${token()}` } : {}) },
        body: JSON.stringify({ spec: sendSpec, title, output, quizzes, templateHead, kind: document.querySelector('select[name="content_kind"]')?.value,
          // Vorlage aus dem Formular – auch vor dem Speichern ('' = wie im Ordner).
          templateId: document.querySelector('select[name="content_templateId"]')?.value ?? undefined,
          ...(moduleId ? { moduleId } : {}) }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        const detail = Array.isArray(body.errors) ? ` ${body.errors.join(' · ')}` : '';
        throw new Error((body.message || `HTTP ${res.status}`) + detail);
      }
      let warnings = [];
      try { warnings = JSON.parse(decodeURIComponent(res.headers.get('X-Worksheet-Warnings') || '[]')); } catch (_) { /* ohne Hinweise */ }
      const blob = await res.blob();
      // Abgleich: Hat der Druck mehr Seiten als gerechnet, ist irgendwo eine Seite übergelaufen.
      if (map && isPdf) {
        const printed = pdfPageCount(await blob.arrayBuffer());
        if (printed && printed !== map.pages) {
          warnings.push(`Der Druck hat ${printed} statt ${map.pages} Seiten${hasQuiz ? ' (Quizze werden im Druck anders gesetzt)' : ' – die Seitenrechnung weicht hier ab, bitte als Feedback mit dem Dokument melden'}.`);
        }
      }
      if (win) {
        win.location.href = URL.createObjectURL(blob);
      } else {
        const disposition = res.headers.get('Content-Disposition') || '';
        const star = /filename\*=UTF-8''([^;]+)/i.exec(disposition);
        downloadBlob(blob, star ? decodeURIComponent(star[1]) : `${title}.odt`);
      }
      status.innerHTML = warnings.length
        ? `✅ Erzeugt – ${warnings.map((w) => `⚠️ ${escapeHtml(w)}`).join(' ')}`
        : '✅ Erzeugt';
    } catch (err) {
      win?.close();
      status.textContent = `❌ ${err.message}`;
    } finally {
      btn.disabled = false;
    }
  }

  // ---------- Bearbeiten (Tiptap-Fläche aus docspec-tiptap.js) ----------
  // Die Leiste haftet beim Scrollen unter der Kopfzeile des Modul-Editors (die selbst stehen bleibt).
  const header = root.closest('.view')?.querySelector('.editor-header') || document.querySelector('#view-create-module .editor-header');
  if (header) {
    const place = () => root.style.setProperty('--ds-sticky-top', `${Math.max(0, header.offsetHeight + (parseFloat(getComputedStyle(header).top) || 0))}px`);
    place();
    new ResizeObserver(place).observe(header);
  }
  let mode = 'yaml';
  let pm = null;
  const markdownEl = root.querySelector('.ds-markdown');
  const pmBox = root.querySelector('.ds-pm-box');
  /**
   * Bearbeitungsfläche maßstäblich: ein Blatt in der Größe der Vorlage (Breite, Ränder links
   * und rechts) – Tabellen in cm, Bilder und Zeilenumbrüche wie im Druck. Ist weniger Platz,
   * wird das ganze Blatt verkleinert (wie die Vorschau), statt nur die Breite zu stauchen.
   */
  let pmFitKey = '';
  const fitPmPaper = (landscape = pm?.el.classList.contains('lm-landscape')) => {
    const el = pm?.el;
    if (!el) return;
    const page = ctx?.page || (landscape
      ? { width: 29.7, margin: { left: 2.5, right: 2 } }
      : { width: 21, margin: { left: 2.5, right: 2 } });
    const room = pmBox.clientWidth;
    // Bereich im anderen Format (orientation): dort ist das Blatt so breit wie die gedrehte Seite (paper.css).
    const height = page.height || (landscape ? 21 : 29.7);
    const turned = (spec?.content || []).some((b) => b?.type === 'orientation' && (b.orientation === 'portrait') === landscape);
    const widest = turned ? Math.max(page.width, height) : page.width;
    const key = `${page.width}|${height}|${page.margin.left}|${page.margin.right}|${room}|${widest}`;
    if (key === pmFitKey || !room) return;
    pmFitKey = key;
    el.classList.add('ds-pm-paper');
    el.style.width = `${page.width}cm`;
    el.style.paddingLeft = `${page.margin.left}cm`;
    el.style.paddingRight = `${page.margin.right}cm`;
    el.style.setProperty('--lm-area-w', `${height}cm`);
    el.style.setProperty('--lm-ml', `${page.margin.left}cm`);
    el.style.setProperty('--lm-mr', `${page.margin.right}cm`);
    el.style.zoom = '1';
    el.style.marginLeft = '';
    el.style.marginRight = '';
    const width = el.offsetWidth * (widest / page.width);
    const zoom = width > 0 ? Math.min(1, room / width) : 1;
    if (width > 0) el.style.zoom = String(zoom);
    // Mit breiterer Querseite: Blatt und Querseite zusammen mittig (Ränder zählen im Maßstab des Blatts).
    if (widest > page.width && width > 0) {
      el.style.marginLeft = `${Math.max(0, (room - width * zoom) / 2) / zoom}px`;
      el.style.marginRight = '0';
    }
    fitHead();
  };
  if (typeof ResizeObserver === 'function') new ResizeObserver(() => fitPmPaper()).observe(pmBox);

  // Kopfzeile der Vorlage oben auf dem Blatt – wie im Stift-Editor, nur zur Ansicht. Ob sie
  // erscheint, ist die Einstellung des Kontos (⚙️, inkTemplateHead); den Streifen setzt der
  // Renderer (Blatt ohne Inhalt), neu nur, wenn sich Kopfzeile, Vorlage oder Seite ändern.
  let headBox = null;
  let headKey = '';
  let headRun = 0;
  const fitHead = () => {
    const el = pm?.el;
    if (!headBox || !el) return;
    headBox.style.width = el.style.width;
    headBox.style.zoom = el.style.zoom;
    headBox.style.marginLeft = el.style.marginLeft;
    headBox.style.marginRight = el.style.marginRight;
  };
  // Warum der Streifen fehlt: ⚠ hinter „Kopfzeile im Druck“, der Grund beim Darüberfahren.
  const headNote = (why) => {
    if (!headerEl || headerEl.hidden) return;
    const base = headerEl.textContent.replace(/ ⚠$/, '');
    headerEl.textContent = why ? `${base} ⚠` : base;
    headerEl.title = why ? `${base}\nDie Kopfzeile lässt sich gerade nicht als Bild zeigen: ${why}` : base;
  };
  const dropHead = () => {
    headBox?.remove();
    headBox = null;
    pm?.el.classList.remove('ds-with-head');
  };
  const showTemplateHead = async () => {
    const el = pm?.el;
    if (!el) return;
    const on = templateHeadDefault() && !!ctx?.header;
    // {{PUNKTE}}: Summe der Aufgabenpunkte – der Streifen wird aus einem leeren Blatt gezeichnet, also mitschicken.
    const points = pointsText();
    // „(1/N)“: das leere Blatt mit so vielen Seiten wie die Seitenkarte.
    const pages = Math.max(1, Math.min(99, pageMap?.pages || 1));
    const key = on ? JSON.stringify([ctx.header, ctx.page || null, templateSelect?.value ?? '', moduleId || '', el.classList.contains('lm-landscape'), points, pages]) : '';
    if (key === headKey) return;
    headKey = key;
    const run = ++headRun;
    if (!on) { dropHead(); return; }
    // Kurz warten: Beim Bearbeiten wechseln Seitenzahl und Punkte oft schnell – nur der letzte Stand geht an den Renderer.
    await new Promise((r) => setTimeout(r, 800));
    if (run !== headRun) return;
    try {
      const res = await fetch('/api/worksheets/render', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token() ? { Authorization: `Bearer ${token()}` } : {}) },
        body: JSON.stringify({ spec: { ...(spec || {}), content: [{ type: 'spacer', lines: 1 }, ...Array.from({ length: pages - 1 }, () => [{ type: 'pagebreak' }, { type: 'spacer', lines: 1 }]).flat()], meta: { ...(spec?.meta || {}), PUNKTE: points } }, title: titleInput?.value.trim() || 'Dokument', output: 'pdf',
          kind: document.querySelector('select[name="content_kind"]')?.value,
          templateId: templateSelect ? templateSelect.value : undefined, ...(moduleId ? { moduleId } : {}) }),
      });
      if (!res.ok) {
        const why = await res.json().then((j) => j?.message || j?.error).catch(() => '');
        throw new Error(`Renderer antwortet mit HTTP ${res.status}${why ? `: ${why}` : ''}`);
      }
      const { headStripFromPdf } = await import('../lm-editor/src/ink/template-head.js');
      const strip = await headStripFromPdf(await res.arrayBuffer());
      if (!pm?.el) return;
      // Inzwischen neu angefragt: verwerfen nur, wenn schon ein Streifen steht. Sonst erschien bei laufend neuen
      // Anfragen (Seitenzahl wechselt beim Bearbeiten) nie einer – der Renderer lieferte, das Blatt blieb leer.
      if (run !== headRun && headBox?.isConnected) return;
      if (!headBox) {
        headBox = document.createElement('div');
        headBox.className = 'ds-template-head';
        headBox.title = 'Kopfzeile der Vorlage – nur zur Ansicht (ein/aus: ⚙️ Einstellungen)';
      }
      headBox.innerHTML = `<img src="${strip.src}" alt="Kopfzeile der Vorlage" style="height:${strip.cm}cm">`;
      pm.el.before(headBox);
      pm.el.classList.add('ds-with-head');
      fitHead();
      headNote('');
    } catch (err) {
      // Ohne Streifen (Vorlage ohne Kopfzeile, Renderer nicht erreichbar): Blatt wie bisher – den Grund aber zeigen.
      if (run === headRun) { dropHead(); headNote(err?.message || String(err)); }
    }
  };
  const onSettings = () => {
    if (root.isConnected) void showTemplateHead();
    else window.removeEventListener('lm-settings', onSettings);
  };
  window.addEventListener('lm-settings', onSettings);
  // Inhalt in die Fläche – lädt sie noch, bekommt sie ihn beim Einhängen (spec).
  const showInSurface = () => { if (pm) pm.setSpec(spec || { content: [] }); };
  let vTimer = null;
  const fromVisual = () => {
    if (!pm) return; // lädt noch: Der Stand im YAML gilt.
    textarea.value = toYaml(pm.getSpec());
    update();
  };
  const syncDocumentSave = () => {
    if (mode === 'visual') fromVisual();
    else if (mode === 'markdown') {
      textarea.value = toYaml(pmToSpec(markdownToPm(markdownEl.value)));
      update();
    } else {
      update();
    }
  };
  window.addEventListener('lm-document-save-sync', syncDocumentSave);

  const setMode = (next) => {
    if (next === 'visual') {
      update();
      try { yamlLoad(textarea.value); } catch (_) { status.textContent = 'Erst den YAML-Fehler beheben, dann umschalten.'; return; }
      showInSurface();
    } else if (mode === 'visual') {
      clearTimeout(vTimer);
      fromVisual();
    }
    if (next === 'markdown') {
      update();
      markdownEl.value = pmToMarkdown(specToPm(spec || { content: [] }));
    }
    mode = next;
    pmBox.hidden = mode !== 'visual';
    markdownEl.hidden = mode !== 'markdown';
    textarea.hidden = mode !== 'yaml';
    // YAML ist für die KI und zum Kopieren gedacht: schlichtes Textfeld, kein ➕-Menü.
    root.querySelector('.ds-ybar').hidden = true;
    // ✏️ Bearbeiten sieht schon wie das Blatt aus (ds-pm-surface als lm-paper, Nummern als Objekt) – die
    // zweite Spalte mit der reinen Vorschau braucht es dort nicht, nur bei YAML/Markdown.
    root.classList.toggle('ds-editor-onepane', mode === 'visual');
    modeButtons.forEach((b) => b.classList.toggle('active', b.dataset.mode === mode));
    try { localStorage.setItem('lm_ds_mode', mode); } catch (_) { /* egal */ }
  };
  modeButtons.forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));
  // Markdown-Reiter: Tippen wirkt wie im YAML auf Vorschau und Stand.
  let mdTimer = null;
  // Aus Chats und Webseiten: Die Formatierung steckt im HTML, nicht im reinen Text.
  markdownEl.addEventListener('paste', (e) => {
    const md = pasteAsMarkdown({ text: e.clipboardData?.getData('text/plain') || '', html: e.clipboardData?.getData('text/html') || '' });
    if (md === null) return;
    e.preventDefault();
    markdownEl.setRangeText(md, markdownEl.selectionStart, markdownEl.selectionEnd, 'end');
    markdownEl.dispatchEvent(new Event('input', { bubbles: true }));
  });
  markdownEl.addEventListener('input', () => {
    clearTimeout(mdTimer);
    mdTimer = setTimeout(() => {
      const warnings = [];
      textarea.value = toYaml(pmToSpec(markdownToPm(markdownEl.value, { warnings })));
      update();
      if (warnings.length) errorsEl.innerHTML += warnings.map((w) => `<p class="ds-error">⚠️ ${escapeHtml(w)}</p>`).join('');
    }, 300);
  });

  const STARTERS = {
    karo: { type: 'karo', lines: 4 },
    solution: { type: 'solution', blocks: [{ type: 'text', text: 'Musterlösung' }] },
    formula: { type: 'formula', latex: 'U = R \\cdot I' },
    code: { type: 'code', code: '// Quelltext' },
    // Ausführbar im Blatt (▶, Pyodide) – im Druck nur der Code.
    python: { type: 'code', run: true, code: 'name = input("Wie heißt du? ")\nprint("Hallo", name)' },
    // „Platz“ ist ein unsichtbares Schreibfeld – Höhe, Breite und Muster lassen sich später ändern.
    spacer: { type: 'karo', lines: 2, pattern: 'frei' },
    pagebreak: { type: 'pagebreak' },
    // nur fürs YAML-Einfügen – im Bearbeiten-Reiter ist der Kasten Text
    box: { type: 'box', title: 'Merke', blocks: [{ type: 'text', text: '…' }] },
    // Zeichenrahmen mit einem Textfenster – der Dialog „Anordnen“ öffnet gleich.
    frame: { type: 'group', width: '12cm', ratio: 0.25, items: [{ text: 'Text', size: 11, x: 0, y: 0, w: 50, h: 30 }] },
  };
  /**
   * 🔗 Kurzlink (views/short-link-dialog.js über window.appShortLinks): lange
   * Adresse → /k/<code>, eingefügt als Link, auf Wunsch mit QR-Code darüber.
   * `put(blocks)` setzt die Bausteine – in der alten oder der Tiptap-Fläche.
   */
  const shortLinkAllowed = () => typeof window.appShortLinks?.open === 'function';
  const askShortLink = (put) => window.appShortLinks.open({
    onInsert: async ({ short, title, qrPng }) => {
      // Eckige Klammern beendeten den Linktext – als runde.
      const label = (title || short.replace(/^https?:\/\//, '')).replace(/\[/g, '(').replace(/\]/g, ')');
      const blocks = [];
      // Kompakt wie beim Quiz im Druck: links der QR-Code (2 cm, sicher lesbar), rechts daneben der
      // Link und die Adresse zum Abtippen – passt so auch in eine Tabellenzelle.
      if (qrPng) {
        const src = window.appImages ? await window.appImages.store(qrPng, 'kurzlink-qr.png') : qrPng;
        if (src) blocks.push({ type: 'image', src, width: '2cm', float: 'left', alt: `QR-Code: ${short}` });
      }
      const bare = short.replace(/^https?:\/\//, '');
      blocks.push({ type: 'text', text: `[${label}](${short})` });
      // Als Code im Verweis: Die Adresse bleibt, wie sie ist (kein `_` als Tiefstellung).
      if (title && label !== bare) blocks.push({ type: 'text', text: `[\`${bare}\`](${short})` });
      put(blocks);
    },
  });
  const pickQuiz = () => pickQuizFrom(topicModules(), moduleSource(), topicSource());

  /** PDF wählen und in Bausteine umwandeln – zum Einfügen an der Schreibmarke. */
  const insertPdfBlocks = async () => {
    try {
      const res = await pickPdfBlocks({ onBusy: (text) => { status.textContent = text; }, topicId: topicSource() });
      if (!res) return null;
      status.innerHTML = `✅ „${escapeHtml(res.name)}“ eingefügt: ${res.blocks.length} Blöcke.` + res.warnings.map((w) => ` ⚠️ ${escapeHtml(w)}`).join('');
      return res.blocks;
    } catch (err) {
      status.textContent = `❌ PDF einfügen: ${err.message}`;
      return null;
    }
  };

  /** Dialog für einen Baustein der Fläche: `apply(next)`, `remove()`. */
  const openBlockDialog = (start, { apply, remove, yaml = false }) => {
    // Labor: Vorgabe im Labor selbst einstellen; „Als YAML“ für alles Übrige (Festlegen, Werte von Hand).
    if (start?.type === 'lab' && !yaml) {
      import('../lm-editor/src/labs/labs.js')
        .then(({ openLabDialog }) => openLabDialog(start, { extras: [
          { label: 'Entfernen', action: 'remove', danger: true },
          { label: 'Als YAML …', action: 'yaml', title: 'Vorgabe als Text bearbeiten (alle Einstellungen)' },
        ] }))
        .then((res) => {
          if (!res) return;
          if (res.action === 'remove') remove();
          else if (res.action === 'yaml') openBlockDialog(res.block, { apply, remove, yaml: true });
          else apply(res);
        });
      return;
    }
    let block = start;
    // Alter „Platz“: wird zum unsichtbaren Schreibfeld (gleiche Höhe ungefähr: eine Zeile ≈ 0,5 cm).
    if (block.type === 'spacer') block = { ...(block.id ? { id: block.id } : {}), type: 'karo', lines: Number.isInteger(block.lines) ? block.lines : 3, pattern: 'frei' };
    // Formel in StarMath: beim Bearbeiten in LaTeX umschreiben – gelingt das nicht, bleibt sie StarMath (YAML).
    let fromStarMath = false;
    if (block.type === 'formula' && !block.latex && typeof block.math === 'string') {
      try {
        const { math, ...rest } = block;
        block = { ...rest, latex: starmathToLatex(math) };
        fromStarMath = true;
      } catch (_) { /* bleibt StarMath */ }
    }
    const isFormula = block.type === 'formula' && typeof block.latex === 'string';
    let fxError = ''; // MathML, das sich nicht lesen lässt – dann wird nicht übernommen
    const overlay = document.createElement('div');
    overlay.className = 'confirm-overlay';
    // Schreibfeld: Höhe, Breite und Muster als Felder – sie schreiben ins YAML darunter.
    // Quiz: Größe im Blatt (A− / A+ beim Ansehen stellt jeder für sich nach).
    const quizSize = block.type === 'quiz' ? `<div class="ds-field-form">
        <label>Größe im Blatt <select class="ds-q-scale">${[0.2, 0.25, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.25, 1.5].map((v) => `<option value="${v}">${Math.round(v * 100)} %</option>`).join('')}</select></label>
        <span class="hint">Vorgabe für alle; mit A− / A+ am Quiz stellt jeder selbst nach.</span>
      </div>` : '';
    const field = block.type === 'karo' ? `<div class="ds-field-form">
        <label>Höhe <input type="number" class="ds-f-h" min="0.5" max="30" step="0.5"> cm</label>
        <label>Breite <input type="number" class="ds-f-w" min="1" max="${KARO_MAX_WIDTH_CM}" step="0.5" placeholder="ganz"> cm</label>
        <label>Muster <select class="ds-f-p"><option value="karo">▦ Karo</option><option value="linien">☰ Linien</option><option value="leer">▢ Leer (Rahmen)</option><option value="frei">◌ Unsichtbar (nur Platz)</option></select></label>
      </div>` : '';
    // Formel: LaTeX mit Vorschau, Lage; das YAML darunter folgt.
    const formula = isFormula ? `<div class="ds-field-form ds-formula-form">
        <label class="ds-fx-label">Formel <select class="ds-fx-mode" title="Gespeichert wird immer LaTeX"><option value="latex">LaTeX</option><option value="mathml">MathML</option></select>
          <textarea class="ds-fx-tex" rows="3" spellcheck="false"></textarea></label>
        <div class="ds-fx-preview docspec" aria-live="polite"></div>
        <label>Lage <select class="ds-fx-align"><option value="">mittig</option><option value="left">links</option></select></label>
        <span class="hint ds-fx-hint"></span>
      </div>` : '';
    // Code: Schriftgröße (size) – das YAML darunter bleibt offen, dort steht der Code.
    const codeSize = block.type === 'code' ? `<div class="ds-field-form">
        <label>Schriftgröße <select class="ds-c-size"><option value="">Standard (${CODE_SIZE_PT} pt)</option>${CODE_SIZES.filter((v) => v !== CODE_SIZE_PT).map((v) => `<option value="${v}">${v} pt</option>`).join('')}</select></label>
        <span class="hint">Kleiner, wenn lange Zeilen in einer schmalen Spalte umbrechen – gilt in der Ansicht und im Druck.</span>
      </div>` : '';
    overlay.innerHTML = `<form class="import-modules-card ds-widget-dialog">
        <h3>${block.type === 'karo' ? 'Schreibfeld' : block.type === 'quiz' ? 'Quiz' : isFormula ? 'Formel' : block.type === 'code' ? 'Code' : 'Baustein'} bearbeiten</h3>
        ${field}${quizSize}${formula}${codeSize}
        ${field || quizSize || formula ? '<details class="ds-field-yaml"><summary>Als YAML</summary><textarea class="ds-yaml" rows="6" spellcheck="false"></textarea></details>'
          : '<textarea class="ds-yaml" rows="12" spellcheck="false"></textarea>'}
        <p class="ds-error"></p>
        <div class="confirm-actions">
          <button type="submit" class="btn btn-primary">Übernehmen</button>
          <button type="button" class="btn btn-danger ds-w-del">Entfernen</button>
          <button type="button" class="btn btn-secondary ds-w-cancel">Abbrechen</button>
        </div></form>`;
    document.body.appendChild(overlay);
    // Das YAML-Feld – nicht einfach das erste Textfeld: Bei Formeln steht das Formelfeld davor.
    const ta = overlay.querySelector('textarea.ds-yaml');
    ta.value = yamlDump(block, { lineWidth: -1, noRefs: true });
    if (block.type === 'karo') {
      const [h, wd, pat] = ['.ds-f-h', '.ds-f-w', '.ds-f-p'].map((sel) => overlay.querySelector(sel));
      h.value = (Number.isInteger(block.lines) ? block.lines : 4) / 2;
      wd.value = parseFloat(block.width) || '';
      pat.value = block.pattern || 'karo';
      const sync = () => {
        let cur;
        try { cur = yamlLoad(ta.value) || {}; } catch (_) { cur = { ...block }; }
        cur.lines = Math.max(1, Math.min(60, Math.round(Number(h.value) * 2) || 1));
        const cm = Math.round(Number(wd.value) * 2) / 2;
        if (cm > 0) cur.width = `${Math.min(KARO_MAX_WIDTH_CM, cm)}cm`; else delete cur.width;
        if (pat.value !== 'karo') cur.pattern = pat.value; else delete cur.pattern;
        ta.value = yamlDump(cur, { lineWidth: -1, noRefs: true });
      };
      [h, wd, pat].forEach((el) => el.addEventListener('input', sync));
      h.focus();
    } else if (block.type === 'quiz') {
      const sel = overlay.querySelector('.ds-q-scale');
      sel.value = String(typeof block.scale === 'number' ? block.scale : 1);
      sel.addEventListener('change', () => {
        let cur;
        try { cur = yamlLoad(ta.value) || {}; } catch (_) { cur = { ...block }; }
        if (Number(sel.value) === 1) delete cur.scale; else cur.scale = Number(sel.value);
        ta.value = yamlDump(cur, { lineWidth: -1, noRefs: true });
      });
      sel.focus();
    } else if (block.type === 'code') {
      const sel = overlay.querySelector('.ds-c-size');
      sel.value = CODE_SIZES.includes(block.size) && block.size !== CODE_SIZE_PT ? String(block.size) : '';
      sel.addEventListener('change', () => {
        let cur;
        try { cur = yamlLoad(ta.value) || {}; } catch (_) { cur = { ...block }; }
        if (sel.value) cur.size = Number(sel.value); else delete cur.size;
        ta.value = yamlDump(cur, { lineWidth: -1, noRefs: true });
      });
      ta.focus();
    } else if (isFormula) {
      // Eingabe in LaTeX oder MathML (Wahl je Gerät); gespeichert wird immer LaTeX.
      const [tex, align, preview, mode, hint] = ['.ds-fx-tex', '.ds-fx-align', '.ds-fx-preview', '.ds-fx-mode', '.ds-fx-hint'].map((sel) => overlay.querySelector(sel));
      let latex = block.latex;
      try { mode.value = localStorage.getItem('lm_fx_input') === 'mathml' ? 'mathml' : 'latex'; } catch (_) { mode.value = 'latex'; }
      align.value = block.align === 'left' ? 'left' : '';
      const HINTS = {
        latex: `${fromStarMath ? 'Aus StarMath umgeschrieben – gespeichert wird LaTeX. ' : ''}Schreibweise wie in LaTeX: \\frac{a}{b}, \\sqrt{x}, x^2, U_{ges}, \\cdot, \\pi, \\Omega, \\text{V}. Eingefügtes MathML wird umgewandelt.`,
        mathml: 'MathML, z. B. aus Word, LibreOffice oder einer Webseite kopiert. Gespeichert wird LaTeX – die Vorschau zeigt, was ankommt.',
      };
      const show = () => {
        if (fxError) { preview.innerHTML = `<p class="ds-error">${escapeHtml(fxError)}</p>`; return; }
        try { preview.innerHTML = `<div class="ds-formula">${latexToMathml(latex)}</div>`; }
        catch (err) { preview.innerHTML = `<p class="ds-error">${escapeHtml(err.message)}</p>`; }
      };
      const fill = () => {
        hint.textContent = HINTS[mode.value];
        tex.placeholder = mode.value === 'mathml' ? '<math><mi>I</mi><mo>=</mo><mfrac><mi>U</mi><mi>R</mi></mfrac></math>' : 'z. B. I = \\frac{U}{R}';
        tex.rows = mode.value === 'mathml' ? 5 : 3;
        if (mode.value === 'latex') { tex.value = latex; return; }
        try { tex.value = latex.trim() ? mathmlForEditing(latexToMathml(latex)) : ''; } catch (_) { tex.value = ''; }
      };
      const sync = () => {
        let cur;
        try { cur = yamlLoad(ta.value) || {}; } catch (_) { cur = { ...block }; }
        if (typeof cur !== 'object' || Array.isArray(cur)) cur = { ...block };
        cur.latex = latex;
        delete cur.math;
        if (align.value) cur.align = align.value; else delete cur.align;
        ta.value = yamlDump(cur, { lineWidth: -1, noRefs: true });
        show();
      };
      tex.addEventListener('input', () => {
        fxError = '';
        const value = tex.value;
        if (mode.value === 'mathml' || looksLikeMathml(value)) {
          if (!value.trim()) latex = '';
          else {
            try {
              latex = mathmlToLatex(value);
              // Im LaTeX-Modus eingefügtes MathML steht danach als LaTeX im Feld.
              if (mode.value === 'latex') tex.value = latex;
            } catch (err) { fxError = err.message; }
          }
        } else latex = value;
        sync();
      });
      mode.addEventListener('change', () => {
        try { localStorage.setItem('lm_fx_input', mode.value); } catch (_) { /* egal */ }
        fxError = '';
        fill();
        show();
        tex.focus();
      });
      align.addEventListener('change', sync);
      fill();
      show();
      tex.focus();
    } else ta.focus();
    const close = () => overlay.remove();
    overlay.querySelector('.ds-w-cancel').addEventListener('click', close);
    overlay.querySelector('.ds-w-del').addEventListener('click', () => { remove(); close(); });
    overlay.querySelector('form').addEventListener('submit', (ev) => {
      ev.preventDefault();
      if (fxError) { overlay.querySelector('.ds-error').textContent = `MathML: ${fxError}`; return; }
      let next;
      try { next = yamlLoad(ta.value); } catch (err) { overlay.querySelector('.ds-error').textContent = `YAML: ${err.reason || err.message}`; return; }
      // Die feste ID bleibt, auch wenn sie im YAML gelöscht wurde.
      if (block.id && next && typeof next === 'object' && next.id === undefined) next.id = block.id;
      const errs = validateDocSpec({ content: [next] });
      if (errs.length) { overlay.querySelector('.ds-error').textContent = errs.join(' · '); return; }
      apply(next);
      close();
    });
  };
  // ---- Tiptap-Fläche: Leiste und Fläche aus docspec-tiptap.js, Dialoge von hier ----
  const fullWidthCm = () => {
    const page = ctx?.page;
    return page && page.width > page.height ? Math.floor((page.width - page.margin.left - page.margin.right) * 2) / 2 : 16.5;
  };
  /** Einfügen-Menü der Fläche (➕, (+) am Rand, Rechtsklick ▸ Einfügen); Quizze des Lernthemas stehen direkt darin. */
  const QUIZ_MENU_MAX = 12;
  const pmInsertEntries = (p) => {
    const quizzes = (topicModules() || []).filter((m) => m && m.id && m.id !== moduleSource() && !m.parentId && m.type !== 'document');
    const put = (blocks) => p.insertBlocks(blocks);
    const marked = p.selectedBlock?.();
    const drawioTarget = marked && ['image', 'group'].includes(marked.block?.type) ? marked : null;
    const putAndEdit = (block) => {
      put([block]);
      const sel = p.selectedBlock();
      if (sel) void pmEditBlock(sel.block, sel.apply);
    };
    return [
      // Text zuerst: das Häufigste (z. B. zwischen zwei Bildern) – die Schreibmarke steht danach im neuen Absatz.
      { label: '¶ Text', onClick: () => put([{ type: 'text', text: '' }]) },
      { label: '📑 Inhaltsverzeichnis', onClick: () => put([{ type: 'toc' }]) },
      '-',
      ...quizzes.slice(0, QUIZ_MENU_MAX).map((m) => ({
        label: `${window.H5P_TYPES?.[m.type]?.icon || '🧩'} ${m.title || m.type}`,
        onClick: () => put([{ type: 'quiz', module: m.id, title: m.title || 'Quiz' }]),
      })),
      { label: '▦ Schreibfeld (Karo, Linien)', onClick: () => putAndEdit(STARTERS.karo) },
      { label: '🧩 Quiz aus dem Lernnotizbuch…', onClick: async () => { const b = await pickQuiz(); if (b) put([b]); } },
      // Dokument eines anderen Lernthemas an dieser Stelle (nur oben im Dokument) – gepflegt an der Quelle.
      { label: '🔗 Dokument eines Lernthemas einbinden…', title: 'z. B. Aufgaben in einer Klassenarbeit – bearbeitet wird an der Quelle', onClick: async () => { const b = await pickInclude(topicSource()); if (b) put([b]); } },
      ...(pdfAllowed ? [{ label: '📄 PDF an dieser Stelle', onClick: async () => { const b = await insertPdfBlocks(); if (b) put(b); } }] : []),
      { label: '💡 Lösung', onClick: () => put([STARTERS.solution]) },
      { label: '∑ Formel', onClick: () => putAndEdit(STARTERS.formula) },
      { label: '⌨ Code', onClick: () => put([STARTERS.code]) },
      { label: '🐍 Python (ausführbar)', onClick: () => put([STARTERS.python]) },
      { label: '🧪 E-Labore', submenu: [
        { label: '↗ Zeigerlabor', onClick: () => putAndEdit({ type: 'lab', lab: 'zeiger' }) },
        { label: '〽 Bode-Diagramm', onClick: () => putAndEdit({ type: 'lab', lab: 'bode' }) },
        { label: '⤿ Ortskurve', onClick: () => putAndEdit({ type: 'lab', lab: 'ortskurve' }) },
        { label: '& Logikschaltung', onClick: () => putAndEdit({ type: 'lab', lab: 'logik' }) },
        { label: '🎛 Regelungstechnik-Labor (Regelkreis)', onClick: () => putAndEdit({ type: 'lab', lab: 'regelkreis' }) },
        { label: '⏭ SPS-Labor (Ablaufkette)', onClick: () => putAndEdit({ type: 'lab', lab: 'sps' }) },
        { label: '🧩 SPS-Labor Pro (SCL/FUP)', onClick: () => putAndEdit({ type: 'lab', lab: 'spspro' }) },
      ] },
      { label: '💻 IT-Labore', submenu: [
        { label: '◇ Struktogramm / PAP', onClick: () => putAndEdit({ type: 'lab', lab: 'struktogramm' }) },
        { label: '🗄 SQL-Labor (Datenbank abfragen)', onClick: () => putAndEdit({ type: 'lab', lab: 'sql' }) },
        { label: '🐍 Code-Labor Python (mit Tests)', onClick: () => putAndEdit({ type: 'lab', lab: 'code', preset: { lang: 'python', code: '' } }) },
        { label: 'JS Code-Labor JavaScript (mit Tests)', onClick: () => putAndEdit({ type: 'lab', lab: 'code', preset: { lang: 'javascript', code: '' } }) },
        { label: '📟 ESP32-Labor (Arduino-C++, Carrier-Board)', onClick: () => putAndEdit({ type: 'lab', lab: 'esp32' }) },
      ] },
      { label: '✍ Antwortfelder (bewertet die Lehrkraft)', submenu: [
        { label: '✍ Textantwort', onClick: () => putAndEdit({ type: 'lab', lab: 'antwort', preset: { format: 'text', lines: 4 } }) },
        { label: '🔑 Relationenmodell (PK/FK markieren)', onClick: () => putAndEdit({ type: 'lab', lab: 'antwort', preset: { format: 'relation', lines: 5 } }) },
        { label: '⌨ Code-Antwort', onClick: () => putAndEdit({ type: 'lab', lab: 'antwort', preset: { format: 'code', lines: 6 } }) },
        { label: '📐 Zeichnung (draw.io)', onClick: () => putAndEdit({ type: 'lab', lab: 'zeichnung' }) },
      ] },
      { label: '▤ Tabelle…', onClick: async () => { const block = await askTable(); if (block) put([block]); } },
      { label: '▢ Kasten', onClick: () => put([STARTERS.box]) },
      { label: '▥ Spalten (nebeneinander)', onClick: () => put([{ type: 'columns', blocks: [{ type: 'column', blocks: [{ type: 'text', text: 'links …' }] }, { type: 'column', blocks: [{ type: 'text', text: 'rechts …' }] }] }]) },
      { label: '◌ Platz (unsichtbar)', onClick: () => putAndEdit(STARTERS.spacer) },
      { label: '⤓ Seitenumbruch', onClick: () => put([STARTERS.pagebreak]) },
      // Bereich im anderen Seitenformat (eigene Seiten, gleiche Kopf-/Fußzeile) – im Querformat-Blatt hoch.
      Number(fullWidthCm()) > 20
        ? { label: '⟲ Hochformat-Bereich', title: 'Eigene Seiten im Hochformat, gleiche Kopf- und Fußzeile', onClick: () => p.insertArea('portrait') }
        : { label: '⟲ Querformat-Bereich', title: 'Eigene Seiten im Querformat, gleiche Kopf- und Fußzeile', onClick: () => p.insertArea('landscape') },
      { label: '🖼 Bild…', onClick: () => pickImageFile().then((b) => { if (b) put([b]); }) },
      // Ist ein Bild oder Zeichenrahmen markiert: ihn bearbeiten (wie im Kontextmenü) – die Einträge darunter legen
      // immer eine neue, leere Zeichnung an.
      ...(window.lmDrawio?.url && drawioTarget ? [{
        label: drawioTarget.block.type === 'group' ? '📐 Markierten Zeichenrahmen in draw.io bearbeiten…' : '📐 Markierte Grafik in draw.io bearbeiten…',
        onClick: async () => {
          const { drawioToBlock, drawioGroupToBlock } = await import('../lm-editor/src/editor/drawio.js');
          const page = { landscape: Number(fullWidthCm()) > 20 };
          if (drawioTarget.block.type === 'group') {
            const next = await drawioGroupToBlock(drawioTarget.block, { page });
            if (next) drawioTarget.apply(next);
            return;
          }
          const next = await drawioToBlock([drawioTarget.block], { page });
          // Die .odg (🖍 In Draw bearbeiten) passt danach nicht mehr dazu.
          if (next) { const { source, ...rest } = drawioTarget.block; drawioTarget.apply({ ...rest, ...next }); }
        },
      }] : []),
      // Grafikbereich: neue Zeichnung im Vollbild mit draw.io (lm-editor/src/editor/drawio.js), nur mit eigenem draw.io.
      ...(window.lmDrawio?.url ? [{ label: '📐 Neue Grafik zeichnen (draw.io)…', onClick: async () => {
        const { drawioToBlock } = await import('../lm-editor/src/editor/drawio.js');
        const next = await drawioToBlock([], { page: { landscape: Number(fullWidthCm()) > 20 } });
        if (next) put([{ type: 'image', align: 'center', alt: 'Grafik', ...next }]);
      } }, { label: '📐 Neuer Zeichenrahmen in draw.io (Grafik + Text)…', onClick: async () => {
        // Wie „Grafik zeichnen“, aber Textfelder auf der Ebene „Text (Dokument)“ bleiben Dokumenttext.
        const { drawioGroupToBlock } = await import('../lm-editor/src/editor/drawio.js');
        const next = await drawioGroupToBlock({ type: 'group', width: `${fullWidthCm()}cm`, ratio: 0.5, align: 'center', items: [] },
          { page: { landscape: Number(fullWidthCm()) > 20 }, lockText: false });
        if (next) put([next]);
      } }] : []),
      ...(typeof window.openImageComposer === 'function' ? [{ label: '🧩 Bilder zusammenstellen…', onClick: async () => {
        const composed = await window.openImageComposer();
        if (!composed) return;
        const src = window.appImages ? await window.appImages.store(composed, 'zusammenstellung.png') : composed;
        put([{ type: 'image', src, width: '16.5cm' }]);
      } }] : []),
      { label: '▭ Zeichenrahmen (Bilder und Textfenster, fest)', onClick: () => putAndEdit(STARTERS.frame) },
      ...(shortLinkAllowed() ? [{ label: '🔗 Kurzlink (lange Adresse, mit QR-Code)…', onClick: () => askShortLink(put) }] : []),
    ];
  };
  /** Bilddatei wählen: über dieselbe Ablage wie der alte Editor, sonst als data:-Adresse. */
  const pickImageFile = () => new Promise((resolve) => {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/png,image/jpeg,image/gif,image/webp,image/svg+xml,.svg' });
    input.onchange = () => { if (input.files?.[0]) void imageFromFile(input.files[0]).then(resolve); else resolve(null); };
    input.click();
  });
  /** Datei → Bild-Baustein, abgelegt wie im alten Editor (große Fotos werden verkleinert). */
  const imageFromFile = async (file) => {
    try {
      const stored = window.appImageStore ? await window.appImageStore(file) : null;
      const src = stored?.src || await new Promise((ok, no) => {
        const reader = new FileReader();
        reader.onload = () => ok(String(reader.result));
        reader.onerror = no;
        reader.readAsDataURL(file);
      });
      // Zugeschnittene Zeichnung (SVG aus Draw): in ihrer echten Größe, höchstens Satzbreite.
      const cm = Number(stored?.widthCm);
      const width = cm > 0 ? `${Math.round(Math.max(1, Math.min(Number(fullWidthCm()) || 16.5, cm)) * 10) / 10}cm` : '12cm';
      return { type: 'image', src, width, alt: (file.name || '').replace(/\.[^.]+$/, '') };
    } catch (err) {
      status.textContent = `❌ Bild: ${err.message}`;
      return null;
    }
  };
  /** Baustein aus der Tiptap-Fläche bearbeiten: Zeichenrahmen über Anordnen, sonst der Dialog. */
  const pmEditBlock = async (block, apply) => {
    if (block.type === 'group') {
      const res = await arrangeGroup(block);
      if (res) apply(res.ungroup || [res.block, ...res.extracted]);
      return;
    }
    if (block.type === 'image') {
      pmImageDialog?.(block, { apply, remove: () => apply(null) });
      return;
    }
    if (block.type === 'include') {
      openIncludeDialog(block, { apply, remove: () => apply(null), topicId: topicSource() });
      return;
    }
    openBlockDialog(block, { apply, remove: () => apply(null) });
  };
  let pmImageDialog = null;

  const initialSpec = Array.isArray(value?.content) ? structuredClone(value) : value;
  if (initialSpec !== value) stampBlockIds(initialSpec);
  textarea.value = toYaml(initialSpec);
  update();
  if (!Array.isArray(initialSpec?.content)) starterYaml = textarea.value;
  let initial = 'visual';
  try { initial = localStorage.getItem('lm_ds_mode') || 'visual'; } catch (_) { /* egal */ }
  setMode(['yaml', 'markdown'].includes(initial) ? initial : 'visual');
  {
    import('./docspec-tiptap.js').then(({ mountTiptapSurface, openImageDialog }) => {
      pmImageDialog = openImageDialog;
      pm = mountTiptapSurface(pmBox, {
        spec: spec || { content: [] },
        onChange: () => { clearTimeout(vTimer); vTimer = setTimeout(fromVisual, 300); },
        editBlock: pmEditBlock,
        insertEntries: pmInsertEntries,
        fullWidthCm,
        status: (text) => { status.textContent = text; },
        tableProps: (td) => openTableProps(td),
        imageFromFile,
        quizView,
      });
      update();
      void showTemplateHead();
    }).catch((err) => {
      // Ohne Fläche bleiben YAML und Markdown – der gespeicherte Stand ist unberührt.
      console.error(err);
      status.textContent = `❌ Der Editor ließ sich nicht laden (${err.message}) – bitte die Seite neu laden. Bis dahin geht es im Reiter YAML oder Markdown.`;
    });
  }
  loadContext();
  mountInkActions();
  adoptModuleHeader(root);
  mountPythonConsole();

  /**
   * 🐍 Python im Editor testen: Steht ein ausführbarer Code-Block im Dokument, erscheint unter der
   * Fläche eine Konsole. Strg+Enter im Block (oder ▶) führt ihn aus, ▶▶ alle der Reihe nach – mit
   * gemeinsamen Variablen wie im Blatt (python/python-run.js). Gespeichert wird davon nichts.
   */
  function mountPythonConsole() {
    const ns = `editor:${moduleId || Math.random().toString(36).slice(2)}`;
    const panel = document.createElement('div');
    panel.className = 'py-console';
    panel.hidden = true;
    panel.innerHTML = `
      <div class="py-head">
        <span class="py-label">🐍 Python testen</span>
        <button type="button" class="btn btn-primary btn-sm py-run" title="Den Block an der Schreibmarke ausführen (Strg+Enter im Block)">▶ Block</button>
        <button type="button" class="btn btn-secondary btn-sm py-run-all" title="Alle ausführbaren Blöcke der Reihe nach">▶▶ Alle</button>
        <button type="button" class="btn btn-secondary btn-sm py-stop" hidden title="Anhalten – z. B. bei einer Endlosschleife">⏹ Stopp</button>
        <span class="py-status hint" aria-live="polite"></span>
        <span class="py-spacer"></span>
        <button type="button" class="py-mini py-reset" title="Variablen löschen">⟲ Neu starten</button>
        <button type="button" class="py-mini py-clear" title="Ausgabe leeren">✕ Leeren</button>
      </div>
      <pre class="py-out" hidden></pre>`;
    root.querySelector('.ds-editor-left')?.append(panel);
    const out = panel.querySelector('.py-out');
    const btnRun = panel.querySelector('.py-run');
    let lastPre = null;
    let api = null;
    const loadApi = () => (api ||= import('./python/python-run.js'));
    let view = null;
    const getView = async () => {
      const m = await loadApi();
      view ||= m.outputView({ out, status: panel.querySelector('.py-status'), btnRun, btnStop: panel.querySelector('.py-stop'), keep: true });
      return { m, view };
    };
    const visiblePres = () => [...root.querySelectorAll('.ds-surface pre.ds-code-run')].filter((el) => el.offsetParent !== null);
    // In YAML/Markdown ist die Fläche verborgen: dann aus dem Stand des Dokuments.
    const specCodes = () => {
      const codes = [];
      const walk = (blocks) => (Array.isArray(blocks) ? blocks : []).forEach((b) => {
        if (!b || typeof b !== 'object') return;
        if (b.type === 'code' && b.run === true && typeof b.code === 'string') codes.push(b.code);
        walk(b.blocks);
      });
      walk(spec?.content);
      return codes;
    };
    const preAtCursor = () => {
      const node = window.getSelection()?.anchorNode;
      const el = node && (node.nodeType === 1 ? node : node.parentElement);
      const pre = el?.closest?.('pre.ds-code-run')
        // Klassische Fläche: Code ist ein Baustein ohne Schreibmarke – der ausgewählte zählt.
        || root.querySelector('.ds-widget-selected pre.ds-code-run');
      return pre && root.contains(pre) ? pre : null;
    };
    const runOne = async (code, label) => {
      const { m, view: v } = await getView();
      panel.hidden = false;
      m.runPython(v.forRun(label), ns, code);
    };
    const runCurrent = () => {
      const pre = preAtCursor() || (lastPre && root.contains(lastPre) ? lastPre : null) || visiblePres()[0];
      const pres = visiblePres();
      if (pre) { void runOne(pre.textContent, `Block ${pres.indexOf(pre) + 1}`); return; }
      const codes = specCodes();
      if (codes.length) void runOne(codes[0], 'Block 1');
    };
    btnRun.addEventListener('mousedown', (e) => e.preventDefault()); // Schreibmarke im Block behalten
    btnRun.addEventListener('click', runCurrent);
    panel.querySelector('.py-run-all').addEventListener('click', () => {
      const pres = visiblePres();
      const codes = pres.length ? pres.map((p) => p.textContent) : specCodes();
      codes.forEach((code, i) => void runOne(code, `Block ${i + 1}`));
    });
    panel.querySelector('.py-stop').addEventListener('click', async () => (await loadApi()).stopPython());
    panel.querySelector('.py-reset').addEventListener('click', async () => {
      (await loadApi()).resetPython(ns);
      panel.querySelector('.py-status').textContent = 'Variablen gelöscht.';
    });
    panel.querySelector('.py-clear').addEventListener('click', () => { out.textContent = ''; out.hidden = true; });
    root.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey)) return;
      const pre = preAtCursor();
      if (!pre) return;
      e.preventDefault();
      e.stopPropagation();
      lastPre = pre;
      runCurrent();
    }, true);
    document.addEventListener('selectionchange', () => { const pre = preAtCursor(); if (pre) lastPre = pre; });
    // Sichtbar, sobald das Dokument einen ausführbaren Block hat.
    let queued = false;
    const sync = () => {
      queued = false;
      if (!root.isConnected) return;
      const has = visiblePres().length > 0 || specCodes().length > 0;
      if (!has && !out.childNodes.length) panel.hidden = true;
      else if (has) panel.hidden = false;
    };
    new MutationObserver(() => { if (!queued) { queued = true; requestAnimationFrame(sync); } })
      .observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'hidden'] });
    sync();
  }

  /**
   * ✍️ Mit Stift bearbeiten und 🙈 Beschriftung: nur für mich – wie in der
   * Vorschau des Moduls (lm-host.js), in der Leiste über der Vorschau. Der
   * Stift-Editor bekommt den Stand aus dem Editor; fügt er etwas ein, speichert
   * er das Modul, und der neue Stand kommt hierher zurück.
   */
  function mountInkActions() {
    if (!moduleId || !inkAllowed()) return;
    const bar = root.querySelector('.ds-preview-bar');
    const topicId = topicSource();
    const current = () => {
      const saved = topicModules().find((m) => m.id === moduleId) || { id: moduleId, type: 'document' };
      let content = saved.content || {};
      if (typeof content === 'string') { try { content = JSON.parse(content); } catch (_) { content = {}; } }
      return { ...saved, title: titleInput?.value.trim() || saved.title || '', content: { ...content, spec: spec || { content: [] } },
        // Gewählte Druckvorlage, auch ungespeichert – sonst zeigte der Stift-Editor die Kopfzeile der bisherigen.
        ...(templateSelect ? { templateChoice: templateSelect.value } : {}) };
    };
    const actions = lmHost.documentActions({
      moduleId,
      title: titleInput?.value.trim() || '',
      content: { spec },
      el: bar,
      options: {
        inkEdit: 'teacher',
        embedModule: (id) => topicModules().find((m) => m.id === id) || null,
        inkDocument: topicId ? {
          // Erst beim Klick gelesen – also mit allem, was bis dahin bearbeitet ist.
          get module() { return current(); },
          topicId,
          get modules() { return topicModules(); },
          onSaved: (saved) => {
            const next = saved?.content?.spec;
            if (!next || !Array.isArray(next.content)) return;
            textarea.value = toYaml(next);
            update();
            if (mode === 'visual') showInSurface();
          },
        } : null,
      },
    });
    for (const a of actions) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `btn ${a.primary ? 'btn-primary' : 'btn-secondary'} btn-sm ${a.className || ''}`.trim();
      btn.textContent = a.label;
      if (a.title) btn.title = a.title;
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        try { await a.onClick(); } catch (err) { btn.textContent = `⚠️ ${err.message}`; }
        btn.disabled = false;
      });
      if (a.primary) {
        bar.prepend(btn);
      } else {
        const printBtn = bar.querySelector('.ds-print-menu');
        if (printBtn) printBtn.before(btn); else pagesEl.before(btn);
      }
    }
  }
}

window.DocSpecEditor = { mount: mountDocSpecEditor, release: releaseModuleHeader };
