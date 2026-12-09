import { Body, Controller, Delete, Get, HttpCode, Param, Post, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { baseUrl } from '../core/share/link-url';
import { MqttService } from './mqtt.service';

/** MQTT für angemeldete Benutzer (Lehrkräfte): Sitzung fürs Labor, Gerätezugänge für Node-RED/ESP32. */
@Controller('mqtt')
@UseGuards(JwtAuthGuard)
export class MqttController {
  constructor(private readonly mqtt: MqttService) {}

  @Post('session')
  @HttpCode(200)
  session(@Request() req: any) {
    return this.mqtt.teacherSession(req.user.userId, baseUrl(req));
  }

  @Get('devices')
  devices(@Request() req: any) {
    return this.mqtt.listDevices({ kind: 'u', id: req.user.userId });
  }

  @Post('devices')
  create(@Request() req: any, @Body() body: { name?: string }) {
    return this.mqtt.createDevice({ kind: 'u', id: req.user.userId }, body?.name, baseUrl(req));
  }

  @Delete('devices/:id')
  remove(@Request() req: any, @Param('id') id: string) {
    return this.mqtt.removeDevice({ kind: 'u', id: req.user.userId }, id);
  }
}

/** Dasselbe für Schüler im Klassennotizbuch (Anmeldung über `{ ticket }`). */
@Controller('public/classbook')
export class PublicMqttController {
  constructor(private readonly mqtt: MqttService) {}

  @Post(':token/mqtt/session')
  @HttpCode(200)
  session(@Request() req: any, @Param('token') token: string, @Body() body: { ticket?: string }) {
    return this.mqtt.studentSession(token, body?.ticket, baseUrl(req));
  }

  @Post(':token/mqtt/devices/list')
  @HttpCode(200)
  async devices(@Param('token') token: string, @Body() body: { ticket?: string }) {
    return this.mqtt.listDevices(await this.mqtt.studentIdentity(token, body?.ticket));
  }

  @Post(':token/mqtt/devices')
  async create(@Request() req: any, @Param('token') token: string, @Body() body: { ticket?: string; name?: string }) {
    return this.mqtt.createDevice(await this.mqtt.studentIdentity(token, body?.ticket), body?.name, baseUrl(req));
  }

  @Post(':token/mqtt/devices/:id/delete')
  @HttpCode(200)
  async remove(@Param('token') token: string, @Param('id') id: string, @Body() body: { ticket?: string }) {
    return this.mqtt.removeDevice(await this.mqtt.studentIdentity(token, body?.ticket), id);
  }
}
