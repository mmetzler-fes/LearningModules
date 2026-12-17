// Gemeinsamer Auswahlbaum der App (views/pick-target.js) – Einträge, Baum und Filter, Logik ohne DOM.
//
// Jede Auswahl aus Notizbuch, Planung oder Klassennotizbuch ist eine flache Liste in Baumreihenfolge:
// { key, icon, label, depth, value, disabled, heading, note, here, open, extra }. `disabled`: nur Ordner,
// nicht selbst wählbar. `here`: jetziger Platz, `open`: anfangs aufgeklappt. `key` hält Aufgeklapptes
// über ein Neuzeichnen hinweg fest (sonst zählt die Stelle in der Liste).

const ICON = { book: '📓', area: '📂', section: '📑' };
const byOrder = (a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0);

/**
 * Einträge aus den Daten des Lernmodul-Notizbuchs (GET /api/notebooks), in dessen Reihenfolge und mit Nummern.
 * `topic(t)`: Eintrag, Liste von Einträgen (`depth` ab 0 gezählt) oder null (weglassen).
 * `node(n)`: Zusätze für einen Ordner (n = null: „Unsortiert“) – ohne sie ist er nur Überschrift.
 * `here`: Ordner-ID des jetzigen Platzes (null = Unsortiert). Erworbenes fehlt, außer mit `foreign`.
 */
export function notebookEntries(data, { topic, node = () => ({}), here = undefined, foreign = false } = {}) {
  const { nodes = [], placements = [], topics = [], nodeNumbers = {} } = data || {};
  const known = new Map(topics.filter((t) => t && (foreign || t.isOwn !== false)).map((t) => [t.id, t]));
  const ids = new Set(nodes.map((n) => n.id));
  const group = (list, keyOf) => {
    const out = new Map();
    for (const x of list) { const k = keyOf(x); if (!out.has(k)) out.set(k, []); out.get(k).push(x); }
    for (const l of out.values()) l.sort(byOrder);
    return out;
  };
  const kids = group(nodes, (n) => (ids.has(n.parentId) ? n.parentId : ''));
  const placed = group(placements.filter((p) => known.has(p.topicId)), (p) => (ids.has(p.nodeId) ? p.nodeId : ''));
  const placedIds = new Set(placements.map((p) => p.topicId));
  const out = [];
  const rows = (t, depth) => {
    const made = topic ? topic(t) : null;
    for (const e of made ? [made].flat() : []) out.push({ key: `t:${t.id}`, icon: '📘', label: t.title || '', ...e, depth: depth + (e.depth || 0) });
  };
  const walk = (parentId, depth) => {
    for (const n of kids.get(parentId) || []) {
      const num = nodeNumbers?.[n.id];
      out.push({ key: `n:${n.id}`, icon: ICON[n.kind] || '📂', label: num ? `${num} ${n.title}` : n.title, disabled: true, here: n.id === here, ...node(n), depth });
      walk(n.id, depth + 1);
      for (const p of placed.get(n.id) || []) rows(known.get(p.topicId), depth + 1);
    }
  };
  out.push({ key: 'n:', icon: '📥', label: 'Unsortiert', disabled: true, here: here === null, ...node(null), depth: 0 });
  for (const p of placed.get('') || []) rows(known.get(p.topicId), 1);
  for (const t of known.values()) if (!placedIds.has(t.id)) rows(t, 1);
  walk('', 0);
  return out;
}

/** Nur Lernthemen sind wählbar (value = ID), die Ordner sind Überschriften. */
export function topicEntries(data, options = {}) {
  return notebookEntries(data, { topic: (t) => ({ value: t.id }), node: () => ({ heading: true }), ...options });
}

/**
 * Aus der flachen Liste einen Baum machen: [{ key, entry, path, kids }]. Zweige ohne etwas Wählbares
 * fehlen, außer sie führen zum jetzigen Platz (`here`).
 */
export function targetTree(entries) {
  const roots = [];
  const stack = [];
  (entries || []).forEach((entry, i) => {
    const depth = Math.min(Math.max(0, entry.depth || 0), stack.length);
    stack.length = depth;
    const above = stack[depth - 1];
    const node = { key: entry.key ?? String(i), entry, path: above ? [...above.path, above.entry.label] : [], kids: [] };
    (above ? above.kids : roots).push(node);
    stack.push(node);
  });
  const prune = (list) => list.filter((n) => {
    n.kids = prune(n.kids);
    return !n.entry.disabled || !!n.entry.extra || (!!n.entry.here && n.key !== 'n:') || n.kids.length > 0;
  });
  return prune(roots);
}

/**
 * Anfangs ist alles zugeklappt – bis auf den Weg zum jetzigen Platz, zu Angekreuztem (`stateOf`),
 * Einträge mit `open` und einen einzelnen Stamm.
 */
export function openAtStart(tree, stateOf = null) {
  const open = new Set();
  const walk = (list) => list.map((n) => {
    const state = stateOf && !n.entry.disabled ? stateOf(n.entry) : false;
    if (state === true) return true; // ganz gewählt: nur der Weg dorthin
    const inside = walk(n.kids);
    if (n.kids.length && (inside || n.entry.open)) open.add(n.key);
    return inside || !!n.entry.here || !!state;
  }).some(Boolean);
  walk(tree);
  if (tree.length === 1 && tree[0].kids.length) open.add(tree[0].key);
  return open;
}

/**
 * Filtern: Alle Wörter müssen in Pfad und Name vorkommen, mindestens eines im Namen. Passt ein Ordner,
 * bleibt sein Inhalt aufklappbar. `hit`: passt selbst, `open`: darunter passt etwas. Ohne Suchtext unverändert.
 */
export function filterTargets(tree, query) {
  const words = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return tree;
  const walk = (list) => list.flatMap((n) => {
    const name = String(n.entry.label).toLowerCase();
    const all = [...n.path, n.entry.label].join(' ').toLowerCase();
    const hit = words.every((w) => all.includes(w)) && words.some((w) => name.includes(w));
    const kids = walk(n.kids);
    if (!hit && !kids.length) return [];
    return [{ ...n, hit, open: kids.length > 0, kids: hit ? n.kids.map((k) => kids.find((x) => x.key === k.key) || k) : kids }];
  });
  return walk(tree);
}

/** Was ein Häkchen an diesem Zweig schaltet: er selbst oder – am Ordner – die obersten wählbaren Einträge darunter. */
export function checkUnits(node) {
  return node.entry.disabled ? node.kids.flatMap(checkUnits) : [node.entry];
}

/** Stand eines Häkchens: { on, total, state: true | 'some' | false }; `stateOf(entry)` liefert dasselbe je Eintrag. */
export function checkState(node, stateOf) {
  const states = checkUnits(node).map(stateOf);
  const on = states.filter((s) => s === true).length;
  return { on, total: states.length, state: states.length > 0 && on === states.length ? true : states.some(Boolean) ? 'some' : false };
}
