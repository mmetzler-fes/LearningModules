import { mountPlantLibrary } from '../../lm-editor/src/labs/plant-library-ui.js';

/**
 * 🧪 E-Labore (Menüpunkt, früher „🏭 SPS-Anlagen“): Reiter SPS-Labor und SPS-Labor Pro, darunter die Bibliothek der Anlagen des SPS-Labors als eigener Menüpunkt – Ordner anlegen,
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
    // Reiter SPS-Labor | SPS-Labor Pro: je Labor seine Hinweise; die Anlagen-Bibliothek gilt für beide.
    const tabs = document.getElementById('elabTabs');
    if (tabs && !tabs.dataset.ready) {
      tabs.dataset.ready = '1';
      tabs.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-elab]');
        if (!btn) return;
        tabs.querySelectorAll('[data-elab]').forEach((b) => b.classList.toggle('active', b === btn));
        document.querySelectorAll('[data-elab-info]').forEach((p) => p.classList.toggle('hidden', p.dataset.elabInfo !== btn.dataset.elab));
      });
    }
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
