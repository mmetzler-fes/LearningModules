import { escapeHtml, escapeAttr, copyQrSvgAsPng, copyShareSheetAsPng, copyOneNotePage } from '../utils.js';
import { LINK_MODE_LABELS } from './login.js';
import { TagFilter, TagPicker, renderAreaGroups, chipHtml } from './tags.js';
import { GRADABLE_TYPES, ARENA_TYPE_SECONDS } from '../../lm-editor/src/modules/answer-eval.js';
import { saveRedirectFile } from './contest.js';
import { pickClass } from './classes.js';
import { downloadBlob } from '../api.js';
import { helpHint } from './help-view.js';
import { contentCounts, contentText } from '../../lm-editor/src/doc/doc-quiz.js';

// ==================== THEMEN-LINKS ====================

const ALL_MODES = ['quiz', 'exam', 'learn', 'companion', 'contest'];

/** Auswahl "Alle Klassen" im Reiter Klassen. */
const ALL_CLASSES = '__all__';

/** Ansicht und Klassenauswahl merkt sich nur der eigene Browser. */
function loadPref(key) {
  try { return localStorage.getItem(key); } catch (_) { return null; }
}
function savePref(key, value) {
  try { if (value) localStorage.setItem(key, value); else localStorage.removeItem(key); } catch (_) { /* egal */ }
}
/** Modi, zwischen denen Schüler über "Link & QR" wählen. */
const PRACTICE_MODES = ['quiz', 'learn', 'companion'];

/** Texte des Freigabe-Dialogs je Link. */
const SHARE_TEXTS = {
  practice: {
    title: '🔗 Schülerfreigabe – Link zum Üben',
    hint: 'Schüler öffnen den Link oder scannen den Code, geben ihren Namen ein und wählen, wie sie üben '
      + '(Quiz, Lernen mit Lösungen, Lernbegleitung – je nachdem, was du freigegeben hast).',
  },
  quick: {
    title: '🌐 Quick-Link (anonym)',
    hint: 'Ein Link für alle, ohne Anmeldung: Wer ihn hat, kommt hinein, und nichts wird gespeichert. '
      + 'Für eine Klasse mit Ergebnissen: Quick-Link im Klassennotizbuch.',
  },
  anonymous: {
    title: '🌐 Anonymer Link',
    hint: 'Ohne Anmeldung: Wer den Link hat, kommt hinein, und nichts wird gespeichert. „🚫 Zurückziehen“ macht ihn ungültig.',
  },
  anonymousExam: {
    title: '🌐 Probearbeit – anonymer Link',
    hint: 'Ohne Klasse: Schüler wählen einen beliebigen Namen, sehen am Ende ihr Ergebnis, gespeichert wird nichts. Die echte Klassenarbeit läuft über das Klassennotizbuch.',
  },
  exam: {
    title: '📝 Klassenarbeit – eigener Link',
    hint: 'Dieser Link führt direkt in die Klassenarbeit – getrennt vom Übungslink. Wer ihn hat, kommt hinein: '
      + 'erst zu Beginn zeigen und danach mit „Zurückziehen“ oder „Neu“ schließen.',
  },
};

/**
 * Verwaltung der Themen-Links: benannte Zugänge wie "TG12 Informatik
 * Arduino", die eine Auswahl aus den eigenen Themen bündeln und festlegen,
 * in welchen Modi damit gearbeitet werden darf.
 */
export class LinksView {
  constructor(app) {
    this.app = app;

    this._list        = document.getElementById('linksList');
    this._btnNew      = document.getElementById('btnNewLink');
    this._formBox     = document.getElementById('linkFormContainer');
    this._form        = document.getElementById('linkForm');
    this._formTitle   = document.getElementById('linkFormTitle');
    this._nameInput   = document.getElementById('linkName');
    this._passwordInput = document.getElementById('linkPassword');
    this._chkSingle   = document.getElementById('linkSingleAttempt');
    this._singleRow   = document.getElementById('linkSingleAttemptRow');
    this._modesBox    = document.getElementById('linkModes');
    this._tagPicker   = new TagPicker(app, document.getElementById('linkTags'));
    this._treeBox     = document.getElementById('linkTopicTree');
    this._btnCancel   = document.getElementById('btnCancelLink');
    this._selectionSummary = document.getElementById('linkSelectionSummary');
    this._companionRow = document.getElementById('linkCompanionRow');
    this._contestRow   = document.getElementById('linkContestRow');
    this._contestTimes = document.getElementById('linkContestTimes');
    /** Eigene Zeiten je Aufgabe im Formular: Modul-ID → Sekunden. */
    this._contestSeconds = {};

    /** Auswahl im Formular: topicId → { all, moduleIds:Set }. */
    this._selection = new Map();
    this._editId = null;

    // Themen (Regeln) | Klassen (Klassenlinks)
    this._tabs        = document.querySelectorAll('[data-links-tab]');
    this._rulesBar    = document.getElementById('linkRulesBar');
    this._classBar    = document.getElementById('linkClassBar');
    this._classYearSel = document.getElementById('linkClassYear');
    this._classSel    = document.getElementById('linkClassSelect');
    this._tab = loadPref('lm_links_tab') === 'classes' ? 'classes' : 'rules';
    this._classYear = null;
    this._classId = loadPref('lm_links_class') || ALL_CLASSES;
    this._classes = [];
    /** Nach dem Erzeugen eines Klassenlinks: welchen Dialog gleich öffnen. */
    this._pending = null;

    this._filter = new TagFilter(app, {
      searchInput: document.getElementById('linkTagSearch'),
      chipList: document.getElementById('linkTagFilterChips'),
      modeToggle: document.getElementById('linkTagFilterAll'),
      onChange: () => this._renderList(),
    });
    // Filter der Themenauswahl im Formular – bei vielen Lernthemen sonst
    // eine endlose Liste. Ohne Tag zeigt er alles.
    this._treeFilter = new TagFilter(app, {
      searchInput: document.getElementById('linkTreeTagSearch'),
      chipList: document.getElementById('linkTreeTagChips'),
      modeToggle: document.getElementById('linkTreeTagFilterAll'),
      onChange: () => this._renderTree(),
      // Die Auswahl der Themengebiete gehört zur Seite, nicht ins Formular.
      areaButton: false,
    });

    this._bindEvents();
  }

  _bindEvents() {
    this._btnNew?.addEventListener('click', () => this._openEditor(null));
    this._btnCancel?.addEventListener('click', () => this._closeEditor());
    this._form?.addEventListener('submit', (e) => this._onSubmit(e));

    // Die Einmal-Teilnahme greift nur in der Klassenarbeit – sonst wäre die
    // Option eine leere Zusage.
    this._modesBox?.addEventListener('change', () => this._syncModeDependentFields());
    // Die Standardzeit steht als Platzhalter bei jeder einzelnen Aufgabe.
    document.getElementById('linkContestSeconds')?.addEventListener('input', () => this._renderContestTimes());

    this._tabs.forEach((btn) => btn.addEventListener('click', () => {
      this._tab = btn.dataset.linksTab;
      savePref('lm_links_tab', this._tab);
      this._renderList();
    }));
    this._classYearSel?.addEventListener('change', async () => {
      this._classYear = this._classYearSel.value;
      await this._loadClasses();
      this._renderList();
    });
    this._classSel?.addEventListener('change', () => {
      this._classId = this._classSel.value || null;
      savePref('lm_links_class', this._classId);
      this._renderList();
    });
  }

  // ---------- Klassen ----------

  /** Schuljahre und Klassen für die Klassenansicht. */
  async _loadClassBar() {
    const info = await this.app.api.getSchoolYear();
    const years = Array.isArray(info?.years) ? info.years : [];
    if (!this._classYear || !years.includes(this._classYear)) this._classYear = info?.current || years[0] || null;
    this._classYearSel.innerHTML = years
      .map((y) => `<option value="${escapeAttr(y)}" ${y === this._classYear ? 'selected' : ''}>${escapeHtml(y)}${y === info.current ? ' (aktuell)' : ''}</option>`)
      .join('');
    await this._loadClasses();
  }

  async _loadClasses() {
    const classes = this._classYear ? await this.app.api.getClasses(this._classYear) : [];
    this._classes = Array.isArray(classes) ? classes : [];
    // "Alle Klassen" zeigt jeden Klassenlink des Schuljahrs – sonst sieht man
    // nach dem Erzeugen eines Links für TG12-1 die von TG12-2 nicht mehr.
    if (this._classId !== ALL_CLASSES && !this._classes.some((c) => c.id === this._classId)) this._classId = ALL_CLASSES;
    if (!this._classes.length) this._classId = null;
    const total = this._classes.reduce((n, c) => n + (c.linkCount || 0), 0);
    this._classSel.innerHTML = this._classes.length
      ? `<option value="${ALL_CLASSES}" ${this._classId === ALL_CLASSES ? 'selected' : ''}>Alle Klassen${total ? ` (${total})` : ''}</option>`
        + this._classes.map((c) => `<option value="${escapeAttr(c.id)}" ${c.id === this._classId ? 'selected' : ''}>${escapeHtml(c.name)}${c.linkCount ? ` (${c.linkCount})` : ''}</option>`).join('')
      : '<option value="">– keine Klassen –</option>';
  }

