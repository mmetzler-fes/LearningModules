import { workBadges, bindWorkCompare } from './work-compare.js';
import { escapeHtml, escapeAttr, copyClassbookOneNote, copyQrSvgAsPng, copyShareSheetAsPng, scrollIntoOwnView } from '../utils.js';
import { openTagDialog } from './tags.js';
import { nestEmbedded, contentCounts, contentText } from '../../lm-editor/src/doc/doc-quiz.js';
import { richText } from '../../lm-editor/src/doc/docspec.js';
import { isDocLike, topicIcon } from '../quiz-usage.js';
import { NotebookPreview } from './notebook-preview.js';

// ==================== KLASSENNOTIZBUCH (LEHRKRAFT) ====================
//
// Je Klasse die Bereiche des Klassennotizbuchs (docs/klassennotizbuch.md):
// Inhaltsübersicht (die Klassenlinks als Zuweisungen, mit 🔒 für die Lehrkraft),
// Klassenarbeiten, Schülerdaten, Ergebnisübersicht, Quiz-Arena, Live und der
// Klassenbuch-Link. Früher hieß die Ansicht „Klassenergebnisse“ – deren
// Reiter leben in Schülerdaten und Ergebnisübersicht weiter.

const failed = (res) => !res || res.statusCode >= 400;
const MODE_LABELS = {
  app: '🧩 von der App gemeldet',
  quiz: '🧠 Quiz', exam: '📝 Klassenarbeit', learn: '💡 Lernen', companion: '🦉 Lernbegleitung', contest: '🏆 Quiz-Arena',
};

function loadPref(key) {
  try { return localStorage.getItem(key); } catch (_) { return null; }
}
function savePref(key, value) {
  try { if (value) localStorage.setItem(key, value); else localStorage.removeItem(key); } catch (_) { /* egal */ }
}

/** Mittelwert der Erfolgsquote; Durchläufe ohne bewertbare Aufgaben zählen nicht mit. */
function avg(list) {
  const graded = list.filter((r) => r.totalQuestions);
  if (graded.length === 0) return null;
  return Math.round(graded.reduce((sum, r) => sum + (r.percentage || 0), 0) / graded.length);
}
const best = (list) => {
  const graded = list.filter((r) => r.totalQuestions);
  return graded.length ? Math.max(...graded.map((r) => r.percentage || 0)) : null;
};
/** Aufgabentitel ohne Auszeichnung (fett, Formeln …) für Tabellenkopf und Tooltip. */
function plainTitle(text) {
  const tpl = document.createElement('template');
  tpl.innerHTML = richText(text).replace(/<br\s*\/?>/g, ' ');
  tpl.content.querySelectorAll('annotation').forEach((x) => x.remove());
  return tpl.content.textContent.replace(/\s+/g, ' ').trim();
}

const pct = (v) => (v === null ? '–' : `${v} %`);
const pctClass = (v) => (v === null ? '' : v >= 70 ? 'good' : v >= 40 ? 'medium' : 'poor');
const date = (iso) => (iso ? new Date(iso).toLocaleDateString('de-DE') : '–');
const runs = (n) => (n === 1 ? '1 Durchlauf' : `${n} Durchläufe`);
const fmtP = (n) => String(Math.round(Number(n) * 100) / 100).replace('.', ',');

/**
 * Ergebnis der Antworten zu einem Quiz in einem Durchlauf: Punkte (Klassenarbeit, `pts`) bzw. Anteil richtig.
 * `ratio` null: nur angesehen bzw. ohne Wertung.
 */
function unitScore(answers) {
  const graded = answers.filter((d) => !d.informational && !d.ungraded && !d.appReported);
  if (!graded.length) return { ratio: null };
  if (graded.some((d) => d.pts)) {
    const earned = graded.reduce((a, d) => a + (Number(d.pts?.earned) || 0), 0);
    const max = graded.reduce((a, d) => a + (Number(d.pts?.max) || 0), 0);
    return { pts: true, earned, max, ratio: max ? earned / max : null };
  }
  const score = graded.reduce((a, d) => a + (typeof d.points === 'number' ? d.points : d.isCorrect ? 1 : 0), 0);
  return { ratio: score / graded.length };
}

/** Kalenderwoche als Schlüssel – für „aktive Wochen“ im Jahresüberblick. */
function weekKey(iso) {
  const d = new Date(iso);
  const day = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - day + 3);
  const firstThursday = new Date(d.getFullYear(), 0, 4);
  const week = 1 + Math.round(((d - firstThursday) / 86400000 - 3 + ((firstThursday.getDay() + 6) % 7)) / 7);
  return `${d.getFullYear()}-${week}`;
}

const TABS = ['content', 'exams', 'students', 'overview', 'contest', 'live', 'settings'];
// Reiter der früheren Klassenergebnisse → Bereich und Unterreiter.
const OLD_TABS = { tests: ['overview', 'links'], year: ['overview', 'year'], works: ['students', 'works'] };
const TYPE_ICON = { document: '📄', attachment: '📎' };
const NODE_ICON = { book: '📓', area: '📂', section: '📑' };

/**
 * Klassennotizbuch: Bereiche je Klasse. Schülerdaten und Ergebnisübersicht
 * enthalten die Reiter der früheren Klassenergebnisse (je Schüler alle
 * Durchläufe, je Test die ganze Klasse, Jahresüberblick, Bearbeitungen).
 */
export class ClassResultsView {
  constructor(app) {
    this.app = app;
    this._yearSel  = document.getElementById('crYear');
    this._classSel = document.getElementById('crClass');
    this._content  = document.getElementById('crContent');
    this._out      = this._content;
    this._tabs     = document.querySelectorAll('[data-cr-tab]');
    const saved = loadPref('lm_cr_tab');
    this._tab = TABS.includes(saved) ? saved : OLD_TABS[saved]?.[0] || 'content';

    // Wie im Lernnotizbuch: 📄 Dokumente | 🧩 Quizze | Alles in der Inhaltsübersicht.
    this._cbView = ['docs', 'quizzes', 'all'].includes(loadPref('lm_cb_view')) ? loadPref('lm_cb_view') : 'all';
    this._overviewSub = ['links', 'students', 'year'].includes(loadPref('lm_cr_overview_sub')) ? loadPref('lm_cr_overview_sub') : saved === 'year' ? 'year' : 'links';
    this._range = ['year', '28', '7'].includes(loadPref('lm_cr_range')) ? loadPref('lm_cr_range') : 'year';
    this._cb = null;
    this._worksBy = loadPref('lm_cr_works_by') === 'link' ? 'link' : 'student';
    this._liveTimer = null;
    this._liveLink = null;
    this._year = null;
    this._classId = loadPref('lm_cr_class');
    this._data = null;
    this._openGroups = new Set();

    this._yearSel?.addEventListener('change', async () => {
      this._year = this._yearSel.value;
      await this._loadClasses();
      this._load();
    });
    this._classSel?.addEventListener('change', () => {
      this._classId = this._classSel.value || null;
      savePref('lm_cr_class', this._classId);
      this._preview._empty();
      this._load();
    });
    // Vorschau rechts neben der Inhaltsübersicht – wie im Lernnotizbuch; der Baum bleibt stehen.
    this._split = document.getElementById('cbSplit');
    this._previewLink = null;
    this._preview = new NotebookPreview(this, {
      layoutKey: 'lm_cb_layout', split: 'cbSplit', pane: 'cbPreviewPane', actions: 'cbPreviewActions', label: 'cbPreviewLabel',
      body: 'cbPreviewBody', treeFold: null, previewFold: 'btnCbPreviewFold', splitter: 'cbSplitter', treeName: 'Inhalt',
      from: 'teacher-class-results',
      emptyText: 'Links ein Modul anklicken – hier erscheint es so, wie die Schüler es sehen. Der Baum bleibt dabei stehen.',
    });
    this._tabs.forEach((btn) => btn.addEventListener('click', () => {
      this._tab = btn.dataset.crTab;
      savePref('lm_cr_tab', this._tab);
      this._render();
    }));
  }

  async refresh() {
    this._preview?.refresh(); // nach dem Bearbeiten: Module neu laden
    const info = await this.app.api.getSchoolYear();
    const years = Array.isArray(info?.years) ? info.years : [];
    if (!this._year || !years.includes(this._year)) this._year = info?.current || years[0] || null;
    this._yearSel.innerHTML = years
      .map((y) => `<option value="${escapeAttr(y)}" ${y === this._year ? 'selected' : ''}>${escapeHtml(y)}${y === info.current ? ' (aktuell)' : ''}</option>`)
      .join('');
    await this._loadClasses();
    await this._load();
  }

  async _loadClasses() {
    const classes = this._year ? await this.app.api.getClasses(this._year) : [];
    this._classes = Array.isArray(classes) ? classes : [];
    if (!this._classes.some((c) => c.id === this._classId)) this._classId = this._classes[0]?.id || null;
    this._classSel.innerHTML = this._classes.length
      ? this._classes.map((c) => `<option value="${escapeAttr(c.id)}" ${c.id === this._classId ? 'selected' : ''}>${escapeHtml(c.name)}</option>`).join('')
      : '<option value="">– keine Klassen –</option>';
  }

  async _load() {
    this._data = null;
    this._cb = null;
    this._ov = null;
    if (this._classId) {
      const res = await this.app.api.getClassResults(this._classId);
      if (failed(res)) this.app.showToast('Fehler: ' + (res?.message || 'Ergebnisse nicht abrufbar'), 'error');
      else this._data = res;
    }
    this._render();
  }

  /** Schüler der Liste und ihre Ergebnisse; dazu Ergebnisse, die niemandem zugeordnet sind. */
  _rows() {
    const { class: klasse, results } = this._data;
    const byStudent = new Map();
    const unassigned = new Map();
    const ids = new Set(klasse.students.map((s) => s.id));
    for (const r of results) {
      if (r.studentId && ids.has(r.studentId)) {
        if (!byStudent.has(r.studentId)) byStudent.set(r.studentId, []);
        byStudent.get(r.studentId).push(r);
      } else {
        const key = r.studentName || '—';
        if (!unassigned.has(key)) unassigned.set(key, []);
        unassigned.get(key).push(r);
      }
    }
    const rows = klasse.students.map((s) => ({
      key: s.id,
      label: s.lastName ? `${s.lastName}, ${s.firstName}` : s.firstName,
      pending: s.status === 'pending',
      results: byStudent.get(s.id) || [],
    }));
    const extra = [...unassigned.entries()]
      .sort(([a], [b]) => a.localeCompare(b, 'de'))
      .map(([name, list]) => ({ key: `name:${name}`, label: name, unassigned: true, results: list }));
    return { rows, extra };
  }

  _render() {
    this._tabs.forEach((btn) => btn.classList.toggle('active', btn.dataset.crTab === this._tab));
    this._out = this._content;
    this._split?.classList.toggle('cb-no-preview', this._tab !== 'content' || !this._classId);
    void this._renderClassBar();
    if (!this._classId) {
      this._out.innerHTML = `<div class="empty-state"><span class="empty-icon">🏫</span>
        <p>Im ${escapeHtml(this._year || '')} gibt es noch keine Klassen. Unter <strong>🏫 Klassen</strong> anlegen oder einlesen –
          jede Klasse hat dann ihr Klassennotizbuch.</p></div>`;
      return;
    }
    if (this._tab !== 'live') this._stopLive();
    if (this._tab === 'live') { this._renderLive(); return; }
    if (this._tab === 'content') { this._renderContent(); return; }
    if (this._tab === 'exams') { this._renderExamsSection(); return; }
    if (this._tab === 'contest') { this._renderContest(); return; }
    if (this._tab === 'settings') { this._renderSettings(); return; }
    // 👥 Schülerdaten: die Blätter (Dokumente); Ergebnisse der Quizze stehen in der Ergebnisübersicht.
    if (this._tab === 'students') { this._out = this._content; this._renderWorks(); return; }
    // Ergebnisübersicht
    this._subBar([['links', '📝 Je Zuweisung'], ['students', '👤 Je Schüler'], ['year', '📅 Jahresüberblick']], this._overviewSub, (v) => {
      this._overviewSub = v;
      savePref('lm_cr_overview_sub', v);
    });
    if (this._overviewSub === 'links') { this._renderByLink(); return; }
    if (this._overviewSub === 'students') { this._renderByStudent(); return; }
    if (!this._data) return;
    this._renderYear();
  }

  /** Umschalter über einem Bereich; der Inhalt kommt darunter (this._out). */
  _subBar(options, current, onPick) {
    this._content.innerHTML = `<div class="cr-works-bar cb-subbar">${options.map(([v, label]) =>
      `<button type="button" class="btn btn-sm ${v === current ? 'btn-primary' : 'btn-secondary'}" data-sub="${v}">${label}</button>`).join('')}</div>
      <div class="cb-sub"></div>`;
    this._content.querySelectorAll('[data-sub]').forEach((btn) => btn.addEventListener('click', () => { onPick(btn.dataset.sub); this._render(); }));
    this._out = this._content.querySelector('.cb-sub');
  }

  // ---- Bearbeitungen: Blatt mit Stift- und Texteingaben je Schüler ----

