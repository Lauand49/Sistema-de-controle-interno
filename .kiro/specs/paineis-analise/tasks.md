# Implementation Plan: Área de análise em /paineis

## Overview

Três lotes com verificação ao fim de cada um. Branch `etapa-12-redesign-paineis`. Commits `[kiro] T<n>: ...`, arquivos pelo nome (nunca `git add -A`: há alterações locais alheias). Integração só com `npm run test:int` em `scitec_test`; agentes não rodam seed nem `prisma migrate reset`. Merge fica com o dono.

## Tasks

- [x] 1. Lote 1: estrutura e acesso
  - [x] 1.1 Funções de permissão em `lib/permissions.ts`
    - `canViewPanelGeral`, `canViewPanelProjetos`, `canViewPanelNegocios`, `canViewCommercialInGeral`
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5_
  - [x] 1.2 Parser de filtros e períodos
    - `lib/paineis/params.ts` e ampliação de `lib/dashboards/period.ts` (intervalo personalizado, Periodo_Anterior)
    - _Requirements: 5.1, 5.4, 5.8_
  - [x] 1.3 Escrever property tests do parser e do período
    - **Property 4: Comparação com o período anterior**
    - **Property 5: Filtros na URL são ida e volta**
    - **Validates: Requirements 5.1, 5.4, 5.8**
  - [x] 1.4 Navegação e rotas das visões
    - `PanelNav`, `/paineis`, `/paineis/negocios`, `/paineis/projetos`, `/paineis/diretorio`, menu lateral, acesso negado
    - _Requirements: 1.6, 6.1_
  - [x] 1.5 APIs `GET /api/paineis/{geral,negocios,projetos}` com indicadores do topo
    - Indicadores, escopo por permissão, 403, 400
    - _Requirements: 1.5, 1.7, 1.8, 2.1, 2.3, 2.4, 3.6, 4.5_
  - [x] 1.6 Escrever testes de acesso por persona e property test de ausência de dados de Negócios
    - **Property 3: Sem dados de Negócios para quem não pode ver**
    - **Validates: Requirements 1.5, 1.8**
  - [x] 1.7 Checkpoint do Lote 1
    - `npx tsc --noEmit`, `npm test`, `npm run build`

- [ ] 2. Lote 2: gráficos e interações
  - [ ] 2.1 Componentes de gráfico novos
    - `GroupedColumns`, `StackedBars`, `LineSeries`, `DonutChart`, `DeadlineTimeline`
    - _Requirements: 6.3, 6.4, 6.5, 6.7_
  - [ ] 2.2 Agregadores de Negócios e de Projetos e rotas de detalhe
    - `negocios-aggregate.ts`, `projetos-aggregate.ts`, `/api/paineis/negocios/cards`, `/api/paineis/projetos/lista`
    - _Requirements: 3.1, 3.3, 3.4, 3.5, 4.1, 4.2, 4.3, 4.4, 5.7_
  - [ ] 2.3 Escrever property tests dos agregadores
    - **Property 1: Gráfico, total e lista concordam**
    - **Property 2: Situação atual não depende do período**
    - **Validates: Requirements 3.2, 4.4, 5.6, 5.7**
  - [ ] 2.4 Visões completas com filtros, chips, "Limpar filtros", comparação e drill-down
    - `ActiveFilters`, `PeriodControls`, `DrillDownPanel`
    - _Requirements: 2.2, 3.1, 3.2, 3.3, 4.4, 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 6.2, 6.6_
  - [ ] 2.5 Testes de componentes e de integração
    - jsdom (valor, tabela, teclado, vazio, erro, filtros na URL) e `tests/paineis/integration/*.int.test.ts`
    - _Requirements: 6.4, 7.1, 7.3_
  - [ ] 2.6 Checkpoint do Lote 2
    - `npx tsc --noEmit`, `npm test`, `npm run test:int`, `npm run build`

- [ ] 3. Lote 3: validação visual e entrega
  - [ ] 3.1 Ampliar `scripts/demo/` com volumes por semana e setor, semanas vazias e prazos variados
    - _Requirements: 7.2_
  - [ ] 3.2 Conferir totais e listas filtradas contra o banco
    - `scripts/demo/verify.ts` ampliado
    - _Requirements: 7.3_
  - [ ] 3.3 Capturas de Geral, Negócios e Projetos em desktop e celular, temas claro e escuro, teclado e perfis
    - _Requirements: 6.4, 6.5, 7.4_
  - [ ] 3.4 Atualizar `docs/HANDOFF.md`, `docs/DESIGN.md`, e abrir o PR da Etapa 12
    - Matriz de acesso, escolha da biblioteca, ponto de decisão DIREX, pendência da Diretoria de Projetos
    - _Requirements: 1.4, 6.7_

## Notes

- Sem migração e sem campo novo no banco.
- O PR da Etapa 12 usa base `main`. Se a Etapa 11 (PR #16) ainda não tiver entrado, o PR é aberto contra `etapa-10-fluxo-comercial` e a base é trocada depois, conferindo que o diff mostra só o redesign.
- A pendência de a Diretoria de Projetos acessar o plano comercial pela interface é separada e continua antes do piloto.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2"] },
    { "id": 1, "tasks": ["1.3", "1.4", "1.5"] },
    { "id": 2, "tasks": ["1.6"] },
    { "id": 3, "tasks": ["1.7"] },
    { "id": 4, "tasks": ["2.1", "2.2"] },
    { "id": 5, "tasks": ["2.3", "2.4"] },
    { "id": 6, "tasks": ["2.5"] },
    { "id": 7, "tasks": ["2.6"] },
    { "id": 8, "tasks": ["3.1"] },
    { "id": 9, "tasks": ["3.2"] },
    { "id": 10, "tasks": ["3.3"] },
    { "id": 11, "tasks": ["3.4"] }
  ]
}
```
