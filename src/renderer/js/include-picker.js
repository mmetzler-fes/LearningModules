import { escapeHtml } from './utils.js';
import { newBlockId } from '../lm-editor/src/doc/ids.js';
import { refreshInclude, unlinkInclude } from '../lm-editor/src/doc/include.js';

/**
 * Dokument einbinden (Baustein include, docs/plan-links-zusammenstellen.md Stufe C) – für den Modul-Editor
 * (docspec-editor.js). Wählbar ist das Dokument jedes eigenen Lernthemas (auch übernommener Kopien), nicht
 * das eigene und keines mit bloßem Nutzungsrecht. Der Baustein trägt eine Abschrift; gepflegt wird an der
 * Quelle, der Server zieht die Abschrift nach jedem Speichern der Quelle nach (src/links/include-sync.ts).
 */
const SHOW_MAX = 150;
const token = () => sessionStorage.getItem('lm_token') || localStorage.getItem('lm_token') || '';
const authed = (init = {}) => ({ ...init, headers: { ...(init.headers || {}), ...(token() ? { Authorization: `Bearer ${token()}` } : {}) } });

async function notebookTree() {
  try {
    const res = await fetch('/api/notebooks', authed());
    return res.ok ? await res.json() : null;
  } catch (_) { return null; }
}

/** Das Dokument eines Lernthemas: { title, spec, orientation } – oder ein Fehlertext. */
export async function fetchIncludeSource(topicId) {
  const res = await fetch(`/api/topics/${encodeURIComponent(topicId)}/modules`, authed());
  if (!res.ok) return { error: res.status === 404 ? 'Das Lernthema gibt es nicht mehr.' : 'Das Lernthema ließ sich nicht laden.' };
  const modules = await res.json();
  const doc = (Array.isArray(modules) ? modules : []).find((m) => m && m.type === 'document' && !m.parentId);
  let content = doc?.content;
  if (typeof content === 'string') { try { content = JSON.parse(content); } catch (_) { content = null; } }
  const spec = content?.spec;
  if (!doc || !Array.isArray(spec?.content)) return { error: 'Das Lernthema hat kein Dokument.' };
  // Ausrichtung der Quelle (folgt ihrer Vorlage, OrientationSyncService): steht das Blatt anders, wird die Abschrift ein Bereich.
  const orientation = spec.orientation === 'landscape' ? 'landscape' : 'portrait';
  return { title: doc.title || '', spec, orientation };
}

/**
 * Wo ist das Lernthema eingebunden ({ usedIn: [{ topicId, title, exam, changed }] }), und ist es eine Klassenarbeit:
 * wie viele haben sie begonnen bzw. abgegeben ({ exam: { assigned, started, submitted } }). null, wenn nicht abrufbar.
 */
export async function fetchIncludeStatus(topicId) {
  if (!topicId) return null;
  try {
    const res = await fetch(`/api/worksheets/includes/${encodeURIComponent(topicId)}`, authed());
    return res.ok ? await res.json() : null;
  } catch (_) { return null; }
}

/** Baustein mit frischer Abschrift der Quelle (Titel = Lernthema). */
export async function includeFromSource(include, topicTitle = '') {
  const src = await fetchIncludeSource(include.topicId);
  if (src.error) return src;
  return { block: refreshInclude(include, src.spec, { title: topicTitle || include.title || src.title, sourceOrientation: src.orientation }) };
}

