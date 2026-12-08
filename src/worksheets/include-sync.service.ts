import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { LearningModule } from '../core/entities/learning-module.entity';
import { LearningTopic } from '../core/entities/learning-topic.entity';
import { TopicLink } from '../core/entities/topic-link.entity';
import { ExamAttempt } from '../core/entities/exam-attempt.entity';
import { docChanged, docChanges } from '../core/events/doc-changes';
import { includeLib } from './docspec';

/** Kurz warten: Mehrere Speichervorgänge hintereinander werden ein Abgleich. */
const DELAY_MS = 2500;

const isExam = (content: any) => content?.kind === 'klassenarbeit';
const orientationOf = (spec: any) => (spec?.orientation === 'landscape' ? 'landscape' : 'portrait');

export interface IncludeDoc { id: string; topicId: string; content: any }

/**
 * Neuer Inhalt eines Dokuments mit eingebundenen Dokumenten (Baustein include) – oder null, wenn alles stimmt.
 * `sources`: Lernthema → { title, spec } (nur eigene Lernthemen). `frozen`: Klassenarbeit, die schon zugewiesen ist –
 * dort wird nichts ausgetauscht, nur `changed: true` gesetzt („Quelle geändert – übernehmen?“).
 * Ohne Datenbank, damit es sich prüfen lässt.
 */
export function syncIncludes(doc: IncludeDoc, sources: Map<string, { title: string; spec: any }>, frozen: boolean, at = new Date().toISOString()): any | null {
  const lib = includeLib();
  const spec = doc.content?.spec;
  if (!spec || !Array.isArray(spec.content)) return null;
  let dirty = false;
  const content = spec.content.map((b: any) => {
    if (!b || typeof b !== 'object' || b.type !== 'include' || b.topicId === doc.topicId) return b;
    const src = sources.get(b.topicId);
    if (!src) return b; // Quelle fehlt oder gehört nicht der Lehrkraft: Abschrift bleibt, wie sie ist
    const fresh = lib.refreshInclude(b, src.spec, { title: src.title, sourceOrientation: orientationOf(src.spec), at });
    const same = lib.sameSnapshot(fresh.blocks, b.blocks) && (fresh.title || '') === (b.title || '') && fresh.sourceOrientation === b.sourceOrientation;
    if (same) {
      if (!b.changed) return b;
      // Quelle wieder wie zuvor: Hinweis weg
      dirty = true;
      const { changed: _c, ...rest } = b;
      return rest;
    }
    if (frozen) {
      if (b.changed) return b;
      dirty = true;
      return { ...b, changed: true };
    }
    dirty = true;
    return fresh;
  });
  return dirty ? { ...doc.content, spec: { ...spec, content } } : null;
}

/**
 * Hält die Abschriften eingebundener Dokumente aktuell (docs/plan-links-zusammenstellen.md, Stufe C): Nach jeder
 * Änderung an Dokumenten einer Lehrkraft (docChanges) werden alle ihre Dokumente mit `include` mit der Quelle
 * verglichen. Quelle = Dokument eines eigenen Lernthemas. Zugewiesene Klassenarbeiten frieren ein.
 */
@Injectable()
export class IncludeSyncService implements OnApplicationBootstrap {
  private readonly logger = new Logger('IncludeSync');
  private readonly timers = new Map<string, NodeJS.Timeout>();
  private readonly running = new Map<string, Promise<number>>();

  constructor(
    @InjectRepository(LearningModule) private readonly moduleRepo: Repository<LearningModule>,
    @InjectRepository(LearningTopic) private readonly topicRepo: Repository<LearningTopic>,
    @InjectRepository(TopicLink) private readonly linkRepo: Repository<TopicLink>,
    @InjectRepository(ExamAttempt) private readonly attemptRepo?: Repository<ExamAttempt>,
  ) {}

