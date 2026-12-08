// ==================== AUFZEICHNUNG FÜR DIE FEHLERSUCHE (iPad: „nichts geht mehr“) ====================
//
// Merkt sich auf dem Gerät die letzten Berührungen und Klicks – samt dem Element, das an der Stelle oben lag –
// und jede Sekunde einen Herzschlag. Übersteht einen Neustart der App: Das nächste 💬 Feedback schickt die
// Aufzeichnung der vorigen Sitzung mit. Hören die Herzschläge kurz nach dem letzten Antippen auf, hing die Seite;
// laufen sie weiter, war sie lebendig und etwas hat die Klicks abgefangen (siehe ✋ bzw. „oben“).
// Keine Inhalte, nur Elementnamen.

const KEY = 'lm_trace';
const MAX = 40;
let prev = null;
let cur = null;
let dirty = false;

const name = (el) => {
  if (!el || el.nodeType !== 1) return String(el?.nodeName || '-');
  const x = el.closest?.('button, a, input, [data-sol], [data-pbtn], [data-pcreate], [data-body], .ws-bar, .ink-bar, .sps-hsplit, .sps-vsplit, .pro-split, .lab-live, .sps-full') || el;
  const cls = String(x.className?.baseVal ?? x.className ?? '').split(/\s+/).filter(Boolean).slice(0, 2).join('.');
  return `${x.tagName.toLowerCase()}${cls ? `.${cls}` : ''}`.slice(0, 48);
};

function save() {
  if (!dirty) return;
  dirty = false;
  try { localStorage.setItem(KEY, JSON.stringify(cur)); } catch (_) { /* voll oder privat */ }
}

function note(e) {
  const t = Date.now() - cur.t0;
  const who = e.pointerType ? e.pointerType[0] : e.touches ? `t${e.touches.length}` : '';
  const x = e.clientX ?? e.touches?.[0]?.clientX ?? e.changedTouches?.[0]?.clientX;
  const y = e.clientY ?? e.touches?.[0]?.clientY ?? e.changedTouches?.[0]?.clientY;
  const top = Number.isFinite(x) ? name(document.elementFromPoint(x, y)) : '';
  const tgt = name(e.target);
  const entry = [Math.round(t / 100) / 10, `${e.type}${who ? `:${who}` : ''} ${tgt}${top && top !== tgt ? ` (oben ${top})` : ''}`];
  cur.ev.push(entry);
  if (cur.ev.length > MAX) cur.ev.shift();
  dirty = true;
  // Nach dem Durchlauf: Standard verhindert? (am iPad kommt dann kein Klick)
  setTimeout(() => { if (e.defaultPrevented) { entry[1] += ' ✋'; dirty = true; } save(); }, 0);
}

export function initInputTrace() {
  try { prev = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (_) { prev = null; }
  cur = { t0: Date.now(), at: new Date().toISOString(), beat: 0, ev: [] };
  for (const t of ['pointerdown', 'pointerup', 'pointercancel', 'touchstart', 'touchend', 'click', 'gesturestart']) {
    document.addEventListener(t, note, { capture: true, passive: true });
  }
  // Herzschlag: Sekunden seit Start, auf dem Gerät gemerkt
  setInterval(() => { cur.beat = Math.round((Date.now() - cur.t0) / 1000); cur.full = !!document.querySelector('.sps-full'); dirty = true; save(); }, 1000);
}

/** Für das Feedback: diese und die vorige Sitzung (kompakt). */
export function traceForFeedback() {
  const pack = (s) => (s ? { at: s.at, beat: s.beat, full: s.full, ev: (s.ev || []).map(([t, x]) => `${t} ${x}`) } : null);
  return { now: pack(cur), before: pack(prev) };
}
