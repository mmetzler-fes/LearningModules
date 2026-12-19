/** Nextcloud für viele Lehrkräfte: die der Schule (Schuladmin) oder die des Servers (Admin). */
const sharedNc = (server) => (server ? '/api/server-nextcloud' : '/api/my-school/nextcloud');

// ==================== AUTH STORE ====================

const TOKEN_KEY = 'lm_token';
function readStorage(store) {
  try { return store.getItem(TOKEN_KEY); } catch (_) { return null; }
}
function writeStorage(store, value) {
  try {
    if (value) store.setItem(TOKEN_KEY, value); else store.removeItem(TOKEN_KEY);
  } catch (_) { /* Speicher gesperrt: Token bleibt nur im Speicher der Seite */ }
}

/** iPad – es meldet sich auch als Mac, erkennbar dann am Touchscreen. */
export function isIpad() {
  const ua = navigator.userAgent || '';
  return /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}

/** Name dieses Geräts für die Liste der Anmeldungen, z. B. „iPad · Safari (App)“. */
export function deviceName() {
  const ua = navigator.userAgent || '';
  const os = isIpad() ? 'iPad' : /iPhone/.test(ua) ? 'iPhone' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows'
    : /CrOS/.test(ua) ? 'Chromebook' : /Mac/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'Gerät';
  const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\/|FxiOS/.test(ua) ? 'Firefox' : /Chrome\/|CriOS/.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  let app = false;
  try { app = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; } catch (_) { /* egal */ }
  return `${os} · ${browser}${app ? ' (App)' : ''}`;
}

/**
 * Anmelde-Token im Browser. Ohne "Angemeldet bleiben" im sessionStorage –
 * es übersteht einen Reload, aber nicht das Schließen des Browsers. Mit
 * Häkchen im localStorage, bis es abläuft oder man sich abmeldet.
 */
export class AuthStore {
  constructor() {
    this._token = null;
    this._persist = !!readStorage(localStorage);
  }

  getToken() {
    if (this._suspended) return null;
    return this._token || readStorage(sessionStorage) || readStorage(localStorage);
  }

  /**
   * Dieser Tab arbeitet ohne die Anmeldung (👁 Vorschau als Testschüler), lässt die gespeicherte
   * aber unangetastet: Andere Tabs und der nächste Start bleiben angemeldet.
   */
  suspend() {
    this._suspended = true;
  }

  /** „Angemeldet bleiben“: Token im localStorage. */
  get persistent() {
    return this._persist && !!this.getToken();
  }

  /** persist: true = localStorage, false = sessionStorage; weggelassen = wie bisher. */
  setToken(t, persist = this._persist) {
    if (this._suspended) return;
    this._token = t;
    this._persist = !!persist;
    writeStorage(localStorage, t && persist ? t : null);
    writeStorage(sessionStorage, t && !persist ? t : null);
  }

  getHeaders() {
    const t = this.getToken();
    return t
      ? { 'Content-Type': 'application/json', 'Authorization': `Bearer ${t}` }
      : { 'Content-Type': 'application/json' };
  }

  authFetch(url, opts = {}) {
    const hadToken = !!this.getToken();
    return fetch(url, {
      ...opts,
      // Ohne no-store beantwortet der Browser ein erneutes GET aus dem Cache –
      // frisch angelegte Benutzer oder Themen tauchen dann nicht auf.
      cache: 'no-store',
      headers: { ...(opts.headers || {}), ...this.getHeaders() },
    }).then(async (r) => {
      if (r.status !== 401) return r.json();
      this.setToken(null);
      const body = await r.json().catch(() => ({}));
      // Angemeldet gewesen, Anmeldung abgelaufen (z. B. App auf dem iPad tagelang offen):
      // sagen statt stiller Fehler – die Seite fragt, ob sie zur Anmeldung neu laden soll.
      if (hadToken && !this._expiredShown && typeof window !== 'undefined') {
        this._expiredShown = true;
        window.dispatchEvent(new CustomEvent('lm-session-expired'));
      }
      // Während der Arbeit: Neue Nutzungsbedingungen beenden die Sitzung –
      // neu laden führt zur Anmeldung, die sie dann abfragt.
      if (/Nutzungsbedingungen/.test(body?.message || '') && !this._reloading) {
        this._reloading = true;
        window.location.reload();
      }
      return body;
    });
  }
}

// ==================== BROWSER API ====================

export class BrowserApi {
  constructor(authStore) {
    this._auth = authStore;
  }

  _fetch(url, opts) {
    return this._auth.authFetch(url, opts);
  }

