import { Entity, Column, Index } from 'typeorm';
import { BaseEntity } from './base.entity';

/**
 * Abfragemodi, die ein Link freischalten kann. `companion` ist die
 * Lernbegleitung (Eule mit Kommentaren, Lernpunkten, Joker und Zeitstrafe),
 * `contest` die Quiz-Arena mit Wartebereich und Siegertreppchen.
 */
export type LinkMode = 'quiz' | 'exam' | 'learn' | 'companion' | 'contest';

/**
 * Lernbegleitung: Abweichungen dieses Links von den Vorgaben der Lehrkraft
 * bzw. der Schule. `null` oder fehlend heißt: Vorgabe übernehmen.
 */
export interface LinkCompanionSettings {
  jokerMax?: number | null;
  penaltyStart?: number | null;
  penaltyMax?: number | null;
  /** Versuche nach der ersten Denkpause bis zur Lösung (0 = nie). */
  revealAfter?: number | null;
}

/** Quiz-Arena: Punkte und Zeit je Aufgabe. */
export interface LinkContestSettings {
  /** Höchstpunktzahl je Aufgabe (richtig und sofort beantwortet). */
  maxPoints: number;
  /** Zeit je Aufgabe in Sekunden, wenn für die Aufgabe nichts eigenes gilt. */
  defaultSeconds: number;
  /** Eigene Zeit je Aufgabe: Modul-ID → Sekunden. */
  seconds: Record<string, number>;
  /** Tusch bei der Siegerehrung. */
  sound: boolean;
}

/**
 * Auswahl eines Themas innerhalb eines Links.
 *
 * `all` bedeutet "ganzes Thema": später ergänzte Module sind automatisch
 * dabei. Sonst zählt `moduleIds` – dort stehen Module *und* Submodule
 * gemischt, denn beide sind LearningModule-Zeilen.
 */
export interface LinkTopicSelection {
  topicId: string;
  all: boolean;
  moduleIds?: string[];
}

/**
 * Themen-Link: ein benannter Zugang für Schüler, z. B. "TG12 Informatik
 * Arduino". Er bündelt eine beliebige Auswahl aus den Themen der Lehrkraft
 * und legt fest, in welchen Modi gearbeitet werden darf.
 *
 * Der Link löst den früheren globalen Prüfungsmodus ab: Ob eine Gruppe eine
 * Klassenarbeit schreibt oder übt, hängt jetzt am Link, nicht am Konto der
 * Lehrkraft.
 */
@Entity('topic_links')
export class TopicLink extends BaseEntity {
  @Column()
  name: string;

  @Column()
  ownerId: string;

  /**
   * Zugangstoken für `/?l=<token>`. Wie beim Quick-Link gilt: Der Link ist
   * der Schlüssel. Über "neu erzeugen" lässt er sich jederzeit entwerten.
   */
  @Index({ unique: true })
  @Column({ type: 'varchar', nullable: true })
  token: string | null;

  /**
   * Eigener Zugang zur Klassenarbeit (`/?l=<examToken>`). Getrennt vom
   * Übungslink, damit niemand mit dem Übungslink die Klassenarbeit öffnet –
   * und damit sie sich unabhängig zurückziehen lässt.
   */
  @Index({ unique: true })
  @Column({ type: 'varchar', nullable: true })
  examToken: string | null;

  /** Deaktivierte Links bleiben erhalten, weisen Schüler aber ab. */
  @Column({ default: true })
  active: boolean;

  /**
   * Erlaubte Modi. Ist genau einer gesetzt, startet der Link direkt hinein;
   * bei mehreren wählt der Schüler nach der Namenseingabe.
   */
  @Column('simple-json')
  modes: LinkMode[];

  @Column('simple-json')
  selection: LinkTopicSelection[];

  /** Gesperrte Module (🔒, Klassenarbeits-Dokumente), die diese Klasse trotzdem sieht: 🔓 im Klassennotizbuch. */
  @Column('simple-json', { nullable: true })
  releasedModuleIds: string[] | null;

  /** Dokumente, deren Lösungen die Schüler dieses Links sehen dürfen (je Klasse, 💡 im Klassennotizbuch). */
  @Column('simple-json', { nullable: true })
  solutionModuleIds: string[] | null;

  /** Optionales Passwort, zusätzlich zur Namenseingabe. */
  @Column({ type: 'varchar', nullable: true })
  accessPassword: string | null;

