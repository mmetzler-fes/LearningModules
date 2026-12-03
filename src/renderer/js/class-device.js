// ==================== ANMELDUNG AUF DIESEM GERÄT ====================
//
// Name und PIN einmal je Gerät (docs/quick-link.md). Gespeichert ist nur ein signierter Ausweis, nie
// die PIN; eine neue PIN macht ihn ungültig. Klassenlinks fragen dann „Angemeldet als …“.

const keyOf = (classId) => `lm_class_device:${classId}`;

/**
 * Ist auf diesem Gerät eine Lehrkraft angemeldet (lm_token, api.js)? Dann ist jede Schüleranmeldung hier nur
 * ein Test: Sie gilt bis zum Schließen von App bzw. Browser (sessionStorage), die der Lehrkraft bleibt.
 */
export function teacherOnDevice() {
  try { return !!(localStorage.getItem('lm_token') || sessionStorage.getItem('lm_token')); } catch (_) { return false; }
}

/** Wo Schüleranmeldungen liegen: beim Schüler dauerhaft, bei einer Lehrkraft nur für die Sitzung. */
export function studentStore() {
  return teacherOnDevice() ? sessionStorage : localStorage;
}

/** Schüleranmeldungen, die früher dauerhaft auf dem Gerät einer Lehrkraft gespeichert wurden, entfernen. */
export function forgetStudentsOfTeacher() {
  try {
    for (const k of Object.keys(localStorage)) {
      if (k.startsWith('lm_class_device:') || k === 'lm_classbooks' || k === 'lm_cb_all') localStorage.removeItem(k);
    }
  } catch (_) { /* nichts zu tun */ }
}

export function rememberedStudent(classId) {
  if (!classId) return null;
  try {
    const v = JSON.parse(studentStore().getItem(keyOf(classId)));
    return v?.ticket && v?.name ? v : null;
  } catch (_) {
    return null;
  }
}

export function rememberStudent(classId, { ticket, name }) {
  if (!classId) return;
  try { studentStore().setItem(keyOf(classId), JSON.stringify({ ticket, name })); } catch (_) { /* ohne Speicher fragt der Link wieder */ }
}

export function forgetStudent(classId) {
  try { localStorage.removeItem(keyOf(classId)); sessionStorage.removeItem(keyOf(classId)); } catch (_) { /* nichts zu tun */ }
}
