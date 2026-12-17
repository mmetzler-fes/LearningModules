import { escapeHtml, escapeAttr } from '../utils.js';
import { docSpecToText } from '../ai-prompt.js';
import { materialTree, filterMaterial } from '../material-tree.js';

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

export class PromptMaterial {
  constructor(app, box) {
    this.app = app;
    this.box = box;
    this.tree = [];
    this.docs = new Map(); // id → { id, title, path }, in Baumreihenfolge
    this.on = new Set();
    this.open = new Set();
    instances.add(this);
  }

  clear() {
    this.on.clear();
    this._draw();
  }

  /** Baum laden und zeichnen; wird auch nach „⋯ → 🤖 KI-Prompt“ und beim Aufklappen gerufen. */
  async render() {
    const data = await this.app.api.getNotebooks().catch(() => null);
    this.tree = materialTree(data && !data.message ? data : {});
    this.docs = new Map(this.tree.flatMap((e) => e.docs).map((d) => [d.id, d]));
    this.on = new Set([...this.on].filter((id) => this.docs.has(id)));
    if (preset) { this._select(preset); preset = null; }
    if (!this.box.querySelector('.pm-tree')) {
      this.box.innerHTML = `
        <p class="hint">Der Text der angekreuzten Dokumente kommt in den Prompt, Anhänge sind nicht nötig. Ein Häkchen am Ordner nimmt alles darunter.</p>
        <div class="pm-chosen"></div>
        <input type="search" class="pm-filter" placeholder="🔍 Lernthema suchen, z. B. „javascript schleifen“" aria-label="Lernthemen filtern" autocomplete="off" />
        <div class="pm-tree"></div>
        <span class="hint pm-size"></span>`;
      this.box.querySelector('.pm-filter').addEventListener('input', () => this._draw());
      this.box.querySelector('.pm-tree').addEventListener('click', (e) => {
        const key = e.target.closest('.pm-twisty')?.dataset.key;
        if (!key) return;
        if (this.open.has(key)) this.open.delete(key); else this.open.add(key);
        this._draw();
      });
      this.box.querySelector('.pm-tree').addEventListener('change', (e) => {
        const entry = this._shown.get(e.target.dataset.key);
        for (const d of entry?.docs || []) if (e.target.checked) this.on.add(d.id); else this.on.delete(d.id);
        this._draw();
      });
      this.box.querySelector('.pm-chosen').addEventListener('click', (e) => {
        const btn = e.target.closest('button');
        if (!btn) return;
        if (btn.dataset.id) this.on.delete(btn.dataset.id); else this.on.clear();
        this._draw();
      });
    }
    this._draw();
  }

  /** Alles unter einer Quelle ankreuzen und den Weg dorthin aufklappen. */
  _select(key) {
    const walk = (list, above) => list.some((e) => {
      if (e.key !== key) return walk(e.kids, [...above, e.key]);
      this.on = new Set(e.docs.map((d) => d.id));
      for (const k of above) this.open.add(k);
      return true;
    });
    walk(this.tree, []);
  }

  _draw() {
    const box = this.box.querySelector('.pm-tree');
    if (!box) return;
    const focus = box.contains(document.activeElement) ? [document.activeElement.className, document.activeElement.dataset.key] : null;
    const query = this.box.querySelector('.pm-filter').value.trim();
    this._shown = new Map();
    const draw = (e, depth) => {
      this._shown.set(e.key, e);
      const n = e.docs.filter((d) => this.on.has(d.id)).length;
      const open = e.kids.length > 0 && ((query && e.open) || this.open.has(e.key));
      return `<div class="pm-row ${query && e.hit ? 'pm-hit' : ''}" style="--depth:${depth}">
          ${e.kids.length ? `<button type="button" class="pm-twisty" data-key="${escapeAttr(e.key)}" aria-expanded="${open}" aria-label="${open ? 'Zuklappen' : 'Aufklappen'}">${open ? '▾' : '▸'}</button>` : '<span class="pm-twisty-space"></span>'}
          <label><input type="checkbox" class="pm-check" data-key="${escapeAttr(e.key)}" ${n && n === e.docs.length ? 'checked' : ''} ${n && n < e.docs.length ? 'data-some' : ''} />
            <span>${e.icon} ${escapeHtml(e.title)}${e.kids.length ? ` <span class="hint">${n ? `${n} von ` : ''}${e.docs.length}</span>` : ''}</span></label>
        </div>${open ? e.kids.map((k) => draw(k, depth + 1)).join('') : ''}`;
    };
    box.innerHTML = filterMaterial(this.tree, query).map((e) => draw(e, 0)).join('')
      || `<p class="hint">${query ? 'Kein Lernthema mit Dokument passt zum Filter.' : 'Noch keine eigenen Dokumente im Notizbuch.'}</p>`;
    box.querySelectorAll('[data-some]').forEach((c) => { c.indeterminate = true; });
    if (focus) [...box.querySelectorAll('[data-key]')].find((x) => x.className === focus[0] && x.dataset.key === focus[1])?.focus({ preventScroll: true });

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
