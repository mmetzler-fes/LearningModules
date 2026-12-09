import { Entity, Column, Index } from 'typeorm';
import { BaseEntity } from './base.entity';

/**
 * Gerätezugang zum MQTT-Broker (src/mqtt): gehört einem LM-Benutzer (Lehrkraft `u`) bzw. einem
 * Schüler aus einer Klassenliste (`s`) und hat genau dessen Rechte. Für Node-RED, ESP32 & Co.,
 * die sich nicht selbst anmelden können. Gespeichert ist nur der Hash des Geheimnisses.
 */
@Entity('mqtt_devices')
export class MqttDevice extends BaseEntity {
  /** `u` = Benutzer (Lehrkraft), `s` = Schüler einer Klassenliste. */
  @Column({ type: 'varchar' })
  ownerKind: string;

  @Index()
  @Column()
  ownerId: string;

  /** Nur Schüler: die Klasse, über die der Zugang entstand. */
  @Column({ type: 'varchar', nullable: true })
  classId: string | null;

  @Column({ default: '' })
  name: string;

  @Column({ type: 'varchar' })
  secretHash: string;

  @Column({ type: 'datetime' })
  expiresAt: Date;

  @Column({ type: 'datetime', nullable: true })
  lastSeenAt: Date | null;
}
