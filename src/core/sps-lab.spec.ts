import { loadBrowserModule } from './browser-module';

const core = loadBrowserModule<any>('../lm-editor/src/labs/lab-core.js');

/** Kette aus einem Schritt mit einer Aktion; S_1 aktiv bis E, dann S_2 (ohne Aktion), zurück mit F. */
const chain = (q: string, time = '', cond = '') => ({
  io: [{ id: 'e', kind: 'in', name: 'E' }, { id: 'f', kind: 'in', name: 'F' }, { id: 'c', kind: 'in', name: 'C' }, { id: 'y', kind: 'out', name: 'Y' }],
  steps: [
    { id: 's1', name: 'S_1', initial: true, trans: 'E', actions: [{ id: 'a', q, time, text: 'x', var: 'Y', cond }] },
    { id: 's2', name: 'S_2', trans: 'F', actions: [] },
  ],
  back: true,
});
/** Zyklen à 100 ms; gibt die Werte von Y je Zyklus zurück. */
function run(st: any, plan: Array<[number, Record<string, number>]>) {
  const rt = core.spsInit(st);
  const ys: number[] = [];
  for (const [n, inp] of plan) for (let i = 0; i < n; i++) { core.spsCycle(st, rt, { E: 0, F: 0, C: 0, ...inp }, 100); ys.push(rt.vars.Y); }
  return { rt, ys };
}

