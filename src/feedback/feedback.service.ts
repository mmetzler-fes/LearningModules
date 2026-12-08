import { BadRequestException, ForbiddenException, Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as crypto from 'crypto';
import { Feedback } from '../core/entities/feedback.entity';
import { User } from '../core/entities/user.entity';

const MAX_TEXT = 5000;
const MAX_IMAGE = 8 * 1024 * 1024; // data:-Adresse
const PER_HOUR = 30;

/**
 * Nur Vorname und erster Buchstabe des Nachnamens: „Max Mustermann“ → „Max M.“,
 * „Mustermann, Max“ → „Max M.“. Bereits gekürzte Namen bleiben, wie sie sind.
 */
const LETTER = new RegExp('\\p{L}', 'u');

export function shortName(name: string): string {
  let parts = String(name || '').trim().replace(/\s+/g, ' ');
  if (!parts) return '';
  if (parts.includes('@') && !parts.includes(' ')) parts = parts.split('@')[0].replace(/[._-]+/g, ' ');
  const comma = parts.split(',').map((x) => x.trim()).filter(Boolean);
  const all = comma.length === 2 ? [...comma[1].split(' '), ...comma[0].split(' ')] : parts.split(' ');
  // Zeichen ohne Buchstaben (🧪 beim Testschüler) stehen davor und zählen nicht als Name.
  const lead = all.filter((w) => !LETTER.test(w)).join(' ');
  const words = all.filter((w) => LETTER.test(w));
  if (!words.length) return lead;
  const short = words.length === 1 ? words[0] : `${words[0]} ${words[words.length - 1].charAt(0).toLocaleUpperCase('de')}.`;
  return lead ? `${lead} ${short}` : short;
}

/** „Klasse · Vorname N. (Rolle)“ – mehr über die Person wird nicht gespeichert. */
export function reporterLabel(name: string, role: string, className = ''): string {
  const who = [String(className || '').trim().slice(0, 40), shortName(name)].filter(Boolean).join(' · ');
  return who ? `${who} (${role})` : role === 'Schüler' ? 'Gast' : role;
}

/** 💬 Feedback: jeder darf melden (auch Schüler ohne Konto), lesen und ordnen nur der Admin. */
@Injectable()
export class FeedbackService implements OnModuleInit {
  private readonly recent = new Map<string, number[]>();

  constructor(
    @InjectRepository(Feedback) private readonly repo: Repository<Feedback>,
    @InjectRepository(User) private readonly users: Repository<User>,
  ) {}

  /** Ältere Meldungen trugen den vollen Namen – einmal beim Start kürzen. */
  async onModuleInit() {
    try {
      const rows = await this.repo.find();
      for (const r of rows) {
        const m = /^(.*) \((Admin|Lehrkraft|Schüler)\)$/.exec(r.reporter || '');
        if (!m) continue;
        const [klasse, name] = m[1].includes(' · ') ? m[1].split(' · ') : ['', m[1]];
        const next = reporterLabel(name, m[2], klasse);
        if (next !== r.reporter) await this.repo.update({ id: r.id }, { reporter: next });
      }
    } catch { /* Tabelle noch nicht da */ }
  }

  private limit(key: string) {
    const now = Date.now();
    const list = (this.recent.get(key) || []).filter((t) => now - t < 3600_000);
    if (list.length >= PER_HOUR) throw new BadRequestException('Zu viele Meldungen in kurzer Zeit – bitte später noch einmal.');
    list.push(now);
    this.recent.set(key, list);
  }

  async create(body: any, user: any, ip: string) {
    const text = String(body?.text || '').trim().slice(0, MAX_TEXT);
    let image = typeof body?.image === 'string' && body.image ? body.image : null;
    if (!text && !image) throw new BadRequestException('Bitte beschreiben, was passiert ist.');
    if (image && (!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(image) || image.length > MAX_IMAGE)) {
      throw new BadRequestException('Das Bild ist zu groß oder kein PNG/JPEG.');
    }
    this.limit(user?.userId || ip || 'anon');
    const u = user?.userId ? await this.users.findOne({ where: { id: user.userId } }) : null;
    const who = String(body?.reporter || '').trim().slice(0, 120);
    const reporter = u
      ? reporterLabel(u.displayName || u.email, u.role === 'admin' ? 'Admin' : 'Lehrkraft')
      : reporterLabel(who, 'Schüler', String(body?.className || ''));
    const ctx = body?.context && typeof body.context === 'object' ? body.context : {};
    // Gekürzt, aber immer gültiges JSON: zu groß → erst die Ereignisliste des Stift-Editors, dann alles weg.
    const fit = (o: unknown) => JSON.stringify(o, (_k, v) => (typeof v === 'string' ? v.slice(0, 500) : v)) || '{}';
    let json = fit(ctx);
    if (json.length > 16000 && ctx.inkDiag && typeof ctx.inkDiag === 'object') json = fit({ ...ctx, inkDiag: { ...ctx.inkDiag, events: undefined } });
    if (json.length > 16000 && ctx.trace) json = fit({ ...ctx, inkDiag: undefined, trace: undefined });
    const context = JSON.parse(json.length > 16000 ? '{}' : json);
    const row = await this.repo.save(this.repo.create({
      id: crypto.randomUUID(), text, image, context, userId: u?.id || null, reporter, priority: 0, status: 'open', adminNote: null,
    }));
    return { success: true, id: row.id };
  }

  private async admin(user: any) {
    if (user?.role !== 'admin') throw new ForbiddenException('Nur Admins haben Zugriff.');
  }

  /** Für die KI-Schnittstelle: Rolle des Kontos, dem das KI-Token gehört. */
  async accountOf(userId: string) {
    const u = await this.users.findOne({ where: { id: userId } });
    return { userId, role: u?.role || null };
  }

  async list(user: any) {
    await this.admin(user);
    const rows = await this.repo.find({ order: { createdAt: 'DESC' } });
    return rows
      .map(({ image, ...r }) => ({ ...r, hasImage: !!image }))
      .sort((a, b) => (a.status === b.status ? 0 : a.status === 'open' ? -1 : 1) || b.priority - a.priority);
  }

  async image(user: any, id: string) {
    await this.admin(user);
    const row = await this.repo.findOne({ where: { id } });
    const m = row?.image ? /^data:(image\/[a-z]+);base64,(.*)$/.exec(row.image) : null;
    if (!m) throw new NotFoundException('Kein Bild.');
    return { type: m[1], data: Buffer.from(m[2], 'base64') };
  }

  async update(user: any, id: string, body: any) {
    await this.admin(user);
    const row = await this.repo.findOne({ where: { id } });
    if (!row) throw new NotFoundException('Meldung nicht gefunden.');
    if (body?.priority !== undefined) row.priority = Math.max(0, Math.min(3, Math.round(Number(body.priority) || 0)));
    if (body?.status !== undefined) row.status = body.status === 'done' ? 'done' : 'open';
    if (body?.adminNote !== undefined) row.adminNote = String(body.adminNote || '').slice(0, 2000) || null;
    await this.repo.save(row);
    return { success: true };
  }

  async remove(user: any, id: string) {
    await this.admin(user);
    await this.repo.delete({ id });
    return { success: true };
  }
}
