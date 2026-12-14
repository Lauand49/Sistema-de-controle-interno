// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('next/link', () => ({ default: ({ children, prefetch: _p, ...p }: any) => <a {...p}>{children}</a> }));

vi.mock('@/contexts/ProfileContext', () => ({ useProfile: () => ({ currentProfile: { id: 'u1', status: 'ATIVO', globalRole: null, departmentCode: null, departmentRole: null, sectors: [], org: { projectAuthority: true } } }) }));
import { PhaseTransitionModal } from '@/components/modals/PhaseTransitionModal';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const F = (id: string, label: string, required: boolean, type = 'TEXT') => ({ id, name: id, label, type, required, options: null, order: 0, phaseId: 'x' });
const sourcePhase: any = { id: 's', name: 'Proposta', order: 2, fields: [], cards: [] };
const targetPhase: any = { id: 't', name: 'Fechado/Ganho', order: 3, isFinal: true, fields: [], cards: [] };
const card: any = { id: 'c1', title: 'Projeto X', phaseId: 's', values: [], activities: [] };

const REQ = {
  message: 'x', ready: false, isConclusion: true,
  requiredFields: [F('final', 'Valor final fechado (R$)', true, 'CURRENCY'), F('who', 'Responsável pela decisão', true)],
  optionalFields: [F('obs', 'Observações de encerramento', false, 'TEXTAREA')],
  attachment: { required: false, present: false },
  diagnosticProgress: null,
};

function stub(moveResponse: () => Response) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (String(url).includes('/move')) {
      const body = JSON.parse(String(init?.body));
      return body.dryRun ? new Response(JSON.stringify({ dryRun: true, ...REQ }), { status: 200 }) : moveResponse();
    }
    return new Response(JSON.stringify({ attachment: null }), { status: 200 });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}
const open = () => {
  const onClose = vi.fn();
  const onSuccess = vi.fn();
  render(<PhaseTransitionModal card={card} sourcePhase={sourcePhase} targetPhase={targetPhase} onClose={onClose} onSuccess={onSuccess} />);
  return { onClose, onSuccess };
};

