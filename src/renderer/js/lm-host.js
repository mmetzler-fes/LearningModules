// ==================== GASTGEBER FÜR DIE MODUL-ANZEIGE ====================
//
// Die Anzeige der Module (lm-editor/src/modules/h5p-renderer.js) kennt den
// Server nicht. Was LearningModules beisteuert – Weiter-Knopf des Quiz,
// Knöpfe am Dokument, Abgabe von Aufnahmen –, steht hier
// (Schnittstelle: lm-editor/docs/HOST.md).

const authToken = () => sessionStorage.getItem('lm_token') || localStorage.getItem('lm_token');
// Schüler im Durchlauf: über ihren Link (options.upload trägt den Zugang).
const inRun = (up) => !!(up && (up.linkToken || up.quickToken));

// Eingebettete Quizze aus anderen Lernthemen (Lehrkraft): einmal je Seite vom Server.
const embedCache = new Map();

export const lmHost = {
  nextButton: () => document.getElementById('btnQuizNext'),

  /**
   * Quiz, das im Dokument eingebettet ist, aber nicht im eigenen Lernthema liegt (Verweis) –
   * nur für angemeldete Lehrkräfte; Schüler bekommen solche Quizze mit dem Dokument. null = nicht da.
   */
  loadEmbedded(id, options = {}) {
    if (inRun(options.upload) || !authToken() || !id) return Promise.resolve(null);
    if (!embedCache.has(id)) {
      embedCache.set(id, fetch(`/api/topics/embed/${encodeURIComponent(id)}`, { headers: { Authorization: `Bearer ${authToken()}` } })
        .then((r) => (r.ok ? r.json() : null)).catch(() => null)
        .then((m) => { if (!m) embedCache.delete(id); return m; }));
    }
    return embedCache.get(id);
  },
  /**
   * Gemerkte Höhen nachladender Bausteine (lm-editor/src/doc/block-space.js) – auf dem Server, damit der
   * Platz auch im nächsten Browser gleich stimmt. Die Messung der Lehrkraft ersetzt eine frühere.
   */
  blockSizes: {
    async load(moduleId) {
      const res = await fetch(`/api/public/block-sizes/${encodeURIComponent(moduleId)}`);
      return res.ok ? (await res.json()).sizes : null;
    },
    async save(moduleId, sizes) {
      const token = authToken();
      await fetch(`/api/${token ? '' : 'public/'}block-sizes/${encodeURIComponent(moduleId)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ sizes }),
      });
    },
  },
  /** Nach dem Bearbeiten eines Quiz: neu vom Server holen. */
  forgetEmbedded() { embedCache.clear(); },

  /** Ausführbares Python im Dokument (Code-Block mit run): ▶, Ausgabe, input() – python/python-run.js. */
  pythonBlocks(args) {
    import('./python/python-run.js').then(({ mountPythonBlocks }) => mountPythonBlocks(args));
  },

  /** HTML-App in ihrem Sandkasten (docs/html-apps.md). */
  htmlApp(args) {
    import('./html-app-host.js').then(({ mountHtmlApp }) => mountHtmlApp(args));
  },

  /**
   * Knöpfe über einem Dokument. `options.inkEdit` setzen die Aufrufer nur mit
   * der Freischaltung „Stift-Editor“: 'teacher' in Vorschau und Notebooks,
   * 'student' über den Link. `options.inkDocument` (Lehrkraft, eigenes
   * Lernthema): { module, topicId, modules, onSaved } – dann fügt das ⊕ im
   * Stift-Editor Schreibfelder, Quizze und PDFs ins Dokument ein.
   */
  documentActions({ moduleId, title, content, options, el = null }) {
    if (!moduleId) return [];
    const up = options.upload;
    const actions = [];
    const inkMode = options.inkEdit === 'teacher' || (options.inkEdit === 'student' && inRun(up)) ? options.inkEdit : null;
    if (inkMode && el) {
      // Was schon mit dem Stift beschriftet ist, steht auch in der Ansicht.
      import('./ink/ink-open.js')
        .then(({ showSavedInk }) => showSavedInk(el, { mode: inkMode, up, moduleId, landscape: content?.spec?.orientation === 'landscape' }))
        .catch(() => { /* ohne Beschriftung */ });
    }
    if (inkMode) {
      actions.push({
        label: '✍️ Mit Stift bearbeiten',
        title: up?.studentTicket && up?.linkToken
          ? 'Das Blatt mit Stift, Finger oder Maus beschriften – gespeichert bei der Lehrkraft, mit deiner PIN später weiter'
          : 'Das Blatt mit Stift, Finger oder Maus beschriften – gespeichert auf diesem Gerät',
        className: 'ds-ink-btn',
        primary: true,
        async onClick() {
          const { openDocumentInk } = await import('./ink/ink-open.js');
          const own = inkMode === 'teacher' && options.inkDocument?.topicId ? options.inkDocument : null;
          await openDocumentInk({
            mode: inkMode, up, embedModule: options.embedModule || null, sourceEl: el, examMode: !!options.examMode, examRun: !!options.examRun, shuffleKey: options.shuffleKey || null,
            // Gespeichert wird das ganze Modul – daher das vollständige aus dem Lernthema.
            mod: own ? { ...own.module, topicId: own.topicId } : { id: moduleId, title, content, ...(options.topicId ? { topicId: options.topicId } : {}) },
            editable: !!own, topicModules: own?.modules || null, onSaved: own?.onSaved || null,
          });
        },
      });
    }
    // Die Beschriftung der Lehrkraft ist ihre 🔑 Lehrerlösung: freigegeben wird sie je Klasse im Klassennotizbuch.
    // Schüler: das Blatt als PDF (POST /api/public/document/:id/pdf) – nie bei einer Klassenarbeit.
    const exam = !!options.examRun || content?.kind === 'klassenarbeit';
    if (inRun(up) && !exam) {
      actions.push({
        label: '⬇ Als PDF',
        className: 'ds-pdf-btn',
        async onClick() {
          const { canShareFiles, deliverPdf, fileNameOf } = await import('./share-file.js');
          // iPad: Teilen-Menü mit der Datei statt neuem Fenster (sonst Fenster gleich öffnen – Popup-Blocker).
          const win = canShareFiles() ? null : window.open('', '_blank');
          try {
            const res = await fetch(`/api/public/document/${encodeURIComponent(moduleId)}/pdf`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ linkToken: up.linkToken || undefined, quickToken: up.quickToken || undefined, password: up.password || undefined, studentTicket: up.studentTicket || undefined }),
            });
            if (!res.ok) throw new Error((await res.json().catch(() => ({}))).message || `HTTP ${res.status}`);
            deliverPdf(await res.blob(), fileNameOf(res, title || 'Dokument'), win);
          } catch (err) {
            win?.close();
            throw err;
          }
        },
      });
      // Ganzes Lernthema als ein Heft (Inhaltsverzeichnis, Karo-Seiten) – zum Teilen an GoodNotes.
      actions.push({
        label: '📓 Heft für GoodNotes',
        className: 'ds-pdf-btn',
        title: 'Alle Dokumente dieses Lernthemas als ein PDF mit Inhaltsverzeichnis und Karo-Seiten – auf dem iPad direkt an GoodNotes teilen',
        async onClick() {
          const { canShareFiles, deliverPdf, fileNameOf } = await import('./share-file.js');
          // iPad: Teilen-Menü mit der Datei statt neuem Fenster (sonst Fenster gleich öffnen – Popup-Blocker).
          const win = canShareFiles() ? null : window.open('', '_blank');
          try {
            const res = await fetch(`/api/public/document/${encodeURIComponent(moduleId)}/goodnotes`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ linkToken: up.linkToken || undefined, quickToken: up.quickToken || undefined, password: up.password || undefined, studentTicket: up.studentTicket || undefined }),
            });
            if (!res.ok) throw new Error((await res.json().catch(() => ({}))).message || `HTTP ${res.status}`);
            deliverPdf(await res.blob(), fileNameOf(res, title || 'Dokument'), win);
          } catch (err) {
            win?.close();
            throw err;
          }
        },
      });
    }
    return actions;
  },

  /**
   * Abgabe einer Aufnahme: Schüler im Durchlauf an die Lehrkraft, in der
   * Vorschau als Probe in die eigene Ablage (Adresse aus dem Modul).
   */
  recording({ content, moduleId, title, options }) {
    const up = options.upload || {};
    const token = authToken();
    const mode = inRun(up) ? 'run' : content.uploadUrl && token ? 'preview' : null;
    if (!mode) return null;
    return {
      mode,
      async upload(blob) {
        const form = new FormData();
        form.append('file', blob, 'aufnahme');
        let url = '/api/public/recording';
        const headers = {};
        if (mode === 'run') {
          form.append('moduleId', moduleId || '');
          form.append('studentName', up.studentName || '');
          if (up.linkToken) form.append('linkToken', up.linkToken);
          if (up.quickToken) form.append('quickToken', up.quickToken);
        } else {
          url = '/api/topics/recording-preview';
          headers.Authorization = `Bearer ${token}`;
          form.append('uploadUrl', content.uploadUrl);
          form.append('uploadPassword', content.uploadPassword || '');
          form.append('title', title || content.title || 'Aufnahme');
        }
        const res = await fetch(url, { method: 'POST', body: form, headers });
        // Ein vorgeschalteter Proxy antwortet bei Fehlern oft mit HTML statt JSON.
        const data = await res.json().catch(() => ({}));
        if (res.status === 413) throw new Error('Die Aufnahme ist zu groß für den Server (Upload-Grenze des Proxys, z. B. client_max_body_size).');
        if (!res.ok || !data.success) throw new Error(data.message || `Fehler ${res.status}`);
        return data;
      },
    };
  },
};

/**
 * Bibliothek der Anlagen für das SPS-Labor (lm-editor/src/labs/plant-ui.js): eigene und geteilte
 * Anlagen der Lehrkraft (/api/plant-library). Ohne Anmeldung (Schüler) bleibt sie leer.
 */
window.lmPlantLibrary = {
  async call(method, path = '', body) {
    const token = authToken();
    if (!token) throw new Error('Die Bibliothek gibt es nur angemeldet (Lehrkräfte).');
    const res = await fetch(`/api/plant-library${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.message || `HTTP ${res.status}`);
    return data;
  },
  available: () => !!authToken(),
  list() { return this.call('GET'); },
  save(entry) { return this.call('POST', '', entry); },
  share(id, shared) { return this.call('PATCH', `/${encodeURIComponent(id)}`, { shared }); },
  /** Eintrag ändern: { folderId?, title?, shared? } */
  update(id, patch) { return this.call('PATCH', `/${encodeURIComponent(id)}`, patch); },
  remove(id) { return this.call('DELETE', `/${encodeURIComponent(id)}`); },
  // Ordner (je Lehrkraft, verschachtelt; parentId '' = oben)
  folders() { return this.call('GET', '/folders'); },
  createFolder(name, parentId = '') { return this.call('POST', '/folders', { name, parentId }); },
  updateFolder(id, patch) { return this.call('PATCH', `/folders/${encodeURIComponent(id)}`, patch); },
  removeFolder(id) { return this.call('DELETE', `/folders/${encodeURIComponent(id)}`); },
};

/**
 * MQTT-Broker des Servers (docs/mqtt.md) für das SPS-Labor (lm-editor/src/labs/hardware.js):
 * Schüler im Klassennotizbuch (/schueler/) mit ihrem Ausweis, sonst die angemeldete Lehrkraft.
 */
const studentPage = () => location.pathname.startsWith('/schueler');
async function mqttStudent() {
  if (!studentPage()) return null;
  const { classbookSession } = await import('./views/classbook-student.js');
  const s = classbookSession();
  if (!s?.ticket) throw new Error('Bitte erst im Klassennotizbuch anmelden.');
  return s;
}
async function mqttCall(teacherPath, studentPath, method = 'POST', body = {}) {
  const s = await mqttStudent();
  let res;
  if (s) {
    res = await fetch(`/api/public/classbook/${encodeURIComponent(s.token)}/mqtt${studentPath}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, ticket: s.ticket }),
    });
  } else {
    const token = authToken();
    if (!token) throw new Error('Nur angemeldet.');
    res = await fetch(`/api/mqtt${teacherPath}`, {
      method, headers: { Authorization: `Bearer ${token}`, ...(method === 'POST' ? { 'Content-Type': 'application/json' } : {}) },
      ...(method === 'POST' ? { body: JSON.stringify(body) } : {}),
    });
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || `HTTP ${res.status}`);
  return data;
}
window.lmMqtt = {
  available: () => studentPage() || !!authToken(),
  session: () => mqttCall('/session', '/session'),
  listDevices: () => mqttCall('/devices', '/devices/list', 'GET'),
  createDevice: (name) => mqttCall('/devices', '/devices', 'POST', { name }),
  removeDevice: (id) => mqttCall(`/devices/${encodeURIComponent(id)}`, `/devices/${encodeURIComponent(id)}/delete`, 'DELETE'),
};
