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
    route(() => new Response(JSON.stringify({
      status: 'ok', validityHint: null, suggestions: [
        { key: 'valor', fieldId: 'f1', value: '10', status: 'FOUND' },
        { key: 'envio', fieldId: 'f2', value: null, status: 'NOT_FOUND' },
      ]
    }), { status: 200 }));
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
    rerender(<CardAttachmentSection cardId="c1" canEdit={false} inProposalPhase onSuggestions={() => { }} />);
    expect(screen.queryByRole('button', { name: /Preencher com IA/ })).toBeNull();
  });
});

describe('CardAttachmentSection: PDF da proposta com histórico de versões', () => {
  const V2 = { ...META, id: 'v2', version: 2, fileName: 'Proposta v2.pdf' };
  const V1 = { ...META, id: 'v1', version: 1, fileName: 'Proposta v1.pdf' };
  const stubVersions = () =>
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ attachment: V2, versions: [V2, V1] }), { status: 200 })));

  it('mostra a versão atual e as anteriores somente para leitura, sem exclusão', async () => {
    stubVersions();
    render(<CardAttachmentSection cardId="c1" canEdit inProposalPhase />);
    expect(await screen.findByText(/Versão 2 \(atual\)/)).toBeTruthy();
    const history = screen.getByLabelText('Versões anteriores da proposta');
    expect(history.textContent).toMatch(/Versão 1 · Proposta v1\.pdf/);
    expect(history.textContent).not.toMatch(/Versão 2/);
    expect(history.querySelector('a[href="/api/cards/c1/attachment/PROPOSTA?version=1"]')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Remover|Excluir|Substituir/ })).toBeNull();
    expect(screen.getByText(/não podem ser excluídas/)).toBeTruthy();
  });

  it('só consulta a rota PROPOSTA: não chama anexos de outra finalidade nem o legado', async () => {
    stubVersions();
    render(<CardAttachmentSection cardId="c1" canEdit inProposalPhase />);
    await screen.findByText(/Versão 2 \(atual\)/);
    const urls = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls.map((c) => String(c[0]));
    expect(urls).toEqual(['/api/cards/c1/attachment/PROPOSTA?meta=1']);
  });

  it('card sem versão (404 da rota) mostra o estado vazio, não erro', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'Este Card ainda não tem PDF da proposta.' }), { status: 404 })));
    render(<CardAttachmentSection cardId="c1" canEdit inProposalPhase />);
    expect(await screen.findByText('Nenhum PDF anexado')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('em ganho vigente oferece nova versão, mas nunca a leitura por IA', async () => {
    stubVersions();
    const onSuggestions = vi.fn();
    render(<CardAttachmentSection cardId="c1" canEdit inProposalPhase={false} inWonStage onSuggestions={onSuggestions} />);
    expect(await screen.findByRole('button', { name: /Anexar nova versão/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Preencher com IA/ })).toBeNull();
    expect(onSuggestions).not.toHaveBeenCalled();
  });

  it('fora da RP e do ganho não oferece anexar nem IA, mesmo com permissão', async () => {
    stubVersions();
    render(<CardAttachmentSection cardId="c1" canEdit inProposalPhase={false} onSuggestions={() => { }} />);
    await screen.findByText(/Versão 2 \(atual\)/);
    expect(screen.queryByRole('button', { name: /Anexar nova versão|Preencher com IA/ })).toBeNull();
  });
});

