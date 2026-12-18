import { escapeHtml } from '../utils.js';
import { collectAnswer, splitTrueFalse, GRADABLE_TYPES } from '../../lm-editor/src/modules/answer-eval.js';
import { CompanionRun, COMPANION_MAX } from './companion-run.js';
import { TaskTimer } from '../task-timer.js';
import { planRun, scoreRun } from '../../lm-editor/src/doc/doc-quiz.js';
import { appOfView, expandAppSteps } from '../html-app-steps.js';
import { classbookSession, backToClassbook } from './classbook-student.js';
import { icon } from '../../lm-editor/src/util/icons.js';
import { enqueue, onSent, flush, pending } from '../sync/outbox.js';

// Nachgesendete Ergebnisse und Zwischenstände (docs/offline-sync.md): Meldungen, auch wenn der Schüler schon woanders ist.
let toastApp = null;
onSent('result', () => toastApp?.showToast('Dein Ergebnis wurde nachträglich gesendet.', 'success'));
onSent('result:failed', (_e, res) => toastApp?.showToast(`Das Ergebnis wurde nicht angenommen: ${res?.message || 'unbekannter Fehler'}`, 'error'));
onSent('exam:failed', (_e, res) => toastApp?.showToast(res?.message || 'Die Klassenarbeit wurde an einem anderen Gerät fortgesetzt.', 'error'));

/**
 * Stand je Aufgabe für die Live-Ansicht: 'd' bearbeitet, 's' mit „Weiter“
 * übersprungen (nichts verändert), 'p' teilweise (Dokument, von dessen Quizzen
 * nur ein Teil bearbeitet ist), '' noch nicht dran. Aufgaben ohne Bewertung
 * (Dokument ohne Quiz, Video …) gelten mit dem Ansehen als bearbeitet.
 */
function stepStates(qs) {
  return qs.modules.map((mod, i) => {
    const a = qs.answers?.[i];
    if (!a) return '';
    // Dokument mit Quizzen: was mit ihnen passiert ist ('p' = nur ein Teil bearbeitet).
    if (!GRADABLE_TYPES.has(mod.type)) return qs.embeddedStates?.[i] || 'd';
    // In dieser Sitzung aufgebaut: bearbeitet = Eingabe anders als am Anfang.
    if (qs.initialAnswers && i in qs.initialAnswers) return answerKey(a) !== qs.initialAnswers[i] ? 'd' : 's';
    // Sonst (fortgesetzter Durchlauf) nach der Antwort selbst.
    const given = String(a.userAnswer ?? '').replace(/[—–\-,;:|\s]/g, '');
    return a.isCorrect || given ? 'd' : 's';
  });
}

/** „Überprüfen“-Knopf einer Aufgabe (#mcCheck, #wordsCheck … bzw. .sort-check, .cw-check …). */
function isCheckButton(btn) {
  return /Check$/.test(btn.id || '') || /(^|\s)[a-z]+-check(\s|$)/.test(btn.className || '');
}

/** Vergleichbare Form einer Antwort (nur was der Schüler eingibt). */
function answerKey(a) {
  return JSON.stringify(a?.userAnswer ?? '');
}

// ==================== QUIZ VIEW ====================

/**
 * Schlüssel eines Schritts für den Zwischenstand der Klassenarbeit: das Modul,
 * bei zerlegtem Wahr/Falsch dazu die Frage (sie kann gemischt sein).
 */
function stepKey(m) {
  let content = m.type === 'trueFalse' ? m.content : null;
  if (typeof content === 'string') { try { content = JSON.parse(content); } catch (_) { content = null; } }
  const q = content?.questions?.length === 1 ? content.questions[0].question : null;
  return q == null ? String(m.id) : `${m.id}|${q}`;
}

/**
 * Schritte in die Reihenfolge des Zwischenstands bringen. Passt er nicht mehr
 * (Lehrkraft hat Aufgaben geändert), null – dann geht es von vorn los.
 */
function stepsInSavedOrder(steps, savedKeys) {
  if (!Array.isArray(savedKeys) || savedKeys.length !== steps.length) return null;
  const pool = new Map();
  for (const s of steps) {
    const k = stepKey(s);
    if (!pool.has(k)) pool.set(k, []);
    pool.get(k).push(s);
  }
  const out = [];
  for (const k of savedKeys) {
    const s = pool.get(k)?.shift();
    if (!s) return null;
    out.push(s);
  }
  return out;
}

// HTML-Apps sind eigene Anwendungen – sie bleiben in der normalen Ansicht.
const HTML_APP_STEP = new Set(['htmlApp', 'htmlAppUnit', 'htmlAppTask', 'htmlAppInfo']);

export class QuizView {
  constructor(app) {
    this.app = app;

    this._quizTopicSelect       = document.getElementById('quizTopicSelect');
    this._quizPlayerArea        = document.getElementById('quizPlayerArea');
    this._quizResultArea        = document.getElementById('quizResultArea');
    this._quizSubtitle          = document.getElementById('quizSubtitle');
    this._quizProgressFill      = document.getElementById('quizProgressFill');
    this._quizInfo              = document.getElementById('quizInfo');
    this._quizModuleContainer   = document.getElementById('quizModuleContainer');
    this._btnQuizNext           = document.getElementById('btnQuizNext');
    this._btnQuizPrev           = document.getElementById('btnQuizPrev');
    this._btnQuizCancel         = document.getElementById('btnQuizCancel');

    this._bindEvents();
  }

