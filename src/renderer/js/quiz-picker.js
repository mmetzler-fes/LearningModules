import { notebookEntries } from './target-tree.js';
import { pickTarget } from './views/pick-target.js';

/**
 * Quiz einfügen – für den Dokument-Editor (docspec-editor.js). Wählbar ist jedes eigene Quiz aus dem
 * Lernnotizbuch, auch aus anderen Lernthemen: Das Dokument verweist nur darauf (docs/dokumente.md).
 * Oben stehen die Quizze dieses Lernthemas, darunter das Notizbuch als Baum, offen bis zum jetzigen
 * Abschnitt. Dokumente, Untermodule und das Dokument selbst (`own`) fehlen – sie sind kein Quiz.
 * Ergebnis: `{ type: 'quiz', module, title }` oder null.
 */
const isQuiz = (m, own) => m && m.id && m.id !== own && !m.parentId && m.type !== 'document' && m.type !== 'htmlAppUnit';

/** Daten des Lernmodul-Notizbuchs – der Editor hat kein `app`, deshalb direkt. */
export async function notebookData() {
  try {
    const token = sessionStorage.getItem('lm_token') || localStorage.getItem('lm_token') || '';
    const res = await fetch('/api/notebooks', { headers: { Authorization: `Bearer ${token}` } });
    return res.ok ? await res.json() : null;
  } catch (_) { return null; }
}

/** Ordner, in dem ein Lernthema liegt: ID, null = „Unsortiert“, undefined = unbekannt. */
export const placeIn = (data, topicId) => (topicId ? (data?.placements || []).find((p) => p.topicId === topicId)?.nodeId ?? null : undefined);

export async function pickQuiz(modules, own = null, topicId = null) {
  const data = await notebookData();
  const quizRow = (m, depth) => ({
    key: `m:${m.id}`, icon: '🧩', label: m.title || m.type, depth, value: { type: 'quiz', module: m.id, title: m.title || 'Quiz' },
    note: m.moduleSelected === false ? '○ ausgeschaltet' : '',
  });
  const byOrder = (a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0);
  const here = (modules || []).filter((m) => isQuiz(m, own));
  const entries = [
    ...(here.length ? [{ key: 'own', icon: '📘', label: 'In diesem Lernthema', depth: 0, disabled: true, heading: true, open: true }, ...here.map((m) => quizRow(m, 1))] : []),
    ...notebookEntries(data, {
      here: placeIn(data, topicId),
      node: () => ({ heading: true }),
      topic: (t) => {
        const quizzes = t.id === topicId ? [] : (t.modules || []).filter((m) => isQuiz(m, own)).sort(byOrder);
        return quizzes.length ? [{ disabled: true }, ...quizzes.map((m) => quizRow(m, 1))] : null;
      },
    }),
  ];
  return (await pickTarget('🧩 Quiz einfügen', entries, {
    hint: 'Ein Quiz aus deinem Lernnotizbuch – auch aus einem anderen Lernthema. Das Dokument verweist nur darauf: Änderst du das Quiz, ändert es sich überall. Im Durchlauf bearbeiten Schüler es direkt im Blatt, im Druck stehen QR-Code und Adresse.',
    placeholder: '🔍 Quiz, Lernthema oder Ordner suchen …',
    empty: 'Es gibt noch kein Quiz. Lege es zuerst als Modul in einem Lernthema an und füge es dann hier ein.',
  })) ?? null;
}
