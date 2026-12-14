# Design Document — Área de análise em /paineis

## Overview

`/paineis` vira uma área com três visões e uma barra de navegação. Cada visão tem uma API própria que monta, no servidor, indicadores, séries e listas a partir de um **Agregador** único por assunto. O recorte (período, filtros e seleção de gráfico) vem da URL e é interpretado por um parser compartilhado. As funções de permissão ficam em `lib/permissions.ts` e são usadas pelas páginas, pelo menu e por todas as rotas.

| Tema | Decisão | Motivo |
|---|---|---|
| Rotas | `/paineis` (Geral), `/paineis/negocios`, `/paineis/projetos`, `/paineis/diretorio` (antigo hub); `/paineis/unidades/[code]` e `/paineis/membros/[userId]` seguem | Preserva links e testes existentes (R6.1) |
| APIs | `GET /api/paineis/geral`, `/negocios`, `/projetos` (indicadores e gráficos) e `GET /api/paineis/negocios/cards`, `/api/paineis/projetos/lista` (detalhe do recorte) | Gráfico, total e lista usam o mesmo Agregador (R5.7) |
| Biblioteca de gráficos | Sem biblioteca nova: componentes SVG/HTML próprios em `components/charts/` (colunas agrupadas, barras empilhadas, linha, rosca, linha do tempo), com tokens e `<table>` equivalente | Os componentes da Etapa 11 já cobrem valor em texto e tema; as formas novas são simples; evita dependência e problemas de tema e SSR. Reavaliar se eixos e interação ficarem frágeis (R6.7) |
| Acesso a Negócios | `canViewPanelNegocios(p) = canViewUnitDashboard(p, 'NEGOCIOS')` | Membros de Negócios e quem tem `globalRole`; DIREX não tem papel identificável (ver abaixo) |
| Datas | `lib/dashboards/period.ts` (America/Sao_Paulo) ampliado com intervalo personalizado e Periodo_Anterior | Regra única de fuso |
| Banco | Sem migração e sem campo novo | R7 e pedido do dono |

### DIREX

Não existe `DIREX` no código, no schema nem nas specs. Os papéis semeados são `PRESIDENCIA` e `VICE_PRESIDENCIA` (com `globalRole`), `DIRETORIA_PROJETOS` (autoridade de projetos) e `DIRETORIA_COMERCIAL` (sem titulares por padrão e sem permissão associada). Por isso a Visao Negócios fica com Membros_de_Negocios e Acima_do_Departamento (`globalRole`). **Decisão pendente do dono:** dizer quem é a DIREX (por exemplo Presidência + Vice + titulares de `DIRETORIA_PROJETOS` e `DIRETORIA_COMERCIAL`, ou um papel novo). Nada foi ampliado.

## Architecture

```mermaid
flowchart LR
  URL["URL: periodo, filtros, seleção"] --> P["lib/paineis/params.ts (parser)"]
  P --> G["GET /api/paineis/geral"]
  P --> N["GET /api/paineis/negocios (+ /cards)"]
  P --> J["GET /api/paineis/projetos (+ /lista)"]
  G --> AP["Agregador de projetos"]
  G --> AC["Agregador comercial (se permitido)"]
  N --> AC
  J --> AP
  AC --> CM["commercial-metrics / commercial-repository"]
  AP --> EX["lib/execucao (deadlines, dashboard)"]
  PERM["lib/permissions.ts"] --> G & N & J
```

## Components and Interfaces

### Permissões (`lib/permissions.ts`)

```ts
export function canViewPanelGeral(p): boolean;          // isActive
export function canViewPanelProjetos(p): boolean;       // canViewProjectSummary (todo ativo)
export function canViewPanelNegocios(p): boolean;       // canViewUnitDashboard(p, salesUnitCode) — Membro_de_Negocios ou globalRole
export function canViewCommercialInGeral(p): boolean;   // = canViewPanelNegocios
```

Detalhe de projeto (listas, pendências, valores, links) continua em `canViewProjectDetail`.

### Parser de filtros (`lib/paineis/params.ts`)

Entrada `URLSearchParams`. Saída tipada ou erro 400. Campos comuns: `periodo` (`7d|30d|90d|custom`), `de`, `ate` (AAAA-MM-DD, São Paulo, `ate >= de`, máximo 366 dias), `comparar` (`1`). Negócios: `resp` (userId), `etapa` (phaseId), `origem` (valor de origem do lead), `agrupar` (`semana|mes`), seleção `serie` (`propostas|ganhos|perdas`), `bucket` (início do bucket), `fase`. Projetos: `setor` (código), `situacao` (status), `prazo` (`atrasado|hoje|7d|30d|depois`), `resp` somente se o vínculo for confiável (membro da Equipe_Ativa da etapa; ver Data Models).

### Agregadores (puros sobre linhas lidas do banco)

- Projetos (`lib/paineis/projetos-aggregate.ts`): recebe linhas de projetos/etapas já filtradas por permissão, aplica o Recorte e devolve as contagens e a lista. `stackedBySector`, `deadlineBuckets`, `statusDistribution`, `deliveriesSeries`.
- Comercial (`lib/paineis/negocios-aggregate.ts`): recebe linhas de eventos e cards, aplica o Recorte e devolve `groupedSeries` (propostas concluídas, ganhos, perdas por bucket), `pipelineByPhase`, `leadsByOrigin`, `leadsByAssignee`, `conversion` (ou `null`), e `cardsOf(recorte)`.

