// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
let profile: any;
vi.mock('@/contexts/ProfileContext', () => ({ useProfile: () => ({ currentProfile: profile }) }));
import { ProjectPlanEditor } from '@/components/commercial/ProjectPlanEditor';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const director = { id: 'u1', status: 'ATIVO', globalRole: null, departmentCode: null, departmentRole: null, sectors: [], org: { projectAuthority: true } };
const staff = { ...director, org: { projectAuthority: false } };
const UNITS = [{ code: 'U1', name: 'Unidade Alfa', type: 'SETOR' }, { code: 'U2', name: 'Unidade Beta', type: 'SETOR' }, { code: 'U3', name: 'Unidade Gama', type: 'DEPARTAMENTO' }];
const plan = (extra: object = {}) => ({ confirmed: false, generalDueDate: '2026-12-31', units: [
  { unitCode: 'U1', order: 1, plannedSize: 2, dueDate: '2026-11-30', source: 'MANUAL' },
  { unitCode: 'U2', order: 2, plannedSize: 3, dueDate: '2026-12-15', source: 'MANUAL' },
], ...extra });

function setup(opts: { who?: any; plan?: any; events?: any[]; patch?: () => Response; props?: object } = {}) {
  profile = opts.who ?? director;
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'PATCH') return opts.patch ? opts.patch() : new Response(JSON.stringify({ confirmed: JSON.parse(String(init.body)).confirm, units: 2 }), { status: 200 });
    if (String(url) === '/api/units') return new Response(JSON.stringify(UNITS), { status: 200 });
    if (String(url).endsWith('/project-plan')) return new Response(JSON.stringify({ plan: opts.plan === undefined ? plan() : opts.plan }), { status: 200 });
    return new Response(JSON.stringify({ events: opts.events ?? [] }), { status: 200 });
  });
  vi.stubGlobal('fetch', fetchMock);
  const onChanged = vi.fn();
  render(<ProjectPlanEditor cardId="c1" onChanged={onChanged} {...(opts.props ?? {})} />);
  const patches = () => fetchMock.mock.calls.filter(([, i]) => (i as RequestInit | undefined)?.method === 'PATCH');
  return { fetchMock, onChanged, patches };
}
const unitOrder = () => screen.getAllByLabelText(/^Unidade da etapa/).map((el) => (el as HTMLSelectElement).value);

