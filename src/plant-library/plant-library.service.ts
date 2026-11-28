import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as crypto from 'crypto';
import { PlantTemplate } from '../core/entities/plant-template.entity';
import { PlantFolder } from '../core/entities/plant-folder.entity';
import { User } from '../core/entities/user.entity';

/** Größe einer Anlage samt Tabelle und Kette – reichlich für 200 Elemente. */
const MAX_JSON = 400_000;
const MAX_PER_OWNER = 500;
const MAX_FOLDERS = 200;

/** Bibliothek der Anlagen (SPS-Labor): eigene (in Ordnern) und von Kolleginnen und Kollegen geteilte. */
@Injectable()
export class PlantLibraryService {
  constructor(
    @InjectRepository(PlantTemplate) private readonly repo: Repository<PlantTemplate>,
    @InjectRepository(PlantFolder) private readonly folders: Repository<PlantFolder>,
    @InjectRepository(User) private readonly users: Repository<User>,
  ) {}

  private async teacher(user: any): Promise<User> {
    const u = user?.userId ? await this.users.findOne({ where: { id: user.userId } }) : null;
    if (!u || (u.role !== 'teacher' && u.role !== 'admin')) throw new ForbiddenException('Nur für Lehrkräfte.');
    return u;
  }

  private static check(body: any) {
    const title = String(body?.title ?? '').trim().slice(0, 120);
    if (!title) throw new BadRequestException('Bitte einen Namen angeben.');
    const data = body?.data;
    if (!data || typeof data !== 'object' || !data.plant || !Array.isArray(data.plant.items)) throw new BadRequestException('data.plant fehlt.');
    if (JSON.stringify(data).length > MAX_JSON) throw new BadRequestException('Die Anlage ist zu groß.');
    return { title, description: String(body?.description ?? '').slice(0, 2000), data };
  }

  /** Ordner der Lehrkraft prüfen ('' = oben). */
  private async ownFolder(me: User, id: any): Promise<string> {
    const fid = String(id ?? '').trim();
    if (!fid) return '';
    const f = await this.folders.findOne({ where: { id: fid } });
    if (!f || f.ownerId !== me.id) throw new BadRequestException('Diesen Ordner gibt es nicht.');
    return fid;
  }

  /** Pfad eines Ordners („PLC-Lab / Bördel“) aus der Liste der Ordner. */
  private static path(all: PlantFolder[], id: string): string {
    const by = new Map(all.map((f) => [f.id, f]));
    const names: string[] = [];
    let f = by.get(id);
    for (let i = 0; f && i < 20; i++) { names.unshift(f.name); f = by.get(f.parentId); }
    return names.join(' / ');
  }

  /** Eigene Anlagen und geteilte der anderen (mit Namen der Lehrkraft und Ordnerpfad). */
  async list(user: any) {
    const me = await this.teacher(user);
    const rows = await this.repo.find({ where: [{ ownerId: me.id }, { shared: true }], order: { title: 'ASC' } });
    const owners = new Map<string, string>();
    const paths = new Map<string, PlantFolder[]>();
    for (const id of new Set(rows.filter((r) => r.ownerId !== me.id).map((r) => r.ownerId))) {
      const u = await this.users.findOne({ where: { id } });
      owners.set(id, u?.displayName || u?.email || 'Kollegin/Kollege');
    }
    for (const id of new Set(rows.map((r) => r.ownerId))) paths.set(id, await this.folders.find({ where: { ownerId: id } }));
    return rows.map((r) => ({
      id: r.id, title: r.title, description: r.description, data: r.data, shared: r.shared, own: r.ownerId === me.id,
      folderId: r.folderId || '', folderPath: r.folderId ? PlantLibraryService.path(paths.get(r.ownerId) || [], r.folderId) : '',
      owner: r.ownerId === me.id ? null : owners.get(r.ownerId) || null, updatedAt: r.updatedAt,
    }));
  }

  /** Neu ablegen oder (mit id, eigene) überschreiben. */
  async save(user: any, body: any) {
    const me = await this.teacher(user);
    const { title, description, data } = PlantLibraryService.check(body);
    const folderId = body?.folderId !== undefined ? await this.ownFolder(me, body.folderId) : undefined;
    if (body?.id) {
      const row = await this.repo.findOne({ where: { id: String(body.id) } });
      if (!row) throw new NotFoundException('Nicht gefunden.');
      if (row.ownerId !== me.id) throw new ForbiddenException('Nur eigene Anlagen lassen sich ändern.');
      Object.assign(row, { title, description, data, ...(typeof body.shared === 'boolean' ? { shared: body.shared } : {}), ...(folderId !== undefined ? { folderId } : {}) });
      await this.repo.save(row);
      return { success: true, id: row.id };
    }
    if ((await this.repo.count({ where: { ownerId: me.id } })) >= MAX_PER_OWNER) throw new BadRequestException(`Die Bibliothek ist voll (${MAX_PER_OWNER} Anlagen).`);
    const row = this.repo.create({ id: crypto.randomUUID(), ownerId: me.id, title, description, data, shared: !!body?.shared, folderId: folderId || '' });
    await this.repo.save(row);
    return { success: true, id: row.id };
  }

