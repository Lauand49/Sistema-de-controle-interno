// @vitest-environment jsdom
/**
 * Rodadas de negociação na interface das reuniões (D-71, tarefa 7.24). A lista vem de `GET /meetings`, que já traz
 * `closed`, `hasClosing` e `roundEnded` por reunião; a interface não faz consulta própria a `/commercial`.
 */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
import { CardMeetings } from '@/components/commercial/CardMeetings';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

type Row = { id: string; type: 'RD' | 'RP'; scheduledAt: string | null; heldAt: string | null; notes: string | null; document: { fileName: string } | null; roundEnded?: boolean };
const row = (id: string, extra: Partial<Row> = {}): Row => ({ id, type: 'RD', scheduledAt: '2026-10-05T17:30:00.000Z', heldAt: null, notes: `nota ${id}`, document: null, ...extra });
const OLD = row('old', { roundEnded: true });
const NEW = row('new', { roundEnded: false });

function setup(props: { stageType: string; canEdit?: boolean }, state: { meetings: Row[]; closed?: boolean; hasClosing?: boolean; respond?: (url: string, init?: RequestInit) => Response | undefined }) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const custom = state.respond?.(String(url), init);
    if (custom) return custom;
    if (!init?.method || init.method === 'GET') return new Response(JSON.stringify({ closed: !!state.closed, hasClosing: !!state.hasClosing, meetings: state.meetings }), { status: 200 });
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  });
  vi.stubGlobal('fetch', fetchMock);
  const view = render(<CardMeetings cardId="c1" canEdit={props.canEdit ?? true} stageType={props.stageType} />);
  const writes = () => fetchMock.mock.calls.filter(([, i]) => i && (i as RequestInit).method && (i as RequestInit).method !== 'GET') as unknown as [string, RequestInit][];
  return { fetchMock, writes, view };
}
const item = async (id: string) => {
  const notes = await screen.findByDisplayValue(`nota ${id}`);
  return notes.closest('li') as HTMLElement;
};