describe('PhaseTransitionModal: destino sem classificação (L-6)', () => {
  const blockedStub = (canClassify: boolean) => vi.stubGlobal('fetch', vi.fn(async () =>
    new Response(JSON.stringify({ error: 'A etapa "Livre" ainda não foi classificada.', code: 'UNCLASSIFIED_TARGET_STAGE', canClassify }), { status: 422 })));
  const render422 = () => render(<PhaseTransitionModal card={card} sourcePhase={{ ...sourcePhase, stageType: 'RD' }} targetPhase={{ ...targetPhase, name: 'Livre', isFinal: false }} onClose={() => { }} onSuccess={() => { }} />);

  it('quem pode classificar recebe o caminho para o funil e o botão de confirmar fica desabilitado', async () => {
    blockedStub(true);
    render422();
    expect(await screen.findByText('Etapa de destino sem classificação')).toBeTruthy();
    expect(screen.getByRole('link', { name: /configuração do funil/ }).getAttribute('href')).toBe('/pipe');
    expect((screen.getByRole('button', { name: /Salvar e mover/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('quem não pode classificar é orientado a pedir a quem gerencia o funil', async () => {
    blockedStub(false);
    render422();
    await screen.findByText('Etapa de destino sem classificação');
    expect(screen.queryByRole('link', { name: /configuração do funil/ })).toBeNull();
    expect(screen.getByText(/Peça a quem gerencia o funil/)).toBeTruthy();
  });
});

describe('PhaseTransitionModal', () => {
  it('identifica origem e destino e separa obrigatórios e opcionais', async () => {
    stub(() => new Response('{}'));
    open();
    expect(await screen.findByRole('heading', { name: /Campos obrigatórios/ })).toBeTruthy();
    expect(screen.getByRole('dialog', { name: /Concluir negócio/ })).toBeTruthy();
    expect(screen.getByText('Proposta')).toBeTruthy();
    expect(screen.getByText('Fechado/Ganho')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Campos opcionais' })).toBeTruthy();
    expect(screen.getByLabelText(/Observações de encerramento/)).toBeTruthy();
  });

  it('cancelar não move o card (nenhum PATCH de movimentação real)', async () => {
    const fetchMock = stub(() => new Response('{}'));
    const { onClose, onSuccess } = open();
    await screen.findByRole('heading', { name: /Campos obrigatórios/ });
    fireEvent.click(screen.getByRole('button', { name: /Cancelar/ }));
    expect(onClose).toHaveBeenCalled();
    expect(onSuccess).not.toHaveBeenCalled();
    const reais = fetchMock.mock.calls.filter(([, i]) => i && !JSON.parse(String(i.body)).dryRun);
    expect(reais).toEqual([]);
  });

  it('com obrigatórios vazios lista cada pendência em texto, mantém o botão desabilitado e não envia', async () => {
    const fetchMock = stub(() => new Response('{}'));
    open();
    await screen.findByRole('heading', { name: /Campos obrigatórios/ });
    const list = screen.getByRole('heading', { name: 'Pendências para avançar' }).parentElement!;
    expect(list.textContent).toMatch(/Preencher o campo obrigatório "Valor final fechado \(R\$\)"/);
    expect(list.textContent).toMatch(/Preencher o campo obrigatório "Responsável pela decisão"/);
    expect(screen.getAllByText('Preenchimento necessário').length).toBe(2);
    const button = screen.getByRole('button', { name: /Salvar e fechar como ganho/ }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(fetchMock.mock.calls.filter(([, i]) => i && !JSON.parse(String(i.body)).dryRun)).toEqual([]);
  });
  it('preenchido: salva os valores e move; entrega o card atualizado', async () => {
    const fetchMock = stub(() => new Response(JSON.stringify({ id: 'c1', phaseId: 't' }), { status: 200 }));
    const { onSuccess } = open();
    await screen.findByRole('heading', { name: /Campos obrigatórios/ });
    fireEvent.change(screen.getByLabelText(/Valor final/), { target: { value: '12000' } });
    fireEvent.change(screen.getByLabelText(/Responsável pela decisão/), { target: { value: 'Diretoria' } });
    fireEvent.click(screen.getByRole('button', { name: /Salvar e fechar como ganho/ }));
    await waitFor(() => expect(onSuccess).toHaveBeenCalledWith({ id: 'c1', phaseId: 't' }));
    const real = fetchMock.mock.calls.find(([, i]) => i && !JSON.parse(String(i.body)).dryRun)!;
    expect(JSON.parse(String(real[1]!.body))).toEqual({ targetPhaseId: 't', fieldValues: { final: '12000', who: 'Diretoria' } });
  });

  it('recusa do servidor (422) aparece na janela e o card não é movido', async () => {
    stub(() => new Response(JSON.stringify({ error: 'PHASE_GATE_VALIDATION_FAILED', message: 'Anexe o PDF da proposta para fechar o negócio (na fase Proposta).' }), { status: 422 }));
    const { onSuccess, onClose } = open();
    await screen.findByRole('heading', { name: /Campos obrigatórios/ });
    fireEvent.change(screen.getByLabelText(/Valor final/), { target: { value: '1' } });
    fireEvent.change(screen.getByLabelText(/Responsável pela decisão/), { target: { value: 'X' } });
    fireEvent.click(screen.getByRole('button', { name: /Salvar e fechar como ganho/ }));
    expect((await screen.findByText(/Anexe o PDF da proposta/)).getAttribute('role')).toBe('alert');
    expect(onSuccess).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('orientação corrigível do Fechamento em `error` aparece na janela sem expor código técnico', async () => {
    stub(() => new Response(JSON.stringify({ error: 'O plano do projeto não está confirmado. Revise as unidades e os prazos e confirme o plano antes de fechar o negócio.', code: 'PHASE_GATE_VALIDATION_FAILED' }), { status: 422 }));
    const { onSuccess, onClose } = open();
    await screen.findByRole('heading', { name: /Campos obrigatórios/ });
    fireEvent.change(screen.getByLabelText(/Valor final/), { target: { value: '1' } });
    fireEvent.change(screen.getByLabelText(/Responsável pela decisão/), { target: { value: 'X' } });
    fireEvent.click(screen.getByRole('button', { name: /Salvar e fechar como ganho/ }));
    expect(await screen.findByText(/Revise as unidades e os prazos e confirme o plano/)).toBeTruthy();
    expect(screen.queryByText('PHASE_GATE_VALIDATION_FAILED')).toBeNull();
    expect(onSuccess).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('PhaseTransitionModal: Proposta → Fechado/Ganho com PDF e IA', () => {
  const PROP = {
    ...REQ,
    requiredFields: [F('pv', 'Valor proposto (R$)', true, 'CURRENCY'), F('pe', 'Data de envio', true, 'DATE'), F('final', 'Valor final fechado (R$)', true, 'CURRENCY')],
    attachment: { required: true, present: true },
  };
  const META = { id: 'a1', fileName: 'p.pdf', sizeBytes: 1024, createdAt: '2026-11-10T12:00:00Z', uploadedBy: null };
  const setup = (extract: Response) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (String(url).includes('/move')) return new Response(JSON.stringify({ dryRun: true, ...PROP }), { status: 200 });
        if (String(url).endsWith('/extract')) return extract.clone();
        return new Response(JSON.stringify({ attachment: META }), { status: 200 });
      }),
    );
    // D-70: a leitura por IA só é oferecida com a Etapa de origem classificada como RP.
    render(<PhaseTransitionModal card={card} sourcePhase={{ ...sourcePhase, stageType: 'RP' }} targetPhase={targetPhase} onClose={() => { }} onSuccess={() => { }} />);
  };

  it('o PDF aparece antes dos campos; a IA preenche o encontrado, deixa em branco o ausente e pede conferência', async () => {
    setup(new Response(JSON.stringify({
      status: 'ok', validityHint: null, suggestions: [
        { key: 'valor', fieldId: 'pv', value: '7500', status: 'FOUND' },
        { key: 'envio', fieldId: 'pe', value: null, status: 'NOT_FOUND' },
      ]
    }), { status: 200 }));
    const pdf = await screen.findByRole('heading', { name: /PDF da proposta/ });
    const obrig = screen.getByRole('heading', { name: /Campos obrigatórios/ });
    expect(pdf.compareDocumentPosition(obrig) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: /Preencher com IA/ }));
    await waitFor(() => expect((screen.getByLabelText(/Valor proposto/) as HTMLInputElement).value).toBe('7.500,00'));
    expect((screen.getByLabelText(/Data de envio/) as HTMLInputElement).value).toBe('');
    expect(screen.getByText(/Sugestão da IA a partir do PDF/)).toBeTruthy();
    expect(screen.getByText(/Data de envio não está explícita/)).toBeTruthy();
  });

  it('IA indisponível: mostra aviso e os campos continuam editáveis', async () => {
    setup(new Response(JSON.stringify({ status: 'unavailable', reason: 'SEM_CHAVE', message: 'A leitura automática do PDF não está disponível. Preencha os campos manualmente.' }), { status: 200 }));
    fireEvent.click(await screen.findByRole('button', { name: /Preencher com IA/ }));
    expect((await screen.findByRole('status')).textContent).toMatch(/Preencha os campos manualmente/);
    const input = screen.getByLabelText(/Data de envio/) as HTMLInputElement;
    expect(input.disabled).toBe(false);
  });
});

describe('PhaseTransitionModal: pendências de reunião e de plano (9.8)', () => {
  const pending = (id: string, label: string) => ({ id: `__commercial:${id}`, name: id, label, type: 'TEXT', required: true });
  const base = { ...REQ, requiredFields: [], optionalFields: [], isConclusion: false };
  /** Simula o servidor: a pendência some depois que a reunião (ou o plano) é gravada. */
  function stubFlow(initial: ReturnType<typeof pending>[]) {
    let missing = initial;
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      const u = String(url);
      const method = init?.method ?? 'GET';
      if (u.endsWith('/move')) return new Response(JSON.stringify({ dryRun: true, ...base, ready: missing.length === 0, missingFields: missing }), { status: 200 });
      if (u.endsWith('/meetings') && method === 'GET') return new Response(JSON.stringify({ closed: false, meetings: [] }), { status: 200 });
      if (u.endsWith('/meetings') && method === 'POST') { missing = []; return new Response(JSON.stringify({ meeting: { id: 'm1' } }), { status: 201 }); }
      if (u === '/api/units') return new Response(JSON.stringify([{ code: 'U1', name: 'Unidade Alfa', type: 'SETOR' }]), { status: 200 });
      if (u.endsWith('/project-plan') && method === 'GET') return new Response(JSON.stringify({ plan: null }), { status: 200 });
      if (u.endsWith('/commercial')) return new Response(JSON.stringify({ events: [] }), { status: 200 });
      return new Response(JSON.stringify({ attachment: null }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }
  const renderModal = (source: object, target: object, cardExtra: object = {}) => render(<PhaseTransitionModal card={{ ...card, ...cardExtra }} sourcePhase={{ ...sourcePhase, ...source }} targetPhase={{ ...targetPhase, isFinal: false, ...target }} onClose={() => { }} onSuccess={() => { }} />);

  it('RD sem realização: lista a pendência em texto, mostra as reuniões e mantém o botão desabilitado até registrar', async () => {
    const fetchMock = stubFlow([pending('rd-held', 'Registrar a realização da reunião de diagnóstico (RD)')]);
    renderModal({ stageType: 'RD', name: 'Diagnóstico' }, { stageType: 'RP', name: 'Proposta' });
    const list = await screen.findByRole('heading', { name: 'Pendências para avançar' });
    expect(list.parentElement!.textContent).toMatch(/Registrar a realização da reunião de diagnóstico/);
    const button = screen.getByRole('button', { name: /Salvar e mover/ }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.change(await screen.findByLabelText('Ação'), { target: { value: 'held' } });
    fireEvent.change(screen.getByLabelText('Data da reunião'), { target: { value: '2026-10-01' } });
    fireEvent.change(screen.getByLabelText('Horário da reunião'), { target: { value: '09:00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Registrar realização' }));
    await waitFor(() => expect((screen.getByRole('button', { name: /Salvar e mover/ }) as HTMLButtonElement).disabled).toBe(false));
    expect(screen.queryByRole('heading', { name: 'Pendências para avançar' })).toBeNull();
    // Registrar a reunião não move o Card: só a simulação (dryRun) foi enviada ao /move.
    const moves = fetchMock.mock.calls.filter(([u]) => String(u).endsWith('/move'));
    expect(moves.every(([, i]) => JSON.parse(String((i as RequestInit).body)).dryRun === true)).toBe(true);
  });

  it('Card criado direto na RP registra a RD na própria janela, sem mudar de Etapa', async () => {
    const fetchMock = stubFlow([pending('rd-held', 'Registrar a realização da reunião de diagnóstico (RD)')]);
    renderModal({ stageType: 'RP', name: 'Proposta' }, { stageType: 'OUTRA', name: 'Contrato' }, { createdDirectlyInRp: true });
    await screen.findByLabelText('Tipo de reunião');
    expect(Array.from((screen.getByLabelText('Tipo de reunião') as HTMLSelectElement).options).map((o) => o.value)).toEqual(['RD', 'RP']);
    fireEvent.change(screen.getByLabelText('Ação'), { target: { value: 'held' } });
    fireEvent.change(screen.getByLabelText('Data da reunião'), { target: { value: '2026-10-01' } });
    fireEvent.change(screen.getByLabelText('Horário da reunião'), { target: { value: '09:00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Registrar realização' }));
    await waitFor(() => expect(fetchMock.mock.calls.some(([u, i]) => String(u).endsWith('/meetings') && (i as RequestInit | undefined)?.method === 'POST')).toBe(true));
    const post = fetchMock.mock.calls.find(([u, i]) => String(u).endsWith('/meetings') && (i as RequestInit | undefined)?.method === 'POST')!;
    expect(JSON.parse(String((post[1] as RequestInit).body))).toEqual({ type: 'RD', held: { date: '2026-10-01', time: '09:00' } });
  });

  it('saída da RP sem plano confirmado: mostra a pendência e o editor do plano; botão desabilitado', async () => {
    stubFlow([pending('confirmed-plan', 'Plano do projeto confirmado pela Diretoria de Projetos')]);
    renderModal({ stageType: 'RP', name: 'Proposta' }, { stageType: 'GANHO', name: 'Fechado/Ganho', isFinal: true });
    const heading = await screen.findByRole('heading', { name: 'Pendências para avançar' });
    expect(heading.parentElement!.textContent).toMatch(/Plano do projeto confirmado/);
    expect(await screen.findByRole('heading', { name: 'Plano de execução' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Confirmar plano' })).toBeTruthy();
    expect((screen.getByRole('button', { name: /Salvar e fechar como ganho/ }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('PhaseTransitionModal: critérios de aceite do fluxo comercial (9.8 e 9.14)', () => {
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  const pend = (id: string, label: string) => ({ id: `__commercial:${id}`, name: id, label, type: 'TEXT', required: true });
  const baseReq = { message: 'x', ready: false, isConclusion: false, requiredFields: [] as any[], optionalFields: [] as any[], attachment: { required: false, present: false }, diagnosticProgress: null as any, missingFields: [] as any[], pricingFinalPrice: null };
  const meetingRow = (extra: object = {}) => ({ id: 'm1', type: 'RD', scheduledAt: '2026-10-01T12:00:00.000Z', heldAt: null, notes: null, document: null, ...extra });
  /** Servidor simulado: `S.req` e `S.meetings` mudam conforme as ações da pessoa, como no servidor real. */
  function server(over: { req?: object; meetings?: any[]; real?: () => Response; onMeetingPost?: (S: any, body: any) => void; onDocument?: (S: any) => void; extract?: () => Response; attachment?: object | null } = {}) {
    const S: any = { req: { ...baseReq, ...(over.req ?? {}) }, meetings: over.meetings ?? [], real: [] as any[] };
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      const u = String(url);
      const method = init?.method ?? 'GET';
      if (u.endsWith('/move')) {
        const body = JSON.parse(String(init?.body));
        if (body.dryRun) return json({ dryRun: true, ...S.req });
        S.real.push(body);
        return over.real ? over.real() : json({ id: 'c1', phaseId: 't' });
      }
      if (u.endsWith('/meetings') && method === 'GET') return json({ closed: false, meetings: S.meetings });
      if (u.endsWith('/meetings') && method === 'POST') { over.onMeetingPost?.(S, JSON.parse(String(init?.body))); return json({ meeting: { id: 'm9' } }, 201); }
      if (u.endsWith('/document') && method === 'POST') { over.onDocument?.(S); return json({ ok: true }, 201); }
      if (u === '/api/units') return json([{ code: 'U1', name: 'Unidade Alfa', type: 'SETOR' }]);
      if (u.endsWith('/project-plan')) return json({ plan: null });
      if (u.endsWith('/commercial')) return json({ events: [], valueHistory: { original: null, current: null, entries: [] }, cancelled: false, legacyWon: false, wonActive: false });
      if (u.endsWith('/extract')) return over.extract ? over.extract() : json({ status: 'unavailable', reason: 'SEM_CHAVE', message: 'indisponível' });
      return json({ attachment: over.attachment === undefined ? null : over.attachment });
    });
    vi.stubGlobal('fetch', fetchMock);
    return { S, fetchMock };
  }
  const show = (source: object, target: object, cardExtra: object = {}) => {
    const onClose = vi.fn();
    const onSuccess = vi.fn();
    const view = render(<PhaseTransitionModal card={{ ...card, ...cardExtra }} sourcePhase={{ ...sourcePhase, ...source }} targetPhase={{ ...targetPhase, isFinal: false, ...target }} onClose={onClose} onSuccess={onSuccess} />);
    return { onClose, onSuccess, view };
  };
  const confirmButton = (name: RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement;
  const pendencyText = async () => (await screen.findByRole('heading', { name: 'Pendências para avançar' })).parentElement!.textContent ?? '';
  const noPendencies = () => expect(screen.queryByRole('heading', { name: 'Pendências para avançar' })).toBeNull();
  const schedule = (date = '2026-10-01', time = '09:00') => {
    fireEvent.change(screen.getByLabelText('Data da reunião'), { target: { value: date } });
    fireEvent.change(screen.getByLabelText('Horário da reunião'), { target: { value: time } });
  };
  const file = () => new File(['%PDF-1.4'], 'diagnostico.pdf', { type: 'application/pdf' });
  const realMoves = (fetchMock: ReturnType<typeof vi.fn>) => fetchMock.mock.calls.filter(([u, i]) => String(u).endsWith('/move') && !JSON.parse(String((i as RequestInit).body)).dryRun);

  describe('pendências por tipo de etapa (R2.2, R2.3)', () => {
    it('REUNIAO_MARCADA → RD: pede o agendamento da primeira reunião RD, sem mudar a Etapa, e libera depois', async () => {
      const { S, fetchMock } = server({ req: { missingFields: [pend('rd-scheduled', 'Agendar a reunião de diagnóstico (RD)')] }, onMeetingPost: (state) => { state.req.missingFields = []; } });
      show({ stageType: 'REUNIAO_MARCADA', name: 'Reunião marcada' }, { stageType: 'RD', name: 'Diagnóstico' });
      expect(await pendencyText()).toMatch(/Agendar a reunião de diagnóstico \(RD\)/);
      expect(confirmButton(/Salvar e mover/).disabled).toBe(true);
      expect((await screen.findByLabelText('Tipo de reunião') as HTMLSelectElement).value).toBe('RD');
      schedule();
      fireEvent.click(screen.getByRole('button', { name: 'Agendar' }));
      await waitFor(() => expect(confirmButton(/Salvar e mover/).disabled).toBe(false));
      noPendencies();
      expect(S.real).toEqual([]);
      expect(realMoves(fetchMock)).toEqual([]);
    });

    it('diagnóstico por DOCUMENTO: documento anexado à reunião RD atende e libera o botão; antes disso a pendência é listada', async () => {
      const dc = { ...F('dc', 'Conclusão do diagnóstico', false, 'TEXTAREA'), name: 'diagnostic_conclusions' };
      const { S } = server({
        meetings: [meetingRow({ heldAt: '2026-10-01T12:30:00.000Z' })],
        req: { optionalFields: [dc], diagnosticProgress: { phaseName: 'Diagnóstico', satisfied: false, reason: 'NONE_FILLED', fields: [dc] } },
        onDocument: (state) => { state.meetings = [meetingRow({ heldAt: '2026-10-01T12:30:00.000Z', document: { fileName: 'diagnostico.pdf' } })]; state.req.diagnosticProgress = { ...state.req.diagnosticProgress, satisfied: true }; },
      });
      show({ stageType: 'RD', name: 'Diagnóstico' }, { stageType: 'RP', name: 'Proposta' });
      expect(await pendencyText()).toMatch(/Registrar o diagnóstico: escreva a conclusão em "Diagnóstico" ou anexe o documento a uma reunião RD/);
      expect(confirmButton(/Salvar e mover/).disabled).toBe(true);
      fireEvent.change(await screen.findByLabelText(/Enviar documento do diagnóstico/), { target: { files: [file()] } });
      await waitFor(() => expect(confirmButton(/Salvar e mover/).disabled).toBe(false));
      noPendencies();
      expect(S.meetings[0].document.fileName).toBe('diagnostico.pdf');
    });

    it('diagnóstico por REGISTRO: escrever a conclusão resolve a pendência sem anexar documento', async () => {
      const dc = { ...F('dc', 'Conclusão do diagnóstico', false, 'TEXTAREA'), name: 'diagnostic_conclusions' };
      server({ meetings: [meetingRow({ heldAt: '2026-10-01T12:30:00.000Z' })], req: { optionalFields: [dc], diagnosticProgress: { phaseName: 'Diagnóstico', satisfied: false, reason: 'NONE_FILLED', fields: [dc] } } });
      show({ stageType: 'RD', name: 'Diagnóstico' }, { stageType: 'RP', name: 'Proposta' });
      await pendencyText();
      fireEvent.change(screen.getByLabelText(/Conclusão do diagnóstico/), { target: { value: 'Cliente precisa de integração.' } });
      noPendencies();
      expect(confirmButton(/Salvar e mover/).disabled).toBe(false);
    });

    it('sem campo de diagnóstico configurado (NO_FIELDS) a pendência orienta o documento da reunião RD', async () => {
      server({ meetings: [meetingRow({ heldAt: '2026-10-01T12:30:00.000Z' })], req: { diagnosticProgress: { phaseName: 'Diagnóstico', satisfied: false, reason: 'NO_FIELDS', fields: [] } } });
      show({ stageType: 'RD', name: 'Diagnóstico' }, { stageType: 'RP', name: 'Proposta' });
      expect(await pendencyText()).toMatch(/Registrar o diagnóstico: anexe o documento a uma reunião RD \(a fase "Diagnóstico" não tem campo de texto configurado\)/);
      expect(confirmButton(/Salvar e mover/).disabled).toBe(true);
    });

    it('Card criado direto na RP: pede o diagnóstico (campos da RD) e a reunião RD na própria janela, sem mover a Etapa', async () => {
      const dc = { ...F('dc', 'Conclusão do diagnóstico', false, 'TEXTAREA'), name: 'diagnostic_conclusions' };
      const { S, fetchMock } = server({
        req: { missingFields: [pend('rd-held', 'Registrar a realização da reunião de diagnóstico (RD)')], diagnosticProgress: { phaseName: 'Diagnóstico', satisfied: false, reason: 'NONE_FILLED', fields: [dc] } },
        onMeetingPost: (state) => { state.req.missingFields = []; },
      });
      const { onSuccess } = show({ stageType: 'RP', name: 'Proposta' }, { stageType: 'OUTRA', name: 'Contrato' }, { createdDirectlyInRp: true });
      expect(await screen.findByRole('heading', { name: 'Registro do diagnóstico' })).toBeTruthy();
      const text = await pendencyText();
      expect(text).toMatch(/Registrar a realização da reunião de diagnóstico/);
      expect(text).toMatch(/Registrar o diagnóstico/);
      fireEvent.change(await screen.findByLabelText('Ação'), { target: { value: 'held' } });
      schedule();
      fireEvent.click(screen.getByRole('button', { name: 'Registrar realização' }));
      await waitFor(() => expect((screen.getByRole('heading', { name: 'Pendências para avançar' }).parentElement!.textContent ?? '')).not.toMatch(/reunião de diagnóstico/));
      fireEvent.change(screen.getByLabelText(/Conclusão do diagnóstico/), { target: { value: 'Escopo alinhado.' } });
      noPendencies();
      expect(S.real).toEqual([]);
      fireEvent.click(confirmButton(/Salvar e mover/));
      await waitFor(() => expect(onSuccess).toHaveBeenCalled());
      expect(S.real[0].fieldValues).toEqual({ dc: 'Escopo alinhado.' });
      expect(realMoves(fetchMock)).toHaveLength(1);
    });

    it('RP → GANHO: lista cada pendência (reunião, valor original, plano, valor final, PDF, confirmação) e mantém o botão desabilitado', async () => {
      server({
        req: {
          isConclusion: true, attachment: { required: true, present: false },
          missingFields: [pend('rp-held', 'Registrar a realização da reunião de proposta (RP)'), pend('original-value', 'x'), pend('confirmed-plan', 'Plano do projeto confirmado pela Diretoria de Projetos'), pend('final-value', 'y'), pend('proposal-pdf', 'z')],
        },
      });
      show({ stageType: 'RP', name: 'Proposta' }, { stageType: 'GANHO', name: 'Fechado/Ganho', isFinal: true });
      const text = await pendencyText();
      for (const expected of [/Registrar a realização da reunião de proposta \(RP\)/, /Informar e confirmar o valor original da proposta/, /Plano do projeto confirmado pela Diretoria de Projetos/, /Informar um valor final negociado maior que zero/, /Anexar o PDF da proposta/, /Confirmar o Fechamento comercial/]) expect(text).toMatch(expected);
      expect(text.match(/Anexar o PDF da proposta/g)).toHaveLength(1);
      expect(confirmButton(/Salvar e fechar como ganho/).disabled).toBe(true);
      expect(screen.getByRole('heading', { name: 'Pendências para avançar' }).closest('[role="alert"]')).toBeTruthy();
    });

    it('PERDIDO: exige o motivo da perda e o envia', async () => {
      const { S } = server({ req: { isConclusion: true } });
      const { onSuccess } = show({ stageType: 'RD', name: 'Diagnóstico' }, { stageType: 'PERDIDO', name: 'Perdido', isFinal: true });
      expect(await pendencyText()).toMatch(/Informar o motivo da perda/);
      expect(confirmButton(/Salvar e registrar perda/).disabled).toBe(true);
      fireEvent.change(screen.getByLabelText(/Motivo da perda/), { target: { value: 'Orçamento cortado' } });
      noPendencies();
      fireEvent.click(confirmButton(/Salvar e registrar perda/));
      await waitFor(() => expect(onSuccess).toHaveBeenCalled());
      expect(S.real[0].lossReason).toBe('Orçamento cortado');
    });
  });

  describe('valor original da proposta só na primeira saída da RP (R7.9)', () => {
    const pv = F('pv', 'Valor proposto (R$)', true, 'CURRENCY');
    const rpSource = { stageType: 'RP', name: 'Proposta', fields: [{ ...pv, name: 'proposal_value' }] };
    it('primeira saída: o servidor exige o valor; digitar resolve e ele é enviado normalizado', async () => {
      const { S } = server({ req: { requiredFields: [{ ...pv, name: 'proposal_value' }], missingFields: [pend('original-value', 'Informar e confirmar o valor original da proposta')] } });
      const { onSuccess } = show(rpSource, { stageType: 'OUTRA', name: 'Contrato' });
      const text = await pendencyText();
      expect(text.match(/valor original|Valor proposto/gi)).toHaveLength(1);
      fireEvent.change(screen.getByLabelText(/Valor proposto/), { target: { value: '5000' } });
      noPendencies();
      fireEvent.click(confirmButton(/Salvar e mover/));
      await waitFor(() => expect(onSuccess).toHaveBeenCalled());
      expect(S.real[0].originalProposalValue).toBe('5000.00');
    });
    it('valor já congelado: não pede de novo e reenvia o valor original do Card', async () => {
      const { S } = server({ req: { requiredFields: [], optionalFields: [] } });
      const { onSuccess } = show(rpSource, { stageType: 'OUTRA', name: 'Contrato' }, { originalProposalValue: '5000.00' });
      await screen.findByText(/Não há nada a preencher/);
      noPendencies();
      fireEvent.click(confirmButton(/Salvar e mover/));
      await waitFor(() => expect(onSuccess).toHaveBeenCalled());
      expect(S.real[0].originalProposalValue).toBe('5000.00');
    });
  });

  describe('cancelar e falha de gravação (R2.4, R2.5)', () => {
    it('cancelar mantém o Card na origem e descarta o que foi digitado: nova janela abre vazia', async () => {
      const { fetchMock } = server({ req: { requiredFields: [F('who', 'Responsável pela decisão', true)] } });
      const first = show({ name: 'Proposta' }, { name: 'Fechado/Ganho', isFinal: true });
      fireEvent.change(await screen.findByLabelText(/Responsável pela decisão/), { target: { value: 'Maria' } });
      fireEvent.click(screen.getByRole('button', { name: /Cancelar/ }));
      expect(first.onClose).toHaveBeenCalledTimes(1);
      expect(first.onSuccess).not.toHaveBeenCalled();
      expect(realMoves(fetchMock)).toEqual([]);
      first.view.unmount();
      show({ name: 'Proposta' }, { name: 'Fechado/Ganho', isFinal: true });
      expect((await screen.findByLabelText(/Responsável pela decisão/) as HTMLInputElement).value).toBe('');
    });

    it('erro do servidor na gravação: mensagem em role="alert", janela aberta, Card na origem; nova tentativa funciona', async () => {
      let attempts = 0;
      const { S } = server({ real: () => (++attempts === 1 ? json({ error: 'Outra pessoa moveu este Card agora. Atualize e tente de novo.', code: 'CONCURRENT_MODIFICATION' }, 409) : json({ id: 'c1', phaseId: 't' })) });
      const { onSuccess, onClose } = show({ name: 'Proposta' }, { name: 'Fechado/Ganho', isFinal: true });
      await screen.findByText(/Não há nada a preencher/);
      fireEvent.click(confirmButton(/Salvar e fechar como ganho/));
      const alert = await screen.findByText(/Outra pessoa moveu este Card/);
      expect(alert.getAttribute('role')).toBe('alert');
      expect(onSuccess).not.toHaveBeenCalled();
      expect(onClose).not.toHaveBeenCalled();
      expect(screen.getByRole('dialog')).toBeTruthy();
      expect(confirmButton(/Salvar e fechar como ganho/).disabled).toBe(false);
      fireEvent.click(confirmButton(/Salvar e fechar como ganho/));
      await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
      expect(S.real).toHaveLength(2);
    });

    it('falha de rede na gravação vira mensagem em português e a janela continua aberta', async () => {
      const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
        if (JSON.parse(String(init?.body ?? '{}')).dryRun) return json({ dryRun: true, ...baseReq });
        throw new TypeError('Failed to fetch');
      });
      vi.stubGlobal('fetch', fetchMock);
      const { onSuccess, onClose } = show({ name: 'Proposta' }, { name: 'Fechado/Ganho', isFinal: true });
      await screen.findByText(/Não há nada a preencher/);
      fireEvent.click(confirmButton(/Salvar e fechar como ganho/));
      expect((await screen.findByText(/Não foi possível falar com o servidor/)).getAttribute('role')).toBe('alert');
      expect(screen.queryByText(/Failed to fetch/)).toBeNull();
      expect(onSuccess).not.toHaveBeenCalled();
      expect(onClose).not.toHaveBeenCalled();
    });

    it('422 do servidor na gravação atualiza a lista de pendências a partir da resposta', async () => {
      server({ real: () => json({ code: 'PHASE_GATE_VALIDATION_FAILED', message: 'Para avançar, registre a reunião.', missingFields: [pend('rd-held', 'Registrar a realização da reunião de diagnóstico (RD)')] }, 422) });
      const { onSuccess } = show({ name: 'Proposta' }, { name: 'Fechado/Ganho', isFinal: true });
      await screen.findByText(/Não há nada a preencher/);
      fireEvent.click(confirmButton(/Salvar e fechar como ganho/));
      expect(await screen.findByText('Para avançar, registre a reunião.')).toBeTruthy();
      expect(await pendencyText()).toMatch(/Registrar a realização da reunião de diagnóstico/);
      expect(confirmButton(/Salvar e fechar como ganho/).disabled).toBe(true);
      expect(onSuccess).not.toHaveBeenCalled();
    });

    it('carregando: mostra o estado de espera e o botão desabilitado; erro ao verificar permite tentar de novo', async () => {
      let release!: (r: Response) => void;
      const first = new Promise<Response>((resolve) => { release = resolve; });
      let calls = 0;
      vi.stubGlobal('fetch', vi.fn(async () => (++calls === 1 ? first : json({ dryRun: true, ...baseReq }))));
      show({ name: 'Proposta' }, { name: 'Fechado/Ganho', isFinal: true });
      expect(screen.getByText(/Verificando requisitos da etapa/)).toBeTruthy();
      expect(confirmButton(/Salvar e fechar como ganho/).disabled).toBe(true);
      release(json({ error: 'Servidor indisponível.' }, 500));
      expect(await screen.findByText('Não foi possível carregar os requisitos')).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
      expect(await screen.findByText(/Não há nada a preencher/)).toBeTruthy();
    });
  });

  describe('Fechamento (GANHO): dois valores, justificativa e confirmação explícita (R10.5, R11.8, R11.10)', () => {
    const finalField = { ...F('fv', 'Valor final fechado (R$)', true, 'CURRENCY'), name: 'final_value' };
    const closing = () => show({ stageType: 'RP', name: 'Proposta' }, { stageType: 'GANHO', name: 'Fechado/Ganho', isFinal: true, fields: [finalField] }, { originalProposalValue: '1000.00' });
    it('mostra os dois valores e a diferença, exige justificativa e a confirmação com o valor e "contará uma vez"', async () => {
      const { S } = server({ req: { isConclusion: true, requiredFields: [finalField] } });
      const { onSuccess } = closing();
      fireEvent.change(await screen.findByLabelText(/Valor final fechado/), { target: { value: '800' } });
      expect(screen.getByTestId('value-original').textContent).toMatch(/1\.000,00/);
      expect(screen.getByTestId('value-final').textContent).toMatch(/800,00/);
      expect(screen.getByTestId('value-difference').textContent).toMatch(/200,00/);
      const button = confirmButton(/Salvar e fechar como ganho/);
      expect(button.disabled).toBe(true);
      expect(await pendencyText()).toMatch(/Justificar a diferença entre o valor final negociado e o valor original da proposta/);
      expect(await pendencyText()).toMatch(/Confirmar o Fechamento comercial/);
      fireEvent.change(screen.getByLabelText(/Justificativa para a diferença de valor/), { target: { value: 'Desconto negociado' } });
      expect(button.disabled).toBe(true);
      const box = screen.getByRole('checkbox', { name: /Confirmo o Fechamento comercial/ });
      expect(box.closest('label')!.textContent).toMatch(/R\$\s?800,00/);
      expect(box.closest('label')!.textContent).toMatch(/contará uma vez como oportunidade ganha/);
      fireEvent.click(box);
      noPendencies();
      expect(button.disabled).toBe(false);
      fireEvent.click(button);
      await waitFor(() => expect(onSuccess).toHaveBeenCalled());
      expect(S.real[0]).toMatchObject({ targetPhaseId: 't', originalProposalValue: '1000.00', finalNegotiatedValue: '800.00', justification: 'Desconto negociado' });
    });

    it('valores iguais: sem campo de justificativa e a confirmação basta', async () => {
      server({ req: { isConclusion: true, requiredFields: [finalField] } });
      closing();
      fireEvent.change(await screen.findByLabelText(/Valor final fechado/), { target: { value: '1000' } });
      expect(screen.queryByLabelText(/Justificativa para a diferença de valor/)).toBeNull();
      fireEvent.click(screen.getByRole('checkbox', { name: /Confirmo o Fechamento comercial/ }));
      expect(confirmButton(/Salvar e fechar como ganho/).disabled).toBe(false);
    });

    it('sem a confirmação explícita o envio nunca acontece', async () => {
      const { fetchMock } = server({ req: { isConclusion: true, requiredFields: [finalField] } });
      closing();
      fireEvent.change(await screen.findByLabelText(/Valor final fechado/), { target: { value: '1000' } });
      fireEvent.click(confirmButton(/Salvar e fechar como ganho/));
      expect(realMoves(fetchMock)).toEqual([]);
    });
  });

  describe('plano com evidência da IA, foco e acessibilidade (R2.7, R8.17)', () => {
    it('sugestão de unidades mostra a evidência extraída do PDF ao lado de cada unidade e não grava nada', async () => {
      const { fetchMock } = server({
        req: { isConclusion: true, attachment: { required: true, present: true }, missingFields: [pend('confirmed-plan', 'Plano do projeto confirmado pela Diretoria de Projetos')] },
        attachment: { id: 'a1', fileName: 'p.pdf', sizeBytes: 1024, createdAt: '2026-11-10T12:00:00Z', uploadedBy: null },
        extract: () => json({ status: 'ok', validityHint: null, suggestions: [], planSuggestions: [{ unitCode: 'U1', unitName: 'Unidade Alfa', order: 1, evidence: 'Equipe de design por três meses' }] }),
      });
      show({ stageType: 'RP', name: 'Proposta' }, { stageType: 'GANHO', name: 'Fechado/Ganho', isFinal: true });
      fireEvent.click(await screen.findByRole('button', { name: /Preencher com IA/ }));
      fireEvent.click(await screen.findByRole('button', { name: 'Usar sugestão da IA' }));
      expect(await screen.findByText(/Evidência no PDF: “Equipe de design por três meses”/)).toBeTruthy();
      expect(screen.getByText(/Sugestão da IA, a conferir/)).toBeTruthy();
      expect(fetchMock.mock.calls.filter(([u, i]) => String(u).endsWith('/project-plan') && (i as RequestInit | undefined)?.method === 'PATCH')).toEqual([]);
    });

    it('foco preso no diálogo, campos com rótulo ligado e mensagens de pendência em role="alert"', async () => {
      server({ req: { requiredFields: [F('who', 'Responsável pela decisão', true)] } });
      const { onClose } = show({ name: 'Proposta' }, { name: 'Fechado/Ganho', isFinal: true });
      const field = await screen.findByLabelText(/Responsável pela decisão/);
      expect(field.tagName).toBe('INPUT');
      const dialog = screen.getByRole('dialog');
      expect(dialog.contains(document.activeElement)).toBe(true);
      const last = screen.getByRole('button', { name: /Salvar e fechar como ganho/ });
      last.focus();
      fireEvent.keyDown(dialog, { key: 'Tab' });
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Fechar' }));
      expect(screen.getByRole('heading', { name: 'Pendências para avançar' }).closest('[role="alert"]')).toBeTruthy();
      fireEvent.keyDown(dialog, { key: 'Escape' });
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });
});
