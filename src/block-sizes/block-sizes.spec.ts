import { DataSource } from 'typeorm';
import { BlockSize } from '../core/entities/block-size.entity';
import { BlockSizesService, cleanSizes, mergeSizes } from './block-sizes.service';

const e = (w: number, h: number, s = 'a', v = 900) => ({ w, v, h, s });

describe('Höhen nachladender Bausteine', () => {
  it('lässt nur gültige Messungen durch', () => {
    expect(cleanSizes({ 'py:b1': [e(640, 500), e(640, 99999), { w: 'x' }], 'böse <b>': [e(640, 500)], leer: [] })).toEqual({ 'py:b1': [e(640, 500)] });
    expect(cleanSizes(null)).toEqual({});
  });

  it('Schüler ergänzen nur, die Lehrkraft ersetzt, geänderter Inhalt gilt neu', () => {
    const old = { k: [e(640, 500)] };
    expect(mergeSizes(old, { k: [e(645, 700)] }, false)).toBeNull();
    expect(mergeSizes(old, { k: [e(645, 700)] }, true)).toEqual({ k: [e(645, 700)] });
    expect(mergeSizes(old, { k: [e(645, 700, 'b')] }, false)).toEqual({ k: [e(645, 700, 'b')] });
    expect(mergeSizes(old, { k: [e(320, 300)] }, false)).toEqual({ k: [e(320, 300), e(640, 500)] });
  });

  it('speichert in SQLite, auch zweimal', async () => {
    const ds = await new DataSource({ type: 'sqlite', database: ':memory:', entities: [BlockSize], synchronize: true }).initialize();
    const service = new BlockSizesService(ds.getRepository(BlockSize),
      { findOne: async ({ where }: any) => (where.id === 'm' ? { id: 'm', type: 'document', topicId: 't' } : null) } as any,
      { findOne: async () => ({ id: 't', ownerId: 'u' }) } as any);
    await service.put('m', { k: [e(640, 500)] });
    await service.put('m', { k: [e(640, 600)] });
    expect((await service.get('m')).sizes).toEqual({ k: [e(640, 500)] });
    await service.put('m', { k: [e(640, 600)] }, 'u');
    expect((await service.get('m')).sizes).toEqual({ k: [e(640, 600)] });
    expect(await service.put('weg', { k: [e(640, 500)] })).toEqual({ success: false });
    await ds.destroy();
  });
});
