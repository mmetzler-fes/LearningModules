import { NotebooksService } from './notebooks.service';
import { repo } from '../work/test-repo';

/** test-repo kennt nur einzelne Zeilen – TypeORM speichert/entfernt auch Listen. */
function listRepo(rows: any[] = []) {
  const r = repo(rows);
  return {
    ...r,
    save: async (x: any) => (Array.isArray(x) ? Promise.all(x.map((y) => r.save(y))) : r.save(x)),
    remove: async (x: any) => { for (const y of Array.isArray(x) ? [...x] : [x]) await r.remove(y); },
  };
}

const ME = { userId: 't1' };

function setup() {
  const nodes = listRepo([
    { id: 'tg', ownerId: 't1', kind: 'area', title: 'TG', parentId: 'b', orderIndex: 0, tagIds: [] },
    { id: 'bs', ownerId: 't1', kind: 'area', title: 'BS', parentId: 'b', orderIndex: 1, tagIds: [] },
  ]);
  const places = listRepo([
    { id: 'p1', ownerId: 't1', topicId: 'auf', nodeId: 'tg', orderIndex: 0, inheritedTagIds: [] },
    { id: 'p2', ownerId: 't1', topicId: 'x', nodeId: 'bs', orderIndex: 0, inheritedTagIds: [] },
    { id: 'p3', ownerId: 't1', topicId: 'y', nodeId: 'bs', orderIndex: 1, inheritedTagIds: [] },
  ]);
  const topics = listRepo([
    { id: 'auf', ownerId: 't1', title: 'Aufgabe xy', tagIds: [] },
    { id: 'x', ownerId: 't1', title: 'X', tagIds: [] },
    { id: 'y', ownerId: 't1', title: 'Y', tagIds: [] },
    { id: 'fremd', ownerId: 't2', title: 'Fremd', tagIds: [] },
  ]);
  const links = listRepo();
  const topicsSvc: any = { findOneFor: async (id: string) => topics.rows.find((t) => t.id === id) };
  const tags: any = { findAll: async () => [] };
  const svc = new NotebooksService(nodes as any, places as any, topics as any, listRepo() as any, topicsSvc, tags,
    {} as any, {} as any, {} as any, {} as any, listRepo() as any, listRepo() as any, {} as any, {} as any, links as any);
  // Kopieren ohne Module – das eigentliche Duplizieren ist hier nicht Thema.
  (svc as any).duplicateTopic = async (src: any, _u: any, title: string) => {
    const copy = { id: `${src.id}-kopie`, ownerId: 't1', title, tagIds: [] };
    await topics.save(copy);
    return copy;
  };
  /** Reihenfolge in einem Knoten, Plätze (Thema-ID) und Links („🔗“ + Thema-ID) gemischt. */
  const order = (nodeId: string | null) => [
    ...places.rows.filter((p) => p.nodeId === nodeId).map((p) => ({ o: p.orderIndex, k: p.topicId })),
    ...links.rows.filter((l) => l.nodeId === nodeId).map((l) => ({ o: l.orderIndex, k: '🔗' + l.topicId })),
  ].sort((a, b) => a.o - b.o).map((x) => x.k);
  return { svc, places, links, topics, nodes, order };
}

