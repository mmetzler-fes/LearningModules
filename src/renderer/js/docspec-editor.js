/**
 * Editor für den Modultyp „Dokument“ (Feld `docspec` in content-editors.js).
 *
 * Links die Spec als YAML, rechts die Web-Ansicht, darüber der Druck über den
 * Renderer (.odt/.pdf, auch Lösungsblatt). Gespeichert wird JSON: Der
 * versteckte Input hält immer den letzten lesbaren Stand – ein Tippfehler im
 * YAML macht das Modul also nicht leer.
 *
 * content-editors.js ist ein klassisches Skript; dieses Modul hängt sich
 * deshalb an window.DocSpecEditor.
 */
import { load as yamlLoad, dump as yamlDump } from './vendor/js-yaml.js';
import { validateDocSpec, renderDocSpecHtml, docRefSlugs, KARO_MAX_WIDTH_CM, parseSlashCommand, parseUnicodeEscape, headingNumber, docPointsTotal, latexToMathml, starmathToLatex, inlineHtml, INLINE_MATH_SOURCE, CODE_SIZES, CODE_SIZE_PT } from '../lm-editor/src/doc/docspec.js';
import { downloadBlob } from './api.js';
import { escapeHtml, escapeAttr } from './utils.js';
import { htmlToDocSpec, specToEditorHtml, widgetHtml } from '../lm-editor/src/doc/docspec-html.js';
import { mathmlToLatex, mathmlForEditing, looksLikeMathml } from '../lm-editor/src/doc/mathml-latex.js';
import { ensureBlockIds, stampBlockIds } from '../lm-editor/src/doc/ids.js';
import { newlineIndent, shiftLines, reindentPaste, insertAfterItem } from './yaml-edit.js';
import { pickQuiz as pickQuizFrom } from './quiz-picker.js';
import { pickPdfBlocks } from './views/attachment-convert.js';
import { showContextMenu, penSelects } from '../lm-editor/src/util/dom.js';
import { attachTableTools, markFixedTables } from './table-tools.js';
import { attachFormatTools } from './format-tools.js';
import { openParagraphDialog } from './paragraph-dialog.js';
import { objectEntries, objectName, copyText } from './object-actions.js';
import { groupRow, ungroup, cmOf, GROUP_DEFAULT_WIDTH_CM } from '../lm-editor/src/doc/image-group.js';
import { arrangeGroup } from './image-arrange.js';
import { markPageBreaks } from '../lm-editor/src/doc/page-breaks.js';
import { computePageMap, withPageBreaks, pdfPageCount } from '../lm-editor/src/doc/page-map.js';
import { applyMeasuredStyles } from '../lm-editor/src/doc/page-layout.js';
import { lmHost } from './lm-host.js';
import { templateHeadDefault } from './views/print-dialog.js';
import { pasteAsMarkdown, pasteToEditorHtml } from '../lm-editor/src/doc/paste.js';
import { askTable } from '../lm-editor/src/editor/block-dialog.js';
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

/** Neuer Editor auf Tiptap (Freischaltung 'docEditorTiptap', Plan lm-editor 9.4)? */
// Tabelle einfügen: Raster-Dialog aus dem lm-editor (block-dialog.js), dort auch für den eigenständigen Editor.