  /**
   * Nur für die Klassenarbeit: Pro Schülername ist ein Durchlauf erlaubt.
   * Ein zweiter Versuch wird abgewiesen. Das ist eine Hürde, keine
   * fälschungssichere Sperre – der Name kommt schließlich vom Schüler.
   */
  @Column({ default: false })
  singleAttempt: boolean;

  /**
   * Link der Klassenarbeit einer Klasse, im Klassennotizbuch noch aus (○): Schüler sehen sie
   * nicht und können sie nicht starten, auch nicht mit dem Link. Die Lehrkraft probiert sie
   * als 🧪 Testschüler aus (Vorschau). Im Klassennotizbuch angelegt beginnt ein Link so;
   * ältere Links (über die Schülerfreigaben) stehen auf false und bleiben, wie sie waren.
   */
  @Column({ default: false })
  hiddenFromStudents: boolean;

  /**
   * Klassenarbeit einer Klasse: Schüler, die sie (noch) nicht sehen und nicht starten dürfen,
   * z. B. krank am Termin – Nachschreiben später durch Entsperren. Ihr übriges Klassennotizbuch bleibt.
   */
  @Column('simple-json', { nullable: true })
  blockedStudentIds: string[] | null;

  @Column('simple-json', { nullable: true })
  tagIds: string[] | null;

  @Column('simple-json', { nullable: true })
  companionSettings: LinkCompanionSettings | null;

  @Column('simple-json', { nullable: true })
  contestSettings: LinkContestSettings | null;

  /**
   * Schlüssel für die Leitung der Quiz-Arena (`/?wh=<token>`). Getrennt vom
   * Schüler-Token, sonst könnte jeder Schüler die Quiz-Arena starten. Bleibt
   * stabil, damit eine gespeicherte Startdatei immer wieder funktioniert.
   */
  @Index({ unique: true })
  @Column({ type: 'varchar', nullable: true })
  contestHostToken: string | null;

  /**
   * Klassenlink: die Klasse, für die dieser Link ausgegeben wurde. Ohne
   * Klasse ist die Freigabe eine *Regel* – sie beschreibt Inhalte und Modi,
   * verteilt wird sie aber erst als Klassenlink (Kopie mit `classId`).
   * Ergebnisse über einen Klassenlink landen unter ihrer Klasse.
   *
   * Regeln aus der Zeit vor den Klassen können noch einen Token haben.
   * Er bleibt gültig, damit ausgeteilte QR-Codes weiter funktionieren;
   * Ergebnisse darüber stehen unter "ohne Klasse".
   */
  @Index()
  @Column({ type: 'varchar', nullable: true })
  classId: string | null;

  /** Klassenlink: die Regel, aus der er erzeugt wurde. Je Regel und Klasse gibt es höchstens einen. */
  @Column({ type: 'varchar', nullable: true })
  templateId: string | null;

  /**
   * Klassenlink: einzeln bearbeitet (Inhalte, Modi, Passwort …). Beim
   * Nachziehen einer geänderten Regel ist er dann nicht vorausgewählt.
   * Übernimmt er den Stand der Regel, ist er wieder ein gewöhnlicher Klassenlink.
   */
  @Column({ default: false })
  customized: boolean;

  /** Regel, die der Quick-Link-Knopf eines Lernthemas angelegt hat. */
  @Column({ type: 'varchar', nullable: true })
  quickTopicId: string | null;

  /** Regel, die der Quick-Link eines Notebook-Knotens (Book, Bereich, Abschnitt) angelegt hat. */
  @Column({ type: 'varchar', nullable: true })
  quickNodeId: string | null;

  /**
   * Quick-Link (Regel mit `quickTopicId`/`quickNodeId` und Token): Klassen,
   * aus denen Schüler nach dem Öffnen wählen (links/quick-token.ts). Je Klasse
   * steht dahinter ihr Klassenlink. Leer: ohne Klasse wie früher.
   */
  @Column('simple-json', { nullable: true })
  classIds: string[] | null;

  /** Zuletzt als Link oder QR-Code abgerufen – die Klassenübersicht zeigt den neuesten oben. */
  @Column({ type: 'datetime', nullable: true })
  lastSharedAt: Date | null;

  /**
   * Startansicht der Dokumente über den Übungslink: 'ink' öffnet das erste Dokument gleich im ✍️ Stift-Editor
   * (umschaltbar zur normalen Ansicht), null = normale Ansicht. Varianten des Quick-Links folgen ihrer Regel.
   */
  @Column({ type: 'varchar', nullable: true })
  startView: string | null;

  /** Dasselbe für den eigenen Link der Klassenarbeit. */
  @Column({ type: 'varchar', nullable: true })
  examStartView: string | null;
}
