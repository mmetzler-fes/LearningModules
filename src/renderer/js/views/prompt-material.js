import { escapeHtml, escapeAttr } from '../utils.js';
import { docSpecToText } from '../ai-prompt.js';
import { notebookEntries } from '../target-tree.js';
import { mountTargetTree, checkSet } from './pick-target.js';

// ==================== KI-PROMPT: MATERIAL AUS DEM NOTIZBUCH ====================
//
// Beide KI-Prompts (Quiz-Thema, Dokument) können den Inhalt eigener Dokumente
// mitnehmen. Die Auswahl zeigt den Baum des Lernmodul-Notizbuchs mit Häkchen
// und Filter: ein Häkchen am Book, Bereich oder Abschnitt nimmt alles darunter.
// Der Text der Dokumente kommt in den Prompt (ai-prompt.js, docSpecToText) –
// so braucht der KI-Chat keine Anhänge.

const OLD_STORAGE_KEY = 'lm_prompt_material';
const MAX_DOCS = 80;

// Die Wahl gilt nur für den nächsten Prompt: Gemerkt rutschte altes Material
// unbemerkt in den Prompt zu einem ganz anderen Thema.
let preset = null;
const instances = new Set();
try { localStorage.removeItem(OLD_STORAGE_KEY); } catch (_) { /* egal */ }

/** Quelle ('n:<Knoten>' | 't:<Lernthema>') vorwählen – für „⋯ → 🤖 KI-Prompt“ im Notizbuch. */
export function presetPromptMaterial(source) {
  preset = source;
}

/** Auswahl leeren: beim Öffnen der Seite und nach jedem erzeugten Prompt. */
export function resetPromptMaterial() {
  preset = null;
  for (const m of instances) m.clear();
}

/** Eigene Dokumente im Baum des Notizbuchs; mit einem Dokument sind Lernthema und Dokument eine Zeile. */
function materialEntries(data) {
  const ok = data && !data.message ? data : {};
  const nodes = new Map((ok.nodes || []).map((n) => [n.id, n]));
  const placeOf = new Map((ok.placements || []).map((p) => [p.topicId, p.nodeId]));
  const pathOf = (t) => {
    const out = [t.title];
    for (let n = nodes.get(placeOf.get(t.id)); n; n = nodes.get(n.parentId)) out.unshift(n.title);
    return (out.length > 1 ? out : ['Unsortiert', ...out]).join(' › ');
  };
  return notebookEntries(ok, {
    topic: (t) => {
      const docs = (t.modules || []).filter((m) => m.type === 'document').sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0));
      const row = (m) => ({ value: m.id, icon: '📄', doc: m.title || 'Dokument', path: pathOf(t) });
      if (!docs.length) return null;
      return docs.length === 1 ? row(docs[0]) : [{ disabled: true }, ...docs.map((m) => ({ ...row(m), key: `d:${m.id}`, label: m.title || 'Dokument', depth: 1 }))];
    },
  });
}

export class PromptMaterial {
  constructor(app, box) {
    this.app = app;
    this.box = box;
    this.view = null;
    this.docs = new Map(); // id → { id, title, path }, in Baumreihenfolge
    this.on = new Set();
    instances.add(this);
  }

  clear() {
    this.on.clear();
    this._draw();
  }

