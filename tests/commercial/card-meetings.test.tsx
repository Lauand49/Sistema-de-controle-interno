// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
import { CardMeetings } from '@/components/commercial/CardMeetings';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
type Row = { id: string; type: 'RD' | 'RP'; scheduledAt: string | null; heldAt: string | null; notes: string | null; document: { fileName: string } | null };
const rd = (extra: Partial<Row> = {}): Row => ({ id: 'm1', type: 'RD', scheduledAt: '2026-10-05T17:30:00.000Z', heldAt: null, notes: null, document: null, ...extra });

function setup(props: { stageType: string; createdDirectlyInRp?: boolean; canEdit?: boolean }, state: { meetings?: Row[]; closed?: boolean; respond?: (url: string, init?: RequestInit) => Response | undefined } = {}) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const custom = state.respond?.(String(url), init);
    if (custom) return custom;
    if (!init?.method || init.method === 'GET') return new Response(JSON.stringify({ closed: !!state.closed, meetings: state.meetings ?? [] }), { status: 200 });
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  });
  vi.stubGlobal('fetch', fetchMock);
  const onChanged = vi.fn();
  render(<CardMeetings cardId="c1" canEdit={props.canEdit ?? true} stageType={props.stageType} createdDirectlyInRp={props.createdDirectlyInRp} onChanged={onChanged} />);
  const writes = () => fetchMock.mock.calls.filter(([, i]) => i && (i as RequestInit).method && (i as RequestInit).method !== 'GET') as unknown as [string, RequestInit][];
  return { fetchMock, onChanged, writes };
}
const typeValues = () => Array.from((screen.getByLabelText('Tipo de reunião') as HTMLSelectElement).options).map((o) => o.value);
const actionValues = () => Array.from((screen.getByLabelText('Ação') as HTMLSelectElement).options).map((o) => o.value);

describe('CardMeetings: combinações por Etapa (meetingWindow)', () => {
  it('Reunião marcada oferece RD e RP, só para agendar (meetingWindow)', async () => {
    setup({ stageType: 'REUNIAO_MARCADA' });
    await screen.findByLabelText('Tipo de reunião');
    expect(typeValues()).toEqual(['RD', 'RP']);
    expect(actionValues()).toEqual(['scheduled']);
    fireEvent.change(screen.getByLabelText('Tipo de reunião'), { target: { value: 'RP' } });
    expect(actionValues()).toEqual(['scheduled']);
  });
  it('RD oferece RD (agendar e realizar) e RP (só agendar)', async () => {
    setup({ stageType: 'RD' });
    await screen.findByLabelText('Tipo de reunião');
    expect(typeValues()).toEqual(['RD', 'RP']);
    expect(actionValues()).toEqual(['scheduled', 'held']);
    fireEvent.change(screen.getByLabelText('Tipo de reunião'), { target: { value: 'RP' } });
    expect(actionValues()).toEqual(['scheduled']);
  });
  it('RP de Card normal oferece só RP; Card criado direto na RP também registra a RD ali', async () => {
    setup({ stageType: 'RP' });
    await screen.findByLabelText('Tipo de reunião');
    expect(typeValues()).toEqual(['RP']);
    cleanup();
    setup({ stageType: 'RP', createdDirectlyInRp: true });
    await screen.findByLabelText('Tipo de reunião');
    expect(typeValues()).toEqual(['RD', 'RP']);
    expect(actionValues()).toEqual(['scheduled', 'held']);
  });
  it('Etapa sem reunião, sem permissão ou depois do Fechamento: sem formulário', async () => {
    setup({ stageType: 'OUTRA' });
    await screen.findByText('Nenhuma reunião registrada.');
    expect(screen.queryByLabelText('Tipo de reunião')).toBeNull();
    cleanup();
    setup({ stageType: 'RD', canEdit: false });
    await screen.findByText('Nenhuma reunião registrada.');
    expect(screen.queryByLabelText('Tipo de reunião')).toBeNull();
    cleanup();
    setup({ stageType: 'GANHO' }, { closed: true });
    await screen.findByText('Nenhuma reunião registrada.');
    expect(screen.queryByLabelText('Tipo de reunião')).toBeNull();
  });
});

