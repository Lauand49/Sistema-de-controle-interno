// @vitest-environment jsdom
/**
 * Botões de documento do diagnóstico por situação (D-73): só reunião RD realizada da rodada atual de Card aberto
 * oferece enviar, substituir e remover; rodada encerrada e Card fechado mostram só "Baixar documento".
 */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
import { CardMeetings } from '@/components/commercial/CardMeetings';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const HELD = '2026-10-05T17:30:00.000Z';
const row = (id: string, extra: Record<string, unknown> = {}) => ({ id, type: 'RD', scheduledAt: HELD, heldAt: HELD, notes: `nota ${id}`, document: { fileName: 'diag.pdf' }, roundEnded: false, ...extra });

async function show(meetings: unknown[], state: { closed?: boolean; hasClosing?: boolean; stageType?: string; canEdit?: boolean } = {}) {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ closed: !!state.closed, hasClosing: !!state.hasClosing, meetings }), { status: 200 })));
  render(<CardMeetings cardId="c1" canEdit={state.canEdit ?? true} stageType={state.stageType ?? 'RD'} />);
  return (id: string) => screen.findByDisplayValue(`nota ${id}`).then((el) => el.closest('li') as HTMLElement);
}

describe('documento do diagnóstico por situação', () => {
  it('rodada atual de Card reaberto: substituir e remover disponíveis', async () => {
    const li = await (await show([row('a')], { hasClosing: true }))('a');
    expect(within(li).getByLabelText(/Substituir documento do diagnóstico/)).toBeTruthy();
    expect(within(li).getByRole('button', { name: 'Remover documento' })).toBeTruthy();
    expect(within(li).getByRole('link', { name: 'Baixar documento' })).toBeTruthy();
  });
  it('rodada atual sem documento: oferece enviar; reunião sem realização não oferece', async () => {
    const find = await show([row('a', { document: null }), row('b', { document: null, heldAt: null })]);
    expect(within(await find('a')).getByLabelText(/Enviar documento do diagnóstico/)).toBeTruthy();
    expect(within(await find('b')).queryByLabelText(/documento do diagnóstico/)).toBeNull();
  });
  it('rodada encerrada: só baixar, com a orientação de ocultar', async () => {
    const li = await (await show([row('a', { roundEnded: true })], { hasClosing: true }))('a');
    expect(within(li).queryByLabelText(/documento do diagnóstico/)).toBeNull();
    expect(within(li).queryByRole('button', { name: 'Remover documento' })).toBeNull();
    expect(within(li).getByRole('link', { name: 'Baixar documento' })).toBeTruthy();
    expect(within(li).getByText(/documento desta reunião fica preservado/)).toBeTruthy();
    expect(within(li).getByRole('button', { name: 'Ocultar reunião' })).toBeTruthy();
  });
  it('Card fechado: só baixar, mesmo para reunião sem roundEnded', async () => {
    const li = await (await show([row('a')], { closed: true, hasClosing: true, stageType: 'GANHO' }))('a');
    expect(within(li).queryByLabelText(/documento do diagnóstico/)).toBeNull();
    expect(within(li).queryByRole('button', { name: 'Remover documento' })).toBeNull();
    expect(within(li).getByRole('link', { name: 'Baixar documento' })).toBeTruthy();
    expect(within(li).getByText(/MEETING_DOCUMENT_LOCKED/)).toBeTruthy();
  });
  it('sem permissão de edição: só baixar', async () => {
    const li = await (await show([row('a')], { canEdit: false }))('a');
    expect(within(li).queryByLabelText(/documento do diagnóstico/)).toBeNull();
    expect(within(li).queryByRole('button', { name: 'Remover documento' })).toBeNull();
    expect(within(li).getByRole('link', { name: 'Baixar documento' })).toBeTruthy();
  });
});