// D-70: a leitura por IA só vale em Etapa classificada como RP; anexar o PDF segue as regras de sempre.
describe('CardAttachmentSection: leitura por IA em Etapa sem classificação (D-70)', () => {
  const urls = () => (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls.map((c) => `${(c[1] as RequestInit | undefined)?.method ?? 'GET'} ${String(c[0])}`);
  const render_ = (props: Record<string, unknown>) => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ attachment: META }), { status: 200 })));
    return render(<CardAttachmentSection cardId="c1" canEdit inProposalPhase onSuggestions={() => { }} {...props} />);
  };

  it.each([['NAO_CLASSIFICADA'], [null]])('Etapa %s: sem botão de IA, com orientação e sem chamar a rota de leitura', async (stageType) => {
    render_({ stageType, canClassify: true });
    await screen.findByRole('link', { name: /Abrir/ });
    expect(screen.queryByRole('button', { name: /Preencher com IA/ })).toBeNull();
    expect(screen.getByRole('button', { name: /Anexar nova versão/ })).toBeTruthy(); // anexar continua valendo
    expect(screen.getByRole('note').textContent).toMatch(/só funciona em etapa classificada como Reunião de Proposta \(RP\)/);
    expect(urls().some((u) => u.endsWith('/extract'))).toBe(false);
  });

  it('quem pode classificar recebe o link para o funil', async () => {
    render_({ stageType: 'NAO_CLASSIFICADA', canClassify: true });
    const link = await screen.findByRole('link', { name: /Ir para a configuração do funil/ });
    expect(link.getAttribute('href')).toBe('/pipe');
    expect(screen.getByRole('note').textContent).toMatch(/Classifique-a no funil/);
  });

  it('quem não pode classificar é orientado a pedir a quem tem permissão, sem link', async () => {
    render_({ stageType: 'NAO_CLASSIFICADA', canClassify: false });
    await screen.findByRole('link', { name: /Abrir/ });
    expect(screen.getByRole('note').textContent).toMatch(/Peça a quem tem permissão para classificar a etapa/);
    expect(screen.queryByRole('link', { name: /configuração do funil/ })).toBeNull();
  });

  it('sem anexo, o estado vazio também mostra a orientação e ainda oferece anexar; anexar não dispara a leitura', async () => {
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      calls.push(`${init?.method ?? 'GET'} ${url}`);
      if (init?.method === 'POST' && String(url).endsWith('/extract')) return new Response(JSON.stringify({ status: 'ok', suggestions: [], planSuggestions: [], validityHint: null }), { status: 200 });
      if (init?.method === 'POST') return new Response(JSON.stringify({ attachment: META }), { status: 201 });
      return calls.some((c) => c.startsWith('POST')) ? new Response(JSON.stringify({ attachment: META }), { status: 200 }) : new Response(JSON.stringify({ error: 'x' }), { status: 404 });
    }));
    render(<CardAttachmentSection cardId="c1" canEdit inProposalPhase onSuggestions={() => { }} stageType="NAO_CLASSIFICADA" canClassify={false} />);
    expect(await screen.findByRole('button', { name: /Anexar PDF da proposta/ })).toBeTruthy();
    expect(screen.getByRole('note')).toBeTruthy();
    const file = new File(['%PDF-1.7'], 'proposta.pdf', { type: 'application/pdf' });
    fireEvent.change(screen.getByLabelText('Arquivo PDF da proposta'), { target: { files: [file] } });
    await waitFor(() => expect(calls.some((c) => c === 'POST /api/cards/c1/attachment/PROPOSTA')).toBe(true));
    await screen.findByText('Proposta Acme.pdf');
    expect(calls.some((c) => c.endsWith('/extract'))).toBe(false);
  });

  it('Etapa RP: oferece a leitura e não mostra a orientação', async () => {
    render_({ stageType: 'RP', canClassify: true });
    expect(await screen.findByRole('button', { name: /Preencher com IA/ })).toBeTruthy();
    expect(screen.queryByRole('note')).toBeNull();
  });

  it('só sem permissão de edição ou fora da Proposta a orientação não aparece', async () => {
    render_({ stageType: 'NAO_CLASSIFICADA', canEdit: false });
    await screen.findByRole('link', { name: /Abrir/ });
    expect(screen.queryByRole('note')).toBeNull();
  });

  it('entrega o suggestionRef da extração ao pai (D-72); ausente vira null', async () => {
    const answers = [{ status: 'ok', validityHint: null, suggestions: [], planSuggestions: [], suggestionRef: 'ext-9' }, { status: 'ok', validityHint: null, suggestions: [], planSuggestions: [] }];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) =>
      String(url).endsWith('/extract') && init?.method === 'POST' ? new Response(JSON.stringify(answers.shift()), { status: 200 }) : new Response(JSON.stringify({ attachment: META }), { status: 200 })));
    const onSuggestions = vi.fn();
    render(<CardAttachmentSection cardId="c1" canEdit inProposalPhase onSuggestions={onSuggestions} stageType="RP" />);
    const button = await screen.findByRole('button', { name: /Preencher com IA/ });
    fireEvent.click(button);
    await waitFor(() => expect(onSuggestions).toHaveBeenCalledTimes(1));
    expect(onSuggestions.mock.calls[0][3]).toBe('ext-9');
    fireEvent.click(screen.getByRole('button', { name: /Preencher com IA/ }));
    await waitFor(() => expect(onSuggestions).toHaveBeenCalledTimes(2));
    expect(onSuggestions.mock.calls[1][3]).toBeNull();
  });
});
