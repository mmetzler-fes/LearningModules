import { lmHost } from '../lm-host.js';
import { moveDocumentControls } from '../document-bar.js';
import { escapeHtml, escapeAttr, generateId } from '../utils.js';
import { localDrafts } from '../local-drafts.js';
import { workspace } from '../workspace.js';
import { nestEmbedded, quizIdsOf } from '../../lm-editor/src/doc/doc-quiz.js';
import { quizUsage, usageText, isDocLike, topicIcon } from '../quiz-usage.js';
import { ModuleDescriptionEditor } from '../desc-editor.js';
import { TagPicker } from './tags.js';
import { openImportDialog } from './import-dialog.js';
import { penSelects } from '../../lm-editor/src/util/dom.js';

/** Umschalter „Arbeitsblatt | Lösung“ der Vorschau an das (versteckte) Häkchen angleichen. */
function syncSolutionSwitch() {
  const box = document.getElementById('moduleShowSolutions');
  document.querySelectorAll('#moduleSolutionsToggle [data-sol]').forEach((b) => {
    const active = (b.dataset.sol === '1') === !!box?.checked;
    b.classList.toggle('active', active);
    b.setAttribute('aria-pressed', String(active));
  });
}
import { checkFormulaTask } from '../../lm-editor/src/modules/formula.js';
import { sortingItems, memoryPairs, crosswordLetters, crosswordWords } from '../../lm-editor/src/modules/puzzles.js';

// ==================== MODULES VIEW ====================

export class ModulesView {
  constructor(app) {
    this.app = app;
    // iPad: Beim Bearbeiten eines Moduls schreibt der Stift nie (Scribble) – er tippt an und
    // markiert, in Titel, Feldern und im Dokument. Schreiben mit dem Stift gehört in die Stift-Ansicht.
    const editView = document.getElementById('view-create-module');
    if (editView) penSelects(editView);
    // Erste echte Eingabe (Tippen, Tippen/Klicken, Einfügen, Ziehen): Was der Editor bis dahin selbst
    // geändert hat (nachgeladene Bausteine, Python-Ausgaben, Umformen beim Öffnen), gehört zum
    // gespeicherten Stand – sonst läge ohne jede Änderung ein Entwurf auf dem Server, der z. B. die
    // KI-Schnittstelle blockiert. Capture-Phase: Der Stand wird genommen, bevor die Eingabe wirkt.
    if (editView) {
      const touch = () => {
        const d = this._draft;
        if (!d || d.touched) return;
        d.baseline = this._snapshot();
        d.touched = true;
      };
      for (const type of ['pointerdown', 'keydown', 'beforeinput', 'paste', 'drop']) editView.addEventListener(type, touch, true);
    }
    // Fassung der Vorschau: die Knöpfe setzen das Häkchen, auf das der Dokument-Editor hört.
    document.getElementById('moduleSolutionsToggle')?.addEventListener('click', (e) => {
      const b = e.target.closest('[data-sol]');
      const box = document.getElementById('moduleShowSolutions');
      if (!b || !box || box.checked === (b.dataset.sol === '1')) return;
      box.checked = b.dataset.sol === '1';
      box.dispatchEvent(new Event('change'));
    });
    // Auch wenn jemand anderes das Häkchen setzt (Antippen einer ausgeblendeten Lösung im Editor).
    document.getElementById('moduleShowSolutions')?.addEventListener('change', syncSolutionSwitch);

    this._modulesList      = document.getElementById('modulesList');
    this._searchModules    = document.getElementById('searchModules');
    this._filterType       = document.getElementById('filterType');
    this._btnCreate        = document.getElementById('btnCreateModule');
    this._btnImport        = document.getElementById('btnImportModules');
    this._btnExportTopic   = document.getElementById('btnExportCurrentTopic');
    this._btnExportH5p     = document.getElementById('btnExportModulesAsH5p');
    this._btnTransfer      = document.getElementById('btnTransferModules');
    this._btnBack          = document.getElementById('backToTopics');
    this._importOverlay    = document.getElementById('importModulesOverlay');
    this._importModulesList = document.getElementById('importModulesList');
    this._importBtnCancel  = document.getElementById('importModulesBtnCancel');
    this._importBtnOk      = document.getElementById('importModulesBtnOk');
    this._transferOverlay  = document.getElementById('transferModulesOverlay');
    this._transferTopicList = document.getElementById('transferTopicList');
    this._transferModuleList = document.getElementById('transferModuleList');
    this._transferHint     = document.getElementById('transferModulesHint');
    this._transferBtnMove  = document.getElementById('transferModulesBtnMove');
    this._transferBtnCopy  = document.getElementById('transferModulesBtnCopy');
    this._transferBtnCancel = document.getElementById('transferModulesBtnCancel');
    this._moduleForm       = document.getElementById('moduleForm');
    this._moduleIdInput    = document.getElementById('moduleId');
    this._moduleTitleInput = document.getElementById('moduleTitle');
    this._moduleTypeSelect = document.getElementById('moduleType');
    this._btnCancelModule  = document.getElementById('btnCancelModule');
    this._btnCancelModuleTop = document.getElementById('btnCancelModuleTop');
    this._createViewTitle  = document.getElementById('createViewTitle');
    this._playerTitle      = document.getElementById('playerTitle');
    this._playerActions    = document.getElementById('playerActions');
    this._h5pContainer     = document.getElementById('h5pContainer');
    this._btnBackFromPlayer = document.getElementById('btnBackFromPlayer');

    this._pendingImportModules = [];
    this._transferSelectedIds  = [];
    this._transferTargetId     = null;

    this._descEditor = new ModuleDescriptionEditor();
    this._descEditor.init();

    this._tagPicker = new TagPicker(app, document.getElementById('moduleTags'));
    // Die Zeile der eingeklappten Tags folgt jeder Auswahl.
    const renderTags = this._tagPicker.render.bind(this._tagPicker);
    this._tagPicker.render = (selected) => { renderTags(selected); this._paintTagSummary(); };
    document.getElementById('moduleTags')?.addEventListener('change', () => this._paintTagSummary());

    this._bindEvents();

    // Tab schließen oder neu laden mit ungesicherten Änderungen: noch einmal
    // sichern und den Browser nachfragen lassen.
    window.addEventListener('beforeunload', (e) => {
      if (!this._draft || !this._isDirty() || this._snapshot() === this._draft.sent) return;
      this._tickDraft(true);
      e.preventDefault();
      e.returnValue = '';
    });
  }

