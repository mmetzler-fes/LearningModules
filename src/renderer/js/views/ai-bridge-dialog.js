/**
 * 🤖 KI-Assistent – eine Seite (Ansicht teacher-ai-prompt), zwei Reiter (Feedback 2026-12-08):
 *
 * 🔌 Verbundene KI (MCP): Die eigene KI ist einmal als Connector eingetragen (/api/mcp, OAuth oder Token,
 *    src/ai-bridge/mcp.ts) und arbeitet live im Notizbuch. Hier: Zugang ein/aus (1–4 Std. oder dauerhaft),
 *    verbundene KIs, Token, was die KI darf, Hilfe zum Einrichten.
 * 📋 Copy & Paste: ohne Verbindung, in jedem KI-Chat.
 *    ✨ Neu erstellen – Prompt aus Angaben, JSON-Antwort einfügen (ai-prompt-view.js, wird hierher gehängt).
 *    ✏️ Bestehendes ändern – Dokumente/Quizze überarbeiten oder das Notizbuch ordnen: Anleitung mit dem jetzigen
 *       Stand kopieren (ohne Token, Server: paste), JSON-Antwort `{"operations": [...]}` einfügen.
 *
 * Offene KI-Änderungen (beider Wege) stehen über den Reitern zum Annehmen oder Ablehnen.
 * Es entstehen keine Server-API-Kosten; Schülerdaten sieht die KI nie.
 */
import { escapeHtml, escapeAttr } from '../utils.js';
import { copyWhenReady } from './ai-answer.js';

const ICON = { book: '📕', plan: '📋', folder: '📁', area: '📂', section: '📑' };
const bad = (res) => !res || res.success === false || (res.statusCode && res.statusCode >= 400);
/** Quiztypen, die die KI überarbeiten kann (Server: AI_QUIZ_TYPES ohne markTheWords im Menü). */
const AI_QUIZZES = ['multipleChoice', 'trueFalse', 'fillInTheBlanks', 'dragTheWords', 'markTheWords', 'dragAndDrop'];
const TAB_KEY = 'lm_ai_tab';
const SPAN_KEY = 'lm_ai_span';

function parseBatchJson(raw) {
  const text = String(raw || '').trim();
  if (!text) return null;
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  const candidate = fenced ? fenced[1].trim() : text;
  const parsed = JSON.parse(candidate);
  if (Array.isArray(parsed)) return { operations: parsed };
  if (parsed && Array.isArray(parsed.operations)) return parsed;
  throw new Error('Erwartet wird ein JSON-Objekt mit "operations": [ ... ].');
}

/**
 * Früher ein Dialog – jetzt öffnet jeder Aufruf die Seite KI-Assistent. `regenerate`: `[{ id, title }]` – diese
 * Dokumente (bzw. mit `quizzes` Quizze) unter „Copy & Paste → Bestehendes ändern“ vorauswählen.
 */
export async function openAiBridgeDialog(app, { onDone = null, regenerate = null, quizzes = false } = {}) {
  await app.aiPromptView.openAssistant({
    tab: regenerate ? 'change' : 'mcp',
    items: regenerate ? regenerate.map((d) => ({ id: d.id, title: d.title, kind: quizzes ? 'quiz' : 'document' })) : null,
    onDone,
  });
}

/**
 * Seite aufbauen. `root`: Platz der Seite; `newPanel`: das Formular „Neu erstellen“ (ai-prompt-view.js).
 * Ergebnis: { show({ tab, items, onDone }), refresh() }.
 */
