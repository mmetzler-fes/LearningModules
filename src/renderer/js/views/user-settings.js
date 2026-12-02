// ==================== EINSTELLUNGEN DER LEHRKRAFT ====================

/**
 * Persönliche Einstellungen der Oberfläche, am Konto gespeichert und damit auf
 * allen Geräten gleich (PATCH /api/auth/settings, auth.service.ts:
 * USER_SETTINGS). Der Stift-Editor liest sie über window.appSettings.
 */
export class UserSettingsDialog {
  constructor(app) {
    this.app = app;
    document.getElementById('btnUserSettings')?.addEventListener('click', () => this.open());
  }

  /** Aktuelle Einstellungen des angemeldeten Kontos. */
  get() {
    return this.app.state.currentUser?.settings || {};
  }

  /** Ändern und speichern; true, wenn der Server es übernommen hat. */
  async set(patch) {
    const res = await this.app.api.saveUserSettings(patch).catch(() => null);
    if (!res?.success) return false;
    if (this.app.state.currentUser) this.app.state.currentUser.settings = res.settings;
    // Offene Ansichten (Modul-Editor: Kopfzeile der Vorlage) passen sich gleich an.
    window.dispatchEvent(new CustomEvent('lm-settings', { detail: res.settings }));
    return true;
  }

  open() {
    const s = this.get();
    const overlay = document.createElement('div');
    overlay.className = 'confirm-overlay';
    overlay.innerHTML = `<div class="import-modules-card" role="dialog" aria-modal="true">
        <h3>⚙️ Einstellungen</h3>
        <p class="hint">Gelten für dein Konto auf allen Geräten.</p>
        <label class="tag-filter-mode"><input type="checkbox" name="inkTemplateHead" ${s.inkTemplateHead !== false ? 'checked' : ''} />
          <span>🖨 Kopfzeile der Vorlage (Logo, Titel) – beim Drucken, im Stift-Editor und im Modul-Editor</span></label>
        <p class="hint">Vorgabe: Im Druckdialog lässt sie sich je Druck abwählen, im Stift-Editor über den Knopf neben 🖨. Im Modul-Editor steht sie nur zur Ansicht über dem Blatt.</p>
        <h4>📐 Grafiken (draw.io)</h4>
        <div class="ds-para-grid">
          <label>Seite<select name="drawioOrientation">
            ${[['doc', 'A4 wie das Dokument'], ['portrait', 'A4 Hochformat'], ['landscape', 'A4 Querformat']].map(([v, l]) => `<option value="${v}" ${(s.drawioOrientation || 'doc') === v ? 'selected' : ''}>${l}</option>`).join('')}
          </select></label>
          <label>Raster<select name="drawioGridMm" data-number>
            ${[[1, '1 mm (Vorgabe)'], [2.5, '2,5 mm'], [5, '5 mm (Karo)'], [10, '1 cm']].map(([v, l]) => `<option value="${v}" ${Number(s.drawioGridMm || 1) === v ? 'selected' : ''}>${l}</option>`).join('')}
          </select></label>
        </div>
        <p class="hint">Gilt für neue Grafiken und Bilder, die zum ersten Mal in draw.io geöffnet werden; danach merkt sich jede Grafik ihre Einstellung (draw.io: Datei → Seite einrichten).</p>
        <label class="tag-filter-mode"><input type="checkbox" name="importLayouts" ${s.importLayouts ? 'checked' : ''} />
          <span>🧪 Import (Probe): übereinanderliegende Bilder, Zeichnungen und Textrahmen als ein Zeichenrahmen übernehmen</span></label>
        <p class="hint">Bilder, über denen in LibreOffice Kurven, Linien oder Beschriftungen liegen, bleiben dann zusammen: unten die Grafik, darüber die Textrahmen als Text. Nur beim Import mit LibreOffice (.odt, .docx).</p>
        <div class="confirm-actions"><button type="button" class="btn btn-primary" data-close>Fertig</button></div>
      </div>`;
    document.body.appendChild(overlay);
    const close = () => overlay.remove();
    overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
    overlay.querySelector('[data-close]').addEventListener('click', close);
    overlay.querySelectorAll('select[name]').forEach((sel) => sel.addEventListener('change', async () => {
      const value = sel.hasAttribute('data-number') ? Number(sel.value) : sel.value;
      if (!(await this.set({ [sel.name]: value }))) this.app.showToast('Die Einstellung ließ sich nicht speichern.', 'error');
    }));
    overlay.querySelectorAll('input[type="checkbox"]').forEach((box) => box.addEventListener('change', async () => {
      if (!(await this.set({ [box.name]: box.checked }))) {
        box.checked = !box.checked;
        this.app.showToast('Die Einstellung ließ sich nicht speichern.', 'error');
      }
    }));
  }
}
