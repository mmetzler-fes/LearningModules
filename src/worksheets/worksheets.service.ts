import { BadRequestException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Not, Repository } from 'typeorm';
import { TopicLink } from '../core/entities/topic-link.entity';
import { baseUrl, renderQr } from '../core/share/link-url';
import { LearningModule } from '../core/entities/learning-module.entity';
import { LearningTopic } from '../core/entities/learning-topic.entity';
import { NextcloudService } from '../nextcloud/nextcloud.service';
import { docSpec, includeLib, labCore } from './docspec';
import { DocNumberingService } from './doc-numbering.service';
import { formatHeader, settingsAt } from './numbering';
import { NotebookNode } from '../core/entities/notebook-node.entity';
import { TemplatesService, templateKindOf } from './templates.service';
import { widthInCm } from './course-format';
import { QuizPrintMode, quizPrintBlocks } from './quiz-print';
import { imageSize } from '../core/interchange/moodle/image-size';

export { widthInCm };
import { RenderJob, WorksheetOutput, WorksheetRendererClient } from './renderer.client';
import { PdfAiClient } from './pdf-ai.client';
import { DEFAULT_PAGE, templatePage } from './template-page';
import { createHash } from 'crypto';

/** Fassung der Messung – steigt, wenn measure_template.py anders misst (dann wird neu gemessen). */
// 4: mit `rotated` (Maße eines Bereichs im anderen Format, Baustein orientation).
export const MEASURE_VERSION = 4;
/** Kopfzeile eines Dokuments: Kontext (Pfad, Kurs), Titel und Meta-Felder (z. B. PUNKTE). */
export interface DocHead { ctx?: DocContext | null; title: string; meta?: Record<string, string> | null }
const checksum = (data: string) => createHash('sha1').update(data).digest('hex').slice(0, 16);

/** Größe des QR-Codes eines Quiz im Druck. */
export const QUIZ_QR_WIDTH = '2cm';

/** Lage im PDF (`_pos` des Renderers) aus allen Bausteinen entfernen. */
/**
 * Beschriftung aus dem Stift-Editor: nur ein SVG aus Pfaden, Gruppen, Rechtecken,
 * Linien und Text (ink-view.js). Keine Verweise, Bilder, Skripte – LibreOffice
 * soll beim Drucken nichts nachladen.
 */
