import { escapeHtml, escapeAttr, copyOneNotePage } from '../utils.js';
import { downloadBlob } from '../api.js';
import { pickClass } from './classes.js';
import { TagPicker, chipHtml, openTagDialog } from './tags.js';
import { openFeedbackDialog } from './feedback.js';
import { openImportDialog } from './import-dialog.js';
import { openOneNoteImport } from './onenote-import.js';
import { askConvertOptions, convertAttachment } from './attachment-convert.js';
import { showImportQuality, rateLine } from './import-quality.js';
import { NotebookPreview } from './notebook-preview.js';
import { openSicherungCompare } from './sicherung-compare.js';
import { openGoodnotesDialog } from './goodnotes-dialog.js';
import { nestEmbedded } from '../../lm-editor/src/doc/doc-quiz.js';
import { quizUsage, usageText, isDocLike, reachedViaDocs } from '../quiz-usage.js';
import { showContextMenu } from '../../lm-editor/src/util/dom.js';

/** 🔢 Nummerierung eines Ordners (src/worksheets/numbering.ts). */
const DOC_KIND_LABEL = { text: 'Text', klassenarbeit: 'Klassenarbeit', skript: 'Skript' };
const NUMBERING_LABEL = { flat: 'durchgezählt', tree: 'gegliedert', off: 'aus' };

/** Quiz-Typen, die die KI-Schnittstelle überarbeiten kann (src/ai-bridge/quiz-format.ts). */
const AI_REVISABLE_QUIZZES = ['multipleChoice', 'trueFalse', 'fillInTheBlanks', 'dragTheWords', 'dragAndDrop'];

/** Reiter über dem Baum: 📄 Dokumente | 🧩 Quizze | Alles (je Gerät gemerkt). */
const VIEWS = ['docs', 'quizzes', 'all'];
const VIEW_KEY = 'lm_nb_view';

// ==================== NOTEBOOKS ====================
//
// Lernthemen in Books, Bereichen und Abschnitten – wie in OneNote. Jede
// Zeile ist einzeilig, alles ist anfangs zugeklappt, Aktionen liegen im
// Kontextmenü (⋯ oder Rechtsklick). Bearbeitet werden nur Module; dafür
// öffnet sich der gewohnte Modul-Editor und führt hierher zurück.

const KIND = {
  book: { icon: '📓', label: 'Book', a: 'ein Book' },
  area: { icon: '📂', label: 'Bereich', a: 'einen Bereich' },
  section: { icon: '📑', label: 'Abschnitt', a: 'einen Abschnitt' },
};
/**
 * Wie auf dem Server (notebook-rules.ts): Books oben; Books und Bereiche
 * nehmen Bereiche und Abschnitte auf – Bereiche also auch ineinander –,
 * Abschnitte nur noch Lernthemen.
 */
function canHoldNode(parentKind, kind) {
  if (kind === 'book') return parentKind === null;
  if (parentKind === null) return false;
  return parentKind !== 'section';
}

const OPEN_KEY = 'lm_nb_open';
/** Hineingewechselt: Nur dieser Book/Bereich/Abschnitt steht im Baum (je Gerät gemerkt). */
const FOCUS_KEY = 'lm_nb_focus';

function loadOpen() {
  try { return new Set(JSON.parse(localStorage.getItem(OPEN_KEY) || '[]')); } catch (_) { return new Set(); }
}

/** Schlüssel der Mehrfachauswahl je Art. */
const SEL_PREFIX = { module: 'm:', topic: 't:', node: 'k:' };

function failed(res) {
  return !res || res.success === false || (res.statusCode && res.statusCode >= 400);
}

