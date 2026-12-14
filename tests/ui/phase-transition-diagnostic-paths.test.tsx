// @vitest-environment jsdom
// 9.8 / R5.8 / R5.11 / D-69: os dois caminhos do diagnóstico na janela de movimentação (RD e Card criado direto na RP).
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('next/link', () => ({ default: ({ children, prefetch: _p, ...p }: any) => <a {...p}>{children}</a> }));
vi.mock('@/contexts/ProfileContext', () => ({ useProfile: () => ({ currentProfile: { id: 'u1', status: 'ATIVO', globalRole: null, departmentCode: null, departmentRole: null, sectors: [], org: { projectAuthority: true } } }) }));
import { PhaseTransitionModal } from '@/components/modals/PhaseTransitionModal';
import { COMMERCIAL_CONFIG } from '@/lib/commercial/config';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const field = (id: string, name: string, label: string, required = false) => ({ id, name, label, type: 'TEXTAREA', required, options: null, order: 0, phaseId: 'rd' });
const conclusion = (required = false) => field('dc', COMMERCIAL_CONFIG.fields.diagnosticConclusions, 'Conclusão do diagnóstico', required);
const otherField = field('obs', 'client_need', 'Necessidade do cliente');
const heldMeeting = (extra: object = {}) => ({ id: 'm1', type: 'RD', scheduledAt: '2026-10-01T12:00:00.000Z', heldAt: '2026-10-01T12:30:00.000Z', notes: null, document: null, ...extra });
const GUIDANCE = /anexe o documento à reunião de diagnóstico/;

const baseReq = { message: 'x', ready: false, isConclusion: false, requiredFields: [] as any[], optionalFields: [] as any[], attachment: { required: false, present: false }, missingFields: [] as any[], pricingFinalPrice: null };
const progressOf = (fields: any[], satisfied = false) => ({ phaseName: 'Diagnóstico', satisfied, reason: satisfied ? null : fields.length === 0 ? 'NO_FIELDS' : 'NONE_FILLED', fields });

/** Servidor simulado: anexar o documento torna o diagnóstico satisfeito, como o gate real (hasDiagnosticDocument). */
function server(rdFields: any[], opts: { optional?: any[]; withDocument?: boolean } = {}) {
  const S: any = { meetings: [heldMeeting(opts.withDocument ? { document: { fileName: 'd.pdf' } } : {})], real: [] as any[] };
  const req = () => ({ ...baseReq, optionalFields: opts.optional ?? [], diagnosticProgress: progressOf(rdFields, S.meetings.some((m: any) => m.document)) });
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const u = String(url);
    const method = init?.method ?? 'GET';
    if (u.endsWith('/move')) {
      const body = JSON.parse(String(init?.body));
      if (body.dryRun) return json({ dryRun: true, ...req() });
      S.real.push(body);
      return json({ id: 'c1', phaseId: 't' });
    }
    if (u.endsWith('/meetings') && method === 'GET') return json({ closed: false, meetings: S.meetings });
    if (u.endsWith('/document') && method === 'POST') { S.meetings = [heldMeeting({ document: { fileName: 'diagnostico.pdf' } })]; return json({ ok: true }, 201); }
    if (u === '/api/units') return json([]);
    return json({ attachment: null });
  });
  vi.stubGlobal('fetch', fetchMock);
  return S;
}

const card: any = { id: 'c1', title: 'Projeto X', phaseId: 's', values: [], activities: [] };
const rdSource = { id: 's', name: 'Diagnóstico', order: 1, stageType: 'RD', fields: [], cards: [] };
const rpSource = { id: 's', name: 'Proposta', order: 2, stageType: 'RP', fields: [], cards: [] };
const target: any = { id: 't', name: 'Proposta', order: 3, stageType: 'RP', isFinal: false, fields: [], cards: [] };
const outraTarget: any = { id: 't', name: 'Contrato', order: 3, stageType: 'OUTRA', isFinal: false, fields: [], cards: [] };
const show = (source: any, to: any, cardExtra: object = {}) => {
  const onSuccess = vi.fn();
  render(<PhaseTransitionModal card={{ ...card, ...cardExtra }} sourcePhase={source} targetPhase={to} onClose={() => { }} onSuccess={onSuccess} />);
  return { onSuccess };
};
const button = () => screen.getByRole('button', { name: /Salvar e mover/ }) as HTMLButtonElement;
const pendencyText = async () => (await screen.findByRole('heading', { name: 'Pendências para avançar' })).parentElement!.textContent ?? '';
const noPendencies = () => expect(screen.queryByRole('heading', { name: 'Pendências para avançar' })).toBeNull();
const attach = async () => fireEvent.change(await screen.findByLabelText(/Enviar documento do diagnóstico/), { target: { files: [new File(['%PDF-1.4'], 'diagnostico.pdf', { type: 'application/pdf' })] } });

const PATHS = [
  { name: 'Etapa RD', source: rdSource, to: target, cardExtra: {}, extra: (f: any[]) => ({ optional: f }) },
  { name: 'Card criado direto na RP (sem mudar a Etapa)', source: rpSource, to: outraTarget, cardExtra: { createdDirectlyInRp: true }, extra: () => ({}) },
];

