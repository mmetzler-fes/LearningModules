import { isTestStudent } from '../classes/test-student';
import { contentCounts } from './content-counts';
import { isHtmlAppType, isRemovedUnit } from '../html-apps/html-app-rules';
import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Repository } from 'typeorm';
import { ClassesService } from '../classes/classes.service';
import { StudentClass } from '../core/entities/student-class.entity';
import { TopicLink, LinkMode, LinkTopicSelection, LinkContestSettings } from '../core/entities/topic-link.entity';
import { LearningTopic } from '../core/entities/learning-topic.entity';
import { LearningModule } from '../core/entities/learning-module.entity';
import { TagsService } from '../tags/tags.service';
import { TopicsService } from '../topics/topics.service';
import { GroupsService } from '../groups/groups.service';
import { CompanionService } from '../companion/companion.service';
import { baseUrl, renderQr } from '../core/share/link-url';
import { contentOf, embeddedQuizIds } from '../core/public/student-view';
import { lockedModuleIds, withoutLocked } from '../topics/student-lock';
import { foreignEmbeddedQuizzes } from '../topics/embedded-quizzes';
import * as crypto from 'crypto';
import { applyRule, differsFromRule, syncedState } from './link-sync';
import { isQuickRule, quickToken, splitQuickToken } from './quick-token';
import { ClassNotebook } from '../core/entities/class-notebook.entity';
import { ClassNotebookNode } from '../core/entities/class-notebook-node.entity';
import { ClassNotebookPlace } from '../core/entities/class-notebook-place.entity';
import { User } from '../core/entities/user.entity';
import { veiledNodeIds } from '../classbook/classbook-tree';

/** Wirksame Startansicht: bewusst gewählt ('ink'/'normal') oder der Standard (Quick-Link: Stift-Editor). */
export function resolveStartView(own: string | null | undefined, quickDefault: boolean): 'ink' | 'normal' {
  if (own === 'ink' || own === 'normal') return own;
  return quickDefault ? 'ink' : 'normal';
}

const ALL_MODES: LinkMode[] = ['quiz', 'exam', 'learn', 'companion', 'contest'];


const QUICK_MANAGED = 'Dieser Link gehört zum Quick-Link – Klassen über den Quick-Link anpassen, zurückziehen dort.';

/** Modi, zwischen denen Schüler über den Übungslink ("Link & QR") wählen. */
export const PRACTICE_MODES: LinkMode[] = ['quiz', 'learn', 'companion'];

/** 🚫 Ist dieser Schüler von der Klassenarbeit des Links ausgeschlossen? Der 🧪 Testschüler nie. */
export function examBlocked(link: Pick<TopicLink, 'blockedStudentIds'>, studentId: string | null | undefined): boolean {
  return !!studentId && !isTestStudent(studentId) && (link.blockedStudentIds || []).includes(studentId);
}

/** Welcher Zugang eines Links: Übung (`token`) oder Klassenarbeit (`examToken`). */
export type LinkAccess = 'practice' | 'exam';

/**
 * Modi, die ein Zugang freischaltet. Der Übungslink bietet nur die
 * Übungsmodi, der Klassenarbeits-Link nur die Klassenarbeit; die Quiz-Arena
 * hat ihren eigenen Ablauf (siehe contest/).
 *
 * Altbestand: Ein Link, der nur die Klassenarbeit (ohne Übungsmodi) hatte,
 * wurde früher über den Übungslink verteilt. Damit ausgeteilte QR-Codes
 * weiter funktionieren, führt sein Übungslink dann in die Klassenarbeit.
 */
export function modesFor(link: TopicLink, access: LinkAccess): LinkMode[] {
  if (access === 'exam') return link.modes.includes('exam') ? ['exam'] : [];
  const practice = PRACTICE_MODES.filter((m) => link.modes.includes(m));
  if (practice.length === 0 && link.modes.includes('exam')) return ['exam'];
  return practice;
}

/** Besteht der Inhalt nur aus HTML-Apps? */
export function onlyHtmlApps(resolved: Array<{ modules: Array<{ type?: string }> }>): boolean {
  const modules = resolved.flatMap((r) => r.modules);
  return modules.length > 0 && modules.every((m) => m.type === 'htmlApp' || m.type === 'htmlAppUnit');
}

/**
 * Modi eines Zugangs für diesen Inhalt. Eine HTML-App führt selbst durch ihre
 * Aufgaben: Die Eule kennt deren Inhalt nicht, Lernen und Quiz-Arena passen auch
 * nicht. Links nur mit HTML-Apps sind deshalb immer Quizlinks, das gilt auch für
 * schon ausgeteilte. Die Klassenarbeit hat ihren eigenen Zugang und bleibt.
 */
export function effectiveModes(link: TopicLink, access: LinkAccess, resolved: Array<{ modules: Array<{ type?: string }> }>): LinkMode[] {
  const modes = modesFor(link, access);
  if (access !== 'practice' || modes.includes('exam')) return modes;
  if (onlyHtmlApps(resolved)) return ['quiz'];
  return withoutCompanionForDocuments(modes, resolved);
}

/** Enthält der Inhalt ein Dokument (Arbeitsblatt mit Quizzen)? */
export function hasDocuments(resolved: Array<{ modules: Array<{ type?: string }> }>): boolean {
  return resolved.some((r) => r.modules.some((m) => m.type === 'document'));
}

/**
 * Mit Dokumenten keine Lernbegleitung: Die Eule führt Aufgabe für Aufgabe, ein Blatt bearbeitet man
 * als Ganzes (mit Stift, Quizzen darin) – das passt nicht zusammen. Bleibt nichts, dann Quiz.
 */
export function withoutCompanionForDocuments<T extends string>(modes: T[], resolved: Array<{ modules: Array<{ type?: string }> }>): T[] {
  if (!modes.includes('companion' as T) || !hasDocuments(resolved)) return modes;
  const rest = modes.filter((m) => m !== 'companion');
  return rest.length ? rest : (['quiz'] as T[]);
}

export const DEFAULT_CONTEST_SETTINGS: LinkContestSettings = {
  maxPoints: 1000,
  defaultSeconds: 30,
  seconds: {},
  sound: true,
};