export function mountAiAssistant(app, root, newPanel) {
  const mcpUrl = `${window.location.origin}/api/mcp`;
  const mcpCli = `claude mcp add --transport http learningmodules ${mcpUrl}`;
  root.innerHTML = `<div class="aia">
    <div class="aib-runs"></div>
    <div class="aia-tabs" role="tablist" aria-label="Weg">
      <button type="button" class="aia-tab" role="tab" data-tab="mcp">🔌 Verbundene KI (MCP) <span class="aia-badge"></span></button>
      <button type="button" class="aia-tab" role="tab" data-tab="paste">📋 Copy &amp; Paste <span class="aia-tab-hint">jeder KI-Chat, ohne Einrichtung</span></button>
    </div>

    <section class="aia-pane" data-pane="mcp" role="tabpanel">
      <p class="hint">Deine KI (Claude, ChatGPT, Claude Code …) ist einmal als Connector eingetragen und arbeitet
        <strong>live</strong> in deinem Notizbuch: Du schreibst ihr im KI-Chat, was sie tun soll. Jede Änderung erscheint
        oben zum <strong>Annehmen oder Ablehnen</strong>; was Schüler sehen, ändert sich erst beim Annehmen.</p>
      <div class="aia-card aia-access">
        <div class="aia-row"><strong>Zugang</strong> <span class="aia-state hint">⏳ wird geladen …</span></div>
        <div class="aia-row">
          <label>Eingeschaltet für
            <select class="aia-span">
              <option value="60">1 Std.</option><option value="120">2 Std.</option><option value="180">3 Std.</option><option value="240">4 Std.</option>
              <option value="0">dauerhaft</option>
            </select></label>
          <button type="button" class="btn btn-primary btn-sm aia-on">▶ Einschalten</button>
          <button type="button" class="btn btn-secondary btn-sm aia-off hidden">⏹ Ausschalten</button>
        </div>
        <p class="hint aia-access-hint"></p>
      </div>
      <div class="aia-card">
        <div class="aia-row aia-row-head"><strong>Verbundene KIs</strong>
          <button type="button" class="btn btn-secondary btn-sm aib-help-btn" aria-expanded="false">❓ KI verbinden – so geht's</button></div>
        <div class="aib-connections"><p class="hint">Noch keine KI verbunden.</p></div>
        <div class="aib-help hidden">
          <h5>🔐 Claude.ai, ChatGPT, Claude Code – Anmeldung per OAuth (empfohlen)</h5>
          <p class="hint">Adresse:</p>
          <div class="aib-token-bar"><code class="aib-mcp-addr">${escapeHtml(mcpUrl)}</code>
            <button type="button" class="btn btn-secondary btn-sm" data-copy=".aib-mcp-addr">📋</button></div>
          <ul class="aib-steps">
            <li><strong>Claude.ai:</strong> Einstellungen → Connectors → <em>Benutzerdefinierten Connector hinzufügen</em> → Adresse einfügen → <em>Verbinden</em>.</li>
            <li><strong>ChatGPT:</strong> Einstellungen → Apps &amp; Connectors → <em>Erstellen</em> (Entwicklermodus) → Adresse einfügen, Authentifizierung <em>OAuth</em>.</li>
            <li><strong>Claude Code:</strong> <code class="aib-mcp-cli">${escapeHtml(mcpCli)}</code>
              <button type="button" class="btn btn-secondary btn-sm" data-copy=".aib-mcp-cli">📋</button>, dann <code>/mcp</code> → <em>learningmodules</em> → <em>Authenticate</em>.</li>
            <li>LearningModules öffnet sich: anmelden und <strong>✅ Zulassen</strong>. Die KI steht dann oben unter „Verbundene KIs“.</li>
            <li>Zugang <strong>einschalten</strong> – sonst meldet die KI „ausgeschaltet“.</li>
          </ul>
          <h5>💻 Claude Code mit Token (ohne Anmeldung)</h5>
          <div class="aib-token-box"></div>
          <ol class="aib-steps">
            <li>Falls schon eingetragen, alten Eintrag entfernen:
              <div class="aib-token-bar"><code class="aib-cli-remove">claude mcp remove learningmodules -s user</code>
                <button type="button" class="btn btn-secondary btn-sm" data-copy=".aib-cli-remove">📋</button></div></li>
            <li>Mit Token eintragen:
              <div class="aib-token-bar"><code class="aib-cli-add"></code>
                <button type="button" class="btn btn-secondary btn-sm" data-copy=".aib-cli-add">📋</button></div>
              <span class="hint aib-cli-hint"></span></li>
            <li>In Claude Code <code>/mcp</code> → <em>learningmodules</em> → <em>Reconnect</em>.</li>
          </ol>
          <p class="hint">Ein neues Token ändert nichts an per OAuth verbundenen KIs – die trennst du einzeln mit „Trennen“.</p>
        </div>
      </div>
      <details class="aia-card aib-scope-box">
        <summary><strong>⚙️ Was die KI darf</strong> <span class="hint aib-scope-summary"></span></summary>
        <div class="aib-grid">
          <fieldset class="si-group">
            <legend>📓 Lernnotizbuch</legend>
            <label class="share-flag"><input type="checkbox" class="aib-nb-all" checked /> <span>Alle eigenen Books</span></label>
            <div class="aib-nb-list hidden"></div>
            <label class="share-flag"><input type="checkbox" class="aib-unsorted" checked /> <span>„Unsortiert“ einschließen</span></label>
          </fieldset>
          <fieldset class="si-group">
            <legend>🗂 Planung</legend>
            <label class="share-flag"><input type="checkbox" class="aib-pl-all" checked /> <span>Alle Pläne &amp; Ordner</span></label>
            <div class="aib-pl-list hidden"></div>
          </fieldset>
        </div>
        <label class="aib-ttl-label">Die KI darf:
          <select class="aib-perm">
            <option value="read">👁 Nur lesen (ansehen, Vorschläge machen)</option>
            <option value="organize">🗂 Lesen und ordnen (Bereiche anlegen, Lernthemen verschieben, in Pläne eintragen)</option>
            <option value="all" selected>✍️ Lesen, ordnen und Inhalte anlegen (Arbeitsblätter und Quizze anlegen und überarbeiten)</option>
          </select>
        </label>
        <div class="confirm-actions"><button type="button" class="btn btn-primary btn-sm aib-btn-scope">💾 Speichern</button></div>
      </details>
      <details class="aia-card aib-chat-tips">
        <summary><strong>💬 Was du im KI-Chat schreiben kannst</strong></summary>
        <ul class="aib-log-list">
          <li>„Sieh dir in LearningModules mein Book <em>Elektrotechnik</em> an und schlag eine bessere Gliederung vor.“</li>
          <li>„Lege in LearningModules im Abschnitt <em>Gleichstrommotor</em> ein Arbeitsblatt zur Drehzahlsteuerung mit drei Aufgaben und Musterlösung an.“</li>
          <li>„Erstelle zu jedem Blatt im Abschnitt <em>PWM und H-Brücke</em> ein Quiz mit fünf Fragen und bette es ins Blatt ein.“</li>
          <li>„Bereite das Dokument <em>Motorschutz</em> neu auf – das Original hängt an.“ (Datei im Chat anhängen)</li>
        </ul>
      </details>
    </section>

    <section class="aia-pane" data-pane="paste" role="tabpanel">
      <div class="aia-sub" role="tablist" aria-label="Was">
        <button type="button" class="aia-subtab" role="tab" data-sub="new">✨ Neu erstellen</button>
        <button type="button" class="aia-subtab" role="tab" data-sub="change">✏️ Bestehendes ändern</button>
      </div>
      <div class="aia-subpane" data-subpane="new"></div>
      <div class="aia-subpane" data-subpane="change">
        <p class="hint">Anleitung mit dem jetzigen Stand kopieren, in einem beliebigen KI-Chat einfügen und sagen, was sich ändern
          soll. Die KI antwortet mit einem JSON-Block – den fügst du unten ein. Die Änderungen erscheinen oben zum
          <strong>Annehmen oder Ablehnen</strong>.</p>
        <div class="aia-card">
          <label class="aia-what"><input type="radio" name="aiaWhat" value="items" checked />
            <span><strong>📄 Dokumente oder Quizze überarbeiten</strong></span></label>
          <div class="aia-items"></div>
          <label class="aia-what"><input type="radio" name="aiaWhat" value="notebook" />
            <span><strong>🗂 Notizbuch ordnen</strong> <span class="hint">– Bereiche und Abschnitte anlegen, umbenennen, Lernthemen verschieben, Pläne</span></span></label>
        </div>
        <div class="aia-card aib-chat-ask hidden"></div>
        <div class="confirm-actions aia-left">
          <button type="button" class="btn btn-primary aia-copy">📋 Anleitung kopieren</button>
          <span class="aia-copied hint"></span>
        </div>
        <details class="aia-prompt hidden"><summary>Anleitung ansehen</summary>
          <textarea class="aib-prompt-text" rows="10" readonly></textarea></details>
        <div class="aia-card">
          <label><strong>📥 Antwort der KI einfügen</strong> <span class="hint">(der JSON-Block <code>{"operations": [...]}</code>, am besten über den Kopier-Knopf am Codeblock)</span>
            <textarea class="aib-batch-input" rows="6" spellcheck="false" placeholder='{"operations": [ ... ]}'></textarea></label>
          <div class="aib-batch-preview"></div>
          <div class="confirm-actions">
            <button type="button" class="btn btn-secondary aib-btn-dryrun" disabled>🔍 Vorschau</button>
            <button type="button" class="btn btn-primary aib-btn-apply" disabled>✅ Übernehmen</button>
          </div>
        </div>
      </div>
    </section>
  </div>`;
  const $ = (s) => root.querySelector(s);
  const $$ = (s) => [...root.querySelectorAll(s)];
  $('[data-subpane="new"]').appendChild(newPanel);

  // ---- Reiter ----
  let tab = localStorage.getItem(TAB_KEY) || 'new';
  const showTab = (t) => {
    tab = ['mcp', 'new', 'change'].includes(t) ? t : 'new';
    localStorage.setItem(TAB_KEY, tab);
    const pane = tab === 'mcp' ? 'mcp' : 'paste';
    $$('.aia-tab').forEach((b) => { const on = b.dataset.tab === pane; b.classList.toggle('active', on); b.setAttribute('aria-selected', String(on)); });
    $$('.aia-pane').forEach((p) => { p.hidden = p.dataset.pane !== pane; });
    $$('.aia-subtab').forEach((b) => { const on = b.dataset.sub === tab; b.classList.toggle('active', on); b.setAttribute('aria-selected', String(on)); });
    $$('.aia-subpane').forEach((p) => { p.hidden = p.dataset.subpane !== (tab === 'change' ? 'change' : 'new'); });
  };
  $$('.aia-tab').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab === 'mcp' ? 'mcp' : (tab === 'change' ? 'change' : 'new'))));
  $$('.aia-subtab').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.sub)));
  showTab(tab);

  // ---- Daten ----
  let sessions = [];
  let connections = [];
  let persistent = null;
  let onDone = null;
  const fmt = (iso) => new Date(iso).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' });
  const loadSessions = async () => {
    const [s, c] = await Promise.all([
      app.api.getAiBridgeSessions().catch(() => ({ sessions: [] })),
      app.api.getAiBridgeConnections().catch(() => ({ connections: [] })),
    ]);
    sessions = s?.sessions || [];
    connections = c?.connections || [];
    persistent = sessions.find((x) => x.persistent) || null;
    renderAll();
  };
  const changedSomething = async () => { await onDone?.(); };

  // ---- Zugang (MCP) ----
  const spanSel = $('.aia-span');
  spanSel.value = localStorage.getItem(SPAN_KEY) || '60';
  const remaining = (p) => {
    if (p.forever) return 'dauerhaft';
    const mins = Math.ceil((p.remainingSeconds || 0) / 60);
    const until = new Date(Date.now() + (p.remainingSeconds || 0) * 1000).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    return `noch ${mins >= 60 ? `${Math.floor(mins / 60)} Std. ${mins % 60} Min.` : `${mins} Min.`} (bis ${until} Uhr)`;
  };
  const renderAccess = () => {
    const on = !!persistent?.active;
    $('.aia-state').className = `aia-state ${on ? 'pl-in' : 'hint'}`;
    $('.aia-state').textContent = on ? `🟢 eingeschaltet · ${remaining(persistent)}` : '⚪ ausgeschaltet – die KI kann gerade nichts lesen oder ändern';
    $('.aia-on').textContent = on ? '↻ Übernehmen' : '▶ Einschalten';
    $('.aia-on').title = on ? 'Mit der gewählten Dauer neu einschalten' : '';
    $('.aia-off').classList.toggle('hidden', !on);
    if (on && persistent.forever) spanSel.value = '0';
    $('.aia-access-hint').textContent = connections.length || persistent
      ? 'Gilt für alle verbundenen KIs. Ausgeschaltet bleibt die Verbindung bestehen – die KI meldet dann „ausgeschaltet“.'
      : 'Noch keine KI verbunden: unter „❓ KI verbinden“ steht, wie es geht.';
    const badge = $('.aia-badge');
    badge.textContent = on ? '🟢' : '⚪';
    badge.title = on ? 'Zugang eingeschaltet' : 'Zugang ausgeschaltet';
  };
  const activate = async () => {
    localStorage.setItem(SPAN_KEY, spanSel.value);
    const minutes = Number(spanSel.value);
    let p = persistent;
    if (!p) {
      // Noch kein Zugang (weder OAuth noch Token): mit Token anlegen – der Zugang ist dann gleich eingeschaltet.
      const res = await app.api.createAiBridgeSession({ ...scopeOf(), persistent: true, ttlMinutes: minutes });
      if (bad(res)) { app.showToast(res?.message || 'Einschalten ging nicht.', 'error'); return; }
      freshToken = res.token || '';
      app.showToast('🟢 KI-Zugang eingeschaltet.', 'success');
      await loadSessions();
      return;
    }
    const res = await app.api.activateAiBridgeSession(p.id, minutes);
    if (bad(res)) app.showToast(res?.message || 'Einschalten ging nicht.', 'error');
    else app.showToast(minutes ? `🟢 KI-Zugang für ${minutes / 60} Std. eingeschaltet.` : '🟢 KI-Zugang dauerhaft eingeschaltet.', 'success');
    await loadSessions();
  };
  $('.aia-on').addEventListener('click', async (e) => { e.currentTarget.disabled = true; try { await activate(); } finally { e.currentTarget.disabled = false; } });
  $('.aia-off').addEventListener('click', async (e) => {
    if (!persistent) return;
    e.currentTarget.disabled = true;
    await app.api.revokeAiBridgeSession(persistent.id);
    e.currentTarget.disabled = false;
    app.showToast('⚪ KI-Zugang ausgeschaltet.', 'info');
    await loadSessions();
  });

  // ---- Verbundene KIs, Token, Hilfe ----
  let freshToken = '';
  const tokenUrl = (t) => `${mcpUrl}/${t}`;
  const renderConnections = () => {
    const box = $('.aib-connections');
    box.innerHTML = connections.length
      ? connections.map((c) => `<div class="aib-session-item">
          <div class="aib-session-head"><strong>${escapeHtml(c.clientName)}</strong> ·
            <span class="hint">verbunden am ${escapeHtml(fmt(c.createdAt))}, zuletzt aktiv: ${escapeHtml(fmt(c.lastActiveAt))}</span>
            <span class="aib-session-actions"><button type="button" class="btn btn-secondary btn-sm" data-disconnect="${escapeAttr(c.id)}" title="Verbindung sofort ungültig machen">Trennen</button></span>
          </div></div>`).join('')
      : `<p class="hint">Noch keine KI per Anmeldung verbunden${persistent ? ' – oder sie nutzt das Token (unter ❓)' : ''}.</p>`;
  };
  const renderToken = () => {
    $('.aib-token-box').innerHTML = `<div class="aib-session-item"><div class="aib-session-head">
        <strong>Token</strong> · ${persistent ? `<code>${escapeHtml(persistent.tokenPreview)}</code>` : '<span class="hint">noch keins</span>'}
        <span class="aib-session-actions"><button type="button" class="btn btn-secondary btn-sm aib-btn-new-token">${persistent ? '🔄 Neues Token' : '🔑 Token erzeugen'}</button></span>
      </div>
      ${freshToken ? `<div class="aib-fresh-token"><p><strong>✅ Neues Token – nur jetzt sichtbar.</strong> Das alte gilt nicht mehr.</p>
        <div class="aib-token-bar"><code class="aib-fresh-url">${escapeHtml(tokenUrl(freshToken))}</code>
          <button type="button" class="btn btn-secondary btn-sm" data-copy=".aib-fresh-url">📋 Adresse mit Token</button></div></div>` : ''}
    </div>`;
    $('.aib-cli-add').textContent = `claude mcp add --transport http -s user learningmodules ${tokenUrl(freshToken || 'lma_DEIN_TOKEN')}`;
    $('.aib-cli-hint').textContent = freshToken ? 'Enthält dein neues Token – fertig zum Einfügen.' : 'lma_DEIN_TOKEN durch dein Token ersetzen („🔄 Neues Token“, dann steht es hier schon drin).';
  };
  $('.aib-help-btn').addEventListener('click', (e) => {
    const open = $('.aib-help').classList.toggle('hidden') === false;
    e.currentTarget.setAttribute('aria-expanded', String(open));
  });
  root.addEventListener('click', async (e) => {
    const copy = e.target.closest('[data-copy]');
    if (copy) {
      const value = $(copy.dataset.copy)?.textContent;
      if (value && await copyWhenReady(Promise.resolve(value))) app.showToast('Kopiert.', 'success');
      return;
    }
    const disc = e.target.closest('[data-disconnect]');
    if (disc) {
      if (!await app.appConfirm('Verbindung zu dieser KI wirklich trennen? Die KI verliert sofort den Zugriff und muss dich bei der nächsten Benutzung erneut um Erlaubnis bitten.')) return;
      disc.disabled = true;
      const res = await app.api.disconnectAiBridgeConnection(disc.dataset.disconnect);
      if (bad(res)) { disc.disabled = false; app.showToast(res?.message || 'Trennen fehlgeschlagen.', 'error'); return; }
      app.showToast('🔌 Verbindung getrennt.', 'info');
      await loadSessions();
      return;
    }
    const nt = e.target.closest('.aib-btn-new-token');
    if (nt) {
      if (persistent && !await app.appConfirm('Neues Token erzeugen?\n\nDas bisherige Token gilt sofort nicht mehr – KIs, in denen es hinterlegt ist (z. B. Claude Code), musst du neu einrichten. Per OAuth verbundene KIs und offene Änderungen bleiben.')) return;
      nt.disabled = true;
      const res = await app.api.createAiBridgeSession({ ...scopeOf(), persistent: true, ttlMinutes: Number(spanSel.value) });
      nt.disabled = false;
      if (bad(res) || !res.token) { app.showToast(res?.message || 'Token konnte nicht erzeugt werden.', 'error'); return; }
      freshToken = res.token;
      app.showToast('🔑 Token erzeugt – der Zugang ist eingeschaltet.', 'success');
      await loadSessions();
    }
  });

  // ---- Was die KI darf ----
  let scopeFilled = false;
  const fillScope = async () => {
    if (scopeFilled) return;
    scopeFilled = true;
    const cached = app.notebooksView?._data;
    const [nb, plans] = await Promise.all([
      Array.isArray(cached?.nodes) ? { nodes: cached.nodes } : app.api.getNotebooks(),
      app.api.getPlans(),
    ]);
    const books = (nb?.nodes || []).filter((n) => !n.parentId).sort((a, b) => a.orderIndex - b.orderIndex);
    const topPlans = (plans?.nodes || []).filter((n) => !n.parentId && n.kind !== 'include').sort((a, b) => a.orderIndex - b.orderIndex);
    $('.aib-nb-list').innerHTML = books.map((b) => `<label class="share-flag"><input type="checkbox" name="aibNb" value="${escapeAttr(b.id)}" checked /> <span>${ICON[b.kind] || '📕'} ${escapeHtml(b.title)}</span></label>`).join('') || '<span class="hint">Noch keine Books vorhanden.</span>';
    $('.aib-pl-list').innerHTML = topPlans.map((p) => `<label class="share-flag"><input type="checkbox" name="aibPl" value="${escapeAttr(p.id)}" checked /> <span>${ICON[p.kind] || '📋'} ${escapeHtml(p.title)}</span></label>`).join('') || '<span class="hint">Noch keine Pläne vorhanden.</span>';
    applyScope();
  };
  const scopeOf = () => ({
    notebookNodeIds: $('.aib-nb-all').checked ? ['*'] : $$('input[name="aibNb"]:checked').map((x) => x.value),
    planNodeIds: $('.aib-pl-all').checked ? ['*'] : $$('input[name="aibPl"]:checked').map((x) => x.value),
    includeUnsorted: $('.aib-unsorted').checked,
    permissions: { organize: $('.aib-perm').value !== 'read', writeDocs: $('.aib-perm').value === 'all' },
  });
  const PERM = { read: 'nur lesen', organize: 'lesen und ordnen', all: 'lesen, ordnen, Inhalte anlegen' };
  const showScopeSummary = () => {
    const sc = scopeOf();
    const nb = sc.notebookNodeIds.includes('*') ? 'alle Books' : `${sc.notebookNodeIds.length} Book${sc.notebookNodeIds.length === 1 ? '' : 's'}`;
    const pl = sc.planNodeIds.includes('*') ? 'alle Pläne' : `${sc.planNodeIds.length} Plan/Pläne`;
    $('.aib-scope-summary').textContent = `– ${nb}, ${pl}, ${PERM[$('.aib-perm').value]}`;
  };
  const applyScope = () => {
    const sc = persistent?.scope;
    if (sc) {
      const pick = (allSel, name, ids) => {
        const all = (ids || []).includes('*');
        $(allSel).checked = all;
        $$(`input[name="${name}"]`).forEach((x) => { x.checked = all || ids.includes(x.value); });
      };
      pick('.aib-nb-all', 'aibNb', sc.notebookNodeIds);
      pick('.aib-pl-all', 'aibPl', sc.planNodeIds);
      $('.aib-unsorted').checked = sc.includeUnsorted !== false;
      $('.aib-perm').value = sc.permissions?.writeDocs ? 'all' : sc.permissions?.organize ? 'organize' : 'read';
    }
    $('.aib-nb-list').classList.toggle('hidden', $('.aib-nb-all').checked);
    $('.aib-pl-list').classList.toggle('hidden', $('.aib-pl-all').checked);
    showScopeSummary();
  };
  $('.aib-scope-box').addEventListener('toggle', () => { if ($('.aib-scope-box').open) void fillScope(); });
  $('.aib-scope-box').addEventListener('change', () => {
    $('.aib-nb-list').classList.toggle('hidden', $('.aib-nb-all').checked);
    $('.aib-pl-list').classList.toggle('hidden', $('.aib-pl-all').checked);
    showScopeSummary();
  });
  $('.aib-btn-scope').addEventListener('click', async (e) => {
    e.currentTarget.disabled = true;
    const res = await app.api.updateAiBridgeScope(scopeOf());
    e.currentTarget.disabled = false;
    if (bad(res)) { app.showToast(res?.message || 'Speichern ging nicht.', 'error'); return; }
    app.showToast('⚙️ Gespeichert – gilt für alle verbundenen KIs.', 'success');
    await loadSessions();
  });

  // ---- Offene KI-Änderungen (über den Reitern) ----
  const renderRuns = () => {
    const box = $('.aib-runs');
    const runs = sessions.flatMap((x) => (x.openRuns || []).map((r) => ({ ...r, sessionId: x.id })))
      .sort((a, b) => new Date(b.at) - new Date(a.at));
    if (!runs.length) { box.innerHTML = ''; return; }
    // Ablehnen geht je Sitzung nur für den neuesten offenen Lauf (spätere können darauf aufbauen).
    const newest = new Map();
    for (const r of runs) if (!newest.has(r.sessionId)) newest.set(r.sessionId, r.id);
    box.innerHTML = `<div class="aib-session-list aia-runs"><h4>🤖 Offene KI-Änderungen (${runs.length}) – annehmen oder ablehnen</h4>
      ${runs.map((r) => {
        const list = r.summaries.slice(0, 8).map((t) => `<li>${escapeHtml(t)}</li>`).join('')
          + (r.summaries.length > 8 ? `<li class="hint">… und ${r.summaries.length - 8} weitere</li>` : '');
        const canReject = newest.get(r.sessionId) === r.id;
        return `<div class="aib-session-item aib-run" data-session="${escapeAttr(r.sessionId)}" data-run="${escapeAttr(r.id)}">
          <div class="aib-session-head"><strong>${escapeHtml(fmt(r.at))}</strong> · ${r.summaries.length} Änderung${r.summaries.length === 1 ? '' : 'en'}
            ${r.drafts?.length ? ` · <span title="Schüler sehen bis zum Annehmen den bisherigen Stand">📝 ${r.drafts.length} als Entwurf</span>` : ''}
            <span class="aib-session-actions">
              <button type="button" class="btn btn-primary btn-sm" data-accept>✅ Annehmen</button>
              <button type="button" class="btn btn-secondary btn-sm" data-reject ${canReject ? '' : 'disabled title="Erst die neueren Änderungen dieser Sitzung annehmen oder ablehnen"'}>⏪ Ablehnen</button>
            </span></div>
          <ul class="aib-log-list">${list}</ul>
        </div>`;
      }).join('')}
    </div>`;
  };
  $('.aib-runs').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-accept],[data-reject]');
    if (!btn) return;
    const { session: sid, run } = btn.closest('.aib-run').dataset;
    btn.disabled = true;
    if (btn.hasAttribute('data-accept')) {
      const res = await app.api.acceptAiBridgeRun(sid, run);
      if (bad(res)) app.showToast(res?.message || 'Annehmen ging nicht.', 'error');
      else app.showToast(`✅ Angenommen.${res.notes?.length ? ` ${res.notes.join(' · ')}` : ''}`, 'success');
    } else {
      let res = await app.api.rejectAiBridgeRun(sid, run);
      if (res?.statusCode === 409 && await app.appConfirm(`${res.message}\n\nTrotzdem ablehnen?`)) res = await app.api.rejectAiBridgeRun(sid, run, true);
      if (res?.statusCode === 409) { btn.disabled = false; return; }
      if (bad(res)) app.showToast(res?.message || (res?.errors || []).join(' · ') || 'Ablehnen ging nicht.', 'error');
      else app.showToast('⏪ Abgelehnt – die Änderungen sind zurückgenommen.', 'success');
    }
    await changedSomething();
    await loadSessions();
  });

  // ---- Copy & Paste: Bestehendes ändern ----
  let items = []; // [{ id, title, kind: 'document'|'quiz' }]
  let pasteSession = null; // { id, key } – key: was die Anleitung betrifft
  const what = () => root.querySelector('input[name="aiaWhat"]:checked')?.value || 'items';
  const keyOf = () => (what() === 'notebook' ? 'notebook' : `items:${items.map((i) => i.id).join(',')}`);
  const renderItems = () => {
    const kind = items[0]?.kind;
    $('.aia-items').innerHTML = `${items.map((i) => `<span class="aia-chip">${i.kind === 'quiz' ? '🧠' : '📄'} ${escapeHtml(i.title || '')}
        <button type="button" class="aia-chip-x" data-drop="${escapeAttr(i.id)}" aria-label="Entfernen">✕</button></span>`).join('')}
      <button type="button" class="btn btn-secondary btn-sm aia-pick">＋ ${items.length ? 'Weitere' : 'Dokumente oder Quizze'} auswählen…</button>
      ${kind ? `<span class="hint">${kind === 'quiz' ? 'Nur Quizze zusammen' : 'Nur Dokumente zusammen'} – der Typ bleibt.</span>` : ''}`;
    // Ist die KI verbunden, geht es auch ohne Kopieren: der fertige Satz für den Chat.
    const ask = $('.aib-chat-ask');
    const live = persistent?.active && items.length && what() === 'items';
    ask.classList.toggle('hidden', !live);
    if (live) {
      const one = items.length === 1;
      const sentence = kind === 'quiz'
        ? `Überarbeite in LearningModules ${one ? 'das Quiz' : 'die Quizze'} ${items.map((d) => `„${d.title}“ (ID ${d.id})`).join(', ')}: …`
        : `Bereite in LearningModules ${one ? 'das Dokument' : 'die Dokumente'} ${items.map((d) => `„${d.title}“ (ID ${d.id})`).join(', ')} neu auf – das Original hängt an. Inhalte und Reihenfolge wie im Original.`;
      ask.innerHTML = `<p><strong>🔌 Deine KI ist verbunden</strong> – statt zu kopieren einfach im KI-Chat schreiben:</p>
        <div class="aib-token-bar"><code class="aib-chat-ask-text">${escapeHtml(sentence)}</code>
          <button type="button" class="btn btn-secondary btn-sm" data-copy=".aib-chat-ask-text">📋 Kopieren</button></div>`;
    }
    $('.aia-copy').disabled = what() === 'items' && !items.length;
  };
  root.querySelectorAll('input[name="aiaWhat"]').forEach((r) => r.addEventListener('change', renderItems));
  $('.aia-items').addEventListener('click', async (e) => {
    const drop = e.target.closest('[data-drop]');
    if (drop) { items = items.filter((i) => i.id !== drop.dataset.drop); renderItems(); return; }
    if (e.target.closest('.aia-pick')) {
      const picked = await pickItems(app, items[0]?.kind || null, new Set(items.map((i) => i.id)));
      if (picked?.length) {
        items = [...items, ...picked].slice(0, 30);
        root.querySelector('input[name="aiaWhat"][value="items"]').checked = true;
        renderItems();
      }
    }
  });

  const newPasteSession = async () => {
    const body = what() === 'notebook'
      ? { paste: true, notebookNodeIds: ['*'], planNodeIds: ['*'], includeUnsorted: true, permissions: { organize: true, writeDocs: false } }
      : { paste: true, regenerateModuleIds: items.map((i) => i.id) };
    return app.api.createAiBridgeSession(body);
  };
  $('.aia-copy').addEventListener('click', async () => {
    const btn = $('.aia-copy');
    btn.disabled = true;
    const job = newPasteSession();
    const copied = copyWhenReady(job.then((r) => { if (bad(r)) throw new Error(r?.message || 'Fehler'); return r.prompt; }));
    const res = await job;
    btn.disabled = false;
    if (bad(res)) { app.showToast(res?.message || 'Anleitung konnte nicht erzeugt werden.', 'error'); return; }
    pasteSession = { id: res.session.id, key: keyOf() };
    $('.aib-prompt-text').value = res.prompt;
    $('.aia-prompt').classList.remove('hidden');
    const ok = await copied;
    $('.aia-copied').textContent = ok
      ? `✅ Kopiert – im KI-Chat einfügen${what() === 'items' && items[0]?.kind !== 'quiz' ? ', das Original als Anhang dazugeben' : ''} und den Wunsch dazuschreiben.`
      : '⚠️ Bitte unter „Anleitung ansehen“ markieren und mit Strg+C kopieren.';
  });

  const batchInput = $('.aib-batch-input');
  const batchPreview = $('.aib-batch-preview');
  const btnDry = $('.aib-btn-dryrun');
  const btnApply = $('.aib-btn-apply');
  batchInput.addEventListener('input', () => {
    const has = !!batchInput.value.trim();
    btnDry.disabled = !has;
    btnApply.disabled = !has;
  });
  const runBatch = async (dryRun) => {
    let parsed;
    try { parsed = parseBatchJson(batchInput.value); } catch (err) {
      batchPreview.innerHTML = `<p class="login-error">❌ ${escapeHtml(err.message)}</p>`;
      return;
    }
    btnDry.disabled = true;
    btnApply.disabled = true;
    // Die Sitzung gibt nur die Reichweite vor; fehlt sie (Seite neu geladen, aufgeräumt), wird sie neu angelegt.
    if (!pasteSession || pasteSession.key !== keyOf()) {
      const s = await newPasteSession();
      if (!bad(s)) pasteSession = { id: s.session.id, key: keyOf() };
    }
    let res = pasteSession ? await app.api.runAiBridgeBatch(pasteSession.id, { ...parsed, dryRun }) : null;
    if (res?.statusCode === 404) {
      const s = await newPasteSession();
      if (!bad(s)) { pasteSession = { id: s.session.id, key: keyOf() }; res = await app.api.runAiBridgeBatch(pasteSession.id, { ...parsed, dryRun }); }
    }
    btnDry.disabled = false;
    btnApply.disabled = false;
    if (bad(res)) {
      batchPreview.innerHTML = `<p class="login-error">❌ ${escapeHtml(res?.message || 'Ausführung fehlgeschlagen.')}</p>
        <p class="hint">Die Meldung in den KI-Chat kopieren – die KI korrigiert dann ihre Antwort.</p>`;
      return;
    }
    const itemsHtml = (res.results || []).map((r) => `<li>${escapeHtml(r.summary)}</li>`).join('');
    batchPreview.innerHTML = `<p><strong>${dryRun ? '🔍 Vorschau gültig' : '✅ Übernommen – oben annehmen oder ablehnen'}: ${res.count} Schritt${res.count === 1 ? '' : 'e'}</strong></p>
      <ul class="si-preview">${itemsHtml}</ul>`;
    if (!dryRun) {
      batchInput.value = '';
      btnDry.disabled = true;
      btnApply.disabled = true;
      await changedSomething();
      await loadSessions();
    }
  };
  btnDry.addEventListener('click', () => void runBatch(true));
  btnApply.addEventListener('click', () => void runBatch(false));

  const renderAll = () => {
    renderAccess();
    renderConnections();
    renderToken();
    renderRuns();
    renderItems();
    if (scopeFilled) applyScope(); else showScopeSummary();
  };
  renderAll();

  return {
    /** Seite zeigen: `tab` 'mcp' | 'new' | 'change' (sonst der zuletzt benutzte), `items` vorauswählen. */
    show({ tab: t = null, items: preset = null, onDone: done = null } = {}) {
      if (done) onDone = done;
      if (preset?.length) {
        items = preset;
        root.querySelector('input[name="aiaWhat"][value="items"]').checked = true;
      }
      if (t) showTab(t);
      renderItems();
      void loadSessions();
    },
    refresh: loadSessions,
  };
}

