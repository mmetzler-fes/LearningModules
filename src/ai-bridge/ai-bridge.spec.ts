import { AiBridgeService } from './ai-bridge.service';
import { repo } from '../work/test-repo';

describe('AiBridgeService (15-Minuten-KI-Token, Scope & Undo)', () => {
  const userId = 'teacher-1';
  const user = { userId };

  let nbNodes: any[];
  let nbPlacements: any[];
  let topics: any[];
  let modules: any[];
  let planNodes: any[];
  let planEntries: any[];
  let versions: any[];
  let drafts: any[];
  let links: any[];
  let nbLinks: any[];
  let linkSeq = 0;
  let service: AiBridgeService;

  beforeEach(() => {
    nbNodes = [
      { id: 'book-et', ownerId: userId, kind: 'book', title: 'Elektrotechnik', parentId: null, orderIndex: 0 },
      { id: 'sec-et-1', ownerId: userId, kind: 'section', title: 'Grundlagen', parentId: 'book-et', orderIndex: 0 },
      { id: 'book-other', ownerId: userId, kind: 'book', title: 'Geheim', parentId: null, orderIndex: 1 },
    ];
    topics = [
      { id: 'top-ohm', ownerId: userId, title: 'Ohmsches Gesetz', description: 'U, R, I', modules: [] },
      { id: 'top-secret', ownerId: userId, title: 'Geheimthema', description: '', modules: [] },
    ];
    nbPlacements = [
      { ownerId: userId, topicId: 'top-ohm', nodeId: 'sec-et-1', orderIndex: 0 },
      { ownerId: userId, topicId: 'top-secret', nodeId: 'book-other', orderIndex: 0 },
    ];
    modules = [
      {
        id: 'mod-doc-1',
        topicId: 'top-ohm',
        type: 'document',
        title: 'AB 1: Alt',
        orderIndex: 0,
        content: { kind: 'arbeitsblatt', spec: { content: [{ type: 'text', text: 'Alter Inhalt' }] } },
      },
    ];
    planNodes = [
      { id: 'plan-bfe', ownerId: userId, kind: 'plan', title: '2BFE', parentId: null, orderIndex: 0 },
      { id: 'plan-secret', ownerId: userId, kind: 'plan', title: 'Andere Klasse', parentId: null, orderIndex: 1 },
    ];
    planEntries = [];
    versions = [];
    nbLinks = [];

    const nbNodeRepo: any = {
      findOne: jest.fn(async ({ where }: any) => nbNodes.find((n) => n.id === where.id && n.ownerId === where.ownerId) || null),
      update: jest.fn(async ({ id }: any, patch: any) => { Object.assign(nbNodes.find((n) => n.id === id) || {}, patch); }),
    };
    const nbPlaceRepo: any = {
      findOne: jest.fn(async ({ where }: any) => nbPlacements.find((p) => p.ownerId === where.ownerId && p.topicId === where.topicId) || null),
      delete: jest.fn(async ({ ownerId, topicId }: any) => {
        nbPlacements = nbPlacements.filter((p) => !(p.ownerId === ownerId && p.topicId === topicId));
      }),
    };
    const topicRepo: any = {
      findOne: jest.fn(async ({ where }: any) => topics.find((t) => t.id === where.id && (!where.ownerId || t.ownerId === where.ownerId)) || null),
    };
    const moduleRepo: any = {
      // where.id als In([...]) (Quiz überarbeiten) oder where.topicId
      find: jest.fn(async ({ where }: any) => modules.filter((m) => (where.id?.value ? where.id.value.includes(m.id) : m.topicId === where.topicId))),
      findOne: jest.fn(async ({ where }: any) => modules.find((m) => m.id === where.id) || null),
      // Nur für die Dokument-Art im Baum: id + content.kind
      createQueryBuilder: () => {
        let ids: string[] = [];
        const qb: any = { select: () => qb, addSelect: () => qb, where: (_: string, p: any) => { ids = p.ids; return qb; },
          getRawMany: async () => modules.filter((m) => ids.includes(m.id)).map((m) => ({ id: m.id, kind: m.content?.kind ?? null })) };
        return qb;
      },
      delete: jest.fn(async ({ id }: any) => {
        modules = modules.filter((m) => m.id !== id);
      }),
      update: jest.fn(async ({ id }: any, patch: any) => {
        const m = modules.find((x) => x.id === id);
        if (m) Object.assign(m, patch);
      }),
    };
    const planNodeRepo: any = {
      find: jest.fn(async ({ where }: any) => planNodes.filter((n) => n.ownerId === where.ownerId)),
      findOne: jest.fn(async ({ where }: any) => planNodes.find((n) => n.id === where.id && n.ownerId === where.ownerId) || null),
    };
    const planEntryRepo: any = {
      find: jest.fn(async ({ where }: any) => planEntries.filter((e) => e.ownerId === where.ownerId)),
      findOne: jest.fn(async ({ where }: any) => planEntries.find((e) => e.id === where.id && e.ownerId === where.ownerId) || null),
      delete: jest.fn(async ({ id }: any) => {
        planEntries = planEntries.filter((e) => e.id !== id);
      }),
      create: jest.fn((x: any) => x),
      save: jest.fn(async (x: any) => {
        planEntries.push(x);
        return x;
      }),
    };
    const versionRepo: any = {
      findOne: jest.fn(async ({ where }: any) => versions.find((v) => v.id === where.id) || null),
      create: jest.fn((x: any) => x),
      save: jest.fn(async (x: any) => {
        versions.push(x);
        return x;
      }),
    };

    const notebooksService: any = {
      tree: jest.fn(async () => ({
        nodes: nbNodes,
        placements: nbPlacements,
        topics: topics.map((t) => ({ ...t, modules: modules.filter((m) => m.topicId === t.id) })),
        links: nbLinks,
      })),
      createLink: jest.fn(async (_u: any, topicId: string, nodeId: string | null, index: number | null) => {
        const id = `lnk-${++linkSeq}`;
        nbLinks.push({ id, topicId, nodeId, orderIndex: index ?? 0 });
        return { success: true, linkId: id };
      }),
      removeLink: jest.fn(async (_u: any, id: string) => {
        nbLinks = nbLinks.filter((l) => l.id !== id);
        return { success: true };
      }),
      createNode: jest.fn(async (_u: any, body: any) => {
        const id = `nb-${nbNodes.length + 1}`;
        nbNodes.push({ id, ownerId: userId, kind: body.kind, title: body.title, parentId: body.parentId || null, orderIndex: nbNodes.length });
        return { id };
      }),
      updateNode: jest.fn(async (id: string, _u: any, body: any) => {
        const n = nbNodes.find((x) => x.id === id);
        if (n && body.title) n.title = body.title;
        return { success: true };
      }),
      deleteNode: jest.fn(async (id: string) => {
        nbNodes = nbNodes.filter((n) => n.id !== id);
        return { success: true };
      }),
      updateDocSettings: jest.fn(async (id: string, _u: any, body: any) => {
        const n = nbNodes.find((x) => x.id === id);
        n.docSettings = { ...(n.docSettings || {}), ...body };
        return { success: true };
      }),
      move: jest.fn(async (_u: any, body: any) => {
        const p = nbPlacements.find((x) => x.topicId === body.id);
        if (p) {
          p.nodeId = body.parentId;
          if (body.index != null) p.orderIndex = body.index;
        } else {
          nbPlacements.push({ ownerId: userId, topicId: body.id, nodeId: body.parentId, orderIndex: body.index ?? 0 });
        }
        return { success: true };
      }),
    };

    const plansService: any = {
      tree: jest.fn(async () => ({
        nodes: planNodes,
        entries: planEntries,
        topics,
      })),
      createNode: jest.fn(async (_u: any, body: any) => {
        const id = `pl-${planNodes.length + 1}`;
        planNodes.push({ id, ownerId: userId, kind: body.kind, title: body.title, parentId: body.parentId || null, orderIndex: planNodes.length });
        return { id };
      }),
      renameNode: jest.fn(async (_u: any, id: string, title: string) => {
        const n = planNodes.find((x) => x.id === id);
        if (n) n.title = title;
        return { success: true };
      }),
      deleteNode: jest.fn(async (_u: any, id: string) => {
        planNodes = planNodes.filter((n) => n.id !== id);
        return { success: true };
      }),
      add: jest.fn(async (_u: any, body: any) => {
        for (const it of body.items) {
          planEntries.push({ id: `pe-${planEntries.length + 1}`, ownerId: userId, nodeId: body.parentId, topicId: it.id, orderIndex: planEntries.length });
        }
        return { added: body.items.length };
      }),
      deleteEntry: jest.fn(async (_u: any, id: string) => {
        planEntries = planEntries.filter((e) => e.id !== id);
        return { success: true };
      }),
    };

    const topicsService: any = {
      // wie TopicsService.update: ein einzelnes, gleich benanntes Dokument heißt mit
      update: jest.fn(async (id: string, _u: any, data: any) => {
        const t = topics.find((x) => x.id === id);
        const docs = modules.filter((m) => m.topicId === id && m.type === 'document' && !m.parentId);
        if (data.title !== undefined && docs.length === 1 && docs[0].title === t.title) docs[0].title = data.title;
        Object.assign(t, data);
        return t;
      }),
      create: jest.fn(async (_u: any, data: any) => {
        const created = { id: `top-${topics.length + 1}`, ownerId: userId, title: data.title, description: data.description || '', modules: [] };
        topics.push(created);
        return created;
      }),
      remove: jest.fn(async (id: string) => {
        topics = topics.filter((t) => t.id !== id);
        return { success: true };
      }),
      transferModules: jest.fn(async (from: string, to: string, ids: string[]) => {
        let next = modules.filter((m) => m.topicId === to).length;
        for (const m of modules.filter((x) => ids.includes(x.id) && x.topicId === from)) Object.assign(m, { topicId: to, orderIndex: next++, parentId: null });
        modules.filter((m) => m.topicId === from).sort((a, b) => a.orderIndex - b.orderIndex).forEach((m, i) => { m.orderIndex = i; });
        return { success: true };
      }),
      addModule: jest.fn(async (topicId: string, _u: any, modData: any) => {
        const existing = modData.id ? modules.find((m) => m.id === modData.id) : null;
        if (existing) {
          Object.assign(existing, modData);
          return existing;
        }
        const saved = { id: `mod-${modules.length + 1}`, topicId, orderIndex: modules.length, ...modData };
        modules.push(saved);
        return saved;
      }),
    };

    service = new AiBridgeService(
      nbNodeRepo,
      nbPlaceRepo,
      topicRepo,
      moduleRepo,
      planNodeRepo,
      planEntryRepo,
      versionRepo,
      notebooksService,
      plansService,
      topicsService,
      repo() as any,
      repo((drafts = [])) as any,
      repo((links = [])) as any,
    );
  });

  it('erzeugt ein 15-Minuten-Token und beschränkt die Sicht strikt auf den gewählten Scope', async () => {
    const created = await service.createSession(user, {
      ttlMinutes: 15,
      notebookNodeIds: ['book-et'],
      planNodeIds: ['plan-bfe'],
      includeUnsorted: false,
    });

    expect(created.token).toMatch(/^lma_[0-9a-f]{48}$/);
    expect(created.prompt).toContain(created.token);
    expect(created.prompt).toContain('Elektrotechnik');
    expect(created.prompt).not.toContain('Geheimthema');
    // Kurzanleitung: Gliederung statt JSON-Baum, keine Module – passt in einen Chat.
    expect(created.prompt.length).toBeLessThan(8000);
    expect(created.prompt).not.toContain('"modules"');

    const session = await service.authenticateToken(`Bearer ${created.token}`);
    const tree = await service.scopedTree(session);
    expect(tree.notebook.nodes.map((n: any) => n.id)).toEqual(['book-et', 'sec-et-1']);
    expect(tree.notebook.topics.map((t: any) => t.topicId)).toEqual(['top-ohm']);
    expect(tree.notebook.topics[0].modules.find((m: any) => m.type === 'document')?.docKind).toBe('arbeitsblatt');
    expect(tree.plans.nodes.map((n: any) => n.id)).toEqual(['plan-bfe']);

    // Zugriff auf nicht freigegebenes Thema wird verweigert:
    await expect(service.getScopedTopic(session, 'top-secret')).rejects.toThrow(/außerhalb/);
  });

  it('führt Batch mit symbolischen $ref-Referenzen aus und macht alles per Rollback rückgängig', async () => {
    const { token, session: info } = await service.createSession(user, {
      notebookNodeIds: ['book-et'],
      planNodeIds: ['plan-bfe'],
    });
    const session = await service.authenticateToken(token);

    const res = await service.executeBatch(session, {
      operations: [
        { op: 'create_notebook_node', kind: 'section', title: 'Schaltungen', parentId: 'book-et', ref: '$sec_neu' },
        { op: 'move_topic', topicId: 'top-ohm', targetNodeId: '$sec_neu' },
        { op: 'create_plan_node', kind: 'area', title: 'LF 1', parentId: 'plan-bfe', ref: '$lf1' },
        { op: 'link_to_plan', parentId: '$lf1', items: [{ type: 'topic', id: 'top-ohm' }] },
        {
          op: 'update_document',
          moduleId: 'mod-doc-1',
          title: 'AB 1: Ohmsches Gesetz (Neu)',
          spec: { content: [{ type: 'section', text: 'Neuer Abschnitt' }, { type: 'text', text: 'Neuer Text' }] },
        },
      ],
    });

    expect(res.ok).toBe(true);
    expect(res.count).toBe(5);
    expect(nbPlacements.find((p) => p.topicId === 'top-ohm')?.nodeId).toBe('nb-4');
    expect(planEntries).toHaveLength(1);
    expect(modules[0].title).toBe('AB 1: Ohmsches Gesetz (Neu)');
    expect(versions).toHaveLength(1); // Automatischer Snapshot vor KI-Änderung

    // Jetzt 1-Klick-Rollback durch die Lehrkraft:
    const rolledBack = await service.rollbackSession(user, info.id);
    expect(rolledBack.success).toBe(true);
    expect(rolledBack.reverted).toBe(5);

    // Vorheriger Zustand vollständig wiederhergestellt:
    expect(nbPlacements.find((p) => p.topicId === 'top-ohm')?.nodeId).toBe('sec-et-1');
    expect(planEntries).toHaveLength(0);
    expect(modules[0].title).toBe('AB 1: Alt');
    expect(modules[0].content.spec.content[0].text).toBe('Alter Inhalt');
  });

  it('🔗 Links: im Baum, Original außerhalb lesbar, anlegen/entfernen und ⏪ zurück', async () => {
    nbLinks.push({ id: 'lnk-a', topicId: 'top-secret', nodeId: 'sec-et-1', orderIndex: 1 });
    const { token, session: info } = await service.createSession(user, { notebookNodeIds: ['book-et'], planNodeIds: [], includeUnsorted: false });
    const session = await service.authenticateToken(token);
    const tree: any = await service.scopedTree(session);
    expect(tree.notebook.links).toEqual([{ id: 'lnk-a', topicId: 'top-secret', nodeId: 'sec-et-1', orderIndex: 1, title: 'Geheimthema' }]);
    // Das Original liegt außerhalb: ohne Ort, aber les- und bearbeitbar wie über den Link
    expect(tree.notebook.topics.find((t: any) => t.topicId === 'top-secret')).toMatchObject({ nodeId: null, outsideScope: true });
    expect(tree.notebook.nodes.map((n: any) => n.id)).not.toContain('book-other');

    const res = await service.executeBatch(session, { operations: [
      { op: 'create_notebook_node', kind: 'section', title: 'Wiederholung', parentId: 'book-et', ref: '$w' },
      { op: 'create_link', topicId: 'top-ohm', targetNodeId: '$w', ref: '$l' },
      { op: 'delete_link', linkId: 'lnk-a' },
    ] });
    expect(res.ok).toBe(true);
    expect(nbLinks.map((l) => [l.topicId, l.nodeId])).toEqual([['top-ohm', 'nb-4']]);
    // Ziel außerhalb des Bereichs: abgelehnt
    await expect(service.executeBatch(session, { operations: [{ op: 'create_link', topicId: 'top-ohm', targetNodeId: 'book-other' }] })).rejects.toThrow(/nicht im freigegebenen Bereich/);

    await service.rollbackSession(user, info.id);
    expect(nbLinks.map((l) => [l.topicId, l.nodeId, l.orderIndex])).toEqual([['top-secret', 'sec-et-1', 1]]);
  });

  it('move_modules: Dokumente in ein neues Lernthema, ⏪ stellt Thema und Reihenfolge wieder her', async () => {
    modules.push(
      { id: 'mod-quiz', topicId: 'top-ohm', type: 'multipleChoice', title: 'Quiz', orderIndex: 1, content: {} },
      { id: 'mod-doc-2', topicId: 'top-ohm', type: 'document', title: 'AB 2', orderIndex: 2, content: { kind: 'arbeitsblatt', spec: { content: [] } } },
    );
    const { token, session: info } = await service.createSession(user, { notebookNodeIds: ['book-et'], permissions: { organize: true, writeDocs: true } } as any);
    const session = await service.authenticateToken(token);
    const dry = await service.executeBatch(session, { dryRun: true, operations: [
      { op: 'create_topic', title: 'Neu', targetNodeId: 'sec-et-1', ref: '$t' },
      { op: 'move_modules', moduleIds: ['mod-doc-1', 'mod-quiz'], topicId: '$t' },
    ] });
    expect(dry.ok).toBe(true);
    expect(modules.every((m) => m.topicId === 'top-ohm')).toBe(true);
    const r = await service.executeBatch(session, { operations: [
      { op: 'create_topic', title: 'Neu', targetNodeId: 'sec-et-1', ref: '$t' },
      { op: 'move_modules', moduleIds: ['mod-doc-1', 'mod-quiz'], topicId: '$t' },
    ] });
    const newId = r.results[0].id;
    expect(modules.filter((m) => m.topicId === newId).map((m) => m.id)).toEqual(['mod-doc-1', 'mod-quiz']);
    expect(modules.find((m) => m.id === 'mod-doc-2')).toMatchObject({ topicId: 'top-ohm', orderIndex: 0 });
    await expect(service.executeBatch(session, { operations: [{ op: 'move_modules', moduleIds: ['mod-doc-2'], topicId: 'top-secret' }] })).rejects.toThrow(/freigegeben/);
    await service.rollbackSession(user, info.id);
    expect(modules.map((m) => [m.id, m.topicId, m.orderIndex])).toEqual([['mod-doc-1', 'top-ohm', 0], ['mod-quiz', 'top-ohm', 1], ['mod-doc-2', 'top-ohm', 2]]);
  });

  it('update_document mit kind und ohne spec: nur die Dokument-Art, Inhalt bleibt, ⏪ zurück', async () => {
    const { token, session: info } = await service.createSession(user, { notebookNodeIds: ['book-et'], permissions: { organize: true, writeDocs: true } } as any);
    const session = await service.authenticateToken(token);
    const before = structuredClone(modules[0].content);
    const r = await service.executeBatch(session, { operations: [{ op: 'update_document', moduleId: 'mod-doc-1', kind: 'text' }] });
    expect(r.ok).toBe(true);
    expect(modules[0].content.kind).toBe('text');
    expect((await service.scopedTree(session)).notebook.topics[0].modules.find((m: any) => m.id === 'mod-doc-1')?.docKind).toBe('text');
    expect(modules[0].content.spec.content[0].text).toBe(before.spec.content[0].text);
    await expect(service.executeBatch(session, { operations: [{ op: 'update_document', moduleId: 'mod-doc-1', kind: 'quatsch' as any }] })).rejects.toThrow(/kind/);
    await service.rollbackSession(user, info.id);
    expect(modules[0].content.kind).toBe(before.kind);
  });

  it('Probelauf: neue Ordner und Pläne nehmen Folgeschritte auf, ohne etwas anzulegen', async () => {
    const { token } = await service.createSession(user, { notebookNodeIds: ['book-et'], planNodeIds: ['plan-bfe'] });
    const session = await service.authenticateToken(token);
    const res = await service.executeBatch(session, {
      dryRun: true,
      operations: [
        { op: 'create_notebook_node', kind: 'area', title: 'Antriebe', parentId: 'book-et', ref: '$area' },
        { op: 'create_notebook_node', kind: 'section', title: 'Gleichstrommotor', parentId: '$area', ref: '$sec' },
        { op: 'create_topic', title: 'PWM', targetNodeId: '$sec', ref: '$top' },
        { op: 'create_plan_node', kind: 'area', title: 'LF 1', parentId: 'plan-bfe', ref: '$lf1' },
        { op: 'create_plan_node', kind: 'section', title: 'Motoren', parentId: '$lf1' },
      ],
    });
    expect(res.ok).toBe(true);
    expect(res.count).toBe(5);
    expect(nbPlacements.find((p) => p.nodeId?.startsWith('dry_'))).toBeUndefined();
  });

  it('lehnt ungültige DocSpec sofort mit konkreter Fehlermeldung ab', async () => {
    const { token } = await service.createSession(user, { notebookNodeIds: ['book-et'], planNodeIds: ['plan-bfe'] });
    const session = await service.authenticateToken(token);

    await expect(
      service.executeBatch(session, {
        operations: [
          {
            op: 'update_document',
            moduleId: 'mod-doc-1',
            spec: { content: [{ type: 'unbekannter_block' }] },
          },
        ],
      }),
    ).rejects.toThrow(/Ungültige DocSpec/);
  });

  const PNG = 'data:image/png;base64,' + 'iVBORw0KGgo'.repeat(40);
  /** Derselbe Dienst mit denselben Tabellen – wie nach einem Neustart des Servers. */
  const restarted = () => new AiBridgeService(...(['nbNodeRepo', 'nbPlaceRepo', 'topicRepo', 'moduleRepo', 'planNodeRepo', 'planEntryRepo', 'versionRepo', 'notebooks', 'plans', 'topics', 'sessionRepo'] as const).map((k) => (service as any)[k]) as [any, any, any, any, any, any, any, any, any, any, any]);

  it('Sitzung und Rückgängig überstehen einen Neustart; Verlängern geht nur, solange sie läuft', async () => {
    const { token, session: info } = await service.createSession(user, { notebookNodeIds: ['book-et'], planNodeIds: ['plan-bfe'] });
    expect(info.remainingSeconds).toBeGreaterThan(59 * 60); // Standard: 60 Minuten
    await service.executeBatch(await service.authenticateToken(token), {
      operations: [{ op: 'rename_notebook_node', id: 'sec-et-1', title: 'Umbenannt' }],
    });
    const other = restarted();
    expect((await other.listSessions(user))[0].opsCount).toBe(1);
    const ext = await other.extendSession(user, info.id, 30);
    expect(ext.session.remainingSeconds).toBeGreaterThan(89 * 60);
    expect((await other.rollbackSession(user, info.id)).reverted).toBe(1);
    expect(nbNodes.find((n) => n.id === 'sec-et-1').title).toBe('Grundlagen');
    await other.revokeSession(user, info.id);
    await expect(other.authenticateToken(token)).rejects.toThrow(/abgelaufen oder wurde beendet/);
    await expect(other.extendSession(user, info.id, 30)).rejects.toThrow(/schon beendet/);
  });

  it('scheitert ein Schritt mittendrin, bleiben die vorigen rückgängig machbar', async () => {
    const { token, session: info } = await service.createSession(user, { notebookNodeIds: ['book-et'], planNodeIds: ['plan-bfe'] });
    await expect(service.executeBatch(await service.authenticateToken(token), {
      operations: [
        { op: 'rename_notebook_node', id: 'sec-et-1', title: 'Neu' },
        { op: 'update_document', moduleId: 'mod-doc-1', spec: { content: [{ type: 'unbekannter_block' }] } },
      ],
    })).rejects.toThrow(/Ungültige DocSpec/);
    expect((await restarted().rollbackSession(user, info.id)).reverted).toBe(1);
    expect(nbNodes.find((n) => n.id === 'sec-et-1').title).toBe('Grundlagen');
  });

  it('Blatt neu aufbereiten: nur dieses Dokument, Bilder als Verweise, beim Schreiben wieder eingesetzt', async () => {
    modules[0].content = { kind: 'arbeitsblatt', spec: { content: [{ type: 'text', text: 'Alt' }, { type: 'image', src: PNG, width: '6cm' }] } };
    const { token, prompt } = await service.createSession(user, { regenerateModuleIds: ['mod-doc-1'] });
    expect(prompt).toContain('mod-doc-1');
    expect(prompt).toMatch(/lm-img:[a-f0-9]{12}/);
    expect(prompt).not.toContain('base64,iVBOR');
    expect(prompt).toContain('Inhalte und Reihenfolge wie im Original');

    const session = await service.authenticateToken(token);
    const doc = await service.getScopedDocument(session, 'mod-doc-1');
    const ref = doc.images[0].ref;
    expect(doc.spec.content[1].src).toBe(ref);
    // Nur Dokumente – Strukturieren ist aus, andere Lernthemen bleiben zu
    await expect(service.executeBatch(session, { operations: [{ op: 'rename_notebook_node', id: 'sec-et-1', title: 'x' }] })).rejects.toThrow(/nur update_document/);
    await expect(service.getScopedTopic(session, 'top-secret')).rejects.toThrow(/außerhalb/);
    await expect(service.executeBatch(session, { operations: [{ op: 'create_document', topicId: 'top-ohm', title: 'Neu', spec: { content: [] } }] })).rejects.toThrow(/nur update_document/);

    await service.executeBatch(session, {
      operations: [{ op: 'update_document', moduleId: 'mod-doc-1', spec: { content: [{ type: 'task', title: 'Aufgabe', blocks: [{ type: 'image', src: ref }] }] } }],
    });
    expect(modules[0].content.spec.content[0].blocks[0].src).toBe(PNG);

    await expect(service.executeBatch(session, {
      operations: [{ op: 'update_document', moduleId: 'mod-doc-1', spec: { content: [{ type: 'image', src: 'lm-img:000000000000' }] } }],
    })).rejects.toThrow(/Unbekannte Bild-Verweise lm-img:000000000000/);
  });

  it('fremde Dokumente lassen sich nicht neu aufbereiten', async () => {
    topics.push({ id: 'top-fremd', ownerId: 'other', title: 'Fremd', modules: [] });
    modules.push({ id: 'mod-fremd', topicId: 'top-fremd', type: 'document', title: 'Fremd', content: { spec: { content: [] } } });
    await expect(service.createSession(user, { regenerateModuleIds: ['mod-fremd'] })).rejects.toThrow(/Nur eigene/);
  });

  it('nur lesen: die KI ändert nichts, die Lehrkraft kann Vorschläge selbst ausführen – nur im freigegebenen Bereich', async () => {
    const { token, session: info, prompt } = await service.createSession(user, { notebookNodeIds: ['book-et'], planNodeIds: [], permissions: { organize: false, writeDocs: false } });
    expect(prompt).toContain('Nur lesen');
    const op = { op: 'rename_notebook_node', id: 'sec-et-1', title: 'Vorschlag' } as const;
    await expect(service.executeBatch(await service.authenticateToken(token), { operations: [op] })).rejects.toThrow(/organize/);
    await service.executeBatchByTeacher(user, info.id, { operations: [op] });
    expect(nbNodes.find((n) => n.id === 'sec-et-1').title).toBe('Vorschlag');
    await expect(service.executeBatchByTeacher(user, info.id, { operations: [{ op: 'rename_notebook_node', id: 'book-other', title: 'x' }] })).rejects.toThrow(/nicht freigegeben/);
  });

  it('Anhang mit Nextcloud-Dateien anlegen (🔒 nur Lehrkraft); fremde Links abgelehnt', async () => {
    const { token } = await service.createSession(user, { notebookNodeIds: ['book-et'], planNodeIds: [] });
    const session = await service.authenticateToken(token);
    const url = 'https://lm.example/api/nextcloud/files/abc/Ordner/loesung.zip';
    await service.executeBatch(session, {
      operations: [{ op: 'create_attachment', topicId: 'top-ohm', title: '20 Lösung', files: [{ url, name: 'loesung.zip', size: 12 }], teacherOnly: true }],
    });
    expect(modules.find((m) => m.title === '20 Lösung')).toMatchObject({ type: 'attachment', teacherOnly: true, content: { files: [{ url, name: 'loesung.zip', size: 12 }] } });
    await expect(service.executeBatch(session, {
      operations: [{ op: 'create_attachment', topicId: 'top-ohm', title: 'X', files: [{ url: 'https://evil.example/x.zip', name: 'x.zip' }] }],
    })).rejects.toThrow(/eigenen Nextcloud/);
  });

  const MC = { question: 'Wie groß ist I?', answers: [{ text: '0,5 A', correct: false }, { text: '2 A', correct: true }], singleAnswer: true };

  it('Quiz anlegen und im selben Aufruf ins Dokument einbetten; Fehler mit Verweis aufs Format', async () => {
    const { token } = await service.createSession(user, { notebookNodeIds: ['book-et'], planNodeIds: [] });
    const session = await service.authenticateToken(token);
    const dry = await service.executeBatch(session, {
      dryRun: true,
      operations: [
        { op: 'create_quiz', topicId: 'top-ohm', type: 'multipleChoice', title: 'Strom', content: MC, ref: '$q1' },
        { op: 'update_document', moduleId: 'mod-doc-1', spec: { content: [{ type: 'quiz', module: '$q1' }] } },
      ],
    });
    expect(dry.results.map((r: any) => r.summary)).toEqual([expect.stringContaining('[Vorschau] Quiz „Strom“'), expect.stringContaining('[Vorschau]')]);
    await service.executeBatch(session, {
      operations: [
        { op: 'create_quiz', topicId: 'top-ohm', type: 'multipleChoice', title: 'Strom', content: MC, ref: '$q1' },
        { op: 'update_document', moduleId: 'mod-doc-1', spec: { content: [{ type: 'quiz', module: '$q1' }] } },
      ],
    });
    const quiz = modules.find((m) => m.title === 'Strom');
    expect(quiz).toMatchObject({ type: 'multipleChoice', topicId: 'top-ohm' });
    expect(modules[0].content.spec.content[0].module).toBe(quiz.id);

    await expect(service.executeBatch(session, {
      operations: [{ op: 'create_quiz', topicId: 'top-ohm', type: 'multipleChoice', title: 'Kaputt', content: { question: 'x', answers: [{ text: 'a' }] } }],
    })).rejects.toThrow(/weniger als zwei Antworten.*reference\/quiz\?types=multipleChoice/);
    // Wörter markieren (z. B. „Finde den Fehler im Satz“) – bewertet und druckbar wie die übrigen.
    await service.executeBatch(session, {
      operations: [{ op: 'create_quiz', topicId: 'top-ohm', type: 'markTheWords', title: 'Fehler', content: { taskDescription: 'Markiere den Fehler.', textField: 'Der Strom wird über *Schleifringe* zugeführt.' } }],
    });
    expect(modules.find((m) => m.title === 'Fehler')).toMatchObject({ type: 'markTheWords' });
    await expect(service.executeBatch(session, {
      operations: [{ op: 'create_quiz', topicId: 'top-ohm', type: 'markTheWords', title: 'Leer', content: { textField: 'Nichts markiert.' } }],
    })).rejects.toThrow(/Sternchen/);
    expect(service.getQuizReference('markTheWords')).toContain('"markTheWords"');
    await expect(service.executeBatch(session, {
      operations: [{ op: 'create_quiz', topicId: 'top-ohm', type: 'memory', title: 'Spiel', content: { pairs: [] } }],
    })).rejects.toThrow(/erlaubt sind/);
    await expect(service.executeBatch(session, {
      operations: [{ op: 'create_quiz', topicId: 'top-secret', type: 'multipleChoice', title: 'X', content: MC }],
    })).rejects.toThrow(/nicht im freigegebenen Bereich/);
  });

  it('Quiz überarbeiten: nur dieses Quiz, Typ bleibt, rückgängig machbar; Anleitung mit Stand und nur seinem Format', async () => {
    modules.push({ id: 'mod-quiz', topicId: 'top-ohm', type: 'trueFalse', title: 'Aussagen', content: { questions: [{ question: 'A', correctAnswer: 'true' }] } });
    const { token, session: info, prompt } = await service.createSession(user, { regenerateModuleIds: ['mod-quiz'] });
    expect(prompt).toContain('mod-quiz');
    expect(prompt).toContain('"trueFalse"');
    expect(prompt).not.toContain('"multipleChoice" –');
    const session = await service.authenticateToken(token);
    await expect(service.executeBatch(session, { operations: [{ op: 'update_document', moduleId: 'mod-doc-1', spec: { content: [] } }] })).rejects.toThrow(/nur update_document bzw. update_quiz/);
    await service.executeBatch(session, { operations: [{ op: 'update_quiz', moduleId: 'mod-quiz', content: { questions: [{ question: 'B', correctAnswer: 'false' }] } }] });
    expect(modules.find((m) => m.id === 'mod-quiz').content.questions[0].question).toBe('B');
    await service.rollbackSession(user, info.id);
    expect(modules.find((m) => m.id === 'mod-quiz').content.questions[0].question).toBe('A');
    await expect(service.createSession(user, { regenerateModuleIds: ['mod-quiz', 'mod-doc-1'] })).rejects.toThrow(/entweder mit Dokumenten oder mit Quizzen/);
  });

  it('Formate zum Nachschlagen: nur die gewünschten Quiz-Typen; die Anleitung nennt die Adressen', async () => {
    const one = service.getQuizReference('dragTheWords');
    expect(one).toContain('"dragTheWords"');
    expect(one).not.toContain('"multipleChoice" –');
    expect(service.getQuizReference('').length).toBeGreaterThan(one.length);
    expect(service.getDocSpecReference().quizBlock).toMatch(/type: "quiz"/);
    const { token, prompt } = await service.createSession(user, { notebookNodeIds: ['book-et'], planNodeIds: [] });
    expect(prompt).toContain('reference/quiz?types=');
    expect(prompt).toContain('create_quiz');
    expect(prompt).not.toContain('Hier steht je Typ');
    const withFormats = await service.createSession(user, { notebookNodeIds: ['book-et'], planNodeIds: [], withQuizFormats: true });
    expect(withFormats.prompt).toContain('Hier steht je Typ');
    const inst = await service.getInstructionsForAi(await service.authenticateToken(token), 'http://x');
    expect(inst.references.quiz).toContain('/api/ai-bridge/reference/quiz');
    expect((inst as any).docSpecReference).toBeUndefined();
  });

  it('Kurs und Nummerierung eines Ordners setzen, rückgängig machbar; nur freigegebene Ordner', async () => {
    nbNodes[1].docSettings = { autor: 'M. M.' };
    const { token, session: info } = await service.createSession(user, { notebookNodeIds: ['book-et'], planNodeIds: [] });
    const session = await service.authenticateToken(token);
    const r = await service.executeBatch(session, { operations: [{ op: 'set_doc_settings', id: 'sec-et-1', kurs: 'BPE 8', numbering: 'flat' }] });
    expect(r.results[0].summary).toContain('Kurs „BPE 8“, Nummerierung flat');
    expect(nbNodes[1].docSettings).toMatchObject({ autor: 'M. M.', kurs: 'BPE 8', numbering: 'flat' });
    await expect(service.executeBatch(session, { operations: [{ op: 'set_doc_settings', id: 'sec-et-1', numbering: 'quer' as any }] })).rejects.toThrow(/numbering: tree/);
    await expect(service.executeBatch(session, { operations: [{ op: 'set_doc_settings', id: 'book-other', numbering: 'flat' }] })).rejects.toThrow(/nicht freigegeben/);
    await service.rollbackSession(user, info.id);
    expect(nbNodes.find((n) => n.id === 'sec-et-1').docSettings).toEqual({ autor: 'M. M.' });
  });

  it('Lernthema umbenennen: gleich benanntes einziges Dokument heißt mit, ⏪ stellt beides wieder her; nur im Bereich', async () => {
    modules[0].title = 'Ohmsches Gesetz';
    const { token, session: info } = await service.createSession(user, { notebookNodeIds: ['book-et'], planNodeIds: [] });
    const session = await service.authenticateToken(token);
    const dry = await service.executeBatch(session, { operations: [{ op: 'rename_topic', topicId: 'top-ohm', title: 'Ohm' }], dryRun: true } as any);
    expect(dry.results[0].summary).toMatch(/\[Vorschau\].*„Ohmsches Gesetz“ → „Ohm“.*Dokument heißt mit/);
    expect(topics.find((t) => t.id === 'top-ohm').title).toBe('Ohmsches Gesetz');
    await service.executeBatch(session, { operations: [{ op: 'rename_topic', topicId: 'top-ohm', title: 'Ohm', description: 'neu' }] });
    expect(topics.find((t) => t.id === 'top-ohm')).toMatchObject({ title: 'Ohm', description: 'neu' });
    expect(modules[0].title).toBe('Ohm');
    await expect(service.executeBatch(session, { operations: [{ op: 'rename_topic', topicId: 'top-secret', title: 'x' }] })).rejects.toThrow(/nicht im freigegebenen Bereich/);
    await expect(service.executeBatch(session, { operations: [{ op: 'rename_topic', topicId: 'top-ohm', title: '  ' }] })).rejects.toThrow(/title fehlt/);
    await service.rollbackSession(user, info.id);
    expect(topics.find((t) => t.id === 'top-ohm')).toMatchObject({ title: 'Ohmsches Gesetz', description: 'U, R, I' });
    expect(modules[0].title).toBe('Ohmsches Gesetz');
  });

  describe('dauerhafter Zugang: vorläufig übernehmen, annehmen oder ablehnen', () => {
    const scope = { notebookNodeIds: ['book-et'], planNodeIds: ['plan-bfe'], persistent: true, ttlMinutes: 15 };
    const newSpec = { content: [{ type: 'text', text: 'Neuer Inhalt' }] };

    it('jeder Lauf ist offen; Ablehnen nimmt ihn zurück, Annehmen lässt ihn stehen', async () => {
      const { token, session: info } = await service.createSession(user, scope);
      expect(info.persistent).toBe(true);
      const s = await service.authenticateToken(token);
      await service.executeBatch(s, { operations: [{ op: 'rename_notebook_node', id: 'sec-et-1', title: 'Umbenannt' }] });
      await service.executeBatch(s, { operations: [{ op: 'create_topic', title: 'Neu', targetNodeId: 'sec-et-1', ref: '$t' }] });
      let open = (await service.listSessions(user))[0].openRuns;
      expect(open).toHaveLength(2);
      // Ältere erst, wenn die neuere entschieden ist
      await expect(service.rejectRun(user, info.id, open[0].id)).rejects.toThrow(/neueren/);
      await service.acceptRun(user, info.id, open[1].id);
      expect(topics.some((t) => t.title === 'Neu')).toBe(true);
      await service.rejectRun(user, info.id, open[0].id);
      expect(nbNodes.find((n) => n.id === 'sec-et-1').title).toBe('Grundlagen');
      const after = (await service.listSessions(user))[0];
      expect(after.openRuns).toHaveLength(0);
      expect(after.opsCount).toBe(0);
      // Probelauf erzeugt nichts Offenes
      await service.executeBatch(s, { dryRun: true, operations: [{ op: 'rename_notebook_node', id: 'sec-et-1', title: 'x' }] });
      open = (await service.listSessions(user))[0].openRuns;
      expect(open).toHaveLength(0);
    });

    it('Token bleibt, Zugang wird ein- und ausgeschaltet; neues Token ersetzt das alte, offene Läufe bleiben', async () => {
      const { token, session: info } = await service.createSession(user, scope);
      await service.executeBatch(await service.authenticateToken(token), { operations: [{ op: 'rename_notebook_node', id: 'sec-et-1', title: 'A' }] });
      await service.revokeSession(user, info.id);
      await expect(service.authenticateToken(token)).rejects.toThrow(/ausgeschaltet/);
      const on = await service.activateSession(user, info.id, 60);
      expect(on.session.remainingSeconds).toBeGreaterThan(59 * 60);
      await expect(service.authenticateToken(token)).resolves.toBeTruthy();
      const again = await service.createSession(user, scope);
      expect(again.session.id).toBe(info.id);
      expect(again.prompt).toContain('dauerhaft');
      await expect(service.authenticateToken(token)).rejects.toThrow(/nicht gefunden/);
      expect((await service.listSessions(user)).find((x) => x.id === info.id)!.openRuns).toHaveLength(1);
      // Abgelaufene Kurzzeit-Sitzungen lassen sich nicht wieder einschalten
      const short = await service.createSession(user, { notebookNodeIds: ['book-et'], planNodeIds: [] });
      await expect(service.activateSession(user, short.session.id, 30)).rejects.toThrow(/Nur der dauerhafte/);
      // „dauerhaft“ eingeschaltet
      const forever = await service.activateSession(user, info.id, 0);
      expect(forever.session.forever).toBe(true);
      expect((await service.activateSession(user, info.id, 240)).session.forever).toBe(false);
    });

    it('Copy & Paste: Anleitung ohne Token und ohne HTTP-Teil, Einfügen durch die Lehrkraft geht', async () => {
      const res: any = await service.createSession(user, { notebookNodeIds: ['book-et'], planNodeIds: [], paste: true } as any);
      expect(res.token).toBeUndefined();
      expect(res.prompt).not.toMatch(/lma_|Bearer|\/api\/ai-bridge\/batch/);
      expect(res.prompt).toContain('Du hast keinen direkten Zugriff');
      expect(res.prompt).not.toContain('"op":"update_document"');
      const out: any = await service.executeBatchByTeacher(user, res.session.id, { operations: [{ op: 'rename_notebook_node', id: 'sec-et-1', title: 'B' } as any] });
      expect(out.count).toBe(1);
      expect((await service.listSessions(user)).find((x) => x.id === res.session.id)!.openRuns).toHaveLength(1);
    });

    it('was Schüler sehen, wird ein Entwurf: die KI liest ihn, Schüler nicht; Annehmen macht ihn wirksam', async () => {
      topics.find((t) => t.id === 'top-ohm').selected = true;
      const { token, session: info } = await service.createSession(user, scope);
      const s = await service.authenticateToken(token);
      const res = await service.executeBatch(s, { operations: [{ op: 'update_document', moduleId: 'mod-doc-1', spec: newSpec }] });
      expect(res.results[0].summary).toBe('Dokument „AB 1: Alt“ aktualisiert');
      expect(modules[0].content.spec.content[0].text).toBe('Alter Inhalt');
      expect(drafts).toHaveLength(1);
      const doc = await service.getScopedDocument(s, 'mod-doc-1');
      expect(doc.pending).toBe(true);
      expect(doc.spec.content[0].text).toBe('Neuer Inhalt');
      const open = (await service.listSessions(user))[0].openRuns;
      expect(open[0].drafts).toEqual([{ moduleId: 'mod-doc-1', topicId: 'top-ohm', title: 'AB 1: Alt' }]);
      expect(open[0].summaries[0]).toMatch(/Entwurf/);
      await service.acceptRun(user, info.id, open[0].id);
      expect(modules[0].content.spec.content[0].text).toBe('Neuer Inhalt');
      expect(drafts).toHaveLength(0);
    });

    it('Ablehnen verwirft den Entwurf; ein eigener Entwurf der Lehrkraft wird nie überschrieben', async () => {
      links.push({ id: 'l1', ownerId: userId, classId: 'k1', selection: [{ topicId: 'top-ohm', all: true }] });
      const { token, session: info } = await service.createSession(user, scope);
      const s = await service.authenticateToken(token);
      await service.executeBatch(s, { operations: [{ op: 'update_document', moduleId: 'mod-doc-1', spec: newSpec }] });
      const [run] = (await service.listSessions(user))[0].openRuns;
      await service.rejectRun(user, info.id, run.id);
      expect(drafts).toHaveLength(0);
      expect(modules[0].content.spec.content[0].text).toBe('Alter Inhalt');
      drafts.push({ id: 'd1', userId, draftKey: 'mod-doc-1', topicId: 'top-ohm', moduleId: 'mod-doc-1', title: 'x', data: { title: 'x' } });
      await expect(service.executeBatch(s, { operations: [{ op: 'update_document', moduleId: 'mod-doc-1', spec: newSpec }] })).rejects.toThrow(/Entwurf der Lehrkraft/);
    });

    it('ein alter Entwurf ohne Unterschied zum gespeicherten Stand blockiert nicht, er wird ersetzt', async () => {
      topics.find((t) => t.id === 'top-ohm').selected = true;
      const s = await service.authenticateToken((await service.createSession(user, scope)).token);
      // wie aus dem Editor: als Text gespeichert, andere Schlüsselreihenfolge, Baustein-IDs
      const stale = JSON.stringify({ spec: { content: [{ text: 'Alter Inhalt', type: 'text', id: 'pos0' }] }, kind: 'arbeitsblatt' });
      drafts.push({ id: 'd1', userId, draftKey: 'mod-doc-1', topicId: 'top-ohm', moduleId: 'mod-doc-1', title: 'AB 1: Alt', data: { title: 'AB 1: Alt', type: 'document', content: stale } });
      await service.executeBatch(s, { operations: [{ op: 'update_document', moduleId: 'mod-doc-1', spec: newSpec }] });
      expect(drafts).toHaveLength(1);
      expect(drafts[0].data.aiRun).toBeTruthy();
      // mit echter Änderung (anderer Text oder Titel) bleibt es beim Schutz
      drafts.length = 0;
      drafts.push({ id: 'd2', userId, draftKey: 'mod-doc-1', topicId: 'top-ohm', moduleId: 'mod-doc-1', title: 'AB 1: Alt', data: { title: 'AB 1: Alt', type: 'document', content: stale.replace('Alter Inhalt', 'Mein Text') }, updatedAt: new Date('2026-10-26T18:35:00Z') });
      await expect(service.executeBatch(s, { operations: [{ op: 'update_document', moduleId: 'mod-doc-1', spec: newSpec }] })).rejects.toThrow(/Entwurf der Lehrkraft vom 26\.10\.2026, 19:35 \(1 Baustein anders, z\. B\. „Mein Text“\)/);
      drafts[0].data = { title: 'Neuer Titel', type: 'document', content: stale };
      await expect(service.executeBatch(s, { operations: [{ op: 'update_document', moduleId: 'mod-doc-1', spec: newSpec }] })).rejects.toThrow(/Entwurf der Lehrkraft/);
    });

    it('selbst geändert seit dem Lauf: Ablehnen fragt nach (force)', async () => {
      const { token, session: info } = await service.createSession(user, scope);
      await service.executeBatch(await service.authenticateToken(token), { operations: [{ op: 'update_document', moduleId: 'mod-doc-1', spec: newSpec }] });
      expect(modules[0].content.spec.content[0].text).toBe('Neuer Inhalt');
      const [run] = (await service.listSessions(user))[0].openRuns;
      modules[0].updatedAt = new Date(Date.now() + 1000);
      await expect(service.rejectRun(user, info.id, run.id)).rejects.toThrow(/Seitdem selbst geändert: „AB 1: Alt“/);
      await service.rejectRun(user, info.id, run.id, true);
      expect(modules[0].content.spec.content[0].text).toBe('Alter Inhalt');
    });
  });
});
