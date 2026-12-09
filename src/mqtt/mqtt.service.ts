import { BadRequestException, Injectable, Logger, NotFoundException, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { InjectRepository } from '@nestjs/typeorm';
import * as crypto from 'crypto';
import { Repository } from 'typeorm';
import { MqttDevice } from '../core/entities/mqtt-device.entity';
import { ClassStudent } from '../core/entities/class-student.entity';
import { StudentClass } from '../core/entities/student-class.entity';
import { User } from '../core/entities/user.entity';
import { ClassbookService } from '../classbook/classbook.service';
import { isTestStudent } from '../classes/test-student';
import { MqttIdentity, deviceExpiry, issueSession, newDeviceSecret, parseDeviceToken, readSession, secretMatches, topicBase } from './mqtt-auth';
import { MQTT_PATH, createBroker } from './mqtt-broker';

const MAX_DEVICES = { u: 20, s: 5 } as const;

/** MQTT-Broker unter `/mqtt` mit Anmeldung über LM (docs/mqtt.md). */
@Injectable()
export class MqttService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly log = new Logger('MQTT');
  private broker: ReturnType<typeof createBroker> | null = null;

  constructor(
    @InjectRepository(MqttDevice) private readonly devices: Repository<MqttDevice>,
    @InjectRepository(ClassStudent) private readonly students: Repository<ClassStudent>,
    @InjectRepository(StudentClass) private readonly classes: Repository<StudentClass>,
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly classbook: ClassbookService,
    private readonly adapterHost: HttpAdapterHost,
  ) {}

  onApplicationBootstrap() {
    if (process.env.MQTT_DISABLED === '1') return;
    const server = this.adapterHost?.httpAdapter?.getHttpServer?.();
    if (!server) return;
    this.broker = createBroker({
      authenticate: (password) => this.authenticate(password),
      teacherSeesStudent: (teacherId, studentId) => this.teacherSeesStudent(teacherId, studentId),
    });
    this.broker.attach(server);
    this.log.log(`Broker bereit unter ${MQTT_PATH} (WebSocket)`);
  }

  async onApplicationShutdown() {
    await this.broker?.close();
  }

  // ---------- Anmeldung am Broker ----------

  async authenticate(password: string): Promise<MqttIdentity | null> {
    const session = readSession(password);
    if (session) return (await this.stillAllowed(session)) ? session : null;
    const dev = parseDeviceToken(password);
    if (!dev) return null;
    const row = await this.devices.findOne({ where: { id: dev.id } });
    if (!row || !secretMatches(dev.secret, row.secretHash) || row.expiresAt.getTime() < Date.now()) return null;
    const who: MqttIdentity = { kind: row.ownerKind as 'u' | 's', id: row.ownerId, classId: row.classId, deviceId: row.id };
    if (!(await this.stillAllowed(who))) return null;
    void this.devices.update({ id: row.id }, { lastSeenAt: new Date() }).catch(() => {});
    return who;
  }

  /** Gesperrte Lehrkraft bzw. Schüler, der nicht mehr in der Klassenliste steht: kein Zugang mehr. */
  private async stillAllowed(who: MqttIdentity): Promise<boolean> {
    if (who.kind === 'u') {
      const user = await this.users.findOne({ where: { id: who.id } });
      return !!user && user.active !== false;
    }
    if (isTestStudent(who.id)) return true;
    const st = await this.students.findOne({ where: { id: who.id } });
    return !!st && (!who.classId || st.classId === who.classId);
  }

  async teacherSeesStudent(teacherId: string, studentId: string): Promise<boolean> {
    const st = await this.students.findOne({ where: { id: studentId } });
    if (!st) return false;
    const klasse = await this.classes.findOne({ where: { id: st.classId } });
    return !!klasse && klasse.ownerId === teacherId;
  }

  // ---------- Zugänge ----------

  private wsUrl(base: string) {
    return `${base.replace(/^http/, 'ws')}${MQTT_PATH}`;
  }

  private sessionFor(who: MqttIdentity, base: string) {
    const { token, expiresAt } = issueSession(who);
    return { url: this.wsUrl(base), username: 'lm', token, topicBase: topicBase(who), expiresAt, enabled: !!this.broker };
  }

  teacherSession(userId: string, base: string) {
    return this.sessionFor({ kind: 'u', id: userId }, base);
  }

  async studentIdentity(token: string, ticket: unknown): Promise<MqttIdentity> {
    const { klasse, ticket: t } = await this.classbook.studentSession(token, ticket);
    return { kind: 's', id: t.s, classId: klasse.id };
  }

  async studentSession(token: string, ticket: unknown, base: string) {
    return this.sessionFor(await this.studentIdentity(token, ticket), base);
  }

  private view(d: MqttDevice) {
    return { id: d.id, name: d.name, createdAt: d.createdAt, expiresAt: d.expiresAt, lastSeenAt: d.lastSeenAt };
  }

  async listDevices(who: MqttIdentity) {
    const rows = await this.devices.find({ where: { ownerKind: who.kind, ownerId: who.id }, order: { createdAt: 'DESC' } });
    return rows.map((d) => this.view(d));
  }

  /** Neuer Gerätezugang – das Token gibt es nur in dieser Antwort. */
  async createDevice(who: MqttIdentity, name: unknown, base: string) {
    const count = await this.devices.count({ where: { ownerKind: who.kind, ownerId: who.id } });
    if (count >= MAX_DEVICES[who.kind]) throw new BadRequestException(`Höchstens ${MAX_DEVICES[who.kind]} Gerätezugänge – erst einen alten löschen.`);
    const id = crypto.randomUUID();
    const { token, hash } = newDeviceSecret(id);
    const row = await this.devices.save(this.devices.create({
      id, ownerKind: who.kind, ownerId: who.id, classId: who.classId || null,
      name: String(name ?? '').trim().slice(0, 60) || 'Gerät', secretHash: hash, expiresAt: deviceExpiry(), lastSeenAt: null,
    }));
    return { ...this.view(row), token, url: this.wsUrl(base), username: 'lm', topicBase: topicBase(who) };
  }

  async removeDevice(who: MqttIdentity, id: string) {
    const row = await this.devices.findOne({ where: { id, ownerKind: who.kind, ownerId: who.id } });
    if (!row) throw new NotFoundException('Gerätezugang nicht gefunden.');
    await this.devices.delete({ id });
    return { success: true };
  }
}
