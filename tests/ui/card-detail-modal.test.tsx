// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('next/link', () => ({ default: (p: any) => <a {...p} /> }));
// O editor do plano depende do ProfileProvider; não é objeto deste teste.
vi.mock('@/components/commercial/ProjectPlanEditor', () => ({ ProjectPlanEditor: (p: any) => <div data-testid="plan-editor" data-readonly={String(!!p.readOnly)} /> }));

import { CardDetailModal } from '@/components/modals/CardDetailModal';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const field = (id: string, label: string, type: string, extra: object = {}) => ({ id, label, name: id, type, required: false, order: 0, phaseId: 'p1', ...extra });
const phase = {
  id: 'p1',
  name: 'Proposta',
  order: 0,
  isFinal: false,
  fields: [field('f-valor', 'Valor', 'CURRENCY'), field('f-data', 'Data da reunião', 'DATE'), field('f-obs', 'Observações', 'TEXT', { required: true })],
  cards: [],
};
const card: any = {
  id: 'c1',
  title: 'Projeto X',
  description: 'desc',
  phaseId: 'p1',
  phase,
  assigneeId: null,
  values: [{ fieldId: 'f-valor', value: '4' }],
  activities: [],
};

function setup(readOnly = false) {
  // O anexo da proposta busca os metadados ao abrir; as demais chamadas respondem {}.
  const fetchMock = vi.fn(async (url: string, _init?: RequestInit) =>
    new Response(String(url).includes('attachment') ? JSON.stringify({ attachment: null }) : '{}', { status: 200 }),
  );
  vi.stubGlobal('fetch', fetchMock);
  const onClose = vi.fn();
  render(<CardDetailModal card={card} phases={[phase as any]} users={[]} onClose={onClose} onCardUpdated={() => { }} readOnly={readOnly} />);
  return { fetchMock, onClose };
}

