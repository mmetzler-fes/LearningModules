// Ein gespeichertes Modul als .zlm herunterladen (Dokument mit Quizzen, Bildern und eigener Beschriftung,
// oder ein Lernmodul ohne Dokument). Die Datei öffnet der lm-editor auch offline; „📂 Datei öffnen“ holt sie zurück.
import { downloadBlob } from './api.js';

const token = () => sessionStorage.getItem('lm_token') || localStorage.getItem('lm_token');

/** → true bei Erfolg; sonst Error mit der Meldung des Servers. */
export async function downloadModuleZlm(moduleId) {
  const res = await fetch(`/api/github-backup/zlm?id=${encodeURIComponent(moduleId)}`, { headers: token() ? { Authorization: `Bearer ${token()}` } : {} });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.data) throw new Error(data?.message || '.zlm ließ sich nicht erstellen.');
  const bytes = Uint8Array.from(atob(data.data), (c) => c.charCodeAt(0));
  downloadBlob(new Blob([bytes], { type: 'application/vnd.lm-editor.zlm+zip' }), data.fileName || 'Lernmodul.zlm');
  return true;
}
