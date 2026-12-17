import { loadBrowserModule } from './browser-module';

/** Materialauswahl im KI-Assistenten: src/renderer/js/material-tree.js */
const { materialTree, filterMaterial } = loadBrowserModule<any>('material-tree.js');
const doc = (id: string, title = id) => ({ id, type: 'document', title, orderIndex: 0 });
const tree = materialTree({
  nodes: [
    { id: 'b', kind: 'book', title: 'Informatik', parentId: null, orderIndex: 0 },
    { id: 's', kind: 'section', title: 'JavaScript', parentId: 'b', orderIndex: 0 },
    { id: 'x', kind: 'section', title: 'Leer', parentId: 'b', orderIndex: 1 },
  ],
  placements: [
    { topicId: 't2', nodeId: 's', orderIndex: 1 }, { topicId: 't1', nodeId: 's', orderIndex: 0 },
    { topicId: 'q', nodeId: 'x', orderIndex: 0 }, { topicId: 'fremd', nodeId: 's', orderIndex: 2 },
  ],
  topics: [
    { id: 't1', title: 'Schleifen', modules: [doc('d1')] },
    { id: 't2', title: 'Mappe', modules: [doc('d2', 'Felder'), doc('d3', 'Funktionen')] },
    { id: 'q', title: 'Nur Quiz', modules: [{ id: 'm', type: 'trueFalse' }] },
    { id: 'lose', title: 'Ohne Platz', modules: [doc('d4')] },
    { id: 'fremd', title: 'Erworben', isOwn: false, modules: [doc('d5')] },
  ],
});
const shape = (list: any[]): any[] => list.map((e) => (e.kids.length ? [e.title, shape(e.kids)] : e.title));

describe('Materialauswahl (material-tree.js)', () => {
  it('folgt dem Notizbuch; Zweige ohne eigenes Dokument fehlen, Loses steht unter Unsortiert', () => {
    expect(shape(tree)).toEqual([
      ['Unsortiert', ['Ohne Platz']],
      ['Informatik', [['JavaScript', ['Schleifen', ['Mappe', ['Felder', 'Funktionen']]]]]],
    ]);
    expect(tree[1].docs.map((d: any) => d.id)).toEqual(['d1', 'd2', 'd3']);
  });

  it('filtert nach Wörtern aus Pfad und Titel und klappt den Weg zum Treffer auf', () => {
    const found = filterMaterial(tree, 'javascript SCHLEIF');
    expect(shape(found)).toEqual([['Informatik', [['JavaScript', ['Schleifen']]]]]);
    expect([found[0].open, found[0].hit, found[0].docs.length]).toEqual([true, false, 1]);
  });

  it('ein passender Ordner behält seinen Inhalt; ohne Treffer bleibt nichts', () => {
    expect(filterMaterial(tree, 'javascript')[0].docs).toHaveLength(3);
    expect(filterMaterial(tree, 'gibt es nicht')).toEqual([]);
    expect(filterMaterial(tree, ' ')).toBe(tree);
  });
});
