/** Tarefa 2.13: round-trip do `metadata` do Evento_Comercial (R14.1, R18.6). */
import { describe, expect, it } from 'vitest';
import { parseEventMetadata, serializeEventMetadata, type CommercialEventMetadata } from '@/lib/commercial/types';

const roundTrip = (metadata: CommercialEventMetadata) => parseEventMetadata(serializeEventMetadata(metadata));

describe('metadata do Evento_Comercial: serialização e leitura', () => {
  it('attachmentVersion volta idêntico', () => {
    expect(roundTrip({ attachmentVersion: 3 })).toEqual({ attachmentVersion: 3 });
  });

  it('valores monetários em texto voltam idênticos (sem virar número)', () => {
    const metadata = { valueBefore: '1000.00', valueAfter: '900.50', original: '1200.00' };
    const result = roundTrip(metadata);
    expect(result).toEqual(metadata);
    expect(typeof result?.valueAfter).toBe('string');
  });

  it('justificativa com acentos, aspas, barras, quebras de linha e emoji volta idêntica', () => {
    const justification = 'Ajuste após reunião: "desconto" de 10% \\ ação — coração ❤ 日本語\nsegunda linha\t(tab)';
    expect(roundTrip({ justification })).toEqual({ justification });
  });

  it('snapshot de reunião oculta (tipo, datas e documento) volta idêntico', () => {
    const meeting = { meetingId: 'm1', type: 'RD' as const, scheduledAt: '2026-12-01T13:00:00.000Z', heldAt: null, hadDocument: true };
    expect(roundTrip({ justification: 'Corrigir', meeting })).toEqual({ justification: 'Corrigir', meeting });
  });

  it('todos os campos juntos', () => {
    const metadata = { justification: 'Revisão', attachmentVersion: 20, valueBefore: '1.00', valueAfter: '2.00' };
    expect(roundTrip(metadata)).toEqual(metadata);
  });

  it('o resultado da serialização é só dado JSON (sem referência ao objeto original)', () => {
    const metadata = { justification: 'a', nested: { list: [1, 2, 3] } };
    const serialized = serializeEventMetadata(metadata)!;
    expect(serialized).toEqual(metadata);
    expect(serialized).not.toBe(metadata);
    (metadata.nested.list as number[]).push(4);
    expect((serialized.nested as { list: number[] }).list).toEqual([1, 2, 3]);
  });

  it('metadata vazio ou ausente vira null (nada a gravar) e lê de volta como null', () => {
    expect(serializeEventMetadata({})).toBeNull();
    expect(serializeEventMetadata(null)).toBeNull();
    expect(serializeEventMetadata(undefined)).toBeNull();
    expect(parseEventMetadata(serializeEventMetadata({}))).toBeNull();
  });

  it('texto JSON gravado como string (formato de coluna de texto) também é lido', () => {
    const metadata = { justification: 'Revisão com acentuação', attachmentVersion: 2 };
    expect(parseEventMetadata(JSON.stringify(metadata))).toEqual(metadata);
  });
});

describe('metadata corrompido devolve erro tratado (null), sem lançar', () => {
  it.each([
    ['JSON truncado', '{"justification": "x"'],
    ['texto que não é JSON', 'isto não é json'],
    ['vazio', ''],
    ['só espaços', '   '],
    ['array em texto', '[1,2,3]'],
    ['número em texto', '42'],
    ['null em texto', 'null'],
    ['string JSON em texto', '"texto"'],
    ['array', [1, 2, 3]],
    ['número', 42],
    ['booleano', true],
    ['null', null],
    ['undefined', undefined],
  ])('%s', (_name, value) => {
    expect(() => parseEventMetadata(value)).not.toThrow();
    expect(parseEventMetadata(value)).toBeNull();
  });
});
