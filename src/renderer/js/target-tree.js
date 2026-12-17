// Baum und Filter für „Verschieben nach …“ (views/pick-target.js) – Logik ohne DOM.

/**
 * Aus der flachen Liste in Baumreihenfolge ({ label, depth, disabled, here, extra, … }) einen Baum machen:
 * [{ i, key, entry, path, kids }] – `i` ist die Stelle in der Liste. Zweige ohne wählbares Ziel fehlen,
 * außer sie führen zum jetzigen Platz (`here`).
 */
export function targetTree(entries) {
  const roots = [];
  const stack = [];
  (entries || []).forEach((entry, i) => {
    const depth = Math.min(Math.max(0, entry.depth || 0), stack.length);
    stack.length = depth;
    const above = stack[depth - 1];
    const node = { i, key: String(i), entry, path: above ? [...above.path, above.entry.label] : [], kids: [] };
    (above ? above.kids : roots).push(node);
    stack.push(node);
  });
  const prune = (list) => list.filter((n) => {
    n.kids = prune(n.kids);
    return !n.entry.disabled || !!n.entry.extra || !!n.entry.here || n.kids.length > 0;
  });
  return prune(roots);
}

/** Anfangs offen: der Weg zum jetzigen Platz; kleine Bäume ganz, ein einzelner Stamm immer. */
export function openAtStart(tree, small = 12) {
  const open = new Set();
  const count = (list) => list.reduce((s, n) => s + 1 + count(n.kids), 0);
  const all = count(tree) <= small;
  const walk = (list) => list.map((n) => {
    const inside = walk(n.kids);
    if (n.kids.length && (all || inside)) open.add(n.key);
    return inside || !!n.entry.here;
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

/** Lernthemen als Ziele im Baum des Notizbuchs; Ordner sind nur Überschriften, ohne Platz = „Unsortiert“. */
export function topicEntries({ nodes = [], placements = [], topics = [] } = {}) {
  const icon = { book: '📓', area: '📂', section: '📑' };
  const byOrder = (a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0);
  const known = new Map(topics.map((t) => [t.id, t]));
  const nodeIds = new Set(nodes.map((n) => n.id));
  const placed = new Set();
  const out = [];
  const topicsIn = (nodeId, depth) => {
    for (const p of placements.filter((x) => (x.nodeId || null) === nodeId && known.has(x.topicId)).sort(byOrder)) {
      placed.add(p.topicId);
      out.push({ icon: '📘', label: known.get(p.topicId).title, depth, value: p.topicId });
    }
  };
  const walk = (parentId, depth) => {
    for (const n of nodes.filter((x) => (x.parentId || null) === parentId).sort(byOrder)) {
      out.push({ icon: icon[n.kind] || '📂', label: n.title, depth, disabled: true, heading: true });
      walk(n.id, depth + 1);
      topicsIn(n.id, depth + 1);
    }
  };
  walk(null, 0);
  const loose = topics.filter((t) => !placed.has(t.id) && !placements.some((p) => p.topicId === t.id && nodeIds.has(p.nodeId)));
  return [
    ...(loose.length ? [{ icon: '📥', label: 'Unsortiert', depth: 0, disabled: true, heading: true }, ...loose.map((t) => ({ icon: '📘', label: t.title, depth: 1, value: t.id }))] : []),
    ...out,
  ];
}
