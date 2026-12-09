import { ClassBoardService } from './class-board.service';
import { repo } from '../work/test-repo';

const KLASSE = { id: 'c1', name: '10a', ownerId: 't1' };
const DOC = { id: 'd1', topicId: 'tp1', type: 'document', title: 'Variablen', content: { spec: { content: [{ type: 'p', text: 'Hallo' }] } } };

function setup() {
  const boards = repo();
  const modules = repo([DOC, { id: 'd2', topicId: 'fremd', type: 'document', title: 'Fremd', content: {} }, { id: 'q1', topicId: 'tp1', type: 'multipleChoice', title: 'Quiz' }]);
  const topics = repo([{ id: 'tp1', ownerId: 't1' }, { id: 'fremd', ownerId: 'andere' }, { id: 'shop', ownerId: 'andere' }]);
  const links = repo([{ id: 'l1', classId: 'c1', selection: [{ topicId: 'shop', all: true }] }]);
  modules.rows.push({ id: 'd3', topicId: 'shop', type: 'document', title: 'Aus dem Shop', content: {} });
  const classes: any = { ownedClass: async (id: string) => { if (id !== 'c1') throw new Error('fremde Klasse'); return KLASSE; } };
  const classbook: any = { studentSession: async (token: string) => { if (token !== 'kb') throw new Error('abgelaufen'); return { klasse: KLASSE }; } };
  const solutions = repo();
  const inks = repo([{ id: 'd1', ownerId: 't1', visibility: 'teacher', data: { strokes: ['lösung'] } }]);
  const svc = new ClassBoardService(boards as any, solutions as any, inks as any, modules as any, topics as any, links as any, classes, classbook);
  return { svc, boards, solutions, inks, links };
}

const T = { userId: 't1' };

