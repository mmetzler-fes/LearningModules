import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { NotebookNode } from '../core/entities/notebook-node.entity';
import { NotebookPlacement } from '../core/entities/notebook-placement.entity';
import { NotebookLink } from '../core/entities/notebook-link.entity';
import { LearningTopic } from '../core/entities/learning-topic.entity';
import { LearningModule } from '../core/entities/learning-module.entity';
import { DocMirror } from '../core/entities/doc-mirror.entity';
import { DocMirrorService } from './doc-mirror.service';
import { TemplatesService } from './templates.service';
import { DocMigrationService } from './doc-migration.service';
import { DocMigrationController } from './doc-migration.controller';
import { WorksheetTemplate } from '../core/entities/worksheet-template.entity';
import { User } from '../core/entities/user.entity';
import { TopicLink } from '../core/entities/topic-link.entity';
import { FeaturesModule } from '../features/features.module';
import { NextcloudModule } from '../nextcloud/nextcloud.module';
import { WorksheetsController } from './worksheets.controller';
import { OrientationSyncService } from './orientation-sync.service';
import { IncludeSyncService } from './include-sync.service';
import { ExamAttempt } from '../core/entities/exam-attempt.entity';
import { WorksheetsService } from './worksheets.service';
import { WorksheetRendererClient } from './renderer.client';
import { PdfAiClient } from './pdf-ai.client';
import { DocNumberingService } from './doc-numbering.service';
import { CourseService } from './course.service';
import { QuizScaleService } from './quiz-scale.service';
import { InterchangeModule } from '../core/interchange/interchange.module';
import { DrawingsModule } from '../drawings/drawings.module';
import { PdfImportJobs } from './pdf-import-jobs.service';
import { SystemConfig } from '../core/entities/system-config.entity';
import { GoodnotesService } from './goodnotes.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([NotebookNode, NotebookPlacement, NotebookLink, LearningTopic, LearningModule, DocMirror, WorksheetTemplate, User, TopicLink, SystemConfig, ExamAttempt]),
    FeaturesModule,
    NextcloudModule,
    InterchangeModule,
    DrawingsModule,
  ],
  controllers: [WorksheetsController, DocMigrationController],
  providers: [WorksheetsService, PdfImportJobs, WorksheetRendererClient, PdfAiClient, DocNumberingService, CourseService, DocMirrorService, TemplatesService, DocMigrationService, QuizScaleService, GoodnotesService, OrientationSyncService, IncludeSyncService],
  exports: [WorksheetsService, GoodnotesService, DocNumberingService, CourseService, DocMirrorService, TemplatesService],
})
export class WorksheetsModule {}
