import { mountPlantLibrary } from '../../lm-editor/src/labs/plant-library-ui.js';

/**
 * 🧪 E-Labore (Menüpunkt, früher „🏭 SPS-Anlagen“): die SPS-Anlagen gemeinsam für alle SPS-Labore (SPS-Labor, SPS-Labor Pro), die Bibliothek der Anlagen des SPS-Labors als eigener Menüpunkt – Ordner anlegen,
 * umbenennen, verschieben, Anlagen ansehen, teilen, PLC-Lab-Dateien direkt in einen Ordner übernehmen.
 * Dieselbe Ansicht wie im Labor („📚 Anlage aus der Bibliothek“), nur ohne „Einsetzen“.
 * Docs: docs/plant-library.md.
 */
export class PlantLibraryView {
  constructor(app) {
    this.app = app;
    this.mounted = null;
  }

  refresh() {
    const host = document.getElementById('plantLibraryHost');
    if (!host) return;
    const status = document.getElementById('plantLibraryStatus');
    // Fortschritt (Sammel-Import) in der Zeile, Ergebnisse und Fehler zusätzlich als Hinweis
    const say = (msg) => {
      if (status) status.textContent = msg;
      if (!/^📂 PLC-Lab: \d+\//.test(msg)) this.app.showToast(msg, msg.startsWith('⚠️') ? 'error' : 'info');
    };
    if (this.mounted) { void this.mounted.refresh(); return; }
    this.mounted = mountPlantLibrary(host, { lib: window.lmPlantLibrary, say, wide: true });
  }
}
