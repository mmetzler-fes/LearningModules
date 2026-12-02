/**
 * Bildwerkzeuge für den Arbeitsblatt-Editor (Modultyp "Text / Arbeitsblatt").
 *
 * - "🖼 Bild einfügen" an der Schreibmarke; auch Einfügen aus der
 *   Zwischenablage (Screenshot) und Hineinziehen einer Bilddatei.
 * - Klick auf ein Bild wählt es aus; darunter erscheint eine Leiste:
 *   Breite, Lage (im Text, links/rechts umflossen, eigene Zeile), Rahmen,
 *   Beschreibung (Alt-Text), nach oben/unten verschieben, ersetzen, löschen.
 *
 * Gespeichert wird nur, was die Bereinigung erlaubt: width-Attribut und die
 * festen Klassen aus WORKSHEET_IMAGE_CLASSES (utils.js). Große Fotos werden
 * beim Einfügen verkleinert – sie landen als data:-Bild im Modul.
 *
 * Klassisches Skript (wie content-editors.js), daher eine globale Klasse.
 */
(function () {
  const MAX_EDGE = 1600;            // längste Kante nach dem Verkleinern
  const KEEP_BYTES = 600 * 1024;    // kleinere Dateien bleiben unverändert
  const LAYOUTS = [
    { cls: '', icon: '⎵', title: 'Im Text (wie ein Buchstabe)' },
    { cls: 'ws-float-left', icon: '⬅', title: 'Links, Text fließt rechts vorbei' },
    { cls: 'ws-img-center', icon: '⬛', title: 'Eigene Zeile, mittig' },
    { cls: 'ws-img-right', icon: '⇥', title: 'Eigene Zeile, rechts' },
    { cls: 'ws-float-right', icon: '➡', title: 'Rechts, Text fließt links vorbei' },
  ];
  const LAYOUT_CLASSES = LAYOUTS.map((l) => l.cls).filter(Boolean);

  // ---- Bild weitergeben (LibreOffice Draw, Office …) ----

  /** Bilddaten der Quelle als Blob (data:, eigene /api-Adresse oder erlaubte fremde). */
  async function imageBlob(img) {
    const res = await fetch(img.currentSrc || img.src);
    if (!res.ok) throw new Error('Das Bild ließ sich nicht laden.');
    return res.blob();
  }

  /** Bild als PNG (Zeichnung in Originalgröße, Foto in seiner Auflösung). */
  async function pngBlob(img) {
    const blob = await imageBlob(img);
    if (blob.type === 'image/png') return blob;
    const url = URL.createObjectURL(blob);
    try {
      const pic = await new Promise((resolve, reject) => {
        const i = new Image();
        i.onload = () => resolve(i);
        i.onerror = () => reject(new Error('Das Bild ließ sich nicht umwandeln.'));
        i.src = url;
      });
      // SVG ohne feste Größe: in brauchbarer Auflösung zeichnen.
      const scale = blob.type === 'image/svg+xml' ? Math.max(1, 1600 / Math.max(pic.naturalWidth || 1, 1)) : 1;
      const canvas = document.createElement('canvas');
      canvas.width = Math.round((pic.naturalWidth || 800) * scale);
      canvas.height = Math.round((pic.naturalHeight || 600) * scale);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff'; // JPEG/SVG ohne Hintergrund wären sonst durchsichtig bzw. schwarz
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(pic, 0, 0, canvas.width, canvas.height);
      return await new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Umwandeln fehlgeschlagen.'))), 'image/png'));
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  /**
   * Bild in die Zwischenablage: PNG (das nehmen alle Programme), bei einer
   * SVG-Zeichnung zusätzlich das SVG, wo der Browser es erlaubt. Ergebnis:
   * Meldung für die Statuszeile.
   */
  async function copyImage(img) {
    if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') {
      return { ok: false, message: 'Dieser Browser kann keine Bilder kopieren – bitte „⬇ Speichern“ nehmen.' };
    }
    // Den Blob als Zusage übergeben: Safari verlangt den Aufruf direkt im Klick.
    const png = pngBlob(img);
    try {
      let svg = null;
      if (/^data:image\/svg\+xml|\.svg(\?|$)/i.test(img.getAttribute('src') || '') && ClipboardItem.supports?.('image/svg+xml')) svg = imageBlob(img);
      await navigator.clipboard.write([new ClipboardItem(svg ? { 'image/png': png, 'image/svg+xml': svg } : { 'image/png': png })]);
      return { ok: true, message: '📋 Bild kopiert – in LibreOffice Draw, Word, OneNote … mit Strg+V einfügen.' };
    } catch (err) {
      return { ok: false, message: `Kopieren ging nicht (${err.message || 'kein Zugriff'}) – bitte „⬇ Speichern“ nehmen.` };
    }
  }

  /** Bild als Datei speichern – in der Originalform (SVG bleibt SVG, Foto bleibt JPEG). */
  async function saveImage(img) {
    try {
      const blob = await imageBlob(img);
      const ext = { 'image/svg+xml': 'svg', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' }[blob.type] || 'png';
      const base = (img.getAttribute('alt') || 'Bild').replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 60) || 'Bild';
      const url = URL.createObjectURL(blob);
      const a = Object.assign(document.createElement('a'), { href: url, download: `${base}.${ext}` });
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      return { ok: true, message: `⬇ Gespeichert als ${base}.${ext}` };
    } catch (err) {
      return { ok: false, message: err.message || 'Speichern ging nicht.' };
    }
  }

  /** Meldung zeigen – in der App als Hinweis, sonst im Titel des Knopfs. */
  function tell(result) {
    if (window.appToast) window.appToast(result.message, result.ok ? 'success' : 'error');
  }

  // Auch für den Dokument-Editor (Rechtsklick auf ein Bild).
  window.appImageClipboard = { copy: copyImage, save: saveImage, tell };
  // Datei ablegen (verkleinert große Fotos) – auch für den neuen Editor.
  window.appImageStore = (file) => storeImage(file);

  const SVG_UNIT_CM = { cm: 1, mm: 0.1, in: 2.54, pt: 2.54 / 72, pc: 2.54 / 6, px: 2.54 / 96, '': 2.54 / 96 };
  const SVG_SHAPES = 'path,rect,circle,ellipse,line,polyline,polygon,text,image,use';

  /**
   * SVG auf den sichtbaren Inhalt zuschneiden: LibreOffice Draw exportiert die ganze Seite
   * (A4), die Zeichnung ist nur ein kleiner Teil davon – sonst bleibt der leere Rand im Bild
   * (und in draw.io). Misst die sichtbaren Formen im Browser, setzt viewBox/Breite/Höhe neu.
   * → { text, widthCm? } (unverändert, wenn es nichts abzuschneiden gibt).
   */
  function trimSvg(text) {
    let doc;
    try { doc = new DOMParser().parseFromString(text, 'image/svg+xml'); } catch (_) { return { text }; }
    const svg = doc.documentElement;
    if (!svg || svg.nodeName !== 'svg' || doc.querySelector('parsererror')) return { text };
    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;left:-20000px;top:0;width:2000px;height:2000px;opacity:0;pointer-events:none;overflow:hidden';
    const live = document.importNode(svg, true);
    // Unsichtbar messen, ohne Skripte (Bild-SVG soll ohnehin keine haben).
    live.querySelectorAll('script, foreignObject script').forEach((x) => x.remove());
    host.appendChild(live);
    document.body.appendChild(host);
    let box = null;
    let vb = null;
    try {
      const root = live.getScreenCTM();
      if (!root) return { text };
      const inv = root.inverse();
      const base = live.viewBox?.baseVal;
      vb = base && base.width ? { x: base.x, y: base.y, w: base.width, h: base.height } : null;
      for (const el of live.querySelectorAll(SVG_SHAPES)) {
        if (el.closest('defs, clipPath, mask, pattern, marker, symbol')) continue;
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') continue;
        const tag = el.localName;
        if (!['text', 'image', 'use'].includes(tag) && cs.fill === 'none' && cs.stroke === 'none') continue;
        if (tag === 'text' && !el.textContent.trim()) continue;
        let b;
        try { b = el.getBBox(); } catch (_) { continue; }
        if (!b || (!b.width && !b.height)) continue;
        const ctm = el.getScreenCTM();
        if (!ctm) continue;
        const m = inv.multiply(ctm);
        const sw = cs.stroke !== 'none' ? (parseFloat(cs.strokeWidth) || 0) / 2 : 0;
        for (const [x, y] of [[b.x - sw, b.y - sw], [b.x + b.width + sw, b.y - sw], [b.x - sw, b.y + b.height + sw], [b.x + b.width + sw, b.y + b.height + sw]]) {
          const p = new DOMPoint(x, y).matrixTransform(m);
          box = box ? { x0: Math.min(box.x0, p.x), y0: Math.min(box.y0, p.y), x1: Math.max(box.x1, p.x), y1: Math.max(box.y1, p.y) }
            : { x0: p.x, y0: p.y, x1: p.x, y1: p.y };
        }
      }
    } finally {
      host.remove();
    }
    if (!box || box.x1 <= box.x0 || box.y1 <= box.y0) return { text };
    // Ohne viewBox: Nutzereinheiten = Pixel der angegebenen Breite/Höhe.
    const len = (v) => { const m = /^\s*([\d.]+)\s*([a-z]*)\s*$/i.exec(v || ''); return m ? { n: Number(m[1]), unit: m[2].toLowerCase() } : null; };
    const wAttr = len(svg.getAttribute('width'));
    const hAttr = len(svg.getAttribute('height'));
    if (!vb) vb = { x: 0, y: 0, w: wAttr?.n || box.x1, h: hAttr?.n || box.y1 };
    const pad = Math.max(box.x1 - box.x0, box.y1 - box.y0) * 0.02;
    const x = box.x0 - pad;
    const y = box.y0 - pad;
    const w = box.x1 - box.x0 + 2 * pad;
    const h = box.y1 - box.y0 + 2 * pad;
    // Kaum Rand: lassen, wie es ist.
    if (w * h > vb.w * vb.h * 0.85) return { text };
    const r = (n) => Math.round(n * 1000) / 1000;
    svg.setAttribute('viewBox', `${r(x)} ${r(y)} ${r(w)} ${r(h)}`);
    let widthCm;
    if (wAttr && hAttr && wAttr.unit in SVG_UNIT_CM && wAttr.unit !== '%') {
      const sx = wAttr.n / vb.w;
      const sy = hAttr.n / vb.h;
      svg.setAttribute('width', `${r(w * sx)}${wAttr.unit}`);
      svg.setAttribute('height', `${r(h * sy)}${hAttr.unit}`);
      widthCm = w * sx * SVG_UNIT_CM[wAttr.unit];
    } else {
      svg.setAttribute('width', String(r(w)));
      svg.setAttribute('height', String(r(h)));
      widthCm = w * SVG_UNIT_CM.px;
    }
    return { text: new XMLSerializer().serializeToString(svg), widthCm };
  }
  window.appTrimSvg = trimSvg;

  /** Datei → data:-URL; Fotos über MAX_EDGE werden verkleinert, SVG auf den Inhalt zugeschnitten. */
  function readImage(file) {
    return new Promise((resolve, reject) => {
      if (!file || !/^image\/(png|jpeg|gif|webp|svg\+xml)$/.test(file.type)) {
        reject(new Error('Bitte ein Bild wählen (PNG, JPEG, GIF, WebP oder SVG).'));
        return;
      }
      if (/svg/.test(file.type)) {
        file.text().then((text) => {
          const trimmed = trimSvg(text);
          const src = `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(trimmed.text)))}`;
          resolve({ src, ...(trimmed.widthCm ? { widthCm: trimmed.widthCm } : {}) });
        }, () => reject(new Error('Die Datei ließ sich nicht lesen.')));
        return;
      }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Die Datei ließ sich nicht lesen.'));
      reader.onload = () => {
        const dataUrl = String(reader.result);
        // SVG und GIF (evtl. animiert) nicht anfassen, kleine Dateien auch nicht.
        if (/svg|gif/.test(file.type)) { resolve({ src: dataUrl }); return; }
        const img = new Image();
        img.onload = () => {
          const scale = Math.min(1, MAX_EDGE / Math.max(img.naturalWidth, img.naturalHeight));
          if (scale === 1 && file.size <= KEEP_BYTES) { resolve({ src: dataUrl, width: img.naturalWidth }); return; }
          const canvas = document.createElement('canvas');
          canvas.width = Math.round(img.naturalWidth * scale);
          canvas.height = Math.round(img.naturalHeight * scale);
          canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
          // Fotos als JPEG, Grafiken mit wenigen Farben/Transparenz als PNG.
          const src = file.type === 'image/jpeg'
            ? canvas.toDataURL('image/jpeg', 0.85)
            : canvas.toDataURL('image/png');
          resolve({ src, width: canvas.width });
        };
        img.onerror = () => resolve({ src: dataUrl });
        img.src = dataUrl;
      };
      reader.readAsDataURL(file);
    });
  }

  /**
   * Wie readImage, aber mit verbundener Nextcloud geht das (ggf. verkleinerte)
   * Bild dorthin; im Text steht dann nur der Link (views/nextcloud.js).
   * null = abgebrochen.
   */
  async function storeImage(file) {
    const data = await readImage(file);
    if (!String(data.src).startsWith('data:') || !window.appImages) return data;
    // Nextcloud oder App mit Grenze (views/image-store.js); false = abgebrochen.
    const src = await window.appImages.store(data.src, file.name || 'bild.png');
    return src ? { ...data, src } : null;
  }

  function pickFile() {
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/png,image/jpeg,image/gif,image/webp,image/svg+xml';
      input.onchange = () => resolve(input.files[0] || null);
      input.click();
    });
  }

  class WorksheetImageTools {
    /**
     * @param editor  die bearbeitbare Fläche (contenteditable)
     * @param hidden  verstecktes Feld, das den HTML-Inhalt zum Speichern hält
     * @param toolbar Werkzeugleiste des Editors (bekommt den Knopf "Bild")
     */
    constructor(editor, hidden, toolbar) {
      this.editor = editor;
      this.hidden = hidden;
      this.selected = null;
      this.savedRange = null;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'rt-btn rt-btn-image';
      btn.title = 'Bild einfügen (auch per Einfügen aus der Zwischenablage oder Hineinziehen)';
      btn.textContent = '🖼 Bild';
      btn.addEventListener('mousedown', (e) => e.preventDefault()); // Schreibmarke behalten
      btn.addEventListener('click', () => this.insertFromFile());
      toolbar.appendChild(btn);

      // Mehrere Bilder als eines einfügen (image-composer.js)
      const compose = document.createElement('button');
      compose.type = 'button';
      compose.className = 'rt-btn rt-btn-compose';
      compose.title = 'Mehrere Bilder zu einem zusammenstellen und einfügen';
      compose.textContent = '🧩';
      compose.addEventListener('mousedown', (e) => e.preventDefault());
      compose.addEventListener('click', async () => {
        if (typeof openImageComposer !== 'function') return;
        const composed = await openImageComposer();
        if (!composed) return;
        const dataUrl = window.appImages ? await window.appImages.store(composed, 'zusammenstellung.png') : composed;
        if (!dataUrl) return;
        const el = document.createElement('img');
        el.src = dataUrl;
        el.alt = 'Bildzusammenstellung';
        el.setAttribute('width', String(this.contentWidth()));
        el.className = 'ws-img-center';
        this.insertNode(el);
        this.select(el);
        this.changed();
      });
      toolbar.appendChild(compose);

      this.panel = this.buildPanel();
      // Zwischen Werkzeugleiste und Text – so bleibt sie auch bei langen Blättern sichtbar.
      editor.parentNode.insertBefore(this.panel, editor);

      // Schreibmarke merken, damit "Bild einfügen" an der richtigen Stelle landet.
      document.addEventListener('selectionchange', () => {
        const sel = window.getSelection();
        if (sel && sel.rangeCount && editor.contains(sel.getRangeAt(0).commonAncestorContainer)) {
          this.savedRange = sel.getRangeAt(0).cloneRange();
        }
      });

      editor.addEventListener('click', (e) => {
        if (e.target.tagName === 'IMG') this.select(e.target);
        else this.select(null);
      });
      editor.addEventListener('keydown', (e) => {
        if (!this.selected) return;
        if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); this.remove(); }
        else if (e.key === 'Escape') this.select(null);
      });
      // Bilder aus der Zwischenablage (Screenshot) – vor dem Text-Einfügen des Editors.
      editor.addEventListener('paste', (e) => {
        const file = [...(e.clipboardData?.files || [])].find((f) => f.type.startsWith('image/'));
        if (!file) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        this.insertFile(file);
      }, true);
      editor.addEventListener('drop', (e) => {
        const file = [...(e.dataTransfer?.files || [])].find((f) => f.type.startsWith('image/'));
        if (!file) return;
        e.preventDefault();
        const range = document.caretRangeFromPoint?.(e.clientX, e.clientY);
        if (range) this.savedRange = range;
        this.insertFile(file);
      });
    }

    // ---- Einfügen ----

    async insertFromFile() {
      const file = await pickFile();
      if (file) this.insertFile(file);
    }

    async insertFile(file) {
      let img;
      try {
        img = await storeImage(file);
      } catch (err) {
        window.alert(err.message);
        return;
      }
      if (!img) return;
      const el = document.createElement('img');
      el.src = img.src;
      el.alt = (file.name || '').replace(/\.[^.]+$/, '');
      // Nicht breiter als die Fläche – die Breite lässt sich danach anpassen.
      const max = this.contentWidth();
      if (img.width) el.setAttribute('width', String(Math.min(img.width, max)));
      el.className = 'ws-img-center';
      this.insertNode(el);
      this.select(el);
      this.changed();
    }

    /** Bild als eigenen Absatz an der gemerkten Schreibmarke (sonst am Ende). */
    insertNode(el) {
      const p = document.createElement('p');
      p.appendChild(el);
      const range = this.savedRange && this.editor.contains(this.savedRange.commonAncestorContainer) ? this.savedRange : null;
      let block = range ? range.startContainer : null;
      while (block && block !== this.editor && block.parentNode !== this.editor) block = block.parentNode;
      if (block && block !== this.editor) block.after(p);
      else this.editor.appendChild(p);
    }

    contentWidth() {
      const style = getComputedStyle(this.editor);
      return Math.max(100, Math.round(this.editor.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)));
    }

    // ---- Auswahl und Leiste ----

    buildPanel() {
      const panel = document.createElement('div');
      panel.className = 'ws-image-panel hidden';
      panel.innerHTML = `
        <span class="ws-image-panel-title">🖼 Bild</span>
        <label class="ws-image-width" title="Breite im Verhältnis zur Seitenbreite">
          Breite <input type="range" min="10" max="100" step="5" class="ws-width-range" />
          <span class="ws-width-value"></span>
        </label>
        <span class="ws-image-group" role="group" aria-label="Lage">
          ${LAYOUTS.map((l) => `<button type="button" class="rt-btn ws-layout" data-cls="${l.cls}" title="${l.title}">${l.icon}</button>`).join('')}
        </span>
        <label class="ws-image-check" title="Dünner Rahmen um das Bild"><input type="checkbox" class="ws-border" /> Rahmen</label>
        <input type="text" class="ws-alt" placeholder="Beschreibung (für Screenreader)" maxlength="200" />
        <span class="ws-image-group">
          <button type="button" class="rt-btn ws-up" title="Einen Absatz nach oben">▲</button>
          <button type="button" class="rt-btn ws-down" title="Einen Absatz nach unten">▼</button>
          <button type="button" class="rt-btn ws-draw hidden" title="Die Zeichnung als .odg in LibreOffice Draw bearbeiten (Nextcloud)">🖍 In Draw bearbeiten</button>
          <button type="button" class="rt-btn ws-drawio hidden" title="Im Vollbild mit draw.io bearbeiten – Teile verschieben, Linien, Text und Formen ergänzen">📐 draw.io</button>
          <button type="button" class="rt-btn ws-copy" title="Bild in die Zwischenablage – z. B. für LibreOffice Draw, Word, OneNote">📋 Kopieren</button>
          <button type="button" class="rt-btn ws-save" title="Bild als Datei speichern (SVG bleibt SVG)">⬇</button>
          <button type="button" class="rt-btn ws-replace" title="Anderes Bild an derselben Stelle">⟳ Ersetzen</button>
          <button type="button" class="rt-btn ws-delete" title="Bild löschen (Entf)">🗑</button>
          <button type="button" class="rt-btn ws-close" title="Auswahl aufheben (Esc)">✕</button>
        </span>`;
      // Klicks in der Leiste sollen die Auswahl im Editor nicht verlieren.
      panel.addEventListener('mousedown', (e) => { if (!e.target.matches('input')) e.preventDefault(); });

      const range = panel.querySelector('.ws-width-range');
      range.addEventListener('input', () => {
        if (!this.selected) return;
        const px = Math.round((this.contentWidth() * Number(range.value)) / 100);
        this.selected.setAttribute('width', String(px));
        this.showWidth();
        this.changed();
      });
      panel.querySelectorAll('.ws-layout').forEach((b) => b.addEventListener('click', () => this.setLayout(b.dataset.cls)));
      panel.querySelector('.ws-border').addEventListener('change', (e) => {
        this.selected?.classList.toggle('ws-img-border', e.target.checked);
        this.changed();
      });
      panel.querySelector('.ws-alt').addEventListener('input', (e) => {
        if (!this.selected) return;
        if (e.target.value.trim()) this.selected.alt = e.target.value.trim(); else this.selected.removeAttribute('alt');
        this.changed();
      });
      panel.querySelector('.ws-up').addEventListener('click', () => this.move(-1));
      panel.querySelector('.ws-down').addEventListener('click', () => this.move(1));
      panel.querySelector('.ws-replace').addEventListener('click', () => this.replace());
      panel.querySelector('.ws-copy').addEventListener('click', async () => { if (this.selected) tell(await copyImage(this.selected)); });
      panel.querySelector('.ws-save').addEventListener('click', async () => { if (this.selected) tell(await saveImage(this.selected)); });
      // Zeichnung mit Quelle (.odg in der Nextcloud): Übersicht der App (views/drawings-dialog.js).
      panel.querySelector('.ws-draw').addEventListener('click', () => {
        const img = this.selected;
        if (!img || !window.appDrawings) return;
        window.appDrawings.open(img.getAttribute('data-source'), (src) => {
          if (!img.isConnected) return;
          img.setAttribute('src', src);
          this.changed();
        });
      });
      // Grafikbereich (draw.io vom eigenen Server, lm-editor/src/editor/drawio.js über window.lmDrawioEdit).
      panel.querySelector('.ws-drawio').addEventListener('click', async () => {
        const img = this.selected;
        if (!img || !window.lmDrawioEdit) return;
        const w = Number(img.getAttribute('width')) || Math.round(img.getBoundingClientRect().width);
        try {
          const next = await window.lmDrawioEdit([{ src: img.getAttribute('src'), width: w ? `${w}px` : undefined }]);
          if (!next || !img.isConnected) return;
          img.setAttribute('src', next.src);
          img.removeAttribute('data-source'); // die .odg passt nicht mehr dazu
          const cm = Number(/^([\d.]+)cm$/.exec(next.width || '')?.[1]);
          if (cm) img.setAttribute('width', String(Math.min(this.contentWidth(), Math.round((cm * 96) / 2.54))));
          this.select(img);
          this.changed();
        } catch (err) { tell({ ok: false, message: err.message || 'draw.io ging nicht.' }); }
      });
      panel.querySelector('.ws-delete').addEventListener('click', () => this.remove());
      panel.querySelector('.ws-close').addEventListener('click', () => this.select(null));
      return panel;
    }

    select(img) {
      this.editor.querySelectorAll('img.ws-selected').forEach((i) => i.classList.remove('ws-selected'));
      this.selected = img;
      this.panel.classList.toggle('hidden', !img);
      if (!img) return;
      img.classList.add('ws-selected');
      this.panel.querySelector('.ws-border').checked = img.classList.contains('ws-img-border');
      this.panel.querySelector('.ws-alt').value = img.getAttribute('alt') || '';
      this.panel.querySelector('.ws-draw').classList.toggle('hidden', !(img.getAttribute('data-source') && window.appDrawings));
      this.panel.querySelector('.ws-drawio').classList.toggle('hidden', !window.lmDrawioEdit);
      const current = LAYOUT_CLASSES.find((c) => img.classList.contains(c)) || '';
      this.panel.querySelectorAll('.ws-layout').forEach((b) => b.classList.toggle('active', b.dataset.cls === current));
      const width = Number(img.getAttribute('width')) || img.getBoundingClientRect().width;
      this.panel.querySelector('.ws-width-range').value = String(Math.max(10, Math.min(100, Math.round((width / this.contentWidth()) * 100))));
      this.showWidth();
    }

    showWidth() {
      const w = Number(this.selected?.getAttribute('width')) || Math.round(this.selected?.getBoundingClientRect().width || 0);
      this.panel.querySelector('.ws-width-value').textContent = w ? `${w} px` : '';
    }

    setLayout(cls) {
      const img = this.selected;
      if (!img) return;
      LAYOUT_CLASSES.forEach((c) => img.classList.remove(c));
      if (cls) img.classList.add(cls);
      this.select(img);
      this.changed();
    }

    /** Den Absatz mit dem Bild vor den vorigen bzw. hinter den nächsten Block schieben. */
    move(dir) {
      const img = this.selected;
      if (!img) return;
      let block = img;
      while (block.parentNode && block.parentNode !== this.editor) block = block.parentNode;
      if (block.parentNode !== this.editor) return;
      // Steht das Bild mit Text in einem Absatz, wandert es allein in einen eigenen.
      if (block.textContent.trim() || block.querySelectorAll('img').length > 1) {
        const p = document.createElement('p');
        p.appendChild(img);
        block.after(p);
        block = p;
      }
      const target = dir < 0 ? block.previousElementSibling : block.nextElementSibling;
      if (!target) return;
      if (dir < 0) target.before(block); else target.after(block);
      img.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      this.select(img);
      this.changed();
    }

    async replace() {
      const img = this.selected;
      if (!img) return;
      const file = await pickFile();
      if (!file) return;
      try {
        const data = await storeImage(file);
        if (!data) return;
        img.src = data.src;
        this.changed();
      } catch (err) {
        window.alert(err.message);
      }
    }

    remove() {
      const img = this.selected;
      if (!img) return;
      const parent = img.parentNode;
      img.remove();
      // Ein nun leerer Absatz soll keine Lücke hinterlassen.
      if (parent && parent !== this.editor && !parent.textContent.trim() && !parent.querySelector('img,table')) parent.remove();
      this.select(null);
      this.changed();
    }

    /** Inhalt ins versteckte Feld – ohne die Markierung der Auswahl. */
    changed() {
      const clone = this.editor.cloneNode(true);
      clone.querySelectorAll('img.ws-selected').forEach((i) => i.classList.remove('ws-selected'));
      clone.querySelectorAll('[class=""]').forEach((el) => el.removeAttribute('class'));
      this.hidden.value = clone.innerHTML;
    }
  }

  window.WorksheetImageTools = WorksheetImageTools;
})();
