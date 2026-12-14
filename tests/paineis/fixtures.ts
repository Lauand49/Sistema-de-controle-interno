/** Respostas de exemplo das APIs da área de análise, para os testes de interface. */
const PERIOD = { key: '30d', de: '2026-05-19', ate: '2026-06-15', days: 28, from: '', to: '', previous: null };
export const PERIOD_COMPARE = {
  ...PERIOD,
  previous: { de: '2026-04-21', ate: '2026-05-18', days: 28, from: '', to: '' },
};
export const NEGOCIOS = {
  view: 'negocios',
  period: PERIOD,
  indicators: [
    { key: 'propostasAbertas', label: 'Propostas em aberto', value: 3, scope: 'ATUAL' },
    { key: 'propostasConcluidas', label: 'Propostas concluídas', value: 5, scope: 'PERIODO' },
    { key: 'ganhos', label: 'Ganhos comerciais', value: 2, scope: 'PERIODO', note: 'Ganho comercial é a contagem de negócios fechados. Não é faturamento.' },
    { key: 'perdas', label: 'Perdas', value: 1, scope: 'PERIODO' },
  ],
  note: 'Ganho comercial é a contagem de negócios fechados. Não é faturamento.',
  filters: { agrupar: 'semana' },
  appliedFilters: [],
  groupedSeries: {
    scope: 'PERIODO',
    agrupar: 'semana',
    buckets: [
      { start: '2026-05-19', end: '2026-05-25', label: '19/05', propostas: 3, ganhos: 2, perdas: 0 },
      { start: '2026-05-26', end: '2026-06-01', label: '26/05', propostas: 0, ganhos: 0, perdas: 0 },
      { start: '2026-06-02', end: '2026-06-08', label: '02/06', propostas: 2, ganhos: 0, perdas: 1 },
    ],
    totals: { propostas: 5, ganhos: 2, perdas: 1 },
  },
  pipelineByPhase: {
    scope: 'ATUAL',
    phases: [
      { id: 'rd', name: 'Reunião marcada', stageType: 'RD', count: 4 },
      { id: 'rp', name: 'Proposta', stageType: 'RP', count: 3 },
    ],
    total: 7,
  },
  leadsByOrigin: { scope: 'PERIODO', items: [{ key: 'GOOGLE', label: 'Google (minerador)', count: 4 }], total: 4 },
  leadsByAssignee: { scope: 'PERIODO', items: [{ key: 'u1', label: 'Maria', count: 4 }], total: 4 },
  conversion: { cohort: 'Cards criados no período', de: '2026-05-19', ate: '2026-06-15', numerator: 2, denominator: 8, rate: 0.25 },
  unavailable: {},
  filterOptions: {
    responsaveis: [{ id: 'u1', name: 'Maria' }],
    etapas: [{ id: 'rd', name: 'Reunião marcada' }],
    origens: [{ key: 'GOOGLE', label: 'Google (minerador)' }],
  },
};
export const PROJETOS = {
  view: 'projetos',
  period: PERIOD,
  indicators: [
    { key: 'projetosAtivos', label: 'Projetos ativos', value: 6, scope: 'ATUAL' },
    { key: 'projetosAtrasados', label: 'Projetos atrasados', value: 2, scope: 'ATUAL' },
    { key: 'projetosEntregues', label: 'Projetos entregues', value: 3, scope: 'PERIODO' },
    { key: 'vencimentosProximos', label: 'Vencem em até 7 dias', value: 1, scope: 'ATUAL' },
  ],
  deadlines: { scope: 'ATUAL', groups: [] },
  statusCounts: { scope: 'ATUAL', aguardando_alocacao: 0, em_andamento: 4, atrasado: 2, concluido: 3, cancelado: 0 },
  detail: null,
  charts: {
    stackedBySector: {
      scope: 'ATUAL',
      sectors: [
        { code: 'TECNOLOGIA', name: 'Tecnologia e Software', noPrazo: 3, atrasadas: 2 },
        { code: 'DESIGN', name: 'Design e Concepção', noPrazo: 1, atrasadas: 0 },
      ],
      totals: { noPrazo: 4, atrasadas: 2, total: 6 },
    },
    deadlineBuckets: {
      scope: 'ATUAL',
      groups: [
        { key: 'atrasado', label: 'Atrasados', count: 2 },
        { key: 'hoje', label: 'Vencem hoje', count: 0 },
        { key: '7d', label: 'Próximos 7 dias', count: 1 },
        { key: '30d', label: 'De 8 a 30 dias', count: 3 },
        { key: 'depois', label: 'Depois de 30 dias', count: 0 },
      ],
      total: 6,
    },
    statusDistribution: {
      scope: 'ATUAL',
      items: [
        { key: 'aguardando_alocacao', label: 'Aguardando alocação', count: 0 },
        { key: 'em_andamento', label: 'Em andamento', count: 4 },
        { key: 'atrasado', label: 'Atrasado', count: 2 },
        { key: 'concluido', label: 'Concluído', count: 3 },
        { key: 'cancelado', label: 'Cancelado', count: 0 },
      ],
      total: 9,
    },
    deliveriesSeries: {
      scope: 'PERIODO',
      agrupar: 'semana',
      buckets: [
        { start: '2026-05-19', end: '2026-05-25', label: '19/05', count: 2 },
        { start: '2026-05-26', end: '2026-06-01', label: '26/05', count: 0 },
        { start: '2026-06-02', end: '2026-06-08', label: '02/06', count: 1 },
      ],
      total: 3,
    },
  },
  filterOptions: { setores: [{ code: 'TECNOLOGIA', name: 'Tecnologia e Software' }, { code: 'DESIGN', name: 'Design e Concepção' }] },
  filters: {},
  appliedFilters: [],
};
export const GERAL = {
  view: 'geral',
  period: PERIOD,
  indicators: [
    { key: 'projetosAtivos', label: 'Projetos ativos', value: 6, scope: 'ATUAL' },
    { key: 'projetosAtrasados', label: 'Projetos atrasados', value: 2, scope: 'ATUAL' },
    { key: 'projetosEntregues', label: 'Projetos entregues', value: 3, scope: 'PERIODO' },
    { key: 'vencimentosProximos', label: 'Vencem em até 7 dias', value: 1, scope: 'ATUAL' },
  ],
  deadlines: { scope: 'ATUAL', groups: PROJETOS.charts.deadlineBuckets.groups },
  attention: { items: [{ kind: 'ETAPA_ATRASADA', title: 'Projeto Alfa', detail: 'Etapa atrasada', href: '/projetos/p1' }] },
  charts: { deliveriesSeries: PROJETOS.charts.deliveriesSeries, statusDistribution: PROJETOS.charts.statusDistribution },
};
export const COMMERCIAL = {
  indicators: [
    { key: 'propostasAbertas', label: 'Propostas em aberto', value: 3, scope: 'ATUAL' },
    { key: 'ganhos', label: 'Ganhos comerciais', value: 2, scope: 'PERIODO', note: 'x' },
  ],
  note: 'Ganho comercial é a contagem de negócios fechados. Não é faturamento.',
  href: '/paineis/negocios',
};
