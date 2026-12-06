// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';

vi.mock('next/navigation', () => ({ useParams: () => ({ id: 'p1' }) }));
vi.mock('next/link', () => ({ default: ({ children, prefetch: _p, ...p }: any) => <a {...p}>{children}</a> }));
vi.mock('@/components/navigation/SciTecNavbar', () => ({ SciTecNavbar: () => <nav aria-label="Navegação principal" /> }));

import ProjetoDetalhePage from '@/app/projetos/[id]/page';
import type { ProjectDetailDTO, ProjectSummaryDTO } from '@/lib/execucao/types';

const day = { original: '2026-10-01', current: '2026-10-05', effective: '2026-10-05', isLate: false };

const summary: ProjectSummaryDTO = {
  id: 'p1',
  name: 'Site Acme',
  shortDescription: 'Novo site',
  predictedValue: 'R$ 1.500,00',
  proposalPdf: { href: '/api/projects/p1/proposal' },
  status: 'em_andamento',
};

const detail = (over: Partial<ProjectDetailDTO> = {}): ProjectDetailDTO => ({
  ...summary,
  generalDueDate: day,
  responsibleRole: { code: 'DIR_PROJ', name: 'Diretoria de Projetos' },
  pendencies: [],
  events: [{ id: 'e1', type: 'X', description: 'Projeto criado.', createdAt: '2026-10-01T12:00:00.000Z', actorName: 'Ana', capacity: 'OFFICIAL' }],
  stages: [
    {
      id: 's1', unit: { code: 'TEC', name: 'Tecnologia' }, order: 1, status: 'INICIADA', plannedSize: 3, actualSize: null,
      dueDate: day, deliverable: null, team: [{ id: 'u1', name: 'Bia' }],
      authority: {
        status: 'COVERED', label: 'Gerência por cobertura', actingLabel: 'Gerente em exercício por cobertura hierárquica',
        people: [{ id: 'u2', name: 'Caio', officialTitle: 'Vice-presidente', actingLabel: 'Gerente em exercício por cobertura hierárquica' }],
      },
    },
    {
      id: 's2', unit: { code: 'DES', name: 'Design' }, order: 2, status: 'PENDENTE', plannedSize: 2, actualSize: null,
      dueDate: day, deliverable: null, team: [],
      authority: { status: 'UNMANAGED', label: 'Sem gerente', actingLabel: null, people: [] },
    },
  ],
  ...over,
});

const res = (status: number, body: unknown = {}) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('/projetos/[id]', () => {
  it('mostra resumo, etapas, selo com cargo oficial e exercício separados e aviso de UNMANAGED', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => res(200, { summary, detail: detail() })));
    render(<ProjetoDetalhePage />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Site Acme' })).toBeTruthy();
    expect(screen.getByText('Valor previsto')).toBeTruthy();
    expect(screen.getByText(/Não indica faturamento nem pagamento/)).toBeTruthy();
    expect(screen.getByRole('link', { name: /proposta em PDF/i }).getAttribute('href')).toBe('/api/projects/p1/proposal');
    const title = screen.getByText('Vice-presidente').parentElement!;
    const acting = screen.getByText('Gerente em exercício por cobertura hierárquica').parentElement!;
    expect(title.textContent).toContain('Cargo oficial');
    expect(acting.textContent).toContain('Exercício');
    expect(title).not.toBe(acting);
    expect(screen.getByText('Designe um(a) gerente para Design para continuar')).toBeTruthy();
    expect(screen.getByText('Bia')).toBeTruthy();
  });

  it('projeto concluído rotula o valor como concluído e não repete o aviso de gerência', async () => {
    const done = { ...summary, status: 'concluido' as const, predictedValue: 'R$ 0,00' };
    vi.stubGlobal('fetch', vi.fn(async () => res(200, { summary: done, detail: detail({ ...done }) })));
    render(<ProjetoDetalhePage />);
    expect(await screen.findByText('Valor concluído')).toBeTruthy();
    expect(screen.getByText('R$ 0,00')).toBeTruthy();
    expect(screen.queryByText(/Designe um/)).toBeNull();
  });

  it('403 mostra só o resumo, sem seções do detalhe', async () => {
    const fetchMock = vi.fn(async (url: string) =>
      url.endsWith('/summary') ? res(200, { summary }) : res(403, { error: 'Sem permissão' }),
    );
    vi.stubGlobal('fetch', fetchMock);
    render(<ProjetoDetalhePage />);
    expect(await screen.findByText(/apenas o resumo/)).toBeTruthy();
    expect(screen.queryByText('Etapas')).toBeNull();
    expect(screen.queryByText('Histórico')).toBeNull();
  });

  it('503 exibe aviso temporário com nova tentativa', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => res(503, { error: 'x' })));
    render(<ProjetoDetalhePage />);
    expect(await screen.findByText('Indisponível no momento')).toBeTruthy();
    await waitFor(() => expect(screen.getByRole('button', { name: /Tentar novamente/ })).toBeTruthy());
  });
});
