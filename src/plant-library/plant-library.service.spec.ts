import { PlantLibraryService } from './plant-library.service';
import { repo } from '../work/test-repo';

describe('PlantLibraryService (Bibliothek der Anlagen)', () => {
  const make = () => {
    const rows = repo([]);
    const folders = repo([]);
    const users = repo([{ id: 't1', role: 'teacher', displayName: 'Frau M' }, { id: 't2', role: 'teacher', displayName: 'Herr K' }]);
    return { svc: new PlantLibraryService(rows as any, folders as any, users as any), rows, folders };
  };
  const data = { plant: { v: 2, w: 10, h: 8, items: [{ id: 'a', type: 'lamp', x: 1, y: 1, out: 'H1' }] }, io: [{ kind: 'out', name: 'H1' }] };

  it('eigene ablegen, ändern, teilen; andere sehen nur Geteiltes und dürfen es nicht ändern', async () => {
    const { svc } = make();
    const { id } = await svc.save({ userId: 't1' }, { title: 'Lampe', data });
    expect(await svc.list({ userId: 't2' })).toEqual([]);
    await svc.save({ userId: 't1' }, { id, title: 'Lampe H1', data });
    await svc.share({ userId: 't1' }, id, true);
    const seen = await svc.list({ userId: 't2' });
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ title: 'Lampe H1', own: false, owner: 'Frau M', shared: true });
    await expect(svc.save({ userId: 't2' }, { id, title: 'x', data })).rejects.toThrow(/eigene/);
    await expect(svc.remove({ userId: 't2' }, id)).rejects.toThrow(/eigene/);
    await svc.remove({ userId: 't1' }, id);
    expect(await svc.list({ userId: 't1' })).toEqual([]);
  });

  it('prüft Namen und Inhalt; nur Lehrkräfte', async () => {
    const { svc } = make();
    await expect(svc.save({ userId: 't1' }, { title: ' ', data })).rejects.toThrow(/Namen/);
    await expect(svc.save({ userId: 't1' }, { title: 'x', data: { io: [] } })).rejects.toThrow(/plant/);
    await expect(svc.list({ userId: 'niemand' })).rejects.toThrow(/Lehrkräfte/);
  });

  it('Ordner: anlegen, verschachteln, Einträge verschieben, Pfad für andere, keine Schleifen, löschen rückt nach oben', async () => {
    const { svc, rows } = make();
    const t1 = { userId: 't1' };
    const { id: plc } = await svc.createFolder(t1, { name: 'PLC-Lab' });
    const { id: boe } = await svc.createFolder(t1, { name: 'Bördel/Varianten', parentId: plc });
    expect((await svc.listFolders(t1)).find((f) => f.id === boe)).toMatchObject({ name: 'Bördel-Varianten', parentId: plc });
    const { id } = await svc.save(t1, { title: 'Bördel', data, folderId: boe, shared: true });
    expect((await svc.list({ userId: 't2' }))[0]).toMatchObject({ folderPath: 'PLC-Lab / Bördel-Varianten', own: false });
    await expect(svc.updateFolder(t1, plc, { parentId: boe })).rejects.toThrow(/sich selbst/);
    await expect(svc.save({ userId: 't2' }, { title: 'x', data, folderId: plc })).rejects.toThrow(/Ordner/);
    await svc.update(t1, id, { folderId: plc, title: 'Bördel 2' });
    expect(rows.rows[0]).toMatchObject({ folderId: plc, title: 'Bördel 2' });
    await svc.update(t1, id, { folderId: boe });
    await svc.removeFolder(t1, boe);
    expect(rows.rows[0].folderId).toBe(plc);
    await svc.removeFolder(t1, plc);
    expect(rows.rows[0].folderId).toBe('');
    expect(await svc.listFolders(t1)).toEqual([]);
  });
});
