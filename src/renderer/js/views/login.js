import { forgetStudent, forgetStudentsOfTeacher, rememberStudent, rememberedStudent } from '../class-device.js';
import { escapeHtml, escapeAttr } from '../utils.js';
import { renderMarkdown } from '../markdown.js';
import { refreshNextcloud } from './nextcloud.js';
import { classbookSession, backToClassbook } from './classbook-student.js';
import { workspace } from '../workspace.js';
import { offerTeacherName } from './teacher-as-student.js';
import { bindStudentEntry } from './student-entry.js';
import { contentCounts, contentText } from '../../lm-editor/src/doc/doc-quiz.js';
import { icon } from '../../lm-editor/src/util/icons.js';

/**
 * Schule, Schuladmin-Recht und freigeschaltete Funktionen (src/features) aus
 * der Login-/Session-Antwort des Servers.
 */
function schoolFields(res) {
  return {
    schoolId: res.schoolId || null,
    schoolName: res.schoolName || null,
    isSchoolAdmin: !!res.isSchoolAdmin,
    features: Array.isArray(res.features) ? res.features : [],
    // Persönliche Einstellungen am Konto (user-settings.js) – fehlten sie hier,
    // galt auf jedem anderen Gerät bzw. nach neuer Anmeldung wieder die Vorgabe.
    settings: res.settings && typeof res.settings === 'object' ? res.settings : {},
  };
}

/** Beschriftung der drei Abfragemodi – auch in der Link-Verwaltung genutzt. */
export const LINK_MODE_LABELS = {
  quiz:  { icon: icon('quiz'), label: 'Quiz',                  hint: 'Mit Rückmeldung nach jeder Aufgabe.' },
  exam:  { icon: icon('exam'), label: 'Klassenarbeit',         hint: 'Ohne Rückmeldung, kein Zurückblättern.' },
  learn: { icon: icon('learn'), label: 'Lernen mit Lösungen',   hint: 'Antworten und sofort die Musterlösung sehen.' },
  companion: { icon: icon('companion'), label: 'Lernbegleitung',      hint: 'Die Lerneule kommentiert jeden Versuch – mit Lernpunkten, Joker und Denkpause.' },
  contest: { icon: icon('contest'), label: 'Quiz-Arena',            hint: 'Alle gleichzeitig: schnell und richtig antworten, Bestenliste und Siegertreppchen.' },
};

// ==================== LOGIN VIEW ====================

export class LoginView {
  constructor(app) {
    this.app = app;

    // DOM references
    this._loginScreen   = document.getElementById('loginScreen');
    this._appContainer  = document.getElementById('appContainer');
    this._studentSec    = document.getElementById('studentLoginSection');
    this._adminSec      = document.getElementById('adminLoginSection');
    this._btnShowAdmin  = document.getElementById('btnShowAdminLogin');
    this._btnShowStudent = document.getElementById('btnShowStudentLogin');
    this._adminLoginForm = document.getElementById('adminLoginForm');
    this._adminUsername = document.getElementById('adminUsername');
    this._adminPassword = document.getElementById('adminPassword');
    this._adminLoginErr = document.getElementById('adminLoginError');
    this._teacherLoginForm = document.getElementById('teacherLoginForm');
    this._forgotPasswordForm = document.getElementById('forgotPasswordForm');
    this._forgotForm    = document.getElementById('forgotForm');
    this._forgotEmail   = document.getElementById('forgotEmail');
    this._forgotMsg     = document.getElementById('forgotMessage');
    this._btnForgot     = document.getElementById('btnForgotPassword');
    this._btnBackLogin  = document.getElementById('btnBackToLogin');
    this._registerForm  = document.getElementById('teacherRegisterForm');
    this._registerInner = document.getElementById('registerForm');
    this._regEmail      = document.getElementById('registerEmail');
    this._regDisplayName = document.getElementById('registerDisplayName');
    this._regMessage    = document.getElementById('registerMessage');
    this._regError      = document.getElementById('registerError');
    this._btnShowReg    = document.getElementById('btnShowRegister');
    this._btnBackReg    = document.getElementById('btnBackToLoginFromRegister');
    this._btnDeleteAcc  = document.getElementById('btnDeleteAccount');
    this._btnLogout     = document.getElementById('btnLogout');
    this._userInfo      = document.getElementById('userInfo');

    this._bindEvents();
  }

