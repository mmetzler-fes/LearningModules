import { IncludeSyncService, syncIncludes } from './include-sync.service';
import { docSpec, includeLib } from './docspec';

const SRC = { content: [{ type: 'task', id: 'aufg1234', title: 'Ohmsches Gesetz', points: 4, blocks: [{ type: 'text', id: 'txt12345', text: 'Berechne R.' }] }] };
const include = (extra: Record<string, any> = {}) => ({ type: 'include', id: 'inc12345', topicId: 'tQuelle', title: 'Ohm', blocks: [], ...extra });

describe('Dokument einbinden (include)', () => {
  it('Abschrift: IDs mit Präfix, nur eine Ebene, Spec bleibt gültig', () => {
    const lib = includeLib();
    const fresh = lib.refreshInclude(include(), { content: [...SRC.content, { type: 'include', topicId: 'x', blocks: [{ type: 'text', id: 'nest1234', text: 'innen' }] }] }, { title: 'Ohm' });
    expect(fresh.blocks[0].id).toBe('inc12345aufg1234');
    expect(fresh.blocks[0].blocks[0].id).toBe('inc12345txt12345');
    expect(fresh.blocks[1]).toEqual({ type: 'text', id: 'inc12345nest1234', text: 'innen' });
    expect(docSpec().validateDocSpec({ content: [{ type: 'text', text: 'Kopf' }, fresh] })).toEqual([]);
    // Punkte der eingebundenen Aufgabe zählen mit
    expect(docSpec().docPointsTotal({ content: [fresh] })).toBe(4);
  });

  it('nicht in einem Kasten und nicht ineinander', () => {
    const errs = docSpec().validateDocSpec({ content: [{ type: 'box', blocks: [include()] }, include({ blocks: [include({ id: 'zzzz9999' })] })] });
    expect(errs.join(' ')).toMatch(/obersten Ebene/);
    expect(errs.join(' ')).toMatch(/nicht ineinander/);
  });

  it('Druck: andere Ausrichtung der Quelle wird ein Bereich', () => {
    const lib = includeLib();
    const inc = lib.refreshInclude(include(), SRC, { sourceOrientation: 'landscape' });
    expect(lib.expandIncludes([inc], 'portrait')).toEqual([{ type: 'orientation', id: 'inc12345', orientation: 'landscape', blocks: inc.blocks }]);
    expect(lib.expandIncludes([inc], 'landscape')).toEqual(inc.blocks);
  });

  it('Abgleich: neue Abschrift, gefroren nur „Quelle geändert“, zurück wie zuvor ohne Hinweis', () => {
    const sources = new Map([['tQuelle', { title: 'Ohm', spec: SRC }]]);
    const doc = { id: 'd1', topicId: 'tKA', content: { kind: 'klassenarbeit', spec: { content: [include()] } } };
    const next = syncIncludes(doc, sources, false, 'T1');
    expect(next.spec.content[0].blocks[0].id).toBe('inc12345aufg1234');
    expect(next.spec.content[0].at).toBe('T1');
    // Nichts geändert: kein neuer Inhalt
    expect(syncIncludes({ ...doc, content: next }, sources, false)).toBeNull();
    // Quelle geändert, Klassenarbeit zugewiesen: nur der Hinweis
    const changedSrc = new Map([['tQuelle', { title: 'Ohm', spec: { content: [{ ...SRC.content[0], points: 5 }] } }]]);
    const frozen = syncIncludes({ ...doc, content: next }, changedSrc, true);
    expect(frozen.spec.content[0].changed).toBe(true);
    expect(frozen.spec.content[0].blocks).toEqual(next.spec.content[0].blocks);
    // Quelle wieder wie zuvor: Hinweis weg
    const back = syncIncludes({ ...doc, content: frozen }, sources, true);
    expect(back.spec.content[0].changed).toBeUndefined();
  });

  it('Dienst: fremde Quelle bleibt, zugewiesene Klassenarbeit friert ein', async () => {
    const docs = [
      { id: 'src', topicId: 'tQuelle', parentId: null, content: { spec: SRC } },
      { id: 'ab', topicId: 'tAB', parentId: null, content: { spec: { content: [include(), include({ id: 'other123', topicId: 'tFremd' })] } } },
      { id: 'ka', topicId: 'tKA', parentId: null, content: { kind: 'klassenarbeit', spec: { content: [include({ blocks: [{ type: 'text', text: 'alt' }] })] } } },
    ];
    const updates: Record<string, any> = {};
    const moduleRepo = { find: jest.fn(async () => docs), update: jest.fn(async (id: string, patch: any) => { updates[id] = patch.content; }) };
    const topicRepo = { find: jest.fn(async () => [{ id: 'tQuelle', title: 'Ohm' }, { id: 'tAB', title: 'AB' }, { id: 'tKA', title: 'KA' }]) };
    const linkRepo = { find: jest.fn(async () => [{ id: 'l1', selection: [{ topicId: 'tKA', all: true }] }]) };
    const svc = new IncludeSyncService(moduleRepo as any, topicRepo as any, linkRepo as any);
    expect(await svc.sync('u1')).toBe(2);
    expect(updates.ab.spec.content[0].blocks[0].id).toBe('inc12345aufg1234');
    expect(updates.ab.spec.content[1]).toEqual(docs[1].content.spec.content[1]); // fremdes Lernthema: unverändert
    expect(updates.ka.spec.content[0]).toMatchObject({ changed: true, blocks: [{ type: 'text', text: 'alt' }] });
  });

  it('Status: wo eingebunden, Abgaben der Klassenarbeit nur als Anzahl', async () => {
    const docs = [
      { id: 'src', topicId: 'tQuelle', parentId: null, content: { kind: 'klassenarbeit', spec: SRC } },
      { id: 'ab', topicId: 'tAB', parentId: null, content: { spec: { content: [include()] } } },
      { id: 'ka', topicId: 'tKA', parentId: null, content: { kind: 'klassenarbeit', spec: { content: [include({ changed: true })] } } },
    ];
    const moduleRepo = { find: jest.fn(async () => docs) };
    const topicRepo = { find: jest.fn(async () => [{ id: 'tQuelle', title: 'Ohm' }, { id: 'tAB', title: 'AB' }, { id: 'tKA', title: 'KA' }]) };
    const linkRepo = { find: jest.fn(async () => [{ id: 'l1', selection: [{ topicId: 'tQuelle' }] }, { id: 'l2', selection: [{ topicId: 'tAnders' }] }]) };
    const attemptRepo = { find: jest.fn(async () => [{ id: 'a1', submittedAt: new Date() }, { id: 'a2', submittedAt: null }]) };
    const svc = new IncludeSyncService(moduleRepo as any, topicRepo as any, linkRepo as any, attemptRepo as any);
    const st = await svc.includeStatus('u1', 'tQuelle');
    expect(st.usedIn).toEqual([
      { topicId: 'tAB', title: 'AB', exam: false, changed: false },
      { topicId: 'tKA', title: 'KA', exam: true, changed: true },
    ]);
    expect(st.exam).toEqual({ assigned: true, started: 2, submitted: 1 });
    expect((attemptRepo.find.mock.calls[0] as any)[0].where.linkId._value).toEqual(['l1']);
    // fremdes Lernthema: nichts
    expect(await svc.includeStatus('u1', 'tFremd')).toEqual({ usedIn: [], exam: null });
  });
});
