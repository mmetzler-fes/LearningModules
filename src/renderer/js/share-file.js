// ==================== PDF TEILEN (iPad: direkt an GoodNotes) ====================
//
// „Teilen“ in Safari gibt nur die Adresse weiter – GoodNotes lädt sie ohne die
// Anmeldung und bekommt den Anmeldebildschirm. Hier geht die fertige Datei
// über das Teilen-Menü des Geräts (Web Share API mit Dateien). Das Menü darf
// nur direkt nach einem Tippen öffnen; nach dem Erzeugen (einige Sekunden)
// fragt deshalb ein kleiner Dialog noch einmal.

import { escapeHtml } from './utils.js';

/** Kann das Gerät Dateien teilen (iPad/iPhone, Android, manche Desktop-Browser)? */
export function canShareFiles() {
  try {
    if (!navigator.canShare || !navigator.share) return false;
    return navigator.canShare({ files: [new File([new Blob(['%PDF'])], 'x.pdf', { type: 'application/pdf' })] });
  } catch (_) {
    return false;
  }
}

/** Dateiname aus Content-Disposition (filename*=UTF-8''…), sonst `fallback`. */
export function fileNameOf(res, fallback) {
  const cd = res?.headers?.get?.('Content-Disposition') || '';
  const m = cd.match(/filename\*=UTF-8''([^;]+)/i) || cd.match(/filename="?([^";]+)"?/i);
  let name = fallback;
  if (m) { try { name = decodeURIComponent(m[1]); } catch (_) { name = m[1]; } }
  name = String(name || 'Dokument').replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Dokument';
  return /\.pdf$/i.test(name) ? name : `${name}.pdf`;
}

/**
 * Fertiges PDF ausliefern: teilen können → Dialog „📤 Teilen“ (GoodNotes, Dateien, AirDrop …)
 * und „Öffnen“; sonst im vorher geöffneten Fenster `win` bzw. einem neuen anzeigen.
 */
export function deliverPdf(blob, name, win = null) {
  const url = URL.createObjectURL(blob);
  if (!canShareFiles()) {
    if (win) win.location.href = url; else window.open(url, '_blank');
    return;
  }
  win?.close();
  shareDialog(new File([blob], name, { type: 'application/pdf' }), {
    heading: '📄 PDF ist fertig',
    go: '📤 Teilen – z. B. an GoodNotes',
    fail: '„Öffnen“ zeigt das PDF – dort über ⬆ teilen.',
    open: { label: 'Öffnen', onClick: () => window.open(url, '_blank') },
  });
}

/**
 * Andere fertige Datei (z. B. .zlm) teilen: Dialog „📤 Teilen“ (Dateien, AirDrop, Mail …) und „Speichern“.
 * Kann das Gerät keine Dateien teilen, wird sie gleich heruntergeladen.
 */
export function shareFile(blob, name, type = blob.type || 'application/octet-stream') {
  const file = new File([blob], name, { type });
  let ok = false;
  try { ok = !!navigator.canShare?.({ files: [file] }) && !!navigator.share; } catch (_) { ok = false; }
  if (!ok) { save(blob, name); return; }
  shareDialog(file, {
    heading: '📦 Datei ist fertig',
    go: '📤 Teilen – z. B. in Dateien sichern',
    fail: '„Speichern“ lädt die Datei herunter.',
    open: { label: 'Speichern', onClick: () => save(blob, name) },
  });
}

function save(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

/** Das Teilen-Menü darf nur direkt nach einem Tippen öffnen – deshalb fragt ein kleiner Dialog noch einmal. */
function shareDialog(file, { heading, go, fail, open }) {
  const name = file.name;
  document.getElementById('lmShareOverlay')?.remove();
  const overlay = document.createElement('div');
  overlay.id = 'lmShareOverlay';
  overlay.className = 'confirm-overlay';
  overlay.innerHTML = `<div class="import-modules-card" style="max-width:420px; text-align:center">
    <h3>${escapeHtml(heading)}</h3>
    <p class="hint">${escapeHtml(name)}</p>
    <p class="login-error hidden" id="lmShareErr"></p>
    <div style="display:flex; flex-direction:column; gap:8px; margin-top:12px">
      <button type="button" class="btn btn-primary btn-full" id="lmShareGo">${escapeHtml(go)}</button>
      <button type="button" class="btn btn-secondary btn-full" id="lmShareOpen">${escapeHtml(open.label)}</button>
      <button type="button" class="btn btn-secondary btn-full" id="lmShareClose">Schließen</button>
    </div></div>`;
  document.body.appendChild(overlay);
  const close = () => overlay.remove();
  overlay.querySelector('#lmShareGo').addEventListener('click', async () => {
    try {
      await navigator.share({ files: [file], title: name.replace(/\.[a-z0-9]+$/i, '') });
      close();
    } catch (err) {
      if (err?.name === 'AbortError') return; // Menü geschlossen – Dialog bleibt
      const e = overlay.querySelector('#lmShareErr');
      e.textContent = `Teilen ging nicht (${err?.message || err}). ${fail}`;
      e.classList.remove('hidden');
    }
  });
  overlay.querySelector('#lmShareOpen').addEventListener('click', () => { open.onClick(); close(); });
  overlay.querySelector('#lmShareClose').addEventListener('click', close);
}
