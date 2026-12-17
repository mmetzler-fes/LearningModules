// Baum und Filter der Materialauswahl für KI-Prompts (views/prompt-material.js) – Logik ohne DOM.

const ICON = { book: '📓', area: '📂', section: '📑' };

/**
 * Baum der eigenen Dokumente in der Reihenfolge des Notizbuchs:
 * [{ key, title, path, icon, kids, docs: [{ id, title, path }] }] – `docs` sind alle Dokumente darunter.
 * Zweige ohne Dokument fehlen; was keinen Platz hat, steht unter „Unsortiert“.
 */
export function materialTree({ nodes = [], placements = [], topics = [] } = {}) {
  const own = new Map(topics.filter((t) => t.isOwn !== false).map((t) => [t.id, t]));
  const group = (list, keyOf) => {
    const out = new Map();
    for (const x of list) out.set(keyOf(x), [...(out.get(keyOf(x)) || []), x]);
    for (const l of out.values()) l.sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0));
    return out;
  };
  const kids = group(nodes, (n) => n.parentId || '');
  const placed = group(placements.filter((p) => own.has(p.topicId)), (p) => p.nodeId || '');
  const topicEntry = (t, path) => {
    const below = [...path, t.title];
    const docs = (t.modules || []).filter((m) => m.type === 'document').sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0))
      .map((m) => ({ id: m.id, title: m.title || 'Dokument', path: below.join(' › ') }));
    // Ein Dokument: Lernthema und Dokument sind eine Zeile, wie im Notizbuch.
    const single = docs.length === 1;
    return {
      key: `t:${t.id}`, title: t.title, path, icon: single ? '📄' : '📘', docs,
      kids: single ? [] : docs.map((d) => ({ key: `d:${d.id}`, title: d.title, path: below, icon: '📄', docs: [d], kids: [] })),
    };
  };
  const topicsIn = (id, path) => (placed.get(id) || []).map((p) => topicEntry(own.get(p.topicId), path));
  const nodesIn = (id, path) => (kids.get(id) || []).map((n) => {
    const below = [...path, n.title];
    const children = [...nodesIn(n.id, below), ...topicsIn(n.id, below)].filter((e) => e.docs.length);
    return { key: `n:${n.id}`, title: n.title, path, icon: ICON[n.kind] || '📂', kids: children, docs: children.flatMap((e) => e.docs) };
  });
  const placedIds = new Set(placements.map((p) => p.topicId));
  const loose = [...topicsIn('', ['Unsortiert']), ...[...own.values()].filter((t) => !placedIds.has(t.id)).map((t) => topicEntry(t, ['Unsortiert']))]
    .filter((e) => e.docs.length);
  return [
    ...(loose.length ? [{ key: 'n:', title: 'Unsortiert', path: [], icon: '📥', kids: loose, docs: loose.flatMap((e) => e.docs) }] : []),
    ...nodesIn('', []).filter((e) => e.docs.length),
  ];
}

/**
 * Baum filtern: Alle Wörter müssen in Pfad und Titel vorkommen, mindestens eines im Titel. Passt ein
 * Ordner, bleibt sein Inhalt stehen. `hit`: passt selbst, `open`: darunter passt etwas. Ohne Suchtext unverändert.
 */
export function filterMaterial(tree, query) {
  const words = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return tree;
  const walk = (list) => list.flatMap((e) => {
    const title = e.title.toLowerCase();
    const all = [...e.path, e.title].join(' ').toLowerCase();
    const hit = words.every((w) => all.includes(w)) && words.some((w) => title.includes(w));
    const kids = walk(e.kids);
    if (!hit && !kids.length) return [];
    const shown = hit ? e.kids.map((k) => kids.find((x) => x.key === k.key) || k) : kids;
    return [{ ...e, hit, open: kids.length > 0, kids: shown, docs: shown.length ? shown.flatMap((k) => k.docs) : e.docs }];
  });
  return walk(tree);
}