  _bindEvents() {
    bindStudentEntry();
    // Show admin / show student toggles
    if (this._btnShowAdmin) {
      this._btnShowAdmin.addEventListener('click', () => {
        this._studentSec.classList.add('hidden');
        this._adminSec.classList.remove('hidden');
        this._adminLoginErr.classList.add('hidden');
      });
    }
    if (this._btnShowStudent) {
      this._btnShowStudent.addEventListener('click', () => {
        this._adminSec.classList.add('hidden');
        this._studentSec.classList.remove('hidden');
        this._adminLoginErr.classList.add('hidden');
      });
    }

    // Admin / teacher login
    if (this._adminLoginForm) {
      this._adminLoginForm.addEventListener('submit', (e) => this._onAdminLogin(e));
    }

    // Forgot password
    if (this._btnForgot) {
      this._btnForgot.addEventListener('click', () => {
        if (this._teacherLoginForm) this._teacherLoginForm.classList.add('hidden');
        if (this._forgotPasswordForm) this._forgotPasswordForm.classList.remove('hidden');
        if (this._forgotMsg) this._forgotMsg.textContent = '';
        if (this._forgotEmail && this._adminUsername) this._forgotEmail.value = this._adminUsername.value;
      });
    }
    if (this._btnBackLogin) {
      this._btnBackLogin.addEventListener('click', () => {
        if (this._forgotPasswordForm) this._forgotPasswordForm.classList.add('hidden');
        if (this._teacherLoginForm) this._teacherLoginForm.classList.remove('hidden');
      });
    }
    if (this._forgotForm) {
      this._forgotForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const email = this._forgotEmail ? this._forgotEmail.value.trim() : '';
        if (!email) return;
        try { await this.app.api.forgotPassword(email); } catch (_) {}
        if (this._forgotMsg) {
          this._forgotMsg.textContent = 'Falls ein Konto mit dieser E-Mail existiert, wurde ein neues Passwort gesendet.';
          this._forgotMsg.classList.remove('hidden');
        }
      });
    }

    // Register
    if (this._btnShowReg) {
      this._btnShowReg.addEventListener('click', () => {
        if (this._teacherLoginForm) this._teacherLoginForm.classList.add('hidden');
        if (this._registerForm) this._registerForm.classList.remove('hidden');
        if (this._regError) this._regError.classList.add('hidden');
        if (this._regMessage) this._regMessage.classList.add('hidden');
      });
    }
    if (this._btnBackReg) {
      this._btnBackReg.addEventListener('click', () => {
        if (this._registerForm) this._registerForm.classList.add('hidden');
        if (this._teacherLoginForm) this._teacherLoginForm.classList.remove('hidden');
      });
    }
    if (this._registerInner) {
      this._registerInner.addEventListener('submit', (e) => this._onRegister(e));
    }

    // Delete account
    if (this._btnDeleteAcc) {
      this._btnDeleteAcc.addEventListener('click', async () => {
        if (!(await this.app.appConfirm(
          'Konto wirklich löschen?\n\n' +
          'Hast du selbst Module verfasst, wird das Konto nur deaktiviert: Deine Inhalte bleiben erhalten und ' +
          'stehen anderen kostenlos im Shop zur Verfügung, deine Links sind gesperrt. Der Admin kann dich wieder ' +
          'freischalten.\n\nOhne eigene Module wird das Konto gelöscht, erworbene Inhalte verfallen.',
        ))) return;
        let res = null;
        try { res = await this.app.api.deleteAccount(); } catch (_) {}
        if (res && res.success === false) {
          this.app.showToast('Fehler: ' + (res.message || '?'), 'error');
          return;
        }
        this.showLoginScreen();
        this.app.showToast(res && res.deactivated ? 'Konto deaktiviert – deine Inhalte bleiben im Shop.' : 'Konto wurde gelöscht.', 'info');
      });
    }

    // Logout
    if (this._btnLogout) {
      // Auch beim Server abmelden – das Token gilt danach nirgends mehr.
      this._btnLogout.addEventListener('click', async () => {
        await this.app.api.logoutSession().catch(() => null);
        this.showLoginScreen();
      });
    }
  }

  // ==================== QUICK-LINK-EINSTIEG ====================

  /**
   * Einstieg über ?q=<token>: Der Schüler gibt nur seinen Namen ein, danach
   * startet das Quiz sofort. Lehrer-E-Mail und Subscribe-Key entfallen, weil
   * der Token bereits den Zugang darstellt.
   */
  async startQuickEntry(token) {
    const section  = document.getElementById('quickEntrySection');
    const loading  = document.getElementById('quickEntryLoading');
    const ready    = document.getElementById('quickEntryReady');
    const errBox   = document.getElementById('quickEntryError');
    const studentSection = document.getElementById('studentLoginSection');
    if (!section) return false;

    // Normale Anmeldemasken ausblenden, Quick-Bereich zeigen
    section.classList.remove('hidden');
    studentSection?.classList.add('hidden');
    document.getElementById('teacherLoginForm')?.classList.add('hidden');

    const showError = (msg) => {
      loading.classList.add('hidden');
      ready.classList.add('hidden');
      errBox.classList.remove('hidden');
      document.getElementById('quickEntryErrorText').textContent = msg;
    };

    document.getElementById('btnQuickFallback')?.addEventListener('click', () => {
      section.classList.add('hidden');
      studentSection?.classList.remove('hidden');
      history.replaceState(null, '', window.location.pathname);
    });


    let data;
    try {
      data = await this.app.api.getQuickTopic(token);
    } catch (_) {
      showError('Der Server ist nicht erreichbar.');
      return true;
    }

    if (!data || !data.topic) {
      showError(data?.message || 'Dieser Link ist ungültig oder wurde zurückgezogen.');
      return true;
    }

    const modules = (data.topic.modules || []).filter((m) => m.moduleSelected !== false);
    if (modules.length === 0) {
      showError('Für dieses Lernthema sind derzeit keine Aufgaben freigegeben.');
      return true;
    }

    loading.classList.add('hidden');
    ready.classList.remove('hidden');
    document.getElementById('quickEntryTitle').textContent = data.topic.title;
    document.getElementById('quickEntryMeta').textContent = contentText(contentCounts(modules));

    // Anonym: ohne Namen, nichts wird gespeichert.
    await this._enterQuickQuiz('Anonym', data, token);
    return true;
  }

  async _enterQuickQuiz(studentName, data, token) {
    const { app } = this;
    // Nur dieser Tab arbeitet als Schüler: Eine angemeldete Lehrkraft, die ihren eigenen Link öffnet,
    // bleibt in den anderen Tabs angemeldet (vorher löschte das ihre gespeicherte Anmeldung).
    app.authStore.suspend();
    app.state.currentUser = { name: studentName, role: 'student', teacherEmail: data.teacherEmail };
    app.state.topics = [data.topic];
    app.state.linkSession = null;
    // Der Token wandert mit ins Ergebnis: Er sagt dem Server, welche Lehrkraft
    // den Link verteilt hat. Bei fremden Inhalten ist das nicht der
    // Eigentümer des Themas.
    app.state.quickSession = { token, anonymous: true };

    await this.enterApp();
    // Direkt ins Quiz, ohne den Umweg über die Themenauswahl.
    await app.quizView.startQuickQuiz(data.topic);
  }

  // ==================== THEMEN-LINK-EINSTIEG ====================

  /**
   * Einstieg über ?l=<token>. Der Schüler gibt seinen Namen ein, bei Bedarf
   * ein Passwort, und wählt – falls die Lehrkraft mehrere Modi freigegeben
   * hat – zwischen Quiz, Klassenarbeit und Lernen mit Lösungen. Ist nur ein
   * Modus erlaubt, startet er ohne Rückfrage.
   */
  async startLinkEntry(token, presetMode = null, onlyModule = null, opts = {}) {
    // Quiz-Arena nach einem Neuladen: mit demselben Platz weiter, ohne neue Namenseingabe.
    if (await this.app.contestView.resumePlayer(token)) return true;

    const section = document.getElementById('linkEntrySection');
    const loading = document.getElementById('linkEntryLoading');
    const ready   = document.getElementById('linkEntryReady');
    const errBox  = document.getElementById('linkEntryError');
    if (!section) return false;

    section.classList.remove('hidden');
    document.getElementById('studentLoginSection')?.classList.add('hidden');
    document.getElementById('adminLoginSection')?.classList.add('hidden');

    const showError = (msg) => {
      loading.classList.add('hidden');
      ready.classList.add('hidden');
      errBox.classList.remove('hidden');
      document.getElementById('linkEntryErrorText').textContent = msg;
    };

    let info;
    try {
      info = await this.app.api.getLinkInfo(token);
    } catch (_) {
      showError('Der Server ist nicht erreichbar.');
      return true;
    }
    if (!info || !info.linkId) {
      showError(info?.message || 'Dieser Link ist ungültig, deaktiviert oder wurde zurückgezogen.');
      return true;
    }
    if (!info.moduleCount) {
      showError('Für diesen Link sind derzeit keine Aufgaben hinterlegt.');
      return true;
    }

    loading.classList.add('hidden');
    ready.classList.remove('hidden');

    const baseToken = info.token || token;

    document.getElementById('linkEntryTitle').textContent = info.className ? `${info.name} · ${info.className}` : info.name;
    // „1 Dokument mit 2 Quizzen · 1 weiteres Quiz“ statt „4 Aufgaben“ (ältere Server: nur die Zahl).
    const parts = [info.contents ? contentText(info.contents) : `${info.moduleCount} Aufgabe${info.moduleCount !== 1 ? 'n' : ''}`];
    if (info.topicTitles?.length) parts.push(info.topicTitles.join(' · '));
    document.getElementById('linkEntryMeta').textContent = parts.join(' — ');

    // Passwortfeld nur zeigen, wenn der Link eines verlangt.
    const pwGroup = document.getElementById('linkEntryPasswordGroup');
    pwGroup?.classList.toggle('hidden', !info.requiresPassword);
    const pwInput = document.getElementById('linkEntryPassword');
    if (pwInput) pwInput.required = !!info.requiresPassword;

    // Der QR-Code im Wartebereich führt direkt in die Quiz-Arena (…&m=contest).
    // Hat eine Freigabe nur die Quiz-Arena, führt auch ihr Übungslink dorthin.
    if (!presetMode && (info.modes || []).length === 0 && info.contestEnabled && !info.blocked) presetMode = 'contest';
    if (presetMode === 'contest') {
      if (!info.contestEnabled) {
        showError('Für diese Freigabe ist die Quiz-Arena derzeit nicht eingeschaltet.');
        return true;
      }
      info.modes = ['contest'];
    } else if ((info.modes || []).length === 0) {
      showError('Über diesen Link ist derzeit nichts freigegeben. Bitte bei der Lehrkraft nachfragen.');
      return true;
    }
    if (info.modes.length === 1 && info.modes[0] === 'contest') {
      document.querySelector('#linkEntryReady .quick-entry-label').innerHTML = `${icon('contest')} Quiz-Arena:`;
      document.getElementById('linkEntryMeta').textContent = 'Gib deinen Namen ein – dann geht es in den Wartebereich.';
    }

    const modeGroup = document.getElementById('linkEntryModeGroup');
    const modeChoices = document.getElementById('linkEntryModeChoices');
    const multi = (info.modes || []).length > 1;
    modeGroup?.classList.toggle('hidden', !multi);
    if (modeChoices) {
      modeChoices.innerHTML = '';
      if (multi) {
        info.modes.forEach((mode, i) => {
          const meta = LINK_MODE_LABELS[mode];
          if (!meta) return;
          const label = document.createElement('label');
          label.className = 'link-mode-choice';
          label.innerHTML = `
            <input type="radio" name="linkEntryMode" value="${escapeAttr(mode)}" ${i === 0 ? 'checked' : ''} />
            <span class="link-mode-choice-text">
              <strong>${meta.icon} ${escapeHtml(meta.label)}</strong>
              <small>${escapeHtml(meta.hint)}</small>
            </span>`;
          modeChoices.appendChild(label);
        });
      }
    }

    if (info.singleAttempt && (info.modes || []).includes('exam')) {
      const note = document.getElementById('linkEntryAttemptNote');
      note?.classList.remove('hidden');
    }

    const nameInput = document.getElementById('linkEntryName');
    const nameGroup = nameInput?.closest('.form-group');
    const pinGroup = document.getElementById('linkEntryPinGroup');
    const pinInput = document.getElementById('linkEntryPin');
    const isContest = (info.modes || []).length === 1 && info.modes[0] === 'contest';
    // Anonym: ohne Namen. In Quiz-Arena und Probearbeit ein frei gewählter, gespeichert wird nichts.
    const anonymous = !!info.anonymous;
    const wantsFreeName = anonymous && (isContest || info.access === 'exam');
    const setNameNeeded = (needed) => {
      nameGroup?.classList.toggle('hidden', !needed);
      if (nameInput) nameInput.required = needed;
    };
    if (anonymous) {
      setNameNeeded(wantsFreeName);
      if (wantsFreeName) {
        document.getElementById('linkEntryNameLabel').textContent = 'Dein Name – auch ein Fantasiename';
        nameInput.placeholder = 'Name oder Spitzname';
      }
    }
    // Klassenlink: Das Gerät kennt den Schüler schon – ein Klick, aber sichtbar, wer es ist.
    // Klassenarbeit: nie das gemerkte Gerät, nur die eben erfolgte Anmeldung mit Microsoft (sonst Name + PIN).
    if (opts.ssoDevice && info.access !== 'exam' && !anonymous) rememberStudent(info.classId, opts.ssoDevice);
    let device = !anonymous && !isContest
      ? (info.access === 'exam' ? opts.ssoDevice || null : rememberedStudent(info.classId))
      : null;
    const dropDevice = () => {
      forgetStudent(info.classId);
      device = null;
      document.getElementById('linkEntryKnown')?.remove();
      setNameNeeded(true);
      nameInput?.focus();
    };
    if (device) {
      setNameNeeded(false);
      const known = document.createElement('div');
      known.id = 'linkEntryKnown';
      known.className = 'form-group';
      const line = document.createElement('p');
      line.textContent = `Angemeldet als ${device.name}.`;
      const other = document.createElement('button');
      other.type = 'button';
      other.className = 'btn btn-secondary btn-sm';
      other.textContent = 'Das bin ich nicht';
      other.addEventListener('click', dropDevice);
      known.append(line, other);
      nameGroup?.parentNode.insertBefore(known, nameGroup);
    } else if (!anonymous || wantsFreeName) {
      nameInput?.focus();
      if (!anonymous) void offerTeacherName(nameInput, info.classId, () => document.querySelector('#linkEntryForm button[type="submit"]')?.focus());
    }
    // Schule mit „Mit Microsoft anmelden“ für Schüler: Knopf über dem Formular, Name (und PIN) bleiben.
    document.getElementById('linkEntrySso')?.remove();
    if (!anonymous && !device && !isContest && info.classId) {
      void fetch(`/api/sso/link/${encodeURIComponent(token)}`).then((r) => r.json()).then((o) => {
        const f = document.getElementById('linkEntryForm');
        if (!o?.enabled || !f || document.getElementById('linkEntrySso')) return;
        const box = document.createElement('div');
        box.id = 'linkEntrySso';
        box.className = 'sso-buttons';
        box.innerHTML = `<a class="btn btn-primary btn-full sso-btn" href="/api/sso/start?purpose=student&amp;l=${encodeURIComponent(token)}">
          <span class="sso-ms" aria-hidden="true"></span> Mit Microsoft anmelden</a><div class="sso-or"><span>oder mit deinem Namen</span></div>`;
        f.before(box);
      }).catch(() => { /* ohne Schulkonto */ });
    }
    // Testschüler der Lehrkraft: Das Feld erscheint erst, wenn der Server danach fragt.
    const testGroup = document.getElementById('linkEntryTestPwGroup');
    const testInput = document.getElementById('linkEntryTestPassword');
    const askTestPassword = () => {
      testGroup?.classList.remove('hidden');
      testInput?.focus();
    };

    const form = document.getElementById('linkEntryForm');
    const errText = document.getElementById('linkEntryFormError');
    // Abschicken: per Knopf, oder ohne Rückfrage gleich hier (anonym, LTI) – dann wartet der Start darauf,
    // damit das Formular nicht kurz aufblitzt (app.js, lm-boot).
    const submit = async () => {
      errText?.classList.add('hidden');

      const studentName = nameInput.value.trim();
      if (!studentName && !device && !(anonymous && !wantsFreeName)) return;
      const runAs = baseToken;
      const password = pwInput ? pwInput.value : '';
      const testPassword = testGroup && !testGroup.classList.contains('hidden') ? testInput.value : undefined;
      const mode = multi
        ? form.querySelector('input[name="linkEntryMode"]:checked')?.value
        : info.modes[0];

      if (mode === 'contest') {
        const err = await this.app.contestView.joinAsPlayer(runAs, { studentName, password, testPassword }, token);
        if (err?.needTestPassword) askTestPassword();
        if (err && errText) { errText.textContent = err.message; errText.classList.remove('hidden'); }
        return;
      }

      let data;
      try {
        data = await this.app.api.startLinkRun(runAs, {
          studentName, password, mode, testPassword, classTicket: device?.ticket, pin: pinInput?.value.trim() || undefined,
        });
      } catch (_) {
        if (errText) { errText.textContent = 'Der Server ist nicht erreichbar.'; errText.classList.remove('hidden'); }
        return;
      }
      if (data?.deviceExpired) {
        dropDevice();
        if (errText) { errText.textContent = data.message; errText.classList.remove('hidden'); }
        return;
      }
      if (!data || !data.topics) {
        if (data?.needPin) { pinGroup?.classList.remove('hidden'); pinInput?.focus(); }
        if (data?.needTestPassword) askTestPassword();
        if (errText) {
          errText.textContent = data?.message || 'Der Start ist fehlgeschlagen.';
          errText.classList.remove('hidden');
        }
        return;
      }
      if (data.deviceTicket) rememberStudent(data.classId, { ticket: data.deviceTicket, name: data.studentName });
      if (data.pin) await this.app.appConfirm(`Deine PIN ist ${data.pin}.\n\nSchreib sie dir auf. Auf einem anderen Gerät brauchst du sie wieder.`);
      await this._enterLinkRun(runAs, data, password, onlyModule);
    };
    form?.addEventListener('submit', (e) => { e.preventDefault(); void submit(); });

    // Anonym mit nur einem Modus und ohne Passwort: gleich los, es gibt nichts zu fragen.
    if (anonymous && !wantsFreeName && !multi && !info.requiresPassword) await submit();
    // Aus Moodle (LTI): Das Gerät kennt den Schüler schon – ohne Rückfrage starten.
    else if (opts.auto && device && !multi && !info.requiresPassword) await submit();

    return true;
  }

  /** Übergibt den geprüften Durchlauf an die Quiz-Ansicht. */
  async _enterLinkRun(token, data, password = '', onlyModule = null) {
    const { app } = this;
    // Nur dieser Tab arbeitet als Schüler – die Anmeldung der Lehrkraft in anderen Tabs bleibt.
    app.authStore.suspend();
    app.state.currentUser = { name: data.studentName, role: 'student', teacherEmail: data.teacherEmail };
    app.state.topics = data.topics;
    app.state.linkSession = {
      token,
      linkId: data.linkId,
      linkName: data.linkName,
      className: data.className || null,
      mode: data.mode,
      // Klassenlink: Schülerausweis vom Start – beim Speichern zählt er, nicht der Name.
      studentTicket: data.studentTicket || null,
      anonymous: !!data.anonymous,
      // ✍️ Dokumente gleich im Stift-Editor öffnen (Startansicht am Link).
      startView: data.startView === 'ink' ? 'ink' : null,
      // Für das PDF eines Dokuments (passwortgeschützter Link ohne Klasse).
      password: password || '',
    };

    await this.enterApp();
    await app.quizView.startLinkRun(data, { onlyModule });
  }

  async _onAdminLogin(e) {
    e.preventDefault();
    const email = this._adminUsername.value.trim();
    const pass  = this._adminPassword.value;
    if (!email || !pass) return;
    try {
      // Das Häkchen gilt auch für den zweiten Schritt (Code): Der Server hat
      // es im Zwischen-Token, der Browser merkt es sich für den Speicherort.
      this._remember = !!document.getElementById('loginRemember')?.checked;
      const res = await this.app.api.login(email, pass, this._remember);
      if (res && res.twoFactorRequired) {
        this._showTwoFactorStep(res.challenge);
        return;
      }
      await this._finishLogin(res, this._adminLoginErr);
    } catch (_) {
      this._adminLoginErr.textContent = 'Server nicht erreichbar';
      this._adminLoginErr.classList.remove('hidden');
    }
  }

  /** Sitzung aus der Login-Antwort übernehmen – nach Passwort bzw. nach dem 2FA-Code. */
  async _finishLogin(res, errEl) {
    // Letzter Schritt vor der Sitzung: Nutzungsbedingungen bestätigen.
    if (res && res.termsRequired) {
      errEl.classList.add('hidden');
      this._showTerms(res, errEl);
      return true;
    }
    if (!(res && res.token && (res.role === 'admin' || res.role === 'teacher'))) {
      errEl.textContent = res?.message || res?.error || 'Falsche Anmeldedaten';
      errEl.classList.remove('hidden');
      return false;
    }
    this.app.authStore.setToken(res.token, !!res.remember);
    forgetStudentsOfTeacher(); // frühere Testanmeldungen als Schüler auf diesem Gerät
    // Auf einer Schülerseite angemeldet: Adresse auf die Startseite der Lehrkraft – die App kommt dort wieder hoch.
    if (location.pathname.startsWith('/schueler/')) { try { history.replaceState(null, '', `/${location.search}`); } catch (_) { /* egal */ } }
    this.app.state.currentUser = {
      name: res.displayName || res.username || res.email,
      role: res.role,
      id: res.id,
      username: res.email || res.username,
      email: res.email,
      mustChangePassword: !!res.mustChangePassword,
      ...schoolFields(res),
    };
    errEl.classList.add('hidden');
    this._hideTwoFactorStep();
    if (res.mustChangePassword) {
      // Erst das Passwort ändern – die übrigen Endpunkte sind bis dahin gesperrt.
      this.app.startForcedPasswordChange(() => this.enterApp());
      return true;
    }
    await this.enterApp();
    return true;
  }

  // ---- Zweiter Anmeldeschritt (2FA) ----

  _bindTwoFactorStep() {
    if (this._twoFactorBound) return;
    this._twoFactorBound = true;
    const form = document.getElementById('twoFactorLoginForm');
    const input = document.getElementById('twoFactorLoginCode');
    const err = document.getElementById('twoFactorLoginError');
    document.getElementById('btnTwoFactorBack')?.addEventListener('click', () => this._hideTwoFactorStep());
    form?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const code = input.value.trim();
      if (!code) return;
      try {
        const res = await this.app.api.loginTwoFactor(this._challenge, code);
        if (res && (res.token || res.termsRequired) && res.usedRecoveryCode) {
          this.app.showToast(
            `Wiederherstellungscode verbraucht – noch ${res.recoveryLeft} übrig. Unter „🔐 Zwei-Faktor“ lassen sich neue erzeugen.`,
            res.recoveryLeft <= 2 ? 'error' : 'info',
          );
        }
        if (!(await this._finishLogin(res, err))) {
          input.select();
          // Abgelaufen: zurück zum Passwort, ein neuer Versuch braucht ein neues Zwischen-Token.
          if (res && res.statusCode === 401 && /abgelaufen/.test(res.message || '')) this._hideTwoFactorStep(res.message);
        }
      } catch (_) {
        err.textContent = 'Server nicht erreichbar';
        err.classList.remove('hidden');
      }
    });
  }

  /**
   * Nutzungsbedingungen (docs/nutzungsbedingungen.md) – einmalig, und wieder,
   * wenn sich die Fassung ändert. Ohne Zustimmung keine Sitzung.
   */
  _showTerms(res, errEl) {
    document.querySelector('.terms-overlay')?.remove();
    const overlay = document.createElement('div');
    overlay.className = 'confirm-overlay terms-overlay';
    overlay.innerHTML = `
      <div class="import-modules-card terms-card" role="dialog" aria-modal="true" aria-labelledby="termsTitle">
        <article class="terms-body help-article">${renderMarkdown(res.terms?.markdown || '')}</article>
        <div class="terms-footer">
          <label class="share-flag"><input type="checkbox" id="termsAgree" />
            <span><strong>Ich habe die Nutzungsbedingungen gelesen und stimme ihnen zu. Meine Schulleitung hat die Nutzung erlaubt.</strong></span></label>
          <p class="login-error hidden" id="termsError"></p>
          <div class="confirm-actions">
            <button class="btn btn-primary" id="termsAccept" disabled>Ich stimme zu</button>
            <button class="btn btn-secondary" id="termsDecline">Ablehnen</button>
          </div>
        </div>
      </div>`;
    document.body.appendChild(overlay);
    overlay.querySelector('.terms-body h1')?.setAttribute('id', 'termsTitle');
    const agree = overlay.querySelector('#termsAgree');
    const accept = overlay.querySelector('#termsAccept');
    const error = overlay.querySelector('#termsError');
    agree.addEventListener('change', () => { accept.disabled = !agree.checked; });
    overlay.querySelector('#termsDecline').addEventListener('click', () => {
      overlay.remove();
      this._hideTwoFactorStep('Ohne Zustimmung zu den Nutzungsbedingungen ist keine Anmeldung möglich.');
    });
    accept.addEventListener('click', async () => {
      accept.disabled = true;
      let out;
      try {
        out = await this.app.api.acceptTerms(res.challenge);
      } catch (_) {
        out = { message: 'Server nicht erreichbar' };
      }
      if (!out || !out.token) {
        // Abgelaufen o. Ä.: zurück zum Passwort.
        if (out?.statusCode === 401) {
          overlay.remove();
          this._hideTwoFactorStep(out.message);
          return;
        }
        error.textContent = out?.message || 'Zustimmen fehlgeschlagen';
        error.classList.remove('hidden');
        accept.disabled = false;
        return;
      }
      overlay.remove();
      await this._finishLogin(out, errEl);
    });
  }

  _showTwoFactorStep(challenge) {
    this._bindTwoFactorStep();
    this._challenge = challenge;
    this._adminLoginErr.classList.add('hidden');
    this._adminLoginForm.classList.add('hidden');
    const form = document.getElementById('twoFactorLoginForm');
    form.classList.remove('hidden');
    document.getElementById('twoFactorLoginError').classList.add('hidden');
    const input = document.getElementById('twoFactorLoginCode');
    input.value = '';
    input.focus();
  }

  _hideTwoFactorStep(message) {
    this._challenge = null;
    document.getElementById('twoFactorLoginForm')?.classList.add('hidden');
    this._adminLoginForm?.classList.remove('hidden');
    if (message) {
      this._adminLoginErr.textContent = message;
      this._adminLoginErr.classList.remove('hidden');
    }
  }

  /**
   * Nach einem Reload mit dem gespeicherten Token weitermachen, statt erneut
   * nach dem Passwort zu fragen. Liefert true, wenn das geklappt hat; ein
   * abgelaufenes oder ungültiges Token führt still zum Login-Bildschirm.
   */
  async resumeSession() {
    const { app } = this;
    if (!app.authStore.getToken()) return false;
    let res;
    try {
      res = await app.api.me();
    } catch (_) {
      return false;
    }
    if (!res || !res.id || (res.role !== 'admin' && res.role !== 'teacher')) {
      app.authStore.setToken(null);
      // Neue Nutzungsbedingungen: Die alte Sitzung gilt nicht mehr – sagen, warum.
      if (/Nutzungsbedingungen/.test(res?.message || '') && this._adminLoginErr) {
        this._adminLoginErr.textContent = res.message;
        this._adminLoginErr.classList.remove('hidden');
      }
      return false;
    }
    app.state.currentUser = {
      name: res.displayName || res.email,
      role: res.role,
      id: res.id,
      username: res.email,
      email: res.email,
      mustChangePassword: !!res.mustChangePassword,
      ...schoolFields(res),
    };
    if (res.mustChangePassword) {
      app.startForcedPasswordChange(() => this.enterApp());
      return true;
    }
    void app.keepSessionFresh();
    forgetStudentsOfTeacher(); // frühere Testanmeldungen als Schüler auf diesem Gerät
    await this.enterApp(app.lastView());
    return true;
  }

  /**
   * Registrieren heißt jetzt: Initialpasswort per Mail anfordern. Angemeldet
   * wird erst mit dem Passwort aus der Mail – so ist die Adresse geprüft.
   */
  async _onRegister(e) {
    e.preventDefault();
    const email       = this._regEmail ? this._regEmail.value.trim() : '';
    const displayName = this._regDisplayName ? this._regDisplayName.value.trim() : '';
    if (!email) return;
    if (this._regError) this._regError.classList.add('hidden');
    if (this._regMessage) this._regMessage.classList.add('hidden');
    try {
      const res = await this.app.api.register(email, displayName);
      if (res && res.success) {
        if (this._regMessage) { this._regMessage.textContent = res.message; this._regMessage.classList.remove('hidden'); }
        // Gleich zum Anmelden – die Adresse steht schon drin.
        if (this._adminUsername) this._adminUsername.value = email;
        this._registerInner?.reset();
      } else if (this._regError) {
        this._regError.textContent = res?.message || res?.error || 'Registrierung fehlgeschlagen';
        this._regError.classList.remove('hidden');
      }
    } catch (_) {
      if (this._regError) { this._regError.textContent = 'Server nicht erreichbar'; this._regError.classList.remove('hidden'); }
    }
  }

  async initLoginScreen() {
    const adminToggle = document.getElementById('btnShowAdminLogin');
    if (adminToggle) adminToggle.style.display = '';
    // „Angemeldet bleiben“ ist immer vorgewählt (index.html) – Wunsch des Nutzers: Auf dem iPad endete die
    // Anmeldung sonst mit dem Schließen der App. Auf fremden Geräten nimmt man das Häkchen heraus.
    let installed = false;
    try { installed = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; } catch (_) { /* Browser */ }
    const remember = document.getElementById('loginRemember');
    if (installed && remember) remember.checked = true;
    void this._offerSso();
  }

  /** „🔐 Mit Microsoft anmelden“ – je Schule, die die Anmeldung mit dem Schulkonto eingeschaltet hat. */
  async _offerSso() {
    const box = document.getElementById('ssoTeacherButtons');
    if (!box) return;
    const res = await fetch('/api/sso/options').then((r) => r.json()).catch(() => null);
    const schools = Array.isArray(res?.schools) ? res.schools : [];
    box.classList.toggle('hidden', !schools.length);
    box.innerHTML = schools.length ? `<div class="sso-or"><span>oder</span></div>${schools.map((sc) => `
      <a class="btn btn-secondary btn-full sso-btn" href="/api/sso/start?purpose=teacher&amp;school=${encodeURIComponent(sc.schoolId)}">
        <span class="sso-ms" aria-hidden="true"></span> Mit Microsoft anmelden${schools.length > 1 ? ` – ${escapeHtml(sc.name)}` : ''}</a>`).join('')}` : '';
  }

  /** Start aus Moodle (LTI 1.3, docs/lti.md): Einlöse-Code gegen Schüler-Ausweis bzw. Sitzung der Lehrkraft. */
  async handleLtiReturn(params) {
    const code = params.get('lti');
    const error = params.get('ltiError');
    const linkToken = params.get('l');
    history.replaceState(null, '', linkToken ? `${location.pathname}?l=${encodeURIComponent(linkToken)}` : location.pathname);
    const showError = (msg) => {
      this._studentSec?.classList.add('hidden');
      this._adminSec?.classList.remove('hidden');
      this._adminLoginErr.textContent = `Moodle: ${msg}`;
      this._adminLoginErr.classList.remove('hidden');
    };
    if (error) { showError(error); return; }
    const res = await fetch('/api/lti/redeem', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) })
      .then(async (r) => ({ ok: r.ok, body: await r.json().catch(() => ({})) })).catch(() => null);
    if (!res?.ok) { showError(res?.body?.message || 'Der Server ist nicht erreichbar.'); return; }
    const r = res.body;
    if (r.kind === 'student') {
      // Wie nach Name und PIN: Das Gerät kennt den Schüler, der Link startet ohne Rückfrage.
      rememberStudent(r.classId, { ticket: r.deviceTicket, name: r.name });
      if (linkToken) await this.startLinkEntry(linkToken, null, null, { auto: true });
      return;
    }
    this._studentSec?.classList.add('hidden');
    this._adminSec?.classList.remove('hidden');
    const ok = await this._finishLogin(r.session, this._adminLoginErr);
    if (ok && r.kind === 'deep') {
      const { openLtiDeepLink } = await import('./lti-deep-link.js');
      await openLtiDeepLink(this.app, code, r.deep?.contextTitle || '');
    }
  }

  /** Zurück von der Anmeldung mit dem Schulkonto (?sso=<Code> bzw. ?ssoError=…), ohne Klassenbuch. */
  async handleSsoReturn(params) {
    const code = params.get('sso');
    const error = params.get('ssoError');
    const linkToken = params.get('l');
    history.replaceState(null, '', linkToken ? `${location.pathname}?l=${encodeURIComponent(linkToken)}` : location.pathname);
    if (linkToken) {
      // Schüler über einen Klassenlink: Gerät merkt sich den Schüler, dann ohne Rückfrage hinein.
      const res = error ? null : await fetch('/api/sso/redeem', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) })
        .then(async (r) => ({ ok: r.ok, body: await r.json().catch(() => ({})) })).catch(() => null);
      if (res?.ok && res.body?.deviceTicket && res.body?.classId) {
        // Gemerkt wird erst in startLinkEntry – beim Link einer Klassenarbeit gar nicht.
        await this.startLinkEntry(linkToken, null, null, { auto: true, ssoDevice: { ticket: res.body.deviceTicket, name: res.body.name } });
      } else {
        await this.startLinkEntry(linkToken);
        const err = document.getElementById('linkEntryFormError');
        if (err) { err.textContent = `Microsoft: ${error || res?.body?.message || 'Die Anmeldung hat nicht geklappt.'} – bitte mit dem Namen anmelden.`; err.classList.remove('hidden'); }
      }
      return;
    }
    this._studentSec?.classList.add('hidden');
    this._adminSec?.classList.remove('hidden');
    if (error) {
      this._adminLoginErr.textContent = error;
      this._adminLoginErr.classList.remove('hidden');
      return;
    }
    const res = await fetch('/api/sso/redeem', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) })
      .then((r) => r.json()).catch(() => null);
    await this._finishLogin(res, this._adminLoginErr);
  }

  /**
   * 🏠 und Tabs für Lehrkräfte (js/workspace.js): Home ist die App, jedes im Stift-Editor geöffnete
   * Dokument eines Lernthemas ein Tab. Die Leiste erscheint erst mit dem ersten Tab.
   */
  _startTeacherTabs(user) {
    const { api } = this.app;
    workspace.start({
      key: `t:${user.id || user.email || 'lehrkraft'}`,
      hideEmpty: true,
      // 🏠 aus dem Modul-Editor: zurück, woher er geöffnet wurde (der Entwurf wird dabei gesichert, der Tab bleibt).
      onHome: () => {
        if (document.getElementById('view-create-module')?.classList.contains('active')) this.app.navigateToView(this.app.modulesView.backView());
      },
      onOpen: async (tab) => {
        if (tab.kind === 'module') {
          try { await this.app.modulesView.resumeTab(tab); } catch (err) {
            this.app.showToast(`${tab.title}: ${err.message}`, 'error');
            workspace.close(tab.id);
          }
          return;
        }
        try {
          if (tab.kind === 'board') { await (await import('../ink/ink-open.js')).openClassBoard(api, tab); return; }
          if (tab.kind === 'work') {
            const work = await api.getWork(tab.workId);
            if (!work?.id) throw new Error(work?.message || 'nicht gefunden');
            await (await import('../ink/ink-open.js')).openStudentWork(api, work);
            return;
          }
          let all = await api.getTopicModules(tab.topicId).catch(() => null);
          if (!Array.isArray(all)) {
            const shared = await api.getSharedTopicView(tab.topicId).catch(() => null);
            all = Array.isArray(shared?.modules) ? shared.modules : null;
          }
          const full = all?.find((m) => m.id === tab.moduleId);
          if (!full) throw new Error('Das Dokument gibt es nicht mehr.');
          const { openDocumentInk } = await import('../ink/ink-open.js');
          await openDocumentInk({
            mode: 'teacher', mod: { ...full, topicId: full.topicId || tab.topicId }, embedModule: (id) => all.find((m) => m.id === id) || null,
            editable: !!tab.own, topicModules: all, fromTab: true,
          });
        } catch (err) {
          this.app.showToast(`${tab.title}: ${err.message}`, 'error');
          workspace.markHome();
        }
      },
    });
    workspace.reopenAfterUpdate();
  }

  showLoginScreen() {
    workspace.stop();
    const { state } = this.app;
    state.currentUser   = null;
    state.quizState     = null;
    state.currentTopicId = null;
    this.app.authStore.setToken(null);
    this.app.forgetLastView();

    document.querySelectorAll('.view').forEach((v) => v.classList.remove('active'));

    const quizPlayerArea   = document.getElementById('quizPlayerArea');
    const quizResultArea   = document.getElementById('quizResultArea');
    const quizTopicSelect  = document.getElementById('quizTopicSelect');
    const quizModuleContainer = document.getElementById('quizModuleContainer');
    const h5pContainer     = document.getElementById('h5pContainer');
    const quizSubtitle     = document.getElementById('quizSubtitle');
    const teacherNav       = document.getElementById('teacherNav');
    const studentNav       = document.getElementById('studentNav');
    const adminNavEl       = document.getElementById('adminNav');

    if (quizPlayerArea)   quizPlayerArea.classList.add('hidden');
    if (quizResultArea)   quizResultArea.classList.add('hidden');
    if (quizTopicSelect)  quizTopicSelect.classList.remove('hidden');
    if (quizModuleContainer) quizModuleContainer.innerHTML = '';
    if (h5pContainer)     h5pContainer.innerHTML = '';
    if (quizSubtitle)     quizSubtitle.textContent = t('quiz.subtitle');

    this._appContainer.classList.add('hidden');
    if (teacherNav)  teacherNav.classList.add('hidden');
    if (studentNav)  studentNav.classList.add('hidden');
    if (adminNavEl)  adminNavEl.classList.add('hidden');
    document.getElementById('schoolAdminNav')?.classList.add('hidden');
    this._loginScreen.classList.remove('hidden');

    // Reset teacher/admin fields
    this._adminUsername.value = '';
    this._adminPassword.value = '';
    this._adminSec.classList.add('hidden');
    this._adminLoginErr.classList.add('hidden');
    this._hideTwoFactorStep();
    this._studentSec.classList.remove('hidden');
    if (this._teacherLoginForm)  this._teacherLoginForm.classList.remove('hidden');
    if (this._forgotPasswordForm) this._forgotPasswordForm.classList.add('hidden');
    if (this._registerForm)      this._registerForm.classList.add('hidden');
    if (this._forgotEmail)       this._forgotEmail.value = '';
    if (this._forgotMsg)         { this._forgotMsg.textContent = ''; this._forgotMsg.classList.add('hidden'); }
    if (this._regEmail)          this._regEmail.value = '';
    if (this._regDisplayName)    this._regDisplayName.value = '';
    if (this._regMessage)        this._regMessage.classList.add('hidden');
    if (this._regError)          this._regError.classList.add('hidden');
  }

  async enterApp(startView = null) {
    const { state, api } = this.app;
    const { currentUser } = state;

    this._loginScreen.classList.add('hidden');
    this._appContainer.classList.remove('hidden');
    // Modultypen hängen an freigeschalteten Funktionen – erst jetzt bekannt.
    this.app.modulesView.populateTypeSelects();

    const teacherNav = document.getElementById('teacherNav');
    const studentNav = document.getElementById('studentNav');
    const adminNavEl = document.getElementById('adminNav');

    if (currentUser.role === 'admin') {
      refreshNextcloud(this.app);
      teacherNav.classList.remove('hidden');
      studentNav.classList.add('hidden');
      if (adminNavEl) adminNavEl.classList.remove('hidden');
      this._userInfo.innerHTML = `<span class="user-role-badge admin">Admin</span> ${escapeHtml(currentUser.name)}`;
      this.app.showServerName();
      if (this._btnDeleteAcc) this._btnDeleteAcc.classList.add('hidden');
    } else if (currentUser.role === 'teacher') {
      refreshNextcloud(this.app);
      teacherNav.classList.remove('hidden');
      studentNav.classList.add('hidden');
      if (adminNavEl) adminNavEl.classList.add('hidden');
      this._userInfo.innerHTML = `<span class="user-role-badge teacher">${t('role.teacher')}</span> ${escapeHtml(currentUser.name)}`;
      if (this._btnDeleteAcc) this._btnDeleteAcc.classList.remove('hidden');
    } else {
      teacherNav.classList.add('hidden');
      studentNav.classList.remove('hidden');
      if (adminNavEl) adminNavEl.classList.add('hidden');
      if (this._btnDeleteAcc) this._btnDeleteAcc.classList.add('hidden');
      this._userInfo.innerHTML = `<span class="user-role-badge student">${t('role.student')}</span> ${escapeHtml(currentUser.name)}`;
      // Aus dem Klassennotizbuch gestartet: dorthin zurück, ohne neue Anmeldung
      // (unter dem Namen – die Menüleiste ist im Durchlauf ausgeblendet).
      if (classbookSession()) {
        this._userInfo.insertAdjacentHTML('beforeend', `<button type="button" class="btn btn-secondary btn-sm cb-back">${icon('notebook')} Zum Klassenbuch</button>`);
        this._userInfo.querySelector('.cb-back').addEventListener('click', () => backToClassbook());
      }
    }

    // Schuladmin ist ein Zusatzrecht – das Menü kommt zu dem der Lehrkraft dazu.
    document.getElementById('schoolAdminNav')?.classList.toggle('hidden', !currentUser.isSchoolAdmin);
    if (currentUser.schoolName && currentUser.role !== 'student') {
      this._userInfo.insertAdjacentHTML('beforeend',
        `<div class="user-school" title="Deine Schule">${icon('school')} ${escapeHtml(currentUser.schoolName)}</div>`);
    }

    this.app.setupNavigation();
    await this.app.loadTopics();

    if (currentUser.role === 'admin' || currentUser.role === 'teacher') {
      this._startTeacherTabs(currentUser);
      this.app.navigateToView(startView || 'teacher-notebooks');
      this.app.classesView.checkRollover();
      if (currentUser.isSchoolAdmin) void this.app.schoolClassesView.checkPending();
      if (currentUser.role === 'admin') this.app.adminView.load();
      void this.app.openPendingFiles(); // per „Öffnen mit“ vor der Anmeldung gekommen
    } else {
      this.app.navigateToView('student-quiz');
    }
  }
}