  _bindEvents() {
    // Weiter/Prüfen aus dem Stift-Editor: Bleibt die Aufgabe stehen (Lernbegleitung zeigt ihre Rückmeldung,
    // Lernen mit Lösungen), geht der Stift-Editor gleich wieder auf.
    window.addEventListener('lm-ink-step', () => {
      const qs = this.app.state.quizState;
      if (!qs?.inkOnly || Date.now() - (this._inkRenderAt || 0) < 400) return;
      if (document.querySelector('.ink-overlay') || !this._quizResultArea.classList.contains('hidden')) return;
      const view = qs.views?.[qs.currentIndex];
      const mod = qs.modules?.[qs.currentIndex];
      if (view && mod && view.isConnected) this._openInkForStep(mod, view, qs.currentIndex);
    });
    if (this._btnQuizNext) {
      this._btnQuizNext.addEventListener('click', () => {
        const { state } = this.app;
        if (!state.quizState) return;
        const qs = state.quizState;
        const mod = qs.modules[qs.currentIndex];

        // HTML-App: Erst die offene Eingabe abholen (Zelle noch im Bearbeiten), dann derselbe Klick.
        const app = mod.type === 'htmlAppTask' && !this._appFlushed ? appOfView(qs.views?.[qs.currentIndex]) : null;
        if (app) {
          app.flush().then(() => {
            this._appFlushed = true;
            this._btnQuizNext.click();
            this._appFlushed = false;
          });
          return;
        }

        // Lernbegleitung: Prüfen, Kommentar, ggf. Denkpause – die Eule entscheidet.
        if (this._companion) {
          this._companion.onPrimary();
          return;
        }

        // Im Lernmodus erst die Lösung zeigen; weiter geht es beim zweiten Klick.
        if (this._isLearnRun() && !qs.revealed) {
          qs.answers[qs.currentIndex] = this._currentAnswer(mod);
          this._revealSolution(qs.answers[qs.currentIndex]);
          for (const { answer, slot } of this._collectEmbedded()) this._revealSolution(answer, slot);
          qs.revealed = true;
          (qs.revealedAt || (qs.revealedAt = {}))[qs.currentIndex] = true;
          this._btnQuizNext.textContent =
            qs.currentIndex < qs.modules.length - 1 ? t('quiz.next') : t('quiz.finish');
          return;
        }

        this._taskTimer?.answered(qs.currentIndex);
        qs.answers[qs.currentIndex] = this._currentAnswer(mod);
        this._collectEmbedded();
        this._saveExamProgress(qs.currentIndex + 1);
        this._goNext();
      });
    }

    if (this._btnQuizPrev) {
      this._btnQuizPrev.addEventListener('click', () => {
        const { state } = this.app;
        if (!state.quizState || state.quizState.currentIndex <= 0) return;
        const mod = state.quizState.modules[state.quizState.currentIndex];
        state.quizState.answers[state.quizState.currentIndex] = this._currentAnswer(mod);
        this._collectEmbedded();
        state.quizState.currentIndex--;
        this._reportRun({ done: state.quizState.currentIndex, states: stepStates(state.quizState) });
        this._renderModule();
      });
    }

    // LM.goto einer HTML-App (z. B. Übersicht mit Abschnitten): zu einem Schritt derselben App springen –
    // wie Zurückblättern, daher nicht in Klassenarbeit und Lernbegleitung.
    this._quizModuleContainer?.addEventListener('lm-app-goto', (e) => {
      const qs = this.app.state.quizState;
      if (!qs || this._isExamRun() || this._companion) return;
      const { rootId, step } = e.detail || {};
      const target = qs.modules.findIndex((m) => m?.content?.rootId === rootId && m?.content?.step?.id === step);
      if (target < 0) return;
      e.preventDefault();
      if (target === qs.currentIndex) return;
      const mod = qs.modules[qs.currentIndex];
      qs.answers[qs.currentIndex] = this._currentAnswer(mod);
      this._collectEmbedded();
      qs.currentIndex = target;
      this._reportRun({ done: qs.currentIndex, states: stepStates(qs) });
      this._renderModule();
    });

    if (this._btnQuizCancel) {
      this._btnQuizCancel.addEventListener('click', async () => {
        if (!(await this.app.appConfirm(t('quiz.cancel.confirm')))) return;
        this._endCompanion();
        this._taskTimer?.dispose();
        this._taskTimer = null;
        this.app.state.quizState = null;
        this._quizPlayerArea.classList.add('hidden');
        this._quizModuleContainer.innerHTML = '';
        // Aus dem Klassennotizbuch: dorthin zurück statt auf die leere Themenauswahl.
        if (this.app.state.currentUser?.role === 'student' && classbookSession()) { backToClassbook(); return; }
        this._quizTopicSelect.classList.remove('hidden');
        this._quizSubtitle.textContent = t('quiz.subtitle');
      });
    }
  }

  /**
   * Themenauswahl beim Aufruf von 'student-quiz'. Für Schüler ist sie leer:
   * Der Themen-Link bestimmt, was bearbeitet wird. Lehrkräfte können ihre
   * eigenen Themen hier weiterhin zur Probe durchspielen.
   */
  async refreshQuizSelect() {
    if (this.app.state.quizState) return;

    const { state } = this.app;
    this._quizTopicSelect.innerHTML = '';
    this._quizTopicSelect.classList.remove('hidden');
    this._quizPlayerArea.classList.add('hidden');
    this._quizResultArea.classList.add('hidden');

    if (state.currentUser && state.currentUser.role === 'student') {
      this._quizTopicSelect.innerHTML = `
        <div class="empty-state">
          <span class="empty-icon">${icon('link')}</span>
          <p>Dieser Durchlauf ist beendet. Öffne den Link erneut, um noch einmal zu starten.</p>
        </div>`;
      return;
    }

    await this.app.loadTopics();
    const myTopics = state.topics;

    if (myTopics.length === 0) {
      this._quizTopicSelect.innerHTML = `
        <div class="empty-state">
          <span class="empty-icon">${icon('quiz')}</span>
          <p>Noch keine Lernthemen angelegt.</p>
        </div>`;
      return;
    }

    for (const topic of myTopics) {
      const moduleCount = (topic.modules || []).filter((m) => m.moduleSelected !== false).length;
      if (moduleCount === 0) continue;
      const card = document.createElement('div');
      card.className = 'quiz-topic-card';
      card.innerHTML = `
        <div class="quiz-topic-card-info">
          <h3>${escapeHtml(topic.title)}</h3>
          <p>${moduleCount} Module</p>
        </div>
        <button class="btn btn-primary">${icon('quiz')} Quiz starten</button>`;
      card.querySelector('.btn').addEventListener('click', () => this._startQuiz(topic));
      this._quizTopicSelect.appendChild(card);
    }
  }

  /**
   * Start über den Quick-Link: Subscribe-Key und Themenauswahl werden
   * übersprungen, der Token hat den Zugang bereits nachgewiesen.
   */
  async startQuickQuiz(topic) {
    return this._startQuiz(topic);
  }