/** Auswahl: eigene Dokumente bzw. Quizze aus dem Notizbuch – `kind` legt fest, was dazukommen darf. */
async function pickItems(app, kind, have) {
  const cached = app.notebooksView?._data;
  const tree = Array.isArray(cached?.topics) ? cached : await app.api.getNotebooks();
  const nodes = new Map((tree?.nodes || []).map((n) => [n.id, n]));
  const placeOf = new Map((tree?.placements || []).map((p) => [p.topicId, p.nodeId || null]));
  const pathOf = (nodeId) => {
    const parts = [];
    for (let n = nodes.get(nodeId); n; n = nodes.get(n.parentId)) parts.unshift(n.title);
    return parts.length ? parts.join(' › ') : 'Unsortiert';
  };
  const all = [];
  for (const t of tree?.topics || []) {
    if (t.isOwn === false) continue;
    for (const m of t.modules || []) {
      if (!m || have.has(m.id)) continue;
      const k = m.type === 'document' && !m.parentId ? 'document' : AI_QUIZZES.includes(m.type) ? 'quiz' : null;
      if (!k || (kind && k !== kind)) continue;
      all.push({ id: m.id, title: m.title || t.title || '', kind: k, path: `${pathOf(placeOf.get(t.id))} › ${t.title || ''}` });
    }
  }
  return new Promise((resolve) => {
    const overlay = document.createElement('div');
    overlay.className = 'confirm-overlay';
    overlay.innerHTML = `<div class="import-modules-card ds-quiz-picker">
        <h3>Auswählen, was die KI überarbeiten soll</h3>
        <p class="hint">${kind ? (kind === 'quiz' ? 'Weitere Quizze' : 'Weitere Dokumente') : 'Dokumente oder Quizze – nicht gemischt'}. Mehrere mit Häkchen.</p>
        <input type="search" class="search-input ds-quiz-search" placeholder="Suchen …" aria-label="Suchen">
        <div class="aia-pick-list"></div>
        <div class="confirm-actions">
          <button type="button" class="btn btn-secondary aia-pick-cancel">Abbrechen</button>
          <button type="button" class="btn btn-primary aia-pick-ok" disabled>Übernehmen</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);
    const list = overlay.querySelector('.aia-pick-list');
    const search = overlay.querySelector('.ds-quiz-search');
    const chosen = new Map();
    const render = () => {
      const q = search.value.trim().toLowerCase();
      const k = kind || [...chosen.values()][0]?.kind || null;
      const hits = all.filter((x) => (!k || x.kind === k) && (!q || `${x.title} ${x.path}`.toLowerCase().includes(q))).slice(0, 200);
      list.innerHTML = hits.map((x) => `<label class="share-flag aia-pick-item"><input type="checkbox" value="${escapeAttr(x.id)}" ${chosen.has(x.id) ? 'checked' : ''}>
          <span>${x.kind === 'quiz' ? '🧠' : '📄'} ${escapeHtml(x.title)} <small class="ds-quiz-from">${escapeHtml(x.path)}</small></span></label>`).join('')
        || '<p class="hint">Nichts gefunden.</p>';
      overlay.querySelector('.aia-pick-ok').disabled = !chosen.size;
    };
    list.addEventListener('change', (e) => {
      const x = all.find((i) => i.id === e.target.value);
      if (!x) return;
      if (e.target.checked) chosen.set(x.id, x); else chosen.delete(x.id);
      render();
    });
    const done = (v) => { overlay.remove(); resolve(v); };
    search.addEventListener('input', render);
    overlay.querySelector('.aia-pick-cancel').addEventListener('click', () => done(null));
    overlay.querySelector('.aia-pick-ok').addEventListener('click', () => done([...chosen.values()].map(({ id, title, kind: k }) => ({ id, title, kind: k }))));
    overlay.addEventListener('click', (e) => { if (e.target === overlay) done(null); });
    render();
    search.focus();
  });
}