let tiptapAllowed = () => false;
export function useTiptapAllowed(fn) {
  tiptapAllowed = fn;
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
    <div class="ds-editor-panes">
      <div class="ds-editor-left">
        <div class="ds-mode admin-tabs">
          <button type="button" class="admin-tab" data-mode="visual">✏️ Bearbeiten</button>
          <button type="button" class="admin-tab" data-mode="markdown" hidden>Ⓜ Markdown</button>
          <button type="button" class="admin-tab" data-mode="yaml">⌨ YAML</button>
          <button type="button" class="btn btn-secondary btn-sm ds-import-odt" title="Writer- oder Word-Dokument (.odt, .docx), Folien (.odp, .pptx), PDF oder Jupyter-Notebook (.ipynb, mit seinen Bildern) übernehmen" style="margin-left: auto;">📄 Übernehmen…</button>
        </div>
        <div class="ds-preview-bar">
          <button type="button" class="btn btn-secondary btn-sm ds-print-menu" title="Arbeitsblatt oder Lösung als PDF oder .odt – Quizze mit Druckfassung oder nur als QR-Code">🖨 Drucken…</button>
          <span class="ds-preview-pages hint"></span>
        </div>
        <div class="ds-editor-status hint"></div>
        <div class="ds-visual" hidden>
          <div class="ds-vtoolbar rich-text-toolbar">
            <button type="button" class="rt-btn ds-vplus" title="Einfügen: Quiz, Schreibfeld, Lösung, Formel, Bild … (auch Rechtsklick in den Text)">➕</button>
            <select class="ds-vblock" title="Absatzart">
              <option value="p">Text</option>
              <optgroup label="Mit Nummer"><option value="section">§ Abschnitt (1.)</option><option value="task">Aufgabe (1.1)</option><option value="subtask">Teilaufgabe (1.1.1)</option></optgroup>
              <optgroup label="Ohne Nummer"><option value="heading">Überschrift 1</option><option value="heading2">Überschrift 2</option><option value="heading3">Überschrift 3</option></optgroup>
              <optgroup label="Liste"><option value="ul">• Aufzählung</option><option value="ol">1. Nummerierung</option></optgroup>
              <option value="note">Hinweis</option>
            </select>
            ${[['bold', '<b>F</b>', 'Fett'], ['italic', '<i>K</i>', 'Kursiv'], ['underline', '<u>U</u>', 'Unterstrichen'], ['strikeThrough', '<s>D</s>', 'Durchgestrichen'],
              ['superscript', 'x²', 'Hochgestellt'], ['subscript', 'x₂', 'Tiefgestellt']]
              .map(([cmd, label, title]) => `<button type="button" class="rt-btn" data-cmd="${cmd}" title="${title}">${label}</button>`).join('')}
            <span class="ds-tb-sep"></span>
            ${[['size', '<span class="ds-dd-size">pt</span>', 'Schriftgröße'], ['color', '<span class="ds-dd-a">A</span>', 'Textfarbe'], ['hl', '🖍', 'Hervorheben'], ['align', '≡', 'Ausrichtung (auch Blocksatz)'],
              ['lh', '↕≡', 'Zeilenabstand'], ['ul', '•≡', 'Aufzählung: Punkt, Strich, Pfeil, Quadrat, Checkliste'], ['ol', '1≡', 'Nummerierung: 1. / a) / i.']]
              .map(([dd, label, title]) => `<button type="button" class="rt-btn ds-dd" data-dd="${dd}" title="${title}">${label}<span class="ds-dd-caret">▾</span></button>`).join('')}
            <button type="button" class="rt-btn" data-fmt="outdent" title="Einzug verkleinern">⇤|</button>
            <button type="button" class="rt-btn" data-fmt="indent" title="Einzug vergrößern">|⇥</button>
            <span class="ds-tb-sep"></span>
            <button type="button" class="rt-btn" data-cmd="createLink" title="Link">🔗</button>
            <button type="button" class="rt-btn" data-fmt="clear" title="Formatierung löschen (fett, Farbe … der Auswahl)">T̸</button>
            <span class="ds-tb-sep"></span>
            <button type="button" class="rt-btn ds-para-btn" title="Absatz: Abstand vor/nach, Einzug, Zeilenabstand, Ausrichtung">¶ Absatz …</button>
            <button type="button" class="rt-btn ds-table-btn" title="Zeile, Spalte, Zelle, Tabelle" hidden>▤ Tabelle<span class="ds-dd-caret">▾</span></button>
            <div class="ds-tablebar-slot"></div>
          </div>
          <div class="ds-surface worksheet-content lm-paper" contenteditable="true" spellcheck="true" aria-label="Inhalt bearbeiten"></div>
          <p class="hint">➕ oder Rechtsklick fügt ein (Umschalt+Rechtsklick: Menü des Browsers). Bausteine (grau) per Doppelklick bearbeiten. Lösungen folgen auf ein Karo und erscheinen im Lösungsblatt darüber.</p>
        </div>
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
    surface.classList.toggle('ds-landscape', landscape);
    surface.classList.toggle('lm-landscape', landscape);
    pm?.el.classList.toggle('ds-landscape', landscape);
    pm?.el.classList.toggle('lm-landscape', landscape);
    fitPmPaper(landscape);
    spec = parsed;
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

  // ---------- Visueller Editor ----------
  const visual = root.querySelector('.ds-visual');
  // Die Leiste haftet beim Scrollen unter der Kopfzeile des Modul-Editors (die selbst stehen bleibt).
  const header = root.closest('.view')?.querySelector('.editor-header') || document.querySelector('#view-create-module .editor-header');
  if (header) {
    const place = () => root.style.setProperty('--ds-sticky-top', `${Math.max(0, header.offsetHeight + (parseFloat(getComputedStyle(header).top) || 0))}px`);
    place();
    new ResizeObserver(place).observe(header);
  }
  const surface = root.querySelector('.ds-surface');
  const blockSelect = root.querySelector('.ds-vblock');
  let mode = 'yaml';
  let pm = null;
  let pmWanted = tiptapAllowed();
  const markdownEl = root.querySelector('.ds-markdown');
  const pmBox = pmWanted ? document.createElement('div') : null;
  if (pmBox) { pmBox.className = 'ds-pm-box'; root.querySelector('.ds-visual').after(pmBox); }
  /**
   * Bearbeitungsfläche maßstäblich: ein Blatt in der Größe der Vorlage (Breite, Ränder links
   * und rechts) – Tabellen in cm, Bilder und Zeilenumbrüche wie im Druck. Ist weniger Platz,
   * wird das ganze Blatt verkleinert (wie die Vorschau), statt nur die Breite zu stauchen.
   */
  let pmFitKey = '';
  const fitPmPaper = (landscape = pm?.el.classList.contains('lm-landscape')) => {
    const el = pm?.el;
    if (!el || !pmBox) return;
    const page = ctx?.page || (landscape
      ? { width: 29.7, margin: { left: 2.5, right: 2 } }
      : { width: 21, margin: { left: 2.5, right: 2 } });
    const room = pmBox.clientWidth;
    const key = `${page.width}|${page.margin.left}|${page.margin.right}|${room}`;
    if (key === pmFitKey || !room) return;
    pmFitKey = key;
    el.classList.add('ds-pm-paper');
    el.style.width = `${page.width}cm`;
    el.style.paddingLeft = `${page.margin.left}cm`;
    el.style.paddingRight = `${page.margin.right}cm`;
    el.style.zoom = '1';
    const width = el.offsetWidth;
    if (width > 0) el.style.zoom = String(Math.min(1, room / width));
    fitHead();
  };
  if (pmBox && typeof ResizeObserver === 'function') new ResizeObserver(() => fitPmPaper()).observe(pmBox);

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
    try {
      const res = await fetch('/api/worksheets/render', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token() ? { Authorization: `Bearer ${token()}` } : {}) },
        body: JSON.stringify({ spec: { ...(spec || {}), content: [{ type: 'spacer', lines: 1 }, ...Array.from({ length: pages - 1 }, () => [{ type: 'pagebreak' }, { type: 'spacer', lines: 1 }]).flat()], meta: { ...(spec?.meta || {}), PUNKTE: points } }, title: titleInput?.value.trim() || 'Dokument', output: 'pdf',
          kind: document.querySelector('select[name="content_kind"]')?.value,
          templateId: templateSelect ? templateSelect.value : undefined, ...(moduleId ? { moduleId } : {}) }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const { headStripFromPdf } = await import('../lm-editor/src/ink/template-head.js');
      const strip = await headStripFromPdf(await res.arrayBuffer());
      if (run !== headRun || !pm?.el) return; // inzwischen anders
      if (!headBox) {
        headBox = document.createElement('div');
        headBox.className = 'ds-template-head';
        headBox.title = 'Kopfzeile der Vorlage – nur zur Ansicht (ein/aus: ⚙️ Einstellungen)';
      }
      headBox.innerHTML = `<img src="${strip.src}" alt="Kopfzeile der Vorlage" style="height:${strip.cm}cm">`;
      pm.el.before(headBox);
      pm.el.classList.add('ds-with-head');
      fitHead();
    } catch (_) {
      // Ohne Streifen (Vorlage ohne Kopfzeile, Renderer nicht erreichbar): Blatt wie bisher.
      if (run === headRun) dropHead();
    }
  };
  const onSettings = () => {
    if (root.isConnected) void showTemplateHead();
    else window.removeEventListener('lm-settings', onSettings);
  };
  window.addEventListener('lm-settings', onSettings);
  let syncing = false;
  // Inhalt der Ansicht setzen, ohne dass er als Bearbeitung zurück ins YAML
  // fließt. Der MutationObserver meldet erst nach dem Setzen (asynchron) –
  // die anstehenden Meldungen deshalb verwerfen. Sonst schriebe er den
  // Inhalt beim Öffnen einmal um, und das Modul gälte als geändert.
  const setSurface = (html) => {
    syncing = true;
    surface.innerHTML = html;
    surfaceObserver.takeRecords();
    syncing = false;
  };
  // Tiptap-Fläche (nur mit Freischaltung), sonst die alte.
  const showInSurface = () => {
    if (pm) pm.setSpec(spec || { content: [] });
    else if (!pmWanted) setSurface(specToEditorHtml(spec || { content: [] }));
  };
  let vTimer = null;

  const fromVisual = () => {
    if (pmWanted && !pm) return; // lädt noch: Der Stand im YAML gilt.
    const next = pm ? pm.getSpec() : htmlToDocSpec(surface.innerHTML).spec;
    textarea.value = toYaml(next);
    update();
  };
  // Nummern vor Abschnitt/Aufgabe/Teilaufgabe nach jeder Änderung neu zählen (headingNumber wie in
  // Vorschau und Tiptap): Eine neu gewählte Absatzart bekommt so ihre Nummer, die folgenden zählen
  // weiter, eine Überschrift ohne Nummer verliert sie. Geschrieben wird nur, was sich ändert.
  const renumberSurface = () => {
    const counters = [0, 0, 0];
    for (const h of surface.querySelectorAll('h1, h2, h3, h4, h5, h6')) {
      if (h.closest('.ds-widget')) continue;
      const own = h.querySelector(':scope > .ds-num');
      if (!['section', 'task', 'subtask'].includes(h.dataset.ds)) { own?.remove(); continue; }
      const label = headingNumber(h.dataset.ds, counters);
      let num = own;
      if (!num) {
        num = document.createElement('span');
        num.className = 'ds-num';
        num.contentEditable = 'false';
        h.prepend(num, ' ');
      }
      if (num.textContent !== label) num.textContent = label;
    }
    // Aus einer Aufgabe wurde ein Absatz: die mitgenommene Nummer fällt weg.
    for (const n of surface.querySelectorAll('.ds-num')) {
      const h = n.parentElement;
      if (!n.closest('.ds-widget') && !(/^H[1-6]$/.test(h?.tagName) && ['section', 'task', 'subtask'].includes(h.dataset.ds))) n.remove();
    }
  };
  renumberSurface();
  const surfaceObserver = new MutationObserver(() => {
    renumberSurface();
    markFixedTables(surface); // Tabellenbreite wie in der Vorschau (alle Spalten fest → Summe)
    if (syncing || mode !== 'visual') return;
    clearTimeout(vTimer);
    vTimer = setTimeout(fromVisual, 300);
  });
  surfaceObserver.observe(surface, { childList: true, subtree: true, characterData: true, attributes: true });
  const tableTools = attachTableTools(surface, root.querySelector('.ds-tablebar-slot'), { copyObject: (t) => copyObject(t) });
  // Leiste wie in Google Docs: Farben, Ausrichtung, Zeilenabstand, Listenarten, Einzug.
  const formatTools = attachFormatTools(root.querySelector('.ds-vtoolbar'), surface, { tableTools, currentBlock: () => currentBlock() });
  const paraBtn = root.querySelector('.ds-para-btn');
  const tableBtn = root.querySelector('.ds-table-btn');
  [paraBtn, tableBtn].forEach((b) => b.addEventListener('mousedown', (e) => e.preventDefault()));
  paraBtn.addEventListener('click', () => {
    const node = window.getSelection()?.anchorNode;
    const el = node && surface.contains(node) ? (node.nodeType === 3 ? node.parentNode : node) : null;
    const target = el?.closest?.('ul, ol') || el?.closest?.('p') || currentBlock();
    if (!openParagraphDialog(target)) status.textContent = 'Absatz: Schreibmarke in einen Textabsatz oder eine Liste setzen.';
  });
  tableBtn.addEventListener('click', () => {
    const entries = tableTools.menuHere();
    if (!entries) return;
    const r = tableBtn.getBoundingClientRect();
    showContextMenu(r.left, r.bottom + 4, entries);
  });
  document.addEventListener('selectionchange', () => {
    if (mode !== 'visual') return;
    const node = document.getSelection()?.anchorNode;
    if (node && surface.contains(node)) tableBtn.hidden = !tableTools.inTable();
  });
  if (typeof window.WorksheetImageTools !== 'undefined') {
    new window.WorksheetImageTools(surface, document.createElement('input'), root.querySelector('.ds-vtoolbar'));
    // Selten gebraucht: Bild und Zusammenstellen stehen im Menü (➕, Rechtsklick), nicht in der Leiste.
    // Die Knöpfe bleiben unsichtbar da – das Menü löst sie aus.
    root.querySelectorAll('.ds-vtoolbar .rt-btn-image, .ds-vtoolbar .rt-btn-compose').forEach((b) => { b.style.display = 'none'; });
  }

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
    visual.hidden = mode !== 'visual' || !!pmWanted;
    if (pmBox) pmBox.hidden = mode !== 'visual';
    markdownEl.hidden = mode !== 'markdown';
    textarea.hidden = mode !== 'yaml';
    // YAML ist für die KI und zum Kopieren gedacht: schlichtes Textfeld, kein ➕-Menü.
    root.querySelector('.ds-ybar').hidden = true;
    // ✏️ Bearbeiten sieht schon wie das Blatt aus (ds-surface bzw. ds-pm-surface als lm-paper,
    // Nummern als Objekt) – die zweite Spalte mit der reinen Vorschau braucht es dort nicht mehr,
    // nur noch bei YAML/Markdown. Gilt für die klassische Fläche genauso wie für Tiptap.
    root.classList.toggle('ds-editor-onepane', mode === 'visual');
    selectWidget(null);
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

  /** Block-Element der Schreibmarke (direktes Kind der Fläche bzw. eines Kastens) – oder der gewählte Baustein. */
  /** Block zu einem Knoten in der Fläche (direktes Kind der Fläche bzw. eines Kastens) – oder null. */
  const blockOfNode = (node) => {
    let n = node && node.nodeType === 3 ? node.parentNode : node;
    if (!n || !surface.contains(n)) return null;
    // Blöcke stehen direkt in der Fläche, in einem Kasten oder in einer Spalte (table.ws-columns).
    const holder = (p) => p === surface || p?.classList?.contains('ws-box') || (p?.tagName === 'TD' && p.closest('table')?.classList.contains('ws-columns'));
    while (n && n !== surface && !holder(n.parentNode)) n = n.parentNode;
    return n && n !== surface ? n : null;
  };
  // Letzter Block der Schreibmarke – das ➕ oder ein Menü nimmt ihn, wenn die Auswahl inzwischen woanders steht.
  let lastBlock = null;
  const currentBlock = () => {
    if (selectedWidget && surface.contains(selectedWidget)) return selectedWidget;
    const sel = window.getSelection();
    const here = blockOfNode(sel && sel.rangeCount ? sel.getRangeAt(0).startContainer : null);
    return here || (lastBlock && surface.contains(lastBlock) ? lastBlock : null);
  };
  /**
   * Absatz in einer Tabellenzelle (direktes Kind der Zelle) – oder null.
   * `wrap`: losen Text der Zelle um die Schreibmarke erst in einen Absatz fassen.
   */
  const cellParagraph = (node, wrap = false) => {
    const el = node && node.nodeType === 3 ? node.parentNode : node;
    const td = el?.closest?.('td, th');
    if (!td || !surface.contains(td) || td.closest('table')?.classList.contains('ws-columns')) return null;
    let n = node;
    while (n !== td && n.parentNode !== td) n = n.parentNode;
    if (n !== td && n.nodeType === 1 && /^(P|H[1-6])$/.test(n.tagName)) return n;
    if (!wrap) return null;
    const isBlock = (c) => c.nodeType === 1 && /^(P|H[1-6]|UL|OL|DIV|TABLE|PRE)$/.test(c.tagName);
    if (n !== td && isBlock(n)) return null;
    // Zusammenhängender loser Text (bis zum nächsten Absatz davor und danach).
    const kids = [...td.childNodes];
    let a = n === td ? 0 : kids.indexOf(n);
    let b = n === td ? kids.length - 1 : a;
    if (n === td && kids.some(isBlock)) return null;
    while (a > 0 && !isBlock(kids[a - 1])) a--;
    while (b < kids.length - 1 && !isBlock(kids[b + 1])) b++;
    const p = document.createElement('p');
    kids[a] ? td.insertBefore(p, kids[a]) : td.append(p);
    p.append(...kids.slice(a, b + 1));
    return p;
  };
  // Letzte Auswahl in der Fläche – die Absatzart (Auswahlliste) nimmt sie, auch wenn die Liste den Fokus hat.
  let lastRange = null;
  document.addEventListener('selectionchange', () => {
    const sel = document.getSelection();
    if (mode !== 'visual' || !surface.contains(sel?.anchorNode)) return;
    lastBlock = blockOfNode(sel.anchorNode) || lastBlock;
    if (sel.rangeCount) lastRange = sel.getRangeAt(0).cloneRange();
    const anchorEl = sel.anchorNode.nodeType === 3 ? sel.anchorNode.parentNode : sel.anchorNode;
    const list = anchorEl.closest?.('ul, ol');
    if (list && surface.contains(list)) { blockSelect.value = list.tagName === 'OL' ? 'ol' : 'ul'; return; }
    const b = cellParagraph(sel.anchorNode) || currentBlock();
    const ds = b?.dataset?.ds;
    // Überschrift ohne data-ds (z. B. eingefügt aus Word) zählt wie „ohne Nummer“.
    blockSelect.value = ds === 'heading' || (!ds && /^H[1-6]$/.test(b?.tagName)) ? { H3: 'heading2', H4: 'heading3', H5: 'heading3', H6: 'heading3' }[b.tagName] || 'heading'
      : ['section', 'task', 'subtask', 'note'].includes(ds) ? ds : 'p';
  });
  // Nummer vor Abschnitt/Aufgabe/Teilaufgabe (ds-num, nicht editierbar): Klick öffnet die Absatzart –
  // sie allein entscheidet über die Nummer, eine eigene Zahl lässt sich nicht eintragen.
  surface.addEventListener('mousedown', (e) => {
    const num = e.target.closest?.('.ds-num');
    if (!num || !surface.contains(num)) return;
    e.preventDefault();
    const h = num.closest('h2, h3, h4');
    if (!h || !['section', 'task', 'subtask'].includes(h.dataset.ds)) return;
    surface.focus();
    const sel = window.getSelection();
    sel.collapse(h, h.childNodes.length);
    lastBlock = h;
    if (sel.rangeCount) lastRange = sel.getRangeAt(0).cloneRange();
    blockSelect.value = h.dataset.ds;
    blockSelect.focus();
    blockSelect.showPicker?.();
  });
  /** Absätze, für die die Absatzart gilt: alle markierten – auch in Tabellenzellen – sonst der der Schreibmarke. */
  const blocksForKind = () => {
    const range = lastRange && surface.contains(lastRange.commonAncestorContainer) ? lastRange : null;
    if (range && !range.collapsed) {
      const marked = [...surface.querySelectorAll('p, h1, h2, h3, h4, h5, h6')]
        .filter((el) => range.intersectsNode(el) && (blockOfNode(el) === el || cellParagraph(el) === el));
      if (marked.length) return marked;
    }
    const b = (range && cellParagraph(range.startContainer, true)) || currentBlock();
    return b ? [b] : [];
  };
  /** Absätze `blocks` in die Absatzart `kind` umwandeln – gibt die neuen Elemente zurück. */
  const convertBlocks = (blocks, kind) => {
    // Überschrift 1–3 ohne Nummer: h2–h4 (im YAML heading mit level 1–3).
    const tag = { p: 'p', note: 'p', section: 'h2', task: 'h3', subtask: 'h4', heading: 'h2', heading2: 'h3', heading3: 'h4' }[kind];
    const out = [];
    for (const b of blocks) {
      if (!/^(P|H[1-6]|DIV)$/.test(b.tagName) || b.classList.contains('ds-widget') || b.classList.contains('ws-box')) continue;
      const el = document.createElement(tag);
      if (kind !== 'p') el.dataset.ds = kind.replace(/^heading\d$/, 'heading');
      if (b.dataset.id) el.dataset.id = b.dataset.id;
      const inner = b.dataset.ds === 'note' && b.firstElementChild?.tagName === 'EM' ? b.firstElementChild.innerHTML : b.innerHTML;
      el.innerHTML = kind === 'note' ? `<em>${inner}</em>` : inner;
      b.replaceWith(el);
      out.push(el);
    }
    return out;
  };
  /** Auswahl wiederherstellen – über die Elemente `els` oder die zuletzt gemerkte. */
  const reselect = (els) => {
    const sel = window.getSelection();
    surface.focus();
    if (els.length === 1) sel.collapse(els[0], els[0].childNodes.length); // Schreibmarke ans Ende des Absatzes
    else if (els.length) {
      const r = document.createRange();
      r.setStart(els[0], 0);
      r.setEnd(els[els.length - 1], els[els.length - 1].childNodes.length);
      sel.removeAllRanges();
      sel.addRange(r);
    } else if (lastRange && surface.contains(lastRange.commonAncestorContainer)) {
      sel.removeAllRanges();
      sel.addRange(lastRange);
    }
    if (sel.rangeCount) lastRange = sel.getRangeAt(0).cloneRange();
    if (els.length) lastBlock = blockOfNode(els[0]) || lastBlock;
  };
  blockSelect.addEventListener('change', () => {
    const kind = blockSelect.value;
    reselect([]);
    const list = formatTools.listOfSelection();
    if (kind === 'ul' || kind === 'ol') {
      // Überschriften und Hinweise erst zu Text, dann die Liste (in Zellen auch aus losen Zeilen).
      if (!list) {
        const range = lastRange;
        const marked = range ? [...surface.querySelectorAll('p, h1, h2, h3, h4, h5, h6')]
          .filter((el) => range.intersectsNode(el) && (blockOfNode(el) === el || cellParagraph(el) === el)) : [];
        const plain = convertBlocks(marked.filter((el) => el.tagName !== 'P' || el.dataset.ds), 'p');
        if (plain.length) reselect(marked.map((el) => (el.isConnected ? el : plain.shift())));
      }
      formatTools.setList(kind === 'ol');
      blockSelect.value = kind;
      return;
    }
    // Aus einer Liste: die gewählten Listenpunkte werden Absätze, dann die Absatzart.
    if (list) {
      const paras = formatTools.unlist();
      reselect(kind === 'p' ? paras : convertBlocks(paras, kind));
    } else {
      // Die Schreibmarke bleibt im umgewandelten Absatz – sonst spränge sie
      // weg, die Liste zeigte wieder „Text“ und die nächste Wahl träfe einen anderen.
      reselect(convertBlocks(blocksForKind(), kind));
    }
    blockSelect.value = kind;
  });
  root.querySelectorAll('[data-cmd]').forEach((btn) => btn.addEventListener('mousedown', (e) => {
    e.preventDefault(); // Auswahl in der Fläche behalten
    const cmd = btn.dataset.cmd;
    // In einer Tabellenzelle richtet ⇤ ↔ ⇥ die Zelle aus (bleibt so erhalten, anders als ein Absatz darin).
    const dir = { justifyLeft: 'left', justifyCenter: 'center', justifyRight: 'right' }[cmd];
    if (dir && tableTools.align(dir)) return;
    if (cmd === 'createLink') {
      const url = window.prompt('Adresse des Links (https://…):', 'https://');
      if (url && /^(https?:\/\/|mailto:)/i.test(url)) document.execCommand('createLink', false, url);
      return;
    }
    document.execCommand(cmd, false, null);
  }));
  surface.addEventListener('focus', () => { try { document.execCommand('defaultParagraphSeparator', false, 'p'); } catch (_) { /* älterer Browser */ } });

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
  /**
   * Baustein `what` hinter `after` (Block der Schreibmarke, als das Menü aufging) einfügen.
   * `overrides`: Startwerte statt der Vorgabe aus STARTERS – von den Slash-Commands (s. u.), die
   * Getipptes direkt ins Objekt übernehmen, statt nur die Vorgabe einzufügen.
   */
  const insertWhat = async (what, after, overrides = null) => {
    if (what === 'quiz') { insertQuiz(after); return; }
    if (what === 'shortlink') { askShortLink((blocks) => placeHtml(specToEditorHtml({ content: blocks }), after)); return; }
    if (what === 'text') {
      // Leerer Absatz – z. B. hinter einer Tabelle oder einem Baustein, wo sonst keine Schreibmarke hinkommt.
      const [p] = placeHtml('<p><br></p>', after);
      selectWidget(null);
      surface.focus();
      window.getSelection().collapse(p, 0);
      p.scrollIntoView?.({ block: 'nearest' });
      return;
    }
    if (what === 'pdf') {
      const blocks = await insertPdfBlocks();
      if (blocks) placeHtml(specToEditorHtml({ content: blocks }), after);
      return;
    }
    if (what === 'table') {
      const block = overrides || await askTable();
      if (block) placeHtml(specToEditorHtml({ content: [block] }), after);
      return;
    }
    const html = what === 'box' ? `<div class="ws-box" data-title="${escapeAttr(overrides?.title || 'Merke')}"><p>…</p></div>`
        : what === 'columns' ? '<table class="ws-columns"><tbody><tr><td><p>links …</p></td><td><p>rechts …</p></td></tr></tbody></table>'
          : widgetHtml(overrides || STARTERS[what]);
    const nodes = placeHtml(html, after);
    if (nodes[0].classList?.contains('ds-widget')) selectWidget(nodes[0]);
    if (!['table', 'box', 'columns', 'pagebreak'].includes(what)) editWidget(nodes[0]);
  };

  /** Menü zum Einfügen – am ➕ oder per Rechtsklick in den Text. Quizze des Lernthemas stehen direkt darin. */
  const QUIZ_MENU_MAX = 12;
  const insertMenu = (x, y, at = null) => showContextMenu(x, y, insertEntries(at));
  /** Einträge zum Einfügen hinter `at` (bzw. dem Block der Schreibmarke). */
  const insertEntries = (at = null) => {
    const after = at || currentBlock();
    const quizzes = (topicModules() || []).filter((m) => m && m.id && m.id !== moduleSource() && !m.parentId && m.type !== 'document');
    const quizEntries = quizzes.slice(0, QUIZ_MENU_MAX).map((m) => ({
      label: `${window.H5P_TYPES?.[m.type]?.icon || '🧩'} ${m.title || m.type}`,
      onClick: () => {
        const nodes = placeHtml(widgetHtml({ type: 'quiz', module: m.id, title: m.title || 'Quiz' }), after);
        selectWidget(nodes[0]);
      },
    }));
    const entries = [
      ['text', '¶ Textabsatz'],
      ['karo', '▦ Schreibfeld (Karo, Linien)'],
      // Mehr als ins Menü passen – oder keins: die Auswahl (sie erklärt, wie ein Quiz entsteht).
      ['quiz', quizzes.length > QUIZ_MENU_MAX ? `🧩 Weitere Quizze (${quizzes.length} hier, auch aus anderen Lernthemen)…` : '🧩 Quiz aus dem Lernnotizbuch…'],
      ...(pdfAllowed ? [['pdf', '📄 PDF an dieser Stelle']] : []),
      ['solution', '💡 Lösung'], ['formula', '∑ Formel'], ['code', '⌨ Code'], ['table', '▤ Tabelle…'],
      ['box', '▢ Kasten'], ['columns', '▥ Spalten (nebeneinander)'], ['spacer', '◌ Platz (unsichtbar)'], ['pagebreak', '⤓ Seitenumbruch'],
      ['image', '🖼 Bild…'], ['compose', '🧩 Bilder zusammenstellen…'], ['frame', '▭ Zeichenrahmen (Bilder und Textfenster, fest)'],
      ...(shortLinkAllowed() ? [['shortlink', '🔗 Kurzlink (lange Adresse, mit QR-Code)…']] : []),
    ];
    return [...quizEntries, ...entries.map(([what, label]) => ({
      label,
      onClick: () => {
        if (what === 'image' || what === 'compose') {
          // Die Bildwerkzeuge setzen an die Schreibmarke.
          root.querySelector(what === 'image' ? '.ds-vtoolbar .rt-btn-image' : '.ds-vtoolbar .rt-btn-compose')?.click();
          return;
        }
        void insertWhat(what, after);
      },
    }))];
  };
  root.querySelector('.ds-vplus').addEventListener('mousedown', (e) => e.preventDefault()); // Schreibmarke behalten
  root.querySelector('.ds-vplus').addEventListener('click', (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    insertMenu(r.left, r.bottom + 4);
  });
  // ---------- Element als Objekt: ↑ ↓ ⧉ ✂ 📋 ✕ für jedes Element (Rechtsklick ▸) ----------
  /** Element als YAML (`- type: …`) – Strg+V fügt es als Baustein wieder ein. */
  const yamlOf = (el) => {
    const blocks = el.classList.contains('ds-widget') ? [blockOf(el)].filter(Boolean) : htmlToDocSpec(el.outerHTML).spec.content;
    return blocks.length ? yamlDump(blocks, { lineWidth: -1, noRefs: true }) : '';
  };
  const copyObject = async (el, cut = false) => {
    const text = yamlOf(el);
    if (!text || !(await copyText(text))) { status.textContent = '❌ Zwischenablage nicht erreichbar.'; return; }
    if (cut) { if (el === selectedWidget) selectWidget(null); el.remove(); }
    status.textContent = `${cut ? '✂ Ausgeschnitten' : '📋 Kopiert'} – Schreibmarke setzen, Strg+V fügt es dahinter ein.`;
  };
  /** Aktionen eines Elements: Tabelle wie am Griff, Baustein wie an seiner Leiste, sonst allgemein. */
  const objectHandlersOf = (el) => {
    if (el.tagName === 'TABLE') return tableTools.objectHandlers(el);
    const widget = el.classList.contains('ds-widget');
    const move = (act) => () => {
      if (widget) widgetAction(act, el);
      else if (act === 'up') el.previousElementSibling.before(el);
      else el.nextElementSibling.after(el);
    };
    return {
      up: el.previousElementSibling ? move('up') : null,
      down: el.nextElementSibling ? move('down') : null,
      dup: () => {
        if (widget) { widgetAction('dup', el); return; }
        const copy = el.cloneNode(true);
        copy.removeAttribute('data-id');
        copy.querySelectorAll('[data-id]').forEach((n) => n.removeAttribute('data-id'));
        el.after(copy);
      },
      cut: () => copyObject(el, true),
      copy: () => copyObject(el),
      del: () => (widget ? widgetAction('del', el) : el.remove()),
    };
  };

  // Wie in Word: Backspace am Anfang eines Absatzes hinter einer leeren Überschrift (bzw. Entf in
  // ihr) holt den Text in die Überschrift. Der Browser löschte sonst die leere Überschrift – und
  // mit ihr die Aufgabe („1.1“).
  const isEmptyHeading = (el) => !!el && /^H[2-4]$/.test(el.tagName) && el.dataset.ds && el.dataset.ds !== 'heading' && !el.textContent.trim() && !el.querySelector('img');
  surface.addEventListener('keydown', (e) => {
    if ((e.key !== 'Backspace' && e.key !== 'Delete') || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || selectedWidget) return;
    const sel = window.getSelection();
    if (!sel?.isCollapsed || !surface.contains(sel.anchorNode)) return;
    const b = blockOfNode(sel.anchorNode);
    if (!b) return;
    let heading;
    let para;
    if (e.key === 'Backspace') {
      if (b.tagName !== 'P' || b.dataset.ds || !isEmptyHeading(b.previousElementSibling)) return;
      const before = document.createRange();
      before.setStart(b, 0);
      before.setEnd(sel.anchorNode, sel.anchorOffset);
      if (before.toString() !== '' || before.cloneContents().querySelector('img')) return; // nicht am Anfang
      [heading, para] = [b.previousElementSibling, b];
    } else {
      if (!isEmptyHeading(b) || b.nextElementSibling?.tagName !== 'P' || b.nextElementSibling.dataset.ds) return;
      [heading, para] = [b, b.nextElementSibling];
    }
    e.preventDefault();
    heading.replaceChildren(...para.childNodes);
    para.remove();
    if (!heading.firstChild) heading.append(document.createElement('br'));
    sel.collapse(heading, 0);
  });

  // Alt+↑ / Alt+↓ mit der Schreibmarke im Text: den Absatz (bzw. die Liste …) verschieben.
  surface.addEventListener('keydown', (e) => {
    if (!e.altKey || e.ctrlKey || e.shiftKey || !['ArrowUp', 'ArrowDown'].includes(e.key) || selectedWidget) return;
    const b = blockOfNode(window.getSelection()?.anchorNode);
    if (!b || b.tagName === 'TABLE') return;
    const sib = e.key === 'ArrowUp' ? b.previousElementSibling : b.nextElementSibling;
    e.preventDefault();
    if (!sib) return;
    // Die Schreibmarke bleibt, wo sie im Absatz stand.
    const sel = window.getSelection();
    const { anchorNode, anchorOffset } = sel;
    if (e.key === 'ArrowUp') sib.before(b); else sib.after(b);
    if (anchorNode?.isConnected) sel.collapse(anchorNode, anchorOffset);
    b.scrollIntoView?.({ block: 'nearest' });
  });

  // Sonderzeichen: „U+03A6“ direkt vor der Schreibmarke, Enter → „Φ“ (parseUnicodeEscape in
  // docspec.js, gemeinsam mit dem Tiptap-Editor). Über insertText, damit Strg+Z es zurücknimmt.
  surface.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey || selectedWidget) return;
    const sel = window.getSelection();
    const node = sel?.anchorNode;
    if (!sel.isCollapsed || node?.nodeType !== Node.TEXT_NODE || !surface.contains(node)) return;
    if (node.parentElement?.closest('pre, code')) return;
    const hit = parseUnicodeEscape(node.data.slice(0, sel.anchorOffset));
    if (!hit) return;
    e.preventDefault();
    e.stopImmediatePropagation(); // kein Slash-Command und kein neuer Absatz
    const range = document.createRange();
    range.setStart(node, sel.anchorOffset - hit.length);
    range.setEnd(node, sel.anchorOffset);
    sel.removeAllRanges();
    sel.addRange(range);
    document.execCommand('insertText', false, hit.char);
  });

  // Slash-Commands: „/befehl …“ allein in einem Absatz, Enter setzt den Baustein wie im ➕-Menü ein –
  // Befehlstabelle und Werte-Auswertung stehen in docspec.js (parseSlashCommand), gemeinsam mit dem
  // Tiptap-Editor in lm-editor; hier nur das Auslösen und Einfügen in dieser Fläche.
  surface.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey || selectedWidget) return;
    const sel = window.getSelection();
    if (!sel?.isCollapsed || !surface.contains(sel.anchorNode)) return;
    const b = blockOfNode(sel.anchorNode);
    if (!b || b.tagName !== 'P' || b.dataset.ds) return;
    const cmd = parseSlashCommand(b.textContent);
    if (!cmd) return;
    e.preventDefault();
    if (cmd.escaped !== undefined) {
      // „//write“ → wörtlich „/write“, kein Kommando; Enter noch einmal drücken geht normal weiter.
      b.textContent = cmd.escaped;
      sel.collapse(b, b.childNodes.length);
      return;
    }
    (async () => {
      if (cmd.what === 'quiz') await insertQuiz(b); else await insertWhat(cmd.what, b, cmd.built);
      if (b.isConnected) b.remove();
    })();
  });

  surface.addEventListener('contextmenu', (e) => {
    if (e.shiftKey) return; // Menü des Browsers (z. B. Rechtschreibung)
    e.preventDefault();
    // Die angeklickte Stelle zählt – nicht, wo die Schreibmarke vorher stand.
    const widget = e.target.closest?.('.ds-widget');
    const after = (widget && surface.contains(widget) ? widget : null) || blockOfNode(e.target);
    const entries = [];
    // Markierter Text: Ausschneiden, Kopieren (Einfügen mit Strg+V – der Browser lässt es nur so zu).
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed && surface.contains(sel.anchorNode)) {
      entries.push({ label: '✂ Ausschneiden', hint: 'Strg+X', onClick: () => document.execCommand('cut') },
        { label: '⧉ Kopieren', hint: 'Strg+C', onClick: () => document.execCommand('copy') }, '-');
    }
    // In einer Tabellenzelle: Zeile ▸ Spalte ▸ Zelle ▸ Tabelle ▸ – Einfügen als Untermenü.
    const table = widget ? null : tableTools.menuFor(e.target);
    // Das Element unter der Maus als Ganzes – eine Tabelle hat es schon unter „Tabelle ▸“.
    const handlers = after && !(after.tagName === 'TABLE' && table) ? objectHandlersOf(after) : null;
    // Rechtsklick auf ein Bild: es weitergeben (LibreOffice Draw, Word …) – als Bild, nicht als YAML.
    const img = e.target.tagName === 'IMG' && surface.contains(e.target) ? e.target : null;
    if (img && window.appImageClipboard) {
      const { copy, save, tell } = window.appImageClipboard;
      entries.push({ label: '🖼 Bild kopieren', hint: 'PNG', onClick: async () => tell(await copy(img)) },
        { label: '⬇ Bild speichern', onClick: async () => tell(await save(img)) }, '-');
    }
    // Zeichenrahmen: anordnen, lösen; ein Bild mit den Bildern direkt danach gruppieren.
    const groupWidget = widget && blockOf(widget)?.type === 'group' ? widget : null;
    if (groupWidget) {
      entries.push({ label: '✥ Anordnen …', hint: 'Enter', onClick: () => editWidget(groupWidget) },
        { label: '⊟ Gruppierung lösen', onClick: () => ungroupWidget(groupWidget) }, '-');
    }
    const run = img ? imageRun(img) : null;
    if (run && run.images.length > 1) {
      entries.push({ label: `⊞ Mit den folgenden Bildern gruppieren (${run.images.length})`, onClick: () => groupImages(run) }, '-');
    }
    if (handlers) {
      const edit = widget ? [{ label: '✏️ Bearbeiten', hint: 'Enter', onClick: () => editWidget(widget) }, '-'] : [];
      entries.push({ label: objectName(after), submenu: objectEntries(handlers, edit, { selectable: !!widget }) });
      // Im Kasten: auch der Kasten als Ganzes.
      const box = after.parentElement?.closest('.ws-box');
      if (box && surface.contains(box)) entries.push({ label: objectName(box), submenu: objectEntries(objectHandlersOf(box), [], { selectable: false }) });
      entries.push('-');
    }
    const para = e.target.closest?.('ul, ol') || (e.target.closest?.('p:not([data-ds])'));
    const paraEntry = para && surface.contains(para) ? [{ label: '¶ Absatz …', onClick: () => openParagraphDialog(para.closest('ul, ol') || para) }] : [];
    if (table) entries.push(...table, '-', ...paraEntry, { label: '➕ Einfügen', submenu: insertEntries(after) });
    else entries.push(...paraEntry, ...(paraEntry.length ? ['-'] : []), { label: '➕ Einfügen', submenu: insertEntries(after) });
    showContextMenu(e.clientX, e.clientY, entries);
  });

  const pickQuiz = () => pickQuizFrom(topicModules(), moduleSource(), topicSource());

  /**
   * HTML hinter `after` (bzw. ans Ende) setzen. Eine leere Zeile zum
   * Weiterschreiben nur am Ende – mitten im Blatt würde sie zu „Platz“.
   */
  /** Text, Markdown, Webseite einfügen: ohne fremde Stile, Markdown wird zu Überschriften, Listen, Tabellen. */
  const pasteClean = (e) => {
    const text = e.clipboardData?.getData('text/plain') || '';
    const html = e.clipboardData?.getData('text/html') || '';
    if (!text.trim() && !html) return; // z. B. ein Bild: wie bisher
    e.preventDefault();
    const sel = window.getSelection();
    const at = sel.anchorNode?.nodeType === 1 ? sel.anchorNode : sel.anchorNode?.parentElement;
    // Im Code zählt jedes Zeichen.
    if (at?.closest('pre, code')) { document.execCommand('insertText', false, text); return; }
    let res = null;
    try { res = pasteToEditorHtml({ text, html }); } catch (err) { console.warn('Einfügen:', err); }
    if (!res) { document.execCommand('insertText', false, text); return; }
    // Blöcke nicht in eine Überschrift schachteln: leere wird Absatz, sonst dahinter einfügen.
    const heading = !res.inline && at?.closest('h1, h2, h3, h4, h5, h6');
    if (heading) {
      if (!heading.textContent.trim()) document.execCommand('formatBlock', false, 'p');
      else {
        sel.selectAllChildren(heading);
        sel.collapseToEnd();
        document.execCommand('insertParagraph');
      }
    }
    document.execCommand('insertHTML', false, res.html);
    if (res.warnings.length) status.textContent = res.warnings.map((w) => `⚠️ ${w}`).join(' ');
  };

  const placeHtml = (html, after) => {
    const tmp = document.createElement('div');
    tmp.innerHTML = html;
    const nodes = [...tmp.childNodes];
    if (after?.isConnected) after.after(...nodes); else surface.append(...nodes);
    const last = nodes[nodes.length - 1];
    if (last && !last.nextSibling) last.after(Object.assign(document.createElement('p'), { innerHTML: '<br>' }));
    return nodes;
  };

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

  /** Quiz an der Schreibmarke einfügen. */
  const insertQuiz = async (after = currentBlock()) => {
    const block = await pickQuiz();
    if (!block) return;
    selectWidget(placeHtml(widgetHtml(block), after)[0]);
  };

  /**
   * Lösung bearbeiten: Reiter „Text“ (Texteditor wie das Blatt) und „YAML“.
   * Bildet der Texteditor die Lösung nicht genau ab (gleiche Anzeige nach
   * Hin- und Rückweg), öffnet der Dialog im YAML-Reiter.
   */
  const editSolution = (w, block) => {
    const view = (blocks) => renderDocSpecHtml({ content: blocks || [] }, { showSolutions: true });
    const toText = (blocks) => specToEditorHtml({ content: blocks || [] });
    const fromText = (html) => htmlToDocSpec(html).spec.content;
    const fits = view(fromText(toText(block.blocks))) === view(block.blocks);
    const overlay = document.createElement('div');
    overlay.className = 'confirm-overlay';
    overlay.innerHTML = `<form class="import-modules-card ds-widget-dialog ds-solution-dialog">
        <h3>Lösung bearbeiten</h3>
        <div class="admin-tabs">
          <button type="button" class="admin-tab" data-tab="text">✏️ Text</button>
          <button type="button" class="admin-tab" data-tab="yaml">⌨ YAML</button>
        </div>
        <div class="ds-sol-text">
          <div class="rich-text-toolbar">
            ${[['bold', '<b>F</b>', 'Fett'], ['italic', '<i>K</i>', 'Kursiv'], ['underline', '<u>U</u>', 'Unterstrichen'],
              ['superscript', 'x²', 'Hochgestellt'], ['subscript', 'x₂', 'Tiefgestellt'], ['insertUnorderedList', '•', 'Aufzählung'], ['insertOrderedList', '1.', 'Nummerierung']]
              .map(([cmd, label, title]) => `<button type="button" class="rt-btn" data-cmd="${cmd}" title="${title}">${label}</button>`).join('')}
          </div>
          <div class="ds-surface ds-sol-surface worksheet-content" contenteditable="true" spellcheck="true" aria-label="Lösung"></div>
        </div>
        <div class="ds-sol-yaml" hidden>
          ${fits ? '' : '<p class="hint">Diese Lösung enthält Teile, die der Texteditor nicht genau abbildet – deshalb hier als YAML.</p>'}
          <textarea class="ds-yaml" rows="12" spellcheck="false"></textarea>
        </div>
        <p class="ds-error"></p>
        <div class="confirm-actions">
          <button type="submit" class="btn btn-primary">Übernehmen</button>
          <button type="button" class="btn btn-danger ds-w-del">Entfernen</button>
          <button type="button" class="btn btn-secondary ds-w-cancel">Abbrechen</button>
        </div></form>`;
    document.body.appendChild(overlay);
    const surfaceEl = overlay.querySelector('.ds-sol-surface');
    penSelects(surfaceEl);
    surfaceEl.addEventListener('paste', pasteClean);
    const ta = overlay.querySelector('textarea');
    const err = overlay.querySelector('.ds-error');
    surfaceEl.innerHTML = toText(block.blocks) || '<p><br></p>';
    ta.value = yamlDump(block, { lineWidth: -1, noRefs: true });
    let tab = null;
    const current = () => (tab === 'text' ? { ...block, blocks: fromText(surfaceEl.innerHTML) } : yamlLoad(ta.value));
    const show = (next) => {
      // Beim Wechsel den Stand mitnehmen.
      if (tab && next !== tab) {
        try {
          const cur = current();
          if (next === 'yaml') ta.value = yamlDump(cur, { lineWidth: -1, noRefs: true });
          else surfaceEl.innerHTML = toText(cur?.blocks) || '<p><br></p>';
          err.textContent = '';
        } catch (e) { err.textContent = `YAML: ${e.reason || e.message}`; return; }
      }
      tab = next;
      overlay.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
      overlay.querySelector('.ds-sol-text').hidden = tab !== 'text';
      overlay.querySelector('.ds-sol-yaml').hidden = tab !== 'yaml';
      (tab === 'text' ? surfaceEl : ta).focus();
    };
    overlay.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => show(b.dataset.tab)));
    overlay.querySelectorAll('.rt-btn').forEach((b) => b.addEventListener('mousedown', (e) => {
      e.preventDefault();
      document.execCommand(b.dataset.cmd);
    }));
    show(fits ? 'text' : 'yaml');
    const close = () => overlay.remove();
    overlay.querySelector('.ds-w-cancel').addEventListener('click', close);
    overlay.querySelector('.ds-w-del').addEventListener('click', () => { if (w === selectedWidget) selectWidget(null); w.remove(); close(); });
    overlay.querySelector('form').addEventListener('submit', (ev) => {
      ev.preventDefault();
      let next;
      try { next = current(); } catch (e) { err.textContent = `YAML: ${e.reason || e.message}`; return; }
      if (block.id && next && typeof next === 'object' && next.id === undefined) next.id = block.id;
      const errs = validateDocSpec({ content: [next] });
      if (errs.length) { err.textContent = errs.join(' · '); return; }
      const tmp = document.createElement('div');
      tmp.innerHTML = widgetHtml(next);
      const fresh = tmp.firstElementChild;
      w.replaceWith(fresh);
      selectWidget(fresh);
      close();
    });
  };

  // ---- Zeichenrahmen (Baustein `group`, image-group.js) ----
  /** Bilder im Absatz – nur, wenn er sonst nichts enthält. */
  const imagesOfParagraph = (p) => {
    if (p?.tagName !== 'P' || p.dataset.ds) return null;
    const nodes = [...p.childNodes].filter((n) => !(n.nodeType === 3 && !n.textContent.trim()) && n.nodeName !== 'BR');
    return nodes.length && nodes.every((n) => n.nodeName === 'IMG') ? nodes : null;
  };
  const isEmptyParagraph = (p) => p?.tagName === 'P' && !p.dataset.ds && !p.textContent.trim() && !p.querySelector('img');
  /** Das Bild und die Bilder direkt danach (leere Zeilen dazwischen zählen nicht). */
  const imageRun = (img) => {
    const first = img.parentElement;
    // Im Blatt, im Kasten oder in einer Spalte – nicht in Tabellenzellen.
    const host = first.parentElement;
    if (!imagesOfParagraph(first) || !(host === surface || host?.classList.contains('ws-box') || host?.matches('table.ws-columns > tbody > tr > td'))) return null;
    const paragraphs = [first];
    const images = imagesOfParagraph(first).slice(imagesOfParagraph(first).indexOf(img));
    const skipped = [];
    for (let n = first.nextElementSibling; n; n = n.nextElementSibling) {
      if (isEmptyParagraph(n)) { skipped.push(n); continue; }
      const imgs = imagesOfParagraph(n);
      if (!imgs) break;
      paragraphs.push(n, ...skipped.splice(0));
      images.push(...imgs);
    }
    return { first, paragraphs, images };
  };
  const widgetNode = (block) => {
    const tmp = document.createElement('div');
    tmp.innerHTML = widgetHtml(block);
    return tmp.firstElementChild;
  };
  const groupImages = ({ first, paragraphs, images }) => {
    // Breite: die Bilder zusammen, wie sie jetzt im Blatt stehen – höchstens die Satzbreite.
    const widthCm = images.reduce((sum, im) => sum + (cmOf(im.dataset.width, 0) || (im.width || im.naturalWidth || 200) / 37.8), 0);
    const block = groupRow(images.map((im) => ({
      src: im.getAttribute('src'),
      alt: im.getAttribute('alt') || '',
      source: im.dataset.source || '',
      aspect: im.naturalWidth && im.naturalHeight ? im.naturalWidth / im.naturalHeight : (im.width && im.height ? im.width / im.height : 4 / 3),
    })), Math.min(GROUP_DEFAULT_WIDTH_CM, widthCm || GROUP_DEFAULT_WIDTH_CM));
    // Bilder vor dem gewählten im selben Absatz bleiben stehen.
    const before = imagesOfParagraph(first).filter((im) => !images.includes(im));
    const node = widgetNode(block);
    if (before.length) first.after(node); else first.replaceWith(node);
    paragraphs.forEach((p) => { if (p !== first || !before.length) p.remove(); else images.forEach((im) => im.remove()); });
    selectWidget(node);
    status.textContent = `⊞ ${images.length} Bilder im Zeichenrahmen – „✥ Anordnen“ (Doppelklick) schiebt sie zurecht und legt Textfenster an.`;
  };
  const ungroupWidget = (w) => {
    const block = blockOf(w);
    if (!block) return;
    if (w === selectedWidget) selectWidget(null);
    const tmp = document.createElement('div');
    tmp.innerHTML = specToEditorHtml({ content: ungroup(block) });
    w.replaceWith(...tmp.childNodes);
    status.textContent = '⊟ Gruppierung gelöst – jedes Bild steht wieder für sich, Textfenster sind Absätze.';
  };
  const arrangeWidget = async (w, block) => {
    const res = await arrangeGroup(block);
    if (!res || !w.isConnected) return;
    if (res.ungroup) {
      if (w === selectedWidget) selectWidget(null);
      const tmp = document.createElement('div');
      tmp.innerHTML = specToEditorHtml({ content: res.ungroup });
      w.replaceWith(...tmp.childNodes);
      return;
    }
    const fresh = widgetNode(res.block);
    if (w === selectedWidget) selectWidget(null);
    w.replaceWith(fresh);
    if (res.extracted.length) {
      const tmp = document.createElement('div');
      tmp.innerHTML = specToEditorHtml({ content: res.extracted });
      fresh.after(...tmp.childNodes);
    }
    selectWidget(fresh);
  };

  /** Baustein als YAML bearbeiten (Lösung: editSolution, Zeichenrahmen: Anordnen). */
  const editWidget = (w) => {
    let block;
    try { block = JSON.parse(decodeURIComponent(w.dataset.block)); } catch (_) { return; }
    if (block.type === 'solution') { editSolution(w, block); return; }
    if (block.type === 'group') { void arrangeWidget(w, block); return; }
    openBlockDialog(block, {
      remove: () => { if (w === selectedWidget) selectWidget(null); w.remove(); },
      apply: (next) => {
        const tmp = document.createElement('div');
        tmp.innerHTML = widgetHtml(next);
        const fresh = tmp.firstElementChild;
        w.replaceWith(fresh);
        selectWidget(fresh);
      },
    });
  };

  /** Dialog für einen Baustein (auch aus der Tiptap-Fläche): `apply(next)`, `remove()`. */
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
  // ---- Bausteine wählen, verschieben, kopieren ----
  // Bausteine (Karo, Lösung, Quiz …) sind nicht editierbar – eine Schreibmarke
  // davor oder dahinter gibt es nicht. Ein Klick wählt sie; „Einfügen“ setzt
  // dann dahinter, die Leiste am Baustein verschiebt, verdoppelt, löscht.
  let selectedWidget = null;
  const WBAR = [['up', '↑', 'Nach oben'], ['down', '↓', 'Nach unten'], ['dup', '⧉', 'Verdoppeln'], ['edit', '✏️', 'Bearbeiten'], ['del', '✕', 'Entfernen']];
  function selectWidget(w) {
    if (selectedWidget && selectedWidget !== w) {
      selectedWidget.classList.remove('ds-widget-selected');
      selectedWidget.querySelector(':scope > .ds-wbar')?.remove();
      selectedWidget.querySelectorAll('.ds-karo-grip').forEach((g) => g.remove());
    }
    selectedWidget = w || null;
    if (!w || w.classList.contains('ds-widget-selected')) return;
    w.classList.add('ds-widget-selected');
    const bar = document.createElement('span');
    bar.className = 'ds-wbar';
    bar.innerHTML = WBAR.map(([act, label, title]) => `<button type="button" data-act="${act}" title="${title}">${label}</button>`).join('');
    w.appendChild(bar);
    addKaroGrips(w);
  }

  // Schreibfeld: am gewählten Feld ziehen – rechter Rand = Breite, unterer Rand =
  // Höhe, Ecke = beides; im 0,5-cm-Raster (wie die Karos). Breiter als 16,5 cm
  // geht für A4 quer; im Hochformat druckt der Renderer höchstens die Satzbreite.
  const GRIPS = { e: 'Breite ziehen', s: 'Höhe ziehen', se: 'Breite und Höhe ziehen' };
  function addKaroGrips(w) {
    const karo = w.querySelector('.ds-karo');
    if (blockOf(w)?.type !== 'karo' || !karo) return;
    for (const [dir, title] of Object.entries(GRIPS)) {
      const grip = document.createElement('span');
      grip.className = `ds-karo-grip ds-karo-grip-${dir}`;
      grip.dataset.grip = dir;
      grip.title = title;
      karo.appendChild(grip);
    }
  }
  surface.addEventListener('pointerdown', (e) => {
    const grip = e.target.closest?.('.ds-karo-grip');
    if (!grip) return;
    e.preventDefault();
    e.stopPropagation();
    const w = grip.closest('.ds-widget');
    const karo = grip.closest('.ds-karo');
    const block = blockOf(w);
    if (!block || !karo) return;
    const dir = grip.dataset.grip;
    const lines = Number.isInteger(block.lines) ? block.lines : 4;
    const box = karo.getBoundingClientRect();
    // Bildschirm-Pixel je cm aus der Höhe des Felds – stimmt auch bei Zoom.
    const pxPerCm = box.height / (lines * 0.5);
    const step = (px) => Math.round((px / pxPerCm) * 2) / 2;
    const size = Object.assign(document.createElement('span'), { className: 'ds-karo-size' });
    karo.appendChild(size);
    // Ausgangsbreite: die gespeicherte – das Feld kann breiter sein als der sichtbare Editor.
    const startPx = parseFloat(block.width) > 0 ? parseFloat(block.width) * pxPerCm : box.width;
    let widthCm = block.width ? step(startPx) : null;
    let heightCm = lines * 0.5;
    const show = () => { size.textContent = `${widthCm ? `${String(widthCm).replace('.', ',')} cm` : 'ganze Breite'} × ${String(heightCm).replace('.', ',')} cm`; };
    show();
    grip.setPointerCapture(e.pointerId);
    const move = (ev) => {
      if (dir.includes('e')) {
        widthCm = Math.max(1, Math.min(KARO_MAX_WIDTH_CM, step(startPx + ev.clientX - e.clientX)));
        karo.style.width = `${widthCm}cm`;
        karo.style.maxWidth = '100%';
      }
      if (dir.includes('s')) {
        heightCm = Math.max(0.5, Math.min(30, step(box.height + ev.clientY - e.clientY)));
        karo.style.height = `${heightCm}cm`;
      }
      show();
    };
    const up = () => {
      grip.removeEventListener('pointermove', move);
      grip.removeEventListener('pointerup', up);
      grip.removeEventListener('pointercancel', up);
      size.remove();
      const next = { ...block, lines: Math.max(1, Math.min(60, Math.round(heightCm * 2))) };
      // Bis zum rechten Rand gezogen heißt „ganze Breite“: Das Feld folgt dann der Vorlage (hoch, quer).
      const page = ctx?.page;
      const fullCm = page && page.width > page.height ? Math.floor((page.width - page.margin.left - page.margin.right) * 2) / 2 : 16.5;
      if (widthCm && widthCm < fullCm) next.width = `${widthCm}cm`;
      else if (widthCm) delete next.width;
      const tmp = document.createElement('div');
      tmp.innerHTML = widgetHtml(next);
      const fresh = tmp.firstElementChild;
      selectWidget(null);
      w.replaceWith(fresh);
      selectWidget(fresh);
    };
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', up);
    grip.addEventListener('pointercancel', up);
  }, true);
  const cleanWidget = (w) => {
    const copy = w.cloneNode(true);
    copy.classList.remove('ds-widget-selected');
    copy.querySelector(':scope > .ds-wbar')?.remove();
    copy.querySelectorAll('.ds-karo-grip').forEach((g) => g.remove());
    return copy;
  };
  const blockOf = (w) => { try { return JSON.parse(decodeURIComponent(w.dataset.block)); } catch (_) { return null; } };
  const widgetAction = (act, w) => {
    if (act === 'up' && w.previousElementSibling) w.previousElementSibling.before(w);
    else if (act === 'down' && w.nextElementSibling) w.nextElementSibling.after(w);
    else if (act === 'dup') { const copy = cleanWidget(w); w.after(copy); selectWidget(copy); }
    else if (act === 'edit') editWidget(w);
    else if (act === 'del') { selectWidget(null); w.remove(); }
    w.scrollIntoView?.({ block: 'nearest' });
  };
  surface.addEventListener('click', (e) => {
    const btn = e.target.closest('.ds-wbar [data-act]');
    if (btn) { e.preventDefault(); widgetAction(btn.dataset.act, btn.closest('.ds-widget')); return; }
    const w = e.target.closest('.ds-widget');
    selectWidget(w && surface.contains(w) ? w : null);
  });
  const widgetKeysActive = () => mode === 'visual' && selectedWidget && surface.contains(selectedWidget)
    && !document.querySelector('.confirm-overlay:not(.hidden)') && (document.activeElement === surface || document.activeElement === document.body || surface.contains(document.activeElement));
  document.addEventListener('keydown', (e) => {
    if (!widgetKeysActive()) return;
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); widgetAction('del', selectedWidget); }
    else if (e.key === 'Escape') selectWidget(null);
    else if (e.key === 'Enter') { e.preventDefault(); editWidget(selectedWidget); }
    else if (e.altKey && e.key === 'ArrowUp') { e.preventDefault(); widgetAction('up', selectedWidget); }
    else if (e.altKey && e.key === 'ArrowDown') { e.preventDefault(); widgetAction('down', selectedWidget); }
  });
  // Kopieren als YAML (`- type: …`) – passt so ins YAML-Feld und zurück.
  const copyWidget = (e, cut) => {
    if (!widgetKeysActive() || !window.getSelection()?.isCollapsed) return;
    const block = blockOf(selectedWidget);
    if (!block) return;
    e.preventDefault();
    e.clipboardData.setData('text/plain', yamlDump([block], { lineWidth: -1, noRefs: true }));
    if (cut) widgetAction('del', selectedWidget);
  };
  document.addEventListener('copy', (e) => copyWidget(e, false));
  document.addEventListener('cut', (e) => copyWidget(e, true));
  // Einfügen von YAML-Bausteinen (aus dem YAML-Feld oder kopiert): als Bausteine statt Text.
  surface.addEventListener('paste', (e) => {
    const text = (e.clipboardData?.getData('text/plain') || '').trim();
    if (!/^(- )?type: /.test(text)) { pasteClean(e); return; }
    let blocks;
    try { blocks = yamlLoad(text); } catch (_) { return; }
    if (blocks && !Array.isArray(blocks)) blocks = [blocks];
    if (!Array.isArray(blocks) || !blocks.length || validateDocSpec({ content: blocks }).length) return;
    e.preventDefault();
    const nodes = placeHtml(specToEditorHtml({ content: blocks }), currentBlock());
    const firstWidget = nodes.find((n) => n.classList?.contains('ds-widget'));
    selectWidget(firstWidget || null);
  });

  surface.addEventListener('dblclick', (e) => {
    // Formel im Text: wieder zu $…$, zum Ändern; das schließende $ setzt sie erneut.
    const m = e.target.closest('.ds-math');
    if (m && surface.contains(m) && !m.closest('.ds-widget')) {
      const text = document.createTextNode(`$${m.dataset.tex ?? ''}$`);
      m.replaceWith(text);
      const range = document.createRange();
      range.setStart(text, 1);
      range.setEnd(text, text.length - 1);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      return;
    }
    const w = e.target.closest('.ds-widget');
    if (w && surface.contains(w)) editWidget(w);
  });

  // Formel im Text: `$x^2$` tippen – beim schließenden $ wird sie gesetzt.
  const MATH_AT_CARET = new RegExp(`${INLINE_MATH_SOURCE}$`);
  surface.addEventListener('input', (e) => {
    if (e.inputType !== 'insertText' || e.data !== '$') return;
    const sel = window.getSelection();
    const node = sel.anchorNode;
    if (!sel.isCollapsed || !node || node.nodeType !== 3) return;
    const m = MATH_AT_CARET.exec(node.nodeValue.slice(0, sel.anchorOffset));
    if (!m) return;
    const tmp = document.createElement('span');
    tmp.innerHTML = inlineHtml(m[0]);
    const span = tmp.firstElementChild;
    if (!span) return;
    const range = document.createRange();
    range.setStart(node, m.index);
    range.setEnd(node, sel.anchorOffset);
    range.deleteContents();
    range.insertNode(span);
    range.setStartAfter(span);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
  });

  // Fehlende Block-IDs nach der Position – wie die Striche der Schüler sie
  // bisher kennen (ids.js). Vor dem Vergleichsstand des Entwurfs, gilt also
  // nicht als Änderung.
  // ---- Tiptap-Fläche (Freischaltung): Leiste und Fläche aus docspec-tiptap.js, Dialoge von hier ----
  const fullWidthCm = () => {
    const page = ctx?.page;
    return page && page.width > page.height ? Math.floor((page.width - page.margin.left - page.margin.right) * 2) / 2 : 16.5;
  };
  /** Einfügen-Menü der Tiptap-Fläche – dieselben Einträge, gesetzt über Befehle statt HTML. */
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
        { label: '⏭ SPS-Labor (Ablaufkette)', onClick: () => putAndEdit({ type: 'lab', lab: 'sps' }) },
        { label: '🧩 SPS-Labor Pro (SCL/FUP)', onClick: () => putAndEdit({ type: 'lab', lab: 'spspro' }) },
      ] },
      { label: '▤ Tabelle…', onClick: async () => { const block = await askTable(); if (block) put([block]); } },
      { label: '▢ Kasten', onClick: () => put([STARTERS.box]) },
      { label: '▥ Spalten (nebeneinander)', onClick: () => put([{ type: 'columns', blocks: [{ type: 'column', blocks: [{ type: 'text', text: 'links …' }] }, { type: 'column', blocks: [{ type: 'text', text: 'rechts …' }] }] }]) },
      { label: '◌ Platz (unsichtbar)', onClick: () => putAndEdit(STARTERS.spacer) },
      { label: '⤓ Seitenumbruch', onClick: () => put([STARTERS.pagebreak]) },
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
  setMode(['yaml', 'markdown'].includes(initial) && (initial === 'yaml' || pmWanted) ? initial : 'visual');
  if (pmWanted) {
    root.querySelector('[data-mode="markdown"]').hidden = false;
    import('./docspec-tiptap.js').then(({ mountTiptapSurface, openImageDialog }) => {
      pmImageDialog = openImageDialog;
      pm = mountTiptapSurface(pmBox, {
        spec: spec || { content: [] },
        onChange: () => { clearTimeout(vTimer); vTimer = setTimeout(fromVisual, 300); },
        editBlock: pmEditBlock,
        insertEntries: pmInsertEntries,
        fullWidthCm,
        status: (text) => { status.textContent = text; },
        tableProps: (td) => tableTools.openProps(td),
        imageFromFile,
        quizView,
      });
      update();
      void showTemplateHead();
    }).catch((err) => {
      // Ohne Tiptap geht es mit der alten Fläche weiter.
      console.error(err);
      pmWanted = false;
      pmBox.hidden = true;
      visual.hidden = mode !== 'visual';
      showInSurface();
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
      return { ...saved, title: titleInput?.value.trim() || saved.title || '', content: { ...content, spec: spec || { content: [] } } };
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
