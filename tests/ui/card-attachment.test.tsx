// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('next/link', () => ({ default: ({ children, prefetch: _p, ...p }: any) => <a {...p}>{children}</a> }));

import { CardAttachmentSection } from '@/components/modals/CardAttachmentSection';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const META = { id: 'a1', fileName: 'Proposta Acme.pdf', sizeBytes: 2048, createdAt: '2026-11-10T12:00:00Z', uploadedBy: { id: 'u', name: 'Ana' } };
const stub = (attachment: unknown) =>
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ attachment }), { status: 200 })));

describe('CardAttachmentSection', () => {
  it('sem anexo, na fase Proposta e com permissão: oferece anexar', async () => {
    stub(null);
    render(<CardAttachmentSection cardId="c1" canEdit inProposalPhase />);
    expect(await screen.findByRole('button', { name: /Anexar PDF da proposta/ })).toBeTruthy();
  });

  it('sem permissão ou fora da Proposta: não oferece anexar', async () => {
    stub(null);
    render(<CardAttachmentSection cardId="c1" canEdit={false} inProposalPhase />);
    await screen.findByText('Nenhum PDF anexado');
    expect(screen.queryByRole('button', { name: /Anexar PDF/ })).toBeNull();
  });

  it('com anexo: abre em nova aba com rel seguro, baixa e mostra substituir/remover só a quem edita', async () => {
    stub(META);
    render(<CardAttachmentSection cardId="c1" canEdit inProposalPhase />);
    const abrir = await screen.findByRole('link', { name: /Abrir/ });
    expect(abrir.getAttribute('href')).toBe('/api/cards/c1/attachment');
    expect(abrir.getAttribute('target')).toBe('_blank');
    expect(abrir.getAttribute('rel')).toBe('noopener noreferrer');
    expect(screen.getByRole('link', { name: /Baixar/ }).getAttribute('href')).toBe('/api/cards/c1/attachment?download=1');
    expect(screen.getByText('Proposta Acme.pdf')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Substituir/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Remover/ })).toBeTruthy();
  });

  it('somente leitura: abrir e baixar sim, substituir/remover não', async () => {
    stub(META);
    render(<CardAttachmentSection cardId="c1" canEdit={false} inProposalPhase />);
    await screen.findByRole('link', { name: /Abrir/ });
    expect(screen.queryByRole('button', { name: /Substituir|Remover/ })).toBeNull();
  });

  it('erro ao carregar mostra mensagem e permite tentar de novo', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 500 })));
    render(<CardAttachmentSection cardId="c1" canEdit inProposalPhase />);
    await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy());
    expect(screen.getByRole('button', { name: /Tentar novamente/ })).toBeTruthy();
  });
});
