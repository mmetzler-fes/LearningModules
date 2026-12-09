import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MqttDevice } from '../core/entities/mqtt-device.entity';
import { ClassStudent } from '../core/entities/class-student.entity';
import { StudentClass } from '../core/entities/student-class.entity';
import { User } from '../core/entities/user.entity';
import { ClassbookModule } from '../classbook/classbook.module';
import { MqttController, PublicMqttController } from './mqtt.controller';
import { MqttService } from './mqtt.service';

@Module({
  imports: [TypeOrmModule.forFeature([MqttDevice, ClassStudent, StudentClass, User]), ClassbookModule],
  controllers: [MqttController, PublicMqttController],
  providers: [MqttService],
})
export class MqttModule {}
