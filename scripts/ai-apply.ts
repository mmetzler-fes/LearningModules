// ==================== KI-ÄNDERUNGEN OHNE MCP-UMWEG ====================
//
// Für eine KI mit Terminalzugriff auf diesem Rechner (z. B. Claude Code), mit Erlaubnis der
// Lehrkraft: Operationen direkt über den AiBridgeService einspielen statt über jeden einzelnen
// MCP-Aufruf – spart Kontext und Zeit bei vielen Schritten. Genutzt wird derselbe Weg wie
// run_operations (ai-bridge.service.ts executeBatch): gleiches Token, gleicher Scope, gleiche
// Rechte. Am Ergebnis ändert sich nichts – es bleibt eine offene KI-Änderung, die die Lehrkraft
// im KI-Assistenten noch annehmen oder ablehnen muss.
//
//   LM_AI_TOKEN=lma_… npm run ai:apply -- operations.json           Probelauf (dryRun)
//   LM_AI_TOKEN=lma_… npm run ai:apply -- operations.json --apply   wirklich ausführen
//
// operations.json: {"operations": [...]} wie bei run_operations (Format: get_overview).
// Token: 🤖 KI-Assistent → 🔌 Verbundene KI (MCP) → dauerhaften Zugang einschalten, Token kopieren.
// Nie committen – nur als Umgebungsvariable für diesen Aufruf setzen.

import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../src/app.module';
import { AiBridgeService } from '../src/ai-bridge/ai-bridge.service';

async function main() {
  const [file, ...rest] = process.argv.slice(2);
  const apply = rest.includes('--apply');
  if (!file) {
    console.error('Aufruf: npm run ai:apply -- <operations.json> [--apply]');
    process.exitCode = 1;
    return;
  }
  const token = process.env.LM_AI_TOKEN;
  if (!token) {
    console.error('LM_AI_TOKEN fehlt (Token aus 🤖 KI-Assistent → 🔌 Verbundene KI, dauerhaften Zugang einschalten).');
    process.exitCode = 1;
    return;
  }
  const parsed = JSON.parse(readFileSync(file, 'utf8'));
  if (!Array.isArray(parsed?.operations)) {
    console.error(`${file} muss {"operations": [...]} enthalten.`);
    process.exitCode = 1;
    return;
  }

  const app = await NestFactory.createApplicationContext(AppModule, { logger: false });
  try {
    const bridge = app.get(AiBridgeService);
    const session = await bridge.authenticateToken(token);
    const result = await bridge.executeBatch(session, { operations: parsed.operations, dryRun: !apply });
    console.log(JSON.stringify(result, null, 2));
  } finally {
    await app.close();
  }
}

main().catch((err) => {
  console.error(err?.response?.message ?? err?.message ?? err);
  process.exitCode = 1;
});