  /**
   * Nach dem Erzeugen eines Klassenlinks: zur Klassenübersicht wechseln, die
   * Klasse auswählen und Link & QR (bzw. Klassenarbeit, Quiz-Arena) gleich
   * öffnen – so fühlt sich der Ablauf an wie bisher, nur mit Klasse.
   */
  showClassLink(link, kind = 'practice') {
    this._tab = 'classes';
    savePref('lm_links_tab', 'classes');
    this._classYear = link.schoolYear || null;
    // Auf "Alle Klassen" wechseln: Der neue Link steht oben in seiner Klasse,
    // und die Links der übrigen Klassen bleiben sichtbar.
    this._classId = ALL_CLASSES;
    savePref('lm_links_class', ALL_CLASSES);
    this._pending = kind ? { id: link.id, kind } : null;
    if (document.getElementById('view-teacher-links')?.classList.contains('active')) this.refresh();
    else this.app.navigateToView('teacher-links');
  }

  /**
   * Quick-Link eines Lernthemas (`kind` 'topic') bzw. Notebook-Knotens
   * ('node'): ein Link ohne Klasse, Schüler wählen sie aus der Auswahl.
   * Gibt es noch keinen, erst die Klassen wählen und erstellen; danach
   * Link & QR mit „Anpassen“ und „Zurückziehen“.
   */
  async openQuickLink({ kind, id, title }) {
    let res = await this.app.api.getQuickLink(kind, id).catch(() => null);
    if (typeof res?.exists !== 'boolean') { this.app.showToast('Fehler: ' + (res?.message || 'Quick-Link nicht abrufbar'), 'error'); return; }
    if (!res.exists) {
      res = await this.app.api.saveQuickLink(kind, id, []).catch(() => null);
      if (!res?.exists) { this.app.showToast('Fehler: ' + (res?.message || 'Quick-Link konnte nicht erstellt werden.'), 'error'); return; }
      linksChanged();
    } else if (kind === 'node') {
      // Der Inhalt folgt dem Knoten: neu dazugekommene Lernthemen gleich aufnehmen.
      const again = await this.app.api.saveQuickLink(kind, id, res.quick.classes.map((c) => c.id)).catch(() => null);
      if (again?.exists) res = again;
    }
    if (res.notReleased?.length) this.app.showToast(`Nicht freigegeben, daher nicht dabei: ${res.notReleased.join(', ')}.`, 'info');
    await this._openShareDialog(res, 'practice');
  }

  /** Klassen des offenen Quick-Links ändern – Link und QR-Code bleiben. */
  async _editQuickClasses() {
    const quick = this._shareData?.quick;
    if (!quick) return;
    const picked = await pickClass(this.app, {
      title: `✏️ Quick-Link – ${this._shareData.name}`,
      hint: 'Aus diesen Klassen wählen Schüler nach dem Öffnen. Link und QR-Code bleiben gleich. '
        + 'Eine abgewählte Klasse behält ihren Klassenlink mit allen Ergebnissen.',
      multiple: true,
      preselected: quick.classes.map((c) => c.id),
      okLabel: '💾 Übernehmen',
      allowNone: true,
    });
    if (!picked) return;
    const kind = quick.nodeId ? 'node' : 'topic';
    const res = await this.app.api.saveQuickLink(kind, quick.nodeId || quick.topicId, picked.map((c) => c.id)).catch(() => null);
    if (!res?.exists) { this.app.showToast('Fehler: ' + (res?.message || 'Speichern fehlgeschlagen'), 'error'); return; }
    this.app.showToast('Klassen des Quick-Links angepasst.', 'success');
    await this._loadShare(false);
    if (document.getElementById('view-teacher-links')?.classList.contains('active')) this.refresh();
  }

  /**
   * Klassen wählen und Klassenlinks aus der Regel erzeugen. `adopt`: alten
   * Link der Regel übergeben – der gehört genau einer Klasse.
   */
  async _shareForClass(rule, kind, adopt = false) {
    const picked = await pickClass(this.app, {
      title: adopt ? `🏫 Alter Link – ${rule.name}` : `🔗 ${rule.name}`,
      hint: adopt
        ? 'Welcher Klasse gehört der alte Link? Ausgeteilte QR-Codes bleiben gültig, Ergebnisse stehen ab jetzt unter der Klasse.'
        : 'Für welche Klassen? Ergebnisse über einen Link stehen dann unter seiner Klasse.',
      multiple: !adopt,
    });
    const classes = Array.isArray(picked) ? picked : picked ? [picked] : [];
    if (!classes.length) return;
    await this.createClassLinks(classes, (klasse) => this.app.api.createClassLink(rule.id, klasse.id, adopt), kind);
  }

  /**
   * Klassenlinks für mehrere Klassen nacheinander erzeugen. Bei genau einem
   * Link öffnet sich gleich sein Dialog; bei mehreren zeigt "Alle Klassen"
   * sie zusammen, jeder oben in seiner Klasse.
   */
  async createClassLinks(classes, create, kind = 'practice') {
    const made = [];
    const errors = [];
    for (const klasse of classes) {
      const link = await create(klasse).catch(() => null);
      if (link && link.id) made.push(link);
      else errors.push(`${klasse.name}: ${link?.message || 'Link konnte nicht erzeugt werden.'}`);
    }
    if (errors.length) this.app.showToast('Fehler: ' + errors.join(' · '), 'error');
    if (made.length === 0) return;
    if (made.length === 1) { this.showClassLink(made[0], kind); return; }
    this.app.showToast(`${made.length} Klassenlinks: ${made.map((l) => l.className).join(', ')}.`, 'success');
    this.showClassLink(made[0], null);
  }

  /** Den gemerkten Dialog öffnen, sobald die Liste steht. */
  _openPending() {
    const pending = this._pending;
    this._pending = null;
    const link = pending && (this._links || []).find((l) => l.id === pending.id);
    if (!link || !link.active) return;
    const modes = link.modes || [];
    let kind = pending.kind;
    if (kind === 'practice' && !this._hasPractice(link)) kind = modes.includes('exam') ? 'exam' : 'contest';
    if (kind === 'contest') this._openContestDialog(link);
    else this._openShareDialog(link, kind);
  }

  // ---------- Liste ----------

  async refresh() {
    await this.app.loadTags();
    // Für den Auswahlbaum zählen nicht nur die eigenen Themen, sondern auch
    // die, auf die ich ein Nutzungsrecht aus dem Shop habe.
    try {
      this._usableTopics = await this.app.api.getUsableTopics();
    } catch (_) {
      this._usableTopics = [];
    }
    if (!Array.isArray(this._usableTopics)) this._usableTopics = [];
    this._links = await this.app.api.getLinks();
    if (!Array.isArray(this._links)) this._links = [];
    await this._loadClassBar();
    this._filter.render();
    this._renderList();
    if (this._pending) this._openPending();
  }

  _renderList() {
    if (!this._list) return;
    this._tabs.forEach((btn) => btn.classList.toggle('active', btn.dataset.linksTab === this._tab));
    this._rulesBar?.classList.toggle('hidden', this._tab !== 'rules');
    this._classBar?.classList.toggle('hidden', this._tab !== 'classes');
    if (this._tab === 'classes') return this._renderClassLinks();

    const rules = (this._links || []).filter((l) => !l.classId && this._filter.matches(l));
    const anonCount = rules.filter((l) => l.anonymousLink).length;
    const links = this._onlyAnon ? rules.filter((l) => l.anonymousLink) : rules;

    this._list.innerHTML = '';
    // Anonyme Links sollen sich nicht unbemerkt verbreiten: hier sind sie auf einen Blick.
    if (anonCount) {
      const bar = document.createElement('label');
      bar.className = 'hint';
      bar.style.cssText = 'display:block; margin-bottom:10px;';
      bar.innerHTML = `<input type="checkbox" id="linksOnlyAnon" ${this._onlyAnon ? 'checked' : ''}> 🌐 Nur anonyme Links zeigen (${anonCount})`;
      bar.querySelector('input').addEventListener('change', (e) => { this._onlyAnon = e.target.checked; this._renderList(); });
      this._list.appendChild(bar);
    }
    if (links.length === 0 && !this._onlyAnon) {
      this._list.innerHTML = `
        <div class="empty-state">
          <span class="empty-icon">🔗</span>
          <p>${(this._links || []).every((l) => l.classId)
            ? 'Noch keine Schülerfreigaben. Lege eine an, z. B. „Informatik Arduino“.'
            : 'Keine Freigabe passt zum gewählten Filter.'}</p>
        </div>`;
      return;
    }

    const grouped = renderAreaGroups(this._list, links, {
      tags: this.app.state.tags,
      scope: 'links',
      respectHidden: true,
      expandAll: this._filter.selectedIds.length > 0,
      buildItem: (link, areaId) => this._buildCard(link, areaId),
      countLabel: (n) => (n === 1 ? '1 Freigabe' : `${n} Freigaben`),
    });
    if (!grouped) for (const link of links) this._list.appendChild(this._buildCard(link));
  }

