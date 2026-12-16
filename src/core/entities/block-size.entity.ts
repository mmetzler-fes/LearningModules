import { Column, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

/**
 * Gemessene Höhen der nachladenden Bausteine eines Dokuments (Simulationen, Labore, HTML-Apps):
 * Beim nächsten Öffnen ist der Platz gleich frei und das Blatt springt nicht (block-sizes.service.ts).
 */
@Entity('block_sizes')
export class BlockSize {
  @PrimaryColumn()
  moduleId: string;

  @Column('simple-json')
  data: Record<string, Array<{ w: number; v: number; h: number; s: string }>>;

  @UpdateDateColumn()
  updatedAt: Date;
}
