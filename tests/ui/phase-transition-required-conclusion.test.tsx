// @vitest-environment jsdom
// R5.1 a R5.3, D-22: "Conclusão do diagnóstico" configurado como OBRIGATÓRIO na RD. O documento de reunião RD dispensa o texto
// (a interface espelha o servidor: `computeTransition` não lista o campo como pendente) e nada aparece em duplicidade.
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
const field = (id: string, name: string, label: string, required = true) => ({ id, name, label, type: 'TEXTAREA', required, options: null, order: 0, phaseId: 'rd' });
const CONC = field('dc', COMMERCIAL_CONFIG.fields.diagnosticConclusions, 'Conclusão do diagnóstico');
const NEED = field('need', 'client_need', 'Necessidade do cliente');
const heldMeeting = (extra: object = {}) => ({ id: 'm1', type: 'RD', scheduledAt: '2026-10-01T12:00:00.000Z', heldAt: '2026-10-01T12:30:00.000Z', notes: null, document: null, ...extra });
const progressOf = (fields: any[], satisfied: boolean) => ({ phaseName: 'Diagnóstico', satisfied, reason: satisfied ? null : 'NONE_FILLED', fields });

/**
 * Servidor simulado com o comportamento do gate real: o campo de conclusão obrigatório só entra em `missingFields`
 * quando o diagnóstico não está atendido (os campos exigidos e o progresso continuam sendo enviados).
 */
function server(opts: { required: any[]; progressFields: any[]; withDocument?: boolean; legacySatisfied?: boolean }) {
  const S: any = { meetings: [heldMeeting(opts.withDocument ? { document: { fileName: 'd.pdf' } } : {})], real: [] as any[] };
  const req = () => ({
    message: 'x', ready: false, isConclusion: false, requiredFields: opts.required, optionalFields: [], attachment: { required: false, present: false },
    missingFields: [], pricingFinalPrice: null,
    diagnosticProgress: progressOf(opts.progressFields, opts.legacySatisfied ?? S.meetings.some((m: any) => m.document)),
  });
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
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
  }));
  return S;
}

const card: any = { id: 'c1', title: 'Projeto X', phaseId: 's', values: [], activities: [] };
const rdSource = { id: 's', name: 'Diagnóstico', order: 1, stageType: 'RD', fields: [], cards: [] };
const legacySource = { ...rdSource, stageType: 'NAO_CLASSIFICADA' };
const target: any = { id: 't', name: 'Proposta', order: 3, stageType: 'RP', isFinal: false, fields: [], cards: [] };
const show = (source: any, to: any = target, cardExtra: object = {}) => {
  const onSuccess = vi.fn();
  render(<PhaseTransitionModal card={{ ...card, ...cardExtra }} sourcePhase={source} targetPhase={to} onClose={() => { }} onSuccess={onSuccess} />);
  return { onSuccess };
};
const button = () => screen.getByRole('button', { name: /Salvar e mover/ }) as HTMLButtonElement;
const pendencies = async () => ((await screen.findByRole('heading', { name: 'Pendências para avançar' })).parentElement!.querySelectorAll('li'));
const noPendencies = () => expect(screen.queryByRole('heading', { name: 'Pendências para avançar' })).toBeNull();
const attach = async () => fireEvent.change(await screen.findByLabelText(/Enviar documento do diagnóstico/), { target: { files: [new File(['%PDF-1.4'], 'diagnostico.pdf', { type: 'application/pdf' })] } });
const conclusionBox = () => screen.getByLabelText(/Conclusão do diagnóstico/) as HTMLTextAreaElement;

