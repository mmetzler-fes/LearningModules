import { docSpec } from './docspec';
import { BadRequestException } from '@nestjs/common';
import { DocContext, WorksheetsService, classQuizLink, safeInkSvg, widthInCm } from './worksheets.service';
import { WorksheetRendererClient } from './renderer.client';

const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const user = { userId: 'u1' };

const ctx = (over: Partial<DocContext> = {}): DocContext => ({
  pfad: '2.1', slug: '13_ad', folder: 'Sensoren',
  course: { kurs: 'Arduino', titelmuster: '{kurs} {pfad} – {titel}', autor: 'M. M.', meta: { SCHULE: 'FES' } },
  refs: { '13_ad': { pfad: '2.1', titel: 'AD-Wandler' }, '06_v': { pfad: '1.6', titel: 'Verzweigungen' } },
  ...over,
});

describe('WorksheetsService.prepare', () => {
  const service = new WorksheetsService({} as WorksheetRendererClient);

  it('ohne Notebook: Titel des Moduls ist die Kopfzeile', async () => {
    const { job } = await service.prepare({ titel: 'alt', nummer: 3, kurs: 'X', content: ['x'] }, 'Ohmsches Gesetz', ['odt']);
    expect(job.spec).toEqual({ titel: 'Ohmsches Gesetz', meta: { TITEL: 'Ohmsches Gesetz', PUNKTE: '' }, content: ['x'] });
    expect(job.outputs).toEqual(['odt']);
  });

  it('Kopfzeile der Vorlage: nur auf Wunsch (Druckdialog) weg, nie aus der Spec selbst', async () => {
    const off = await service.prepare({ content: ['x'] }, 'T', ['pdf'], null, { templateHead: false });
    expect(off.job.spec.templateHead).toBe(false);
    const on = await service.prepare({ templateHead: false, content: ['x'] } as any, 'T', ['pdf']);
    expect(on.job.spec).not.toHaveProperty('templateHead');
  });

  it('mit Notebook: Kopfzeile aus dem Kurs, Verweise aufgelöst, Kurs-Meta übernommen', async () => {
    const { job, warnings } = await service.prepare(
      { content: ['Siehe Blatt {{blatt:06_v}} und {{blatt:weg}}'] }, 'Der AD-Wandler', ['pdf'], ctx());
    expect(job.spec.meta).toEqual({ SCHULE: 'FES', TITEL: 'Arduino 2.1 – Der AD-Wandler', PUNKTE: '' });
    expect(job.spec.content).toEqual(['Siehe Blatt 1.6 und ⚠ Blatt fehlt: weg']);
    expect(job.course).toEqual({ autor: 'M. M.' });
    expect(warnings).toEqual(['Verweis auf fehlende Blätter: weg']);
  });

  it('Labor: gedruckt als SVG-Bild der Vorgabe; docspec prüft und zeigt es', async () => {
    const { job, warnings } = await service.prepare({ content: [{ type: 'lab', id: 'b1', lab: 'zeiger', preset: { items: [{ id: 'u', name: 'U', unit: 'V', value: [4, 2] }] } }] }, 'L', ['pdf']);
    expect(warnings).toEqual([]);
    expect(job.spec.content[0]).toMatchObject({ type: 'image', file: 'labor/labor-1.svg', id: 'b1' });
    expect(Buffer.from(job.files['labor/labor-1.svg'], 'base64').toString('utf-8')).toMatch(/^<svg[\s\S]*1 cm ≙ 2 V/);
    expect(docSpec().validateDocSpec({ content: [{ type: 'lab', lab: 'logik' }] })).toEqual([]);
    expect(docSpec().validateDocSpec({ content: [{ type: 'lab', lab: 'nix' }] })[0]).toMatch(/lab:/);
    expect(docSpec().renderDocSpecHtml({ content: [{ type: 'lab', lab: 'bode' }] })).toMatch(/class="ds-lab"[\s\S]*<svg/);
  });

  it('Struktogramm: je Unterprogramm ein eigenes Bild, Musterlösung im Lösungskasten', async () => {
    const tree = [{ id: 'a', type: 'sub', text: 'f()', children: [{ id: 'k', type: 'cmd', text: 'INNEN' }] }];
    const { job, warnings } = await service.prepare({ content: [{ type: 'lab', id: 'b1', lab: 'struktogramm', preset: { tree, solution: { tree } } }] }, 'L', ['pdf']);
    expect(warnings).toEqual([]);
    expect(job.spec.content.map((b: any) => b.type)).toEqual(['image', 'image', 'solution']);
    expect(job.spec.content[0].id).toBe('b1');
    expect(job.spec.content[1].id).toBeUndefined();
    expect(job.spec.content[2].blocks).toHaveLength(2);
    const svg = (n: number) => Buffer.from(job.files[`labor/labor-${n}.svg`], 'base64').toString('utf-8');
    expect(svg(1)).not.toContain('INNEN');
    expect(svg(2)).toContain('INNEN');
  });

  it('LaTeX-Formeln gehen mit MathML an den Renderer', async () => {
    const { job } = await service.prepare({ content: [{ type: 'box', blocks: [{ type: 'formula', latex: 'x^2' }] }, { type: 'formula', math: 'a over b' }] }, 'F', ['odt']);
    expect(job.spec.content[0].blocks[0].mathml).toContain('<msup>');
    expect(job.spec.content[1].mathml).toBeUndefined();
  });

  it('Formeln im Text ($…$) gehen als inlineMathml mit', async () => {
    const { job } = await service.prepare({ content: ['Es gilt $I = \\frac{U}{R}$.'] }, 'F', ['odt']);
    expect(job.spec.inlineMathml['I = \\frac{U}{R}']).toContain('<mfrac>');
  });

  it('eigene Kopfzeile in meta.TITEL (Klassenarbeit) hat Vorrang', async () => {
    const { job } = await service.prepare({ meta: { TITEL: 'Arduino – KA' }, content: ['x'] }, 'KA', ['odt'], ctx());
    expect(job.spec.meta.TITEL).toBe('Arduino – KA');
  });

  it('Bilder aus der App gehen als Datei mit, auch verschachtelt', async () => {
    const { job, warnings } = await service.prepare({ content: [
      { type: 'task', title: 'A', blocks: [{ type: 'image', src: PNG, width: '50%', caption: 'Schaltung' }] },
    ] }, 'T', ['pdf']);
    expect(warnings).toEqual([]);
    expect(job.files).toEqual({ 'bilder/bild-1.png': 'iVBORw0KGgo=' });
    expect(job.spec.content[0].blocks[0]).toEqual({ type: 'image', file: 'bilder/bild-1.png', width: '8.25cm', caption: 'Schaltung' });
  });

  it('Bildgruppe: jedes Bild als Datei, Lage in Prozent bleibt; was nicht druckbar ist, fällt heraus', async () => {
    const { job, warnings } = await service.prepare({ content: [
      { type: 'group', width: '12cm', ratio: 0.5, caption: 'K', items: [
        { src: PNG, x: 0, y: 0, w: 50, h: 100, alt: 'a' },
        { src: 'https://example.org/b.png', x: 50, y: 0, w: 50, h: 100 }] },
      { type: 'group', ratio: 1, items: [{ src: 'https://example.org/c.png', x: 0, y: 0, w: 100, h: 100 }] },
    ] }, 'T', ['pdf']);
    expect(warnings).toHaveLength(2);
    expect(job.files).toEqual({ 'bilder/bild-1.png': 'iVBORw0KGgo=' });
    expect(job.spec.content[0]).toEqual({ type: 'group', width: '12.00cm', ratio: 0.5, caption: 'K',
      items: [{ file: 'bilder/bild-1.png', x: 0, y: 0, w: 50, h: 100 }] });
    expect(job.spec.content[1]).toEqual({ type: 'note', text: '[Bildgruppe]' });
  });

  it('Zeichenrahmen: Textfenster gehen unverändert an den Renderer', async () => {
    const text = { text: 'Wechselrichter', x: 50, y: 0, w: 50, h: 20, size: 12, color: 'weiss' };
    const { job } = await service.prepare({ content: [
      { type: 'group', width: '12cm', ratio: 0.5, align: 'center', items: [{ src: PNG, x: 0, y: 0, w: 50, h: 100 }, text] },
    ] }, 'T', ['pdf']);
    expect(job.spec.content[0]).toEqual({ type: 'group', width: '12.00cm', ratio: 0.5, align: 'center',
      items: [{ file: 'bilder/bild-1.png', x: 0, y: 0, w: 50, h: 100 }, text] });
  });

  it('Beschriftung aus dem Stift-Editor: SVG als Datei, Lage in cm – auch an neu gebauten Bausteinen', async () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 72 36" width="72pt" height="36pt"><g><path d="M0,0L72,36"/></g></svg>';
    const ink = { svg, x: 72, y: -36, w: 72, h: 36 };
    const { job, warnings } = await service.prepare({ content: [
      { type: 'karo', lines: 4, ink },
      { type: 'image', src: PNG, width: '6cm', ink },
      { type: 'text', text: 'x', ink: { ...ink, svg: '<svg><image href="file:///etc/passwd"/></svg>' } },
    ] }, 'T', ['pdf']);
    expect(job.files?.['stift/stift-1.svg']).toBe(Buffer.from(svg).toString('base64'));
    expect(job.spec.content[0]).toEqual({ type: 'karo', lines: 4, ink: { file: 'stift/stift-1.svg', x: 2.54, y: -1.27, width: 2.54, height: 1.27 } });
    expect(job.spec.content[1].ink.file).toBe('stift/stift-2.svg');
    expect(job.spec.content[1].file).toBe('bilder/bild-1.png');
    expect(job.spec.content[2]).toEqual({ type: 'text', text: 'x' });
    expect(warnings).toEqual(['Eine Beschriftung ließ sich nicht drucken (unerwarteter Inhalt).']);
  });

  it('Bilder in einer Tabelle in einer Zelle gehen auch als Datei mit', async () => {
    const { job } = await service.prepare({ content: [
      { type: 'table', rows: [[{ text: 'a', blocks: [{ type: 'image', src: PNG, width: '2cm' }] }]] },
    ] }, 'T', ['pdf']);
    expect(job.spec.content[0].rows[0][0].blocks[0]).toEqual({ type: 'image', file: 'bilder/bild-1.png', width: '2.00cm' });
  });

  it('safeInkSvg: nur Zeichnung, keine Verweise', () => {
    expect(safeInkSvg('<svg xmlns="http://www.w3.org/2000/svg"><g><path d="M0 0"/><text><tspan>Hi</tspan></text></g></svg>')).toBe(true);
    expect(safeInkSvg('<svg><use href="#a"/></svg>')).toBe(false);
    expect(safeInkSvg('<svg><script>x</script></svg>')).toBe(false);
    expect(safeInkSvg('<svg><path style="fill:url(http://x)"/></svg>')).toBe(false);
    expect(safeInkSvg('<?xml version="1.0"?><svg/>')).toBe(false);
  });

  it('Bilder aus der Nextcloud holt der Server über ihren App-Link', async () => {
    const nextcloud = { readImageByUrl: jest.fn().mockResolvedValue({ type: 'image/jpeg', data: Buffer.from('jpg') }) };
    const s = new WorksheetsService({} as WorksheetRendererClient, undefined, undefined, undefined, nextcloud as any);
    const { job } = await s.prepare({ content: [{ type: 'image', src: '/api/nextcloud/files/x/Thema/a.jpg' }] }, 'T', ['pdf']);
    expect(nextcloud.readImageByUrl).toHaveBeenCalledWith('/api/nextcloud/files/x/Thema/a.jpg');
    expect(job.files).toEqual({ 'bilder/bild-1.jpg': Buffer.from('jpg').toString('base64') });
  });

  it('Quiz: QR-Kasten, mit quizzes: print darunter die Druckfassung – sonst (Stift-PDF, Abbild) nur der Kasten', async () => {
    const quiz = { id: 'q1', topicId: 't1', title: 'Einheiten', type: 'markTheWords', orderIndex: 0, content: { textField: 'Die *Einheit* ist Ohm.' } };
    const moduleRepo: any = { findOne: async () => quiz, find: async () => [] };
    const linkRepo: any = { findOne: async () => ({ token: 'tok' }) };
    const s = new WorksheetsService({} as WorksheetRendererClient, undefined, moduleRepo, undefined, undefined, undefined, undefined, linkRepo);
    const c = ctx({ topicId: 't1', ownerId: 'u1', base: 'https://lm.example' });
    const spec = { content: [{ type: 'quiz', module: 'q1' }] };
    const { job } = await s.prepare(spec, 'T', ['pdf'], c, { quizzes: 'print' });
    expect(job.spec.content[0]).toMatchObject({ type: 'box', title: 'Quiz: Einheiten' });
    expect(JSON.stringify(job.spec.content.slice(1))).toContain('Die Einheit ist Ohm.');
    expect(job.spec.content.some((b: any) => b.type === 'solution')).toBe(true);
    const qr = await s.prepare(spec, 'T', ['pdf'], c);
    expect(qr.job.spec.content).toHaveLength(1);
  });

  it('Quiz-Adresse: anonym über den Quick-Link, aus dem Klassennotizbuch mit Anmeldung (quizLink)', async () => {
    const quiz = { id: 'q1', topicId: 't1', title: 'Einheiten', type: 'markTheWords', orderIndex: 0, content: {} };
    const moduleRepo: any = { findOne: async () => quiz, find: async () => [] };
    const linkRepo: any = { findOne: async () => ({ token: 'tok' }) };
    const s = new WorksheetsService({} as WorksheetRendererClient, undefined, moduleRepo, undefined, undefined, undefined, undefined, linkRepo);
    const spec = { content: [{ type: 'quiz', module: 'q1' }] };
    const anon = await s.prepare(spec, 'T', ['pdf'], ctx({ topicId: 't1', ownerId: 'u1', base: 'https://lm.example' }));
    expect(JSON.stringify(anon.job.spec)).toContain('https://lm.example/?l=tok&mod=q1');
    const cls = await s.prepare(spec, 'T', ['pdf'], ctx({ topicId: 't1', ownerId: 'u1', base: 'https://lm.example', quizLink: 'https://lm.example/?k=kb1&cl=L-1&mod=' }));
    expect(JSON.stringify(cls.job.spec)).toContain('https://lm.example/?k=kb1&cl=L-1&mod=q1');
    expect(JSON.stringify(cls.job.spec)).not.toContain('?l=');
  });

  it('classQuizLink: nur Klassennotizbuch-Adressen dieses Servers', () => {
    const base = 'https://lm.example';
    expect(classQuizLink('https://lm.example/?k=Ab_1-x&cl=0f1e-22&mod=', base)).toBe('https://lm.example/?k=Ab_1-x&cl=0f1e-22&mod=');
    expect(classQuizLink('https://evil.example/?k=a&cl=b&mod=', base)).toBeNull();
    expect(classQuizLink('https://lm.example/?k=a&cl=b&mod=x', base)).toBeNull();
    expect(classQuizLink('https://lm.example/?l=a&mod=', base)).toBeNull();
    expect(classQuizLink(undefined, base)).toBeNull();
  });

  it('nicht druckbare Bilder und Dateiverweise werden zum Hinweis', async () => {
    const { job, warnings } = await service.prepare({ content: [
      { type: 'image', src: 'https://cloud.example/a.png', caption: 'Foto' },
      { type: 'image', src: 'data:image/webp;base64,AAAA' },
      { type: 'code', file: 'quellcodes/a.ino' },
    ] }, 'T', ['odt']);
    expect(job.spec.content).toEqual([
      { type: 'note', text: '[Foto]' },
      { type: 'note', text: '[Bild]' },
      { type: 'note', text: '[Code aus quellcodes/a.ino]' },
    ]);
    expect(job.files).toEqual({});
    expect(warnings).toHaveLength(3);
  });
});