describe('CardMeetings: agendar e registrar', () => {
  it('agendar envia só `scheduled`, mostra a dica de formato e não muda a Etapa (nenhuma chamada de move)', async () => {
    const { writes, fetchMock, onChanged } = setup({ stageType: 'REUNIAO_MARCADA' });
    await screen.findByLabelText('Tipo de reunião');
    expect(screen.getByText(/HH:mm/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Data da reunião'), { target: { value: '2026-10-05' } });
    fireEvent.change(screen.getByLabelText('Horário da reunião'), { target: { value: '14:30' } });
    fireEvent.click(screen.getByRole('button', { name: 'Agendar' }));
    await waitFor(() => expect(writes().length).toBe(1));
    expect(writes()[0][0]).toBe('/api/cards/c1/meetings');
    expect(JSON.parse(String(writes()[0][1].body))).toEqual({ type: 'RD', scheduled: { date: '2026-10-05', time: '14:30' } });
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/move'))).toBe(false);
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
  });
  it('Card criado direto na RP registra a realização da RD na própria Etapa', async () => {
    const { writes } = setup({ stageType: 'RP', createdDirectlyInRp: true });
    await screen.findByLabelText('Tipo de reunião');
    fireEvent.change(screen.getByLabelText('Ação'), { target: { value: 'held' } });
    fireEvent.change(screen.getByLabelText('Data da reunião'), { target: { value: '2026-10-01' } });
    fireEvent.change(screen.getByLabelText('Horário da reunião'), { target: { value: '09:00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Registrar realização' }));
    await waitFor(() => expect(writes().length).toBe(1));
    expect(JSON.parse(String(writes()[0][1].body))).toEqual({ type: 'RD', held: { date: '2026-10-01', time: '09:00' } });
  });
  it('data ou hora ausente e recusa do servidor (data/hora inválida ou janela) aparecem em role="alert"', async () => {
    const { writes } = setup({ stageType: 'REUNIAO_MARCADA' }, { respond: (_u, init) => init?.method === 'POST' ? new Response(JSON.stringify({ error: 'Data ou horário inválido.' }), { status: 400 }) : undefined });
    await screen.findByLabelText('Tipo de reunião');
    fireEvent.click(screen.getByRole('button', { name: 'Agendar' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/data e o horário/);
    expect(writes()).toEqual([]);
    fireEvent.change(screen.getByLabelText('Data da reunião'), { target: { value: '2026-10-05' } });
    fireEvent.change(screen.getByLabelText('Horário da reunião'), { target: { value: '14:30' } });
    fireEvent.click(screen.getByRole('button', { name: 'Agendar' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Data ou horário inválido.'));
  });
  it('lista tipo, marcada, realizada e anotações; "realizada agora" só aparece se a janela permitir', async () => {
    setup({ stageType: 'REUNIAO_MARCADA' }, { meetings: [rd({ notes: 'Levar contrato' })] });
    const item = (await screen.findByText(/Reunião de diagnóstico \(RD\)/)).closest('li')!;
    expect(within(item).getByText('05/10/2026 às 14:30')).toBeTruthy();
    expect((within(item).getByLabelText('Anotações') as HTMLTextAreaElement).value).toBe('Levar contrato');
    expect(within(item).queryByRole('button', { name: /realizada agora/ })).toBeNull();
    cleanup();
    setup({ stageType: 'RD' }, { meetings: [rd()] });
    expect(await screen.findByRole('button', { name: /realizada agora/ })).toBeTruthy();
  });
});

describe('CardMeetings: documento da RD', () => {
  const held = rd({ heldAt: '2026-10-05T17:30:00.000Z' });
  const pdf = (size = 10) => new File([new Uint8Array(size)], 'diag.pdf', { type: 'application/pdf' });
  it('envia o primeiro documento e substitui o existente (POST multipart)', async () => {
    const { writes } = setup({ stageType: 'RD' }, { meetings: [held] });
    fireEvent.change(await screen.findByLabelText(/Enviar documento do diagnóstico/), { target: { files: [pdf()] } });
    await waitFor(() => expect(writes().length).toBe(1));
    expect(writes()[0][0]).toBe('/api/cards/c1/meetings/m1/document');
    expect(writes()[0][1].body).toBeInstanceOf(FormData);
    cleanup();
    const second = setup({ stageType: 'RD' }, { meetings: [{ ...held, document: { fileName: 'antigo.pdf' } }] });
    expect(await screen.findByText('antigo.pdf')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Baixar documento' }).getAttribute('href')).toBe('/api/cards/c1/meetings/m1/document?download=1');
    fireEvent.change(screen.getByLabelText(/Substituir documento do diagnóstico/), { target: { files: [pdf()] } });
    await waitFor(() => expect(second.writes().length).toBe(1));
  });
  it('recusa arquivo grande ou de formato não aceito antes de enviar', async () => {
    const { writes } = setup({ stageType: 'RD' }, { meetings: [held] });
    const input = await screen.findByLabelText(/Enviar documento do diagnóstico/);
    fireEvent.change(input, { target: { files: [pdf(10 * 1024 * 1024 + 1)] } });
    expect((await screen.findByRole('alert')).textContent).toMatch(/10 MB/);
    fireEvent.change(input, { target: { files: [new File(['x'], 'a.exe', { type: 'application/x-msdownload' })] } });
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/Formato não aceito/));
    expect(writes()).toEqual([]);
  });
  it('depois do Fechamento não há enviar/substituir/remover e a orientação aparece', async () => {
    setup({ stageType: 'GANHO' }, { closed: true, meetings: [{ ...held, document: { fileName: 'antigo.pdf' } }] });
    await screen.findByText('antigo.pdf');
    expect(screen.queryByLabelText(/Substituir documento/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Remover documento' })).toBeNull();
    expect(screen.getByText(/MEETING_DOCUMENT_LOCKED/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Baixar documento' })).toBeTruthy();
  });
  it('409 do servidor ao substituir mostra a orientação de bloqueio em role="alert"', async () => {
    setup({ stageType: 'RD' }, { meetings: [held], respond: (u, init) => init?.method === 'POST' && u.endsWith('/document') ? new Response(JSON.stringify({ error: 'x', code: 'MEETING_DOCUMENT_LOCKED' }), { status: 409 }) : undefined });
    fireEvent.change(await screen.findByLabelText(/Enviar documento do diagnóstico/), { target: { files: [pdf()] } });
    expect((await screen.findByRole('alert')).textContent).toMatch(/bloqueado depois do Fechamento/);
  });
});

describe('CardMeetings: ocultar após o Fechamento', () => {
  it('antes do Fechamento não há "Ocultar reunião"', async () => {
    setup({ stageType: 'RD' }, { meetings: [rd()] });
    await screen.findByText(/Reunião de diagnóstico \(RD\)/);
    expect(screen.queryByRole('button', { name: 'Ocultar reunião' })).toBeNull();
  });
  it('exige justificativa, avisa que o registro continua no histórico e envia a justificativa', async () => {
    const { writes } = setup({ stageType: 'GANHO' }, { closed: true, meetings: [rd()] });
    fireEvent.click(await screen.findByRole('button', { name: 'Ocultar reunião' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/continuam no histórico/)).toBeTruthy();
    const confirm = within(dialog).getByRole('button', { name: 'Ocultar reunião' }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText(/Justificativa obrigatória/), { target: { value: '  Duplicada  ' } });
    expect(confirm.disabled).toBe(false);
    fireEvent.click(confirm);
    await waitFor(() => expect(writes().length).toBe(1));
    expect(writes()[0][0]).toBe('/api/cards/c1/meetings/m1/hide');
    expect(JSON.parse(String(writes()[0][1].body))).toEqual({ justification: 'Duplicada' });
  });
  it('recusa do servidor aparece no modal em role="alert"', async () => {
    setup({ stageType: 'GANHO' }, { closed: true, meetings: [rd()], respond: (u) => u.endsWith('/hide') ? new Response(JSON.stringify({ error: 'A justificativa é obrigatória.' }), { status: 400 }) : undefined });
    fireEvent.click(await screen.findByRole('button', { name: 'Ocultar reunião' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/Justificativa obrigatória/), { target: { value: 'x' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ocultar reunião' }));
    await waitFor(() => expect(within(dialog).getByRole('alert').textContent).toBe('A justificativa é obrigatória.'));
  });
});
