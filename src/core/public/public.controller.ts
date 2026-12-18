import { resultSaved } from '../result-events';
import { contentCounts } from '../../links/content-counts';
import { withoutLocked } from '../../topics/student-lock';
import { foreignEmbeddedQuizzes } from '../../topics/embedded-quizzes';
import { Controller, Get, Post, Body, Param, Req, Res, HttpCode, Optional, NotFoundException, ForbiddenException, BadRequestException, UseInterceptors, UploadedFile } from '@nestjs/common';
import type { Response } from 'express';
import { FileInterceptor } from '@nestjs/platform-express';
import { uploadToNextcloud, fileStamp } from '../share/nextcloud-upload';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { rescoreExam } from '../../results/exam-points';
import { verifyEspAnswers } from '../../results/esp-check';
import { verifyLogikAnswers } from '../../results/logik-check';
import { User } from '../entities/user.entity';
import { LearningTopic } from '../entities/learning-topic.entity';
import { LearningModule } from '../entities/learning-module.entity';
import { Result } from '../entities/result.entity';
import { TopicLink } from '../entities/topic-link.entity';
import { TopicQuickLink } from '../entities/topic-quick-link.entity';
import { LinksService, LinkAccess, examBlocked, modesFor, onlyHtmlApps } from '../../links/links.service';
import { TopicsService } from '../../topics/topics.service';
import { GroupsService } from '../../groups/groups.service';
import { CompanionService } from '../../companion/companion.service';
import { ClassesService } from '../../classes/classes.service';
import { issueTicket, readTicket } from '../../classes/student-ticket';
import { WorksheetsService } from '../../worksheets/worksheets.service';
import { GoodnotesService } from '../../worksheets/goodnotes.service';
import { baseUrl } from '../share/link-url';
import { FeaturesService } from '../../features/features.service';
import { isTestStudent, isTestName } from '../../classes/test-student';
import { TimingsService } from '../../timings/timings.service';
import { UsageService } from '../../impact/usage.service';
import { contentOf, forStudents, studentModule, withoutSolutionBlocks } from './student-view';
import { studentInkSpec, studentViewMatches, MAX_INK_BYTES } from './student-ink-pdf';
import { buildZlm, ZLM_MIME } from '../../github-backup/zlm-export';
import { NextcloudService } from '../../nextcloud/nextcloud.service';
import { HtmlAppFile } from '../entities/html-app-file.entity';
import * as crypto from 'crypto';
import { cleanPcName } from './pc-name';
import { isQuickRule, splitQuickToken } from '../../links/quick-token';
import { ExamService } from '../../work/exam.service';
import { classbookTicketKey } from '../../classbook/classbook-rules';
import { HtmlAppsService } from '../../html-apps/html-apps.service';
import { ClassbookService } from '../../classbook/classbook.service';

const MAX_RECORDING_BYTES = 25 * 1024 * 1024;

/**
 * Klassenarbeiten verlassen das Gerät nie als Datei: kein PDF, kein Heft – weder über den Link der
 * Klassenarbeit noch, wenn ein Klassenarbeits-Dokument zur Besprechung freigegeben ist.
 */
const EXAM_NO_DOWNLOAD = 'Eine Klassenarbeit lässt sich nicht herunterladen oder als PDF speichern.';
export const isExamDocument = (m: { type?: string; content?: any }) => m.type === 'document' && contentOf(m).kind === 'klassenarbeit';
function noExamAccess(access: LinkAccess) {
  if (access === 'exam') throw new ForbiddenException(EXAM_NO_DOWNLOAD);
}

@Controller('public')
export class PublicController {
  constructor(
    @InjectRepository(User) private readonly userRepo: Repository<User>,
    @InjectRepository(LearningTopic) private readonly topicRepo: Repository<LearningTopic>,
    @InjectRepository(LearningModule) private readonly moduleRepo: Repository<LearningModule>,
    @InjectRepository(Result) private readonly resultRepo: Repository<Result>,
    @InjectRepository(TopicLink) private readonly linkRepo: Repository<TopicLink>,
    @InjectRepository(TopicQuickLink) private readonly quickRepo: Repository<TopicQuickLink>,
    private readonly linksService: LinksService,
    private readonly topicsService: TopicsService,
    private readonly groupsService: GroupsService,
    private readonly companionService: CompanionService,
    private readonly classesService: ClassesService,
    private readonly timingsService: TimingsService,
    private readonly usageService: UsageService,
    private readonly worksheets: WorksheetsService,
    private readonly goodnotes: GoodnotesService,
    private readonly features: FeaturesService,
    private readonly exams: ExamService,
    private readonly htmlApps: HtmlAppsService,
    private readonly classbook: ClassbookService,
    @InjectRepository(HtmlAppFile) private readonly appFileRepo: Repository<HtmlAppFile>,
    @Optional() private readonly nextcloud?: NextcloudService,
  ) {}

  /**
   * Antworten aus ESP32-Laboren mit den Prüfungen des gespeicherten Dokuments neu bewerten (src/results/esp-check.ts),
   * danach die Punkte wie bei der Klassenarbeit nachrechnen. Lernbegleitung (Lernpunkte) bleibt, wie sie ist.
   * Scheitert etwas, bleibt die Abgabe unverändert – sie geht nie verloren.
   */
  private async checkEspAnswers(score: number, maxScore: number, payload: any): Promise<{ score: number; maxScore: number; payload: any }> {
    const details: any[] = Array.isArray(payload?.details) ? payload.details : [];
    if (!details.some((d) => d?.codeLang === 'esp32') || payload?.jokersUsed !== undefined) return { score, maxScore, payload };
    try {
      const espDocs = [...new Set(details.filter((d) => d?.codeLang === 'esp32').map((d) => d?.inDoc).filter(Boolean))].map(String);
      const docs = espDocs.length ? await this.moduleRepo.find({ where: { id: In(espDocs) } }) : [];
      const v = await verifyEspAnswers(details, docs);
      if (!v.changed) return { score, maxScore, payload };
      const allIds = [...new Set(v.details.map((d) => d?.inDoc).filter(Boolean))].map(String);
      const allDocs = allIds.length ? await this.moduleRepo.find({ where: { id: In(allIds) } }) : [];
      const next = rescoreExam({ score, maxScore, payload: { ...payload, details: v.details } } as any, allDocs);
      return { score: next.score, maxScore: next.maxScore, payload: { ...payload, details: next.details, percentage: next.percentage, espChecked: true } };
    } catch (err: any) {
      console.warn(`ESP32-Prüfung auf dem Server: ${err?.message || err}`);
      return { score, maxScore, payload };
    }
  }