describe('WorksheetsService.header', () => {
  it('Titelmuster mit Abschnitt; ohne Nummer ohne Reste', () => {
    expect(WorksheetsService.header(ctx({ course: { kurs: 'Arduino', titelmuster: '{abschnitt} {nummer}: {titel}', autor: '', meta: {} } }), 'AD'))
      .toBe('Sensoren 1: AD');
    expect(WorksheetsService.header(ctx({ pfad: '' }), 'KA')).toBe('Arduino – KA');
    expect(WorksheetsService.header(null, '')).toBe('Dokument');
  });
});

describe('WorksheetsService.render', () => {
  it('lehnt fehlerhafte Specs mit der Fehlerliste ab, ohne den Renderer zu fragen', async () => {
    const renderer = { render: jest.fn() } as unknown as WorksheetRendererClient;
    const service = new WorksheetsService(renderer);
    await expect(service.render(user, { spec: { content: [{ type: 'task' }] }, title: 'T', output: 'odt' })).rejects.toBeInstanceOf(BadRequestException);
    expect(renderer.render).not.toHaveBeenCalled();
  });

  it('liefert die Datei und sammelt Hinweise', async () => {
    const renderer = { render: jest.fn().mockResolvedValue({ files: { pdf: Buffer.from('%PDF') }, warnings: ['vom Renderer'] }) };
    const service = new WorksheetsService(renderer as unknown as WorksheetRendererClient);
    const out = await service.render(user, { spec: { content: [{ type: 'image', src: 'https://x/a.png' }] }, title: 'T', output: 'pdf' });
    expect(out.file.toString()).toBe('%PDF');
    expect(out.warnings).toEqual([expect.stringContaining('aus dem Netz'), 'vom Renderer']);
  });
});

