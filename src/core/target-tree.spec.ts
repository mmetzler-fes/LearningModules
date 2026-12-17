import { loadBrowserModule } from './browser-module';

/** Gemeinsamer Auswahlbaum der App: src/renderer/js/target-tree.js */
const { targetTree, openAtStart, filterTargets, notebookEntries, topicEntries, checkState, checkUnits } = loadBrowserModule<any>('target-tree.js');
const names = (list: any[]): any[] => list.map((n) => (n.kids.length ? [n.entry.label, names(n.kids)] : n.entry.label));
const e = (label: string, depth: number, more = {}) => ({ label, depth, value: label, ...more });

describe('Baum, Filter und Aufklappen', () => {
  const entries = [
    e('Unsortiert', 0), e('Informatik', 0), e('JavaScript', 1), e('Schleifen', 2), e('Einführung', 2), e('Python', 1), e('Schleifen', 2),
    e('Technik', 0, { disabled: true }), e('Antriebe', 1, { disabled: true }),
  ];

  it('baut den Baum und lässt Zweige ohne Ziel weg, außer dem jetzigen Platz', () => {
    expect(names(targetTree(entries))).toEqual(['Unsortiert', ['Informatik', [['JavaScript', ['Schleifen', 'Einführung']], ['Python', ['Schleifen']]]]]);
    const here = entries.map((x) => (x.label === 'Antriebe' ? { ...x, here: true } : x));
    expect(names(targetTree(here))).toContainEqual(['Technik', ['Antriebe']]);
  });

  it('filtert über Pfad und Name; ein passender Ordner behält seinen Inhalt', () => {
    const tree = targetTree(entries);
    const found = filterTargets(tree, 'java SCHL');
    expect(names(found)).toEqual([['Informatik', [['JavaScript', ['Schleifen']]]]]);
    expect([found[0].open, found[0].hit]).toEqual([true, false]);
    expect(names(filterTargets(tree, 'python'))).toEqual([['Informatik', [['Python', ['Schleifen']]]]]);
    expect(filterTargets(tree, 'xyz')).toEqual([]);
    expect(filterTargets(tree, ' ')).toBe(tree);
  });

  it('ist anfangs zugeklappt, bis auf den Weg zum jetzigen Platz, zu Angekreuztem und einen einzelnen Stamm', () => {
    expect([...openAtStart(targetTree(entries))]).toEqual([]);
    expect([...openAtStart(targetTree(entries.map((x, i) => (i === 3 ? { ...x, here: true } : x))))].sort()).toEqual(['1', '2']);
    expect([...openAtStart(targetTree([e('Book', 0), e('Bereich', 1), e('Thema', 2)]))]).toEqual(['0']);
    const folders = [e('Book', 0, { disabled: true }), e('Thema', 1), e('Modul', 2), e('Anderes', 0, { disabled: true }), e('X', 1)];
    expect([...openAtStart(targetTree(folders), (x: any) => x.label === 'Thema')]).toEqual(['0']);
    expect([...openAtStart(targetTree(folders), (x: any) => (x.label === 'Thema' ? 'some' : x.label === 'Modul'))].sort()).toEqual(['0', '1']);
  });
});

describe('Einträge aus dem Notizbuch', () => {
  const data = {
    nodes: [
      { id: 'b', kind: 'book', title: 'Informatik', parentId: null, orderIndex: 0 },
      { id: 's', kind: 'section', title: 'JavaScript', parentId: 'b', orderIndex: 0 },
      { id: 'x', kind: 'section', title: 'Leer', parentId: 'b', orderIndex: 1 },
    ],
    placements: [{ topicId: 't2', nodeId: 's', orderIndex: 1 }, { topicId: 't1', nodeId: 's', orderIndex: 0 }, { topicId: 'fremd', nodeId: 's', orderIndex: 2 }],
    topics: [{ id: 't1', title: 'Schleifen' }, { id: 't2', title: 'Mappe' }, { id: 'lose', title: 'Ohne Platz' }, { id: 'fremd', title: 'Erworben', isOwn: false }],
    nodeNumbers: { s: '1' },
  };

  it('folgt dem Notizbuch mit Nummern; Leeres und Erworbenes fehlen, Loses steht unter Unsortiert', () => {
    expect(names(targetTree(topicEntries(data)))).toEqual([['Unsortiert', ['Ohne Platz']], ['Informatik', [['1 JavaScript', ['Schleifen', 'Mappe']]]]]);
    expect(JSON.stringify(topicEntries(data, { foreign: true }))).toContain('Erworben');
    expect(names(targetTree(topicEntries({ topics: [{ id: 'x', title: 'X' }] })))).toEqual([['Unsortiert', ['X']]]);
    expect(targetTree(topicEntries(null))).toEqual([]);
  });

  it('ein Lernthema kann mehrere Zeilen liefern oder fehlen; Häkchen am Ordner zählen das Wählbare darunter', () => {
    const entries = notebookEntries(data, {
      topic: (t: any) => (t.id === 't2' ? [{ disabled: true }, { key: 'd1', label: 'Felder', value: 'd1', depth: 1 }, { key: 'd2', label: 'Funktionen', value: 'd2', depth: 1 }]
        : t.id === 'lose' ? null : { value: 'd0' }),
    });
    const tree = targetTree(entries);
    expect(names(tree)).toEqual([['Informatik', [['1 JavaScript', ['Schleifen', ['Mappe', ['Felder', 'Funktionen']]]]]]]);
    expect(checkUnits(tree[0]).map((x: any) => x.value)).toEqual(['d0', 'd1', 'd2']);
    const on = new Set(['d1', 'd2']);
    const stateOf = (x: any) => on.has(x.value);
    expect(checkState(tree[0], stateOf)).toEqual({ on: 2, total: 3, state: 'some' });
    expect(checkState(tree[0].kids[0].kids[1], stateOf).state).toBe(true);
    expect(checkState(filterTargets(tree, 'felder')[0], stateOf)).toEqual({ on: 1, total: 1, state: true });
  });
});
