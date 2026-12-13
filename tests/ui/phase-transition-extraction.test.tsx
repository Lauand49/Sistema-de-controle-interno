// @vitest-environment jsdom
/**
 * Janela de movimentação: leitura do PDF por IA (D-70) e origem das unidades sugeridas (D-72).
 * Etapa de origem sem classificação não oferece a leitura e orienta; classificada como RP oferece e leva o
 * `suggestionRef` da extração até o PATCH do plano.
 */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('next/link', () => ({ default: ({ children, prefetch: _p, ...p }: any) => <a {...p}>{children}</a> }));
vi.mock('@/contexts/ProfileContext', () => ({ useProfile: () => ({ currentProfile: { id: 'u1', status: 'ATIVO', globalRole: null, departmentCode: null, departmentRole: null, sectors: [], org: { projectAuthority: true } } }) }));
import { PhaseTransitionModal } from '@/components/modals/PhaseTransitionModal';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const card: any = { id: 'c1', title: 'Projeto X', phaseId: 's', values: [], activities: [] };
const target: any = { id: 't', name: 'Fechado/Ganho', order: 3, isFinal: true, stageType: 'GANHO', fields: [], cards: [] };
const source = (stageType: string): any => ({ id: 's', name: 'Proposta', order: 2, stageType, fields: [], cards: [] });
const META = { id: 'a1', fileName: 'p.pdf', sizeBytes: 1024, createdAt: '2026-11-10T12:00:00Z', uploadedBy: null };
const REQ = { message: 'x', ready: false, isConclusion: true, requiredFields: [], optionalFields: [], attachment: { required: true, present: true }, diagnosticProgress: null, canClassify: true };

function setup(stageType: string, over: { canClassify?: boolean } = {}) {
  const calls: { method: string; url: string; body?: any }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const u = String(url);
    calls.push({ method, url: u, body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined });
    if (u.includes('/move')) return new Response(JSON.stringify({ dryRun: true, ...REQ, ...over }), { status: 200 });
    if (u.endsWith('/extract')) return new Response(JSON.stringify({ status: 'ok', validityHint: null, suggestions: [], suggestionRef: 'ext-42', planSuggestions: [{ unitCode: 'U3', unitName: 'Unidade Gama', order: 1, evidence: 'equipe de desenvolvimento' }] }), { status: 200 });
    if (u === '/api/units') return new Response(JSON.stringify([{ code: 'U3', name: 'Unidade Gama', type: 'SETOR' }]), { status: 200 });
    if (u.endsWith('/project-plan') && method === 'PATCH') return new Response(JSON.stringify({ confirmed: false, units: 1 }), { status: 200 });
    if (u.endsWith('/project-plan')) return new Response(JSON.stringify({ plan: null }), { status: 200 });
    if (u.endsWith('/commercial')) return new Response(JSON.stringify({ events: [] }), { status: 200 });
    return new Response(JSON.stringify({ attachment: META }), { status: 200 });
  }));
  render(<PhaseTransitionModal card={card} sourcePhase={source(stageType)} targetPhase={target} onClose={() => { }} onSuccess={() => { }} />);
  return calls;
}

describe('PhaseTransitionModal: leitura do PDF por IA só em Etapa RP (D-70)', () => {
  it('Etapa de origem NAO_CLASSIFICADA chamada "Proposta": sem botão de IA, com orientação e link para o funil', async () => {
    const calls = setup('NAO_CLASSIFICADA');
    await screen.findByRole('link', { name: /Abrir/ });
    expect(screen.queryByRole('button', { name: /Preencher com IA/ })).toBeNull();
    expect(screen.getByRole('note').textContent).toMatch(/só funciona em etapa classificada como Reunião de Proposta \(RP\)/);
    expect(screen.getByRole('link', { name: /configuração do funil/ }).getAttribute('href')).toBe('/pipe');
    expect(screen.getByRole('button', { name: /Anexar nova versão/ })).toBeTruthy(); // o anexo segue permitido
    expect(calls.some((c) => c.url.endsWith('/extract'))).toBe(false);
  });

  it('sem permissão para classificar, a orientação manda pedir a quem tem permissão', async () => {
    setup('NAO_CLASSIFICADA', { canClassify: false });
    await screen.findByRole('link', { name: /Abrir/ });
    expect(screen.getByRole('note').textContent).toMatch(/Peça a quem tem permissão/);
    expect(screen.queryByRole('link', { name: /configuração do funil/ })).toBeNull();
  });

  it('Etapa classificada como RP oferece a leitura, sem orientação', async () => {
    setup('RP');
    expect(await screen.findByRole('button', { name: /Preencher com IA/ })).toBeTruthy();
    expect(screen.queryByRole('note')).toBeNull();
  });
});

describe('PhaseTransitionModal: suggestionRef da extração chega ao plano (D-72)', () => {
  it('aplicar a sugestão e salvar o rascunho envia o suggestionRef devolvido pela extração', async () => {
    const calls = setup('RP');
    fireEvent.click(await screen.findByRole('button', { name: /Preencher com IA/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Usar sugestão da IA' }));
    fireEvent.click(screen.getByRole('button', { name: 'Salvar rascunho' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH' && c.url.endsWith('/project-plan'))).toBe(true));
    const patch = calls.find((c) => c.method === 'PATCH' && c.url.endsWith('/project-plan'))!;
    expect(patch.body).toMatchObject({ suggestionRef: 'ext-42', units: [{ unitCode: 'U3', source: 'IA_SUGERIDO' }] });
  });
});