/** Auswahl: eigene Lernthemen mit Dokument, zuerst die des Abschnitts. Ergebnis: Baustein include oder null. */
export async function pickInclude(topicId = null) {
  const tree = await notebookTree();
  const nodes = new Map((tree?.nodes || []).map((n) => [n.id, n]));
  const placeOf = new Map((tree?.placements || []).map((p) => [p.topicId, p.nodeId || null]));
  const pathOf = (nodeId) => {
    const parts = [];
    for (let n = nodes.get(nodeId); n; n = nodes.get(n.parentId)) parts.unshift(n.title);
    return parts.length ? parts.join(' › ') : 'Unsortiert';
  };
  const items = (tree?.topics || [])
    .filter((t) => t.isOwn !== false && t.id !== topicId && (t.modules || []).some((m) => m && m.type === 'document' && !m.parentId))
    .map((t) => ({ id: t.id, title: t.title || 'Lernthema', path: pathOf(placeOf.get(t.id)), near: (placeOf.get(t.id) ?? null) === (placeOf.get(topicId) ?? null) }));
  const groups = [
    { key: 'near', title: 'In diesem Abschnitt', items: items.filter((x) => x.near) },
    { key: 'all', title: 'Alle Lernthemen', items: items.filter((x) => !x.near) },
  ];
  return new Promise((resolve) => {
    const overlay = document.createElement('div');
    overlay.className = 'confirm-overlay';
    overlay.innerHTML = `<div class="import-modules-card ds-quiz-picker">
        <h3>🔗 Dokument einbinden</h3>
        <p class="hint">${items.length
          ? 'Das Dokument eines anderen Lernthemas steht hier an dieser Stelle – zum Beispiel einzelne Aufgaben in einer Klassenarbeit. Bearbeitet wird es an der Quelle: Jede Änderung dort kommt beim Speichern von selbst hierher. Klassenarbeiten, die schon zugewiesen sind, behalten ihren Stand, bis du die Änderung übernimmst. Mit „Verbindung lösen“ wird daraus jederzeit eine eigene Kopie.'
          : 'Es gibt noch kein anderes eigenes Lernthema mit Dokument.'}</p>
        <input type="search" class="search-input ds-quiz-search" placeholder="Lernthema suchen …" aria-label="Lernthema suchen">
        <div class="ds-quiz-groups"></div>
        <p class="hint ds-inc-status" role="status"></p>
        <div class="confirm-actions"><button type="button" class="btn btn-secondary ds-q-cancel">Abbrechen</button></div>
      </div>`;
    document.body.appendChild(overlay);
    const box = overlay.querySelector('.ds-quiz-groups');
    const search = overlay.querySelector('.ds-quiz-search');
    const status = overlay.querySelector('.ds-inc-status');
    const render = () => {
      const q = search.value.trim().toLowerCase();
      const hit = (x) => !q || `${x.title} ${x.path}`.toLowerCase().includes(q);
      box.innerHTML = groups.map((g) => {
        const list = g.items.filter(hit);
        if (!list.length) return '';
        const shown = list.slice(0, SHOW_MAX);
        return `<section class="ds-quiz-group"><h4>${escapeHtml(g.title)}</h4>
          <div class="ds-quiz-choices">${shown.map((x) => `<button type="button" class="btn btn-secondary ds-quiz-choice" data-id="${escapeHtml(x.id)}" title="${escapeHtml(`${x.path} › ${x.title}`)}">${escapeHtml(x.title)}<small class="ds-quiz-from">${escapeHtml(x.path)}</small></button>`).join('')}</div>
          ${list.length > shown.length ? `<p class="hint">… und ${list.length - shown.length} weitere – Suche eingrenzen.</p>` : ''}</section>`;
      }).join('');
      box.querySelectorAll('.ds-quiz-choice').forEach((btn) => btn.addEventListener('click', async () => {
        const t = items.find((x) => x.id === btn.dataset.id);
        status.textContent = `⏳ „${t.title}“ wird geladen …`;
        const res = await includeFromSource({ type: 'include', id: newBlockId(), topicId: t.id, blocks: [] }, t.title);
        if (res.error) { status.textContent = `❌ ${res.error}`; return; }
        done(res.block);
      }));
    };
    const done = (v) => { overlay.remove(); resolve(v); };
    search.addEventListener('input', render);
    overlay.querySelector('.ds-q-cancel').addEventListener('click', () => done(null));
    overlay.addEventListener('click', (ev) => { if (ev.target === overlay) done(null); });
    render();
    search.focus();
  });
}