describe('✍️ Tafelbild je Klasse', () => {
  it('speichert nur für diese Klasse und startet für Schüler ausgeschaltet', async () => {
    const { svc, boards } = setup();
    await svc.put(T, 'c1', 'd1', { data: { strokes: [1] } });
    expect(boards.rows).toHaveLength(1);
    expect(boards.rows[0]).toMatchObject({ id: 'c1:d1', classId: 'c1', moduleId: 'd1', studentVisible: false });
    expect((await svc.get(T, 'c1', 'd1')).data).toEqual({ strokes: [1] });
    expect(await svc.list(T, 'c1')).toEqual([expect.objectContaining({ moduleId: 'd1', studentVisible: false })]);
    expect(await svc.listForStudent('kb', 'x')).toEqual([]);
    await expect(svc.getForStudent('kb', 'x', 'd1')).rejects.toThrow(/nicht freigegeben/);
  });

  it('●: Schüler sehen es mit dem Dokument, ohne dass sich das Tafelbild ändert', async () => {
    const { svc } = setup();
    await svc.put(T, 'c1', 'd1', { data: { strokes: [1] } });
    await svc.put(T, 'c1', 'd1', { studentVisible: true });
    expect((await svc.get(T, 'c1', 'd1')).data).toEqual({ strokes: [1] });
    expect(await svc.listForStudent('kb', 'x')).toEqual([expect.objectContaining({ moduleId: 'd1' })]);
    const seen = await svc.getForStudent('kb', 'x', 'd1');
    expect(seen).toMatchObject({ moduleId: 'd1', title: 'Variablen', data: { strokes: [1] } });
    expect(seen.content.spec.content).toHaveLength(1);
  });

  it('nur Dokumente, die der Lehrkraft gehören oder der Klasse zugewiesen sind', async () => {
    const { svc } = setup();
    await expect(svc.put(T, 'c1', 'd2', { data: {} })).rejects.toThrow(/nicht zu dieser Klasse/);
    await expect(svc.put(T, 'c1', 'q1', { data: {} })).rejects.toThrow(/nicht gefunden/);
    await expect(svc.put(T, 'c1', 'd3', { data: {} })).resolves.toMatchObject({ success: true });
  });

  it('ohne Stand lässt sich nichts einschalten; Neues Tafelbild löscht das alte', async () => {
    const { svc, boards } = setup();
    await expect(svc.put(T, 'c1', 'd1', { studentVisible: true })).rejects.toThrow(/Noch kein Tafelbild/);
    await svc.put(T, 'c1', 'd1', { data: { strokes: [1] } });
    await svc.remove(T, 'c1', 'd1');
    expect(boards.rows).toHaveLength(0);
    expect((await svc.get(T, 'c1', 'd1')).data).toBeNull();
  });

  it('🔑 Lehrerlösung je Klasse freigeben; Schüler sehen nur Freigegebenes', async () => {
    const { svc } = setup();
    expect(await svc.solutionsForStudent('kb', 'x')).toEqual([]);
    await svc.setSolution(T, 'c1', 'd1', true);
    expect((await svc.solutionsForStudent('kb', 'x')).map((s) => s.moduleId)).toEqual(['d1']);
    expect((await svc.solutionForStudent('kb', 'x', 'd1')).data).toEqual({ strokes: ['lösung'] });
    await svc.setSolution(T, 'c1', 'd1', false);
    await expect(svc.solutionForStudent('kb', 'x', 'd1')).rejects.toThrow(/nicht freigegeben/);
    await expect(svc.setSolution(T, 'c1', 'd3', true)).rejects.toThrow(/keine Lösung/);
  });

  it('🔑 Lösung auch ohne Lehrerlösung: Dokument der Klasse mit Lösungskästen, Schüler sehen die Kästen', async () => {
    const { svc } = setup();
    const SOL = { id: 'd4', topicId: 'shop', type: 'document', title: 'Mit Lösung', content: { spec: { content: [{ type: 'task', blocks: [{ type: 'karo' }, { type: 'solution', blocks: [{ type: 'text', text: '0x90' }] }] }] } } };
    (svc as any).moduleRepo.rows.push(SOL);
    expect(await svc.solutions(T, 'c1')).toEqual(expect.arrayContaining([
      { moduleId: 'd4', studentVisible: false, hasInk: false, hasBlocks: true },
      { moduleId: 'd1', studentVisible: false, hasInk: true, hasBlocks: false },
    ]));
    await svc.setSolution(T, 'c1', 'd4', true);
    expect((await svc.solutionsForStudent('kb', 'x')).map((s) => s.moduleId)).toEqual(['d4']);
    const seen = await svc.solutionForStudent('kb', 'x', 'd4');
    expect(seen.data).toBeNull();
    expect(JSON.stringify(seen.content.spec)).toContain('0x90');
    // Ein Tafelbild zeigt weiterhin keine Lösungskästen.
    await svc.put(T, 'c1', 'd4', { data: { strokes: [1] } });
    await svc.put(T, 'c1', 'd4', { studentVisible: true });
    expect(JSON.stringify((await svc.getForStudent('kb', 'x', 'd4')).content.spec)).not.toContain('0x90');
  });

  it('Lehrerlösung → Tafelbild und Tafelbild → Lehrerlösung', async () => {
    const { svc, inks } = setup();
    await svc.boardFromSolution(T, 'c1', 'd1');
    expect((await svc.get(T, 'c1', 'd1')).data).toEqual({ strokes: ['lösung'] });
    await svc.put(T, 'c1', 'd1', { data: { strokes: ['tafel'] } });
    await svc.solutionFromBoard(T, 'c1', 'd1');
    expect(inks.rows.find((i) => i.id === 'd1').data).toEqual({ strokes: ['tafel'] });
    await svc.put(T, 'c1', 'd3', { data: { strokes: [1] } });
    await expect(svc.solutionFromBoard(T, 'c1', 'd3')).rejects.toThrow(/eigenen Dokumenten/);
  });

  it('bisher „👁 Für alle“: in den Klassen mit dem Lernthema freigegeben, danach nur noch Lehrerlösung', async () => {
    const { svc, inks, links, solutions } = setup();
    links.rows.push({ id: 'l2', classId: 'c1', ownerId: 't1', selection: [{ topicId: 'tp1', all: true }] }, { id: 'l3', classId: 'c9', ownerId: 't1', selection: [{ topicId: 'andere', all: true }] });
    inks.rows[0].visibility = 'all';
    await svc.migrateVisibleInk();
    expect(solutions.rows.map((r) => r.id)).toEqual(['c1:d1']);
    expect(inks.rows[0].visibility).toBe('teacher');
  });

  it('🔗 Quick-Link: nur solange ● an, Zurückziehen macht ihn ungültig', async () => {
    const { svc } = setup();
    await svc.put(T, 'c1', 'd1', { data: { strokes: [1] } });
    const shared = await svc.share(T, 'c1', 'board', 'd1', false) as any;
    const token = shared.url.split('tb=')[1];
    await expect(svc.viewByToken(token)).rejects.toThrow(/nicht freigegeben/);
    await svc.put(T, 'c1', 'd1', { studentVisible: true });
    expect(await svc.viewByToken(token)).toMatchObject({ kind: 'board', moduleId: 'd1', data: { strokes: [1] } });
    await svc.share(T, 'c1', 'board', 'd1', true);
    await expect(svc.viewByToken(token)).rejects.toThrow(/gilt nicht mehr/);
    await expect(svc.share(T, 'c1', 'solution', 'd1', false)).rejects.toThrow(/nicht freigegeben/);
    await svc.setSolution(T, 'c1', 'd1', true);
    const sol = await svc.share(T, 'c1', 'solution', 'd1', false) as any;
    expect(await svc.viewByToken(sol.url.split('tb=')[1])).toMatchObject({ kind: 'solution', data: { strokes: ['lösung'] } });
  });
});
