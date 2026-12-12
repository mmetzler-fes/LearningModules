import { Entity, Column, Index } from 'typeorm';
import { BaseEntity } from './base.entity';

/**
 * LibreOffice-Vorlage (.ott) für den Druck von Dokumenten: eigene einer
 * Lehrkraft (ownerId) oder der Schule (schoolId, vom Schuladmin). Je Art
 * (Arbeitsblatt, Klassenarbeit) kann eine je Bereich der Standard sein.
 * Welche gilt, entscheidet TemplatesService.resolve().
 */
@Entity('worksheet_templates')
@Index(['ownerId'])
@Index(['schoolId'])
export class WorksheetTemplate extends BaseEntity {
  @Column({ type: 'varchar', nullable: true })
  ownerId: string | null;

  @Column({ type: 'varchar', nullable: true })
  schoolId: string | null;

  @Column()
  name: string;

  @Column({ type: 'varchar', length: 20 })
  kind: 'arbeitsblatt' | 'klassenarbeit' | 'skript';

  /** Die .ott als base64 – klein, und so im Backup enthalten. */
  @Column('text')
  data: string;

  @Column({ type: 'integer', default: 0 })
  size: number;

  @Column({ default: false })
  isDefault: boolean;

  /** Wann die Datei kam (Hochladen oder Ersetzen); `updatedAt` ändert sich auch beim Messen und bei ★. null = vor 2026-12-12: createdAt. */
  @Column({ type: 'datetime', nullable: true })
  uploadedAt: Date | null;

  /** Ergebnis der Prüfung beim Hochladen (Platzhalter, Absatzvorlagen). */
  @Column('simple-json', { nullable: true })
  inspect: Record<string, any> | null;

  /**
   * Maße am gedruckten Probeblatt (worksheet-renderer/tools/measure_template.py): Beginn und Ende
   * des Textes auf der Seite, Höhe je Bausteinart. `of` = Prüfsumme der Datei, für die gemessen wurde.
   */
  @Column('simple-json', { nullable: true })
  measure: Record<string, any> | null;
}
