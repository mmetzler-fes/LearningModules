import { dtwMatches } from '../../lm-editor/src/modules/answer-eval.js';

// ==================== LERNBEGLEITUNG: WAS STIMMT, WAS NICHT ====================
//
// Nach einem falschen Versuch zeigt die Eule, welche Antworten schon stimmen (grün)
// und welche nicht (rot) – ohne die richtige Antwort zu verraten. Was noch fehlt
// (leere Lücke, nicht angekreuzt), bleibt offen bzw. nur gestrichelt.
// Wahr/Falsch bleibt ohne Markierung: Dort wäre „rot“ schon die Lösung.

const MARKS = ['cmp-right', 'cmp-wrong', 'dtw-correct', 'dtw-wrong', 'dtw-missing'];

/** Markierungen entfernen (vor dem nächsten Versuch oder sobald etwas geändert wird). */
export function clearMarks(root) {
  if (!root) return;
  root.querySelectorAll('.cmp-marked').forEach((el) => {
    el.classList.remove('cmp-marked', ...MARKS);
  });
}

const mark = (el, right) => el.classList.add('cmp-marked', right ? 'cmp-right' : 'cmp-wrong');

/** Markiert die Antworten einer Aufgabe; liefert, ob es dafür eine Markierung gibt. */
export function markAnswers(mod, root) {
  if (!mod || !root) return false;
  clearMarks(root);
  const content = mod.content || {};
  let any = false;
  switch (mod.type) {
    case 'dragTheWords':
      root.querySelectorAll('.dtw-drop-zone').forEach((z) => {
        const current = (z.dataset.currentWord || '').trim();
        z.classList.add('cmp-marked', !current ? 'dtw-missing' : dtwMatches(current, z.dataset.correctWord) ? 'dtw-correct' : 'dtw-wrong');
        any = true;
      });
      break;
    case 'fillInTheBlanks':
      root.querySelectorAll('input[data-answer]').forEach((inp) => {
        const given = inp.value.trim();
        if (!given) return;
        const alts = inp.dataset.answer.split('/').map((a) => a.trim()).filter(Boolean);
        mark(inp, alts.some((alt) => (content.caseSensitive ? given === alt : given.toLowerCase() === alt.toLowerCase())));
        any = true;
      });
      break;
    case 'multipleChoice':
      // Nur das Angekreuzte: richtig oder falsch. Nicht Angekreuztes verrät nichts.
      root.querySelectorAll('input[name="mc-answer"]').forEach((inp) => {
        if (!inp.checked) return;
        mark(inp.closest('label') || inp, inp.dataset.correct === 'true');
        any = true;
      });
      break;
    case 'markTheWords':
      root.querySelectorAll('#wordsArea span[data-correct].selected').forEach((s) => {
        mark(s, s.dataset.correct === 'true');
        any = true;
      });
      break;
    default:
      break;
  }
  if (any && !root._cmpWatch) {
    // Sobald der Schüler etwas ändert, gilt die Markierung nicht mehr.
    root._cmpWatch = true;
    const reset = () => clearMarks(root);
    root.addEventListener('input', reset);
    root.addEventListener('change', reset);
    root.addEventListener('pointerdown', (e) => { if (e.target.closest?.('.cmp-marked, .dtw-chip, .dtw-drop-zone')) reset(); });
  }
  return any;
}