  /** Klassenlinks der gewählten Klasse, der zuletzt gezeigte oben. */
  _renderClassLinks() {
    this._list.innerHTML = '';
    if (!this._classId) {
      this._list.innerHTML = `
        <div class="empty-state"><span class="empty-icon">🏫</span>
          <p>Im ${escapeHtml(this._classYear || '')} gibt es noch keine Klassen. Unter <strong>📚 Themen</strong> legt
            <strong>🔗 Link &amp; QR</strong> eine an, oder unter <strong>🏫 Klassen</strong> im Menü.</p></div>`;
      return;
    }
    const stamp = (l) => new Date(l.lastSharedAt || l.createdAt || 0).getTime();
    const all = this._classId === ALL_CLASSES;
    const classIds = new Set(this._classes.map((c) => c.id));
    const links = (this._links || [])
      .filter((l) => (all ? classIds.has(l.classId) : l.classId === this._classId) && this._filter.matches(l))
      .sort((a, b) => stamp(b) - stamp(a));
    if (links.length === 0) {
      this._list.innerHTML = `
        <div class="empty-state"><span class="empty-icon">🔗</span>
          <p>Noch keine Links für diese Klasse. Unter <strong>📚 Themen</strong> bei einer Freigabe
            <strong>🔗 Link &amp; QR</strong> wählen – oder bei einem Lernthema <strong>🔗 Quick-Link</strong>.</p></div>`;
      return;
    }
    if (!all) {
      for (const link of links) this._list.appendChild(this._buildCard(link));
      return;
    }
    // Je Klasse ein Abschnitt, in der Reihenfolge der Auswahlliste.
    for (const klasse of this._classes) {
      const mine = links.filter((l) => l.classId === klasse.id);
      if (!mine.length) continue;
      const head = document.createElement('h3');
      head.className = 'link-class-section';
      head.textContent = `🏫 ${klasse.name}`;
      this._list.appendChild(head);
      for (const link of mine) this._list.appendChild(this._buildCard(link));
    }
  }

  /** Karte einer Schülerfreigabe mit allen Aktionen. */
  /** areaId: Themengebiet des Abschnitts – sein Tag steht schon in der Überschrift. */
  _buildCard(link, areaId = null) {
    const isClass = !!link.classId;
    const classLinks = isClass ? 0 : (this._links || []).filter((l) => l.templateId === link.id).length;
    const differing = isClass ? 0 : (link.classLinks || []).filter((c) => c.differs).length;
    const card = document.createElement('div');
    card.className = 'link-card' + (link.active ? '' : ' link-card-inactive');
    const off = link.active ? '' : 'disabled title="Link ist deaktiviert"';
    card.innerHTML = `
      <div class="link-card-main">
        <h3 class="link-card-title">
          ${link.active ? '🔗' : '⏸'} ${escapeHtml(link.name)}
          ${link.hasPassword ? '<span class="link-badge" title="Passwort erforderlich">🔒</span>' : ''}
          ${link.singleAttempt ? '<span class="link-badge" title="Klassenarbeit nur einmal">1×</span>' : ''}
          ${link.anonymousLink ? '<span class="link-badge link-badge-anon" title="Ohne Anmeldung: Wer den Link hat, kommt hinein. Es wird nichts gespeichert.">🌐 Anonym</span>' : ''}
          ${isClass ? `<span class="link-class-chip">🏫 ${escapeHtml(link.className || '?')}</span>` : ''}
          ${link.isQuick || link.viaQuick ? `<span class="link-badge" title="${link.isQuick ? 'Quick-Link: ein Link, Schüler wählen ihre Klasse' : 'Variante des Quick-Links mit dieser Klasse'}">🔗 Quick-Link</span>` : ''}
        </h3>
        <div class="link-card-modes">
          ${(link.modes || []).map((m) => `
            <span class="link-mode-badge">${LINK_MODE_LABELS[m]?.icon || ''} ${escapeHtml(LINK_MODE_LABELS[m]?.label || m)}</span>
          `).join('')}
        </div>
        <p class="link-card-meta">
          ${link.topicCount} Thema/Themen · ${link.contents ? escapeHtml(contentText(link.contents)) : `${link.moduleCount} Aufgabe${link.moduleCount !== 1 ? 'n' : ''}`}
          ${link.active ? '' : ' · deaktiviert'}
          ${link.usesForeignContent ? ' · nutzt fremde Inhalte' : ''}
          ${isClass && link.lastSharedAt ? ` · zuletzt gezeigt ${new Date(link.lastSharedAt).toLocaleDateString('de-DE')}` : ''}
          ${!isClass && classLinks ? ` · ${classLinks === 1 ? '1 Klassenlink' : `${classLinks} Klassenlinks`}` : ''}
          ${!isClass && differing ? ` · <span class="link-differs-count" title="Diese Klassenlinks haben einen anderen Stand als die Freigabe">${differing} weich${differing === 1 ? 't' : 'en'} ab</span>` : ''}
        </p>
        ${isClass && link.differsFromRule ? `
          <p class="link-card-warning link-differs">⚠ weicht von der Freigabe ab${link.customized ? ' – hier einzeln geändert' : ''}.
            <button type="button" class="btn btn-secondary btn-sm btn-link-sync" title="Inhalte, Modi und Passwort der Freigabe übernehmen – Link und QR-Code bleiben">⤵ Stand der Freigabe übernehmen</button></p>` : ''}
        ${link.unavailableTopics ? `
          <p class="link-card-warning">⚠️ ${link.unavailableTopics} Thema/Themen nicht mehr verfügbar –
            gelöscht oder das Nutzungsrecht ist entfallen.</p>` : ''}
        <div class="link-card-tags">${this._renderTagChips(link.tagIds, areaId)}</div>
      </div>
      <div class="link-card-actions">
        ${this._hasPractice(link) ? `<button class="btn btn-secondary btn-sm btn-link-share" ${off} title="Link zum Üben: Quiz, Lernen mit Lösungen, Lernbegleitung">🔗 Link &amp; QR</button>` : ''}
        ${(link.modes || []).includes('exam') ? `<button class="btn btn-secondary btn-sm btn-link-exam" ${off} title="Eigener Link der Klassenarbeit">📝 Klassenarbeit</button>` : ''}
        ${(link.modes || []).includes('contest') ? `<button class="btn btn-primary btn-sm btn-link-contest" ${off}>🏆 Quiz-Arena</button>` : ''}
        ${!isClass ? `<button class="btn btn-secondary btn-sm btn-link-forclass" ${off} title="Link für eine Klasse: Name und PIN, Ergebnisse stehen unter der Klasse">🏫 Für eine Klasse</button>` : ''}
        ${link.anonymousLink ? `<button class="btn btn-secondary btn-sm btn-link-revoke" title="Der anonyme Link wird ungültig, auch gedruckte QR-Codes. Die Freigabe und Klassenlinks bleiben.">🚫 Anonymen Link zurückziehen</button>` : ''}
        <button class="btn btn-secondary btn-sm btn-link-toggle">${link.active ? '⏸ Deaktivieren' : '▶️ Aktivieren'}</button>
        <button class="btn btn-secondary btn-sm btn-link-edit">✏️ Bearbeiten</button>
        <button class="btn btn-danger btn-sm btn-link-delete">🗑</button>
      </div>`;

    // Quick-Link über seinen eigenen Weg, alles andere direkt; ohne Klasse ist der Link anonym.
    const share = (kind) => (kind === 'contest'
      ? this._openContestDialog(link)
      : link.isQuick && kind === 'practice'
        ? this.openQuickLink({ kind: link.quickNodeId ? 'node' : 'topic', id: link.quickNodeId || link.quickTopicId, title: link.name })
        : this._openShareDialog(link, kind));
    card.querySelector('.btn-link-share')?.addEventListener('click', () => share('practice'));
    card.querySelector('.btn-link-exam')?.addEventListener('click', () => share('exam'));
    card.querySelector('.btn-link-contest')?.addEventListener('click', () => share('contest'));
    card.querySelector('.btn-link-forclass')?.addEventListener('click', () => this._shareForClass(link, 'practice'));
    card.querySelector('.btn-link-revoke')?.addEventListener('click', async () => {
      if (!(await this.app.appConfirm(`Anonymen Link von „${link.name}“ zurückziehen?\n\nVerteilte und gedruckte QR-Codes funktionieren danach nicht mehr. Die Freigabe und ihre Klassenlinks bleiben.`))) return;
      await this.app.api.revokeLink(link.id, 'practice');
      if (link.hasExamLink) await this.app.api.revokeLink(link.id, 'exam');
      linksChanged();
      this.app.showToast('Anonymer Link zurückgezogen', 'info');
      this.refresh();
    });
    card.querySelector('.btn-link-edit').addEventListener('click', () => this._openEditor(link));
    card.querySelector('.btn-link-sync')?.addEventListener('click', async () => {
      const text = `Stand der Freigabe in den Klassenlink für ${link.className || 'diese Klasse'} übernehmen?\n\n`
        + 'Inhalte, Modi, Einstellungen und Passwort kommen aus der Freigabe'
        + (link.customized ? ' – die Änderungen, die nur hier gemacht wurden, gehen dabei verloren' : '')
        + '. Link, QR-Code und Ergebnisse bleiben.';
      if (!(await this.app.appConfirm(text))) return;
      const res = await this.app.api.syncClassLinks(link.templateId, [link.id]);
      if (!res?.success) { this.app.showToast('Fehler: ' + (res?.message || '?'), 'error'); return; }
      this.app.showToast('Klassenlink auf den Stand der Freigabe gebracht.', 'success');
      this.refresh();
    });
    card.querySelector('.btn-link-toggle').addEventListener('click', async () => {
      await this.app.api.updateLink(link.id, { active: !link.active });
      this.app.showToast(link.active ? 'Freigabe deaktiviert.' : 'Freigabe aktiviert.', 'info');
      this.refresh();
    });
    card.querySelector('.btn-link-delete').addEventListener('click', async () => {
      const question = isClass
        ? `Klassenlink "${link.name}" (${link.className}) löschen? Verteilte QR-Codes führen danach ins Leere.`
        : `Freigabe "${link.name}" löschen?${classLinks ? ' Ihre Klassenlinks bleiben bestehen.' : ''}${link.hasLegacyLink ? ' Ihr alter Link führt danach ins Leere.' : ''}`;
      if (!(await this.app.appConfirm(question))) return;
      await this.app.api.deleteLink(link.id);
      this.app.showToast('Freigabe gelöscht.', 'info');
      this.refresh();
    });


    return card;
  }