describe('ProjectPlanEditor', () => {
  it('lista as unidades vindas de /api/units e reordena pelos botões, que são botões reais (teclado)', async () => {
    const { patches } = setup();
    await screen.findByLabelText('Unidade da etapa 1');
    expect(unitOrder()).toEqual(['U1', 'U2']);
    const down = screen.getByRole('button', { name: 'Mover para baixo: Unidade Alfa' }) as HTMLButtonElement;
    expect(down.tagName).toBe('BUTTON');
    expect(down.disabled).toBe(false);
    expect((screen.getByRole('button', { name: 'Mover para cima: Unidade Alfa' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(down);
    expect(unitOrder()).toEqual(['U2', 'U1']);
    fireEvent.click(screen.getByRole('button', { name: 'Salvar rascunho' }));
    await waitFor(() => expect(patches().length).toBe(1));
    const body = JSON.parse(String(patches()[0][1]!.body));
    expect(body.units.map((u: any) => [u.unitCode, u.order])).toEqual([['U2', 1], ['U1', 2]]);
    expect(body.units[0].dueDate).toBe('2026-12-15');
    expect(body.generalDueDate).toBe('2026-12-31');
    expect(body.confirm).toBe(false);
  });

  it('unidade repetida mostra aviso e bloqueia o envio', async () => {
    const { patches } = setup();
    await screen.findByLabelText('Unidade da etapa 1');
    fireEvent.change(screen.getByLabelText('Unidade da etapa 2'), { target: { value: 'U1' } });
    expect((await screen.findAllByRole('alert'))[0].textContent).toMatch(/já está no plano/);
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar plano' }));
    expect((await screen.findAllByRole('alert')).some((a) => /só pode aparecer uma vez/.test(a.textContent ?? ''))).toBe(true);
    expect(patches()).toEqual([]);
  });

  it('quem não tem o papel da Diretoria vê o plano em somente leitura', async () => {
    setup({ who: staff });
    expect(await screen.findByText(/Unidade Alfa/)).toBeTruthy();
    expect(screen.getByText(/prazo 30\/11\/2026/)).toBeTruthy();
    expect(screen.getByText(/Prazo geral:/).textContent).toMatch(/31\/12\/2026/);
    expect(screen.queryByRole('button', { name: 'Confirmar plano' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Mover para/ })).toBeNull();
    expect(screen.getByText(/A Diretoria de Projetos confirma o plano/)).toBeTruthy();
  });

  it('readOnly forçado também esconde a edição para a Diretoria', async () => {
    setup({ props: { readOnly: true } });
    await screen.findByText(/Unidade Alfa/);
    expect(screen.queryByRole('button', { name: 'Salvar rascunho' })).toBeNull();
  });

  it('"Usar sugestão da IA" só preenche o rascunho, marca "a conferir", mostra a evidência e não envia nada', async () => {
    const { patches } = setup({ plan: null, props: { suggestions: [{ unitCode: 'U3', unitName: 'Unidade Gama', order: 1, evidence: 'equipe de desenvolvimento' }] } });
    fireEvent.click(await screen.findByRole('button', { name: 'Usar sugestão da IA' }));
    expect(unitOrder()).toEqual(['U3']);
    expect(screen.getByText(/a conferir/)).toBeTruthy();
    expect(screen.getByText(/equipe de desenvolvimento/)).toBeTruthy();
    expect((screen.getByLabelText(/Pessoas planejadas/) as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText(/Prazo da unidade/) as HTMLInputElement).value).toBe('');
    expect(screen.getByText('Rascunho')).toBeTruthy();
    expect(patches()).toEqual([]);
  });

  it('confirmar envia confirm:true e marca o plano como confirmado', async () => {
    const { patches, onChanged } = setup();
    await screen.findByLabelText('Unidade da etapa 1');
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar plano' }));
    await waitFor(() => expect(screen.getByText('Confirmado')).toBeTruthy());
    expect(JSON.parse(String(patches()[0][1]!.body)).confirm).toBe(true);
    expect(onChanged).toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Confirmar plano' })).toBeNull();
  });

  it('mensagem do servidor (400/403) aparece em role="alert" e o plano segue editável', async () => {
    setup({ patch: () => new Response(JSON.stringify({ error: 'Informe o tamanho da equipe e o prazo de cada unidade para confirmar o plano.', code: 'INVALID_PROJECT_PLAN' }), { status: 400 }) });
    await screen.findByLabelText('Unidade da etapa 1');
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar plano' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(/tamanho da equipe/);
    expect(screen.getByText('Rascunho')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Confirmar plano' })).toBeTruthy();
  });

  it('403 sem texto usa a mensagem padrão da Diretoria', async () => {
    setup({ patch: () => new Response('{}', { status: 403 }) });
    await screen.findByLabelText('Unidade da etapa 1');
    fireEvent.click(screen.getByRole('button', { name: 'Salvar rascunho' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/Diretoria de Projetos/);
  });

  it('plano em rascunho após Reversão (Card reaberto) é sinalizado', async () => {
    setup({ events: [{ type: 'REOPENED' }] });
    const note = await screen.findByText(/voltou a rascunho/);
    expect(within(note.parentElement!).getByText('Rascunho')).toBeTruthy();
  });

  // D-72: o servidor só comprova IA_SUGERIDO com o suggestionRef da extração; o editor o envia só quando faz sentido.
  describe('origem da sugestão da IA (suggestionRef)', () => {
    const SUG = [{ unitCode: 'U3', unitName: 'Unidade Gama', order: 1, evidence: 'equipe de desenvolvimento' }];
    const body = (patches: () => any[]) => JSON.parse(String(patches()[0][1]!.body));

    it('sugestão aplicada e salva envia suggestionRef junto de source IA_SUGERIDO', async () => {
      const { patches } = setup({ plan: null, props: { suggestions: SUG, suggestionRef: 'ext-1' } });
      fireEvent.click(await screen.findByRole('button', { name: 'Usar sugestão da IA' }));
      fireEvent.click(screen.getByRole('button', { name: 'Salvar rascunho' }));
      await waitFor(() => expect(patches().length).toBe(1));
      expect(body(patches)).toMatchObject({ suggestionRef: 'ext-1', units: [{ unitCode: 'U3', source: 'IA_SUGERIDO' }] });
    });

    it('plano só com unidades manuais omite suggestionRef, mesmo com sugestão disponível não aplicada', async () => {
      const { patches } = setup({ props: { suggestions: SUG, suggestionRef: 'ext-1' } });
      await screen.findByLabelText('Unidade da etapa 1');
      fireEvent.click(screen.getByRole('button', { name: 'Salvar rascunho' }));
      await waitFor(() => expect(patches().length).toBe(1));
      expect('suggestionRef' in body(patches)).toBe(false);
      expect(body(patches).units.every((unit: any) => unit.source === 'MANUAL')).toBe(true);
    });

    it('sem suggestionRef (extração sem registro) nada é enviado, e a unidade segue como sugestão local até o servidor decidir', async () => {
      const { patches } = setup({ plan: null, props: { suggestions: SUG } });
      fireEvent.click(await screen.findByRole('button', { name: 'Usar sugestão da IA' }));
      fireEvent.click(screen.getByRole('button', { name: 'Salvar rascunho' }));
      await waitFor(() => expect(patches().length).toBe(1));
      expect('suggestionRef' in body(patches)).toBe(false);
    });

    it('editar a unidade da sugestão remove o selo e o suggestionRef deixa de ser enviado', async () => {
      const { patches } = setup({ plan: null, props: { suggestions: SUG, suggestionRef: 'ext-1' } });
      fireEvent.click(await screen.findByRole('button', { name: 'Usar sugestão da IA' }));
      expect(screen.getByText(/Sugestão da IA, a conferir/)).toBeTruthy();
      fireEvent.change(screen.getByLabelText('Unidade da etapa 1'), { target: { value: 'U1' } });
      expect(screen.queryByText(/Sugestão da IA, a conferir/)).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Salvar rascunho' }));
      await waitFor(() => expect(patches().length).toBe(1));
      expect('suggestionRef' in body(patches)).toBe(false);
      expect(body(patches).units).toEqual([expect.objectContaining({ unitCode: 'U1', source: 'MANUAL' })]);
    });

    it('rascunho recarregado do servidor com IA_SUGERIDO reenvia o rótulo sem inventar suggestionRef (o servidor reconhece o plano gravado)', async () => {
      const { patches } = setup({ plan: plan({ units: [{ unitCode: 'U3', order: 1, plannedSize: 2, dueDate: '2026-11-30', source: 'IA_SUGERIDO' }] }) });
      await screen.findByLabelText('Unidade da etapa 1');
      fireEvent.click(screen.getByRole('button', { name: 'Salvar rascunho' }));
      await waitFor(() => expect(patches().length).toBe(1));
      expect('suggestionRef' in body(patches)).toBe(false);
      expect(body(patches).units[0].source).toBe('IA_SUGERIDO');
    });

    it('se o servidor rebaixou a unidade (downgraded), o selo some e a pessoa é avisada', async () => {
      const { patches } = setup({
        plan: null,
        props: { suggestions: SUG, suggestionRef: 'ext-1' },
        patch: () => new Response(JSON.stringify({ confirmed: false, units: 1, downgraded: ['U3'] }), { status: 200 }),
      });
      fireEvent.click(await screen.findByRole('button', { name: 'Usar sugestão da IA' }));
      expect(screen.getByText(/Sugestão da IA, a conferir/)).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Salvar rascunho' }));
      await waitFor(() => expect(patches().length).toBe(1));
      await waitFor(() => expect(screen.queryByText(/Sugestão da IA, a conferir/)).toBeNull());
      expect(screen.getByRole('status').textContent).toMatch(/Não foi possível comprovar a origem.*Unidade Gama.*manuais/);
    });
  });
});