  /** Eigenen Eintrag ändern: teilen, verschieben (folderId), umbenennen (title). */
  async update(user: any, id: string, body: any) {
    const me = await this.teacher(user);
    const row = await this.repo.findOne({ where: { id } });
    if (!row) throw new NotFoundException('Nicht gefunden.');
    if (row.ownerId !== me.id) throw new ForbiddenException('Nur eigene Anlagen lassen sich ändern.');
    if (typeof body?.shared === 'boolean') row.shared = body.shared;
    if (body?.folderId !== undefined) row.folderId = await this.ownFolder(me, body.folderId);
    if (typeof body?.title === 'string' && body.title.trim()) row.title = body.title.trim().slice(0, 120);
    await this.repo.save(row);
    return { success: true };
  }

  /** Teilen ein/aus (nur eigene). */
  async share(user: any, id: string, shared: boolean) {
    return this.update(user, id, { shared: !!shared });
  }

  async remove(user: any, id: string) {
    const me = await this.teacher(user);
    const row = await this.repo.findOne({ where: { id } });
    if (!row) throw new NotFoundException('Nicht gefunden.');
    if (row.ownerId !== me.id) throw new ForbiddenException('Nur eigene Anlagen lassen sich löschen.');
    await this.repo.remove(row);
    return { success: true };
  }

  // ---------- Ordner ----------

  async listFolders(user: any) {
    const me = await this.teacher(user);
    const all = await this.folders.find({ where: { ownerId: me.id }, order: { name: 'ASC' } });
    return all.map((f) => ({ id: f.id, name: f.name, parentId: f.parentId || '' }));
  }

  private static folderName(v: any) {
    const name = String(v ?? '').trim().replace(/[\/\\]/g, '-').slice(0, 80);
    if (!name) throw new BadRequestException('Bitte einen Ordnernamen angeben.');
    return name;
  }

  async createFolder(user: any, body: any) {
    const me = await this.teacher(user);
    const name = PlantLibraryService.folderName(body?.name);
    const parentId = await this.ownFolder(me, body?.parentId);
    if ((await this.folders.count({ where: { ownerId: me.id } })) >= MAX_FOLDERS) throw new BadRequestException(`Höchstens ${MAX_FOLDERS} Ordner.`);
    const row = this.folders.create({ id: crypto.randomUUID(), ownerId: me.id, name, parentId });
    await this.folders.save(row);
    return { success: true, id: row.id };
  }

  /** Umbenennen und/oder verschieben (nicht in sich selbst oder einen eigenen Unterordner). */
  async updateFolder(user: any, id: string, body: any) {
    const me = await this.teacher(user);
    const f = await this.folders.findOne({ where: { id } });
    if (!f || f.ownerId !== me.id) throw new NotFoundException('Ordner nicht gefunden.');
    if (body?.name !== undefined) f.name = PlantLibraryService.folderName(body.name);
    if (body?.parentId !== undefined) {
      const parentId = await this.ownFolder(me, body.parentId);
      const all = await this.folders.find({ where: { ownerId: me.id } });
      const by = new Map(all.map((x) => [x.id, x]));
      for (let p = parentId, i = 0; p && i < 50; p = by.get(p)?.parentId || '', i++) {
        if (p === f.id) throw new BadRequestException('Ein Ordner kann nicht in sich selbst liegen.');
      }
      f.parentId = parentId;
    }
    await this.folders.save(f);
    return { success: true };
  }

  /** Ordner löschen: Inhalt (Anlagen, Unterordner) rückt eine Ebene nach oben. */
  async removeFolder(user: any, id: string) {
    const me = await this.teacher(user);
    const f = await this.folders.findOne({ where: { id } });
    if (!f || f.ownerId !== me.id) throw new NotFoundException('Ordner nicht gefunden.');
    for (const r of await this.repo.find({ where: { ownerId: me.id, folderId: f.id } })) { r.folderId = f.parentId || ''; await this.repo.save(r); }
    for (const c of await this.folders.find({ where: { ownerId: me.id, parentId: f.id } })) { c.parentId = f.parentId || ''; await this.folders.save(c); }
    await this.folders.remove(f);
    return { success: true };
  }
}