  _renderTagChips(tagIds, skipId = null) {
    const byId = new Map((this.app.state.tags || []).map((t) => [t.id, t]));
    return (tagIds || [])
      .filter((id) => id !== skipId)
      .map((id) => byId.get(id))
      .filter(Boolean)
      .map((tag) => chipHtml(tag))
      .join('');
  }

  // ---------- Formular ----------

  _openEditor(link) {
    this._editId = link ? link.id : null;
    this._formTitle.textContent = link
      ? `${link.classId ? 'Klassenlink' : 'Freigabe'} bearbeiten: ${link.name}${link.classId ? ` (${link.className})` : ''}`
      : 'Neue Schülerfreigabe';
    this._nameInput.value = link ? link.name : '';
    this._passwordInput.value = '';
    this._passwordInput.placeholder = link?.hasPassword
      ? 'Passwort gesetzt – leer lassen, um es zu behalten'
      : 'Leer = kein Passwort';
    this._chkSingle.checked = !!link?.singleAttempt;

    this._renderModes(link ? link.modes : ['quiz']);
    this._tagPicker.render(link ? link.tagIds : []);
    this._fillModeSettings(link);

    this._selection = new Map();
    // Tag-Vorschläge beginnen beim Öffnen neu (siehe _applySuggestedTags).
    this._autoTags = null;
    this._dismissedTags = new Set();
    for (const entry of link?.selection || []) {
      this._selection.set(entry.topicId, {
        all: !!entry.all,
        moduleIds: new Set(entry.moduleIds || []),
      });
    }
    // Wer die Liste schon auf ein Thema gefiltert hat, will meist genau
    // dessen Lernthemen freigeben – der Filter der Seite gilt deshalb auch hier.
    this._treeFilter.setSelection(this._filter.selectedIds, this._filter.mode);
    this._renderTree();
    this._syncModeDependentFields();

    this._formBox.classList.remove('hidden');
    this._nameInput.focus();
  }

  _closeEditor() {
    this._formBox.classList.add('hidden');
    this._editId = null;
    this._selection = new Map();
  }

  _renderModes(active) {
    const set = new Set(active || []);
    this._modesBox.innerHTML = '';
    for (const mode of ALL_MODES) {
      const meta = LINK_MODE_LABELS[mode];
      const label = document.createElement('label');
      label.className = 'link-mode-choice';
      label.innerHTML = `
        <input type="checkbox" value="${escapeAttr(mode)}" ${set.has(mode) ? 'checked' : ''} />
        <span class="link-mode-choice-text">
          <strong>${meta.icon} ${escapeHtml(meta.label)}</strong>
          <small>${escapeHtml(meta.hint)}</small>
        </span>`;
      this._modesBox.appendChild(label);
    }
  }

  _selectedModes() {
    return [...this._modesBox.querySelectorAll('input:checked')].map((i) => i.value);
  }

  /** Einmal-Teilnahme nur anbieten, wenn die Klassenarbeit erlaubt ist. */
  _syncModeDependentFields() {
    const modes = this._selectedModes();
    const examOn = modes.includes('exam');
    this._singleRow?.classList.toggle('hidden', !examOn);
    if (!examOn && this._chkSingle) this._chkSingle.checked = false;
    this._companionRow?.classList.toggle('hidden', !modes.includes('companion'));
    this._contestRow?.classList.toggle('hidden', !modes.includes('contest'));
    if (modes.includes('contest')) this._renderContestTimes();
  }

  /** Lernbegleitung und Quiz-Arena: gespeicherte Werte ins Formular, Vorgaben als Platzhalter. */
  async _fillModeSettings(link) {
    const cs = link?.companionSettings || {};
    const val = (v) => (v === null || v === undefined ? '' : String(v));
    document.getElementById('linkJokerMax').value = val(cs.jokerMax);
    document.getElementById('linkPenaltyStart').value = val(cs.penaltyStart);
    document.getElementById('linkPenaltyMax').value = val(cs.penaltyMax);
    document.getElementById('linkRevealAfter').value = val(cs.revealAfter);

    const ct = link?.contestSettings || {};
    document.getElementById('linkContestMaxPoints').value = val(ct.maxPoints);
    document.getElementById('linkContestSeconds').value = val(ct.defaultSeconds);
    document.getElementById('linkContestSound').checked = ct.sound !== false;
    this._contestSeconds = { ...(ct.seconds || {}) };

    // Was ohne Eintrag gilt, steht grau im Feld.
    try {
      const companion = await this.app.api.getCompanion();
      const eff = companion?.effective?.settings;
      if (eff) {
        document.getElementById('linkJokerMax').placeholder = String(eff.jokerMax);
        document.getElementById('linkPenaltyStart').placeholder = String(eff.penaltyStart);
        document.getElementById('linkPenaltyMax').placeholder = String(eff.penaltyMax);
        document.getElementById('linkRevealAfter').placeholder = String(eff.revealAfter ?? 2);
      }
    } catch (_) { /* Platzhalter bleiben leer */ }
  }

  /** Aufgaben der aktuellen Auswahl, die in der Quiz-Arena vorkommen (automatisch bewertbar). */
  _contestModules() {
    const topics = this._usableTopics || [];
    const out = [];
    for (const entry of this._buildSelection()) {
      const topic = topics.find((t) => t.id === entry.topicId);
      if (!topic) continue;
      const roots = (topic.modules || []).filter((m) => !m.parentId).sort((a, b) => a.orderIndex - b.orderIndex);
      const chosen = new Set(entry.all ? roots.map((m) => m.id) : entry.moduleIds);
      for (const m of roots) {
        const kids = (topic.modules || []).filter((k) => k.parentId === m.id);
        const picked = chosen.has(m.id) || kids.some((k) => chosen.has(k.id));
        if (picked && GRADABLE_TYPES.has(m.type)) out.push({ ...m, _topicTitle: topic.title });
      }
    }
    return out;
  }

  /** Gemessene Zeiten nachladen; danach die Liste mit den neuen Platzhaltern zeichnen. */
  async _loadMeasured(ids) {
    this._measured = this._measured || new Map();
    const missing = ids.filter((id) => !this._measured.has(id));
    if (missing.length === 0) return;
    for (const id of missing) this._measured.set(id, null);
    const res = await this.app.api.getArenaTimes(missing).catch(() => null);
    if (!res || res.statusCode) return;
    for (const [id, value] of Object.entries(res)) this._measured.set(id, value);
    this._renderContestTimes();
  }