describe('CardDetailModal (apresentação)', () => {
  it('abre como diálogo, todos os campos têm rótulo e o valor aparece em pt-BR', () => {
    setup();
    expect(screen.getByRole('dialog', { name: 'Detalhes do card' })).toBeTruthy();
    expect((screen.getByLabelText('Valor') as HTMLInputElement).value).toBe('4,00');
    expect((screen.getByLabelText('Data da reunião') as HTMLInputElement).type).toBe('date');
    expect(screen.getByLabelText(/Observações/)).toBeTruthy();
    expect(screen.getByLabelText('Descrição geral do projeto / card')).toBeTruthy();
    expect(screen.getByRole('heading', { name: /Campos da fase: Proposta/ })).toBeTruthy();
    expect(screen.getByRole('heading', { name: /Histórico/ })).toBeTruthy();
    expect(screen.getByRole('heading', { name: /Anexo da proposta/, hidden: true })).toBeTruthy();
  });

  it('salvar grava exatamente os mesmos dados de antes (valor como texto com ponto decimal)', async () => {
    const { fetchMock } = setup();
    const valor = screen.getByLabelText('Valor');
    fireEvent.focus(valor);
    fireEvent.change(valor, { target: { value: '1.234,5' } });
    fireEvent.blur(valor);
    fireEvent.change(screen.getByLabelText('Data da reunião'), { target: { value: '2026-10-05' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar Alterações' }));
    await waitFor(() => expect(fetchMock.mock.calls.some(([, i]) => (i as RequestInit | undefined)?.method === 'PATCH')).toBe(true));
    const [url, init] = fetchMock.mock.calls.find(([, i]) => (i as RequestInit | undefined)?.method === 'PATCH') as unknown as [string, RequestInit];
    expect(url).toBe('/api/cards/c1');
    expect(init.method).toBe('PATCH');
    expect(JSON.parse(init.body as string)).toEqual({
      title: 'Projeto X',
      description: 'desc',
      assigneeId: null,
      fieldValues: { 'f-valor': '1234.5', 'f-data': '2026-10-05' },
    });
  });

  it('excluir Card com fechamento (409 CARD_HAS_CLOSING) mostra a orientação de Cancelar/Reabrir e não fecha', async () => {
    vi.stubGlobal('confirm', () => true);
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'DELETE') return new Response(JSON.stringify({ error: 'x', code: 'CARD_HAS_CLOSING' }), { status: 409 });
      const body = String(url).includes('attachment') ? { attachment: null }
        : String(url).endsWith('/commercial') ? { events: [], valueHistory: { original: null, current: null, entries: [] }, cancelled: false, legacyWon: false }
          : {};
      return new Response(JSON.stringify(body), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const onClose = vi.fn();
    const won = { ...phase, id: 'g', stageType: 'GANHO' };
    render(<CardDetailModal card={{ ...card, phaseId: 'g', phase: won }} phases={[won as any]} users={[]} onClose={onClose} onCardUpdated={() => { }} />);
    fireEvent.click(screen.getByRole('button', { name: /Excluir Card/ }));
    const alert = await screen.findByText(/Cancelar fechamento/);
    expect(alert.textContent).toMatch(/Reabrir/);
    expect(alert.textContent).toMatch(/justificativa/);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('Esc fecha; em somente leitura não há botão Salvar', () => {
    const { onClose } = setup(true);
    expect(screen.queryByRole('button', { name: 'Salvar Alterações' })).toBeNull();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });
});
describe('CardDetailModal: reuniões e plano do projeto (9.9)', () => {
  const commercialStub = () => vi.fn(async (url: string) => {
    const u = String(url);
    const body = u.includes('attachment') ? { attachment: null }
      : u.endsWith('/meetings') ? { closed: false, meetings: [{ id: 'm1', type: 'RD', scheduledAt: '2026-10-05T17:30:00.000Z', heldAt: null, notes: null, document: null }] }
        : u.endsWith('/commercial') ? { events: [], valueHistory: { original: null, current: null, entries: [] }, cancelled: false, legacyWon: false }
          : {};
    return new Response(JSON.stringify(body), { status: 200 });
  });
  const open = (stageType: string) => {
    vi.stubGlobal('fetch', commercialStub());
    const typed = { ...phase, id: 'x', stageType };
    render(<CardDetailModal card={{ ...card, phaseId: 'x', phase: typed }} phases={[typed as any]} users={[]} onClose={() => { }} onCardUpdated={() => { }} />);
  };
  it('na RP mostra o editor do plano editável e as reuniões do Card', async () => {
    open('RP');
    expect(await screen.findByText(/Reunião de diagnóstico \(RD\)/)).toBeTruthy();
    expect(screen.getByTestId('plan-editor').getAttribute('data-readonly')).toBe('false');
  });
  it('depois do Fechamento (GANHO) o plano é só leitura', async () => {
    open('GANHO');
    expect((await screen.findByTestId('plan-editor')).getAttribute('data-readonly')).toBe('true');
  });
  it('PDF da proposta: ganho vigente permite anexar nova versão, sem IA; cancelado ou outra Etapa não', async () => {
    const attach = /Anexar nova versão/;
    const ai = /Preencher com IA/;
    const v1 = { version: 1, fileName: 'Proposta.pdf', sizeBytes: 1000, uploadedAt: '2026-10-01T12:00:00.000Z' };
    const stub = (commercial: object = { wonActive: true }) => vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const u = String(url);
      const body = u.includes('attachment') ? { attachment: v1, versions: [v1] }
        : u.endsWith('/meetings') ? { closed: false, meetings: [] }
          : u.endsWith('/commercial') ? { events: [], valueHistory: { original: null, current: null, entries: [] }, cancelled: false, legacyWon: false, ...commercial }
            : {};
      return new Response(JSON.stringify(body), { status: 200 });
    }));
    const modal = (stageType: string, extra: object = {}) => {
      const typed = { ...phase, id: 'g', stageType };
      return <CardDetailModal card={{ ...card, phaseId: 'g', phase: typed, ...extra }} phases={[typed as any]} users={[]} onClose={() => { }} onCardUpdated={() => { }} />;
    };
    stub();
    const first = render(modal('GANHO'));
    expect(await screen.findByRole('button', { name: attach })).toBeTruthy();
    expect(screen.queryByRole('button', { name: ai })).toBeNull();
    first.unmount();
    stub({ wonActive: false, legacyWon: true });
    const legacy = render(modal('GANHO'));
    await screen.findByText(/Versão 1/);
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole('button', { name: attach })).toBeNull();
    legacy.unmount();
    stub({ wonActive: false, cancelled: true });
    const second = render(modal('GANHO', { cancelledAt: '2026-10-05T12:00:00.000Z' }));
    await screen.findByText(/Versão 1/);
    expect(screen.queryByRole('button', { name: attach })).toBeNull();
    second.unmount();
    stub({ wonActive: false });
    render(modal('RD'));
    await screen.findByText(/Versão 1/);
    expect(screen.queryByRole('button', { name: attach })).toBeNull();
  });
  it('em Etapa sem plano (RD) não mostra o editor', async () => {
    open('RD');
    await screen.findByText(/Reunião de diagnóstico \(RD\)/);
    expect(screen.queryByTestId('plan-editor')).toBeNull();
  });
});


describe('CardDetailModal: valores, histórico, ações por permissão e orientação de exclusão (9.15)', () => {
  const evt = (id: string, type: string, extra: object = {}) => ({ id, type, occurredAt: `2026-12-0${id.length}T12:00:00.000Z`, actorName: 'Ana', fromPhase: null, toPhase: null, valueBefore: null, valueAfter: null, justification: null, ...extra });
  const RPC = evt('a', 'RP_CONCLUDED', { valueAfter: '1000.00' });
  const WON = evt('bb', 'CLOSED_WON', { valueAfter: '900.00' });
  const commercial = (extra: object = {}) => ({
    events: [RPC, WON], valueHistory: { original: { value: '1000.00' }, current: '900.00', entries: [RPC, WON] },
    cancelled: false, legacyWon: false, wonActive: true, unitCode: 'NEGOCIOS', canClassify: false, ...extra,
  });
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  const stubFetch = (data: () => Response | Promise<Response>, deleteResponse?: () => Response) => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      const u = String(url);
      if (init?.method === 'DELETE') return deleteResponse ? deleteResponse() : json({}, 200);
      if (u.endsWith('/commercial')) return data();
      if (u.includes('attachment')) return json({ attachment: null });
      if (u.endsWith('/meetings')) return json({ closed: true, meetings: [] });
      return json({});
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  };
  const commercialCalls = (m: ReturnType<typeof vi.fn>) => m.mock.calls.filter(([u]) => String(u).endsWith('/commercial'));
  const open = (stageType: string, extra: object = {}, readOnly = false) => {
    const typed = { ...phase, id: 'g', stageType };
    return render(<CardDetailModal card={{ ...card, phaseId: 'g', phase: typed, ...extra }} phases={[typed as any]} users={[]} onClose={() => { }} onCardUpdated={() => { }} readOnly={readOnly} />);
  };
  const action = (name: string | RegExp) => screen.queryByRole('button', { name });

  it('Card fechado mostra o valor original, o valor final, a diferença e o histórico comercial em ordem', async () => {
    const fetchMock = stubFetch(() => json(commercial()));
    open('GANHO');
    expect((await screen.findByTestId('value-original')).textContent).toMatch(/1\.000,00/);
    expect(screen.getByTestId('value-final').textContent).toMatch(/900,00/);
    expect(screen.getByTestId('value-difference').textContent).toMatch(/100,00/);
    const items = screen.getByRole('list', { name: 'Eventos comerciais' }).querySelectorAll('li');
    expect(Array.from(items).map((li) => li.querySelector('strong')?.textContent)).toEqual(['Proposta concluída', 'Fechamento comercial']);
    expect(commercialCalls(fetchMock)).toHaveLength(1);
  });

  it('ganho vigente com permissão: Ajustar valor, Reabrir e Cancelar fechamento; sem permissão (somente leitura) nenhuma', async () => {
    stubFetch(() => json(commercial()));
    const view = open('GANHO');
    expect(await screen.findByRole('button', { name: 'Ajustar valor' })).toBeTruthy();
    expect(action('Reabrir')).toBeTruthy();
    expect(action('Cancelar fechamento')).toBeTruthy();
    view.unmount();
    stubFetch(() => json(commercial()));
    open('GANHO', {}, true);
    await screen.findByTestId('commercial-history');
    expect(action('Ajustar valor')).toBeNull();
    expect(action(/^Reabrir/)).toBeNull();
    expect(action('Cancelar fechamento')).toBeNull();
    expect(action(/Excluir Card/)).toBeNull();
  });

  it('cancelado: marca "Cancelado" no cabeçalho e "Card cancelado" no histórico; só "Reabrir cancelamento"', async () => {
    stubFetch(() => json(commercial({ cancelled: true, wonActive: false, events: [RPC, WON, evt('ccc', 'CANCELLED', { justification: 'Desistiu' })] })));
    open('GANHO', { cancelledAt: '2026-12-05T12:00:00.000Z' });
    expect(await screen.findByText('Card cancelado')).toBeTruthy();
    expect(screen.getByText('Cancelado')).toBeTruthy();
    expect(action('Reabrir cancelamento')).toBeTruthy();
    expect(action('Ajustar valor')).toBeNull();
    expect(action('Cancelar fechamento')).toBeNull();
  });

  it('a marca "cancelado" vem do servidor mesmo antes de o Card atualizado chegar', async () => {
    stubFetch(() => json(commercial({ cancelled: true, wonActive: false })));
    open('GANHO');
    await screen.findByText('Card cancelado');
    expect(screen.getByText('Cancelado')).toBeTruthy();
  });

  it('legado em Ganho: marca "Card legado", sem ações e sem nova versão do PDF', async () => {
    stubFetch(() => json(commercial({ events: [], valueHistory: { original: null, current: null, entries: [] }, legacyWon: true, wonActive: false })));
    open('GANHO');
    expect(await screen.findByText('Card legado')).toBeTruthy();
    expect(action('Ajustar valor')).toBeNull();
    expect(action(/^Reabrir/)).toBeNull();
    expect(action('Cancelar fechamento')).toBeNull();
    expect(action(/Anexar nova versão/)).toBeNull();
    expect(screen.queryByText('Cancelado')).toBeNull();
  });

  it('reaberto em Etapa aberta: histórico visível e nenhuma ação de fechamento', async () => {
    stubFetch(() => json(commercial({ wonActive: false, events: [RPC, WON, evt('dddd', 'REOPENED', { justification: 'Revisar' })] })));
    open('RD');
    await screen.findByTestId('commercial-history');
    expect(action('Ajustar valor')).toBeNull();
    expect(action(/^Reabrir/)).toBeNull();
    expect(action('Cancelar fechamento')).toBeNull();
  });

  it('antes da resposta: sem ações, sem "Card legado" e sem nova versão do PDF; depois da resposta as ações aparecem', async () => {
    let release!: (r: Response) => void;
    const pending = new Promise<Response>((resolve) => { release = resolve; });
    stubFetch(() => pending);
    open('GANHO');
    expect(screen.getByText(/Carregando histórico comercial/)).toBeTruthy();
    expect(action('Ajustar valor')).toBeNull();
    expect(action(/^Reabrir/)).toBeNull();
    expect(action('Cancelar fechamento')).toBeNull();
    expect(screen.queryByText('Card legado')).toBeNull();
    expect(action(/Anexar nova versão/)).toBeNull();
    release(json(commercial()));
    expect(await screen.findByRole('button', { name: 'Ajustar valor' })).toBeTruthy();
  });

  it('erro de carregamento: alerta com "Tentar novamente", sem ações e sem quebrar o resto do detalhe', async () => {
    const fetchMock = stubFetch(() => json({ error: 'x' }, 500));
    open('GANHO');
    expect((await screen.findByText(/Não foi possível carregar o histórico comercial/)).getAttribute('role')).toBe('alert');
    expect(screen.getByRole('button', { name: 'Tentar novamente' })).toBeTruthy();
    expect(action('Ajustar valor')).toBeNull();
    expect(action(/^Reabrir/)).toBeNull();
    expect(screen.getByLabelText('Título do card')).toBeTruthy();
    expect(commercialCalls(fetchMock)).toHaveLength(1);
  });

  it('depois de reabrir pelo detalhe os dados são recarregados e as ações mudam', async () => {
    const reopened = commercial({ wonActive: false, events: [RPC, WON, evt('dddd', 'REOPENED', { justification: 'Revisar' })] });
    let stage = 0;
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      const u = String(url);
      if (u.endsWith('/reopen') && init?.method === 'POST') { stage = 1; return json({ ok: true }); }
      if (u.endsWith('/commercial')) return json(stage === 0 ? commercial() : reopened);
      if (u.includes('attachment')) return json({ attachment: null });
      if (u.endsWith('/meetings')) return json({ closed: true, meetings: [] });
      return json({});
    });
    vi.stubGlobal('fetch', fetchMock);
    const rd = { ...phase0(), id: 'rd', stageType: 'RD' };
    const typed = { ...phase0(), id: 'g', stageType: 'GANHO' };
    render(<CardDetailModal card={{ ...card, phaseId: 'g', phase: typed }} phases={[rd as any, typed as any]} users={[]} onClose={() => { }} onCardUpdated={() => { }} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Reabrir' }));
    fireEvent.change(screen.getByLabelText('Etapa para reabrir'), { target: { value: 'rd' } });
    fireEvent.change(screen.getByLabelText('Justificativa obrigatória'), { target: { value: 'Revisar' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reabrir Card' }));
    await waitFor(() => expect(commercialCalls(fetchMock).length).toBeGreaterThanOrEqual(2));
    // O Card da prop ainda está em GANHO (o pai recarregaria); o histórico novo já mostra a reabertura.
    expect(await screen.findByText('Reabertura')).toBeTruthy();
  });

  describe('excluir Card com fechamento (R12.12)', () => {
    const tryDelete = async () => {
      vi.stubGlobal('confirm', () => true);
      fireEvent.click(await screen.findByRole('button', { name: /Excluir Card/ }));
    };
    it('ganho vigente: orienta "Cancelar fechamento" ou "Reabrir", com justificativa, e não fecha o detalhe', async () => {
      stubFetch(() => json(commercial()), () => json({ error: 'x', code: 'CARD_HAS_CLOSING' }, 409));
      open('GANHO');
      await tryDelete();
      const note = await screen.findByText(/Use "Cancelar fechamento" ou "Reabrir"/);
      expect(note.textContent).toMatch(/justificativa/);
      expect(note.closest('[role="alert"]')).toBeTruthy();
    });
    it('já cancelado: orienta só "Reabrir cancelamento"', async () => {
      stubFetch(() => json(commercial({ cancelled: true, wonActive: false })), () => json({ error: 'x', code: 'CARD_HAS_CLOSING' }, 409));
      open('GANHO', { cancelledAt: '2026-12-05T12:00:00.000Z' });
      await tryDelete();
      const note = await screen.findByText(/O fechamento já foi cancelado/);
      expect(note.textContent).toMatch(/Reabrir cancelamento/);
      expect(note.textContent).not.toMatch(/Use "Cancelar fechamento"/);
    });
    it('reaberto (Etapa aberta): explica que o histórico é preservado e orienta mover ou registrar a perda', async () => {
      stubFetch(() => json(commercial({ wonActive: false })), () => json({ error: 'x', code: 'CARD_HAS_CLOSING' }, 409));
      open('RD');
      await tryDelete();
      expect((await screen.findByText(/Como o Card já foi reaberto/)).textContent).toMatch(/registre a perda/);
    });
    it('outra falha de exclusão não mostra a orientação de fechamento', async () => {
      stubFetch(() => json(commercial({ events: [], valueHistory: { original: null, current: null, entries: [] } })), () => json({ error: 'Falha qualquer' }, 500));
      open('OUTRA');
      await tryDelete();
      await waitFor(() => expect(screen.queryByText(/não pode ser excluído/)).toBeNull());
    });
  });

  it('usa o tipo da Etapa: RP mostra o PDF mesmo com outro nome; Etapa classificada como OUTRA chamada "Proposta" não mostra', async () => {
    stubFetch(() => json(commercial({ events: [], valueHistory: { original: null, current: null, entries: [] }, wonActive: false })));
    const rp = { ...phase, id: 'r', name: 'Etapa 3', stageType: 'RP' };
    const view = render(<CardDetailModal card={{ ...card, phaseId: 'r', phase: rp }} phases={[rp as any]} users={[]} onClose={() => { }} onCardUpdated={() => { }} />);
    expect(screen.getByRole('heading', { name: /Anexo da proposta/ }).closest('section')!.hasAttribute('hidden')).toBe(false);
    view.unmount();
    stubFetch(() => json(commercial({ events: [], valueHistory: { original: null, current: null, entries: [] }, wonActive: false })));
    const outra = { ...phase, id: 'o', name: 'Proposta', stageType: 'OUTRA' };
    render(<CardDetailModal card={{ ...card, phaseId: 'o', phase: outra }} phases={[outra as any]} users={[]} onClose={() => { }} onCardUpdated={() => { }} />);
    expect(screen.getByRole('heading', { name: /Anexo da proposta/, hidden: true }).closest('section')!.hasAttribute('hidden')).toBe(true);
  });
});
const phase0 = () => ({ ...phase });
