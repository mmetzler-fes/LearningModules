import { Entity, Column, Index } from 'typeorm';
import { BaseEntity } from './base.entity';

/**
 * Ordner der Bibliothek der Anlagen (SPS-Labor) – je Lehrkraft, beliebig verschachtelt (parentId, '' = oben).
 * Einträge zeigen mit plant_template.folderId hinein. Docs: docs/plant-library.md.
 */
@Entity('plant_folder')
export class PlantFolder extends BaseEntity {
  @Index()
  @Column()
  ownerId: string;

  @Column({ default: '' })
  name: string;

  @Column({ default: '' })
  parentId: string;
}