describe('SPS-Labor (Ablaufkette IEC 61131-3)', () => {
  it('Zeiten T#…', () => {
    expect(core.spsTime('T#2s')).toBe(2000);
    expect(core.spsTime('T#500ms')).toBe(500);
    expect(core.spsTime('T#1m30s')).toBe(90000);
    expect(core.spsTime('T#1,5s')).toBe(1500);
    expect(core.spsTime('2s')).toBeNaN();
  });

  it('Bedingungen: AND/OR/NOT in Text und Zeichen, Vergleiche, Schrittzeit', () => {
    const v: Record<string, number> = { A: 1, B: 0, C: 1 };
    const ev = (s: string) => core.spsEval(core.spsParse(s), (n: string) => v[n]);
    expect(ev('A AND NOT B')).toBe(1);
    expect(ev('A * /B')).toBe(1);
    expect(ev('B + C')).toBe(1);
    expect(ev('A XOR C')).toBe(0);
    expect(ev('(A OR B) & !C')).toBe(0);
    expect(core.spsEval(core.spsParse('S_2.T >= T#3s'), () => 3000)).toBe(1);
    expect(() => core.spsParse('A AND (B')).toThrow(/Klammer/);
  });

  it('N: nur solange der Schritt aktiv ist', () => {
    const { ys } = run(chain('N'), [[2, {}], [1, { E: 1 }], [2, {}]]);
    expect(ys).toEqual([1, 1, 0, 0, 0]);
  });

  it('S speichert über den Schritt hinaus, R setzt vorrangig zurück', () => {
    const st = chain('S');
    st.steps[1].actions = [{ id: 'r', q: 'R', time: '', text: '', var: 'Y', cond: '' }] as any;
    const { ys } = run(st, [[1, {}], [1, { E: 1 }], [1, {}]]);
    expect(ys).toEqual([1, 0, 0]);
    const keep = run(chain('S'), [[1, {}], [1, { E: 1 }], [2, {}]]);
    expect(keep.ys).toEqual([1, 1, 1, 1]);
  });

  it('L: höchstens T, D: erst nach T, P: ein Zyklus', () => {
    expect(run(chain('L', 'T#300ms'), [[5, {}]]).ys).toEqual([1, 1, 1, 0, 0]);
    expect(run(chain('D', 'T#300ms'), [[5, {}]]).ys).toEqual([0, 0, 0, 1, 1]);
    expect(run(chain('P'), [[3, {}]]).ys).toEqual([1, 0, 0]);
  });

  it('SD läuft weiter, auch wenn der Schritt schon verlassen ist; DS nicht', () => {
    expect(run(chain('SD', 'T#300ms'), [[1, {}], [1, { E: 1 }], [3, {}]]).ys).toEqual([0, 0, 0, 1, 1]);
    expect(run(chain('DS', 'T#300ms'), [[1, {}], [1, { E: 1 }], [3, {}]]).ys).toEqual([0, 0, 0, 0, 0]);
  });

  it('DR: setzt nach T zurück, solange der Schritt noch aktiv ist', () => {
    const st = chain('S');
    st.steps[1].actions = [{ id: 'r', q: 'DR', time: 'T#300ms', text: '', var: 'Y', cond: '' }] as any;
    expect(run(st, [[1, {}], [1, { E: 1 }], [4, {}]]).ys).toEqual([1, 1, 1, 1, 0, 0]);
    expect(run(st, [[1, {}], [1, { E: 1 }], [1, {}], [4, { F: 1 }]]).ys).toEqual([1, 1, 1, 1, 1, 1, 1]);
  });

  it('SL: für T, auch nach dem Verlassen', () => {
    expect(run(chain('SL', 'T#300ms'), [[1, {}], [1, { E: 1 }], [3, {}]]).ys).toEqual([1, 1, 1, 0, 0]);
  });

  it('Zuweisungsbedingung (A4) und Rücksprung zum Initialschritt', () => {
    expect(run(chain('N', '', 'C'), [[1, {}], [1, { C: 1 }]]).ys).toEqual([0, 1]);
    const { rt } = run(chain('N'), [[1, {}], [1, { E: 1 }], [1, { F: 1 }]]);
    expect(rt.active).toEqual(['s1']);
  });

  it('Zeitglied wie in der IEC: D T#… auf tonT1, Transition tonT1.Q', () => {
    const st: any = {
      io: [{ id: 't', kind: 'tim', name: 'tonT1' }],
      steps: [
        { id: 's1', name: 'S_1', initial: true, trans: 'tonT1.Q', actions: [{ id: 'a', q: 'D', time: 'T#300ms', text: 'Biegezeit', var: 'tonT1', cond: '' }] },
        { id: 's2', name: 'S_2', trans: 'FALSE', actions: [] },
      ],
      back: true,
    };
    expect(core.spsCheck(st)).toEqual([]);
    const rt = core.spsInit(st);
    const act: string[] = [];
    for (let i = 0; i < 6; i++) { core.spsCycle(st, rt, {}, 100); act.push(rt.active[0]); }
    expect(act).toEqual(['s1', 's1', 's1', 's1', 's2', 's2']);
  });

  it('Grundbeispiel nach IEC: S_3 wartet mit D T#3s auf tonT1, Transition tonT1.Q', () => {
    const st = core.spsDefault();
    expect(core.spsCheck(st)).toEqual([]);
    const s3 = st.steps.find((s: any) => s.name === 'S_3');
    expect(s3.trans).toBe('tonT1.Q');
    expect(s3.actions).toEqual(expect.arrayContaining([expect.objectContaining({ q: 'D', time: 'T#3s', var: 'tonT1' })]));
    const rt = core.spsInit(st);
    const step = (inp: Record<string, number>, n = 1) => { for (let i = 0; i < n; i++) core.spsCycle(st, rt, { S1: 0, B1: 0, B0: 0, ...inp }, 100); };
    step({}, 2);
    step({ S1: 1 });
    step({ B1: 1 });
    expect(rt.active).toEqual(['s3']);
    step({}, 29);
    expect(rt.active).toEqual(['s3']);
    step({}, 3);
    expect(rt.active).toEqual(['s1']);
  });

  describe('Verzweigungen', () => {
    const io = ['A', 'B', 'C', 'D', 'E'].map((n) => ({ id: n, kind: 'in', name: n }));
    const step = (id: string, trans = '', extra: any = {}) => ({ id, name: id, trans, actions: [], ...extra });
    const runSt = (st: any, plan: Array<Record<string, number>>) => {
      const rt = core.spsInit(st);
      const seen: string[] = [];
      for (const inp of plan) { core.spsCycle(st, rt, { A: 0, B: 0, C: 0, D: 0, E: 0, ...inp }, 100); seen.push([...rt.active].sort().join('+')); }
      return seen;
    };

    it('Alternativ: Zweig nach seiner Transition, linker Zweig hat Vorrang, Zusammenführung', () => {
      const st: any = {
        io,
        steps: [
          step('S1', '', { initial: true }),
          { id: 'alt', type: 'alt', branches: [
            { id: 'b1', trans: 'A', steps: [step('S2', 'C')] },
            { id: 'b2', trans: 'B', steps: [step('S3', 'D')] },
          ] },
          step('S4', 'E'),
        ],
        back: true,
      };
      expect(core.spsCheck(st)).toEqual([]);
      expect(runSt(st, [{}, { B: 1 }, { C: 1 }, { D: 1 }, {}, { E: 1 }])).toEqual(['S1', 'S3', 'S3', 'S4', 'S4', 'S1']);
      // A und B zugleich: der linke Zweig
      expect(runSt(st, [{}, { A: 1, B: 1 }])).toEqual(['S1', 'S2']);
      // Die Transition des Schritts vor der Verzweigung gilt nicht
      expect(core.spsGraph(st).uses.has('S1')).toBe(false);
    });

    it('Alternativ mit Sprung zurück (Schleife) und leerem Zweig', () => {
      const st: any = {
        io,
        steps: [
          step('S1', 'A', { initial: true }),
          step('S2'),
          { id: 'alt', type: 'alt', branches: [
            { id: 'b1', trans: 'B', steps: [], jump: 'S2' },
            { id: 'b2', trans: 'C', steps: [] },
          ] },
          step('S3', 'D'),
        ],
        back: true,
      };
      expect(core.spsCheck(st)).toEqual([]);
      expect(runSt(st, [{}, { A: 1 }, { B: 1 }, { C: 1 }, { D: 1 }])).toEqual(['S1', 'S2', 'S2', 'S3', 'S1']);
    });

    it('Parallel: alle Zweige zugleich, weiter erst, wenn alle am Ende sind', () => {
      const st: any = {
        io,
        steps: [
          step('S1', 'A', { initial: true }),
          { id: 'par', type: 'par', trans: 'E', branches: [
            { id: 'p1', steps: [step('S2', 'B'), step('S3')] },
            { id: 'p2', steps: [step('S4')] },
          ] },
          step('S5', 'C'),
        ],
        back: true,
      };
      expect(core.spsCheck(st)).toEqual([]);
      expect(runSt(st, [{}, { A: 1 }, { E: 1 }, { B: 1 }, {}, { E: 1 }, { C: 1 }]))
        .toEqual(['S1', 'S2+S4', 'S2+S4', 'S3+S4', 'S3+S4', 'S5', 'S1']);
    });

    it('Prüfen: Sprungziel fehlt, Parallelzweig leer', () => {
      const st: any = { io, steps: [step('S1', 'A', { initial: true }),
        { id: 'alt', type: 'alt', branches: [{ id: 'b1', trans: 'B', steps: [], jump: 'S9' }] },
        { id: 'par', type: 'par', trans: '', branches: [{ id: 'p', steps: [] }] }] };
      const p = core.spsCheck(st).join(' | ');
      expect(p).toMatch(/S9/);
      expect(p).toMatch(/leer/);
    });

    it('Bild: einfache und doppelte Linien, Sprung mit Zielnamen', () => {
      const st: any = { io, steps: [step('S1', 'A', { initial: true }),
        { id: 'par', type: 'par', trans: 'E', branches: [{ id: 'p1', steps: [step('S2')] }, { id: 'p2', steps: [step('S3')] }] },
        step('S4'),
        { id: 'alt', type: 'alt', branches: [{ id: 'b1', trans: 'B', steps: [], jump: 'S1' }, { id: 'b2', trans: 'C', steps: [step('S5', 'D')] }] }] };
      const svg = core.spsSvg(st, { edit: true });
      for (const n of ['S2', 'S3', 'S5', 'data-fork="par"', 'data-fork="alt"', 'data-btrans="alt|b2"', 'data-ptrans="par"']) expect(svg).toContain(n);
      expect(core.labValidate({ lab: 'sps', preset: st })).toEqual([]);
    });
  });

  it('Anlage: vorgegeben mit 🔒 gilt auch gegen den Schülerstand; Prüfung', () => {
    const preset = { ...core.spsDefault(), plant: { w: 10, h: 8, locked: true, items: [{ id: 'a', type: 'lamp', x: 1, y: 1, out: 'H1' }] } };
    const merged = core.labMerge('sps', preset, { ...preset, plant: { w: 10, h: 8, items: [] } });
    expect(merged.plant.items).toHaveLength(1);
    const free = core.labMerge('sps', { ...preset, plant: { ...preset.plant, locked: undefined } }, { plant: { w: 10, h: 8, items: [] } });
    expect(free.plant.items).toHaveLength(0);
    expect(core.labValidate({ lab: 'sps', preset })).toEqual([]);
    expect(core.labValidate({ lab: 'sps', preset: { ...preset, plant: { items: 'x' } } }).join()).toMatch(/plant/);
  });

  it('Zuordnungstabelle: neue Zeilen an ihren Platz, nächste Adresse, sortieren', () => {
    const r = (kind: string, name: string, addr = '') => ({ id: name, kind, name, addr });
    const io: any[] = [r('in', 'S1', '%I0.0'), r('in', 'S2', '%I0.1'), r('out', 'Y1', '%Q0.0'), r('tim', 'tonT1')];
    expect(core.spsNextAddr(io, 'in')).toBe('%I0.2');
    expect(core.spsNextAddr(io, 'mem')).toBe('%M0.0');
    expect(core.spsNextAddr([r('in', 'A', '%I0.7')], 'in')).toBe('%I1.0');
    expect(core.spsNextAddr(io, 'tim')).toBe('');
    core.spsInsertIo(io, r('in', 'S3', '%I0.2'));
    core.spsInsertIo(io, r('mem', 'M1', '%M0.0'));
    core.spsInsertIo(io, r('out', 'Y0', '%Q0.0'));
    expect(io.map((x) => x.name)).toEqual(['S1', 'S2', 'S3', 'Y0', 'Y1', 'M1', 'tonT1']); // gleiche Adresse: nach Name
    // Von Hand umsortiert: Der Rest bleibt, Neues kommt hinter die letzte passende Zeile
    const hand: any[] = [r('in', 'S2', '%I0.1'), r('in', 'S1', '%I0.0'), r('out', 'Y1', '%Q0.0')];
    core.spsInsertIo(hand, r('in', 'S3', '%I0.2'));
    expect(hand.map((x) => x.name)).toEqual(['S2', 'S1', 'S3', 'Y1']);
    const mixed: any[] = [r('out', 'Y2', '%Q0.1'), r('in', 'B', '%I1.0'), r('tim', 'T'), r('in', 'A', '%I0.10'), r('in', 'C', '%I0.2'), r('out', 'Y1', '%Q0.0')];
    expect(core.spsSortIo(mixed).map((x: any) => x.name)).toEqual(['C', 'A', 'B', 'Y1', 'Y2', 'T']);
  });

  it('Druck: Kette und Anlage in einem Bild (hoch untereinander, quer nebeneinander), Texte für LibreOffice', () => {
    const plant = { v: 2, w: 20, h: 10, items: [
      { id: 'c', type: 'cylinder', x: 1, y: 2, dir: 'right', stroke: 3, out: 'Y1', ext: 'B1', home: 'B0', label: 'MM1' },
      { id: 'b', type: 'button', x: 15, y: 1, in: 'S1', label: 'Start' },
    ] };
    const hoch = core.labSvg({ lab: 'sps', preset: { ...core.spsDefault(), plant } });
    const quer = core.labSvg({ lab: 'sps', preset: { ...core.spsDefault(), plant } }, null, { landscape: true });
    for (const svg of [hoch, quer]) {
      expect(svg).toContain('>MM1<');
      expect(svg).toContain('>Start<');
      expect(svg).toContain('>S_2<');
      expect(svg).not.toContain('pattern'); // ohne Raster und Schraffur
      expect(svg).not.toMatch(/<text (?!transform="scale\(0\.01\)")/); // jeder Text hochgerechnet
    }
    const size = (svg: string) => /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg)!.slice(1).map(Number);
    const [wh, hh] = size(hoch);
    const [wq, hq] = size(quer);
    expect(hh).toBeGreaterThan(wh); // untereinander
    expect(wq).toBeGreaterThan(hq); // nebeneinander
    expect(core.labSvg({ lab: 'sps' })).not.toContain('MM1');
  });

  it('INIT setzt die Kette in den Initialschritt', () => {
    const st: any = { ...chain('N'), init: 'C' };
    const rt = core.spsInit(st);
    core.spsCycle(st, rt, { E: 0, F: 0, C: 0 }, 100);
    core.spsCycle(st, rt, { E: 1, F: 0, C: 0 }, 100);
    expect(rt.active).toEqual(['s2']);
    core.spsCycle(st, rt, { E: 0, F: 0, C: 1 }, 100);
    expect(rt.active).toEqual(['s1']);
    core.spsCycle(st, rt, { E: 1, F: 0, C: 1 }, 100); // solange INIT: kein Weiterschalten
    expect(rt.active).toEqual(['s1']);
  });

  it('Lineare Nummerierung nach Einfügen: Namen, Verweise und Sprünge rücken nach; eigene Namen bleiben', () => {
    const st: any = { steps: [
      { id: 'a', name: 'S_1', trans: 'X' }, { id: 'n', name: 'S_6', trans: 'S_2.T >= T#3s' }, { id: 'b', name: 'S_2', trans: 'S_3.X', actions: [{ cond: 'S_3.X' }] },
      { id: 'v', type: 'alt', branches: [{ id: 'z', trans: 'S_2.X', steps: [], jump: 'S_2' }] }, { id: 'c', name: 'S_3', trans: '' }] };
    expect(core.spsRenumber(st)).toBe(true);
    expect(core.spsFlat(st).map((s: any) => s.name)).toEqual(['S_1', 'S_2', 'S_3', 'S_4']);
    expect(st.steps[1].trans).toBe('S_3.T >= T#3s');
    expect(st.steps[2].actions[0].cond).toBe('S_4.X');
    expect(st.steps[3].branches[0]).toMatchObject({ trans: 'S_3.X', jump: 'S_3' });
    expect(core.spsRenumber(st)).toBe(false);
    const own: any = { steps: [{ id: 'a', name: 'Grund' }, { id: 'b', name: 'S_5' }] };
    expect(core.spsRenumber(own)).toBe(false);
  });

  it('Einfügen: festgelegte Einträge im kopierten Stand gehen nicht verloren', () => {
    const io = [{ id: 'i1', kind: 'in', name: 'SF0', locked: true }, { id: 'o1', kind: 'out', name: 'PF2', locked: true }];
    const pasted = { io, steps: [{ id: 's1', name: 'S_1', initial: true, trans: 'SF0', actions: [] }], plant: { v: 2, items: [], locked: true }, back: true };
    // Vorgabe-Dialog (Lehrkraft), Labor ohne Vorgabe: alles wie eingefügt, mit 🔒
    const t = core.labPasted('sps', undefined, pasted, true);
    expect(t.io.map((x: any) => x.name)).toEqual(['SF0', 'PF2']);
    expect(t.io[0].locked).toBe(true);
    expect(t.steps[0].trans).toBe('SF0');
    // Lehrerlösung / Schüler: Vorgabe mit fester Tabelle bleibt, die Kette kommt dazu
    const preset = { io, steps: [{ id: 's1', name: 'S_1', initial: true, trans: '', actions: [] }], back: true };
    const s = core.labPasted('sps', preset, { ...pasted, io: [] }, false);
    expect(s.io.map((x: any) => x.name)).toEqual(['SF0', 'PF2']);
    expect(s.steps[0].trans).toBe('SF0');
    // ohne Vorgabe-Tabelle: die eingefügte (ohne 🔒) statt gar keiner
    const u = core.labPasted('sps', { steps: [] }, pasted, false);
    expect(u.io.map((x: any) => x.name)).toEqual(['SF0', 'PF2']);
  });

  it('Prüfen: unbekannte Namen und fehlende Zeit', () => {
    const st = chain('L');
    st.steps[0].trans = 'E AND X9';
    const p = core.spsCheck(st);
    expect(p.join(' ')).toMatch(/X9/);
    expect(p.join(' ')).toMatch(/Zeit/);
  });

  it('Bild: Schritte, Initialschritt doppelt, Aktionsblock', () => {
    const svg = core.labSvg({ lab: 'sps' });
    expect(svg).toContain('S_1');
    expect(svg).toContain('Zylinder ausfahren');
    expect(core.labValidate({ lab: 'sps', preset: core.spsDefault() })).toEqual([]);
  });
});
