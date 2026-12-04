import { Entity, Column, Index } from 'typeorm';
import { BaseEntity } from './base.entity';

/**
 * Link auf ein eigenes Lernthema an einer weiteren Stelle des Notizbuchs.
 *
 * Getrennt von `notebook_placements`: Der Stammplatz bleibt einer je Lernthema
 * (Nummerierung, Tag-Vererbung, Sicherung, Exporte rechnen damit). Ein Link
 * zeigt nur an – bearbeitet wird das Original, Schülerarbeiten hängen am
 * Original. Nur auf eigene Lernthemen (auch übernommene Kopien), nicht auf
 * fremde mit Nutzungsrecht.
 */
@Entity('notebook_links')
@Index(['ownerId', 'nodeId'])
export class NotebookLink extends BaseEntity {
  @Column()
  ownerId: string;

  @Column()
  topicId: string;

  /** Book, Bereich oder Abschnitt; null = „Unsortiert“. */
  @Column({ type: 'varchar', nullable: true })
  nodeId: string | null;

  /** Gemeinsame Reihenfolge mit den Plätzen im selben Knoten. */
  @Column({ type: 'integer', default: 0 })
  orderIndex: number;
}
