// @vitest-environment jsdom
/** Tarefas 9.9 e 9.12: ações do histórico comercial por estado do Card, carregamento, erro e recarga depois de cada ação. */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('next/link', () => ({ default: ({ children, prefetch: _p, ...p }: any) => <a {...p}>{children}</a> }));
import { CommercialActions } from '@/components/commercial/CommercialActions';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const ev = (id: string, type: string, extra: object = {}) => ({ id, type, occurredAt: `2026-12-0${id.length}T12:00:00.000Z`, actorName: 'Ana', fromPhase: null, toPhase: null, valueBefore: null, valueAfter: null, justification: null, ...extra });
const RP = ev('a', 'RP_CONCLUDED', { valueAfter: '1000.00' });
const WON = ev('bb', 'CLOSED_WON', { valueAfter: '900.00' });
const data = (extra: object = {}) => ({ events: [RP, WON], valueHistory: { original: { value: '1000.00' }, current: '900.00', entries: [RP, WON] }, cancelled: false, legacyWon: false, wonActive: true, unitCode: 'NEGOCIOS', canClassify: false, ...extra });
const phases: any[] = [{ id: 'rd', name: 'Diagnóstico', order: 1, stageType: 'RD', isFinal: false }, { id: 'w', name: 'Ganho', order: 3, stageType: 'GANHO', isFinal: true }];
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const commercialCalls = (fetchMock: ReturnType<typeof vi.fn>) => fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/commercial'));
function setup(opts: { stageType?: string; canEdit?: boolean; responses: (() => Response | Promise<Response>)[]; onChanged?: () => void; extra?: (url: string, init?: RequestInit) => Response | null }) {
  const queue = [...opts.responses];
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const special = opts.extra?.(String(url), init);
    if (special) return special;
    const next = queue.length > 1 ? queue.shift()! : queue[0];
    return next();
  });
  vi.stubGlobal('fetch', fetchMock);
  const onChanged = opts.onChanged ?? vi.fn();
  const view = render(<CommercialActions cardId="c1" phases={phases} stageType={opts.stageType ?? 'GANHO'} canEdit={opts.canEdit ?? true} onChanged={onChanged} />);
  return { fetchMock, onChanged, view };
}
const button = (name: string | RegExp) => screen.queryByRole('button', { name });

describe('CommercialActions: ações por estado do Card (R12.12, R13.6)', () => {
  it('ganho vigente com permissão: Ajustar valor, Reabrir e Cancelar fechamento; valores e histórico à vista', async () => {
    const { fetchMock } = setup({ responses: [() => json(data())] });
    expect(await screen.findByRole('button', { name: 'Ajustar valor' })).toBeTruthy();
    expect(button('Reabrir')).toBeTruthy();
    expect(button('Cancelar fechamento')).toBeTruthy();
    expect(screen.getByTestId('value-original').textContent).toMatch(/1\.000,00/);
    expect(screen.getByTestId('value-final').textContent).toMatch(/900,00/);
    expect(screen.getByRole('list', { name: 'Eventos comerciais' }).textContent).toMatch(/Fechamento comercial/);
    expect(commercialCalls(fetchMock)).toHaveLength(1);
  });

  it('ganho vigente sem permissão: nenhuma ação é oferecida, só o histórico', async () => {
    setup({ canEdit: false, responses: [() => json(data())] });
    await screen.findByTestId('commercial-history');
    expect(button('Ajustar valor')).toBeNull();
    expect(button(/^Reabrir/)).toBeNull();
    expect(button('Cancelar fechamento')).toBeNull();
  });

  it('cancelado: marca "Card cancelado" e só "Reabrir cancelamento" (sem Ajustar valor nem novo Cancelar)', async () => {
    setup({ responses: [() => json(data({ cancelled: true, wonActive: false, events: [RP, WON, ev('ccc', 'CANCELLED', { justification: 'Cliente desistiu' })] }))] });
    expect(await screen.findByText('Card cancelado')).toBeTruthy();
    expect(button('Reabrir cancelamento')).toBeTruthy();
    expect(button('Ajustar valor')).toBeNull();
    expect(button('Cancelar fechamento')).toBeNull();
    expect(button('Reabrir')).toBeNull();
  });

  it('legado em Ganho (sem evento de fechamento): mostra a marca e o aviso, sem nenhuma ação', async () => {
    setup({ responses: [() => json(data({ events: [], valueHistory: { original: null, current: null, entries: [] }, legacyWon: true, wonActive: false }))] });
    expect(await screen.findByText('Card legado')).toBeTruthy();
    expect(screen.getByText(/Card antigo em Ganho, sem eventos comerciais registrados/)).toBeTruthy();
    expect(button('Ajustar valor')).toBeNull();
    expect(button(/^Reabrir/)).toBeNull();
    expect(button('Cancelar fechamento')).toBeNull();
  });

  it('reaberto (Etapa aberta, com eventos): mostra o histórico e nenhuma ação de fechamento', async () => {
    setup({ stageType: 'RD', responses: [() => json(data({ wonActive: false, events: [RP, WON, ev('dddd', 'REOPENED', { justification: 'Revisar' })] }))] });
    await screen.findByTestId('commercial-history');
    expect(button('Ajustar valor')).toBeNull();
    expect(button(/^Reabrir/)).toBeNull();
    expect(button('Cancelar fechamento')).toBeNull();
  });

  it('Etapa aberta sem nenhum evento: não ocupa espaço no detalhe', async () => {
    const { view, fetchMock } = setup({ stageType: 'RD', responses: [() => json(data({ events: [], valueHistory: { original: null, current: null, entries: [] } }))] });
    await waitFor(() => expect(commercialCalls(fetchMock)).toHaveLength(1));
    await waitFor(() => expect(view.container.querySelector('[role="status"]')).toBeNull());
    expect(view.container.textContent).toBe('');
  });
});

