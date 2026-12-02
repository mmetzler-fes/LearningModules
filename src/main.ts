import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { AuthService } from './auth/auth.service';
import { json, urlencoded } from 'express';
import { htmlAppHostGuard } from './html-apps/html-app-rules';
import { ShortLinksService } from './short-links/short-links.service';
import { shortLinkRedirect } from './short-links/short-link-redirect';
import { pyodideStatic } from './pyodide-static';
import { drawioProxy } from './drawio-proxy';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  // Zuerst: Die App-Adresse liefert nur die Rahmen der HTML-Apps (docs/html-apps.md).
  app.use(htmlAppHostGuard());
  // Python für den Python-Block (pyodide-static.ts): vor der Oberfläche, damit nichts ins SPA fällt.
  // Auch für den lm-editor, den dieser Server unter /lm-editor/ ausliefert (dort sucht er vendor/pyodide/ neben sich).
  for (const handler of pyodideStatic()) { app.use('/vendor/pyodide', handler); app.use('/lm-editor/vendor/pyodide', handler); }
  // draw.io (Grafikbereiche im Dokument-Editor) aus dem internen Container – vor der Oberfläche.
  const drawio = drawioProxy();
  if (drawio) app.use('/drawio', drawio);
  // Kurzlinks /k/<code> (src/short-links) vor der Oberfläche – sonst käme die App.
  app.use(shortLinkRedirect(app.get(ShortLinksService)));
  // Den rohen Inhalt merken: Signierte Aufrufe verbundener Server werden
  // über genau diese Bytes geprüft (docs/vernetzung.md).
  app.use(json({ limit: '50mb', verify: (req: any, _res, buf) => { req.rawBody = buf; } }));
  app.use(urlencoded({ limit: '50mb', extended: true }));
  app.setGlobalPrefix('api', { exclude: ['/.well-known/(.*)', '/oauth/(.*)'] });

  // API-Antworten dürfen weder vom Browser noch vom Reverse Proxy
  // zwischengespeichert werden – sonst zeigt z.B. die Benutzerliste nach dem
  // Anlegen weiterhin den alten Stand.
  app.use(['/api', '/.well-known', '/oauth'], (_req: any, res: any, next: any) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    next();
  });

  // Ensure at least one admin exists on startup
  const authService = app.get(AuthService);
  await authService.ensureAdminExists();

  await app.listen(process.env.PORT ?? 3000);
}
bootstrap();