describe('RD com "Conclusão do diagnóstico" obrigatória', () => {
  it('sem texto e sem documento: uma só pendência de diagnóstico (escrever OU anexar), campo marcado e botão desabilitado', async () => {
    server({ required: [CONC], progressFields: [CONC] });
    show(rdSource);
    const items = await pendencies();
    expect(items).toHaveLength(1);
    expect(items[0].textContent).toMatch(/Registrar o diagnóstico: escreva a conclusão em "Diagnóstico" ou anexe o documento a uma reunião RD/);
    expect(screen.queryByText(/Preencher o campo obrigatório "Conclusão do diagnóstico"/)).toBeNull();
    expect(screen.getByText(/1 pendentes/)).toBeTruthy();
    expect(screen.getByText('Preenchimento necessário')).toBeTruthy();
    expect(button().disabled).toBe(true);
  });

  it('só o documento da reunião RD: sem pendências, campo não marcado, botão habilitado e nada de texto enviado', async () => {
    const S = server({ required: [CONC], progressFields: [CONC] });
    const { onSuccess } = show(rdSource);
    await pendencies();
    await attach();
    await waitFor(() => expect(button().disabled).toBe(false));
    noPendencies();
    expect(screen.getByText(/Campos obrigatórios \(completos\)/)).toBeTruthy();
    expect(screen.queryByText('Preenchimento necessário')).toBeNull();
    fireEvent.click(button());
    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(S.real[0].fieldValues).toEqual({});
  });

  it('documento já anexado ao abrir a janela: pronto de imediato', async () => {
    server({ required: [CONC], progressFields: [CONC], withDocument: true });
    show(rdSource);
    await screen.findByLabelText(/Substituir documento do diagnóstico/);
    await waitFor(() => expect(button().disabled).toBe(false));
    noPendencies();
  });

  it('campo só com espaços mais documento: pronto, e o espaço em branco não é enviado', async () => {
    const S = server({ required: [CONC], progressFields: [CONC], withDocument: true });
    const { onSuccess } = show(rdSource);
    await screen.findByLabelText(/Substituir documento do diagnóstico/);
    fireEvent.change(conclusionBox(), { target: { value: '   \n  ' } });
    await waitFor(() => expect(button().disabled).toBe(false));
    noPendencies();
    fireEvent.click(button());
    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(S.real[0].fieldValues).toEqual({});
  });

  it('só o texto (sem documento) também libera', async () => {
    const S = server({ required: [CONC], progressFields: [CONC] });
    const { onSuccess } = show(rdSource);
    await pendencies();
    fireEvent.change(conclusionBox(), { target: { value: 'Cliente precisa de integração.' } });
    noPendencies();
    expect(button().disabled).toBe(false);
    fireEvent.click(button());
    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(S.real[0].fieldValues).toEqual({ dc: 'Cliente precisa de integração.' });
  });

  it('os demais campos obrigatórios da RD continuam exigidos mesmo com o documento', async () => {
    server({ required: [CONC, NEED], progressFields: [CONC, NEED], withDocument: true });
    show(rdSource);
    const items = await pendencies();
    expect([...items].map((li) => li.textContent)).toEqual(['Preencher o campo obrigatório "Necessidade do cliente"']);
    expect(button().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/Necessidade do cliente/), { target: { value: 'Integrar sistemas' } });
    noPendencies();
    expect(button().disabled).toBe(false);
  });
});

describe('Card criado direto na RP, saída da RP, com "Conclusão do diagnóstico" obrigatória na Etapa RD', () => {
  const rpSource = { id: 's', name: 'Proposta', order: 2, stageType: 'RP', fields: [], cards: [] };
  const outra: any = { id: 't', name: 'Contrato', order: 3, stageType: 'OUTRA', isFinal: false, fields: [], cards: [] };

  it('sem documento e sem texto: uma só pendência; com o documento anexado a reunião RD: libera', async () => {
    server({ required: [], progressFields: [CONC] });
    show(rpSource, outra, { createdDirectlyInRp: true });
    const items = await pendencies();
    expect(items).toHaveLength(1);
    expect(items[0].textContent).toMatch(/Registrar o diagnóstico: escreva a conclusão/);
    expect(button().disabled).toBe(true);
    await attach();
    await waitFor(() => expect(button().disabled).toBe(false));
    noPendencies();
  });
});

describe('Etapa NAO_CLASSIFICADA: regra antiga inalterada', () => {
  it('campo obrigatório em branco continua pendente, mesmo com o diagnóstico atendido por outro campo', async () => {
    server({ required: [CONC, NEED], progressFields: [CONC, NEED], legacySatisfied: true });
    show(legacySource, { ...target, stageType: 'NAO_CLASSIFICADA' });
    const items = await pendencies();
    expect([...items].map((li) => li.textContent)).toEqual([
      'Preencher o campo obrigatório "Conclusão do diagnóstico"',
      'Preencher o campo obrigatório "Necessidade do cliente"',
    ]);
    expect(button().disabled).toBe(true);
  });
});