describe('CommercialActions: carregamento, erro e recarga', () => {
  it('antes da resposta: indica carregamento, não oferece ação e não mostra "Card legado" nem histórico', async () => {
    let release!: (response: Response) => void;
    const pending = new Promise<Response>((resolve) => { release = resolve; });
    const { fetchMock } = setup({ responses: [() => pending] });
    expect(screen.getByRole('status').textContent).toMatch(/Carregando histórico comercial/);
    expect(screen.queryByText('Card legado')).toBeNull();
    expect(screen.queryByTestId('commercial-history')).toBeNull();
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    release(json(data()));
    expect(await screen.findByRole('button', { name: 'Ajustar valor' })).toBeTruthy();
    expect(commercialCalls(fetchMock)).toHaveLength(1);
  });

  it('erro de carregamento: mensagem com role="alert", nenhuma ação e "Tentar novamente" busca de novo', async () => {
    const { fetchMock } = setup({ responses: [() => json({ error: 'x' }, 500), () => json(data())] });
    expect((await screen.findByRole('alert')).textContent).toMatch(/Não foi possível carregar o histórico comercial/);
    expect(button('Ajustar valor')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByRole('button', { name: 'Ajustar valor' })).toBeTruthy();
    expect(commercialCalls(fetchMock)).toHaveLength(2);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('falha de rede também vira o erro de carregamento, sem quebrar', async () => {
    const fetchMock = vi.fn(async () => { throw new TypeError('Failed to fetch'); });
    vi.stubGlobal('fetch', fetchMock);
    render(<CommercialActions cardId="c1" phases={phases} stageType="GANHO" canEdit onChanged={() => {}} />);
    expect((await screen.findByRole('alert')).textContent).toMatch(/Não foi possível carregar/);
  });

  it('ajustar o valor recarrega os dados (novo valor aparece) e avisa quem hospeda', async () => {
    const adjusted = ev('eeeee', 'VALUE_ADJUSTED', { valueBefore: '900.00', valueAfter: '950.00', justification: 'Renegociado' });
    const { fetchMock, onChanged } = setup({
      responses: [() => json(data()), () => json(data({ valueHistory: { original: { value: '1000.00' }, current: '950.00', entries: [RP, WON, adjusted] }, events: [RP, WON, adjusted] }))],
      extra: (url, init) => (url.endsWith('/value-adjustment') && init?.method === 'POST' ? json({ ok: true }) : null),
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Ajustar valor' }));
    fireEvent.change(screen.getByLabelText(/Novo valor em reais/), { target: { value: '950' } });
    fireEvent.change(screen.getByLabelText(/Justificativa obrigatória/), { target: { value: 'Renegociado' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar ajuste' }));
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByTestId('value-final').textContent).toMatch(/950,00/));
    expect(screen.getByRole('list', { name: 'Eventos comerciais' }).textContent).toMatch(/Valor ajustado/);
    expect(commercialCalls(fetchMock)).toHaveLength(2);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('cancelar o fechamento recarrega: o Card passa a "cancelado" e perde Ajustar valor e Cancelar', async () => {
    const cancelled = data({ cancelled: true, wonActive: false, events: [RP, WON, ev('ccc', 'CANCELLED', { justification: 'Desistiu' })] });
    const { fetchMock, onChanged } = setup({
      responses: [() => json(data()), () => json(cancelled)],
      extra: (url, init) => (url.endsWith('/cancel') && init?.method === 'POST' ? json({ ok: true }) : null),
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Cancelar fechamento' }));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Desistiu' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar cancelamento' }));
    expect(await screen.findByText('Card cancelado')).toBeTruthy();
    expect(button('Ajustar valor')).toBeNull();
    expect(button('Reabrir cancelamento')).toBeTruthy();
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(commercialCalls(fetchMock)).toHaveLength(2);
  });

  it('falha ao recarregar depois de uma ação mantém os dados antigos e avisa que podem estar desatualizados', async () => {
    const { fetchMock } = setup({
      responses: [() => json(data()), () => json({ error: 'x' }, 500)],
      extra: (url, init) => (url.endsWith('/value-adjustment') && init?.method === 'POST' ? json({ ok: true }) : null),
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Ajustar valor' }));
    fireEvent.change(screen.getByLabelText(/Novo valor em reais/), { target: { value: '950' } });
    fireEvent.change(screen.getByLabelText(/Justificativa obrigatória/), { target: { value: 'Ok' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar ajuste' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/podem estar desatualizados/);
    expect(screen.getByTestId('value-final').textContent).toMatch(/900,00/);
    expect(commercialCalls(fetchMock)).toHaveLength(2);
  });
});
