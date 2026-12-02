import { ClassbookModule } from '../../classbook/classbook.module';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PublicController } from './public.controller';
import { User } from '../entities/user.entity';
import { LearningTopic } from '../entities/learning-topic.entity';
import { LearningModule } from '../entities/learning-module.entity';
import { Result } from '../entities/result.entity';
import { TopicLink } from '../entities/topic-link.entity';
import { TopicQuickLink } from '../entities/topic-quick-link.entity';
import { HtmlAppFile } from '../entities/html-app-file.entity';
import { LinksModule } from '../../links/links.module';
import { TopicsModule } from '../../topics/topics.module';
import { GroupsModule } from '../../groups/groups.module';
import { CompanionModule } from '../../companion/companion.module';
import { ClassesModule } from '../../classes/classes.module';
import { TimingsModule } from '../../timings/timings.module';
import { UsageModule } from '../../impact/usage.module';
import { WorksheetsModule } from '../../worksheets/worksheets.module';
import { FeaturesModule } from '../../features/features.module';
import { WorkModule } from '../../work/work.module';
import { HtmlAppsModule } from '../../html-apps/html-apps.module';
import { NextcloudModule } from '../../nextcloud/nextcloud.module';

@Module({
  imports: [TypeOrmModule.forFeature([User, LearningTopic, LearningModule, Result, TopicLink, TopicQuickLink, HtmlAppFile]), HtmlAppsModule, ClassbookModule, LinksModule, TopicsModule, GroupsModule, CompanionModule, ClassesModule, TimingsModule, UsageModule, WorksheetsModule, FeaturesModule, WorkModule, NextcloudModule],
  controllers: [PublicController],
})
export class PublicModule {}