describe('widthInCm', () => {
  it.each([
    ['9cm', '9.00cm'], ['90mm', '9.00cm'], ['100%', '16.50cm'], ['378px', '10.00cm'], ['22cm', '22.00cm'], ['40cm', '25.50cm'],
  ])('%s → %s', (w, cm) => expect(widthInCm(w)).toBe(cm));
  it('unbekannt → null', () => expect(widthInCm('breit')).toBeNull());
});

describe('WorksheetsService.importPdf', () => {
  const pdf = Buffer.from('%PDF-1.7 …');
  const renderer = (spec: any) => ({ importPdf: jest.fn().mockResolvedValue({ spec, title: 'Blatt', warnings: ['w'] }) }) as any;
  const ai = (spec: any) => ({ convert: jest.fn().mockResolvedValue({ spec, title: 'KI', warnings: [] }) }) as any;

  it('lehnt Nicht-PDFs ab', async () => {
    await expect(new WorksheetsService(renderer({ content: [] })).importPdf(Buffer.from('hallo'), 'text')).rejects.toThrow(BadRequestException);
  });

  it('Text und Seiten über den Renderer, KI über pdf-ai', async () => {
    const r = renderer({ content: [{ type: 'section', text: 'A' }] });
    const k = ai({ content: [{ type: 'text', text: 'B' }] });
    const service = new WorksheetsService(r, undefined, undefined, undefined, undefined, undefined, undefined, undefined, k);
    expect((await service.importPdf(pdf, 'pages')).mode).toBe('pages');
    expect(r.importPdf).toHaveBeenCalledWith(pdf, 'pages');
    const res = await service.importPdf(pdf, 'ai', true);
    expect(k.convert).toHaveBeenCalledWith(pdf, true);
    expect(res.title).toBe('KI');
  });

  it('meldet Fehler im Ergebnis als Hinweis', async () => {
    const res = await new WorksheetsService(renderer({ content: [{ type: 'gibtsnicht' }] })).importPdf(pdf, 'text');
    expect(res.warnings[0]).toBe('w');
    expect(res.warnings.some((w) => /Unbekannter Blocktyp/.test(w))).toBe(true);
  });
});