describe.each(PATHS)('diagnóstico por documento quando a Etapa de RD NÃO tem "Conclusão do diagnóstico" (D-69a): $name', ({ source, to, cardExtra, extra }) => {
  // A Etapa tem outro campo, mas não o de conclusão: ele não satisfaz o servidor e não é oferecido como diagnóstico.
  const rdFields = [otherField];

  it('orienta anexar o documento à reunião RD, lista a pendência em texto, não oferece campo de texto e mantém o botão desabilitado', async () => {
    server(rdFields);
    show(source, to, cardExtra);
    const text = await pendencyText();
    expect(text).toMatch(/Registrar o diagnóstico: anexe o documento a uma reunião RD/);
    expect(screen.getAllByText(GUIDANCE)).toHaveLength(1);
    expect(screen.getByTestId('diagnostic-document-guidance').textContent).toMatch(/não tem o campo “Conclusão do diagnóstico”/);
    expect(screen.queryByLabelText(/Conclusão do diagnóstico/)).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Registro do diagnóstico' })).toBeNull();
    expect(button().disabled).toBe(true);
  });

  it('preencher outro campo da Etapa não satisfaz; o documento da reunião RD satisfaz, libera o botão e some a orientação', async () => {
    const S = server(rdFields, extra(rdFields));
    const { onSuccess } = show(source, to, cardExtra);
    await pendencyText();
    const other = screen.queryByLabelText(/Necessidade do cliente/);
    if (other) fireEvent.change(other, { target: { value: 'Algo' } });
    expect(button().disabled).toBe(true);
    await attach();
    await waitFor(() => expect(button().disabled).toBe(false));
    noPendencies();
    expect(screen.queryByText(GUIDANCE)).toBeNull();
    fireEvent.click(button());
    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(S.real).toHaveLength(1);
    expect(S.real[0].targetPhaseId).toBe('t');
  });

  it('sem nenhum campo na Etapa (NO_FIELDS) a orientação é a mesma e não há campo de texto', async () => {
    server([]);
    show(source, to, cardExtra);
    expect(await pendencyText()).toMatch(/não tem campo de texto configurado/);
    expect(screen.getAllByText(GUIDANCE)).toHaveLength(1);
    expect(screen.queryByRole('textbox', { name: /diagnóstico/i })).toBeNull();
  });

  it('documento já anexado: não há pendência nem orientação (nada duplicado)', async () => {
    server(rdFields, { ...extra(rdFields), withDocument: true });
    show(source, to, cardExtra);
    await screen.findByLabelText(/Substituir documento do diagnóstico/);
    await waitFor(() => expect(button().disabled).toBe(false));
    noPendencies();
    expect(screen.queryByText(GUIDANCE)).toBeNull();
    expect(screen.queryByTestId('diagnostic-document-guidance')).toBeNull();
  });
});

describe.each(PATHS)('diagnóstico por texto OU documento quando a Etapa de RD TEM "Conclusão do diagnóstico" (D-69b): $name', ({ source, to, cardExtra, extra }) => {
  const rdFields = () => [conclusion(false)];

  it('oferece o campo de texto, sem a orientação de "campo ausente", e escrever a conclusão satisfaz a pendência', async () => {
    const S = server(rdFields(), extra(rdFields()));
    const { onSuccess } = show(source, to, cardExtra);
    expect(await pendencyText()).toMatch(/Registrar o diagnóstico: escreva a conclusão em "Diagnóstico" ou anexe o documento a uma reunião RD/);
    expect(screen.queryByTestId('diagnostic-document-guidance')).toBeNull();
    expect(button().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/Conclusão do diagnóstico/), { target: { value: 'Cliente precisa de integração.' } });
    noPendencies();
    expect(button().disabled).toBe(false);
    fireEvent.click(button());
    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(S.real[0].fieldValues).toEqual({ dc: 'Cliente precisa de integração.' });
  });

  it('texto só com espaços não satisfaz', async () => {
    server(rdFields(), extra(rdFields()));
    show(source, to, cardExtra);
    await pendencyText();
    fireEvent.change(screen.getByLabelText(/Conclusão do diagnóstico/), { target: { value: '   \n  ' } });
    expect(await pendencyText()).toMatch(/Registrar o diagnóstico/);
    expect(button().disabled).toBe(true);
  });

  it('o documento da reunião RD também satisfaz, sem escrever o texto', async () => {
    const S = server(rdFields(), extra(rdFields()));
    show(source, to, cardExtra);
    await pendencyText();
    await attach();
    await waitFor(() => expect(button().disabled).toBe(false));
    noPendencies();
    expect(S.meetings[0].document.fileName).toBe('diagnostico.pdf');
    expect((screen.queryByLabelText(/Conclusão do diagnóstico/) as HTMLTextAreaElement | null)?.value ?? '').toBe('');
  });
});

describe('diagnóstico em Etapa não classificada (regra antiga preservada)', () => {
  it('qualquer campo do Diagnóstico preenchido ainda satisfaz e a orientação de campo ausente não aparece', async () => {
    server([otherField], { optional: [otherField] });
    show({ ...rdSource, stageType: 'NAO_CLASSIFICADA', name: 'Diagnóstico' }, { ...target, stageType: 'NAO_CLASSIFICADA' });
    await pendencyText();
    expect(screen.queryByTestId('diagnostic-document-guidance')).toBeNull();
    fireEvent.change(screen.getByLabelText(/Necessidade do cliente/), { target: { value: 'Algo' } });
    noPendencies();
  });
});

describe('PDF da proposta na janela (R7.6)', () => {
  it('quando o PDF é obrigatório, informa que a proposta é finalizada pela Diretoria de Projetos', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => (String(url).endsWith('/move')
      ? json({ dryRun: true, ...baseReq, isConclusion: true, attachment: { required: true, present: false }, diagnosticProgress: null })
      : json({ attachment: null }))));
    show(rpSource, { ...target, name: 'Fechado/Ganho', stageType: 'GANHO', isFinal: true });
    expect(await screen.findByText(/finalizada pela Diretoria de Projetos/)).toBeTruthy();
  });
});