export function safeInkSvg(svg: unknown): boolean {
  if (typeof svg !== 'string' || svg.length > 16_000_000 || !/^\s*<svg[\s>]/.test(svg)) return false;
  // Einzige Ausnahme von „nichts nachladen“: eingebettete Bilder (freie Bilder aus dem Stift-Editor).
  const rest = svg.replace(/\s(?:xlink:)?href="data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/=]+"/g, '').replace(/\sxmlns:xlink="[^"]*"/g, '');
  if (/href|url\s*\(|<!|<\?|\bon[a-z]+\s*=|javascript:/i.test(rest)) return false;
  const tags = rest.match(/<\/?([a-zA-Z][\w:-]*)/g) || [];
  return tags.every((t) => /^<\/?(svg|g|path|rect|line|polyline|polygon|circle|ellipse|text|tspan|image)$/i.test(t));
}

export function stripPositions(v: any, keys: string[] = ['_pos']): void {
  if (Array.isArray(v)) v.forEach((x) => stripPositions(x, keys));
  else if (v && typeof v === 'object') {
    for (const k of keys) delete v[k];
    Object.values(v).forEach((x) => stripPositions(x, keys));
  }
}

/** Wie ein PDF übernommen wird: Struktur erkennen, Seiten als Bilder, KI-Erkennung (docling). */
export type PdfImportMode = 'text' | 'pages' | 'ai';

const PRINTABLE_IMAGES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/svg+xml': 'svg' };

type Refs = Record<string, { pfad: string; titel: string }>;

/** Was ein Dokument aus seinem Platz im Notebook bekommt. */
export interface DocContext {
  pfad: string;
  slug: string;
  course: { kurs: string; titelmuster: string; autor: string; meta: Record<string, string> };
  /** Ordner, in dem das Dokument liegt – für {abschnitt} im Titelmuster */
  folder: string;
  refs: Refs | null;
  /** Vorlage für den Druck; fehlt sie, gilt die Grundvorlage des Renderers. */
  template?: { id: string; updatedAt: Date; data: string; measure?: Record<string, any> | null } | null;
  /**
   * Lernthema des Dokuments und seine Lehrkraft – für Quiz-Blöcke: QR-Code
   * über ihren Quick-Link. Fehlt es, steht im Druck nur ein Hinweis.
   */
  topicId?: string;
  ownerId?: string;
  /** Öffentliche Adresse der App für die Quiz-Links (sonst APP_URL). */
  base?: string;
  /**
   * Quiz-Adressen ins Klassennotizbuch statt über den anonymen Quick-Link:
   * Anfang der Adresse bis `mod=` (`<base>/?k=<token>&cl=<link>&mod=`), die
   * Kennung des Quiz kommt dahinter. Siehe classQuizLink().
   */
  quizLink?: string;
}

/**
 * Anfang einer Quiz-Adresse ins Klassennotizbuch – nur Adressen dieses Servers
 * im Muster `<base>/?k=<token>&cl=<link>&mod=`, sonst null.
 */
export function classQuizLink(value: unknown, base: string): string | null {
  const v = typeof value === 'string' ? value : '';
  if (!v.startsWith(`${base}/?k=`)) return null;
  return /^\?k=[\w.-]+&cl=[\w-]+&mod=$/.test(v.slice(base.length + 1)) ? v : null;
}

/** Probeblatt für Vorlagen: zeigt Überschriften, Text, Karo, Lösung, Tabelle, Formel, Code. */
export const SAMPLE_SPEC = {
  content: [
    { type: 'section', text: 'Worum es geht' },
    { type: 'text', text: 'Ein Probeblatt mit **fettem** und *kursivem* Text, Index U_{R} und einer Liste:' },
    { type: 'list', items: ['Erster Punkt', 'Zweiter Punkt'] },
    { type: 'task', title: 'Rechnen', text: 'Berechne den Strom für U = 12 V und R = 240 Ω.', blocks: [
      { type: 'formula', latex: 'I = \\frac{U}{R}' },
      { type: 'karo', lines: 4 },
      { type: 'solution', blocks: [{ type: 'text', text: 'I = 12 V / 240 Ω = 50 mA' }] },
    ] },
    { type: 'table', header: ['Größe', 'Einheit'], rows: [['Spannung', 'V'], ['Strom', 'A']] },
    { type: 'code', caption: 'beispiel.ino', code: 'void loop() {\n  digitalWrite(LED, HIGH);\n}' },
  ],
};

/**
 * Modultyp „Dokument“ drucken: Spec prüfen (dieselbe Prüfung wie im Editor,
 * src/renderer/lm-editor/src/doc/docspec.js), Nummer, Kopfzeile und Verweise aus dem
 * Notebook dazunehmen, Bilder mitgeben, rendern.
 */
@Injectable()
export class WorksheetsService {
  constructor(
    private readonly renderer: WorksheetRendererClient,
    @Optional() private readonly numbering?: DocNumberingService,
    @Optional() @InjectRepository(LearningModule) private readonly moduleRepo?: Repository<LearningModule>,
    @Optional() @InjectRepository(LearningTopic) private readonly topicRepo?: Repository<LearningTopic>,
    @Optional() private readonly nextcloud?: NextcloudService,
    @Optional() @InjectRepository(NotebookNode) private readonly nodeRepo?: Repository<NotebookNode>,
    @Optional() private readonly templates?: TemplatesService,
    @Optional() @InjectRepository(TopicLink) private readonly linkRepo?: Repository<TopicLink>,
    @Optional() private readonly pdfAi?: PdfAiClient,
  ) {}

  /**
   * PDF → Dokument. `text` und `pages` macht der Renderer, `ai` der Dienst
   * pdf-ai. Das Ergebnis wird wie jedes Dokument geprüft; Fehler darin
   * stehen als Hinweis da (der Editor markiert sie).
   */
  /** `figures`: Lage der Bildbereiche (`_fig`) behalten – für „Schaubilder als Zeichnung“ (PdfImportJobs). */
  async importPdf(pdf: Buffer, mode: PdfImportMode, ocr = false, positions = false, figures = false) {
    if (!pdf?.length || pdf.subarray(0, 4).toString('latin1') !== '%PDF') throw new BadRequestException('Das ist kein PDF.');
    const result = mode === 'ai'
      ? await (this.pdfAi ?? (() => { throw new BadRequestException('Keine KI-Erkennung eingerichtet.'); })()).convert(pdf, ocr)
      : await this.renderer.importPdf(pdf, mode === 'pages' ? 'pages' : 'text');
    // `_pos` (Seite, Höhe im PDF) braucht nur der .xopp-Import – sonst landete es im Dokument.
    if (!positions) stripPositions(result.spec);
    if (!figures) stripPositions(result.spec, ['_fig']);
    const errors = docSpec().validateDocSpec(result.spec);
    return { ...result, mode, warnings: [...result.warnings, ...errors.map((e) => `Im Ergebnis: ${e}`)] };
  }

  /** Token des Quick-Links dieser Lehrkraft auf das Lernthema – oder `null`. */
  async quickTokenFor(ownerId: string, topicId: string | null, nodeId?: string): Promise<string | null> {
    if (!this.linkRepo) return null;
    const rule = await this.linkRepo.findOne({ where: { ownerId, ...(nodeId ? { quickNodeId: nodeId } : { quickTopicId: topicId! }), classId: IsNull(), token: Not(IsNull()) } });
    return rule?.token ?? null;
  }

  private async templateFor(userId: string, nodeId: string | null, docKind: string | undefined, preferred?: string | null) {
    const t = this.templates ? await this.templates.resolve(userId, nodeId, templateKindOf(docKind), undefined, preferred) : null;
    return t ? { id: t.id, updatedAt: t.updatedAt, data: t.data, measure: t.measure } : null;
  }

  // ---- Maße der Vorlage (Seitenrechnung der App) ----
  private measuring = new Map<string, Promise<Record<string, any> | null>>();
  private defaultMeasure: Record<string, any> | null = null;

  /**
   * Gespeicherte Messung, wenn sie zu Datei, Messfassung und – sofern bekannt – zur Version des
   * Renderers passt (ein neuer Renderer kann anders setzen). Sonst null = veraltet, neu messen.
   */
  static validMeasure(t: { data: string; measure?: Record<string, any> | null } | null, renderer?: string | null): Record<string, any> | null {
    const m = t?.measure;
    if (!m || m.v !== MEASURE_VERSION || m.of !== checksum(t!.data)) return null;
    if (renderer && m.renderer && m.renderer !== renderer) return null;
    return m;
  }

  /** Version des Renderers (für validMeasure), höchstens alle 10 min neu erfragt. */
  private rendererVersion: { value: string | null; at: number } = { value: null, at: 0 };
  private currentRenderer(): string | null {
    this.rendererVersion ??= { value: null, at: 0 };
    if (Date.now() - this.rendererVersion.at > 600_000 && this.renderer?.health) {
      this.rendererVersion.at = Date.now();
      this.renderer.health().then((h) => { if (h?.version) this.rendererVersion.value = h.version; }).catch(() => undefined);
    }
    return this.rendererVersion.value;
  }

  /**
   * Vorlage messen (Probeblatt drucken, im PDF ablesen) und speichern; null = Grundvorlage.
   * Läuft je Vorlage nur einmal gleichzeitig; Fehler (Renderer fehlt) ergeben null.
   */
  measureTemplate(t: { id: string; data: string } | null, head?: DocHead): Promise<Record<string, any> | null> {
    const of = t ? checksum(t.data) : 'default';
    const headKey = head ? WorksheetsService.headKey(of, head) : '';
    const key = `${t?.id || 'default'}:${of}:${headKey}`;
    this.measuring ??= new Map();
    if (!this.measuring.has(key)) {
      const run = (async () => {
        // Ohne Dokument: Probeblatt mit Titel „Probe“; mit Dokument: seine Kopfzeile (Titel, Punkte …).
        const template = t ? { id: t.id, updatedAt: new Date(), data: t.data } : null;
        const ctx: DocContext = head?.ctx ? { ...head.ctx, template }
          : { pfad: '1', slug: '', course: { kurs: 'Probe', titelmuster: '{titel}', autor: '', meta: {} }, folder: '', refs: {}, template };
        const { job } = await this.prepare({ content: [], ...(head?.meta ? { meta: head.meta } : {}) }, head ? head.title : 'Probe', ['pdf'], ctx);
        const result = await this.renderer.render({ ...job, measure: true });
        if (!result.measure) return null;
        const m = { v: MEASURE_VERSION, of, ...(headKey ? { head: headKey } : {}), ...result.measure };
        if (head) WorksheetsService.rememberHead(headKey, m);
        else if (t) await this.templates?.saveMeasure(t.id, m);
        else this.defaultMeasure = m;
        return m;
      })().catch(() => null).finally(() => this.measuring.delete(key));
      this.measuring.set(key, run);
    }
    return this.measuring.get(key)!;
  }

  /**
   * Kopf-Schlüssel: Vorlage (Prüfsumme) + was in die Platzhalter der Kopfzeile kommt. Gleicher Schlüssel =
   * gleiche Kopfzeile = gleiche Messung; ändert sich Titel oder Punkte, entsteht ein neuer.
   */
  static headKey(of: string, head: DocHead): string {
    const c = head.ctx;
    return checksum(JSON.stringify([of, head.title, head.meta || {}, c?.pfad || '', c?.course || null]));
  }

  /** Messungen je Kopf-Schlüssel (im Speicher; nach einem Neustart wird im Hintergrund neu gemessen). */
  private static heads = new Map<string, Record<string, any>>();
  private static rememberHead(key: string, m: Record<string, any>) {
    WorksheetsService.heads.delete(key);
    WorksheetsService.heads.set(key, m);
    if (WorksheetsService.heads.size > 2000) WorksheetsService.heads.delete(WorksheetsService.heads.keys().next().value!);
  }

  /**
   * Seite einer Vorlage für die Editoren: Maße aus der Datei plus gemessene (`measured`).
   * Fehlt die Messung, startet sie im Hintergrund – der nächste Aufruf hat sie.
   */
  pageModel(t: { id: string; data: string; measure?: Record<string, any> | null } | null, head?: DocHead) {
    const page = (t ? templatePage(t.data) : null) || DEFAULT_PAGE;
    const version = this.currentRenderer();
    const measured = t ? WorksheetsService.validMeasure(t, version)
      : (this.defaultMeasure && (!version || !this.defaultMeasure.renderer || this.defaultMeasure.renderer === version) ? this.defaultMeasure : null);
    if (!measured && this.renderer?.configured?.()) void this.measureTemplate(t);
    // Kopfzeile dieses Dokuments: eigene Messung, sobald da (bis dahin die der Vorlage).
    if (head && measured) {
      const key = WorksheetsService.headKey(t ? checksum(t.data) : 'default', head);
      const own = WorksheetsService.heads.get(key);
      if (own && (!version || !own.renderer || own.renderer === version)) return { ...page, measured: own, headKey: key };
      if (this.renderer?.configured?.()) void this.measureTemplate(t, head);
      return { ...page, measured, headKey: key, headPending: true };
    }
    return { ...page, measured: measured || null };
  }

  /**
   * Schreibfeld größer als eine Seite (gemessene Satzhöhe der Vorlage): `split: true` – der Renderer lässt es dann
   * zwischen seinen Zeilen umbrechen, statt es allein auf eine Seite zu schieben (und unten abzuschneiden).
   * Nur Bausteine der obersten Ebene; die Seitenrechnung der App teilt dieselben Felder (page-layout.js).
   */
  splitTallFields(spec: Record<string, any>, template: { id: string; data: string; measure?: Record<string, any> | null } | null) {
    if (!Array.isArray(spec?.content)) return spec;
    // Nur lesen (pageModel stieße sonst eine Messung an – auch beim Messen selbst).
    const version = this.currentRenderer();
    const measured: any = template ? WorksheetsService.validMeasure(template as any, version)
      : (this.defaultMeasure && (!version || !this.defaultMeasure.renderer || this.defaultMeasure.renderer === version) ? this.defaultMeasure : null);
    const body = measured ? measured.bodyBottomCm - measured.bodyTopCm : 0;
    if (!(body > 1)) return spec;
    // Bereich im anderen Format (orientation): Satzhöhe der gedrehten Seite.
    const turned = measured.rotated ? measured.rotated.bodyBottomCm - measured.rotated.bodyTopCm : 0;
    let changed = false;
    const split = (b: any, body: number) => {
      if (b?.type !== 'karo' || ['leer', 'frei'].includes(b.pattern)) return b;
      // Höhe wie im Druck (docspec.js karoHeightCm) plus 0,2 cm Abstand oben und unten
      const lines = Math.max(1, Number(b.lines) || 0);
      const half = lines / 2;
      const even = Math.floor(half) % 2 === 0 ? Math.floor(half) : Math.ceil(half);
      const rows = b.pattern === 'linien' ? Math.max(1, half - Math.floor(half) === 0.5 ? even : Math.round(half)) : 0;
      const h = (b.pattern === 'linien' ? rows : lines * 0.5) + 0.4;
      if (h <= body) return b;
      changed = true;
      return { ...b, split: true };
    };
    const content = spec.content.map((b: any) => (b?.type === 'orientation' && Array.isArray(b.blocks)
      ? { ...b, blocks: b.blocks.map((x: any) => split(x, b.orientation === measured.rotated?.orientation && turned > 1 ? turned : body)) }
      : split(b, body)));
    return changed ? { ...spec, content } : spec;
  }

  /** Probeblatt mit einer Vorlage als PDF. */
  async sample(userId: string, templateId: string) {
    const t = await this.templates!.readable(userId, templateId);
    const ctx: DocContext = { pfad: '1', slug: '', course: { kurs: 'Probe', titelmuster: '{kurs} {pfad} – {titel}', autor: '', meta: {} }, folder: '', refs: {}, template: { id: t.id, updatedAt: t.updatedAt, data: t.data } };
    const { files } = await this.renderFiles(SAMPLE_SPEC, `Probeblatt ${t.name}`, ['pdf'], ctx);
    if (!files.pdf) throw new BadRequestException('Der Renderer hat kein PDF geliefert.');
    return files.pdf;
  }

  /**
   * Für den KI-Prompt: was an einem Zielordner gilt (Kurs, KI-Vorgaben) und
   * welche Blätter es im selben Book schon gibt (für Verweise {{blatt:…}}).
   */
  async promptContext(user: any, nodeId: string | null) {
    const nodes = await this.nodeRepo!.find({ where: { ownerId: user.userId } });
    if (nodeId && !nodes.some((n) => n.id === nodeId)) throw new NotFoundException('Ordner nicht gefunden.');
    const settings = settingsAt(nodes, nodeId);
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const bookOf = (id: string | null) => {
      let n = id ? byId.get(id) : undefined;
      const seen = new Set<string>();
      while (n?.parentId && byId.has(n.parentId) && !seen.has(n.id)) { seen.add(n.id); n = byId.get(n.parentId); }
      return n?.id ?? null;
    };
    const book = bookOf(nodeId);
    const numbering = await this.numbering!.numberingFor(user.userId);
    const sheets = [...numbering.docs.entries()]
      .filter(([, d]) => (d.nodeId ? bookOf(d.nodeId) : null) === book)
      .map(([id, d]) => ({ id, slug: d.slug, pfad: d.pfad, titel: d.title }));
    return { kurs: settings.kurs || '', aiGuidelines: settings.aiGuidelines || '', sheets };
  }

  /**
   * Für den KI-Prompt: Inhalt eigener Dokumente als Vorbild (Stil, Niveau,
   * Aufbau). Eingebettete Bilder (data:) fallen weg – sie blähen den Prompt
   * nur auf; Bilder aus der Nextcloud (nc:…) bleiben als Name stehen.
   */
  async promptExamples(user: any, ids: string[]) {
    const wanted = [...new Set(ids.map(String))].slice(0, 80);
    if (!wanted.length) return { examples: [] };
    const mods = await this.moduleRepo!.find({ where: { id: In(wanted), type: 'document' } });
    const topics = await this.topicRepo!.find({ where: { id: In([...new Set(mods.map((m) => m.topicId))]) }, select: ['id', 'ownerId'] });
    const own = new Set(topics.filter((t) => t.ownerId === user.userId).map((t) => t.id));
    const strip = (v: any): any => {
      if (typeof v === 'string') return v.startsWith('data:') ? '[eingebettetes Bild]' : v;
      if (Array.isArray(v)) return v.map(strip);
      if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).filter(([k]) => k !== 'id').map(([k, x]) => [k, strip(x)]));
      return v;
    };
    const examples = wanted
      .map((id) => mods.find((m) => m.id === id))
      .filter((m): m is LearningModule => !!m && own.has(m.topicId))
      .map((m) => {
        const content = typeof m.content === 'string' ? JSON.parse(m.content || '{}') : m.content || {};
        return { id: m.id, title: m.title || '', kind: content.kind || 'arbeitsblatt', spec: strip(content.spec || { content: [] }) };
      });
    return { examples };
  }

  async status() {
    return {
      configured: this.renderer.configured(),
      renderer: await this.renderer.health(),
      // PDF-Import: Struktur/Seiten über den Renderer, KI-Erkennung über pdf-ai
      pdfAi: this.pdfAi?.configured() ? (await this.pdfAi.health()) ?? { ok: false } : null,
    };
  }

  /**
   * Nummer, Kursangaben und Verweisziele eines eigenen Dokuments. Für den
   * Editor (Kopfzeile, aufgelöste Verweise) und den Druck.
   */
  /** `templateId`: Vorlage aus dem Editor (noch ungespeichert) – sonst die am Dokument gespeicherte. */
  async context(user: any, moduleId: string, kind?: string, templateId?: string | null): Promise<DocContext> {
    const mod = await this.moduleRepo!.findOne({ where: { id: moduleId }, select: ['id', 'topicId', 'type', 'title', 'content'] });
    if (!mod) throw new NotFoundException('Modul nicht gefunden.');
    const topic = await this.topicRepo!.findOne({ where: { id: mod.topicId }, select: ['id', 'ownerId'] });
    if (!topic || topic.ownerId !== user.userId) throw new ForbiddenException('Nur eigene Dokumente.');
    const preferred = templateId !== undefined ? templateId : (mod.content as any)?.templateId || null;
    const n = await this.numbering!.numberingFor(user.userId);
    const info = n.docs.get(moduleId);
    if (!info) {
      // Noch nicht gespeichert oder nicht vom Typ „Dokument“: ohne Nummer.
      return { pfad: '', slug: '', course: { kurs: '', titelmuster: '{titel}', autor: '', meta: {} }, folder: '', refs: null,
        template: await this.templateFor(user.userId, null, kind, preferred), topicId: topic.id, ownerId: topic.ownerId };
    }
    return { pfad: info.pfad, slug: info.slug, course: info.course, folder: info.folder, refs: n.refs.get(info.scope) || {},
      template: await this.templateFor(user.userId, info.nodeId, kind || info.kind, preferred), topicId: topic.id, ownerId: topic.ownerId };
  }

  /** Kontext samt fertiger Kopfzeile (mit dem Titel aus dem Editor) – für den Editor. */
  async editorContext(user: any, moduleId: string, title: string, templateId?: string | null, meta?: Record<string, string> | null) {
    const { template, ...ctx } = await this.context(user, moduleId, undefined, templateId);
    // Seite der Vorlage (Größe, Ränder, Kopfzeile) samt Messung – mit `meta` (z. B. PUNKTE) für die Kopfzeile dieses Dokuments.
    const page = this.pageModel(template as any, meta ? { ctx: ctx as DocContext, title, meta } : undefined);
    return { ...ctx, template: template ? { id: template.id } : null, page, header: WorksheetsService.header(ctx.refs ? ctx : null, title) };
  }

  /** Für ein noch nicht gespeichertes Dokument: Seite der gewählten Vorlage (eigene oder der Schule). */
  async templatePageContext(user: any, templateId: string) {
    const template = await this.templates!.readable(user.userId, templateId);
    return { page: this.pageModel(template) };
  }

  static header(ctx: DocContext | null, title: string): string {
    if (!ctx) return title || 'Dokument';
    return formatHeader(ctx.course.titelmuster, {
      kurs: ctx.course.kurs, pfad: ctx.pfad, nummer: ctx.pfad.split('.').pop() || '', titel: title, autor: ctx.course.autor, abschnitt: ctx.folder,
    }) || title || 'Dokument';
  }

  /**
   * Skript (Kompendium) aus allen Arbeitsblättern unter einem Ordner, in der
   * Reihenfolge des Baums – Verweise, Bilder und Kursangaben wie beim Blatt.
   */
  async renderScript(user: any, nodeId: string, output: WorksheetOutput, quizzes: QuizPrintMode = 'print') {
    const nodes = await this.nodeRepo!.find({ where: { ownerId: user.userId } });
    const node = nodes.find((n) => n.id === nodeId);
    if (!node) throw new NotFoundException('Ordner nicht gefunden.');
    const n = await this.numbering!.numberingFor(user.userId);
    const below = new Set<string>([nodeId]);
    for (let grew = true; grew;) {
      grew = false;
      for (const x of nodes) if (x.parentId && below.has(x.parentId) && !below.has(x.id)) { below.add(x.id); grew = true; }
    }
    // Reihenfolge des Baums: Unterordner vor Lernthemen, darin die Modulreihenfolge.
    const order: string[] = [];
    const byOrder = (a: any, b: any) => a.orderIndex - b.orderIndex;
    const infos = [...n.docs.values()].filter((d) => d.nodeId && below.has(d.nodeId) && d.kind === 'arbeitsblatt');
    const visit = (id: string) => {
      for (const k of nodes.filter((x) => x.parentId === id).sort(byOrder)) visit(k.id);
      for (const d of infos.filter((d) => d.nodeId === id)) order.push(d.moduleId);
    };
    visit(nodeId);
    // Die Nummerierung legt die Dokumente schon in Baumreihenfolge an (Lernthemen, dann Module).
    const sorted = order;
    if (!sorted.length) throw new BadRequestException('Unter diesem Ordner liegen keine Arbeitsblätter.');
    const mods = await this.moduleRepo!.find({ where: { id: In(sorted) } });
    const settings = settingsAt(nodes, nodeId);
    const skript = node.docSettings?.skript || {};
    const tpl = this.templates ? await this.templates.resolve(user.userId, nodeId, 'skript', nodes) : null;
    const { file, warnings } = await this.renderSheets(user, sorted.map((id) => mods.find((m) => m.id === id) || ({ id } as LearningModule)), output, {
      quizzes, numbering: n, template: tpl?.data ?? null,
      course: { kurs: settings.kurs || '', autor: settings.autor || '', ...(settings.meta ? { meta: settings.meta } : {}) },
      skript: { titel: skript.titel || node.title, kopfzeile: skript.kopfzeile || [settings.kurs, node.title].filter(Boolean).join(' – ') },
    });
    return { file, title: skript.titel || node.title, warnings };
  }

  /**
   * Mehrere Dokumente → ein Skript (Titelseite, verlinktes Inhaltsverzeichnis,
   * PDF-Lesezeichen). `karoPage`: nach jedem Blatt eine Seite Karo (GoodNotes-Heft).
   * Dokumente ohne Eintrag in der Nummerierung bekommen einen schlichten Kontext.
   */
  async renderSheets(user: any, list: LearningModule[], output: WorksheetOutput, opts: {
    quizzes?: QuizPrintMode; numbering?: Awaited<ReturnType<DocNumberingService['numberingFor']>>; template?: string | null;
    /** Modul → 🔗 Link, über den es im Skript steht (Nummer und Kopfzeile von dessen Stelle). */
    linkOf?: Map<string, string>;
    course: Record<string, any>; skript: { titel: string; kopfzeile?: string }; karoPage?: boolean; base?: string; quizLink?: string | null;
  }) {
    const n = opts.numbering || await this.numbering!.numberingFor(user.userId);
    const sheets: Array<{ titel: string; spec: Record<string, any> }> = [];
    const files: Record<string, string> = {};
    const warnings: string[] = [];
    for (const [i, mod] of list.entries()) {
      const id = mod.id;
      const info = (opts.linkOf?.has(id) ? n.linkDocs?.get(`${opts.linkOf.get(id)}:${id}`) : undefined) || n.docs.get(id);
      if (!mod?.content?.spec || docSpec().validateDocSpec(mod.content.spec).length) { warnings.push(`„${mod?.title || id}“ enthält Fehler und fehlt im Skript.`); continue; }
      const ctx: DocContext = info
        ? { pfad: info.pfad, slug: info.slug, course: info.course, folder: info.folder, refs: n.refs.get(info.scope) || {}, topicId: mod.topicId, ownerId: user.userId }
        : { pfad: '', slug: '', course: { kurs: '', titelmuster: '{titel}', autor: '', meta: {} }, folder: '', refs: null, topicId: mod.topicId, ownerId: user.userId };
      if (opts.base) ctx.base = opts.base;
      if (opts.quizLink) ctx.quizLink = opts.quizLink;
      const base = mod.content.spec as Record<string, any>;
      // Karo-Seite: Umbruch, dann ein Schreibfeld fast über die ganze Seite (44 × 0,5 cm).
      const spec = opts.karoPage ? { ...base, content: [...(base.content || []), { type: 'pagebreak' }, { type: 'karo', lines: 44 }] } : base;
      const { job, warnings: w } = await this.prepare(spec, mod.title, [], ctx, { quizzes: opts.quizzes });
      const folder = String(i + 1).padStart(2, '0');
      for (const [name, data] of Object.entries(job.files || {})) files[`${folder}/${name}`] = data;
      const { meta: _m, ...jobSpec } = job.spec;
      sheets.push({ titel: mod.title, spec: jobSpec });
      warnings.push(...w);
    }
    if (!sheets.length) throw new BadRequestException('Keines der Dokumente ließ sich drucken.');
    const result = await this.renderer.renderScript({
      // heft: Der Renderer behält Schreibfelder, Platz und Umbrüche (sonst lässt das Skript sie weg).
      sheets, course: opts.course, skript: opts.karoPage ? { ...opts.skript, heft: true } : opts.skript,
      ...(opts.template ? { template: opts.template } : {}),
      files, outputs: [output],
    });
    const file = result.files[output];
    if (!file) throw new BadRequestException('Der Renderer hat die Datei nicht geliefert.');
    return { file, warnings: [...warnings, ...result.warnings] };
  }

  /** Mehrere Formate in einem Auftrag (Nextcloud-Abbild). */
  async renderFiles(spec: Record<string, any>, title: string, outputs: WorksheetOutput[], ctx: DocContext | null) {
    const { job, warnings } = await this.prepare(spec, title, outputs, ctx);
    const result = await this.renderer.render(job);
    return { files: result.files, warnings: [...warnings, ...result.warnings] };
  }

  async render(user: any, body: { spec: unknown; title: string; output: WorksheetOutput; moduleId?: string; kind?: string; templateId?: string | null; quizzes?: QuizPrintMode; quizLink?: string; templateHead?: boolean }, req?: any) {
    const errors = docSpec().validateDocSpec(body.spec);
    if (errors.length) throw new BadRequestException({ message: 'Das Dokument enthält Fehler.', errors });
    const ctx = body.moduleId ? await this.context(user, body.moduleId, body.kind, body.templateId)
      : this.templates ? { pfad: '', slug: '', course: { kurs: '', titelmuster: '{titel}', autor: '', meta: {} }, folder: '', refs: null, template: await this.templateFor(user.userId, null, body.kind, body.templateId) }
        : null;
    if (ctx && req) ctx.base = baseUrl(req);
    // Aus dem Klassennotizbuch (OneNote): Quiz-Adressen mit Anmeldung statt anonym.
    const quizLink = ctx && req ? classQuizLink(body.quizLink, baseUrl(req)) : null;
    if (ctx && quizLink) ctx.quizLink = quizLink;
    const { job, warnings } = await this.prepare(body.spec as Record<string, any>, body.title, [body.output], ctx, { quizzes: body.quizzes, templateHead: body.templateHead });
    const result = await this.renderer.render(job);
    const file = result.files[body.output];
    if (!file) throw new BadRequestException('Der Renderer hat die Datei nicht geliefert.');
    return { file, warnings: [...warnings, ...result.warnings] };
  }

  /**
   * Spec → Auftrag für den Renderer. Die Kopfzeile entsteht hier (Titelmuster
   * des Kurses), Verweise werden aufgelöst. Bilder aus der App (data:) und
   * aus der Nextcloud gehen als Dateien mit; was sich nicht drucken lässt,
   * steht als Hinweis im Blatt.
   */
  async prepare(spec: Record<string, any>, title: string, outputs: WorksheetOutput[], ctx: DocContext | null = null,
    opts: { quizzes?: QuizPrintMode; templateHead?: boolean } = {}): Promise<{ job: RenderJob; warnings: string[] }> {
    // Druckfassung nur auf ausdrücklichen Wunsch (Druckdialog, Skript, OneNote): Das PDF im
    // Stift-Editor und das Nextcloud-Abbild bleiben, wie sie sind – sonst verrutschen Beschriftungen.
    const quizzes: QuizPrintMode = opts.quizzes === 'print' ? 'print' : 'qr';
    // Eingebundene Dokumente (include): ihre Abschrift steht an ihrer Stelle – in der anderen Ausrichtung als Bereich.
    spec = includeLib().expandSpecIncludes(spec, spec?.orientation === 'landscape' ? 'landscape' : 'portrait');
    spec = this.splitTallFields(spec, ctx?.template ?? null);
    const files: Record<string, string> = {};
    const warnings: string[] = [];
    let n = 0;

    // Bild aus der App (data:) oder der Nextcloud – je Adresse einmal gelesen.
    const images = new Map<string, Promise<{ mime: string; data: string }>>();
    const readImage = (src: string) => {
      if (!images.has(src)) {
        images.set(src, (async () => {
          const inline = /^data:([^;,]+);base64,(.*)$/s.exec(src);
          if (inline) return { mime: inline[1].toLowerCase(), data: inline[2] };
          if (/\/api\/nextcloud\//.test(src) && this.nextcloud) {
            const file = await this.nextcloud.readImageByUrl(src).catch(() => null);
            if (file) return { mime: file.type.toLowerCase(), data: file.data.toString('base64') };
          }
          return { mime: '', data: '' };
        })());
      }
      return images.get(src)!;
    };

    const imageBlock = async (block: Record<string, any>): Promise<Record<string, any>> => {
      const src = String(block.src ?? '');
      const label = block.caption || block.alt || 'Bild';
      const { mime, data } = await readImage(src);
      const ext = PRINTABLE_IMAGES[mime];
      if (!data || !ext) {
        warnings.push(data
          ? `„${label}“: ${mime} lässt sich nicht drucken – bitte PNG, JPEG oder SVG.`
          : /\/api\/nextcloud\//.test(src)
            ? `„${label}“: Bild in der Nextcloud nicht gefunden.`
            : `„${label}“: Bilder aus dem Netz kommen nicht in den Druck – bitte hochladen.`);
        return { type: 'note', text: `[${label}]` };
      }
      const name = `bilder/bild-${++n}.${ext}`;
      files[name] = data;
      const { src: _src, alt: _alt, ...rest } = block;
      const width = widthInCm(block.width);
      return { ...rest, file: name, width: width || '12cm' };
    };

    // Zeichenrahmen (Bildgruppe): jedes Bild als Datei wie ein Bild-Baustein, Lage in
    // Prozent bleibt; Textfenster gehen, wie sie sind. Was sich nicht drucken lässt,
    // fällt heraus (mit Warnung).
    const groupBlock = async (block: Record<string, any>): Promise<Record<string, any>> => {
      const items: any[] = [];
      for (const it of Array.isArray(block.items) ? block.items : []) {
        if (!it || typeof it !== 'object') continue;
        if (typeof it.text === 'string') { items.push(it); continue; }
        const done = await imageBlock({ type: 'image', src: it.src, alt: it.alt });
        if (done.type !== 'image') continue;
        items.push({ file: done.file, x: it.x, y: it.y, w: it.w, h: it.h });
      }
      if (!items.length) return { type: 'note', text: '[Bildgruppe]' };
      const { items: _i, ...rest } = block;
      return { ...rest, items, width: widthInCm(block.width) || '16.5cm' };
    };

    // Quiz aus dem Lernthema: Kasten mit QR-Code und Adresse über den
    // Quick-Link – wer scannt, bearbeitet genau dieses Modul (&mod=).
    const quizBlock = async (block: Record<string, any>): Promise<Record<string, any>[]> => [await quizBox(block), ...await quizPrint(block)];

    // Darunter das Quiz zum Ausfüllen (quiz-print.ts) – außer „nur QR-Code und Adresse“.
    const quizPrint = async (block: Record<string, any>): Promise<Record<string, any>[]> => {
      const id = String(block.module ?? '');
      if (quizzes !== 'print' || !id || !this.moduleRepo || !ctx?.ownerId) return [];
      const mod = await this.moduleRepo.findOne({ where: { id } });
      if (!mod) return [];
      const home = mod.topicId === ctx.topicId ? null
        : this.topicRepo ? await this.topicRepo.findOne({ where: { id: mod.topicId }, select: ['id', 'ownerId'] }) : null;
      if (mod.topicId !== ctx.topicId && home?.ownerId !== ctx.ownerId) return [];
      const kids = await this.moduleRepo.find({ where: { parentId: mod.id } }).catch(() => []);
      const asQuiz = (m: any) => ({ id: m.id, type: m.type, title: m.title, content: typeof m.content === 'string' ? JSON.parse(m.content) : m.content });
      // Größe des Hintergrundbilds (Drag and Drop) – die Felder liegen in Prozent darauf.
      const sizes = new Map<string, { width: number; height: number } | null>();
      for (const m of [mod, ...kids]) {
        const bg = asQuiz(m).content?.backgroundImage;
        if (m.type === 'dragAndDrop' && typeof bg === 'string' && bg.trim() && !sizes.has(bg.trim())) {
          const { data } = await readImage(bg.trim());
          sizes.set(bg.trim(), data ? imageSize(Buffer.from(data, 'base64')) : null);
        }
      }
      const blocks = quizPrintBlocks({ ...asQuiz(mod), children: [...kids].sort((a, b) => a.orderIndex - b.orderIndex).map(asQuiz) }, (src) => sizes.get(src) ?? null);
      return blocks ? walk(blocks) : [];
    };

    const quizBox = async (block: Record<string, any>): Promise<Record<string, any>> => {
      const id = String(block.module ?? '');
      const mod = id && this.moduleRepo ? await this.moduleRepo.findOne({ where: { id }, select: ['id', 'topicId', 'title'] }) : null;
      const title = String(block.title || mod?.title || 'Quiz');
      // Auch ein eigenes Quiz aus einem anderen Lernthema (Verweis): Der QR-Code führt über dieses
      // Lernthema hin, das Dokument nimmt das Quiz mit (topics/embedded-quizzes.ts).
      const home = mod && mod.topicId !== ctx?.topicId && this.topicRepo
        ? await this.topicRepo.findOne({ where: { id: mod.topicId }, select: ['id', 'ownerId'] }) : null;
      const reachable = !!mod && !!ctx?.topicId && !!ctx.ownerId && (mod.topicId === ctx.topicId || home?.ownerId === ctx.ownerId);
      if (!reachable || !ctx?.topicId || !ctx.ownerId) {
        warnings.push(`Quiz „${title}“: Das Modul gehört nicht zu deinen Lernthemen – im Druck steht ein Hinweis.`);
        return { type: 'note', text: `[Quiz: ${title}]` };
      }
      const token = ctx.quizLink ? null : await this.quickTokenFor(ctx.ownerId, ctx.topicId);
      if (!token && !ctx.quizLink) {
        warnings.push(`Quiz „${title}“: Für das Lernthema gibt es noch keinen Quick-Link – im Druck fehlt der QR-Code.`);
        return { type: 'box', title: `Quiz: ${title}`, blocks: [{ type: 'note', text: 'Online in LearningModules – der QR-Code erscheint, sobald für das Lernthema ein Quick-Link erstellt ist.' }] };
      }
      // Klassennotizbuch: mit Name und PIN, Ergebnisse in der Klasse; sonst anonym über den Quick-Link.
      const url = ctx.quizLink ? `${ctx.quizLink}${encodeURIComponent(mod.id)}` : `${ctx.base || baseUrl()}/?l=${token}&mod=${mod.id}`;
      const blocks: Record<string, any>[] = [];
      const svg = await renderQr(url);
      if (svg) {
        const name = `bilder/quiz-${++n}.svg`;
        files[name] = Buffer.from(svg, 'utf-8').toString('base64');
        // 2 cm: Bei üblichen Adressen (~100 Zeichen, 41×41 Felder) ist ein Feld knapp 0,5 mm –
        // für Handy und iPad aus 10–15 cm gut lesbar, auch auf Kopien. Kleiner nicht.
        blocks.push({ type: 'image', file: name, width: QUIZ_QR_WIDTH, float: 'left', link: url });
      }
      // Adresse und QR-Code als Verweis: im PDF antippbar (GoodNotes, PDF-Betrachter).
      // Als Code im Verweis: Die Adresse bleibt, wie sie ist (kein `_` als Tiefstellung).
      blocks.push({ type: 'text', text: 'QR-Code scannen, antippen oder die Adresse öffnen:' }, { type: 'text', text: `[\`${url}\`](${url})` });
      return { type: 'box', title: `Quiz: ${title}`, blocks };
    };

    // Bilder in Tabellenzellen: wie Bild-Bausteine als Datei mitgeben; was sich
    // nicht drucken lässt, steht als Hinweis im Text der Zelle.
    const tableCells = async (block: Record<string, any>) => {
      const cell = async (c: any) => {
        // Bausteine in der Zelle (Tabelle in der Tabelle) wie alle anderen.
        if (c && typeof c === 'object' && Array.isArray(c.blocks)) c = { ...c, blocks: await walk(c.blocks) };
        if (!c || typeof c !== 'object' || !Array.isArray(c.images) || !c.images.length) return c;
        const images: any[] = [];
        const notes: string[] = [];
        for (const img of c.images) {
          const done = await imageBlock({ type: 'image', ...img });
          if (done.type === 'image') images.push({ file: done.file, width: done.width });
          else notes.push(done.text);
        }
        const text = [c.text || '', ...notes].filter(Boolean).join(' ');
        const { images: _i, ...rest } = c;
        return { ...rest, text, ...(images.length ? { images } : {}) };
      };
      const row = (r: any) => (Array.isArray(r) ? Promise.all(r.map(cell)) : r);
      return {
        ...block,
        ...(Array.isArray(block.header) ? { header: await row(block.header) } : {}),
        rows: Array.isArray(block.rows) ? await Promise.all(block.rows.map(row)) : block.rows,
      };
    };

    // Beschriftung aus dem Stift-Editor (lm-editor/src/ink/ink-print.js): SVG je
    // Baustein, Lage in Punkt → Datei und cm für den Renderer.
    let inkCount = 0;
    const pt = (v: any) => Math.round((Number(v) / 72) * 2.54 * 1000) / 1000;
    const inkFile = (ink: any): Record<string, any> | null => {
      if (!ink || typeof ink !== 'object' || ![ink.x, ink.y, ink.w, ink.h].every((v) => Number.isFinite(Number(v)))) return null;
      if (!safeInkSvg(ink.svg)) {
        warnings.push('Eine Beschriftung ließ sich nicht drucken (unerwarteter Inhalt).');
        return null;
      }
      const name = `stift/stift-${++inkCount}.svg`;
      files[name] = Buffer.from(ink.svg, 'utf-8').toString('base64');
      return { file: name, x: pt(ink.x), y: pt(ink.y), width: pt(ink.w), height: pt(ink.h) };
    };

    // Labore (lm-editor/src/labs/lab-core.js): gedruckt wird das Bild der Vorgabe als SVG.
    let labCount = 0;
    const labBlock = (block: Record<string, any>, part?: number): Record<string, any> => {
      try {
        const core = labCore();
        // Blatt quer: SPS-Kette und Anlage nebeneinander, und die Textbreite ist größer.
        const landscape = spec?.orientation === 'landscape';
        const svg = core.labSvg(block, null, { landscape, ...(part === undefined ? {} : { part }) });
        if (!svg) throw new Error('unbekanntes Labor');
        const name = `labor/labor-${++labCount}.svg`;
        files[name] = Buffer.from(svg, 'utf-8').toString('base64');
        return { type: 'image', file: name, width: `${Math.min(core.labSvgWidthCm(svg), landscape ? 24.5 : 16.5).toFixed(2)}cm`, ...(block.id && !part ? { id: block.id } : {}) };
      } catch (e: any) {
        warnings.push(`Ein Labor ließ sich nicht drucken (${e?.message || e}).`);
        return { type: 'note', text: '[Labor]' };
      }
    };

    // Bilder im Text (![alt](src){width=…}): jedes als Datei mitgeben, im Text steht dann der
    // Dateiname – der Renderer setzt es als Bild „wie ein Zeichen“. Nicht druckbar: der Bildtext.
    const INLINE_IMG = /!\[([^\]\n]*)\]\(((?:data:image\/[a-z+.-]+;base64,[A-Za-z0-9+/=]+|https?:\/\/[^)\s]+|\/api\/[^)\s]+))\)(?:\{width=(\d+(?:\.\d+)?(?:cm|mm|px))\})?/g;
    const inlineImages = async (value: any): Promise<any> => {
      const found = new Map<string, string | null>();
      const visit = (v: any, key = ''): void => {
        if (typeof v === 'string') { if (key !== 'code' && v.includes('![')) for (const m of v.matchAll(INLINE_IMG)) found.set(m[2], null); return; }
        if (Array.isArray(v)) { v.forEach((x) => visit(x)); return; }
        if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) visit(x, k);
      };
      visit(value);
      if (!found.size) return value;
      for (const src of found.keys()) {
        const { mime, data } = await readImage(src);
        const ext = PRINTABLE_IMAGES[mime];
        if (!data || !ext) { warnings.push('Ein Bild im Text lässt sich nicht drucken – im Druck steht sein Bildtext.'); continue; }
        const name = `bilder/bild-${++n}.${ext}`;
        files[name] = data;
        found.set(src, name);
      }
      const replace = (v: any, key = ''): any => {
        if (typeof v === 'string') {
          return key === 'code' || !v.includes('![') ? v : v.replace(INLINE_IMG, (_m, alt: string, src: string, width?: string) => {
            const name = found.get(src);
            if (!name) return alt ? `[${alt}]` : '';
            const cm = width ? widthInCm(width) : null;
            return `![${alt}](${name})${cm ? `{width=${cm}}` : ''}`;
          });
        }
        if (Array.isArray(v)) return v.map((x) => replace(x));
        if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, replace(x, k)]));
        return v;
      };
      return replace(value);
    };

    const walk = async (blocks: any[]): Promise<any[]> => {
      const out: any[] = [];
      for (const item of blocks) {
        // Die Beschriftung hängt am Baustein, auch wenn er unten neu gebaut wird (Bild, Quiz, Tabelle).
        const { ink, ...block } = item && typeof item === 'object' && !Array.isArray(item) ? item : { ink: null };
        const printedInk = ink ? inkFile(ink) : null;
        const at = out.length;
        if (!item || typeof item !== 'object') out.push(item);
        else if (block.type === 'quiz') out.push(...await quizBlock(block));
        else if (block.type === 'table') out.push(await tableCells(block));
        else if (block.type === 'image' && block.src !== undefined) out.push(await imageBlock(block));
        else if (block.type === 'group') out.push(await groupBlock(block));
        else if (block.type === 'lab' && block.lab === 'zeichnung') {
          // Zeichnung (draw.io): als Bild drucken (Vorlage bzw. leerer Rahmen); Musterlösung als Lösungskasten.
          const pic = block.preset?.template;
          const cm = (p: any) => `${Math.min(16.5, Math.round(((Number(p?.w) || 600) / 96) * 2.54 * 10) / 10)}cm`;
          if (pic?.src) out.push(await imageBlock({ type: 'image', src: pic.src, width: cm(pic) }));
          else out.push(labBlock(block));
          const sol = block.preset?.solution;
          if (sol?.src) out.push(...await walk([{ type: 'solution', blocks: [{ type: 'image', src: sol.src, width: cm(sol) }] }]));
        }
        else if (block.type === 'lab' && block.lab === 'struktogramm') {
          // Struktogramm/PAP: je Unterprogramm ein eigenes Bild; die Musterlösung im Lösungskasten dahinter.
          const all = (b: Record<string, any>) => Array.from({ length: labCore().labPartCount(b) }, (_x, i) => labBlock(b, i));
          const { solution, ...preset } = block.preset || {};
          out.push(...all({ ...block, preset }));
          if (Array.isArray(solution?.tree) && solution.tree.length) out.push({ type: 'solution', blocks: all({ type: 'lab', lab: 'struktogramm', preset: { title: preset.title, view: preset.view, views: preset.views, tree: solution.tree } }) });
        }
        else if (block.type === 'lab') {
          // SQL-Labor: die Musterlösung als Lösungskasten dahinter (erscheint nur im Lösungsdruck); Antwortfeld ebenso.
          const solution = (block.lab === 'sql' || block.lab === 'antwort' || block.lab === 'code' || block.lab === 'esp32') && typeof block.preset?.solution === 'string' ? block.preset.solution.trim() : '';
          out.push(labBlock(solution ? { ...block, preset: { ...block.preset, solution: undefined } } : block));
          if (solution) out.push(...await walk([{ type: 'solution', blocks: [block.lab === 'antwort' && block.preset?.format !== 'code' ? { type: 'text', text: solution.replace(/\+~(.+?)~\+/g, '$1').replace(/\n/g, '\\\n') } : { type: 'code', code: solution }] }]));
        }
        else if (block.type === 'code' && block.file !== undefined && block.code === undefined) {
          warnings.push(`Code aus „${block.file}“ gibt es nur im Kurs-Projekt – im Druck steht ein Hinweis.`);
          out.push({ type: 'note', text: `[Code aus ${block.file}]` });
        } else if (block.type === 'image' && block.file !== undefined) {
          warnings.push(`Bild „${block.file}“ gibt es nur im Kurs-Projekt – im Druck steht ein Hinweis.`);
          out.push({ type: 'note', text: `[Bild ${block.file}]` });
        } else out.push(Array.isArray(block.blocks) ? { ...block, blocks: await walk(block.blocks) } : block);
        if (printedInk && out[at] && typeof out[at] === 'object') out[at] = { ...out[at], ink: printedInk };
      }
      return out;
    };

    // LaTeX-Formeln tragen ihr MathML mit – der Renderer setzt es ins Formelobjekt.
    const resolved = docSpec().withFormulaMathml(docSpec().resolveDocRefs(spec, ctx?.refs ?? null));
    if (ctx?.refs) {
      const missing = docSpec().docRefSlugs(spec).filter((s) => !ctx.refs![s]);
      if (missing.length) warnings.push(`Verweis auf fehlende Blätter: ${missing.join(', ')}`);
    }
    const { titel: _t, nummer: _n, kurs: _k, titelmuster: _m, templateHead: _h, ...rest } = resolved;
    const meta = { ...(ctx?.course.meta || {}), ...(rest.meta || {}) };
    // Eine eigene Kopfzeile in meta.TITEL (z. B. Klassenarbeit) hat Vorrang.
    if (!meta.TITEL) meta.TITEL = WorksheetsService.header(ctx, title);
    // {{PUNKTE}} in der Vorlage (Klassenarbeit): Summe der Aufgabenpunkte, solange nicht eigens gesetzt.
    if (meta.PUNKTE === undefined || meta.PUNKTE === '') {
      const total = docSpec().docPointsTotal(resolved);
      meta.PUNKTE = total > 0 ? String(total).replace('.', ',') : ''; // ohne Punkte: leer statt „{{PUNKTE}}“
    }
    return {
      job: {
        // templateHead: false – ohne Kopfzeile der Vorlage (Druckdialog); sonst wie die Vorlage.
        spec: { ...rest, titel: title || 'Dokument', meta, content: await inlineImages(await walk(resolved.content)), ...(opts.templateHead === false ? { templateHead: false } : {}) },
        course: { ...(ctx?.course.autor ? { autor: ctx.course.autor } : {}) },
        ...(ctx?.template ? { template: ctx.template.data } : {}),
        files,
        outputs,
      },
      warnings,
    };
  }
}