describe('Notizbuch: Links auf Lernthemen', () => {
  it('legt einen Link an der gewünschten Stelle an, Original bleibt', async () => {
    const { svc, order, places } = setup();
    const r = await svc.createLink(ME, 'auf', 'bs', 1);
    expect(r.linkId).toBeTruthy();
    expect(order('bs')).toEqual(['x', '🔗auf', 'y']);
    expect(order('tg')).toEqual(['auf']);
    expect(places.rows.filter((p) => p.topicId === 'auf')).toHaveLength(1);
  });

  it('nur eigene Lernthemen, nicht neben dem Original, nicht doppelt', async () => {
    const { svc } = setup();
    await expect(svc.createLink(ME, 'fremd', 'bs')).rejects.toThrow(/eigene Lernthemen/);
    await expect(svc.createLink(ME, 'auf', 'tg')).rejects.toThrow(/Original/);
    await svc.createLink(ME, 'auf', 'bs');
    await expect(svc.createLink(ME, 'auf', 'bs')).rejects.toThrow(/schon einen Link/);
  });

  it('Verschieben ordnet Links und Lernthemen gemeinsam', async () => {
    const { svc, order } = setup();
    const { linkId } = await svc.createLink(ME, 'auf', 'bs');
    expect(order('bs')).toEqual(['x', 'y', '🔗auf']);
    await svc.move(ME, { type: 'link', id: linkId, parentId: 'bs', index: 0 });
    expect(order('bs')).toEqual(['🔗auf', 'x', 'y']);
    await svc.move(ME, { type: 'topic', id: 'y', parentId: 'bs', index: 1 });
    expect(order('bs')).toEqual(['🔗auf', 'y', 'x']);
    await expect(svc.move(ME, { type: 'link', id: linkId, parentId: 'tg', index: 0 })).rejects.toThrow(/Original/);
  });

  it('Original dorthin verschoben, wo ein Link liegt: Link fällt weg', async () => {
    const { svc, links, order } = setup();
    await svc.createLink(ME, 'auf', 'bs');
    await svc.createLink(ME, 'auf', null);
    await svc.move(ME, { type: 'topic', id: 'auf', parentId: 'bs', index: 0 });
    expect(order('bs')).toEqual(['auf', 'x', 'y']);
    expect(links.rows.map((l) => l.nodeId)).toEqual([null]); // der in „Unsortiert“ bleibt
  });

  it('Link entfernen lässt das Original stehen; Verbindung lösen legt eine Kopie an seine Stelle', async () => {
    const { svc, links, order } = setup();
    const a = await svc.createLink(ME, 'auf', 'bs', 1);
    await svc.removeLink(ME, a.linkId);
    expect(links.rows).toHaveLength(0);
    expect(order('tg')).toEqual(['auf']);
    const b = await svc.createLink(ME, 'auf', 'bs', 1);
    const r = await svc.detachLink(ME, b.linkId);
    expect(r.topicId).toBe('auf-kopie');
    expect(links.rows).toHaveLength(0);
    expect(order('bs')).toEqual(['x', 'auf-kopie', 'y']);
    expect(order('tg')).toEqual(['auf']);
  });

  it('Notizbuch-Datei: Link auf ein Original in der Datei bleibt ein Link, sonst kommt eine Kopie mit', async () => {
    const { svc, nodes, topics, links, places, order } = setup();
    await nodes.save({ id: 'b', ownerId: 't1', kind: 'book', title: 'Buch', parentId: null, orderIndex: 0, tagIds: [] });
    await svc.createLink(ME, 'auf', 'bs', 1);
    (svc as any).exporter = { exportJson: async (id: string) => ({ topic: { title: topics.rows.find((t) => t.id === id).title } }) };
    const read = (buffer: Buffer) => {
      const AdmZip = require('adm-zip');
      return JSON.parse(new AdmZip(buffer).getEntry('notebook.json').getData().toString('utf-8')).node;
    };
    // Nur BS: das Original liegt außerhalb → als Lernthema an der Stelle des Links
    const bs = read((await svc.exportNode('bs', ME)).buffer);
    expect(bs.topics.map((n: string) => n.replace(/^\D*\d+\D/, ''))).toEqual([expect.stringMatching(/X/), expect.stringMatching(/Aufgabe/), expect.stringMatching(/Y/)]);
    expect(bs.links).toBeUndefined();
    // Ganzes Buch: Verweis auf die Datei des Originals
    const file = await svc.exportNode('b', ME);
    const book = read(file.buffer);
    const tg = book.children.find((c: any) => c.title === 'TG');
    const bsIn = book.children.find((c: any) => c.title === 'BS');
    expect(bsIn.topics).toHaveLength(2);
    expect(bsIn.links).toEqual([{ topic: tg.topics[0], at: 1 }]);

    // Einlesen: Themen neu, der Link zeigt auf die neue Kopie des Originals
    let n = 0;
    (svc as any).importer = { importTopicFromJson: async (json: string) => {
      const id = `neu${++n}`;
      await topics.save({ id, ownerId: 't1', title: JSON.parse(json).topic.title, tagIds: [] });
      return { topicId: id };
    } };
    (svc as any).applyInheritance = async () => undefined;
    const before = links.rows.length;
    const res = await svc.importNode(ME, file.buffer, null);
    expect(res.importedTopics).toBe(3);
    const newBs = nodes.rows.find((x) => x.title === 'BS' && x.id !== 'bs');
    const aufNeu = topics.rows.find((t) => t.title === 'Aufgabe xy' && t.id.startsWith('neu'));
    expect(links.rows.length).toBe(before + 1);
    expect(order(newBs.id).map((k) => (k === '🔗' + aufNeu.id ? '🔗auf' : topics.rows.find((t) => t.id === k)?.title))).toEqual(['X', '🔗auf', 'Y']);
    expect(places.rows.filter((p) => p.topicId === aufNeu.id)).toHaveLength(1);
  });
});
