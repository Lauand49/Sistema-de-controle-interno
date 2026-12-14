# Implementation Plan: Home, gráficos dos painéis e demonstração

## Overview

Três lotes, com verificação ao fim de cada um. Branch `etapa-11-home-paineis`; commits `[kiro] T<n>: ...`; sem push nem PR antes da avaliação do dono. Integração só com `npm run test:int` em `scitec_test`. Agentes não rodam seed nem `prisma migrate reset`.

## Tasks

- [x] 1. Lote 1: indicadores e ações da Home
  - [x] 1.1 Criar `lib/home/active-cards.ts` e `lib/home/meetings.ts` (puros)
    - `effectiveKind`, `isOpenPhase`, `countActiveCards`, `selectUpcomingMeetings`, conforme o design
    - _Requirements: 1.2, 1.3, 2.1_
  - [x] 1.2 Escrever property test: Cards ativos só contam etapas abertas
    - `tests/home/active-cards.p2.property.test.ts`, 100 execuções, comparando o legado com o oráculo `tests/funnel/support/legacy-funnel-gate.ts`
    - **Property 2: Cards ativos só contam etapas abertas**
    - **Validates: Requirements 1.2, 1.3**
  - [x] 1.3 Escrever property test: Próximas reuniões
    - `tests/home/meetings.p3.property.test.ts`, 100 execuções
    - **Property 3: Próximas reuniões**
    - **Validates: Requirements 2.1**
  - [x] 1.4 Criar `GET /api/home`
    - `app/api/home/route.ts` e `lib/home/service.ts`; métricas comerciais oficiais, escopo por `lib/permissions.ts`, seções de ação com links, `Cache-Control: private, no-store`
    - _Requirements: 1.1, 1.4, 1.5, 2.1, 2.2, 2.3, 2.4, 2.5_
  - [x] 1.5 Escrever property test: Home e painel concordam
    - `tests/home/commercial.p1.property.test.ts`, 100 execuções
    - **Property 1: Home e painel concordam**
    - **Validates: Requirements 1.1**
  - [x] 1.6 Reescrever `app/page.tsx` sobre `/api/home`
    - Indicadores com rótulo de ganho comercial; seções de ação; estados de carregamento, vazio e erro; só o que o perfil pode ver; `components/ui` e tokens
    - _Requirements: 1.6, 2.1, 2.2, 2.3, 2.4, 2.6, 2.7, 2.8_
  - [x] 1.7 Escrever testes de acesso e de componente da Home
    - `tests/access/home-route.test.ts` (personas) e `tests/home/home-page.test.tsx` (jsdom)
    - _Requirements: 1.4, 1.5, 2.5, 2.6, 2.7, 2.8_
  - [x] 1.8 Escrever teste de integração da Home
    - `tests/home/integration/home.int.test.ts` com `assertTestDatabase`
    - _Requirements: 1.1, 1.2, 1.4, 7.2_
  - [x] 1.9 Checkpoint do Lote 1
    - `npx tsc --noEmit`, `npm test`, `npm run test:int`, `npm run build`

- [x] 2. Lote 2: gráficos dos painéis
  - [x] 2.1 Criar `components/charts/BarChart.tsx` e `WeeklySeries.tsx`
    - Valor escrito, tabela `sr-only`, rótulo de escopo, tokens, 360 px
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5_
  - [x] 2.2 Criar `lib/dashboards/commercial-series.ts` e ligar `wonSeries` ao painel de Negócios
    - _Requirements: 3.3, 3.4, 3.5, 4.4_
  - [x] 2.3 Escrever property test: Série semanal soma o total
    - `tests/dashboards/commercial-series.p4.property.test.ts`, 100 execuções
    - **Property 4: Série semanal soma o total**
    - **Validates: Requirements 3.4**
  - [x] 2.4 Usar os gráficos em `PipePhases`, `LeadsSummary` e `CommercialSummary`
    - _Requirements: 3.1, 3.2, 3.3, 3.5_
  - [x] 2.5 Painel de Projetos: status, etapas atrasadas e pendências do cliente
    - `lib/execucao/dashboard.ts` (`clientPendencies`) e `ExecutionDashboardSection`
    - _Requirements: 4.1, 4.2, 4.4_
  - [x] 2.6 Visão da Presidência em `/paineis`
    - _Requirements: 4.3_
  - [x] 2.7 Escrever testes de componentes e de integração dos painéis
    - `tests/charts/*.test.tsx`, ajuste dos testes de painel, integração das pendências do cliente
    - _Requirements: 4.2, 5.1, 5.2, 5.5, 7.2, 7.3_
  - [x] 2.8 Checkpoint do Lote 2
    - `npx tsc --noEmit`, `npm test`, `npm run test:int`, `npm run build`

- [ ] 3. Lote 3: demonstração em `scitec_test`
  - [x] 3.1 Criar `scripts/demo/fixtures.ts` e os comandos `demo:fixtures` e `demo:fixtures:clean`
    - Só `TEST_DATABASE_URL`, `assertTestDatabase`, idempotente, prefixo `[DEMO]`
    - _Requirements: 6.1, 6.2, 6.3, 6.4_
  - [x] 3.2 Carregar a demonstração e conferir os números contra o banco
    - _Requirements: 6.5_
  - [ ] 3.3 Capturas em desktop e celular, temas claro e escuro; fluxo lead → reunião → proposta → fechamento → projeto; teclado; visibilidade por perfil
    - Aberta: capturas, teclado e visibilidade feitos (`/tmp/demo-shots`), mas o passo do plano pela Diretoria de Projetos foi feito pela API (ela não abre o Card do funil de Negócios pela interface; decisão de produto pendente) e o leitor de tela real não foi executado. Ver `docs/HANDOFF.md`.
    - _Requirements: 5.3, 5.4, 6.5_
  - [x] 3.4 Atualizar `docs/HANDOFF.md` e escrever o roteiro do piloto
    - _Requirements: 7.1_

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2", "1.3", "1.4"] },
    { "id": 2, "tasks": ["1.5", "1.6"] },
    { "id": 3, "tasks": ["1.7", "1.8"] },
    { "id": 4, "tasks": ["1.9"] },
    { "id": 5, "tasks": ["2.1", "2.2", "2.5"] },
    { "id": 6, "tasks": ["2.3", "2.4", "2.6"] },
    { "id": 7, "tasks": ["2.7"] },
    { "id": 8, "tasks": ["2.8"] },
    { "id": 9, "tasks": ["3.1"] },
    { "id": 10, "tasks": ["3.2"] },
    { "id": 11, "tasks": ["3.3"] },
    { "id": 12, "tasks": ["3.4"] }
  ]
}
```

## Notes

- Sem migração e sem alteração de schema nesta etapa.
- O `prisma/seed-demo.ts` pré-existente (sem commit, autor não identificado) lê `DATABASE_URL` e é seed; não é usado. A demonstração usa `scripts/demo/fixtures.ts`, que só aceita `TEST_DATABASE_URL` de banco `*_test`.
- Piloto e publicação em produção só depois da avaliação do dono.