  _renderContestTimes() {
    if (!this._contestTimes) return;
    const modules = this._contestModules();
    if (modules.length === 0) {
      this._contestTimes.innerHTML = '<p class="hint">Die Auswahl enthält noch keine automatisch bewertbare Aufgabe.</p>';
      return;
    }
    const def = document.getElementById('linkContestSeconds').value || '30';
    // Leer gelassene Felder: gemessene Zeit, sonst die Vorgabe des Typs, sonst die Standardzeit – als Platzhalter.
    this._measured = this._measured || new Map();
    const measuredOf = (m) => this._measured.get(m.id)?.seconds;
    this._contestTimes.innerHTML = modules.map((m) => `
      <label class="link-contest-time">
        <span>${(H5P_TYPES[m.type] || {}).icon || ''} ${escapeHtml(m.title)} <small class="hint">${escapeHtml(m._topicTitle)}</small></span>
        <input type="number" min="5" max="600" data-module="${escapeAttr(m.id)}"
          value="${escapeAttr(String(this._contestSeconds[m.id] ?? ''))}" placeholder="${escapeAttr(String(measuredOf(m) ?? ARENA_TYPE_SECONDS[m.type] ?? def))}" /> s${m.type === 'trueFalse' ? ' <small class="hint">je Frage</small>' : ''}
        ${measuredOf(m) ? `<small class="hint" title="Median + 3 × Streuung der Zeit bis zur ersten Antwort in Quiz und Lernbegleitung">⏱ gemessen (${this._measured.get(m.id).n}×)</small>` : ''}
      </label>`).join('');
    this._loadMeasured(modules.map((m) => m.id));
    this._contestTimes.querySelectorAll('input[data-module]').forEach((inp) => {
      inp.addEventListener('input', () => {
        if (inp.value === '') delete this._contestSeconds[inp.dataset.module];
        else this._contestSeconds[inp.dataset.module] = Number(inp.value);
      });
    });
  }

  _modeSettingsPayload() {
    const num = (id) => {
      const v = document.getElementById(id).value.trim();
      return v === '' ? null : Number(v);
    };
    // Nur Zeiten von Aufgaben, die noch in der Auswahl sind.
    const ids = new Set(this._contestModules().map((m) => m.id));
    const seconds = Object.fromEntries(Object.entries(this._contestSeconds).filter(([id, v]) => ids.has(id) && v));
    return {
      companionSettings: {
        jokerMax: num('linkJokerMax'),
        penaltyStart: num('linkPenaltyStart'),
        penaltyMax: num('linkPenaltyMax'),
        revealAfter: num('linkRevealAfter'),
      },
      contestSettings: {
        maxPoints: num('linkContestMaxPoints') ?? 1000,
        defaultSeconds: num('linkContestSeconds') ?? 30,
        sound: document.getElementById('linkContestSound').checked,
        seconds,
      },
    };
  }

  // ---------- Auswahlbaum ----------

  /**
   * Zeigt Themen, ihre Module und – sofern vorhanden – deren Submodule als
   * Baum mit Checkboxen. "Ganzes Thema" nimmt auch später ergänzte Module
   * automatisch mit; sonst gilt genau das, was angehakt ist.
   */
  _renderTree() {
    const all = this._usableTopics || [];
    this._treeBox.innerHTML = '';

    if (all.length === 0) {
      this._treeBox.innerHTML = '<div class="empty-state"><p>Noch keine Lernthemen angelegt.</p></div>';
      return;
    }

    // Tag-Filter: Angehakte Themen bleiben immer sichtbar – sonst verschwände
    // ein Teil der Auswahl unbemerkt aus dem Blick.
    const filtered = this._treeFilter.selectedIds.length > 0;
    const topics = all.filter((t) => this._selection.has(t.id) || this._treeFilter.matches(t));
    if (filtered) {
      const info = document.createElement('p');
      info.className = 'hint link-tree-filter-info';
      info.textContent = topics.length === 0
        ? 'Kein Lernthema trägt die gewählten Tags.'
        : `${topics.length} von ${all.length} Themen – gefiltert nach Tags; angehakte bleiben immer sichtbar.`;
      this._treeBox.appendChild(info);
      if (topics.length === 0) {
        this._updateSelectionSummary();
        return;
      }
    }

    let foreignHeaderDone = false;
    for (const topic of topics) {
      // Fremde Themen stehen hinten und bekommen eine eigene Überschrift.
      if (!topic.isOwn && !foreignHeaderDone) {
        foreignHeaderDone = true;
        const head = document.createElement('div');
        head.className = 'link-tree-section';
        head.textContent = '🔗 Zur Nutzung erworben';
        this._treeBox.appendChild(head);
      }
      const modules = (topic.modules || []).slice().sort((a, b) => a.orderIndex - b.orderIndex);
      const roots = modules.filter((m) => !m.parentId);
      const entry = this._selection.get(topic.id);

      const node = document.createElement('div');
      node.className = 'link-tree-topic';
      node.innerHTML = `
        <div class="link-tree-topic-head">
          <label class="link-tree-check">
            <input type="checkbox" class="chk-topic-all" ${entry?.all ? 'checked' : ''} />
            <strong>${escapeHtml(topic.title)}</strong>
          </label>
          ${topic.isOwn ? '' : `<span class="link-tree-owner" title="Inhalt einer anderen Lehrkraft – Ergebnisse landen trotzdem bei dir">von ${escapeHtml(topic.ownerName || 'Unbekannt')}</span>`}
          <span class="link-tree-count">${roots.length} Modul(e)</span>
          <button type="button" class="btn btn-secondary btn-sm btn-toggle-modules">Module zeigen</button>
        </div>
        <div class="link-tree-modules hidden"></div>`;

      const modulesBox = node.querySelector('.link-tree-modules');
      const chkAll = node.querySelector('.chk-topic-all');

      const ensureEntry = () => {
        if (!this._selection.has(topic.id)) {
          this._selection.set(topic.id, { all: false, moduleIds: new Set() });
        }
        return this._selection.get(topic.id);
      };

      // Ausgegraute Module bei "ganzes Thema" wirkten wie gesperrt – gerade
      // bei Freigaben aus dem Quick-Link, die immer das ganze Thema enthalten.
      // Ein Klick auf ein Modul wechselt deshalb zur Einzelauswahl mit allen
      // Modulen; danach greift die Änderung.
      const moduleEntry = () => {
        const cur = ensureEntry();
        if (cur.all) {
          cur.all = false;
          cur.moduleIds = new Set(modules.map((m) => m.id));
          chkAll.checked = false;
        }
        return cur;
      };

      const renderModules = () => {
        modulesBox.innerHTML = '';
        const sel = this._selection.get(topic.id);
        for (const root of roots) {
          const kids = modules.filter((m) => m.parentId === root.id);
          // Nur das Elternmodul gespeichert heißt: das ganze Modul.
          const wholeRoot = !!sel?.moduleIds.has(root.id) && !kids.some((k) => sel.moduleIds.has(k.id));
          const row = document.createElement('div');
          row.className = 'link-tree-module';
          row.innerHTML = `
            <label class="link-tree-check">
              <input type="checkbox" class="chk-module" value="${escapeAttr(root.id)}"
                ${sel?.all || sel?.moduleIds.has(root.id) ? 'checked' : ''} />
              <span>${escapeHtml(root.title)}</span>
            </label>
            ${kids.length ? '<div class="link-tree-submodules"></div>' : ''}`;

          // Elternmodul und Submodule bleiben im Gleichklang: Das Elternmodul
          // schaltet alle Submodule mit, und ist das letzte Submodul abgewählt,
          // fällt auch das Elternmodul heraus – sonst gälte wieder das ganze Modul.
          const rootChk = row.querySelector('.chk-module');
          const kidChks = () => [...row.querySelectorAll('.chk-submodule')];
          rootChk.addEventListener('change', (e) => {
            const cur = moduleEntry();
            for (const id of [root.id, ...kids.map((k) => k.id)]) {
              if (e.target.checked) cur.moduleIds.add(id);
              else cur.moduleIds.delete(id);
            }
            kidChks().forEach((c) => { c.checked = e.target.checked; });
            this._updateSelectionSummary();
          });

          const subBox = row.querySelector('.link-tree-submodules');
          for (const kid of kids) {
            const sub = document.createElement('label');
            sub.className = 'link-tree-check link-tree-subcheck';
            sub.innerHTML = `
              <input type="checkbox" class="chk-submodule" value="${escapeAttr(kid.id)}"
                ${sel?.all || wholeRoot || sel?.moduleIds.has(kid.id) ? 'checked' : ''} />
              <span>${escapeHtml(kid.title)}</span>`;
            sub.querySelector('input').addEventListener('change', () => {
              const cur = moduleEntry();
              for (const c of kidChks()) {
                if (c.checked) cur.moduleIds.add(c.value);
                else cur.moduleIds.delete(c.value);
              }
              const anyKid = kidChks().some((c) => c.checked);
              rootChk.checked = anyKid;
              if (anyKid) cur.moduleIds.add(root.id);
              else cur.moduleIds.delete(root.id);
              this._updateSelectionSummary();
            });
            subBox.appendChild(sub);
          }

          modulesBox.appendChild(row);
        }
      };

      chkAll.addEventListener('change', (e) => {
        const cur = ensureEntry();
        cur.all = e.target.checked;
        if (cur.all) cur.moduleIds = new Set();
        if (!cur.all && cur.moduleIds.size === 0) this._selection.delete(topic.id);
        renderModules();
        this._updateSelectionSummary();
      });

      node.querySelector('.btn-toggle-modules').addEventListener('click', (e) => {
        const hidden = modulesBox.classList.toggle('hidden');
        e.target.textContent = hidden ? 'Module zeigen' : 'Module verbergen';
        if (!hidden) renderModules();
      });

      // Bereits einzeln gewählte Module sofort sichtbar machen.
      if (entry && !entry.all && entry.moduleIds.size > 0) {
        modulesBox.classList.remove('hidden');
        node.querySelector('.btn-toggle-modules').textContent = 'Module verbergen';
        renderModules();
      }

      this._treeBox.appendChild(node);
    }

    this._updateSelectionSummary();
  }