  _bindEvents() {
    if (this._searchModules) this._searchModules.addEventListener('input', () => this.refresh());
    if (this._filterType) this._filterType.addEventListener('change', () => this.refresh());

    if (this._btnBack) {
      this._btnBack.addEventListener('click', () => {
        this.app.state.currentTopicId = null;
        this.app.state.currentTopicRawSummary = null;
        this._updateToolbarForTopicMode();
        this.app.navigateToView('teacher-notebooks');
      });
    }

    if (this._btnCreate) {
      this._btnCreate.addEventListener('click', () => this.openNew());
    }

    // Beide Export-Knöpfe führen in denselben Dialog: Er weiß, welche Module
    // eigene sind und was deshalb nur verschlüsselt hinaus darf.
    const openExport = () => {
      const id = this.app.state.currentTopicId;
      if (id) this.app.topicsView.openExportDialog({ id });
    };
    this._btnExportTopic?.addEventListener('click', openExport);
    this._btnExportH5p?.addEventListener('click', openExport);

    // Ein Dialog für Datei (JSON, Moodle-XML, .lmenc) und eingefügten Text.
    this._btnImport?.addEventListener('click', () => {
      const topicId = this.app.state.currentTopicId;
      if (!topicId) { this.app.showToast('Bitte zuerst ein Thema öffnen.', 'error'); return; }
      openImportDialog(this.app, { topicId, onDone: () => this.loadTopicModules(topicId) });
    });

    if (this._importBtnCancel) {
      this._importBtnCancel.addEventListener('click', () => {
        this._importOverlay.classList.add('hidden');
        this._pendingImportModules = [];
      });
    }
    if (this._importBtnOk) {
      this._importBtnOk.addEventListener('click', async () => {
        const checked = this._importModulesList.querySelectorAll('input[type=checkbox]:checked');
        const selectedIds = new Set([...checked].map((cb) => cb.dataset.modId));
        const selected = this._pendingImportModules.filter((m) => selectedIds.has(m.id));
        if (selected.length === 0) { this.app.showToast('Keine Module ausgewählt.', 'error'); return; }
        const result = await this.app.api.confirmImportModules(this.app.state.currentTopicId, selected);
        this._importOverlay.classList.add('hidden');
        this._pendingImportModules = [];
        if (result && result.success) {
          this.app.showToast(`${selected.length} Modul(e) importiert.`, 'success');
          await this.loadTopicModules(this.app.state.currentTopicId);
        } else {
          this.app.showToast('Import fehlgeschlagen.', 'error');
        }
      });
    }

    if (this._btnTransfer) {
      this._btnTransfer.addEventListener('click', () => this._openTransferDialog());
    }
    if (this._transferBtnCancel) {
      this._transferBtnCancel.addEventListener('click', () => { this._transferOverlay.classList.add('hidden'); });
    }
    if (this._transferBtnMove) {
      this._transferBtnMove.addEventListener('click', () => this._handleTransfer('move'));
    }
    if (this._transferBtnCopy) {
      this._transferBtnCopy.addEventListener('click', () => this._handleTransfer('copy'));
    }

    if (this._moduleTypeSelect) {
      this._moduleTypeSelect.addEventListener('change', () => {
        const typeId = this._moduleTypeSelect.value;
        const isDoc = typeId === 'document';
        document.getElementById('moduleSolutionsToggle')?.classList.toggle('hidden', !isDoc);
        document.getElementById('moduleFormatWrap')?.classList.toggle('hidden', !isDoc);
        document.getElementById('moduleFormatToast')?.classList.add('hidden');
        document.getElementById('btnModuleFormat')?.setAttribute('aria-expanded', 'false');
        if (isDoc) {
          this._loadDocTemplates('');
        }
        if (typeId && H5P_TYPES[typeId]) {
          const existing = this.app.state.editingModuleId
            ? (this.app.state.currentTopicModules.find((m) => m.id === this.app.state.editingModuleId) || {}).content || {}
            : {};
          this.app.state.contentEditor.render(typeId, existing);
          this._foldDescription();
        } else {
          this.app.state.contentEditor.clear();
        }
      });
    }

    const btnFormat = document.getElementById('btnModuleFormat');
    const toastFormat = document.getElementById('moduleFormatToast');
    if (btnFormat && toastFormat) {
      btnFormat.addEventListener('click', (e) => {
        e.stopPropagation();
        const willOpen = toastFormat.classList.contains('hidden');
        toastFormat.classList.toggle('hidden', !willOpen);
        btnFormat.setAttribute('aria-expanded', String(willOpen));
        if (willOpen) {
          const currentTpl = document.getElementById('formatDocTemplate')?.value || '';
          this._loadDocTemplates(currentTpl);
        }
      });
    }
    document.getElementById('btnCloseFormatToast')?.addEventListener('click', (e) => {
      e.stopPropagation();
      toastFormat?.classList.add('hidden');
      btnFormat?.setAttribute('aria-expanded', 'false');
    });
    document.getElementById('btnOpenTemplatesDialog')?.addEventListener('click', () => {
      if (this.app.notebooksView?._templatesDialog) {
        this.app.notebooksView._templatesDialog();
      } else {
        document.getElementById('btnDocTemplates')?.click();
      }
    });
    document.addEventListener('pointerdown', (e) => {
      const wrap = document.getElementById('moduleFormatWrap');
      if (toastFormat && !toastFormat.classList.contains('hidden') && wrap && !wrap.contains(e.target)) {
        if (!e.target.closest('.confirm-overlay')) {
          toastFormat.classList.add('hidden');
          btnFormat?.setAttribute('aria-expanded', 'false');
        }
      }
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && toastFormat && !toastFormat.classList.contains('hidden')) {
        toastFormat.classList.add('hidden');
        btnFormat?.setAttribute('aria-expanded', 'false');
      }
    });

    if (this._moduleForm) {
      this._moduleForm.addEventListener('submit', (e) => this._onModuleFormSubmit(e));
    }
    // Abbrechen unten und oben in der Kopfzeile (die beim Scrollen stehen bleibt).
    const cancel = () => this._leaveEditor(this.backView());
    this._btnCancelModule?.addEventListener('click', cancel);
    this._btnCancelModuleTop?.addEventListener('click', cancel);

