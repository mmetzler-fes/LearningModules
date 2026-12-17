import { escapeHtml } from '../utils.js';
import { targetTree, openAtStart, filterTargets } from '../target-tree.js';

// ==================== ZIEL WÄHLEN: BAUM MIT FILTER ====================
//
// Für „Verschieben nach …“ in Notizbuch, Planung und Klassennotizbuch. Ein
// Eintrag: { icon, label, depth, value, disabled, heading, note, here, extra }
// in Baumreihenfolge. `here`: jetziger Platz, `extra`: { label, value } – ein
// kleiner Knopf am Eintrag, z. B. „neues Lernthema hier“.

/**
 * Filterfeld und Baum in `box` zeichnen; `onPick(value)` bei einem Klick auf ein Ziel.
 * `keepSelected`: das gewählte Ziel bleibt markiert (Dialoge mit eigenem Knopf).
 */
export function mountTargetTree(box, entries, onPick, { keepSelected = false } = {}) {
  const tree = targetTree(entries);
  const open = openAtStart(tree);
  let toggled = new Set(); // beim Filtern von Hand umgeschaltet
  let selected = null;
  box.innerHTML = `
    <input type="search" class="search-input pt-filter" placeholder="🔍 Filtern, z. B. „javascript schleifen“" aria-label="Ziele filtern" autocomplete="off" />
    <div class="nb-targets pt-tree"></div>`;
  const filter = box.querySelector('.pt-filter');
  const list = box.querySelector('.pt-tree');
  const isOpen = (n) => n.kids.length > 0 && (filter.value.trim() ? !!n.open !== toggled.has(n.key) : open.has(n.key));

  const draw = () => {
    const active = list.contains(document.activeElement) ? document.activeElement : null;
    const focus = active && [active.dataset.act, active.dataset.i];
    const row = (n, depth) => {
      const e = n.entry;
      const on = isOpen(n);
      // Nicht wählbare Ordner klappt ein Klick auf den Namen auf.
      const fixed = e.disabled && !n.kids.length;
      return `<div class="nb-target-row ${n.hit ? 'pt-hit' : ''} ${selected === n.key ? 'pt-selected' : ''}" style="--depth:${depth}">
          ${n.kids.length ? `<button type="button" class="pm-twisty" tabindex="-1" data-act="toggle" data-i="${n.i}" aria-expanded="${on}" aria-label="${on ? 'Zuklappen' : 'Aufklappen'}">${on ? '▾' : '▸'}</button>` : '<span class="pm-twisty-space"></span>'}
          <button type="button" class="nb-target ${e.heading ? 'nb-target-heading' : ''} ${e.disabled ? 'pt-off' : ''}" data-act="${e.disabled ? 'toggle' : 'pick'}" data-i="${n.i}" ${fixed ? 'disabled' : ''}>
            ${e.icon ? `${e.icon} ` : ''}<span class="pt-name">${escapeHtml(e.label)}</span>${e.note || e.here ? ` <span class="hint">${escapeHtml(e.note || '(hier)')}</span>` : ''}</button>
          ${e.extra ? `<button type="button" class="btn btn-secondary btn-sm nb-target-extra" data-act="extra" data-i="${n.i}">${escapeHtml(e.extra.label)}</button>` : ''}
        </div>${on ? n.kids.map((k) => row(k, depth + 1)).join('') : ''}`;
    };
    shown = filterTargets(tree, filter.value);
    list.innerHTML = shown.map((n) => row(n, 0)).join('') || `<p class="hint pt-none">${filter.value.trim() ? 'Kein Ziel passt zum Filter.' : 'Kein passendes Ziel vorhanden.'}</p>`;
    if (focus) list.querySelector(`[data-act="${focus[0]}"][data-i="${focus[1]}"]`)?.focus({ preventScroll: true });
  };
  let shown = [];
  const find = (key, nodes = shown) => { for (const n of nodes) { const f = n.key === key ? n : find(key, n.kids); if (f) return f; } return null; };
  const toggle = (key) => {
    const set = filter.value.trim() ? toggled : open;
    if (set.has(key)) set.delete(key); else set.add(key);
    draw();
  };

  list.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-act]');
    if (!btn) return;
    const { act, i } = btn.dataset;
    if (act === 'toggle') { toggle(i); return; }
    if (keepSelected) { selected = i; draw(); }
    onPick(act === 'extra' ? entries[Number(i)].extra.value : entries[Number(i)].value);
  });
  filter.addEventListener('input', () => { toggled = new Set(); draw(); });
  // Tastatur: ↓ aus dem Filter in die Liste, ↑↓ wandern, ←→ klappen zu und auf, Eingabe wählt.
  const targets = () => [...list.querySelectorAll('.nb-target:not(:disabled)')];
  filter.addEventListener('keydown', (ev) => {
    if (ev.key !== 'ArrowDown' && ev.key !== 'Enter') return;
    ev.preventDefault();
    const hits = [...list.querySelectorAll('.pt-hit > .nb-target[data-act="pick"]')];
    if (ev.key === 'Enter' && hits.length === 1) hits[0].click();
    else (hits[0] || targets()[0])?.focus();
  });
  list.addEventListener('keydown', (ev) => {
    const btn = ev.target.closest('.nb-target');
    if (!btn) return;
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      const all = targets();
      const next = all[all.indexOf(btn) + (ev.key === 'ArrowDown' ? 1 : -1)];
      if (next) next.focus(); else if (ev.key === 'ArrowUp') filter.focus();
    } else if (ev.key === 'ArrowRight' || ev.key === 'ArrowLeft') {
      const n = find(btn.dataset.i);
      if (n?.kids.length && isOpen(n) !== (ev.key === 'ArrowRight')) { ev.preventDefault(); toggle(n.key); }
    }
  });
  draw();
  list.querySelector('.hint:not(.pt-none)')?.closest('.nb-target-row')?.scrollIntoView({ block: 'nearest' });
  return { focus: () => filter.focus() };
}

/** Dialog „Ziel wählen“: liefert den Wert des gewählten Eintrags oder undefined (abgebrochen). */
export function pickTarget(title, entries, { hint = '' } = {}) {
  return new Promise((resolve) => {
    const overlay = document.createElement('div');
    overlay.className = 'confirm-overlay pl-dialog';
    overlay.innerHTML = `<div class="import-modules-card nb-dialog" role="dialog" aria-modal="true">
        <h3>${escapeHtml(title)}</h3>
        ${hint ? `<p class="hint">${escapeHtml(hint)}</p>` : ''}
        <div class="pt-box"></div>
        <div class="confirm-actions"><button type="button" class="btn btn-secondary btn-cancel">Abbrechen</button></div>
      </div>`;
    document.body.appendChild(overlay);
    const done = (v) => { overlay.remove(); resolve(v); };
    const view = mountTargetTree(overlay.querySelector('.pt-box'), entries, done);
    overlay.querySelector('.btn-cancel').addEventListener('click', () => done(undefined));
    overlay.addEventListener('click', (e) => { if (e.target === overlay) done(undefined); });
    overlay.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(undefined); } });
    view.focus();
  });
}