  _buildSelection() {
    const out = [];
    for (const [topicId, entry] of this._selection) {
      if (entry.all) out.push({ topicId, all: true });
      else if (entry.moduleIds.size > 0) out.push({ topicId, all: false, moduleIds: [...entry.moduleIds] });
    }
    return out;
  }

  _updateSelectionSummary() {
    if (!this._selectionSummary) return;
    const selection = this._buildSelection();
    const topics = this._usableTopics || [];
    // Wie der Server (links.service.ts resolveModules): Quizze in gewählten Dokumenten gehören dazu.
    const counts = { documents: 0, embeddedQuizzes: 0, quizzes: 0 };
    for (const entry of selection) {
      const all = (topics.find((t) => t.id === entry.topicId)?.modules || []);
      const ids = new Set(entry.all ? all.map((m) => m.id) : entry.moduleIds);
      // Ein gewähltes Untermodul bringt sein oberstes Modul mit.
      for (const m of all) if (m.parentId && ids.has(m.id)) ids.add(m.parentId);
      for (const m of all) if (ids.has(m.id)) (m.quizIds || []).forEach((q) => ids.add(q));
      const c = contentCounts(all.filter((m) => !m.parentId && ids.has(m.id)));
      for (const k of Object.keys(counts)) counts[k] += c[k];
    }
    this._selectionSummary.textContent = selection.length === 0
      ? 'Noch nichts ausgewählt.'
      : `${selection.length} Thema/Themen · ${contentText(counts) || 'nichts'} ausgewählt`;
    if (this._selectedModes().includes('contest')) this._renderContestTimes();
    this._applySuggestedTags();
  }

  /** Tags der gewählten Themen und Module (bei ganzem Thema: aller seiner Module). */
  _suggestedTags() {
    const topics = this._usableTopics || [];
    const out = new Set();
    for (const entry of this._buildSelection()) {
      const topic = topics.find((t) => t.id === entry.topicId);
      if (!topic) continue;
      (topic.tagIds || []).forEach((id) => out.add(id));
      const chosen = new Set(entry.all ? (topic.modules || []).map((m) => m.id) : entry.moduleIds);
      for (const m of topic.modules || []) {
        if (chosen.has(m.id)) (m.tagIds || []).forEach((id) => out.add(id));
      }
    }
    return out;
  }

  /**
   * Übernimmt die Tags der Auswahl als Vorgabe. Kommt Inhalt dazu, kommen
   * seine Tags dazu; fällt er weg, gehen nur die automatisch gesetzten Tags
   * mit. Was die Lehrkraft selbst angehakt oder abgewählt hat, bleibt so.
   * Beim Bearbeiten gilt die gespeicherte Auswahl als Ausgangspunkt – das
   * Öffnen allein ändert nichts.
   */
  _applySuggestedTags() {
    const suggested = this._suggestedTags();
    if (this._autoTags === null) {
      this._autoTags = this._editId ? suggested : new Set();
      if (this._editId) return;
    }
    const current = new Set(this._tagPicker.selectedIds);
    const before = this._autoTags;
    // Ein vorgeschlagener Tag, den die Lehrkraft abgewählt hat, bleibt abgewählt.
    this._dismissedTags = this._dismissedTags || new Set();
    for (const id of before) if (!current.has(id)) this._dismissedTags.add(id);

    let changed = false;
    for (const id of before) {
      if (!suggested.has(id) && current.delete(id)) changed = true;
    }
    for (const id of suggested) {
      if (!before.has(id) && !this._dismissedTags.has(id) && !current.has(id)) {
        current.add(id);
        changed = true;
      }
    }
    this._autoTags = new Set([...suggested].filter((id) => current.has(id)));
    if (changed) this._tagPicker.render([...current]);
  }

  // ---------- Speichern ----------

  async _onSubmit(e) {
    e.preventDefault();
    const name = this._nameInput.value.trim();
    const modes = this._selectedModes();
    const selection = this._buildSelection();

    if (!name) { this.app.showToast('Bitte einen Namen eingeben.', 'error'); return; }
    if (modes.length === 0) { this.app.showToast('Bitte mindestens einen Modus auswählen.', 'error'); return; }
    if (selection.length === 0) { this.app.showToast('Bitte mindestens ein Thema oder Modul auswählen.', 'error'); return; }

    const tagIds = this._tagPicker.selectedIds;
    const password = this._passwordInput.value.trim();

    const payload = { name, modes, selection, tagIds, singleAttempt: !!this._chkSingle.checked, ...this._modeSettingsPayload() };
    // Beim Bearbeiten bleibt ein vorhandenes Passwort bestehen, solange das
    // Feld leer ist – sonst würde man es beim Umbenennen versehentlich löschen.
    if (!this._editId || password) payload.accessPassword = password;

    try {
      const res = this._editId
        ? await this.app.api.updateLink(this._editId, payload)
        : await this.app.api.createLink(payload);
      if (!res || !res.id) {
        this.app.showToast(res?.message || 'Speichern fehlgeschlagen.', 'error');
        return;
      }
      const wasEdit = !!this._editId;
      linksChanged();
      this._closeEditor();
      // Geänderte Freigabe mit Klassenlinks: fragen, wer den neuen Stand übernimmt.
      const pending = !res.classId ? (res.classLinks || []).filter((c) => c.differs) : [];
      if (wasEdit && pending.length) {
        await this._askSyncClassLinks(res, pending);
      } else {
        this.app.showToast(
          res.classId ? `Klassenlink gespeichert – die Änderung gilt nur für 🏫 ${res.className || 'diese Klasse'}.`
            : wasEdit ? 'Freigabe gespeichert.' : 'Freigabe angelegt.',
          'success',
        );
      }
      await this.refresh();
    } catch (err) {
      this.app.showToast('Fehler: ' + err.message, 'error');
    }
  }

  /**
   * Nach dem Speichern einer Freigabe: Welche ihrer Klassenlinks sollen den
   * neuen Stand übernehmen? Vorausgewählt sind alle, die nicht einzeln
   * geändert wurden. Link, QR-Code und Ergebnisse bleiben je Klasse.
   */
  _askSyncClassLinks(rule, pending) {
    return new Promise((resolve) => {
      const overlay = document.createElement('div');
      overlay.className = 'confirm-overlay';
      overlay.innerHTML = `
        <div class="import-modules-card" style="min-width:min(420px,92vw); max-width:560px">
          <h3>Freigabe gespeichert – auch die Klassenlinks ändern?</h3>
          <p class="hint">„${escapeHtml(rule.name)}“ hat ${pending.length === 1 ? 'einen Klassenlink' : `${pending.length} Klassenlinks`}
            mit einem anderen Stand. Übernehmen für:</p>
          <div class="share-user-list">
            ${pending.map((c) => `
              <label class="share-user-row"><input type="checkbox" class="sync-cl" value="${escapeAttr(c.id)}" ${c.customized ? '' : 'checked'} />
                <span class="share-user-name">🏫 ${escapeHtml(c.className || 'ohne Klasse')}
                  ${c.customized ? '<span class="import-module-type" title="Dieser Klassenlink wurde einzeln bearbeitet – seine Änderungen gingen verloren">einzeln geändert</span>' : ''}
                  ${c.active ? '' : '<span class="import-module-type">deaktiviert</span>'}</span></label>`).join('')}
          </div>
          <p class="hint" style="margin-bottom:14px">Übernommen werden Inhalte, Modi, Einstellungen und Passwort. Link, QR-Code und Ergebnisse
            bleiben – ausgeteilte Zettel gelten weiter. Schreibt eine Klasse gerade eine Klassenarbeit, nimm sie hier heraus.</p>
          <div class="confirm-actions">
            <button type="button" class="btn btn-primary" data-act="sync">Übernehmen</button>
            <button type="button" class="btn btn-secondary" data-act="skip">Klassenlinks so lassen</button>
          </div>
        </div>`;
      document.body.appendChild(overlay);
      const done = async (sync) => {
        const ids = [...overlay.querySelectorAll('.sync-cl:checked')].map((cb) => cb.value);
        overlay.remove();
        if (sync && ids.length) {
          const res = await this.app.api.syncClassLinks(rule.id, ids);
          if (!res?.success) this.app.showToast('Fehler: ' + (res?.message || '?'), 'error');
          else this.app.showToast(`Freigabe gespeichert und in ${res.updated === 1 ? 'einen Klassenlink' : `${res.updated} Klassenlinks`} übernommen.`, 'success');
        } else {
          this.app.showToast('Freigabe gespeichert. Die Klassenlinks bleiben, wie sie sind – sie tragen den Hinweis „weicht ab“.', 'info');
        }
        resolve();
      };
      overlay.querySelector('[data-act="sync"]').addEventListener('click', () => done(true));
      overlay.querySelector('[data-act="skip"]').addEventListener('click', () => done(false));
    });
  }

