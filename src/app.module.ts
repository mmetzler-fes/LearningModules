import { SchoolClass } from './core/entities/school-class.entity';
import { SchoolClassStudent } from './core/entities/school-class-student.entity';
import { SchoolClassRequest } from './core/entities/school-class-request.entity';
import { Feedback } from './core/entities/feedback.entity';
import { PlantTemplate } from './core/entities/plant-template.entity';
import { PlantFolder } from './core/entities/plant-folder.entity';
import { PlantLibraryModule } from './plant-library/plant-library.module';
import { FeedbackModule } from './feedback/feedback.module';
import { LtiCourse, LtiGrade, LtiPlatform } from './core/entities/lti.entity';
import { LtiModule } from './lti/lti.module';
import { SchoolSso } from './core/entities/school-sso.entity';
import { SsoModule } from './sso/sso.module';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User } from './core/entities/user.entity';
import { StudentClass } from './core/entities/student-class.entity';
import { ClassStudent } from './core/entities/class-student.entity';
import { ModuleTiming } from './core/entities/module-timing.entity';
import { ClassShare } from './core/entities/class-share.entity';
import { LearningTopic } from './core/entities/learning-topic.entity';
import { LearningModule } from './core/entities/learning-module.entity';
import { Result } from './core/entities/result.entity';
import { School } from './core/entities/school.entity';
import { SystemConfig } from './core/entities/system-config.entity';
import { GithubBackup } from './core/entities/github-backup.entity';
import { NextcloudLink } from './core/entities/nextcloud-link.entity';
import { SchoolNextcloud } from './core/entities/school-nextcloud.entity';
import { Tag } from './core/entities/tag.entity';
import { TopicLink } from './core/entities/topic-link.entity';
import { TopicQuickLink } from './core/entities/topic-quick-link.entity';
import { TeacherGroup } from './core/entities/teacher-group.entity';
import { ShopOffer } from './core/entities/shop-offer.entity';
import { UseGrant } from './core/entities/use-grant.entity';
import { PointsEntry } from './core/entities/points-entry.entity';
import { MigrationModule } from './core/database/migration/migration.module';
import { MailModule } from './core/mail/mail.module';
import { AuthModule } from './auth/auth.module';
import { ResultsModule } from './results/results.module';
import { InterchangeModule } from './core/interchange/interchange.module';
import { ServeStaticModule } from '@nestjs/serve-static';
import { TopicsModule } from './topics/topics.module';
import { AdminModule } from './admin/admin.module';
import { PublicModule } from './core/public/public.module';
import { TagsModule } from './tags/tags.module';
import { LinksModule } from './links/links.module';
import { GroupsModule } from './groups/groups.module';
import { AccountsModule } from './accounts/accounts.module';
import { ShopModule } from './shop/shop.module';
import { CryptoModule } from './core/crypto/crypto.module';
import { SchoolsModule } from './core/schools/schools.module';
import { CompanionModule } from './companion/companion.module';
import { ContestModule } from './contest/contest.module';
import { ClassesModule } from './classes/classes.module';
import { join } from 'path';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { HelpModule } from './help/help.module';
import { NotebooksModule } from './notebooks/notebooks.module';
import { DraftsModule } from './drafts/drafts.module';
import { ModuleDraft } from './core/entities/module-draft.entity';
import { NotebookNode } from './core/entities/notebook-node.entity';
import { NotebookPlacement } from './core/entities/notebook-placement.entity';
import { NotebookLink } from './core/entities/notebook-link.entity';
import { UsageCount } from './core/entities/usage-count.entity';
import { ContentFeedback } from './core/entities/content-feedback.entity';
import { ImpactModule } from './impact/impact.module';
import { Category } from './core/entities/category.entity';
import { CategoriesModule } from './categories/categories.module';
import { FederationPeer } from './core/entities/federation-peer.entity';
import { RemoteOffer } from './core/entities/remote-offer.entity';
import { RemotePerson } from './core/entities/remote-person.entity';
import { FederationCopy } from './core/entities/federation-copy.entity';
import { FederationModule } from './federation/federation.module';
import { GithubBackupModule } from './github-backup/github-backup.module';
import { NextcloudModule } from './nextcloud/nextcloud.module';
import { ContentHandover } from './core/entities/content-handover.entity';
import { HandoverModule } from './handover/handover.module';
import { FeaturesModule } from './features/features.module';
import { DocMirror } from './core/entities/doc-mirror.entity';
import { WorksheetTemplate } from './core/entities/worksheet-template.entity';
import { WorksheetsModule } from './worksheets/worksheets.module';
import { ShortLinksModule } from './short-links/short-links.module';
import { ShortLink } from './core/entities/short-link.entity';
import { MqttModule } from './mqtt/mqtt.module';
import { BlockSize } from './core/entities/block-size.entity';
import { BlockSizesModule } from './block-sizes/block-sizes.module';
import { MqttDevice } from './core/entities/mqtt-device.entity';
import { DocumentWork } from './core/entities/document-work.entity';
import { ExamAttempt } from './core/entities/exam-attempt.entity';
import { DocumentVersion } from './core/entities/document-version.entity';
import { RunProgress } from './core/entities/run-progress.entity';
import { ClassNotebook } from './core/entities/class-notebook.entity';
import { AuthSession } from './core/entities/auth-session.entity';
import { DocumentInk } from './core/entities/document-ink.entity';
import { ClassBoard } from './core/entities/class-board.entity';
import { ClassSolution } from './core/entities/class-solution.entity';
import { ClassNotebookNode } from './core/entities/class-notebook-node.entity';
import { ClassNotebookPlace } from './core/entities/class-notebook-place.entity';
import { ClassbookModule } from './classbook/classbook.module';
import { DrawingSource } from './core/entities/drawing-source.entity';
import { DrawingsModule } from './drawings/drawings.module';
import { WorkModule } from './work/work.module';
import { AccountLink } from './core/entities/account-link.entity';
import { LinkCode } from './core/entities/link-code.entity';
import { ClassbookProgress } from './core/entities/classbook-progress.entity';
import { PlanNode } from './core/entities/plan-node.entity';
import { PlanEntry } from './core/entities/plan-entry.entity';
import { PlansModule } from './plans/plans.module';
import { SicherungModule } from './sicherung/sicherung.module';
import { HtmlAppFile } from './core/entities/html-app-file.entity';
import { HtmlAppState } from './core/entities/html-app-state.entity';
import { HtmlAppsModule } from './html-apps/html-apps.module';
import { AiBridgeModule } from './ai-bridge/ai-bridge.module';
import { AiBridgeSessionRow } from './core/entities/ai-bridge-session.entity';
import { AiBridgeClientRow } from './core/entities/ai-bridge-client.entity';
import { AiBridgeConnectionRow } from './core/entities/ai-bridge-connection.entity';