describe('Card reaberto: reunião de negociação encerrada', () => {
  it('fica só para leitura: anotações desabilitadas, sem salvar, excluir nem realizar; só "Ocultar reunião"', async () => {
    setup({ stageType: 'RD' }, { meetings: [OLD, NEW], hasClosing: true });
    const li = await item('old');
    expect((within(li).getByLabelText('Anotações') as HTMLTextAreaElement).disabled).toBe(true);
    expect(within(li).queryByRole('button', { name: 'Salvar anotações' })).toBeNull();
    expect(within(li).queryByRole('button', { name: 'Excluir reunião' })).toBeNull();
    expect(within(li).queryByRole('button', { name: /realizada agora/ })).toBeNull();
    expect(within(li).getByRole('button', { name: 'Ocultar reunião' })).toBeTruthy();
    expect(within(li).getByText(/negociação já encerrada/)).toBeTruthy();
  });

  it('ocultar envia a justificativa para a rota de ocultação', async () => {
    const { writes } = setup({ stageType: 'RD' }, { meetings: [OLD], hasClosing: true });
    fireEvent.click(await screen.findByRole('button', { name: 'Ocultar reunião' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/Justificativa obrigatória/), { target: { value: 'Negociação anterior' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ocultar reunião' }));
    await waitFor(() => expect(writes().length).toBe(1));
    expect(writes()[0][0]).toBe('/api/cards/c1/meetings/old/hide');
  });
});

describe('Card reaberto: reunião da negociação atual', () => {
  it('pode salvar anotações, registrar a realização e excluir; não oferece "Ocultar reunião"', async () => {
    const { writes } = setup({ stageType: 'RD' }, { meetings: [OLD, NEW], hasClosing: true });
    const li = await item('new');
    expect((within(li).getByLabelText('Anotações') as HTMLTextAreaElement).disabled).toBe(false);
    expect(within(li).queryByRole('button', { name: 'Ocultar reunião' })).toBeNull();
    fireEvent.click(within(li).getByRole('button', { name: 'Salvar anotações' }));
    await waitFor(() => expect(writes().length).toBe(1));
    expect(writes()[0]).toMatchObject([ '/api/cards/c1/meetings/new', { method: 'PATCH' } ]);
    expect(within(li).getByRole('button', { name: /realizada agora/ })).toBeTruthy();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    fireEvent.click(within(li).getByRole('button', { name: 'Excluir reunião' }));
    await waitFor(() => expect(writes().length).toBe(2));
    expect(writes()[1]).toMatchObject(['/api/cards/c1/meetings/new', { method: 'DELETE' }]);
  });

  it('o formulário de nova reunião volta a aparecer (Card aberto), conforme a janela da Etapa', async () => {
    setup({ stageType: 'RD' }, { meetings: [OLD], hasClosing: true });
    await screen.findByLabelText('Tipo de reunião');
    expect(Array.from((screen.getByLabelText('Ação') as HTMLSelectElement).options).map((o) => o.value)).toEqual(['scheduled', 'held']);
  });

  it('Card reaberto sem novas reuniões: lista só as encerradas e deixa criar a primeira', async () => {
    const { writes } = setup({ stageType: 'REUNIAO_MARCADA' }, { meetings: [OLD], hasClosing: true });
    await screen.findByLabelText('Tipo de reunião');
    fireEvent.change(screen.getByLabelText('Data da reunião'), { target: { value: '2026-10-05' } });
    fireEvent.change(screen.getByLabelText('Horário da reunião'), { target: { value: '14:30' } });
    fireEvent.click(screen.getByRole('button', { name: 'Agendar' }));
    await waitFor(() => expect(writes().length).toBe(1));
    expect(JSON.parse(String(writes()[0][1].body))).toEqual({ type: 'RD', scheduled: { date: '2026-10-05', time: '14:30' } });
  });

  it('D-73: o documento da reunião da negociação atual pode ser enviado e removido depois de reabrir (ver document-rounds)', async () => {
    setup({ stageType: 'RD' }, { meetings: [row('new', { heldAt: '2026-10-05T17:30:00.000Z', document: { fileName: 'diag.pdf' } })], hasClosing: true });
    const li = await item('new');
    expect(within(li).getByLabelText(/Substituir documento do diagnóstico/)).toBeTruthy();
    expect(within(li).getByRole('button', { name: 'Remover documento' })).toBeTruthy();
    expect(within(li).queryByText(/MEETING_DOCUMENT_LOCKED/)).toBeNull();
  });

  it('recusa do servidor MEETING_CLOSED_ROUND (tela desatualizada) aparece em role="alert"', async () => {
    setup({ stageType: 'RD' }, { meetings: [NEW], hasClosing: true, respond: (_u, init) => init?.method === 'PATCH' ? new Response(JSON.stringify({ error: 'Esta reunião é de uma negociação já encerrada e não pode ser alterada.', code: 'MEETING_CLOSED_ROUND' }), { status: 409 }) : undefined });
    const li = await item('new');
    fireEvent.click(within(li).getByRole('button', { name: 'Salvar anotações' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/negociação já encerrada/);
  });
});

describe('Card fechado: tudo bloqueado', () => {
  it('mesmo uma reunião sem `roundEnded` não pode ser alterada, excluída nem receber novo registro; só ocultar', async () => {
    setup({ stageType: 'GANHO' }, { meetings: [NEW], closed: true, hasClosing: true });
    const li = await item('new');
    expect((within(li).getByLabelText('Anotações') as HTMLTextAreaElement).disabled).toBe(true);
    expect(within(li).queryByRole('button', { name: 'Salvar anotações' })).toBeNull();
    expect(within(li).queryByRole('button', { name: 'Excluir reunião' })).toBeNull();
    expect(within(li).getByRole('button', { name: 'Ocultar reunião' })).toBeTruthy();
    expect(screen.queryByLabelText('Tipo de reunião')).toBeNull();
  });

  it('sem permissão de edição nada é oferecido, nem com o Card reaberto', async () => {
    setup({ stageType: 'RD', canEdit: false }, { meetings: [OLD, NEW], hasClosing: true });
    const li = await item('old');
    expect(within(li).queryByRole('button')).toBeNull();
    expect(screen.queryByLabelText('Tipo de reunião')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Salvar anotações' })).toBeNull();
  });
});

describe('carregamento', () => {
  it('não consulta /commercial; recarrega as reuniões quando a Etapa muda (Card reaberto)', async () => {
    const { fetchMock, view } = setup({ stageType: 'GANHO' }, { meetings: [NEW], closed: true, hasClosing: true });
    await item('new');
    expect(screen.queryByLabelText('Tipo de reunião')).toBeNull();
    const gets = () => fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/meetings')).length;
    expect(gets()).toBe(1);
    view.rerender(<CardMeetings cardId="c1" canEdit stageType="RD" />);
    await waitFor(() => expect(gets()).toBe(2));
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/commercial'))).toBe(false);
  });
});