  // ---------- Quiz-Arena ----------

  /**
   * Leitungs-Link (für die Lehrkraft, z. B. am Beamer) und Schüler-Link.
   * Beide gibt es auch als HTML-Datei, die beim Öffnen sofort hinspringt.
   */
  async _openContestDialog(link) {
    const res = await this.app.api.contestShareLink(link.id).catch(() => null);
    if (!res || !res.hostUrl) {
      this.app.showToast(res?.message || 'Quiz-Arena-Links konnten nicht erzeugt werden.', 'error');
      return;
    }
    document.getElementById('contestShareOverlay')?.remove();
    const overlay = document.createElement('div');
    overlay.id = 'contestShareOverlay';
    overlay.className = 'confirm-overlay';
    overlay.innerHTML = `
      <div class="import-modules-card quicklink-card">
        <h3>🏆 Quiz-Arena – ${escapeHtml(res.name)} ${helpHint('lernbegleitung-und-quiz-arena#quiz-arena', 'Hilfe: Quiz-Arena')}</h3>

        <div class="form-group">
          <label>1. Wartebereich öffnen (für dich, z. B. am Beamer)</label>
          <div class="quicklink-url-row">
            <input type="text" readonly value="${escapeAttr(res.hostUrl)}" class="contest-host-url" />
            <button type="button" class="btn btn-secondary btn-sm" data-copy="${escapeAttr(res.hostUrl)}">📋</button>
          </div>
          <div class="form-actions" style="margin-top:8px;">
            <a class="btn btn-primary btn-sm" href="${escapeAttr(res.hostUrl)}" target="_blank" rel="noopener">▶️ Wartebereich öffnen</a>
            <button type="button" class="btn btn-secondary btn-sm" data-save="host">💾 Als Startdatei speichern</button>
          </div>
          <span class="hint">Wer diesen Link hat, kann die Quiz-Arena leiten – nicht an Schüler weitergeben.
            Die Startdatei kannst du z. B. auf dem Desktop des Beamer-PCs ablegen.</span>
        </div>

        <div class="form-group">
          <label>2. Schüler machen mit (wird auch im Wartebereich groß angezeigt)</label>
          <div class="quicklink-qr-row"><div class="quicklink-qr">${res.qrSvg || ''}</div></div>
          <div class="quicklink-url-row">
            <input type="text" readonly value="${escapeAttr(res.joinUrl)}" />
            <button type="button" class="btn btn-secondary btn-sm" data-copy="${escapeAttr(res.joinUrl)}">📋</button>
            <button type="button" class="btn btn-secondary btn-sm" data-save="join" title="HTML-Datei, die den Schüler-Link öffnet">💾</button>
          </div>
        </div>

        <div class="confirm-actions">
          <button type="button" class="btn btn-secondary" data-regen title="Alter Leitungs-Link und Startdatei werden ungültig">🔄 Leitungs-Link erneuern</button>
          <button type="button" class="btn btn-primary" data-close>Fertig</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);

    overlay.querySelector('[data-close]').addEventListener('click', () => overlay.remove());
    overlay.querySelectorAll('[data-copy]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(btn.dataset.copy);
          this.app.showToast('Link kopiert', 'success');
        } catch (_) {
          this.app.showToast('Bitte mit Strg+C kopieren', 'info');
        }
      });
    });
    overlay.querySelector('[data-save="host"]').addEventListener('click', () =>
      saveRedirectFile(res.hostUrl, `Quiz-Arena ${res.name} – Leitung`, `QuizArena_${res.name}_Leitung`));
    overlay.querySelector('[data-save="join"]').addEventListener('click', () =>
      saveRedirectFile(res.joinUrl, `Quiz-Arena ${res.name} – mitmachen`, `QuizArena_${res.name}_Schueler`));
    overlay.querySelector('[data-regen]').addEventListener('click', async () => {
      if (!(await this.app.appConfirm('Leitungs-Link erneuern? Der alte Link und gespeicherte Startdateien funktionieren dann nicht mehr.'))) return;
      const again = await this.app.api.contestShareLink(link.id, true).catch(() => null);
      if (!again?.hostUrl) {
        this.app.showToast(again?.message || 'Erneuern fehlgeschlagen.', 'error');
        return;
      }
      overlay.remove();
      this._openContestDialog(link);
      this.app.showToast('Neuer Leitungs-Link erzeugt.', 'success');
    });
  }

  // ---------- Versenden ----------

  /** Hat die Freigabe Übungsmodi (Quiz, Lernen mit Lösungen, Lernbegleitung)? */
  _hasPractice(link) {
    return (link.modes || []).some((m) => PRACTICE_MODES.includes(m));
  }

  /** access: 'practice' (Link & QR) oder 'exam' (eigener Link der Klassenarbeit). */
  async _openShareDialog(link, access = 'practice') {
    this._bindShareDialog();
    this._shareLink = link;
    this._shareAccess = access;
    const texts = SHARE_TEXTS[access];
    document.getElementById('linkShareTitle').textContent = texts.title;
    document.getElementById('linkShareHint').textContent = texts.hint;
    const overlay = document.getElementById('linkShareOverlay');
    if (!overlay) return;
    overlay.classList.remove('hidden');
    await this._loadShare(false);
  }

  async _loadShare(regenerate) {
    const qrBox = document.getElementById('linkShareQr');
    const urlBox = document.getElementById('linkShareUrl');
    const info = document.getElementById('linkShareInfo');
    const warning = document.getElementById('linkShareWarning');

    qrBox.innerHTML = '<p class="hint">Wird erzeugt…</p>';
    urlBox.value = '';
    warning.classList.add('hidden');

    try {
      const res = await this.app.api.shareLink(this._shareLink.id, regenerate, this._shareAccess);
      if (!res || !res.url) throw new Error(res?.message || 'Link konnte nicht erzeugt werden.');

      this._shareData = res;
      const modeNames = (res.modes || []).map((m) => LINK_MODE_LABELS[m]?.label || m).join(', ');
      info.textContent = [res.name, res.className, (res.contents ? contentText(res.contents) : `${res.moduleCount} Aufgabe(n)`), modeNames].filter(Boolean).join(' · ');
      this._showQuickParts(res);
      urlBox.value = res.url;
      // QR-SVG kommt vom eigenen Server (qrcode-Bibliothek), kein Fremdinhalt.
      qrBox.innerHTML = res.qrSvg || '<p class="hint">QR-Code nicht verfügbar – bitte den Link verwenden.</p>';
    } catch (err) {
      this._shareData = null;
      this._showQuickParts(null);
      qrBox.innerHTML = '';
      info.textContent = this._shareLink.name;
      warning.textContent = err.message;
      warning.classList.remove('hidden');
    }
  }

  /**
   * Quick-Link: Klassen mit „Anpassen“, kein „Neu“. Seine Varianten unter
   * „Klassen“ lassen sich nur über den Quick-Link ändern oder zurückziehen.
   */
  _showQuickParts(res) {
    const quick = res?.quick || null;
    const box = document.getElementById('linkShareQuick');
    box?.classList.toggle('hidden', !quick);
    if (quick) {
      // Ältere Quick-Links mit Klassen: Ihre Varianten gelten weiter.
      document.getElementById('linkShareQuickClasses').textContent = quick.classes.length
        ? `Varianten mit fester Klasse (${quick.classes.map((c) => c.name).join(', ')}) gelten weiter, mit Name und PIN.`
        : 'Keine Klassen: anonym, ohne Anmeldung.';
      document.getElementById('btnEditQuickClasses')?.classList.add('hidden');
    }
    const anon = !res?.classId && !res?.viaQuick;
    const texts = quick ? SHARE_TEXTS.quick
      : anon && this._shareAccess === 'exam' ? SHARE_TEXTS.anonymousExam
        : anon ? SHARE_TEXTS.anonymous
          : SHARE_TEXTS[this._shareAccess || 'practice'];
    document.getElementById('linkShareTitle').textContent = quick ? `${texts.title} – ${res.name}` : texts.title;
    document.getElementById('linkShareHint').textContent = res?.viaQuick
      ? `${texts.hint} Das ist der Quick-Link mit vorgewählter Klasse ${res.className || ''} – Schüler geben Name und PIN ein. Ändern und zurückziehen über den Quick-Link.`
      : texts.hint;
    // Startansicht (✍️ Stift-Editor): für Übung und Klassenarbeit getrennt; Varianten des Quick-Links folgen ihrem Quick-Link.
    const startGroup = document.getElementById('linkShareStartViewGroup');
    const showStart = !!res && !(res.viaQuick && this._shareAccess !== 'exam');
    startGroup?.classList.toggle('hidden', !showStart);
    const startSel = document.getElementById('linkShareStartView');
    if (startSel && showStart) startSel.value = res.startView === 'ink' ? 'ink' : 'normal';
    document.getElementById('btnRegenLinkShare')?.classList.toggle('hidden', !!(quick || res?.viaQuick));
    document.getElementById('btnRevokeLinkShare')?.classList.toggle('hidden', !!res?.viaQuick);
  }

  _bindShareDialog() {
    if (this._shareBound) return;
    this._shareBound = true;

    const overlay = document.getElementById('linkShareOverlay');
    const urlBox = document.getElementById('linkShareUrl');

    urlBox?.addEventListener('focus', () => urlBox.select());
    urlBox?.addEventListener('click', () => urlBox.select());

    document.getElementById('btnCloseLinkShare')?.addEventListener('click', () => overlay.classList.add('hidden'));

    document.getElementById('btnCopyLinkShareUrl')?.addEventListener('click', async () => {
      const url = this._shareData?.url;
      if (!url) return;
      try {
        await navigator.clipboard.writeText(url);
        this.app.showToast('Link kopiert', 'success');
      } catch (_) {
        urlBox.select();
        this.app.showToast('Bitte mit Strg+C kopieren', 'info');
      }
    });

    // Den eigenen Link selbst ausprobieren: neuer Tab, dort als Schüler – hier bleibt die Anmeldung.
    document.getElementById('btnOpenLinkShareUrl')?.addEventListener('click', () => {
      const url = this._shareData?.url;
      if (url) window.open(url, '_blank', 'noopener');
    });

    document.getElementById('btnCopyLinkShareQr')?.addEventListener('click', async () => {
      const ok = await copyQrSvgAsPng(document.querySelector('#linkShareQr svg'));
      this.app.showToast(
        ok ? 'QR-Code kopiert' : 'QR-Code kopieren klappt hier nicht – bitte drucken oder den Link nutzen.',
        ok ? 'success' : 'error',
      );
    });

    // Dasselbe Blatt wie beim Drucken, nur als Bild fuer die Zwischenablage.
    document.getElementById('btnCopyLinkShareSheet')?.addEventListener('click', async () => {
      const ok = await copyShareSheetAsPng({
        title: (this._shareData?.quick ? SHARE_TEXTS.quick : SHARE_TEXTS[this._shareAccess || 'practice']).title.replace(/^\S+\s/, ''),
        subtitle: document.getElementById('linkShareInfo')?.textContent || '',
        svg: document.querySelector('#linkShareQr svg'),
        url: this._shareData?.url || '',
      });
      this.app.showToast(
        ok ? 'Blatt als Bild kopiert – in OneNote einfügen mit Strg+V.' : 'Als Bild kopieren klappt hier nicht – bitte drucken.',
        ok ? 'success' : 'error',
      );
    });

    // OneNote-Seite: wie das Blatt, aber als formatierter Text – der Link
    // bleibt anklickbar. Titel „Lernmodul-Übung <Name>“.
    document.getElementById('btnCopyLinkShareOneNote')?.addEventListener('click', async () => {
      const d = this._shareData;
      if (!d?.url) return;
      const exam = this._shareAccess === 'exam';
      const ok = await copyOneNotePage({
        title: `${exam ? 'Lernmodul-Klassenarbeit' : 'Lernmodul-Übung'} ${d.name || ''}`.trim(),
        lines: [
          document.getElementById('linkShareInfo')?.textContent || '',
          SHARE_TEXTS[this._shareAccess || 'practice'].hint,
        ],
        svg: document.querySelector('#linkShareQr svg'),
        url: d.url,
      });
      this.app.showToast(
        ok ? 'OneNote-Seite kopiert – in OneNote auf einer neuen Seite mit Strg+V einfügen.' : 'Kopieren klappt hier nicht – bitte „Als Bild kopieren“ oder den Link nutzen.',
        ok ? 'success' : 'error',
      );
    });

    // Als Datei: Eine kleine HTML-Seite, die beim Öffnen sofort zum Link
    // springt – zum Ablegen auf dem Schul-Laufwerk, in Moodle oder Teams.
    document.getElementById('btnSaveLinkShareHtml')?.addEventListener('click', () => {
      const url = this._shareData?.url;
      if (!url) return;
      const d = this._shareData || {};
      const title = [d.name || 'LearningModules', d.className].filter(Boolean).join(' · ');
      const name = [d.name || 'Link', d.className].filter(Boolean).join(' ').replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, '_').slice(0, 60);
      downloadBlob(new Blob([redirectHtml(url, title)], { type: 'text/html;charset=utf-8' }), `${name}.html`);
      this.app.showToast('Datei gespeichert – Doppelklick öffnet den Link im Browser.', 'success');
    });

    document.getElementById('btnPrintLinkShare')?.addEventListener('click', () => {
      document.body.classList.add('printing-quicklink');
      const cleanup = () => {
        document.body.classList.remove('printing-quicklink');
        window.removeEventListener('afterprint', cleanup);
      };
      window.addEventListener('afterprint', cleanup);
      window.print();
      setTimeout(cleanup, 2000);
    });

    document.getElementById('btnRegenLinkShare')?.addEventListener('click', async () => {
      const ok = await this.app.appConfirm(
        'Neuen Link erzeugen? Bereits verteilte Links und QR-Codes funktionieren danach nicht mehr.',
      );
      if (ok) await this._loadShare(true);
    });

    document.getElementById('btnEditQuickClasses')?.addEventListener('click', () => this._editQuickClasses());

    document.getElementById('linkShareStartView')?.addEventListener('change', async (e) => {
      const id = this._shareData?.linkId || this._shareLink?.id;
      if (!id) return;
      const startView = e.target.value === 'ink' ? 'ink' : 'normal';
      const res = await this.app.api.updateLink(id, this._shareAccess === 'exam' ? { examStartView: startView } : { startView }).catch(() => null);
      if (!res || res.message) { this.app.showToast('Fehler: ' + (res?.message || 'Speichern fehlgeschlagen'), 'error'); return; }
      if (this._shareData) this._shareData.startView = startView;
      this.app.showToast(startView === 'ink' ? 'Dokumente öffnen sich über diesen Link gleich im ✍️ Stift-Editor.' : 'Dokumente öffnen sich über diesen Link in der normalen Ansicht.', 'success');
    });

    document.getElementById('btnRevokeLinkShare')?.addEventListener('click', async () => {
      const ok = await this.app.appConfirm(this._shareData?.quick
        ? 'Quick-Link zurückziehen?\n\nAlle verteilten und gedruckten QR-Codes dieses Quick-Links funktionieren danach nicht mehr – '
          + 'auch seine Varianten mit Klasse unter „🏫 Klassen“. Danach lässt sich ein neuer Quick-Link erstellen; '
          + 'die Klassenlinks und Ergebnisse bleiben.'
        : 'Link zurückziehen? Schüler kommen danach nicht mehr hinein, der Eintrag bleibt aber erhalten.',
      );
      if (!ok) return;
      await this.app.api.revokeLink(this._shareLink.id, this._shareAccess);
      linksChanged();
      overlay.classList.add('hidden');
      this.app.showToast('Link zurückgezogen', 'info');
      this.refresh();
    });
  }
}

/** Links erstellt oder zurückgezogen: Ansichten, die „Erreichbar über“ zeigen (Notizbuch), laden neu. */
function linksChanged() {
  window.dispatchEvent(new CustomEvent('lm-links-changed'));
}

/**
 * Kleine HTML-Seite, die sofort zur Adresse weiterleitet – per Meta-Refresh
 * und Skript, falls eins von beiden gesperrt ist; sonst bleibt ein Link zum
 * Anklicken.
 */
function redirectHtml(url, title) {
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  return `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta http-equiv="refresh" content="0; url=${esc(url)}">
<title>${esc(title)}</title>
<script>location.replace(${JSON.stringify(url).replace(/</g, '\\u003c')});</script>
</head>
<body style="font-family: sans-serif; text-align: center; margin-top: 15vh">
<p>Weiter zu <strong>${esc(title)}</strong> …</p>
<p><a href="${esc(url)}">Falls nichts passiert: hier klicken</a></p>
</body>
</html>
`;
}
