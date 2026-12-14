// @vitest-environment jsdom
/** Tarefa 9.12: StageTypeClassifier (R16.3, R16.4, R17.2). */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast: toastMock }));
import { StageTypeClassifier } from '@/components/commercial/StageTypeClassifier';
import { COMMERCIAL_CONFIG } from '@/lib/commercial/config';
import { STAGE_TYPES } from '@/lib/stage-type';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.clearAllMocks(); });
const phase = (id: string, name: string, stageType?: string) => ({ id, name, pipeId: 'p1', order: 0, isFinal: false, fields: [], cards: [], ...(stageType ? { stageType } : {}) }) as any;
const typeSelect = (name: string) => screen.getByLabelText(`Tipo comercial de ${name}`) as HTMLSelectElement;
function setup(phases: any[], opts: { canEdit?: boolean; response?: () => Response; confirm?: boolean } = {}) {
  const fetchMock = vi.fn(async () => (opts.response ? opts.response() : new Response('{}', { status: 200 })));
  vi.stubGlobal('fetch', fetchMock);
  const confirmMock = vi.fn(() => opts.confirm ?? true);
  vi.stubGlobal('confirm', confirmMock);
  window.confirm = confirmMock as any;
  const onSaved = vi.fn();
  render(<StageTypeClassifier phases={phases} canEdit={opts.canEdit ?? true} onSaved={onSaved} />);
  return { fetchMock, confirmMock, onSaved };
}

describe('StageTypeClassifier', () => {
  it('sugere o tipo pelo nome da etapa e usa os rótulos neutros da configuração', () => {
    setup([phase('a', 'Diagnóstico inicial'), phase('b', 'Proposta enviada'), phase('c', 'Fechado')]);
    expect(typeSelect('Diagnóstico inicial').value).toBe('RD');
    expect(typeSelect('Proposta enviada').value).toBe('RP');
    expect(typeSelect('Fechado').value).toBe('GANHO');
    const labels = Array.from(typeSelect('Fechado').options).map((o) => o.textContent);
    expect(labels).toEqual(STAGE_TYPES.filter((t) => t !== 'NAO_CLASSIFICADA').map((t) => COMMERCIAL_CONFIG.stageLabels[t]));
    expect(screen.getByText(/os nomes e dados existentes não são alterados/)).toBeTruthy();
  });

  it('sem correspondência no nome, a pessoa escolhe o tipo manualmente e o envio usa a escolha', async () => {
    const { fetchMock, onSaved } = setup([phase('x', 'Etapa livre')]);
    expect(Array.from(typeSelect('Etapa livre').options).map((o) => o.value)).not.toContain('NAO_CLASSIFICADA');
    fireEvent.change(typeSelect('Etapa livre'), { target: { value: 'OUTRA' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar tipo' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/pipes/p1/phases/x/stage-type');
    expect(init.method).toBe('PATCH');
    expect(JSON.parse(String(init.body))).toEqual({ stageType: 'OUTRA', confirmed: true });
    expect(toastMock.success).toHaveBeenCalledWith('Etapa classificada como Outra etapa.');
  });

  it('pede confirmação antes de gravar; recusar a confirmação não envia nada', () => {
    const { fetchMock, confirmMock, onSaved } = setup([phase('a', 'Proposta')], { confirm: false });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar tipo' }));
    expect(confirmMock).toHaveBeenCalledWith('Classificar “Proposta” como “Reunião de proposta”?');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(onSaved).not.toHaveBeenCalled();
  });

  it('mostra a mensagem do servidor quando a gravação falha e não avisa sucesso', async () => {
    const { onSaved } = setup([phase('a', 'Proposta')], { response: () => new Response(JSON.stringify({ error: 'Você não pode classificar esta etapa.' }), { status: 403 }) });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar tipo' }));
    await waitFor(() => expect(toastMock.error).toHaveBeenCalledWith('Você não pode classificar esta etapa.'));
    expect(onSaved).not.toHaveBeenCalled();
    expect(toastMock.success).not.toHaveBeenCalled();
  });

  it('sem mensagem do servidor usa o texto padrão em português', async () => {
    setup([phase('a', 'Proposta')], { response: () => new Response('{}', { status: 500 }) });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar tipo' }));
    await waitFor(() => expect(toastMock.error).toHaveBeenCalledWith('Não foi possível classificar a etapa.'));
  });

  it('tipo único: avisa e desabilita a confirmação quando outra etapa do funil já tem o tipo; OUTRA pode repetir', () => {
    setup([phase('rp', 'Proposta comercial', 'RP'), phase('novo', 'Proposta revisada'), phase('livre', 'Etapa livre')]);
    expect(typeSelect('Proposta revisada').value).toBe('RP');
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toMatch(/Já existe outra etapa do tipo “Reunião de proposta”.*Proposta comercial/);
    const buttons = screen.getAllByRole('button', { name: 'Confirmar tipo' }) as HTMLButtonElement[];
    expect(buttons[0].disabled).toBe(true);
    fireEvent.change(typeSelect('Proposta revisada'), { target: { value: 'OUTRA' } });
    expect(screen.queryByRole('alert')).toBeNull();
    expect((screen.getAllByRole('button', { name: 'Confirmar tipo' })[0] as HTMLButtonElement).disabled).toBe(false);
  });

  it('só lista etapas ainda não classificadas e não aparece sem permissão ou sem pendências', () => {
    setup([phase('a', 'Diagnóstico', 'RD'), phase('b', 'Livre')]);
    expect(screen.queryByLabelText('Tipo comercial de Diagnóstico')).toBeNull();
    expect(typeSelect('Livre')).toBeTruthy();
    cleanup();
    setup([phase('b', 'Livre')], { canEdit: false });
    expect(screen.queryByRole('region', { name: 'Classificar etapas do funil' })).toBeNull();
    cleanup();
    setup([phase('a', 'Diagnóstico', 'RD')]);
    expect(screen.queryByRole('region', { name: 'Classificar etapas do funil' })).toBeNull();
  });
});
