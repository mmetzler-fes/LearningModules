import { loadBrowserModule, loadVendorDefault } from '../core/browser-module';

/**
 * Prüfen und Anzeigen des Modultyps „Dokument“ gibt es nur einmal: als
 * Browser-Modul src/renderer/lm-editor/src/doc/docspec.js (Submodul lm-editor). Der Server lädt dieselbe Datei –
 * so lehnt er dieselben Specs ab, die der Editor als fehlerhaft markiert.
 */
export interface DocSpecEngine {
  validateDocSpec(spec: unknown): string[];
  renderDocSpecHtml(spec: unknown, options?: { showSolutions?: boolean; showPageBreaks?: boolean; refs?: Record<string, { pfad: string; titel: string }> }): string;
  starmathToMathml(src: string): string;
  starmathToLatex(src: string): string;
  latexToMathml(src: string, display?: boolean): string;
  formulaMathml(block: unknown): string;
  withFormulaMathml<T>(value: T): T;
  docPointsTotal(spec: unknown): number;
  useTemml(temml: unknown): void;
  hasLatexEngine(): boolean;
  useLabEngine(engine: unknown): void;
  hasLabEngine(): boolean;
  textLines(text: string): string[];
  richText(text: string): string;
  resolveRefText(text: string, refs: Record<string, { pfad: string; titel: string }> | null): string;
  resolveDocRefs<T>(value: T, refs: Record<string, { pfad: string; titel: string }> | null): T;
  docRefSlugs(value: unknown): string[];
  DOC_BLOCK_TYPES: string[];
}

/** Labore (Zeiger, Bode, Ortskurve, Logik): Prüfen und Bild – dieselbe Datei wie im Browser. */
export interface LabCore {
  labValidate(block: unknown): string[];
  labSvg(block: unknown, state?: unknown, opts?: { landscape?: boolean; part?: number }): string;
  labPartCount(block: unknown): number;
  labSvgWidthCm(svg: string): number;
}
export function labCore(): LabCore {
  return loadBrowserModule<LabCore>('../lm-editor/src/labs/lab-core.js');
}

export function docSpec(): DocSpecEngine {
  const engine = loadBrowserModule<DocSpecEngine>('../lm-editor/src/doc/docspec.js');
  // LaTeX-Formeln setzt Temml – im Browser meldet src/doc/latex.js es an, hier der Server.
  if (!engine.hasLatexEngine()) engine.useTemml(loadVendorDefault('../lm-editor/src/vendor/temml/temml.mjs'));
  // Labore ebenso (im Browser src/labs/register.js).
  if (!engine.hasLabEngine()) engine.useLabEngine(labCore());
  return engine;
}

/** Dokument einbinden (Baustein include): Abschrift bauen, für den Druck auflösen – lm-editor/src/doc/include.js. */
export interface IncludeLib {
  includeSnapshot(include: unknown, source: unknown): any[];
  refreshInclude(include: Record<string, any>, source: unknown, opts?: { title?: string; sourceOrientation?: string | null; at?: string }): Record<string, any>;
  sameSnapshot(a: unknown, b: unknown): boolean;
  includesOf(spec: unknown): Record<string, any>[];
  includedTopicIds(spec: unknown): string[];
  expandIncludes(content: unknown[], docOrientation?: string): any[];
  expandSpecIncludes<T>(spec: T, docOrientation?: string): T;
  unlinkInclude(include: unknown): any[];
}
export function includeLib(): IncludeLib {
  return loadBrowserModule<IncludeLib>('../lm-editor/src/doc/include.js');
}

interface BlockIds {
  stampBlockIds(spec: unknown): number;
}

/**
 * Inhalt eines Dokuments mit festen Block-IDs (lm-editor/src/doc/ids.js) – an
 * ihnen hängen die Striche der Schüler (docs/bearbeitungen.md). Fehlende IDs
 * kommen nach der Position, wie die Striche sie bisher kennen.
 */
export function withBlockIds<T>(content: T): T {
  let c: any = content;
  if (typeof content === 'string') { try { c = JSON.parse(content); } catch { return content; } }
  if (!Array.isArray(c?.spec?.content)) return content;
  const n = loadBrowserModule<BlockIds>('../lm-editor/src/doc/ids.js').stampBlockIds(c.spec);
  if (!n) return content;
  return (typeof content === 'string' ? JSON.stringify(c) : c) as T;
}
