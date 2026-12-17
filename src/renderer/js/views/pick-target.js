import { escapeHtml, escapeAttr } from '../utils.js';
import { targetTree, openAtStart, filterTargets, checkUnits, checkState } from '../target-tree.js';

// ==================== GEMEINSAMER AUSWAHLBAUM MIT FILTER ====================
//
// Jede Auswahl aus Notizbuch, Planung und Klassennotizbuch läuft hier durch:
// Verschieben nach …, Zuweisen, Quiz einfügen, Dokument einbinden, Material
// und Auswahl für die KI, Schülerfreigaben, Struktur-Import, Moodle, Shop.
// Die Einträge beschreibt target-tree.js (notebookEntries, topicEntries).
//
// Anklicken: `onPick(value)`; mit `keepSelected` bleibt das Ziel markiert
// (Dialoge mit eigenem Knopf). `extra`: { label, value } – kleiner Knopf am
// Eintrag, z. B. „neues Lernthema hier“.
// Ankreuzen: `checks: { get(entry) → true|'some'|false, set(entry, an) }`,
// danach `onChange()`. Ein Häkchen am Ordner schaltet alles (Sichtbare) darunter.

/** Baum in `box` zeichnen. → { focus, refresh, update(entries), reveal } */
export function mountTargetTree(box, entries, onPick, {
  keepSelected = false, selected = undefined, checks = null, onChange = null, placeholder = '🔍 Filtern, z. B. „javascript schleifen“', empty = 'Kein passendes Ziel vorhanden.',
} = {}) {
  let tree = targetTree(entries);
  let open = openAtStart(tree, checks?.get);
  let toggled = new Set(); // beim Filtern von Hand umgeschaltet
  let picked = keepSelected && selected !== undefined ? entries.find((e) => !e.disabled && e.value === selected) : null;
  box.innerHTML = `
    <input type="search" class="search-input pt-filter" placeholder="${escapeAttr(placeholder)}" aria-label="Auswahl filtern" autocomplete="off" />
    <div class="nb-targets pt-tree"></div>`;
  const filter = box.querySelector('.pt-filter');
  const list = box.querySelector('.pt-tree');
  let shown = new Map(); // key → Knoten, wie gezeichnet
  const isOpen = (n) => n.kids.length > 0 && (filter.value.trim() ? !!n.open !== toggled.has(n.key) : open.has(n.key));

  const rowHtml = (n, depth) => {
    shown.set(n.key, n);
    const e = n.entry;
    const on = isOpen(n);
    const key = escapeAttr(n.key);
    const name = `${e.icon ? `${e.icon} ` : ''}<span class="pt-name">${escapeHtml(e.label)}</span>`;
    const note = e.note || (e.here ? '(hier)' : '');
    const twisty = n.kids.length
      ? `<button type="button" class="pt-twisty" tabindex="-1" data-act="toggle" data-key="${key}" aria-expanded="${on}" aria-label="${on ? 'Zuklappen' : 'Aufklappen'}">${on ? '▾' : '▸'}</button>`
      : '<span class="pt-twisty"></span>';
    let item;
    if (checks) {
      const s = checkState(n, checks.get);
      const count = e.disabled ? `${s.on ? `${s.on} von ` : ''}${s.total}` : '';
      item = `<label class="nb-target"><input type="checkbox" class="pt-item" data-key="${key}" ${s.state === true ? 'checked' : ''} ${s.state === 'some' ? 'data-some' : ''} />
        <span>${name}${[count, note].filter(Boolean).map((x) => ` <span class="hint">${escapeHtml(x)}</span>`).join('')}</span></label>`;
    } else {
      // Nicht wählbare Ordner klappt ein Klick auf den Namen auf.
      item = `<button type="button" class="nb-target pt-item ${e.heading ? 'nb-target-heading' : ''} ${e.disabled ? 'pt-off' : ''}" data-act="${e.disabled ? 'toggle' : 'pick'}" data-key="${key}" ${e.disabled && !n.kids.length ? 'disabled' : ''}>
        ${name}${note ? ` <span class="hint">${escapeHtml(note)}</span>` : ''}</button>`;
    }
    return `<div class="nb-target-row ${n.hit ? 'pt-hit' : ''} ${e.here ? 'pt-here' : ''} ${picked && picked === e ? 'pt-selected' : ''}" style="--depth:${depth}">${twisty}${item}
        ${e.extra ? `<button type="button" class="btn btn-secondary btn-sm nb-target-extra" data-act="extra" data-key="${key}">${escapeHtml(e.extra.label)}</button>` : ''}
      </div>${on ? n.kids.map((k) => rowHtml(k, depth + 1)).join('') : ''}`;
  };
  const draw = () => {
    const active = list.contains(document.activeElement) ? document.activeElement : null;
    const focus = active && [active.dataset.act || '', active.dataset.key];
    const top = list.scrollTop;
    shown = new Map();
    list.innerHTML = filterTargets(tree, filter.value).map((n) => rowHtml(n, 0)).join('')
      || `<p class="hint pt-none">${filter.value.trim() ? 'Nichts passt zum Filter.' : escapeHtml(empty)}</p>`;
    list.querySelectorAll('[data-some]').forEach((c) => { c.indeterminate = true; });
    list.scrollTop = top;
    if (focus) [...list.querySelectorAll('[data-key]')].find((x) => (x.dataset.act || '') === focus[0] && x.dataset.key === focus[1])?.focus({ preventScroll: true });
  };
  const toggle = (key) => {
    const set = filter.value.trim() ? toggled : open;
    if (set.has(key)) set.delete(key); else set.add(key);
    draw();
  };

  list.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-act]');
    if (!btn) return;
    const { act, key } = btn.dataset;
    if (act === 'toggle') { toggle(key); return; }
    const e = shown.get(key).entry;
    if (keepSelected) { picked = e; draw(); }
    onPick?.(act === 'extra' ? e.extra.value : e.value, e);
  });
  list.addEventListener('change', (ev) => {
    const node = shown.get(ev.target.dataset.key);
    if (!checks || !node) return;
    const on = ev.target.checked;
    for (const e of checkUnits(node)) checks.set(e, on);
    draw();
    onChange?.();
  });
  filter.addEventListener('input', () => { toggled = new Set(); list.scrollTop = 0; draw(); });
  // Tastatur: ↓ aus dem Filter in die Liste, ↑↓ wandern, ←→ klappen zu und auf, Eingabe wählt.
  const items = () => [...list.querySelectorAll('.pt-item:not(:disabled)')];
  filter.addEventListener('keydown', (ev) => {
    if (ev.key !== 'ArrowDown' && ev.key !== 'Enter') return;
    ev.preventDefault();
    const hits = items().filter((x) => shown.get(x.dataset.key)?.hit && !shown.get(x.dataset.key).entry.disabled);
    if (ev.key === 'Enter' && hits.length === 1 && !checks) hits[0].click();
    else (hits[0] || items()[0])?.focus();
  });
  list.addEventListener('keydown', (ev) => {
    const item = ev.target.closest('.pt-item');
    if (!item) return;
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      const all = items();
      const next = all[all.indexOf(item) + (ev.key === 'ArrowDown' ? 1 : -1)];
      if (next) next.focus(); else if (ev.key === 'ArrowUp') filter.focus();
    } else if (ev.key === 'ArrowRight' || ev.key === 'ArrowLeft') {
      const n = shown.get(item.dataset.key);
      if (n?.kids.length && isOpen(n) !== (ev.key === 'ArrowRight')) { ev.preventDefault(); toggle(n.key); }
    } else if (ev.key === 'Enter' && checks) {
      ev.preventDefault(); // nicht das Formular darum herum absenden
      item.click();
    }
  });
  const reveal = () => list.querySelector('.pt-selected, .pt-here')?.scrollIntoView({ block: 'nearest' });
  draw();
  reveal();
  return {
    focus: () => filter.focus(),
    refresh: draw,
    /** Andere Einträge zeigen; Filter und Aufgeklapptes bleiben (über `key`). `openChecked`: Weg zu Angekreuztem öffnen. */
    update(next, { openChecked = false } = {}) {
      entries = next;
      tree = targetTree(next);
      if (openChecked) open = new Set([...open, ...openAtStart(tree, checks?.get)]);
      draw();
    },
  };
}

