# Design Document — Home, gráficos dos painéis e demonstração

## Overview

A Home deixa de calcular números no navegador a partir de `/api/pipes`. Uma rota nova, `GET /api/home`, monta tudo no servidor para a pessoa da sessão, reaproveitando as funções oficiais: `loadCommercialAggregates` e `calculateCommercialMetrics` para propostas e ganhos, `phaseKind`/`stageType` para o tipo da etapa, as regras de tarefa atrasada de `lib/dashboards/metrics.ts` e `getExecutionDashboard` para projetos. Os painéis ganham gráficos de barras próprios, sem biblioteca nova. A demonstração usa um script de fixtures que só escreve em `scitec_test`.

Decisões:

| Tema | Decisão | Motivo |
|---|---|---|
| Biblioteca de gráficos | Nenhuma. Componentes `components/charts/BarChart.tsx` e `WeeklySeries.tsx` em HTML/SVG com tokens | Evita dependência nova; o valor fica escrito na barra e há tabela equivalente (R5.1, R5.2) |
| Onde calcular | Servidor, por agregação | Mesmo número da Home e do painel; nada de valores de campos no navegador (R1.1, R4.4) |
| Série de ganhos | Semanas a partir do início do período, contando o Primeiro_Fechamento de Cards em Ganho_Vigente | Soma igual ao indicador "ganhos" (R3.4); período "tudo" não tem início e omite a série (R3.5) |
| Fixtures | `scripts/demo/fixtures.ts`, com `assertTestDatabase(TEST_DATABASE_URL)`, idempotente por ids derivados, só prefixo `[DEMO]` | AGENTS.md: agentes não rodam seed; integração só em `_test` (R6.1, R6.2). O `prisma/seed-demo.ts` pré-existente lê `DATABASE_URL` e não é usado |

## Architecture

```mermaid
flowchart LR
  HOME["app/page.tsx"] --> API["GET /api/home"]
  API --> CM["commercial-metrics (oficial)"]
  API --> AC["lib/home/active-cards.ts (puro)"]
  API --> MT["lib/home/meetings.ts (puro)"]
  API --> EX["getExecutionDashboard"]
  PN["/paineis/unidades/NEGOCIOS"] --> UD["GET /api/dashboards/units/[code]"]
  UD --> WS["commercial-series.ts (puro)"]
  PJ["/projetos e /paineis"] --> ED["GET /api/dashboards/execucao"]
  ED --> CP["pendências do cliente abertas"]
```

## Components and Interfaces

### `lib/home/active-cards.ts` (puro)

```ts
export type EffectiveKind = 'reuniao' | 'diagnostico' | 'proposta' | 'ganho' | 'perdido' | 'other';
export function effectiveKind(phase: { name: string; stageType: StageType }): EffectiveKind;
export function isOpenPhase(phase: { name: string; stageType: StageType; isFinal: boolean }): boolean;
export function countActiveCards(phases: { name: string; stageType: StageType; isFinal: boolean; cards: { cancelledAt: Date | null }[] }[]): number;
```

`effectiveKind` usa o mapeamento 1:1 de `stageType` quando classificada e `phaseKind(nome)` quando `NAO_CLASSIFICADA` (R1.2, R1.3).

### `lib/home/meetings.ts` (puro)

`selectUpcomingMeetings(meetings, now, { days: 14, limit: 5 })`: filtra não ocultas, sem `heldAt`, `scheduledAt` em `[now, now + 14 dias]`, ordena por `scheduledAt` e corta em 5 (R2.1).

### `GET /api/home`

`withAuth`, `runtime = 'nodejs'`, `dynamic = 'force-dynamic'`, `Cache-Control: private, no-store`. Período `?periodo=` (padrão `30d`, `parsePeriodo`). Resposta:

```ts
interface HomeDTO {
  period: PeriodDTO;
  activeCards: number;                                   // unidades com canViewUnit
  commercial: { proposalsOpen: number; proposalsConcluded: number; won: number; lost: number } | null; // null sem canViewUnitDashboard da unidade de vendas
  pendingLeads: number | null;                           // null sem canUseNegociosTools
  pendingRequests: number;
  upcomingMeetings: { cardId: string; cardTitle: string; type: 'RD' | 'RP'; scheduledAt: string; href: string }[];
  pendingProposals: { cardId: string; cardTitle: string; phaseName: string; href: string }[];
  overdueTasks: { id: string; title: string; dueDate: string; href: string }[];
  projectsNeedingAttention: { projectId: string; name: string; reason: 'ETAPA_ATRASADA' | 'PENDENCIA_CLIENTE'; href: string }[];
}
```