  /**
   * Start über einen Themen-Link: Die Module aller im Link gewählten Themen
   * werden zu einem Durchlauf zusammengezogen – in der Reihenfolge, in der
   * die Lehrkraft sie angeordnet hat.
   */
  async startLinkRun(data, { onlyModule = null } = {}) {
    const modules = [];
    // Schüler arbeiten nur im Stift-Editor (docs/arbeitsflaeche.md) – auf allen Geräten.
    const inkOnly = this.app.state.currentUser?.role === 'student';
    const startInk = data.startView === 'ink' || inkOnly;
    try { (await import('../ink/ink-open.js')).setStudentLiveInk(inkOnly); } catch (_) { /* ohne */ }
    for (const topic of data.topics || []) {
      for (const mod of topic.modules || []) {
        // _inkEdit: „✍️ Bearbeiten“ über Dokumenten (Freischaltung der Lehrkraft des Themas).
        // Startansicht ✍️ am Link: Stift-Editor auch ohne Freischaltung am Thema.
        modules.push({ ...mod, _topicId: topic.id, _topicTitle: topic.title, _inkEdit: !!topic.inkEdit || startInk });
      }
    }
    if (modules.length === 0) {
      this.app.showToast('Dieser Link enthält derzeit keine Aufgaben.', 'error');
      return;
    }
    // Abschnitt einer HTML-App: nur seine Schritte; die App selbst: alle.
    const onlyApp = onlyModule && modules.find((m) => m.type === 'htmlApp' && (m.id === onlyModule || (m.subModules || []).some((k) => k.id === onlyModule)));
    if (onlyModule && !onlyApp && !String(onlyModule).split(',').some((id) => modules.some((m) => m.id === id))) {
      this.app.showToast('Dieses Quiz ist gerade nicht freigegeben – es geht mit dem ganzen Lernthema weiter.', 'info');
    }
    const plan = onlyApp
      ? { steps: [onlyApp], embedded: new Map() }
      : planRun(modules, { companion: data.mode === 'companion', onlyModule });

    // In der Klassenarbeit bleibt Wahr/Falsch eine Seite mit allen Fragen (h5p-renderer.js, examRun).
    const expanded = expandAppSteps(plan.steps, onlyApp ? onlyModule : null);
    let steps = data.mode === 'exam' ? expanded : splitTrueFalse(expanded);
    // Wiedereinstieg in eine Klassenarbeit: bis hierher beantwortet, in derselben Reihenfolge.
    const resume = data.mode === 'exam' && data.examResume ? data.examResume : null;
    const resumed = resume ? stepsInSavedOrder(steps, resume.steps) : null;
    if (resume && !resumed) this.app.showToast('Die Aufgaben haben sich geändert – die Klassenarbeit beginnt von vorn.', 'info');
    if (resumed) steps = resumed;
    // Neuer Start einer Klassenarbeit (kein Wiedereinstieg): Labore beginnen bei der Vorgabe. Sonst stünde
    // der auf dem Gerät gemerkte Stand (labs.js, lm_lab:<Dokument>:<Baustein>) wieder da – beim Testschüler
    // nach jedem Ausprobieren, auf geteilten Geräten sogar der Code des vorigen Schülers.
    if (data.mode === 'exam' && !resumed) {
      const docs = new Set(steps.filter((m) => m?.type === 'document').map((m) => `lm_lab:${m.id}:`));
      try {
        for (const k of Object.keys(localStorage)) if ([...docs].some((p) => k.startsWith(p))) localStorage.removeItem(k);
      } catch (_) { /* Speicher gesperrt – dann gibt es auch nichts Gemerktes */ }
    }

    this.app.state.quizState = {
      // Klassenarbeit: eigene Reihenfolge der Antworten je Schüler (vom Server, fest an ihm).
      shuffleKey: data.shuffleKey || null,
      // Das Ergebnis hängt am ersten Thema des Links; welche Aufgaben
      // tatsächlich drankamen, steht ohnehin in den Details.
      topicId: (data.topics[0] || {}).id || null,
      // Themenname und Linkname getrennt halten – sonst stünde in der
      // Ergebnisliste zweimal dasselbe.
      topicTitle: (data.topics || []).map((t) => t.title).join(', '),
      modules: steps,
      embedded: plan.embedded,
      embeddedAnswers: resumed ? { ...(resume.embeddedAnswers || {}) } : {},
      currentIndex: resumed ? Math.min(Math.max(0, Number(resume.index) || 0), steps.length - 1) : 0,
      answers: resumed ? [...resume.answers] : [],
      startTime: Date.now(),
      mode: data.mode,
      linkToken: this.app.state.linkSession?.token || null,
      linkName: data.linkName,
      revealed: false,
      // Startansicht ✍️: das erste Dokument öffnet sich einmal von selbst im Stift-Editor.
      autoInk: startInk,
      // Schüler: jede Aufgabe (außer HTML-Apps) im Stift-Editor, bei jedem Schritt.
      inkOnly,
    };

    this._endCompanion();
    if (data.mode === 'companion') this._companion = new CompanionRun(this, data.companion);
    this._enterPlayer(data.linkName);
    if (resumed) this.app.showToast(`Es geht bei Aufgabe ${this.app.state.quizState.currentIndex + 1} weiter – deine bisherigen Antworten sind gespeichert.`, 'success');
    this._reportRun({ steps: steps.map((m) => m.title || ''), done: this.app.state.quizState.currentIndex });
  }