  /**
   * Für den Modul-Editor: Wo ist das Dokument dieses Lernthemas eingebunden (`usedIn`), und – ist es selbst eine
   * Klassenarbeit – wie viele Schüler sie über aktive Links schon begonnen bzw. abgegeben haben (`exam`).
   * Nur eigene Lernthemen; Schülernamen verlassen den Server nicht, nur Anzahlen.
   */
  async includeStatus(userId: string, topicId: string) {
    const topics = await this.topicRepo.find({ where: { ownerId: userId }, select: ['id', 'title'] });
    const titles = new Map(topics.map((t) => [t.id, t.title || '']));
    if (!titles.has(topicId)) return { usedIn: [], exam: null };
    const docs = await this.moduleRepo.find({ where: { topicId: In([...titles.keys()]), type: 'document' }, select: ['id', 'topicId', 'parentId', 'content'] });
    const lib = includeLib();
    const usedIn = docs
      .filter((d) => !d.parentId && d.topicId !== topicId && lib.includedTopicIds(d.content?.spec).includes(topicId))
      .map((d) => ({
        topicId: d.topicId,
        title: titles.get(d.topicId) || '',
        exam: isExam(d.content),
        changed: lib.includesOf(d.content?.spec).some((b: any) => b.topicId === topicId && b.changed),
      }));
    const own = docs.find((d) => !d.parentId && d.topicId === topicId);
    let exam: { assigned: boolean; started: number; submitted: number } | null = null;
    if (own && isExam(own.content)) {
      const links = await this.linkRepo.find({ where: { ownerId: userId, active: true }, select: ['id', 'selection'] });
      const linkIds = links.filter((l) => (l.selection || []).some((s: any) => s.topicId === topicId)).map((l) => l.id);
      const attempts = linkIds.length && this.attemptRepo ? await this.attemptRepo.find({ where: { teacherId: userId, linkId: In(linkIds) }, select: ['id', 'submittedAt'] }) : [];
      exam = { assigned: linkIds.length > 0, started: attempts.length, submitted: attempts.filter((a) => a.submittedAt).length };
    }
    return { usedIn, exam };
  }

  onApplicationBootstrap() {
    docChanges.on('changed', (userId: string) => this.schedule(userId));
  }

  private schedule(userId: string) {
    clearTimeout(this.timers.get(userId));
    const t = setTimeout(() => {
      this.timers.delete(userId);
      void this.sync(userId).catch((err) => this.logger.warn(`Abgleich für ${userId} fehlgeschlagen: ${err?.message || err}`));
    }, DELAY_MS);
    t.unref?.();
    this.timers.set(userId, t);
  }

  /** Alle Dokumente der Lehrkraft mit include abgleichen – Anzahl der geänderten. */
  async sync(userId: string): Promise<number> {
    const before = this.running.get(userId);
    const run = (before ? before.catch(() => 0) : Promise.resolve(0)).then(() => this.run(userId));
    this.running.set(userId, run);
    try {
      return await run;
    } finally {
      if (this.running.get(userId) === run) this.running.delete(userId);
    }
  }

  private async run(userId: string): Promise<number> {
    const topics = await this.topicRepo.find({ where: { ownerId: userId }, select: ['id', 'title'] });
    if (!topics.length) return 0;
    const titles = new Map(topics.map((t) => [t.id, t.title || '']));
    const docs = await this.moduleRepo.find({ where: { topicId: In([...titles.keys()]), type: 'document' }, select: ['id', 'topicId', 'parentId', 'content'] });
    const including = docs.filter((d) => !d.parentId && includeLib().includesOf(d.content?.spec).length);
    if (!including.length) return 0;
    const wanted = new Set(including.flatMap((d) => includeLib().includedTopicIds(d.content?.spec)));
    const sources = new Map<string, { title: string; spec: any }>();
    for (const d of docs) {
      if (d.parentId || !wanted.has(d.topicId) || sources.has(d.topicId) || !Array.isArray(d.content?.spec?.content)) continue;
      sources.set(d.topicId, { title: titles.get(d.topicId) || '', spec: d.content.spec });
    }
    // Zugewiesen = ein aktiver Link (Klasse, Quick-Link) enthält das Lernthema der Klassenarbeit.
    const examTopics = new Set(including.filter((d) => isExam(d.content)).map((d) => d.topicId));
    const assigned = new Set<string>();
    if (examTopics.size) {
      const links = await this.linkRepo.find({ where: { ownerId: userId, active: true }, select: ['id', 'selection'] });
      for (const l of links) for (const s of l.selection || []) if (examTopics.has(s.topicId)) assigned.add(s.topicId);
    }
    let changed = 0;
    for (const d of including) {
      const next = syncIncludes(d, sources, isExam(d.content) && assigned.has(d.topicId));
      if (!next) continue;
      await this.moduleRepo.update(d.id, { content: next });
      changed++;
    }
    if (changed) {
      this.logger.log(`${changed} Dokument(e) von ${userId} mit eingebundenen Dokumenten abgeglichen.`);
      docChanged(userId); // Nextcloud-Abbild u. a. – der nächste Lauf findet nichts mehr
    }
    return changed;
  }
}