const RENDERER_DIR = join(__dirname, '..', 'src', 'renderer');


/**
 * HTML, JS und CSS tragen keine Versionskennung im Namen. Ohne Rückfrage beim
 * Server kann ein Proxy oder Browser nach einem Update beliebig lange die alte
 * Oberfläche ausliefern – mit neuem Backend und altem Frontend als Ergebnis.
 */
function noStaleUi(res: any, path: string) {
  if (/\.(html|js|css|py)$/i.test(path)) {
    res.setHeader('Cache-Control', 'no-cache, must-revalidate');
  }
}

@Module({
  imports: [
    // Dieselbe Oberfläche zusätzlich unter /schueler/: Dort liegt die
    // Schüler-App mit eigenem Gültigkeitsbereich – so lassen sich Lehrer- und
    // Schüler-App am PC nebeneinander installieren (Chrome/Edge unterscheiden
    // Apps auch am Bereich). Zuerst, sonst nähme „/“ die Anfrage.
    ServeStaticModule.forRoot(
      { rootPath: RENDERER_DIR, serveRoot: '/schueler', exclude: ['/api*', '/.well-known*', '/oauth*'], serveStaticOptions: { setHeaders: noStaleUi } },
      { rootPath: RENDERER_DIR, serveRoot: '/', exclude: ['/api*', '/.well-known*', '/oauth*'], serveStaticOptions: { setHeaders: noStaleUi } },
    ),
    TypeOrmModule.forRoot({
      type: 'sqlite',
      database: 'data/database.sqlite',
      // WAL: Lesen wartet nicht auf Schreiben (viele Abgaben gleichzeitig);
      // neben der Datei liegen dann -wal und -shm. busyTimeout: kurz warten
      // statt „database is locked“.
      enableWAL: true,
      busyTimeout: 5000,
      entities: [HtmlAppFile, HtmlAppState, User, StudentClass, ClassStudent, LearningTopic, LearningModule, Result, School, SystemConfig, Tag, TopicLink, TopicQuickLink, TeacherGroup, ShopOffer, UseGrant, PointsEntry, ModuleTiming, ClassShare, NotebookNode, NotebookPlacement, NotebookLink, ModuleDraft, UsageCount, ContentFeedback, Category, FederationPeer, RemoteOffer, RemotePerson, FederationCopy, ContentHandover, AccountLink, LinkCode, GithubBackup, NextcloudLink, SchoolNextcloud, DocMirror, WorksheetTemplate, DocumentWork, ExamAttempt, DocumentVersion, RunProgress, DrawingSource, ClassNotebook, ClassNotebookNode, ClassNotebookPlace, AuthSession, DocumentInk, ClassbookProgress, PlanNode, PlanEntry, AiBridgeSessionRow, AiBridgeClientRow, AiBridgeConnectionRow, ClassBoard, ClassSolution, ShortLink, SchoolSso, LtiPlatform, LtiCourse, LtiGrade, Feedback, SchoolClass, SchoolClassStudent, SchoolClassRequest, PlantTemplate, PlantFolder, MqttDevice, BlockSize],
      synchronize: true,
    }),
    MailModule,
    MigrationModule,
    AuthModule,
    SsoModule,
    LtiModule,
    FeedbackModule,
    PlantLibraryModule,
    ResultsModule,
    InterchangeModule,
    TopicsModule,
    AdminModule,
    TagsModule,
    LinksModule,
    GroupsModule,
    AccountsModule,
    CryptoModule,
    SchoolsModule,
    ShopModule,
    PublicModule,
    HtmlAppsModule,
    CompanionModule,
    ContestModule,
    ClassesModule,
    HelpModule,
    NotebooksModule,
    DraftsModule,
    ImpactModule,
    CategoriesModule,
    FederationModule,
    GithubBackupModule,
    NextcloudModule,
    HandoverModule,
    FeaturesModule,
    WorksheetsModule,
    WorkModule,
    ClassbookModule,
    PlansModule,
    SicherungModule,
    DrawingsModule,
    AiBridgeModule,
    ShortLinksModule,
    BlockSizesModule,
    MqttModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