Regra de ouro: `lista.length === total` e `soma(buckets) === total` para o mesmo Recorte (Properties 1 e 2).

### Gráficos (`components/charts/`)

Existentes: `BarChart`, `WeeklySeries`, `ChartScope`. Novos: `GroupedColumns`, `StackedBars`, `LineSeries`, `DonutChart`, `DeadlineTimeline`. Todos: valor em texto, `<table>` sr-only, rótulo de escopo, elementos interativos como `<button>`/`<a>` focáveis, tokens (`chart-1` a `chart-6`) mais padrão/forma para não depender de cor, 360 px sem rolagem da página.

### Páginas

`PanelNav` (abas por link com `aria-current`), `ActiveFilters` (chips e "Limpar filtros"), `PeriodControls` (7/30/90, personalizado, comparar), `DrillDownPanel` (lista do recorte, carregada pela API de detalhe e fechável por Esc). O hub antigo vira `/paineis/diretorio`.

## Data Models

Nenhuma alteração em `prisma/schema.prisma`. Lê `CommercialEvent` (`RP_CONCLUDED`, `CLOSED_WON`, `LOST`), `Card`/`Phase`, `ProspectLead` (origem e responsável, conforme os campos existentes), `Project`, `ProjectStage` (unidade executora, prazo efetivo), `ProjectStageMember` e `ClientPendency`. "Responsável" em Projetos só aparece se houver vínculo confiável (membro ativo da equipe da etapa); caso contrário o filtro é omitido e isso fica registrado.

## Error Handling

401 sem sessão; 403 sem acesso à Visao ou ao detalhe; 400 com mensagem em português para parâmetros inválidos; 503 `ORG_UNAVAILABLE` quando a hierarquia falhar ao montar detalhe de projetos (a seção mostra erro isolado); demais falhas, 500 genérico. A interface mostra `LoadingState`, `EmptyState` e `ErrorState` ("Tentar de novo") por seção.

## Correctness Properties

### Property 1: Gráfico, total e lista concordam

Para qualquer conjunto de registros e qualquer Recorte, a soma dos buckets de uma série é igual ao total do indicador e ao tamanho da lista de detalhes do mesmo Recorte.

**Validates: Requirements 5.7, 3.2, 4.4**

### Property 2: Situação atual não depende do período

Para qualquer conjunto de registros, os indicadores rotulados como Situação atual (pipeline por etapa, etapas por setor, status, grupos de prazo) são iguais para quaisquer duas janelas de datas.

**Validates: Requirements 5.6**

### Property 3: Sem dados de Negócios para quem não pode ver

Para qualquer pessoa sem acesso à Visao Negócios, as respostas de Geral e Projetos não contêm campos comerciais, e as rotas de Negócios respondem 403.

**Validates: Requirements 1.5, 1.8**

### Property 4: Comparação com o período anterior

Para qualquer período com duração D, o Periodo_Anterior tem duração D, termina no instante em que o período começa e não se sobrepõe a ele.

**Validates: Requirements 5.1**

### Property 5: Filtros na URL são ida e volta

Para qualquer conjunto válido de filtros, serializar para a URL e interpretar de novo devolve o mesmo conjunto; um valor inválido é recusado com 400.

**Validates: Requirements 5.4, 5.8**

## Testing Strategy

Propriedades 1 a 5 com `fast-check` (100 execuções). Acesso por persona (`tests/access/paineis-*.test.ts`: menu, URL, filtros e respostas dos gráficos). Componentes em jsdom (valor em texto, tabela, teclado, vazio, erro). Integração em `scitec_test` (`npm run test:int`): totais e listas filtradas contra SQL independente. Demonstração: fixtures ampliadas e capturas em 1440 px e 390 px, temas claro e escuro.


## Refinamento dos gráficos (Lote 4)

- Componentes: `ColumnChart` (colunas verticais simples, rótulo acima, eixo inteiro, reserva de espaço no topo) substitui `LineSeries` em Geral e Projetos; `HorizontalBars` (barra simples, escala comum, valor à direita) para situação, etapas, origem e responsável; `PairedBars` para "No prazo" × "Atrasadas"; `CounterStrip` para prazos; `GroupedColumns` ganha totais no cabeçalho, escala única e seletor de série no celular; `ChartFrame` comum (título, subtítulo "Situação atual" ou período, total principal, "Ver dados", tooltip só de contexto). `DonutChart`, `StackedBars` e `DeadlineTimeline` deixam de ser usados nas visões (remover se ficarem sem uso).
- Eixo inteiro: `niceIntegerTicks(max)` em `components/charts/chart-kit` (3 a 5 linhas, passo inteiro, máximo sempre maior ou igual ao maior valor mais folga para o rótulo).
- Os agregadores e as APIs não mudam, exceto para expor o que faltar: contagem de ocultos por permissão, subtotal de etapas abertas e datas de início/fim de cada intervalo. Sem migração.
- Pular para o conteúdo: link no layout de `/paineis` apontando para `#conteudo`.