    if (this._btnBackFromPlayer) {
      this._btnBackFromPlayer.addEventListener('click', () => {
        this._h5pContainer.innerHTML = '';
        const { currentUser } = this.app.state;
        if (currentUser && currentUser.role !== 'student') this.app.navigateToView(this.backView());
        else this.app.navigateToView('student-quiz');
      });
    }
  }

  /**
   * Wohin Editor und Vorschau zurückführen: in die Modulliste oder – wenn
   * das Modul aus den Notebooks heraus geöffnet wurde – dorthin.
   */
  backView() {
    return this.app.state.returnView || 'teacher-modules';
  }

  /** Modul aus einer anderen Ansicht heraus bearbeiten, neu anlegen (mod = null) oder ansehen. */
  /** `preset` (nur bei neuem Modul): { type, title } vorbelegen – z. B. „📄 Neues Dokument“ im Notizbuch. */
  /** Tab des Modul-Editors wieder öffnen: Entwurf ohne Rückfrage fortsetzen. */
  async resumeTab(tab) {
    const id = this.app.state.editingModuleId;
    if (id === tab.moduleId && document.getElementById('view-create-module')?.classList.contains('active')) return; // ist schon offen
    const all = await this.app.api.getTopicModules(tab.topicId).catch(() => null);
    if (!Array.isArray(all) || !all.some((m) => m.id === tab.moduleId)) throw new Error('Das Modul gibt es nicht mehr.');
    this._resumeTab = true;
    try { await this.openFrom(tab.from || 'teacher-notebooks', tab.topicId, { id: tab.moduleId }, 'edit'); }
    finally { this._resumeTab = false; }
  }

  /**
   * ✏️ an einem Quiz im Dokument (Modul-Editor): das Quiz im Modul-Editor öffnen – auch aus einem
   * anderen Lernthema. Das Dokument bleibt als Entwurf in seinem Tab; nach Speichern oder Abbrechen
   * des Quiz geht es dorthin zurück.
   */
  async editEmbeddedQuiz(quizId, topicId) {
    const { state } = this.app;
    const docId = state.editingModuleId;
    if (!quizId || !topicId) return;
    const back = docId ? { quizId, tab: { moduleId: docId, topicId: state.currentTopicId, from: this.backView() } } : null;
    await this.leaveEditor(); // Dokument als Entwurf sichern (ohne Rückfrage)
    this._returnToDoc = back;
    try { await this.openFrom(back?.tab.from || 'teacher-notebooks', topicId, { id: quizId }, 'edit'); }
    catch (err) { this._returnToDoc = null; this.app.showToast(err.message || 'Das Quiz lässt sich nicht öffnen.', 'error'); }
  }

  /** Nach Speichern/Abbrechen: zurück ins Dokument, aus dem das Quiz geöffnet wurde – sonst nach `view`. */
  async _afterEditor(view, closedId) {
    const back = this._returnToDoc;
    this._returnToDoc = null;
    lmHost.forgetEmbedded();
    if (back && back.quizId === closedId) {
      try { await this.resumeTab(back.tab); return; } catch (_) { /* Dokument weg: wie sonst */ }
    }
    this.app.navigateToView(view);
  }

  async openFrom(view, topicId, mod, action = 'edit', preset = null) {
    this.app.state.returnView = view;
    this.app.state.currentTopicId = topicId;
    this.app.state.currentTopicModules = await this.app.api.getTopicModules(topicId);
    const full = mod ? this.app.state.currentTopicModules.find((m) => m.id === mod.id) || mod : null;
    if (action === 'preview' && full) this._openPlayer(full);
    else if (full) await this._openEditor(full);
    else await this.openNew(preset);
  }

  populateTypeSelects() {
    const types = getH5pTypesArray();
    // Typen einer nicht freigeschalteten Funktion (src/features) bietet die
    // App nicht an – wie abgelöste Typen bleiben vorhandene Module aber offen.
    const features = this.app.state.currentUser?.features || [];
    const offered = (t) => !t.hidden && (!t.feature || features.includes(t.feature)) && !(t.replacedByFeature && features.includes(t.replacedByFeature));
    if (this._moduleTypeSelect) {
      this._moduleTypeSelect.innerHTML = '<option value="">— Modultyp wählen —</option>';
      for (const t of types) {
        const opt = document.createElement('option');
        opt.value = t.id; opt.textContent = `${t.icon} ${t.name}`;
        // Abgelöste Typen: für neue Module nicht mehr wählbar, bestehende
        // lassen sich aber weiter öffnen und bearbeiten.
        if (t.deprecated || !offered(t)) opt.hidden = true;
        this._moduleTypeSelect.appendChild(opt);
      }
    }
    if (this._filterType) {
      this._filterType.innerHTML = '<option value="">Alle Typen</option>';
      for (const t of types.filter(offered)) {
        const opt = document.createElement('option');
        opt.value = t.id; opt.textContent = `${t.icon} ${t.name}`;
        this._filterType.appendChild(opt);
      }
    }
  }

  async openTopicModules(topicId) {
    this.app.state.returnView = null;
    this.app.state.currentTopicId = topicId;
    this.app.state.currentTopicModules = await this.app.api.getTopicModules(topicId);
    this.app.navigateToView('teacher-modules');
  }

  async loadTopicModules(topicId) {
    this.app.state.currentTopicId = topicId;
    this.app.state.currentTopicModules = await this.app.api.getTopicModules(topicId);
    this.refresh();
  }

  _updateToolbarForTopicMode() {
    const { currentTopicId, currentTopicRawSummary } = this.app.state;
    const isRaw = !!currentTopicRawSummary;
    if (this._btnCreate) this._btnCreate.style.display = (!currentTopicId || isRaw) ? 'none' : '';
    if (this._btnImport) this._btnImport.style.display = (!currentTopicId || isRaw) ? 'none' : '';
    if (this._btnTransfer) this._btnTransfer.style.display = (!currentTopicId || isRaw) ? 'none' : '';
    if (this._btnExportH5p) this._btnExportH5p.style.display = (!currentTopicId || isRaw) ? 'none' : '';
    if (this._btnExportTopic) this._btnExportTopic.style.display = currentTopicId ? '' : 'none';
  }

  /**
   * Titel des Lernthemas als Überschrift und im Pfad – statt einer
   * zusätzlichen Zeile; lange Titel kürzt das CSS auf eine Zeile.
   */
  _showTopicTitle(topic) {
    const title = topic?.title || '';
    const heading = document.getElementById('modulesViewTitle');
    const crumb = document.getElementById('currentTopicName');
    if (heading) {
      heading.textContent = title ? `📚 ${title}` : t('modules.title');
      heading.title = title;
    }
    if (crumb) crumb.textContent = title || '—';
  }

  async refresh() {
    const { state } = this.app;
    const { currentTopicId } = state;

    // Tags frisch holen: Namen und Farben koennen sich in der Tag-Verwaltung
    // geaendert haben, waehrend diese Ansicht offen war.
    await this.app.loadTags();

    this._updateToolbarForTopicMode();

    if (!currentTopicId) {
      this._modulesList.innerHTML = '<div class="empty-state"><span class="empty-icon">📂</span><p>Bitte wählen Sie zuerst ein Lernthema.</p></div>';
      return;
    }

    const topic = state.topics.find((t) => t.id === currentTopicId);
    this._showTopicTitle(topic);
    const rawSummary = topic && topic.h5pImportMode === 'raw' ? (topic.h5pRawSummary || state.currentTopicRawSummary) : null;
    state.currentTopicRawSummary = rawSummary || null;
    this._updateToolbarForTopicMode();

    if (rawSummary) {
      const search = (this._searchModules.value || '').toLowerCase().trim();
      let items = Array.isArray(rawSummary.items) ? rawSummary.items : [];
      if (search) {
        items = items.filter((item) =>
          (item.title || '').toLowerCase().includes(search) ||
          (item.library || '').toLowerCase().includes(search)
        );
      }
      this._modulesList.innerHTML = '';
      const info = document.createElement('div');
      info.className = 'empty-state'; info.style.marginBottom = '12px';
      info.innerHTML = `<span class="empty-icon">📦</span><p>RAW-H5P-Projekt: Inhalt wird read-only angezeigt.</p>`;
      this._modulesList.appendChild(info);
      if (items.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'empty-state';
        empty.innerHTML = `<span class="empty-icon">🔍</span><p>Keine Inhalte gefunden.</p>`;
        this._modulesList.appendChild(empty);
        return;
      }
      items.forEach((item, idx) => {
        const card = document.createElement('div');
        card.className = 'module-card module-card-disabled';
        card.innerHTML = `
          <div class="module-card-icon">📄</div>
          <div class="module-card-info">
            <div class="module-card-title">${escapeHtml(item.title || `Inhalt ${idx + 1}`)}</div>
            <div class="module-card-meta">
              <span class="module-card-type">${escapeHtml((item.library || '').split(' ')[0] || rawSummary.mainLibrary || 'H5P')}</span>
            </div>
          </div>
          <div class="module-card-actions">
            <button class="btn btn-secondary btn-sm" disabled>Nur Anzeige</button>
          </div>`;
        this._modulesList.appendChild(card);
      });
      return;
    }

    state.currentTopicModules = await this.app.api.getTopicModules(currentTopicId);
    // Offene Entwürfe: an den Modulen markieren, neue oben anbieten.
    let drafts = [];
    try { drafts = await this.app.api.listDrafts(currentTopicId); } catch (_) {}
    if (!Array.isArray(drafts)) drafts = [];
    const draftIds = new Set(drafts.map((d) => d.moduleId).filter(Boolean));
    const newDrafts = drafts.filter((d) => !d.moduleId);
    const search = (this._searchModules.value || '').toLowerCase().trim();
    const typeFilter = this._filterType ? this._filterType.value : '';
    // Abschnitte einer HTML-App stehen im Baum unter ihr; hier nur die Module selbst.
    let filtered = state.currentTopicModules.filter((m) => m.type !== 'htmlAppUnit');
    if (search) filtered = filtered.filter((m) => m.title.toLowerCase().includes(search) || (m.description && m.description.toLowerCase().includes(search)));
    if (typeFilter) filtered = filtered.filter((m) => m.type === typeFilter);

    this._modulesList.innerHTML = '';

    if (newDrafts.length) {
      const note = document.createElement('div');
      note.className = 'class-notice draft-notice';
      note.innerHTML = `<div>📝 Nicht gespeicherter neuer Modul-Entwurf${newDrafts[0].title ? ` „${escapeHtml(newDrafts[0].title)}“` : ''}
        vom ${new Date(newDrafts[0].updatedAt).toLocaleString('de-DE')}${newDrafts.length > 1 ? ` (und ${newDrafts.length - 1} weitere)` : ''}.</div>
        <button type="button" class="btn btn-secondary btn-sm">Fortsetzen</button>`;
      note.querySelector('button').addEventListener('click', () => this.openNew());
      this._modulesList.appendChild(note);
    }

    if (filtered.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.innerHTML = state.currentTopicModules.length === 0
        ? `<span class="empty-icon">📭</span><p>Noch keine Module in diesem Thema.</p>`
        : `<span class="empty-icon">🔍</span><p>Keine Module gefunden.</p>`;
      this._modulesList.appendChild(empty);
      return;
    }

    // Select/Deselect All Buttons
    const selectAllRow = document.createElement('div');
    selectAllRow.style.cssText = 'display:flex; justify-content:flex-end; gap:12px; margin-bottom:10px;';
    const selectAllBtn = document.createElement('button');
    selectAllBtn.className = 'btn btn-secondary btn-sm'; selectAllBtn.textContent = 'Alle auswählen';
    const deselectAllBtn = document.createElement('button');
    deselectAllBtn.className = 'btn btn-secondary btn-sm'; deselectAllBtn.textContent = 'Alle abwählen';
    selectAllBtn.addEventListener('click', async () => {
      const ids = filtered.map((m) => m.id);
      await this.app.api.bulkToggleModules(currentTopicId, ids, true);
      this.app.showToast('Alle Module aktiviert', 'info'); this.refresh();
    });
    deselectAllBtn.addEventListener('click', async () => {
      const ids = filtered.map((m) => m.id);
      await this.app.api.bulkToggleModules(currentTopicId, ids, false);
      this.app.showToast('Alle Module deaktiviert', 'info'); this.refresh();
    });
    selectAllRow.appendChild(selectAllBtn); selectAllRow.appendChild(deselectAllBtn);
    this._modulesList.appendChild(selectAllRow);

    const canReorder = !search && !typeFilter;
    let dragSrcCard = null;

    for (let fi = 0; fi < filtered.length; fi++) {
      const mod = filtered[fi];
      const typeDef = H5P_TYPES[mod.type] || {};
      const isSelected = mod.moduleSelected !== false;
      const card = document.createElement('div');
      card.className = `module-card ${isSelected ? '' : 'module-card-disabled'}`;
      card.dataset.moduleId = mod.id;
      card.innerHTML = `
        ${canReorder ? '<div class="module-drag-handle" title="Reihenfolge ändern">☰</div>' : ''}
        <span class="module-card-number">${fi + 1}.</span>
        <input type="checkbox" class="module-select-checkbox" title="Modul für Schüler aktivieren" ${isSelected ? 'checked' : ''} />
        <div class="module-card-icon">${typeDef.icon || '📦'}</div>
        <div class="module-card-info">
          <div class="module-card-title">${escapeHtml(mod.title)}</div>
          <div class="module-card-meta">
            <span class="module-card-type">${typeDef.name || mod.type}</span>
            ${draftIds.has(mod.id) ? '<span class="topic-shared-badge draft-badge" title="Nicht gespeicherte Änderungen – beim Bearbeiten wiederherstellbar">📝 Entwurf</span>' : ''}
            ${mod.createdAt ? new Date(mod.createdAt).toLocaleDateString('de-DE') : ''}
            ${mod.isMine === false ? `<span class="topic-shared-badge" title="Creator dieses Moduls – bleibt auch nach deiner Bearbeitung verzeichnet. Unverschlüsselt exportieren kann es nur der Creator.">✍️ ${escapeHtml(mod.creatorName || 'Unbekannt')}</span>` : ''}
          </div>
          ${this._renderTagChips(mod.tagIds, this._topicTagIds())}
        </div>
        <div class="module-card-actions">
          <button class="btn btn-secondary btn-sm btn-preview" title="Vorschau">▶ Vorschau</button>
          <button class="btn btn-secondary btn-sm btn-edit" title="Bearbeiten">✏️ Bearbeiten</button>
          <button class="btn btn-secondary btn-sm btn-duplicate" title="Im selben Thema duplizieren">⧉ Duplizieren</button>
          <button class="btn btn-danger btn-sm btn-delete" title="Löschen">🗑</button>
        </div>`;

      if (canReorder) {
        const handle = card.querySelector('.module-drag-handle');
        handle.addEventListener('mousedown', () => { card.draggable = true; });
        card.addEventListener('dragstart', (e) => { dragSrcCard = card; card.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', mod.id); });
        card.addEventListener('dragend', () => { card.draggable = false; card.classList.remove('dragging'); dragSrcCard = null; this._modulesList.querySelectorAll('.module-card').forEach((c) => c.classList.remove('drag-over')); });
        card.addEventListener('dragover', (e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (dragSrcCard && dragSrcCard !== card) { this._modulesList.querySelectorAll('.module-card').forEach((c) => c.classList.remove('drag-over')); card.classList.add('drag-over'); } });
        card.addEventListener('dragleave', () => { card.classList.remove('drag-over'); });
        card.addEventListener('drop', async (e) => {
          e.preventDefault(); card.classList.remove('drag-over');
          if (!dragSrcCard || dragSrcCard === card) return;
          const cards = [...this._modulesList.querySelectorAll('.module-card')];
          const srcIdx = cards.indexOf(dragSrcCard); const dstIdx = cards.indexOf(card);
          if (srcIdx < dstIdx) card.after(dragSrcCard); else card.before(dragSrcCard);
          this._modulesList.querySelectorAll('.module-card .module-card-number').forEach((el, i) => { el.textContent = `${i + 1}.`; });
          const newOrder = [...this._modulesList.querySelectorAll('.module-card[data-module-id]')].map((c) => c.dataset.moduleId);
          await this.app.api.reorderModules(currentTopicId, newOrder);
        });
      }

      card.querySelector('.module-select-checkbox').addEventListener('change', async (e) => {
        await this.app.api.toggleModuleSelection(currentTopicId, mod.id, e.target.checked);
        mod.moduleSelected = e.target.checked;
        card.classList.toggle('module-card-disabled', !e.target.checked);
      });
      card.querySelector('.btn-preview').addEventListener('click', () => this._openPlayer(mod));
      card.querySelector('.btn-edit').addEventListener('click', () => this._openEditor(mod));
      card.querySelector('.btn-duplicate').addEventListener('click', (e) => this._duplicateModule(mod, e.currentTarget));
      card.querySelector('.btn-delete').addEventListener('click', () => this._deleteModule(mod));
      this._modulesList.appendChild(card);
    }
  }

  /**
   * Tags des aktuellen Themas. Module erben sie: Sie gelten für jedes Modul,
   * ohne dass man sie dort einzeln setzen muss – und ändern sich mit dem Thema.
   */
  _topicTagIds() {
    const topic = (this.app.state.topics || []).find((x) => x.id === this.app.state.currentTopicId);
    return topic?.tagIds || [];
  }

  /** Tag-Chips einer Modulkarte: geerbte vom Thema (blasser), dann eigene. */
  _renderTagChips(tagIds, inheritedIds = []) {
    const byId = new Map((this.app.state.tags || []).map((t) => [t.id, t]));
    const inherited = new Set(inheritedIds);
    const chip = (tag, fromTopic) => `<span class="tag-chip${fromTopic ? ' tag-chip-inherited' : ''}"
      style="--tag-color:${escapeAttr(tag.color || '#4f7cff')}"${fromTopic ? ' title="vom Lernthema übernommen"' : ''}>${escapeHtml(tag.name)}</span>`;
    const chips = [
      ...[...inherited].map((id) => byId.get(id)).filter(Boolean).map((tag) => chip(tag, true)),
      ...(tagIds || []).filter((id) => !inherited.has(id)).map((id) => byId.get(id)).filter(Boolean).map((tag) => chip(tag, false)),
    ].join('');
    return chips ? `<div class="module-card-tags">${chips}</div>` : '';
  }

  /** Im Modul-Editor: welche Tags schon vom Thema kommen. */
  /** Beschreibung und Tags standardmäßig einklappen – der Editor braucht den Platz. */
  _foldDescription() {
    const fold = document.getElementById('moduleDescFold');
    if (fold) fold.open = false;
    const summary = document.getElementById('moduleDescSummary');
    if (summary) {
      const text = this._descEditor.getHtml().replace(/<[^>]+>|&nbsp;|\s+/g, ' ').trim();
      summary.textContent = text ? (text.length > 50 ? text.slice(0, 50) + '…' : text) : '';
    }
  }

  /** Eingeklappte Tags: geerbte und eigene als Chips in der Zeile. */
  _paintTagSummary() {
    const box = document.getElementById('moduleTagsSummary');
    if (!box) return;
    const html = this._renderTagChips(this._tagPicker.selectedIds, this._topicTagIds());
    box.innerHTML = html || '<span class="hint">keine – zum Wählen aufklappen</span>';
  }

  _renderInheritedHint() {
    const box = document.getElementById('moduleInheritedTags');
    if (!box) return;
    const html = this._renderTagChips([], this._topicTagIds());
    box.innerHTML = html
      ? `<span class="hint">Vom Lernthema übernommen (gelten automatisch):</span>${html}<span class="hint">Hier nur zusätzliche Tags für dieses Modul wählen.</span>`
      : '';
  }

  /**
   * Alle Module eines Lernthemas nacheinander über die ganze Seite (◀ Zurück / Weiter ▶, Pfeiltasten) –
   * ab `startId` oder vom ersten. Eingebettete Module (in Dokumenten) laufen dort mit, nicht einzeln.
   */
  async openTopicPlayer(view, topicId, startId = null, onlyIds = null) {
    this.app.state.returnView = view;
    this.app.state.currentTopicId = topicId;
    this.app.state.currentTopicModules = await this.app.api.getTopicModules(topicId);
    // `onlyIds` (Klassennotizbuch): nur, was die Klasse sieht – das gewählte Modul immer.
    const only = Array.isArray(onlyIds) ? new Set([...onlyIds, startId].filter(Boolean)) : null;
    const list = (this.app.state.currentTopicModules || []).filter((m) => !m.parentId && (!only || only.has(m.id))).sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0));
    if (!list.length) { this.app.showToast(only ? 'In dieser Klasse ist kein Modul eingeschaltet.' : 'Noch keine Module.', 'info'); return; }
    const i = Math.max(0, list.findIndex((m) => m.id === startId));
    this._openPlayer(list[i], list.length > 1 ? list : null);
  }

  /** Weiter/Zurück im Spieler: Pfeiltasten, solange er offen ist und nicht in ein Feld getippt wird. */
  _bindPlayerKeys() {
    if (this._playerKeys) return;
    this._playerKeys = true;
    document.addEventListener('keydown', (e) => {
      if (!this._playerList || !document.getElementById('view-player')?.classList.contains('active')) return;
      if (e.altKey || e.ctrlKey || e.metaKey || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
      if (e.target.closest?.('input, textarea, select, [contenteditable="true"], .ink-overlay')) return;
      const nav = this._playerActions.querySelector(e.key === 'ArrowRight' ? '[data-player="next"]' : '[data-player="prev"]');
      if (nav && !nav.disabled) { e.preventDefault(); nav.click(); }
    });
  }

  _openPlayer(mod, list = null) {
    this._playerList = list && list.some((m) => m.id === mod.id) ? list : null;
    const typeDef = H5P_TYPES[mod.type] || {};
    this._playerTitle.textContent = mod.title;
    this._playerTitle.title = mod.title || '';
    this.app.navigateToView('player');
    this._h5pContainer.innerHTML = '';
    this._playerActions.innerHTML = '';
    const user = this.app.state.currentUser;
    const ink = user && user.role !== 'student' && (user.features || []).includes('inkEditor');
    // Modulliste = eigenes Lernthema: ⊕ im Stift-Editor fügt Schreibfelder, Quizze und PDFs ins Dokument ein.
    const topicId = this.app.state.currentTopicId;
    const modules = this.app.state.currentTopicModules || [];
    this.app.renderer.renderPreview(mod, typeDef, this._h5pContainer, ink ? {
      inkEdit: 'teacher',
      embedModule: (id) => modules.find((m) => m.id === id) || null,
      inkDocument: topicId ? {
        module: mod, topicId, modules,
        onSaved: async () => {
          this.app.state.currentTopicModules = await this.app.api.getTopicModules(topicId);
          const fresh = this.app.state.currentTopicModules.find((m) => m.id === mod.id);
          if (fresh && document.getElementById('view-player')?.classList.contains('active')) this._openPlayer(fresh, this._playerList);
        },
      } : null,
    } : {});
    if (mod.type === 'document') moveDocumentControls(this._h5pContainer, mod, this._playerActions);
    if (this._playerList) {
      const list = this._playerList;
      const i = list.findIndex((m) => m.id === mod.id);
      const nav = document.createElement('span');
      nav.className = 'player-seq';
      nav.innerHTML = `<button type="button" class="btn btn-secondary btn-sm" data-player="prev" title="Voriges Modul (←)">◀ Zurück</button>
        <span class="hint">${i + 1} / ${list.length}</span>
        <button type="button" class="btn btn-secondary btn-sm" data-player="next" title="Nächstes Modul (→)">Weiter ▶</button>`;
      const [prev, next] = nav.querySelectorAll('button');
      prev.disabled = i <= 0;
      next.disabled = i >= list.length - 1;
      prev.addEventListener('click', () => this._openPlayer(list[i - 1], list));
      next.addEventListener('click', () => this._openPlayer(list[i + 1], list));
      this._playerActions.prepend(nav);
      this._bindPlayerKeys();
    }
  }

  /** Editor verlassen (Abbrechen, Klick in der Kontextzeile) – ungespeicherte Änderungen nur nach Rückfrage. */
  async _leaveEditor(view, before = null) {
    if (this._draft && this._isDirty()) {
      const ok = await this.app.appConfirm('Ungespeicherte Änderungen verwerfen?\n\nDer gesicherte Entwurf wird dabei gelöscht. Mit „Abbrechen“ bleibst du im Editor.');
      if (!ok) return;
    }
    await this._discardDraft();
    const id = this.app.state.editingModuleId;
    this._resetModuleForm();
    if (id) workspace.drop(`m|${id}`);
    before?.();
    if (before) { this._returnToDoc = null; this.app.navigateToView(view); } else await this._afterEditor(view, id);
  }

  /**
   * Kontextzeile in der festen Kopfzeile: wo das Modul im Notizbuch steht, in welchen Klassen es
   * verwendet wird (🟢 für Schüler an) und in welchen Plänen – so sieht man beim Bearbeiten, wen eine
   * Änderung trifft. Ein Quiz zeigt dazu die Dokumente, in denen es steht. Klick führt dorthin.
   */
  async _renderContext(mod) {
    const bar = document.getElementById('moduleContextBar');
    if (!bar) return;
    bar.hidden = true;
    bar.innerHTML = '';
    const topicId = this.app.state.currentTopicId;
    const ticket = (this._contextTicket = {});
    if (!topicId || this.app.state.currentUser?.role === 'student') return;
    const res = await this.app.api.getTopicUsage(topicId, mod?.id).catch(() => null);
    if (ticket !== this._contextTicket || !res || !Array.isArray(res.path)) return;
    const topic = (this.app.state.topics || []).find((x) => x.id === topicId);
    const mods = this.app.state.currentTopicModules || topic?.modules || [];
    const NODE = { book: '📕', area: '📂', section: '📑' };
    const parts = [];
    const path = [...res.path.map((p) => `${NODE[p.kind] || '📁'} ${escapeHtml(p.title)}`),
      ...(topic ? [`${topicIcon(mods)} ${escapeHtml(topic.title)}`] : [])];
    if (path.length) parts.push(`<button type="button" class="ctx-link" data-ctx-view="teacher-notebooks" title="Im Notizbuch">${path.join(' <span class="ctx-sep">›</span> ')}</button>`);
    if (mod && !isDocLike(mod)) {
      const here = { id: topicId, title: topic?.title || '', modules: mods.map((m) => ({ ...m, quizIds: m.type === 'document' ? (m.quizIds || quizIdsOf(m)) : [] })) };
      const uses = quizUsage([here, ...(this.app.state.topics || []).filter((x) => x.id !== topicId)]).get(mod.id) || [];
      if (uses.length) parts.push(`<span class="ctx-item" title="${escapeHtml(`Steht ${usageText(uses, topicId)}`)}">📄 ${escapeHtml(usageText(uses, topicId))}</span>`);
    }
    const chip = (c) => `<button type="button" class="ctx-chip" data-ctx-class="${escapeHtml(c.id)}" title="Klassennotizbuch ${escapeHtml(c.name)} öffnen">${escapeHtml(c.name)}</button>`;
    const on = res.classes.filter((c) => c.on);
    parts.push(res.classes.length
      ? `<span class="ctx-item" title="Klassen, deren Klassennotizbuch das Lernthema zugewiesen hat – eine Änderung gilt dort sofort">📒 Verwendet in: ${res.classes.map(chip).join(', ')}</span>`
        + (on.length ? ` <span class="ctx-item ctx-on" title="Dort sehen die Schüler es gerade">🟢 Freigeschaltet in: ${on.map(chip).join(', ')}</span>` : '')
      : '<span class="ctx-item hint">📒 In keinem Klassennotizbuch</span>');
    if (res.plans.length) parts.push(`<button type="button" class="ctx-link" data-ctx-view="teacher-planning" title="In der Planung">📋 ${res.plans.map((p) => escapeHtml(p.title)).join(', ')}</button>`);
    bar.innerHTML = parts.join('<span class="ctx-gap">|</span>');
    bar.hidden = false;
    // Kompakt sind diese Angaben hinter ⓘ: ein grüner Punkt daran, wenn Schüler es gerade sehen.
    const info = document.getElementById('btnEditorInfo');
    if (info) {
      info.classList.toggle('has-live', on.length > 0);
      info.title = `${on.length ? `Schüler sehen es gerade (${on.map((c) => c.name).join(', ')}). ` : ''}Pfad, Freigaben, Tags, Modultyp und Druck-Kopfzeile ein- oder ausblenden`;
    }
    bar.querySelectorAll('[data-ctx-view]').forEach((b) => b.addEventListener('click', () => this._leaveEditor(b.dataset.ctxView)));
    bar.querySelectorAll('[data-ctx-class]').forEach((b) => b.addEventListener('click', () => this._leaveEditor('teacher-class-results', () => {
      const view = this.app.classResultsView;
      if (!view) return;
      view._classId = b.dataset.ctxClass;
      view._year = null; // aktuelles Schuljahr – nur dort zählen Klassen hier
      try { localStorage.setItem('lm_cr_class', b.dataset.ctxClass); } catch (_) { /* ohne Speicher */ }
    })));
  }

  async _openEditor(mod) {
    this.app.state.editingModuleId = mod.id;
    this._createViewTitle.textContent = t('module.edit.title');
    this._moduleIdInput.value = mod.id;
    this._moduleTitleInput.value = mod.title;
    this._moduleTypeSelect.value = mod.type;
    this._descEditor.setHtml(mod.description || '');
    // Geerbte Tags nicht doppelt als eigene führen.
    const inherited = new Set(this._topicTagIds());
    this._tagPicker.render((mod.tagIds || []).filter((id) => !inherited.has(id)));
    this._renderInheritedHint();

    const isDoc = mod.type === 'document';
    document.getElementById('moduleSolutionsToggle')?.classList.toggle('hidden', !isDoc);
    document.getElementById('moduleFormatWrap')?.classList.toggle('hidden', !isDoc);
    document.getElementById('moduleFormatToast')?.classList.add('hidden');
    document.getElementById('btnModuleFormat')?.setAttribute('aria-expanded', 'false');
    const solCheck = document.getElementById('moduleShowSolutions');
    if (solCheck) solCheck.checked = false;
    syncSolutionSwitch();
    if (isDoc) {
      const kindEl = document.getElementById('formatDocKind');
      if (kindEl) kindEl.value = mod.content?.kind || 'arbeitsblatt';
      const hmEl = document.getElementById('formatDocHandMaintained');
      if (hmEl) hmEl.checked = !!mod.content?.handMaintained;
      this._loadDocTemplates(mod.content?.templateId || '');
    }
    const tagsFold = document.getElementById('moduleTagsFold');
    if (tagsFold) tagsFold.open = false;

    this.app.navigateToView('create-module');
    // Eigener Tab für das Modul im Modul-Editor (🏠 führt zurück, der Tab wieder hinein).
    workspace.mark({ id: `m|${mod.id}`, kind: 'module', moduleId: mod.id, topicId: this.app.state.currentTopicId,
      from: this.app.state.returnView || 'teacher-notebooks', title: mod.title || 'Modul', icon: '✏️' });
    void this._renderContext(mod);
    this.app.state.contentEditor.render(mod.type, mod.content || {});
    this._foldDescription();
    await this._beginDraft(mod.id, mod.id, mod.title);
  }

  async _loadDocTemplates(selectedId = '') {
    const select = document.getElementById('formatDocTemplate');
    if (!select) return;
    // Gleich setzen, nicht erst nach dem Laden der Liste: Der Editor fragt die Seite
    // (A4 hoch/quer) sofort ab – sonst sah er „wie im Ordner“ und nahm A4 hoch.
    if (selectedId && ![...select.options].some((o) => o.value === selectedId)) {
      select.insertAdjacentHTML('beforeend', `<option value="${selectedId.replace(/"/g, '&quot;')}">…</option>`);
    }
    select.value = selectedId || '';
    const token = sessionStorage.getItem('lm_token') || localStorage.getItem('lm_token');
    const KINDS = { arbeitsblatt: 'Arbeitsblatt', klassenarbeit: 'Klassenarbeit', skript: 'Skript' };
    try {
      const res = await fetch('/api/worksheets/templates', { headers: token ? { Authorization: `Bearer ${token}` } : {} });
      if (!res.ok) return;
      const data = await res.json();
      const list = Array.isArray(data?.templates) ? data.templates : [];
      select.innerHTML = '<option value="">Wie im Ordner (Dokument-Einstellungen bzw. Standard)</option>';
      for (const t of list) {
        const opt = document.createElement('option');
        opt.value = t.id;
        opt.textContent = `${t.name} – ${KINDS[t.kind] || t.kind}${t.scope === 'school' ? ', Schule' : ''}${t.isDefault ? ' ★' : ''}`;
        select.appendChild(opt);
      }
      if (selectedId && !list.some((t) => t.id === selectedId)) {
        select.insertAdjacentHTML('beforeend', `<option value="${selectedId.replace(/"/g, '&quot;')}">(gelöschte Vorlage)</option>`);
      }
      select.value = selectedId || '';
      // Wie eine Auswahl von Hand: Der Editor holt Seite und Kopfzeile dieser Vorlage.
      select.dispatchEvent(new Event('change', { bubbles: true }));
    } catch (_) { /* ohne Liste bleibt „wie im Ordner“ */ }
  }

  // ---- Entwürfe: laufend auf dem Server gesichert, auf jedem Gerät abrufbar ----
  //
  // Der Editor sichert alle paar Sekunden seinen Stand als Entwurf, solange
  // er sich vom gespeicherten Modul unterscheidet. Veröffentlicht wird erst
  // mit „Modul speichern“ – danach ist der Entwurf weg. Öffnet man das Modul
  // wieder (auch an einem anderen Gerät), gibt es ihn zur Wiederherstellung.

  /** Neues Modul: einen offenen Entwurf für ein neues Modul in diesem Thema anbieten. */
  async openNew(preset = null) {
    this._resetModuleForm();
    this.app.navigateToView('create-module');
    const topicId = this.app.state.currentTopicId;
    let drafts = [];
    try { drafts = await this.app.api.listDrafts(topicId); } catch (_) {}
    const open = Array.isArray(drafts) ? drafts.filter((d) => !d.moduleId) : [];
    // Dazu die Sicherung in diesem Browser (local-drafts.js) – sie ist neuer, wenn der Server sie nicht mehr bekam.
    const user = this._userKey();
    for (const l of await localDrafts.list(user)) {
      if (!l.draftKey.startsWith('new:') || l.topicId !== topicId) continue;
      const s = open.find((d) => d.draftKey === l.draftKey);
      if (!s) open.push({ draftKey: l.draftKey, title: l.title, updatedAt: l.updatedAt, local: l });
      else if (l.updatedAt > new Date(s.updatedAt).getTime() + 5000) s.local = l;
    }
    open.sort((a, b) => new Date(b.local?.updatedAt || b.updatedAt) - new Date(a.local?.updatedAt || a.updatedAt));
    let key = `new:${generateId()}`;
    if (open.length) {
      const d = open[0];
      const when = new Date(d.local?.updatedAt || d.updatedAt).toLocaleString('de-DE');
      const restore = await this.app.appConfirm(
        `Es gibt einen nicht gespeicherten neuen Modul-Entwurf${d.title ? ` „${d.title}“` : ''} vom ${when}${d.local ? ' (in diesem Browser gesichert)' : ''}.\n\n`
        + 'Fortsetzen? Mit „Abbrechen“ wird er verworfen und du beginnst neu.',
      );
      if (restore) {
        const full = d.local ? { data: d.local.data } : await this.app.api.getDraft(d.draftKey).catch(() => null);
        if (full && full.data) { this._applyDraftData(full.data); key = d.draftKey; preset = null; }
      } else await this._deleteDraftEverywhere(d.draftKey);
    }
    // Vorbelegt (z. B. „📄 Neues Dokument“): Typ und Titel stehen schon, der Editor ist offen.
    if (preset) {
      if (preset.title) this._moduleTitleInput.value = preset.title;
      if (preset.type && this._moduleTypeSelect) {
        this._moduleTypeSelect.value = preset.type;
        this._moduleTypeSelect.dispatchEvent(new Event('change'));
      }
    }
    // Das neue Modul behält die ID des Entwurfs – so findet „Speichern“ ihn wieder.
    this._newModuleId = key.slice(4);
    await this._beginDraft(key, null, null, { checkExisting: false });
  }

  /** Einen gespeicherten Entwurf ins Formular übernehmen. */
  _applyDraftData(data) {
    this._moduleTitleInput.value = data.title || '';
    this._moduleTypeSelect.value = data.type || '';
    this._descEditor.setHtml(data.description || '');
    const inherited = new Set(this._topicTagIds());
    this._tagPicker.render((data.tagIds || []).filter((id) => !inherited.has(id)));
    const isDoc = data.type === 'document';
    document.getElementById('moduleSolutionsToggle')?.classList.toggle('hidden', !isDoc);
    document.getElementById('moduleFormatWrap')?.classList.toggle('hidden', !isDoc);
    if (isDoc) {
      const kindEl = document.getElementById('formatDocKind');
      if (kindEl) kindEl.value = data.content?.kind || 'arbeitsblatt';
      const hmEl = document.getElementById('formatDocHandMaintained');
      if (hmEl) hmEl.checked = !!data.content?.handMaintained;
      this._loadDocTemplates(data.content?.templateId || '');
    }
    const tagsFold = document.getElementById('moduleTagsFold');
    if (tagsFold) tagsFold.open = false;
    if (data.type) this.app.state.contentEditor.render(data.type, data.content || {});
    else this.app.state.contentEditor.clear();
    this._foldDescription();
  }

  /** Aktueller Stand des Editors als Text – zum Vergleichen und Sichern. */
  _snapshot() {
    const type = this._moduleTypeSelect.value;
    let content = {};
    try { content = type ? this.app.state.contentEditor.collectData() : {}; } catch (_) { content = {}; }
    return JSON.stringify({
      title: this._moduleTitleInput.value,
      type,
      description: this._descEditor.getHtml(),
      content,
      tagIds: this._tagPicker.selectedIds,
    });
  }

  _isDirty() {
    return !!this._draft && this._draft.touched && this._snapshot() !== this._draft.baseline;
  }

  /**
   * Sicherung starten. Beim Bearbeiten eines Moduls wird vorher nach einem
   * Entwurf gefragt (wiederherstellen oder verwerfen).
   */
  async _beginDraft(key, moduleId, title, { checkExisting = true } = {}) {
    this._stopDraft();
    const topicId = this.app.state.currentTopicId;
    // Erst nach dem Zeichnen des Editors vergleichen – sonst fehlen Felder.
    await new Promise((r) => setTimeout(r, 0));
    const baseline = this._snapshot();
    if (checkExisting) {
      let existing = await this.app.api.getDraft(key).catch(() => null);
      if (!existing?.data) existing = null;
      // Die Sicherung in diesem Browser gilt, wenn sie neuer ist (der Server bekam sie z. B. nach Ablauf der Anmeldung nicht mehr).
      const local = await localDrafts.get(this._userKey(), key);
      const fromBrowser = !!local && (!existing || local.updatedAt > new Date(existing.updatedAt).getTime() + 5000);
      const found = fromBrowser ? { data: local.data, updatedAt: local.updatedAt, title: local.title } : existing;
      // Entwurf ohne Unterschied zum Geöffneten (z. B. nur anders gegliedert gesichert): nichts zu
      // fragen, aber weg damit – sonst bliebe er liegen und blockierte z. B. die KI-Schnittstelle.
      if ((existing || local) && !(found && JSON.stringify(found.data) !== baseline)) await this._deleteDraftEverywhere(key);
      if (found && JSON.stringify(found.data) !== baseline) {
        // Zurück über den Tab (oder nach dem Neuladen): einfach weitermachen, ohne Rückfrage.
        const restore = this._resumeTab ? true : await this.app.appConfirm(
          `Für „${title || found.title || 'dieses Modul'}“ gibt es einen nicht gespeicherten Entwurf vom ${new Date(found.updatedAt).toLocaleString('de-DE')}`
          + (fromBrowser ? ' – in diesem Browser gesichert.' : ' – vielleicht von einem anderen Gerät.')
          + '\n\nWiederherstellen? Mit „Abbrechen“ wird er verworfen.',
        );
        if (restore) this._applyDraftData(found.data);
        else await this._deleteDraftEverywhere(key);
      }
    }
    // baseline bleibt der gespeicherte Stand: Ein wiederhergestellter Entwurf
    // gilt damit als Änderung und wird weiter gesichert.
    this._draft = { key, topicId, moduleId, baseline, sent: null, touched: false, status: document.getElementById('moduleDraftStatus') };
    // Wiederhergestellter Entwurf: zählt als Änderung und wird sofort gesichert.
    if (this._snapshot() !== baseline) { this._draft.sent = baseline; this._draft.touched = true; }
    this._setDraftStatus('');
    this._draft.timer = setInterval(() => this._tickDraft(), 4000);
  }

  _setDraftStatus(text) {
    const el = this._draft?.status;
    if (!el) return;
    el.textContent = text;
    el.title = text; // in der Titelzeile ggf. gekürzt
    el.classList.toggle('draft-status-warn', text.startsWith('⚠️'));
  }

  /** Sichern, wenn sich seit der letzten Sicherung etwas geändert hat. */
  async _tickDraft(keepalive = false) {
    const d = this._draft;
    if (!d || d.busy) return;
    const snap = this._snapshot();
    // Noch keine Eingabe: Änderungen kommen vom Editor selbst und gehören zum gespeicherten Stand.
    if (!d.touched) { d.baseline = snap; return; }
    if (snap === (d.sent ?? d.baseline)) return;
    d.busy = true;
    const user = this._userKey();
    try {
      if (snap === d.baseline) {
        // Zurück auf den gespeicherten Stand: kein Entwurf mehr nötig.
        await localDrafts.remove(user, d.key);
        await this.app.api.deleteDraft(d.key);
        this._setDraftStatus('');
      } else {
        const data = JSON.parse(snap);
        // Zuerst im Browser – das geht immer, auch ohne Anmeldung oder Netz.
        await localDrafts.put(user, d.key, { data, topicId: d.topicId, moduleId: d.moduleId, title: data.title || '' });
        const res = await this.app.api.saveDraft(d.key, { topicId: d.topicId, moduleId: d.moduleId, data }, keepalive);
        // Nur { success: true } heißt gesichert – eine Fehlerantwort (401 …) hat kein success.
        if (!res || res.success !== true) throw Object.assign(new Error(res?.message || 'Sichern fehlgeschlagen'), { status: res?.statusCode });
        this._setDraftStatus(`💾 Entwurf gesichert ${new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} – noch nicht veröffentlicht`);
        d.warned = false;
      }
      d.sent = snap;
    } catch (err) {
      const loggedOut = err?.status === 401 || !this.app.authStore.getToken();
      this._setDraftStatus(loggedOut
        ? '⚠️ Anmeldung abgelaufen – nur in diesem Browser gesichert. Bitte neu anmelden; beim Öffnen wird der Entwurf angeboten.'
        : '⚠️ Nicht auf dem Server gesichert (nur in diesem Browser) – bitte speichern');
      if (!d.warned) {
        d.warned = true;
        this.app.showToast(loggedOut
          ? 'Deine Anmeldung ist abgelaufen. Deine Arbeit ist in diesem Browser gesichert – melde dich neu an und öffne das Modul wieder, dann wird sie angeboten.'
          : 'Der Entwurf ließ sich nicht auf dem Server sichern – er liegt in diesem Browser. Bitte bald speichern.', 'error');
      }
    } finally {
      d.busy = false;
    }
  }

  _stopDraft() {
    if (this._draft?.timer) clearInterval(this._draft.timer);
    this._draft = null;
  }

  /** Editor wird ohne Speichern verlassen (anderer Menüpunkt): letzten Stand sichern. */
  async leaveEditor() {
    if (!this._draft) return;
    const dirty = this._isDirty();
    await this._tickDraft();
    this._stopDraft();
    if (dirty) this.app.showToast('Nicht gespeicherte Änderungen sind als Entwurf gesichert – beim nächsten Öffnen kannst du weitermachen.', 'info');
  }

  /** Nach dem Speichern oder bewusstem Verwerfen: Entwurf löschen (auf dem Server und im Browser). */
  async _discardDraft() {
    const d = this._draft;
    this._stopDraft();
    if (d) await this._deleteDraftEverywhere(d.key);
  }

  /**
   * Entwurf verwerfen – im Browser und auf dem Server. Klappt das auf dem Server nicht (Netz, Anmeldung),
   * sagt eine Meldung es, statt den Entwurf still liegen zu lassen. Gibt true zurück, wenn er weg ist.
   */
  async _deleteDraftEverywhere(key) {
    await localDrafts.remove(this._userKey(), key).catch(() => {});
    let res = null;
    try { res = await this.app.api.deleteDraft(key); } catch (_) { res = null; }
    if (res && res.success === true) return true;
    this.app.showToast('Der Entwurf ließ sich auf dem Server nicht verwerfen (Netz oder Anmeldung?). Bitte das Modul später noch einmal öffnen und verwerfen.', 'error');
    return false;
  }

  /** Wem die lokalen Entwürfe gehören (getrennt je Konto auf geteilten Rechnern). */
  _userKey() {
    const u = this.app.state.currentUser;
    return String(u?.id || u?.email || '');
  }

  /**
   * Ein Modul an Ort und Stelle duplizieren. Die Kopie landet direkt hinter
   * dem Original – von dort ist sie am schnellsten anzupassen.
   */
  async _duplicateModule(mod, btn) {
    const { state, api } = this.app;
    if (btn) btn.disabled = true;
    try {
      const res = await api.transferModules(state.currentTopicId, state.currentTopicId, [mod.id], 'copy');
      if (res && res.success) {
        this.app.showToast(res.ownTopics?.length
          ? `"${mod.title}" dupliziert – als eigenes Lernthema direkt dahinter (ein Dokument je Lernthema).`
          : `"${mod.title}" dupliziert.`, 'success');
        if (res.ownTopics?.length) await this.app.loadTopics?.();
        await this.refresh();
      } else {
        this.app.showToast('Duplizieren fehlgeschlagen: ' + (res?.message || res?.error || 'Unbekannt'), 'error');
        if (btn) btn.disabled = false;
      }
    } catch (err) {
      this.app.showToast('Duplizieren fehlgeschlagen: ' + err.message, 'error');
      if (btn) btn.disabled = false;
    }
  }

  async _deleteModule(mod) {
    // Verwenden andere das Thema über den Shop, verschwindet das Modul auch bei ihnen.
    const topic = (this.app.state.topics || []).find((x) => x.id === this.app.state.currentTopicId);
    const users = topic && topic.useCount
      ? `\n\n${topic.useCount} Person${topic.useCount === 1 ? ' verwendet' : 'en verwenden'} dieses Thema über den Shop – ` +
        'das Modul verschwindet auch bei ihnen.'
      : '';
    // Liegt das Quiz in einem Dokument – auch eines anderen Lernthemas –, fehlt es dort danach.
    const here = { id: this.app.state.currentTopicId, title: topic?.title || '', modules: (this.app.state.currentTopicModules || []).map((m) => ({ ...m, quizIds: m.type === 'document' ? quizIdsOf(m) : [] })) };
    const uses = quizUsage([here, ...(this.app.state.topics || []).filter((x) => x.id !== here.id)]).get(mod.id) || [];
    const embedded = uses.length ? `\n\nDieses Quiz steht ${usageText(uses, here.id)} – dort fehlt es dann.` : '';
    if (!(await this.app.appConfirm(t('modules.delete.confirm', { title: mod.title }) + embedded + users))) return;
    const result = await this.app.api.deleteModule(this.app.state.currentTopicId, mod.id);
    if (result.success) {
      this.app.showToast(t('modules.deleted'), 'info');
      this.app.state.currentTopicModules = await this.app.api.getTopicModules(this.app.state.currentTopicId);
      this.refresh();
    }
  }

  _resetModuleForm() {
    this.app.state.editingModuleId = null;
    this._moduleIdInput.value = '';
    this._moduleTitleInput.value = '';
    this._moduleTypeSelect.value = '';
    this._descEditor.setHtml('');
    this._tagPicker.render([]);
    this._renderInheritedHint();
    this.app.state.contentEditor.clear();
    this._createViewTitle.textContent = t('module.create.title');
    this._foldDescription();
    this._contextTicket = null;
    const ctx = document.getElementById('moduleContextBar');
    if (ctx) { ctx.hidden = true; ctx.innerHTML = ''; }
    const tagsFold = document.getElementById('moduleTagsFold');
    if (tagsFold) tagsFold.open = false;
    document.getElementById('moduleSolutionsToggle')?.classList.add('hidden');
    document.getElementById('moduleFormatWrap')?.classList.add('hidden');
    document.getElementById('moduleFormatToast')?.classList.add('hidden');
    document.getElementById('btnModuleFormat')?.setAttribute('aria-expanded', 'false');
    const solCheck = document.getElementById('moduleShowSolutions');
    if (solCheck) solCheck.checked = false;
    syncSolutionSwitch();
    const kindEl = document.getElementById('formatDocKind');
    if (kindEl) kindEl.value = 'arbeitsblatt';
    const hmEl = document.getElementById('formatDocHandMaintained');
    if (hmEl) hmEl.checked = false;
    this._loadDocTemplates('');
  }

  async _onModuleFormSubmit(e) {
    e.preventDefault();
    const { state, api } = this.app;
    if (!state.currentTopicId) { this.app.showToast(t('module.missing.topic'), 'error'); return; }

    const title = this._moduleTitleInput.value.trim();
    const type  = this._moduleTypeSelect.value;
    const description = this._descEditor.getHtml().trim();

    if (!title || !type) { this.app.showToast(t('module.missing.fields'), 'error'); return; }

    // Visuelle Dokumentänderungen werden debounced. Vor dem Sammeln des
    // gespeicherten Inhalts synchron in das hidden DocSpec-Feld übernehmen.
    window.dispatchEvent(new CustomEvent('lm-document-save-sync'));
    const content = state.contentEditor.collectData();
    // Formelaufgabe: Formeln und Variablen vor dem Speichern prüfen – sonst
    // sähen Schüler nur eine Fehlermeldung.
    if (type === 'formula') {
      const problems = checkFormulaTask(content);
      if (problems.length) { this.app.showToast(`Formelaufgabe: ${problems.join(' · ')}`, 'error'); return; }
    }
    // Reihenfolge, Memory, Kreuzworträtsel mit zu wenig Inhalt: Schüler sähen
    // nur einen Hinweis. Speichern geht (Zwischenstand), aber mit Rückfrage.
    const puzzleIssues = {
      sorting: () => [sortingItems(content).length < 2 ? 'Es braucht mindestens zwei Elemente.' : ''],
      memory: () => [memoryPairs(content).length < 2 ? 'Es braucht mindestens zwei Paare.' : ''],
      crossword: () => {
        const short = (content.words || []).map((w) => String(w.answer || '').trim()).filter((a) => a && crosswordLetters(a).length < 2);
        const words = crosswordWords(content);
        const noClue = words.filter((w) => !w.clue).map((w) => w.text);
        return [
          !words.length ? 'Es gibt noch keine Lösungswörter.' : '',
          short.length ? `Zu kurz, fällt weg: ${short.join(', ')}.` : '',
          noClue.length ? `Ohne Hinweis: ${noClue.join(', ')}.` : '',
        ];
      },
    }[type];
    const puzzleProblems = puzzleIssues ? puzzleIssues().filter(Boolean) : [];
    if (puzzleProblems.length && !(await this.app.appConfirm(`${H5P_TYPES[type].name} unvollständig:\n\n${puzzleProblems.join('\n')}\n\nTrotzdem speichern?`))) return;
    // Drag and Drop ohne ziehbare Elemente sähe beim Schüler nur Bild und
    // Zonen – nichts zum Ziehen. Speichern geht (Zwischenstand), aber mit Rückfrage.
    if (type === 'dragAndDrop') {
      const drags = (content.draggables || []).filter((d) => String(d.text || '').trim());
      const zones = content.dropZones || [];
      const used = new Set([
        ...drags.map((d) => d.correctZone).filter(Boolean),
        ...zones.filter((z) => String(z.correctDraggable || '').trim()).map((z) => z.label),
      ]);
      const openZones = zones.filter((z) => !used.has(z.label)).map((z) => z.label);
      const open = openZones.length;
      const list = (names) => names.slice(0, 6).join(', ') + (names.length > 6 ? ` und ${names.length - 6} weitere` : '');
      // Begriffe, die öfter erwartet werden, als sie in der Ablage liegen (dndShortage aus content-editors.js)
      const short = typeof dndShortage === 'function' ? [...dndShortage(content)] : [];
      const issues = [
        !drags.length ? 'Es gibt noch keine ziehbaren Elemente – Schüler sehen nur Bild und Zonen.' : '',
        drags.length && open ? `${open} von ${zones.length} Zonen ${open === 1 ? 'hat' : 'haben'} kein richtiges Element: ${list(openZones)}.` : '',
        ...short.map(([text, n]) => `„${text}“ wird in ${n.zones} Zonen erwartet, liegt aber nur ${n.pieces}× in der Ablage – die Aufgabe ist so nicht lösbar (beim Element „mehrfach“ ankreuzen).`),
      ].filter(Boolean);
      if (issues.length && !(await this.app.appConfirm(`Drag and Drop unvollständig:\n\n${issues.join('\n')}\n\nTrotzdem speichern?`))) return;
    }
    const existing = state.editingModuleId ? state.currentTopicModules.find((m) => m.id === state.editingModuleId) : null;

    const moduleData = {
      id: state.editingModuleId || this._newModuleId || generateId(),
      title, type, description, content,
      tagIds: this._tagPicker.selectedIds,
      moduleSelected: existing ? existing.moduleSelected : true,
      createdAt: existing ? (existing.createdAt || new Date().toISOString()) : new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    // Server gerade weg (Neustart, Netz): Dann kommt eine Fehlerseite statt
    // JSON – ohne Meldung hielte die Lehrkraft das Modul für gespeichert.
    const result = await api.saveModule(state.currentTopicId, moduleData).catch(() => ({ offline: true }));
    if (result.offline) {
      this.app.showToast(t('module.save.offline'), 'error');
      return;
    }
    if (result.success) {
      // Ein Dokument je Lernthema: Hatte dieses schon eines, liegt das neue in einem eigenen dahinter.
      if (result.topicId && result.topicId !== state.currentTopicId) {
        this.app.showToast(`„${title}“ hat ein eigenes Lernthema direkt dahinter bekommen – ein Lernthema enthält ein Dokument.`, 'success');
        await this.app.loadTopics?.();
      } else this.app.showToast(state.editingModuleId ? t('module.updated') : t('module.saved'), 'success');
      state.currentTopicModules = await api.getTopicModules(state.currentTopicId);
      await this._discardDraft();
      this._newModuleId = null;
      const savedId = state.editingModuleId;
      window.dispatchEvent(new CustomEvent('lm-document-saved', {
        detail: { moduleId: savedId || moduleData.id, content },
      }));
      if (savedId) workspace.drop(`m|${savedId}`);
      this._resetModuleForm();
      await this._afterEditor(this.backView(), savedId);
    } else {
      this.app.showToast(t('module.save.error'), 'error');
    }
  }

  _openTransferDialog() {
    const { state } = this.app;
    const { currentTopicId, currentTopicModules, topics } = state;
    if (!currentTopicId) return;

    const modules = Array.isArray(currentTopicModules) ? currentTopicModules : [];
    if (modules.length === 0) {
      this.app.showToast('Dieses Thema hat keine Module.', 'error');
      return;
    }

    // Die Auswahl hing bisher am Häkchen "für Schüler freigeben". Das ist eine
    // andere Frage als "was will ich verschieben" – deshalb wird hier eigens
    // ausgewählt. Vorbelegt sind die freigegebenen Module, das trifft meist zu.
    this._transferModuleList.innerHTML = '';
    for (const mod of modules) {
      const typeDef = (typeof H5P_TYPES !== 'undefined' && H5P_TYPES[mod.type]) || {};
      const item = document.createElement('label');
      item.className = 'import-module-item';
      item.style.cursor = 'pointer';
      item.innerHTML = `
        <input type="checkbox" class="transfer-module-check" value="${escapeAttr(mod.id)}"
          ${mod.moduleSelected !== false ? 'checked' : ''} style="cursor:pointer" />
        <span style="flex:1; padding-left:10px;">
          <span class="import-module-title">${typeDef.icon || '📦'} ${escapeHtml(mod.title)}</span>
          <span class="import-module-type">${escapeHtml(typeDef.name || mod.type || '')}</span>
        </span>`;
      item.querySelector('input').addEventListener('change', () => this._syncTransferButtons());
      this._transferModuleList.appendChild(item);
    }

    const available = topics.filter((t) => t.id !== currentTopicId);
    this._transferTopicList.innerHTML = '';
    this._transferTargetId = null;

    if (available.length === 0) {
      this._transferTopicList.innerHTML = '<div class="empty-state"><p>Keine anderen Lernthemen vorhanden. Zum Duplizieren im selben Thema gibt es den Knopf ⧉ an jeder Modulkarte.</p></div>';
    } else {
      for (const topic of available) {
        const item = document.createElement('div');
        item.className = 'import-module-item'; item.style.cursor = 'pointer';
        item.innerHTML = `
          <input type="radio" name="transferTarget" value="${escapeAttr(topic.id)}" id="transfer_tgt_${escapeAttr(topic.id)}" style="cursor:pointer;" />
          <label for="transfer_tgt_${escapeAttr(topic.id)}" style="cursor:pointer; flex:1; padding-left:10px;">
            <span class="import-module-title">📚 ${escapeHtml(topic.title)}</span>
          </label>`;
        const select = () => {
          item.querySelector('input').checked = true;
          this._transferTargetId = topic.id;
          this._syncTransferButtons();
        };
        item.addEventListener('click', select);
        item.querySelector('input').addEventListener('change', (e) => { if (e.target.checked) select(); });
        this._transferTopicList.appendChild(item);
      }
    }

    this._syncTransferButtons();
    this._transferOverlay.classList.remove('hidden');
  }

  /** Verschieben/Kopieren erst, wenn Module *und* Ziel feststehen. */
  _syncTransferButtons() {
    this._transferSelectedIds = [...this._transferModuleList.querySelectorAll('.transfer-module-check')]
      .filter((cb) => cb.checked)
      .map((cb) => cb.value);
    const ready = this._transferSelectedIds.length > 0 && !!this._transferTargetId;
    this._transferBtnMove.disabled = !ready;
    this._transferBtnCopy.disabled = !ready;
    this._transferHint.textContent = this._transferSelectedIds.length === 0
      ? 'Bitte mindestens ein Modul auswählen.'
      : `${this._transferSelectedIds.length} Modul(e) ausgewählt${this._transferTargetId ? '' : ' – jetzt das Ziel-Thema wählen'}.`;
  }

  async _handleTransfer(mode) {
    if (!this._transferTargetId || this._transferSelectedIds.length === 0) return;
    const { state, api } = this.app;
    let result = null;
    try {
      result = await api.transferModules(state.currentTopicId, this._transferTargetId, this._transferSelectedIds, mode);
    } catch (err) {
      result = { success: false, message: err.message };
    }
    if (result && result.success) {
      this.app.showToast(`${result.count} Modul(e) erfolgreich ${mode === 'move' ? 'verschoben' : 'kopiert'}.`, 'success');
    } else {
      this.app.showToast('Ein Fehler ist aufgetreten: ' + (result?.message || result?.error || 'Unbekannt'), 'error');
    }
    this._transferOverlay.classList.add('hidden');
    state.topics = await api.getTopics();
    state.currentTopicModules = await api.getTopicModules(state.currentTopicId);
    this.refresh();
  }
}

// ⓘ im Modul-Editor (kompakt): Infozeilen zusammen ein- und ausblenden.
document.addEventListener('click', (e) => {
  const btn = e.target.closest?.('#btnEditorInfo');
  if (!btn) return;
  const view = document.getElementById('view-create-module');
  const open = !view.classList.contains('editor-info-open');
  view.classList.toggle('editor-info-open', open);
  btn.setAttribute('aria-expanded', String(open));
});