  /**
   * Antworten aus Logik-Laboren (Zeitdiagramm) mit der Schaltung des gespeicherten Dokuments neu bewerten
   * (src/results/logik-check.ts), danach die Punkte nachrechnen. Scheitert etwas, bleibt die Abgabe unverändert.
   */
  private async checkLogikAnswers(score: number, maxScore: number, payload: any): Promise<{ score: number; maxScore: number; payload: any }> {
    const details: any[] = Array.isArray(payload?.details) ? payload.details : [];
    if (!details.some((d) => d?.moduleType === 'logikLab') || payload?.jokersUsed !== undefined) return { score, maxScore, payload };
    try {
      const ids = [...new Set(details.map((d) => d?.inDoc).filter(Boolean))].map(String);
      const docs = ids.length ? await this.moduleRepo.find({ where: { id: In(ids) } }) : [];
      const v = verifyLogikAnswers(details, docs);
      if (!v.changed) return { score, maxScore, payload };
      const next = rescoreExam({ score, maxScore, payload: { ...payload, details: v.details } } as any, docs);
      return { score: next.score, maxScore: next.maxScore, payload: { ...payload, details: next.details, percentage: next.percentage, logikChecked: true } };
    } catch (err: any) {
      console.warn(`Logik-Prüfung auf dem Server: ${err?.message || err}`);
      return { score, maxScore, payload };
    }
  }

