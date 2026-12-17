import { loadBrowserModule } from './browser-module';

const { targetTree, openAtStart, filterTargets } = loadBrowserModule<any>('target-tree.js');
const names = (list: any[]): any[] => list.map((n) => (n.kids.length ? [n.entry.label, names(n.kids)] : n.entry.label));
const e = (label: string, depth: number, more = {}) => ({ label, depth, value: label, ...more });

describe('target-tree', () => {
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
    expect(names(filterTargets(tree, 'java schl'))).toEqual([['Informatik', [['JavaScript', ['Schleifen']]]]]);
    expect(names(filterTargets(tree, 'python'))).toEqual([['Informatik', [['Python', ['Schleifen']]]]]);
    expect(filterTargets(tree, 'xyz')).toEqual([]);
    expect(filterTargets(tree, ' ')).toBe(tree);
  });

  it('öffnet anfangs nur den Weg zum jetzigen Platz', () => {
    const tree = targetTree(entries.map((x, i) => (i === 3 ? { ...x, here: true } : x)));
    expect([...openAtStart(tree, 0)].sort()).toEqual(['1', '2']);
    expect([...openAtStart(targetTree(entries), 0)]).toEqual([]);
    expect([...openAtStart(targetTree(entries))].sort()).toEqual(['1', '2', '5']);
  });
});

describe('topicEntries', () => {
  it('Lernthemen im Baum des Notizbuchs, ohne Platz unter „Unsortiert“', () => {
    const { topicEntries } = loadBrowserModule<any>('target-tree.js');
    const entries = topicEntries({
      nodes: [{ id: 'b', kind: 'book', title: 'Book', parentId: null, orderIndex: 0 }, { id: 'leer', kind: 'book', title: 'Leer', parentId: null, orderIndex: 1 }, { id: 'a', kind: 'area', title: 'Bereich', parentId: 'b', orderIndex: 0 }],
      placements: [{ topicId: 't2', nodeId: 'a', orderIndex: 1 }, { topicId: 't1', nodeId: 'a', orderIndex: 0 }, { topicId: 'fremd', nodeId: 'a', orderIndex: 2 }],
      topics: [{ id: 't1', title: 'Eins' }, { id: 't2', title: 'Zwei' }, { id: 't3', title: 'Drei' }],
    });
    expect(names(targetTree(entries))).toEqual([['Unsortiert', ['Drei']], ['Book', [['Bereich', ['Eins', 'Zwei']]]]]);
    expect(names(targetTree(topicEntries({ topics: [{ id: 'x', title: 'X' }] })))).toEqual([['Unsortiert', ['X']]]);
  });
});