  // ---------- Auth ----------
  login(email, password, remember = false) {
    return fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, remember, device: deviceName() }),
    }).then((r) => r.json());
  }

  /** Zweiter Anmeldeschritt bei aktiver 2FA – noch ohne Sitzung. */
  loginTwoFactor(challenge, code) {
    return fetch('/api/auth/login/2fa', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ challenge, code }),
    }).then((r) => r.json());
  }

  // ---------- 2FA des eigenen Kontos ----------
  /** Zustimmung zu den Nutzungsbedingungen bei der Anmeldung; liefert die Sitzung. */
  acceptTerms(challenge) {
    return fetch('/api/auth/login/terms', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ challenge, accept: true }),
    }).then((r) => r.json());
  }
  getTwoFactor() { return this._fetch('/api/auth/2fa'); }
  setupTwoFactor() { return this._fetch('/api/auth/2fa/setup', { method: 'POST' }); }
  enableTwoFactor(code) {
    return this._fetch('/api/auth/2fa/enable', { method: 'POST', body: JSON.stringify({ code }) });
  }
  regenerateRecoveryCodes(code) {
    return this._fetch('/api/auth/2fa/recovery-codes', { method: 'POST', body: JSON.stringify({ code }) });
  }
  disableTwoFactor(password, code) {
    return this._fetch('/api/auth/2fa/disable', { method: 'POST', body: JSON.stringify({ password, code }) });
  }
  /** Hauptadmin: 2FA eines Kontos zurücksetzen. */
  adminResetTwoFactor(userId) {
    return this._fetch(`/api/admin/users/${encodeURIComponent(userId)}/reset-2fa`, { method: 'POST' });
  }

  /** Konto zum gespeicherten Token – für die Wiederaufnahme nach einem Reload. */
  me() {
    return this._fetch('/api/auth/me');
  }

  // ---------- Anmeldungen je Gerät ----------
  refreshSession() { return this._fetch('/api/auth/refresh', { method: 'POST' }); }
  logoutSession() { return this._fetch('/api/auth/logout', { method: 'POST' }); }
  listSessions() { return this._fetch('/api/auth/sessions'); }
  saveUserSettings(patch) { return this._fetch('/api/auth/settings', { method: 'PATCH', body: JSON.stringify(patch) }); }
  endSession(id) { return this._fetch(`/api/auth/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' }); }
  endAllSessions(others) { return this._fetch('/api/auth/sessions/end-all', { method: 'POST', body: JSON.stringify({ others: !!others }) }); }

  register(email, displayName) {
    return fetch('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, displayName }),
    }).then((r) => r.json());
  }

  forgotPassword(email) {
    return fetch('/api/auth/forgot-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    }).then((r) => r.json());
  }

  changePassword(oldPassword, newPassword) {
    return this._fetch('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ oldPassword, newPassword }),
    });
  }

  deleteAccount() {
    return this._fetch('/api/auth/account', { method: 'DELETE' });
  }

  // ---------- Public (student) API ----------

  getAllAdminTopics() { return this._fetch('/api/admin/topics'); }

  // ---------- Quick-Link ----------
  createQuickLink(topicId, regenerate = false) {
    return this._fetch(`/api/topics/${topicId}/quick-link`, {
      method: 'POST',
      body: JSON.stringify({ regenerate }),
    });
  }
  revokeQuickLink(topicId) {
    return this._fetch(`/api/topics/${topicId}/quick-link`, { method: 'DELETE' });
  }
  /** Öffentlicher Einstieg über den Quick-Link – ohne Anmeldung. */
  getQuickTopic(token) {
    return fetch(`/api/public/quick/${encodeURIComponent(token)}`).then((r) => r.json());
  }

  /** Vorschau eines Themen-Links (Name, Modi, Passwortpflicht). */
  getLinkInfo(token) {
    return fetch(`/api/public/link/${encodeURIComponent(token)}`, { cache: 'no-store' }).then((r) => r.json());
  }

  /** Durchlauf starten: prüft Name, Passwort und Modus und liefert die Module. */
  /** classTicket: Ausweis aus dem Klassennotizbuch statt Name (dort mit PIN angemeldet). */
  startLinkRun(token, { studentName, password, mode, testPassword, classTicket, pin }) {
    return fetch(`/api/public/link/${encodeURIComponent(token)}/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ studentName, password, mode, testPassword, classTicket, pin }),
    }).then((r) => r.json());
  }

  // ---------- Tags ----------
  getTags() { return this._fetch('/api/tags'); }
  createTag(data) { return this._fetch('/api/tags', { method: 'POST', body: JSON.stringify(data) }); }
  updateTag(id, data) {
    return this._fetch(`/api/tags/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(data) });
  }
  deleteTag(id) { return this._fetch(`/api/tags/${encodeURIComponent(id)}`, { method: 'DELETE' }); }
  /** Persönlich ausgeblendete Themengebiete (ersetzt die bisherige Auswahl). */
  setHiddenAreas(areaIds) {
    return this._fetch('/api/tags/hidden-areas', { method: 'PUT', body: JSON.stringify({ areaIds }) });
  }
  // Tag-Struktur der Schule (Schuladmin)
  getSchoolTags() { return this._fetch('/api/tags/school'); }
  createSchoolTag(data) { return this._fetch('/api/tags/school', { method: 'POST', body: JSON.stringify(data) }); }
  updateSchoolTag(id, data) {
    return this._fetch(`/api/tags/school/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(data) });
  }
  deleteSchoolTag(id) { return this._fetch(`/api/tags/school/${encodeURIComponent(id)}`, { method: 'DELETE' }); }

  // ---------- Schuljahr und Klassen ----------
  getSchoolYear() { return this._fetch('/api/classes/school-year'); }
  /** Nur Admin. */
  setSchoolYear(schoolYear) {
    return this._fetch('/api/classes/school-year', { method: 'PUT', body: JSON.stringify({ schoolYear }) });
  }
  getClasses(year) { return this._fetch(`/api/classes${year ? `?year=${encodeURIComponent(year)}` : ''}`); }
  getClass(id) { return this._fetch(`/api/classes/${encodeURIComponent(id)}`); }
  createClass(data) { return this._fetch('/api/classes', { method: 'POST', body: JSON.stringify(data) }); }
  updateClass(id, data) {
    return this._fetch(`/api/classes/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(data) });
  }
  deleteClass(id) { return this._fetch(`/api/classes/${encodeURIComponent(id)}`, { method: 'DELETE' }); }
  /** 👩‍🏫 Registrierte Lehrkraft per E-Mail als Teilnehmer eintragen (Fortbildung). */
  addClassTeacher(classId, email) {
    return this._fetch(`/api/classes/${encodeURIComponent(classId)}/teachers`, { method: 'POST', body: JSON.stringify({ email }) });
  }
  addClassStudent(classId, data) {
    return this._fetch(`/api/classes/${encodeURIComponent(classId)}/students`, { method: 'POST', body: JSON.stringify(data) });
  }
  updateClassStudent(classId, studentId, data) {
    return this._fetch(`/api/classes/${encodeURIComponent(classId)}/students/${encodeURIComponent(studentId)}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }
  deleteClassStudent(classId, studentId) {
    return this._fetch(`/api/classes/${encodeURIComponent(classId)}/students/${encodeURIComponent(studentId)}`, {
      method: 'DELETE',
    });
  }
  shareClass(classId, userIds) {
    return this._fetch(`/api/classes/${encodeURIComponent(classId)}/share`, { method: 'POST', body: JSON.stringify({ userIds }) });
  }
  getClassShares(classId) { return this._fetch(`/api/classes/${encodeURIComponent(classId)}/shares`); }
  getIncomingClassShares() { return this._fetch('/api/classes/shares/incoming'); }
  answerClassShare(shareId, accept) {
    return this._fetch(`/api/classes/shares/${encodeURIComponent(shareId)}/${accept ? 'accept' : 'decline'}`, { method: 'POST' });
  }
  getRollover() { return this._fetch('/api/classes/rollover'); }
  rollover(items) { return this._fetch('/api/classes/rollover', { method: 'POST', body: JSON.stringify({ items }) }); }
  /** Mehrere Klassen einlesen (Export des SchülerLernTools); `dryRun` liefert nur die Vorschau. */
  importClasses(data) {
    return this._fetch('/api/classes/import', { method: 'POST', body: JSON.stringify(data) });
  }
  /** Unbestätigten Eintrag mit einem Schüler der Klasse zusammenführen. */
  mergeClassStudent(classId, studentId, targetId) {
    return this._fetch(`/api/classes/${encodeURIComponent(classId)}/students/${encodeURIComponent(studentId)}/merge`, {
      method: 'POST',
      body: JSON.stringify({ targetId }),
    });
  }
  /** Neue PIN zum Weiterbearbeiten – der Schüler sieht sie beim nächsten Speichern. */
  newClassStudentPin(classId, studentId) {
    return this._fetch(`/api/classes/${encodeURIComponent(classId)}/students/${encodeURIComponent(studentId)}/pin`, { method: 'POST' });
  }
  /** Bearbeitungen der Schüler (Stift-Editor), Filter: { classId, linkId, moduleId }. */
  listWorks(filter = {}) {
    const q = new URLSearchParams(Object.entries(filter).filter(([, v]) => v));
    return this._fetch(`/api/work?${q}`);
  }
  getWork(id) { return this._fetch(`/api/work/${encodeURIComponent(id)}`); }
  /** Zweite Fassung einer Bearbeitung: act 'take' | 'discard' (views/work-compare.js). */
  decideWorkPrevious(id, act) { return this._fetch(`/api/work/${encodeURIComponent(id)}/previous`, { method: 'POST', body: JSON.stringify({ act }) }); }
  /** Zeichnungen mit Quelle (.odg in der Nextcloud) eines Lernthemas. */
  listDrawings(topicId) { return this._fetch(`/api/drawings?topicId=${encodeURIComponent(topicId)}`); }
  /** Geänderte .odg neu zeichnen lassen – `{ checked, updated: [...], failed: [...] }`. */
  syncDrawings(topicId, force = false) { return this._fetch('/api/drawings/sync', { method: 'POST', body: JSON.stringify({ topicId, force }) }); }
  async uploadDrawingOdg(id, file) {
    const form = new FormData();
    form.append('file', file);
    const token = this._auth.getToken();
    const res = await fetch(`/api/drawings/${encodeURIComponent(id)}/odg`, { method: 'POST', headers: token ? { Authorization: `Bearer ${token}` } : {}, body: form });
    return res.json().catch(() => ({ success: false, message: `HTTP ${res.status}` }));
  }
  /** Live-Ansicht einer Klasse: Schüler, Durchläufe der letzten Stunden, Stift-Aktivität. */
  getLiveClass(classId) { return this._fetch(`/api/live/class/${encodeURIComponent(classId)}`); }
  /** Klassenarbeiten (Versuche je Schüler), Filter: { classId, linkId }. */
  listExams(filter = {}) {
    const q = new URLSearchParams(Object.entries(filter).filter(([, v]) => v));
    return this._fetch(`/api/exams?${q}`);
  }
  setExamReentry(id, allow = true) {
    return this._fetch(`/api/exams/${encodeURIComponent(id)}/reentry`, { method: 'POST', body: JSON.stringify({ allow }) });
  }
  deleteWork(id) { return this._fetch(`/api/work/${encodeURIComponent(id)}`, { method: 'DELETE' }); }
  /** Schülerliste einlesen; `dryRun` liefert nur die Vorschau. */
  importClassStudents(classId, students, dryRun) {
    return this._fetch(`/api/classes/${encodeURIComponent(classId)}/import`, {
      method: 'POST',
      body: JSON.stringify({ students, dryRun }),
    });
  }

  // ---------- Themen-Links ----------
  getLinks() { return this._fetch('/api/links'); }
  getLink(id) { return this._fetch(`/api/links/${encodeURIComponent(id)}`); }
  createLink(data) { return this._fetch('/api/links', { method: 'POST', body: JSON.stringify(data) }); }
  updateLink(id, data) {
    return this._fetch(`/api/links/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(data) });
  }
  deleteLink(id) { return this._fetch(`/api/links/${encodeURIComponent(id)}`, { method: 'DELETE' }); }
  /** Stand einer Freigabe in ihre Klassenlinks übernehmen; ohne `classLinkIds` in alle. */
  syncClassLinks(ruleId, classLinkIds) {
    return this._fetch(`/api/links/${encodeURIComponent(ruleId)}/sync-class-links`, {
      method: 'POST',
      body: JSON.stringify({ classLinkIds }),
    });
  }
  /** Klassenlink aus einer Regel; `adoptTokens` übergibt deren alten Link an die Klasse. */
  createClassLink(ruleId, classId, adoptTokens = false) {
    return this._fetch(`/api/links/${encodeURIComponent(ruleId)}/class-link`, {
      method: 'POST',
      body: JSON.stringify({ classId, adoptTokens }),
    });
  }
  /** Quiz-Arena: Zeiten aus gemessenen Bearbeitungszeiten je Modul. */
  getArenaTimes(moduleIds) {
    return this._fetch('/api/links/arena-times', { method: 'POST', body: JSON.stringify({ moduleIds }) });
  }
  /** Quick-Link eines Lernthemas (`kind` 'topic') oder Notebook-Knotens ('node'): `{ exists:false }` ohne. */
  getQuickLink(kind, id) {
    return this._fetch(`/api/links/quick/${kind === 'node' ? 'node' : 'topic'}/${encodeURIComponent(id)}`);
  }
  /** Quick-Link erstellen bzw. Klassen anpassen – Klassen, aus denen Schüler wählen. */
  saveQuickLink(kind, id, classIds) {
    const url = kind === 'node'
      ? `/api/notebooks/nodes/${encodeURIComponent(id)}/quick`
      : `/api/links/quick/topic/${encodeURIComponent(id)}`;
    return this._fetch(url, { method: 'PUT', body: JSON.stringify({ classIds }) });
  }
  /** Klassenlink für ein ganzes Lernthema. */
  classLinkFromTopic(topicId, classId) {
    return this._fetch(`/api/links/from-topic/${encodeURIComponent(topicId)}`, {
      method: 'POST',
      body: JSON.stringify({ classId }),
    });
  }
  /** access: 'practice' (Link & QR) oder 'exam' (eigener Link der Klassenarbeit). */
  shareLink(id, regenerate = false, access = 'practice') {
    return this._fetch(`/api/links/${encodeURIComponent(id)}/share`, {
      method: 'POST',
      body: JSON.stringify({ regenerate, access }),
    });
  }
  revokeLink(id, access = 'practice') {
    return this._fetch(`/api/links/${encodeURIComponent(id)}/share?access=${encodeURIComponent(access)}`, { method: 'DELETE' });
  }
  /** Quiz-Arena: Leitungs-Link, Schüler-Link und QR-Code. */
  contestShareLink(id, regenerate = false) {
    return this._fetch(`/api/links/${encodeURIComponent(id)}/contest-share`, {
      method: 'POST',
      body: JSON.stringify({ regenerate }),
    });
  }

  // ---------- Lernbegleiter ----------
  getCompanion() { return this._fetch('/api/companion'); }
  saveMyCompanion(data) { return this._fetch('/api/companion/mine', { method: 'PUT', body: JSON.stringify(data) }); }
  saveSchoolCompanion(data) { return this._fetch('/api/companion/school', { method: 'PUT', body: JSON.stringify(data) }); }
  getCompanionColleagues() { return this._fetch('/api/companion/school/colleagues'); }

  // ---------- Quiz-Arena (öffentlich, ohne Anmeldung) ----------
  _publicPost(url, body) {
    return fetch(url, {
      method: 'POST',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {}),
    }).then((r) => r.json());
  }
  contestHost(hostToken, action, body) {
    return this._publicPost(`/api/public/contest/host/${encodeURIComponent(hostToken)}/${action}`, body);
  }
  contestJoin(token, body) {
    return this._publicPost(`/api/public/contest/${encodeURIComponent(token)}/join`, body);
  }
  contestAnswer(token, body) {
    return this._publicPost(`/api/public/contest/${encodeURIComponent(token)}/answer`, body);
  }

  submitPublicResult(data) {
    // Wackliges WLAN: nicht ewig warten – ohne Antwort geht das Ergebnis in die Warteschlange (views/quiz.js).
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 15000);
    return fetch('/api/public/results', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
      signal: ctrl.signal,
    }).then((r) => r.json()).finally(() => clearTimeout(t));
  }

  // ---------- Admin ----------
  getAllUsers() { return this._fetch('/api/admin/users'); }
  deleteUser(userId) { return this._fetch(`/api/admin/users/${userId}`, { method: 'DELETE' }); }
  createUser(data) { return this._fetch('/api/admin/users', { method: 'POST', body: JSON.stringify(data) }); }
  setUserRole(userId, role) {
    return this._fetch(`/api/admin/users/${userId}/role`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    });
  }
  resetUserPassword(userId, sendMail = true) {
    return this._fetch(`/api/admin/users/${userId}/reset-password`, { method: 'POST', body: JSON.stringify({ sendMail }) });
  }
  getAdminWhitelistBlacklist() { return this._fetch('/api/admin/whitelist-blacklist'); }
  saveAdminWhitelistBlacklist(data) {
    return this._fetch('/api/admin/whitelist-blacklist', { method: 'POST', body: JSON.stringify(data) });
  }

  // ---------- Notebooks (Book → Bereich → Abschnitt → Lernthema) ----------
  getNotebooks() { return this._fetch('/api/notebooks'); }

  // ---------- Planungsebene (views/planning.js) ----------
  getPlans() { return this._fetch('/api/plans'); }
  /** Pfad im Notizbuch, Klassen und Pläne eines Lernthemas bzw. Moduls (Kopfzeile des Editors). */
  getTopicUsage(topicId, moduleId) { return this._fetch(`/api/plans/usage/${encodeURIComponent(topicId)}${moduleId ? `?module=${encodeURIComponent(moduleId)}` : ''}`); }
  getPlanExpanded(id) { return this._fetch(`/api/plans/${encodeURIComponent(id)}/expanded`); }
  createPlanNode(body) { return this._fetch('/api/plans/nodes', { method: 'POST', body: JSON.stringify(body) }); }
  renamePlanNode(id, title) { return this._fetch(`/api/plans/nodes/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ title }) }); }
  deletePlanNode(id) { return this._fetch(`/api/plans/nodes/${encodeURIComponent(id)}`, { method: 'DELETE' }); }
  deletePlanEntry(id) { return this._fetch(`/api/plans/entries/${encodeURIComponent(id)}`, { method: 'DELETE' }); }
  /** `{ type: 'node'|'entry', id, parentId, index? }` */
  movePlanItem(body) { return this._fetch('/api/plans/move', { method: 'POST', body: JSON.stringify(body) }); }
  /** `{ parentId, index?, items: [{ type: 'topic'|'nbnode'|'plan', id }] }` → `{ added, present }` */
  addToPlan(body) { return this._fetch('/api/plans/add', { method: 'POST', body: JSON.stringify(body) }); }
  /** Klasse folgt dem Plan (`planId`) bzw. keinem (null) → `{ planId, added, present, notReleased }`. */
  /** `on: false` – Inhalte des Plans kommen ausgeschaltet ins Klassennotizbuch. */
  /** 🗂 Klassennotizbuch in die Planung: `{ parentId, items }` oder `{ newPlan: { title, folderId }, follow }`. */
  classbookToPlan(classId, body) { return this._fetch(`/api/classbook/${encodeURIComponent(classId)}/to-plan`, { method: 'POST', body: JSON.stringify(body) }); }
  setClassPlan(classId, planId, on = true) { return this._fetch(`/api/classbook/${encodeURIComponent(classId)}/plan`, { method: 'POST', body: JSON.stringify({ planId, on }) }); }
  createNotebookNode(kind, title, parentId = null) {
    return this._fetch('/api/notebooks/nodes', { method: 'POST', body: JSON.stringify({ kind, title, parentId }) });
  }
  /** changes: { title?, tagIds? } – Tags vererben sich auf alle Lernthemen darunter. */
  updateNotebookNode(id, changes) {
    return this._fetch(`/api/notebooks/nodes/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(changes) });
  }
  deleteNotebookNode(id) {
    return this._fetch(`/api/notebooks/nodes/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }
  /** type 'node' | 'topic' | 'link'; parentId null = oben bzw. „Unsortiert“; index = Position (leer = ans Ende). */
  moveInNotebook(type, id, parentId, index = null) {
    return this._fetch('/api/notebooks/move', { method: 'POST', body: JSON.stringify({ type, id, parentId, index }) });
  }
  /** Hoch- oder runterstufen: kind 'area' | 'section' | 'book'. */
  convertNotebookNode(id, kind) {
    return this._fetch(`/api/notebooks/nodes/${encodeURIComponent(id)}/convert`, { method: 'POST', body: JSON.stringify({ kind }) });
  }
  /** Bereich darüber einfügen: neuer Bereich an der Stelle des Knotens, der Knoten kommt hinein. */
  wrapNotebookNode(id, title) {
    return this._fetch(`/api/notebooks/nodes/${encodeURIComponent(id)}/wrap`, { method: 'POST', body: JSON.stringify({ title }) });
  }
  copyNotebookNode(id) {
    return this._fetch(`/api/notebooks/nodes/${encodeURIComponent(id)}/copy`, { method: 'POST' });
  }
  /** 🔗 Link auf ein eigenes Lernthema an einer weiteren Stelle (nodeId null = Unsortiert). */
  createNotebookLink(topicId, nodeId, index = null) {
    return this._fetch(`/api/notebooks/topics/${encodeURIComponent(topicId)}/links`, { method: 'POST', body: JSON.stringify({ nodeId, index }) });
  }
  removeNotebookLink(linkId) {
    return this._fetch(`/api/notebooks/links/${encodeURIComponent(linkId)}`, { method: 'DELETE' });
  }
  /** Verbindung lösen: an der Stelle des Links eine eigene Kopie. */
  detachNotebookLink(linkId) {
    return this._fetch(`/api/notebooks/links/${encodeURIComponent(linkId)}/detach`, { method: 'POST' });
  }
  copyTopicInNotebook(topicId) {
    return this._fetch(`/api/notebooks/topics/${encodeURIComponent(topicId)}/copy`, { method: 'POST' });
  }
  setNotebookNodeSelected(id, selected) {
    return this._fetch(`/api/notebooks/nodes/${encodeURIComponent(id)}/selected`, { method: 'POST', body: JSON.stringify({ selected }) });
  }
  classLinkFromNotebookNode(id, classId) {
    return this._fetch(`/api/notebooks/nodes/${encodeURIComponent(id)}/quick-link`, { method: 'POST', body: JSON.stringify({ classId }) });
  }
  /** Reparatur: Plätze im „Erworben“-Book neu nach der Erwerbs-Reihenfolge sortieren. */
  resyncAcquiredOrder() {
    return this._fetch('/api/notebooks/resync-acquired-order', { method: 'POST' });
  }
  exportNotebookNode(id) {
    return this._download(`/api/notebooks/nodes/${encodeURIComponent(id)}/export`, 'notebook.zip');
  }
  /** Dokumente darunter als Kurs für den Arbeitsblatt-Generator. */
  exportCourse(id) {
    return this._download(`/api/notebooks/nodes/${encodeURIComponent(id)}/course-export`, 'kurs.zip');
  }
  /** Skript (Kompendium) aller Arbeitsblätter unter einem Ordner. */
  async docScript(nodeId, output, quizzes = 'print') {
    const token = this._auth.getToken();
    const res = await fetch(`/api/worksheets/script/${encodeURIComponent(nodeId)}/${output}?quizzes=${quizzes === 'qr' ? 'qr' : 'print'}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).message || `HTTP ${res.status}`);
    const disposition = res.headers.get('Content-Disposition') || '';
    const star = /filename\*=UTF-8''([^;]+)/i.exec(disposition);
    let warnings = [];
    try { warnings = JSON.parse(decodeURIComponent(res.headers.get('X-Worksheet-Warnings') || '[]')); } catch (_) { /* ohne */ }
    return { blob: await res.blob(), name: star ? decodeURIComponent(star[1]) : `Skript.${output.endsWith('pdf') ? 'pdf' : 'odt'}`, warnings };
  }
  /** Nextcloud-Abbild der Dokumente: Stand bzw. jetzt abgleichen. */
  getDocMirror() { return this._fetch('/api/worksheets/mirror'); }
  // Vorlagen für den Druck von Dokumenten
  listDocTemplates() { return this._fetch('/api/worksheets/templates'); }
  async uploadDocTemplate(file, { name, kind, scope }) {
    const form = new FormData();
    form.append('file', file);
    form.append('name', name || '');
    form.append('kind', kind);
    form.append('scope', scope || 'own');
    return this._sendDocTemplate('/api/worksheets/templates', form);
  }
  /** Datei einer Vorlage ersetzen – Auswahl an Dokumenten und Ordnern bleibt. */
  async replaceDocTemplate(id, file) {
    const form = new FormData();
    form.append('file', file);
    return this._sendDocTemplate(`/api/worksheets/templates/${encodeURIComponent(id)}/file`, form);
  }
  async _sendDocTemplate(url, form) {
    const token = this._auth.getToken();
    const res = await fetch(url, { method: 'POST', headers: token ? { Authorization: `Bearer ${token}` } : {}, body: form });
    return res.json().catch(() => ({ message: `HTTP ${res.status}` }));
  }
  setDocTemplateDefault(id, on) {
    return this._fetch(`/api/worksheets/templates/${encodeURIComponent(id)}/default`, { method: 'POST', body: JSON.stringify({ on }) });
  }
  deleteDocTemplate(id) { return this._fetch(`/api/worksheets/templates/${encodeURIComponent(id)}`, { method: 'DELETE' }); }
  async docTemplateSample(id) {
    const token = this._auth.getToken();
    const res = await fetch(`/api/worksheets/templates/${encodeURIComponent(id)}/sample`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).message || `HTTP ${res.status}`);
    return res.blob();
  }
  getDocPromptContext(nodeId) { return this._fetch(`/api/worksheets/prompt-context${nodeId ? `?nodeId=${encodeURIComponent(nodeId)}` : ''}`); }
  getDocPromptExamples(ids) { return this._fetch(`/api/worksheets/prompt-examples?ids=${encodeURIComponent(ids.join(','))}`); }
  syncDocMirror() { return this._fetch('/api/worksheets/mirror/sync', { method: 'POST' }); }
  /** Dokument-Einstellungen eines Ordners (Kurs, Titelmuster, Nummerierung, KI-Vorgaben). */
  updateDocSettings(id, settings) {
    return this._fetch(`/api/notebooks/nodes/${encodeURIComponent(id)}/doc-settings`, { method: 'PATCH', body: JSON.stringify(settings) });
  }
  /** 🔢 Nummern unter einem Ordner zur Probe (`mode`: tree | flat | off | inherit) – ohne zu speichern. */
  numberingPreview(id, mode) {
    return this._fetch(`/api/notebooks/nodes/${encodeURIComponent(id)}/numbering-preview?mode=${encodeURIComponent(mode)}`);
  }
  /** Notebook-Datei (ZIP) einlesen, in parentId (leer = oben). */
  async importNotebook(file, parentId = null) {
    const formData = new FormData();
    formData.append('file', file);
    if (parentId) formData.append('parentId', parentId);
    const token = this._auth.getToken();
    const res = await fetch('/api/notebooks/import', {
      method: 'POST', headers: token ? { Authorization: `Bearer ${token}` } : {}, body: formData,
    });
    return res.json();
  }
  // ---------- Entwürfe des Modul-Editors ----------
  listDrafts(topicId) { return this._fetch(`/api/drafts${topicId ? `?topicId=${encodeURIComponent(topicId)}` : ''}`); }
  getDraft(key) { return this._fetch(`/api/drafts/${encodeURIComponent(key)}`); }
  /** body: { topicId, moduleId, data }; keepalive für das Schließen des Tabs (nur kleine Entwürfe). */
  saveDraft(key, body, keepalive = false) {
    return this._fetch(`/api/drafts/${encodeURIComponent(key)}`, { method: 'PUT', body: JSON.stringify(body), keepalive });
  }
  deleteDraft(key) { return this._fetch(`/api/drafts/${encodeURIComponent(key)}`, { method: 'DELETE' }); }

  // ---------- Topics ----------
  getTopics() { return this._fetch('/api/topics'); }
  saveTopic(topicData, isUpdate = false) {
    if (isUpdate && topicData.id) {
      return this._fetch(`/api/topics/${encodeURIComponent(topicData.id)}`, { method: 'PATCH', body: JSON.stringify(topicData) });
    }
    return this._fetch('/api/topics', { method: 'POST', body: JSON.stringify(topicData) });
  }
  deleteTopic(topicId) {
    return this._fetch(`/api/topics/${topicId}`, { method: 'DELETE' });
  }
  toggleTopicSelection(topicId, selected) {
    return this._fetch(`/api/topics/${encodeURIComponent(topicId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ selected }),
    });
  }
  /** Themen, die ich in eigenen Links verwenden darf (eigene + mit Nutzungsrecht). */
  getUsableTopics() { return this._fetch('/api/topics/usable'); }
  /** Kollegen für die Zielgruppe eines Shop-Angebots. */
  getColleagues() { return this._fetch('/api/topics/colleagues'); }
  /** Lehrkraft (auch anderer Schulen) über die genaue E-Mail-Adresse. */
  lookupColleague(email) { return this._fetch(`/api/topics/colleagues/lookup?email=${encodeURIComponent(email)}`); }
  /** Themen, auf die ich ein Nutzungsrecht aus dem Shop habe. */
  getGrantedTopics() { return this._fetch('/api/topics/granted'); }
  /** Ein Thema mit Nutzungsrecht samt sichtbaren Modulen nur zum Ansehen holen. */
  getSharedTopicView(topicId) {
    return this._fetch(`/api/topics/${encodeURIComponent(topicId)}/shared-view`);
  }

  // ---------- Lernmodule-Shop ----------
  getShopOffers() { return this._fetch('/api/shop/offers'); }
  /** 👁 Modul aus einem Angebot ansehen, ohne es zu übernehmen. */
  previewShopModule(offerId, moduleId) {
    return this._fetch(`/api/shop/offers/${encodeURIComponent(offerId)}/modules/${encodeURIComponent(moduleId)}/preview`);
  }
  getMyOffers() { return this._fetch('/api/shop/my-offers'); }
  /** Buchungen des früheren Punktekontos (bis Oktober 2026). */
  getPointsHistory() { return this._fetch('/api/shop/points'); }

  // ---------- Kategorien (Fach, Bildungsstufe) ----------
  getCategories() { return this._fetch('/api/categories'); }
  getCategoryUsage() { return this._fetch('/api/categories/usage'); }
  /** { parentId, label } – Admin auch { facet, label } ganz oben. */
  proposeCategory(body) { return this._fetch('/api/categories', { method: 'POST', body: JSON.stringify(body) }); }
  /** Admin: { label?, status?: 'active' | 'hidden' } */
  updateCategory(id, body) { return this._fetch(`/api/categories/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(body) }); }
  mergeCategory(id, into) { return this._fetch(`/api/categories/${encodeURIComponent(id)}/merge`, { method: 'POST', body: JSON.stringify({ into }) }); }
  deleteCategory(id) { return this._fetch(`/api/categories/${encodeURIComponent(id)}`, { method: 'DELETE' }); }

  // ---------- Testschüler (docs/klassen-und-schuljahr.md) ----------
  getTestStudent() { return this._fetch('/api/classes/test-student'); }
  saveTestStudent(body) { return this._fetch('/api/classes/test-student', { method: 'PUT', body: JSON.stringify(body) }); }
  removeTestStudent() { return this._fetch('/api/classes/test-student', { method: 'DELETE' }); }

  // ---------- Inhalte übergeben (docs/uebergabe.md) ----------
  getHandovers() { return this._fetch('/api/handovers'); }
  requestHandover(body) { return this._fetch('/api/handovers', { method: 'POST', body: JSON.stringify(body) }); }
  acceptHandover(id) { return this._fetch(`/api/handovers/${encodeURIComponent(id)}/accept`, { method: 'POST' }); }
  declineHandover(id) { return this._fetch(`/api/handovers/${encodeURIComponent(id)}/decline`, { method: 'POST' }); }
  withdrawHandover(id) { return this._fetch(`/api/handovers/${encodeURIComponent(id)}`, { method: 'DELETE' }); }

  // ---------- Eigenes Konto auf anderen Servern (docs/uebergabe.md) ----------
  getAccountLinks() { return this._fetch('/api/federation/links'); }
  createLinkCode(peerId) { return this._fetch('/api/federation/links/code', { method: 'POST', body: JSON.stringify({ peerId }) }); }
  enterLinkCode(peerId, code) { return this._fetch('/api/federation/links', { method: 'POST', body: JSON.stringify({ peerId, code }) }); }
  syncAccountLink(id) { return this._fetch(`/api/federation/links/${encodeURIComponent(id)}/sync`, { method: 'POST' }); }
  updateAccountLink(id, body) { return this._fetch(`/api/federation/links/${encodeURIComponent(id)}`, { method: 'POST', body: JSON.stringify(body) }); }
  unlinkAccount(id) { return this._fetch(`/api/federation/links/${encodeURIComponent(id)}`, { method: 'DELETE' }); }

  // ---------- Nextcloud der Lehrkraft (Bilder) ----------
  getNextcloud() { return this._fetch('/api/nextcloud'); }
  saveNextcloud(body) { return this._fetch('/api/nextcloud', { method: 'POST', body: JSON.stringify(body) }); }
  verifyNextcloud() { return this._fetch('/api/nextcloud/verify', { method: 'POST' }); }
  disconnectNextcloud(force = false) { return this._fetch(`/api/nextcloud${force ? '?force=1' : ''}`, { method: 'DELETE' }); }
  getNextcloudUsage() { return this._fetch('/api/nextcloud/usage'); }
  returnNextcloudImages(items) { return this._fetch('/api/nextcloud/return', { method: 'POST', body: JSON.stringify({ items }) }); }
  moveNextcloud(body) { return this._fetch('/api/nextcloud/move', { method: 'POST', body: JSON.stringify(body) }); }
  handOverNextcloud() { return this._fetch('/api/nextcloud/hand-over', { method: 'POST' }); }
  // Nextcloud der Schule (Schuladmin)
  // server = true: Nextcloud des Servers (Admin) statt der der Schule – gleiche Endpunkte.
  getSchoolNextcloud(server = false) { return this._fetch(sharedNc(server)); }
  connectSchoolNextcloud(body, server = false) { return this._fetch(sharedNc(server), { method: 'POST', body: JSON.stringify(body) }); }
  disconnectSchoolNextcloud(force = false, server = false) { return this._fetch(`${sharedNc(server)}${force ? '?force=1' : ''}`, { method: 'DELETE' }); }
  getSchoolNextcloudFolders(server = false) { return this._fetch(`${sharedNc(server)}/folders`); }
  removeSchoolNextcloudFolder(folder, server = false) { return this._fetch(`${sharedNc(server)}/folders/${encodeURIComponent(folder)}`, { method: 'DELETE' }); }
  moveSchoolNextcloud(body, server = false) { return this._fetch(`${sharedNc(server)}/move`, { method: 'POST', body: JSON.stringify(body) }); }
  listNextcloudImages({ folder, topicId } = {}) {
    const q = new URLSearchParams();
    if (folder) q.set('folder', folder);
    if (topicId) q.set('topicId', topicId);
    return this._fetch(`/api/nextcloud/images?${q}`);
  }
  saveNextcloudBackup(body) { return this._fetch('/api/nextcloud/backup', { method: 'POST', body: JSON.stringify(body) }); }
  runNextcloudBackup() { return this._fetch('/api/nextcloud/backup/run', { method: 'POST' }); }
  getNextcloudMigration() { return this._fetch('/api/nextcloud/migrate'); }
  getImageQuota() { return this._fetch('/api/nextcloud/quota'); }
  getImageQuotaSettings() { return this._fetch('/api/nextcloud/quota-settings'); }
  saveImageQuotaSettings(body) { return this._fetch('/api/nextcloud/quota-settings', { method: 'POST', body: JSON.stringify(body) }); }
  migrateNextcloudTopic(topicId) { return this._fetch('/api/nextcloud/migrate', { method: 'POST', body: JSON.stringify({ topicId }) }); }
  /** `extra`: { folder, name, replace } – Ordner statt Thema, Dateiname, gleichnamiges ersetzen. */
  async uploadNextcloudImage(file, topicId, extra = {}) {
    const form = new FormData();
    form.append('file', file);
    if (topicId) form.append('topicId', topicId);
    if (extra.folder) form.append('folder', extra.folder);
    if (extra.name) form.append('name', extra.name);
    if (extra.replace) form.append('replace', 'true');
    const token = this._auth.getToken();
    try {
      const res = await fetch('/api/nextcloud/images', { method: 'POST', headers: token ? { Authorization: `Bearer ${token}` } : {}, body: form });
      return await res.json();
    } catch (err) {
      return { success: false, message: err.message };
    }
  }

  /** Anhang (Modultyp „Anhang“) in den Ordner des Themas – `{ success, url, name, size, type }`. */
  async uploadNextcloudAttachment(file, topicId) {
    const form = new FormData();
    form.append('file', file);
    if (topicId) form.append('topicId', topicId);
    const token = this._auth.getToken();
    try {
      const res = await fetch('/api/nextcloud/attachments', { method: 'POST', headers: token ? { Authorization: `Bearer ${token}` } : {}, body: form });
      if (res.status === 413) return { success: false, message: 'Die Datei ist größer als 50 MB.' };
      return await res.json();
    } catch (err) {
      return { success: false, message: err.message };
    }
  }

  // ---------- GitHub-Backup der eigenen Inhalte ----------
  getGithubBackup() { return this._fetch('/api/github-backup'); }
  saveGithubBackup(body) { return this._fetch('/api/github-backup', { method: 'POST', body: JSON.stringify(body) }); }
  disconnectGithubBackup() { return this._fetch('/api/github-backup', { method: 'DELETE' }); }
  testGithubBackup() { return this._fetch('/api/github-backup/test', { method: 'POST' }); }
  runGithubBackup() { return this._fetch('/api/github-backup/run', { method: 'POST' }); }

  // ---------- Zeitbeschränkte KI-Schnittstelle (src/ai-bridge) ----------
  createAiBridgeSession(body) {
    return this._fetch('/api/ai-bridge/sessions', { method: 'POST', body: JSON.stringify({ ...body, baseUrl: window.location.origin }) });
  }
  getAiBridgeSessions() { return this._fetch('/api/ai-bridge/sessions'); }
  extendAiBridgeSession(id, minutes) {
    return this._fetch(`/api/ai-bridge/sessions/${encodeURIComponent(id)}/extend`, { method: 'POST', body: JSON.stringify({ minutes }) });
  }
  revokeAiBridgeSession(id) { return this._fetch(`/api/ai-bridge/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' }); }
  rollbackAiBridgeSession(id) { return this._fetch(`/api/ai-bridge/sessions/${encodeURIComponent(id)}/rollback`, { method: 'POST' }); }
  /** Dauerhaften KI-Zugang einschalten (Minuten). */
  activateAiBridgeSession(id, minutes) {
    return this._fetch(`/api/ai-bridge/sessions/${encodeURIComponent(id)}/activate`, { method: 'POST', body: JSON.stringify({ minutes }) });
  }
  /** Offene KI-Änderung annehmen bzw. ablehnen (`force`: trotz eigener Änderungen seitdem). */
  acceptAiBridgeRun(id, runId) {
    return this._fetch(`/api/ai-bridge/sessions/${encodeURIComponent(id)}/runs/${encodeURIComponent(runId)}/accept`, { method: 'POST' });
  }
  rejectAiBridgeRun(id, runId, force = false) {
    return this._fetch(`/api/ai-bridge/sessions/${encodeURIComponent(id)}/runs/${encodeURIComponent(runId)}/reject`, { method: 'POST', body: JSON.stringify({ force }) });
  }
  runAiBridgeBatch(id, body) {
    return this._fetch(`/api/ai-bridge/sessions/${encodeURIComponent(id)}/batch`, { method: 'POST', body: JSON.stringify(body) });
  }
  getAiBridgeConnections() { return this._fetch('/api/ai-bridge/connections'); }
  /** Was die verbundenen KIs dürfen (Books, Pläne, Rechte) – dauerhafter Zugang. */
  updateAiBridgeScope(body) { return this._fetch('/api/ai-bridge/persistent/scope', { method: 'PATCH', body: JSON.stringify(body) }); }
  disconnectAiBridgeConnection(id) { return this._fetch(`/api/ai-bridge/connections/${encodeURIComponent(id)}`, { method: 'DELETE' }); }
  listGithubBackupFiles() { return this._fetch('/api/github-backup/files'); }
  getGithubBackupVersions(path) { return this._fetch(`/api/github-backup/versions?path=${encodeURIComponent(path)}`); }
  previewGithubBackup(path, ref) {
    return this._fetch(`/api/github-backup/preview?path=${encodeURIComponent(path)}${ref ? `&ref=${encodeURIComponent(ref)}` : ''}`);
  }
  restoreGithubBackup(body) { return this._fetch('/api/github-backup/restore', { method: 'POST', body: JSON.stringify(body) }); }
  getGithubBackupAllowed() { return this._fetch('/api/github-backup/admin'); }
  setGithubBackupAllowed(allowed) { return this._fetch('/api/github-backup/admin', { method: 'POST', body: JSON.stringify({ allowed }) }); }

  // ---------- Vernetzung (docs/vernetzung.md) ----------
  getRemoteOffers() { return this._fetch('/api/federation/offers'); }
  copyRemoteOffer(peerId, offerId) {
    return this._fetch(`/api/federation/offers/${encodeURIComponent(peerId)}/${encodeURIComponent(offerId)}/copy`, { method: 'POST' });
  }
  getFederation() { return this._fetch('/api/admin/federation'); }
  saveFederationSettings(body) { return this._fetch('/api/admin/federation/settings', { method: 'POST', body: JSON.stringify(body) }); }
  requestPeer(url) { return this._fetch('/api/admin/federation/peers', { method: 'POST', body: JSON.stringify({ url }) }); }
  peerAction(id, action) { return this._fetch(`/api/admin/federation/peers/${encodeURIComponent(id)}/${action}`, { method: 'POST' }); }

  // ---------- Nutzung und Bewertung ----------
  getMyImpact() { return this._fetch('/api/impact/mine'); }
  getCreatorImpact(userId) { return this._fetch(`/api/impact/creators/${encodeURIComponent(userId)}`); }
  getFeedback(topicId) { return this._fetch(`/api/impact/feedback/${encodeURIComponent(topicId)}`); }
  /** body: { stars: 1–5 | null, thanks, comment } – alles leer löscht die Rückmeldung. */
  saveFeedback(topicId, body) {
    return this._fetch(`/api/impact/feedback/${encodeURIComponent(topicId)}`, { method: 'POST', body: JSON.stringify(body) });
  }
  /**
   * Zustand des Anbieten-Dialogs. target: { type: 'topic'|'node'|'modules', id } –
   * bei einer neuen Auswahl { type: 'modules', moduleIds }.
   */
  getOfferState(target) {
    const q = new URLSearchParams({ type: target.type });
    if (target.id) q.set('id', target.id);
    if (target.moduleIds?.length) q.set('moduleIds', target.moduleIds.join(','));
    return this._fetch(`/api/shop/offer-state?${q}`);
  }
  /** body: { type, topicId|nodeId|moduleIds, offerId?, title?, allowCopy, allowUse, audience, includeForeign, active } */
  saveOffer(body) {
    return this._fetch('/api/shop/offers', { method: 'POST', body: JSON.stringify(body) });
  }
  withdrawOffer(offerId) {
    return this._fetch(`/api/shop/offers/${encodeURIComponent(offerId)}`, { method: 'DELETE' });
  }
  /** mode: 'copy' | 'use' */
  grantToCopy(grantId, topicId) {
    return this._fetch(`/api/shop/grants/${encodeURIComponent(grantId)}/copy`, { method: 'POST', body: JSON.stringify({ topicId }) });
  }

  acquireOffer(offerId, mode) {
    return this._fetch(`/api/shop/offers/${encodeURIComponent(offerId)}/acquire`, {
      method: 'POST',
      body: JSON.stringify({ mode }),
    });
  }
  /** Nutzungsrecht zurückgeben (eigenes) bzw. entziehen (als Anbieter). */
  revokeGrant(grantId) {
    return this._fetch(`/api/shop/grants/${encodeURIComponent(grantId)}`, { method: 'DELETE' });
  }

  // ---------- Konto ----------
  /** E-Mail-Adresse ändern; bei bestehender Adresse mit `targetPassword` zusammenführen. */
  changeEmail(newEmail, password, targetPassword) {
    return this._fetch('/api/auth/change-email', {
      method: 'POST',
      body: JSON.stringify({ newEmail, password, targetPassword }),
    });
  }

  // ---------- Admin: HTML-Apps (docs/html-apps.md) ----------
  // Sicherung in die Nextcloud (src/sicherung): draußen geänderte .zlm
  getSicherungChanged() { return this._fetch('/api/nextcloud/sicherung/changed'); }
  // GoodNotes-Heft je Lernthema (src/worksheets/goodnotes.service.ts)
  // `node`: Heft eines Abschnitts oder Bereichs (alle Dokumente darunter)
  downloadGoodnotes(topicId, solution = false, node = false) {
    return this._download(`/api/worksheets/goodnotes/${node ? 'node/' : ''}${encodeURIComponent(topicId)}${solution ? '?solution=1' : ''}`, 'Heft.pdf');
  }
  goodnotesLink(topicId, node = false) { return this._fetch(`/api/worksheets/goodnotes/${node ? 'node/' : ''}${encodeURIComponent(topicId)}/link`); }
  // Kurzlinks /k/<code> (src/short-links)
  getShortLinks() { return this._fetch('/api/short-links'); }
  createShortLink(url, title) { return this._fetch('/api/short-links', { method: 'POST', body: JSON.stringify({ url, title }) }); }
  updateShortLink(id, patch) { return this._fetch(`/api/short-links/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(patch) }); }
  shortLinkQr(id) { return this._fetch(`/api/short-links/${encodeURIComponent(id)}/qr`); }
  deleteShortLink(id) { return this._fetch(`/api/short-links/${encodeURIComponent(id)}`, { method: 'DELETE' }); }
  goodnotesToNextcloud(topicId, node = false) { return this._fetch(`/api/worksheets/goodnotes/${node ? 'node/' : ''}${encodeURIComponent(topicId)}/nextcloud`, { method: 'POST' }); }
  compareSicherung(key) { return this._fetch(`/api/nextcloud/sicherung/compare?key=${encodeURIComponent(key)}`); }
  takeOverSicherung(key) { return this._fetch('/api/nextcloud/sicherung/take-over', { method: 'POST', body: JSON.stringify({ key }) }); }
  getSicherungTree() { return this._fetch('/api/nextcloud/sicherung/tree'); }
  restoreSicherung(path) { return this._fetch('/api/nextcloud/sicherung/restore', { method: 'POST', body: JSON.stringify({ path }) }); }
  discardSicherung(key) { return this._fetch('/api/nextcloud/sicherung/discard', { method: 'POST', body: JSON.stringify({ key }) }); }
  /** HTML-App hochladen → `{ fileId, manifest, size, sha }` (geprüft wie im Editor). */
  uploadHtmlApp(html) { return this._fetch('/api/html-apps', { method: 'POST', body: JSON.stringify({ html }) }); }
  getAdminHtmlApps() { return this._fetch('/api/admin/html-apps'); }
  getAdminHtmlAppSource(id) { return this._fetch(`/api/admin/html-apps/${encodeURIComponent(id)}/source`); }
  setHtmlAppBlocked(id, blocked) {
    return this._fetch(`/api/admin/html-apps/${encodeURIComponent(id)}/shop`, { method: 'PUT', body: JSON.stringify({ blocked }) });
  }

  // ---------- Admin: Funktionen in Entwicklung (src/features) ----------
  getFeatures() { return this._fetch('/api/admin/features'); }
  setFeatureMode(feature, mode) {
    return this._fetch('/api/admin/features/mode', { method: 'POST', body: JSON.stringify({ feature, mode }) });
  }
  docMigrationOverview() { return this._fetch('/api/admin/doc-migration'); }
  docMigrationPage(offset) { return this._fetch(`/api/admin/doc-migration/modules?offset=${Number(offset) || 0}`); }
  docMigrationApply(items) { return this._fetch('/api/admin/doc-migration/apply', { method: 'POST', body: JSON.stringify({ items }) }); }
  docMigrationRollback() { return this._fetch('/api/admin/doc-migration/rollback', { method: 'POST' }); }
  setUserFeature(userId, feature, enabled) {
    return this._fetch(`/api/admin/features/users/${encodeURIComponent(userId)}`, {
      method: 'POST', body: JSON.stringify({ feature, enabled }),
    });
  }

  // ---------- Admin: Shop & Sicherheit ----------
  reactivateUser(userId) {
    return this._fetch(`/api/admin/users/${encodeURIComponent(userId)}/reactivate`, { method: 'POST' });
  }
  getImpactSettings() { return this._fetch('/api/admin/impact-settings'); }
  saveImpactSettings(body) {
    return this._fetch('/api/admin/impact-settings', { method: 'POST', body: JSON.stringify(body) });
  }
  getMasterKeyStatus() { return this._fetch('/api/admin/master-key'); }
  /** creds: { password, code } – erneute Bestätigung für heikle Aktionen. */
  setMasterKey(masterKey, creds) {
    return this._fetch('/api/admin/master-key', { method: 'POST', body: JSON.stringify({ masterKey, ...creds }) });
  }
  downloadBackup(creds) {
    return this._download('/api/admin/backup', `lernmodule-backup-${new Date().toISOString().slice(0, 10)}.lmbak`,
      { method: 'POST', body: JSON.stringify(creds || {}) });
  }
  // ---------- Hilfe ----------
  getHelpOverview() { return this._fetch('/api/help'); }
  getHelpPage(name) { return this._fetch(`/api/help/${encodeURIComponent(name)}`); }

  getCloudBackup() { return this._fetch('/api/admin/cloud-backup'); }
  saveCloudBackup(body) {
    return this._fetch('/api/admin/cloud-backup', { method: 'POST', body: JSON.stringify(body) });
  }
  testCloudBackup() { return this._fetch('/api/admin/cloud-backup/test', { method: 'POST' }); }
  runCloudBackup() { return this._fetch('/api/admin/cloud-backup/run', { method: 'POST' }); }
  listCloudBackups() { return this._fetch('/api/admin/cloud-backup/files'); }
  restoreCloudBackup(name, creds) {
    return this._fetch('/api/admin/cloud-backup/restore', { method: 'POST', body: JSON.stringify({ name, ...creds }) });
  }

  /** Mappen auflösen (Admin): Vorschau ändert nichts, Ausführen braucht Passwort (und Code). */
  previewMappen() { return this._fetch('/api/admin/mappen/preview'); }
  runMappen(creds) {
    return this._fetch('/api/admin/mappen/run', { method: 'POST', body: JSON.stringify({ ...creds }) });
  }

  /** Fragt nach einer Backup-Datei und spielt sie ein. Liefert null bei Abbruch. */
  restoreBackup(creds) {
    return this._pickAndUpload('.lmbak', '/api/admin/restore', { password: creds?.password || '', code: creds?.code || '' });
  }

  /**
   * Lädt eine Datei mit Anmeldung herunter. Der Dateiname kommt vom Server;
   * `fallbackName` gilt nur, wenn er fehlt.
   */
  async _download(url, fallbackName, opts = {}) {
    const token = this._auth.getToken();
    const headers = { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(opts.body ? { 'Content-Type': 'application/json' } : {}) };
    const res = await fetch(url, { ...opts, headers, cache: 'no-store' });
    if (!res.ok) {
      let message = 'Download fehlgeschlagen.';
      try { message = (await res.json()).message || message; } catch (_) {}
      return { success: false, error: message };
    }
    const disposition = res.headers.get('Content-Disposition') || '';
    const star = /filename\*=UTF-8''([^;]+)/i.exec(disposition);
    const plain = /filename="([^"]+)"/i.exec(disposition);
    const name = star ? decodeURIComponent(star[1]) : plain ? plain[1] : fallbackName;
    downloadBlob(await res.blob(), name);
    // Bericht des Servers (z. B. beim Moodle-Export: Übersprungenes)
    let report = null;
    try { report = JSON.parse(decodeURIComponent(res.headers.get('X-Export-Report') || '')); } catch (_) {}
    return { success: true, ...(report || {}) };
  }

  _pickAndUpload(accept, url, extra = {}) {
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = accept;
      input.onchange = async (e) => {
        const file = e.target.files[0];
        if (!file) return resolve(null);
        const formData = new FormData();
        formData.append('file', file);
        for (const [k, v] of Object.entries(extra)) formData.append(k, v);
        const token = this._auth.getToken();
        try {
          const res = await fetch(url, {
            method: 'POST',
            headers: token ? { Authorization: `Bearer ${token}` } : {},
            body: formData,
          });
          resolve(await res.json());
        } catch (err) {
          resolve({ success: false, message: err.message });
        }
      };
      input.click();
    });
  }

  // ---------- Benutzerliste als Tabelle (.ods) ----------

  /** Lädt die Benutzertabelle herunter. Enthält keine Passwörter. */
  async exportUsersOds() {
    const token = this._auth.getToken();
    const res = await fetch('/api/admin/users/export.ods', {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) throw new Error('Export fehlgeschlagen.');
    const blob = await res.blob();
    downloadBlob(blob, `benutzer-${new Date().toISOString().slice(0, 10)}.ods`);
    return { success: true };
  }

  /** Lädt eine .ods hoch und liefert den Bericht samt Zugangsdaten-Datei. */
  importUsersOds() {
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.ods';
      input.onchange = async (e) => {
        const file = e.target.files[0];
        if (!file) return resolve(null);
        const formData = new FormData();
        formData.append('file', file);
        const token = this._auth.getToken();
        try {
          const res = await fetch('/api/admin/users/import', {
            method: 'POST',
            headers: token ? { Authorization: `Bearer ${token}` } : {},
            body: formData,
          });
          resolve(await res.json());
        } catch (err) {
          resolve({ message: err.message });
        }
      };
      input.click();
    });
  }

  // ---------- Lehrergruppen (Fachschaften) ----------
  /** Lesen darf jede Lehrkraft – der Freigabe-Dialog braucht die Namen. */
  getGroups() { return this._fetch('/api/groups'); }
  createGroup(body) {
    return this._fetch('/api/groups', { method: 'POST', body: JSON.stringify(body) });
  }
  updateGroup(id, body) {
    return this._fetch(`/api/groups/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(body) });
  }
  deleteGroup(id) {
    return this._fetch(`/api/groups/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  // ---------- Schulen (Hauptadmin) ----------
  getSchools() { return this._fetch('/api/admin/schools'); }
  createSchool(body) {
    return this._fetch('/api/admin/schools', { method: 'POST', body: JSON.stringify(body) });
  }
  updateSchool(id, body) {
    return this._fetch(`/api/admin/schools/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(body) });
  }
  deleteSchool(id) {
    return this._fetch(`/api/admin/schools/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }
  previewSchoolWhitelist(id) {
    return this._fetch(`/api/admin/schools/${encodeURIComponent(id)}/whitelist-preview`);
  }
  applySchoolWhitelist(id) {
    return this._fetch(`/api/admin/schools/${encodeURIComponent(id)}/apply-whitelist`, { method: 'POST' });
  }
  /** `{ schoolId: id | null, isSchoolAdmin? }` */
  assignSchool(userId, body) {
    return this._fetch(`/api/admin/schools/users/${encodeURIComponent(userId)}`, { method: 'PATCH', body: JSON.stringify(body) });
  }

  // ---------- Klassen der Schule ----------
  /** Schuladmin: Klassenliste der Schule eines Schuljahres mit Schülern und Anfragen. */
  getSchoolClassesAdmin(year) { return this._fetch(`/api/my-school/classes${year ? `?year=${encodeURIComponent(year)}` : ''}`); }
  getSchoolClassRequestsPending() { return this._fetch('/api/my-school/classes/pending'); }
  /** `{ rows, schoolYear, autoRegister, dryRun }` */
  importSchoolClasses(data) { return this._fetch('/api/my-school/classes/import', { method: 'POST', body: JSON.stringify(data) }); }
  updateSchoolClass(id, body) { return this._fetch(`/api/my-school/classes/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(body) }); }
  setSchoolClassesAutoRegister(schoolYear, autoRegister) {
    return this._fetch('/api/my-school/classes/auto-register', { method: 'POST', body: JSON.stringify({ schoolYear, autoRegister }) });
  }
  /** ⏭ Versetzen: `items: [{ id, action: 'promote' | 'delete' | 'keep', name }]` */
  promoteSchoolClasses(schoolYear, items) {
    return this._fetch('/api/my-school/classes/promote', { method: 'POST', body: JSON.stringify({ schoolYear, items }) });
  }
  deleteSchoolClass(id) { return this._fetch(`/api/my-school/classes/${encodeURIComponent(id)}`, { method: 'DELETE' }); }
  deleteSchoolClassStudent(id, studentId) {
    return this._fetch(`/api/my-school/classes/${encodeURIComponent(id)}/students/${encodeURIComponent(studentId)}`, { method: 'DELETE' });
  }
  answerSchoolClassRequest(requestId, accept) {
    return this._fetch(`/api/my-school/classes/requests/${encodeURIComponent(requestId)}/${accept ? 'approve' : 'decline'}`, { method: 'POST' });
  }
  /** Lehrkraft: Klassen der Schule zum Übernehmen (ohne Schülernamen). */
  getSchoolClasses(year, classId = null) {
    const q = new URLSearchParams(Object.entries({ year, classId }).filter(([, v]) => v));
    return this._fetch(`/api/school-classes?${q}`);
  }
  takeSchoolClass(id, classId = null) { return this._fetch(`/api/school-classes/${encodeURIComponent(id)}/take`, { method: 'POST', body: JSON.stringify({ classId }) }); }
  /** Alle eigenen Klassen mit den Klassen der Schule abgleichen; `dryRun` = Vorschau. */
  matchAllSchoolClasses(schoolYear, dryRun) {
    return this._fetch('/api/school-classes/match-all', { method: 'POST', body: JSON.stringify({ schoolYear, dryRun }) });
  }
  /** Alle eigenen Klassen aus einer Datei im Schuladmin-Format aktualisieren; `dryRun` = Vorschau. */
  updateClassesFromFile(rows, schoolYear, dryRun) {
    return this._fetch('/api/school-classes/from-file', { method: 'POST', body: JSON.stringify({ rows, schoolYear, dryRun }) });
  }
  getSchoolClassLink(classId) { return this._fetch(`/api/school-classes/link/${encodeURIComponent(classId)}`); }
  syncClassFromSchool(classId, dryRun) { return this._fetch(`/api/school-classes/sync/${encodeURIComponent(classId)}`, { method: 'POST', body: JSON.stringify({ dryRun }) }); }

  // ---------- Meine Schule (Schuladmin) ----------
  getMySchool() { return this._fetch('/api/my-school'); }
  getMySchoolFeatures() { return this._fetch('/api/my-school/features'); }
  setMySchoolFeature(userId, feature, enabled) {
    return this._fetch(`/api/my-school/features/users/${encodeURIComponent(userId)}`, { method: 'POST', body: JSON.stringify({ feature, enabled }) });
  }
  saveMySchoolWhitelist(whitelist) {
    return this._fetch('/api/my-school/whitelist', { method: 'PUT', body: JSON.stringify({ whitelist }) });
  }
  previewMySchoolWhitelist() { return this._fetch('/api/my-school/whitelist-preview'); }
  applyMySchoolWhitelist() { return this._fetch('/api/my-school/apply-whitelist', { method: 'POST' }); }
  /** Schuladmin: neue Lehrkraft für die eigene Schule anlegen. */
  mySchoolCreateTeacher(body) {
    return this._fetch('/api/my-school/teachers', { method: 'POST', body: JSON.stringify(body) });
  }
  /** action: 'remove' | 'deactivate' | 'reactivate' | 'reset-2fa' */
  mySchoolTeacherAction(userId, action) {
    return this._fetch(`/api/my-school/teachers/${encodeURIComponent(userId)}/${action}`, { method: 'POST' });
  }

  setTopicPermissions(topicId, permissions) {
    return this._fetch('/api/topics/permissions', {
      method: 'POST',
      body: JSON.stringify({ topicId, ...permissions }),
    });
  }

  // ---------- Modules ----------
  /** Module eines Lernthemas – immer eine Liste; sonst Fehler mit der Meldung des Servers. */
  async getTopicModules(topicId) {
    const res = await this._fetch(`/api/topics/${encodeURIComponent(topicId)}/modules`);
    if (Array.isArray(res)) return res;
    throw new Error(res?.statusCode === 401 ? 'Die Anmeldung ist abgelaufen – bitte neu anmelden.' : res?.message || 'Die Module lassen sich gerade nicht laden.');
  }
  saveModule(topicId, moduleData) {
    return this._fetch(`/api/topics/${encodeURIComponent(topicId)}/modules`, {
      method: 'POST',
      body: JSON.stringify(moduleData),
    }).then((res) => {
      if (res && res.id) {
        return { success: true, ...res };
      }
      return res;
    });
  }
  deleteModule(topicId, moduleId) {
    return this._fetch(
      `/api/topics/${encodeURIComponent(topicId)}/modules/${encodeURIComponent(moduleId)}`,
      { method: 'DELETE' }
    );
  }
  setModuleStudentLock(topicId, moduleId, body) {
    return this._fetch(
      `/api/topics/${encodeURIComponent(topicId)}/modules/${encodeURIComponent(moduleId)}/student-lock`,
      { method: 'PATCH', body: JSON.stringify(body) }
    );
  }

  toggleModuleSelection(topicId, moduleId, selected) {
    return this._fetch(
      `/api/topics/${encodeURIComponent(topicId)}/modules/${encodeURIComponent(moduleId)}/toggle`,
      { method: 'PATCH', body: JSON.stringify({ selected }) }
    );
  }
  bulkToggleModules(topicId, moduleIds, selected) {
    return this._fetch(`/api/topics/${encodeURIComponent(topicId)}/modules/bulk-toggle`, {
      method: 'PATCH',
      body: JSON.stringify({ moduleIds, selected }),
    });
  }
  reorderModules(topicId, moduleIds) {
    return this._fetch(`/api/topics/${encodeURIComponent(topicId)}/modules/reorder`, {
      method: 'POST',
      body: JSON.stringify({ moduleIds }),
    });
  }
  /**
   * Module in ein anderes Thema verschieben oder kopieren. Gleiches Quell-
   * und Zielthema mit mode='copy' dupliziert sie an Ort und Stelle.
   */
  transferModules(topicId, targetTopicId, moduleIds, mode) {
    return this._fetch(`/api/topics/${encodeURIComponent(topicId)}/modules/transfer`, {
      method: 'POST',
      body: JSON.stringify({ targetTopicId, moduleIds, mode }),
    });
  }
  confirmImportModules(topicId, modules) {
    let topics = [];
    try { topics = JSON.parse(localStorage.getItem('lm_topics') || '[]'); } catch (_) {}
    const topic = topics.find((t) => t.id === topicId);
    if (!topic) return Promise.resolve({ success: false, error: 'Thema nicht gefunden' });
    if (!topic.modules) topic.modules = [];
    topic.modules.push(...modules);
    localStorage.setItem('lm_topics', JSON.stringify(topics));
    return Promise.resolve({ success: true });
  }

  // ---------- Export / Import ----------
  /** Wie viele Module eigene und fremde sind – vor dem Export abfragen. */
  getExportInfo(topicId) {
    return this._fetch(`/api/interchange/topics/${encodeURIComponent(topicId)}/export-info`);
  }
  /** Unverschlüsselt als JSON – nur die selbst verfassten Module. */
  exportTopic(topicId) {
    return this._download(`/api/interchange/topics/${encodeURIComponent(topicId)}/export-json`, 'thema.json');
  }
  /** Das ganze Thema, verschlüsselt mit dem Masterkey. */
  exportTopicEncrypted(topicId) {
    return this._download(`/api/interchange/topics/${encodeURIComponent(topicId)}/export-encrypted`, 'thema.lmenc');
  }

  /** Moodle-XML (Fragensammlung) – nur die selbst verfassten Module. */
  exportTopicAsMoodle(topicId) {
    return this._download(`/api/interchange/topics/${encodeURIComponent(topicId)}/export-moodle`, 'thema.xml');
  }

  /** Unverschlüsselt als H5P – nur die selbst verfassten Module. */
  exportTopicAsH5p(topicId) {
    return this._download(`/api/interchange/topics/${encodeURIComponent(topicId)}/export-h5p`, 'thema.h5p');
  }

  exportSelectedModulesAsH5p() {
    return Promise.resolve({ success: false, error: 'Einzel-Export nur im Desktop-Modus' });
  }

  // ---------- Results ----------
  getQuizResults() { return this._fetch('/api/results'); }
  /** Eigene Ergebnisse als wieder einlesbare Datei; `years` beschränkt auf Schuljahre. */
  exportResults(years) { return this._fetch(`/api/results/export${years?.length ? `?years=${encodeURIComponent(years.join(','))}` : ''}`); }
  importResults(data) { return this._fetch('/api/results/import', { method: 'POST', body: JSON.stringify(data) }); }
  getRetention() { return this._fetch('/api/classes/retention'); }
  // ---------- Klassennotizbuch (docs/klassennotizbuch.md) ----------
  getClassbookAccess(classId) { return this._fetch(`/api/classbook/${encodeURIComponent(classId)}/access`); }
  getClassbook(classId) { return this._fetch(`/api/classbook/${encodeURIComponent(classId)}`); }
  setClassbookFirstLogin(classId, open) {
    return this._fetch(`/api/classbook/${encodeURIComponent(classId)}/first-login`, { method: 'POST', body: JSON.stringify({ open }) });
  }
  renewClassbookToken(classId) { return this._fetch(`/api/classbook/${encodeURIComponent(classId)}/token`, { method: 'POST' }); }
  setClassbookRelease(classId, linkId, moduleId, on) {
    return this._fetch(`/api/classbook/${encodeURIComponent(classId)}/links/${encodeURIComponent(linkId)}/release`, {
      method: 'PUT', body: JSON.stringify({ moduleId, on }),
    });
  }
  /** Aus dem Notizbuch zuweisen: type 'topic' | 'node' → { linkId, existed, notReleased }. */
  getReach() { return this._fetch('/api/links/reach'); }
  getReachNotice() { return this._fetch('/api/links/reach-notice'); }
  ackReachNotice(enable) { return this._fetch('/api/links/reach-notice', { method: 'POST', body: JSON.stringify({ enable }) }); }
  arrangeClassbook(classId) {
    return this._fetch(`/api/classbook/${encodeURIComponent(classId)}/arrange`, { method: 'POST' });
  }
  assignToClassbook(classId, type, id, nodeId = null) {
    return this._fetch(`/api/classbook/${encodeURIComponent(classId)}/assign`, { method: 'POST', body: JSON.stringify({ type, id, nodeId }) });
  }
  // Baum des Klassennotizbuchs: Bereiche/Abschnitte, klasseneigene Lernthemen, Verschieben.
  createClassbookNode(classId, kind, title, parentId = null) {
    return this._fetch(`/api/classbook/${encodeURIComponent(classId)}/nodes`, { method: 'POST', body: JSON.stringify({ kind, title, parentId }) });
  }
  renameClassbookNode(classId, id, title) {
    return this._fetch(`/api/classbook/${encodeURIComponent(classId)}/nodes/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ title }) });
  }
  /** `all`: samt Inhalt (Zuweisungen darunter werden entfernt); sonst rückt der Inhalt eine Ebene höher. */
  deleteClassbookNode(classId, id, all = false) {
    return this._fetch(`/api/classbook/${encodeURIComponent(classId)}/nodes/${encodeURIComponent(id)}${all ? '?mode=all' : ''}`, { method: 'DELETE' });
  }
  /** { links, nodes, ownTopics: [Titel] } – was „Löschen samt Inhalt“ träfe. */
  classbookNodeContents(classId, id) {
    return this._fetch(`/api/classbook/${encodeURIComponent(classId)}/nodes/${encodeURIComponent(id)}/contents`);
  }
  /** { type: 'node'|'entry', id, parentId, index } */
  moveInClassbook(classId, body) {
    return this._fetch(`/api/classbook/${encodeURIComponent(classId)}/move`, { method: 'POST', body: JSON.stringify(body) });
  }
  createClassbookTopic(classId, title, nodeId = null) {
    return this._fetch(`/api/classbook/${encodeURIComponent(classId)}/topics`, { method: 'POST', body: JSON.stringify({ title, nodeId }) });
  }
  renameClassbookEntry(classId, linkId, title) {
    return this._fetch(`/api/classbook/${encodeURIComponent(classId)}/entries/${encodeURIComponent(linkId)}`, { method: 'PATCH', body: JSON.stringify({ title }) });
  }
  deleteClassbookEntry(classId, linkId) {
    return this._fetch(`/api/classbook/${encodeURIComponent(classId)}/entries/${encodeURIComponent(linkId)}`, { method: 'DELETE' });
  }
  /** Lernthema (ohne moduleId) oder Modul einer Zuweisung ein-/ausschalten. */
  setClassbookLinks(classId, linkIds, enabled) {
    return this._fetch(`/api/classbook/${encodeURIComponent(classId)}/links-enabled`, {
      method: 'PUT', body: JSON.stringify({ linkIds, enabled }),
    });
  }

  setClassbookSolutions(classId, linkId, moduleId, on) {
    return this._fetch(`/api/classbook/${encodeURIComponent(classId)}/links/${encodeURIComponent(linkId)}/solutions`, {
      method: 'PUT', body: JSON.stringify({ moduleId, on }),
    });
  }
  setClassbookItem(classId, linkId, { topicId, moduleId, enabled }) {
    return this._fetch(`/api/classbook/${encodeURIComponent(classId)}/links/${encodeURIComponent(linkId)}/item`, {
      method: 'PUT', body: JSON.stringify({ topicId, moduleId, enabled }),
    });
  }
  /**
   * 📍 Merker auf jeder Ebene: `{ level: 'root' }`, `{ level: 'node', nodeId }`,
   * `{ level: 'link', linkId }`, `{ level: 'topic', linkId, topicId }` oder
   * `{ level: 'module', linkId, topicId, moduleId }`. `{}` entfernt ihn.
   */
  setClassbookMarker(classId, marker) {
    return this._fetch(`/api/classbook/${encodeURIComponent(classId)}/marker`, { method: 'PUT', body: JSON.stringify(marker || {}) });
  }
  /** 🙈 Für Schüler aus-/einblenden: `{ type: 'node', id, hidden }` oder `{ type: 'book', hidden }` – Module unverändert. */
  setClassbookVisibility(classId, body) {
    return this._fetch(`/api/classbook/${encodeURIComponent(classId)}/visibility`, { method: 'PUT', body: JSON.stringify(body) });
  }
  /** 🔗 Eigener Link auf einen Teil des Klassennotizbuchs: `{ type: 'node'|'entry', id, revoke? }` → `{ url, qrSvg, title, className }`. */
  classbookShare(classId, body) {
    return this._fetch(`/api/classbook/${encodeURIComponent(classId)}/share`, { method: 'POST', body: JSON.stringify(body) });
  }
  /** 📡 Modul bei allen verbundenen Schüler-Geräten öffnen → `{ reached }`. */
  sendToClassbook(classId, linkId, moduleId) {
    return this._fetch(`/api/classbook/${encodeURIComponent(classId)}/send`, { method: 'POST', body: JSON.stringify({ linkId, moduleId }) });
  }
  /** 👣 Schüler-Geräte folgen dem 📍-Merker → `{ follow, reached }`. */
  setClassbookFollow(classId, on) {
    return this._fetch(`/api/classbook/${encodeURIComponent(classId)}/follow`, { method: 'PUT', body: JSON.stringify({ on }) });
  }
  previewClassbook(classId) { return this._fetch(`/api/classbook/${encodeURIComponent(classId)}/preview`, { method: 'POST' }); }
  /** 📝 Link der Klassenarbeit dieser Klasse für ein Modul (vorhanden oder neu, für Schüler aus). */
  classbookExamLink(classId, topicId, moduleId) {
    return this._fetch(`/api/classbook/${encodeURIComponent(classId)}/exam`, { method: 'POST', body: JSON.stringify({ topicId, moduleId }) });
  }
  /** 📝 Klassenarbeit aus einem Teil des Klassennotizbuchs: `{ nodeId }`, `{ linkId }` oder `{ topicId }`. */
  classbookExamFor(classId, part) {
    return this._fetch(`/api/classbook/${encodeURIComponent(classId)}/exam`, { method: 'POST', body: JSON.stringify(part) });
  }
  setClassbookExamVisible(classId, linkId, visible) {
    return this._fetch(`/api/classbook/${encodeURIComponent(classId)}/exam/${encodeURIComponent(linkId)}/visible`, { method: 'PUT', body: JSON.stringify({ visible }) });
  }
  /** 🚫 Diese Schüler sehen und starten die Klassenarbeit nicht (übriges Klassennotizbuch bleibt). */
  setClassbookExamBlocked(classId, linkId, studentIds) {
    return this._fetch(`/api/classbook/${encodeURIComponent(classId)}/exam/${encodeURIComponent(linkId)}/blocked`, { method: 'PUT', body: JSON.stringify({ studentIds }) });
  }
  tryClassbookExam(classId, linkId) {
    return this._fetch(`/api/classbook/${encodeURIComponent(classId)}/exam/${encodeURIComponent(linkId)}/try`, { method: 'POST' });
  }
  // ✍️ Tafelbild je Klasse und Dokument (src/classbook/class-board.service.ts)
  listClassBoards(classId) { return this._fetch(`/api/classbook/${encodeURIComponent(classId)}/boards`); }
  getClassBoard(classId, moduleId) { return this._fetch(`/api/classbook/${encodeURIComponent(classId)}/boards/${encodeURIComponent(moduleId)}`); }
  saveClassBoard(classId, moduleId, body) {
    return this._fetch(`/api/classbook/${encodeURIComponent(classId)}/boards/${encodeURIComponent(moduleId)}`, { method: 'PUT', body: JSON.stringify(body) });
  }
  // 🔑 Lehrerlösung je Klasse freigeben, Übergänge zum Tafelbild
  listClassSolutions(classId) { return this._fetch(`/api/classbook/${encodeURIComponent(classId)}/solutions`); }
  setClassSolution(classId, moduleId, studentVisible) {
    return this._fetch(`/api/classbook/${encodeURIComponent(classId)}/solutions/${encodeURIComponent(moduleId)}`, { method: 'PUT', body: JSON.stringify({ studentVisible }) });
  }
  boardFromSolution(classId, moduleId) { return this._fetch(`/api/classbook/${encodeURIComponent(classId)}/boards/${encodeURIComponent(moduleId)}/from-solution`, { method: 'POST' }); }
  solutionFromBoard(classId, moduleId) { return this._fetch(`/api/classbook/${encodeURIComponent(classId)}/boards/${encodeURIComponent(moduleId)}/to-solution`, { method: 'POST' }); }
  /** `{ kind: 'board'|'solution', revoke? }` → 🔗 Quick-Link zum Ansehen ohne Anmeldung. */
  shareClassBoard(classId, moduleId, body) {
    return this._fetch(`/api/classbook/${encodeURIComponent(classId)}/boards/${encodeURIComponent(moduleId)}/share`, { method: 'POST', body: JSON.stringify(body) });
  }
  deleteClassBoard(classId, moduleId) { return this._fetch(`/api/classbook/${encodeURIComponent(classId)}/boards/${encodeURIComponent(moduleId)}`, { method: 'DELETE' }); }
  resetClassbookPreview(classId) { return this._fetch(`/api/classbook/${encodeURIComponent(classId)}/preview`, { method: 'DELETE' }); }
  getClassbookOverview(classId) { return this._fetch(`/api/classbook/${encodeURIComponent(classId)}/overview`); }
  getClassResults(classId) { return this._fetch(`/api/results/class/${encodeURIComponent(classId)}`); }
  saveQuizResult(resultData) {
    return this._fetch('/api/results', { method: 'POST', body: JSON.stringify(resultData) });
  }
  /** Punkte der Lehrkraft für eine Antwort (Klassenarbeit): { moduleId, earned (null = offen), comment } */
  gradeResult(resultId, body) {
    return this._fetch(`/api/results/${encodeURIComponent(resultId)}/grade`, { method: 'POST', body: JSON.stringify(body) });
  }
  /** Musterlösung zu einer Antwort der Abgabe: SQL-Labor { preset }, Antwortfeld/Zeichnung { answer: { lab, format, solution, blocks } } */
  getResultTasks(resultId) {
    return this._fetch(`/api/results/${encodeURIComponent(resultId)}/tasks`);
  }
  getResultLab(resultId, blockId) {
    return this._fetch(`/api/results/${encodeURIComponent(resultId)}/lab/${encodeURIComponent(blockId)}`);
  }
  deleteQuizResult(resultId) {
    return this._fetch(`/api/results/${resultId}`, { method: 'DELETE' });
  }
  deleteAllQuizResults() {
    return this._fetch('/api/results', { method: 'DELETE' });
  }

  // ---------- Misc stubs ----------
  getH5pContentPath() { return Promise.resolve(''); }
  selectImage() { return Promise.resolve({ success: false }); }
  selectAudio() { return Promise.resolve({ success: false }); }
  onMenuImport() {}
  onMenuExport() {}
  focusWindow() {}
  getWebServerUrl() { return Promise.resolve(window.location.origin); }
}


/**
 * Speichert einen Blob als Datei. Der Umweg über ein <a download> ist nötig,
 * weil der Download eine Authorization-Kopfzeile braucht – ein einfacher
 * Link zum Endpunkt käme ohne Token an.
 */
export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Erst freigeben, wenn der Browser den Download begonnen hat.
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