describe('WorksheetsService.templatePageContext', () => {
  it('neues Dokument: Seite der gewählten Vorlage, ohne lesbare Daten A4', async () => {
    const svc: any = Object.create(WorksheetsService.prototype);
    svc.templates = { readable: jest.fn().mockResolvedValue({ data: null }) };
    const r = await svc.templatePageContext({ userId: 'u' }, 't1');
    expect(svc.templates.readable).toHaveBeenCalledWith('u', 't1');
    expect(r.page.width).toBe(21);
  });

  describe('safeInkSvg: eingebettete Bilder', () => {
    const wrap = (x: string) => `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">${x}</svg>`;
    it('lässt PNG und JPEG als data: zu, sonst nichts', () => {
      expect(safeInkSvg(wrap('<image xlink:href="data:image/png;base64,QUJD"/>'))).toBe(true);
      expect(safeInkSvg(wrap('<image xlink:href="https://x.example/a.png"/>'))).toBe(false);
      expect(safeInkSvg(wrap('<image xlink:href="data:image/svg+xml;base64,QUJD"/>'))).toBe(false);
      expect(safeInkSvg(wrap('<foreignObject/>'))).toBe(false);
    });
  });
});

describe('WorksheetsService: Maße der Vorlage', () => {
  const measure = { bodyTopCm: 4.1, bodyBottomCm: 28.7, linesPerPage: 48 };
  const setup = () => {
    const renderer = { configured: () => true, render: jest.fn().mockResolvedValue({ files: {}, warnings: [], measure }) };
    const templates = { saveMeasure: jest.fn() };
    const s = new WorksheetsService(renderer as any, undefined, undefined, undefined, undefined, undefined, templates as any);
    return { s, renderer, templates };
  };

  it('misst einmal (auch bei gleichzeitigen Aufrufen), druckt das Probeblatt mit der Vorlage, speichert mit Prüfsumme', async () => {
    const { s, renderer, templates } = setup();
    const t = { id: 't1', data: Buffer.from('ott').toString('base64') };
    const [a, b] = await Promise.all([s.measureTemplate(t), s.measureTemplate(t)]);
    expect(renderer.render).toHaveBeenCalledTimes(1);
    expect(renderer.render.mock.calls[0][0]).toMatchObject({ measure: true, template: t.data, outputs: ['pdf'] });
    expect(a).toBe(b);
    expect(a).toMatchObject({ v: 4, ...measure });
    expect(templates.saveMeasure).toHaveBeenCalledWith('t1', a);
    expect(WorksheetsService.validMeasure({ ...t, measure: a })).toBe(a);
    // Andere Datei (Vorlage ersetzt) → Messung gilt nicht mehr.
    expect(WorksheetsService.validMeasure({ data: 'anders', measure: a })).toBe(null);
    // Neuer Renderer → veraltet; unbekannte Version → gilt.
    const withVersion = { ...a, renderer: 'r1' };
    expect(WorksheetsService.validMeasure({ ...t, measure: withVersion }, 'r1')).toBe(withVersion);
    expect(WorksheetsService.validMeasure({ ...t, measure: withVersion }, 'r2')).toBe(null);
    expect(WorksheetsService.validMeasure({ ...t, measure: withVersion }, null)).toBe(withVersion);
  });

  it('pageModel: ohne Messung Maße der Datei und Messung im Hintergrund; danach mit measured', async () => {
    const { s, renderer } = setup();
    const first = s.pageModel(null);
    expect(first.measured).toBe(null);
    expect(first.height).toBe(29.7);
    for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
    expect(renderer.render).toHaveBeenCalledTimes(1);
    expect(s.pageModel(null).measured).toMatchObject(measure);
  });

  it('Kopfzeile je Dokument: eigener Kopf-Schlüssel, eigene Messung mit Titel und Punkten; anderer Titel → neu', async () => {
    const { s, renderer } = setup();
    const t = { id: 't2', data: Buffer.from('ott2').toString('base64') };
    const base = await s.measureTemplate(t);
    const tm = { ...t, measure: base };
    const head = { title: 'Klassenarbeit 1 mit sehr langem Titel', meta: { PUNKTE: '32' } };
    const first = s.pageModel(tm, head);
    expect(first).toMatchObject({ headPending: true, measured: base });
    for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
    const job = renderer.render.mock.calls[1][0];
    expect(job).toMatchObject({ measure: true, spec: { titel: head.title, meta: { PUNKTE: '32' } } });
    const second = s.pageModel(tm, head);
    expect(second.headPending).toBeUndefined();
    expect(second.measured.head).toBe(second.headKey);
    expect(s.pageModel(tm, { ...head, title: 'Anders' })).toMatchObject({ headPending: true });
  });

  it('Renderer fehlt oder scheitert: null, kein Fehler', async () => {
    const renderer = { configured: () => true, render: jest.fn().mockRejectedValue(new Error('weg')) };
    const s = new WorksheetsService(renderer as any);
    await expect(s.measureTemplate(null)).resolves.toBe(null);
  });
});