/** Häkchen auf einer Menge von Werten (`entry.value`). */
export function checkSet(set) {
  return { get: (e) => set.has(e.value), set: (e, on) => { if (on) set.add(e.value); else set.delete(e.value); } };
}

/**
 * Dialog „Auswählen“: liefert den Wert des gewählten Eintrags oder undefined (abgebrochen).
 * `confirm`: Beschriftung eines Knopfs – dann wählt ein Klick nur aus, und erst der Knopf übernimmt.
 */
export function pickTarget(title, entries, { hint = '', confirm = '', empty = undefined, placeholder = undefined } = {}) {
  return new Promise((resolve) => {
    const overlay = document.createElement('div');
    overlay.className = 'confirm-overlay pl-dialog';
    overlay.innerHTML = `<div class="import-modules-card nb-dialog" role="dialog" aria-modal="true">
        <h3>${escapeHtml(title)}</h3>
        ${hint ? `<p class="hint">${escapeHtml(hint)}</p>` : ''}
        <div class="pt-box"></div>
        <div class="confirm-actions">${confirm ? `<button type="button" class="btn btn-primary pt-ok" disabled>${escapeHtml(confirm)}</button>` : ''}
          <button type="button" class="btn btn-secondary btn-cancel">Abbrechen</button></div>
      </div>`;
    document.body.appendChild(overlay);
    const done = (v) => { overlay.remove(); resolve(v); };
    const ok = overlay.querySelector('.pt-ok');
    let value;
    const pick = (v, e) => {
      if (!ok) { done(v); return; }
      value = v;
      ok.disabled = false;
      ok.textContent = `${confirm}: ${e.label}`;
    };
    const view = mountTargetTree(overlay.querySelector('.pt-box'), entries, pick, {
      keepSelected: !!ok, ...(empty ? { empty } : {}), ...(placeholder ? { placeholder } : {}),
    });
    ok?.addEventListener('click', () => done(value));
    overlay.querySelector('.btn-cancel').addEventListener('click', () => done(undefined));
    overlay.addEventListener('click', (e) => { if (e.target === overlay) done(undefined); });
    overlay.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(undefined); } });
    view.focus();
  });
}
