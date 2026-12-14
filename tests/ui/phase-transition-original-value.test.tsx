// @vitest-environment jsdom
/** Valor original da proposta digitado na própria janela de movimentação (R7.9, R2.2). */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('next/link', () => ({ default: ({ children, prefetch: _p, ...p }: any) => <a {...p}>{children}</a> }));
vi.mock('@/contexts/ProfileContext', () => ({ useProfile: () => ({ currentProfile: { id: 'u1', status: 'ATIVO', globalRole: null, departmentCode: null, departmentRole: null, sectors: [], org: { projectAuthority: true } } }) }));
import { PhaseTransitionModal } from '@/components/modals/PhaseTransitionModal';
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const source: any = { id: 's', name: 'Proposta', order: 2, stageType: 'RP', fields: [], cards: [] };
const target: any = { id: 't', name: 'Contrato', order: 3, stageType: 'OUTRA', isFinal: false, fields: [], cards: [] };
const card: any = { id: 'c1', title: 'Projeto X', phaseId: 's', values: [], activities: [] };
const pend = { id: '__commercial:original-value', name: 'original-value', label: 'Informar e confirmar o valor original da proposta', type: 'TEXT', required: true };
function server(over: { missing?: any[]; attachment?: boolean; extract?: object } = {}) {
  const real: any[] = [];
  const req = { message: 'x', ready: false, isConclusion: false, requiredFields: [], optionalFields: [], attachment: { required: !!over.attachment, present: !!over.attachment }, diagnosticProgress: null, missingFields: over.missing ?? [], pricingFinalPrice: null };
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const u = String(url);
    if (u.endsWith('/move')) {
      const body = JSON.parse(String(init?.body));
      if (body.dryRun) return json({ dryRun: true, ...req });
      real.push(body);
      return json({ id: 'c1', phaseId: 't' });
    }
    if (u.endsWith('/meetings')) return json({ closed: false, meetings: [] });
    if (u.endsWith('/extract')) return json(over.extract ?? { status: 'unavailable', reason: 'SEM_CHAVE', message: 'indisponível' });
    if (u.endsWith('/commercial')) return json({ events: [], valueHistory: { original: null, current: null, entries: [] }, cancelled: false, legacyWon: false, wonActive: false });
    return json({ attachment: over.attachment ? { id: 'a1', fileName: 'p.pdf', sizeBytes: 1024, createdAt: '2026-11-10T12:00:00Z', uploadedBy: null } : null });
  }));
  return { real };
}
const open = (cardExtra: object = {}, sourceExtra: object = {}) => {
  const onSuccess = vi.fn();
  render(<PhaseTransitionModal card={{ ...card, ...cardExtra }} sourcePhase={{ ...source, ...sourceExtra }} targetPhase={target} onClose={() => { }} onSuccess={onSuccess} />);
  return { onSuccess };
};
const button = () => screen.getByRole('button', { name: /Salvar e mover/ }) as HTMLButtonElement;
describe('PhaseTransitionModal: valor original da proposta (R7.9)', () => {
  it('aparece só quando o servidor sinaliza original-value; botão desabilitado até haver valor válido e envia o valor', async () => {
    const { real } = server({ missing: [pend] });
    const { onSuccess } = open();
    const input = await screen.findByLabelText('Valor original da proposta') as HTMLInputElement;
    expect(button().disabled).toBe(true);
    fireEvent.change(input, { target: { value: '0' } });
    expect(screen.getByText(/Informe um valor maior que zero/).getAttribute('role')).toBe('alert');
    expect(button().disabled).toBe(true);
    fireEvent.change(input, { target: { value: '1500,5' } });
    expect(screen.queryByText(/Informe um valor maior que zero/)).toBeNull();
    expect(button().disabled).toBe(false);
    fireEvent.click(button());
    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(real[0].originalProposalValue).toBe('1500.50');
  });
  it('sem a pendência do servidor, o campo não aparece', async () => {
    server({ missing: [] });
    open();
    await screen.findByText(/Não há nada a preencher/);
    expect(screen.queryByLabelText('Valor original da proposta')).toBeNull();
  });
  it('valor já congelado no Card: não pede e reenvia o valor original', async () => {
    const { real } = server({ missing: [pend] });
    const { onSuccess } = open({ originalProposalValue: '5000.00' });
    await screen.findByText(/Não há nada a preencher|Pendências/);
    expect(screen.queryByLabelText('Valor original da proposta')).toBeNull();
    await waitFor(() => expect(button().disabled).toBe(false));
    fireEvent.click(button());
    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(real[0].originalProposalValue).toBe('5000.00');
  });
  it('origem com o campo "valor proposto": usa o campo existente e não pede duas vezes', async () => {
    server({ missing: [pend] });
    open({}, { fields: [{ id: 'pv', name: 'proposal_value', label: 'Valor proposto (R$)', type: 'CURRENCY', required: true, options: null, order: 0, phaseId: 's' }] });
    await screen.findByRole('heading', { name: 'Pendências para avançar' });
    expect(screen.queryByLabelText('Valor original da proposta')).toBeNull();
  });
  it('sugestão da IA pré-preenche o campo para conferência e só é enviada após confirmar', async () => {
    const { real } = server({
      missing: [pend], attachment: true,
      extract: { status: 'ok', validityHint: null, planSuggestions: [], suggestions: [{ key: 'valor', fieldId: 'pv', value: '8000.00', status: 'FOUND' }] },
    });
    const { onSuccess } = open();
    fireEvent.click(await screen.findByRole('button', { name: /Preencher com IA/ }));
    const input = await screen.findByLabelText('Valor original da proposta') as HTMLInputElement;
    await waitFor(() => expect(input.value).toBe('8.000,00'));
    expect(screen.getByText(/Sugestão da IA a partir do PDF: confira/)).toBeTruthy();
    expect(real).toEqual([]);
    await waitFor(() => expect(button().disabled).toBe(false));
    fireEvent.click(button());
    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(real[0].originalProposalValue).toBe('8000.00');
  });
});