describe('Schreibfeld größer als eine Seite', () => {
  it('wird für den Druck als teilbar markiert (nur dann)', () => {
    const svc: any = Object.create(WorksheetsService.prototype);
    svc.currentRenderer = () => null;
    svc.defaultMeasure = { bodyTopCm: 3.7, bodyBottomCm: 26.8 }; // 23,1 cm
    const spec = { content: [{ type: 'karo', lines: 47 }, { type: 'karo', lines: 40 }, { type: 'karo', lines: 47, pattern: 'leer' }, { type: 'karo', lines: 50, pattern: 'linien' }] };
    const out = svc.splitTallFields(spec, null);
    expect(out.content.map((b: any) => !!b.split)).toEqual([true, false, false, true]);
    expect((spec.content[0] as any).split).toBeUndefined(); // Original unverändert
    svc.defaultMeasure = null;
    expect(svc.splitTallFields(spec, null)).toBe(spec);
  });

  it('im Querformat-Bereich nach der Satzhöhe der gedrehten Seite', () => {
    const svc: any = Object.create(WorksheetsService.prototype);
    svc.currentRenderer = () => null;
    svc.defaultMeasure = { bodyTopCm: 3.7, bodyBottomCm: 26.8, rotated: { orientation: 'landscape', bodyTopCm: 3.7, bodyBottomCm: 18 } };
    const spec = { content: [{ type: 'karo', lines: 30 }, { type: 'orientation', orientation: 'landscape', blocks: [{ type: 'karo', lines: 30 }] }] };
    const out = svc.splitTallFields(spec, null);
    expect(!!out.content[0].split).toBe(false); // 15,4 cm passen hoch
    expect(out.content[1].blocks[0].split).toBe(true); // quer nur 14,3 cm
  });
});