  /**
   * Alle Bearbeitungen der Klasse, gruppiert nach Schüler oder nach Link;
   * Gruppen und Einträge mit den neuesten Eingaben zuerst. „Ansehen“ zeigt
   * das Blatt in der Fassung, die der Schüler hatte, mit seinen Eingaben.
   */
  async _renderWorks() {
    const classId = this._classId;
    this._out.innerHTML = '<p class="hint">Wird geladen …</p>';
    const works = await this.app.api.listWorks({ classId });
    if (classId !== this._classId || this._tab !== 'students') return;
    if (failed(works)) { this._out.innerHTML = `<p class="hint">Fehler: ${escapeHtml(works?.message || '?')}</p>`; return; }
    const when = (d) => new Date(d).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
    const byStudent = this._worksBy === 'student';
    const groups = new Map();
    for (const w of works) {
      const key = byStudent ? w.studentId : w.linkId;
      if (!groups.has(key)) groups.set(key, { label: byStudent ? w.studentName : w.linkName || 'Link', items: [] });
      groups.get(key).items.push(w);
    }
    const latest = (g) => Math.max(...g.items.map((w) => new Date(w.updatedAt).getTime()));
    const sorted = [...groups.values()].sort((a, b) => latest(b) - latest(a));
    this._out.innerHTML = `
      <div class="cr-works-bar">
        <span class="hint">Gruppieren nach</span>
        <button type="button" class="btn btn-sm ${byStudent ? 'btn-primary' : 'btn-secondary'}" data-by="student">👤 Schüler</button>
        <button type="button" class="btn btn-sm ${byStudent ? 'btn-secondary' : 'btn-primary'}" data-by="link">🔗 Link</button>
        <span class="hint">· neueste Eingaben zuerst</span>
      </div>
      ${sorted.length ? sorted.map((g) => `
        <details class="result-group" open>
          <summary><strong>${escapeHtml(g.label)}</strong> <span class="hint">${g.items.length} Blatt · zuletzt ${escapeHtml(when(latest(g)))}</span></summary>
          <ul class="cr-works-list">${g.items.sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt)).map((w) => `
            <li data-id="${escapeAttr(w.id)}">
              <span class="cr-work-title">${escapeHtml(w.moduleTitle || 'Dokument')}</span>
              <span class="hint">${escapeHtml(byStudent ? w.linkName || '' : w.studentName)}${w.access === 'exam' ? ' · 📝 Klassenarbeit' : ''} · ${escapeHtml(when(w.updatedAt))}</span>
              ${workBadges(w)}
              <button type="button" class="btn btn-secondary btn-sm btn-work-open">👁 Ansehen</button>
            </li>`).join('')}</ul>
        </details>`).join('') : `<div class="empty-state"><span class="empty-icon">✍️</span>
          <p>Noch keine Bearbeitungen. Sie entstehen, wenn Schüler über einen Klassenlink ein Dokument mit „✍️ Mit Stift bearbeiten“ öffnen.</p></div>`}`;
    bindWorkCompare(this._out, this.app, () => this._renderWorks());
    this._out.querySelectorAll('[data-by]').forEach((btn) => btn.addEventListener('click', () => {
      this._worksBy = btn.dataset.by;
      savePref('lm_cr_works_by', this._worksBy);
      this._renderWorks();
    }));
    this._out.querySelectorAll('.btn-work-open').forEach((btn) => btn.addEventListener('click', async () => {
      btn.disabled = true;
      try {
        const full = await this.app.api.getWork(btn.closest('li').dataset.id);
        if (failed(full)) throw new Error(full?.message || 'nicht gefunden');
        const { openStudentWork } = await import('../ink/ink-open.js');
        await openStudentWork(this.app.api, full);
      } catch (err) {
        this.app.showToast('Fehler: ' + err.message, 'error');
      }
      btn.disabled = false;
    }));
  }

  // ---- Live: wer ist bei welcher Aufgabe? ----

  _stopLive() {
    clearTimeout(this._liveTimer);
    this._liveTimer = null;
  }

  /**
   * Live: Wer arbeitet gerade woran? Vorgabe „Alle Zuweisungen“ – je Schüler
   * sein aktueller Durchlauf: Zuweisung, Lernmodul, Fortschritt. Mit einer
   * gewählten Zuweisung die Tabelle Schüler × Aufgaben. ✓ bearbeitet,
   * ⤼ übersprungen (Weiter ohne Eingabe), ▶ gerade dran; ✍️ wer in den letzten
   * Minuten mit dem Stift schreibt. Frischt sich alle 5 Sekunden auf, solange
   * der Reiter offen ist.
   */
  async _renderLive() {
    this._stopLive();
    const classId = this._classId;
    const view = document.getElementById('view-teacher-class-results');
    const live = await this.app.api.getLiveClass(classId);
    if (classId !== this._classId || this._tab !== 'live' || !view?.classList.contains('active')) return;
    if (failed(live)) { this._out.innerHTML = `<p class="hint">Fehler: ${escapeHtml(live?.message || '?')}</p>`; return; }
    const now = new Date(live.now).getTime();
    const links = new Map();
    for (const r of live.runs) if (!links.has(r.linkId)) links.set(r.linkId, r.linkName || 'Link');
    if (this._liveLink !== '*' && !links.has(this._liveLink)) this._liveLink = '*';
    const all = this._liveLink === '*';
    const inkBy = new Map();
    for (const w of live.ink) {
      if (now - new Date(w.updatedAt).getTime() > 10 * 60 * 1000) continue;
      if (!inkBy.has(w.studentId) || new Date(inkBy.get(w.studentId).updatedAt) < new Date(w.updatedAt)) inkBy.set(w.studentId, w);
    }
    const ago = (d) => {
      const m = Math.round((now - new Date(d).getTime()) / 60000);
      return m < 1 ? 'gerade' : m < 60 ? `vor ${m} min` : `vor ${Math.round(m / 60)} h`;
    };
    // Stand einer Aufgabe: ✓ bearbeitet, ⤼ übersprungen, ▶ gerade dran.
    const stepState = (r, i) => {
      if (i === r.done && !r.finishedAt) return 'now';
      const st = r.states?.[i];
      if (st === 'd') return 'done';
      if (st === 's') return 'skip';
      if (st === 'p') return 'part';
      // Ältere Meldungen ohne Stand je Aufgabe: alles davor zählt als bearbeitet.
      return !r.states?.length && i < r.done ? 'done' : '';
    };
    // HTML-App: aktueller und bisher besuchte Abschnitte. Titel stammen aus dem Steckbrief, also escapen.
    const appLine = (r) => {
      const units = r.appUnits?.units || {};
      const active = r.appUnits?.active;
      const unit = units[active];
      const parts = [];
      if (unit) parts.push(`🧩 ${escapeHtml(unit.title || '')}${unit.total ? ` ${Number(unit.done) || 0}/${Number(unit.total)}` : ''}`);
      const seen = Object.entries(units).filter(([id, u]) => u.seen && id !== active).map(([, u]) => escapeHtml(u.title || ''));
      if (seen.length) parts.push(`besucht: ${seen.join(', ')}`);
      return parts.length ? `<br><span class="hint">${parts.join(' · ')}</span>` : '';
    };
    const CELL = { done: ['cr-live-done', 'bearbeitet', '✓'], skip: ['cr-live-skip', 'übersprungen (Weiter ohne Eingabe)', '⤼'],
      part: ['cr-live-part', 'teilweise – von den Quizzen im Dokument nur ein Teil bearbeitet', '◐'], now: ['cr-live-now', 'gerade dran', '▶'] };
    const cell = (r, i) => {
      const c = r && CELL[stepState(r, i)];
      return c ? `<td class="${c[0]}" title="${c[1]}">${c[2]}</td>` : '<td></td>';
    };
    const counts = (r) => {
      const n = r.steps.map((_, i) => stepState(r, i));
      return { done: n.filter((x) => x === 'done').length, skip: n.filter((x) => x === 'skip' || x === 'part').length };
    };
    const progress = (r) => {
      if (r.finishedAt) {
        const c = counts(r);
        return `✅ fertig${c.skip ? ` <span class="cr-live-skip-note">⤼ ${c.skip} übersprungen</span>` : ''} <span class="hint">${escapeHtml(ago(r.finishedAt))}</span>`;
      }
      const c = counts(r);
      return `${c.done}/${r.steps.length}${c.skip ? ` <span class="cr-live-skip-note">⤼ ${c.skip}</span>` : ''} <span class="hint">${escapeHtml(ago(r.updatedAt))}</span>`;
    };
    // Kleine Leiste je Aufgabe (Übersicht): Titel beim Darüberfahren.
    const strip = (r) => `<span class="cr-live-strip">${r.steps.map((t, i) => {
      const st = stepState(r, i);
      return `<i class="${st ? `cr-strip-${st}` : ''}" title="${escapeAttr(`${i + 1}. ${t}${{ skip: ' – übersprungen', part: ' – teilweise (Quizze im Dokument)', done: ' – bearbeitet', now: ' – gerade dran' }[st] || ''}`)}"></i>`;
    }).join('')}</span>`;
    const nameCell = (s) => `<td>${escapeHtml(s.name)}${inkBy.get(s.id) ? ` <span title="schreibt mit dem Stift: ${escapeAttr(inkBy.get(s.id).moduleTitle)}">✍️</span>` : ''}</td>`;
    const known = new Set(live.students.map((s) => s.id));
    const select = `<label>Zuweisung <select class="cr-live-link">
        <option value="*" ${all ? 'selected' : ''}>Alle – wer arbeitet woran?</option>
        ${[...links].map(([id, name]) => `<option value="${escapeAttr(id)}" ${id === this._liveLink ? 'selected' : ''}>${escapeHtml(name)}</option>`).join('')}</select></label>`;

    let body = '';
    if (all) {
      // Je Schüler der zuletzt gemeldete Durchlauf (der Server liefert die neuesten zuerst).
      const latest = new Map();
      for (const r of live.runs) if (!latest.has(r.studentId)) latest.set(r.studentId, r);
      const rows = [...live.students, ...[...latest.values()].filter((r) => !known.has(r.studentId)).map((r) => ({ id: r.studentId, name: r.studentName }))];
      const isPreview = (r) => String(r.studentId).startsWith('test:'); // 🧪 steht dabei, zählt aber nicht
      const active = [...latest.values()].filter((r) => !r.finishedAt && !isPreview(r)).length;
      body = `
        <div class="cr-works-bar">${select}
          <span class="hint">${[...latest.values()].filter((r) => !isPreview(r)).length} von ${live.students.length} Schülern dabei · ${active} arbeiten gerade · frischt sich alle 5 s auf</span></div>
        <div class="cr-live-wrap"><table class="cr-live cr-live-all">
          <thead><tr><th>Schüler</th><th>Zuweisung</th><th>Lernmodul gerade</th><th>Fortschritt</th><th>Stand</th></tr></thead>
          <tbody>${rows.map((s) => {
            const r = latest.get(s.id);
            if (!r) return `<tr class="cr-live-absent">${nameCell(s)}<td colspan="4"><span class="hint">noch nicht gestartet</span></td></tr>`;
            const current = `${r.finishedAt ? '<span class="hint">—</span>' : `<strong>${r.done + 1}.</strong> ${escapeHtml(r.steps[r.done] || '')}`}${appLine(r)}`;
            return `<tr>${nameCell(s)}<td>${escapeHtml(r.linkName || 'Zuweisung')}${(live.runs.filter((x) => x.studentId === s.id).length > 1) ? ' <span class="hint" title="hat heute auch andere Zuweisungen bearbeitet">+</span>' : ''}</td>
              <td>${current}</td><td>${strip(r)}</td><td>${progress(r)}</td></tr>`;
          }).join('')}</tbody>
        </table></div>
        <p class="hint">✓ bearbeitet · ◐ teilweise (Quizze im Dokument) · ⤼ übersprungen (Weiter ohne Eingabe) · ▶ gerade dran. Eine Zuweisung oben wählen für alle Aufgaben im Einzelnen.</p>`;
    } else {
      const runs = live.runs.filter((r) => r.linkId === this._liveLink);
      const steps = runs.reduce((longest, r) => (r.steps.length > longest.length ? r.steps : longest), []);
      const byStudent = new Map(runs.map((r) => [r.studentId, r]));
      const rows = [...live.students, ...runs.filter((r) => !known.has(r.studentId)).map((r) => ({ id: r.studentId, name: r.studentName }))];
      const counted = runs.filter((r) => !String(r.studentId).startsWith('test:')); // 🧪 steht dabei, zählt aber nicht
      const finished = counted.filter((r) => r.finishedAt).length;
      body = `
        <div class="cr-works-bar">${select}
          <span class="hint">${counted.length} von ${live.students.length} Schülern dabei · ${finished} fertig · frischt sich alle 5 s auf</span></div>
        <div class="cr-live-wrap"><table class="cr-live">
          <thead><tr><th>Schüler</th>${steps.map((t, i) => `<th title="${escapeAttr(t)}">${i + 1}</th>`).join('')}<th>Stand</th></tr></thead>
          <tbody>${rows.map((s) => {
            const r = byStudent.get(s.id);
            return `<tr class="${r ? '' : 'cr-live-absent'}">${nameCell(s)}
              ${steps.map((_, i) => cell(r, i)).join('')}<td>${r ? `${progress(r)}${appLine(r)}` : '<span class="hint">noch nicht gestartet</span>'}</td></tr>`;
          }).join('')}</tbody>
        </table></div>
        <p class="hint">✓ bearbeitet · ◐ teilweise (Quizze im Dokument) · ⤼ übersprungen (Weiter ohne Eingabe) · ▶ gerade dran.</p>`;
    }
    this._out.innerHTML = links.size ? body : `<div class="empty-state"><span class="empty-icon">📡</span>
        <p>In den letzten 12 Stunden hat niemand aus dieser Klasse einen Klassenlink gestartet. Sobald es losgeht, erscheint es hier.</p></div>`;
    this._out.querySelector('.cr-live-link')?.addEventListener('change', (e) => { this._liveLink = e.target.value; this._renderLive(); });
    this._liveTimer = setTimeout(() => this._renderLive(), 5000);
  }

  /**
   * Klassenarbeit: je Schüler eine Zeile, je Aufgabe eine Spalte mit Punkten (bzw. ✓/✗), dazu die Summe.
   * Gezählt wird die letzte Abgabe (ein Wiedereinstieg ersetzt die frühere). Klick auf einen Schüler: alle Antworten.
   */
  _examMatrix(test, rows, info = null) {
    const lastOf = (list) => list.reduce((a, r) => (new Date(r.timestamp) > new Date(a.timestamp) ? r : a));
    const graded = (r) => (r.details || []).filter((d) => !d.informational && !d.appReported);
    // Spalten: Aufgaben in der Reihenfolge der Abgaben, gleiche Aufgabe (Modul + Titel + Vorkommen) in einer Spalte.
    const keyed = (r) => {
      const seen = new Map();
      return graded(r).map((d) => {
        const base = `${d.moduleId || ''}|${d.moduleName || d.moduleTitle || d.title || ''}`;
        const n = (seen.get(base) || 0) + 1;
        seen.set(base, n);
        return { key: `${base}|${n}`, d };
      });
    };
    const cols = [];
    const known = new Set();
    for (const r of test.results) for (const { key, d } of keyed(r)) {
      if (known.has(key)) continue;
      known.add(key);
      // Nummer und Titel der Aufgabe im Blatt; ohne Dokument der Titel der Antwort.
      const task = info?.tasks.get(info.byModule[String(d.moduleId || '')]);
      const own = d.moduleName || d.moduleTitle || d.title || 'Aufgabe';
      cols.push({ key, task, own, no: task?.no, title: (task && plainTitle(task.title)) || own });
    }
    // Mehrere Fragen in einer Aufgabe: im Kopf steht die Frage statt mehrmals desselben Aufgabentitels.
    for (const c of cols) if (c.task && cols.filter((x) => x.task === c.task).length > 1) c.title = c.own;
    const fmt = (n) => String(Math.round(Number(n) * 100) / 100).replace('.', ',');
    const cell = (d) => {
      if (!d) return '<td class="cr-x-cell">–</td>';
      // Antwortfeld/Zeichnung noch nicht bewertet: offen (die Punkte vergibt die Lehrkraft unter dem Schüler).
      if (d.pending && !d.graded) return `<td class="cr-x-cell cr-x-open" title="noch nicht bewertet – Schüler anklicken">offen${d.pts ? ` /${fmt(d.pts.max)}` : ''}</td>`;
      const full = d.pts && Number(d.pts.max) > 0 ? Number(d.pts.earned) >= Number(d.pts.max) : d.isCorrect;
      const cls = full ? 'cr-x-ok' : d.pts && Number(d.pts.earned) > 0 ? 'cr-x-part' : 'cr-x-no';
      return `<td class="cr-x-cell ${cls}">${d.pts ? `${fmt(d.pts.earned)}/${fmt(d.pts.max)}` : d.isCorrect ? '✓' : '✗'}</td>`;
    };
    const body = rows.map((row) => {
      const mine = test.results.filter((r) => r.studentId === row.key);
      if (!mine.length) return row.pending ? '' : `<tr class="cr-row-missing"><th scope="row">${escapeHtml(row.label)}</th><td colspan="${cols.length + 1}"><span class="cr-missing">fehlt noch</span></td></tr>`;
      const r = lastOf(mine);
      const byKey = new Map(keyed(r).map(({ key, d }) => [key, d]));
      return `<tr class="cr-x-row" data-result="${escapeAttr(r.id)}" title="Klicken: alle Antworten">
        <th scope="row">${escapeHtml(row.label)}${mine.length > 1 ? ` <span class="hint">(${mine.length} Abgaben)</span>` : ''}</th>
        <td class="cr-x-sum"><span class="result-score ${pctClass(r.totalQuestions ? r.percentage : null)}">${fmt(r.score)} / ${fmt(r.totalQuestions)} P · ${r.percentage} %</span></td>
        ${cols.map((c) => cell(byKey.get(c.key))).join('')}</tr>`;
    }).join('');
    return `<div class="cr-x-wrap"><table class="class-students cr-table cr-x-table">
        <thead><tr><th>Schüler</th><th>Summe</th>${cols.map((c, i) => `<th class="cr-x-head" title="${escapeAttr(`${c.no || ''} ${c.title}`.trim())}"><span class="cr-x-no-label">${escapeHtml(c.no || `${i + 1}.`)}</span><span class="cr-x-title">${escapeHtml(c.title)}</span></th>`).join('')}</tr></thead>
        <tbody>${body}</tbody></table></div>`;
  }

  /**
   * Klick auf eine Zeile der Klassenarbeit: darunter die Karte mit allen Antworten (wie unter 👥 Schüler).
   * `matrixHtml`: zeichnet die Tabellen neu – nach dem Speichern von Punkten übernimmt die Zeile Summe und Aufgaben
   * daraus, ohne dass die geöffnete Karte zuklappt.
   */
  _bindExamMatrix(box, test, matrixHtml) {
    const updateRow = (tr) => {
      const tpl = document.createElement('template');
      tpl.innerHTML = matrixHtml();
      const fresh = tpl.content.querySelector(`tr.cr-x-row[data-result="${CSS.escape(tr.dataset.result)}"]`);
      if (fresh) tr.replaceChildren(...fresh.children);
    };
    box.querySelectorAll('tr.cr-x-row').forEach((tr) => tr.addEventListener('click', () => {
      const next = tr.nextElementSibling;
      if (next?.classList.contains('cr-x-detail')) { next.remove(); return; }
      const r = test.results.find((x) => x.id === tr.dataset.result);
      if (!r) return;
      const row = document.createElement('tr');
      row.className = 'cr-x-detail';
      const td = document.createElement('td');
      td.colSpan = tr.children.length;
      const card = this.app.resultsView._renderResultCard(r, () => this._load(), () => updateRow(tr));
      card.querySelector('details.result-details')?.setAttribute('open', '');
      td.appendChild(card);
      row.appendChild(td);
      tr.after(row);
    }));
  }

  // ---- Jahresüberblick: Engagement je Schüler ----

  _renderYear() {
    const { rows } = this._rows();
    const { results } = this._data;
    const testCount = new Set(results.map((r) => r.linkId || r.linkName)).size;
    const cells = rows.map((row) => {
      const list = row.results;
      const tests = new Set(list.map((r) => r.linkId || r.linkName)).size;
      const weeks = new Set(list.map((r) => weekKey(r.timestamp))).size;
      const last = list.length ? list.reduce((a, r) => (new Date(r.timestamp) > new Date(a.timestamp) ? r : a)).timestamp : null;
      const a = avg(list);
      return `<tr class="${list.length ? '' : 'cr-row-missing'}">
        <td>${escapeHtml(row.label)}${row.pending ? ' <small class="class-pending-note">unbestätigt</small>' : ''}</td>
        <td>${list.length}</td>
        <td>${tests}${testCount ? ` / ${testCount}` : ''}</td>
        <td>${weeks}</td>
        <td><span class="result-score ${pctClass(a)}">${pct(a)}</span></td>
        <td>${date(last)}</td></tr>`;
    });
    const total = avg(results);
    this._out.innerHTML = rows.length === 0
      ? '<div class="empty-state"><p>Die Klasse hat noch keine Schüler.</p></div>'
      : `<p class="hint">${escapeHtml(this._data.class.schoolYear || '')}: ${runs(results.length)} über ${testCount} Test(s), Ø ${pct(total)}.
           „Tests“ zählt die verschiedenen Klassenlinks, „aktive Wochen“ die Kalenderwochen mit mindestens einem Durchlauf.</p>
         <table class="class-students cr-table">
           <thead><tr><th>Schüler</th><th>Durchläufe</th><th>Tests</th><th>Aktive Wochen</th><th>Ø</th><th>Zuletzt</th></tr></thead>
           <tbody>${cells.join('')}</tbody>
         </table>`;
  }

  // ==================== Bereiche des Klassennotizbuchs ====================

  /** Daten des Klassennotizbuchs (Link, Zuweisungen) – einmal je Klasse; gleichzeitige Aufrufe teilen sich die Anfrage. */
  async _classbook(force = false) {
    const classId = this._classId;
    if (!force && this._cb?.classId === classId) return this._cb;
    if (!force && this._cbLoading?.classId === classId) return this._cbLoading.p;
    const p = (async () => {
      const [res, boards, solutions] = await Promise.all([this.app.api.getClassbook(classId),
        this.app.api.listClassBoards(classId).catch(() => []), this.app.api.listClassSolutions(classId).catch(() => [])]);
      if (failed(res)) throw new Error(res?.message || 'Klassennotizbuch nicht abrufbar');
      // ✍️ Tafelbilder und 🔑 Lehrerlösungen dieser Klasse: Modul-ID → { studentVisible, … }.
      res.boards = new Map((Array.isArray(boards) ? boards : []).map((b) => [b.moduleId, b]));
      res.solutions = new Map((Array.isArray(solutions) ? solutions : []).map((b) => [b.moduleId, b]));
      if (classId === this._classId) this._cb = res;
      return res;
    })();
    this._cbLoading = { classId, p };
    try { return await p; } finally { if (this._cbLoading?.p === p) this._cbLoading = null; }
  }

  /** Das Modul, das rechts in der Vorschau steht, im Baum hervorheben (NotebookPreview ruft das auf). */
  _markCurrent() {
    this._content.querySelectorAll('li.cb-current').forEach((li) => li.classList.remove('cb-current'));
    const key = this._preview?.currentKey;
    if (!key?.startsWith('m:') || !this._previewLink) return;
    const btn = this._content.querySelector(`[data-link="${CSS.escape(this._previewLink)}"] [data-open-module="${CSS.escape(key.slice(2))}"]`);
    btn?.closest('li')?.classList.add('cb-current');
  }

  /** Zeile unter dem Titel: verbundene Geräte, 👣 Folgen und 🗂 Plan der Klasse – in allen Bereichen gleich. */
  async _renderClassBar() {
    const bar = document.getElementById('crClassBar');
    if (!bar) return;
    const classId = this._classId;
    if (!classId) { bar.classList.add('hidden'); return; }
    let cb;
    try { cb = await this._classbook(); } catch (_) { bar.classList.add('hidden'); return; }
    if (classId !== this._classId) return;
    const live = cb.live || { online: 0, follow: false };
    const followHint = live.follow
      ? (cb.marker ? '📍 umsetzen = alle springen dorthin.' : 'Jetzt 📍 setzen (Modul, Lernthema, Zuweisung oder Bereich) – dorthin springen alle.')
      : '';
    bar.classList.remove('hidden');
    bar.innerHTML = `
      <span class="cb-class-group">
        <span title="Schüler-Geräte, die das Klassennotizbuch gerade offen haben (App oder Browser). 📡 im Menü ⋯ eines Moduls öffnet es bei allen.">📶 ${live.online} ${live.online === 1 ? 'Gerät' : 'Geräte'}</span>
        <button type="button" class="btn btn-sm ${live.follow ? 'btn-primary' : 'btn-secondary'}" data-follow="${live.follow ? 'off' : 'on'}"
          title="${live.follow ? 'Folgen ausschalten – die Schüler bewegen sich wieder selbst' : 'Folgen: Wo du 📍 setzt, öffnet sich das Modul auf allen Schüler-Geräten'}">👣 Folgen: ${live.follow ? 'an' : 'aus'}</button>
        <button type="button" class="btn btn-secondary btn-sm" data-live-refresh title="Anzahl der Geräte neu zählen" aria-label="Neu zählen">🔄</button>
        ${followHint ? `<span class="hint">${followHint}</span>` : ''}
      </span>
      <span class="cb-class-group" title="Das Klassennotizbuch folgt dem Plan: Neues dort kommt ausgeschaltet dazu.">${cb.plan
        ? `🗂 Plan: <strong>${escapeHtml(cb.plan.title || '?')}</strong>
           <button type="button" class="btn btn-secondary btn-sm" data-plan-pick title="Anderen Plan wählen oder den Plan lösen (der Inhalt bleibt)">Ändern</button>
           <button type="button" class="btn btn-secondary btn-sm" data-plan-open title="Den Plan in der 🗂 Planung öffnen">🗂 Öffnen</button>`
        : `🗂 <span class="hint">Kein Plan</span> <button type="button" class="btn btn-secondary btn-sm" data-plan-pick title="Einen Plan aus der Planung zuweisen (z. B. Mechatroniker, 1. Ausbildungsjahr) – das Klassennotizbuch folgt ihm">Plan zuweisen …</button>`}</span>`;
    bar.querySelector('[data-plan-pick]')?.addEventListener('click', () => this._pickPlan(cb));
    bar.querySelector('[data-plan-open]')?.addEventListener('click', () => this.app.navigateToView('teacher-planning'));
    bar.querySelector('[data-follow]')?.addEventListener('click', async (e) => {
      const on = e.currentTarget.dataset.follow === 'on';
      const res = await this.app.api.setClassbookFollow(this._classId, on);
      if (failed(res)) { this.app.showToast('Fehler: ' + (res?.message || '?'), 'error'); return; }
      const noMarker = on && !this._cb?.marker;
      this.app.showToast(!on ? '👣 Folgen aus.'
        : noMarker ? `👣 Folgen an (${res.reached} ${res.reached === 1 ? 'Gerät' : 'Geräte'}) – setze jetzt 📍 an das Modul, zu dem alle springen sollen.`
          : `👣 Folgen an – ${res.reached} ${res.reached === 1 ? 'Gerät springt' : 'Geräte springen'} zum 📍.`, noMarker ? 'info' : 'success');
      await this._classbook(true);
      this._render();
    });
    bar.querySelector('[data-live-refresh]')?.addEventListener('click', async () => { await this._classbook(true); this._render(); });
  }

  /** Bereich laden und zeichnen; `tab` prüft, ob er inzwischen gewechselt wurde. */
  async _section(tab, draw) {
    const classId = this._classId;
    const out = this._out;
    out.innerHTML = '<p class="hint">Wird geladen …</p>';
    try {
      const cb = await this._classbook();
      if (classId !== this._classId || this._tab !== tab) return;
      await draw(cb, out);
    } catch (err) {
      if (classId === this._classId && this._tab === tab) out.innerHTML = `<p class="hint">Fehler: ${escapeHtml(err.message)}</p>`;
    }
  }

  _unitsHtml(topics) {
    return topics.map((t) => `<div class="cb-topic">
      <div class="cb-topic-title">📘 ${escapeHtml(t.title)}</div>
      <ul class="cb-units">${t.units.map((u) => `<li>${TYPE_ICON[u.type] || '🧩'} ${escapeHtml(u.title || 'Modul')}</li>`).join('')}</ul>
    </div>`).join('');
  }

  /** 👁 Klassennotizbuch als Testschüler in einem eigenen Tab; die Anmeldung als Lehrkraft bleibt. */
  async _openPreview() {
    const win = window.open('', '_blank'); // vor dem await, sonst blockt der Browser das Fenster
    if (!win) { this.app.showToast('Der Browser hat den neuen Tab blockiert. Bitte Pop-ups für diese Seite erlauben.', 'error'); return; }
    const res = await this.app.api.previewClassbook(this._classId).catch((err) => ({ message: err.message }));
    if (failed(res) || !res?.token) {
      win.close();
      this.app.showToast('Fehler: ' + (res?.message || 'Vorschau nicht möglich'), 'error');
      return;
    }
    win.location.href = `/schueler/?k=${encodeURIComponent(res.token)}#preview=${encodeURIComponent(res.ticket)}`;
  }

  async _resetPreview() {
    if (!(await this.app.appConfirm('Ergebnisse, Blätter und Stand der Vorschau in dieser Klasse löschen? Die Daten der Schüler bleiben.'))) return;
    await this._call(this.app.api.resetClassbookPreview(this._classId));
    await this._load();
    this.app.showToast('Vorschau zurückgesetzt.', 'success');
  }

  /**
   * Zuweisung mit einem Lernthema und genau einem Dokument (Vorschlag A, wie im Lernnotizbuch): Zuweisung,
   * Lernthema und Dokument sind eine Zeile 📄 – der Titel öffnet das Dokument, 💡 und 📍 gelten ihm.
   * Nicht unter 🧩 Quizze, dort steht jedes Quiz für sich.
   */
  _singleDoc(link) {
    if (this._tab !== 'content' || this._cbView === 'quizzes' || link.available?.length !== 1) return null;
    const t = link.available[0];
    const docs = t.modules.filter(isDocLike);
    return docs.length === 1 ? { t, doc: docs[0] } : null;
  }

  /** Eine Zuweisung (Klassenlink) mit Inhalt und Knöpfen. */
  _linkCard(link, buttons, body = null) {
    const n = link.topics.reduce((sum, t) => sum + t.units.length, 0);
    const open = this._openLinks?.has(link.id) ? 'open' : '';
    const mk = this._tab === 'content' ? this._cb?.marker : null;
    const marked = mk?.level === 'link' && mk.linkId === link.id;
    // Inhaltsübersicht: dieselbe Zeile wie im Lernnotizbuch.
    if (this._tab === 'content' && link.available) {
      const only = link.available.length === 1;
      const topicMark = only && mk?.level === 'topic' && mk.linkId === link.id;
      const modules = link.available.flatMap((t) => t.modules);
      const on = modules.filter((m) => m.enabled).length;
      const single = this._singleDoc(link);
      const doc = single?.doc;
      const docMark = !!doc && mk?.level === 'module' && mk.linkId === link.id && mk.moduleId === doc.id;
      const anyMark = marked || topicMark || docMark;
      const icon = only ? topicIcon(link.available[0].modules) : '📘';
      const what = contentText(contentCounts(modules)) || 'noch leer';
      const title = doc
        ? `<button type="button" class="cb-unit cb-row-title" data-open-module="${escapeAttr(doc.id)}" title="${escapeAttr(`${link.name} – öffnen (${link.classTopicId ? 'Bearbeiten' : 'Vorschau'})`)}">${escapeHtml(link.name)}</button>`
        : `<span class="cb-row-title" title="${escapeAttr(link.name)}">${escapeHtml(link.name)}</span>`;
      return `<details class="result-group cb-link ${link.active ? '' : 'cb-off'} ${doc ? 'cb-single' : ''}" data-link="${escapeAttr(link.id)}" ${open}>
        <summary class="${anyMark ? 'cb-marked' : ''}" ${only ? `data-topic="${escapeAttr(link.available[0].topicId)}"` : ''}><span class="cb-twisty" aria-hidden="true"></span>
          <span class="nb-icon" aria-hidden="true">${icon}</span>${title}
          ${anyMark ? this._markBadge() : ''}
          ${link.shared ? '<span class="nb-meta" title="Hat einen eigenen Quick-Link (⋯ → 🔗)">🔗</span>' : ''}
          <span class="nb-meta">${escapeHtml(what)}${on === modules.length ? '' : ` · ${on} von ${modules.length} an`}${link.classTopicId ? ' · nur diese Klasse' : ''}</span>
          ${this._reachBadge(link)}
          ${this._groupSwitch(this._stateOf([link]), `data-switch-links="${escapeAttr(link.id)}"`, 'dieser Zuweisung')}${this._linkEye(link)}
          ${doc?.hasSolutions ? `<button type="button" class="cb-mark ${doc.solutionsOn ? 'on' : ''}" data-solution="${escapeAttr(doc.id)}" data-on="${doc.solutionsOn ? '1' : ''}"
            title="${doc.solutionsOn ? 'Die Schüler dieser Klasse sehen die Lösungen – klicken zum Verbergen' : 'Lösungen für diese Klasse zeigen'}" aria-label="Lösungen">💡</button>` : ''}
          ${doc?.enabled ? `<button type="button" class="cb-mark ${docMark ? 'on' : ''}" data-mark="${escapeAttr(doc.id)}"
            title="${docMark ? 'Hier ist die Klasse gerade – klicken zum Entfernen' : 'Merker: Hier ist die Klasse gerade. Bei den Schülern ist das Dokument dann aufgeklappt und hat den Fokus.'}">📍</button>` : ''}
          ${body !== null ? '<button type="button" class="nb-menu-btn cb-entry-menu" data-entry-menu title="Aktionen (auch Rechtsklick)" aria-label="Aktionen">⋯</button>' : ''}</summary>
        <div class="cb-link-actions">${buttons}</div>
        ${body ?? this._unitsHtml(link.topics)}
      </details>`;
    }
    return `<details class="result-group cb-link ${link.active ? '' : 'cb-off'}" data-link="${escapeAttr(link.id)}" ${open}>
      <summary class="${marked ? 'cb-marked' : ''}">${this._tab === 'content' && link.available ? this._groupSwitch(this._stateOf([link]), `data-switch-links="${escapeAttr(link.id)}"`, 'dieser Zuweisung') : ''}<span class="result-group-title">${link.classTopicId ? '📘' : '🔗'} ${escapeHtml(link.name)}${link.active ? '' : ' <small class="class-pending-note">deaktiviert</small>'}</span>
        ${marked ? this._markBadge() : ''}
        ${this._tab === 'content' && link.available ? this._linkEye(link) : ''}
        <span class="result-group-meta">${this._tab === 'content' && link.available ? this._reachBadge(link) : `${link.topics.length} Lernthema/-themen · ${n} Modul${n === 1 ? '' : 'e'}`}
          ${this._tab === 'contest'
            ? '<button type="button" class="btn btn-primary btn-sm" data-contest title="Wartebereich öffnen – die Schüler sehen im Klassennotizbuch dann nur noch die Quiz-Arena">🏆 Quiz-Arena starten</button>'
            : link.practice.map((m) => `<span class="result-mode-badge">${escapeHtml(MODE_LABELS[m] || m)}</span>`).join('')}</span>
        ${body !== null && this._tab === 'content' ? '<button type="button" class="nb-menu-btn cb-entry-menu" data-entry-menu title="Aktionen (auch Rechtsklick)" aria-label="Aktionen">⋯</button>' : ''}</summary>
      <div class="cb-link-actions">${buttons}</div>
      ${body ?? this._unitsHtml(link.topics)}
    </details>`;
  }

  _bindActive(out) {
    out.querySelectorAll('[data-active]').forEach((btn) => btn.addEventListener('click', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      const id = btn.closest('[data-link]').dataset.link;
      const res = await this.app.api.updateLink(id, { active: btn.dataset.active === 'on' });
      if (failed(res)) { this.app.showToast('Fehler: ' + (res?.message || '?'), 'error'); return; }
      await this._classbook(true);
      this._render();
    }));
  }

  /** 👁 / 🙈 am Lernthema: nur für diese Klasse; auch Link und QR-Code sind dann gesperrt. */
  _linkEye(l) {
    return `<button type="button" class="cb-eye ${l.active ? '' : 'off'}" data-active="${l.active ? 'off' : 'on'}"
      title="${l.active ? 'Für diese Klasse sichtbar – klicken blendet das Lernthema aus und sperrt auch Link und QR-Code; Modulauswahl und Ergebnisse bleiben' : 'Für diese Klasse ausgeblendet, auch Link und QR-Code sind gesperrt – klicken zum Einblenden (alles wie vorher)'}"
      aria-label="${l.active ? 'Ausblenden' : 'Einblenden'}">${l.active ? '👁' : '🙈'}</button>`;
  }

  /** Was Schüler dieser Klasse tatsächlich erreichen – mit Grund, statt nur den eigenen Schalter. */
  _reachBadge(link) {
    const badge = (cls, text, title = text) => `<span class="cb-reach ${cls}" title="${escapeAttr(title)}">${escapeHtml(text)}</span>`;
    const no = (why) => badge('no', `🚫 nicht erreichbar: ${why}`);
    if (!link.active) return no('Lernthema ausgeblendet');
    if (this._cb?.studentHidden) return no('Klassennotizbuch ausgeblendet');
    if (link.veiled) return no('Bereich ausgeblendet');
    const on = (link.available || []).filter((t) => t.enabled);
    if (!on.length) return badge('off', '○ ausgeschaltet', 'Kein Modul ist für diese Klasse eingeschaltet');
    const blocked = on.filter((t) => t.notebookOff);
    if (blocked.length === on.length) return no('im Lernnotizbuch aus');
    const modules = on.filter((t) => !t.notebookOff).flatMap((t) => t.modules.filter((m) => m.enabled));
    const offMods = modules.filter((m) => m.notebookOff);
    if (modules.length && offMods.length === modules.length) return no('im Lernnotizbuch aus');
    if (blocked.length || offMods.length) {
      const names = [...blocked.map((t) => t.title), ...offMods.map((m) => m.title)];
      return badge('part', `⚠️ teilweise: ${names.length} im Lernnotizbuch aus`, names.join(', '));
    }
    return badge('ok', '✅ für Schüler erreichbar');
  }

  /** Schaltzustand mehrerer Zuweisungen: 'on' (alle Module an), 'off' (keins) oder 'part'. */
  _stateOf(links) {
    const mods = links.flatMap((l) => (l.available || []).flatMap((t) => t.modules));
    const on = mods.filter((m) => m.enabled).length;
    return !mods.length || !on ? 'off' : on === mods.length ? 'on' : 'part';
  }

  /** Schalter für eine Gruppe: ● alles an, ◐ teilweise, ○ alles aus – ein Klick schaltet alles darunter. */
  _groupSwitch(state, attrs, what) {
    const sym = { on: '●', part: '◐', off: '○' }[state];
    const title = { on: `Alles in ${what} ist für die Schüler an – klicken schaltet alles aus`,
      part: `Teilweise an – klicken schaltet alles in ${what} ein`,
      off: `Alles in ${what} ist aus – klicken schaltet alles ein` }[state];
    return `<button type="button" class="nb-status cb-group-switch ${state === 'off' ? '' : 'on'} ${state === 'part' ? 'part' : ''}" data-state="${state}" ${attrs}
      title="${escapeAttr(title)}" aria-label="${escapeAttr(title)}">${sym}</button>`;
  }

  /** Inhalt einer Zuweisung mit Schaltern: ● an (Schüler sehen es), ○ aus – auch Neues, das dazugekommen ist. */
  _availHtml(link) {
    const sw = (on, attrs, what) => `<button type="button" class="nb-status ${on ? 'on' : ''}" ${attrs}
      title="${on ? `Schüler sehen ${what} – klicken zum Ausschalten` : `Ausgeschaltet – klicken, damit die Schüler ${what} sehen`}">${on ? '●' : '○'}</button>`;
    const mk = this._cb?.marker;
    const topicMarked = (t) => mk?.level === 'topic' && mk.linkId === link.id && mk.topicId === t.topicId;
    // Wie im Lernnotizbuch: Quizze im Dokument stehen eingerückt darunter, auch solche aus anderen
    // Lernthemen („aus: …“, nur zum Ansehen – geschaltet wird am Dokument). Unter 🧩 Quizze steht jedes für sich.
    const nested = (t) => {
      const view = this._cbView;
      if (view === 'quizzes') {
        return [...t.modules.filter((m) => !isDocLike(m)).map((m) => ({ m, embedded: false, quizCount: 0 })),
          ...(t.foreign || []).map((q) => ({ m: q, embedded: false, quizCount: 0, foreign: true, doc: t.modules.find((d) => (d.quizIds || []).includes(q.id)) }))];
      }
      const { top, quizzesOf } = nestEmbedded(t.modules);
      const single = this._singleDoc(link);
      const rows = top.filter((m) => view === 'all' || isDocLike(m)).flatMap((m) => {
        const quizzes = quizzesOf.get(m.id) || [];
        const foreign = (t.foreign || []).filter((q) => (m.quizIds || []).includes(q.id));
        return [{ m, embedded: false, quizCount: quizzes.length + foreign.length },
          ...quizzes.map((q) => ({ m: q, embedded: true, quizCount: 0 })),
          ...foreign.map((q) => ({ m: q, embedded: true, quizCount: 0, foreign: true, doc: m }))];
      });
      if (!single) return rows;
      // Eine Zeile 📄: das Dokument steht schon oben (Zuweisung), hier nur Lösung, Tafelbild, seine
      // Quizze und – getrennt – die übrigen als „🧩 Weitere Quizze“.
      const inDoc = rows.filter((r) => r.m.id === single.doc.id || r.embedded);
      const others = rows.filter((r) => !inDoc.includes(r));
      return [...inDoc.map((r) => (r.m.id === single.doc.id ? { ...r, hidden: true } : r)),
        ...(others.length ? [{ heading: `🧩 Weitere Quizze (${others.length})` }] : []),
        ...others.map((r) => ({ ...r, embedded: true }))];
    };
    const foreignRow = ({ m, doc }) => `<li class="${doc?.enabled ? '' : 'cb-item-off'} cb-embedded cb-foreign">
          <button type="button" class="cb-unit" data-open-module="${escapeAttr(m.id)}" title="Vorschau">${TYPE_ICON[m.type] || '🧩'} ${escapeHtml(m.title || 'Modul')}</button>
          <span class="nb-meta">${escapeHtml((typeof H5P_TYPES !== 'undefined' && H5P_TYPES[m.type]?.name) || '')} · <span class="nb-from" title="${escapeAttr(`Liegt im Lernthema „${m.from}“ und kommt mit dem Dokument „${doc?.title || ''}“`)}">aus: ${escapeHtml(m.from || '')}</span></span>
          ${this._resSlot(link, m.id)}
          <span class="nb-status ${doc?.enabled ? 'on' : ''} cb-via-doc" title="${doc?.enabled ? 'Kommt mit dem eingeschalteten Dokument' : 'Das Dokument ist aus – damit auch dieses Quiz'}">${doc?.enabled ? '●' : '○'}</span></li>`;
    const inView = (t) => this._cbView === 'all' || nested(t).length;
    return `${link.available.filter(inView).map((t) => `<div class="cb-topic ${t.enabled ? '' : 'cb-item-off'}" data-topic="${escapeAttr(t.topicId)}">
        ${link.available.length === 1 ? '' : `<div class="cb-topic-title ${topicMarked(t) ? 'cb-marked' : ''}"><span class="nb-icon" aria-hidden="true">📘</span> <span class="cb-row-title">${escapeHtml(t.title)}</span>${t.notebookOff ? ' <span class="cb-reach no">🚫 im Lernnotizbuch aus</span>' : ''} ${sw(t.enabled, 'data-toggle-topic', 'dieses Lernthema')}
          ${topicMarked(t) ? this._markBadge() : ''}
          <button type="button" class="nb-menu-btn" data-topic-menu title="Aktionen" aria-label="Aktionen">⋯</button></div>`}
        <ul class="cb-units">${nested(t).map(({ m, embedded, quizCount, foreign, doc, hidden, heading }) => {
          if (heading) return `<li class="cb-quiz-set"><span class="nb-icon" aria-hidden="true"></span>${escapeHtml(heading)}</li>`;
          if (hidden) return m.type === 'document' ? this._boardRow(m) : '';
          if (foreign) return foreignRow({ m, doc });
          const marked = mk?.level === 'module' && mk.linkId === link.id && mk.moduleId === m.id;
          return `<li class="${m.enabled ? '' : 'cb-item-off'} ${marked ? 'cb-marked' : ''} ${embedded ? 'cb-embedded' : ''}">
          <button type="button" class="cb-unit" data-open-module="${escapeAttr(m.id)}" title="${link.classTopicId === t.topicId ? 'Bearbeiten' : 'Vorschau'}">${TYPE_ICON[m.type] || '🧩'} ${escapeHtml(m.title || 'Modul')}</button>
          <span class="nb-meta">${escapeHtml((typeof H5P_TYPES !== 'undefined' && H5P_TYPES[m.type]?.name) || '')}${quizCount ? ` · ${quizCount === 1 ? '1 Quiz' : `${quizCount} Quizze`}` : ''}</span>
          ${m.notebookOff ? '<span class="cb-reach no">🚫 im Lernnotizbuch aus</span>' : ''}
          ${this._resSlot(link, m.id)}
          ${m.viaDoc ? '<span class="nb-status on cb-via-doc" title="In ein eingeschaltetes Dokument eingebettet – kommt mit ihm. Mit ○ am Dokument ist es aus.">●</span>'
            : sw(m.enabled, `data-toggle-module="${escapeAttr(m.id)}"`, 'dieses Modul')}
          ${m.hasSolutions ? `<button type="button" class="cb-mark ${m.solutionsOn ? 'on' : ''}" data-solution="${escapeAttr(m.id)}" data-on="${m.solutionsOn ? '1' : ''}"
            title="${m.solutionsOn ? 'Die Schüler dieser Klasse sehen die Lösungen – klicken zum Verbergen' : 'Lösungen für diese Klasse zeigen'}" aria-label="Lösungen">💡</button>` : ''}
          ${m.enabled ? `<button type="button" class="cb-mark ${marked ? 'on' : ''}" data-mark="${escapeAttr(m.id)}"
            title="${marked ? 'Hier ist die Klasse gerade – klicken zum Entfernen' : 'Merker: Hier ist die Klasse gerade. Bei den Schülern ist dieses Modul dann aufgeklappt und hat den Fokus.'}">📍</button>` : ''}
          ${(link.releasedModuleIds || []).includes(m.id) ? `<button type="button" class="btn btn-secondary btn-sm" data-release="${escapeAttr(m.id)}" data-on="1" title="Nur für diese Klasse freigegeben – klicken sperrt wieder">🔒 Wieder sperren</button>` : ''}
          <button type="button" class="nb-menu-btn" data-module-menu="${escapeAttr(m.id)}" title="Aktionen" aria-label="Aktionen">⋯</button></li>${m.type === 'document' ? this._boardRow(m) : ''}`;
        }).join('')}
        ${(t.lockedModules || []).filter((m) => !m.releasedHere).map((m) => `<li class="cb-item-off cb-locked" title="Schüler sehen das nicht, auch nicht über „Alles“">
          <span>🔒 <button type="button" class="cb-unit" data-open-module="${escapeAttr(m.id)}">${TYPE_ICON[m.type] || '📄'} ${escapeHtml(m.title)}</button>
            <span class="hint">${this._examHint(m)}</span></span>
          ${this._examControls(t, m)}
          ${t.mayRelease ? `<button type="button" class="btn btn-secondary btn-sm" data-release="${escapeAttr(m.id)}" title="Nur diese Klasse sieht es, etwa die Lösungen oder die Klassenarbeit zur Besprechung">🔓 Für diese Klasse freigeben</button>` : ''}
        </li>`).join('')}</ul>
      </div>`).join('')}
      ${link.notReleased?.length ? `<p class="hint">Im Notizbuch noch nicht für Schüler freigegeben, daher nicht wählbar: ${escapeHtml(link.notReleased.join(', '))}.</p>` : ''}`;
  }

  /** 🔑 Lehrerlösung und ✍️ Tafelbild dieser Klasse unter einem Dokument – nur, wenn es sie gibt. */
  _boardRow(m) {
    return this._solutionRow(m) + this._tafelRow(m);
  }

  _solutionRow(m) {
    const s = this._cb?.solutions?.get(m.id);
    if (!s) return '';
    const on = !!s.studentVisible;
    return `<li class="cb-embedded cb-board ${on ? '' : 'cb-item-off'}">
          <button type="button" class="cb-unit" data-solution-ink="${escapeAttr(m.id)}" title="Deine Beschriftung am Dokument – gilt für alle Klassen; hier ansehen und bearbeiten">🔑 Lehrerlösung</button>
          <span class="nb-meta">alle Klassen</span>
          <button type="button" class="nb-status ${on ? 'on' : ''}" data-solution-toggle="${escapeAttr(m.id)}"
            title="${on ? 'Die Schüler dieser Klasse sehen die Lehrerlösung (nur ansehen) – klicken zum Ausschalten' : 'Ausgeschaltet – klicken, damit die Schüler dieser Klasse die Lehrerlösung ansehen können'}">${on ? '●' : '○'}</button>
          <button type="button" class="nb-menu-btn" data-solution-menu="${escapeAttr(m.id)}" title="Aktionen" aria-label="Aktionen">⋯</button></li>`;
  }

  _tafelRow(m) {
    const b = this._cb?.boards?.get(m.id);
    if (!b) return '';
    const when = b.updatedAt ? new Date(b.updatedAt).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' }) : '';
    const on = !!b.studentVisible;
    return `<li class="cb-embedded cb-board ${on ? '' : 'cb-item-off'}">
          <button type="button" class="cb-unit" data-board="${escapeAttr(m.id)}" title="Tafelbild dieser Klasse öffnen und weiterschreiben – das Dokument selbst bleibt unbeschriftet">✍️ Tafelbild</button>
          <span class="nb-meta">${when ? `zuletzt ${escapeHtml(when)}` : ''}</span>
          <button type="button" class="nb-status ${on ? 'on' : ''}" data-board-toggle="${escapeAttr(m.id)}"
            title="${on ? 'Die Schüler dieser Klasse sehen das Tafelbild (nur ansehen) – klicken zum Ausschalten' : 'Ausgeschaltet – klicken, damit die Schüler dieser Klasse das Tafelbild ansehen können'}">${on ? '●' : '○'}</button>
          <button type="button" class="nb-menu-btn" data-board-menu="${escapeAttr(m.id)}" title="Aktionen" aria-label="Aktionen">⋯</button></li>`;
  }

  /** Tafelbild im Stift-Editor: gespeichert nur für diese Klasse, nicht im Dokument. */
  async _openBoard(topicId, moduleId) {
    const classId = this._classId;
    const api = this.app.api;
    try {
      const [all, board] = await Promise.all([this.app.api.getTopicModules(topicId), this.app.api.getClassBoard(classId, moduleId)]);
      if (failed(board)) throw new Error(board?.message || 'Tafelbild nicht abrufbar');
      const modules = Array.isArray(all) ? all : [];
      const mod = modules.find((x) => x.id === moduleId);
      if (!mod) throw new Error('Das Dokument gibt es nicht mehr.');
      // Das erste Speichern legt das Tafelbild an – dann erscheint sein Eintrag im Baum.
      let listed = this._cb?.boards?.has(moduleId);
      const refresh = () => this._call(Promise.resolve({ success: true }));
      const { openDocumentInk } = await import('../ink/ink-open.js');
      await openDocumentInk({
        mode: 'teacher', mod, embedModule: (id) => modules.find((x) => x.id === id) || null,
        title: `✍️ Tafelbild ${this._cb?.className || ''} – ${mod.title || 'Dokument'}`,
        store: {
          label: `im Tafelbild der Klasse ${this._cb?.className || ''}`,
          load: async () => board.data || null,
          async save(data) {
            const res = await api.saveClassBoard(classId, moduleId, { data });
            const ok = !failed(res) && res?.success === true;
            if (ok && !listed) { listed = true; void refresh(); }
            return ok;
          },
        },
      });
    } catch (err) { this.app.showToast(`Tafelbild: ${err.message}`, 'error'); }
  }

  /** 🔑 Lehrerlösung im Stift-Editor – wie überall die Beschriftung am Dokument selbst. */
  async _openSolution(topicId, moduleId) {
    try {
      const all = await this.app.api.getTopicModules(topicId);
      const modules = Array.isArray(all) ? all : [];
      const mod = modules.find((x) => x.id === moduleId);
      if (!mod) throw new Error('Das Dokument gibt es nicht mehr.');
      const { openDocumentInk } = await import('../ink/ink-open.js');
      await openDocumentInk({ mode: 'teacher', mod, embedModule: (id) => modules.find((x) => x.id === id) || null, title: `🔑 Lehrerlösung – ${mod.title || 'Dokument'}` });
    } catch (err) { this.app.showToast(`Lehrerlösung: ${err.message}`, 'error'); }
  }

  /** 🔗 Quick-Link für Tafelbild bzw. Lösung – ohne Anmeldung, nur zum Ansehen. */
  _boardShare(kind, moduleId) {
    const on = kind === 'solution' ? this._cb?.solutions?.get(moduleId)?.studentVisible : this._cb?.boards?.get(moduleId)?.studentVisible;
    return this._shareDialog('board', moduleId, {
      request: (revoke) => this.app.api.shareClassBoard(this._classId, moduleId, { kind, ...(revoke ? { revoke: true } : {}) }),
      subtitle: 'Link öffnen – ohne Anmeldung, nur zum Ansehen',
      hint: `Ohne Anmeldung, nur zum Ansehen – auch für Schüler anderer Klassen, wenn du ihn weitergibst. Der Link gilt, solange ${kind === 'solution' ? 'die Lösung' : 'das Tafelbild'} hier ● an ist und du ihn nicht zurückziehst.${on ? '' : ' <strong>Gerade ist es ○ aus – der Link zeigt erst nach dem Einschalten etwas.</strong>'}`,
    });
  }

  /** ⬇ PDF über die Vorlage: das Dokument mit Tafelbild bzw. Lehrerlösung. */
  async _inkPdf(topicId, moduleId, kind) {
    const win = window.open('', '_blank'); // vor dem await, sonst blockt der Browser das Fenster
    try {
      const [all, ink] = await Promise.all([
        this.app.api.getTopicModules(topicId),
        kind === 'board' ? this.app.api.getClassBoard(this._classId, moduleId) : import('../ink/ink-open.js').then(({ teacherInkGet }) => teacherInkGet(moduleId)),
      ]);
      const mod = (Array.isArray(all) ? all : []).find((x) => x.id === moduleId);
      if (!mod) throw new Error('Das Dokument gibt es nicht mehr.');
      const { printWithInk } = await import('../ink/ink-open.js');
      await printWithInk(mod, ink?.data || null, win);
    } catch (err) {
      win?.close();
      this.app.showToast(`PDF: ${err.message}`, 'error');
    }
  }

  _solutionMenu(topicId, moduleId) {
    const hasBoard = this._cb?.boards?.has(moduleId);
    return [
      { label: '🔑 Öffnen', title: 'Gilt für alle Klassen', run: () => this._openSolution(topicId, moduleId) },
      ...(this._cb?.solutions?.get(moduleId)?.studentVisible ? [{ label: '🔗 Quick-Link (Link & QR)', title: 'Die Lösung ohne Anmeldung ansehen – gilt, solange sie hier ● an ist', run: () => this._boardShare('solution', moduleId) }] : []),
      { label: '⬇ Als PDF', title: 'Das Dokument mit der Lehrerlösung über die Vorlage drucken', run: () => this._inkPdf(topicId, moduleId, 'solution') },
      { label: '✍️ Als Start für das Tafelbild', title: 'Die Lehrerlösung in das Tafelbild dieser Klasse kopieren und weiterschreiben – die Lehrerlösung bleibt, wie sie ist', run: async () => {
        if (hasBoard && !(await this.app.appConfirm('Das bisherige Tafelbild dieser Klasse durch die Lehrerlösung ersetzen?'))) return;
        if (await this._call(this.app.api.boardFromSolution(this._classId, moduleId))) await this._openBoard(topicId, moduleId);
      } },
    ];
  }

  _boardMenu(topicId, moduleId, canEdit) {
    return [
      { label: '✍️ Öffnen und weiterschreiben', run: () => this._openBoard(topicId, moduleId) },
      { label: '🔗 Quick-Link (Link & QR)', title: 'Das Tafelbild ohne Anmeldung ansehen – gilt, solange es hier ● an ist', run: () => this._boardShare('board', moduleId) },
      { label: '⬇ Als PDF', title: 'Das Dokument mit dem Tafelbild über die Vorlage drucken', run: () => this._inkPdf(topicId, moduleId, 'board') },
      ...(canEdit ? [{ label: '🔑 Als Lehrerlösung übernehmen', title: 'Dieses Tafelbild wird die Beschriftung am Dokument – für alle Klassen, zum Freigeben je Klasse', run: async () => {
        if (this._cb?.solutions?.has(moduleId) && !(await this.app.appConfirm('Die bisherige Lehrerlösung durch dieses Tafelbild ersetzen? Sie gilt für alle Klassen.'))) return;
        if (await this._call(this.app.api.solutionFromBoard(this._classId, moduleId))) this.app.showToast('Als Lehrerlösung übernommen – in jeder Klasse mit ● freigeben.', 'success');
      } }] : []),
      { label: '🧽 Neues Tafelbild beginnen', title: 'Das bisherige Tafelbild dieser Klasse löschen und mit einer sauberen Tafel anfangen', run: async () => {
        if (!(await this.app.appConfirm('Das bisherige Tafelbild dieser Klasse löschen und mit einer sauberen Tafel anfangen? Das lässt sich nicht rückgängig machen.'))) return;
        if (await this._call(this.app.api.deleteClassBoard(this._classId, moduleId))) await this._openBoard(topicId, moduleId);
      } },
    ];
  }

  /** Link der Klassenarbeit dieser Klasse, der genau dieses Modul enthält – oder undefined. */
  _examLinkOf(moduleId) {
    return (this._cb?.links || []).find((l) => l.exam && (l.examModuleIds || []).includes(moduleId));
  }

  /** Hinweis an einer gesperrten Zeile: bei einer Klassenarbeit ihr Stand für die Schüler. */
  _examHint(m) {
    const ex = this._examLinkOf(m.id);
    if (!m.isExam && !ex) return 'nur für dich';
    if (!ex || ex.hiddenFromStudents) return 'Klassenarbeit – aus, auch über ihren Link kein Zugang';
    if (!ex.active) return 'Klassenarbeit – Link deaktiviert';
    const n = (ex.blockedStudentIds || []).length;
    return 'Klassenarbeit – an, Schüler kommen über ihren Link bzw. QR-Code hinein' + (n ? ` · ${n} gesperrt` : '');
  }

  /** ●/○, 📝 Link & QR und 🧪 Ausprobieren an einer Klassenarbeit im Baum. */
  _examControls(t, m) {
    const ex = this._examLinkOf(m.id);
    if (!m.isExam && !ex) return '';
    const on = !!ex && !ex.hiddenFromStudents;
    const title = on
      ? 'An: Schüler kommen über den Link bzw. QR-Code der Klassenarbeit hinein – klicken zum Ausschalten'
      : 'Aus: Niemand kommt hinein, auch nicht mit dem Link – klicken zum Einschalten';
    const ids = `data-exam-topic="${escapeAttr(t.topicId)}" data-exam-module="${escapeAttr(m.id)}"`;
    return `<button type="button" class="nb-status ${on ? 'on' : ''}" data-exam-visible="${on ? '1' : ''}" ${ids} title="${escapeAttr(title)}" aria-label="${escapeAttr(title)}">${on ? '●' : '○'}</button>
          <button type="button" class="nb-menu-btn" data-exam-menu ${ids} title="Klassenarbeit: Link & QR, Ausprobieren, Schüler sperren" aria-label="Aktionen">⋯</button>`;
  }

  /** Menüeinträge zu den Klassenarbeiten eines Lernthemas (bzw. aller Lernthemen einer Zuweisung). */
  _examMenuItems(topics) {
    const exams = topics.flatMap((t) => (t.lockedModules || []).filter((m) => m.isExam || this._examLinkOf(m.id)).map((m) => ({ t, m })));
    const label = (text, m) => (exams.length > 1 ? `${text} – ${m.title}` : text);
    return exams.flatMap(({ t, m }) => [
      { label: label('🧪 Klassenarbeit ausprobieren', m), title: 'Selbst schreiben, als 🧪 Vorschau in einem neuen Tab – zählt nicht, beliebig oft', run: () => this._examTry(t.topicId, m.id) },
      { label: label('📝 Klassenarbeit: Link & QR', m), title: 'Eigener Link der Klassenarbeit – Schüler kommen erst mit ● hinein', run: () => this._examShare(t.topicId, m.id) },
      { label: label(`🚫 Schüler sperren${this._blockedCount(m.id)}`, m), title: 'Einzelne Schüler (z. B. krank am Termin) sehen die Klassenarbeit nicht – ihr übriges Material schon', run: async () => {
        const ex = await this._examLinkFor(t.topicId, m.id);
        if (ex) await this._examBlockDialog(ex);
      } },
    ]);
  }

  _blockedCount(moduleId) {
    const n = (this._examLinkOf(moduleId)?.blockedStudentIds || []).length;
    return n ? ` (${n})` : '';
  }

  /** 🚫 Schüler wählen, die diese Klassenarbeit nicht sehen und nicht starten (z. B. krank – Nachschreiben durch Entsperren). */
  async _examBlockDialog(ex) {
    const klasse = await this.app.api.getClass(this._classId);
    if (failed(klasse)) { this.app.showToast('Fehler: ' + (klasse?.message || 'Klasse nicht abrufbar'), 'error'); return; }
    const students = (klasse.students || []).filter((s) => s.status !== 'pending')
      .sort((a, b) => `${a.lastName} ${a.firstName}`.localeCompare(`${b.lastName} ${b.firstName}`, 'de'));
    const blocked = new Set(ex.blockedStudentIds || []);
    const chosen = await new Promise((resolve) => {
      const overlay = document.createElement('div');
      overlay.className = 'confirm-overlay';
      overlay.innerHTML = `<form class="import-modules-card cb-picker" role="dialog" aria-modal="true">
        <h3>🚫 Schüler sperren – ${escapeHtml(ex.name || 'Klassenarbeit')}</h3>
        <p class="hint">Angehakte Schüler sehen diese Klassenarbeit nicht und kommen auch mit dem Link nicht hinein, z. B. wenn sie am Termin
          krank sind. Ihr übriges Klassennotizbuch bleibt sichtbar. Zum Nachschreiben den Haken wieder entfernen.</p>
        <ul class="cb-picker-list">${students.map((s) => `<li><label class="cb-picker-row">
          <input type="checkbox" value="${escapeAttr(s.id)}" ${blocked.has(s.id) ? 'checked' : ''}> ${escapeHtml(`${s.lastName ? s.lastName + ', ' : ''}${s.firstName}`)}</label></li>`).join('')
          || '<li class="hint">Die Klasse hat noch keine Schüler.</li>'}</ul>
        <div class="confirm-actions"><button type="submit" class="btn btn-primary">Speichern</button>
          <button type="button" class="btn btn-secondary cb-picker-cancel">Abbrechen</button></div>
      </form>`;
      document.body.appendChild(overlay);
      const done = (v) => { overlay.remove(); resolve(v); };
      overlay.querySelector('.cb-picker-cancel').addEventListener('click', () => done(null));
      overlay.querySelector('form').addEventListener('submit', (e) => {
        e.preventDefault();
        done([...overlay.querySelectorAll('input[type=checkbox]:checked')].map((c) => c.value));
      });
    });
    if (!chosen) return;
    // Gesperrte, die nicht (mehr) in der Liste stehen, bleiben gesperrt.
    const known = new Set(students.map((s) => s.id));
    const ids = [...chosen, ...[...blocked].filter((id) => !known.has(id))];
    if (await this._call(this.app.api.setClassbookExamBlocked(this._classId, ex.id, ids))) {
      this.app.showToast(ids.length ? `${ids.length} Schüler für diese Klassenarbeit gesperrt.` : 'Niemand mehr gesperrt.', 'success');
    }
  }

  /** Link der Klassenarbeit dieser Klasse für ein Modul – angelegt, wenn es noch keinen gibt. */
  async _examLinkFor(topicId, moduleId) {
    const known = this._examLinkOf(moduleId);
    if (known) return known;
    const res = await this.app.api.classbookExamLink(this._classId, topicId, moduleId);
    if (failed(res) || !res?.linkId) { this.app.showToast('Fehler: ' + (res?.message || 'Link nicht angelegt'), 'error'); return null; }
    return { id: res.linkId, name: res.name, active: res.active, hiddenFromStudents: res.hiddenFromStudents, hasExamLink: res.hasExamLink, blockedStudentIds: res.blockedStudentIds || [] };
  }

  /**
   * 📝 Als Klassenarbeit: ein Teil des Klassennotizbuchs (`{ nodeId }`, `{ linkId }`, `{ topicId }` oder
   * `{ topicId, moduleId }`) bekommt einen eigenen Link der Klassenarbeit – für Schüler noch aus (○).
   */
  async _examFrom(part, title) {
    const res = await this.app.api.classbookExamFor(this._classId, part);
    if (failed(res) || !res?.linkId) { this.app.showToast('Fehler: ' + (res?.message || 'Klassenarbeit nicht angelegt'), 'error'); return; }
    this.app.showToast(`📝 „${res.name || title}“ ist als Klassenarbeit eingetragen – noch aus (○). Unter 📝 Klassenarbeiten einschalten, Link & QR, Ausprobieren.`, 'success');
    await this._classbook(true);
    this._switch('exams');
  }

  async _examShare(topicId, moduleId) {
    const ex = await this._examLinkFor(topicId, moduleId);
    if (!ex) return;
    await this.app.linksView._openShareDialog({ id: ex.id, name: ex.name }, 'exam');
    await this._call(Promise.resolve({ success: true }));
  }

  async _examTry(topicId, moduleId) {
    const win = window.open('', '_blank'); // vor dem await, sonst blockt der Browser das Fenster
    if (!win) { this.app.showToast('Der Browser hat den neuen Tab blockiert. Bitte Pop-ups für diese Seite erlauben.', 'error'); return; }
    const ex = await this._examLinkFor(topicId, moduleId);
    const res = ex ? await this.app.api.tryClassbookExam(this._classId, ex.id).catch((err) => ({ message: err.message })) : null;
    if (!res || failed(res) || !res.token) {
      win.close();
      if (res) this.app.showToast('Fehler: ' + (res?.message || 'Ausprobieren nicht möglich'), 'error');
      return;
    }
    win.location.href = `/schueler/?k=${encodeURIComponent(res.token)}#preview=${encodeURIComponent(res.ticket)}&exam=${encodeURIComponent(res.linkId)}`;
    await this._call(Promise.resolve({ success: true }));
  }

  _bindExamControls(out) {
    out.querySelectorAll('[data-exam-menu]').forEach((btn) => {
      const open = (e) => {
        e.preventDefault();
        e.stopPropagation();
        const { examTopic: t, examModule: m } = btn.dataset;
        this._menu([
          { label: '🧪 Ausprobieren', title: 'Selbst schreiben, als 🧪 Vorschau in einem neuen Tab – zählt nicht, beliebig oft', run: () => this._examTry(t, m) },
          { label: '📝 Link & QR', title: 'Eigener Link der Klassenarbeit – Schüler kommen erst mit ● hinein', run: () => this._examShare(t, m) },
          { label: `🚫 Schüler sperren${this._blockedCount(m)}`, title: 'Einzelne Schüler (z. B. krank am Termin) sehen die Klassenarbeit nicht – ihr übriges Material schon', run: async () => {
            const ex = await this._examLinkFor(t, m);
            if (ex) await this._examBlockDialog(ex);
          } },
        ], btn);
      };
      btn.addEventListener('click', open);
      btn.closest('li')?.addEventListener('contextmenu', open);
    });
    out.querySelectorAll('[data-exam-visible]').forEach((btn) => btn.addEventListener('click', async (e) => {
      e.preventDefault();
      const ex = await this._examLinkFor(btn.dataset.examTopic, btn.dataset.examModule);
      if (!ex) return;
      const visible = !btn.dataset.examVisible;
      const res = await this._call(this.app.api.setClassbookExamVisible(this._classId, ex.id, visible));
      if (res) this.app.showToast(visible
        ? (ex.hasExamLink ? 'Die Schüler sehen die Klassenarbeit jetzt.' : 'An – die Schüler sehen sie, sobald du ihren Link mit 📝 Link & QR erzeugt hast.')
        : 'Aus – die Schüler sehen die Klassenarbeit nicht mehr.', 'success');
    }));
  }

  /** Unter 📄 bzw. 🧩: Steht in der Zuweisung etwas davon? Ein neues, leeres Lernthema bleibt unter 📄 sichtbar. */
  _linkInView(link) {
    if (this._cbView === 'all' || !link.available) return true;
    const mods = link.available.flatMap((t) => [...t.modules, ...(t.foreign || [])]);
    if (this._cbView === 'docs') return !mods.length || mods.some(isDocLike);
    return mods.some((m) => !isDocLike(m));
  }

  /** Platz für das Ergebnis eines Moduls im Baum – gefüllt von _fillResults. */
  _resSlot(link, moduleId) {
    return `<span class="cb-res" data-res-link="${escapeAttr(link.id)}" data-res-module="${escapeAttr(moduleId)}"></span>`;
  }

  /** Ergebnisübersicht der Klasse, einmal je Klasse geladen (wird mit der Klasse neu geholt). */
  async _overview(force = false) {
    const classId = this._classId;
    if (!force && this._ov?.classId === classId) return this._ov.data;
    const data = await this.app.api.getClassbookOverview(classId);
    if (failed(data)) throw new Error(data?.message || 'Ergebnisse nicht abrufbar');
    if (classId === this._classId) this._ov = { classId, data };
    return data;
  }

  /**
   * Im Baum der Inhaltsübersicht je Modul: wie viele Schüler es bearbeitet haben und Ø ihres besten
   * Ergebnisses – über diese Zuweisung. Klick öffnet 📊 Je Zuweisung an dieser Stelle.
   */
  async _fillResults(out) {
    const slots = [...out.querySelectorAll('.cb-res[data-res-link]')];
    if (!slots.length) return;
    let data;
    try { data = await this._overview(true); } catch (_) { return; }
    if (!out.isConnected) return;
    const students = data.students.filter((s) => !s.pending);
    for (const slot of slots) {
      const l = data.links.find((x) => x.id === slot.dataset.resLink);
      const unit = l?.units.find((u) => u.id === slot.dataset.resModule);
      if (!unit || !students.length) continue;
      const cells = students.map((s) => l.cells[s.id]?.[unit.id]).filter((c) => c && (c.done || c.work));
      if (!cells.length) continue;
      const scored = cells.map((c) => c.pct).filter((p) => typeof p === 'number');
      const avgPct = scored.length ? Math.round(scored.reduce((a, b) => a + b, 0) / scored.length) : null;
      slot.innerHTML = `<button type="button" class="cb-res-btn" title="${escapeAttr(`${cells.length} von ${students.length} Schülern haben das bearbeitet${avgPct !== null ? `, Ø bestes Ergebnis ${avgPct} %` : ''} (über diese Zuweisung) – klicken für die Übersicht`)}">📊 ${cells.length}/${students.length}${avgPct !== null ? ` · <span class="result-score ${pctClass(avgPct)}">Ø ${avgPct} %</span>` : ''}</button>`;
      slot.querySelector('button').addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this._overviewLink = l.id;
        this._overviewSub = 'links';
        this._switch('overview');
      });
    }
  }

  /** 📍 im Baum dort, wo der Merker steht (Bereich, Abschnitt, Zuweisung, Lernthema, ganz vorn). */
  _markBadge() {
    return '<button type="button" class="cb-mark on" data-unmark title="Hier ist die Klasse gerade – klicken zum Entfernen" aria-label="Merker entfernen">📍</button>';
  }

  /** 📍 Merker setzen – auf jeder Ebene (siehe setClassbookMarker), aus den ⋯-Menüs und dem Buch-Button. */
  _setMarker(anchor) {
    return this._call(this.app.api.setClassbookMarker(this._classId, anchor));
  }

  _bindMarker(out) {
    out.querySelectorAll('[data-mark], [data-unmark]').forEach((btn) => btn.addEventListener('click', (e) => {
      e.preventDefault();
      const off = btn.hasAttribute('data-unmark') || btn.classList.contains('on');
      if (off) { void this._setMarker({}); return; }
      const linkId = btn.closest('[data-link]').dataset.link;
      const topicId = btn.closest('[data-topic]').dataset.topic;
      void this._setMarker({ level: 'module', linkId, topicId, moduleId: btn.dataset.mark });
    }));
  }

  /** Wo der Merker steht – auf jeder Ebene: Text für die Merker-Leiste, ggf. die Zuweisung zum Aufklappen. */
  _markerInfo(cb) {
    const mk = cb.marker;
    if (!mk) return null;
    if (mk.level === 'root') return { label: 'ganz vorn im Klassennotizbuch' };
    if (mk.level === 'node') {
      const node = cb.nodes.find((n) => n.id === mk.nodeId);
      return { label: node ? `${node.kind === 'section' ? 'Abschnitt' : 'Bereich'} „${node.title}“` : 'einem Bereich, der nicht mehr existiert' };
    }
    const link = cb.links.find((l) => l.id === mk.linkId);
    if (!link) return { label: 'einer Zuweisung, die nicht mehr existiert' };
    if (mk.level === 'link') return { label: link.name, linkId: link.id };
    const topic = link.available.find((t) => t.topicId === mk.topicId);
    if (mk.level === 'topic') return { label: topic ? `${link.name} → „${topic.title}“` : link.name, linkId: link.id };
    const mod = topic?.modules.find((m) => m.id === mk.moduleId);
    return mod
      ? { label: mod.title || 'Modul', hint: `(${link.name})${mod.enabled && link.active ? '' : ' – für die Schüler gerade ausgeschaltet'}`, linkId: link.id }
      : { label: 'einem Modul, das nicht mehr existiert' };
  }

  _bindToggles(out) {
    this._bindExamControls(out);
    out.querySelectorAll('[data-switch-links]').forEach((btn) => btn.addEventListener('click', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      const ids = btn.dataset.switchLinks.split(',').filter(Boolean);
      const res = await this.app.api.setClassbookLinks(this._classId, ids, btn.dataset.state !== 'on');
      if (failed(res)) { this.app.showToast('Fehler: ' + (res?.message || '?'), 'error'); return; }
      this._openLinks = new Set([...out.querySelectorAll('details[data-link][open]')].map((d) => d.dataset.link));
      await this._classbook(true);
      this._render();
    }));
    out.querySelectorAll('[data-release]').forEach((btn) => btn.addEventListener('click', async (e) => {
      e.preventDefault();
      const linkId = btn.closest('[data-link]').dataset.link;
      const res = await this.app.api.setClassbookRelease(this._classId, linkId, btn.dataset.release, !btn.dataset.on);
      if (failed(res)) { this.app.showToast('Fehler: ' + (res?.message || '?'), 'error'); return; }
      this.app.showToast(res.on ? 'Diese Klasse sieht es jetzt.' : 'Wieder gesperrt.', 'success');
      this._openLinks = new Set([...out.querySelectorAll('details[data-link][open]')].map((d) => d.dataset.link));
      await this._classbook(true);
      this._render();
    }));
    out.querySelectorAll('[data-solution]').forEach((btn) => btn.addEventListener('click', async (e) => {
      e.preventDefault();
      const linkId = btn.closest('[data-link]').dataset.link;
      const res = await this.app.api.setClassbookSolutions(this._classId, linkId, btn.dataset.solution, !btn.dataset.on);
      if (failed(res)) { this.app.showToast('Fehler: ' + (res?.message || '?'), 'error'); return; }
      this.app.showToast(res.on ? 'Die Schüler dieser Klasse sehen jetzt die Lösungen.' : 'Lösungen wieder verborgen.', 'success');
      this._openLinks = new Set([...out.querySelectorAll('details[data-link][open]')].map((d) => d.dataset.link));
      await this._classbook(true);
      this._render();
    }));
    out.querySelectorAll('[data-toggle-topic], [data-toggle-module]').forEach((btn) => btn.addEventListener('click', async (e) => {
      e.preventDefault();
      const linkId = btn.closest('[data-link]').dataset.link;
      const topicId = btn.closest('[data-topic]').dataset.topic;
      const res = await this.app.api.setClassbookItem(this._classId, linkId, {
        topicId, moduleId: btn.dataset.toggleModule || undefined, enabled: !btn.classList.contains('on'),
      });
      if (failed(res)) { this.app.showToast('Fehler: ' + (res?.message || '?'), 'error'); return; }
      this._openLinks = new Set([...out.querySelectorAll('details[data-link][open]')].map((d) => d.dataset.link));
      await this._classbook(true);
      this._render();
    }));
  }

  // ---- 📋 Inhaltsübersicht ----

  _renderContent() {
    this._section('content', (cb, out) => {
      // Zuweisungen mit Übungsmodus und klasseneigene Lernthemen (auch noch ohne Module).
      const links = cb.links.filter((l) => (l.practice.length || l.classTopicId) && l.inTree !== false);
      // Unter 🧩 Quizze nur Zuweisungen mit Quizzen (leere Zweige fallen weg).
      const shown = links.filter((l) => this._linkInView(l));
      const mk = this._markerInfo(cb);
      if (mk?.linkId) (this._openLinks ||= new Set()).add(mk.linkId);
      out.innerHTML = `
        ${cb.studentHidden ? `<div class="cb-veiled-bar">🙈 <strong>Das ganze Klassennotizbuch ist für Schüler ausgeblendet</strong>
            <span class="hint">– sie sehen nur eine laufende Klassenarbeit bzw. die Quiz-Arena. Die Module bleiben, wie sie sind.</span>
            <button type="button" class="btn btn-primary btn-sm" data-veil-book="">👁 Wieder einblenden</button></div>` : ''}
        <div class="cr-works-bar">
          <span class="nb-view-tabs" role="group" aria-label="Ansicht">${[['docs', '📄 Dokumente', 'Nur Dokumente und Anhänge – die Quizze eines Dokuments stehen darunter'],
            ['quizzes', '🧩 Quizze', 'Nur Quizze, Übungen und Apps – Zuweisungen ohne Quiz sind ausgeblendet'], ['all', 'Alles', 'Alle Module']]
            .map(([v, label, title]) => `<button type="button" data-cb-view="${v}" class="${this._cbView === v ? 'active' : ''}" aria-pressed="${this._cbView === v}" title="${escapeAttr(title)}">${label}</button>`).join('')}</span>
          ${links.length ? `<span class="cb-all-switch">${this._groupSwitch(this._stateOf(links), `data-switch-links="${escapeAttr(links.map((l) => l.id).join(','))}"`, 'diesem Klassennotizbuch')} Alles</span>` : ''}
          <button type="button" class="btn btn-primary btn-sm" data-add="assign" title="Lernthema, Abschnitt, Bereich oder Book aus deinem Notizbuch – als Verweis">➕ Aus dem Notizbuch</button>
          ${cb.plan
            ? '<button type="button" class="btn btn-secondary btn-sm" data-arrange title="Lernthemen aus dem Plan an ihre Stelle im Plan, die übrigen wie im Notizbuch. Inhalte, Links und An/Aus bleiben.">🌳 Wie im Plan ordnen</button>'
            : '<button type="button" class="btn btn-secondary btn-sm" data-arrange title="Einträge an ihren Platz wie im Notizbuch verschieben und sortieren. Inhalte, Links und An/Aus bleiben.">🌳 Wie im Notizbuch ordnen</button>'}
          <button type="button" class="btn btn-secondary btn-sm" data-preview title="Das Klassennotizbuch aus Schülersicht in einem neuen Tab: Quizze und Dokumente ausprobieren, Ergebnisse erscheinen hier als 🧪">👁 Vorschau</button>
          <button type="button" class="btn btn-secondary btn-sm" data-preview-reset title="Ergebnisse, Blätter und Stand der Vorschau in dieser Klasse löschen">🧹 Vorschau zurücksetzen</button>
          <button type="button" class="btn btn-secondary btn-sm" data-onenote-export title="Als OneNote-Abschnitte (.one): je Dokument eine Seite mit QR-Code, Link und Ausdruck samt klickbaren Quiz-Links – ohne Klassenarbeiten">🟪 Für OneNote</button>
          <button type="button" class="btn btn-secondary btn-sm" data-mark-root title="Schüler springen zum ersten Modul im ganzen Klassennotizbuch – „Weiter“ führt durch alle weiteren">📍 Ganz vorn</button>
          ${cb.studentHidden ? '' : '<button type="button" class="btn btn-secondary btn-sm" data-veil-book="1" title="Schüler sehen das Klassennotizbuch vorübergehend nicht (außer Klassenarbeit und Quiz-Arena) – die Module bleiben ein- bzw. ausgeschaltet">🙈 Für Schüler ausblenden</button>'}
        </div>
        <p class="hint">Die Schüler sehen diesen Baum über den <a href="#" id="cbToSettings">Klassenbuch-Link</a>. Einträge verweisen aufs Notizbuch
          (Änderungen dort gelten sofort), außer mit „nur diese Klasse“. ● / ○ schaltet Lernthemen und Module ein und aus –
          was später dazukommt, ist zunächst aus. 👁 / 🙈 blendet ein Lernthema, einen Bereich oder Abschnitt für Schüler aus (auch Link und QR-Code sind dann gesperrt), ohne die Module
          zu schalten. Aktionen über ⋯ oder Rechtsklick – auf eine freie Stelle im Baum für neue Bereiche, Abschnitte und Lernthemen.</p>
        <div class="cb-tree">${cb.marker?.level === 'root' ? `<div class="cb-book-mark cb-marked">${this._markBadge()} 📒 <strong>${escapeHtml(cb.className)}</strong> <span class="hint">ganz vorn im Klassennotizbuch</span></div>` : ''}${shown.length || (cb.nodes.length && this._cbView !== 'quizzes') ? this._level(cb, shown, null)
          : this._cbView === 'quizzes' && links.length ? '<div class="empty-state"><span class="empty-icon">🧩</span><p>In den Zuweisungen dieser Klasse steckt noch kein Quiz.</p></div>'
          : `<div class="empty-state"><span class="empty-icon">📋</span>
              <p>Noch leer. Weise aus deinem Notizbuch Lernthemen oder ganze Bereiche zu (<strong>➕ Aus dem Notizbuch</strong>).
                Eigene Lernthemen, Bereiche und Abschnitte: Rechtsklick hier in den Baum.</p></div>`}</div>`;
      out.querySelector('#cbToSettings')?.addEventListener('click', (e) => { e.preventDefault(); this._switch('settings'); });
      out.querySelectorAll('[data-cb-view]').forEach((btn) => btn.addEventListener('click', () => {
        this._cbView = btn.dataset.cbView;
        savePref('lm_cb_view', this._cbView);
        this._openLinks = new Set([...out.querySelectorAll('details[data-link][open]')].map((d) => d.dataset.link));
        this._render();
      }));
      void this._fillResults(out);
      out.querySelectorAll('[data-add]').forEach((btn) => btn.addEventListener('click', () => this._add(btn.dataset.add, null)));
      out.querySelector('[data-arrange]')?.addEventListener('click', () => this._arrange());
      out.querySelector('[data-preview]')?.addEventListener('click', () => this._openPreview());
      out.querySelector('[data-preview-reset]')?.addEventListener('click', () => this._resetPreview());
      out.querySelector('[data-onenote-export]')?.addEventListener('click', async () => {
        const { openClassbookOneNoteExport } = await import('./onenote-export.js');
        await openClassbookOneNoteExport(this.app, this._classId);
      });
      out.querySelector('[data-mark-root]')?.addEventListener('click', () => this._setMarker({ level: 'root' }));
      out.querySelectorAll('[data-node-menu]').forEach((btn) => btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const node = cb.nodes.find((n) => n.id === btn.closest('[data-node]').dataset.node);
        this._menu(this._nodeMenu(cb, node), btn);
      }));
      out.querySelectorAll('[data-entry-menu]').forEach((btn) => btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const link = cb.links.find((l) => l.id === btn.closest('[data-link]').dataset.link);
        this._menu(this._entryMenu(cb, link), btn);
      }));
      // Rechtsklick auf die Zeile eines Bereichs, Abschnitts oder Lernthemas: dasselbe Menü wie ⋯.
      out.querySelectorAll('details[data-node] > summary, details[data-link] > summary').forEach((sum) => sum.addEventListener('contextmenu', (e) => {
        const btn = sum.querySelector(':scope > [data-node-menu], :scope > [data-entry-menu]');
        if (!btn) return;
        e.preventDefault();
        btn.click();
      }));
      // Rechtsklick auf eine freie Stelle im Baum: Neues auf oberster Ebene (in Bereichen über deren ⋯).
      out.querySelector('.cb-tree')?.addEventListener('contextmenu', (e) => {
        if (e.target.closest('summary, .cb-units > li, .cb-topic-title, button, a')) return;
        e.preventDefault();
        const at = { getBoundingClientRect: () => ({ left: e.clientX, right: e.clientX + 240, top: e.clientY, bottom: e.clientY }) };
        this._menu([
          { label: '➕ Neuer Bereich', run: () => this._add('area', null) },
          { label: '➕ Neuer Abschnitt', run: () => this._add('section', null) },
          { label: '➕ Neues Lernthema', title: 'Lernthema nur für diese Klasse, z. B. Aufgaben oder Dokumente', run: () => this._add('topic', null) },
          '-',
          { label: '➕ Aus dem Notizbuch …', run: () => this._add('assign', null) },
        ], at);
      });
      this._bindDrag(out, cb, links);
      out.querySelectorAll('details[data-node]').forEach((d) => d.addEventListener('toggle', () => {
        (this._closedNodes ||= new Set())[d.open ? 'delete' : 'add'](d.dataset.node);
      }));
      out.querySelectorAll('[data-open-module]').forEach((btn) => btn.addEventListener('click', (e) => {
        e.preventDefault();
        const link = cb.links.find((l) => l.id === btn.closest('[data-link]').dataset.link);
        const topicId = btn.closest('[data-topic]').dataset.topic;
        const t = link?.available?.find((x) => x.topicId === topicId);
        const m = t?.modules.find((x) => x.id === btn.dataset.openModule);
        // Rechts in der Vorschau – außer bei Quizzen aus anderen Lernthemen („aus: …“) oder zugeklappter Vorschau.
        if (this._preview.open && t && m && !btn.closest('.cb-foreign')) {
          this._previewLink = link.id;
          const notes = m.enabled ? [] : ['○ In dieser Klasse ausgeschaltet – die Schüler sehen es nicht.'];
          void this._preview.showModule({ id: t.topicId, title: t.title, isOwn: !!t.canEdit, selected: !t.notebookOff, modules: t.modules }, m, { notes });
          return;
        }
        const own = link?.classTopicId === topicId;
        this.app.modulesView.openFrom('teacher-class-results', topicId, { id: btn.dataset.openModule }, own ? 'edit' : 'preview');
      }));
      // Klick auf den Titel eines Lernthemas: rechts die Übersicht seiner Module (wie im Lernnotizbuch) –
      // mit ⛶ Vollbild durch alles, was die Klasse sieht. Auf- und Zuklappen bleibt.
      out.querySelectorAll('summary[data-topic] span.cb-row-title, .cb-topic-title .cb-row-title').forEach((el) => el.addEventListener('click', () => {
        if (!this._preview.open) return;
        const link = cb.links.find((l) => l.id === el.closest('[data-link]')?.dataset.link);
        const t = link?.available?.find((x) => x.topicId === el.closest('[data-topic]')?.dataset.topic);
        if (!t) return;
        this._previewLink = link.id;
        this._preview.showTopic({
          id: t.topicId, title: t.title, isOwn: !!t.canEdit, selected: !!t.enabled && !t.notebookOff,
          modules: (t.modules || []).map((m, i) => ({ ...m, orderIndex: i, moduleSelected: m.enabled })),
        });
      }));
      this._markCurrent();
      // ⋯ oder Rechtsklick an Lernthema und Modul: Bearbeiten (auch das Original im Notizbuch), Vorschau, Tags.
      const itemMenu = (el, anchor) => {
        const link = cb.links.find((l) => l.id === el.closest('[data-link]').dataset.link);
        const topic = link?.available.find((t) => t.topicId === el.closest('[data-topic]').dataset.topic);
        if (!topic) return;
        const modId = el.closest('li')?.querySelector('[data-module-menu]')?.dataset.moduleMenu;
        const mod = modId && topic.modules.find((m) => m.id === modId);
        this._menu(mod ? this._moduleMenu(link, topic, mod) : this._topicMenu(link, topic), anchor);
      };
      const boardTopic = (el) => el.closest('[data-topic]')?.dataset.topic;
      out.querySelectorAll('[data-board]').forEach((btn) => btn.addEventListener('click', (e) => {
        e.preventDefault();
        void this._openBoard(boardTopic(btn), btn.dataset.board);
      }));
      const topicCanEdit = (el) => {
        const link = cb.links.find((l) => l.id === el.closest('[data-link]')?.dataset.link);
        return !!link?.available?.find((t) => t.topicId === boardTopic(el))?.canEdit;
      };
      out.querySelectorAll('[data-board-menu]').forEach((btn) => btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this._menu(this._boardMenu(boardTopic(btn), btn.dataset.boardMenu, topicCanEdit(btn)), btn);
      }));
      out.querySelectorAll('[data-solution-ink]').forEach((btn) => btn.addEventListener('click', (e) => {
        e.preventDefault();
        void this._openSolution(boardTopic(btn), btn.dataset.solutionInk);
      }));
      out.querySelectorAll('[data-solution-menu]').forEach((btn) => btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this._menu(this._solutionMenu(boardTopic(btn), btn.dataset.solutionMenu), btn);
      }));
      out.querySelectorAll('[data-solution-toggle]').forEach((btn) => btn.addEventListener('click', async (e) => {
        e.preventDefault();
        const on = !btn.classList.contains('on');
        const res = await this._call(this.app.api.setClassSolution(this._classId, btn.dataset.solutionToggle, on));
        if (res) this.app.showToast(on ? 'Die Schüler dieser Klasse sehen jetzt die Lehrerlösung.' : 'Lehrerlösung für die Schüler ausgeschaltet.', 'success');
      }));
      out.querySelectorAll('[data-board-toggle]').forEach((btn) => btn.addEventListener('click', async (e) => {
        e.preventDefault();
        const on = !btn.classList.contains('on');
        const res = await this._call(this.app.api.saveClassBoard(this._classId, btn.dataset.boardToggle, { studentVisible: on }));
        if (res) this.app.showToast(on ? 'Die Schüler dieser Klasse sehen das Tafelbild jetzt.' : 'Tafelbild für die Schüler ausgeschaltet.', 'success');
      }));
      out.querySelectorAll('[data-module-menu], [data-topic-menu]').forEach((btn) => btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        itemMenu(btn, btn);
      }));
      out.querySelectorAll('.cb-units > li, .cb-topic-title').forEach((row) => row.addEventListener('contextmenu', (e) => {
        if (!row.querySelector('[data-module-menu], [data-topic-menu]')) return;
        e.preventDefault();
        itemMenu(row, row.querySelector('[data-module-menu], [data-topic-menu]'));
      }));
      out.querySelectorAll('[data-live]').forEach((btn) => btn.addEventListener('click', () => {
        this._liveLink = btn.closest('[data-link]').dataset.link;
        this._switch('live');
      }));
      out.querySelectorAll('[data-overview]').forEach((btn) => btn.addEventListener('click', () => {
        this._overviewLink = btn.closest('[data-link]').dataset.link;
        this._overviewSub = 'links';
        this._switch('overview');
      }));
      this._bindActive(out);
      this._bindToggles(out);
      this._bindMarker(out);
      out.querySelectorAll('[data-veil-node]').forEach((btn) => btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation(); // nicht auf- und zuklappen
        void this._setVeil({ type: 'node', id: btn.dataset.veilNode, hidden: !btn.dataset.hidden });
      }));
      out.querySelectorAll('[data-veil-book]').forEach((btn) => btn.addEventListener('click', () => {
        void this._setVeil({ type: 'book', hidden: !!btn.dataset.veilBook });
      }));
      scrollIntoOwnView(out.querySelector('.cb-marked'));
    });
  }

  /**
   * Ziehen und Ablegen wie im Notizbuch: Bereiche, Abschnitte und Lernthemen
   * an der Kopfzeile fassen. Oberes/unteres Viertel einer Zeile: davor bzw.
   * dahinter, Mitte eines Bereichs/Abschnitts: hinein.
   */
  _bindDrag(out, cb, links) {
    let drag = null; // { type: 'node'|'entry', id }
    const parentOf = (type, id) => (type === 'node' ? cb.nodes.find((n) => n.id === id)?.parentId : links.find((l) => l.id === id)?.nodeId) ?? null;
    const siblings = (type, parentId) => (type === 'node'
      ? cb.nodes.filter((n) => (n.parentId ?? null) === parentId).sort((a, b) => a.orderIndex - b.orderIndex)
      : links.filter((l) => (l.nodeId ?? null) === parentId).sort((a, b) => a.order - b.order)).map((x) => x.id);
    const targetOf = (sum) => {
      const d = sum.parentElement;
      return d.dataset.node ? { type: 'node', id: d.dataset.node } : { type: 'entry', id: d.dataset.link };
    };
    const clear = () => out.querySelectorAll('.nb-drop-into, .nb-drop-before, .nb-drop-after').forEach((el) => el.classList.remove('nb-drop-into', 'nb-drop-before', 'nb-drop-after'));
    /** Wohin es fällt: { zone, parentId, index } – oder null, wenn es dort nicht hingehört. */
    const placeFor = (sum, e) => {
      const t = targetOf(sum);
      if (!drag || (t.type === drag.type && t.id === drag.id)) return null;
      const r = sum.getBoundingClientRect();
      const f = (e.clientY - r.top) / r.height;
      const zone = t.type === 'node' && f > 0.25 && f < 0.75 ? 'into' : f < 0.5 ? 'before' : 'after';
      const sectionAt = (id) => !!id && cb.nodes.find((n) => n.id === id)?.kind === 'section';
      if (zone === 'into') {
        // Ein Abschnitt enthält nur Lernthemen (in sich selbst prüft der Server).
        if (drag.type === 'node' && sectionAt(t.id)) return null;
        return { zone, parentId: t.id, index: null };
      }
      const parentId = parentOf(t.type, t.id);
      if (drag.type === 'node' && sectionAt(parentId)) return null;
      if (t.type !== drag.type) {
        // Bereiche stehen vor den Lernthemen: Ein Lernthema an einem Bereich kommt an den Anfang, ein Bereich an einem Lernthema ans Ende.
        return { zone, parentId, index: drag.type === 'entry' ? 0 : null };
      }
      const rest = siblings(t.type, parentId).filter((id) => id !== drag.id);
      const at = rest.indexOf(t.id);
      return { zone, parentId, index: zone === 'after' ? at + 1 : at };
    };
    out.querySelectorAll('details[data-node] > summary, details[data-link] > summary').forEach((sum) => {
      sum.draggable = true;
      sum.addEventListener('dragstart', (e) => {
        e.stopPropagation();
        drag = targetOf(sum);
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', drag.id);
        sum.classList.add('cb-dragging');
      });
      sum.addEventListener('dragend', () => { drag = null; sum.classList.remove('cb-dragging'); clear(); });
      sum.addEventListener('dragover', (e) => {
        const place = placeFor(sum, e);
        if (!place) return;
        e.preventDefault();
        e.stopPropagation();
        clear();
        sum.classList.add(`nb-drop-${place.zone}`);
      });
      sum.addEventListener('dragleave', () => sum.classList.remove('nb-drop-into', 'nb-drop-before', 'nb-drop-after'));
      sum.addEventListener('drop', async (e) => {
        const place = placeFor(sum, e);
        clear();
        if (!place) return;
        e.preventDefault();
        e.stopPropagation();
        const item = drag;
        drag = null;
        if (place.zone === 'into') this._closedNodes?.delete(place.parentId);
        await this._call(this.app.api.moveInClassbook(this._classId, { type: item.type, id: item.id, parentId: place.parentId, index: place.index }));
      });
    });
  }

  /** Eine Ebene des Baums: erst Bereiche/Abschnitte, dann die Lernthemen darin. */
  /** 👁 / 🙈 an einem Bereich oder Abschnitt: für Schüler ein- bzw. ausblenden, ohne die Module zu schalten. */
  _veilButton(n) {
    const what = n.kind === 'section' ? 'Abschnitt' : 'Bereich';
    return `<button type="button" class="cb-eye ${n.studentHidden ? 'off' : ''}" data-veil-node="${escapeAttr(n.id)}" data-hidden="${n.studentHidden ? '1' : ''}"
      title="${n.studentHidden ? `Für Schüler ausgeblendet – klicken zum Einblenden (alles wie vorher)` : `Für Schüler sichtbar – klicken blendet den ${what} mit allem darin aus; die Module bleiben, wie sie sind`}"
      aria-label="${n.studentHidden ? 'Einblenden' : 'Ausblenden'}">${n.studentHidden ? '🙈' : '👁'}</button>`;
  }

  async _setVeil(body) {
    const res = await this.app.api.setClassbookVisibility(this._classId, body);
    if (failed(res)) { this.app.showToast('Fehler: ' + (res?.message || '?'), 'error'); return; }
    this._openLinks = new Set([...this._out.querySelectorAll('details[data-link][open]')].map((d) => d.dataset.link));
    await this._classbook(true);
    this._render();
  }

  _level(cb, links, parentId) {
    const count = (id) => links.filter((l) => l.nodeId === id).length + cb.nodes.filter((n) => n.parentId === id).reduce((s, n) => s + count(n.id), 0);
    const under = (id) => [...links.filter((l) => l.nodeId === id), ...cb.nodes.filter((n) => n.parentId === id).flatMap((n) => under(n.id))];
    const nodes = cb.nodes.filter((n) => n.parentId === parentId && (this._cbView !== 'quizzes' || under(n.id).length)).sort((a, b) => a.orderIndex - b.orderIndex);
    const entries = links.filter((l) => l.nodeId === parentId).sort((a, b) => a.order - b.order);
    const marked = (n) => cb.marker?.level === 'node' && cb.marker.nodeId === n.id;
    const kids = (id) => cb.nodes.filter((n) => n.parentId === id).length;
    const html = nodes.map((n) => `<details class="cb-node ${n.studentHidden ? 'cb-veiled' : ''}" data-node="${escapeAttr(n.id)}" ${this._closedNodes?.has(n.id) ? '' : 'open'}>
        <summary class="${marked(n) ? 'cb-marked' : ''}"><span class="cb-twisty" aria-hidden="true"></span>
          <span class="nb-icon" aria-hidden="true">${NODE_ICON[n.kind]}</span><span class="cb-node-title cb-row-title" title="${escapeAttr(n.title)}">${escapeHtml(n.title)}</span>
          ${marked(n) ? this._markBadge() : ''}
          <span class="nb-meta">${kids(n.id) ? `${kids(n.id)} Unterordner · ` : ''}${count(n.id)} Lernthem${count(n.id) === 1 ? 'a' : 'en'}</span>
          ${n.shared ? '<span class="nb-meta" title="Hat einen eigenen Quick-Link (⋯ → 🔗)">🔗</span>' : ''}
          ${n.studentHidden ? '<span class="cb-veiled-badge" title="Schüler sehen diesen Bereich mit allem darin nicht, auch Link und QR-Code sind gesperrt – die Module bleiben ein- bzw. ausgeschaltet">🙈 für Schüler ausgeblendet</span>' : ''}
          ${under(n.id).length ? this._groupSwitch(this._stateOf(under(n.id)), `data-switch-links="${escapeAttr(under(n.id).map((l) => l.id).join(','))}"`, n.kind === 'section' ? 'diesem Abschnitt' : 'diesem Bereich') : ''}${this._veilButton(n)}
          <button type="button" class="nb-menu-btn" data-node-menu title="Aktionen" aria-label="Aktionen">⋯</button></summary>
        <div class="cb-node-body">${this._level(cb, links, n.id)}</div>
      </details>`).join('')
      + entries.map((l) => this._linkCard(l, `
          <button type="button" class="btn btn-secondary btn-sm" data-live>📡 Live</button>
          <button type="button" class="btn btn-secondary btn-sm" data-overview>📊 Ergebnisse</button>`, this._availHtml(l))).join('');
    return html || (parentId ? '<p class="hint cb-empty">Noch leer – über ⋯ füllen.</p>' : '');
  }

  _nodeMenu(cb, node) {
    const items = [];
    // Eigener Link auf genau diesen Teil des Klassennotizbuchs – mit allen Schaltern von hier.
    items.push({ label: node.shared ? '🔗 Quick-Link (Link & QR) ✓' : '🔗 Quick-Link (Link & QR)',
      title: 'Eigener Link und QR-Code für diesen Bereich: Schüler melden sich an wie im Klassennotizbuch und sehen nur, was hier für sie eingeschaltet ist',
      run: () => this._shareDialog('node', node.id) });
    items.push('-');
    if (node.kind === 'area') {
      items.push({ label: '➕ Neuer Bereich', run: () => this._add('area', node.id) });
      items.push({ label: '➕ Neuer Abschnitt', run: () => this._add('section', node.id) });
    }
    items.push({ label: '➕ Neues Lernthema hier', run: () => this._add('topic', node.id) });
    items.push({ label: '➕ Aus dem Notizbuch hierher', run: () => this._add('assign', node.id) });
    items.push('-');
    items.push({ label: '📍 Hier ist die Klasse gerade', title: 'Schüler springen zum ersten Modul darin – „Weiter“ führt durch alle weiteren', run: () => this._setMarker({ level: 'node', nodeId: node.id }) });
    items.push({ label: '📝 Als Klassenarbeit', title: 'Alle Lernthemen darin als eine Klassenarbeit mit eigenem Link – solange sie läuft (●), ist ihr Inhalt nicht zum Üben zu sehen', run: () => this._examFrom({ nodeId: node.id }, node.title) });
    items.push({ label: '🟪 Für OneNote ausgeben…', title: `Nur „${node.title}“ als OneNote-Abschnitt${node.kind === 'area' ? 'sgruppe' : ''} – mit Links ins Klassennotizbuch, Ausdruck, PDF und Quizzen zum Ausfüllen`,
      run: async () => {
        const { openClassbookOneNoteExport } = await import('./onenote-export.js');
        await openClassbookOneNoteExport(this.app, this._classId, { nodeId: node.id });
      } });
    items.push('-');
    items.push(node.studentHidden
      ? { label: '👁 Für Schüler einblenden', title: 'Alles darin ist wieder wie vorher zu sehen', run: () => this._setVeil({ type: 'node', id: node.id, hidden: false }) }
      : { label: '🙈 Für Schüler ausblenden', title: 'Schüler sehen den Bereich mit allem darin nicht – die Module bleiben ein- bzw. ausgeschaltet', run: () => this._setVeil({ type: 'node', id: node.id, hidden: true }) });
    items.push({ label: '↑ Nach oben', run: () => this._step('node', node, -1, cb) });
    items.push({ label: '↓ Nach unten', run: () => this._step('node', node, +1, cb) });
    items.push({ label: '↔️ Verschieben nach…', run: () => this._moveDialog(cb, 'node', node) });
    items.push({ label: '✏️ Umbenennen', run: async () => {
      const title = await this._askText('✏️ Umbenennen', node.title);
      if (title) await this._call(this.app.api.renameClassbookNode(this._classId, node.id, title));
    } });
    items.push('-');
    items.push({ label: '⤴ Auflösen (Inhalt rückt höher)', title: 'Nur der Bereich verschwindet – was darin liegt, rückt eine Ebene höher', run: async () => {
      if (!(await this.app.appConfirm(`„${node.title}“ auflösen? Was darin liegt, rückt eine Ebene höher – es geht nichts verloren.`))) return;
      await this._call(this.app.api.deleteClassbookNode(this._classId, node.id));
    } });
    items.push({ label: '🗑 Löschen (samt Inhalt)', danger: true, title: 'Der Bereich und alles darunter verschwindet aus dem Klassennotizbuch – im Notizbuch bleibt alles, Ergebnisse der Schüler bleiben', run: async () => {
      const c = await this.app.api.classbookNodeContents(this._classId, node.id);
      if (failed(c)) { this.app.showToast('Fehler: ' + (c?.message || '?'), 'error'); return; }
      const parts = [];
      if (c.links) parts.push(`${c.links} Zuweisung${c.links === 1 ? '' : 'en'}`);
      if (c.nodes) parts.push(`${c.nodes} Unterbereich${c.nodes === 1 ? '' : 'e'}`);
      let text = parts.length
        ? `„${node.title}“ samt ${parts.join(' und ')} aus dem Klassennotizbuch nehmen?\n\nIm Notizbuch bleibt alles, Ergebnisse der Schüler bleiben.`
        : `„${node.title}“ löschen? Er ist leer.`;
      if (c.ownTopics?.length) {
        text += `\n\n⚠️ Darunter ${c.ownTopics.length === 1 ? 'ein Lernthema' : `${c.ownTopics.length} Lernthemen`} nur dieser Klasse – ${c.ownTopics.length === 1 ? 'es wird' : 'sie werden'} mit allen Modulen endgültig gelöscht: ${c.ownTopics.map((t) => `„${t}“`).join(', ')}.`;
      }
      if (!(await this.app.appConfirm(text))) return;
      await this._call(this.app.api.deleteClassbookNode(this._classId, node.id, true));
    } });
    return items;
  }

  /** Menü eines Moduls: Bearbeiten wirkt bei 🔗 auf das Original im Notizbuch. */
  _moduleMenu(link, topic, mod) {
    const open = (action) => this.app.modulesView.openFrom('teacher-class-results', topic.topicId, { id: mod.id }, action);
    const own = link.classTopicId === topic.topicId;
    const items = [{ label: '👁 Vorschau', run: () => open('preview') }];
    if (mod.type === 'document') {
      items.push({ label: this._cb?.boards?.has(mod.id) ? '✍️ Tafelbild öffnen' : '✍️ Tafelbild beginnen',
        title: 'Auf das Dokument schreiben wie an die Tafel – gespeichert nur für diese Klasse, das Dokument bleibt unbeschriftet',
        run: () => this._openBoard(topic.topicId, mod.id) });
    }
    // Nur, was die Schüler öffnen dürfen.
    if (mod.enabled && link.active !== false) {
      items.push({ label: '📡 An Klasse senden', title: 'Öffnet das Modul sofort bei allen Schülern, die das Klassennotizbuch offen haben', run: async () => {
        const res = await this.app.api.sendToClassbook(this._classId, link.id, mod.id);
        if (failed(res)) { this.app.showToast('Fehler: ' + (res?.message || '?'), 'error'); return; }
        this.app.showToast(res.reached ? `📡 An ${res.reached} ${res.reached === 1 ? 'Gerät' : 'Geräte'} gesendet.` : 'Gerade ist kein Schüler-Gerät verbunden.', res.reached ? 'success' : 'info');
      } });
    }
    items.push({ label: '📝 Als Klassenarbeit', title: 'Dieses Modul als Klassenarbeit mit eigenem Link – solange sie läuft (●), ist es nicht zum Üben zu sehen', run: () => this._examFrom({ topicId: topic.topicId, moduleId: mod.id }, mod.title) });
    if (topic.canEdit) {
      items.push({ label: '🔒 Nur Lehrkraft', title: 'Schüler sehen dieses Modul nicht, in keiner Klasse und über keinen Link. Gilt für das Original im Notizbuch.', run: () => this._call(this.app.api.setModuleStudentLock(topic.topicId, mod.id, { teacherOnly: true })) });
    }
    if (topic.canEdit) {
      items.unshift({ label: '✏️ Bearbeiten', title: own ? '' : 'Das Original im Notizbuch – die Änderung gilt überall, wo es zugewiesen ist', run: () => open('edit') });
      items.push({ label: '🏷 Tags…', title: own ? '' : 'Der Tag kommt an das Modul im Notizbuch', run: async () => {
        const ids = await openTagDialog(this.app, { title: mod.title || 'Modul', selected: mod.tagIds || [], inherited: topic.tagIds || [] });
        if (ids) await this._call(this.app.api.saveModule(topic.topicId, { id: mod.id, tagIds: ids }));
      } });
    }
    return items;
  }

  /** Menü eines Lernthemas einer Zuweisung. */
  _topicMenu(link, topic) {
    const own = link.classTopicId === topic.topicId;
    if (!topic.canEdit) return [{ label: '👁 Nur ansehen – erworbenes Lernthema', run: () => this.app.topicsView._openSharedTopicViewer({ id: topic.topicId, title: topic.title }) }];
    const exam = this._examMenuItems([topic]);
    return [
      ...(exam.length ? [...exam, '-'] : []),
      { label: '📝 Als Klassenarbeit', title: 'Das ganze Lernthema als Klassenarbeit mit eigenem Link – solange sie läuft (●), ist es nicht zum Üben zu sehen', run: () => this._examFrom({ topicId: topic.topicId }, topic.title) },
      { label: '⛶ Alle Module ansehen', title: 'Was die Klasse sieht, nacheinander über die ganze Seite – mit Zurück und Weiter', run: () => this.app.modulesView.openTopicPlayer('teacher-class-results', topic.topicId, null, (topic.modules || []).filter((m) => m.enabled).map((m) => m.id)) },
      { label: '➕ Neues Modul', title: 'Neue Module sind hier zunächst aus – mit ● einschalten', run: () => this.app.modulesView.openFrom('teacher-class-results', topic.topicId, null) },
      { label: '📦 Module bearbeiten', title: own ? '' : 'Die Module des Originals im Notizbuch', run: () => this.app.modulesView.openTopicModules(topic.topicId) },
      { label: '📍 Hier ist die Klasse gerade', title: 'Schüler springen zum ersten Modul dieses Lernthemas – „Weiter“ führt durch alle weiteren', run: () => this._setMarker({ level: 'topic', linkId: link.id, topicId: topic.topicId }) },
      { label: topic.teacherOnly ? '✓ 🔒 Nur Lehrkraft aufheben' : '🔒 Nur Lehrkraft (ganzes Lernthema)', title: 'Schüler sehen es dann nicht, in keiner Klasse und über keinen Link', run: () => this._call(this.app.api.saveTopic({ id: topic.topicId, teacherOnly: !topic.teacherOnly }, true)) },
      { label: '🏷 Tags…', title: own ? '' : 'Der Tag kommt an das Lernthema im Notizbuch', run: async () => {
        // Geerbte Tags (Book, Bereich, Abschnitt im Notizbuch) bleiben.
        const tree = own ? null : await this.app.api.getNotebooks();
        const inherited = (tree?.placements || []).find((p) => p.topicId === topic.topicId)?.inheritedTagIds || [];
        const ids = await openTagDialog(this.app, { title: topic.title, selected: topic.tagIds || [], inherited });
        if (ids) await this._call(this.app.api.saveTopic({ id: topic.topicId, tagIds: [...new Set([...ids, ...inherited])] }, true));
      } },
    ];
  }

  _entryMenu(cb, link) {
    const own = !!link.classTopicId;
    const exam = this._examMenuItems(link.available || []);
    const items = exam.length ? [...exam, '-'] : [];
    // Eigener Link auf genau diese Zuweisung im Klassennotizbuch – mit ihren Schaltern von hier.
    items.push({ label: link.shared ? '🔗 Quick-Link (Link & QR) ✓' : '🔗 Quick-Link (Link & QR)',
      title: 'Eigener Link und QR-Code für diese Zuweisung: Schüler melden sich an wie im Klassennotizbuch und sehen nur, was hier für sie eingeschaltet ist',
      run: () => this._shareDialog('entry', link.id) });
    items.push('-');
    if (own) items.push({ label: '➕ Neues Modul', title: 'Neue Module sind zunächst aus – mit ● einschalten', run: () => this.app.modulesView.openFrom('teacher-class-results', link.classTopicId, null) });
    const clickIn = (sel) => () => document.querySelector(`[data-link="${link.id}"] ${sel}`)?.click();
    items.push({ label: '📡 Live', run: clickIn('[data-live]') });
    items.push({ label: '📊 Ergebnisse', run: clickIn('[data-overview]') });
    // Ein Lernthema: seine Zeile entfällt, deshalb stehen seine Aktionen hier.
    if ((link.available?.length || 0) > 1) items.push({ label: '📝 Als Klassenarbeit', title: 'Alle Lernthemen dieser Zuweisung als eine Klassenarbeit – solange sie läuft (●), ist ihr Inhalt nicht zum Üben zu sehen', run: () => this._examFrom({ linkId: link.id }, link.name) });
    if (link.available?.length === 1) items.push('-', ...this._topicMenu(link, link.available[0]).filter((i) => i === '-' || !String(i.label).startsWith('📍')), '-');
    // Eine Zeile 📄: auch die Aktionen des Dokuments (Bearbeiten, Tafelbild, An Klasse senden …), ohne Doppeltes.
    const single = this._singleDoc(link);
    if (single) {
      const seen = new Set(items.map((i) => i.label));
      const docItems = this._moduleMenu(link, single.t, single.doc)
        // 🔒 und Tags gelten wie im Lernnotizbuch für beide – sie stehen schon beim Lernthema.
        .filter((i) => !seen.has(i.label) && i.label !== '🏷 Tags…' && i.label !== '🔒 Nur Lehrkraft');
      items.unshift(...docItems, '-');
    }
    items.push(link.active
      ? { label: '🙈 Für Schüler ausblenden', title: 'Nur für diese Klasse; auch Link und QR-Code sind dann gesperrt. Modulauswahl und Ergebnisse bleiben', run: () => this._call(this.app.api.updateLink(link.id, { active: false })) }
      : { label: '👁 Für Schüler einblenden', title: 'Alles wieder wie vorher', run: () => this._call(this.app.api.updateLink(link.id, { active: true })) });
    items.push({ label: '📍 Hier ist die Klasse gerade', title: 'Schüler springen zum ersten Modul dieser Zuweisung – „Weiter“ führt durch alle weiteren', run: () => this._setMarker({ level: 'link', linkId: link.id }) });
    items.push('-');
    items.push({ label: '↑ Nach oben', run: () => this._step('entry', link, -1, cb) });
    items.push({ label: '↓ Nach unten', run: () => this._step('entry', link, +1, cb) });
    items.push({ label: '↔️ Verschieben nach…', run: () => this._moveDialog(cb, 'entry', link) });
    items.push({ label: '✏️ Umbenennen', run: async () => {
      const title = await this._askText('✏️ Umbenennen', link.name);
      if (title) await this._call(this.app.api.renameClassbookEntry(this._classId, link.id, title));
    } });
    items.push('-');
    items.push(own
      ? { label: '🗑 Lernthema löschen', danger: true, run: async () => {
        if (!(await this.app.appConfirm(`„${link.name}“ samt seinen Modulen löschen? Es gehört nur zu dieser Klasse. Ergebnisse der Schüler bleiben.`))) return;
        await this._call(this.app.api.deleteClassbookEntry(this._classId, link.id));
      } }
      : { label: '🗑 Zuweisung entfernen', danger: true, title: 'Im Notizbuch bleibt alles; Ergebnisse der Schüler bleiben', run: async () => {
        if (!(await this.app.appConfirm(`„${link.name}“ aus dem Klassennotizbuch nehmen? Im Notizbuch bleibt es, Ergebnisse der Schüler bleiben.`))) return;
        await this._call(this.app.api.deleteClassbookEntry(this._classId, link.id));
      } });
    return items;
  }

  /** Aufruf, Fehler melden, neu zeichnen. */
  async _call(promise) {
    const res = await promise;
    if (failed(res)) { this.app.showToast('Fehler: ' + (res?.message || '?'), 'error'); return null; }
    this._openLinks = new Set([...this._content.querySelectorAll('details[data-link][open]')].map((d) => d.dataset.link));
    await this._classbook(true);
    this._render();
    return res;
  }

  /** Neuer Bereich/Abschnitt, klasseneigenes Lernthema oder Zuweisung – oben oder in `nodeId`. */
  async _add(what, nodeId) {
    if (what === 'assign') { await this._assign(nodeId); return; }
    if (what === 'topic') {
      const title = await this._askText('➕ Lernthema nur für diese Klasse', '', 'Titel, z. B. „Projektwoche“');
      if (!title) return;
      const res = await this._call(this.app.api.createClassbookTopic(this._classId, title, nodeId));
      if (res && await this.app.appConfirm(`„${title}“ ist angelegt. Gleich ein erstes Modul anlegen?`)) {
        this.app.modulesView.openFrom('teacher-class-results', res.topicId, null);
      }
      return;
    }
    const title = await this._askText(what === 'area' ? '➕ Neuer Bereich' : '➕ Neuer Abschnitt', '', what === 'area' ? 'z. B. „1. Halbjahr“' : 'z. B. „Elektrischer Strom“');
    if (title) await this._call(this.app.api.createClassbookNode(this._classId, what, title, nodeId));
  }

  /** Eine Stelle nach oben/unten unter demselben Elternteil. */
  async _step(type, item, dir, cb) {
    const parentId = type === 'node' ? item.parentId : item.nodeId;
    const siblings = type === 'node'
      ? cb.nodes.filter((n) => n.parentId === parentId).sort((a, b) => a.orderIndex - b.orderIndex)
      : cb.links.filter((l) => (l.practice.length || l.classTopicId) && l.inTree !== false && l.nodeId === parentId).sort((a, b) => a.order - b.order);
    const i = siblings.findIndex((s) => s.id === item.id);
    const to = i + dir;
    if (i < 0 || to < 0 || to >= siblings.length) return;
    await this._call(this.app.api.moveInClassbook(this._classId, { type, id: item.id, parentId, index: to }));
  }

  /** Ziel wählen: oben oder ein Bereich/Abschnitt (Bereiche nicht in Abschnitte oder sich selbst). */
  async _moveDialog(cb, type, item) {
    const inside = (id, anc) => { for (let n = cb.nodes.find((x) => x.id === id); n; n = cb.nodes.find((x) => x.id === n.parentId)) if (n.id === anc) return true; return false; };
    const rows = [{ id: null, label: `📒 ${cb.className} (oberste Ebene)`, depth: 0 }];
    const walk = (parentId, depth) => {
      for (const n of cb.nodes.filter((x) => x.parentId === parentId).sort((a, b) => a.orderIndex - b.orderIndex)) {
        const blocked = type === 'node' && (n.kind === 'section' || inside(n.id, item.id));
        rows.push({ id: n.id, label: `${NODE_ICON[n.kind]} ${n.title}`, depth, blocked });
        walk(n.id, depth + 1);
      }
    };
    walk(null, 1);
    const picked = await new Promise((resolve) => {
      const overlay = document.createElement('div');
      overlay.className = 'confirm-overlay';
      overlay.innerHTML = `<div class="import-modules-card cb-picker" role="dialog" aria-modal="true">
        <h3>↔️ Verschieben – ${escapeHtml(type === 'node' ? item.title : item.name)}</h3>
        <ul class="cb-picker-list">${rows.map((r, i) => `<li style="padding-left:${0.4 + r.depth * 1.2}rem">
          <button type="button" class="cb-picker-row" data-i="${i}" ${r.blocked ? 'disabled' : ''}>${escapeHtml(r.label)}</button></li>`).join('')}</ul>
        <div class="confirm-actions"><button type="button" class="btn btn-secondary cb-picker-cancel">Abbrechen</button></div></div>`;
      document.body.appendChild(overlay);
      const done = (v) => { overlay.remove(); resolve(v); };
      overlay.querySelector('.cb-picker-cancel').addEventListener('click', () => done(undefined));
      overlay.querySelectorAll('[data-i]').forEach((b) => b.addEventListener('click', () => done(rows[Number(b.dataset.i)])));
    });
    if (!picked) return;
    await this._call(this.app.api.moveInClassbook(this._classId, { type, id: item.id, parentId: picked.id, index: null }));
  }

  _menu(items, anchor) {
    document.querySelector('.nb-menu.cb-popup')?.remove();
    const menu = document.createElement('div');
    menu.className = 'nb-menu cb-popup';
    menu.setAttribute('role', 'menu');
    for (const item of items) {
      if (item === '-') { menu.appendChild(Object.assign(document.createElement('hr'), { className: 'nb-menu-sep' })); continue; }
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.setAttribute('role', 'menuitem');
      btn.className = item.danger ? 'nb-menu-item danger' : 'nb-menu-item';
      btn.textContent = item.label;
      if (item.title) btn.title = item.title;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        menu.remove();
        Promise.resolve(item.run()).catch((err) => this.app.showToast('Fehler: ' + err.message, 'error'));
      });
      menu.appendChild(btn);
    }
    document.body.appendChild(menu);
    const a = anchor.getBoundingClientRect();
    const r = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(a.right - r.width, window.innerWidth - r.width - 8))}px`;
    menu.style.top = `${a.bottom + r.height > window.innerHeight - 8 ? Math.max(8, a.top - r.height) : a.bottom}px`;
    menu.querySelector('button')?.focus();
    const close = (e) => { if (!menu.contains(e.target)) { menu.remove(); document.removeEventListener('mousedown', close, true); } };
    setTimeout(() => document.addEventListener('mousedown', close, true), 0);
    menu.addEventListener('keydown', (e) => { if (e.key === 'Escape') menu.remove(); });
  }

  /**
   * 🔗 Eigener Link auf einen Bereich (`node`) bzw. eine Zuweisung (`entry`) des
   * Klassennotizbuchs: am Eintrag gespeichert, gültig bis zum Zurückziehen.
   */
  /**
   * `request(revoke)`: anderer Link als der eines Bereichs bzw. einer Zuweisung (z. B. Tafelbild);
   * `hint`, `subtitle`: Text dazu.
   */
  async _shareDialog(type, id, { request = null, hint = null, subtitle = null } = {}) {
    const ask = request || ((revoke) => this.app.api.classbookShare(this._classId, { type, id, ...(revoke ? { revoke: true } : {}) }));
    const res = await ask(false);
    if (failed(res) || !res?.url) { this.app.showToast('Fehler: ' + (res?.message || 'Link nicht erzeugt'), 'error'); return; }
    const overlay = document.createElement('div');
    overlay.className = 'confirm-overlay cb-ask';
    overlay.innerHTML = `<div class="import-modules-card" role="dialog" aria-modal="true" style="max-width:560px">
        <h3>🔗 ${escapeHtml(res.title)} <small class="hint">· ${escapeHtml(res.className)}</small></h3>
        <div class="cb-qr" style="max-width:220px">${res.qrSvg || ''}</div>
        <p class="hint">${hint || `Schüler melden sich wie im Klassennotizbuch an (auf ihrem Gerät meist schon geschehen) und sehen nur diesen Teil –
          genau so, wie er hier ein- und ausgeschaltet ist. Der Link gilt, bis du ihn zurückziehst, auch nach der Versetzung der Klasse.`}</p>
        <div class="cb-url"><input type="text" readonly value="${escapeAttr(res.url)}" class="search-input" style="width:100%"></div>
        <div class="confirm-actions">
          <button type="button" class="btn btn-secondary btn-sm" data-copy>📋 Kopieren</button>
          <button type="button" class="btn btn-secondary btn-sm" data-copy-qr>🔳 QR-Code kopieren</button>
          <button type="button" class="btn btn-secondary btn-sm" data-copy-sheet title="QR-Code mit Titel und Link als Bild – z. B. für OneNote">🖼 Als Bild kopieren</button>
          <button type="button" class="btn btn-danger btn-sm" data-revoke title="Der Link und ausgeteilte QR-Codes gelten dann nicht mehr">Zurückziehen</button>
          <button type="button" class="btn btn-primary btn-sm" data-close>Schließen</button></div></div>`;
    document.body.appendChild(overlay);
    const close = () => overlay.remove();
    overlay.querySelector('[data-close]').addEventListener('click', close);
    overlay.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
    overlay.querySelector('[data-copy]').addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(res.url); this.app.showToast('Link kopiert.', 'success'); } catch (_) { overlay.querySelector('input').select(); }
    });
    overlay.querySelector('[data-copy-qr]').addEventListener('click', async () => {
      const ok = await copyQrSvgAsPng(overlay.querySelector('.cb-qr svg'));
      this.app.showToast(ok ? 'QR-Code kopiert' : 'QR-Code kopieren klappt hier nicht – bitte den Link nutzen.', ok ? 'success' : 'error');
    });
    overlay.querySelector('[data-copy-sheet]').addEventListener('click', async () => {
      const ok = await copyShareSheetAsPng({ title: `${res.title} – ${res.className}`, subtitle: subtitle || 'Link öffnen, Namen und PIN eingeben', svg: overlay.querySelector('.cb-qr svg'), url: res.url });
      this.app.showToast(ok ? 'Als Bild kopiert.' : 'Als Bild kopieren klappt hier nicht.', ok ? 'success' : 'error');
    });
    overlay.querySelector('[data-revoke]').addEventListener('click', async () => {
      if (!(await this.app.appConfirm(`Link für „${res.title}“ zurückziehen? Ausgeteilte Links und QR-Codes gelten dann nicht mehr. Ein neuer Link bekommt eine neue Adresse.`))) return;
      const r = await ask(true);
      if (failed(r)) { this.app.showToast('Fehler: ' + (r?.message || '?'), 'error'); return; }
      close();
      this.app.showToast('Link zurückgezogen.', 'success');
      await this._classbook(true);
      this._render();
    });
    // ✓ im Menü und 🔗 im Baum nachziehen.
    if (request) return;
    if (!(type === 'node' ? this._cb?.nodes?.find((n) => n.id === id)?.shared : this._cb?.links?.find((l) => l.id === id)?.shared)) {
      await this._classbook(true);
      this._render();
    }
  }

  /** Kleiner Eingabedialog – Text oder null. */
  _askText(title, value = '', placeholder = '') {
    return new Promise((resolve) => {
      const overlay = document.createElement('div');
      overlay.className = 'confirm-overlay cb-ask';
      overlay.innerHTML = `<form class="import-modules-card" role="dialog" aria-modal="true" style="max-width:480px">
        <h3>${escapeHtml(title)}</h3>
        <input type="text" class="search-input" style="width:100%" maxlength="200" value="${escapeAttr(value)}" placeholder="${escapeAttr(placeholder)}" required>
        <div class="confirm-actions"><button type="submit" class="btn btn-primary">OK</button>
          <button type="button" class="btn btn-secondary" data-cancel>Abbrechen</button></div></form>`;
      document.body.appendChild(overlay);
      const input = overlay.querySelector('input');
      const done = (v) => { overlay.remove(); resolve(v); };
      overlay.querySelector('[data-cancel]').addEventListener('click', () => done(null));
      overlay.querySelector('form').addEventListener('submit', (e) => { e.preventDefault(); done(input.value.trim() || null); });
      input.focus();
      input.select();
    });
  }

  _switch(tab) {
    this._tab = tab;
    savePref('lm_cr_tab', tab);
    this._render();
  }

  /** 🌳 Einträge wieder wie im Notizbuch anordnen – eigene Ordnung geht dabei verloren. */
  /** 🗂 Plan der Klasse wählen oder lösen (docs/planung.md). */
  async _pickPlan(cb) {
    const plans = await this.app.api.getPlans();
    if (!plans || plans.statusCode >= 400) { this.app.showToast(plans?.message || 'Pläne nicht abrufbar.', 'error'); return; }
    const nodes = plans.nodes || [];
    const pathOf = (n) => { const out = []; for (let c = n; c; c = c.parentId ? nodes.find((x) => x.id === c.parentId) : null) out.unshift(c.title); return out.join(' › '); };
    const options = nodes.filter((n) => n.kind === 'plan').map((n) => ({ id: n.id, label: `📋 ${pathOf(n)}` })).sort((a, b) => a.label.localeCompare(b.label, 'de'));
    if (!options.length) {
      this.app.showToast('Noch keine Pläne – lege unter 🗂 Planung einen an.', 'info');
      return;
    }
    if (cb.plan) options.unshift({ id: '', label: '✖ Keinen Plan mehr (Inhalt bleibt)' });
    const id = await this.app.planningView._pick(`🗂 Plan für ${cb.className}`, options);
    if (id === null || id === (cb.plan?.id || '')) return;
    const on = id ? await this.app.planningView.askPlanSwitch(cb.className) : true;
    if (on === null) return;
    const res = await this.app.api.setClassPlan(cb.classId, id || null, on);
    if (!res || res.statusCode >= 400) { this.app.showToast(res?.message || 'Das ging nicht.', 'error'); return; }
    this.app.showToast(id ? `Plan zugewiesen: ${res.added} neu${on || !res.added ? '' : ', ausgeschaltet – schalte ein, was dran ist'}${res.present?.length ? `, ${res.present.length} schon da` : ''}${res.notReleased?.length ? ` · nicht freigegeben: ${res.notReleased.join(', ')}` : ''}.` : 'Die Klasse folgt keinem Plan mehr. Der Inhalt bleibt.', 'success');
    await this._classbook(true);
    this._render();
  }

  async _arrange() {
    const sure = await this.app.appConfirm((this._cb?.plan ? `Alle Einträge wieder anordnen – Lernthemen aus dem Plan „${this._cb.plan.title}“ wie im Plan, die übrigen wie im Notizbuch?` : 'Alle Einträge wieder wie im Notizbuch anordnen?') + '\n\n'
      + 'Deine eigene Ordnung geht dabei verloren. Links, QR-Codes, Ergebnisse und An/Aus bleiben; es kommen keine neuen Themen dazu. '
      + 'Für Schüler ausgeblendete Bereiche bleiben, wie sie sind.');
    if (!sure) return;
    const res = await this.app.api.arrangeClassbook(this._classId);
    if (failed(res)) { this.app.showToast('Fehler: ' + (res?.message || 'Ordnen fehlgeschlagen'), 'error'); return; }
    this.app.showToast(res.moved ? `${res.moved} Eintr${res.moved === 1 ? 'ag' : 'äge'} verschoben, alles sortiert wie im Notizbuch.` : 'Sortiert wie im Notizbuch, nichts musste verschoben werden.', 'success');
    await this._classbook(true);
    this._render();
  }

  /** Lernthema oder Knoten aus dem Notizbuch als Klassenlink dieser Klasse. */
  async _assign(nodeId = null) {
    const picked = await this._pickFromNotebook('➕ Der Klasse zuweisen',
      'Ein Lernthema oder einen ganzen Bereich wählen. Was später dazukommt, erscheint hier ausgeschaltet – du schaltest es ein, wenn es so weit ist.');
    if (!picked) return;
    const res = await this.app.api.assignToClassbook(this._classId, picked.type, picked.id, nodeId);
    if (failed(res)) { this.app.showToast('Fehler: ' + (res?.message || 'Zuweisen fehlgeschlagen'), 'error'); return; }
    if (res.existed) this.app.showToast(`Nichts hinzugefügt: „${picked.title}“ ist schon zugewiesen${res.present?.length ? ` (${res.present.slice(0, 6).join(', ')})` : ''}.`, 'info');
    else if (res.notReleased?.length) this.app.showToast(`Nicht freigegeben, daher nicht dabei: ${res.notReleased.join(', ')}.`, 'info');
    else this.app.showToast(`„${picked.title}“ ist zugewiesen.`, 'success');
    await this._classbook(true);
    this._render();
  }

  /**
   * Auswahl aus dem Notizbuch (Books, Bereiche, Abschnitte, Lernthemen) –
   * `{ type: 'node'|'topic', id, title }` oder null.
   */
  async _pickFromNotebook(title, hint) {
    const tree = await this.app.api.getNotebooks();
    if (failed(tree)) { this.app.showToast('Fehler: ' + (tree?.message || 'Notizbuch nicht abrufbar'), 'error'); return null; }
    const topics = new Map((tree.topics || []).map((t) => [t.id, t]));
    const childNodes = new Map();
    for (const n of tree.nodes || []) {
      const k = n.parentId || '';
      if (!childNodes.has(k)) childNodes.set(k, []);
      childNodes.get(k).push(n);
    }
    const childTopics = new Map();
    for (const p of tree.placements || []) {
      const k = p.nodeId || '';
      if (!childTopics.has(k)) childTopics.set(k, []);
      childTopics.get(k).push(p);
    }
    const byOrder = (a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0);
    const rows = [];
    const walk = (parent, depth) => {
      for (const n of (childNodes.get(parent) || []).sort(byOrder)) {
        rows.push({ type: 'node', id: n.id, title: n.title, icon: NODE_ICON[n.kind] || '📂', depth });
        walk(n.id, depth + 1);
      }
      for (const p of (childTopics.get(parent) || []).sort(byOrder)) {
        const t = topics.get(p.topicId);
        if (t) rows.push({ type: 'topic', id: t.id, title: t.title, icon: '📘', depth });
      }
    };
    walk('', 0);
    const placed = new Set((tree.placements || []).map((p) => p.topicId));
    for (const t of tree.topics || []) if (!placed.has(t.id)) rows.push({ type: 'topic', id: t.id, title: t.title, icon: '📘', depth: 0 });
    return new Promise((resolve) => {
      const overlay = document.createElement('div');
      overlay.className = 'confirm-overlay';
      overlay.innerHTML = `<div class="import-modules-card cb-picker" role="dialog" aria-modal="true">
        <h3>${escapeHtml(title)}</h3><p class="hint">${escapeHtml(hint)}</p>
        <input type="search" class="search-input cb-picker-search" placeholder="Suchen …" autocomplete="off">
        <ul class="cb-picker-list">${rows.map((r, i) => `<li data-i="${i}" style="padding-left:${0.4 + r.depth * 1.2}rem">
          <button type="button" class="cb-picker-row">${r.icon} ${escapeHtml(r.title)}</button></li>`).join('') || '<li class="hint">Dein Notizbuch ist leer.</li>'}</ul>
        <div class="confirm-actions"><button type="button" class="btn btn-secondary cb-picker-cancel">Abbrechen</button></div>
      </div>`;
      document.body.appendChild(overlay);
      const done = (v) => { overlay.remove(); resolve(v); };
      overlay.querySelector('.cb-picker-cancel').addEventListener('click', () => done(null));
      overlay.querySelectorAll('[data-i]').forEach((li) => li.querySelector('button').addEventListener('click', () => done(rows[Number(li.dataset.i)])));
      const search = overlay.querySelector('.cb-picker-search');
      search.addEventListener('input', () => {
        const q = search.value.trim().toLowerCase();
        overlay.querySelectorAll('[data-i]').forEach((li) => { li.hidden = !!q && !rows[Number(li.dataset.i)].title.toLowerCase().includes(q); });
      });
      search.focus();
    });
  }

  // ---- 📝 Klassenarbeiten ----

  _renderExamsSection() {
    this._section('exams', async (cb, out) => {
      const links = cb.links.filter((l) => l.exam);
      out.innerHTML = `
        <p class="hint">Klassenarbeiten gibt es nur über ihren eigenen Link bzw. QR-Code (<strong>📝 Link & QR</strong>) – im Klassennotizbuch
          der Schüler stehen sie nicht. Hinein kommen sie nur mit <strong>●</strong> und aktivem Link, mit ○ auch über den Link nicht. Abgegebenes unter
          <strong>📊 Ergebnisse</strong> an der Klassenarbeit, wer gerade schreibt, ganz unten. Anlegen: in der Inhaltsübersicht
          im ⋯ eines Bereichs, Abschnitts, Lernthemas oder Moduls <strong>📝 Als Klassenarbeit</strong> – oder an einem Dokument der Art
          „Klassenarbeit“ (🔒-Zeile: ○ und ⋯). Solange eine Klassenarbeit läuft (●), ist ihr Inhalt in dieser Klasse nicht zum Üben zu sehen. Der Weg über
          <strong>🔗 Schülerfreigaben</strong> (Modus „Klassenarbeit“, dann für diese Klasse) geht weiter.</p>
        ${links.length ? links.map((l) => this._linkCard(l, `
          <button type="button" class="nb-status ${l.hiddenFromStudents ? '' : 'on'}" data-exam-link-visible="${l.hiddenFromStudents ? '' : '1'}"
            title="${l.hiddenFromStudents ? 'Aus: Niemand kommt hinein, auch nicht mit dem Link – klicken zum Einschalten' : 'An: Schüler kommen über den Link bzw. QR-Code hinein – klicken zum Ausschalten'}">${l.hiddenFromStudents ? '○' : '●'}</button>
          <button type="button" class="btn btn-primary btn-sm" data-exam-share>📝 Link & QR</button>
          <button type="button" class="btn btn-secondary btn-sm" data-exam-results title="Ergebnisse dieser Klassenarbeit: Punkte je Aufgabe und Schüler, Blätter, wer fehlt">📊 Ergebnisse</button>
          <button type="button" class="btn btn-secondary btn-sm" data-exam-block title="Einzelne Schüler (z. B. krank am Termin) sehen die Klassenarbeit nicht – ihr übriges Material schon">🚫 Schüler sperren${(l.blockedStudentIds || []).length ? ` (${l.blockedStudentIds.length})` : ''}</button>
          <button type="button" class="btn btn-secondary btn-sm" data-exam-link-try title="Selbst schreiben, als 🧪 Vorschau in einem neuen Tab – zählt nicht, beliebig oft">🧪 Ausprobieren</button>
          ${l.active ? '<button type="button" class="btn btn-secondary btn-sm" data-active="off">⏸ Deaktivieren</button>'
            : '<button type="button" class="btn btn-secondary btn-sm" data-active="on">▶ Aktivieren</button>'}`, this._unitsHtml(l.topics) + this._examResultsSlot(l))).join('')
          : '<div class="empty-state"><span class="empty-icon">📝</span><p>Für diese Klasse gibt es noch keine Klassenarbeit.</p></div>'}
        <div class="class-exams"></div>`;
      out.querySelectorAll('[data-exam-share]').forEach((btn) => btn.addEventListener('click', () => {
        const link = links.find((l) => l.id === btn.closest('[data-link]').dataset.link);
        this.app.linksView._openShareDialog(link, 'exam');
      }));
      // 📊 Ergebnisse: direkt an der Klassenarbeit aufklappen (Karte mit).
      this._bindExamResults(out);
      out.querySelectorAll('[data-exam-results]').forEach((btn) => btn.addEventListener('click', () => {
        const card = btn.closest('details[data-link]');
        if (card) card.open = true;
        const res = card?.querySelector('details[data-exam-res]');
        if (!res) return;
        res.open = true;
        res.scrollIntoView({ block: 'start', behavior: 'smooth' });
      }));
      out.querySelectorAll('[data-exam-block]').forEach((btn) => btn.addEventListener('click', () => {
        this._examBlockDialog(links.find((l) => l.id === btn.closest('[data-link]').dataset.link));
      }));
      out.querySelectorAll('[data-exam-link-try]').forEach((btn) => btn.addEventListener('click', async () => {
        const win = window.open('', '_blank');
        if (!win) { this.app.showToast('Der Browser hat den neuen Tab blockiert. Bitte Pop-ups für diese Seite erlauben.', 'error'); return; }
        const res = await this.app.api.tryClassbookExam(this._classId, btn.closest('[data-link]').dataset.link).catch((err) => ({ message: err.message }));
        if (failed(res) || !res?.token) { win.close(); this.app.showToast('Fehler: ' + (res?.message || 'Ausprobieren nicht möglich'), 'error'); return; }
        win.location.href = `/schueler/?k=${encodeURIComponent(res.token)}#preview=${encodeURIComponent(res.ticket)}&exam=${encodeURIComponent(res.linkId)}`;
      }));
      out.querySelectorAll('[data-exam-link-visible]').forEach((btn) => btn.addEventListener('click', async () => {
        const linkId = btn.closest('[data-link]').dataset.link;
        await this._call(this.app.api.setClassbookExamVisible(this._classId, linkId, !btn.dataset.examLinkVisible));
      }));
      this._bindActive(out);
      await this.app.classesView._renderExams({ id: this._classId }, out.querySelector('.class-exams'));
    });
  }

  // ---- 🏆 Quiz-Arena ----

  _renderContest() {
    this._section('contest', (cb, out) => {
      const links = cb.links.filter((l) => l.contest);
      // Wie die Inhaltsübersicht nach Bereichen und Abschnitten; Zuweisungen ohne (vorhandenen) Bereich stehen dahinter.
      const known = new Set(cb.nodes.map((n) => n.id));
      const placed = links.map((l) => (l.nodeId && known.has(l.nodeId) ? l : { ...l, nodeId: null }));
      const card = (l) => this._linkCard(l, '<button type="button" class="btn btn-secondary btn-sm" data-contest-links>🔗 Leitungs-Link & QR-Code</button>');
      out.innerHTML = `
        <p class="hint">🏆 Quiz-Arena starten öffnet den Wartebereich (z. B. am Beamer). Solange er offen ist, sehen die Schüler im
          Klassennotizbuch nur die Quiz-Arena und kommen mit einem Klick hinein; sonst ist sie bei ihnen ausgeblendet. Ohne Anmeldung
          geht es über den QR-Code im Wartebereich.</p>
        ${links.length ? `<div class="cb-tree">${this._contestLevel(cb, placed, null, card)}</div>`
          : '<div class="empty-state"><span class="empty-icon">🏆</span><p>Keine Zuweisung dieser Klasse hat die Quiz-Arena eingeschaltet.</p></div>'}`;
      out.querySelectorAll('details[data-node]').forEach((d) => d.addEventListener('toggle', () => {
        (this._closedNodes ||= new Set())[d.open ? 'delete' : 'add'](d.dataset.node);
      }));
      // Starten: gleich den Wartebereich in einem neuen Tab (Fenster vorab öffnen, sonst blockt der Browser).
      out.querySelectorAll('[data-contest]').forEach((btn) => btn.addEventListener('click', async (e) => {
        e.preventDefault();
        const win = window.open('', '_blank');
        const res = await this.app.api.contestShareLink(btn.closest('[data-link]').dataset.link).catch(() => null);
        if (!res?.hostUrl) {
          win?.close();
          this.app.showToast(res?.message || 'Die Quiz-Arena ließ sich nicht starten.', 'error');
          return;
        }
        if (win) win.location.href = res.hostUrl; else window.location.href = res.hostUrl;
      }));
      out.querySelectorAll('[data-contest-links]').forEach((btn) => btn.addEventListener('click', () => {
        this.app.linksView._openContestDialog({ id: btn.closest('[data-link]').dataset.link });
      }));
    });
  }

  /** Baum der Quiz-Arena: Bereiche und Abschnitte wie in der Inhaltsübersicht, nur Zweige mit Quiz-Arena, ohne Schalter. */
  _contestLevel(cb, links, parentId, card) {
    const under = (id) => links.filter((l) => l.nodeId === id).length
      + cb.nodes.filter((n) => n.parentId === id).reduce((s, n) => s + under(n.id), 0);
    const nodes = cb.nodes.filter((n) => n.parentId === parentId && under(n.id)).sort((a, b) => a.orderIndex - b.orderIndex);
    const entries = links.filter((l) => l.nodeId === parentId).sort((a, b) => a.order - b.order);
    return nodes.map((n) => `<details class="cb-node" data-node="${escapeAttr(n.id)}" ${this._closedNodes?.has(n.id) ? '' : 'open'}>
        <summary><span class="cb-node-title">${NODE_ICON[n.kind]} ${escapeHtml(n.title)}</span>
          <span class="hint">${under(n.id)} Lernthem${under(n.id) === 1 ? 'a' : 'en'}</span></summary>
        <div class="cb-node-body">${this._contestLevel(cb, links, n.id, card)}</div>
      </details>`).join('') + entries.map(card).join('');
  }

  // ---- ⚙ Klassenbuch-Link ----

  _renderSettings() {
    this._section('settings', (cb, out) => {
      const open = !!cb.firstLoginUntil;
      const until = open ? new Date(cb.firstLoginUntil).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) : '';
      const missing = cb.students.confirmed - cb.students.pinSeen;
      out.innerHTML = `
        <div class="cb-settings">
          <div class="cb-qr">${cb.qrSvg || ''}</div>
          <div>
            <h3>📒 Klassenbuch-Link ${escapeHtml(cb.className)}</h3>
            <p class="hint">Ein Link für das ganze Schuljahr: Schüler öffnen ihn, geben Namen und PIN ein und finden ihre Aufgaben,
              Ergebnisse und Blätter.</p>
            <div class="cb-url"><input type="text" readonly value="${escapeAttr(cb.url)}" class="search-input">
              <button type="button" class="btn btn-secondary btn-sm" id="cbCopy">📋 Kopieren</button>
              <button type="button" class="btn btn-secondary btn-sm" id="cbCopyQr" title="QR-Code als Bild in die Zwischenablage">🔳 QR-Code kopieren</button>
              <button type="button" class="btn btn-secondary btn-sm" id="cbCopySheet" title="QR-Code mit Titel und Link als Bild – z. B. für OneNote">🖼 Als Bild kopieren</button>
              <button type="button" class="btn btn-secondary btn-sm" id="cbCopyOneNote" title="Seite für OneNote: QR-Code als Bild, Link als Text und Klassencode">📓 OneNote-Seite kopieren</button>
              <button type="button" class="btn btn-secondary btn-sm" id="cbRenew" title="Neuer Link und Klassencode – die alten gelten dann nicht mehr">🔄 Neu</button></div>
            ${cb.code ? `<p class="cb-code-line">Klassencode für die App: <strong class="cb-code">${escapeHtml(cb.code)}</strong>
              <span class="hint">– in der Schüler-App unter ➕ eintippen oder den QR-Code scannen</span></p>` : ''}
            <h4>🔑 Erstanmeldung</h4>
            <p>${cb.students.pinSeen} von ${cb.students.confirmed} Schülern haben ihre PIN.
              ${missing > 0 ? `<span class="cr-missing">${missing} noch nicht</span>` : ''}</p>
            ${open
              ? `<p class="cb-open">🔓 Offen bis ${escapeHtml(until)} Uhr: Wer seine PIN noch nie gesehen hat, bekommt sie beim Anmelden angezeigt.</p>
                 <button type="button" class="btn btn-secondary" id="cbFirstLogin" data-open="false">🔒 Jetzt schließen</button>`
              : `<p class="hint">Im Unterricht freischalten: Dann bekommt jeder, der seine PIN noch nicht kennt, sie beim ersten Anmelden angezeigt.
                   Am Ende des Tages schließt sich die Erstanmeldung von selbst. Wer fehlt, bekommt seine PIN von dir (Klassenliste).</p>
                 <button type="button" class="btn btn-primary" id="cbFirstLogin" data-open="true">🔓 Erstanmeldung freischalten</button>`}
            <p class="hint">${cb.strict ? '🔒 Strikte Anmeldung: Nur wer in der Klassenliste steht, kommt hinein.'
              : 'Offene Klasse: Unbekannte Namen kommen als unbestätigte Einträge dazu – sie sehen ihre Aufgaben, aber Ergebnisse und Blätter erst nach deiner Bestätigung.'}
              <a href="#" id="cbStudents">Zur Klassenliste (PINs)</a></p>
          </div>
        </div>`;
      out.querySelector('#cbCopy').addEventListener('click', async () => {
        try { await navigator.clipboard.writeText(cb.url); this.app.showToast('Link kopiert.', 'success'); } catch (_) { out.querySelector('.cb-url input').select(); }
      });
      out.querySelector('#cbCopyQr').addEventListener('click', async () => {
        const ok = await copyQrSvgAsPng(out.querySelector('.cb-qr svg'));
        this.app.showToast(ok ? 'QR-Code kopiert' : 'QR-Code kopieren klappt hier nicht – bitte den Link nutzen.', ok ? 'success' : 'error');
      });
      out.querySelector('#cbCopySheet').addEventListener('click', async () => {
        const ok = await copyShareSheetAsPng({
          title: `Klassennotizbuch ${cb.className}`, subtitle: 'Link öffnen, Namen und PIN eingeben', svg: out.querySelector('.cb-qr svg'), url: cb.url,
        });
        this.app.showToast(ok ? 'Als Bild kopiert – in OneNote einfügen mit Strg+V.' : 'Als Bild kopieren klappt hier nicht.', ok ? 'success' : 'error');
      });
      out.querySelector('#cbCopyOneNote').addEventListener('click', async () => {
        const ok = await copyClassbookOneNote({ className: cb.className, url: cb.url, code: cb.code, qrSvg: cb.qrSvg });
        this.app.showToast(ok ? 'OneNote-Seite kopiert – in OneNote auf einer neuen Seite mit Strg+V einfügen.' : 'Kopieren klappt hier nicht – bitte den Link kopieren.', ok ? 'success' : 'error');
      });
      out.querySelector('#cbRenew').addEventListener('click', async () => {
        if (!(await this.app.appConfirm('Neuen Klassenbuch-Link erzeugen? Der bisherige Link, der Klassencode und ausgeteilte QR-Codes gelten dann nicht mehr. Schüler-Apps mit diesem Klassennotizbuch müssen es neu hinzufügen.'))) return;
        const res = await this.app.api.renewClassbookToken(this._classId);
        if (failed(res)) { this.app.showToast('Fehler: ' + (res?.message || '?'), 'error'); return; }
        this._cb = res;
        this._render();
      });
      out.querySelector('#cbFirstLogin').addEventListener('click', async (e) => {
        const res = await this.app.api.setClassbookFirstLogin(this._classId, e.currentTarget.dataset.open === 'true');
        if (failed(res)) { this.app.showToast('Fehler: ' + (res?.message || '?'), 'error'); return; }
        await this._classbook(true);
        this._render();
      });
      out.querySelector('#cbStudents').addEventListener('click', (e) => {
        e.preventDefault();
        this.app.classesView._openId = this._classId;
        this.app.navigateToView('teacher-classes');
      });
    });
  }

  // ==================== 📊 Ergebnisübersicht ====================
  // Je Zuweisung (Übungen) bzw. je Schüler, von grob nach fein aufklappbar: Zuweisung → Lernthema → Quiz → Schüler/Antwort.
  // Alles beginnt zugeklappt (Wunsch: sonst schnell unübersichtlich). Klassenarbeiten stehen bei 📝 Klassenarbeiten.

  /** Ergebnisse im gewählten Zeitraum (Schuljahr, letzte 4 Wochen, letzte Woche). */
  _inRange(list) {
    const days = { '28': 28, '7': 7 }[this._range];
    if (!days) return list;
    const since = Date.now() - days * 86400000;
    return list.filter((r) => new Date(r.timestamp).getTime() >= since);
  }

  _rangeBar() {
    const opts = [['year', 'Ganzes Schuljahr'], ['28', 'Letzte 4 Wochen'], ['7', 'Letzte 7 Tage']];
    return `<div class="cr-works-bar cr-range"><span class="hint">Zeitraum</span>
      ${opts.map(([v, label]) => `<button type="button" class="btn btn-sm ${this._range === v ? 'btn-primary' : 'btn-secondary'}" data-range="${v}">${label}</button>`).join('')}</div>`;
  }

  _bindRange(out, again) {
    out.querySelectorAll('[data-range]').forEach((btn) => btn.addEventListener('click', () => {
      this._range = btn.dataset.range;
      savePref('lm_cr_range', this._range);
      again();
    }));
  }

  /** Schülerzeile auf-/zuklappen: darunter seine Antworten zu diesem Quiz. */
  _bindAnswerRows(out) {
    out.querySelectorAll('tr[data-answers]').forEach((tr) => tr.addEventListener('click', () => {
      const next = tr.nextElementSibling;
      if (next?.classList.contains('cr-answer-row')) { next.remove(); tr.classList.remove('open'); return; }
      const row = document.createElement('tr');
      row.className = 'cr-answer-row';
      row.innerHTML = `<td colspan="${tr.children.length}">${this._answersById.get(tr.dataset.answers) || ''}</td>`;
      tr.after(row);
      tr.classList.add('open');
    }));
  }

  /** Antworten eines Durchlaufs zu einem Quiz – wie „Details anzeigen“ der Ergebniskarte. */
  _answersHtml(list) {
    return `<div class="result-detail-list">${list.map((d) => `
      <div class="result-detail-item ${d.informational ? '' : d.isCorrect ? 'correct' : 'wrong'}">
        <span class="result-detail-icon">${d.informational ? 'ℹ️' : d.isCorrect ? '✅' : '❌'}</span>
        <div><strong>${escapeHtml(d.moduleName || d.moduleTitle || d.title || '')}</strong>${d.pts && !d.informational ? `<span class="result-detail-pts">${fmtP(d.pts.earned)} / ${fmtP(d.pts.max)} P</span>` : ''}
          ${d.userAnswer !== undefined ? `<br>Antwort: ${escapeHtml(String(d.userAnswer))}` : ''}
          ${d.correctAnswer !== undefined && d.correctAnswer !== '' ? `<br>Korrekt: ${escapeHtml(String(d.correctAnswer))}` : ''}
        </div></div>`).join('') || '<p class="hint">Keine Antworten gespeichert.</p>'}</div>`;
  }

  /** Bestes Ergebnis eines Schülers zu einem Quiz über seine Durchläufe – mit den Antworten dieses Durchlaufs. */
  _bestFor(unit, runs) {
    const ids = new Set(unit.ids || [unit.id]);
    let best = null;
    let count = 0;
    let last = null;
    for (const r of runs) {
      const mine = (r.details || []).filter((d) => d && d.moduleId && ids.has(d.moduleId));
      if (!mine.length) continue;
      count++;
      if (!last || new Date(r.timestamp) > new Date(last)) last = r.timestamp;
      const s = unitScore(mine);
      if (!best || (s.ratio ?? -1) > (best.ratio ?? -1)) best = { ...s, answers: mine };
    }
    return best ? { ...best, count, last } : null;
  }

  _scoreHtml(b) {
    if (!b) return '<span class="cr-missing">noch nicht</span>';
    if (b.ratio === null) return '<span class="cb-done">✓</span>';
    const p = Math.round(b.ratio * 100);
    return `<span class="result-score ${pctClass(p)}">${b.pts ? `${fmtP(b.earned)}/${fmtP(b.max)} P · ` : ''}${p} %</span>`;
  }

  /** Zusammenfassung einer Ebene: wie viele mit Ergebnis, Ø, wer fehlt. */
  _metaHtml(bests, total) {
    const done = bests.filter(Boolean);
    const scored = done.filter((b) => b.ratio !== null);
    const avgPct = scored.length ? Math.round((scored.reduce((a, b) => a + b.ratio, 0) / scored.length) * 100) : null;
    const missing = total - done.length;
    return `${done.length} von ${total}${avgPct !== null ? ` · Ø <span class="result-score ${pctClass(avgPct)}">${avgPct} %</span>` : ''}${missing > 0 ? ` · <span class="cr-missing">${missing} ohne Ergebnis</span>` : ''}`;
  }

  /** Module einer Zuweisung, nach Lernthemen; Dokumente stehen unter 👥 Schülerdaten (✍️ Blätter). */
  _topicsOf(l) {
    const quiz = (u) => !isDocLike(u) && u.type !== 'attachment';
    const byId = new Map(l.units.map((u) => [u.id, u]));
    const groups = (l.topics?.length ? l.topics : [{ id: l.id, title: l.name, unitIds: l.units.map((u) => u.id) }])
      .map((t) => ({ ...t, units: (t.unitIds || []).map((id) => byId.get(id)).filter((u) => u && quiz(u)) }))
      .filter((t) => t.units.length);
    return groups;
  }

  async _renderByLink() {
    const classId = this._classId;
    const out = this._out;
    out.innerHTML = '<p class="hint">Wird geladen …</p>';
    let data;
    try { data = await this._overview(true); } catch (err) { data = { message: err.message }; }
    if (classId !== this._classId || this._tab !== 'overview' || this._overviewSub !== 'links') return;
    if (failed(data) || !data.links) { out.innerHTML = `<p class="hint">Fehler: ${escapeHtml(data?.message || '?')}</p>`; return; }
    const students = data.students.filter((s) => !s.pending);
    const results = this._inRange((this._data?.results || []).filter((r) => r.mode !== 'exam'));
    this._answersById = new Map();
    let n = 0;
    const openLink = this._overviewLink;
    this._overviewLink = null;
    const linkHtml = (l) => {
      const runsOf = (sid) => results.filter((r) => r.linkId === l.id && r.studentId === sid);
      const topics = this._topicsOf(l);
      if (!topics.length) return '';
      const all = topics.flatMap((t) => t.units);
      // Je Schüler über die ganze Zuweisung: Ø seiner besten Ergebnisse je Quiz.
      const overall = (units, sid) => {
        const bs = units.map((u) => this._bestFor(u, runsOf(sid))).filter(Boolean);
        if (!bs.length) return null;
        const sc = bs.filter((b) => b.ratio !== null);
        return { ratio: sc.length ? sc.reduce((a, b) => a + b.ratio, 0) / sc.length : null };
      };
      const unitHtml = (u) => {
        const bests = students.map((s) => this._bestFor(u, runsOf(s.id)));
        return `<details class="cr-level cr-l3"><summary><span class="result-group-title">${TYPE_ICON[u.type] || '🧩'} ${escapeHtml(u.title || 'Quiz')}</span>
            <span class="result-group-meta">${this._metaHtml(bests, students.length)}</span></summary>
          <table class="class-students cr-table cr-answers"><thead><tr><th>Schüler</th><th>Bestes</th><th>Durchläufe</th><th>Zuletzt</th></tr></thead>
          <tbody>${students.map((s, i) => {
            const b = bests[i];
            if (!b) return `<tr class="cr-row-missing"><td>${escapeHtml(s.name)}</td><td colspan="3"><span class="cr-missing">noch nicht</span></td></tr>`;
            const key = `a${n++}`;
            this._answersById.set(key, this._answersHtml(b.answers));
            return `<tr data-answers="${key}" title="Klicken: Antworten"><td>▸ ${escapeHtml(s.name)}</td><td>${this._scoreHtml(b)}</td><td>${b.count}</td><td>${date(b.last)}</td></tr>`;
          }).join('')}</tbody></table></details>`;
      };
      const topicHtml = (t) => `<details class="cr-level cr-l2"><summary><span class="result-group-title">📘 ${escapeHtml(t.title)}</span>
          <span class="result-group-meta">${t.units.length} Quiz${t.units.length === 1 ? '' : 'ze'} · ${this._metaHtml(students.map((s) => overall(t.units, s.id)), students.length)}</span></summary>
        ${t.units.map(unitHtml).join('')}</details>`;
      return `<details class="result-group cr-level cr-l1" ${openLink === l.id ? 'open' : ''}><summary><span class="result-group-title">🔗 ${escapeHtml(l.name)}${l.active ? '' : ' <small class="class-pending-note">ausgeblendet</small>'}</span>
          <span class="result-group-meta">${this._metaHtml(students.map((s) => overall(all, s.id)), students.length)}</span></summary>
        ${topics.length === 1 ? topics[0].units.map(unitHtml).join('') : topics.map(topicHtml).join('')}</details>`;
    };
    const body = data.links.map(linkHtml).join('');
    out.innerHTML = `${this._rangeBar()}
      <p class="hint">Zum Üben zugewiesene Quizze: aufklappen bis zum einzelnen Schüler, Klick auf ihn zeigt seine Antworten. Es zählt sein bestes Ergebnis.
        Klassenarbeiten stehen unter 📝 Klassenarbeiten, Dokumente unter 👥 Schülerdaten.</p>
      ${body || '<div class="empty-state"><span class="empty-icon">📊</span><p>In den Zuweisungen dieser Klasse steckt noch kein Quiz.</p></div>'}`;
    this._bindRange(out, () => this._renderByLink());
    this._bindAnswerRows(out);
    if (openLink) out.querySelector('.cr-l1[open]')?.scrollIntoView({ block: 'start' });
  }

  async _renderByStudent() {
    const classId = this._classId;
    const out = this._out;
    out.innerHTML = '<p class="hint">Wird geladen …</p>';
    let data;
    try { data = await this._overview(true); } catch (err) { data = { message: err.message }; }
    if (classId !== this._classId || this._tab !== 'overview' || this._overviewSub !== 'students') return;
    if (failed(data) || !data.links || !this._data) { out.innerHTML = `<p class="hint">Fehler: ${escapeHtml(data?.message || '?')}</p>`; return; }
    const { rows } = this._rows();
    this._answersById = new Map();
    let n = 0;
    const linksById = new Map(data.links.map((l) => [l.id, l]));
    const studentHtml = (row) => {
      const list = this._inRange(row.results);
      const byLink = new Map();
      for (const r of list) {
        const key = r.linkId || r.linkName || '—';
        if (!byLink.has(key)) byLink.set(key, []);
        byLink.get(key).push(r);
      }
      const unitRow = (u, runs) => {
        const b = this._bestFor(u, runs);
        if (!b) return `<tr class="cr-row-missing"><td>${TYPE_ICON[u.type] || '🧩'} ${escapeHtml(u.title || 'Quiz')}</td><td colspan="3"><span class="cr-missing">noch nicht</span></td></tr>`;
        const key = `s${n++}`;
        this._answersById.set(key, this._answersHtml(b.answers));
        return `<tr data-answers="${key}" title="Klicken: Antworten"><td>▸ ${TYPE_ICON[u.type] || '🧩'} ${escapeHtml(u.title || 'Quiz')}</td><td>${this._scoreHtml(b)}</td><td>${b.count}</td><td>${date(b.last)}</td></tr>`;
      };
      const table = (units, runs) => `<table class="class-students cr-table cr-answers"><thead><tr><th>Quiz</th><th>Bestes</th><th>Durchläufe</th><th>Zuletzt</th></tr></thead>
        <tbody>${units.map((u) => unitRow(u, runs)).join('')}</tbody></table>`;
      const linkHtml = ([key, runs]) => {
        const l = linksById.get(key);
        const exam = runs.some((r) => r.mode === 'exam');
        const name = l?.name || runs[0].linkName || 'Ohne Link';
        const metaRuns = `${runs.length === 1 ? '1 Durchlauf' : `${runs.length} Durchläufe`} · Ø ${pct(avg(runs))}`;
        // Klassenarbeit (oder Zuweisung, die es nicht mehr gibt): die Aufgaben der letzten Abgabe.
        if (exam || !l) {
          const r = runs.reduce((a, x) => (new Date(x.timestamp) > new Date(a.timestamp) ? x : a));
          const key2 = `s${n++}`;
          this._answersById.set(key2, this._answersHtml(r.details || []));
          return `<details class="cr-level cr-l2"><summary><span class="result-group-title">${exam ? '📝' : '🔗'} ${escapeHtml(name)}</span>
              <span class="result-group-meta">${exam ? `<span class="result-score ${pctClass(r.percentage)}">${fmtP(r.score)} / ${fmtP(r.totalQuestions)} P · ${r.percentage} %</span> · ${date(r.timestamp)}` : metaRuns}</span></summary>
            ${this._answersById.get(key2)}</details>`;
        }
        const topics = this._topicsOf(l);
        return `<details class="cr-level cr-l2"><summary><span class="result-group-title">🔗 ${escapeHtml(name)}</span>
            <span class="result-group-meta">${metaRuns}</span></summary>
          ${topics.length === 1 ? table(topics[0].units, runs) : topics.map((t) => `<details class="cr-level cr-l3"><summary><span class="result-group-title">📘 ${escapeHtml(t.title)}</span></summary>${table(t.units, runs)}</details>`).join('')}
        </details>`;
      };
      const meta = list.length ? `${runs(list.length)} · Ø ${pct(avg(list))} · zuletzt ${date(list.reduce((a, r) => (new Date(r.timestamp) > new Date(a.timestamp) ? r : a)).timestamp)}`
        : '<span class="cr-missing">keine Ergebnisse</span>';
      return `<details class="result-group cr-level cr-l1"><summary><span class="result-group-title">👤 ${escapeHtml(row.label)}${row.pending ? ' <small class="class-pending-note">unbestätigt</small>' : ''}</span>
          <span class="result-group-meta">${meta}</span></summary>
        ${[...byLink.entries()].map(linkHtml).join('') || '<p class="hint">Im gewählten Zeitraum nichts bearbeitet.</p>'}</details>`;
    };
    out.innerHTML = `${this._rangeBar()}
      <p class="hint">Je Schüler seine Zuweisungen und Klassenarbeiten; Klick auf ein Quiz zeigt die Antworten. Dokumente stehen unter 👥 Schülerdaten.</p>
      ${rows.map(studentHtml).join('') || '<div class="empty-state"><p>Die Klasse hat noch keine Schüler.</p></div>'}`;
    this._bindRange(out, () => this._renderByStudent());
    this._bindAnswerRows(out);
  }

  // ---- 📝 Klassenarbeit: Ergebnisse direkt an der Klassenarbeit ----

  /** Aufklappbarer Bereich unter einer Klassenarbeit; geladen wird beim Aufklappen. */
  _examResultsSlot(l) {
    return `<details class="cr-level cr-exam-res" data-exam-res="${escapeAttr(l.id)}"><summary><span class="result-group-title">📊 Ergebnisse und Blätter</span>
      <span class="result-group-meta">Punkte je Aufgabe und Schüler</span></summary><div class="cr-exam-res-body"><p class="hint">Wird geladen …</p></div></details>`;
  }

  _bindExamResults(out) {
    out.querySelectorAll('details[data-exam-res]').forEach((d) => d.addEventListener('toggle', () => {
      if (d.open) void this._fillExamResults(d);
    }));
  }

  async _fillExamResults(d) {
    const linkId = d.dataset.examRes;
    const body = d.querySelector('.cr-exam-res-body');
    const [res, works] = await Promise.all([this.app.api.getClassResults(this._classId), this.app.api.listWorks({ classId: this._classId }).catch(() => [])]);
    if (failed(res)) { body.innerHTML = `<p class="hint">Fehler: ${escapeHtml(res?.message || '?')}</p>`; return; }
    this._data = res; // frisch: Abgaben seit dem Öffnen der Klasse
    const test = { results: res.results.filter((r) => r.linkId === linkId) };
    const { rows } = this._rows();
    // 🧪 Probeabgaben der Lehrkraft (Ausprobieren): eigene Tabelle, zählt nicht, lässt sich aber zum Üben bewerten.
    const trial = { results: (res.preview || []).filter((r) => r.linkId === linkId) };
    const trialRows = [...new Set(trial.results.map((r) => r.studentId))].map((key) => ({ key, label: '🧪 Testschüler' }));
    // Aufgaben aus dem Blatt (Nummer, Titel, Text) – frisch, falls es inzwischen geändert wurde.
    const infos = new Map();
    for (const r of [...test.results, ...trial.results]) {
      const key = [...new Set((r.details || []).map((x) => x?.inDoc).filter(Boolean))].sort().join(',');
      if (key && !infos.has(key)) infos.set(key, r);
    }
    const loaded = await Promise.all([...infos.values()].map((r) => this.app.resultsView.examTasksOf(r, { fresh: true })));
    const info = { tasks: new Map(loaded.flatMap((x) => [...x.tasks])), byModule: Object.assign({}, ...loaded.map((x) => x.byModule)) };
    const sheets = (Array.isArray(works) ? works : []).filter((w) => w.linkId === linkId);
    const when = (x) => new Date(x).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    body.innerHTML = `${test.results.length ? this._examMatrix(test, rows, info) : '<p class="hint">Noch keine Abgabe. Wer gerade schreibt, steht ganz unten.</p>'}
      ${trial.results.length ? `<div class="cr-exam-trial"><p class="hint">🧪 Ausprobiert – zählt nicht, zum Üben der Bewertung (Zeile anklicken):</p>${this._examMatrix(trial, trialRows, info)}</div>` : ''}
      ${sheets.length ? `<details class="cr-level cr-l2"><summary><span class="result-group-title">✍️ Blätter</span><span class="result-group-meta">${sheets.length}</span></summary>
        <ul class="cr-works-list">${sheets.sort((a, b) => a.studentName.localeCompare(b.studentName, 'de')).map((w) => `
          <li data-id="${escapeAttr(w.id)}"><span class="cr-work-title">${escapeHtml(w.studentName)} – ${escapeHtml(w.moduleTitle || 'Dokument')}</span>
            <span class="hint">${escapeHtml(when(w.updatedAt))}</span>
            ${workBadges(w)}
            <button type="button" class="btn btn-secondary btn-sm btn-work-open">👁 Ansehen</button></li>`).join('')}</ul></details>` : ''}`;
    this._bindExamMatrix(body, { results: [...test.results, ...trial.results] },
      () => this._examMatrix(test, rows, info) + this._examMatrix(trial, trialRows, info));
    bindWorkCompare(body, this.app, () => this._fillExamResults(d));
    body.querySelectorAll('.btn-work-open').forEach((btn) => btn.addEventListener('click', async () => {
      btn.disabled = true;
      try {
        const full = await this.app.api.getWork(btn.closest('li').dataset.id);
        if (failed(full)) throw new Error(full?.message || 'nicht gefunden');
        const { openStudentWork } = await import('../ink/ink-open.js');
        await openStudentWork(this.app.api, full);
      } catch (err) {
        this.app.showToast(`Blatt: ${err.message}`, 'error');
      }
      btn.disabled = false;
    }));
  }

}
