// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.mock('next/link', () => ({ default: ({ children, prefetch: _p, ...p }: any) => <a {...p}>{children}</a> }));
import { ReversalModals } from '@/components/commercial/ReversalModals';
import { CommercialHistory } from '@/components/commercial/CommercialHistory';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const phases: any[] = [
  { id: 'a', name: 'Diagnóstico', order: 1, stageType: 'RD', isFinal: false },
  { id: 'b', name: 'Etapa livre', order: 2, stageType: 'NAO_CLASSIFICADA', isFinal: false },
  { id: 'w', name: 'Ganho', order: 3, stageType: 'GANHO', isFinal: true },
];

function setup(mode: 'reopen' | 'cancel', response?: Response) {
  const fetchMock = vi.fn(async () => response ?? new Response('{}'));
  vi.stubGlobal('fetch', fetchMock);
  const onClose = vi.fn();
  const onDone = vi.fn();
  render(<ReversalModals mode={mode} cardId="c1" phases={phases} stageType="GANHO" unitCode="NEGOCIOS" canClassify={false} onClose={onClose} onDone={onDone} />);
  return { fetchMock, onClose, onDone };
}
const type = (text: string) => fireEvent.change(screen.getByRole('textbox'), { target: { value: text } });

describe('ReversalModals', () => {
  it('justificativa vazia ou só com espaços é recusada no cliente', async () => {
    const { fetchMock } = setup('cancel');
    type('   ');
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar cancelamento' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/justificativa/i);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('limite de 1.000 caracteres no campo', () => {
    setup('cancel');
    expect(screen.getByRole('textbox').getAttribute('maxlength')).toBe('1000');
  });

  it('Reabrir exige a Etapa e desabilita Etapa sem classificação', async () => {
    const { fetchMock } = setup('reopen');
    expect((screen.getByRole('option', { name: /Etapa livre/ }) as HTMLOptionElement).disabled).toBe(true);
    expect((screen.getByRole('option', { name: 'Diagnóstico' }) as HTMLOptionElement).disabled).toBe(false);
    type('Cliente voltou.');
    fireEvent.click(screen.getByRole('button', { name: 'Reabrir Card' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/Etapa/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('defaultPhaseId pré-seleciona a Etapa de destino permitida e ignora a bloqueada', () => {
    vi.stubGlobal('fetch', vi.fn());
    const { unmount } = render(<ReversalModals mode="reopen" cardId="c1" phases={phases} stageType="GANHO" unitCode="NEGOCIOS" canClassify={false} defaultPhaseId="a" onClose={() => { }} onDone={() => { }} />);
    expect((screen.getByRole('combobox') as HTMLSelectElement).value).toBe('a');
    unmount();
    render(<ReversalModals mode="reopen" cardId="c1" phases={phases} stageType="GANHO" unitCode="NEGOCIOS" canClassify={false} defaultPhaseId="b" onClose={() => { }} onDone={() => { }} />);
    expect((screen.getByRole('combobox') as HTMLSelectElement).value).toBe('');
  });

  it('Esc fecha o diálogo', () => {
    const { onClose } = setup('cancel');
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });

  it('sucesso envia a justificativa aparada e chama onDone', async () => {
    const { fetchMock, onDone } = setup('cancel', new Response(JSON.stringify({ success: true })));
    type('  Cliente desistiu.  ');
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar cancelamento' }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    const [url, init] = fetchMock.mock.calls[0] as any;
    expect(url).toBe('/api/cards/c1/cancel');
    expect(JSON.parse(init.body)).toEqual({ justification: 'Cliente desistiu.' });
  });

  it('PROJECT_NOT_REVERSIBLE orienta cancelar a execução, com link do projeto quando vem o id', async () => {
    setup('cancel', new Response(JSON.stringify({ error: 'O Projeto já começou.', code: 'PROJECT_NOT_REVERSIBLE', projectId: 'p9' }), { status: 422 }));
    type('Motivo');
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar cancelamento' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(/Cancele a execução na tela do projeto/);
    expect(screen.getByRole('link', { name: /Abrir o projeto/ }).getAttribute('href')).toBe('/projetos/p9');
  });

  it('PROJECT_NOT_REVERSIBLE sem id aponta para a lista de projetos', async () => {
    setup('cancel', new Response(JSON.stringify({ error: 'x', code: 'PROJECT_NOT_REVERSIBLE' }), { status: 422 }));
    type('Motivo');
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar cancelamento' }));
    await screen.findByRole('alert');
    expect(screen.getByRole('link', { name: /Abrir o projeto/ }).getAttribute('href')).toBe('/projetos');
  });

  it('LEGACY_WON_CARD mostra mensagem própria', async () => {
    setup('cancel', new Response(JSON.stringify({ error: 'x', code: 'LEGACY_WON_CARD' }), { status: 409 }));
    type('Motivo');
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar cancelamento' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/Card antigo em Ganho/);
  });
});

const ev = (over: any) => ({ id: 'x', type: 'CLOSED_WON', occurredAt: '2026-03-02T15:00:00Z', actorName: 'Ana', fromPhase: null, toPhase: null, valueBefore: null, valueAfter: null, justification: null, ...over });

describe('CommercialHistory', () => {
  it('ordena cronologicamente, com rótulos, autor e valores antes e depois', () => {
    render(<CommercialHistory events={[
      ev({ id: '2', type: 'VALUE_ADJUSTED', occurredAt: '2026-03-05T12:00:00Z', valueBefore: '1000.00', valueAfter: '1234.50', justification: 'Negociado' }),
      ev({ id: '1', type: 'CLOSED_WON' }),
    ]} />);
    const items = screen.getAllByRole('listitem');
    expect(items[0].textContent).toMatch(/Fechamento comercial/);
    expect(items[1].textContent).toMatch(/Valor ajustado/);
    expect(items[1].textContent).toMatch(/R\$\s1\.000,00 → R\$\s1\.234,50/);
    expect(items[1].textContent).toMatch(/Justificativa: Negociado/);
    expect(items[1].textContent).toMatch(/Ana/);
  });

  it('MEETING_HIDDEN mostra justificativa e dados da reunião', () => {
    render(<CommercialHistory events={[ev({ type: 'MEETING_HIDDEN', justification: 'Marcada por engano', meeting: { meetingId: 'm', type: 'RD', scheduledAt: '2026-03-01T13:00:00Z', heldAt: null, hadDocument: true } })]} />);
    const text = screen.getByRole('listitem').textContent!;
    expect(text).toMatch(/Reunião ocultada/);
    expect(text).toMatch(/Marcada por engano/);
    expect(text).toMatch(/RD/);
    expect(text).toMatch(/realizada: —/);
    expect(text).toMatch(/tinha documento/);
  });

  it('marca cancelado e legado; lista vazia mostra aviso', () => {
    const { rerender } = render(<CommercialHistory events={[ev({})]} cancelled />);
    expect(screen.getByText('Card cancelado')).toBeTruthy();
    rerender(<CommercialHistory events={[]} legacyWon />);
    expect(screen.getByText('Card legado')).toBeTruthy();
    expect(screen.getByText(/sem eventos comerciais registrados/)).toBeTruthy();
    rerender(<CommercialHistory events={[]} />);
    expect(screen.getByText('Nenhum evento comercial registrado.')).toBeTruthy();
  });
});
