import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { BlockSize } from '../core/entities/block-size.entity';
import { LearningModule } from '../core/entities/learning-module.entity';
import { LearningTopic } from '../core/entities/learning-topic.entity';

/** Eine Messung: Breite des Bausteins, Höhe des Fensters, Höhe des Bausteins (CSS-Pixel), Kennung des Inhalts. */
export type Size = { w: number; v: number; h: number; s: string };
export type Sizes = Record<string, Size[]>;

const MAX_KEYS = 80;
const MAX_PER_KEY = 8;
/** Gleiche Anzeige: so weit dürfen Breite und Fensterhöhe auseinanderliegen (wie in lm-editor/src/doc/block-space.js). */
const NEAR_W = 12;
const NEAR_V = 60;

/** Was vom Browser kommt, auf gültige Messungen kürzen. */
export function cleanSizes(raw: unknown): Sizes {
  const out: Sizes = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [key, list] of Object.entries(raw as Record<string, unknown>).slice(0, MAX_KEYS)) {
    if (!/^[\w:.-]{1,80}$/.test(key) || key === '__proto__' || !Array.isArray(list)) continue;
    const ok = list.slice(0, MAX_PER_KEY)
      .map((e: any) => ({ w: Math.round(Number(e?.w)), v: Math.round(Number(e?.v)), h: Math.round(Number(e?.h)), s: String(e?.s ?? '').slice(0, 16) }))
      .filter((e) => e.w >= 50 && e.w <= 5000 && e.v >= 100 && e.v <= 10000 && e.h >= 20 && e.h <= 5000);
    if (ok.length) out[key] = ok;
  }
  return out;
}

/**
 * Neue Messungen einrechnen. `owner`: Die Lehrkraft des Dokuments ersetzt vorhandene; alle anderen
 * ergänzen nur, was fehlt oder zu einem früheren Inhalt gehört. null = nichts Neues.
 */
export function mergeSizes(old: Sizes, fresh: Sizes, owner: boolean): Sizes | null {
  const out: Sizes = { ...old };
  let changed = false;
  for (const [key, list] of Object.entries(fresh)) {
    if (!out[key] && Object.keys(out).length >= MAX_KEYS) continue;
    for (const e of list) {
      const have = out[key] || [];
      const same = have.find((x) => Math.abs(x.w - e.w) <= NEAR_W && Math.abs(x.v - e.v) <= NEAR_V);
      if (same && same.s === e.s && (!owner || Math.abs(same.h - e.h) <= 3)) continue;
      out[key] = [e, ...have.filter((x) => x !== same)].slice(0, MAX_PER_KEY);
      changed = true;
    }
  }
  return changed ? out : null;
}

@Injectable()
export class BlockSizesService implements OnApplicationBootstrap {
  constructor(
    @InjectRepository(BlockSize) private readonly sizes: Repository<BlockSize>,
    @InjectRepository(LearningModule) private readonly modules: Repository<LearningModule>,
    @InjectRepository(LearningTopic) private readonly topics: Repository<LearningTopic>,
  ) {}

  /** Reste gelöschter Dokumente beim Start wegräumen. */
  async onApplicationBootstrap() {
    try {
      await this.sizes.createQueryBuilder().delete()
        .where(`moduleId NOT IN (${this.modules.createQueryBuilder('m').select('m.id').getQuery()})`).execute();
    } catch (_) { /* nächster Start */ }
  }

  async get(moduleId: string): Promise<{ sizes: Sizes }> {
    const row = await this.sizes.findOne({ where: { moduleId: String(moduleId) } });
    return { sizes: row?.data || {} };
  }

  async put(moduleId: string, raw: unknown, userId: string | null = null): Promise<{ success: boolean }> {
    const fresh = cleanSizes(raw);
    if (!Object.keys(fresh).length) return { success: false };
    const mod = await this.modules.findOne({ where: { id: String(moduleId) }, select: ['id', 'type', 'topicId'] });
    if (!mod || mod.type !== 'document') return { success: false };
    const topic = userId ? await this.topics.findOne({ where: { id: mod.topicId }, select: ['id', 'ownerId'] }) : null;
    const next = mergeSizes((await this.get(mod.id)).sizes, fresh, !!topic && topic.ownerId === userId);
    if (next) await this.sizes.upsert({ moduleId: mod.id, data: next }, ['moduleId']);
    return { success: true };
  }
}
