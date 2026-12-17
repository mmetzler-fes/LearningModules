import { Injectable, BadRequestException, NotFoundException, ForbiddenException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { isTestStudent } from '../classes/test-student';
import { Result } from '../core/entities/result.entity';
import { LearningModule } from '../core/entities/learning-module.entity';
import { rescoreExam } from './exam-points';
import { examTasks } from './exam-tasks';
import { ClassesService } from '../classes/classes.service';
import { isExpired } from '../classes/retention';

const RESULTS_FORMAT = 'learningmodules-results';

/** Ergebnis in der Form, die beide Ergebnisansichten zeigen. */
export function resultView(r: Result) {
  return {
    id: r.id,
    studentName: r.studentName,
    username: r.studentName, // Fallback for frontend
    topicId: r.topicId,
    topicTitle: r.payload?.topicTitle || 'Unbekanntes Thema',
    score: r.score,
    totalQuestions: r.maxScore,
    percentage: r.payload?.percentage || 0,
    timestamp: r.createdAt.toISOString(),
    details: r.payload?.details || [],
    ipAddress: r.ipAddress || null,
    pcName: r.pcName || null,
    linkId: r.linkId || null,
    linkName: r.linkName || null,
    linkKind: r.linkKind || null,
    mode: r.mode || null,
    schoolYear: r.schoolYear || null,
    classId: r.classId || null,
    className: r.className || null,
    studentId: r.studentId || null,
    // Quiz-Arena: Platz und Zahl der Teilnehmer.
    rank: r.payload?.rank ?? null,
    playerCount: r.payload?.playerCount ?? null,
  };
}

@Injectable()
export class ResultsService {
  constructor(
    @InjectRepository(Result) private readonly resultRepo: Repository<Result>,
    private readonly classesService: ClassesService,
    @InjectRepository(LearningModule) private readonly moduleRepo: Repository<LearningModule>,
  ) {}

  /**
   * Klassenergebnisse: die Klasse mit Schülerliste und alle eigenen
   * Ergebnisse über ihre Klassenlinks. Auch für Admins nur die eigenen –
   * die Klasse gehört der Lehrkraft.
   */
  async forClass(classId: string, user: any) {
    const klasse = await this.classesService.findOne(classId, user);
    const results = await this.resultRepo.find({
      where: { classId, teacherId: user.userId },
      order: { createdAt: 'DESC' },
    });
    // Testläufe der Lehrkraft (🧪) zählen nicht in der Klassenauswertung; `preview` zeigt sie als eigene Zeile.
    return {
      class: klasse,
      results: results.filter((r) => !isTestStudent(r.studentId)).map(resultView),
      preview: results.filter((r) => isTestStudent(r.studentId)).map(resultView),
    };
  }

  async findAll(user: any) {
    const qb = this.resultRepo.createQueryBuilder('result');

    // Teachers see only results for their own topics
    if (user.role === 'teacher') {
      qb.where('result.teacherId = :teacherId', { teacherId: user.userId });
    }
    // Admins see all results

    const results = await qb.orderBy('result.createdAt', 'DESC').getMany();

    return results.map(resultView);
  }

  /**
   * Eigene Ergebnisse als Datei – vollständig, damit sie sich wieder
   * einlesen lassen (etwa vor der Löschregel oder auf einem anderen Server).
   * `years` beschränkt auf einzelne Schuljahre.
   */
  async exportResults(user: any, years?: string[]) {
    const where: any = { teacherId: user.userId };
    if (years?.length) where.schoolYear = In(years);
    const results = await this.resultRepo.find({ where, order: { createdAt: 'ASC' } });
    return {
      format: RESULTS_FORMAT,
      version: 1,
      exportedAt: new Date().toISOString(),
      schoolYears: years?.length ? years : null,
      // IP und Rechnername bleiben auf diesem Server.
      results: results.map(({ ipAddress: _ip, pcName: _pc, ...r }) => r),
    };
  }

  /**
   * Ergebnisse aus einem Export einlesen. Sie gehören danach der Lehrkraft,
   * die einliest; schon vorhandene (gleiche ID) werden übersprungen.
   * Ergebnisse aus abgelaufenen Schuljahren entfernt die Löschregel wieder.
   */
  async importResults(user: any, body: any) {
    if (body?.format !== RESULTS_FORMAT || !Array.isArray(body?.results)) {
      throw new BadRequestException('Das ist keine Ergebnis-Datei von LearningModules.');
    }
    const rows = body.results.filter((r: any) => r && typeof r.id === 'string' && Number.isFinite(r.score) && Number.isFinite(r.maxScore));
    const ids = rows.map((r: any) => r.id);
    const existing = new Set<string>();
    for (let i = 0; i < ids.length; i += 500) {
      const found = await this.resultRepo.find({ where: { id: In(ids.slice(i, i + 500)) }, select: ['id'] });
      found.forEach((f) => existing.add(f.id));
    }
    const fresh = rows
      .filter((r: any) => !existing.has(r.id))
      .map((r: any) =>
        this.resultRepo.create({
          id: r.id, userId: r.userId ?? null, studentName: r.studentName ?? null, teacherId: user.userId,
          schoolId: r.schoolId ?? null, topicId: r.topicId ?? null, moduleId: r.moduleId ?? null,
          score: r.score, maxScore: r.maxScore, payload: r.payload ?? null, linkId: r.linkId ?? null,
          linkName: r.linkName ?? null, linkKind: r.linkKind ?? null, mode: r.mode ?? null,
          schoolYear: r.schoolYear ?? null, classId: r.classId ?? null, className: r.className ?? null,
          studentId: r.studentId ?? null, ipAddress: null,
          createdAt: r.createdAt ? new Date(r.createdAt) : undefined,
        } as any),
      );
    for (let i = 0; i < fresh.length; i += 200) await this.resultRepo.save(fresh.slice(i, i + 200));
    const current = await this.classesService.currentSchoolYear();
    const expired = fresh.filter((r: any) => isExpired(r.schoolYear, current)).length;
    return { success: true, imported: fresh.length, skipped: rows.length - fresh.length, expired };
  }

  /**
   * Punkte der Lehrkraft für eine Antwort einer Abgabe (Klassenarbeit): `earned` absolut (null = wieder automatisch
   * bzw. offen), optional ein Kommentar. Die Summe wird mit den Aufgabenpunkten neu gerechnet.
   */
  async grade(id: string, user: any, body: { moduleId?: string; earned?: number | null; comment?: string }) {
    const result = await this.resultRepo.findOne({ where: { id } });
    if (!result) throw new NotFoundException('Ergebnis nicht gefunden.');
    if (user.role === 'teacher' && result.teacherId !== user.userId) throw new ForbiddenException('Nicht dein Ergebnis.');
    const moduleId = String(body?.moduleId || '');
    const details: any[] = Array.isArray(result.payload?.details) ? result.payload.details : [];
    if (!moduleId || !details.some((d) => d && String(d.moduleId) === moduleId)) throw new BadRequestException('Diese Antwort gibt es in der Abgabe nicht.');
    const grading = { ...(result.payload?.grading || {}) };
    const earned = body.earned === null || body.earned === undefined || (body.earned as any) === '' ? null : Number(body.earned);
    if (earned !== null && (!Number.isFinite(earned) || earned < 0 || earned > 1000)) throw new BadRequestException('Punkte: eine Zahl ab 0.');
    const comment = typeof body.comment === 'string' ? body.comment.trim().slice(0, 2000) : '';
    if (earned === null && !comment) delete grading[moduleId];
    else grading[moduleId] = { earned: earned ?? 0, ...(earned === null ? { open: true } : {}), ...(comment ? { comment } : {}), at: new Date().toISOString() };
    const docIds = [...new Set(details.map((a) => a?.inDoc).filter(Boolean))];
    const docs = docIds.length ? await this.moduleRepo.find({ where: { id: In(docIds) } }) : [];
    // Nur Kommentar (ohne Punkte): zählt nicht als Bewertung.
    const forScore = Object.fromEntries(Object.entries(grading).filter(([, g]: any) => !g.open));
    const next = rescoreExam({ score: result.score, maxScore: result.maxScore, payload: { ...result.payload, grading: forScore } } as any, docs);
    const details2 = next.details.map((d: any) => {
      const g: any = d?.moduleId ? grading[String(d.moduleId)] : null;
      const { comment: _c, ...rest } = d || {};
      return g?.comment ? { ...rest, comment: g.comment } : rest;
    });
    result.score = next.score;
    result.maxScore = next.maxScore;
    result.payload = { ...(result.payload || {}), grading, details: details2, percentage: next.percentage };
    await this.resultRepo.save(result);
    return resultView(result);
  }

  /** Aufgaben (Nummer, Titel, Text) zu den Antworten einer Abgabe – nur für die Lehrkraft der Abgabe (exam-tasks.ts). */
  async tasks(id: string, user: any) {
    const result = await this.resultRepo.findOne({ where: { id } });
    if (!result) throw new NotFoundException('Ergebnis nicht gefunden.');
    if (user?.role !== 'admin' && result.teacherId !== user?.userId) throw new ForbiddenException('Nicht dein Ergebnis.');
    const details: any[] = Array.isArray(result.payload?.details) ? result.payload.details : [];
    const docIds = [...new Set(details.map((a) => a?.inDoc).filter(Boolean).map(String))];
    const docs = docIds.length ? await this.moduleRepo.find({ where: { id: In(docIds) } }) : [];
    return examTasks(docIds.map((d) => docs.find((x) => x.id === d)).filter(Boolean));
  }

  /**
   * Musterlösung zu einer Antwort der Abgabe (nur die Lehrkraft der Abgabe) – für „Mit Musterlösung vergleichen“:
   * SQL-Labor: { preset: { db, script, solution, check, allowWrite } };
   * Antwortfeld/Zeichnung/Code/ESP32: { answer: { lab, format, solution, blocks } } – `solution` aus dem Labor selbst,
   * ESP32 zusätzlich { esp: { board, inputs, tests, solution } };
   * `blocks` die Lösungskästen derselben Aufgabe im Dokument (von der Aufgabe bzw. Teilaufgabe bis zur nächsten).
   */
  async labPreset(id: string, user: any, blockId: string) {
    const result = await this.resultRepo.findOne({ where: { id } });
    if (!result) throw new NotFoundException('Ergebnis nicht gefunden.');
    if (user?.role !== 'admin' && result.teacherId !== user?.userId) throw new ForbiddenException('Nicht dein Ergebnis.');
    const details: any[] = Array.isArray(result.payload?.details) ? result.payload.details : [];
    const d = details.find((x) => x && String(x.moduleId) === `lab:${blockId}`);
    if (!d?.inDoc) throw new NotFoundException('Diese Antwort gibt es in der Abgabe nicht.');
    const doc = await this.moduleRepo.findOne({ where: { id: String(d.inDoc) } });
    let content: any = doc?.content || {};
    if (typeof content === 'string') { try { content = JSON.parse(content); } catch { content = {}; } }
    let found: any = null;
    let list: any[] = [];
    let at = -1;
    const walk = (blocks: any) => {
      const arr = Array.isArray(blocks) ? blocks : [];
      arr.forEach((b: any, i: number) => {
        if (found || !b || typeof b !== 'object') return;
        if (b.type === 'lab' && b.id === blockId) { found = b; list = arr; at = i; return; }
        walk(b.blocks);
        if (b.type === 'table') for (const row of [b.header, ...(b.rows || [])]) if (Array.isArray(row)) row.forEach((c: any) => walk(c?.blocks));
      });
    };
    walk(content?.spec?.content);
    if (!found) throw new NotFoundException('Das Labor steht nicht mehr im Dokument.');
    const p = found.preset || {};
    if (found.lab === 'sql') {
      return { preset: { db: p.db, script: p.script, solution: p.solution || '', check: p.check || null, allowWrite: !!p.allowWrite } };
    }
    if (found.lab !== 'antwort' && found.lab !== 'zeichnung' && found.lab !== 'struktogramm' && found.lab !== 'code' && found.lab !== 'esp32') throw new NotFoundException('Zu diesem Labor gibt es keinen Vergleich.');
    // Lösungskästen derselben Aufgabe: rückwärts bis zur Aufgabe/Teilaufgabe, vorwärts bis zur nächsten.
    const BOUND = ['task', 'subtask', 'section', 'heading'];
    const isBound = (b: any) => b && typeof b === 'object' && BOUND.includes(b.type);
    let from = at;
    while (from > 0 && !isBound(list[from - 1])) from--;
    let to = at + 1;
    while (to < list.length && !isBound(list[to])) to++;
    const blocks = list.slice(from, to).filter((b: any) => b && typeof b === 'object' && b.type === 'solution');
    // ESP32-Labor: dazu Jumper/Regler und Prüfungen – „Im Labor öffnen“ zeigt die Abgabe auf derselben Platine.
    const esp = found.lab === 'esp32' ? { esp: { board: p.board || {}, inputs: p.inputs || {}, tests: Array.isArray(p.tests) ? p.tests : [], solution: p.solution || '' } } : {};
    return { answer: { lab: found.lab, format: found.lab === 'esp32' ? 'code' : p.format || 'text', solution: (found.lab === 'struktogramm' && p.solution ? { ...p.solution, view: p.view } : p.solution) ?? null, blocks }, ...esp };
  }

  async deleteOne(id: string, user: any) {
    const result = await this.resultRepo.findOne({ where: { id } });
    if (!result) return { success: false };
    if (user.role === 'teacher' && result.teacherId !== user.userId) return { success: false };
    await this.resultRepo.delete({ id });
    return { success: true };
  }

  async deleteAll(user: any) {
    if (user.role === 'teacher') {
      await this.resultRepo.delete({ teacherId: user.userId });
    } else {
      await this.resultRepo.clear();
    }
    return { success: true };
  }
}