export class NotebooksView {
  constructor(app) {
    this.app = app;
    this._tree = document.getElementById('notebookTree');
    // Quick-Link erstellt oder zurückgezogen: „Erreichbar über“ ohne Neuladen nachziehen.
    window.addEventListener('lm-links-changed', () => { if (this._data) void this._loadReach(); });
    this._cloudBtn = document.getElementById('btnNbCloud');
    this._cloudBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (this._menuAnchor === this._cloudBtn) { this._closeMenu(); return; }
      this._openMenu(this._cloudItems(), ...this._below(this._cloudBtn), { anchor: this._cloudBtn });
    });
    document.getElementById('btnDocTemplates')?.addEventListener('click', () => this._templatesDialog());
    this._search = document.getElementById('notebookSearch');
    this._data = null;
    this._open = loadOpen();
    try { this._focus = localStorage.getItem(FOCUS_KEY) || null; } catch (_) { this._focus = null; }
    this._crumbs = document.getElementById('nbCrumbs');
    // Ablegen beim Ziehen: Baum (auch in den Lücken) und Pfadzeile – je einmal (_bindDropEvents).
    if (this._tree) this._bindDropEvents(this._tree);
    if (this._crumbs) this._bindDropEvents(this._crumbs);
    this._drag = null;
    // Mehrfachauswahl: Schlüssel ('m:<id>' bzw. 't:<id>') → { type, id, topicId }.
    // Immer nur eine Sorte; `_selMode` zeigt Kästchen (auch ohne Strg).
    this._sel = new Map();
    this._selMode = false;
    this._selAnchor = null;
    this._selBar = document.getElementById('nbSelBar');
    this._btnSelect = document.getElementById('btnNotebookSelect');
    this._btnSelect?.addEventListener('click', () => this._setSelMode(!this._selMode));

    // ➕ Neu ▾: Book, Bereich, Abschnitt, Lernthema, Dokument – dorthin, wo gerade ausgewählt ist (_newTarget).
    const newBtn = document.getElementById('btnNotebookNew');
    newBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (this._menuAnchor === newBtn) { this._closeMenu(); return; }
      this._openMenu(this._newMenu(), ...this._below(newBtn), { anchor: newBtn });
    });
    // Zuletzt angetippte Zeile im Baum: gilt als ausgewählt, wenn die Vorschau zu ist.
    this._tree?.addEventListener('click', (e) => {
      const row = e.target.closest?.('.nb-row[data-key]');
      if (row && /^[ntm]:/.test(row.dataset.key)) this._picked = row.dataset.key;
    }, true);
    // 📥 Hinzufügen ▾: die selten gebrauchten Wege, Inhalte ins Notizbuch zu holen.
    const addBtn = document.getElementById('btnNotebookAdd');
    addBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (this._menuAnchor === addBtn) { this._closeMenu(); return; }
      this._openMenu([
        { label: '📂 Datei öffnen …', title: 'Datei ansehen und als Dokument ins Notizbuch legen: lm-editor (.zlm), Writer/Word (.odt, .docx), Folien (.odp, .pptx), PDF, Xournal++ (.xopp), Jupyter-Notebook (.ipynb, mit seinen Bildern) – auch per Ziehen auf diese Seite', run: () => pickFiles() },
        { label: '📓 Jupyter-Notebook öffnen …', title: 'Notebook (.ipynb) ansehen und ausführen, dann als Dokument ablegen: Markdown wird Text, Code ausführbares Python. Die Bilder aus seinem Ordner mit auswählen.', run: () => pickFiles('.ipynb,.png,.jpg,.jpeg,.gif,.webp,.svg') },
        { label: '📥 Importieren …', title: 'Notebook-Datei (.zip), Lernthema als Datei (JSON, Moodle-XML, H5P, .lmenc) oder eingefügter Text', run: () => this._import(null) },
        '-',
        { label: '🧱 Struktur importieren …', title: 'Books, Bereiche und Abschnitte aus einer Tabelle (.ods, .xlsx, .csv), einer Ordnerstruktur oder einer Gliederung anlegen – nur Ordner, keine Inhalte', run: () => import('./structure-import.js').then((m) => m.openStructureImport(this.app, { where: 'notebook', onDone: () => this.refresh() })) },
        { label: '🟪 OneNote übernehmen …', title: 'Exportiertes OneNote-Notizbuch (.onepkg) oder Abschnitt (.one): Seiten mit PDFs und Anlagen als Module „Anhang“', run: () => openOneNoteImport(this.app, { onDone: async () => { this._saveOpen(); await this.refresh(); } }) },
        '-',
        { label: '🤖 KI-Assistent …', title: 'Eigene KI (Claude, ChatGPT …): live verbinden (MCP, Änderungen annehmen/verwerfen) oder Prompt kopieren und JSON einfügen', run: () => this.app.navigateToView('teacher-ai-prompt') },
      ], ...this._below(addBtn), { anchor: addBtn });
    });
    // 📂 Datei öffnen und Dateien auf die Seite ziehen: wie „Öffnen mit“ der installierten App (file-open.js) –
    // ansehen, dann 📓 Im Notizbuch ablegen…; danach den Baum neu laden.
    const openFiles = async (files) => {
      if (!files.length) return;
      const { handleOpenedFiles } = await import('./file-open.js');
      await handleOpenedFiles(this.app, files);
      this._saveOpen();
      await this.refresh();
    };
    const pickFiles = (accept = null) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.multiple = true; // .xopp zusammen mit ihrem PDF
      // .ipynb mit den Bildern aus seinem Ordner (mehrere Dateien wählen).
      input.accept = '.zlm,.odt,.ott,.docx,.odp,.odg,.pptx,.ppt,.pdf,.xopp,.ipynb,.png,.jpg,.jpeg,.gif,.webp,.svg';
      if (accept) input.accept = accept;
      input.addEventListener('change', () => void openFiles([...input.files]));
      input.click();
    };
    const view = document.getElementById('view-teacher-notebooks');
    const withFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
    view?.addEventListener('dragover', (e) => {
      if (e.defaultPrevented || !withFiles(e)) return; // Verschieben im Baum trägt keine Dateien
      e.preventDefault();
      view.classList.add('nb-file-drop');
    });
    view?.addEventListener('dragleave', (e) => { if (!view.contains(e.relatedTarget)) view.classList.remove('nb-file-drop'); });
    view?.addEventListener('drop', (e) => {
      view.classList.remove('nb-file-drop');
      if (e.defaultPrevented || !withFiles(e) || !e.dataTransfer.files.length) return;
      e.preventDefault();
      void openFiles([...e.dataTransfer.files]);
    });
    document.getElementById('btnNotebookExpand')?.addEventListener('click', () => this._expandAll(true));
    document.getElementById('btnNotebookCollapse')?.addEventListener('click', () => this._expandAll(false));
    this._search?.addEventListener('input', () => this._render());
    this._view = VIEWS.includes(localStorage.getItem(VIEW_KEY)) ? localStorage.getItem(VIEW_KEY) : 'all';
    document.querySelectorAll('[data-nb-view]').forEach((btn) => btn.addEventListener('click', () => {
      this._view = btn.dataset.nbView;
      try { localStorage.setItem(VIEW_KEY, this._view); } catch (_) { /* privat */ }
      this._render();
    }));

    // Kontextmenü schließen: Klick daneben, Escape, Scrollen.
    document.addEventListener('click', (e) => { if (!e.target.closest('.nb-menu')) this._closeMenu(); });
    // Strg+↑ oder ⌫: eine Ebene heraus (nicht beim Tippen).
    document.addEventListener('keydown', (e) => {
      if (!this._focus || !document.getElementById('view-teacher-notebooks')?.classList.contains('active')) return;
      if (!((e.key === 'ArrowUp' && (e.ctrlKey || e.metaKey)) || (e.key === 'Backspace' && !e.ctrlKey && !e.altKey))) return;
      const t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      if (document.querySelector('.confirm-overlay:not(.hidden)')) return;
      e.preventDefault();
      this._focusUp();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (!this._menu && this._sel.size && !document.querySelector('.confirm-overlay:not(.hidden)')) this._clearSel();
      this._closeMenu();
    });
    window.addEventListener('resize', () => this._closeMenu());
    this._preview = new NotebookPreview(this);
  }

  /**
   * Offene KI-Änderungen (dauerhafter Zugang): einmal je Anzahl ein Hinweis mit Sprung in den
   * KI-Assistenten – damit nichts Vorläufiges vergessen wird.
   */
  async _noteOpenAiRuns() {
    const res = await this.app.api.getAiBridgeSessions().catch(() => null);
    const count = (res?.sessions || []).reduce((n, x) => n + (x.openRuns?.length || 0), 0);
    if (!count || count === this._aiRunsNoted) return;
    this._aiRunsNoted = count;
    this.app.showToast(`🤖 ${count} offene KI-Änderung${count === 1 ? '' : 'en'} – unter 📥 → 🤖 KI-Assistent annehmen oder ablehnen.`, 'info');
  }

  async refresh() {
    const data = await this.app.api.getNotebooks();
    if (failed(data) || !Array.isArray(data.nodes)) {
      this._tree.innerHTML = `<div class="empty-state"><p>Fehler: ${escapeHtml(data?.message || 'Notebooks nicht abrufbar')}</p></div>`;
      return;
    }
    this._data = data;
    void this._loadReach();
    void this._loadMirror();
    void this._loadSicherung();
    void this._noteOpenAiRuns();
    // Module mit offenem Entwurf (nicht gespeicherte Änderungen) markieren.
    try {
      const drafts = await this.app.api.listDrafts();
      this._draftIds = new Set((Array.isArray(drafts) ? drafts : []).map((d) => d.moduleId).filter(Boolean));
    } catch (_) { this._draftIds = new Set(); }
    // Die Modul-Ansichten lesen Tags und Rechte aus state.topics.
    this.app.state.topics = data.topics;
    this.app.topicsView.renderCounts();
    if (!(this.app.state.tags || []).length) await this.app.loadTags();
    this._index();
    this._render();
    this._preview.refresh();
    this._applyReveal();
  }

  /**
   * Schnellsuche (quick-search.js): den Treffer im Baum zeigen – Suchfeld mit seinem Titel, alles
   * statt eines Ordners, Reiter „Alles“; mit offener Vorschau steht er rechts.
   */
  async reveal(item) {
    this._pendingReveal = item;
    if (this._search) this._search.value = item.title || '';
    this._setFocusQuiet(null);
    if (this._view !== 'all') {
      this._view = 'all';
      try { localStorage.setItem(VIEW_KEY, 'all'); } catch (_) { /* privat */ }
    }
    if (document.getElementById('view-teacher-notebooks')?.classList.contains('active')) await this.refresh();
    else this.app.navigateToView('teacher-notebooks');
  }

  _applyReveal() {
    const it = this._pendingReveal;
    if (!it || !this._data) return;
    this._pendingReveal = null;
    if (this._preview.open) {
      if (it.kind === 'node') {
        const node = this._data.nodes.find((n) => n.id === it.id);
        if (node) this._preview.showNode(node);
      } else {
        const topic = [...(this._data.topics || []), ...(this._data.granted || [])].find((t) => t.id === it.topicId);
        const mod = topic && (it.kind === 'module' ? (topic.modules || []).find((m) => m.id === it.id) : this._singleDocOf(topic));
        if (mod) void this._preview.showModule(topic, mod);
        else if (topic) this._preview.showTopic(topic);
      }
    }
    requestAnimationFrame(() => this._tree.querySelector('.nb-hit')?.scrollIntoView({ block: 'center' }));
  }

  /** Sicherung: in der Nextcloud geänderte .zlm – Leiste über dem Baum, nur wenn es welche gibt. */
  async _loadSicherung() {
    let bar = document.getElementById('nbSicherungBar');
    const res = await this.app.api.getSicherungChanged().catch(() => null);
    const files = Array.isArray(res?.files) ? res.files : [];
    if (!files.length) { bar?.remove(); return; }
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'nbSicherungBar';
      bar.className = 'nb-sicherung-bar';
      this._selBar?.parentNode?.insertBefore(bar, this._selBar);
    }
    bar.innerHTML = `<span>✏️ <strong>${files.length} Datei${files.length === 1 ? '' : 'en'} in der Nextcloud geändert</strong>
      <span class="hint">– z. B. im lm-editor bearbeitet. Bis du entscheidest, überschreibt die App sie nicht.</span></span>
      <button type="button" class="btn btn-primary btn-sm">Ansehen …</button>`;
    bar.querySelector('button').addEventListener('click', () => this._sicherungDialog(files));
  }

  async _sicherungDialog(files) {
    const overlay = document.createElement('div');
    overlay.className = 'confirm-overlay';
    const row = (f, i) => `<li class="nb-sich-row" data-i="${i}">
        <div><strong>${escapeHtml(f.title || f.path.split('/').pop())}</strong>
          <div class="hint"><code>${escapeHtml(f.path)}</code>${f.changedAt ? ` · bemerkt ${new Date(f.changedAt).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })}` : ''}</div></div>
        <span class="nb-sich-actions">
          <button type="button" class="btn btn-secondary btn-sm" data-act="compare" title="Bisherigen Stand der App und die Datei aus der Nextcloud nebeneinander ansehen – Unterschiede sind markiert.">🔍 Vergleichen</button>
          <button type="button" class="btn btn-primary btn-sm" data-act="take" title="Die Datei aus der Nextcloud wird zum Stand in der App. Der bisherige Stand der App kommt nach _Gesichert.">⬇ Übernehmen</button>
          <button type="button" class="btn btn-secondary btn-sm" data-act="discard" title="Die Datei aus der Nextcloud kommt nach _Gesichert, die App schreibt ihre Fassung.">✖ Verwerfen</button>
        </span></li>`;
    overlay.innerHTML = `<div class="import-modules-card" style="max-width:760px">
      <h3>✏️ In der Nextcloud geändert</h3>
      <p class="hint">Diese Dateien in <code>Sicherung</code> wurden außerhalb der App gespeichert. <strong>Vergleichen</strong> zeigt
        den bisherigen Stand der App und die neue Fassung nebeneinander. <strong>Übernehmen</strong> macht sie zum Stand
        in der App (Dokument, eigene eingebettete Quizze, Beschriftung bzw. Quiz/HTML-App); der bisherige Stand der App liegt danach als
        „… (App).zlm“ unter <code>_Gesichert</code>. <strong>Verwerfen</strong> legt die Datei dorthin und schreibt wieder die Fassung der App.</p>
      <ul class="nb-sich-list">${files.map(row).join('')}</ul>
      <div class="confirm-actions"><button type="button" class="btn btn-secondary nb-sich-close">Schließen</button></div></div>`;
    document.body.appendChild(overlay);
    const close = () => { overlay.remove(); void this.refresh(); };
    overlay.querySelector('.nb-sich-close').addEventListener('click', close);
    overlay.addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-act]');
      if (!btn) { if (e.target === overlay) close(); return; }
      const li = btn.closest('[data-i]');
      const f = files[Number(li.dataset.i)];
      // Übernehmen/Verwerfen – aus der Liste und aus dem Vergleich; true, wenn erledigt.
      const decide = async (act) => {
        if (act === 'discard' && !(await this.app.appConfirm(`„${f.title}“ verwerfen?\n\nDie Datei aus der Nextcloud kommt nach _Gesichert, die App schreibt ihre Fassung.`))) return false;
        li.querySelectorAll('button').forEach((b) => { b.disabled = true; });
        const res = act === 'take' ? await this.app.api.takeOverSicherung(f.key) : await this.app.api.discardSicherung(f.key);
        if (failed(res)) {
          li.querySelectorAll('button').forEach((b) => { b.disabled = false; });
          this.app.showToast(`„${f.title}“: ${res?.message || 'Das ging nicht.'}`, 'error');
          return false;
        }
        li.innerHTML = `<div>${act === 'take' ? '✅ übernommen' : '✖ verworfen'}: <strong>${escapeHtml(f.title)}</strong>${res.quizzes ? ` <span class="hint">(${res.quizzes} Quiz${res.quizzes === 1 ? '' : 'ze'} aktualisiert)</span>` : ''}</div>`;
        return true;
      };
      if (btn.dataset.act === 'compare') { void openSicherungCompare(this.app, f, { onDecide: decide }); return; }
      await decide(btn.dataset.act);
    });
  }

  /**
   * „Erreichbar über“ wird nachgereicht: Der Server muss dafür alle Links auflösen, und auf
   * den Baum soll niemand warten. Bis dahin bleibt der bisherige Stand stehen.
   */
  async _loadReach() {
    const call = (this._reachCall = (this._reachCall || 0) + 1);
    const reach = await this.app.api.getReach().catch(() => null);
    if (call !== this._reachCall) return;
    this._reach = reach;
    for (const [row, topic] of this._reachRows || []) this._fillReach(row, topic);
  }

  /** Zeile „Erreichbar über“ eines Lernthemas setzen – beim Zeichnen und wenn die Daten nachkommen. */
  _fillReach(row, topic) {
    const slot = row.querySelector('.nb-reach-slot');
    if (!slot) return;
    slot.innerHTML = this._reachLine(topic);
    slot.querySelector('.nb-reach-anon')?.addEventListener('click', (e) => {
      e.stopPropagation();
      const list = this._reach?.[topic.id]?.anonymous || [];
      const open = (anon) => this.app.linksView._openShareDialog({ id: anon.id, name: anon.name }, 'practice');
      if (list.length === 1) { open(list[0]); return; }
      // Mehrere anonyme Links: erst wählen, welcher.
      const r = e.currentTarget.getBoundingClientRect();
      showContextMenu(r.left, r.bottom + 4, list.map((anon) => ({ label: `🌐 ${anon.name || 'Link ohne Namen'}`, onClick: () => open(anon) })));
    });
  }

  // ---------- Daten ----------

  _index() {
    const { nodes, placements, topics, granted } = this._data;
    this._nodes = new Map(nodes.map((n) => [n.id, n]));
    this._topics = new Map([...topics, ...granted].map((t) => [t.id, t]));
    // Per Use erworbene Books, Bereiche, Abschnitte: ein Eintrag wie ein
    // Lernthema (Platz „offer:<id>“), darin die Struktur des Anbieters.
    for (const m of this._data.mirrors || []) {
      const key = 'offer:' + m.offerId;
      this._topics.set(key, { id: key, title: m.title, isMirror: true, mirror: m, modules: [] });
    }
    this._childNodes = new Map();
    for (const n of [...nodes].sort((a, b) => a.orderIndex - b.orderIndex)) {
      const key = n.parentId || '';
      if (!this._childNodes.has(key)) this._childNodes.set(key, []);
      this._childNodes.get(key).push(n);
    }
    this._childTopics = new Map();
    this._placeOf = new Map();
    // 🔗 Links: ein Eintrag, der sich wie das Original verhält (gleiche ID – Öffnen, Bearbeiten, Zuweisen
    // gehen ans Original), aber seinen eigenen Platz hat. Plätze und Links teilen sich die Reihenfolge.
    this._linksOf = new Map();
    const entries = placements.filter((p) => this._topics.has(p.topicId))
      .map((p) => ({ order: p.orderIndex, nodeId: p.nodeId, topic: this._topics.get(p.topicId), place: p }));
    for (const l of this._data.links || []) {
      const topic = this._topics.get(l.topicId);
      if (!topic?.isOwn) continue;
      const entry = Object.create(topic);
      Object.assign(entry, { isLink: true, linkId: l.id, linkNodeId: l.nodeId || null });
      entries.push({ order: l.orderIndex, nodeId: l.nodeId, topic: entry });
      if (!this._linksOf.has(l.topicId)) this._linksOf.set(l.topicId, []);
      this._linksOf.get(l.topicId).push(l);
    }
    for (const e of entries.sort((a, b) => a.order - b.order)) {
      const key = e.nodeId || '';
      if (!this._childTopics.has(key)) this._childTopics.set(key, []);
      this._childTopics.get(key).push(e.topic);
      if (e.place) this._placeOf.set(e.place.topicId, e.place);
    }
  }

  /** Wo ein Eintrag im Baum steht: Link → sein Knoten, sonst der Platz des Lernthemas. */
  _nodeOfEntry(t) {
    return t.isLink ? t.linkNodeId : (this._placeOf.get(t.id)?.nodeId || null);
  }

  /** Schlüssel eines Eintrags unter seinen Geschwistern (Original und Link haben dieselbe ID). */
  _slotOf(t) {
    return t.isLink ? 'l:' + t.linkId : 'p:' + t.id;
  }

  _nodesIn(id) { return this._childNodes.get(id || '') || []; }
  _topicsIn(id) { return this._childTopics.get(id || '') || []; }

  /**
   * Alle Lernthemen unterhalb eines Knotens – mit denen, die per 🔗 Link darin stehen, jedes nur einmal.
   * `links: false` nur die, die dort ihren Platz haben (z. B. was beim Löschen umzieht).
   */
  _topicsBelow(id, { links = true } = {}) {
    const all = [];
    const walk = (nodeId) => {
      all.push(...this._topicsIn(nodeId).filter((t) => links || !t.isLink));
      for (const n of this._nodesIn(nodeId)) walk(n.id);
    };
    walk(id);
    const seen = new Set();
    return all.filter((t) => !seen.has(t.id) && seen.add(t.id));
  }

  _isInside(nodeId, ancestorId) {
    for (let n = this._nodes.get(nodeId); n; n = this._nodes.get(n.parentId)) if (n.id === ancestorId) return true;
    return false;
  }

  _path(nodeId) {
    const out = [];
    for (let n = this._nodes.get(nodeId); n; n = this._nodes.get(n.parentId)) out.unshift(n.title);
    return out.join(' › ');
  }

  // ---------- Auf- und Zuklappen ----------

  _saveOpen() {
    try { localStorage.setItem(OPEN_KEY, JSON.stringify([...this._open])); } catch (_) {}
  }

  _toggle(key) {
    if (this._open.has(key)) this._open.delete(key); else this._open.add(key);
    this._saveOpen();
    this._render();
  }

  _expandAll(open) {
    this._open = new Set();
    if (open) {
      for (const n of this._data.nodes) this._open.add('n:' + n.id);
      this._open.add('n:');
    }
    this._saveOpen();
    this._render();
  }

  // ---------- Hineinwechseln ----------

  /** Nur noch diesen Knoten (null = alles) zeigen; er ist aufgeklappt. */
  _setFocusQuiet(id) {
    this._focus = id;
    try { localStorage.removeItem(FOCUS_KEY); } catch (_) { /* privat */ }
  }

  _setFocus(id) {
    this._focus = id || null;
    try {
      if (this._focus) localStorage.setItem(FOCUS_KEY, this._focus); else localStorage.removeItem(FOCUS_KEY);
    } catch (_) { /* privat */ }
    this._render();
    this._tree.scrollTop = 0;
  }

  _focusUp() {
    if (this._focus) this._setFocus(this._nodes.get(this._focus)?.parentId || null);
  }

  /** Feste Pfadzeile über dem Baum: ⤴ · 📓 Alle › Book › Bereich – jedes Glied springt dorthin und nimmt Gezogenes auf. */
  _renderCrumbs() {
    const box = this._crumbs;
    if (!box) return;
    box.innerHTML = '';
    const chain = [];
    for (let n = this._nodes.get(this._focus); n; n = this._nodes.get(n.parentId)) chain.unshift(n);
    const btn = (cls, html, title) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `nb-crumb ${cls}`;
      b.innerHTML = html;
      b.title = title;
      box.appendChild(b);
      return b;
    };
    const up = btn('nb-crumb-up', '⤴', chain.length ? 'Eine Ebene heraus (Strg+↑ oder ⌫)' : 'Ganz oben');
    up.setAttribute('aria-label', 'Eine Ebene heraus');
    up.disabled = !chain.length;
    up.addEventListener('click', () => this._focusUp());
    const root = btn('', '📓 Alle', 'Alle Books zeigen – hierher ziehen legt Lernthemen unter „Unsortiert“');
    if (!chain.length) root.setAttribute('aria-current', 'location');
    root.addEventListener('click', () => { if (this._focus) this._setFocus(null); });
    this._bindDrop(root, { type: 'node', id: null, kind: null }, { into: true });
    chain.forEach((n, i) => {
      const sep = document.createElement('span');
      sep.className = 'nb-crumb-sep';
      sep.textContent = '›';
      box.appendChild(sep);
      const last = i === chain.length - 1;
      const c = btn('', `${KIND[n.kind].icon} ${escapeHtml(n.title)}`, last ? n.title : `Zu „${n.title}“ – hierher ziehen legt es hinein`);
      if (last) c.setAttribute('aria-current', 'location');
      else c.addEventListener('click', () => this._setFocus(n.id));
      this._bindDrop(c, { type: 'node', id: n.id, kind: n.kind }, { into: true });
      if (last) {
        // Das Menü des Ordners, in dem man steht (Neuer Bereich, Lernthema, …).
        const menu = btn('nb-menu-btn', '⋯', `Aktionen für „${n.title}“`);
        menu.setAttribute('aria-label', 'Aktionen');
        const open = (x, y) => this._openMenu(this._nodeMenu(n), x, y);
        menu.addEventListener('click', (e) => { e.stopPropagation(); const r = menu.getBoundingClientRect(); open(r.left, r.bottom); });
        c.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); open(e.clientX, e.clientY); });
      }
    });
    if (chain.length && this._query) {
      const hint = document.createElement('span');
      hint.className = 'nb-crumb-hint';
      hint.textContent = 'Suche nur hier – 📓 Alle sucht überall';
      box.appendChild(hint);
    }
  }

  // ---------- Zeichnen ----------

  _render() {
    if (!this._data) return;
    const query = (this._search?.value || '').trim().toLowerCase();
    this._query = query;
    this._tree.innerHTML = '';
    this._reachRows = [];
    document.querySelectorAll('[data-nb-view]').forEach((btn) => {
      const on = btn.dataset.nbView === this._view;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', String(on));
    });

    if (this._focus && !this._nodes.has(this._focus)) this._setFocusQuiet(null);
    this._renderCrumbs();

    const frag = document.createDocumentFragment();
    if (this._focus) {
      // Hineingewechselt: der Inhalt dieses Knotens auf oberster Ebene.
      for (const kid of this._nodesIn(this._focus)) {
        const el = this._renderNode(kid, 0);
        if (el) frag.appendChild(el);
      }
      for (const t of this._topicsIn(this._focus)) {
        if (query && !this._topicHasMatch(t)) continue;
        if (!this._topicInView(t)) continue;
        frag.appendChild(this._renderTopic(t, 0));
      }
    } else {
      const unsorted = this._topicsIn(null);
      if (unsorted.length) frag.appendChild(this._renderUnsorted(unsorted));
      for (const book of this._nodesIn(null)) {
        const el = this._renderNode(book, 0);
        if (el) frag.appendChild(el);
      }
    }
    this._tree.appendChild(frag);
    this._syncSel();

    if (!this._tree.children.length && this._focus) {
      this._tree.innerHTML = query
        ? '<div class="empty-state"><p>Hier nichts gefunden. Unter <strong>📓 Alle</strong> sucht es überall.</p></div>'
        : '<div class="empty-state"><p>Noch leer. Mit <strong>⋯</strong> in der Pfadzeile etwas anlegen, mit <strong>⤴</strong> zurück.</p></div>';
    } else if (!this._tree.children.length) {
      this._tree.innerHTML = query
        ? '<div class="empty-state"><p>Nichts gefunden.</p></div>'
        : this._view === 'quizzes' && this._data.topics.length
          ? '<div class="empty-state"><span class="empty-icon">🧩</span><p>Noch keine Quizze. Unter <strong>Alles</strong> stehen die Lernthemen mit Dokumenten.</p></div>'
        : `<div class="empty-state"><span class="empty-icon">📓</span>
            <p>Noch keine Notebooks. Mit <strong>➕ Neu ▾ → Neues Book</strong> geht es los – oder lege Lernthemen an, sie erscheinen dann unter „Unsortiert“.</p></div>`;
    }
  }

  _matches(text) {
    return !this._query || String(text || '').toLowerCase().includes(this._query);
  }

  /** Gehört das Modul in den gewählten Reiter? */
  _moduleInView(mod) {
    return this._view === 'all' || (this._view === 'docs' ? isDocLike(mod) : !isDocLike(mod));
  }

  /**
   * Steht das Lernthema im gewählten Reiter? Unter 🧩 Quizze nur mit Quizzen (leere Zweige fallen weg),
   * unter 📄 Dokumente alles außer reinen Quiz-Lernthemen – ein neues, leeres bleibt sichtbar.
   */
  _topicInView(topic) {
    if (this._view === 'all') return true;
    if (topic.isMirror) return this._view === 'docs' || topic.mirror.topics.some((t) => this._topicInView(t));
    const roots = (topic.modules || []).filter((m) => !m.parentId);
    if (this._view === 'docs') return !roots.length || roots.some(isDocLike);
    return roots.some((m) => !isDocLike(m));
  }

  /** Unter 🧩 Quizze verschwinden Bereiche und Abschnitte ohne Quiz darin. */
  _nodeInView(node) {
    return this._view !== 'quizzes' || this._topicsBelow(node.id).some((t) => this._topicInView(t));
  }

  /** Bei aktiver Suche: Passt der Knoten selbst oder etwas darin? */
  _nodeHasMatch(node) {
    if (this._matches(node.title) || this._tagsMatch(node.tagIds)) return true;
    return this._topicsIn(node.id).some((t) => this._topicHasMatch(t)) || this._nodesIn(node.id).some((n) => this._nodeHasMatch(n));
  }

  _topicHasMatch(topic) {
    if (topic.isMirror) return this._matches(topic.title) || topic.mirror.topics.some((t) => this._topicHasMatch(t));
    return this._topicItselfMatches(topic) || (topic.modules || []).some((m) => this._matches(m.title));
  }

  /** Titel oder Tag des Lernthemas passt – dann gehört alles darin zum Treffer. */
  _topicItselfMatches(topic) {
    return this._matches(topic.title) || this._tagsMatch(topic.tagIds) || this._tagsMatch(this._placeOf.get(topic.id)?.inheritedTagIds);
  }

  /** Bei aktiver Suche: Passt der Name eines dieser Tags? */
  _tagsMatch(tagIds) {
    if (!this._query || !tagIds?.length) return false;
    const names = new Map((this.app.state.tags || []).map((t) => [t.id, t.name]));
    return tagIds.some((id) => this._matches(names.get(id)));
  }

  _isOpen(key) {
    return !!this._query || this._open.has(key);
  }

  _row({ key, depth, icon, title, num = '', meta = '', extra = '', twisty = true, twistyKey = null, open = false, cls = '', drag = null }) {
    const row = document.createElement('div');
    row.className = `nb-row ${cls} ${this._preview?.currentKey === key ? 'nb-current' : ''}`;
    row.style.setProperty('--depth', depth);
    row.dataset.key = key;
    if (drag) row.draggable = true;
    row.innerHTML = `
      ${twisty ? `<button type="button" class="nb-twisty" aria-expanded="${open}" title="${open ? 'Zuklappen' : 'Aufklappen'}">${open ? '▾' : '▸'}</button>` : '<span class="nb-twisty-space"></span>'}
      <span class="nb-icon" aria-hidden="true">${icon}</span>
      ${num ? `<span class="nb-num" title="Nummer der Dokumente">${escapeHtml(num)}</span>` : ''}
      <span class="nb-title" title="${escapeAttr(title)}">${escapeHtml(title)}</span>
      ${meta ? `<span class="nb-meta">${meta}</span>` : ''}
      ${extra}
      <button type="button" class="nb-menu-btn" title="Aktionen" aria-label="Aktionen">⋯</button>`;
    if (twisty) {
      row.querySelector('.nb-twisty').addEventListener('click', (e) => { e.stopPropagation(); this._toggle(twistyKey || key); });
      // Mit eigenem Schlüssel (Dokument mit Quizzen) bleibt der Titel die Vorschau.
      if (!twistyKey) row.querySelector('.nb-title').addEventListener('click', () => this._toggle(key));
    }
    if (drag) this._bindDrag(row, drag);
    return row;
  }

  /** Die Zeile hervorheben, die rechts in der Vorschau steht. */
  _markCurrent() {
    const key = this._preview?.currentKey;
    this._tree.querySelectorAll('.nb-row.nb-current').forEach((r) => r.classList.remove('nb-current'));
    if (key) this._tree.querySelector(`.nb-row[data-key="${CSS.escape(key)}"]`)?.classList.add('nb-current');
  }

  _menuOn(row, items) {
    const open = (x, y) => this._openMenu(items(), x, y);
    row.querySelector('.nb-menu-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      const r = e.currentTarget.getBoundingClientRect();
      open(r.right, r.bottom);
    });
    row.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      open(e.clientX, e.clientY);
    });
  }

  _renderUnsorted(topics) {
    const shown = topics.filter((t) => this._topicInView(t) && (!this._query || this._topicHasMatch(t)));
    if (!shown.length) return document.createDocumentFragment();
    const wrap = document.createElement('div');
    const open = this._isOpen('n:');
    const row = this._row({
      key: 'n:', depth: 0, icon: '📥', title: 'Unsortiert', open, cls: 'nb-node nb-unsorted',
      meta: `${shown.length} Lernthem${shown.length === 1 ? 'a' : 'en'}`,
    });
    row.querySelector('.nb-menu-btn').remove();
    this._bindDrop(row, { type: 'node', id: null, kind: null });
    wrap.appendChild(row);
    if (open) for (const t of shown) wrap.appendChild(this._renderTopic(t, 1));
    return wrap;
  }

  _renderNode(node, depth) {
    if (this._query && !this._nodeHasMatch(node)) return null;
    if (!this._nodeInView(node)) return null;
    const key = 'n:' + node.id;
    const open = this._isOpen(key);
    const topicCount = this._topicsBelow(node.id).filter((t) => this._topicInView(t)).length;
    const kids = this._nodesIn(node.id);
    const parts = [];
    if (kids.length) parts.push(`${kids.length} ${kids.length === 1 ? (kids[0].kind === 'area' ? 'Bereich' : 'Abschnitt') : 'Unterordner'}`);
    parts.push(`${topicCount} Lernthem${topicCount === 1 ? 'a' : 'en'}`);

    const wrap = document.createElement('div');
    const row = this._row({
      key, depth, icon: KIND[node.kind].icon, title: node.title, open, num: this._data.nodeNumbers?.[node.id] || '',
      cls: `nb-node nb-kind-${node.kind}`, meta: parts.join(' · '),
      extra: this._chips(node.tagIds) + this._docBadge(node)
        + `<button type="button" class="nb-dive" title="Hineinwechseln – nur „${escapeAttr(node.title)}“ zeigen" aria-label="Hineinwechseln">⤵</button>`,
      drag: { type: 'node', id: node.id, kind: node.kind },
    });
    row.querySelector('.nb-dive').addEventListener('click', (e) => { e.stopPropagation(); this._setFocus(node.id); });
    row.querySelector('[data-badge="numbering"]')?.addEventListener('click', (e) => { e.stopPropagation(); this._editNumbering(node); });
    row.querySelector('[data-badge="docs"]')?.addEventListener('click', (e) => { e.stopPropagation(); this._editDocSettings(node); });
    row.querySelector('.nb-title').addEventListener('click', () => { if (this._preview.open) this._preview.showNode(node); });
    this._menuOn(row, () => this._nodeMenu(node));
    this._bindDrop(row, { type: 'node', id: node.id, kind: node.kind });
    // Bereiche und Abschnitte lassen sich mit auswählen (mehrere auf einmal verschieben); ein Book steht immer oben.
    if (node.kind !== 'book') this._selectable(row, { type: 'node', id: node.id, kind: node.kind });
    wrap.appendChild(row);
    if (open) {
      for (const kid of kids) {
        const el = this._renderNode(kid, depth + 1);
        if (el) wrap.appendChild(el);
      }
      for (const t of this._topicsIn(node.id)) {
        if (this._query && !this._topicHasMatch(t)) continue;
        if (!this._topicInView(t)) continue;
        wrap.appendChild(this._renderTopic(t, depth + 1));
      }
    }
    return wrap;
  }

  /** Worüber Schüler wirklich an dieses Lernthema kommen – anonyme Links zum Zurückziehen anklickbar. */
  _reachLine(topic) {
    if (topic.teacherOnly || !this._reach) return '';
    const r = this._reach[topic.id] || { classes: [], anonymous: [], exam: false };
    const anon = r.anonymous.length
      ? ` <button type="button" class="nb-reach-anon" title="${escapeAttr(`Link ansehen oder zurückziehen: ${r.anonymous.map((a) => a.name || 'ohne Namen').join(', ')}`)}">${r.anonymous.length === 1 ? 'anonymer Link' : `${r.anonymous.length} anonyme Links`}</button>` : '';
    const span = (cls, html, title) => `<span class="nb-reach ${cls}" title="${escapeAttr(title)}">${html}</span>`;
    if (topic.isOwn && !topic.selected) {
      // Quizze, die in Dokumenten anderer Lernthemen stecken, kommen trotzdem mit diesen Dokumenten zu den Schülern.
      const via = this._viaDocsOf(topic);
      const pureQuizzes = via.length && !(topic.modules || []).some((m) => !m.parentId && isDocLike(m));
      if (pureQuizzes) {
        const classes = [...new Set(via.flatMap(({ uses }) => uses.flatMap((u) => this._reach[u.topic.id]?.classes || [])))];
        const docs = [...new Set(via.flatMap(({ uses }) => uses.map((u) => `„${u.doc.title}“ (${u.topic.title})`)))];
        return span('via', `🧩 Über Dokumente erreichbar${classes.length ? `: ${escapeHtml(classes.join(', '))}` : ''}`,
          `Dieses Lernthema ist selbst nicht freigegeben. ${via.length === 1 ? 'Ein Quiz kommt' : `${via.length} Quizze kommen`} aber mit ${docs.length === 1 ? 'dem Dokument' : 'den Dokumenten'} ${docs.join(', ')} zu den Schülern${classes.length ? ` (${classes.join(', ')})` : ''}.`);
      }
      const waiting = [...r.classes, ...(r.anonymous.length ? ['anonymer Link'] : [])];
      if (r.exam && !waiting.length) return span('exam', '📝 Nur über den Link der Klassenarbeit', 'Im Notizbuch aus: Nur die Klassenarbeit erreicht dieses Lernthema');
      const text = `🚫 Gesperrt${waiting.length ? ` (${waiting.join(', ')} ${waiting.length === 1 ? 'wartet' : 'warten'})` : ''}${r.exam ? ' · 📝 Klassenarbeit offen' : ''}`;
      const viaText = via.length ? ` · 🧩 ${via.length === 1 ? '1 Quiz' : `${via.length} Quizze`} über Dokumente` : '';
      return span('no', escapeHtml(text + viaText), `Für Schüler gesperrt.${waiting.length ? ` ${waiting.join(', ')} ${waiting.length === 1 ? 'wartet' : 'warten'} darauf.` : ''}${r.exam ? ' Der Link der Klassenarbeit bleibt offen.' : ''}${via.length ? ` Ausnahme: ${via.map(({ quiz }) => `„${quiz.title}“`).join(', ')} – in Dokumenten anderer Lernthemen eingebettet, kommt mit ihnen.` : ''}`);
    }
    const parts = [...r.classes.map(escapeHtml)];
    if (!parts.length && !anon && !r.exam) return span('none', 'Noch nirgends erreichbar', 'Keiner Klasse zugewiesen, kein Link');
    if (r.exam) parts.push('📝 Klassenarbeit');
    const text = parts.join(', ');
    return span('ok', `Erreichbar über: ${text}${text && anon ? ',' : ''}${anon}`, `Erreichbar über: ${[...r.classes, ...(r.anonymous.map((a) => `anonym: ${a.name}`)), ...(r.exam ? ['Klassenarbeit'] : [])].join(', ')}`);
  }

  /**
   * Das eine Dokument eines eigenen Lernthemas – dann erscheinen Lernthema und Dokument als eine Zeile
   * (📄). Mit zwei oder mehr Dokumenten bleibt es die Mappe (📘), unter 🧩 Quizze immer.
   */
  _singleDocOf(topic) {
    if (!topic.isOwn || topic.isMirror || this._view === 'quizzes') return null;
    const docs = (topic.modules || []).filter((m) => !m.parentId && isDocLike(m));
    return docs.length === 1 ? docs[0] : null;
  }

  /** Ist das Dokument „an“? Lernthema freigegeben und Dokument aktiv. */
  _compactOn(topic, doc) {
    return !!topic.selected && doc.moduleSelected !== false;
  }

  /**
   * Lernthema mit genau einem Dokument: eine Zeile. Klick öffnet das Dokument, ● und 🔒 gelten für
   * beide, darunter die eingebetteten Quizze und – getrennt – „🧩 Weitere Quizze“ (nicht eingebettet).
   */
  _renderCompact(topic, doc, depth) {
    const key = 't:' + topic.id;
    const roots = (topic.modules || []).filter((m) => !m.parentId).sort((a, b) => a.orderIndex - b.orderIndex);
    const modules = (topic.modules || []).slice();
    const nest = nestEmbedded(roots);
    const here = (nest.quizzesOf.get(doc.id) || []).map((q) => ({ q, home: topic }));
    const foreign = [...new Set(doc.quizIds || [])].filter((id) => !modules.some((m) => m.id === id))
      .map((id) => this._quizHome(id)).filter(Boolean);
    const embedded = [...here, ...foreign];
    const rest = nest.top.filter((m) => m.id !== doc.id && this._moduleInView(m));
    const kidsOf = (t, m) => (t.modules || []).filter((k) => k.parentId === m.id).sort((a, b) => a.orderIndex - b.orderIndex);
    const show = (m) => !this._query || this._topicItselfMatches(topic) || this._matches(doc.title) || this._matches(m.title)
      || modules.some((k) => k.parentId === m.id && this._matches(k.title));
    const open = rest.length > 0 && (this._query
      ? [...embedded.map((e) => e.q), ...rest, ...kidsOf(topic, doc)].some((m) => this._matches(m.title))
      : this._open.has(key));
    const type = (typeof H5P_TYPES !== 'undefined' && H5P_TYPES[doc.type]) || {};
    const on = this._compactOn(topic, doc);
    const mixed = !!topic.selected !== (doc.moduleSelected !== false);
    const lock = topic.teacherOnly
      ? '<span class="nb-badge nb-lock" title="Nur Lehrkraft: Schüler sehen dieses Lernthema nicht">🔒</span>'
      : this._lockBadge(topic, doc);
    const restMeta = rest.length ? ` · 🧩 ${rest.length === 1 ? '1 weiteres Quiz' : `${rest.length} weitere Quizze`}` : '';
    const row = this._row({
      key: 'm:' + doc.id, depth, icon: type.icon || '📄', title: topic.title, num: this._data.docNumbers?.[doc.id] || '',
      // Dokument und Lernthema sind eine Zeile: Aufklappen nur, wenn Quizze außerhalb des Dokuments da sind.
      twisty: rest.length > 0, twistyKey: key, open,
      cls: `nb-topic nb-compact ${on ? '' : 'nb-off'} ${this._query && this._matches(doc.title) ? 'nb-hit' : ''}`,
      meta: escapeHtml(type.name || doc.type) + this._unnumberedMeta(doc)
        + (embedded.length ? ` · ${embedded.length === 1 ? '1 Quiz' : `${embedded.length} Quizze`}` : '') + restMeta,
      extra: '<span class="nb-reach-slot"></span>' + this._linkBadge(topic) + lock
        + (this._draftIds?.has(doc.id) ? '<span class="nb-badge" title="Nicht gespeicherte Änderungen – beim Bearbeiten wiederherstellbar">📝 Entwurf</span>' : '')
        + (this._mirrorErrors?.has(doc.id) ? `<span class="nb-badge nb-warn" title="${escapeAttr(`Nextcloud: ${this._mirrorErrors.get(doc.id)}`)}">☁️ ⚠</span>` : '')
        + `<button type="button" class="nb-status ${on ? 'on' : ''}" title="${escapeAttr(mixed
          ? 'Lernthema und Dokument sind verschieden eingestellt – klicken gibt beide frei'
          : on ? 'Für Schüler freigegeben – klicken zum Sperren' : 'Nicht freigegeben – klicken zum Freigeben')}">${on ? '●' : '○'}</button>
           <button type="button" class="nb-edit" title="Bearbeiten">✏️</button>`,
      drag: { type: 'topic', id: topic.id },
    });
    if (doc.title && doc.title !== topic.title) row.querySelector('.nb-title').title = `${topic.title} – Dokument: ${doc.title}`;
    this._reachRows.push([row, topic]);
    this._fillReach(row, topic);
    row.querySelector('.nb-status').addEventListener('click', (e) => { e.stopPropagation(); this._setCompactOn(topic, doc, !on || mixed); });
    const openDoc = (action) => this.app.modulesView.openFrom('teacher-notebooks', topic.id, doc, action);
    const title = row.querySelector('.nb-title');
    title.addEventListener('click', () => { if (this._preview.open) this._preview.showModule(topic, doc); else openDoc('edit'); });
    title.addEventListener('dblclick', () => { if (this._preview.open) openDoc('edit'); });
    row.querySelector('.nb-edit').addEventListener('click', (e) => { e.stopPropagation(); openDoc('edit'); });
    this._menuOn(row, () => this._compactMenu(topic, doc));
    this._bindDrop(row, { type: 'topic', id: topic.id, own: true });
    this._selectable(row, { type: 'topic', id: topic.id, own: true });

    const wrap = document.createElement('div');
    wrap.appendChild(row);
    if (!open) return wrap;
    const withKids = (t, m, d, opts = {}) => {
      wrap.appendChild(this._renderModule(t, m, d, opts));
      for (const kid of kidsOf(t, m)) if (show(kid) || this._matches(m.title)) wrap.appendChild(this._renderModule(t, kid, d + 1));
    };
    for (const kid of kidsOf(topic, doc)) if (show(kid)) wrap.appendChild(this._renderModule(topic, kid, depth + 1));
    for (const { q, home } of embedded) {
      if (!show(q)) continue;
      withKids(home, q, depth + 1, { inDocs: home === topic ? nest.docsOf.get(q.id) : [doc], from: home === topic ? null : home });
    }
    const shownRest = rest.filter(show);
    if (shownRest.length) {
      const restKey = 'wq:' + topic.id;
      const restOpen = !!this._query || this._open.has(restKey);
      const group = this._row({
        key: restKey, depth: depth + 1, icon: '🧩', title: 'Weitere Quizze', open: restOpen,
        cls: 'nb-module nb-quiz-set',
        meta: `${rest.length === 1 ? '1 Quiz' : `${rest.length} Quizze`} · nicht im Dokument eingebettet`,
      });
      group.querySelector('.nb-title').title = 'Quizze dieses Lernthemas, die nicht im Dokument stehen – Schüler finden sie nach dem Dokument';
      this._menuOn(group, () => [
        { label: '➕ Neues Modul', run: () => this.app.modulesView.openFrom('teacher-notebooks', topic.id, null) },
        { label: '📥 Module importieren', run: () => this._import(null, topic) },
        ...this._splitItem(topic),
      ]);
      wrap.appendChild(group);
      if (restOpen) for (const m of shownRest) withKids(topic, m, depth + 2);
    }
    return wrap;
  }

  /** ● der kompakten Zeile: Lernthema und Dokument gemeinsam – waren sie verschieden, einmal ein Hinweis. */
  async _setCompactOn(topic, doc, target) {
    const mixed = !!topic.selected !== (doc.moduleSelected !== false);
    if (!!topic.selected !== target) {
      const res = await this.app.api.toggleTopicSelection(topic.id, target);
      if (failed(res)) { this.app.showToast('Fehler: ' + (res?.message || 'Nicht gespeichert'), 'error'); return; }
      topic.selected = target;
    }
    if ((doc.moduleSelected !== false) !== target) {
      const res = await this.app.api.toggleModuleSelection(topic.id, doc.id, target);
      if (failed(res)) { this.app.showToast('Fehler: ' + (res?.message || 'Nicht gespeichert'), 'error'); return; }
      doc.moduleSelected = target;
    }
    if (mixed) this.app.showToast(`Lernthema und Dokument waren verschieden eingestellt. Jetzt sind beide ${target ? 'freigegeben' : 'gesperrt'}.`, 'info');
    this._render();
  }

  /** 🔒 Nur Lehrkraft der kompakten Zeile: für Lernthema und Dokument zugleich. */
  async _setCompactTeacherOnly(topic, doc, target) {
    const mixed = !!topic.teacherOnly !== !!doc.teacherOnly;
    if (!!topic.teacherOnly !== target) {
      const res = await this.app.api.saveTopic({ id: topic.id, teacherOnly: target }, true);
      if (failed(res)) { this.app.showToast('Fehler: ' + (res?.message || 'Nicht gespeichert'), 'error'); return; }
    }
    // Ein gesperrtes Dokument (z. B. Klassenarbeit) bleibt, wie es ist – „Nur Lehrkraft“ ist dort schon inbegriffen.
    if (!!doc.teacherOnly !== target && (doc.teacherOnly || !doc.lockedForOthers)) {
      const res = await this.app.api.setModuleStudentLock(topic.id, doc.id, { teacherOnly: target });
      if (failed(res)) { this.app.showToast('Fehler: ' + (res?.message || 'Nicht gespeichert'), 'error'); return; }
    }
    if (mixed) this.app.showToast(`Lernthema und Dokument waren verschieden eingestellt. Jetzt gilt für beide: ${target ? '🔒 Nur Lehrkraft' : 'Schüler sehen es'}.`, 'info');
    await this.refresh();
  }

  /** Ein Menü für Lernthema und Dokument – ohne doppelte Einträge. */
  _compactMenu(topic, doc) {
    const open = (action) => this.app.modulesView.openFrom('teacher-notebooks', topic.id, doc, action);
    const docItems = this._moduleMenu(topic, doc)
      .filter((i) => i !== '-' && !/^(👁 Vorschau|✏️ Bearbeiten|📋 Duplizieren|🏷 Tags|📓 Lernthema für GoodNotes|↔️ Verschieben|📄 Kopieren nach|🗑 Löschen|🔒 Nur Lehrkraft|✓ 🔒 Nur Lehrkraft)/.test(i.label));
    const topicItems = this._topicMenu(topic)
      .filter((i) => i === '-' || !/^(🔒 Nur Lehrkraft|✓ 🔒 Nur Lehrkraft|✏️ Umbenennen)/.test(i.label))
      .map((i) => (i !== '-' && i.label.startsWith('🗑') ? { ...i, title: 'Das Lernthema samt Dokument und Quizzen löschen' } : i));
    const locked = !!(topic.teacherOnly || doc.teacherOnly);
    const at = topicItems.findIndex((i) => i !== '-' && i.label.startsWith('🗑'));
    const head = [
      { label: '✏️ Bearbeiten', run: () => open('edit') },
      { label: '👁 Vorschau', run: () => open('preview') },
      { label: '✏️ Umbenennen / Beschreibung', title: 'Lernthema und Dokument heißen gleich', run: () => this._editTopic(topic, doc) },
      ...docItems,
      '-',
    ];
    const lockItem = {
      label: locked ? '✓ 🔒 Nur Lehrkraft aufheben' : '🔒 Nur Lehrkraft',
      title: 'Gilt für Lernthema und Dokument – Schüler sehen es nicht, nur über den Link der Klassenarbeit',
      run: () => this._setCompactTeacherOnly(topic, doc, !locked),
    };
    return [...head, ...topicItems.slice(0, at), lockItem, ...topicItems.slice(at)];
  }

  _renderTopic(topic, depth, inMirror = false) {
    if (topic.isMirror) return this._renderMirror(topic, depth);
    if (topic.isLink) return this._renderLink(topic, depth);
    const single = inMirror ? null : this._singleDocOf(topic);
    if (single) return this._renderCompact(topic, single, depth);
    const key = 't:' + topic.id;
    // Bei der Suche nur aufklappen, wenn ein Modul passt – sonst wird es unübersichtlich.
    const open = this._query ? (topic.modules || []).some((m) => this._matches(m.title)) : this._open.has(key);
    const roots = (topic.modules || []).filter((m) => !m.parentId);
    const shownRoots = roots.filter((m) => this._moduleInView(m));
    const own = topic.isOwn;
    const status = own
      ? `<button type="button" class="nb-status ${topic.selected ? 'on' : ''}" title="${topic.selected ? 'Für Schüler freigegeben – klicken zum Sperren' : 'Nicht freigegeben – klicken zum Freigeben'}">${topic.selected ? '●' : '○'}</button>`
      : `<span class="nb-badge" title="Zur Nutzung erworben – gehört ${escapeAttr(topic.ownerName || '')}">🔗 ${escapeHtml(topic.ownerName || '')}</span>`;
    const wrap = document.createElement('div');
    // Nur Quizze darin: 🧩 Quiz-Sammlung statt Mappe.
    const quizSet = own && roots.length > 0 && !roots.some(isDocLike);
    const row = this._row({
      key, depth, icon: quizSet ? '🧩' : own ? '📘' : '📗', title: topic.title, open,
      cls: `nb-topic ${own ? '' : 'nb-granted'} ${own && !topic.selected ? 'nb-off' : ''}`,
      meta: quizSet ? (shownRoots.length === 1 ? '1 Quiz' : `${shownRoots.length} Quizze`) : this._countText(shownRoots.length),
      extra: '<span class="nb-reach-slot"></span>' + this._linkBadge(topic) + (topic.teacherOnly ? '<span class="nb-badge nb-lock" title="Nur Lehrkraft: Schüler sehen dieses Lernthema nicht">🔒</span>' : '') + status,
      drag: inMirror ? null : { type: 'topic', id: topic.id },
    });
    this._reachRows.push([row, topic]);
    this._fillReach(row, topic);
    row.querySelector('.nb-status')?.addEventListener('click', async (e) => {
      e.stopPropagation();
      await this.app.api.toggleTopicSelection(topic.id, !topic.selected);
      topic.selected = !topic.selected;
      this._render();
    });
    row.querySelector('.nb-title').addEventListener('click', () => { if (this._preview.open) this._preview.showTopic(topic); });
    this._menuOn(row, () => (own ? this._topicMenu(topic) : inMirror ? this._mirrorTopicMenu(topic) : this._grantedMenu(topic)));
    if (inMirror) { row.draggable = false; row.classList.add('nb-mirror-row'); } else {
      this._bindDrop(row, { type: 'topic', id: topic.id, own });
      this._selectable(row, { type: 'topic', id: topic.id, own });
    }
    wrap.appendChild(row);

    if (open) {
      const modules = (topic.modules || []).slice().sort((a, b) => a.orderIndex - b.orderIndex);
      if (!shownRoots.length) {
        const empty = document.createElement('div');
        empty.className = 'nb-row nb-empty';
        empty.style.setProperty('--depth', depth + 1);
        const none = { docs: 'Keine Dokumente in diesem Lernthema.', quizzes: 'Keine Quizze in diesem Lernthema.' }[this._view];
        empty.innerHTML = none
          ? `<span class="nb-twisty-space"></span><span class="hint">${none}</span>`
          : own
            ? '<span class="nb-twisty-space"></span><span class="hint">Noch keine Module – über ⋯ › „Neues Modul“.</span>'
            : '<span class="nb-twisty-space"></span><span class="hint">Keine Module sichtbar.</span>';
        wrap.appendChild(empty);
      }
      // Bei der Suche nur passende Module – außer das Thema selbst passt.
      // Unter 🧩 Quizze stehen alle Quizze für sich, sonst die Quizze eines Dokuments eingerückt darunter –
      // auch solche aus anderen Lernthemen („aus: …“).
      const sorted = roots.sort((a, b) => a.orderIndex - b.orderIndex);
      const nest = this._view === 'quizzes' ? { top: sorted, quizzesOf: new Map(), docsOf: new Map() } : nestEmbedded(sorted);
      const top = nest.top.filter((m) => this._moduleInView(m));
      const { docsOf } = nest;
      const quizzesOf = new Map();
      if (this._view !== 'quizzes') {
        for (const doc of top.filter((m) => m.type === 'document')) {
          const here = (nest.quizzesOf.get(doc.id) || []).map((q) => ({ q, home: topic }));
          const foreign = [...new Set(doc.quizIds || [])].filter((id) => !modules.some((m) => m.id === id))
            .map((id) => this._quizHome(id)).filter(Boolean);
          if (here.length || foreign.length) quizzesOf.set(doc.id, [...here, ...foreign]);
        }
      }
      const show = (m) => !this._query || this._topicItselfMatches(topic) || this._matches(m.title)
        || modules.some((k) => k.parentId === m.id && this._matches(k.title))
        || (quizzesOf.get(m.id) || []).some(({ q }) => this._matches(q.title));
      const withKids = (t, m, d, opts = {}) => {
        wrap.appendChild(this._renderModule(t, m, d, opts));
        for (const kid of (t.modules || []).filter((k) => k.parentId === m.id).sort((a, b) => a.orderIndex - b.orderIndex)) {
          if (show(kid) || this._matches(m.title)) wrap.appendChild(this._renderModule(t, kid, d + 1));
        }
      };
      for (const root of top) {
        if (!show(root)) continue;
        const quizzes = quizzesOf.get(root.id) || [];
        withKids(topic, root, depth + 1, { quizzes });
        // Quizze im Dokument stehen darunter; zu steht in `_open` (Vorgabe: auf).
        if (quizzes.length && (this._query || !this._open.has('dz:' + root.id))) {
          for (const { q, home } of quizzes) {
            if (!(show(q) || this._matches(root.title))) continue;
            withKids(home, q, depth + 2, { inDocs: home === topic ? docsOf.get(q.id) : [root], from: home === topic ? null : home });
          }
        }
      }
    }
    return wrap;
  }

  _isLocked(topic, mod) {
    return !!(topic.isOwn ? mod.lockedForStudents : mod.lockedForOthers);
  }

  /** 🔒 Schüler sehen es nicht; 🔓 es wäre gesperrt, ist aber zur Besprechung offen. */
  _lockBadge(topic, mod) {
    if (this._isLocked(topic, mod)) return '<span class="nb-badge nb-lock" title="Schüler sehen das nicht – nur über den Link der Klassenarbeit">🔒</span>';
    if (topic.isOwn && mod.studentRelease && mod.lockedForOthers) return '<span class="nb-badge nb-lock" title="Zur Besprechung freigegeben: Schüler sehen es über deine Links">🔓 offen</span>';
    return '';
  }

  /** `quizzes`: Quizze im Dokument (Klappen, Anzahl); `inDocs`: Dokumente, in denen dieses Quiz liegt. */
  _renderModule(topic, mod, depth, { quizzes = [], inDocs = null, from = null } = {}) {
    const type = (typeof H5P_TYPES !== 'undefined' && H5P_TYPES[mod.type]) || {};
    const own = topic.isOwn;
    const on = mod.moduleSelected !== false;
    const row = this._row({
      key: 'm:' + mod.id, depth, icon: type.icon || '🧩', title: mod.title, num: this._data.docNumbers?.[mod.id] || '',
      twisty: quizzes.length > 0, twistyKey: quizzes.length ? 'dz:' + mod.id : null,
      open: quizzes.length > 0 && (!!this._query || !this._open.has('dz:' + mod.id)),
      cls: `nb-module ${on ? '' : 'nb-off'} ${from ? 'nb-foreign' : ''} ${this._query && this._matches(mod.title) ? 'nb-hit' : ''}`,
      meta: escapeHtml(type.name || mod.type) + this._unnumberedMeta(mod) + (quizzes.length ? ` · ${quizzes.length === 1 ? '1 Quiz' : `${quizzes.length} Quizze`}` : '')
        + (from ? ` · <span class="nb-from" title="${escapeAttr(`Liegt im Lernthema „${from.title}“ – dort bearbeiten, ein- und ausschalten`)}">aus: ${escapeHtml(from.title)}</span>` : this._usedInMeta(topic, mod)),
      extra: this._lockBadge(topic, mod) + (this._draftIds?.has(mod.id) ? '<span class="nb-badge" title="Nicht gespeicherte Änderungen – beim Bearbeiten wiederherstellbar">📝 Entwurf</span>' : '')
        + (this._mirrorErrors?.has(mod.id) ? `<span class="nb-badge nb-warn" title="${escapeAttr(`Nextcloud: ${this._mirrorErrors.get(mod.id)}`)}">☁️ ⚠</span>` : '') + (own
        ? `<button type="button" class="nb-status ${on ? 'on' : ''}" title="${on ? 'Aktiv – klicken zum Deaktivieren' : 'Inaktiv – klicken zum Aktivieren'}">${on ? '●' : '○'}</button>
           <button type="button" class="nb-edit" title="Bearbeiten">✏️</button>`
        : ''),
      // Die Stelle eines Quiz im Dokument bestimmt das Dokument.
      drag: own && !mod.parentId && !inDocs ? { type: 'module', id: mod.id, topicId: topic.id } : null,
    });
    // Mit Vorschau: Klick zeigt das Modul rechts, Doppelklick (oder ✏️) öffnet den Editor.
    const open = () => this.app.modulesView.openFrom('teacher-notebooks', topic.id, mod, own ? 'edit' : 'preview');
    const title = row.querySelector('.nb-title');
    title.addEventListener('click', () => { if (this._preview.open) this._preview.showModule(topic, mod); else open(); });
    title.addEventListener('dblclick', () => { if (this._preview.open) open(); });
    row.querySelector('.nb-edit')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.app.modulesView.openFrom('teacher-notebooks', topic.id, mod, 'edit');
    });
    row.querySelector('.nb-status')?.addEventListener('click', async (e) => {
      e.stopPropagation();
      await this.app.api.toggleModuleSelection(topic.id, mod.id, !on);
      mod.moduleSelected = !on;
      this._render();
    });
    this._menuOn(row, () => this._moduleMenu(topic, mod));
    if (own && !mod.parentId && !inDocs) {
      this._bindDrop(row, { type: 'module', id: mod.id, topicId: topic.id });
      this._selectable(row, { type: 'module', id: mod.id, topicId: topic.id });
    }
    return row;
  }

  // ---------- Erworbene Bereiche (Spiegel) ----------

  /**
   * Ein per Use erworbenes Book, Bereich oder Abschnitt: die Struktur des
   * Anbieters, schreibgeschützt und immer aktuell. Als Ganzes lässt es sich
   * verschieben; darin ändert sich nur, was der Anbieter ändert.
   */
  _renderMirror(item, depth) {
    const m = item.mirror;
    const key = 'x:' + m.offerId;
    const open = this._isOpen(key);
    const root = m.nodes.find((n) => !n.parentId);
    const count = m.topics.length;
    const wrap = document.createElement('div');
    const row = this._row({
      key, depth, icon: KIND[m.kind]?.icon || '📂', title: m.title, open,
      cls: 'nb-node nb-mirror',
      meta: `${count} Lernthem${count === 1 ? 'a' : 'en'}${m.onlyForeign ? ' · nur die erworbenen Module (zu deiner Kopie)' : ''}`,
      extra: `<span class="nb-badge" title="Zur Nutzung erworben – gehört ${escapeAttr(m.sellerName)}; was dort dazukommt, erscheint hier automatisch">🔗 ${escapeHtml(m.sellerName)}</span>`,
      drag: { type: 'topic', id: item.id },
    });
    this._menuOn(row, () => this._mirrorMenu(item));
    this._bindDrop(row, { type: 'topic', id: item.id, own: false });
    wrap.appendChild(row);
    if (open && root) this._renderMirrorChildren(wrap, m, root.id, depth + 1);
    return wrap;
  }

  _renderMirrorChildren(wrap, m, nodeId, depth) {
    const topicsById = new Map(m.topics.map((t) => [t.id, t]));
    for (const n of m.nodes.filter((x) => x.parentId === nodeId).sort((a, b) => a.orderIndex - b.orderIndex)) {
      const key = `x:${m.offerId}:${n.id}`;
      const open = this._isOpen(key);
      const row = this._row({ key, depth, icon: KIND[n.kind].icon, title: n.title, open, cls: 'nb-node nb-mirror-row' });
      row.querySelector('.nb-menu-btn').remove();
      wrap.appendChild(row);
      if (open) this._renderMirrorChildren(wrap, m, n.id, depth + 1);
    }
    for (const p of m.placements.filter((x) => x.nodeId === nodeId).sort((a, b) => a.orderIndex - b.orderIndex)) {
      const t = topicsById.get(p.topicId);
      if (!t || (this._query && !this._topicHasMatch(t))) continue;
      wrap.appendChild(this._renderTopic({ ...t, isOwn: false }, depth, true));
    }
  }

  _mirrorMenu(item) {
    const m = item.mirror;
    const items = [
      { label: '📒 Klassennotizbuch zuweisen…', title: 'In das Klassennotizbuch einer oder mehrerer Klassen – die Schüler finden es dort mit Name und PIN', run: () => this._assignToClassbook({ kind: 'node', node: { id: item.id, title: m.title, kind: m.kind } }) },
      { label: '🔗 Quick-Link', title: 'Anonymer Link + QR-Code für alle Lernthemen darin – ohne Anmeldung, nichts wird gespeichert', run: () => this._quickLinkNode({ id: item.id, title: m.title, kind: m.kind }) },
      { label: '↔️ Verschieben nach…', run: () => this._moveTopicDialog(item) },
    ];
    // Das Nutzungsrecht zu einer Kopie gehört zur Kopie.
    if (!m.onlyForeign) {
      items.push('-', {
        label: '↩ Zurückgeben', danger: true,
        run: async () => {
          const grants = m.grants.filter((g) => !g.onlyForeign);
          if (await this.app.topicsView.returnGrant({ title: m.title, grants })) this.refresh();
        },
      });
    }
    return items;
  }

  _mirrorTopicMenu(topic) {
    return [
      { label: '📒 Klassennotizbuch zuweisen…', title: 'In das Klassennotizbuch einer oder mehrerer Klassen – die Schüler finden es dort mit Name und PIN', run: () => this._assignToClassbook({ kind: 'topic', topic: { id: topic.id, title: topic.title, selected: true } }) },
      { label: '🔗 Quick-Link', run: () => this.app.topicsView._createQuickClassLink({ id: topic.id, title: topic.title, selected: true }) },
      { label: '👁 Ansehen', run: () => this.app.topicsView._openSharedTopicViewer(topic) },
      this._rateItem(topic.id),
    ];
  }

  /** Bewerten eines genutzten oder kopierten Lernthemas (bei einer Kopie: das Original). */
  _rateItem(topicId, label = '⭐ Bewerten') {
    return { label, title: 'Nützlichkeit bewerten, Danke sagen, Rückmeldung an die Creator', run: () => openFeedbackDialog(this.app, topicId) };
  }

  // ---------- Anbieten ----------

  /**
   * Module auswählen und als eigenes Angebot in den Shop stellen – aus einem
   * Lernthema oder allen eigenen Lernthemen unter einem Knoten.
   */
  async _offerSelection({ nodeId = null, topicId = null }) {
    const topics = topicId
      ? [this._topics.get(topicId)]
      : this._topicsBelow(nodeId).filter((t) => t.isOwn);
    const withModules = topics.filter((t) => t && (t.modules || []).some((m) => !m.parentId));
    if (!withModules.length) { this.app.showToast('Darin gibt es keine eigenen Lernthemen mit Modulen.', 'error'); return; }
    const overlay = document.createElement('div');
    overlay.className = 'confirm-overlay';
    overlay.innerHTML = `
      <div class="import-modules-card nb-dialog">
        <h3>🧩 Module auswählen und anbieten</h3>
        <p class="hint">Die Auswahl wird ein eigenes Angebot im Shop. Erworbene Module (✳) lassen sich nur zur Nutzung anbieten.</p>
        <div class="nb-targets nb-pick">${withModules.map((t) => `
          <label class="nb-pick-topic"><input type="checkbox" class="nb-pick-all" data-topic="${escapeAttr(t.id)}" /> 📘 <strong>${escapeHtml(t.title)}</strong></label>
          ${(t.modules || []).filter((m) => !m.parentId).sort((a, b) => a.orderIndex - b.orderIndex).map((m) => `
            <label class="nb-pick-module"><input type="checkbox" class="nb-pick-mod" data-topic="${escapeAttr(t.id)}" value="${escapeAttr(m.id)}" />
              ${escapeHtml(m.title)}${m.isMine === false ? ' <span class="hint" title="erworben – nur zur Nutzung">✳</span>' : ''}</label>`).join('')}`).join('')}
        </div>
        <div class="confirm-actions">
          <button type="button" class="btn btn-primary btn-ok" disabled>Weiter zum Angebot</button>
          <button type="button" class="btn btn-secondary btn-cancel">Abbrechen</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);
    const ok = overlay.querySelector('.btn-ok');
    const chosen = () => [...overlay.querySelectorAll('.nb-pick-mod:checked')].map((c) => c.value);
    const sync = () => { ok.disabled = chosen().length === 0; };
    overlay.querySelectorAll('.nb-pick-all').forEach((all) => all.addEventListener('change', () => {
      overlay.querySelectorAll(`.nb-pick-mod[data-topic="${all.dataset.topic}"]`).forEach((c) => { c.checked = all.checked; });
      sync();
    }));
    overlay.querySelectorAll('.nb-pick-mod').forEach((c) => c.addEventListener('change', sync));
    overlay.querySelector('.btn-cancel').addEventListener('click', () => overlay.remove());
    ok.addEventListener('click', () => {
      const ids = chosen();
      overlay.remove();
      this.app.shopView.openForModules(ids);
    });
  }

  // ---------- Kontextmenü ----------

  /**
   * Menü an (x, y) öffnen – rechte Kante an x. Mit `anchor` (Knopf der Leiste)
   * hängt es links unter dem Knopf, und der Knopf zeigt, dass es offen ist.
   * Einträge: { label, run, title?, disabled?, danger? }, '-' als Trennlinie
   * oder { info: html } für eine Textzeile ohne Aktion.
   */
  _openMenu(items, x, y, { anchor = null } = {}) {
    this._closeMenu();
    const menu = document.createElement('div');
    menu.className = 'nb-menu';
    menu.setAttribute('role', 'menu');
    for (const item of items) {
      if (item === '-') { menu.appendChild(Object.assign(document.createElement('hr'), { className: 'nb-menu-sep' })); continue; }
      if (item.info != null) {
        const info = document.createElement('div');
        info.className = 'nb-menu-info';
        info.innerHTML = item.info;
        menu.appendChild(info);
        continue;
      }
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.setAttribute('role', 'menuitem');
      btn.className = item.danger ? 'nb-menu-item danger' : 'nb-menu-item';
      btn.textContent = item.label;
      if (item.title) btn.title = item.title;
      if (item.disabled) btn.disabled = true;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this._closeMenu();
        Promise.resolve(item.run()).catch((err) => this.app.showToast('Fehler: ' + err.message, 'error'));
      });
      menu.appendChild(btn);
    }
    document.body.appendChild(menu);
    // Im Fenster halten.
    const r = menu.getBoundingClientRect();
    const want = anchor ? anchor.getBoundingClientRect().left : x - r.width;
    const left = Math.max(8, Math.min(want, window.innerWidth - r.width - 8));
    const top = y + r.height > window.innerHeight - 8 ? Math.max(8, y - r.height) : y;
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
    menu.querySelector('button')?.focus();
    this._menu = menu;
    if (anchor) {
      this._menuAnchor = anchor;
      anchor.setAttribute('aria-expanded', 'true');
    }
  }

  _closeMenu() {
    this._menu?.remove();
    this._menu = null;
    this._menuAnchor?.setAttribute('aria-expanded', 'false');
    this._menuAnchor = null;
  }

  /** Punkt unter einem Knopf der Leiste, für `_openMenu(..., { anchor })`. */
  _below(btn) {
    const r = btn.getBoundingClientRect();
    return [r.right, r.bottom + 4];
  }

  _nodeMenu(node) {
    const items = [];
    if (this._focus !== node.id) items.push({ label: '⤵ Hineinwechseln', title: 'Nur diesen Teil zeigen – die Pfadzeile oben führt zurück', run: () => this._setFocus(node.id) }, '-');
    if (node.kind !== 'section') items.push({ label: '➕ Neuer Bereich', run: () => this._createNode('area', node.id) });
    if (node.kind !== 'section') items.push({ label: '➕ Neuer Abschnitt', run: () => this._createNode('section', node.id) });
    items.push({ label: '➕ Neues Lernthema', run: () => this._createTopic(node.id) });
    if ((this.app.state.currentUser?.features || []).includes('worksheets')) {
      items.push({ label: '📄 Neues Dokument', title: 'Lernthema und gleichnamiges Dokument in einem Schritt – der Editor öffnet sich gleich', run: () => this._createDocument(node.id) });
    }
    items.push('-');
    items.push({ label: '📒 Klassennotizbuch zuweisen…', title: 'In das Klassennotizbuch einer oder mehrerer Klassen – die Schüler finden es dort mit Name und PIN', run: () => this._assignToClassbook({ kind: 'node', node }) });
    items.push({ label: '🔗 Quick-Link', title: 'Anonymer Link + QR-Code für alle Lernthemen darin – ohne Anmeldung, nichts wird gespeichert', run: () => this._quickLinkNode(node) });
    items.push({ label: '📝 Als Klassenarbeit…', title: 'Alle Lernthemen darin als Klassenarbeit einer Klasse – eigener Link, im Klassennotizbuch unter 📝 Klassenarbeiten einschalten', run: () => this._examFor({ node }) });
    items.push({ label: '🛒 Teilen', title: 'Im Shop anbieten – Käufer mit „Use“ bekommen auch, was später dazukommt', run: () => this.app.shopView.openForNode(node.id) });
    items.push({ label: '🧩 Module auswählen und anbieten…', run: () => this._offerSelection({ nodeId: node.id }) });
    items.push({ label: '✅ Alle Lernthemen freigeben', run: () => this._setSelected(node, true) });
    items.push({ label: '⛔ Alle Lernthemen sperren', run: () => this._setSelected(node, false) });
    items.push('-');
    items.push({ label: '⬇️ Download (ZIP)', title: 'Struktur und alle eigenen Lernthemen darin als JSON', run: () => this._download(node) });
    items.push({ label: '📥 Hier importieren', run: () => this._import(node.id) });
    items.push({ label: '↔️ Verschieben nach…', run: () => this._moveNodeDialog(node) });
    items.push({ label: '📋 Kopieren', run: () => this._copyNode(node) });
    items.push({ label: '✏️ Umbenennen', run: () => this._renameNode(node) });
    // Hoch- und runterstufen
    if (node.kind === 'area') {
      const hasFolders = this._nodesIn(node.id).length > 0;
      items.push({
        label: '⤵ In Abschnitt umwandeln',
        title: hasFolders ? 'Geht erst, wenn keine Bereiche oder Abschnitte mehr darin liegen – ein Abschnitt enthält nur Lernthemen' : 'Bleibt an seinem Platz, enthält danach nur noch Lernthemen',
        disabled: hasFolders,
        run: () => this._convertNode(node, 'section'),
      });
    }
    if (node.kind === 'section') items.push({ label: '⤴ In Bereich umwandeln', title: 'Kann danach selbst Bereiche und Abschnitte aufnehmen', run: () => this._convertNode(node, 'area') });
    if (node.kind !== 'book') {
      items.push({ label: '⤴ Zu Book machen', title: 'Wandert samt Inhalt ganz nach oben', run: () => this._convertNode(node, 'book') });
      items.push({ label: '📂 Bereich darüber einfügen…', title: 'Neuer Bereich an dieser Stelle – dieser Eintrag kommt hinein', run: () => this._wrapNode(node) });
    }
    items.push({ label: '🤖 KI-Lernmodul hinzufügen…', title: 'Prompt für einen KI-Chat erzeugen, Antwort einfügen: Das Lernthema entsteht hier', run: () => this.app.aiPromptView.openFor({ nodeId: node.id, label: node.title }) });
    items.push({ label: '🏷 Tags', title: 'Tags vererben sich auf alle Lernthemen darunter', run: () => this._editNodeTags(node) });
    if (node.kind === 'book' && node.parentId == null && node.title === 'Erworben') {
      items.push({ label: '🔧 Reihenfolge reparieren', title: 'Für Erwerbe von vor dem Reihenfolge-Fix: Plätze neu nach der Erwerbs-Reihenfolge sortieren', run: () => this._resyncAcquiredOrder() });
    }
    if (this._docsEnabled()) {
      items.push('-');
      items.push({ label: '🔢 Nummerierung…', title: 'Ob und wie die Arbeitsblätter darunter nummeriert werden – mit Vorschau', run: () => this._editNumbering(node) });
      items.push({ label: '📄 Dokument-Einstellungen…', title: 'Kurs, Kopfzeile, Vorlagen und KI-Vorgaben für die Dokumente darunter', run: () => this._editDocSettings(node) });
      items.push({ label: '⬇️ Als Kurs exportieren', title: 'Dokumente darunter als Kurs für den Arbeitsblatt-Generator (ZIP)', run: () => this._exportCourse(node) });
      items.push({ label: '📚 Skript…', title: 'Alle Arbeitsblätter darunter als Skript mit Inhaltsverzeichnis – PDF oder .odt, mit oder ohne Lösungen, Quizze zum Ausfüllen', run: () => this._script(node) });
      if (node.kind !== 'book') items.push({ label: '📓 Für GoodNotes (PDF)…', title: 'Ein Heft mit allen Dokumenten darunter: Titelseite, Inhaltsverzeichnis, Lesezeichen, Karo-Seiten, Quizze zum Ausfüllen – für Schüler ohne, für dich mit Lösungen', run: () => openGoodnotesDialog(this.app, { id: node.id, title: node.title, node: true }) });
      items.push({ label: '📓 Dokumente als OneNote-Seite', title: 'Gliederung der Dokumente mit anonymem Quick-Link und QR-Code in die Zwischenablage – ohne Klasse', run: () => this._oneNoteDocs(node) });
      items.push({ label: '🤖 KI-Lernmodul aus den Dokumenten…', title: 'Der Text der Dokumente darunter kommt als Material in den Prompt', run: () => this.app.aiPromptView.openFor({ nodeId: node.id, label: node.title, material: `n:${node.id}` }) });
    }
    items.push({ label: '🟪 Für OneNote ausgeben…', title: 'Als OneNote-Abschnitte (.one) für Kollegen mit OneNote: je Dokument eine Seite mit QR-Code, Link und Ausdruck samt klickbaren Quiz-Links (anonyme Quick-Links)', run: () => this._oneNoteExport({ nodeId: node.id }) });
    items.push('-');
    items.push({ label: '🗑 Löschen', danger: true, run: () => this._deleteNode(node) });
    return items;
  }

  // ---------- Dokumente (Modultyp „Dokument“, Freischaltung 'worksheets') ----------

  /** Vorlagen verwalten: eigene, und als Schuladmin die der Schule. */
  async _templatesDialog() {
    const overlay = document.createElement('div');
    overlay.className = 'confirm-overlay';
    overlay.innerHTML = `<div class="import-modules-card nb-dialog nb-templates">
        <h3>🖨 Vorlagen für den Druck</h3>
        <p class="hint">LibreOffice-Vorlagen (.ott) mit <code>{{TITEL}}</code> in der Kopfzeile und einem Absatz <code>{{INHALT}}</code>.
          Welche gilt: am Ordner gewählt → dein Standard (★) → Standard der Schule → Grundvorlage.</p>
        <div class="nb-tpl-list"></div>
        <form class="nb-tpl-upload">
          <h4>Neue Vorlage</h4>
          <div class="ai-prompt-row">
            <label>Datei <input type="file" name="file" accept=".ott,.odt,application/vnd.oasis.opendocument.text-template,application/vnd.oasis.opendocument.text" required></label>
            <label>Name <input name="name" maxlength="80" placeholder="z. B. Schulvorlage AB"></label>
            <label>Art <select name="kind"><option value="arbeitsblatt">Arbeitsblatt (auch Text)</option><option value="klassenarbeit">Klassenarbeit</option><option value="skript">Skript (mit Inhaltsverzeichnis)</option></select></label>
            <label class="nb-tpl-scope hidden">Für <select name="scope"><option value="own">mich</option><option value="school">die ganze Schule</option></select></label>
          </div>
          <div class="confirm-actions"><button type="submit" class="btn btn-primary">⬆ Hochladen und prüfen</button></div>
          <p class="hint nb-tpl-msg"></p>
        </form>
        <div class="confirm-actions"><button type="button" class="btn btn-secondary btn-close">Schließen</button></div>
      </div>`;
    document.body.appendChild(overlay);
    overlay.querySelector('.btn-close').addEventListener('click', () => overlay.remove());
    const list = overlay.querySelector('.nb-tpl-list');
    const msg = overlay.querySelector('.nb-tpl-msg');
    // Ergebnis von Hochladen und Ersetzen: Meldung, Hinweise zur Datei, neue Liste.
    const showResult = (res, done) => {
      if (failed(res) || !res.success) { msg.textContent = `❌ ${res?.message || 'Hochladen fehlgeschlagen'}`; return false; }
      msg.textContent = `✅ ${done}${res.warnings?.length ? ` – ⚠️ ${res.warnings.join(' ⚠️ ')}` : '.'}`;
      load();
      return true;
    };
    const load = async () => {
      const res = await this.app.api.listDocTemplates();
      if (failed(res)) { list.innerHTML = `<p class="hint">Fehler: ${escapeHtml(res?.message || '?')}</p>`; return; }
      overlay.querySelector('.nb-tpl-scope').classList.toggle('hidden', !res.mayManageSchool);
      const kinds = { arbeitsblatt: 'Arbeitsblatt', klassenarbeit: 'Klassenarbeit', skript: 'Skript' };
      list.innerHTML = res.templates.length ? `<table class="nb-tpl-table"><thead><tr><th></th><th>Name</th><th>Art</th><th>Für</th><th>Hochgeladen</th><th></th></tr></thead><tbody>
        ${res.templates.map((t) => {
          const mine = t.scope === 'own' || res.mayManageSchool;
          return `<tr data-id="${escapeAttr(t.id)}">
            <td><button type="button" class="nb-tpl-star" ${mine ? '' : 'disabled'} title="${t.isDefault ? 'Standard – klicken zum Aufheben' : 'Als Standard für diese Art setzen'}">${t.isDefault ? '★' : '☆'}</button></td>
            <td>${escapeHtml(t.name)}${!t.hasContent ? ' <span class="nb-warn" title="Kein Absatz {{INHALT}} – der Inhalt kommt ans Ende">⚠</span>' : ''}</td>
            <td>${kinds[t.kind] || t.kind}</td><td>${t.scope === 'own' ? 'mich' : 'Schule'}</td>
            <td class="nb-tpl-date">${t.uploadedAt ? new Date(t.uploadedAt).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' }) : '–'}</td>
            <td><button type="button" class="btn btn-secondary btn-sm nb-tpl-sample">🖨 Probeblatt</button>
              ${mine ? `<button type="button" class="btn btn-secondary btn-sm nb-tpl-replace" title="Neue Datei für diese Vorlage – Name, Standard und die Auswahl an Dokumenten und Ordnern bleiben">⬆ Datei ersetzen</button>
              <button type="button" class="btn btn-danger btn-sm nb-tpl-del" title="Vorlage löschen" aria-label="Vorlage löschen">🗑</button>` : ''}</td></tr>`;
        }).join('')}</tbody></table>` : '<p class="hint">Noch keine Vorlagen – es gilt die Grundvorlage.</p>';
      list.querySelectorAll('tr[data-id]').forEach((tr) => {
        const t = res.templates.find((x) => x.id === tr.dataset.id);
        tr.querySelector('.nb-tpl-star').addEventListener('click', async () => { await this.app.api.setDocTemplateDefault(t.id, !t.isDefault); load(); });
        tr.querySelector('.nb-tpl-replace')?.addEventListener('click', () => {
          const input = document.createElement('input');
          input.type = 'file';
          input.accept = overlay.querySelector('.nb-tpl-upload [name="file"]').accept;
          input.addEventListener('change', async () => {
            const file = input.files[0];
            if (!file || !(await this.app.appConfirm(`Datei der Vorlage „${t.name}“ durch „${file.name}“ ersetzen? Alle Dokumente mit dieser Vorlage drucken dann mit der neuen Datei.`))) return;
            msg.textContent = 'Wird hochgeladen und geprüft …';
            showResult(await this.app.api.replaceDocTemplate(t.id, file), `„${t.name}“ ersetzt`);
          });
          input.click();
        });
        tr.querySelector('.nb-tpl-del')?.addEventListener('click', async () => {
          if (!(await this.app.appConfirm(`Vorlage „${t.name}“ löschen? Dokumente, die sie nutzen, bekommen den Standard bzw. die Grundvorlage.`))) return;
          await this.app.api.deleteDocTemplate(t.id);
          load();
        });
        tr.querySelector('.nb-tpl-sample').addEventListener('click', async (e) => {
          const win = window.open('', '_blank');
          e.target.disabled = true;
          try { win.location.href = URL.createObjectURL(await this.app.api.docTemplateSample(t.id)); } catch (err) { win?.close(); this.app.showToast('Fehler: ' + err.message, 'error'); }
          e.target.disabled = false;
        });
      });
    };
    overlay.querySelector('.nb-tpl-upload').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.target.elements;
      msg.textContent = 'Wird hochgeladen und geprüft …';
      const res = await this.app.api.uploadDocTemplate(f.file.files[0], { name: f.name.value, kind: f.kind.value, scope: f.scope.value });
      if (showResult(res, 'Hochgeladen')) e.target.reset();
    });
    load();
  }

  /** Stand des Nextcloud-Abbilds: ☁️-Knopf in der Leiste, Einzelheiten und Abgleich in seinem Menü. */
  async _loadMirror() {
    document.getElementById('btnDocTemplates')?.classList.toggle('hidden', !this._docsEnabled());
    if (!this._cloudBtn) return;
    if (!this._docsEnabled()) { this._cloudBtn.classList.add('hidden'); return; }
    const st = await this.app.api.getDocMirror().catch(() => null);
    if (!st || failed(st)) { this._cloudBtn.classList.add('hidden'); return; }
    this._showDocMirror(st);
  }

  _showDocMirror(st) {
    const btn = this._cloudBtn;
    this._mirrorErrors = new Map((st.errors || []).map((e) => [e.moduleId, e.error]));
    this._mirrorState = st;
    btn.classList.remove('hidden');
    const errs = st.errors?.length || 0;
    const state = !st.store ? 'off' : errs ? 'warn' : st.running || this._mirrorSyncing ? 'busy' : 'ok';
    btn.dataset.state = state;
    btn.innerHTML = `☁️<span class="nb-cloud-mark">${{ off: '', warn: `⚠${errs}`, busy: '⟳', ok: '✓' }[state]}</span>`;
    btn.title = {
      off: 'Nextcloud: noch keine verbunden',
      warn: `Nextcloud: ${errs} Fehler beim Abgleich – Klick für Einzelheiten`,
      busy: 'Nextcloud: Abgleich läuft …',
      ok: `Nextcloud: abgeglichen${st.lastSync ? ` ${new Date(st.lastSync).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })}` : ''}`,
    }[state];
  }

  /** Menü des ☁️-Knopfs: Stand des Abbilds, Fehler, Jetzt abgleichen. */
  _cloudItems() {
    const st = this._mirrorState;
    if (!st?.store) return [{ info: '☁️ Dokumente kommen in die Nextcloud, sobald eine verbunden ist (Home-Menü → ☁️ Nextcloud).' }];
    const mb = st.size != null ? ` · ${(st.size / 1024 / 1024).toFixed(1)} MB` : '';
    const when = st.lastSync ? `zuletzt ${new Date(st.lastSync).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })}` : 'noch nicht abgeglichen';
    const items = [
      { info: `<strong>☁️ Nextcloud</strong> <code>${escapeHtml(st.folder)}</code><br>${st.documents} Dokument${st.documents === 1 ? '' : 'e'}, ${st.files} Dateien${mb}<br>${when}${st.running ? ' · läuft …' : ''}` },
    ];
    if (st.errors?.length) {
      items.push({ info: `<span class="nb-warn">⚠ ${st.errors.length} Fehler:</span><ul class="nb-menu-errors">${st.errors.slice(0, 8).map((e) => `<li>${escapeHtml(e.title)}: ${escapeHtml(e.error)}</li>`).join('')}${st.errors.length > 8 ? `<li>… und ${st.errors.length - 8} weitere</li>` : ''}</ul>` });
    }
    items.push('-', { label: this._mirrorSyncing ? 'Wird abgeglichen …' : '⟳ Jetzt abgleichen', disabled: !!this._mirrorSyncing, run: () => this._syncDocMirror() });
    return items;
  }

  async _syncDocMirror() {
    const hadErrors = this._mirrorErrors?.size || 0;
    this._mirrorSyncing = true;
    this._showDocMirror(this._mirrorState);
    const res = await this.app.api.syncDocMirror().catch((err) => ({ message: err.message }));
    this._mirrorSyncing = false;
    if (failed(res) || !res.status) {
      this.app.showToast('Fehler: ' + (res?.message || 'Abgleich fehlgeschlagen'), 'error');
      this._showDocMirror(this._mirrorState);
      return;
    }
    const r = res.report;
    if (res.skipped) this.app.showToast('Abgleich übersprungen: ' + ({ store: 'keine Nextcloud verbunden', renderer: 'kein Renderer eingetragen', feature: 'nicht freigeschaltet' }[res.skipped] || res.skipped), 'info');
    else this.app.showToast(`Nextcloud abgeglichen: ${r.written} geschrieben, ${r.moved} verschoben, ${r.saved} gesichert${r.errors.length ? `, ${r.errors.length} Fehler` : ''}.`, r.errors.length ? 'info' : 'success');
    this._showDocMirror(res.status);
    if (hadErrors || res.status.errors?.length) this._render();
  }

  _docsEnabled() {
    return (this.app.state.currentUser?.features || []).includes('worksheets');
  }

  /** Dokumente unterhalb eines Ordners in der Reihenfolge des Baums: „2.1 Der AD-Wandler“. */
  _docLines(nodeId) {
    const lines = [];
    const docs = (t) => (t.modules || []).filter((m) => m.type === 'document').sort((a, b) => a.orderIndex - b.orderIndex);
    const walk = (id) => {
      for (const k of this._nodesIn(id)) walk(k.id);
      for (const t of this._topicsIn(id)) {
        if (t.isMirror) continue;
        for (const m of docs(t)) {
          const num = t.isLink ? this._data.linkNumbers?.[`${t.linkId}:${m.id}`] : this._data.docNumbers?.[m.id];
          lines.push(`${num ? `${num} ` : ''}${t.isLink ? '🔗 ' : ''}${m.title}`);
        }
      }
    };
    walk(nodeId);
    return lines;
  }

  /** Skript eines Ordners: PDF im neuen Fenster bzw. .odt und Lösung als Download. */
  async _script(node) {
    const { openPrintDialog } = await import('./print-dialog.js');
    const choice = await openPrintDialog({ heading: `📚 Skript – ${node.title}`, intro: 'Alle Arbeitsblätter darunter mit Inhaltsverzeichnis – zum Nachlesen, ohne Karopapier.' });
    if (!choice) return;
    const win = choice.format === 'pdf' ? window.open('', '_blank') : null;
    this.app.showToast('Skript wird erzeugt – das kann bei vielen Blättern eine Weile dauern …', 'info');
    try {
      const { blob, name, warnings: notes } = await this.app.api.docScript(node.id, choice.output, choice.quizzes);
      if (win) win.location.href = URL.createObjectURL(blob);
      else downloadBlob(blob, name);
      this.app.showToast(notes.length ? `Skript erzeugt – Hinweise: ${notes.join(' · ')}` : 'Skript erzeugt.', notes.length ? 'info' : 'success');
    } catch (err) {
      win?.close();
      this.app.showToast('Fehler: ' + err.message, 'error');
    }
  }

  /**
   * OneNote-Seite: Gliederung der Dokumente, Link und QR-Code. Aus dem
   * Lernnotizbuch immer der anonyme Quick-Link des Ordners – ohne Klasse und
   * Schülerkonten (z. B. zum Vorführen). Klassenlinks gibt es im Klassennotizbuch.
   */
  async _oneNoteDocs(node) {
    const lines = this._docLines(node.id);
    if (!lines.length) { this.app.showToast('Darin liegen keine Dokumente.', 'error'); return; }
    const had = await this.app.api.getQuickLink('node', node.id).catch(() => null);
    // Neu anlegen bzw. auffrischen (neue Lernthemen kommen dazu); gewählte Klassen bleiben.
    const res = await this.app.api.saveQuickLink('node', node.id, had?.exists ? (had.quick?.classes || []).map((c) => c.id) : []).catch(() => null);
    if (!res?.url) { this.app.showToast('Fehler: ' + (res?.message || 'Quick-Link konnte nicht erzeugt werden.'), 'error'); return; }
    if (res.notReleased?.length) this.app.showToast(`Nicht freigegeben, daher nicht dabei: ${res.notReleased.join(', ')}.`, 'info');
    const qr = await this.app.api._fetch('/api/links/qr', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ urls: [res.url] }) }).catch(() => null);
    const box = document.createElement('div');
    box.innerHTML = qr?.svgs?.[0] || '';
    const ok = await copyOneNotePage({ title: node.title, lines, svg: box.querySelector('svg'), url: res.url });
    this.app.showToast(ok ? 'OneNote-Seite kopiert (anonymer Quick-Link) – in OneNote einfügen mit Strg+V.' : 'Kopieren klappt hier nicht – bitte den Quick-Link nutzen.', ok ? 'success' : 'error');
  }

  /** Kleine Zeichen an Ordnern: 🔢 eigene Nummerierung ab hier, 📄 eigener Kurs. */
  _docBadge(node) {
    const s = node.docSettings;
    if (!s) return '';
    const num = NUMBERING_LABEL[s.numbering];
    return (num ? `<button type="button" class="nb-badge nb-badge-btn" data-badge="numbering" title="${escapeAttr(`Nummerierung ab hier: ${num} – klicken zum Ändern`)}">🔢</button>` : '')
      + (s.kurs ? `<button type="button" class="nb-badge nb-badge-btn" data-badge="docs" title="${escapeAttr(`Kurs „${s.kurs}“ – klicken für die Dokument-Einstellungen`)}">📄</button>` : '');
  }

  /** Liegt im nummerierten Ordner, ist aber kein Arbeitsblatt: sagen, warum die Nummer fehlt. */
  _unnumberedMeta(mod) {
    const kind = this._data.docKinds?.[mod.id];
    if (!kind) return '';
    const label = DOC_KIND_LABEL[kind] || kind;
    return ` · <span class="nb-unnumbered" title="${escapeAttr(`Nummeriert werden nur Arbeitsblätter. Ändern im Editor: Formatvorlagen › Dokument-Art › Arbeitsblatt.`)}">${escapeHtml(label)} – ohne Nummer</span>`;
  }

  /** 🔢 Nummerierung: aus, durchgezählt oder gegliedert – mit Vorschau, wie die Blätter darunter heißen würden. */
  async _editNumbering(node) {
    const current = node.docSettings?.numbering || 'inherit';
    const choices = [
      ['inherit', 'Wie darüber', 'Übernimmt, was ein Ordner darüber einstellt – ganz oben heißt das: keine Nummern.'],
      ['off', 'Aus', 'Keine Nummern darunter, auch wenn darüber nummeriert wird.'],
      ['flat', 'Durchgezählt', 'Alle Arbeitsblätter darunter 1, 2, 3 … – Unterordner gliedern nur. Passt für eine Lehrplaneinheit.'],
      ['tree', 'Gegliedert', 'Unterordner 1, 2 …, die Blätter darin 1.1, 1.2 … – für ein ganzes Fach mit Kapiteln.'],
    ];
    const overlay = document.createElement('div');
    overlay.className = 'confirm-overlay';
    overlay.innerHTML = `
      <form class="import-modules-card nb-dialog nb-numbering">
        <h3>🔢 Nummerierung – ${escapeHtml(node.title)}</h3>
        <p class="hint">Nummeriert werden nur Arbeitsblätter; Klassenarbeiten, Texte und Quizze stehen ohne Nummer.
          Die Nummer erscheint im Baum und in der Kopfzeile ({pfad}, siehe 📄 Dokument-Einstellungen).</p>
        ${choices.map(([v, label, hint]) => `<label class="nb-check"><input type="radio" name="numbering" value="${v}" ${v === current ? 'checked' : ''}>
          <strong>${label}</strong> <span class="hint">– ${hint}</span></label>`).join('')}
        <div class="form-group"><label>Vorschau</label><div class="nb-numbering-preview hint">Wird berechnet …</div></div>
        <div class="confirm-actions">
          <button type="submit" class="btn btn-primary">Speichern</button>
          <button type="button" class="btn btn-secondary btn-cancel">Abbrechen</button>
        </div>
      </form>`;
    document.body.appendChild(overlay);
    const form = overlay.querySelector('form');
    const box = overlay.querySelector('.nb-numbering-preview');
    const close = () => overlay.remove();
    overlay.querySelector('.btn-cancel').addEventListener('click', close);
    let ask = 0;
    const preview = async () => {
      const mode = form.elements.numbering.value;
      const mine = ++ask;
      const res = await this.app.api.numberingPreview(node.id, mode).catch(() => null);
      if (mine !== ask) return;
      if (!res || failed(res)) { box.textContent = 'Vorschau nicht verfügbar.'; return; }
      if (!res.docs.length) { box.textContent = 'Darunter liegen keine Dokumente.'; return; }
      box.innerHTML = `${res.numbered ? `${res.numbered} Arbeitsbl${res.numbered === 1 ? 'att' : 'ätter'} mit Nummer` : 'Keine Nummern'}`
        + `<ul class="nb-numbering-list">${res.docs.map((d) => `<li><strong>${escapeHtml(d.pfad || '–')}</strong> ${escapeHtml(d.title)}${d.folder ? ` <span class="hint">(${escapeHtml(d.folder)})</span>` : ''}</li>`).join('')}`
        + `${res.more ? `<li class="hint">… und ${res.more} weitere</li>` : ''}</ul>`;
    };
    form.addEventListener('change', preview);
    void preview();
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const res = await this.app.api.updateDocSettings(node.id, { numbering: form.elements.numbering.value });
      if (failed(res)) { this.app.showToast('Fehler: ' + (res?.message || 'Speichern fehlgeschlagen'), 'error'); return; }
      close();
      await this.refresh();
    });
  }

  async _editDocSettings(node) {
    const s = node.docSettings || {};
    const inherited = this._inheritedDocSettings(node.parentId);
    const tplRes = await this.app.api.listDocTemplates().catch(() => null);
    const tpls = Array.isArray(tplRes?.templates) ? tplRes.templates : [];
    const tplSelect = (kind, label) => `<label>${label} <select name="tpl_${kind}"><option value="">wie darüber bzw. Standard</option>
      ${tpls.filter((t) => t.kind === kind).map((t) => `<option value="${escapeAttr(t.id)}" ${s.templates?.[kind] === t.id ? 'selected' : ''}>${escapeHtml(t.name)}${t.scope === 'school' ? ' (Schule)' : ''}</option>`).join('')}</select></label>`;
    // Größe eingebetteter Quizze im Blatt, je Art; leer = wie darüber.
    const QUIZ_SIZE_TYPES = [['dragAndDrop', 'Drag and Drop'], ['dragTheWords', 'Drag the Words'], ['*', 'Übrige Quiz-Arten']];
    const SIZES = [0.2, 0.25, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.25, 1.5];
    const quizSelect = (type, label) => {
      const above = inherited.quizScale?.[type];
      return `<label>${label} <select name="qs_${type === '*' ? 'rest' : type}">
        <option value="">wie darüber (${Math.round((above || (type === '*' ? 1 : inherited.quizScale?.['*'] || 1)) * 100)} %)</option>
        ${SIZES.map((v) => `<option value="${v}" ${s.quizScale?.[type] === v ? 'selected' : ''}>${Math.round(v * 100)} %</option>`).join('')}</select></label>`;
    };
    const overlay = document.createElement('div');
    overlay.className = 'confirm-overlay';
    overlay.innerHTML = `
      <form class="import-modules-card nb-dialog nb-doc-settings">
        <h3>📄 Dokument-Einstellungen – ${escapeHtml(node.title)}</h3>
        <p class="hint">Gelten für alle Dokumente darunter; leere Felder übernehmen, was darüber eingestellt ist.</p>
        <div class="form-group"><label>Kursname</label>
          <input name="kurs" maxlength="120" value="${escapeAttr(s.kurs || '')}" placeholder="${escapeAttr(inherited.kurs || 'z. B. Arduino')}"></div>
        <div class="form-group"><label>Kopfzeile (Titelmuster)</label>
          <input name="titelmuster" maxlength="200" value="${escapeAttr(s.titelmuster || '')}" placeholder="${escapeAttr(inherited.titelmuster || '{kurs} {pfad} – {titel}')}">
          <span class="hint">Platzhalter: {kurs} {pfad} (z. B. 2.1) {nummer} (nur die letzte Stelle) {titel} {abschnitt} {autor}</span></div>
        <div class="form-group"><label>Autor</label>
          <input name="autor" maxlength="120" value="${escapeAttr(s.autor || '')}" placeholder="${escapeAttr(inherited.autor || '')}"></div>
        <p class="hint">Nummern stellst du über ⋯ → <strong>🔢 Nummerierung…</strong> ein.</p>
        <div class="form-group"><label>Vorlage für den Druck</label>
          <div class="ai-prompt-row">${tplSelect('arbeitsblatt', 'Arbeitsblatt / Text')}${tplSelect('klassenarbeit', 'Klassenarbeit')}${tplSelect('skript', 'Skript')}</div>
          <span class="hint">Vorlagen verwalten: 🖨 Vorlagen über dem Baum.</span></div>
        <div class="form-group"><label>Dateien in der Nextcloud</label>
          <div class="nb-formats">${[['odt', 'Blatt .odt'], ['loesung', 'Lösung .odt'], ['pdf', 'Blatt .pdf'], ['loesung_pdf', 'Lösung .pdf']].map(([f, l]) =>
            `<label class="nb-check"><input type="checkbox" name="format" value="${f}" ${(s.formats || inherited.formats || ['odt', 'loesung', 'pdf', 'loesung_pdf']).includes(f) ? 'checked' : ''}> ${l}</label>`).join('')}</div>
          <span class="hint">Dazu immer die Quelle unter _Quellen/ (YAML).</span></div>
        <div class="form-group"><label>Quizze im Blatt – Größe</label>
          <div class="ai-prompt-row">${QUIZ_SIZE_TYPES.map(([t, l]) => quizSelect(t, l)).join('')}</div>
          <span class="hint">Wie groß eingebettete Quizze im Dokument erscheinen – für alle, auch die Schüler. Ein einzelnes Quiz kann abweichen
            (Doppelklick im Dokument-Editor), und mit A− / A+ stellt jeder selbst nach.</span></div>
        <div class="form-group"><label>KI-Vorgaben</label>
          <textarea name="aiGuidelines" rows="6" maxlength="20000" placeholder="Fachliche Vorgaben für die KI, z. B. Hardware, Programmiersprache, Niveau">${escapeHtml(s.aiGuidelines || '')}</textarea></div>
        <div class="confirm-actions">
          <button type="submit" class="btn btn-primary">Speichern</button>
          <button type="button" class="btn btn-secondary btn-cancel">Abbrechen</button>
        </div>
      </form>`;
    document.body.appendChild(overlay);
    const form = overlay.querySelector('form');
    const close = () => overlay.remove();
    overlay.querySelector('.btn-cancel').addEventListener('click', close);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = form.elements;
      const res = await this.app.api.updateDocSettings(node.id, {
        kurs: f.kurs.value, titelmuster: f.titelmuster.value, autor: f.autor.value, aiGuidelines: f.aiGuidelines.value,
        formats: [...form.querySelectorAll('input[name="format"]:checked')].map((x) => x.value),
        templates: { arbeitsblatt: f.tpl_arbeitsblatt.value || undefined, klassenarbeit: f.tpl_klassenarbeit.value || undefined, skript: f.tpl_skript.value || undefined },
        quizScale: Object.fromEntries(QUIZ_SIZE_TYPES
          .map(([t]) => [t, Number(f[`qs_${t === '*' ? 'rest' : t}`].value)])
          .filter(([, v]) => v > 0)),
      });
      if (failed(res)) { this.app.showToast('Fehler: ' + (res?.message || 'Speichern fehlgeschlagen'), 'error'); return; }
      close();
      await this.refresh();
    });
  }

  /** Was oberhalb eines Ordners eingestellt ist – als Platzhalter im Dialog. */
  _inheritedDocSettings(nodeId) {
    const out = {};
    for (let n = nodeId ? this._nodes.get(nodeId) : null; n; n = n.parentId ? this._nodes.get(n.parentId) : null) {
      for (const k of ['kurs', 'titelmuster', 'autor', 'formats']) if (!out[k] && n.docSettings?.[k]) out[k] = n.docSettings[k];
      // Quiz-Größen erben Art für Art – das Nähere gilt.
      if (n.docSettings?.quizScale) out.quizScale = { ...n.docSettings.quizScale, ...(out.quizScale || {}) };
    }
    return out;
  }

  async _oneNoteExport(target) {
    const { openOneNoteExport } = await import('./onenote-export.js');
    await openOneNoteExport(this.app, target);
  }

  async _exportCourse(node) {
    const res = await this.app.api.exportCourse(node.id);
    if (!res.success) { this.app.showToast('Fehler: ' + (res.error || 'Export fehlgeschlagen'), 'error'); return; }
    const notes = res.skipped?.length ? ` Hinweise: ${res.skipped.join(' · ')}` : '';
    this.app.showToast(`${res.count} Dokument${res.count === 1 ? '' : 'e'} als Kurs exportiert.${notes}`, notes ? 'info' : 'success');
  }

  _topicMenu(topic) {
    const me = this.app.state.currentUser?.id;
    const fromShop = topic.copiedFromOwnerId && topic.copiedFromOwnerId !== me;
    return [
      { label: '📒 Klassennotizbuch zuweisen…', title: 'In das Klassennotizbuch einer oder mehrerer Klassen – die Schüler finden es dort mit Name und PIN', run: () => this._assignToClassbook({ kind: 'topic', topic }) },
      { label: '🔗 Quick-Link', run: () => this.app.topicsView._createQuickClassLink(topic) },
      { label: '📝 Als Klassenarbeit…', title: 'Das ganze Lernthema als Klassenarbeit einer Klasse – eigener Link, im Klassennotizbuch unter 📝 Klassenarbeiten einschalten', run: () => this._examFor({ topic }) },
      {
        label: topic.teacherOnly ? '✓ 🔒 Nur Lehrkraft aufheben' : '🔒 Nur Lehrkraft (ganzes Lernthema)',
        title: 'Keins der Module erreicht Schüler – nur über den Link der Klassenarbeit',
        run: async () => {
          const res = await this.app.api.saveTopic({ id: topic.id, teacherOnly: !topic.teacherOnly }, true);
          if (failed(res)) { this.app.showToast('Fehler: ' + (res?.message || 'Nicht gespeichert'), 'error'); return; }
          await this.refresh();
        },
      },
      { label: '🛒 Teilen', title: 'Im Shop anbieten oder weitergeben', run: () => this.app.shopView.openForTopic(topic.id) },
      { label: '🧩 Module auswählen und anbieten…', run: () => this._offerSelection({ topicId: topic.id }) },
      { label: '⬇️ Download', title: 'JSON, Moodle-XML, H5P oder verschlüsselt', run: () => this.app.topicsView.openExportDialog(topic) },
      { label: '🟪 Für OneNote ausgeben…', title: 'Als OneNote-Abschnitt (.one): je Dokument eine Seite mit Link, QR-Code und Ausdruck (anonymer Quick-Link)', run: () => this._oneNoteExport({ topicId: topic.id }) },
      ...((topic.modules || []).some((m) => m.type === 'document') && this._docsEnabled() ? [
        { label: '📓 Für GoodNotes (PDF)…', title: 'Ein Heft je Lernthema: Titelseite, Inhaltsverzeichnis, Lesezeichen, Karo-Seiten, Quizze zum Ausfüllen – für Schüler ohne, für dich mit Lösungen', run: () => openGoodnotesDialog(this.app, topic) },
      ] : []),
      '-',
      { label: '➕ Neues Modul', run: () => this.app.modulesView.openFrom('teacher-notebooks', topic.id, null) },
      { label: '📥 Module importieren', title: 'Datei oder eingefügter Text (z. B. KI-Antwort) als Module in dieses Thema', run: () => this._import(null, topic) },
      { label: '📦 Modulliste öffnen', title: 'Die gewohnte Modulverwaltung dieses Themas', run: () => this.app.modulesView.openTopicModules(topic.id) },
      { label: '🤖 KI-Lernmodul hinzufügen…', title: 'Prompt für einen KI-Chat erzeugen, Antwort einfügen: Die Module kommen in dieses Lernthema', run: () => this.app.aiPromptView.openFor({ topicId: topic.id, topicTitle: topic.title }) },
      ...((topic.modules || []).some((m) => m.type === 'document') && this._docsEnabled() ? [
        { label: '🤖 KI-Lernmodul aus den Dokumenten…', title: 'Der Text der Dokumente dieses Lernthemas kommt als Material in den Prompt', run: () => this.app.aiPromptView.openFor({ topicId: topic.id, topicTitle: topic.title, material: `t:${topic.id}` }) },
      ] : []),
      '-',
      { label: '↔️ Verschieben nach…', run: () => this._moveTopicDialog(topic) },
      ...this._splitItem(topic),
      { label: '📋 Kopieren', run: () => this._copyTopic(topic) },
      { label: '🔗 Link anlegen in…', title: 'Das Lernthema zusätzlich an einer anderen Stelle zeigen – gepflegt wird es nur hier', run: () => this._linkTopicDialog(topic) },
      { label: '✏️ Umbenennen / Beschreibung', run: () => this._editTopic(topic) },
      { label: '🏷 Tags…', title: 'Tags zuordnen oder wieder entfernen', run: () => this._editTopicTags(topic) },
      ...(fromShop ? [this._rateItem(topic.id, '⭐ Original bewerten')] : []),
      '-',
      { label: '🗑 Löschen', danger: true, run: async () => { if (await this.app.topicsView.deleteTopic(topic, { note: this._linkDeleteNote(topic) })) this.refresh(); } },
    ];
  }

  _grantedMenu(topic) {
    return [
      { label: '📒 Klassennotizbuch zuweisen…', title: 'In das Klassennotizbuch einer oder mehrerer Klassen – die Schüler finden es dort mit Name und PIN', run: () => this._assignToClassbook({ kind: 'topic', topic: { id: topic.id, title: topic.title, selected: true } }) },
      { label: '🔗 Quick-Link', run: () => this.app.topicsView._createQuickClassLink({ id: topic.id, title: topic.title, selected: true }) },
      { label: '👁 Ansehen', run: () => this.app.topicsView._openSharedTopicViewer(topic) },
      { label: '↔️ Verschieben nach…', run: () => this._moveTopicDialog(topic) },
      this._rateItem(topic.id),
      '-',
      { label: '↩ Zurückgeben', danger: true, run: async () => { if (await this.app.topicsView.returnGrant(topic)) this.refresh(); } },
    ];
  }

  /** Modul als .zlm herunterladen (Dokument oder Lernmodul ohne Dokument, Art „module“). */
  async _downloadZlm(mod) {
    const { downloadModuleZlm } = await import('../zlm-download.js');
    try { await downloadModuleZlm(mod.id, { onWarning: (text) => this.app.showToast(`⚠️ ${text}`, 'error') }); } catch (err) { this.app.showToast(err.message, 'error'); }
  }

  async _downloadIpynb(topic, mod) {
    try {
      const full = (await this.app.api.getTopicModules(topic.id)).find((m) => m.id === mod.id) || mod;
      let content = full.content || {};
      if (typeof content === 'string') { try { content = JSON.parse(content); } catch (_) { content = {}; } }
      const { downloadIpynb } = await import('../ipynb-export.js');
      await downloadIpynb(content.spec || { content: [] }, full.title || mod.title);
    } catch (err) {
      this.app.showToast(`.ipynb ließ sich nicht erstellen: ${err.message}`, 'error');
    }
  }

  _moduleMenu(topic, mod) {
    const open = (action) => this.app.modulesView.openFrom('teacher-notebooks', topic.id, mod, action);
    const uses = this._usesOf(mod);
    const toDocs = uses.map(({ doc, topic: where }) => ({
      label: `📄 Zum Dokument: ${doc.title}${where.id !== topic.id ? ` (${where.title})` : ''}`,
      run: () => {
        if (this._preview.open) this._preview.showModule(where, doc);
        else this.app.modulesView.openFrom('teacher-notebooks', where.id, doc, 'preview');
      },
    }));
    if (!topic.isOwn) return [...toDocs, { label: '👁 Vorschau', run: () => open('preview') }];
    const items = [
      ...toDocs,
      { label: '👁 Vorschau', run: () => open('preview') },
      { label: '✏️ Bearbeiten', run: () => open('edit') },
      { label: '📋 Duplizieren', run: () => this._transferModule(topic, mod, topic.id, 'copy') },
      { label: '🏷 Tags…', title: 'Tags zuordnen oder wieder entfernen', run: () => this._editModuleTags(topic, mod) },
    ];
    if (mod.type === 'attachment' && this._docsEnabled()) {
      // Gehört das Modul zur Auswahl, gilt es für alle markierten Anhänge – wie in der Leiste.
      const chosen = this._sel.has('m:' + mod.id)
        ? this._selItems().filter((i) => i.type === 'module' && this._moduleOf(i)?.type === 'attachment')
        : [];
      const targets = chosen.length > 1 ? chosen : [{ type: 'module', id: mod.id, topicId: topic.id }];
      items.push({
        label: targets.length > 1 ? `📄 ${targets.length} Anhänge in Dokumente umwandeln` : '📄 In Dokument umwandeln',
        title: 'Die PDFs als Dokumente übernehmen',
        run: () => this._convertAttachments(targets),
      });
    }
    if (mod.type === 'document') {
      // Wie bei Anhängen: Gehört das Dokument zur Auswahl, gilt es für alle markierten Dokumente.
      const chosen = this._sel.has('m:' + mod.id)
        ? this._selItems().filter((i) => i.type === 'module' && this._moduleOf(i)?.type === 'document').map((i) => this._moduleOf(i))
        : [];
      const docs = chosen.length > 1 ? chosen : [mod];
      items.push({
        label: '📓 Lernthema für GoodNotes (PDF)…',
        title: `Alle Dokumente von „${topic.title}“ als ein Heft – Schülerheft, Lösungsheft, Adresse mit QR-Code`,
        run: () => openGoodnotesDialog(this.app, topic),
      });
      items.push({
        label: docs.length > 1 ? `🤖 ${docs.length} Dokumente mit KI neu aufbereiten…` : '🤖 Mit KI neu aufbereiten…',
        title: 'Anleitung und zeitlich begrenzten Zugang für deine eigene KI: Sie überträgt das Original (als Anhang im Chat) sauber in dieses Dokument – Inhalte wie im Original, Grafiken bleiben. Rückgängig jederzeit.',
        run: () => import('./ai-bridge-dialog.js').then((m) => m.openAiBridgeDialog(this.app, {
          regenerate: docs.map((d) => ({ id: d.id, title: d.title || 'Dokument' })),
          onDone: () => this.refresh(),
        })),
      });
    }
    // Bewertete Quizze (wie über die KI-Schnittstelle): mit der eigenen KI überarbeiten – der Typ bleibt.
    if (AI_REVISABLE_QUIZZES.includes(mod.type)) {
      items.push({
        label: '🤖 Mit KI überarbeiten…',
        title: 'Anleitung und zeitlich begrenzten Zugang für deine eigene KI: Sie überarbeitet dieses Quiz (z. B. bessere Ablenker, klarere Fragen). Rückgängig jederzeit.',
        run: () => import('./ai-bridge-dialog.js').then((m) => m.openAiBridgeDialog(this.app, {
          regenerate: [{ id: mod.id, title: mod.title || 'Quiz' }],
          quizzes: true,
          onDone: () => this.refresh(),
        })),
      });
    }
    if (!mod.parentId) {
      items.push({
        label: '↔️ Verschieben nach…',
        run: async () => {
          // Verschieben ändert nichts an den Verweisen: Das Quiz bleibt in jedem Dokument, das es einbettet.
          this._moduleTargetDialog(topic, mod, 'move');
        },
      });
      items.push({ label: '📄 Kopieren nach…', run: () => this._moduleTargetDialog(topic, mod, 'copy') });
      if (mod.type !== 'attachment' && mod.type !== 'worksheet') {
        items.push({ label: '💾 Als .zlm speichern', title: mod.type === 'document' ? 'Datei für den lm-editor – mit eingebetteten Quizzen, Bildern und deiner Beschriftung'
          : 'Datei zum Weitergeben oder Sichern – öffnet sich wieder mit „📂 Datei öffnen“', run: () => this._downloadZlm(mod) });
      }
      if (mod.type === 'document') {
        items.push({ label: '📓 Als Jupyter-Notebook (.ipynb)', title: 'Python-Blöcke werden Code-Zellen, alles andere Markdown – zum Weiterarbeiten in JupyterLab', run: () => this._downloadIpynb(topic, mod) });
        // Früher als Knopf oben in der Vorschau – dort sah er aus wie ✏️ Bearbeiten.
        items.push({ label: '🖍 Zeichnungen…', title: 'Zeichnungen dieses Lernthemas in LibreOffice Draw bearbeiten (.odg in der Nextcloud)',
          run: () => import('./drawings-dialog.js').then((m) => m.openDrawingsDialog(this.app, topic, { onChanged: () => this.refresh() })) });
      }
    }
    items.push('-', ...this._lockEntries(topic, mod));
    items.push({ label: '📝 Als Klassenarbeit…', title: 'Dieses Modul als Klassenarbeit einer Klasse – eigener Link, im Klassennotizbuch unter 📝 Klassenarbeiten einschalten', run: () => this._examFor({ topic, mod }) });
    items.push('-', { label: '🗑 Löschen', danger: true, run: () => this._deleteModule(topic, mod) });
    return items;
  }

  // ---------- Aktionen ----------

  async _ask(title, label, value = '') {
    return new Promise((resolve) => {
      const overlay = document.createElement('div');
      overlay.className = 'confirm-overlay';
      overlay.innerHTML = `
        <form class="import-modules-card nb-dialog">
          <h3>${escapeHtml(title)}</h3>
          <label class="nb-field">${escapeHtml(label)}<input type="text" maxlength="120" required value="${escapeAttr(value)}" /></label>
          <div class="confirm-actions">
            <button type="submit" class="btn btn-primary">OK</button>
            <button type="button" class="btn btn-secondary btn-cancel">Abbrechen</button>
          </div>
        </form>`;
      document.body.appendChild(overlay);
      const input = overlay.querySelector('input');
      input.focus();
      input.select();
      const done = (v) => { overlay.remove(); resolve(v); };
      overlay.querySelector('form').addEventListener('submit', (e) => { e.preventDefault(); done(input.value.trim() || null); });
      overlay.querySelector('.btn-cancel').addEventListener('click', () => done(null));
      overlay.addEventListener('keydown', (e) => { if (e.key === 'Escape') done(null); });
    });
  }

  /** Kleine Tag-Chips in der Zeile (nur die eigenen Tags des Knotens). */
  _chips(tagIds) {
    const byId = new Map((this.app.state.tags || []).map((t) => [t.id, t]));
    const chips = (tagIds || []).map((id) => byId.get(id)).filter(Boolean).map((t) => chipHtml(t)).join('');
    return chips ? `<span class="nb-chips">${chips}</span>` : '';
  }

  /** Geerbte Tags eines Ortes: alle Tags der Knoten über und an `nodeId`. */
  _inheritedAt(nodeId) {
    const out = [];
    for (let n = this._nodes.get(nodeId); n; n = this._nodes.get(n.parentId)) out.unshift(...(n.tagIds || []));
    return [...new Set(out)];
  }

  async _editNodeTags(node) {
    const above = this._inheritedAt(node.parentId);
    const overlay = document.createElement('div');
    overlay.className = 'confirm-overlay';
    overlay.innerHTML = `
      <form class="import-modules-card nb-dialog">
        <h3>🏷 Tags – ${escapeHtml(node.title)}</h3>
        <p class="hint">Alle Lernthemen in ${escapeHtml(KIND[node.kind].a === 'ein Book' ? 'diesem Book' : `diesem ${KIND[node.kind].label}`)} – auch in Unterordnern – tragen diese Tags zusätzlich.</p>
        ${above.length ? `<p class="hint">Von oben geerbt: ${this._chips(above)}</p>` : ''}
        <div class="nb-tags"></div>
        <div class="confirm-actions">
          <button type="submit" class="btn btn-primary">Speichern</button>
          <button type="button" class="btn btn-secondary btn-cancel">Abbrechen</button>
        </div>
      </form>`;
    document.body.appendChild(overlay);
    const picker = new TagPicker(this.app, overlay.querySelector('.nb-tags'));
    picker.render(node.tagIds || []);
    const close = () => overlay.remove();
    overlay.querySelector('.btn-cancel').addEventListener('click', close);
    overlay.querySelector('form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const res = await this.app.api.updateNotebookNode(node.id, { tagIds: picker.selectedIds });
      if (failed(res)) { this.app.showToast('Fehler: ' + (res?.message || 'Speichern fehlgeschlagen'), 'error'); return; }
      close();
      await this.app.loadTags();
      await this.refresh();
    });
  }

  /**
   * Wo „➕ Neu“ anlegt: der gewählte Eintrag – in der Vorschau geöffnet, sonst zuletzt angetippt, sonst der
   * Ordner, in den man hineingewechselt ist. Liefert { node, topic }: den Ordner und ggf. das gewählte Lernthema.
   */
  _newTarget() {
    const keys = [this._preview?.open ? this._preview.currentKey : null, this._picked];
    for (const key of keys) {
      if (!key) continue;
      const id = key.slice(2);
      if (key.startsWith('n:') && this._nodes.has(id)) return { node: this._nodes.get(id), topic: null };
      let topic = key.startsWith('t:') ? this._topics.get(id) : null;
      if (key.startsWith('m:')) topic = [...this._topics.values()].find((t) => (t.modules || []).some((m) => m.id === id)) || null;
      if (topic && topic.isOwn !== false && this._placeOf.has(topic.id)) {
        const nodeId = this._placeOf.get(topic.id).nodeId;
        return { node: nodeId ? this._nodes.get(nodeId) || null : null, topic };
      }
    }
    return { node: (this._focus && this._nodes.get(this._focus)) || null, topic: null };
  }

  /** Einträge von ➕ Neu ▾ – mit dem Ziel im Namen, damit man sieht, wohin es kommt. */
  _newMenu() {
    const { node, topic } = this._newTarget();
    const q = (n) => `„${n.title}“`;
    // Bereich/Abschnitt: in den gewählten Ordner, in einem Abschnitt eine Ebene höher (Abschnitte enthalten nur Lernthemen).
    let holder = node;
    while (holder && !canHoldNode(holder.kind, 'area')) holder = this._nodes.get(holder.parentId) || null;
    // Lernthema/Dokument: in den Ordner, direkt hinter das gewählte Lernthema.
    const after = () => {
      if (!topic) return null;
      const i = (this._childTopics.get(node?.id || '') || []).findIndex((t) => t.id === topic.id);
      return i < 0 ? null : i + 1;
    };
    const where = node ? ` in ${q(node)}` : ' (Unsortiert)';
    const items = [
      { label: '📓 Neues Book', run: () => this._createNode('book', null) },
      holder
        ? { label: `📂 Neuer Bereich in ${q(holder)}`, run: () => this._createNode('area', holder.id) }
        : { label: '📂 Neuer Bereich', title: 'Erst ein Book oder einen Bereich auswählen – ein Bereich gehört in ein Book', disabled: true, run: () => {} },
      holder
        ? { label: `📑 Neuer Abschnitt in ${q(holder)}`, run: () => this._createNode('section', holder.id) }
        : { label: '📑 Neuer Abschnitt', title: 'Erst ein Book oder einen Bereich auswählen – ein Abschnitt gehört in ein Book oder einen Bereich', disabled: true, run: () => {} },
      { label: `➕ Neues Lernthema${where}`, title: topic ? `Hinter „${topic.title}“` : '', run: () => this._createTopic(node?.id || null, after()) },
    ];
    if ((this.app.state.currentUser?.features || []).includes('worksheets')) {
      items.push({ label: `📄 Neues Dokument${where}`, title: `Lernthema und gleichnamiges Dokument in einem Schritt – der Editor öffnet sich gleich${topic ? ` (hinter „${topic.title}“)` : ''}`, run: () => this._createDocument(node?.id || null, after()) });
    }
    return items;
  }

  async _createNode(kind, parentId) {
    const title = await this._ask(`➕ ${KIND[kind].label} anlegen`, 'Name');
    if (!title) return;
    const res = await this.app.api.createNotebookNode(kind, title, parentId);
    if (failed(res)) { this.app.showToast('Fehler: ' + (res?.message || 'Anlegen fehlgeschlagen'), 'error'); return; }
    if (parentId) this._open.add('n:' + parentId);
    this._saveOpen();
    await this.refresh();
  }

  /** Hoch- oder runterstufen. */
  async _convertNode(node, kind) {
    const res = await this.app.api.convertNotebookNode(node.id, kind);
    if (failed(res)) { this.app.showToast('Fehler: ' + (res?.message || 'Umwandeln fehlgeschlagen'), 'error'); return; }
    const asNoun = { book: 'ein Book', area: 'ein Bereich', section: 'ein Abschnitt' };
    this.app.showToast(`„${node.title}“ ist jetzt ${asNoun[kind]}.`, 'success');
    await this.refresh();
  }

  /** Bereich darüber einfügen: neuer Bereich an dieser Stelle, der Eintrag kommt hinein. */
  async _wrapNode(node) {
    const title = await this._ask(`📂 Bereich über „${node.title}“ einfügen`, 'Name des neuen Bereichs');
    if (!title) return;
    const res = await this.app.api.wrapNotebookNode(node.id, title);
    if (failed(res)) { this.app.showToast('Fehler: ' + (res?.message || 'Einfügen fehlgeschlagen'), 'error'); return; }
    this._open.add('n:' + res.id);
    this._saveOpen();
    await this.refresh();
  }

  async _renameNode(node) {
    const title = await this._ask(`✏️ ${KIND[node.kind].label} umbenennen`, 'Name', node.title);
    if (!title || title === node.title) return;
    const res = await this.app.api.updateNotebookNode(node.id, { title });
    if (failed(res)) { this.app.showToast('Fehler: ' + (res?.message || 'Umbenennen fehlgeschlagen'), 'error'); return; }
    await this.refresh();
  }

  async _deleteNode(node) {
    const count = this._topicsBelow(node.id, { links: false }).length;
    const where = node.parentId ? `„${this._nodes.get(node.parentId)?.title}“` : '„Unsortiert“';
    const ok = await this.app.appConfirm(
      `${KIND[node.kind].label} „${node.title}“ samt Unterordnern löschen?` +
      (count ? `\n\nDie ${count} Lernthem${count === 1 ? 'a darin bleibt' : 'en darin bleiben'} erhalten und ${count === 1 ? 'rückt' : 'rücken'} nach ${where}.` : ''),
    );
    if (!ok) return;
    const res = await this.app.api.deleteNotebookNode(node.id);
    if (failed(res)) { this.app.showToast('Fehler: ' + (res?.message || 'Löschen fehlgeschlagen'), 'error'); return; }
    this.app.showToast(`${KIND[node.kind].label} gelöscht.`, 'info');
    await this.refresh();
  }

  async _createTopic(nodeId, index = null) {
    const title = await this._ask('➕ Neues Lernthema', 'Titel');
    if (!title) return;
    const topic = await this.app.api.saveTopic({ title, description: '' });
    if (failed(topic) || !topic.id) { this.app.showToast('Fehler: ' + (topic?.message || 'Anlegen fehlgeschlagen'), 'error'); return; }
    await this.app.api.moveInNotebook('topic', topic.id, nodeId, index);
    this._open.add('n:' + (nodeId || ''));
    this._open.add('t:' + topic.id);
    this._saveOpen();
    await this.refresh();
  }

  /**
   * 📄 Neues Dokument: einmal den Titel – daraus das Lernthema im Ordner und ein Dokument
   * gleichen Namens (der Modul-Editor öffnet sich mit Typ und Titel; gespeichert wird dort).
   */
  async _createDocument(nodeId, index = null) {
    const title = await this._ask('📄 Neues Dokument', 'Titel');
    if (!title) return;
    const topic = await this.app.api.saveTopic({ title, description: '' });
    if (failed(topic) || !topic.id) { this.app.showToast('Fehler: ' + (topic?.message || 'Anlegen fehlgeschlagen'), 'error'); return; }
    await this.app.api.moveInNotebook('topic', topic.id, nodeId, index);
    this._open.add('n:' + (nodeId || ''));
    this._open.add('t:' + topic.id);
    this._saveOpen();
    await this.app.modulesView.openFrom('teacher-notebooks', topic.id, null, 'edit', { type: 'document', title });
  }

  /** Eigene Tags eines Lernthemas; geerbte (vom Platz) bleiben. */
  async _editTopicTags(topic) {
    const inherited = this._placeOf.get(topic.id)?.inheritedTagIds || [];
    const ids = await openTagDialog(this.app, { title: topic.title, selected: topic.tagIds || [], inherited });
    if (!ids) return;
    const res = await this.app.api.saveTopic({ id: topic.id, tagIds: [...new Set([...ids, ...inherited])] }, true);
    if (failed(res)) { this.app.showToast('Fehler: ' + (res?.message || 'Speichern fehlgeschlagen'), 'error'); return; }
    await this.refresh();
  }

  /** Tags eines Moduls; die des Lernthemas gelten ohnehin. */
  async _editModuleTags(topic, mod) {
    const ids = await openTagDialog(this.app, { title: mod.title || 'Modul', selected: mod.tagIds || [], inherited: topic.tagIds || [] });
    if (!ids) return;
    const res = await this.app.api.saveModule(topic.id, { id: mod.id, tagIds: ids });
    if (failed(res)) { this.app.showToast('Fehler: ' + (res?.message || 'Speichern fehlgeschlagen'), 'error'); return; }
    mod.tagIds = ids;
    await this.refresh();
  }

  /** Titel, Beschreibung und Tags eines eigenen Lernthemas. */
  /** `doc`: das eine Dokument der kompakten Zeile – es heißt danach wie das Lernthema. */
  async _editTopic(topic, doc = null) {
    // Geerbte Tags kommen vom Platz und lassen sich hier nicht abwählen.
    const inherited = this._placeOf.get(topic.id)?.inheritedTagIds || [];
    const overlay = document.createElement('div');
    overlay.className = 'confirm-overlay';
    overlay.innerHTML = `
      <form class="import-modules-card nb-dialog">
        <h3>✏️ ${doc ? 'Lernthema und Dokument' : 'Lernthema'}</h3>
        <label class="nb-field">Titel<input type="text" name="title" maxlength="200" required value="${escapeAttr(topic.title)}" /></label>
        ${doc && doc.title && doc.title !== topic.title ? `<p class="hint">Das Dokument heißt bisher „${escapeHtml(doc.title)}“. Nach dem Speichern heißen Lernthema und Dokument gleich.</p>` : ''}
        <label class="nb-field">Beschreibung<textarea name="description" rows="3">${escapeHtml(topic.description || '')}</textarea></label>
        ${inherited.length ? `<div class="nb-field">Geerbt von Book, Bereich oder Abschnitt<span>${this._chips(inherited)}</span></div>` : ''}
        <div class="nb-field">Eigene Tags<div class="nb-tags"></div></div>
        <label class="nb-field" title="Schüler sehen das Thema, müssen aber diesen Key eingeben, um das Quiz zu starten.">Subscribe-Key (optional)<input type="text" name="subscribeKey" autocomplete="off" placeholder="Leer = kein Schlüssel erforderlich" value="${escapeAttr(topic.subscribeKey || '')}" /></label>
        <div class="confirm-actions">
          <button type="submit" class="btn btn-primary">Speichern</button>
          <button type="button" class="btn btn-secondary btn-cancel">Abbrechen</button>
        </div>
      </form>`;
    document.body.appendChild(overlay);
    const picker = new TagPicker(this.app, overlay.querySelector('.nb-tags'));
    picker.render((topic.tagIds || []).filter((id) => !inherited.includes(id)));
    const close = () => overlay.remove();
    overlay.querySelector('.btn-cancel').addEventListener('click', close);
    overlay.querySelector('form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      const res = await this.app.api.saveTopic({
        id: topic.id,
        title: form.title.value.trim(),
        description: form.description.value.trim(),
        subscribeKey: form.subscribeKey.value.trim() || null,
        tagIds: [...new Set([...picker.selectedIds, ...inherited])],
      }, true);
      if (failed(res)) { this.app.showToast('Fehler: ' + (res?.message || 'Speichern fehlgeschlagen'), 'error'); return; }
      const title = form.title.value.trim();
      if (doc && doc.title !== title) {
        const saved = await this.app.api.saveModule(topic.id, { id: doc.id, title });
        if (failed(saved)) { this.app.showToast('Fehler beim Dokument: ' + (saved?.message || 'Titel nicht gespeichert'), 'error'); return; }
      }
      close();
      await this.refresh();
    });
  }

  async _copyTopic(topic) {
    const res = await this.app.api.copyTopicInNotebook(topic.id);
    if (failed(res)) { this.app.showToast('Fehler: ' + (res?.message || 'Kopieren fehlgeschlagen'), 'error'); return; }
    this.app.showToast(`„${topic.title}“ kopiert – die Kopie ist noch nicht freigegeben.`, 'success');
    await this.refresh();
  }

  async _copyNode(node) {
    const res = await this.app.api.copyNotebookNode(node.id);
    if (failed(res)) { this.app.showToast('Fehler: ' + (res?.message || 'Kopieren fehlgeschlagen'), 'error'); return; }
    const skipped = res.skipped?.length
      ? ` Nicht kopiert (zur Nutzung erworben): ${res.skipped.join(', ')}.`
      : '';
    this.app.showToast(`${KIND[node.kind].label} kopiert – ${res.copiedTopics} Lernthem${res.copiedTopics === 1 ? 'a' : 'en'}, noch nicht freigegeben.${skipped}`, 'success');
    await this.refresh();
  }

  async _setSelected(node, selected) {
    const res = await this.app.api.setNotebookNodeSelected(node.id, selected);
    if (failed(res)) { this.app.showToast('Fehler: ' + (res?.message || 'Ändern fehlgeschlagen'), 'error'); return; }
    this.app.showToast(`${res.changed} Lernthem${res.changed === 1 ? 'a' : 'en'} ${selected ? 'freigegeben' : 'gesperrt'}.`, 'info');
    await this.refresh();
  }

  async _resyncAcquiredOrder() {
    const res = await this.app.api.resyncAcquiredOrder();
    if (failed(res)) { this.app.showToast('Fehler: ' + (res?.message || 'Reparatur fehlgeschlagen'), 'error'); return; }
    this.app.showToast(res.changed ? `${res.changed} Lernthem${res.changed === 1 ? 'a' : 'en'} neu sortiert.` : 'Schon in der richtigen Reihenfolge.', 'info');
    await this.refresh();
  }

  async _quickLinkNode(node) {
    if (!(await this._releaseBelow(node, 'in den Quick-Link aufnehmen', 'entsteht der Link'))) return;
    // Ein Link mit allen Lernthemen darin. Später dazugekommene holt jedes
    // Öffnen in denselben Link (openQuickLink).
    await this.app.linksView.openQuickLink({ kind: 'node', id: node.id, title: node.title });
  }

  /**
   * Vor Quick-Link und Zuweisen: Gesperrte eigene Themen kämen nicht mit –
   * lieber vorher fragen. false, wenn darin gar kein Lernthema liegt.
   */
  async _releaseBelow(node, what, otherwise) {
    const mirror = this._topics.get(node.id)?.mirror;
    const below = mirror ? mirror.topics : this._topicsBelow(node.id).flatMap((t) => (t.isMirror ? t.mirror.topics : [t]));
    if (!below.length) { this.app.showToast('Darin ist noch kein Lernthema.', 'error'); return false; }
    // „Nur Lehrkraft“ bleibt draußen: Das wird nicht nebenbei mit freigegeben.
    const locked = below.filter((t) => t.isOwn && !t.selected && !t.teacherOnly && (t.modules || []).length);
    if (locked.length) {
      const names = locked.slice(0, 5).map((t) => `„${t.title}“`).join(', ') + (locked.length > 5 ? ` und ${locked.length - 5} weitere` : '');
      const release = await this.app.appConfirm(
        `${locked.length} Lernthem${locked.length === 1 ? 'a ist' : 'en sind'} noch nicht für Schüler freigegeben: ${names}.\n\n` +
        `Jetzt alle freigeben und ${what}? Mit „Abbrechen“ ${otherwise} ohne sie.`,
      );
      if (release) {
        await this.app.api.setNotebookNodeSelected(node.id, true);
        await this.refresh();
      }
    }
    return true;
  }

  /**
   * Lernthema oder Knoten ins Klassennotizbuch einer oder mehrerer Klassen:
   * je Klasse ein Klassenlink (Verweis – Änderungen gelten sofort).
   */
  /**
   * 📝 Als Klassenarbeit: Bereich/Abschnitt (alle Lernthemen darunter), Lernthema oder Modul für eine Klasse.
   * Der Link der Klassenarbeit beginnt aus (○) – eingeschaltet wird im Klassennotizbuch.
   */
  async _examFor({ node = null, topic = null, mod = null }) {
    const title = mod?.title || topic?.title || node?.title || 'Klassenarbeit';
    const part = node
      ? { topicIds: this._topicsBelow(node.id).flatMap((t) => (t.isMirror ? t.mirror.topics : [t])).map((t) => t.id), name: `Klassenarbeit ${node.title}` }
      : mod ? { topicId: topic.id, moduleId: mod.id } : { topicId: topic.id };
    if (part.topicIds && !part.topicIds.length) { this.app.showToast('Hier liegt kein Lernthema.', 'info'); return; }
    const klasse = await pickClass(this.app, {
      title: `📝 Als Klassenarbeit – ${title}`,
      hint: 'Für welche Klasse? Die Klassenarbeit bekommt einen eigenen Link und ist für die Schüler noch aus (○).',
    });
    if (!klasse) return;
    const res = await this.app.api.classbookExamFor(klasse.id, part);
    if (!res || res.statusCode >= 400 || !res.linkId) { this.app.showToast('Fehler: ' + (res?.message || 'Klassenarbeit nicht angelegt'), 'error'); return; }
    this.app.showToast(`📝 „${res.name || title}“ ist Klassenarbeit von ${klasse.name} – noch aus (○). Im Klassennotizbuch unter 📝 Klassenarbeiten einschalten, Link & QR, Ausprobieren.`, 'success');
  }

  async _assignToClassbook({ kind, node = null, topic = null }) {
    const title = kind === 'node' ? node.title : topic.title;
    if (kind === 'node' && !(await this._releaseBelow(node, 'zuweisen', 'wird zugewiesen'))) return;
    if (kind === 'topic' && !topic.selected) {
      if (!(await this.app.appConfirm(`„${title}“ ist noch nicht für Schüler freigegeben.\n\nJetzt freigeben und zuweisen?`))) return;
      await this.app.api.toggleTopicSelection(topic.id, true);
      await this.refresh();
    }
    const picked = await pickClass(this.app, {
      title: `📒 Klassennotizbuch zuweisen – ${title}`,
      hint: 'Erscheint in der Inhaltsübersicht der gewählten Klassen; die Schüler finden es über den Klassenbuch-Link.',
      multiple: true,
      okLabel: '📒 Zuweisen',
    });
    if (!picked?.length) return;
    const done = [];
    const had = [];
    const notReleased = new Set();
    const present = new Set();
    for (const c of picked) {
      const res = await this.app.api.assignToClassbook(c.id, kind, kind === 'node' ? node.id : topic.id);
      if (!res || res.statusCode >= 400) { this.app.showToast(`Fehler bei ${c.name}: ${res?.message || '?'}`, 'error'); continue; }
      (res.existed ? had : done).push(c.name);
      if (res.existed) (res.present || []).forEach((n) => present.add(n));
      (res.notReleased || []).forEach((n) => notReleased.add(n));
    }
    if (done.length) this.app.showToast(`„${title}“ steht jetzt im Klassennotizbuch von ${done.join(', ')}.`, 'success');
    if (had.length) {
      const names = [...present];
      const where = names.length ? ` Schon im Klassennotizbuch: ${names.slice(0, 6).join(', ')}${names.length > 6 ? ` und ${names.length - 6} weitere` : ''}.` : ' Hier liegt kein freigegebenes Lernthema.';
      this.app.showToast(`Nichts hinzugefügt (${had.join(', ')}).${where}`, 'info');
    }
    if (notReleased.size) this.app.showToast(`Nicht freigegeben, daher nicht dabei: ${[...notReleased].join(', ')}.`, 'info');
  }

  async _download(node) {
    const res = await this.app.api.exportNotebookNode(node.id);
    if (!res.success) { this.app.showToast('Fehler: ' + (res.error || 'Download fehlgeschlagen'), 'error'); return; }
    const skipped = res.skipped?.length ? ` Nicht enthalten (keine eigenen Module oder zur Nutzung erworben): ${res.skipped.join(', ')}.` : '';
    this.app.showToast(`${res.count} Lernthem${res.count === 1 ? 'a' : 'en'} heruntergeladen.${skipped}`, skipped ? 'info' : 'success');
  }

  /**
   * Einlesen über den Import-Dialog (views/import-dialog.js): mit `topic` als
   * Module in dieses Thema; sonst eine Notebook-Datei (ZIP aus „Download“)
   * als neuer Knoten bzw. ein Lernthema (Datei oder eingefügter Text) in den
   * Knoten `parentId`.
   */
  _import(parentId, topic = null) {
    const done = async () => { this._saveOpen(); await this.refresh(); };
    openImportDialog(this.app, {
      topicId: topic ? topic.id : null,
      h5p: !topic,
      extraFile: topic ? null : {
        ext: 'zip',
        label: this._docsEnabled()
          ? '🗂 Notebook-Datei oder Kurs aus dem Arbeitsblatt-Generator (ZIP mit kurs.yaml) – wird als Book, Bereich oder Abschnitt eingelesen.'
          : '🗂 Notebook-Datei – wird als Book, Bereich oder Abschnitt mit allen Lernthemen eingelesen.',
        run: async (file) => {
          const res = await this.app.api.importNotebook(file, parentId);
          if (failed(res)) { this.app.showToast('Fehler: ' + (res?.message || 'Import fehlgeschlagen'), 'error'); return false; }
          const failedNote = (res.failed?.length ? ` Nicht einlesbar: ${res.failed.join(', ')}.` : '')
            + (res.warnings?.length ? ` Hinweise: ${res.warnings.join(' · ')}` : '');
          this.app.showToast(`„${res.title}“ eingelesen – ${res.importedTopics} Lernthem${res.importedTopics === 1 ? 'a' : 'en'}.${failedNote}`, failedNote ? 'info' : 'success');
          if (parentId) this._open.add('n:' + parentId);
          this._open.add('n:' + res.id);
          await done();
          return true;
        },
      },
      onDone: async (res) => {
        if (topic) this._open.add('t:' + topic.id);
        else {
          // Mehrere Dokumente: je eines ein Lernthema, alle in diesen Knoten, in ihrer Reihenfolge.
          for (const id of res.topicIds || [res.topicId]) await this.app.api.moveInNotebook('topic', id, parentId, null);
          this._open.add('n:' + (parentId || ''));
        }
        await done();
      },
    });
  }

  /** 🔒 Nur Lehrkraft, 🔓 Zur Besprechung freigeben und zurück. */
  _lockEntries(topic, mod) {
    const set = async (body) => {
      const res = await this.app.api.setModuleStudentLock(topic.id, mod.id, body);
      if (failed(res)) { this.app.showToast('Fehler: ' + (res?.message || 'Nicht gespeichert'), 'error'); return; }
      await this.refresh();
    };
    const items = [];
    if (mod.studentRelease && mod.lockedForOthers) {
      items.push({ label: '🔒 Wieder sperren', title: 'Schüler sehen es nicht mehr', run: () => set({ released: false }) });
    } else if (mod.lockedForStudents) {
      items.push({
        label: '🔓 Zur Besprechung freigeben',
        title: 'Schüler sehen es über deine Links, samt der Quizze darin',
        run: async () => {
          if (await this.app.appConfirm(`„${mod.title}“ für Schüler freigeben?\n\nSie sehen es über deine Links, samt der Quizze darin. „Wieder sperren“ nimmt das zurück.`)) await set({ released: true });
        },
      });
    }
    if (mod.teacherOnly) items.push({ label: '✓ 🔒 Nur Lehrkraft aufheben', run: () => set({ teacherOnly: false }) });
    else if (!mod.lockedForOthers) items.push({ label: '🔒 Nur Lehrkraft', title: 'Schüler sehen dieses Modul nicht – nur über den Link der Klassenarbeit', run: () => set({ teacherOnly: true }) });
    return items;
  }

  /** Quizze des Lernthemas, die mit Dokumenten anderer Lernthemen zu den Schülern kommen. */
  _viaDocsOf(topic) {
    if (!this._usage || this._usageOf !== this._data) this._usesOf({ id: '' });
    return reachedViaDocs(this._data?.topics || [], topic, this._usage);
  }

  /** „3 Module“ – im Reiter 📄 bzw. 🧩 als Dokumente bzw. Quizze gezählt. */
  _countText(n) {
    if (this._view === 'docs') return `${n} Dokument${n === 1 ? '' : 'e'}`;
    if (this._view === 'quizzes') return n === 1 ? '1 Quiz' : `${n} Quizze`;
    return `${n} Modul${n === 1 ? '' : 'e'}`;
  }

  /** Ein Quiz aus einem anderen eigenen Lernthema, das ein Dokument einbettet: { q, home } oder null. */
  _quizHome(id) {
    if (!this._homes || this._homesOf !== this._data) {
      this._homes = new Map();
      for (const t of this._data?.topics || []) {
        if (t.isOwn === false) continue;
        for (const m of t.modules || []) if (!m.parentId && !isDocLike(m)) this._homes.set(m.id, { q: m, home: t });
      }
      this._homesOf = this._data;
    }
    return this._homes.get(id) || null;
  }

  /** Wo das Modul als Quiz eingebettet ist – in allen eigenen Lernthemen: [{ doc, topic }]. */
  _usesOf(mod) {
    if (!this._usage || this._usageOf !== this._data) {
      this._usage = quizUsage(this._data?.topics || []);
      this._usageOf = this._data;
    }
    return this._usage.get(mod.id) || [];
  }

  /** „· in 2 Dokumenten“ am Quiz, mit den Namen im Tooltip. */
  _usedInMeta(topic, mod) {
    const uses = this._usesOf(mod);
    if (!uses.length) return '';
    const label = uses.length === 1 ? 'in 1 Dokument' : `in ${uses.length} Dokumenten`;
    return ` · <span class="nb-used-in" title="${escapeAttr(`Verwendet ${usageText(uses, topic.id)}`)}">📄 ${label}</span>`;
  }

  async _deleteModule(topic, mod) {
    const users = topic.useCount
      ? `\n\n${topic.useCount} Person${topic.useCount === 1 ? ' verwendet' : 'en verwenden'} dieses Thema über den Shop – das Modul verschwindet auch bei ihnen.`
      : '';
    const uses = this._usesOf(mod);
    const embedded = uses.length ? `\n\nDieses Quiz steht ${usageText(uses, topic.id)} – dort fehlt es dann.` : '';
    if (!(await this.app.appConfirm(`Modul „${mod.title}“ löschen?${embedded}${users}`))) return;
    const res = await this.app.api.deleteModule(topic.id, mod.id);
    if (failed(res)) { this.app.showToast('Fehler: ' + (res?.message || 'Löschen fehlgeschlagen'), 'error'); return; }
    await this.refresh();
  }

  async _transferModule(topic, mod, targetTopicId, mode, beforeId = null) {
    const res = await this.app.api.transferModules(topic.id, targetTopicId, [mod.id], mode);
    if (failed(res)) { this.app.showToast('Fehler: ' + (res?.message || 'Fehlgeschlagen'), 'error'); return; }
    if (beforeId && mode === 'move') {
      // Verschoben landet hinten – an die Stelle des Ziels rücken.
      const target = this._topics.get(targetTopicId);
      const ids = (target.modules || []).filter((m) => !m.parentId).sort((a, b) => a.orderIndex - b.orderIndex).map((m) => m.id);
      const at = ids.indexOf(beforeId);
      ids.splice(at < 0 ? ids.length : at, 0, mod.id);
      await this.app.api.reorderModules(targetTopicId, ids);
    }
    this._open.add('t:' + targetTopicId);
    this._saveOpen();
    await this.refresh();
  }

  // ---------- Ziel wählen ----------

  /** Liste möglicher Ziele mit Einrückung; liefert den gewählten Wert oder undefined. */
  _pickTarget(title, entries, hint = '') {
    return new Promise((resolve) => {
      const overlay = document.createElement('div');
      overlay.className = 'confirm-overlay';
      // Ein Eintrag kann zusätzlich einen kleinen Knopf tragen (e.extra: { label, value }),
      // z. B. „neues Lernthema hier“ an einem Abschnitt.
      overlay.innerHTML = `
        <div class="import-modules-card nb-dialog">
          <h3>${escapeHtml(title)}</h3>
          ${hint ? `<p class="hint">${escapeHtml(hint)}</p>` : ''}
          <div class="nb-targets">${entries.map((e, i) => `
            <div class="nb-target-row" style="--depth:${e.depth}">
              <button type="button" class="nb-target ${e.heading ? 'nb-target-heading' : ''}" data-i="${i}" ${e.disabled ? 'disabled' : ''}>
                ${e.icon} ${escapeHtml(e.label)}${e.note ? ` <span class="hint">${escapeHtml(e.note)}</span>` : ''}
              </button>
              ${e.extra ? `<button type="button" class="btn btn-secondary btn-sm nb-target-extra" data-i="${i}">${escapeHtml(e.extra.label)}</button>` : ''}
            </div>`).join('')}
          </div>
          <div class="confirm-actions"><button type="button" class="btn btn-secondary btn-cancel">Abbrechen</button></div>
        </div>`;
      document.body.appendChild(overlay);
      const done = (v) => { overlay.remove(); resolve(v); };
      overlay.querySelectorAll('.nb-target').forEach((b) => b.addEventListener('click', () => done(entries[Number(b.dataset.i)].value)));
      overlay.querySelectorAll('.nb-target-extra').forEach((b) => b.addEventListener('click', () => done(entries[Number(b.dataset.i)].extra.value)));
      overlay.querySelector('.btn-cancel').addEventListener('click', () => done(undefined));
      overlay.addEventListener('click', (e) => { if (e.target === overlay) done(undefined); });
    });
  }

  /** Alle Knoten als Ziel-Einträge, in Baumreihenfolge. */
  _nodeEntries(test) {
    const out = [];
    const walk = (parentId, depth) => {
      for (const n of this._nodesIn(parentId)) {
        const verdict = test(n);
        if (verdict !== null) out.push({ icon: KIND[n.kind].icon, label: n.title, depth, value: n.id, disabled: !verdict });
        walk(n.id, depth + 1);
      }
    };
    walk(null, 0);
    return out;
  }

  async _moveNodeDialog(node) {
    if (node.kind === 'book') {
      this.app.showToast('Ein Book steht immer ganz oben – die Reihenfolge lässt sich per Ziehen ändern.', 'info');
      return;
    }
    const entries = this._nodeEntries((n) => (n.id === node.id || this._isInside(n.id, node.id) ? false : canHoldNode(n.kind, node.kind)));
    const target = await this._pickTarget(`↔️ „${node.title}“ verschieben nach …`, entries);
    if (target === undefined || target === node.parentId) return;
    const res = await this.app.api.moveInNotebook('node', node.id, target, null);
    if (failed(res)) { this.app.showToast('Fehler: ' + (res?.message || 'Verschieben fehlgeschlagen'), 'error'); return; }
    this._open.add('n:' + target);
    this._saveOpen();
    await this.refresh();
  }

  /**
   * Mehrere Bereiche/Abschnitte auf einmal verschieben – ans Ende des Ziels,
   * in ihrer Reihenfolge. Ziel: ein Ordner, der alle aufnehmen kann und in
   * keinem von ihnen liegt (Regeln wie beim einzelnen Verschieben).
   */
  async _moveNodes(items) {
    // Was in einem anderen gewählten Bereich liegt, wandert mit ihm – nicht einzeln.
    const ids = items.map((i) => i.id).filter((id) => !items.some((o) => o.id !== id && this._isInside(id, o.id)));
    const fits = (n) => ids.every((id) => {
      const kind = this._nodes.get(id)?.kind;
      return n.id !== id && !this._isInside(n.id, id) && canHoldNode(n.kind, kind);
    });
    const target = await this._pickTarget(`↔️ ${ids.length} Bereich${ids.length === 1 ? '' : 'e'}/Abschnitt${ids.length === 1 ? '' : 'e'} verschieben nach …`, this._nodeEntries(fits));
    if (target === undefined) return;
    const errors = [];
    for (const id of ids) {
      if (this._nodes.get(id)?.parentId === target) continue;
      const res = await this.app.api.moveInNotebook('node', id, target, null);
      if (failed(res)) errors.push(`${this._nodes.get(id)?.title || id}: ${res?.message || 'fehlgeschlagen'}`);
    }
    if (errors.length) this.app.showToast('Nicht verschoben – ' + errors.join(' · '), 'error');
    this._open.add('n:' + target);
    this._saveOpen();
    this._clearSel();
    await this.refresh();
  }

  // ---------- 🔗 Links ----------

  _linkBadge(topic) {
    const links = this._linksOf?.get(topic.id) || [];
    if (!links.length) return '';
    const where = links.map((l) => this._path(l.nodeId) || 'Unsortiert').join('\n');
    return `<span class="nb-badge" title="${escapeAttr(`Auch per Link gezeigt in:\n${where}`)}">🔗 ${links.length}</span>`;
  }

  _linkDeleteNote(topic) {
    const n = (this._linksOf?.get(topic.id) || []).length;
    return n ? `\n\n${n === 1 ? 'Ein Link' : `${n} Links`} darauf verschwinde${n === 1 ? 't' : 'n'} mit.` : '';
  }

  async _linkTopicDialog(topic) {
    const home = this._placeOf.get(topic.id)?.nodeId || null;
    const taken = new Set([home, ...(this._linksOf.get(topic.id) || []).map((l) => l.nodeId || null)]);
    const entries = [
      ...(taken.has(null) ? [] : [{ icon: '📥', label: 'Unsortiert', depth: 0, value: null }]),
      ...this._nodeEntries((n) => !taken.has(n.id)),
    ];
    const target = await this._pickTarget(`🔗 Link auf „${topic.title}“ anlegen in …`, entries);
    if (target === undefined) return;
    const res = await this.app.api.createNotebookLink(topic.id, target, null);
    if (failed(res)) { this.app.showToast('Fehler: ' + (res?.message || 'Link anlegen fehlgeschlagen'), 'error'); return; }
    this._open.add('n:' + (target || ''));
    this._saveOpen();
    this.app.showToast(`🔗 Link angelegt in ${this._path(target) || 'Unsortiert'} – bearbeitet wird weiter das Original.`, 'info');
    await this.refresh();
  }

  /** Zeile eines Links: wie das Lernthema, mit 🔗 und dem Weg zum Original. */
  _renderLink(entry, depth) {
    const topic = this._topics.get(entry.id);
    const doc = this._singleDocOf(topic);
    const type = doc ? ((typeof H5P_TYPES !== 'undefined' && H5P_TYPES[doc.type]) || {}) : {};
    const home = this._path(this._placeOf.get(topic.id)?.nodeId) || 'Unsortiert';
    const on = doc ? this._compactOn(topic, doc) : !!topic.selected;
    const row = this._row({
      key: 'l:' + entry.linkId, depth, icon: '🔗' + (doc ? (type.icon || '📄') : '📘'), title: topic.title,
      // Nummer an der Stelle des Links (zählt dort mit), nicht die des Originals.
      num: doc ? this._data.linkNumbers?.[`${entry.linkId}:${doc.id}`] || '' : '', twisty: false,
      cls: `nb-topic nb-link ${on ? '' : 'nb-off'}`,
      meta: `Link · Original: ${escapeHtml(home)}`,
      extra: `<span class="nb-badge" title="${on ? 'Original für Schüler freigegeben' : 'Original nicht freigegeben'}">${on ? '●' : '○'}</span>`
        + (doc ? '<button type="button" class="nb-edit" title="Original bearbeiten">✏️</button>' : ''),
      drag: { type: 'link', id: entry.linkId },
    });
    row.querySelector('.nb-title').title = `${topic.title} – Link, Original: ${home}`;
    const openDoc = () => doc && this.app.modulesView.openFrom('teacher-notebooks', topic.id, doc, 'edit');
    row.querySelector('.nb-title').addEventListener('click', () => {
      if (this._preview.open) { if (doc) this._preview.showModule(topic, doc); else this._preview.showTopic(topic); } else if (doc) openDoc();
      else this._goToOriginal(topic);
    });
    row.querySelector('.nb-edit')?.addEventListener('click', (e) => { e.stopPropagation(); openDoc(); });
    this._menuOn(row, () => this._linkMenu(entry, topic));
    this._bindDrop(row, { type: 'link', id: entry.linkId, topicId: topic.id, nodeId: entry.linkNodeId, own: true });
    const wrap = document.createElement('div');
    wrap.appendChild(row);
    return wrap;
  }

  _linkMenu(entry, topic) {
    return [
      { label: '↗ Zum Original', run: () => this._goToOriginal(topic) },
      { label: '↔️ Verschieben nach…', run: () => this._moveLinkDialog(entry, topic) },
      '-',
      {
        label: '✂ Verbindung lösen (eigene Kopie)',
        title: 'Hier entsteht eine eigene Kopie, die du unabhängig vom Original ändern kannst',
        run: async () => {
          if (!(await this.app.appConfirm(`Verbindung lösen? An dieser Stelle entsteht eine eigene Kopie von „${topic.title}“. Änderungen am Original kommen dann hier nicht mehr an.`))) return;
          const res = await this.app.api.detachNotebookLink(entry.linkId);
          if (failed(res)) { this.app.showToast('Fehler: ' + (res?.message || 'fehlgeschlagen'), 'error'); return; }
          this.app.showToast('Verbindung gelöst – hier steht jetzt eine eigene Kopie.', 'info');
          await this.refresh();
        },
      },
      {
        label: '🗑 Link entfernen', danger: true, title: 'Nur der Link verschwindet, das Original bleibt',
        run: async () => {
          const res = await this.app.api.removeNotebookLink(entry.linkId);
          if (failed(res)) { this.app.showToast('Fehler: ' + (res?.message || 'fehlgeschlagen'), 'error'); return; }
          await this.refresh();
        },
      },
    ];
  }

  async _moveLinkDialog(entry, topic) {
    const home = this._placeOf.get(topic.id)?.nodeId || null;
    const taken = new Set([home, ...(this._linksOf.get(topic.id) || []).map((l) => l.nodeId || null)]);
    const entries = [
      ...(taken.has(null) ? [] : [{ icon: '📥', label: 'Unsortiert', depth: 0, value: null }]),
      ...this._nodeEntries((n) => !taken.has(n.id)),
    ];
    const target = await this._pickTarget(`↔️ Link „${topic.title}“ verschieben nach …`, entries);
    if (target === undefined) return;
    const res = await this.app.api.moveInNotebook('link', entry.linkId, target, null);
    if (failed(res)) { this.app.showToast('Fehler: ' + (res?.message || 'Verschieben fehlgeschlagen'), 'error'); return; }
    this._open.add('n:' + (target || ''));
    this._saveOpen();
    await this.refresh();
  }

  /** Den Ordner des Originals aufklappen und zur Zeile scrollen. */
  _goToOriginal(topic) {
    for (let id = this._placeOf.get(topic.id)?.nodeId; id; id = this._nodes.get(id)?.parentId) this._open.add('n:' + id);
    this._open.add('n:');
    this._saveOpen();
    this._render();
    const doc = this._singleDocOf(topic);
    const row = this._tree.querySelector(`.nb-row[data-key="${CSS.escape(doc ? 'm:' + doc.id : 't:' + topic.id)}"]`);
    row?.scrollIntoView({ block: 'center' });
    row?.classList.add('nb-flash');
    setTimeout(() => row?.classList.remove('nb-flash'), 1500);
  }

  async _moveTopicDialog(topic) {
    const entries = [
      { icon: '📥', label: 'Unsortiert', depth: 0, value: null },
      ...this._nodeEntries(() => true),
    ];
    const target = await this._pickTarget(`↔️ „${topic.title}“ verschieben nach …`, entries);
    if (target === undefined) return;
    const res = await this.app.api.moveInNotebook('topic', topic.id, target, null);
    if (failed(res)) { this.app.showToast('Fehler: ' + (res?.message || 'Verschieben fehlgeschlagen'), 'error'); return; }
    this._open.add('n:' + (target || ''));
    this._saveOpen();
    await this.refresh();
  }

  /** Menüeintrag „Quizze herauslösen“ – nur wenn Dokument und Quizze zusammen in einem eigenen Lernthema liegen. */
  _splitItem(topic) {
    const roots = (topic.modules || []).filter((m) => !m.parentId);
    if (!topic.isOwn || !roots.some(isDocLike) || roots.every(isDocLike)) return [];
    return [{
      label: '🧩 Quizze in eigenes Lernthema…',
      title: 'Die Quizze vom Arbeitsblatt trennen: Sie kommen als Quiz-Sammlung in ein neues Lernthema direkt dahinter',
      run: () => this._splitQuizzes(topic),
    }];
  }

  /** Quizze eines Lernthemas auswählen und in ein neues direkt dahinter verschieben. */
  async _splitQuizzes(topic) {
    const quizzes = (topic.modules || []).filter((m) => !m.parentId && !isDocLike(m)).sort((a, b) => a.orderIndex - b.orderIndex);
    // Eingebettete bleiben zunächst beim Dokument, außer es gibt nur solche.
    const free = quizzes.filter((q) => !this._usesOf(q).length);
    const checked = new Set((free.length ? free : quizzes).map((q) => q.id));
    const picked = await new Promise((resolve) => {
      const overlay = document.createElement('div');
      overlay.className = 'confirm-overlay';
      overlay.innerHTML = `
        <form class="import-modules-card nb-dialog">
          <h3>🧩 Quizze in eigenes Lernthema</h3>
          <p class="hint">Das neue Lernthema steht direkt hinter „${escapeHtml(topic.title)}“. Das Arbeitsblatt bleibt, wie es ist; dort eingebettete Quizze erscheinen weiter im Blatt.</p>
          <label class="nb-field">Name<input type="text" maxlength="120" required value="${escapeAttr(`Quiz: ${topic.title}`.slice(0, 120))}" /></label>
          <div class="nb-targets nb-pick">${quizzes.map((q) => `
            <label class="nb-pick-module"><input type="checkbox" value="${escapeAttr(q.id)}" ${checked.has(q.id) ? 'checked' : ''} />
              ${escapeHtml(q.title)}${this._usesOf(q).length ? ' <span class="hint">in einem Dokument eingebettet</span>' : ''}</label>`).join('')}</div>
          <div class="confirm-actions">
            <button type="submit" class="btn btn-primary">Verschieben</button>
            <button type="button" class="btn btn-secondary btn-cancel">Abbrechen</button>
          </div>
        </form>`;
      document.body.appendChild(overlay);
      const ids = () => [...overlay.querySelectorAll('.nb-pick input:checked')].map((c) => c.value);
      const done = (v) => { overlay.remove(); resolve(v); };
      overlay.querySelector('.nb-pick').addEventListener('change', () => { overlay.querySelector('[type=submit]').disabled = !ids().length; });
      overlay.querySelector('form').addEventListener('submit', (e) => {
        e.preventDefault();
        const name = overlay.querySelector('.nb-field input').value.trim();
        if (name && ids().length) done({ name, ids: ids() });
      });
      overlay.querySelector('.btn-cancel').addEventListener('click', () => done(null));
      overlay.addEventListener('keydown', (e) => { if (e.key === 'Escape') done(null); });
      overlay.querySelector('.nb-field input').select();
    });
    if (!picked) return;
    const fail = (res, text) => this.app.showToast('Fehler: ' + (res?.message || text), 'error');
    const created = await this.app.api.saveTopic({ title: picked.name, description: '' });
    if (failed(created) || !created.id) { fail(created, 'Anlegen fehlgeschlagen'); return; }
    // Erst die Sperre, dann die Quizze – sonst wären sie kurz für Schüler sichtbar.
    let res = topic.teacherOnly ? await this.app.api.saveTopic({ id: created.id, teacherOnly: true }, true) : null;
    if (!failed(res || {})) res = await this.app.api.transferModules(topic.id, created.id, picked.ids, 'move');
    if (failed(res)) {
      await this.app.api.deleteTopic(created.id);
      fail(res, 'Verschieben fehlgeschlagen');
      return;
    }
    if (!topic.selected !== !created.selected) await this.app.api.toggleTopicSelection(created.id, !!topic.selected);
    const nodeId = this._placeOf.get(topic.id)?.nodeId || null;
    const at = this._topicsIn(nodeId).findIndex((t) => this._slotOf(t) === 'p:' + topic.id);
    const moved = await this.app.api.moveInNotebook('topic', created.id, nodeId, at < 0 ? null : at + 1);
    if (failed(moved)) fail(moved, 'Einordnen fehlgeschlagen – das Lernthema steht unter „Unsortiert“');
    this._open.add('t:' + created.id);
    this._saveOpen();
    await this.refresh();
    this.app.showToast(`${picked.ids.length === 1 ? '1 Quiz' : `${picked.ids.length} Quizze`} in „${picked.name}“ verschoben.`, 'success');
  }

  /** Eigene Lernthemen als Ziel für ein Modul, gruppiert nach ihrem Platz. */
  /**
   * Ziel für ein Modul: ein eigenes Lernthema. Books, Bereiche und
   * Abschnitte sind nur Überschriften – mit „➕ neues Lernthema hier“ lässt
   * sich aber auch ein leerer Abschnitt wählen: Dort entsteht dann ein
   * Lernthema, und das Modul kommt hinein.
   */
  async _moduleTargetDialog(topic, mod, mode) {
    const target = await this._pickModuleTarget(
      `${mode === 'move' ? '↔️ Verschieben' : '📄 Kopieren'}: „${mod.title}“ nach …`,
      mode === 'move' ? topic.id : null, topic.id, mod.title,
    );
    if (target) await this._transferModule(topic, mod, target, mode);
  }

  /**
   * Eigenes Lernthema als Ziel wählen – oder in einem Abschnitt ein neues
   * anlegen. `blocked`: nicht wählbar (Verschieben in sich selbst), `here`:
   * als „(hier)“ markiert. Liefert die Themen-ID oder null.
   */
  async _pickModuleTarget(title, blocked, here, newTitle) {
    const entries = [];
    const addTopics = (nodeId, depth) => {
      for (const t of this._topicsIn(nodeId)) {
        if (!t.isOwn) continue;
        entries.push({ icon: '📘', label: t.title, depth, value: t.id, disabled: t.id === blocked, note: t.id === here ? '(hier)' : '' });
      }
    };
    const newHere = (nodeId) => ({ label: '➕ neues Lernthema hier', value: { newIn: nodeId } });
    entries.push({ icon: '📥', label: 'Unsortiert', depth: 0, value: undefined, disabled: true, heading: true, extra: newHere(null) });
    addTopics(null, 1);
    const walk = (parentId, depth) => {
      for (const n of this._nodesIn(parentId)) {
        entries.push({ icon: KIND[n.kind].icon, label: n.title, depth, value: undefined, disabled: true, heading: true, extra: newHere(n.id) });
        walk(n.id, depth + 1);
        addTopics(n.id, depth + 1);
      }
    };
    walk(null, 0);
    const target = await this._pickTarget(title, entries,
      'Ein Modul gehört in ein Lernthema (📘). Für einen leeren Abschnitt: „➕ neues Lernthema hier“.');
    if (!target) return null;
    if (typeof target === 'object' && 'newIn' in target) {
      const name = await this._ask('➕ Neues Lernthema für das Modul', 'Titel', newTitle);
      if (!name) return null;
      const created = await this.app.api.saveTopic({ title: name, description: '' });
      if (failed(created) || !created.id) { this.app.showToast('Fehler: ' + (created?.message || 'Anlegen fehlgeschlagen'), 'error'); return null; }
      await this.app.api.moveInNotebook('topic', created.id, target.newIn, null);
      if (target.newIn) this._open.add('n:' + target.newIn);
      return created.id;
    }
    return target;
  }

  // ---------- Mehrfachauswahl ----------

  _setSelMode(on) {
    this._selMode = on;
    this._btnSelect?.classList.toggle('active', on);
    this._btnSelect?.setAttribute('aria-pressed', String(on));
    if (!on) this._sel.clear();
    this._render();
  }

  /**
   * Zeile auswählbar machen. Strg/⌘+Klick schaltet um, Umschalt+Klick wählt
   * bis zur zuletzt geklickten Zeile; im Auswahlmodus genügt ein Klick.
   * Knöpfe in der Zeile (⋯, ●, ✏️, ▸) behalten ihre Aufgabe.
   */
  _selectable(row, item) {
    const key = SEL_PREFIX[item.type] + item.id;
    row.dataset.selKey = key;
    row.classList.toggle('nb-selected', this._sel.has(key));
    if (this._selMode) {
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.className = 'nb-select';
      box.checked = this._sel.has(key);
      box.title = 'Auswählen';
      box.tabIndex = -1;
      row.prepend(box);
    }
    row.addEventListener('click', (e) => {
      if (!(e.ctrlKey || e.metaKey || e.shiftKey || this._selMode)) return;
      if (e.target.closest('.nb-menu-btn, .nb-status, .nb-edit, .nb-twisty, .nb-dive')) return;
      // Auf der Checkbox selbst nicht verhindern: Sonst setzt der Browser den
      // Haken nach dem Klick zurück, und er stünde an der falschen Zeile.
      if (!e.target.classList.contains('nb-select')) e.preventDefault();
      e.stopPropagation();
      if (e.shiftKey && this._selAnchor) this._selectRange(this._selAnchor, key, item.type);
      else this._toggleSel(key, item);
      this._selAnchor = key;
    }, true);
  }

  _toggleSel(key, item) {
    const first = this._sel.values().next().value;
    if (first && first.type !== item.type) this._sel.clear();
    if (this._sel.has(key)) this._sel.delete(key); else this._sel.set(key, item);
    this._syncSel();
  }

  /** Alle sichtbaren Zeilen derselben Sorte zwischen zwei Schlüsseln. */
  _selectRange(fromKey, toKey, type) {
    const prefix = SEL_PREFIX[type];
    const rows = [...this._tree.querySelectorAll(`[data-sel-key^="${prefix}"]`)];
    const a = rows.findIndex((r) => r.dataset.selKey === fromKey);
    const b = rows.findIndex((r) => r.dataset.selKey === toKey);
    if (a < 0 || b < 0) return;
    const first = this._sel.values().next().value;
    if (first && first.type !== type) this._sel.clear();
    for (const r of rows.slice(Math.min(a, b), Math.max(a, b) + 1)) {
      const k = r.dataset.selKey;
      const id = k.slice(2);
      this._sel.set(k, type === 'module' ? { type, id, topicId: this._moduleTopic(id) }
        : type === 'node' ? { type, id, kind: this._nodes.get(id)?.kind }
          : { type, id, own: this._topics.get(id)?.isOwn });
    }
    this._syncSel();
  }

  _moduleTopic(moduleId) {
    for (const t of this._topics.values()) if ((t.modules || []).some((m) => m.id === moduleId)) return t.id;
    return null;
  }

  _clearSel() {
    this._sel.clear();
    this._selAnchor = null;
    this._syncSel();
  }

  /** Gewählte Einträge in Baumreihenfolge (sichtbare zuerst). */
  _selItems() {
    const order = [...this._tree.querySelectorAll('[data-sel-key]')].map((r) => r.dataset.selKey);
    return [...this._sel.entries()]
      .sort(([a], [b]) => (order.indexOf(a) + 1 || 1e9) - (order.indexOf(b) + 1 || 1e9))
      .map(([, v]) => v);
  }

  /** Zeilen markieren und die Leiste der Auswahl zeigen – ohne den Baum neu aufzubauen. */
  _syncSel() {
    this._tree.querySelectorAll('[data-sel-key]').forEach((r) => {
      const on = this._sel.has(r.dataset.selKey);
      r.classList.toggle('nb-selected', on);
      const box = r.querySelector(':scope > .nb-select');
      if (box) box.checked = on;
    });
    const bar = this._selBar;
    if (!bar) return;
    const items = this._selItems();
    bar.classList.toggle('hidden', !items.length);
    if (!items.length) { bar.innerHTML = ''; return; }
    const modules = items[0].type === 'module';
    const nodes = items[0].type === 'node';
    const n = items.length;
    const label = modules ? `${n} Modul${n === 1 ? '' : 'e'}` : nodes ? `${n} Bereich${n === 1 ? '' : 'e'}/Abschnitt${n === 1 ? '' : 'e'}` : `${n} Lernthem${n === 1 ? 'a' : 'en'}`;
    const attachments = modules && this._docsEnabled() ? items.filter((i) => this._moduleOf(i)?.type === 'attachment').length : 0;
    const actions = nodes ? [['move', '↔️ Verschieben nach…']] : modules
      ? [['move', '↔️ Verschieben nach…'], ['copy', '📄 Kopieren nach…'], ...(attachments ? [['convert', `📄 In Dokument umwandeln (${attachments})`]] : []),
        ['on', '● Aktivieren'], ['off', '○ Deaktivieren'], ['delete', '🗑 Löschen']]
      : [['move', '↔️ Verschieben nach…'], ['on', '● Freigeben'], ['off', '○ Sperren']];
    bar.innerHTML = `<strong>☑ ${label} ausgewählt</strong>
      ${actions.map(([act, text]) => `<button type="button" class="btn btn-${act === 'delete' ? 'danger' : 'secondary'} btn-sm" data-act="${act}">${text}</button>`).join('')}
      <button type="button" class="btn btn-secondary btn-sm" data-act="clear" title="Auswahl aufheben (Esc)">✕</button>
      <span class="hint">Ziehen einer gewählten Zeile nimmt alle mit.</span>`;
    bar.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => this._selAction(b.dataset.act)));
  }

  async _selAction(act) {
    const items = this._selItems();
    if (act === 'clear' || !items.length) { this._clearSel(); return; }
    if (items[0].type === 'node' && act === 'move') { await this._moveNodes(items); return; }
    const modules = items[0].type === 'module';
    const n = items.length;
    try {
      if (modules && (act === 'move' || act === 'copy')) {
        const sources = [...new Set(items.map((i) => i.topicId))];
        const target = await this._pickModuleTarget(
          `${act === 'move' ? '↔️ Verschieben' : '📄 Kopieren'}: ${n} Modul${n === 1 ? '' : 'e'} nach …`,
          act === 'move' && sources.length === 1 ? sources[0] : null, sources.length === 1 ? sources[0] : null,
          this._topics.get(sources[0])?.title || 'Neues Lernthema',
        );
        if (!target) return;
        if (act === 'move') await this._moveModules(items, target);
        else await this._copyModules(items, target);
      } else if (!modules && act === 'move') {
        const target = await this._pickTarget(`↔️ ${n} Lernthem${n === 1 ? 'a' : 'en'} verschieben nach …`,
          [{ icon: '📥', label: 'Unsortiert', depth: 0, value: null }, ...this._nodeEntries(() => true)]);
        if (target === undefined) return;
        await this._moveTopics(items, target, null);
      } else if (act === 'on' || act === 'off') {
        for (const i of items) {
          if (modules) await this.app.api.toggleModuleSelection(i.topicId, i.id, act === 'on');
          else if (i.own) await this.app.api.toggleTopicSelection(i.id, act === 'on');
        }
        const skipped = modules ? 0 : items.filter((i) => !i.own).length;
        this.app.showToast(`${n - skipped} ${modules ? (act === 'on' ? 'aktiviert' : 'deaktiviert') : (act === 'on' ? 'freigegeben' : 'gesperrt')}.${skipped ? ` ${skipped} erworbene übersprungen.` : ''}`, 'success');
        await this.refresh();
        this._syncSel();
        return;
      } else if (modules && act === 'convert') {
        await this._convertAttachments(items);
        return;
      } else if (modules && act === 'delete') {
        const used = items.filter((i) => this._usesOf({ id: i.id }).length);
        const usedNote = used.length ? `\n\n${used.length === 1 ? '1 davon ist' : `${used.length} davon sind`} als Quiz in Dokumenten eingebettet – dort fehlen sie dann.` : '';
        if (!(await this.app.appConfirm(`${n} Modul${n === 1 ? '' : 'e'} löschen? Das lässt sich nicht rückgängig machen.${usedNote}`))) return;
        for (const i of items) {
          const res = await this.app.api.deleteModule(i.topicId, i.id);
          if (failed(res)) { this.app.showToast('Fehler: ' + (res?.message || 'Löschen fehlgeschlagen'), 'error'); break; }
        }
      } else return;
    } catch (err) {
      this.app.showToast('Fehler: ' + err.message, 'error');
    }
    this._clearSel();
    await this.refresh();
  }

  /** Modul zu einem Eintrag der Auswahl ({ id, topicId }). */
  _moduleOf(item) {
    return (this._topics.get(item.topicId)?.modules || []).find((m) => m.id === item.id) || null;
  }

  /**
   * Anhänge in Dokumente umwandeln (attachment-convert.js): je PDF ein
   * Dokument an der Stelle des Anhangs. Läuft der Reihe nach, mit Fortschritt
   * in einer Meldung; Fehler einzelner PDFs halten den Rest nicht auf.
   */
  async _convertAttachments(items) {
    const list = items.filter((i) => this._moduleOf(i)?.type === 'attachment');
    if (!list.length) return;
    let opts;
    try {
      opts = await askConvertOptions({ count: list.length });
    } catch (err) {
      this.app.showToast(err.message, 'error');
      return;
    }
    if (!opts) return;
    // Fortschritt und Ergebnis je Anhang in einem Fenster – eine kurze Meldung ginge unter.
    const overlay = document.createElement('div');
    overlay.className = 'confirm-overlay';
    overlay.innerHTML = `<div class="import-modules-card import-report">
        <h3>📄 In Dokumente umwandeln</h3>
        <ul class="import-report-list cv-list">${list.map((i) => `<li data-id="${escapeAttr(i.id)}">⏳ ${escapeHtml(this._moduleOf(i)?.title || i.id)}</li>`).join('')}</ul>
        <p class="hint cv-summary">Läuft – je PDF einige Sekunden.</p>
        <div class="confirm-actions"><button type="button" class="btn btn-secondary cv-report" hidden>📋 Bericht mit Ampel</button><button type="button" class="btn btn-primary cv-ok" disabled>OK</button></div>
      </div>`;
    document.body.appendChild(overlay);
    const line = (id, html) => { const li = overlay.querySelector(`li[data-id="${CSS.escape(id)}"]`); if (li) li.innerHTML = html; };
    let created = 0;
    let problems = 0;
    const docs = [];
    for (const i of list) {
      const title = escapeHtml(this._moduleOf(i)?.title || i.id);
      line(i.id, `🔄 ${title} – wird umgewandelt …`);
      try {
        const r = await convertAttachment(this.app.api, i.topicId, i.id, opts);
        const made = r.created.length + (r.ownTopics?.length || 0);
        created += made;
        docs.push(...r.docs);
        if (r.failed.length) { problems++; console.error('Umwandeln', i, r.failed); }
        // Ampel je entstandenem Dokument (lm-editor/src/import/quality.js)
        const lights = r.docs.map((d) => { const q = rateLine(d.spec, d.warnings); return `<span title="${escapeAttr(q.text + (q.reasons.length ? ': ' + q.reasons.join(' ') : ''))}">${q.icon}</span>`; }).join('');
        line(i.id, `${r.failed.length ? (made ? '⚠️' : '❌') : '✅'} ${title} – `
          + `${made} Dokument${made === 1 ? '' : 'e'} ${lights}`
          + (r.ownTopics?.length ? ` (ein Lernthema je Dokument)` : '')
          + (r.warnings.length ? `, ${r.warnings.length} Hinweis${r.warnings.length === 1 ? '' : 'e'}` : '')
          + (r.failed.length ? `<br><small>${r.failed.map(escapeHtml).join('<br>')}</small>` : ''));
      } catch (err) {
        problems++;
        console.error('Umwandeln', i, err);
        line(i.id, `❌ ${title}<br><small>${escapeHtml(err.message)}</small>`);
      }
      this._open.add('t:' + i.topicId);
    }
    overlay.querySelector('.cv-summary').textContent = `${created} Dokument${created === 1 ? '' : 'e'} erstellt`
      + (problems ? ` · ${problems} Anhang/Anhänge mit Fehlern – siehe oben.` : ' – bitte kurz durchsehen.');
    const ok = overlay.querySelector('.cv-ok');
    ok.disabled = false;
    ok.addEventListener('click', () => overlay.remove());
    const rep = overlay.querySelector('.cv-report');
    if (docs.length) {
      rep.hidden = false;
      rep.addEventListener('click', () => { overlay.remove(); showImportQuality(this.app, docs, { heading: '📋 Umgewandelte Dokumente', onDone: () => this.refresh() }); });
    }
    this._saveOpen();
    this._clearSel();
    await this.refresh();
  }

  /**
   * Module (aus einem oder mehreren Lernthemen) in ein Lernthema verschieben,
   * in ihrer Reihenfolge – mit `beforeId` vor dieses Modul, sonst ans Ende.
   */
  async _moveModules(items, targetTopicId, beforeId = null) {
    const groups = new Map();
    for (const i of items) groups.set(i.topicId, [...(groups.get(i.topicId) || []), i.id]);
    for (const [src, ids] of groups) {
      if (src === targetTopicId) continue;
      const res = await this.app.api.transferModules(src, targetTopicId, ids, 'move');
      if (failed(res)) { this.app.showToast('Fehler: ' + (res?.message || 'Verschieben fehlgeschlagen'), 'error'); break; }
    }
    if (beforeId || groups.has(targetTopicId)) {
      await this.refresh();
      const all = (this._topics.get(targetTopicId)?.modules || []).filter((m) => !m.parentId)
        .sort((a, b) => a.orderIndex - b.orderIndex).map((m) => m.id);
      const moving = items.map((i) => i.id).filter((id) => all.includes(id));
      const rest = all.filter((id) => !moving.includes(id));
      const at = beforeId ? rest.indexOf(beforeId) : -1;
      rest.splice(at < 0 ? rest.length : at, 0, ...moving);
      await this.app.api.reorderModules(targetTopicId, rest);
    }
    this._open.add('t:' + targetTopicId);
    this._saveOpen();
    this._clearSel();
    await this.refresh();
  }

  async _copyModules(items, targetTopicId) {
    const groups = new Map();
    for (const i of items) groups.set(i.topicId, [...(groups.get(i.topicId) || []), i.id]);
    for (const [src, ids] of groups) {
      const res = await this.app.api.transferModules(src, targetTopicId, ids, 'copy');
      if (failed(res)) { this.app.showToast('Fehler: ' + (res?.message || 'Kopieren fehlgeschlagen'), 'error'); break; }
    }
    this._open.add('t:' + targetTopicId);
    this._saveOpen();
  }

  /**
   * Lernthemen in einen Knoten (null = Unsortiert) verschieben. Mit `index`
   * an diese Stelle, in ihrer Reihenfolge: erst alle ans Ende, dann eines
   * nach dem anderen an seinen Platz – so stören die noch nicht platzierten
   * die Zählung nicht.
   */
  async _moveTopics(items, parentId, index) {
    for (const i of items) {
      const res = await this.app.api.moveInNotebook('topic', i.id, parentId, null);
      if (failed(res)) { this.app.showToast('Fehler: ' + (res?.message || 'Verschieben fehlgeschlagen'), 'error'); await this.refresh(); return; }
    }
    if (index !== null && index !== undefined) {
      for (const [k, i] of items.entries()) await this.app.api.moveInNotebook('topic', i.id, parentId, index + k);
    }
    this._open.add('n:' + (parentId || ''));
    this._saveOpen();
    this._clearSel();
    await this.refresh();
  }

  // ---------- Ziehen und Ablegen ----------

  _bindDrag(row, drag) {
    row.addEventListener('dragstart', (e) => {
      // Gewählte Zeile: alle gewählten ziehen mit.
      const key = row.dataset.selKey;
      // Bereiche/Abschnitte ziehen einzeln – mehrere verschiebt die Leiste der Auswahl.
      this._drag = key && this._sel.has(key) && this._sel.size > 1 && drag.type !== 'node' ? { ...drag, multi: this._selItems() } : drag;
      e.dataTransfer.effectAllowed = 'move';
      try { e.dataTransfer.setData('text/plain', drag.id); } catch (_) {}
      row.classList.add('nb-dragging');
    });
    row.addEventListener('dragend', () => {
      this._drag = null;
      row.classList.remove('nb-dragging');
      this._hideDrop();
    });
  }

  /**
   * Was passiert, wenn `drag` auf `target` fällt: { mode: 'into'|'before', … }
   * oder null, wenn es dort nicht hingehört.
   */
  _dropPlan(drag, target, zone = 'middle') {
    if (!drag) return null;
    if (drag.multi) {
      // Nicht auf einen der gezogenen Einträge.
      if (drag.multi.some((i) => i.id === target.id)) return null;
      if (drag.type === 'module' && target.type === 'topic' && target.own) {
        return drag.multi.every((i) => i.topicId === target.id) ? null : { mode: 'into', topicId: target.id };
      }
    }
    if (drag.type === 'node') {
      if (target.type !== 'node' || !target.kind || target.id === drag.id || this._isInside(target.id, drag.id)) return null;
      const node = this._nodes.get(target.id);
      const parentKind = node.parentId ? this._nodes.get(node.parentId)?.kind : null;
      const at = this._nodesIn(node.parentId).filter((n) => n.id !== drag.id).findIndex((n) => n.id === node.id);
      const sibling = canHoldNode(parentKind ?? null, drag.kind);
      const before = sibling ? { mode: 'before', edge: 'top', parentId: node.parentId, index: at } : null;
      // „Danach“ nur bei zugeklapptem Ordner – aufgeklappt stünde die Linie über seinem Inhalt.
      const after = sibling && !this._isOpen('n:' + node.id) ? { mode: 'before', edge: 'bottom', parentId: node.parentId, index: at + 1 } : null;
      const into = canHoldNode(target.kind, drag.kind) ? { mode: 'into', parentId: target.id } : null;
      // Oberes Drittel: davor, unteres Drittel: danach, Mitte: hinein – so lassen sich
      // gleichrangige Bereiche umsortieren und trotzdem ineinanderlegen.
      if (zone === 'top') return before || into;
      if (zone === 'bottom') return after || into || before;
      return into || before;
    }
    if (drag.type === 'topic' || drag.type === 'link') {
      if (target.type === 'node') return { mode: 'into', parentId: target.id };
      if (target.type === 'topic' || target.type === 'link') {
        // Lernthemen und 🔗 Links teilen sich die Reihenfolge; Original und Link haben dieselbe ID → Schlüssel.
        const dragSlot = (drag.type === 'link' ? 'l:' : 'p:') + drag.id;
        const targetSlot = (target.type === 'link' ? 'l:' : 'p:') + target.id;
        if (dragSlot === targetSlot) return null;
        const nodeId = target.type === 'link' ? target.nodeId || null : this._placeOf.get(target.id)?.nodeId || null;
        const siblings = this._topicsIn(nodeId).filter((t) => this._slotOf(t) !== dragSlot);
        // Obere Hälfte: davor, untere Hälfte: danach – wie die Linie es zeigt.
        const after = zone === 'bottom';
        return { mode: 'before', edge: after ? 'bottom' : 'top', parentId: nodeId, index: siblings.findIndex((t) => this._slotOf(t) === targetSlot) + (after ? 1 : 0) };
      }
      return null;
    }
    if (drag.type === 'module') {
      if (target.type === 'topic' && target.own && target.id !== drag.topicId) return { mode: 'into', topicId: target.id };
      if (target.type === 'module' && target.id !== drag.id) return { mode: 'before', topicId: target.topicId, beforeId: target.id };
      return null;
    }
    return null;
  }

  /**
   * Zeile als Ablageziel. Die Handler sitzen am Baum bzw. der Pfadzeile (_bindDropEvents): So zählt auch
   * die Lücke zwischen zwei Zeilen (nächste Zeile), und nichts flackert beim
   * Überfahren von Knöpfen in der Zeile.
   */
  _bindDrop(row, target, { into = false } = {}) {
    row._nbDrop = { target, into };
    row.classList.add('nb-droppable');
  }

  /** Zone der Zeile unter dem Zeiger: oben (Drittel/Hälfte), Mitte, unten. */
  _dropZone(row, info, e) {
    if (info.into) return 'middle';
    const r = row.getBoundingClientRect();
    const y = (e.clientY - r.top) / (r.height || 1);
    if (info.target.type === 'node') return y < 0.3 ? 'top' : y > 0.7 ? 'bottom' : 'middle';
    return y < 0.5 ? 'top' : 'bottom';
  }

  /** Ablageziel zum Ereignis: Zeile unter dem Zeiger, sonst die nächste Zeile im Baum. */
  _dropRowAt(e, box) {
    const hit = e.target.closest?.('.nb-droppable');
    if (hit && hit._nbDrop) return hit;
    if (box !== this._tree) return null;
    let best = null;
    let dist = Infinity;
    for (const row of this._tree.querySelectorAll('.nb-droppable')) {
      const r = row.getBoundingClientRect();
      if (!r.height) continue;
      const d = e.clientY < r.top ? r.top - e.clientY : e.clientY > r.bottom ? e.clientY - r.bottom : 0;
      if (d < dist) { dist = d; best = row; }
    }
    return dist <= 24 ? best : null;
  }

  /** Linie bzw. Rahmen mit Beschriftung: wohin das Gezogene beim Loslassen kommt. */
  _showDrop(row, plan) {
    if (this._dropRow && this._dropRow !== row) this._dropRow.classList.remove('nb-drop-into');
    this._dropRow = row;
    row.classList.toggle('nb-drop-into', plan.mode === 'into');
    if (!this._dropLine) {
      this._dropLine = document.createElement('div');
      this._dropLine.className = 'nb-drop-line';
      this._dropLine.innerHTML = '<span class="nb-drop-label"></span>';
      document.body.appendChild(this._dropLine);
    }
    const line = this._dropLine;
    const r = row.getBoundingClientRect();
    const name = (row.querySelector('.nb-title')?.textContent || row.textContent || '').trim();
    const short = name.length > 40 ? `${name.slice(0, 39)}…` : name;
    const title = row.querySelector('.nb-title')?.getBoundingClientRect();
    const left = plan.mode === 'into' ? r.left : Math.max(r.left, (title?.left ?? r.left) - 28);
    line.classList.toggle('nb-drop-line-into', plan.mode === 'into');
    line.style.left = `${left}px`;
    line.style.width = `${Math.max(40, r.right - left)}px`;
    line.style.top = `${plan.mode === 'into' ? r.top : plan.edge === 'bottom' ? r.bottom : r.top}px`;
    line.style.height = plan.mode === 'into' ? `${r.height}px` : '';
    line.firstChild.textContent = plan.mode === 'into' ? `⤵ hinein in „${short}“` : plan.edge === 'bottom' ? `↓ nach „${short}“` : `↑ vor „${short}“`;
    line.hidden = false;
  }

  _hideDrop() {
    this._dropRow?.classList.remove('nb-drop-into');
    this._dropRow = null;
    if (this._dropLine) this._dropLine.hidden = true;
  }

  /** dragover/dragleave/drop an `box` (Baum oder ein Ziel außerhalb, z. B. die Pfadzeile). */
  _bindDropEvents(box) {
    box.addEventListener('dragover', (e) => {
      if (!this._drag) return;
      const row = this._dropRowAt(e, box);
      const info = row?._nbDrop;
      const plan = info && this._dropPlan(this._drag, info.target, this._dropZone(row, info, e));
      // Hier ginge es nicht hin: keine Anzeige – sonst versprach sie eine Stelle, die das Loslassen nicht trifft.
      if (!plan) { this._hideDrop(); return; }
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      this._showDrop(row, plan);
    });
    box.addEventListener('dragleave', (e) => { if (!box.contains(e.relatedTarget)) this._hideDrop(); });
    box.addEventListener('drop', async (e) => {
      const row = this._dropRowAt(e, box);
      const info = row?._nbDrop;
      this._hideDrop();
      if (!info || !this._drag) return;
      e.preventDefault();
      await this._dropOn(info.target, this._dropZone(row, info, e));
    });
  }

  async _dropOn(target, zone) {
    const drag = this._drag;
    const plan = this._dropPlan(drag, target, zone);
    this._drag = null;
    if (!plan) return;
    try {
      if (drag.multi) {
        if (drag.type === 'module') await this._moveModules(drag.multi, plan.topicId, plan.beforeId || null);
        else if (plan.mode === 'into') await this._moveTopics(drag.multi, plan.parentId, null);
        else {
          const moving = new Set(drag.multi.map((i) => i.id));
          const found = this._topicsIn(plan.parentId).filter((t) => !moving.has(t.id)).findIndex((t) => t.id === target.id);
          const index = found < 0 ? -1 : found + (plan.edge === 'bottom' ? 1 : 0);
          await this._moveTopics(drag.multi, plan.parentId, index < 0 ? null : index);
        }
        return;
      }
      if (drag.type === 'module') {
        const topic = this._topics.get(drag.topicId);
        const mod = (topic.modules || []).find((m) => m.id === drag.id);
        if (plan.topicId === drag.topicId) {
          const ids = (topic.modules || []).filter((m) => !m.parentId).sort((a, b) => a.orderIndex - b.orderIndex).map((m) => m.id).filter((id) => id !== drag.id);
          ids.splice(Math.max(0, ids.indexOf(plan.beforeId)), 0, drag.id);
          await this.app.api.reorderModules(drag.topicId, ids);
          await this.refresh();
        } else {
          await this._transferModule(topic, mod, plan.topicId, 'move', plan.beforeId || null);
        }
        return;
      }
      const res = await this.app.api.moveInNotebook(drag.type, drag.id, plan.parentId, plan.mode === 'before' ? plan.index : null);
      if (failed(res)) { this.app.showToast('Fehler: ' + (res?.message || 'Verschieben fehlgeschlagen'), 'error'); return; }
      if (plan.mode === 'into') { this._open.add('n:' + (plan.parentId || '')); this._saveOpen(); }
      await this.refresh();
    } catch (err) {
      this.app.showToast('Fehler: ' + err.message, 'error');
    }
  }
}