const clampInt = (v: any, min: number, max: number, fallback: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

/** Quiz-Arena-Einstellungen eines Links, mit Vorgaben aufgefüllt. */
export function contestSettingsOf(link: TopicLink): LinkContestSettings {
  return { ...DEFAULT_CONTEST_SETTINGS, ...(link.contestSettings || {}) };
}

/** Für viele Links einer Lehrkraft einmal geladen, statt für jeden Link neu. */
interface ResolveData {
  topics: Map<string, LearningTopic>;
  modulesOf: Map<string, LearningModule[]>;
  owner: any;
}

@Injectable()
export class LinksService {
  constructor(
    @InjectRepository(TopicLink) private readonly linkRepo: Repository<TopicLink>,
    @InjectRepository(LearningTopic) private readonly topicRepo: Repository<LearningTopic>,
    @InjectRepository(LearningModule) private readonly moduleRepo: Repository<LearningModule>,
    private readonly tagsService: TagsService,
    private readonly topicsService: TopicsService,
    private readonly groupsService: GroupsService,
    private readonly companionService: CompanionService,
    private readonly classesService: ClassesService,
    @InjectRepository(ClassNotebook) private readonly notebookRepo: Repository<ClassNotebook>,
    @InjectRepository(ClassNotebookNode) private readonly cbNodeRepo: Repository<ClassNotebookNode>,
    @InjectRepository(ClassNotebookPlace) private readonly cbPlaceRepo: Repository<ClassNotebookPlace>,
    @InjectRepository(User) private readonly userRepo: Repository<User>,
  ) {}

  // ---- Für Schüler erreichbar? ----

  /**
   * 👁 im Klassennotizbuch: Der Klassenlink liegt in einem ausgeblendeten Bereich oder das
   * ganze Klassennotizbuch ist ausgeblendet. Dann ist er auch über Link und QR-Code gesperrt.
   */
  async veiledForClass(link: TopicLink): Promise<boolean> {
    if (!link.classId) return false;
    const nb = await this.notebookRepo.findOne({ where: { classId: link.classId } });
    if (nb?.studentHidden) return true;
    const place = await this.cbPlaceRepo.findOne({ where: { id: link.id } });
    if (!place?.nodeId) return false;
    return veiledNodeIds(await this.cbNodeRepo.find({ where: { classId: link.classId } })).has(place.nodeId);
  }

  /** Klassenlinks auf einmal: welche ausgeblendet sind (wie veiledForClass) und welche als alter Link nicht im Baum stehen. */
  private async classLinkStates(links: TopicLink[]) {
    const classLinks = links.filter((l) => l.classId);
    const classIds = [...new Set(classLinks.map((l) => l.classId!))];
    const veiled = new Set<string>();
    const hidden = new Set<string>();
    if (!classIds.length) return { veiled, hidden };
    const [notebooks, places, nodes] = await Promise.all([
      this.notebookRepo.find({ where: { classId: In(classIds) } }),
      this.cbPlaceRepo.find({ where: { classId: In(classIds) } }),
      this.cbNodeRepo.find({ where: { classId: In(classIds) } }),
    ]);
    const hiddenClasses = new Set(notebooks.filter((n) => n.studentHidden).map((n) => n.classId));
    const placeOf = new Map(places.map((p) => [p.id, p]));
    const veiledNodes = new Map(classIds.map((id) => [id, veiledNodeIds(nodes.filter((n) => n.classId === id))]));
    for (const link of classLinks) {
      const place = placeOf.get(link.id);
      if (place?.hidden) hidden.add(link.id);
      if (hiddenClasses.has(link.classId!) || (place?.nodeId && veiledNodes.get(link.classId!)!.has(place.nodeId))) veiled.add(link.id);
    }
    return { veiled, hidden };
  }

  /** Lädt Lernthemen, Module und Rechte für viele Links einer Lehrkraft nur einmal (siehe resolveModules). */
  private async loadResolveData(links: TopicLink[], ownerId: string): Promise<ResolveData> {
    const ids = [...new Set(links.flatMap((l) => (l.selection || []).map((s) => s.topicId)))];
    const [topics, modules, owner] = await Promise.all([
      ids.length ? this.topicRepo.find({ where: { id: In(ids) } }) : [],
      ids.length ? this.moduleRepo.find({ where: { topicId: In(ids) } }) : [],
      this.groupsService.asUser(ownerId),
    ]);
    const modulesOf = new Map<string, LearningModule[]>();
    for (const m of modules) {
      if (!modulesOf.has(m.topicId)) modulesOf.set(m.topicId, []);
      modulesOf.get(m.topicId)!.push(m);
    }
    return { topics: new Map(topics.map((t) => [t.id, t])), modulesOf, owner };
  }

  /** Modi, die Schüler über diesen Zugang gerade wirklich starten können. */
  async entryModes(link: TopicLink, access: LinkAccess, resolved: Array<{ modules: Array<{ type?: string }> }>): Promise<{ modes: LinkMode[]; blocked: boolean }> {
    const modes = effectiveModes(link, access, resolved);
    if (access !== 'practice' || !(await this.veiledForClass(link))) return { modes, blocked: false };
    return { modes: modes.filter((m) => m === 'exam'), blocked: true };
  }

  /**
   * Fürs Lernnotizbuch: Worüber kommen Schüler an jedes Lernthema?
   * `{ [topicId]: { classes, anonymous: [{ id, name }], exam } }`. Inhalte, die der Hauptschalter
   * sperrt, stehen trotzdem dabei: Dort warten die Klassen darauf.
   */
  async reach(user: any) {
    const links = (await this.linkRepo.find({ where: { ownerId: user.userId } })).filter((l) => l.active);
    const [classes, states, data] = await Promise.all([
      this.classesOf(links),
      this.classLinkStates(links),
      this.loadResolveData(links, user.userId),
    ]);
    const out: Record<string, { classes: string[]; anonymous: Array<{ id: string; name: string }>; exam: boolean }> = {};
    const at = (id: string) => (out[id] ||= { classes: [], anonymous: [], exam: false });
    for (const link of links) {
      if ((link.modes || []).includes('exam') && link.examToken) {
        for (const r of await this.resolveModules(link, { exam: true, data })) at(r.topic.id).exam = true;
      }
      if (!(link.modes || []).some((m) => m !== 'exam')) continue;
      if (!link.classId && !link.token) continue; // zurückgezogen
      if (states.veiled.has(link.id)) continue;
      const oldLink = states.hidden.has(link.id);
      for (const r of await this.resolveModules(link, { includeOff: true, data })) {
        const e = at(r.topic.id);
        // Ein alter Bereichs-Link steht nicht im Baum, gilt aber weiter – das soll man sehen.
        const name = link.classId ? `${classes.get(link.classId)?.name || 'Klasse'}${oldLink ? ' (alter Link)' : ''}` : null;
        if (name) { if (!e.classes.includes(name)) e.classes.push(name); }
        // Je Link nur einmal – auch wenn das Lernthema mehrfach in seiner Auswahl steht.
        else if (!link.classId && !e.anonymous.some((a) => a.id === link.id)) e.anonymous.push({ id: link.id, name: link.name });
      }
    }
    for (const e of Object.values(out)) e.classes.sort((a, b) => a.localeCompare(b, 'de'));
    return out;
  }

  /** Eigene Inhalte, die der Hauptschalter sperrt, obwohl ein Link sie anbietet. */
  private async blockedByMaster(user: any) {
    const links = await this.linkRepo.find({ where: { ownerId: user.userId, active: true } });
    const [classes, data] = await Promise.all([this.classesOf(links), this.loadResolveData(links, user.userId)]);
    const items = new Map<string, { type: 'topic' | 'module'; topicId: string; moduleId?: string; title: string; where: string[] }>();
    const add = (key: string, item: any, where: string) => {
      const e = items.get(key) || { ...item, where: [] };
      if (!e.where.includes(where)) e.where.push(where);
      items.set(key, e);
    };
    for (const link of links) {
      if (!(link.modes || []).some((m) => m !== 'exam') || (!link.classId && !link.token)) continue;
      const where = link.classId ? classes.get(link.classId)?.name || 'Klasse' : 'anonymer Link';
      for (const r of await this.resolveModules(link, { includeOff: true, data })) {
        if (r.topic.ownerId !== user.userId) continue;
        if (!r.topic.selected && !r.topic.teacherOnly) {
          add(`t:${r.topic.id}`, { type: 'topic', topicId: r.topic.id, title: r.topic.title }, where);
          continue;
        }
        const all = r.modules.flatMap((m: any) => [m, ...(m.subModules || [])]);
        for (const m of all) {
          if (m.moduleSelected === false) add(`m:${m.id}`, { type: 'module', topicId: r.topic.id, moduleId: m.id, title: `${r.topic.title} › ${m.title || 'Modul'}` }, where);
        }
      }
    }
    return [...items.values()];
  }

  /** Hinweis nach der Umstellung auf den Hauptschalter – einmal je Lehrkraft. */
  async reachNotice(user: any) {
    const me = await this.userRepo.findOne({ where: { id: user.userId } });
    if (!me || me.reachNoticeAt) return { pending: false, items: [] };
    const items = await this.blockedByMaster(user);
    if (!items.length) {
      await this.userRepo.update({ id: me.id }, { reachNoticeAt: new Date() });
      return { pending: false, items: [] };
    }
    return { pending: true, items };
  }

  /** Hinweis erledigt; `enable`: die betroffenen Inhalte wieder einschalten. */
  async ackReachNotice(user: any, enable: boolean) {
    let enabled = 0;
    if (enable) {
      for (const item of await this.blockedByMaster(user)) {
        if (item.type === 'topic') await this.topicsService.update(item.topicId, user, { selected: true });
        else await this.topicsService.toggleModule(item.topicId, item.moduleId!, true, user);
        enabled++;
      }
    }
    await this.userRepo.update({ id: user.userId }, { reachNoticeAt: new Date() });
    return { enabled };
  }

  // ---- Eingaben prüfen ----

  private cleanModes(modes: any): LinkMode[] {
    const list = Array.isArray(modes) ? modes.filter((m) => ALL_MODES.includes(m)) : [];
    const unique = [...new Set(list)] as LinkMode[];
    if (unique.length === 0) {
      throw new BadRequestException('Bitte mindestens einen Modus auswählen.');
    }
    // Reihenfolge festhalten, damit die Auswahl beim Schüler immer gleich aussieht.
    return ALL_MODES.filter((m) => unique.includes(m));
  }

  /** Punkte und Zeiten für die Quiz-Arena, in vernünftigen Grenzen. */
  private cleanContestSettings(body: any): LinkContestSettings {
    const d = DEFAULT_CONTEST_SETTINGS;
    const seconds: Record<string, number> = {};
    const raw = body?.seconds && typeof body.seconds === 'object' ? body.seconds : {};
    for (const [id, v] of Object.entries(raw).slice(0, 1000)) {
      if (!/^[\w-]{1,64}$/.test(id) || v === null || v === '' || v === undefined) continue;
      seconds[id] = clampInt(v, 5, 600, d.defaultSeconds);
    }
    return {
      maxPoints: clampInt(body?.maxPoints, 10, 100000, d.maxPoints),
      defaultSeconds: clampInt(body?.defaultSeconds, 5, 600, d.defaultSeconds),
      seconds,
      sound: body?.sound !== false,
    };
  }

  /**
   * Übernimmt nur Themen, die der Lehrkraft gehören, und nur Modul-IDs, die
   * wirklich in diesen Themen liegen. So kann kein Link auf fremde Inhalte
   * zeigen, auch nicht durch eine manipulierte Anfrage.
   */
  private async cleanSelection(user: any, selection: any): Promise<LinkTopicSelection[]> {
    const raw: any[] = Array.isArray(selection) ? selection : [];
    if (raw.length === 0) throw new BadRequestException('Bitte mindestens ein Thema auswählen.');

    const topicIds = [...new Set(raw.map((e) => String(e?.topicId || '')).filter(Boolean))];
    const found = topicIds.length ? await this.topicRepo.find({ where: { id: In(topicIds) } }) : [];
    // Eigene Themen und solche, die mir jemand zur Nutzung freigegeben hat.
    // Alles andere fällt hier heraus, auch bei manipulierter Anfrage.
    const topics = found.filter((t) => this.topicsService.accessLevel(t, user) !== 'none');
    const ownTopicIds = new Set(topics.map((t) => t.id));

    // Bei fremden Themen nur die Module, die das Nutzungsrecht umfasst.
    const loaded = ownTopicIds.size
      ? await this.moduleRepo.find({ where: { topicId: In([...ownTopicIds]) } })
      : [];
    const modules = topics.flatMap((t) =>
      this.topicsService.visibleModules(t, loaded.filter((m) => m.topicId === t.id), user),
    );
    const modulesByTopic = new Map<string, Set<string>>();
    for (const m of modules) {
      if (!modulesByTopic.has(m.topicId)) modulesByTopic.set(m.topicId, new Set());
      modulesByTopic.get(m.topicId)!.add(m.id);
    }

    const result: LinkTopicSelection[] = [];
    for (const entry of raw) {
      const topicId = String(entry?.topicId || '');
      if (!ownTopicIds.has(topicId)) continue;

      const all = !!entry?.all;
      if (all) {
        result.push({ topicId, all: true });
        continue;
      }
      const valid = modulesByTopic.get(topicId) || new Set<string>();
      const requested: string[] = (Array.isArray(entry?.moduleIds) ? entry.moduleIds : []).map((x: any) => String(x));
      const moduleIds = [...new Set(requested)].filter((id) => valid.has(id));
      // Ein Thema ohne gewähltes Modul trüge nichts bei und würde den Schüler
      // nur mit einer leeren Überschrift verwirren.
      if (moduleIds.length) result.push({ topicId, all: false, moduleIds });
    }

    if (result.length === 0) {
      throw new BadRequestException('Die Auswahl enthält keine gültigen Themen oder Module.');
    }
    return result;
  }

  // ---- Auflösen der Auswahl in eine Modulliste ----

  /**
   * Baut aus der gespeicherten Auswahl die tatsächliche Modulliste.
   *
   * Regeln:
   *  - `all` nimmt alle freigegebenen Module des Themas (samt Submodulen).
   *  - sonst zählt die explizite Auswahl; ein gewähltes Elternmodul zieht
   *    nur die ebenfalls gewählten Submodule nach sich.
   *  - Ein Elternmodul, von dem kein Submodul gewählt ist, bleibt draußen –
   *    es gäbe nichts zu beantworten.
   *
   * `data`: schon geladen (loadResolveData), wenn eine Anfrage viele Links derselben Lehrkraft auflöst.
   */
  async resolveModules(link: TopicLink, { exam = false, includeOff = false, data }: { exam?: boolean; includeOff?: boolean; data?: ResolveData } = {}): Promise<Array<{ topic: LearningTopic; modules: LearningModule[] }>> {
    const selection = link.selection || [];
    const topicIds = selection.map((s) => s.topicId);
    if (topicIds.length === 0) return [];

    const found = data
      ? [...new Set(topicIds)].map((id) => data.topics.get(id)).filter((t): t is LearningTopic => !!t)
      : await this.topicRepo.find({ where: { id: In(topicIds) } });

    // Das Nutzungsrecht wird bei jedem Start neu geprüft, nicht nur beim
    // Speichern des Links. Wird es entzogen oder zurückgegeben, wirkt das
    // sofort – sonst liefe ein einmal gespeicherter Link unbegrenzt weiter.
    const linkOwner = data ? data.owner : await this.groupsService.asUser(link.ownerId);
    const topics = found.filter((t) => this.topicsService.accessLevel(t, linkOwner) !== 'none');
    const byId = new Map(topics.map((t) => [t.id, t]));
    const allModules = data
      ? topics.flatMap((t) => data.modulesOf.get(t.id) || [])
      : topics.length
        ? await this.moduleRepo.find({ where: { topicId: In(topics.map((t) => t.id)) } })
        : [];

    // Läuft in dieser Klasse eine Klassenarbeit (● an, Link aktiv und erzeugt), ist ihr Inhalt
    // solange nicht zum Üben zu sehen – sonst ließe sich dort nachschauen.
    const examBusy = link.classId && !exam && !includeOff ? await this.runningExamContent(link) : null;

    const out: Array<{ topic: LearningTopic; modules: LearningModule[] }> = [];

    for (const entry of selection) {
      if (examBusy?.topics.has(entry.topicId)) continue;
      const topic = byId.get(entry.topicId);
      if (!topic) continue;

      // ● im Lernnotizbuch ist der Hauptschalter: Aus heißt für Schüler nirgends erreichbar, an und aus je
      // Klasse bleiben dabei stehen. Die Klassenarbeit hat ihren eigenen Link und bleibt davon frei;
      // „Nur Lehrkraft“ regelt 🔒 je Klasse. `includeOff`: für die Ansicht der Lehrkraft.
      const ownTopic = topic.ownerId === link.ownerId;
      const masterOn = exam || includeOff || !ownTopic;
      if (!masterOn && !topic.selected && !topic.teacherOnly) continue;

      // Mit Nutzungsrecht nur die Module, die es umfasst.
      const visible = this.topicsService.visibleModules(topic, allModules.filter((m) => m.topicId === topic.id), linkOwner);
      // Klassenarbeiten und „Nur Lehrkraft“ gibt es nur über den Link der Klassenarbeit.
      // HTML-Apps haben die Lösung im Quelltext: nie über den Link der Klassenarbeit.
      // Probearbeit über einen anonymen Link: Gesperrtes nur, wenn es einzeln gewählt ist.
      const lockedHere = exam && !link.classId && entry.all ? lockedModuleIds(topic, visible, topic.ownerId === link.ownerId) : new Set<string>();
      const ofTopic = (exam ? visible.filter((m) => !isHtmlAppType(m.type) && !lockedHere.has(m.id)) : withoutLocked(topic, visible, topic.ownerId === link.ownerId, new Set(link.releasedModuleIds || [])))
        .filter((m) => !isRemovedUnit(m) && (masterOn || m.moduleSelected !== false) && !examBusy?.modules.has(m.id))
        .sort((a, b) => a.orderIndex - b.orderIndex);

      const chosen = new Set(entry.all ? ofTopic.map((m) => m.id) : entry.moduleIds || []);
      // Quizze, die ein gewähltes Dokument einbettet, gehören dazu – sonst
      // stünde im Dokument „gerade nicht freigegeben“. Der Durchlauf zeigt
      // sie im Dokument und nicht noch einmal als eigene Aufgabe.
      for (const m of ofTopic) {
        if (chosen.has(m.id)) for (const id of embeddedQuizIds(m)) chosen.add(id);
      }

      const roots = ofTopic.filter((m) => !m.parentId);
      const childrenOf = (id: string) =>
        ofTopic.filter((m) => m.parentId === id).sort((a, b) => a.orderIndex - b.orderIndex);

      const picked: LearningModule[] = [];
      for (const root of roots) {
        const allKids = childrenOf(root.id);

        if (allKids.length === 0) {
          if (chosen.has(root.id)) picked.push(root);
          continue;
        }

        const pickedKids = allKids.filter((k) => chosen.has(k.id));
        // Ist nur das Elternmodul angehakt, ist das ganze Modul gemeint.
        const kids = pickedKids.length > 0 ? pickedKids : chosen.has(root.id) ? allKids : [];
        if (kids.length > 0) {
          picked.push(Object.assign(new LearningModule(), root, { subModules: kids }));
        }
      }

      if (picked.length) {
        // Quizze aus anderen Lernthemen, die ein gewähltes Dokument einbettet, kommen mit ihm.
        const docs = picked.flatMap((m) => [m, ...((m as any).subModules || [])]).filter((m) => m.type === 'document');
        const known = new Set([...allModules.filter((m) => m.topicId === topic.id).map((m) => m.id)]);
        const extra = docs.length ? await foreignEmbeddedQuizzes({ modules: this.moduleRepo, topics: this.topicRepo }, docs, topic.ownerId, known) : [];
        out.push({ topic, modules: [...picked, ...extra] });
      }
    }

    return out;
  }

  /**
   * Themen im Link, auf die der Eigentümer keinen Zugriff (mehr) hat –
   * weil sie gelöscht wurden oder die Freigabe zurückgezogen wurde.
   * Der Link funktioniert weiter, aber die Lehrkraft soll es merken.
   */
  private async countUnavailable(link: TopicLink): Promise<number> {
    const ids = (link.selection || []).map((s) => s.topicId);
    if (ids.length === 0) return 0;

    const found = await this.topicRepo.find({ where: { id: In(ids) } });
    const linkOwner = await this.groupsService.asUser(link.ownerId);
    const ok = new Set(
      found.filter((t) => this.topicsService.accessLevel(t, linkOwner) !== 'none').map((t) => t.id),
    );
    return ids.filter((id) => !ok.has(id)).length;
  }

  // ---- CRUD ----

  private async own(id: string, user: any): Promise<TopicLink> {
    const link = await this.linkRepo.findOne({ where: { id } });
    if (!link || link.ownerId !== user.userId) throw new NotFoundException('Link nicht gefunden.');
    return link;
  }

  async findAll(user: any, req?: any) {
    const links = await this.linkRepo.find({ where: { ownerId: user.userId } });
    links.sort((a, b) => a.name.localeCompare(b.name, 'de'));
    const classes = await this.classesOf(links);
    const byId = new Map(links.map((l) => [l.id, l]));

    const base = baseUrl(req);
    return Promise.all(
      links.map(async (link) => {
        const resolved = await this.resolveModules(link, { exam: (link.modes || []).includes('exam') });
        return {
          ...this.publicShape(link, classes.get(link.classId || '')),
          ...(onlyHtmlApps(resolved) && !link.modes.includes('exam') ? { modes: ['quiz'] as LinkMode[] } : {}),
          ...this.syncInfo(link, links, byId, classes),
          url: this.urlToken(link, byId) ? `${base}/?l=${this.urlToken(link, byId)}` : null,
          topicCount: resolved.length,
          moduleCount: resolved.reduce((n, r) => n + r.modules.length, 0),
          contents: contentCounts(resolved),
          unavailableTopics: await this.countUnavailable(link),
          usesForeignContent: resolved.some((r) => r.topic.ownerId !== link.ownerId),
        };
      }),
    );
  }

  /**
   * Abgleich mit der Regel. Klassenlink: weicht er ab, wurde er einzeln
   * geändert? Regel: ihre Klassenlinks mit denselben Angaben – danach fragt
   * die App beim Speichern, wer den neuen Stand übernimmt.
   */
  private syncInfo(link: TopicLink, all: TopicLink[], byId: Map<string, TopicLink>, classes: Map<string, StudentClass>) {
    if (link.classId) {
      const rule = link.templateId ? byId.get(link.templateId) : undefined;
      return {
        customized: !!link.customized,
        differsFromRule: !!rule && differsFromRule(link, rule),
        viaQuick: !!this.quickVariant(link, rule),
      };
    }
    return {
      classLinks: all
        .filter((l) => l.templateId === link.id && l.classId)
        .map((l) => ({
          id: l.id,
          className: classes.get(l.classId || '')?.name ?? null,
          active: l.active,
          customized: !!l.customized,
          differs: differsFromRule(l, link),
        }))
        .sort((a, b) => String(a.className).localeCompare(String(b.className), 'de')),
    };
  }

  /** Klassen der Klassenlinks, nach ID. */
  private async classesOf(links: TopicLink[]): Promise<Map<string, StudentClass>> {
    const ids = [...new Set(links.map((l) => l.classId).filter(Boolean))] as string[];
    const out = new Map<string, StudentClass>();
    for (const id of ids) {
      const klasse = await this.classesService.findById(id);
      if (klasse) out.set(id, klasse);
    }
    return out;
  }

  /** Passwort niemals zurückgeben – nur, ob eines gesetzt ist. */
  private publicShape(link: TopicLink, klasse?: StudentClass | null) {
    const { accessPassword, contestHostToken: _host, examToken, ...rest } = link;
    return {
      ...rest,
      hasPassword: !!accessPassword,
      hasExamLink: !!examToken,
      // Link ohne Klasse: Jeder mit dem Link kommt hinein, ohne Anmeldung.
      anonymousLink: !link.classId && !!(link.token || examToken || _host),
      isQuick: isQuickRule(link),
      className: klasse?.name ?? null,
      schoolYear: klasse?.schoolYear ?? null,
      contestSettings: contestSettingsOf(link),
    };
  }

  async findOne(id: string, user: any, req?: any) {
    const link = await this.own(id, user);
    const resolved = await this.resolveModules(link, { exam: (link.modes || []).includes('exam') });
    // Für den Abgleich: die Regel bzw. die Klassenlinks dieser Regel.
    const related = await this.linkRepo.find({
      where: link.classId ? { id: link.templateId || '-', ownerId: user.userId } : { templateId: link.id, ownerId: user.userId },
    });
    const all = [link, ...related];
    const byId = new Map(all.map((l) => [l.id, l]));
    return {
      ...this.publicShape(link, await this.classesService.findById(link.classId)),
      ...this.syncInfo(link, all, byId, await this.classesOf(all)),
      url: this.urlToken(link, byId) ? `${baseUrl(req)}/?l=${this.urlToken(link, byId)}` : null,
      topicCount: resolved.length,
      moduleCount: resolved.reduce((n, r) => n + r.modules.length, 0),
      contents: contentCounts(resolved),
      unavailableTopics: await this.countUnavailable(link),
      usesForeignContent: resolved.some((r) => r.topic.ownerId !== link.ownerId),
    };
  }

  async create(user: any, body: any, req?: any) {
    const name = (body?.name || '').trim();
    if (!name) throw new BadRequestException('Der Link braucht einen Namen, z. B. "TG12 Informatik Arduino".');

    const link = this.linkRepo.create({
      id: crypto.randomUUID(),
      name,
      ownerId: user.userId,
      // Eine neue Freigabe ist eine Regel; Links gibt es erst als Klassenlink.
      token: null,
      active: body?.active !== false,
      modes: this.cleanModes(body?.modes),
      selection: await this.cleanSelection(user, body?.selection),
      accessPassword: (body?.accessPassword || '').trim() || null,
      singleAttempt: !!body?.singleAttempt,
      tagIds: await this.tagsService.sanitizeIds(user, body?.tagIds),
      companionSettings: this.companionService.cleanLinkSettings(body?.companionSettings),
      contestSettings: this.cleanContestSettings(body?.contestSettings),
    });
    await this.linkRepo.save(link);
    return this.findOne(link.id, user, req);
  }

  /**
   * 📝 im Klassennotizbuch: der Link der Klassenarbeit dieser Klasse für ein Dokument (bzw. ein
   * gesperrtes Modul). Gibt es schon einen, der genau dieses Modul enthält, ist es der; sonst
   * entsteht einer – für Schüler noch aus (hiddenFromStudents) und mit nur einem Durchlauf.
   */
  async examLinkForClass(user: any, classId: string, topicId: string, moduleId: string): Promise<TopicLink> {
    await this.classesService.ownedClass(classId, user);
    const mod = moduleId ? await this.moduleRepo.findOne({ where: { id: moduleId, topicId } }) : null;
    if (!mod) throw new NotFoundException('Modul nicht gefunden.');
    const existing = (await this.linkRepo.find({ where: { ownerId: user.userId, classId } }))
      .find((l) => (l.modes || []).includes('exam') && (l.selection || []).some((e) => e.topicId === topicId && !e.all && (e.moduleIds || []).includes(moduleId)));
    if (existing) return existing;
    const selection = await this.cleanSelection(user, [{ topicId, all: false, moduleIds: [moduleId] }]);
    if (!selection.some((e) => (e.moduleIds || []).includes(moduleId))) throw new BadRequestException('Auf dieses Modul hast du keinen Zugriff.');
    const link = this.linkRepo.create({
      id: crypto.randomUUID(),
      name: mod.title || 'Klassenarbeit',
      ownerId: user.userId,
      classId,
      token: null,
      examToken: null,
      active: true,
      modes: ['exam'],
      selection,
      accessPassword: null,
      singleAttempt: true,
      hiddenFromStudents: true,
    });
    return this.linkRepo.save(link);
  }

  /** Inhalt laufender Klassenarbeiten der Klasse dieses Links: ganze Lernthemen und einzelne Module. */
  async runningExamContent(link: TopicLink): Promise<{ topics: Set<string>; modules: Set<string> } | null> {
    const running = (await this.linkRepo.find({ where: { classId: link.classId!, ownerId: link.ownerId } }))
      .filter((l) => l.id !== link.id && l.active && !!l.examToken && !l.hiddenFromStudents && (l.modes || []).includes('exam'));
    if (!running.length) return null;
    const topics = new Set<string>();
    const modules = new Set<string>();
    for (const l of running) for (const e of l.selection || []) {
      if (e.all) topics.add(e.topicId);
      else for (const id of e.moduleIds || []) modules.add(id);
    }
    return { topics, modules };
  }

  /**
   * 📝 Ganzes Lernthema (bzw. alle Lernthemen eines Abschnitts/Bereichs) als Klassenarbeit einer Klasse.
   * Gibt es schon einen Link der Klassenarbeit mit genau diesen Lernthemen, ist es der; sonst entsteht
   * einer – für Schüler noch aus und mit nur einem Durchlauf, wie bei einem einzelnen Dokument.
   */
  async examLinkForTopics(user: any, classId: string, name: string, topicIds: string[]): Promise<TopicLink> {
    await this.classesService.ownedClass(classId, user);
    const ids = [...new Set(topicIds.map(String).filter(Boolean))];
    if (!ids.length) throw new BadRequestException('Hier gibt es kein Lernthema für eine Klassenarbeit.');
    const key = (sel: LinkTopicSelection[]) => sel.filter((e) => e.all).map((e) => e.topicId).sort().join('|');
    const existing = (await this.linkRepo.find({ where: { ownerId: user.userId, classId } }))
      .find((l) => (l.modes || []).includes('exam') && (l.selection || []).every((e) => e.all) && key(l.selection || []) === [...ids].sort().join('|'));
    if (existing) return existing;
    const selection = await this.cleanSelection(user, ids.map((topicId) => ({ topicId, all: true })));
    const link = this.linkRepo.create({
      id: crypto.randomUUID(),
      name: name || 'Klassenarbeit',
      ownerId: user.userId,
      classId,
      token: null,
      examToken: null,
      active: true,
      modes: ['exam'],
      selection,
      accessPassword: null,
      singleAttempt: true,
      hiddenFromStudents: true,
    });
    return this.linkRepo.save(link);
  }

  /** ●/○ einer Klassenarbeit im Klassennotizbuch: für Schüler sichtbar (mit aktivem Link) oder nicht. */
  async setExamVisible(user: any, id: string, visible: boolean) {
    const link = await this.own(id, user);
    if (!(link.modes || []).includes('exam') || !link.classId) throw new BadRequestException('Das ist kein Link einer Klassenarbeit für eine Klasse.');
    link.hiddenFromStudents = !visible;
    // Mit ● ist sie ausgegeben: Die Schüler kommen übers Klassennotizbuch hinein, auch ohne dass
    // je „📝 Link & QR“ geöffnet wurde (vorher sahen sie sie dann nicht).
    if (visible && !link.examToken) link.examToken = crypto.randomBytes(12).toString('base64url');
    await this.linkRepo.save(link);
    return { success: true, visible };
  }

  /** 🚫 Einzelne Schüler von der Klassenarbeit einer Klasse ausschließen (z. B. krank – schreiben später nach). */
  async setExamBlocked(user: any, id: string, studentIds: unknown) {
    const link = await this.own(id, user);
    if (!(link.modes || []).includes('exam') || !link.classId) throw new BadRequestException('Das ist kein Link einer Klassenarbeit für eine Klasse.');
    const ids = Array.isArray(studentIds) ? [...new Set(studentIds.map(String).filter(Boolean))] : [];
    link.blockedStudentIds = ids.length ? ids : null;
    await this.linkRepo.save(link);
    return { success: true, blockedStudentIds: ids };
  }

  async update(id: string, user: any, body: any, req?: any) {
    const link = await this.own(id, user);
    const before = syncedState(link);

    if (body?.name !== undefined) {
      const name = String(body.name).trim();
      if (!name) throw new BadRequestException('Der Link braucht einen Namen.');
      link.name = name;
    }
    if (body?.modes !== undefined) link.modes = this.cleanModes(body.modes);
    if (body?.selection !== undefined) link.selection = await this.cleanSelection(user, body.selection);
    if (body?.active !== undefined) link.active = !!body.active;
    if (body?.singleAttempt !== undefined) link.singleAttempt = !!body.singleAttempt;
    if (body?.tagIds !== undefined) link.tagIds = await this.tagsService.sanitizeIds(user, body.tagIds);
    if (body?.companionSettings !== undefined) {
      link.companionSettings = this.companionService.cleanLinkSettings(body.companionSettings);
    }
    if (body?.contestSettings !== undefined) link.contestSettings = this.cleanContestSettings(body.contestSettings);
    // 'ink' / 'normal' bewusst gewählt, null = Standard (Quick-Link: ✍️ Stift-Editor, sonst normal).
    const view = (v: any) => (v === 'ink' || v === 'normal' ? v : null);
    if (body?.startView !== undefined) link.startView = view(body.startView);
    if (body?.examStartView !== undefined) link.examStartView = view(body.examStartView);
    // Leerer String löscht das Passwort, `undefined` lässt es unangetastet.
    if (body?.accessPassword !== undefined) {
      link.accessPassword = String(body.accessPassword).trim() || null;
    }
    // Ein Klassenlink, der hier selbst geändert wird, gilt als einzeln
    // angepasst – Aktivieren/Deaktivieren zählt nicht dazu.
    if (link.classId && syncedState(link) !== before) link.customized = true;

    await this.linkRepo.save(link);
    return this.findOne(id, user, req);
  }

  /**
   * Stand einer Regel in ihre Klassenlinks übernehmen: `classLinkIds` wählt
   * aus, ohne Angabe gilt für alle. Tokens, Aktivierung und Ergebnisse
   * bleiben je Klasse.
   */
  async syncClassLinks(ruleId: string, user: any, classLinkIds?: string[]) {
    const rule = await this.own(ruleId, user);
    if (rule.classId) throw new BadRequestException('Das ist ein Klassenlink, keine Freigabe.');
    let targets = await this.linkRepo.find({ where: { ownerId: user.userId, templateId: rule.id } });
    targets = targets.filter((l) => l.classId);
    if (Array.isArray(classLinkIds)) {
      const wanted = new Set(classLinkIds.map(String));
      targets = targets.filter((l) => wanted.has(l.id));
    }
    for (const l of targets) applyRule(l, rule);
    if (targets.length) await this.linkRepo.save(targets);
    return { success: true, updated: targets.length };
  }

  async remove(id: string, user: any) {
    const link = await this.own(id, user);
    await this.linkRepo.remove(link);
    return { success: true };
  }

  /**
   * Link zum Versenden: URL und QR-Code. `regenerate` entwertet den alten.
   * `access` wählt den Übungslink oder den eigenen Link der Klassenarbeit.
   */
  async share(id: string, user: any, regenerate = false, req?: any, access: LinkAccess = 'practice') {
    const link = await this.own(id, user);
    if (access === 'exam' && !link.modes.includes('exam')) {
      throw new BadRequestException('Für diese Freigabe ist die Klassenarbeit nicht eingeschaltet.');
    }
    const field = access === 'exam' ? 'examToken' : 'token';
    // Quick-Link und seine Klassen-Varianten: neu gibt es nur über Zurückziehen und Erstellen.
    const rule = link.classId && link.templateId ? await this.linkRepo.findOne({ where: { id: link.templateId } }) : null;
    const variant = access === 'practice' ? this.quickVariant(link, rule) : null;
    const quick = access === 'practice' && isQuickRule(link);
    if (regenerate && (variant || quick)) throw new BadRequestException(QUICK_MANAGED);
    if (quick && !link.token) throw new BadRequestException('Der Quick-Link ist zurückgezogen – bitte neu erstellen.');
    if (!variant) {
      if (!link[field] || regenerate) link[field] = crypto.randomBytes(12).toString('base64url');
    }
    link.lastSharedAt = new Date();
    await this.linkRepo.save(link);
    const token = variant || (link[field] as string);
    const url = `${baseUrl(req)}/?l=${token}`;
    const resolved = await this.resolveModules(link, { exam: (link.modes || []).includes('exam') });
    return {
      token,
      access,
      url,
      qrSvg: await renderQr(url),
      linkId: link.id,
      name: link.name,
      className: (await this.classesService.findById(link.classId))?.name ?? null,
      active: link.active,
      modes: effectiveModes(link, access, resolved),
      moduleCount: resolved.reduce((n, r) => n + r.modules.length, 0),
      contents: contentCounts(resolved),
      viaQuick: !!variant,
      quick: quick ? await this.quickInfo(link) : null,
      startView: access === 'exam'
        ? resolveStartView(link.examStartView, false)
        : resolveStartView(variant ? rule?.startView : link.startView, quick || !!variant),
    };
  }

  /**
   * Quiz-Arena: Leitungs-Link (für die Lehrkraft, z. B. am Beamer) und
   * Schüler-Link mit QR-Code. `regenerate` entwertet den alten Leitungs-Link.
   */
  async contestShare(id: string, user: any, regenerate = false, req?: any) {
    const link = await this.own(id, user);
    if (!link.modes.includes('contest')) {
      throw new BadRequestException('Für diese Freigabe ist die Quiz-Arena nicht eingeschaltet.');
    }
    if (!link.contestHostToken || regenerate) link.contestHostToken = crypto.randomBytes(18).toString('base64url');
    // Über den Quick-Link: Schüler kommen über seine Variante mit dieser Klasse.
    const join = await this.practiceToken(link);
    if (!join) link.token = crypto.randomBytes(12).toString('base64url');
    link.lastSharedAt = new Date();
    await this.linkRepo.save(link);
    const base = baseUrl(req);
    const joinUrl = `${base}/?l=${join || link.token}&m=contest`;
    return {
      name: link.name,
      active: link.active,
      hostUrl: `${base}/?wh=${link.contestHostToken}`,
      joinUrl,
      qrSvg: await renderQr(joinUrl),
    };
  }

  // ---- Quick-Link ----

  /**
   * Variante des Quick-Links für diesen Klassenlink (`<token>.<klasse>`) –
   * solange die Regel ein Quick-Link mit Token ist und die Klasse ausgewählt hat.
   */
  private quickVariant(link: TopicLink, rule: TopicLink | null | undefined): string | null {
    if (!link.classId || !rule || rule.id !== link.templateId || !isQuickRule(rule) || !rule.token) return null;
    return (rule.classIds || []).includes(link.classId) ? quickToken(rule.token, link.classId) : null;
  }

  /** Token in der Adresse: Variante des Quick-Links, sonst der eigene. */
  private urlToken(link: TopicLink, byId: Map<string, TopicLink>): string | null {
    return this.quickVariant(link, link.templateId ? byId.get(link.templateId) : null) || link.token;
  }

  /**
   * Startansicht (✍️ Stift-Editor oder normal) für Übung bzw. Klassenarbeit: eigene, sonst die der Regel
   * (Varianten des Quick-Links, Klassenlinks einer Freigabe).
   */
  async startViewOf(link: TopicLink, exam = false): Promise<'ink' | null> {
    const field = exam ? 'examStartView' : 'startView';
    const rule = link.templateId ? await this.linkRepo.findOne({ where: { id: link.templateId } }) : null;
    const own = link[field] || (rule ? rule[field] : null);
    // Quick-Link (oder seine Variante mit Klasse): Standard ist der Stift-Editor.
    const quick = !exam && (isQuickRule(link) || (!!rule && isQuickRule(rule)));
    return resolveStartView(own, quick) === 'ink' ? 'ink' : null;
  }


  /** Schüler-Token eines Links, wie er in Adressen steht (Variante oder eigener). */
  async practiceToken(link: TopicLink): Promise<string | null> {
    const rule = link.classId && link.templateId ? await this.linkRepo.findOne({ where: { id: link.templateId } }) : null;
    return this.quickVariant(link, rule) || link.token;
  }

  /** Klassen eines Quick-Links, aus denen Schüler wählen – nur die des aktuellen Schuljahrs. */
  async quickClasses(rule: TopicLink): Promise<StudentClass[]> {
    const year = await this.classesService.currentSchoolYear();
    const out: StudentClass[] = [];
    for (const id of rule.classIds || []) {
      const klasse = await this.classesService.findById(id);
      if (klasse && klasse.ownerId === rule.ownerId && klasse.schoolYear === year) out.push(klasse);
    }
    return out.sort((a, b) => a.name.localeCompare(b.name, 'de', { numeric: true }));
  }

  private async quickInfo(rule: TopicLink) {
    return {
      topicId: rule.quickTopicId,
      nodeId: rule.quickNodeId,
      classes: (await this.quickClasses(rule)).map((c) => ({ id: c.id, name: c.name })),
    };
  }

  /**
   * Klasse einer Variante `<quick>.<klasse>`: die Klasse selbst oder – nach
   * Schuljahreswechseln – ihr Nachfolger, der jetzt ausgewählt ist. So gelten
   * gedruckte Codes über Jahre. `dropped`: Die Klasse (bzw. ein Nachfolger)
   * wurde aufgegeben, der Link ist erloschen. `null`: nicht (mehr) ausgewählt.
   */
  private async quickClassOf(rule: TopicLink, classId: string): Promise<string | 'dropped' | null> {
    const chosen = rule.classIds || [];
    let id: string | null = classId;
    for (let step = 0; id && step < 30; step++) {
      if (chosen.includes(id)) return id;
      const klasse = await this.classesService.findById(id);
      if (!klasse || klasse.ownerId !== rule.ownerId) return null;
      if (klasse.rolledOver === 'dropped') return 'dropped';
      id = (await this.classesService.successorOf(id, rule.ownerId))?.id ?? null;
    }
    return null;
  }

  /** Variante eines Quick-Links, deren Klasse aufgegeben wurde – erloschen. */
  async isDroppedVariant(value: string): Promise<boolean> {
    const parts = splitQuickToken(value || '');
    if (!parts) return false;
    const rule = await this.linkRepo.findOne({ where: { token: parts.token } });
    return isQuickRule(rule) && (await this.quickClassOf(rule!, parts.classId)) === 'dropped';
  }

  /**
   * Schlüssel aus einer Schüler-Adresse → Link. `<quick>.<klasse>` führt zum
   * Klassenlink dieser Klasse bzw. ihres Nachfolgers (beim ersten Mal
   * angelegt); ist keine davon ausgewählt, gilt der Schlüssel als unbekannt.
   * `quick` ist dann die Regel dahinter – ist sie deaktiviert, ruhen auch
   * ihre Varianten.
   */
  async linkOfToken(value: string): Promise<{ link: TopicLink; access: LinkAccess; quick?: TopicLink } | null> {
    if (!value) return null;
    const parts = splitQuickToken(value);
    if (parts) {
      const rule = await this.linkRepo.findOne({ where: { token: parts.token } });
      if (!isQuickRule(rule)) return null;
      const classId = await this.quickClassOf(rule!, parts.classId);
      if (!classId || classId === 'dropped') return null;
      let link = await this.linkRepo.findOne({ where: { ownerId: rule!.ownerId, templateId: rule!.id, classId } });
      if (!link) link = await this.linkRepo.save(this.copyForClass(rule!, classId));
      return { link, access: 'practice', quick: rule! };
    }
    const practice = await this.linkRepo.findOne({ where: { token: value } });
    if (practice) return { link: practice, access: 'practice' };
    const exam = await this.linkRepo.findOne({ where: { examToken: value } });
    return exam ? { link: exam, access: 'exam' } : null;
  }

  /** Quick-Link eines Lernthemas bzw. Knotens – `null`, solange keiner erstellt ist. */
  async getQuick(user: any, where: { topicId?: string; nodeId?: string }, req?: any) {
    const rule = await this.findQuickRule(user, where);
    if (!rule?.token) return { exists: false, classIds: rule?.classIds || [] };
    return { exists: true, ...(await this.findOne(rule.id, user, req)), quick: await this.quickInfo(rule) };
  }

  private findQuickRule(user: any, where: { topicId?: string; nodeId?: string }) {
    if (where.topicId) return this.linkRepo.findOne({ where: { ownerId: user.userId, quickTopicId: where.topicId, classId: IsNull() } });
    if (where.nodeId) return this.linkRepo.findOne({ where: { ownerId: user.userId, quickNodeId: where.nodeId, classId: IsNull() } });
    return Promise.resolve(null);
  }

  /** Quick-Link eines Lernthemas erstellen oder seine Klassen anpassen. */
  async saveQuickForTopic(topicId: string, classIds: unknown, user: any, req?: any) {
    const rule = await this.topicsService.ensureQuickRule(topicId, user);
    return this.saveQuick(rule, classIds, user, req);
  }

  /**
   * Quick-Link eines Notebook-Knotens: Inhalt folgt dem Knoten (wie beim
   * Klassenlink über den Knoten) – auch in den Klassenlinks der Auswahl.
   */
  async saveQuickForNode(node: { id: string; title: string }, topicIds: string[], classIds: unknown, user: any, req?: any) {
    const rule = await this.nodeRule(node, topicIds, user);
    const chosen = await this.cleanClassIds(classIds, user);
    const existing = (await this.linkRepo.find({ where: { ownerId: user.userId, templateId: rule.id } }))
      .filter((l) => l.classId && chosen.includes(l.classId));
    for (const l of existing) { l.selection = rule.selection; l.name = rule.name; }
    if (existing.length) await this.linkRepo.save(existing);
    return this.saveQuick(rule, chosen, user, req);
  }

  /**
   * Token (falls noch keiner) und Klassenauswahl setzen; je gewählter Klasse
   * gibt es danach ihren Klassenlink. Abgewählte Klassen behalten ihn als
   * gewöhnlichen Klassenlink – samt Ergebnissen.
   */
  private async saveQuick(rule: TopicLink, classIds: unknown, user: any, req?: any) {
    rule.classIds = await this.cleanClassIds(classIds, user);
    if (!rule.token) rule.token = crypto.randomBytes(12).toString('base64url');
    rule.lastSharedAt = new Date();
    await this.linkRepo.save(rule);
    for (const id of rule.classIds) {
      const has = await this.linkRepo.findOne({ where: { ownerId: user.userId, templateId: rule.id, classId: id } });
      if (!has) await this.linkRepo.save(this.copyForClass(rule, id));
    }
    return this.getQuick(user, { topicId: rule.quickTopicId || undefined, nodeId: rule.quickNodeId || undefined }, req);
  }

  /** Nur eigene Klassen, jede einmal. */
  private async cleanClassIds(classIds: unknown, user: any): Promise<string[]> {
    const out: string[] = [];
    for (const id of Array.isArray(classIds) ? classIds.map(String) : []) {
      if (out.includes(id)) continue;
      const klasse = await this.classesService.findById(id);
      if (klasse && klasse.ownerId === user.userId) out.push(id);
    }
    return out;
  }

  // ---- Klassenlinks ----

  /** Neuer Klassenlink als Kopie der Regel – ohne Tokens, die kommen beim Verteilen. */
  private copyForClass(rule: TopicLink, classId: string): TopicLink {
    return this.linkRepo.create({
      id: crypto.randomUUID(),
      name: rule.name,
      ownerId: rule.ownerId,
      token: null,
      examToken: null,
      contestHostToken: null,
      active: true,
      modes: rule.modes,
      selection: rule.selection,
      accessPassword: rule.accessPassword,
      singleAttempt: rule.singleAttempt,
      tagIds: rule.tagIds,
      companionSettings: rule.companionSettings,
      contestSettings: rule.contestSettings,
      classId,
      templateId: rule.id,
      quickTopicId: null,
      lastSharedAt: new Date(),
    });
  }

  /**
   * Klassenlink aus einer Regel: eine Kopie mit Klasse und eigenem Token.
   * Je Regel und Klasse gibt es höchstens einen – ein zweiter Aufruf liefert
   * den vorhandenen, damit nicht bei jedem Zeigen ein neuer QR-Code entsteht.
   *
   * `adoptTokens` übergibt die alten Tokens einer Regel aus der Zeit vor den
   * Klassen an den Klassenlink: Ausgeteilte QR-Codes bleiben gültig, ihre
   * Ergebnisse landen ab jetzt unter der Klasse.
   */
  async classLink(ruleId: string, classId: string, user: any, adoptTokens = false, req?: any) {
    const rule = await this.own(ruleId, user);
    if (rule.classId) throw new BadRequestException('Das ist schon ein Klassenlink.');
    const klasse = await this.classesService.ownedClass(classId, user);

    let link = await this.linkRepo.findOne({ where: { ownerId: user.userId, templateId: rule.id, classId: klasse.id } });
    if (!link) link = this.copyForClass(rule, klasse.id);
    if (adoptTokens) {
      if (isQuickRule(rule)) throw new BadRequestException(QUICK_MANAGED);
      // Erst die Regel freigeben – die Tokens sind eindeutig.
      const tokens = { token: rule.token, examToken: rule.examToken, contestHostToken: rule.contestHostToken };
      rule.token = null;
      rule.examToken = null;
      rule.contestHostToken = null;
      await this.linkRepo.save(rule);
      for (const [key, value] of Object.entries(tokens)) if (value) (link as any)[key] = value;
    }
    link.lastSharedAt = new Date();
    await this.linkRepo.save(link);
    return this.findOne(link.id, user, req);
  }

  /** Klassenlink über den Quick-Link-Knopf eines Lernthemas. */
  async classLinkForTopic(topicId: string, classId: string, user: any, req?: any) {
    const rule = await this.topicsService.ensureQuickRule(topicId, user, { forClassbook: true });
    return this.classLink(rule.id, classId, user, false, req);
  }

  /**
   * Klassenlinks über den Quick-Link eines Notebook-Knotens: eine Regel mit
   * allen Lernthemen darin (Quiz, Lernbegleitung, Quiz-Arena), je Knoten
   * genau eine. Ihr Inhalt folgt dem Knoten – bei jedem Aufruf wird die
   * Auswahl neu gesetzt, auch im vorhandenen Klassenlink derselben Klasse.
   */
  async classLinkForNode(node: { id: string; title: string }, topicIds: string[], classId: string, user: any, req?: any) {
    const rule = await this.nodeRule(node, topicIds, user);
    const existing = await this.linkRepo.findOne({ where: { ownerId: user.userId, templateId: rule.id, classId } });
    if (existing) {
      existing.selection = rule.selection;
      existing.name = node.title;
      await this.linkRepo.save(existing);
    }
    return this.classLink(rule.id, classId, user, false, req);
  }

  /** Regel des Knotens (je Knoten genau eine), Auswahl und Name auf dem Stand des Knotens. */
  private async nodeRule(node: { id: string; title: string }, topicIds: string[], user: any): Promise<TopicLink> {
    if (!topicIds.length) throw new BadRequestException('Darin ist kein Lernthema, das sich freigeben lässt.');
    const selection = topicIds.map((topicId) => ({ topicId, all: true }));
    let rule = await this.linkRepo.findOne({ where: { ownerId: user.userId, quickNodeId: node.id, classId: IsNull() } });
    if (!rule) {
      rule = this.linkRepo.create({
        id: crypto.randomUUID(),
        ownerId: user.userId,
        token: null,
        active: true,
        modes: ['quiz', 'companion', 'contest'],
        accessPassword: null,
        singleAttempt: false,
        tagIds: [],
        companionSettings: null,
        contestSettings: null,
        quickTopicId: null,
        quickNodeId: node.id,
      });
    }
    rule.name = node.title;
    rule.selection = selection;
    return this.linkRepo.save(rule);
  }

  /**
   * Gesperrte Elternmodule der Lernthemen für diesen Link, für die Inhaltsübersicht der Lehrkraft.
   * Schüler bekommen sie nie darüber.
   */
  async lockedOf(link: TopicLink, topicIds: string[]) {
    if (!topicIds.length) return [];
    const owner = await this.groupsService.asUser(link.ownerId);
    const found = await this.topicRepo.find({ where: { id: In(topicIds) } });
    const topics = found.filter((t) => this.topicsService.accessLevel(t, owner) !== 'none');
    const all = topics.length ? await this.moduleRepo.find({ where: { topicId: In(topics.map((t) => t.id)) }, order: { orderIndex: 'ASC' } }) : [];
    return topics.map((topic) => {
      const visible = this.topicsService.visibleModules(topic, all.filter((m) => m.topicId === topic.id), owner).filter((m) => !isRemovedUnit(m));
      const ownerLink = topic.ownerId === link.ownerId;
      const locked = lockedModuleIds(topic, visible, ownerLink);
      const stillLocked = lockedModuleIds(topic, visible, ownerLink, undefined, new Set(link.releasedModuleIds || []));
      return {
        topic,
        ownerLink,
        modules: visible.filter((m) => !m.parentId && locked.has(m.id)).map((m) => ({
          id: m.id, title: m.title || '', type: m.type, releasedHere: !stillLocked.has(m.id),
          // Klassenarbeit (Dokument dieser Art): im Klassennotizbuch mit eigenem Link, ●/○ und 🧪.
          isExam: m.type === 'document' && contentOf(m).kind === 'klassenarbeit',
        })),
      };
    });
  }

  /** Token entwerten, ohne den Link zu löschen. */
  async revoke(id: string, user: any, access: LinkAccess = 'practice') {
    const link = await this.own(id, user);
    if (access === 'exam') link.examToken = null;
    else {
      link.token = null;
      // Anonym hängt die Quiz-Arena am selben Link.
      if (!link.classId) link.contestHostToken = null;
    }
    await this.linkRepo.save(link);
    return { success: true };
  }
}
