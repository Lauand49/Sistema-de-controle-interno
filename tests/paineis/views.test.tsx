// @vitest-environment jsdom
/**
 * Visões da área de análise (Etapa 12, tarefa 2.5): valores em texto e tabela equivalente, teclado, estados vazio e de
 * erro, chips e "Limpar filtros", URL restaurada, lista do recorte (abre, fecha, foco, contagem igual à do gráfico),
 * comparação só em indicadores históricos e resumo comercial ausente sem a chave `commercial`.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { COMMERCIAL, GERAL, NEGOCIOS, PERIOD_COMPARE, PROJETOS } from './fixtures';
const nav = vi.hoisted(() => ({ search: '', pathname: '/paineis/negocios', push: vi.fn(), replace: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: nav.push, replace: nav.replace, refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(nav.search),
  usePathname: () => nav.pathname,
}));
vi.mock('next/link', () => ({ default: ({ children, ...p }: any) => <a {...p}>{children}</a> }));
vi.mock('@/contexts/ProfileContext', () => ({ useProfile: () => ({ currentProfile: null, loading: false }) }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
import PainelGeralPage from '@/app/paineis/page';
import PainelNegociosPage from '@/app/paineis/negocios/page';
import PainelProjetosPage from '@/app/paineis/projetos/page';
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const CARDS = {
  view: 'negocios',
  total: 2,
  items: [
    { id: 'c1', title: 'Card Alfa', phaseName: 'Proposta', assigneeId: 'u1', assigneeName: 'Maria', serie: 'ganhos', at: '2026-05-20T15:00:00.000Z', href: '/funil/c1' },
    { id: 'c2', title: 'Card Beta', phaseName: 'Proposta', assigneeId: null, assigneeName: null, serie: 'ganhos', at: '2026-05-21T15:00:00.000Z', href: '/funil/c2' },
  ],
};
const LISTA = {
  view: 'projetos',
  alvo: 'etapas',
  total: 5,
  hiddenCount: 3,
  items: [
    { projectId: 'p1', name: 'Projeto Alfa', status: 'atrasado', prazo: 'atrasado', setor: { code: 'TECNOLOGIA', name: 'Tecnologia e Software' }, stageOrder: 2, effectiveDueDate: '2026-06-01', late: true, href: '/projetos/p1' },
    { projectId: 'p2', name: 'Projeto Beta', status: 'atrasado', prazo: 'atrasado', setor: { code: 'TECNOLOGIA', name: 'Tecnologia e Software' }, stageOrder: 1, effectiveDueDate: '2026-06-02', late: true, href: '/projetos/p2' },
  ],
};
let bodies: Record<string, (url: string) => Response>;
const fetchMock = vi.fn(async (url: string) => {
  const u = String(url);
  const path = u.split('?')[0];
  return (bodies[path] ?? (() => json(404, { error: 'não encontrado' })))(u);
});
const calls = () => fetchMock.mock.calls.map((c) => String(c[0]));
beforeEach(() => {
  nav.search = '';
  nav.pathname = '/paineis/negocios';
  nav.push.mockClear();
  nav.replace.mockClear();
  fetchMock.mockClear();
  bodies = {
    '/api/paineis/geral': () => json(200, GERAL),
    '/api/paineis/negocios': () => json(200, NEGOCIOS),
    '/api/paineis/negocios/cards': () => json(200, CARDS),
    '/api/paineis/projetos': () => json(200, PROJETOS),
    '/api/paineis/projetos/lista': () => json(200, LISTA),
  };
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const kpi = (key: string) => document.querySelector(`[data-indicator="${key}"]`) as HTMLElement;
describe('Visão Negócios', () => {
  it('escreve os valores em texto, com tabela equivalente e o rótulo de escopo de cada gráfico', async () => {
    render(<PainelNegociosPage />);
    expect(await screen.findByRole('group', { name: 'Propostas, ganhos e perdas' })).toBeTruthy();
    // valor da coluna em texto (aria-label do botão) e tabela sr-only com os mesmos números
    expect(screen.getByRole('button', { name: 'Ganhos comerciais, 19/05: 2' })).toBeTruthy();
    const table = screen.getByRole('table', { name: /Propostas, ganhos e perdas\. No período/ });
    const rows = within(table).getAllByRole('row').slice(1).map((r) => Array.from(r.querySelectorAll('th,td')).map((c) => c.textContent));
    expect(rows).toEqual([['19/05', '3', '2', '0'], ['26/05', '0', '0', '0'], ['02/06', '2', '0', '1']]);
    expect(screen.getByTestId('series-totals').textContent).toContain('5 propostas concluídas');
    const pipeline = screen.getByRole('table', { name: /Pipeline por etapa\. Situação atual/ });
    expect(within(pipeline).getAllByRole('row').slice(1).map((r) => r.textContent)).toEqual(['Reunião marcada4', 'Proposta3']);
  });
  it('ganho comercial vem com rótulo, selo "Não é faturamento" e nota em texto', async () => {
    render(<PainelNegociosPage />);
    await screen.findByText('Não é faturamento');
    expect(screen.getAllByText(/Ganho comercial/).length).toBeGreaterThan(0);
    expect(document.body.textContent).toContain('Não é faturamento');
  });
  it('conversão mostra coorte e denominador; origem indisponível mostra o motivo da API', async () => {
    bodies['/api/paineis/negocios'] = () =>
      json(200, { ...NEGOCIOS, leadsByOrigin: null, unavailable: { leadsByOrigin: 'Indisponível: nenhum lead tem origem registrada.' } });
    render(<PainelNegociosPage />);
    expect(await screen.findByText(/2 de 8 cards da coorte/)).toBeTruthy();
    expect(screen.getByText(/Coorte: cards criados no período/)).toBeTruthy();
    expect(screen.getByText(/Denominador: 8/)).toBeTruthy();
    expect(screen.getByText('Indisponível: nenhum lead tem origem registrada.')).toBeTruthy();
  });
  it('sem coorte: a taxa não aparece e o motivo é mostrado', async () => {
    bodies['/api/paineis/negocios'] = () => json(200, { ...NEGOCIOS, conversion: null, unavailable: { conversion: 'Indisponível: sem coorte.' } });
    render(<PainelNegociosPage />);
    expect(await screen.findByText('Indisponível: sem coorte.')).toBeTruthy();
    expect(screen.queryByText(/%$/)).toBeNull();
  });
  it('clicar numa coluna grava a seleção na URL (push) e preserva os filtros ativos', async () => {
    nav.search = 'resp=u1&periodo=7d';
    render(<PainelNegociosPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Ganhos comerciais, 19/05: 2' }));
    expect(nav.push).toHaveBeenCalledTimes(1);
    const href = nav.push.mock.calls[0][0] as string;
    const sp = new URL(href, 'http://x').searchParams;
    expect(href.startsWith('/paineis/negocios?')).toBe(true);
    expect(Object.fromEntries(sp)).toEqual({ resp: 'u1', periodo: '7d', serie: 'ganhos', bucket: '2026-05-19' });
  });
  it('recarregar com a seleção na URL restaura a lista; contagem = valor da coluna; Esc fecha e devolve o foco', async () => {
    nav.search = 'serie=ganhos&bucket=2026-05-19';
    render(<PainelNegociosPage />);
    const panel = await screen.findByRole('region', { name: /Ganhos comerciais, 19\/05\/2026 a 25\/05\/2026/ });
    expect((await within(panel).findByTestId('drill-count')).textContent).toBe('2 cards');
    const cell = NEGOCIOS.groupedSeries.buckets[0].ganhos;
    expect(cell).toBe(2);
    expect(calls().some((u) => u.startsWith('/api/paineis/negocios/cards?') && u.includes('serie=ganhos') && u.includes('bucket=2026-05-19'))).toBe(true);
    // a página não foi recarregada ao abrir a lista: só uma leitura de /api/paineis/negocios
    expect(calls().filter((u) => u.startsWith('/api/paineis/negocios?') || u === '/api/paineis/negocios')).toHaveLength(1);
    expect(within(panel).getByRole('link', { name: /Card Alfa/ }).getAttribute('href')).toBe('/funil/c1');
    expect(within(panel).getByText('Maria', { exact: false })).toBeTruthy();
    expect(document.activeElement).toBe(within(panel).getByRole('heading', { level: 2 }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(nav.push).toHaveBeenCalledTimes(1);
    expect(nav.push.mock.calls[0][0]).toBe('/paineis/negocios');
  });
  it('botão "Fechar" fecha a lista e o foco volta ao elemento que a abriu', async () => {
    const view = render(<PainelNegociosPage />);
    const pipelineBtn = await screen.findByRole('button', { name: 'Proposta: 3' });
    pipelineBtn.focus();
    nav.search = 'fase=rp';
    view.rerender(<PainelNegociosPage />);
    const panel = await screen.findByRole('region', { name: 'Etapa: Proposta' });
    expect(within(panel).getByText('Situação atual')).toBeTruthy();
    await within(panel).findByTestId('drill-count');
    fireEvent.click(within(panel).getByRole('button', { name: 'Fechar lista' }));
    expect(nav.push).toHaveBeenCalledWith('/paineis/negocios');
    nav.search = '';
    view.rerender(<PainelNegociosPage />);
    await waitFor(() => expect(screen.queryByRole('region', { name: /Etapa/ })).toBeNull());
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Proposta: 3' }));
  });
  it('clicar numa etapa do pipeline grava `fase` na URL', async () => {
    render(<PainelNegociosPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Reunião marcada: 4' }));
    expect(nav.push.mock.calls[0][0]).toBe('/paineis/negocios?fase=rd');
  });
  it('seletor Semana/Mês grava `agrupar` e descarta a seleção; teclado move o foco entre colunas', async () => {
    nav.search = 'serie=perdas&bucket=2026-06-02';
    render(<PainelNegociosPage />);
    await screen.findByRole('region', { name: /Perdas/ });
    fireEvent.click(screen.getByRole('button', { name: 'Mês' }));
    expect(nav.replace.mock.calls[0][0]).toBe('/paineis/negocios?agrupar=mes');
    const first = screen.getByRole('button', { name: 'Propostas concluídas, 19/05: 3' });
    first.focus();
    fireEvent.keyDown(first.closest('[role="group"]') as HTMLElement, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Ganhos comerciais, 19/05: 2' }));
  });
  it('chips dos filtros ativos com remover e "Limpar filtros" (mantém o período)', async () => {
    nav.search = 'periodo=7d&resp=u1&origem=GOOGLE&agrupar=mes';
    render(<PainelNegociosPage />);
    const group = await screen.findByRole('group', { name: 'Filtros ativos' });
    expect(within(group).getByText('Maria')).toBeTruthy();
    expect(within(group).getByText('Google (minerador)')).toBeTruthy();
    fireEvent.click(within(group).getByRole('button', { name: 'Remover filtro Responsável: Maria' }));
    expect(nav.replace.mock.calls[0][0]).toBe('/paineis/negocios?periodo=7d&origem=GOOGLE&agrupar=mes');
    fireEvent.click(within(group).getByRole('button', { name: 'Limpar filtros' }));
    expect(nav.replace.mock.calls[1][0]).toBe('/paineis/negocios?periodo=7d&agrupar=mes');
  });
  it('sem filtro ativo não há botão "Limpar filtros"', async () => {
    render(<PainelNegociosPage />);
    await screen.findByText('Nenhum filtro ativo.');
    expect(screen.queryByRole('button', { name: 'Limpar filtros' })).toBeNull();
  });
  it('trocar um filtro grava a URL por replace e mantém os dados na tela enquanto atualiza', async () => {
    const view = render(<PainelNegociosPage />);
    const select = (await screen.findByLabelText('Responsável')) as HTMLSelectElement;
    fireEvent.change(select, { target: { value: 'u1' } });
    expect(nav.replace.mock.calls[0][0]).toBe('/paineis/negocios?resp=u1');
    let release: () => void = () => {};
    bodies['/api/paineis/negocios'] = () => json(200, NEGOCIOS);
    const gate = new Promise<void>((r) => (release = r));
    fetchMock.mockImplementationOnce(async () => {
      await gate;
      return json(200, NEGOCIOS);
    });
    nav.search = 'resp=u1';
    view.rerender(<PainelNegociosPage />);
    expect(await screen.findByText('Atualizando')).toBeTruthy();
    expect(screen.getByLabelText('Responsável')).toBe(select);
    release();
    await waitFor(() => expect(screen.queryByText('Atualizando')).toBeNull());
  });
  it('comparação: variação só nos indicadores "No período", nunca em "Situação atual"', async () => {
    nav.search = 'comparar=1';
    bodies['/api/paineis/negocios'] = () =>
      json(200, {
        ...NEGOCIOS,
        period: PERIOD_COMPARE,
        indicators: [
          { key: 'propostasAbertas', label: 'Propostas em aberto', value: 3, scope: 'ATUAL' },
          { key: 'ganhos', label: 'Ganhos comerciais', value: 2, scope: 'PERIODO', previous: 4 },
        ],
      });
    render(<PainelNegociosPage />);
    await screen.findByText('Propostas em aberto');
    expect(kpi('ganhos').textContent).toContain('Período anterior: 4');
    expect(kpi('ganhos').textContent).toContain('Variação -2 (-50%)');
    expect(kpi('propostasAbertas').textContent).not.toMatch(/anterior|Variação/);
  });
  it('mudar o período não transforma a situação atual em série: o pipeline segue rotulado e igual', async () => {
    const first = render(<PainelNegociosPage />);
    const before = (await screen.findByRole('table', { name: /Pipeline por etapa/ })).textContent;
    first.unmount();
    nav.search = 'periodo=custom&de=2026-01-01&ate=2026-01-31';
    render(<PainelNegociosPage />);
    const after = (await screen.findByRole('table', { name: /Pipeline por etapa/ })).textContent;
    expect(after).toBe(before);
    expect(after).toContain('Situação atual');
    expect(after).not.toContain('No período');
    expect(calls().some((u) => u.includes('periodo=custom&de=2026-01-01&ate=2026-01-31'))).toBe(true);
  });
  it('sem eventos no período: mostra a mensagem de vazio da série', async () => {
    bodies['/api/paineis/negocios'] = () =>
      json(200, { ...NEGOCIOS, groupedSeries: { ...NEGOCIOS.groupedSeries, buckets: [], totals: { propostas: 0, ganhos: 0, perdas: 0 } } });
    render(<PainelNegociosPage />);
    expect(await screen.findByText('Nenhum evento no período.')).toBeTruthy();
  });
  it('erro de leitura oferece "Tentar de novo" e a nova tentativa funciona', async () => {
    bodies['/api/paineis/negocios'] = () => json(500, { error: 'Erro interno do servidor.' });
    render(<PainelNegociosPage />);
    const retry = await screen.findByRole('button', { name: 'Tentar de novo' });
    bodies['/api/paineis/negocios'] = () => json(200, NEGOCIOS);
    fireEvent.click(retry);
    expect(await screen.findByText('Propostas em aberto')).toBeTruthy();
  });
  it('erro na lista do recorte: mensagem na seção, com "Tentar de novo"', async () => {
    nav.search = 'fase=rd';
    bodies['/api/paineis/negocios/cards'] = () => json(500, { error: 'Falhou.' });
    render(<PainelNegociosPage />);
    const panel = await screen.findByRole('region', { name: /Etapa/ });
    expect(await within(panel).findByRole('button', { name: 'Tentar de novo' })).toBeTruthy();
    expect(screen.getByText('Propostas em aberto')).toBeTruthy();
  });
  it('lista vazia do recorte mostra "Nenhum item neste recorte."', async () => {
    nav.search = 'fase=rd';
    bodies['/api/paineis/negocios/cards'] = () => json(200, { view: 'negocios', total: 0, items: [] });
    render(<PainelNegociosPage />);
    expect(await screen.findByText('Nenhum item neste recorte.')).toBeTruthy();
  });
});
describe('Visão Projetos', () => {
  it('barras empilhadas, linha do tempo, entregas e status em texto, cada um com seu escopo', async () => {
    nav.pathname = '/paineis/projetos';
    render(<PainelProjetosPage />);
    expect(await screen.findByRole('button', { name: 'Tecnologia e Software, Atrasadas: 2' })).toBeTruthy();
    expect(screen.getByRole('table', { name: /Etapas no prazo e atrasadas por setor\. Situação atual/ })).toBeTruthy();
    expect(screen.getByRole('table', { name: /Próximos vencimentos\. Situação atual/ })).toBeTruthy();
    expect(screen.getByRole('table', { name: /Entregas por período\. No período/ })).toBeTruthy();
    expect(screen.getByRole('table', { name: /Projetos por situação\. Situação atual/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: '26/05: 0' })).toBeTruthy();
  });
  it('clicar num segmento grava `ver` na URL e mantém filtros e período', async () => {
    nav.pathname = '/paineis/projetos';
    nav.search = 'periodo=90d&situacao=em_andamento';
    render(<PainelProjetosPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Tecnologia e Software, Atrasadas: 2' }));
    const sp = new URL(nav.push.mock.calls[0][0], 'http://x').searchParams;
    expect(Object.fromEntries(sp)).toEqual({ periodo: '90d', situacao: 'em_andamento', ver: 'etapas:TECNOLOGIA:atrasada' });
  });
  it('com `ver` na URL: lista com a seleção aplicada, contagem do recorte e itens ocultos explicados', async () => {
    nav.pathname = '/paineis/projetos';
    nav.search = 'ver=etapas:TECNOLOGIA:atrasada';
    render(<PainelProjetosPage />);
    const panel = await screen.findByRole('region', { name: 'Etapas atrasadas, Tecnologia e Software' });
    expect((await within(panel).findByTestId('drill-count')).textContent).toBe('5 etapas');
    const url = calls().find((u) => u.startsWith('/api/paineis/projetos/lista?')) as string;
    const sp = new URL(url, 'http://x').searchParams;
    expect(Object.fromEntries(sp)).toEqual({ alvo: 'etapas', setor: 'TECNOLOGIA', etapas: 'atrasada' });
    expect(within(panel).getAllByRole('link')).toHaveLength(2);
    expect(within(panel).getByText(/3 itens que você não tem permissão de detalhar/)).toBeTruthy();
    // a página não pede os dados de novo com a seleção
    expect(calls().filter((u) => u.startsWith('/api/paineis/projetos') && !u.includes('/lista'))).toHaveLength(1);
  });
  it('um item oculto usa o singular', async () => {
    nav.pathname = '/paineis/projetos';
    nav.search = 'ver=prazo:atrasado';
    bodies['/api/paineis/projetos/lista'] = () => json(200, { ...LISTA, alvo: 'prazo', total: 3, hiddenCount: 1 });
    render(<PainelProjetosPage />);
    expect(await screen.findByText(/1 item que você não tem permissão de detalhar/)).toBeTruthy();
  });
  it('usa o singular quando há um só projeto nas descrições (1 projeto concluído, 1 projeto)', async () => {
    nav.pathname = '/paineis/projetos';
    const one = JSON.parse(JSON.stringify(PROJETOS));
    one.charts.deliveriesSeries.total = 1;
    one.charts.statusDistribution.total = 1;
    one.detail = { lateStages: 0, openClientPendencies: 0, completedValue: { label: 'Valor de projetos concluídos', total: '100.00', projects: 1, note: 'nota' } };
    bodies['/api/paineis/projetos'] = () => json(200, one);
    render(<PainelProjetosPage />);
    await screen.findByText(/1 projeto concluído em/);
    expect(screen.getByText(/Situação atual: 1 projeto$/)).toBeTruthy();
    expect(screen.getByText(/· 1 projeto(?! )/)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/\b1 projetos\b/);
  });
  it('célula com valor 0 não abre lista; filtros específicos viram chips', async () => {
    nav.pathname = '/paineis/projetos';
    nav.search = 'setor=DESIGN&prazo=7d';
    render(<PainelProjetosPage />);
    const group = await screen.findByRole('group', { name: 'Filtros ativos' });
    expect(within(group).getByText('Design e Concepção')).toBeTruthy();
    expect(within(group).getByText('Em até 7 dias')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '26/05: 0' }));
    expect(nav.push).not.toHaveBeenCalled();
    fireEvent.click(within(group).getByRole('button', { name: 'Limpar filtros' }));
    expect(nav.replace.mock.calls[0][0]).toBe('/paineis/projetos');
  });
  it('`ver` inválido é ignorado (sem lista)', async () => {
    nav.pathname = '/paineis/projetos';
    nav.search = 'ver=etapas:minusculo';
    render(<PainelProjetosPage />);
    await screen.findByText('Projetos ativos');
    expect(screen.queryByRole('region', { name: /^Etapas (ativas|atrasadas|no prazo),/ })).toBeNull();
  });
  it('403: acesso negado com link para a Visão Geral', async () => {
    nav.pathname = '/paineis/projetos';
    bodies['/api/paineis/projetos'] = () => json(403, { error: 'Sem acesso.' });
    render(<PainelProjetosPage />);
    expect(await screen.findByText('Acesso negado')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Voltar para Painéis/ }).getAttribute('href')).toBe('/paineis');
  });
});
describe('Visão Geral', () => {
  it('sem a chave `commercial` não há resumo comercial nem link para Negócios; entregas e situação em texto', async () => {
    nav.pathname = '/paineis';
    render(<PainelGeralPage />);
    expect(await screen.findByText('Atenção agora')).toBeTruthy();
    expect(screen.queryByText('Resumo comercial')).toBeNull();
    expect(screen.queryByRole('link', { name: /Abrir Negócios/ })).toBeNull();
    expect(screen.getByRole('table', { name: /Entregas por período\. No período/ })).toBeTruthy();
    expect(screen.getByRole('table', { name: /Projetos por situação\. Situação atual/ })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Projeto Alfa/ }).getAttribute('href')).toBe('/projetos/p1');
  });
  it('com `commercial`: resumo, nota "Não é faturamento" e link para Negócios', async () => {
    nav.pathname = '/paineis';
    bodies['/api/paineis/geral'] = () => json(200, { ...GERAL, commercial: COMMERCIAL });
    render(<PainelGeralPage />);
    expect(await screen.findByRole('heading', { name: 'Resumo comercial' })).toBeTruthy();
    expect(screen.getByText('Não é faturamento')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Abrir Negócios/ }).getAttribute('href')).toBe('/paineis/negocios');
  });
  it('o link para Projetos preserva o período', async () => {
    nav.pathname = '/paineis';
    nav.search = 'periodo=90d';
    render(<PainelGeralPage />);
    expect((await screen.findByRole('link', { name: /Abrir Projetos/ })).getAttribute('href')).toBe('/paineis/projetos?periodo=90d');
  });
  it('situação sem projetos: mensagem de vazio', async () => {
    nav.pathname = '/paineis';
    bodies['/api/paineis/geral'] = () =>
      json(200, { ...GERAL, charts: { deliveriesSeries: { ...GERAL.charts.deliveriesSeries, buckets: [], total: 0 }, statusDistribution: { scope: 'ATUAL', items: [], total: 0 } } });
    render(<PainelGeralPage />);
    expect(await screen.findByText('Nenhum projeto ainda.')).toBeTruthy();
    expect(screen.getByText('Nenhuma entrega no período.')).toBeTruthy();
  });
});