Links: Card → `/pipe?openCard=<id>`; tarefas → `/tasks`; projeto → `/projetos/<id>`. Projetos só com `canViewProjectDetail`.

### Painel de Negócios

`UnitDashboardDTO.commercial` ganha `wonSeries: { weekStart: string; count: number }[] | null` (`lib/dashboards/commercial-series.ts`, puro, a partir das linhas de `loadCommercialAggregates`). `null` no período "tudo" ou sem ganhos. Componentes: `PipePhases` passa a usar `BarChart` (Situação atual), `LeadsSummary` idem, `CommercialSummary` mostra a série (Atividade no período).

### Painel de Projetos e Presidência

`ExecutionDetailDTO` ganha `clientPendencies: { projectId; projectName; unit; startedAt; reason }[]` (abertas, `endedAt` nulo, só projetos com detalhe). `ExecutionDashboardSection` mostra status em `BarChart`, a lista de etapas atrasadas e as pendências. Em `/paineis`, quem é `isGlobal` vê a seção "Visão da Presidência" com `CommercialSummary` e `ExecutionDashboardSection`.

### Gráficos (`components/charts/`)

`BarChart({ title, scope: 'ATUAL' | 'PERIODO', items: { label; value; href? }[] })`: barras horizontais com largura proporcional, valor escrito ao lado, `<table className="sr-only">` equivalente, legenda de escopo em texto ("Situação atual" ou "No período: 30 dias"). `WeeklySeries` usa colunas com o número acima de cada uma e rolagem interna própria em telas estreitas.

### Demonstração

`scripts/demo/fixtures.ts` (`npm run demo:fixtures` e `demo:fixtures:clean`): lê `TEST_DATABASE_URL` de `.env.test`, chama `assertTestDatabase`, cria pessoas fictícias, funil de vendas classificado, Cards em todas as etapas, eventos comerciais com datas espalhadas em 8 semanas, leads, tarefas e projetos (site, software, dados) com etapas atrasadas e pendências. Ids derivados de chave fixa (repetir não duplica). `clean` apaga só registros com `[DEMO]`.

## Data Models

Nenhuma alteração em `prisma/schema.prisma` e nenhuma migração. A etapa só lê tabelas existentes: `Phase` (`stageType`, `isFinal`), `Card` (`cancelledAt`), `CardMeeting`, `CommercialEvent`, `ProspectLead`, `Task`, `CrossDeptRequest`, `Project`, `ProjectStage` e `ClientPendency`. Os Dados_Demonstrativos são linhas comuns dessas tabelas, com o prefixo `[DEMO]` nos nomes e ids derivados de chave fixa.

## Error Handling

- `/api/home`: 401 sem sessão; 503 `ORG_UNAVAILABLE` se a hierarquia falhar ao montar projetos (a Home mostra erro só nessa seção); demais falhas, 500 genérico.
- Home: cada seção tem estado próprio de vazio; falha geral mostra `ErrorState` com "Tentar de novo".

## Correctness Properties

### Property 1: Home e painel concordam

Para quaisquer linhas agregadas e qualquer período, os números comerciais da Home são iguais aos de `calculateCommercialMetrics`.

**Validates: Requirements 1.1**

### Property 2: Cards ativos só contam etapas abertas

Para qualquer funil gerado, `countActiveCards` é igual ao número de Cards sem `cancelledAt` em Etapas não finais cujo Tipo_Efetivo não é ganho nem perdido; em Etapa `NAO_CLASSIFICADA` o tipo é o de `phaseKind(nome)`.

**Validates: Requirements 1.2, 1.3**

### Property 3: Próximas reuniões

Para qualquer lista de reuniões, `selectUpcomingMeetings` devolve no máximo 5 itens, todos não ocultos, sem `heldAt`, na janela de 14 dias e em ordem crescente de `scheduledAt`.

**Validates: Requirements 2.1**

### Property 4: Série semanal soma o total

Para qualquer conjunto de eventos e período com início, a soma de `wonSeries` é igual a `won` do mesmo período, e as semanas são contíguas e sem sobreposição.

**Validates: Requirements 3.4**

## Testing Strategy

- Propriedades 1 a 4 com `fast-check`, 100 execuções, em `tests/home/` e `tests/dashboards/`.
- Componentes (jsdom): Home (carregando, vazio, erro, links, seções por perfil), `BarChart` (valor em texto, tabela, rótulo de escopo).
- Acesso: `tests/access/home-route.test.ts` com as personas do projeto.
- Integração (`npm run test:int`, `scitec_test`): `/api/home` e as pendências do cliente com dados reais.
- Demonstração: conferência dos números exibidos contra SQL direto em `scitec_test`; capturas em desktop (1440 px) e celular (390 px), temas claro e escuro.