/**
 * Doppelklick auf ein eingebundenes Dokument: übernehmen (frische Abschrift), Verbindung lösen (eigene Kopie),
 * entfernen. `apply(next)`: Baustein oder Liste von Bausteinen an seiner Stelle; `remove()`.
 */
export function openIncludeDialog(block, { apply, remove, topicId = null }) {
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  const at = block.at ? new Date(block.at).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' }) : '';
  overlay.innerHTML = `<div class="import-modules-card">
      <h3>🔗 ${escapeHtml(block.title || 'Eingebundenes Dokument')}</h3>
      <p class="hint">Eingebunden aus dem Lernthema „${escapeHtml(block.title || '')}“ – bearbeitet wird es dort.${at ? ` Stand: ${escapeHtml(at)}.` : ''}</p>
      ${block.changed ? '<p class="hint"><strong>⚠️ Die Quelle wurde geändert.</strong> Mit „Übernehmen“ kommt der neue Stand hierher.</p>' : ''}
      <p class="hint ds-inc-exam" hidden></p>
      <p class="hint ds-inc-status" role="status"></p>
      <div class="confirm-actions">
        <button type="button" class="btn btn-primary ds-inc-take">↻ ${block.changed ? 'Änderung übernehmen' : 'Neu von der Quelle holen'}</button>
        <button type="button" class="btn btn-secondary ds-inc-unlink" title="Die Bausteine bleiben hier als eigene Kopie stehen – Änderungen an der Quelle kommen nicht mehr an">⛓ Verbindung lösen</button>
        <button type="button" class="btn btn-danger ds-inc-remove">Entfernen</button>
        <button type="button" class="btn btn-secondary ds-inc-close">Schließen</button>
      </div>
    </div>`;
  document.body.appendChild(overlay);
  const status = overlay.querySelector('.ds-inc-status');
  const close = () => overlay.remove();
  // Klassenarbeit, die schon läuft: vor dem Übernehmen sagen, wie viele schon begonnen/abgegeben haben.
  let exam = null;
  const examLoaded = fetchIncludeStatus(topicId).then((st) => {
    exam = st?.exam || null;
    const el = overlay.querySelector('.ds-inc-exam');
    if (!exam?.assigned) return;
    el.hidden = false;
    el.innerHTML = exam.started
      ? `<strong>⚠️ Klassenarbeit läuft:</strong> ${exam.started} Schüler ${exam.started === 1 ? 'hat' : 'haben'} begonnen, ${exam.submitted} abgegeben. Antworten zu geänderten Aufgaben passen nach dem Übernehmen evtl. nicht mehr.`
      : 'Diese Klassenarbeit ist zugewiesen und behält ihren Stand, bis du übernimmst. Begonnen hat noch niemand.';
  });
  overlay.querySelector('.ds-inc-close').addEventListener('click', close);
  overlay.addEventListener('click', (ev) => { if (ev.target === overlay) close(); });
  overlay.querySelector('.ds-inc-remove').addEventListener('click', () => { close(); remove(); });
  overlay.querySelector('.ds-inc-unlink').addEventListener('click', () => {
    if (!confirm('Verbindung lösen? Die Bausteine bleiben hier als eigene Kopie – Änderungen an der Quelle kommen dann nicht mehr an.')) return;
    close();
    apply(unlinkInclude(block));
  });
  overlay.querySelector('.ds-inc-take').addEventListener('click', async () => {
    await examLoaded;
    if (exam?.started && !confirm(`${exam.started} Schüler ${exam.started === 1 ? 'hat' : 'haben'} die Klassenarbeit schon begonnen (${exam.submitted} abgegeben). Trotzdem den neuen Stand der Quelle übernehmen?`)) return;
    status.textContent = '⏳ Quelle wird geladen …';
    const res = await includeFromSource(block);
    if (res.error) { status.textContent = `❌ ${res.error}`; return; }
    close();
    apply(res.block);
  });
}