  /** Baum laden und zeichnen; wird auch nach „⋯ → 🤖 KI-Prompt“ und beim Aufklappen gerufen. */
  async render() {
    const data = await this.app.api.getNotebooks().catch(() => null);
    const entries = materialEntries(data);
    this.docs = new Map();
    for (const e of entries) if (e.doc) this.docs.set(e.value, { id: e.value, title: e.doc, path: e.path });
    for (const id of [...this.on]) if (!this.docs.has(id)) this.on.delete(id);
    const openChecked = !!preset;
    if (preset) { this._select(entries, preset); preset = null; }
    if (this.view) this.view.update(entries, { openChecked });
    else {
      this.box.innerHTML = `
        <p class="hint">Der Text der angekreuzten Dokumente kommt in den Prompt, Anhänge sind nicht nötig. Ein Häkchen am Ordner nimmt alles darunter.</p>
        <div class="pm-chosen"></div>
        <div class="pt-box pt-small"></div>
        <span class="hint pm-size"></span>`;
      this.view = mountTargetTree(this.box.querySelector('.pt-box'), entries, null, {
        checks: checkSet(this.on), onChange: () => this._drawChosen(),
        placeholder: '🔍 Lernthema suchen, z. B. „javascript schleifen“', empty: 'Noch keine eigenen Dokumente im Notizbuch.',
      });
      this.box.querySelector('.pm-chosen').addEventListener('click', (e) => {
        const btn = e.target.closest('button');
        if (!btn) return;
        if (btn.dataset.id) this.on.delete(btn.dataset.id); else this.on.clear();
        this._draw();
      });
    }
    this._drawChosen();
  }

  /** Nur das unter einer Quelle (Schlüssel des Eintrags) ankreuzen. */
  _select(entries, key) {
    const at = entries.findIndex((e) => e.key === key);
    if (at < 0) return;
    this.on.clear();
    for (let i = at; i < entries.length && (i === at || entries[i].depth > entries[at].depth); i++) if (entries[i].doc) this.on.add(entries[i].value);
  }

  _draw() {
    this.view?.refresh();
    this._drawChosen();
  }

  /** Chips der gewählten Dokumente und ihre Zahl. */
  _drawChosen() {
    if (!this.view) return;
    const chosen = this._chosen();
    this.box.querySelector('.pm-chosen').innerHTML = chosen.map((d) => `
      <button type="button" class="pm-chip" data-id="${escapeAttr(d.id)}" title="${escapeAttr(`${d.path} – entfernen`)}">${escapeHtml(d.title)} ✕</button>`).join('')
      + (chosen.length > 1 ? '<button type="button" class="pm-chip pm-none">Alle entfernen</button>' : '');
    const n = chosen.length;
    this.box.querySelector('.pm-size').textContent = !n ? ''
      : n > MAX_DOCS ? `${n} Dokumente gewählt, höchstens ${MAX_DOCS} auf einmal – bitte weniger ankreuzen.`
        : `${n} Dokument${n === 1 ? '' : 'e'} gewählt.`;
  }

  _chosen() {
    return [...this.docs.values()].filter((d) => this.on.has(d.id));
  }

  /** Hinweis am fertigen Prompt: Was steckt als Material darin? */
  note(material) {
    if (!material?.length) return '';
    const chars = material.reduce((sum, m) => sum + String(m.text || '').length, 0);
    return ` 📓 Als Material im Prompt: ${material.length === 1 ? `„${material[0].title || 'Dokument'}“` : `${material.length} Dokumente`} (etwa ${Math.max(1, Math.round(chars / 4000))}k Tokens). Die Auswahl ist danach zurückgesetzt, für einen neuen Prompt bitte neu wählen.`;
  }

  /** Text der gewählten Dokumente für den Prompt: [{ title, path, text }]. */
  async collect() {
    const chosen = this._chosen();
    if (!chosen.length) return [];
    if (chosen.length > MAX_DOCS) throw new Error(`Höchstens ${MAX_DOCS} Dokumente auf einmal – bitte weniger ankreuzen.`);
    const res = await this.app.api.getDocPromptExamples(chosen.map((d) => d.id)).catch(() => null);
    if (!res?.examples) throw new Error(res?.message || 'Dokumente nicht abrufbar');
    const byId = new Map(res.examples.map((e) => [e.id, e]));
    return chosen.filter((d) => byId.has(d.id)).map((d) => ({ title: d.title, path: d.path, text: docSpecToText(byId.get(d.id).spec) }));
  }
}