  /**
   * POST /public/document/:moduleId/pdf – ein Dokument (Modultyp „Dokument“)
   * als PDF für Schüler. Nur, wenn der Link bzw. Quick-Link das Modul enthält
   * (bei Passwort: Passwort oder Schülerausweis vom Start) und die Lehrkraft,
   * der das Thema gehört, Dokumente freigeschaltet hat. Ohne Lösungen.
   */
  @Post('document/:moduleId/pdf')
  @HttpCode(200)
  async documentPdf(
    @Param('moduleId') moduleId: string,
    @Body() body: { linkToken?: string; quickToken?: string; password?: string; studentTicket?: string },
    @Res() res: Response,
  ) {
    let modules: LearningModule[] = [];
    if (body?.linkToken) {
      const { link, access } = await this.findAccessByToken(String(body.linkToken));
      noExamAccess(access);
      if (link.accessPassword && (body.password || '') !== link.accessPassword && !readTicket(body.studentTicket, link.id)) {
        throw new ForbiddenException('Falsches Passwort.');
      }
      modules = (await this.linksService.resolveModules(link, { exam: modesFor(link, access).includes('exam') })).flatMap((r) => r.modules);
    } else if (body?.quickToken) {
      const { topic } = await this.resolveQuickToken(String(body.quickToken));
      modules = (topic.modules || []).filter((m) => m.moduleSelected !== false); // schon ohne Gesperrtes (resolveQuickToken)
    } else {
      throw new BadRequestException('Link fehlt.');
    }
    const listed = modules.find((m) => m.id === moduleId);
    if (!listed) throw new NotFoundException('Dokument nicht gefunden.');
    const mod = await this.moduleRepo.findOne({ where: { id: moduleId } });
    if (!mod || mod.type !== 'document' || !mod.content?.spec) throw new NotFoundException('Dokument nicht gefunden.');
    if (isExamDocument(mod)) throw new ForbiddenException(EXAM_NO_DOWNLOAD);
    const topic = await this.topicRepo.findOne({ where: { id: mod.topicId }, select: ['id', 'ownerId'] });
    if (!topic || !(await this.features.has(topic.ownerId, 'worksheets'))) throw new ForbiddenException('Für dieses Dokument gibt es kein PDF.');
    const { file } = await this.worksheets.render({ userId: topic.ownerId }, { spec: mod.content.spec, title: mod.title, output: 'pdf', moduleId: mod.id });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(`${mod.title || 'Dokument'}.pdf`)}`);
    res.send(file);
  }

  /**
   * POST /public/document/:moduleId/ink-pdf – das Blatt so, wie der Schüler es im Stift-Editor
   * bearbeitet hat (Felder, eingefügte Schreibfelder, Stiftschrift), mit der Vorlage der Lehrkraft –
   * zum Teilen an GoodNotes. Zugang wie beim Dokument-PDF. Das mitgeschickte Dokument muss dem
   * gespeicherten entsprechen (mit oder ohne Lösungen, wie es der Schüler sieht) – nur die
   * Beschriftung kommt vom Gerät. Quiz-Adressen führen über einen Klassenlink ins Klassennotizbuch.
   */
  @Post('document/:moduleId/ink-pdf')
  @HttpCode(200)
  async documentInkPdf(
    @Param('moduleId') moduleId: string,
    @Body() body: { linkToken?: string; quickToken?: string; password?: string; studentTicket?: string; spec?: unknown; ink?: any; solutions?: boolean },
    @Req() req: any,
    @Res() res: Response,
  ) {
    let modules: LearningModule[] = [];
    let classLink: TopicLink | null = null;
    if (body?.linkToken) {
      const { link, access } = await this.findAccessByToken(String(body.linkToken));
      noExamAccess(access);
      if (link.accessPassword && (body.password || '') !== link.accessPassword && !readTicket(body.studentTicket, link.id)) {
        throw new ForbiddenException('Falsches Passwort.');
      }
      modules = (await this.linksService.resolveModules(link, { exam: modesFor(link, access).includes('exam') })).flatMap((r) => r.modules);
      classLink = link;
    } else if (body?.quickToken) {
      const { topic } = await this.resolveQuickToken(String(body.quickToken));
      modules = (topic.modules || []).filter((m) => m.moduleSelected !== false);
    } else {
      throw new BadRequestException('Link fehlt.');
    }
    if (!modules.some((m) => m.id === moduleId)) throw new NotFoundException('Dokument nicht gefunden.');
    const mod = await this.moduleRepo.findOne({ where: { id: moduleId } });
    if (!mod || mod.type !== 'document' || !mod.content?.spec) throw new NotFoundException('Dokument nicht gefunden.');
    if (isExamDocument(mod)) throw new ForbiddenException(EXAM_NO_DOWNLOAD);
    const topic = await this.topicRepo.findOne({ where: { id: mod.topicId }, select: ['id', 'ownerId'] });
    if (!topic || !(await this.features.has(topic.ownerId, 'worksheets'))) throw new ForbiddenException('Für dieses Dokument gibt es kein PDF.');
    const { spec, full } = studentInkSpec(body?.spec, mod.content.spec, withoutSolutionBlocks(mod.content.spec), body?.ink);
    const quizLink = classLink?.classId ? await this.classbook.quizLinkFor(classLink, baseUrl(req)) : null;
    const { file } = await this.worksheets.render({ userId: topic.ownerId }, {
      spec, title: mod.title, output: body?.solutions && full ? 'loesung_pdf' : 'pdf', moduleId: mod.id, kind: mod.content?.kind,
      // Quizze an ihrer Stelle zum Ausfüllen (Druckfassung) – in GoodNotes schreibt der Schüler hinein.
      // Die Beschriftung hängt an ihren Bausteinen und wandert mit.
      quizzes: 'print',
      ...(quizLink ? { quizLink } : {}),
    }, req);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(`${mod.title || 'Dokument'}.pdf`)}`);
    res.send(file);
  }

  /**
   * POST /public/document/:moduleId/zlm – das Blatt mit der eigenen Beschriftung und den Eingaben des
   * Schülers als .zlm (öffnet der lm-editor, auch offline). Über einen anonymen Link der einzige Weg,
   * den Stand zu behalten. Zugang wie beim Dokument-PDF, nie bei Klassenarbeiten. In der Datei: das
   * Dokument ohne Lösungsblöcke (auch wenn sie freigegeben sind), die eingebetteten Quizze vollständig
   * (sie prüfen beim „Überprüfen“ selbst) und nur die Ebene des Schülers – nie die Lehrerlösung.
   */
  @Post('document/:moduleId/zlm')
  @HttpCode(200)
  async documentZlm(
    @Param('moduleId') moduleId: string,
    @Body() body: { linkToken?: string; quickToken?: string; password?: string; studentTicket?: string; spec?: unknown; ink?: any },
    @Req() req: any,
    @Res() res: Response,
  ) {
    let modules: LearningModule[] = [];
    let classLink: TopicLink | null = null;
    if (body?.linkToken) {
      const { link, access } = await this.findAccessByToken(String(body.linkToken));
      noExamAccess(access);
      if (link.accessPassword && (body.password || '') !== link.accessPassword && !readTicket(body.studentTicket, link.id)) {
        throw new ForbiddenException('Falsches Passwort.');
      }
      modules = (await this.linksService.resolveModules(link, { exam: modesFor(link, access).includes('exam') })).flatMap((r) => r.modules);
      classLink = link;
    } else if (body?.quickToken) {
      const { topic } = await this.resolveQuickToken(String(body.quickToken));
      modules = (topic.modules || []).filter((m) => m.moduleSelected !== false);
    } else {
      throw new BadRequestException('Link fehlt.');
    }
    if (!modules.some((m) => m.id === moduleId)) throw new NotFoundException('Dokument nicht gefunden.');
    const mod = await this.moduleRepo.findOne({ where: { id: moduleId } });
    if (!mod || mod.type !== 'document' || !mod.content?.spec) throw new NotFoundException('Dokument nicht gefunden.');
    if (isExamDocument(mod)) throw new ForbiddenException(EXAM_NO_DOWNLOAD);
    studentViewMatches(body?.spec, mod.content.spec, withoutSolutionBlocks(mod.content.spec));
    const ink = body?.ink && typeof body.ink === 'object' ? body.ink : null;
    if (ink && JSON.stringify(ink).length > MAX_INK_BYTES) throw new BadRequestException('Die Beschriftung ist zu groß.');
    // Lösungen nie – auch nicht, wenn die Lehrkraft sie im Link freigegeben hat (dann sah sie der Schüler).
    const spec = withoutSolutionBlocks(body!.spec);
    // Eingebettete Quizze: aus dem Lernthema (ohne Gesperrtes) und aus anderen Lernthemen der Lehrkraft.
    const topic = await this.topicRepo.findOne({ where: { id: mod.topicId }, relations: ['modules'] });
    if (!topic) throw new NotFoundException('Dokument nicht gefunden.');
    const here = withoutLocked(topic, (topic.modules || []).filter((m) => m.moduleSelected !== false), true);
    const foreign = await foreignEmbeddedQuizzes({ modules: this.moduleRepo, topics: this.topicRepo }, [mod], topic.ownerId, new Set(here.map((m) => m.id)));
    const quizModules = [...here, ...foreign.flatMap((m: any) => [m, ...(m.subModules || [])])].filter((m) => m.type !== 'document');
    const local = this.nextcloud ? (url: string) => this.nextcloud!.readImageByUrl(url) : undefined;
    // Zurück zum Blatt (der lm-editor verweist dorthin, wo etwas nur online läuft): über den Link, mit dem der Schüler kam.
    const base = baseUrl(req);
    const classQuiz = classLink?.classId ? await this.classbook.quizLinkFor(classLink, base) : null;
    const source = classQuiz ? `${classQuiz}${encodeURIComponent(mod.id)}`
      : body?.linkToken ? `${base}/?l=${encodeURIComponent(String(body.linkToken))}&mod=${encodeURIComponent(mod.id)}`
        : `${base}/?q=${encodeURIComponent(String(body!.quickToken))}&mod=${encodeURIComponent(mod.id)}`;
    const bytes = await buildZlm({
      doc: { id: mod.id, title: mod.title, content: { ...contentOf(mod), spec }, createdAt: mod.createdAt, updatedAt: new Date() },
      modules: quizModules,
      ink: ink ? { data: ink, updatedAt: new Date() } : null,
      student: true,
    }, {
      local,
      source,
      // HTML-Apps als Datei (laufen dann im lm-editor) – nicht, wenn der Admin sie gesperrt hat.
      appHtml: async (id) => {
        const file = await this.appFileRepo.findOne({ where: { id: String(id) }, select: ['id', 'html', 'shopBlockedAt'] });
        return file && !file.shopBlockedAt ? file.html ?? null : null;
      },
    });
    res.setHeader('Content-Type', ZLM_MIME);
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(`${mod.title || 'Dokument'}.zlm`)}`);
    res.send(bytes);
  }

  /**
   * POST /public/document/:moduleId/goodnotes – GoodNotes-Heft des Lernthemas,
   * zu dem das Dokument gehört (alle Dokumente daraus, die der Link zeigt,
   * ohne Lösungen). Zugang wie beim Dokument-PDF. Unverändert = aus dem
   * Zwischenspeicher, kein neues Rendern.
   */
  @Post('document/:moduleId/goodnotes')
  @HttpCode(200)
  async topicGoodnotes(
    @Param('moduleId') moduleId: string,
    @Body() body: { linkToken?: string; quickToken?: string; password?: string; studentTicket?: string },
    @Req() req: any,
    @Res() res: Response,
  ) {
    let modules: LearningModule[] = [];
    let classLink: TopicLink | null = null;
    if (body?.linkToken) {
      const { link, access } = await this.findAccessByToken(String(body.linkToken));
      noExamAccess(access);
      if (link.accessPassword && (body.password || '') !== link.accessPassword && !readTicket(body.studentTicket, link.id)) {
        throw new ForbiddenException('Falsches Passwort.');
      }
      modules = (await this.linksService.resolveModules(link, { exam: modesFor(link, access).includes('exam') })).flatMap((r) => r.modules);
      classLink = link;
    } else if (body?.quickToken) {
      const { topic } = await this.resolveQuickToken(String(body.quickToken));
      modules = (topic.modules || []).filter((m) => m.moduleSelected !== false);
    } else {
      throw new BadRequestException('Link fehlt.');
    }
    if (!modules.some((m) => m.id === moduleId)) throw new NotFoundException('Dokument nicht gefunden.');
    const mod = await this.moduleRepo.findOne({ where: { id: moduleId }, select: ['id', 'topicId', 'type'] });
    if (!mod || mod.type !== 'document') throw new NotFoundException('Dokument nicht gefunden.');
    await this.sendHeft(modules, mod.topicId, req, res, 'attachment', classLink);
  }

  /**
   * GET /public/goodnotes/:linkToken/node/:nodeId – Heft eines Abschnitts (frühere Mappe) über
   * dessen Quick-Link: alle Dokumente darunter, die der Link zeigt. Nur ohne Passwort am Link.
   */
  @Get('goodnotes/:linkToken/node/:nodeId')
  async goodnotesNodeByLink(@Param('linkToken') linkToken: string, @Param('nodeId') nodeId: string, @Req() req: any, @Res() res: Response) {
    const { link, access } = await this.findAccessByToken(String(linkToken));
    noExamAccess(access);
    if (link.accessPassword) throw new ForbiddenException('Dieser Link hat ein Passwort – das Heft gibt es dann am Dokument („📓 Heft für GoodNotes“).');
    if (link.quickNodeId !== nodeId) throw new NotFoundException('Heft nicht gefunden.');
    if (!(await this.features.has(link.ownerId, 'worksheets'))) throw new ForbiddenException('Hierfür gibt es kein Heft.');
    const modules = (await this.linksService.resolveModules(link, { exam: modesFor(link, access).includes('exam') })).flatMap((r) => r.modules);
    const allowed = new Set(modules.filter((m) => m.type === 'document' && !isExamDocument(m)).map((m) => m.id));
    const h = await this.goodnotes.heftForNode(link.ownerId, nodeId, { allowed, base: baseUrl(req) });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(h.name)}`);
    res.send(h.file);
  }

  /**
   * GET /public/goodnotes/:linkToken/:topicId – dasselbe Heft als feste Adresse
   * (mit QR-Code im Dialog „📓 Für GoodNotes“ der Lehrkraft): Auf dem iPad öffnet
   * Safari das PDF, von dort „In GoodNotes öffnen“. Nur ohne Passwort am Link.
   */
  @Get('goodnotes/:linkToken/:topicId')
  async goodnotesByLink(@Param('linkToken') linkToken: string, @Param('topicId') topicId: string, @Req() req: any, @Res() res: Response) {
    const { link, access } = await this.findAccessByToken(String(linkToken));
    noExamAccess(access);
    if (link.accessPassword) throw new ForbiddenException('Dieser Link hat ein Passwort – das Heft gibt es dann am Dokument („📓 Heft für GoodNotes“).');
    const modules = (await this.linksService.resolveModules(link, { exam: modesFor(link, access).includes('exam') })).flatMap((r) => r.modules);
    await this.sendHeft(modules, String(topicId), req, res, 'inline', link);
  }

  /**
   * Heft eines Lernthemas mit den Dokumenten, die der Link zeigt. Über einen
   * Klassenlink führen die Quiz-Adressen ins Klassennotizbuch (Name und PIN),
   * sonst anonym über den Quick-Link.
   */
  private async sendHeft(modules: LearningModule[], topicId: string, req: any, res: Response, disposition: 'attachment' | 'inline', link: TopicLink | null = null) {
    const allowed = new Set(modules.filter((m) => m.topicId === topicId && m.type === 'document' && !isExamDocument(m)).map((m) => m.id));
    if (!allowed.size) throw new NotFoundException('In diesem Lernthema gibt es keine Dokumente.');
    const topic = await this.topicRepo.findOne({ where: { id: topicId }, select: ['id', 'ownerId'] });
    if (!topic || !(await this.features.has(topic.ownerId, 'worksheets'))) throw new ForbiddenException('Für dieses Lernthema gibt es kein Heft.');
    const quizLink = link?.classId ? await this.classbook.quizLinkFor(link, baseUrl(req)) : null;
    const h = await this.goodnotes.heft(topic.ownerId, topicId, { allowed, base: baseUrl(req), quizLink });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `${disposition}; filename*=UTF-8''${encodeURIComponent(h.name)}`);
    res.send(h.file);
  }

  /**
   * POST /public/html-app/open – HTML-App im Durchlauf öffnen. Nur, wenn der
   * Link das Modul enthält. Ein gültiger Ausweis speichert Stand und Ergebnisse;
   * ohne ihn läuft sie anonym, wenn die Lehrkraft es zulässt. Eine strikte Klasse
   * und jeder Klassenlink verlangen den Ausweis.
   */
  @Post('html-app/open')
  @HttpCode(200)
  async openHtmlApp(
    @Body() body: { linkToken?: string; quickToken?: string; password?: string; studentTicket?: string; moduleId?: string },
    @Req() req: any,
  ) {
    const moduleId = String(body?.moduleId || '');
    if (body?.linkToken) {
      const { link, access } = await this.findAccessByToken(String(body.linkToken));
      const ticket = readTicket(body.studentTicket, link.id);
      if (link.accessPassword && (body.password || '') !== link.accessPassword && !ticket) throw new ForbiddenException('Falsches Passwort.');
      if (link.classId && !ticket) throw new ForbiddenException('Die Anmeldung ist abgelaufen. Bitte den Link neu öffnen.');
      const resolved = await this.linksService.resolveModules(link, { exam: modesFor(link, access).includes('exam') });
      return this.htmlApps.open(req.headers, {
        moduleId,
        listed: resolved.flatMap((r) => r.modules),
        student: ticket ? { id: ticket.s, name: ticket.n, expires: ticket.e, linkId: link.id } : null,
      });
    }
    if (body?.quickToken) {
      const { topic } = await this.resolveQuickToken(String(body.quickToken));
      return this.htmlApps.open(req.headers, { moduleId, listed: (topic.modules || []).filter((m) => m.moduleSelected !== false), student: null });
    }
    throw new BadRequestException('Link fehlt.');
  }

  /** POST /public/html-app/report – Meldung der App, von der Hauptseite weitergereicht. */
  @Post('html-app/report')
  @HttpCode(200)
  reportHtmlApp(@Body() body: { session?: string; type?: string; data?: any }) {
    return this.htmlApps.report(body);
  }

  /**
   * GET /public/quick/:token
   * Einstieg über Quick-Link bzw. QR-Code: liefert das Thema mitsamt Modulen,
   * ohne dass der Schüler Lehrer-E-Mail, Subscribe-Key oder Themenpasswort
   * eingeben muss. Der Token selbst ist der Zugangsschlüssel.
   */
  @Get('quick/:token')
  async getQuickTopic(@Param('token') token: string) {
    const { topic, teacher } = await this.resolveQuickToken(token);

    const { accessPassword: _ap, subscribeKey: _sk, quickToken: _qt, sharedWith: _sw, sharedAccess: _sa, ...safeTopic } = topic;
    return {
      // Die Lehrkraft, die den Link verteilt hat – nicht zwingend die, von
      // der die Aufgaben stammen. Dort landen später die Ergebnisse.
      teacherEmail: teacher.email,
      topic: { ...safeTopic, modules: (safeTopic.modules || []).map(forStudents), inkEdit: await this.inkEditFor(topic.ownerId) },
    };
  }

  /**
   * Löst einen Quick-Token in Thema und zuständige Lehrkraft auf.
   *
   * Zwei Quellen, weil der Token früher als Spalte am Thema hing: zuerst die
   * Tabelle der Quick-Links, danach die alte Spalte. Für Links fremder
   * Lehrkräfte wird die Nutzungsfreigabe bei jedem Start neu geprüft – zieht
   * der Eigentümer sie zurück, wirkt das sofort, genau wie beim Themen-Link.
   */
  private async resolveQuickToken(token: string): Promise<{ topic: LearningTopic; teacher: User }> {
    if (!token) throw new NotFoundException('Ungültiger Link.');

    const entry = await this.quickRepo.findOne({ where: { token } });

    const topicQuery = (where: string, params: any) =>
      this.topicRepo
        .createQueryBuilder('topic')
        .where(where, params)
        .leftJoinAndSelect('topic.modules', 'modules')
        .orderBy('modules.orderIndex', 'ASC')
        .getOne();

    const topic = entry
      ? await topicQuery('topic.id = :id', { id: entry.topicId })
      : await topicQuery('topic.quickToken = :token', { token });

    if (!topic) throw new NotFoundException('Dieser Link ist ungültig oder wurde zurückgezogen.');

    const teacherId = entry ? entry.ownerId : topic.ownerId;
    const isOwnerLink = teacherId === topic.ownerId;

    // Der Haken "aktiv" gehört zur Schülersicht des Eigentümers. Bei einem
    // fremden Quick-Link ist die Nutzungsfreigabe die maßgebliche Zustimmung.
    if (isOwnerLink && !topic.selected) {
      throw new ForbiddenException('Dieses Thema ist derzeit nicht freigegeben.');
    }

    const teacher = await this.userRepo.findOne({ where: { id: teacherId } });
    if (!teacher) throw new NotFoundException('Lehrer nicht gefunden.');
    if (teacher.active === false) throw new ForbiddenException('Dieser Link ist derzeit gesperrt.');

    if (!isOwnerLink) {
      const asTeacher = await this.groupsService.asUser(teacher.id);
      const level = this.topicsService.accessLevel(topic, asTeacher);
      if (level === 'none') {
        throw new ForbiddenException('Dieser Link ist derzeit nicht mehr freigegeben.');
      }
      // Mit Nutzungsrecht nur die Module, die es umfasst.
      topic.modules = this.topicsService.visibleModules(topic, topic.modules || [], asTeacher);
    }
    const known = new Set((topic.modules || []).map((m) => m.id));
    // Klassenarbeiten und „Nur Lehrkraft“ gibt es über einen Quick-Link nie.
    topic.modules = withoutLocked(topic, topic.modules || [], isOwnerLink)
      // Abschnitte einer HTML-App sind keine eigenen Aufgaben; der Quick-Link hat keine Auswahl.
      .filter((m) => m.type !== 'htmlAppUnit');
    // Quizze aus anderen Lernthemen, die ein Dokument hier einbettet, kommen mit ihm.
    const docs = topic.modules.filter((m) => m.type === 'document');
    if (docs.length) {
      const extra = await foreignEmbeddedQuizzes({ modules: this.moduleRepo, topics: this.topicRepo }, docs, topic.ownerId, known);
      // Untermodule stehen hier flach in der Liste, wie die eigenen des Lernthemas.
      topic.modules = [...topic.modules, ...extra.flatMap((m) => { const { subModules, ...root } = m as any; return [Object.assign(new LearningModule(), root), ...(subModules || [])]; })];
    }

    return { topic, teacher };
  }

  // ==================== THEMEN-LINK ====================

  /**
   * GET /public/link/:token
   * Vorschau des Themen-Links: Name, erlaubte Modi und ob ein Passwort nötig
   * ist. Inhalte gibt es erst nach POST .../start – der Name des Schülers
   * gehört zu jedem Durchlauf dazu.
   */
  @Get('link/:token')
  async getLink(@Param('token') token: string) {
    // Quick-Link mit einer Klasse, die nicht mehr ausgewählt ist: dann eben
    // mit Klassenauswahl – ausgeteilte Codes führen nicht ins Leere.
    const parts = splitQuickToken(token);
    if (parts && (await this.linksService.isDroppedVariant(token))) {
      throw new NotFoundException('Diesen Link gibt es nicht mehr – die Klasse wurde zum neuen Schuljahr aufgelöst.');
    }
    const asked = parts && !(await this.linksService.linkOfToken(token)) ? parts.token : token;
    const { link, access } = await this.findAccessByToken(asked);
    const resolved = await this.linksService.resolveModules(link, { exam: modesFor(link, access).includes('exam') });

    const klasse = await this.classesService.findById(link.classId);
    const { modes: entryModes, blocked } = await this.linksService.entryModes(link, access, resolved);
    return {
      linkId: link.id,
      // Ohne Klasse: keine Anmeldung, nichts wird gespeichert.
      anonymous: !link.classId,
      classId: link.classId || null,
      // Adresse, mit der es weitergeht – mit Klassenauswahl hängt die Klasse daran.
      token: asked,
      name: link.name,
      className: klasse?.name ?? null,
      // Übungslink: Quiz, Lernen mit Lösungen, Lernbegleitung zur Wahl.
      // Link der Klassenarbeit: nur die Klassenarbeit.
      modes: entryModes,
      // 👁 im Klassennotizbuch: im Moment nicht zu erreichen.
      blocked,
      access,
      // Die Quiz-Arena läuft über den Übungslink mit &m=contest.
      contestEnabled: access === 'practice' && link.modes.includes('contest') && !onlyHtmlApps(resolved),
      requiresPassword: !!link.accessPassword,
      singleAttempt: link.singleAttempt,
      topicCount: resolved.length,
      moduleCount: resolved.reduce((n, r) => n + r.modules.length, 0),
      contents: contentCounts(resolved),
      topicTitles: resolved.map((r) => r.topic.title),
    };
  }

  /**
   * POST /public/link/:token/start
   * Startet einen Durchlauf: prüft Passwort und Modus, liefert die Module.
   */
  @Post('link/:token/start')
  async startLink(
    @Param('token') token: string,
    @Body() body: { studentName?: string; password?: string; mode?: string; testPassword?: string; classTicket?: string; pin?: string },
  ) {
    const { link, access } = await this.findAccessByToken(token);
    const { modes: allowed, blocked } = await this.linksService.entryModes(link, access, await this.linksService.resolveModules(link, { exam: modesFor(link, access).includes('exam') }));
    if (blocked && !allowed.length) throw new ForbiddenException('Das ist gerade nicht freigegeben. Bitte bei der Lehrkraft nachfragen.');
    const anonymous = !link.classId;

    let studentName = (body?.studentName || '').trim().replace(/\s+/g, ' ');
    // Anonym braucht es keinen Namen, in der Probearbeit darf es ein frei gewählter sein.
    if (anonymous && !studentName) studentName = 'Anonym';
    if (!studentName && !body?.classTicket) throw new BadRequestException('Bitte den Namen eingeben.');

    if (link.accessPassword && (body?.password || '') !== link.accessPassword) {
      throw new ForbiddenException('Falsches Passwort.');
    }

    // Ohne Angabe gilt der einzige erlaubte Modus; bei mehreren muss der
    // Schüler sich entschieden haben.
    const mode = (body?.mode || (allowed.length === 1 ? allowed[0] : '')) as string;
    if (mode === 'contest') {
      throw new BadRequestException('Die Quiz-Arena startet über den Wartebereich.');
    }
    if (!allowed.includes(mode as any)) {
      throw new ForbiddenException(
        mode === 'exam'
          ? 'Die Klassenarbeit hat einen eigenen Link – bitte den Link der Lehrkraft verwenden.'
          : 'Dieser Modus ist für den Link nicht freigegeben.',
      );
    }

    // Erst der Inhalt, dann die Anmeldung: Sonst gälte die PIN als gezeigt, obwohl der Schüler hier abgewiesen wird.
    const resolved = await this.linksService.resolveModules(link, { exam: mode === 'exam' });
    if (resolved.length === 0) {
      throw new ForbiddenException('Dieser Link enthält derzeit keine Inhalte.');
    }

    // Klassenlink: Name einem Schüler der Klassenliste zuordnen. Im Ergebnis
    // steht dann sein Name aus der Liste, nicht die Schreibweise der Eingabe.
    const klasse = await this.classesService.findById(link.classId);
    // Klassenarbeit im Klassennotizbuch noch aus (○): nur die Lehrkraft als 🧪 Testschüler –
    // ohne Ausweis oder Testpasswort gar nicht erst einen Namen zuordnen (legte sonst Einträge an).
    const examHidden = mode === 'exam' && !!klasse && !!link.hiddenFromStudents;
    const hiddenMessage = 'Diese Klassenarbeit ist noch nicht freigegeben. Bitte bei der Lehrkraft nachfragen.';
    if (examHidden && !body?.classTicket) {
      const owner = await this.userRepo.findOne({ where: { id: klasse!.ownerId || '' } });
      if (!body?.testPassword || !isTestName(studentName, owner?.testStudentName)) throw new ForbiddenException(hiddenMessage);
    }
    let studentId: string | null = null;
    let login: Awaited<ReturnType<ClassbookService['loginViaLink']>> | null = null;
    let verified = false;
    if (klasse && body?.classTicket) {
      // Aus dem Klassennotizbuch: dort schon mit Name und PIN angemeldet.
      const t = await this.classbook.deviceLogin(klasse, body.classTicket);
      if (!t) throw new ForbiddenException({ statusCode: 403, deviceExpired: true, message: 'Die Anmeldung ist abgelaufen. Bitte neu anmelden.' });
      studentId = t.s;
      studentName = t.n;
      verified = true;
    } else if (klasse) {
      // Name und PIN wie im Klassennotizbuch (auch die Klassenarbeit – sonst schriebe jemand unter
      // fremdem Namen); oder vorher „Mit Microsoft anmelden“ (classTicket oben).
      login = await this.classbook.loginViaLink(klasse, { name: studentName, pin: body?.pin, testPassword: body?.testPassword });
      studentId = login.studentId;
      studentName = login.name;
      verified = true;
    } else if (!studentName) {
      throw new BadRequestException('Bitte den Namen eingeben.');
    }

    if (examHidden && !isTestStudent(studentId)) throw new ForbiddenException(hiddenMessage);
    if (mode === 'exam' && examBlocked(link, studentId)) {
      throw new ForbiddenException('Diese Klassenarbeit ist für dich gerade nicht freigegeben. Bitte bei der Lehrkraft nachfragen.');
    }

    // Wiedereinstieg, den die Lehrkraft freigegeben hat: trotz früherer Abgabe.
    // Der Testschüler (🧪 Ausprobieren) schreibt beliebig oft.
    const released = mode === 'exam' && (await this.exams.mayStartAgain(link, studentId));
    if (mode === 'exam' && link.singleAttempt && !released && !isTestStudent(studentId)) {
      const previous = await this.resultRepo.count({
        where: studentId ? { linkId: link.id, studentId, mode: 'exam' } : { linkId: link.id, studentName, mode: 'exam' },
      });
      if (previous > 0) {
        throw new ForbiddenException(
          `Für "${studentName}" liegt bereits ein Durchlauf vor. Bitte bei der Lehrkraft melden.`,
        );
      }
    }

    const teacher = await this.userRepo.findOne({ where: { id: link.ownerId } });
    if (!teacher) throw new NotFoundException('Lehrer nicht gefunden.');

    // Klassenarbeit über einen Klassenlink: Versuch festhalten (zweiter Start nur nach Freigabe).
    const ticket = studentId ? issueTicket(link.id, studentId, studentName, Date.now(), { verified }) : null;
    const exam = mode === 'exam' && ticket
      ? await this.exams.begin(link, { id: studentId, name: studentName }, readTicket(ticket, link.id)!.e)
      : null;

    return {
      linkId: link.id,
      linkName: link.name,
      className: klasse?.name ?? null,
      anonymous,
      // ✍️ Dokumente gleich im Stift-Editor öffnen (Einstellung am Link).
      startView: await this.linksService.startViewOf(link, mode === 'exam'),
      // Erste Anmeldung: die PIN einmal zeigen, und das Gerät merkt sich den Ausweis.
      ...(login?.pin ? { pin: login.pin } : {}),
      // Das Gerät merkt sich die Anmeldung – nicht bei der Klassenarbeit (geteilte Geräte im Klassenraum).
      ...(login && access !== 'exam' ? { deviceTicket: login.deviceTicket, classId: klasse?.id } : {}),
      mode,
      studentName,
      studentTicket: ticket,
      // Wiedereinstieg: bis hierher beantwortet.
      examResume: exam?.progress || undefined,
      // Klassenarbeit: Multiple Choice je Schüler anders gemischt – fest an ihm, auch beim Wiedereinstieg.
      shuffleKey: mode === 'exam' && studentId ? `${link.id}:${studentId}` : undefined,
      teacherEmail: teacher.email,
      // Lernbegleitung: Kommentare, Joker und Zeitstrafe nach Schule,
      // Lehrkraft und Link.
      companion: mode === 'companion'
        ? await this.companionService.effectiveFor(link.ownerId, link.companionSettings)
        : undefined,
      topics: await Promise.all(resolved.map(async (r) => ({
        id: r.topic.id,
        title: r.topic.title,
        description: r.topic.description,
        // Lösungen nur im Lernmodus oder wenn die Lehrkraft sie für diesen Link freigegeben hat.
        modules: r.modules.map(studentModule((m) => mode === 'learn' || (link.solutionModuleIds || []).includes(String(m.id)))),
        inkEdit: await this.inkEditFor(r.topic.ownerId),
      }))),
    };
  }

  /**
   * Zeigt der Schülerzugang „✍️ Bearbeiten“ über Dokumenten? Nur, wenn die
   * Lehrkraft, der das Lernthema gehört, Stift-Editor und Dokumente hat.
   */
  private async inkEditFor(ownerId: string) {
    return (await this.features.has(ownerId, 'inkEditor')) && (await this.features.has(ownerId, 'worksheets'));
  }

  /**
   * POST /public/recording – Aufnahme eines Schülers (Audio Recorder) in die
   * Nextcloud-Ablage der Lehrkraft. Der Server reicht nur durch.
   *
   * Geprüft wird wie bei den Ergebnissen über den Link: Das Modul muss zum
   * Link gehören, und die Ablage-Adresse stammt aus dem gespeicherten Modul,
   * nie aus der Anfrage. Hochgeladen wird nur, wenn das Modul der Lehrkraft
   * gehört, die den Link verteilt – sonst landeten Aufnahmen fremder Klassen
   * in der Nextcloud des Erstellers.
   */
  @Post('recording')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_RECORDING_BYTES } }))
  async uploadRecording(
    @UploadedFile() file: Express.Multer.File,
    @Body() body: { linkToken?: string; quickToken?: string; moduleId?: string; studentName?: string },
  ) {
    if (!file?.buffer?.length) throw new BadRequestException('Keine Aufnahme empfangen.');
    const studentName = String(body?.studentName || '').trim().slice(0, 60) || 'Anonym';
    const mod = body?.moduleId ? await this.moduleRepo.findOne({ where: { id: body.moduleId } }) : null;
    if (!mod || mod.type !== 'audioRecorder') throw new NotFoundException('Aufgabe nicht gefunden.');

    let ownerId: string;
    let context: string;
    if (body.linkToken) {
      const link = await this.findLinkByToken(body.linkToken);
      const resolved = await this.linksService.resolveModules(link, { exam: (link.modes || []).includes('exam') });
      if (!resolved.some((r) => r.modules.some((m) => m.id === mod.id))) {
        throw new ForbiddenException('Diese Aufgabe gehört nicht zum Link.');
      }
      ownerId = link.ownerId;
      context = link.name;
    } else if (body.quickToken) {
      const { topic, teacher } = await this.resolveQuickToken(body.quickToken);
      if (!(topic.modules || []).some((m) => m.id === mod.id)) throw new ForbiddenException('Diese Aufgabe gehört nicht zum Link.');
      ownerId = teacher.id;
      context = topic.title;
    } else {
      throw new ForbiddenException('Hochladen geht nur über einen Schüler-Link.');
    }

    const topic = await this.topicRepo.findOne({ where: { id: mod.topicId } });
    if (!topic || topic.ownerId !== ownerId) {
      throw new ForbiddenException('Für diese Aufgabe ist keine Ablage der Lehrkraft eingerichtet – bitte Bescheid geben.');
    }
    const content = contentOf(mod);
    if (!content.uploadUrl) throw new BadRequestException('Für diese Aufgabe ist keine Ablage eingerichtet.');

    const ext = /mp4|m4a|aac/.test(file.mimetype) ? 'm4a' : /ogg/.test(file.mimetype) ? 'ogg' : /wav/.test(file.mimetype) ? 'wav' : 'webm';
    const stamp = fileStamp();
    const fileName = `${stamp}_${studentName}_${context}_${mod.title || 'Aufnahme'}.${ext}`;
    await uploadToNextcloud(content.uploadUrl, content.uploadPassword, fileName, file.buffer, file.mimetype);
    return { success: true, fileName };
  }

  /**
   * Link zu einem Schlüssel: Übungslink (`token`) oder Link der
   * Klassenarbeit (`examToken`). Ohne Prüfung auf "aktiv".
   */
  private linkOfToken(token: string): Promise<{ link: TopicLink; access: LinkAccess; quick?: TopicLink } | null> {
    return this.linksService.linkOfToken(token);
  }

  /** Gemeinsame Prüfung: Token bekannt, Link aktiv. */
  private async findLinkByToken(token: string): Promise<TopicLink> {
    return (await this.findAccessByToken(token)).link;
  }

  private async findAccessByToken(token: string): Promise<{ link: TopicLink; access: LinkAccess }> {
    if (!token) throw new NotFoundException('Ungültiger Link.');
    const found = await this.linkOfToken(token);
    if (!found) throw new NotFoundException('Dieser Link ist ungültig oder wurde zurückgezogen.');
    const { link } = found;
    if (!link.active || found.quick?.active === false) throw new ForbiddenException('Dieser Link ist derzeit deaktiviert.');
    // Links eines deaktivierten Kontos ruhen mit ihm.
    const owner = await this.userRepo.findOne({ where: { id: link.ownerId } });
    if (!owner || owner.active === false) throw new ForbiddenException('Dieser Link ist derzeit gesperrt.');
    return found;
  }

  /**
   * POST /public/results
   * Submits a quiz result for a student (no account required).
   */
  @Post('results')
  async submitResult(
    @Body() body: {
      teacherEmail?: string;
      linkToken?: string;
      quickToken?: string;
      mode?: string;
      studentName: string;
      studentTicket?: string;
      topicId: string;
      moduleId: string;
      score: number;
      maxScore: number;
      payload?: any;
      /** Rechnername aus dem Start-Link, falls vorhanden. */
      pcName?: string;
    },
    @Req() req: any,
  ) {
    // Kommt der Durchlauf über einen Link, ist der Token die Quelle der
    // Wahrheit: Lehrkraft und Linkname stammen dann aus dem Link selbst und
    // nicht aus dem, was der Browser mitschickt. Das gilt für den Themen-Link
    // wie für den Quick-Link – in beiden Fällen zählt, wer den Link verteilt
    // hat, nicht wem die Aufgaben gehören.
    let link: TopicLink | null = null;
    let linkMode: string | undefined;
    if (body.linkToken) {
      const found = await this.linkOfToken(body.linkToken);
      if (!found) throw new NotFoundException('Dieser Link ist ungültig oder wurde zurückgezogen.');
      link = found.link;
      // Der Modus muss zum Zugang passen – über den Link der Klassenarbeit
      // entsteht immer ein Klassenarbeits-Ergebnis.
      const allowed: string[] = modesFor(link, found.access);
      linkMode = allowed.includes(body.mode || '') ? body.mode : allowed[0];
    }

    let teacher: User | null = null;
    // Beim Quick-Link steht der Thementitel als Linkname im Ergebnis, damit
    // die Durchlaeufe unter ihrem Thema erscheinen statt unter "Ohne Link".
    let quickTopicTitle: string | null = null;
    if (link) {
      teacher = await this.userRepo.findOne({ where: { id: link.ownerId } });
    } else if (body.quickToken) {
      const quick = await this.resolveQuickToken(body.quickToken);
      teacher = quick.teacher;
      quickTopicTitle = quick.topic.title;
    } else if (body.teacherEmail) {
      // Ohne Adresse keine Suche: TypeORM übergeht `email: undefined` in der
      // Bedingung und lieferte sonst einfach die erste Lehrkraft.
      teacher = await this.userRepo.findOne({
        where: [{ email: body.teacherEmail, role: 'teacher' }, { email: body.teacherEmail, role: 'admin' }],
      });
    }
    if (!teacher) throw new NotFoundException('Lehrer nicht gefunden.');

    // Anonym (Link ohne Klasse, Quick-Link): Nichts wird gespeichert, nur die Nutzung ohne Namen gezählt.
    if ((link && !link.classId) || (!link && body.quickToken)) {
      await this.usageService.recordRunSafely({ teacherId: teacher.id, classId: null, details: body.payload?.details });
      return { success: true, stored: false };
    }

    const forwarded = req.headers['x-forwarded-for'];
    const ipAddress = (typeof forwarded === 'string' ? forwarded.split(',')[0] : req.ip || '').trim();

    // Über einen Klassenlink: Klasse und ihr Schuljahr, sonst das aktuelle.
    // Wer es ist, sagt der Schülerausweis vom Start. Ohne gültigen Ausweis
    // nimmt eine strikte Klasse nichts an; eine offene den Namen wie bisher.
    const klasse = await this.classesService.findById(link?.classId);
    const ticket = klasse && link ? readTicket(body.studentTicket, link.id) : null;
    if (klasse?.strict && !ticket) {
      throw new ForbiddenException('Die Anmeldung ist abgelaufen. Bitte den Link neu öffnen und den Namen eingeben.');
    }

    // Klassenarbeit: nur die laufende Anmeldung gibt ab; nach einem Wiedereinstieg
    // ersetzt die neue Abgabe die frühere (sie enthält deren Antworten).
    if (link && linkMode === 'exam' && ticket) {
      const { replaces } = await this.exams.submit(link, ticket.s, ticket.e);
      if (replaces) await this.resultRepo.delete({ linkId: link.id, studentId: ticket.s, mode: 'exam' });
    }

    // ESP32-Labor: Prüfungen auf dem Server wiederholen – Punkte aus dem Browser zählen nicht (Klassenarbeit, Übung).
    const espChecked = await this.checkEspAnswers(body.score, body.maxScore, body.payload || null);
    // Logik-Labor (Zeitdiagramm): Punkte gegen die Schaltung im gespeicherten Dokument.
    const checked = await this.checkLogikAnswers(espChecked.score, espChecked.maxScore, espChecked.payload);

    const result = this.resultRepo.create({
      id: crypto.randomUUID(),
      studentName: ticket ? ticket.n : body.studentName,
      studentId: ticket ? ticket.s : null,
      teacherId: teacher.id,
      topicId: body.topicId,
      moduleId: body.moduleId,
      score: checked.score,
      maxScore: checked.maxScore,
      payload: checked.payload,
      ipAddress: ipAddress || null,
      pcName: cleanPcName(body.pcName),
      linkId: link?.id,
      linkName: link ? link.name : quickTopicTitle ?? undefined,
      linkKind: quickTopicTitle !== null ? 'quick' : undefined,
      // Der Quick-Link startet immer im Quiz-Modus.
      mode: link ? linkMode : quickTopicTitle !== null ? 'quiz' : undefined,
      schoolYear: klasse?.schoolYear || (await this.classesService.currentSchoolYear()),
      classId: klasse?.id ?? null,
      className: klasse?.name ?? null,
    });
    const saved = await this.resultRepo.save(result);
    // Z. B. LTI: bestes Ergebnis an Moodle (src/lti) – läuft im Hintergrund.
    resultSaved({ id: saved.id, linkId: saved.linkId, studentId: saved.studentId, classId: saved.classId });
    // Bearbeitungszeiten für die Quiz-Arena – nur aus Durchläufen über einen
    // Link, nicht aus der Lehrervorschau. Ein Fehler hier kostet kein Ergebnis.
    if (link || quickTopicTitle !== null) {
      await this.timingsService.record(body.payload?.details, result.mode).catch(() => undefined);
    }
    // Wirkung für die Creator: gezählt am Original, ohne Namen – Testläufe der Lehrkraft nicht.
    if (!isTestStudent(result.studentId)) {
      await this.usageService.recordRunSafely({ teacherId: teacher.id, classId: result.classId, details: body.payload?.details });
    }
    return { success: true, id: saved.id };
  }
}
