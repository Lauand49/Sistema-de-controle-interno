// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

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

  it('com anexo: abre em nova aba, baixa e oferece adicionar versão somente a quem edita', async () => {
    stub(META);
    render(<CardAttachmentSection cardId="c1" canEdit inProposalPhase />);
    const abrir = await screen.findByRole('link', { name: /Abrir/ });
    expect(abrir.getAttribute('href')).toBe('/api/cards/c1/attachment/PROPOSTA');
    expect(abrir.getAttribute('target')).toBe('_blank');
    expect(abrir.getAttribute('rel')).toBe('noopener noreferrer');
    expect(screen.getByRole('link', { name: /Baixar/ }).getAttribute('href')).toBe('/api/cards/c1/attachment/PROPOSTA?download=1');
    expect(screen.getByText('Proposta Acme.pdf')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Anexar nova versão/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Remover/ })).toBeNull();
  });

  it('somente leitura: abrir e baixar sim, substituir/remover não', async () => {
    stub(META);
    render(<CardAttachmentSection cardId="c1" canEdit={false} inProposalPhase />);
    await screen.findByRole('link', { name: /Abrir/ });
    expect(screen.queryByRole('button', { name: /Anexar nova versão|Remover/ })).toBeNull();
  });

  it('erro ao carregar mostra mensagem e permite tentar de novo', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 500 })));
    render(<CardAttachmentSection cardId="c1" canEdit inProposalPhase />);
    await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy());
    expect(screen.getByRole('button', { name: /Tentar novamente/ })).toBeTruthy();
  });
});

describe('CardAttachmentSection com leitura por IA', () => {
  const route = (extract: () => Response) =>
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) =>
        String(url).endsWith('/extract') && init?.method === 'POST'
          ? extract()
          : new Response(JSON.stringify({ attachment: META }), { status: 200 }),
      ),
    );

  it('"Preencher com IA" entrega as sugestões ao pai e avisa que nada foi salvo', async () => {
    route(() => new Response(JSON.stringify({ status: 'ok', validityHint: null, suggestions: [
      { key: 'valor', fieldId: 'f1', value: '10', status: 'FOUND' },
      { key: 'envio', fieldId: 'f2', value: null, status: 'NOT_FOUND' },
    ] }), { status: 200 }));
    const onSuggestions = vi.fn();
    render(<CardAttachmentSection cardId="c1" canEdit inProposalPhase onSuggestions={onSuggestions} />);
    fireEvent.click(await screen.findByRole('button', { name: /Preencher com IA/ }));
    await waitFor(() => expect(onSuggestions).toHaveBeenCalledTimes(1));
    expect(onSuggestions.mock.calls[0][0]).toHaveLength(2);
    expect((await screen.findByRole('status')).textContent).toMatch(/sugeriu 1 de 2 campos.*nada foi salvo/);
  });

  it('IA indisponível: mostra a mensagem, mantém o PDF e não chama o pai', async () => {
    route(() => new Response(JSON.stringify({ status: 'unavailable', reason: 'COTA', message: 'O limite mensal de uso da IA foi atingido. Preencha manualmente.' }), { status: 200 }));
    const onSuggestions = vi.fn();
    render(<CardAttachmentSection cardId="c1" canEdit inProposalPhase onSuggestions={onSuggestions} />);
    fireEvent.click(await screen.findByRole('button', { name: /Preencher com IA/ }));
    expect((await screen.findByRole('status')).textContent).toMatch(/limite mensal/);
    expect(onSuggestions).not.toHaveBeenCalled();
    expect(screen.getByText('Proposta Acme.pdf')).toBeTruthy();
  });

  it('sem onSuggestions o botão de IA não existe; somente leitura também não', async () => {
    stub(META);
    const { rerender } = render(<CardAttachmentSection cardId="c1" canEdit inProposalPhase />);
    await screen.findByRole('link', { name: /Abrir/ });
    expect(screen.queryByRole('button', { name: /Preencher com IA/ })).toBeNull();
    rerender(<CardAttachmentSection cardId="c1" canEdit={false} inProposalPhase onSuggestions={() => {}} />);
    expect(screen.queryByRole('button', { name: /Preencher com IA/ })).toBeNull();
  });
});