  /**
   * Fortschritt für die Live-Ansicht der Lehrkraft (nur Klassenlinks mit
   * Schülerausweis): beim Start die Aufgaben, danach wie viele erledigt sind.
   */
  _reportRun(body) {
    const qs = this.app.state.quizState;
    const ticket = this.app.state.linkSession?.studentTicket;
    if (!qs?.linkToken || !ticket) return;
    fetch('/api/public/run/progress', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ linkToken: qs.linkToken, studentTicket: ticket, mode: qs.mode, ...body }),
    }).catch(() => undefined);
  }

  /**
   * Klassenarbeit über einen Klassenlink: Zwischenstand nach jeder Aufgabe
   * an den Server – gibt die Lehrkraft einen Wiedereinstieg frei, geht es
   * dort weiter. Ein Fehlschlag hält den Durchlauf nicht auf.
   */
  _saveExamProgress(index) {
    const qs = this.app.state.quizState;
    const ticket = this.app.state.linkSession?.studentTicket;
    if (!qs || qs.mode !== 'exam' || !qs.linkToken || !ticket) return;
    // Zeitstempel des Geräts: Kommt der Stand ohne WLAN erst später an, sieht die Lehrkraft, wann er entstand.
    const progress = { steps: qs.modules.map(stepKey), index, answers: qs.answers, embeddedAnswers: qs.embeddedAnswers || {}, writtenAt: new Date().toISOString() };
    // Über die Warteschlange: nur der neueste Zwischenstand zählt, ohne Netz wird er nachgesendet.
    toastApp = this.app;
    void enqueue({ key: `exam|${qs.linkToken}|${ticket}`, kind: 'exam', url: '/api/public/exam/progress', label: 'Zwischenstand', body: { linkToken: qs.linkToken, studentTicket: ticket, progress } });
  }

  async _startQuiz(topic) {
    // Always fetch the latest data from the server so teacher changes are immediately visible
    await this.app.loadTopics();
    const freshTopic = this.app.state.topics.find((t) => t.id === topic.id);
    if (!freshTopic) {
      this.app.showToast('Dieses Thema ist nicht mehr verfügbar.', 'error');
      this.refreshQuizSelect();
      return;
    }

    // Beim Quick-Link bringt der Schülerzugang die Module samt Inhalt mit.
    // Die Themenliste der Lehrkraft trägt dagegen nur Zusammenfassungen –
    // zum Durchspielen werden die Inhalte nachgeladen.
    let source = freshTopic.modules || [];
    if (this.app.state.currentUser?.role !== 'student') {
      const full = await this.app.api.getTopicModules(freshTopic.id).catch(() => null);
      source = (Array.isArray(full) ? full : [])
        .filter((m) => !m.parentId)
        .sort((a, b) => (a.orderIndex || 0) - (b.orderIndex || 0));
    }
    // Über den Quick-Link: „✍️ Bearbeiten“, wenn die Lehrkraft des Themas den Stift-Editor hat.
    const inkEdit = !!(this.app.state.quickSession?.token && freshTopic.inkEdit);
    const modules = source.filter((m) => m.moduleSelected !== false).map((m) => (inkEdit ? { ...m, _inkEdit: true } : m));
    if (modules.length === 0) { this.app.showToast(t('quiz.no.modules'), 'error'); return; }
    const plan = planRun(modules);

    this.app.state.quizState = {
      topicId: freshTopic.id,
      topicTitle: freshTopic.title,
      modules: splitTrueFalse(expandAppSteps(plan.steps)),
      embedded: plan.embedded,
      embeddedAnswers: {},
      currentIndex: 0,
      answers: [],
      startTime: Date.now(),
      // Ohne Themen-Link gilt der normale Quiz-Modus mit Rückmeldung.
      mode: 'quiz',
      linkToken: null,
      // Beim Start über den Quick-Link entscheidet dieser Token, wem das
      // Ergebnis gutgeschrieben wird; die Lehrervorschau hat keinen.
      quickToken: this.app.state.quickSession?.token || null,
      linkName: null,
      revealed: false,
    };

    this._endCompanion();
    this._enterPlayer(topic.title);
  }

  /** Gemeinsames Umschalten in den Player, egal woher der Start kam. */
  /** Aufgabe ohne Rückfrage verlassen (🏠 der Arbeitsfläche): Zeitmessung, Lernbegleitung und Anzeige aufräumen. */
  leaveRun() {
    this._endCompanion?.();
    this._taskTimer?.dispose();
    this._taskTimer = null;
    this._finishing = false;
    this.app.state.quizState = null;
    document.body.classList.remove('exam-run');
    this._quizPlayerArea?.classList.add('hidden');
    this._quizResultArea?.classList.add('hidden');
    if (this._quizModuleContainer) this._quizModuleContainer.innerHTML = '';
  }

  _enterPlayer(title) {
    this._finishing = false;
    // Zeit bis zur ersten Antwort je Aufgabe – Grundlage der Quiz-Arena-Zeiten.
    this._taskTimer?.dispose();
    this._taskTimer = new TaskTimer();
    // Schüler: kompakte Ansicht, damit die Aufgabe in die Bildschirmhöhe passt.
    document.body.classList.toggle('student-run', this.app.state.currentUser?.role === 'student');
    document.body.classList.toggle('companion-run', !!this._companion);
    // Klassenarbeit: Browser-Druck (auch „Als PDF speichern“) zeigt nur einen Hinweis (styles.css, .exam-run).
    document.body.classList.toggle('exam-run', this._isExamRun());
    this.app.navigateToView('student-quiz');
    this._quizTopicSelect.classList.add('hidden');
    this._quizPlayerArea.classList.remove('hidden');
    this._quizResultArea.classList.add('hidden');
    this._quizSubtitle.textContent = `${t('quiz.title')}: ${title}`;
    if (this._companion) this._companion.mount(document.getElementById('quizActions'));
    this._renderModule();
  }

  /** Nächste Aufgabe oder Abschluss. */
  _goNext() {
    const qs = this.app.state.quizState;
    if (!qs) return;
    qs.currentIndex++;
    if (qs.currentIndex < qs.modules.length) this._reportRun({ done: qs.currentIndex, states: stepStates(qs) });
    if (qs.currentIndex >= qs.modules.length) this._finishQuiz();
    else this._renderModule();
  }

  /** Aufgabe frisch aufbauen (Lernbegleitung: neuer Versuch bei Kopfrechnen & Co.). */
  _rebuildCurrentView() {
    const qs = this.app.state.quizState;
    if (!qs?.views) return;
    qs.views[qs.currentIndex]?.remove();
    qs.views[qs.currentIndex] = null;
    this._renderModule();
  }

  _endCompanion() {
    document.body.classList.remove('html-app-large');
    if (this._companion) this._companion.unmount();
    this._companion = null;
    document.body.classList.remove('companion-run');
  }

  /** Klassenarbeit: keine Sofort-Rückmeldung, kein Zurückblättern. */
  _isExamRun() {
    return this.app.state.quizState?.mode === 'exam';
  }

  /** Lernen mit Lösungen: nach jeder Aufgabe erscheint die Musterlösung. */
  _isLearnRun() {
    return this.app.state.quizState?.mode === 'learn';
  }

  _renderModule() {
    const { state } = this.app;
    if (!state.quizState) return;

    const qs = state.quizState;
    const { modules, currentIndex } = qs;
    const mod = modules[currentIndex];
    const typeDef = H5P_TYPES[mod.type] || {};
    // „Groß“ gilt nur, solange eine HTML-App zu sehen ist; ihr nächster Schritt setzt es wieder.
    document.body.classList.remove('html-app-large');
    this._taskTimer?.show(currentIndex);
    const progress = (currentIndex / modules.length) * 100;
    // Im Lernmodus bleibt eine schon gezeigte Lösung beim Zurückblättern stehen.
    qs.revealed = !!(qs.revealedAt && qs.revealedAt[currentIndex]);

    this._quizProgressFill.style.width = `${progress}%`;
    this._quizInfo.innerHTML = `
      <strong>${t('quiz.module.of', { current: currentIndex + 1, total: modules.length })}</strong>
      <span class="quiz-info-title">${escapeHtml(mod.title)}</span>
      <span class="quiz-type-badge">${typeDef.icon || ''} ${typeDef.name || mod.type}</span>
      ${mod._topicTitle ? `<span class="quiz-topic-badge">${escapeHtml(mod._topicTitle)}</span>` : ''}`;

    // Jede Aufgabe behält ihre Ansicht bis zum Abschluss. Beim Blättern wird
    // sie nur aus- und wieder eingehängt, nicht neu aufgebaut – so bleiben
    // Kreuze, Eingaben, gezogene Wörter und Markierungen genau so stehen,
    // wie der Schüler sie verlassen hat, gleich welcher Aufgabentyp.
    const container = this._quizModuleContainer;
    for (const el of [...container.children]) {
      el.querySelectorAll('video, audio').forEach((media) => { try { media.pause(); } catch (_) {} });
      // Vorlesen (Diktat ohne Aufnahme) ebenfalls beenden.
      if (window.speechSynthesis) window.speechSynthesis.cancel();
      el.remove();
    }
    if (!qs.views) qs.views = [];
    let view = qs.views[currentIndex];
    if (view) {
      container.appendChild(view);
      appOfView(view)?.syncLarge();
      // Bereits aufgebaute Aufgabe: Eine Sperre von Weiter/Prüfen (z. B. noch
      // offene Wahr/Falsch-Fragen) steht am Element, nicht mehr am Knopf.
      const locked = !!view.querySelector('[data-next-locked="true"]');
      this._btnQuizNext.disabled = locked;
      this._btnQuizNext.title = locked ? 'Erst alle Fragen beantworten' : '';
    } else {
      view = document.createElement('div');
      view.className = 'quiz-module-view';
      // Erst einhängen, dann aufbauen: Manche Aufgaben messen beim Aufbau ihre Größe.
      container.appendChild(view);
      this.app.renderer.renderPreview(mod, typeDef, view, {
        quizMode: true,
        // Die Lernbegleitung gibt die Rückmeldung selbst – die eingebauten
        // Prüfknöpfe der Aufgaben würden sie umgehen.
        examMode: this._isExamRun() || !!this._companion,
        examRun: this._isExamRun(),
        shuffleKey: qs.shuffleKey || null,
        // Quizze im Dokument (planRun); in der Lernbegleitung kommen sie als eigene Aufgabe.
        embedModule: (id) => qs.embedded?.get(id) || null,
        moduleId: mod.id,
        appRun: qs.mode,
        embedMissingText: this._companion ? 'Dieses Quiz kommt gleich als eigene Aufgabe.' : undefined,
        inkEdit: mod._inkEdit ? 'student' : null,
        // Für Aufgaben, die etwas hochladen (Audio Recorder)
        upload: {
          linkToken: qs.linkToken || null,
          quickToken: qs.quickToken || null,
          password: this.app.state.linkSession?.password || '',
          studentTicket: this.app.state.linkSession?.studentTicket || null,
          studentName: this.app.state.currentUser?.name || '',
        },
      });
      qs.views[currentIndex] = view;
      this._watchFirstCheck(view, mod);
      // Anfangszustand der Eingabe merken: Verlässt der Schüler die Aufgabe
      // unverändert, gilt sie in der Live-Ansicht als übersprungen – auch wo
      // schon der Anfang Teilpunkte bringt (Reihenfolge, Zuordnen).
      if (GRADABLE_TYPES.has(mod.type)) {
        const index = currentIndex;
        requestAnimationFrame(() => {
          if (qs.views?.[index] !== view) return;
          try { (qs.initialAnswers ||= {})[index] = answerKey(collectAnswer(mod, view)); } catch (_) { /* ohne Vergleich */ }
        });
      } else if (qs.embedded?.size) {
        // Quizze im Dokument ebenso – daran entscheidet sich, ob das Dokument bearbeitet ist.
        requestAnimationFrame(() => {
          view.querySelectorAll('form.ds-quiz-slot').forEach((slot) => {
            const m = qs.embedded.get(slot.dataset.module);
            if (!m || !GRADABLE_TYPES.has(m.type) || slot._initialKey !== undefined) return;
            try { slot._initialKey = answerKey(collectAnswer(m, slot)); } catch (_) { /* ohne Vergleich */ }
          });
        });
      }
    }

    // Knöpfe eines Dokuments (✍️ Mit Stift bearbeiten, ⬇ Als PDF) in die feste
    // Titelleiste – dort scrollen sie nicht mit dem Blatt weg. Die Ansicht
    // merkt sich ihre Leiste, damit sie beim Zurückblättern wieder hinkommt.
    const actions = view._dsActions || (view._dsActions = view.querySelector('.ds-actions'));
    if (actions) {
      const slot = document.createElement('span');
      slot.className = 'quiz-info-actions';
      slot.appendChild(actions);
      this._quizInfo.appendChild(slot);
      // Startansicht ✍️ am Link: einmal von selbst öffnen – „Schließen“ führt zur normalen Ansicht,
      // „✍️ Mit Stift bearbeiten“ wieder zurück.
      const inkBtn = (qs.autoInk || qs.inkOnly) && mod.type === 'document' ? actions.querySelector('.ds-ink-btn') : null;
      if (inkBtn) {
        qs.autoInk = false;
        setTimeout(() => { if (qs.views?.[qs.currentIndex] === view && view.isConnected) inkBtn.click(); }, 50);
      }
    }
    this._btnQuizNext.textContent = this._isLearnRun() && !qs.revealed
      ? 'Lösung anzeigen'
      : currentIndex < modules.length - 1 ? t('quiz.next') : t('quiz.finish');

    if (this._btnQuizPrev) {
      const prevOk = !this._isExamRun() && !this._companion && currentIndex > 0;
      this._btnQuizPrev.style.display = prevOk ? 'inline-block' : 'none';
      this._btnQuizPrev.textContent = t('quiz.prev');
    }
    if (this._companion) this._companion.onTaskShown();
    // Schüler: Quizze ohne Dokument ebenso im Stift-Editor – mit dem lebenden Blatt dieses Durchlaufs.
    this._inkRenderAt = Date.now();
    this._openInkForStep(mod, view, currentIndex);
  }

  /** Schüler (nur Stift-Editor): die Aufgabe `index` dort öffnen – Dokument über ✍️, sonst ihr lebendes Blatt. */
  _openInkForStep(mod, view, currentIndex) {
    const qs = this.app.state.quizState;
    if (!qs?.inkOnly || HTML_APP_STEP.has(mod.type)) return;
    if (mod.type === 'document') {
      // Beim ersten Aufbau übernimmt das der Knopf ✍️ oben; hier nur nach „Prüfen“ (Lernbegleitung).
      if (Date.now() - (this._inkRenderAt || 0) < 300) return;
      const btn = view._dsActions?.querySelector('.ds-ink-btn');
      if (btn) setTimeout(() => btn.click(), 50);
      return;
    }
    {
      const index = currentIndex;
      setTimeout(async () => {
        if (qs.views?.[index] !== view || qs.currentIndex !== index || !view.isConnected) return;
        const { openDocumentInk } = await import('../ink/ink-open.js');
        await openDocumentInk({
          mode: 'student', mod, sourceEl: view, live: true,
          up: {
            linkToken: qs.linkToken || null, quickToken: qs.quickToken || null,
            password: this.app.state.linkSession?.password || '', studentTicket: this.app.state.linkSession?.studentTicket || null,
          },
          examMode: this._isExamRun() || !!this._companion, examRun: this._isExamRun(), shuffleKey: qs.shuffleKey || null,
        }).catch((err) => this.app.showToast(`Stift-Editor: ${err.message}`, 'error'));
      }, 50);
    }
  }


  /**
   * Zeigt die Musterlösung zur aktuellen Aufgabe. Die richtige Antwort
   * stammt aus derselben Auswertung, die auch das Ergebnis erzeugt – so
   * kann die angezeigte Lösung gar nicht von der Bewertung abweichen.
   */
  _revealSolution(answer, target = null) {
    const panel = document.createElement('div');
    panel.className = 'quiz-solution-panel';
    appOfView(this.app.state.quizState?.views?.[this.app.state.quizState.currentIndex])?.reveal();
    panel.innerHTML = `
      <div class="quiz-solution-head">${answer.isCorrect ? `${icon('check', 'lm-ico-ok')} Richtig` : `${icon('learn')} Musterlösung`}</div>
      ${answer.userAnswer ? `<p><strong>Deine Antwort:</strong> ${escapeHtml(String(answer.userAnswer))}</p>` : ''}
      ${answer.correctAnswer ? `<p><strong>Richtig wäre:</strong> ${escapeHtml(String(answer.correctAnswer))}</p>` : ''}
      ${answer.score ? `<p><strong>Auswertung:</strong> ${escapeHtml(String(answer.score))}</p>` : ''}`;
    const qs = this.app.state.quizState;
    // In die Ansicht der Aufgabe, damit die Lösung beim Zurückblättern mitkommt.
    (target || (qs && qs.views && qs.views[qs.currentIndex]) || this._quizModuleContainer).appendChild(panel);
    panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  /**
   * Antworten der Quizze im Dokument des aktuellen Schritts – je Schritt
   * gemerkt, beim Zurückblättern überschrieben. Liefert `{ answer, slot }`.
   */
  /**
   * Der erste Versuch zählt: Beim ersten Klick auf „Überprüfen“ einer Aufgabe
   * (auch eines Quiz im Dokument) wird ihr Stand festgehalten – vor der
   * Rückmeldung, die oft die Lösung zeigt (Mark the Words: fehlende Wörter
   * gelb). Nachbessern bleibt möglich, zählt aber nicht.
   */
  _watchFirstCheck(view, mod) {
    const qs = this.app.state.quizState;
    const watch = (target) => target.addEventListener('click', (e) => {
      const btn = e.target.closest?.('button');
      if (!btn || !target.contains(btn) || !isCheckButton(btn)) return;
      const slot = btn.closest('form.ds-quiz-slot');
      const root = slot && target.contains(slot) ? slot : view;
      const m = root === view ? mod : qs?.embedded?.get(slot.dataset.module);
      if (!m || root._firstCheck || !GRADABLE_TYPES.has(m.type)) return;
      try { root._firstCheck = { ...collectAnswer(m, root), firstTry: true }; } catch (_) { /* dann zählt der Stand beim Verlassen */ }
    }, true); // vor der Prüfung der Aufgabe selbst
    watch(view);
    // Das Blatt eines Dokuments wandert in den Stift-Editor (Schüler) – dort zählt der erste Versuch ebenso.
    const sheet = view.querySelector('.docspec')?.parentElement;
    if (sheet && sheet !== view) watch(sheet);
  }

  /** Antwort der aktuellen Aufgabe: beim ersten „Überprüfen“ festgehalten, sonst der Stand jetzt. */
  _currentAnswer(mod) {
    const qs = this.app.state.quizState;
    return qs?.views?.[qs.currentIndex]?._firstCheck || collectAnswer(mod, this._quizModuleContainer);
  }

  _collectEmbedded() {
    const qs = this.app.state.quizState;
    const view = qs?.views?.[qs.currentIndex];
    if (!view || (!qs.embedded?.size && !view.querySelector('.ds-lab.lab-sql, .ds-lab.lab-code, .ds-lab.lab-esp32, .ds-lab.lab-antwort, .ds-lab.lab-zeichnung, .ds-lab.lab-struktogramm, .ds-lab.lab-logik'))) return [];
    const found = [];
    view.querySelectorAll('form.ds-quiz-slot').forEach((slot) => {
      const mod = qs.embedded?.get(slot.dataset.module);
      if (mod) found.push({ answer: slot._firstCheck || collectAnswer(mod, slot), slot });
    });
    // SQL-Labore mit Musterlösung, Code- und ESP32-Labore, Logik mit Zeitdiagramm zählen wie Quizze der Aufgabe (answer() im Labor); Antwortfelder
    // und Zeichnungen (answer-ui.js, drawing-ui.js) gehen offen mit – die Punkte vergibt die Lehrkraft.
    view.querySelectorAll('.ds-lab.lab-sql, .ds-lab.lab-code, .ds-lab.lab-esp32, .ds-lab.lab-antwort, .ds-lab.lab-zeichnung, .ds-lab.lab-struktogramm, .ds-lab.lab-logik').forEach((el) => {
      let a = null;
      try { a = el._lab?.answer?.() || null; } catch (_) { a = null; }
      if (a) found.push({ answer: a, slot: el });
    });
    if (found.length) (qs.embeddedAnswers || (qs.embeddedAnswers = {}))[qs.currentIndex] = found.map((f) => f.answer);
    // Für die Live-Ansicht: alle Quizze im Dokument bearbeitet, keins oder ein Teil?
    const graded = found.filter((f) => f.slot._initialKey !== undefined);
    if (graded.length) {
      const changed = graded.filter((f) => answerKey(f.answer) !== f.slot._initialKey).length;
      (qs.embeddedStates ||= {})[qs.currentIndex] = changed === graded.length ? 'd' : changed ? 'p' : 's';
    }
    return found;
  }

  async _finishQuiz() {
    const { state, api } = this.app;
    const { quizState, currentUser } = state;
    const isExam = quizState.mode === 'exam';
    const isLearn = quizState.mode === 'learn';
    // Ein zweiter Klick, während noch gespeichert wird, darf nicht noch
    // einmal abschließen (und kein zweites Ergebnis anlegen).
    if (this._finishing) return;
    this._finishing = true;
    this._btnQuizNext.disabled = true;
    const companion = this._companion;
    this._endCompanion();
    // Gemessene Zeiten an die Antworten hängen; der Server leitet daraus die
    // Vorgabezeiten der Quiz-Arena ab.
    const timer = this._taskTimer;
    this._taskTimer = null;
    timer?.dispose();
    // Je Schritt seine Antwort, dahinter die der Quizze in seinem Dokument.
    const ordered = [];
    for (let i = 0; i < quizState.modules.length; i++) {
      const a = quizState.answers[i];
      // Wahr/Falsch auf einer Seite (Klassenarbeit): jede Frage zählt einzeln, wie als eigener Schritt.
      if (a && Array.isArray(a.parts) && a.parts.length) a.parts.forEach((p) => ordered.push({ a: p, step: -1 }));
      else if (a) ordered.push({ a, step: i });
      // Quizze im Dokument: Das Ergebnis merkt sich, in welchem Dokument es entstand.
      const docId = quizState.modules[i]?.id;
      // Wahr/Falsch mit mehreren Fragen zählt auch im Dokument je Frage.
      for (const e of quizState.embeddedAnswers?.[i] || []) {
        for (const x of (e && Array.isArray(e.parts) && e.parts.length ? e.parts : [e])) {
          ordered.push({ a: docId && x && typeof x === 'object' ? { ...x, inDoc: docId } : x, step: -1 });
        }
      }
    }
    const answers = ordered.map((o) => o.a);
    const details = ordered.map(({ a, step }) => (step >= 0 && timer?.msOf(step) !== undefined ? { ...a, ms: timer.msOf(step) } : a));
    // Informationsmodule bleiben in der Liste sichtbar, aber aus der
    // Rechnung heraus – sonst hinge die Prozentzahl daran, wie viele
    // Infoseiten ein Thema enthält. Dasselbe gilt in der Lernbegleitung für
    // Aufgaben, die kein Automat bewerten kann.
    const graded = answers.filter((a) => !a.informational && !a.ungraded);
    // Lernbegleitung: Lernpunkte statt Anteilen, 10 je Aufgabe.
    // Sonst Punkte: je Frage 1 – in einer Aufgabe mit Punkten (Klassenarbeit) deren Anteil (scoreRun).
    const run = companion ? null : scoreRun(graded, quizState.modules.filter((m) => m?.type === 'document'));
    const score = companion ? Math.round(graded.reduce((sum, a) => sum + (a.lernpunkte || 0), 0) * 100) / 100 : run.score;
    const total = companion ? graded.length * COMPANION_MAX : run.total;
    // Punkte je Antwort für die Ergebnisansicht: { earned, max }.
    const ptsOf = new Map(run ? graded.map((a, i) => [a, run.each[i]]) : []);
    details.forEach((d, i) => { const p = ptsOf.get(answers[i]); if (p) details[i] = { ...d, pts: p }; });
    const percentage = total > 0 ? Math.round((score / total) * 100) : 0;
    // Klassenarbeit mit Antwortfeldern/Zeichnungen: deren Punkte vergibt die Lehrkraft später – bis dahin offen.
    const openPts = Math.round(details.filter((d) => d.pending && d.pts).reduce((s2, d) => s2 + Number(d.pts.max || 0), 0) * 100) / 100;
    const hasOpen = details.some((d) => d.pending);

    // Speichern darf das Ende nicht aufhalten: Ohne Netz (WLAN aus) warf der
    // Aufruf, und das Quiz blieb mit "Abschließen" stehen. Jetzt kommt die
    // Auswertung immer, und ein Fehlschlag lässt sich erneut senden.
    let send = null;
    let resultBody = null;
    const anonymousRun = currentUser.role === 'student' && !!(this.app.state.linkSession?.anonymous || this.app.state.quickSession?.anonymous);
    if (isLearn) {
      // Lernen mit Lösungen ist zum Üben da – dabei entsteht kein Eintrag im
      // Ergebnis-Log der Lehrkraft.
    } else if (anonymousRun) {
      // Anonymer Link (Quick-Link, Link ohne Klasse): Das Ergebnis bleibt auf dem Gerät, der Server wird nicht
      // belastet – er speicherte es ohnehin nicht (Feedback 2026-12-03, viele Zugriffe zugleich).
    } else if (currentUser.role === 'student') {
      resultBody = {
        teacherEmail: currentUser.teacherEmail,
        linkToken: quizState.linkToken || undefined,
        quickToken: quizState.quickToken || undefined,
        mode: quizState.mode,
        studentName: currentUser.name,
        studentTicket: quizState.linkToken ? this.app.state.linkSession?.studentTicket || undefined : undefined,
        topicId: quizState.topicId,
        moduleId: null,
        score, maxScore: total,
        payload: {
          topicTitle: quizState.topicTitle,
          linkName: quizState.linkName || null,
          percentage,
          details,
          // Stand der Punkte-Rechnung (src/results/exam-points.ts POINTS_VERSION) – dann wird nicht nachgerechnet.
          ...(companion ? { jokersUsed: companion.jokersUsed } : { pointsVersion: 2 }),
          // Wann der Schüler fertig war – kommt das Ergebnis ohne WLAN später an, steht beides fest.
          writtenAt: new Date().toISOString(),
        },
      };
      send = () => api.submitPublicResult(resultBody);
    } else {
      send = () => api.saveQuizResult({
        username: currentUser.name, topicId: quizState.topicId, topicTitle: quizState.topicTitle,
        score, totalQuestions: total, percentage, details: answers,
      });
    }
    let noNet = false; // keine Antwort (WLAN weg) – im Unterschied zu einer Ablehnung durch den Server
    const trySend = async () => {
      noNet = false;
      try {
        const res = await send();
        // Fehlerantworten des Servers kommen als JSON mit statusCode zurück.
        return !(res && (res.statusCode >= 400 || res.success === false));
      } catch (_) {
        noNet = true;
        return false;
      }
    };
    // Erst muss hinaus, was noch auf dem Gerät wartet (Blätter, Zwischenstand) – sonst schlösse die
    // Abgabe der Klassenarbeit den Server für die Blätter. Wartet danach noch etwas, stellt sich das
    // Ergebnis dahinter an.
    let behind = false;
    if (resultBody) {
      await Promise.race([flush(), new Promise((r) => setTimeout(r, 12000))]);
      behind = (await pending()).some((e) => e.state === 'wait');
    }
    let saved = send && !behind ? await trySend() : !send;
    if (behind) noNet = true;
    // Schüler ohne Netz: Das Ergebnis bleibt auf dem Gerät und geht von selbst hinaus, sobald das WLAN wieder da ist.
    let queued = false;
    if (!saved && resultBody && noNet) {
      toastApp = this.app;
      queued = await enqueue({ key: `result|${Date.now()}|${Math.random().toString(36).slice(2, 8)}`, kind: 'result', url: '/api/public/results', label: 'Ergebnis', body: resultBody });
      saved = queued;
    }
    this._reportRun({ done: quizState.modules.length, finished: true, states: stepStates(quizState) });

    this._quizPlayerArea.classList.add('hidden');
    this._quizResultArea.classList.remove('hidden');

    // Ein Thema kann auch nur aus Informationen bestehen. Dann gibt es
    // nichts zu bewerten, und "0 %" wäre eine Note, die niemand vergeben hat.
    const nothingGraded = total === 0;
    const pctClass = percentage >= 70 ? 'good' : percentage >= 40 ? 'medium' : 'poor';
    this._quizResultArea.innerHTML = `
      <div class="quiz-final-result">
        <div class="quiz-result-icon">${icon(companion ? 'companion' : nothingGraded ? 'book' : percentage >= 80 ? 'contest' : percentage >= 50 ? 'thumb' : 'book')}</div>
        <h2>${t('quiz.complete')}</h2>
        ${companion && !nothingGraded ? `<p class="companion-summary">${icon('star')} Du hast <strong>${score}</strong> von ${total} Lernpunkten gesammelt${companion.jokersUsed ? ` und ${companion.jokersUsed} Joker gespielt` : ''}.</p>` : ''}
        ${isExam && hasOpen && !nothingGraded
          ? `<div class="quiz-result-score medium">
          <span class="quiz-result-number">${score.toLocaleString('de-DE')} / ${(Math.round((total - openPts) * 100) / 100).toLocaleString('de-DE')}</span>
          <span class="quiz-result-pct">vorläufig</span>
        </div>
        <p class="hint">Automatisch bewertet. Weitere ${openPts.toLocaleString('de-DE')} Punkte (Textantworten, Zeichnungen) bewertet die Lehrkraft.</p>`
          : nothingGraded
          ? '<p style="margin:12px 0;">Durchgesehen – dieses Thema enthält nur Informationen, es gibt nichts zu bewerten.</p>'
          : `<div class="quiz-result-score ${pctClass}">
          <span class="quiz-result-number">${score.toLocaleString('de-DE')} / ${total}</span>
          <span class="quiz-result-pct">${percentage}%</span>
        </div>`}
        <p>${t('quiz.topic')}: <strong>${escapeHtml(quizState.topicTitle)}</strong></p>
        ${isLearn ? '<p class="hint">Übungsdurchlauf – dieses Ergebnis wird nicht gespeichert.</p>' : ''}
        ${!isLearn && (this.app.state.linkSession?.anonymous || this.app.state.quickSession?.anonymous) ? `<p class="hint">Ohne Anmeldung: ${isExam ? 'Das ist eine Probearbeit, das' : 'Dieses'} Ergebnis wird nicht gespeichert.</p>` : ''}
        ${queued ? `<div class="quiz-save-queued hint">
          <p>${icon('wait')} Gerade keine Verbindung: Dein Ergebnis ist auf diesem Gerät gespeichert und wird automatisch gesendet, sobald das WLAN wieder da ist. Du kannst weiterarbeiten.</p>
        </div>` : ''}
        ${saved ? '' : `<div class="quiz-save-failed login-error">
          <p>${icon('warn', 'lm-ico-warn')} Das Ergebnis konnte nicht gesendet werden – vermutlich gibt es gerade keine Internetverbindung.
            Bitte diese Seite offen lassen, die Verbindung prüfen und dann erneut senden.</p>
          <button class="btn btn-primary btn-sm" id="btnQuizResend">${icon('retry')} Erneut senden</button>
        </div>`}
        <div class="quiz-result-details">
          ${isExam && hasOpen
            // Klassenarbeit mit offenen Antworten: Rückmeldung zu dem, was schon bewertet ist (SQL-Labor), der Rest offen.
            ? details.filter((d) => d.moduleType === 'sqlLab' || d.moduleType === 'codeLab' || d.moduleType === 'logikLab' || d.pending).map((d, i) => `
              <div class="result-detail-item ${d.pending ? '' : d.isCorrect ? 'correct' : 'wrong'}">
                <span class="result-detail-icon">${d.pending ? icon('timer', 'lm-ico-muted') : d.isCorrect ? icon('check', 'lm-ico-ok') : icon('cross', 'lm-ico-bad')}</span>
                <div>
                  <strong>${i + 1}. ${escapeHtml(d.moduleType === 'sqlLab' ? 'SQL-Abfrage' : d.moduleType === 'codeLab' ? 'Programm' : d.moduleType === 'logikLab' ? (d.moduleTitle || 'Zeitdiagramm') : d.moduleTitle || 'Antwort')}</strong>${d.pts ? ` <span class="result-detail-pts">${d.pending ? `– / ${String(d.pts.max).replace('.', ',')}` : `${String(d.pts.earned).replace('.', ',')} / ${String(d.pts.max).replace('.', ',')}`} P</span>` : ''}
                  ${d.moduleType === 'drawingAnswer' ? '' : d.moduleType === 'logikLab' && d.userAnswer ? `<pre class="ans-shown ans-code">${escapeHtml(String(d.userAnswer))}</pre>` : d.userAnswer ? `<br>${t('common.your.answer')}: <code>${escapeHtml(String(d.userAnswer))}</code>` : ''}
                  <br>${d.pending ? 'Wird von der Lehrkraft bewertet.' : escapeHtml(String(d.score || ''))}
                </div>
              </div>`).join('')
            : isExam
            ? '<p style="color:var(--text-secondary);">Klassenarbeit: Die Detail-Rückmeldung ist ausgeblendet.</p>'
            : answers.map((a, i) => `
              <div class="result-detail-item ${a.informational ? '' : a.isCorrect ? 'correct' : 'wrong'}">
                <span class="result-detail-icon">${a.informational ? icon('info', 'lm-ico-muted') : a.isCorrect ? icon('check', 'lm-ico-ok') : icon('cross', 'lm-ico-bad')}</span>
                <div>
                  <strong>${i + 1}. ${escapeHtml(a.moduleTitle)}</strong>
                  ${a.userAnswer ? `<br>${t('common.your.answer')}: ${escapeHtml(String(a.userAnswer))}` : ''}
                  ${a.score ? `<br>Auswertung: ${escapeHtml(String(a.score))}` : ''}
                  ${!a.isCorrect && a.correctAnswer ? `<br>${t('results.correct')}: ${escapeHtml(String(a.correctAnswer))}` : ''}
                </div>
              </div>`).join('')}
        </div>
        <div class="form-actions" style="justify-content:center; margin-top:24px;">
          ${currentUser.role === 'student' && classbookSession() ? `<button class="btn btn-primary" id="btnQuizClassbook">${icon('notebook')} Zurück zum Klassenbuch</button>` : ''}
          <button class="btn ${currentUser.role === 'student' && classbookSession() ? 'btn-secondary' : 'btn-primary'}" id="btnQuizRestart">${t('quiz.restart')}</button>
        </div>
      </div>`;

    this._quizResultArea.querySelector('#btnQuizResend')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = 'Wird gesendet…';
      const box = btn.closest('.quiz-save-failed');
      if (await trySend()) {
        box.className = 'quiz-save-ok';
        box.innerHTML = '<p>✓ Ergebnis gesendet.</p>';
      } else {
        btn.disabled = false;
        btn.innerHTML = `${icon('retry')} Erneut senden`;
        this.app.showToast('Immer noch keine Verbindung – bitte gleich noch einmal versuchen.', 'error');
      }
    });

    this._quizResultArea.querySelector('#btnQuizClassbook')?.addEventListener('click', async () => {
      if (this._quizResultArea.querySelector('.quiz-save-failed')
        && !(await this.app.appConfirm('Das Ergebnis wurde noch nicht gesendet und geht verloren. Trotzdem zurück?'))) return;
      backToClassbook();
    });
    this._quizResultArea.querySelector('#btnQuizRestart').addEventListener('click', async () => {
      // Nicht gesendetes Ergebnis nicht stillschweigend verwerfen.
      if (this._quizResultArea.querySelector('.quiz-save-failed')
        && !(await this.app.appConfirm('Das Ergebnis wurde noch nicht gesendet und geht verloren. Trotzdem neu starten?'))) return;
      state.quizState = null;
      this._quizResultArea.classList.add('hidden');
      this._quizTopicSelect.classList.remove('hidden');
      this._quizSubtitle.textContent = t('quiz.subtitle');
      this.refreshQuizSelect();
    });

    state.quizState = null;
    this._finishing = false;
  }
}
