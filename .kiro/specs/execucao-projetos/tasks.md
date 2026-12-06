# Implementation Plan: Execução pós-venda dos projetos

## Overview

Implementação incremental em TypeScript (Next.js 14 App Router + Prisma/Postgres), seguindo o `design.md` e o `requirements.md` desta Spec como fonte de verdade. Ordem pensada para reduzir retrabalho: branch → estrutura organizacional e permissões (módulos puros, sem banco) → modelo de dados e migração → camada organizacional no servidor → regras puras de projeto e prazos → repositório e serviço → rotas → notificações → interface → painel → documentação e verificações.

Escopo: somente a Spec `execucao-projetos`. A Spec `fluxo-comercial-funil-dashboard` **não** tem tarefas geradas nesta etapa. Os pontos de contato (plano confirmado no Card, `Card.finalNegotiatedValue`, PDF da proposta, chamada do Fechamento a `createProjectFromCardPlan` e a `cancelProjectByCommercialReversal`) são entregues aqui como **portas** com dublês de teste (tarefa 6.1); a ligação real fica para as tarefas daquela Spec.

Convenções:
- Branch própria `etapa-9-execucao-projetos`; nenhum commit direto em `main` nem nas branches `etapa-*` existentes; commits `[kiro] T<n>: ...`.
- Testes em `tests/execucao/`. Unitários em `{modulo}.test.ts`; cada propriedade do design em arquivo próprio `{modulo}.p{N}.property.test.ts`, com `fc.assert(..., { numRuns: 100 })` e o comentário `Feature: execucao-projetos, Property N`.
- Geradores e dublês em `tests/execucao/support/` (um arquivo por área, para evitar conflitos entre tarefas paralelas). Testes de componentes com `// @vitest-environment jsdom` na primeira linha.
- Testes de integração em `tests/execucao/integration/*.int.test.ts`, só com `npm run test:int`, `TEST_DATABASE_URL` de banco terminado em `_test` e `assertTestDatabase()` no `beforeAll`. Agentes não rodam seed, `prisma migrate reset` nem migrações em `scitec_dev`/produção.
- Migração aditiva com a data real do dia no nome; sem remover nem alterar colunas, tabelas ou índices existentes (preservar os índices parciais do `schema.prisma`).
- Toda rota nova: `runtime = 'nodejs'`, `dynamic = 'force-dynamic'`, `withAuth`; permissão decidida por funções de `lib/permissions.ts` (fonte única, sem dependência de banco); mensagens em português sem detalhe técnico; autor sempre da sessão.
- UI nova usa `components/ui`, tokens do Tailwind e `lucide-react` (guia `docs/DESIGN.md`); sem emoji, sem cor fixa.
- Pendências técnicas mantidas, **sem inventar decisão de produto**: P-1 (provedor de e-mail), P-6 (extensão da IA, na Spec do fluxo), P-7 (diretório de seleção da equipe; implementado só com validação de membro ativo), P-8 (arquivo na entrega; só nota e link), P-11 (destinatários do sinal de bloqueio) e P-14 (persistência do bloqueio). Se surgir dúvida de produto durante a implementação, parar e perguntar.

## Tasks

- [x] 1. Branch e linha de base
  - [x] 1.1 Criar a branch da Etapa 9 e registrar a linha de base verde
    - Criar `etapa-9-execucao-projetos` a partir da branch que contém a barra lateral e o `design.md` atualizado (`git switch -c etapa-9-execucao-projetos`); nenhum commit direto em `main` nem em `etapa-*` existentes
    - Rodar `npm test`, `npx tsc --noEmit` e `npm run build` para registrar a linha de base antes de alterar código
    - Não rodar `prisma migrate dev/reset`, seed nem testes de integração contra `scitec_dev` ou produção (AGENTS.md)
    - _Requirements: 12.2, 12.4_
- [x] 2. Estrutura organizacional e permissões (sem banco)
  - [x] 2.1 Implementar `lib/org/types.ts` e `lib/org/graph.ts`
    - Tipos `PersonOrg`, `OrgSnapshot`, `UnitAuthority` e funções puras `coverageChain`, `unitAuthority` e `derivePersonOrg`, conforme o design (sem Prisma, sem Node, sem `server-only`)
    - `coverageChain` é segura contra ciclos (conjunto de visitados); `unitAuthority` devolve `MANAGED` só com gerente oficial **ativo**, `VACANT` com o `Responsavel_Imediato` (primeiro papel da cadeia com titular ativo) e `delegateIds` eficazes, ou `UNMANAGED` sem titular na cadeia e sem delegação eficaz
    - Delegação só é eficaz com a unidade `VACANT`, não revogada e assessor ativo; `derivePersonOrg` calcula `roles`, `projectAuthority`, `managedUnits`, `coveredUnits`, `delegatedUnits` e `appointableUnits` (titular do `Superior_da_Unidade`)
    - _Requirements: 4.1, 4.6, 4.8, 4.9, 4.10, 4.18, 11.1, 11.6_
  - [x] 2.2 Escrever testes unitários e geradores do grafo organizacional
    - Criar `tests/execucao/support/arb-org.ts` (`arbOrgSnapshot` com grafos válidos e malformados com ciclo, unidades sem superior, papéis sem titular, titulares inativos, delegações revogadas e de assessor inativo)
    - `tests/execucao/org-graph.test.ts`: gerente oficial ativo; gerente oficial inativo (vacância); cobertura no 1º nível; cobertura só no 2º nível; vacância sem titular em toda a cadeia (`UNMANAGED`); delegação mantém a unidade operável sem titular na cadeia; delegação deixa de ser eficaz quando entra gerente ativo; estrutura inicial D-16 (Vice cobre AdmJurFin e Gente, Diretoria de Projetos cobre os cinco setores, Diretoria Comercial cobre Negócios e Mídias)
    - _Requirements: 4.6, 4.8, 4.9, 4.18, 11.2_
  - [x] 2.3 Escrever property test: A autoridade de uma unidade é única, determinística e sem excesso
    - `tests/execucao/org-graph.p10.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário de rastreio `Feature: execucao-projetos, Property 10`
    - **Property 10: A autoridade de uma unidade é única, determinística e sem excesso**
    - **Validates: Requirements 4.6, 4.8, 4.9, 4.16, 4.18**
  - [x] 2.4 Escrever property test: Cadeia de cobertura é finita e sem ciclos
    - `tests/execucao/org-graph.p11.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário de rastreio `Feature: execucao-projetos, Property 11`
    - Incluir grafos com papel que responde a si mesmo, ciclos de 2 e 3 papéis e unidade sem superior
    - **Property 11: Cadeia de cobertura é finita e sem ciclos**
    - **Validates: Requirements 4.8, 4.18**
  - [x] 2.5 `lib/permissions.ts`: dados organizacionais em `Person` e predicado único de gerência
    - Acrescentar `org?: PersonOrg` a `Person` (importando só o tipo de `lib/org/types.ts`); implementar `managerUnitCodes`, `actingCapacity` e reescrever `isUnitManager` (oficial, cobertura ou delegação); sem `org`, manter a derivação atual a partir de `departmentRole`/`sectors`
    - Reescrever `isDepartmentManager`, `managedSectors` e `isSectorManager` a partir de `managerUnitCodes` e criar `managesAnyDepartment`
    - O arquivo continua isomórfico: nenhum import de Prisma, de `server-only` ou de `lib/org/load.ts`
    - _Requirements: 4.6, 11.9, 11.10_
  - [x] 2.6 `lib/permissions.ts`: levar a cobertura a todas as funções de gerência existentes
    - Aplicar a tabela do design: `canViewUnit`/`canEditUnit` (quem gerencia ou cobre a unidade a vê e edita), `canApproveUserInto`, `canManageSectorMembers`, `canViewPendingUsers`, `canDeactivate`, `canViewAudit`, `progressScope`, `canAssignLeads`, `canDeleteRequest`, `personType` e `personTitle`
    - Rodar `tests/access`, `tests/dashboards` e `tests/navigation` para provar que o comportamento sem `org` não mudou
    - _Requirements: 4.6, 4.16, 11.9, 11.10, 12.5_
    - Revisão pós-Bloco 2: `personType`/`personTitle` mantêm o cargo oficial visível para quem exerce por cobertura ou delegação (D-32); `Person.orgUnavailable` bloqueia só as ações de projeto e de organização que dependem do grafo, inclusive para Presidência/Vice, sem recorrer às permissões antigas (D-36, R11.14)
    - Alinhamento pós-Bloco 2: `personTitle` devolve **só o cargo oficial** e não acrescenta rótulo; os rótulos de cobertura e delegação saem em `personActingLabels` (D-44, ajusta o texto acima). As funções de gerência reconhecem cobertura e delegação **quando `org` está presente**; nas áreas que não carregam `org` por ação (funil, card, tarefa, lead, auditoria, painéis) vale só o gerente oficial pelas colunas legadas, risco de acesso a menos, nunca a mais (R4.6; `design.md`, "Conflitos e pontos abertos", item 1). **Decisão D-50:** cobertura e delegação passam a valer também nessas áreas, por verificação escopada por ação (`withUnitOrg`), fail-closed 503; em implementação: rotas de cards/pipes/fields, tasks/requests/leads, audit/users/dashboards
  - [x] 2.7 `lib/permissions.ts`: funções novas de projeto e nova assinatura de nomeação
    - Criar `isProjectDirector`, `canManageOrgRoles`, `canDelegateManager`, `canRevokeDelegation(actor, delegation)` (quem concedeu, Presidência ou Vice), `canViewProjectSummary`, `canViewProjectDetail`, `canActOnStage` e `canHandleClientPendency`
    - Mudar `canManageManagers` para `(actor, unitCode)`: Presidência, Vice ou titular do `Superior_da_Unidade` (`org.appointableUnits`); atualizar **todos** os chamadores existentes (`grep -rn canManageManagers app lib components tests`) no mesmo passo, para o build não quebrar
    - _Requirements: 3.14, 4.10, 4.12, 5.9, 8.1, 8.3, 11.4, 11.6_
    - Revisão pós-Bloco 2: `canViewProjectDetail` passa a incluir Presidência e Vice em somente leitura, sem permissão de escrita nova (D-28, R8.3); as funções de ação com `org` indisponível negam, inclusive para Presidência/Vice (D-36)
  - [x] 2.8 Escrever testes unitários da matriz de permissões com cobertura e delegação
    - `tests/execucao/permissions-coverage.test.ts`: para cada função de gerência, `org` presente e ausente; unidade coberta, delegada, gerida e fora de qualquer conjunto; Presidência/Vice mantêm as permissões atuais; titular de outra diretoria não nomeia; assessor sem delegação não ganha nada
    - Gerador `arbPersonWithOrg` em `tests/execucao/support/arb-person-org.ts`
    - _Requirements: 4.6, 4.10, 4.16, 11.6, 11.10, 11.13_
  - [x] 2.9 Escrever property test: A cobertura chega a todas as funções de gerência
    - `tests/execucao/permissions-coverage.p17.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário de rastreio `Feature: execucao-projetos, Property 17`
    - **Property 17: A cobertura chega a todas as funções de gerência**
    - **Validates: Requirements 4.6, 4.10, 4.16, 11.10**
  - [x] 2.10 Escrever property test: A nomeação respeita a hierarquia
    - `tests/execucao/permissions-appoint.p18.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário de rastreio `Feature: execucao-projetos, Property 18`
    - **Property 18: A nomeação respeita a hierarquia**
    - **Validates: Requirements 11.6**
- [x] 3. Modelo de dados e migração
  - [x] 3.1 Atualizar `prisma/schema.prisma` (somente adições)
    - Modelos e enums do design: `OrgRole`, `OrgRoleHolder`, `UnitManagerAssignment` (`unitId @unique`), `ManagerDelegation`, `ProjectStatus`, `ProjectStageStatus`, `DeadlineSuggestionStatus`, `Project`, `ProjectStage` (com `releasedAt`), `ProjectStageMember`, `ProjectDeadlineSuggestion`, `ClientPendency` (com `stageId` obrigatório), `ProjectEvent` e `Notification`
    - Colunas e relações novas e opcionais em `Unit` (`reportsToRoleId`, `managerAssignment`, `delegations`, `projectStages`), `Card` (`projects`) e as relações inversas nomeadas em `User`
    - Não alterar nem remover colunas, tabelas, índices ou constraints existentes; preservar os índices parciais documentados no topo do schema
    - _Requirements: 11.1, 12.2_
  - [x] 3.2 Gerar e revisar a migração aditiva com a data real do dia
    - `npx prisma migrate diff --from-migrations prisma/migrations --to-schema-datamodel prisma/schema.prisma --script` (sem tocar em nenhum banco); salvar em `prisma/migrations/<AAAAMMDDHHMMSS real>_execucao_projetos/migration.sql`; remover qualquer `DROP INDEX` dos índices parciais existentes
    - Acrescentar à mão os índices parciais `Project_one_open_per_card`, `ManagerDelegation_one_active_per_unit` e `OrgRoleHolder_active`
    - Acrescentar o backfill idempotente de `UnitManagerAssignment` (a partir de `User.departmentRole = 'GERENTE'` e `SectorMember.role = 'GERENTE'`, `ON CONFLICT DO NOTHING`) e a carga inicial idempotente da estrutura D-16 (`OrgRole` com `globalRole` em Presidência/Vice, `reportsToId`, `Unit.reportsToRoleId` por `code`), sem atribuir nenhum titular
    - Não aplicar a migração em `scitec_dev` nem em produção; ela só é aplicada em `scitec_test` pelos testes de integração
    - _Requirements: 11.1, 11.2, 12.2, 12.5_
  - [x] 3.3 Gerar o cliente Prisma e ajustar os tipos compartilhados
    - `npx prisma generate`; acrescentar `org?: PersonOrg` ao tipo `User` em `types/index.ts` (herdado de `Person`) e garantir que `toUserDTO` o repassa sem expor dados de terceiros
    - `npx tsc --noEmit` deve passar
    - _Requirements: 11.9_
  - [ ] 3.4 Escrever testes de integração da migração (`scitec_test`)
    - `tests/execucao/integration/migration.int.test.ts` com `assertTestDatabase()` no `beforeAll`: aplica as migrações em banco com gerentes já existentes; o backfill reproduz exatamente os gerentes atuais; reaplicar é idempotente; índices únicos (um Project não cancelado por Card, uma delegação ativa por unidade, um gerente oficial por unidade) rejeitam violações; a estrutura inicial D-16 existe e nenhuma `OrgRoleHolder` foi criada
    - Rodar somente com `npm run test:int` e `TEST_DATABASE_URL` terminada em `_test`
    - NÃO VERIFICADA: escrita e compilada, nunca executada; pendente de npm run test:int em banco *_test
    - _Requirements: 11.2, 12.2, 12.5_
- [ ] 4. Camada organizacional no servidor
  - [x] 4.1 Implementar `lib/org/load.ts` e entregar `Person.org` em toda requisição autenticada
    - `import 'server-only'`: monta o `OrgSnapshot` com poucas consultas e chama `derivePersonOrg` (nunca confiado ao cliente). O texto original previa `getActor`/`withAuth` trazendo `org` em toda requisição; isso foi substituído (D-38, ver o sub-bullet "Alinhamento pós-Bloco 2")
    - Função utilitária para as ações de escrita de projeto recarregarem a situação da unidade no instante da ação (R4.18)
    - _Requirements: 4.18, 11.9_
    - Revisão pós-Bloco 2: falha no carregamento da hierarquia define `Person.orgUnavailable` em vez de recorrer às permissões antigas; outras áreas seguem com a derivação atual (D-36, R11.14). Este sub-bullet foi superado pelo seguinte quanto ao mecanismo de falha
    - Alinhamento pós-Bloco 2: implementado como **carga escopada por ação** (`loadActorOrgForUnits`, `loadUnitAuthorities`/`loadUnitAuthority`; `loadOrgSnapshot`/`loadPersonOrg` só para carga ampla). `findUserDTO`/`getActor`/`withAuth` devolvem só dados básicos, sem `org`; só `/api/me` devolve um resumo `org` **não autoritativo** para a interface. Sem cache de autorização. Falha de leitura lança `OrgUnavailableError` (`lib/org/errors.ts`; 503 `ORG_UNAVAILABLE`) para todos, inclusive Presidência e Vice; `Person.orgUnavailable` só aparece em `/api/me` (D-38, D-40, R11.14)
  - [x] 4.2 Implementar `lib/org/manager-service.ts` (único escritor de gerência)
    - `appointManager` (valida `canManageManagers`; 409 `confirmReplace` quando há gerente anterior; grava `UnitManagerAssignment`, espelha nas colunas legadas quando aplicável, rebaixa o anterior, `AuditLog` `UNIT_MANAGER_APPOINTED`; se o nomeado tinha delegação ativa nessa unidade, encerra-a na mesma transação e marca `fromDelegation: true`) e `clearManager`
    - `grantDelegation` (exige `canDelegateManager`, unidade `VACANT` e assessor ativo, do tipo Assessor, membro da própria unidade; `AuditLog` `MANAGER_DELEGATION_GRANTED`; não altera `coveredUnits` de ninguém) e `revokeDelegation` (`canRevokeDelegation`; encerra só as permissões delegadas; `AuditLog` `MANAGER_DELEGATION_REVOKED`)
    - Funções recebem `tx`/`db` injetado para teste com dublê
    - _Requirements: 4.1, 4.2, 4.10, 4.11, 4.12, 4.13, 4.14, 11.6, 11.7_
    - Revisão pós-Bloco 2: `appointManager` recusa quem não é membro ativo da unidade (422 `MANAGER_NOT_MEMBER`; departamento: `departmentId`, setor: `SectorMember`; D-37, R4.21); `grantDelegation` recusa nova delegação com outra ativa (409 `DELEGATION_ALREADY_ACTIVE`; D-31, R4.19); rótulos de exercício em `lib/org/labels.ts` (D-32, R4.20)
    - Alinhamento pós-Bloco 2: a pessoa gerencia o seu único departamento e os setores de que é membro; gerenciar dois ou mais departamentos não é suportado: decisão fechada em D-48 (D-39, D-47, C-12). Nova delegação com outra ativa: D-43. Pendência: `grantDelegation` avalia a vacância com `loadOrgSnapshot` (snapshot inteiro) em vez da carga escopada (`design.md`, "Conflitos e pontos abertos", item 3); as rotas `members` POST/DELETE leem a hierarquia fora da transação (item 4)
  - [x] 4.3 Religar as rotas existentes de gerência ao `manager-service`
    - `/api/units/[code]/manager`, `/api/units/[code]/members/[userId]` e `/api/users/[id]/hierarchy` (desativação e troca de departamento) passam a escrever gerência só por `appointManager`/`clearManager`, mantendo as respostas e os códigos de erro atuais (`confirmReplace`) e a auditoria existente
    - Conferir por busca (`grep -rn "departmentRole\|role: 'GERENTE'" app lib`) que nenhuma outra rota escreve gerência fora do serviço
    - _Requirements: 4.1, 4.2, 11.6, 11.7, 12.5_
  - [x] 4.4 Criar as rotas de papéis e de delegação
    - `POST /api/org/roles/[code]/grant` e `/revoke` (somente `canManageOrgRoles`; `AuditLog` `ORG_ROLE_GRANTED`/`ORG_ROLE_REVOKED`; recusa papéis de fonte `globalRole`)
    - `POST /api/units/[code]/delegation` (delegar) e `DELETE` (revogar), com respostas 409 `UNIT_NOT_VACANT`, 422 `DELEGATE_NOT_ELIGIBLE`, 403 conforme a tabela de erros do design; `runtime = 'nodejs'`, `dynamic = 'force-dynamic'`, `withAuth`
    - _Requirements: 4.10, 4.11, 4.12, 11.4, 11.5_
  - [x] 4.5 Escrever testes unitários do `manager-service` com banco simulado
    - `tests/execucao/manager-service.test.ts`: nomear em unidade vaga e ocupada (confirmação), uma pessoa gerenciando o seu departamento e setores de que é membro (nomear quem não é membro é recusado com `MANAGER_NOT_MEMBER`; dois departamentos não é suportado, D-39), desativação limpa o vínculo, delegação feliz e recusada (unidade ocupada, assessor de outra unidade, gerente, inativo), revogação por quem concedeu, pela Presidência/Vice e negada a outro titular, nomeação do delegado encerra a delegação com `fromDelegation`
    - _Requirements: 4.1, 4.2, 4.10, 4.11, 4.12, 4.14_
  - [x] 4.6 Escrever property test: Gerência oficial única, uma pessoa em várias unidades
    - `tests/execucao/manager-service.p16.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário de rastreio `Feature: execucao-projetos, Property 16`
    - **Property 16: Gerência oficial única, uma pessoa em várias unidades**
    - Alinhamento pós-Bloco 2: "várias unidades" = o seu único departamento mais os setores de que é membro; o gerador não produz gerência de dois departamentos nem de unidade da qual a pessoa não é membro (D-37, D-39, D-47; R4.21; `design.md`, Property 16)
    - **Validates: Requirements 4.1, 4.2, 11.7**
  - [x] 4.7 Escrever property test: A delegação só tem efeito durante a vacância e termina na nomeação
    - `tests/execucao/manager-service.p19.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário de rastreio `Feature: execucao-projetos, Property 19`
    - **Property 19: A delegação só tem efeito durante a vacância e termina na nomeação**
    - **Validates: Requirements 4.10, 4.11, 4.12, 4.13, 4.14**
  - [x] 4.8 Escrever property test: A delegação acrescenta e a revogação é restrita
    - `tests/execucao/manager-service.p20.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário de rastreio `Feature: execucao-projetos, Property 20`
    - **Property 20: A delegação acrescenta e a revogação é restrita**
    - **Validates: Requirements 4.10, 4.12**
  - [x] 4.9 Estender a matriz de acesso às rotas organizacionais
    - Criar o arquivo próprio `tests/access/org-routes.test.ts` (sem editar `tests/access/matrix.test.ts`) com as rotas novas e a rota de nomeação alterada, com as personas: Presidente, Vice, titular da Diretoria de Projetos, titular da Diretoria Comercial, gerente oficial, assessor da unidade, assessor de outra unidade, pendente e inativo
    - Verificar sem sessão → 401, pendente/inativo → 403, persona fora da lista → 403 sem escrita e corpo só com `{ error }`
    - _Requirements: 4.12, 11.4, 11.6, 11.13_
  - [ ] 4.10 Escrever testes de integração do `manager-service` (`scitec_test`)
    - `tests/execucao/integration/manager-service.int.test.ts`: gerente oficial único por unidade no banco, a mesma pessoa gerenciando o seu departamento e um setor de que é membro (gerenciar um departamento que não é o seu é recusado com `MANAGER_NOT_MEMBER`, D-37, D-39), delegação única ativa por unidade, nomeação do delegado encerrando a delegação e gravando `AuditLog`, backfill coerente com as colunas legadas depois de nomeações
    - _Requirements: 4.1, 4.2, 4.14, 12.5_
- [x] 5. Regras puras de projeto e prazos
  - [x] 5.1 Implementar `lib/execucao/deadlines.ts`
    - `pausesAffecting`, `pausedDays` (união dos dias civis pausados em America/Sao_Paulo, pausa aberta usa `now`), `effectiveDayKey` e `isLate`, reaproveitando `dueDayKey`, `saoPauloDayKey` e `addDays` de `lib/dashboards/period.ts`
    - A pendência afeta o prazo geral, o da etapa afetada e os das etapas futuras ainda não concluídas; etapas concluídas nunca mudam; o `Prazo_Original` nunca é alterado
    - Pendência técnica P-10: pausas menores que um dia civil contam zero dias; documentar no cabeçalho do arquivo
    - _Requirements: 3.8, 3.9, 3.10, 3.11, 3.13_
  - [x] 5.2 Escrever testes unitários de `deadlines.ts`
    - `tests/execucao/deadlines.test.ts` e `tests/execucao/support/arb-deadlines.ts`: pausa aberta; várias pausas não sobrepostas; pausas sobrepostas contam a união; pendência em etapa futura afeta só prazos de ordem maior ou igual; etapa concluída intacta; virada de dia em São Paulo
    - _Requirements: 3.8, 3.9, 3.10, 3.11_
  - [x] 5.3 Escrever property test: Prazo efetivo é monotônico e não conta pausas sobrepostas duas vezes
    - `tests/execucao/deadlines.p6.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário de rastreio `Feature: execucao-projetos, Property 6`
    - **Property 6: Prazo efetivo é monotônico e não conta pausas sobrepostas duas vezes**
    - **Validates: Requirements 3.8, 3.10**
  - [x] 5.4 Escrever property test: Pendência aberta nunca atrasa o que ela afeta
    - `tests/execucao/deadlines.p7.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário de rastreio `Feature: execucao-projetos, Property 7`
    - **Property 7: Pendência aberta nunca atrasa o que ela afeta**
    - **Validates: Requirements 3.9, 3.11**
  - [x] 5.5 Implementar `lib/execucao/status.ts`
    - `computeStatusGeral` (precedência: cancelado, concluído, atrasado, aguardando alocação, em andamento) e `allowedTransitions` do `Estado_do_Projeto` (únicas arestas: `AGUARDANDO_ALOCACAO → EM_ANDAMENTO → CONCLUIDO` e `{AGUARDANDO_ALOCACAO, EM_ANDAMENTO} → CANCELADO`)
    - _Requirements: 1.9, 6.4, 6.5, 8.9_
  - [x] 5.6 Escrever testes unitários de `status.ts`
    - `tests/execucao/status.test.ts`: cada rótulo; "atrasado" só em projeto aberto; cancelado e concluído nunca "atrasado"; transições proibidas
    - _Requirements: 8.9_
  - [x] 5.7 Escrever property test: Transição de estado é um DAG
    - `tests/execucao/status.p2.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário de rastreio `Feature: execucao-projetos, Property 2`
    - **Property 2: Transição de estado é um DAG**
    - **Validates: Requirements 1.1, 1.8, 1.9, 6.4, 6.5, 7.1**
  - [x] 5.8 Implementar `lib/execucao/project-engine.ts` (transições puras)
    - Para teste offline, as regras de transição do design (descritas no `repository`) ficam em funções puras sobre objetos simples, aplicadas depois pelo repositório sem mudar nenhuma regra: `decideProjectCreation` (reutiliza Projeto não cancelado do Card ou cria), `startStage`, `completeStage` (libera só a próxima, nunca a inicia), `reopenLastCompletedStage` (etapa seguinte `LIBERADA` volta a `PENDENTE`, preserva liberação e registra reversão), `changeFuturePlan`, `applySuggestion`, `completeProject` e `cancelProject` (remove a equipe, preserva `actualSize`, congela o valor uma vez)
    - Cada função devolve o novo estado e a lista de eventos (`ProjectEvent`) a gravar, incluindo `metadata.capacity` (`OFFICIAL`, `COVERAGE` ou `DELEGATION`) e `delegatedById`
    - _Requirements: 1.2, 1.3, 1.8, 1.9, 2.4, 2.5, 2.6, 2.7, 2.8, 2.12, 2.13, 3.5, 4.15, 4.17, 5.1, 5.2, 5.6, 5.10, 6.2, 6.4, 6.5_
  - [x] 5.9 Escrever testes unitários de `project-engine.ts`
    - `tests/execucao/project-engine.test.ts` e `tests/execucao/support/arb-project.ts`: início sem equipe recusado; conclusão sem estar iniciada recusada; liberar a próxima não a inicia; reabrir a última com a seguinte `LIBERADA` (volta a `PENDENTE`, eventos `STAGE_RELEASED` preservado e `STAGE_RELEASE_REVERTED` gravado); reabrir com a seguinte iniciada recusado; alterar plano futuro; sugestão aprovada e recusada; conclusão do projeto com etapa pendente recusada; cancelamento depois de concluído recusado
    - _Requirements: 2.6, 2.7, 2.8, 2.9, 2.12, 2.13, 3.5, 3.6, 5.1, 5.2, 5.10, 6.2, 6.7_
  - [x] 5.10 Escrever property test: Idempotência da criação
    - `tests/execucao/project-engine.p1.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário de rastreio `Feature: execucao-projetos, Property 1`
    - **Property 1: Idempotência da criação**
    - **Validates: Requirements 1.2, 1.3**
  - [x] 5.11 Escrever property test: No máximo uma etapa disponível por vez
    - `tests/execucao/project-engine.p3.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário de rastreio `Feature: execucao-projetos, Property 3`
    - Sequências aleatórias de iniciar, concluir e reabrir; invariante verificada após cada passo
    - **Property 3: No máximo uma etapa disponível por vez**
    - **Validates: Requirements 2.4, 2.5, 2.12**
  - [x] 5.12 Escrever property test: Iniciar exige equipe
    - `tests/execucao/project-engine.p4.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário de rastreio `Feature: execucao-projetos, Property 4`
    - **Property 4: Iniciar exige equipe**
    - **Validates: Requirements 5.1, 5.2**
  - [x] 5.13 Escrever property test: Prazo original nunca muda
    - `tests/execucao/project-engine.p5.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário de rastreio `Feature: execucao-projetos, Property 5`
    - Incluir sugestões aprovadas, recusadas, pendências do cliente e reaberturas intercaladas
    - **Property 5: Prazo original nunca muda**
    - **Validates: Requirements 3.3, 3.4, 3.5, 3.6**
  - [x] 5.14 Escrever property test: Equipe some na conclusão e no cancelamento
    - `tests/execucao/project-engine.p8.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário de rastreio `Feature: execucao-projetos, Property 8`
    - **Property 8: Equipe some na conclusão e no cancelamento**
    - **Validates: Requirements 4.17, 6.3, 6.4**
  - [x] 5.15 Escrever property test: Valor concluído soma uma vez
    - `tests/execucao/project-engine.p9.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário de rastreio `Feature: execucao-projetos, Property 9`
    - **Property 9: Valor concluído soma uma vez**
    - **Validates: Requirements 6.3, 6.4, 10.3**
  - [x] 5.16 Escrever property test: Alteração de plano respeita o início
    - `tests/execucao/project-engine.p14.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário de rastreio `Feature: execucao-projetos, Property 14`
    - **Property 14: Alteração de plano respeita o início**
    - **Validates: Requirements 2.6, 2.7**
  - [x] 5.17 Escrever property test: Reabertura de etapa mantém uma só etapa disponível e preserva a liberação
    - `tests/execucao/project-engine.p15.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário de rastreio `Feature: execucao-projetos, Property 15`
    - **Property 15: Reabertura de etapa mantém uma só etapa disponível e preserva a liberação**
    - Decisão (D-26): "preserva a liberação" = o evento `STAGE_RELEASED` permanece no histórico; `releasedAt` da seguinte fica `null` após a reabertura e recebe novo valor se ela for liberada de novo
    - **Validates: Requirements 2.8, 2.9, 2.12, 2.13**
  - [x] 5.18 Definir os DTOs e as visões puras em `lib/execucao/types.ts` e `lib/execucao/views.ts`
    - `StatusGeral`, `ProjectSummaryDTO`, `ProjectDetailDTO`, `ProjectStageDTO` (com `authority` e `dueDate` original/vigente/efetivo), `ClientPendencyDTO`, `ProjectEventDTO`; sem e-mail e sem dado de terceiros fora de `{ id, name }`
    - `views.ts` (puro): `buildProjectViews(raw, canDetail)` devolve sempre o resumo e o detalhe só quando permitido; o resumo nunca contém campos do detalhe nem o `Valor_Original_da_Proposta`
    - _Requirements: 8.2, 8.3, 8.5, 8.6, 8.11_
    - Revisão pós-Bloco 2: `ProjectSummaryDTO.completedValue` (D-33) e `StageAuthorityDTO` com `actingLabel` e `people` (cargo oficial visível; D-32); detalhe também para Presidência/Vice (D-28)
    - Alinhamento pós-Bloco 2: cargo oficial e rótulo de exercício em campos distintos: `StageAuthorityDTO.actingLabel` (rótulo da etapa) e, em cada `AuthorityPersonDTO`, `officialTitle` (só o cargo oficial) e `actingLabel`; `completedValue` zero é exibido como "R$ 0,00" (D-44, D-41). DTOs de membros e de painéis ganharão `actingLabels` quando a interface exigir
  - [x] 5.19 Escrever property test: Visibilidade é estritamente decrescente
    - `tests/execucao/views.p12.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário de rastreio `Feature: execucao-projetos, Property 12`
    - **Property 12: Visibilidade é estritamente decrescente**
    - **Validates: Requirements 8.2, 8.3, 8.5, 8.6**
- [ ] 6. Repositório e serviço do projeto
  - [x] 6.1 Definir as portas de integração com a Spec do fluxo comercial
    - Interfaces em `lib/execucao/ports.ts`: `PlanReader` (lê o `CardProjectPlan` confirmado do Card), `CardValueReader` (lê `Card.finalNegotiatedValue`) e `ProposalPdfReader` (versão atual do PDF); dublês em `tests/execucao/support/fake-ports.ts`
    - Dependência registrada: as tabelas `CardProjectPlan`/`CardProjectPlanUnit`, `Card.finalNegotiatedValue` e `CardDocumentAttachment` pertencem à Spec do fluxo e **ainda não existem**; as implementações reais das portas, e o ponto em que o Fechamento chama `createProjectFromCardPlan`, entram nas tarefas daquela Spec (não geradas nesta etapa). Até lá, `ProposalPdfReader` pode ler o `CardAttachment` atual
    - _Requirements: 1.1, 1.4, 6.4, 8.10_
  - [x] 6.2 Implementar `lib/execucao/repository.ts` (escrita)
    - `import 'server-only'`; todas as escritas em `prisma.$transaction`, aplicando o resultado de `project-engine.ts` e gravando `ProjectEvent` (com `capacity`/`delegatedById`); concorrência otimista com `updateMany` e verificação de `count === 1`
    - `createProjectFromCardPlan(tx, cardId, closedBy)` idempotente (usa `PlanReader`), `confirmStageTeam`, `startStage` (primeira etapa move o Projeto para `EM_ANDAMENTO`), `completeStage`, `reopenLastCompletedStage`, `changeFuturePlan`, `recordDeadlineSuggestion`/`decideDeadlineSuggestion`, `openClientPendency`/`endClientPendency`, `completeProject` (congela `completedValue` lendo `CardValueReader`, remove `ProjectStageMember`), `cancelProjectExecution` e `cancelProjectByCommercialReversal`
    - Seleção da equipe: valida apenas que os `userIds` são membros ativos (pendência técnica P-7: qualquer restrição de diretório e quantidade mínima além de "ao menos uma pessoa para iniciar" fica registrada e **não** é implementada); entrega de etapa e de projeto aceita nota e link; anexo de arquivo na entrega fica como pendência técnica P-8
    - _Requirements: 1.1, 1.2, 1.3, 1.6, 1.7, 1.8, 1.9, 2.5, 2.6, 2.8, 3.3, 3.4, 3.5, 3.6, 3.8, 3.10, 4.5, 4.17, 5.1, 5.3, 5.5, 5.6, 6.2, 6.4, 6.5, 7.1_
    - Revisão pós-Bloco 2: criação concorrente trata P2002 de `Project_one_open_per_card` sob SAVEPOINT e devolve o vencedor; `confirmStageTeam` com guarda otimista (`updateMany` por status e `actualSize`) → `CONCURRENT_MODIFICATION`; `changeFuturePlan` grava em ordem sem colidir com `@@unique([projectId, unitId])` (`PLAN_UNIT_SWAP_UNSUPPORTED` sem unidade livre); `completeProject` exige valor final (422 `FINAL_VALUE_REQUIRED`, `^\d+(\.\d{1,2})?$`) e é idempotente; `0.00` aceito (D-34, D-41)
    - Alinhamento pós-Bloco 2: `0`, `0.0` e `0.00` são aceitos e recusam-se valor ausente, vazio ou inválido (`FINAL_VALUE_REQUIRED`); a antiga observação aberta sobre `0.00` foi resolvida em D-41. `changeFuturePlan` que remove etapa futura com histórico ligado (`ClientPendency`, `ProjectDeadlineSuggestion`, `ProjectEvent` com `metadata.stageId`, inclusive `STAGE_RELEASED`/`STAGE_RELEASE_REVERTED`) falha com `ExecucaoError` `STAGE_HAS_HISTORY` (409) e nada é apagado (D-45 ajustado por D-49, R2.14). Pendência de código: `stagesHaveHistory` ainda ignora os eventos de liberação e deve contá-los (D-49). Alterações de plano avisam a Diretoria de Projetos e os gerentes afetados, sem o autor (D-42). A autoridade por etapa e o cargo oficial vêm de `loadUnitAuthorities` (carga escopada; D-38)
  - [x] 6.3 Implementar a leitura do projeto em `repository.ts`
    - `listProjects`, `getProjectSummary` e `getProjectDetail`: derivam `Prazo_Efetivo`, atraso e `Status_Geral` com `deadlines.ts`/`status.ts`, a situação de gerência de cada etapa com `unitAuthority` (`MANAGED`, `COVERED`, `DELEGATED`, `UNMANAGED`) e montam as visões por `buildProjectViews`
    - O resumo traz o `Valor_Previsto` (valor final negociado atual, nunca o original) e a versão atual do PDF via `ProposalPdfReader`; o detalhe só sai quando `canViewProjectDetail`
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.9, 8.10, 8.11_
    - Revisão pós-Bloco 2: projeto concluído exibe o `completedValue` congelado (D-33); `getProjectDetail` permite Presidência/Vice em leitura (D-28); `orgUnavailable` mantém a leitura de Presidente/Vice (D-36; **superado** pelo sub-bullet seguinte)
    - Alinhamento pós-Bloco 2: a leitura monta a autoridade por etapa com `loadUnitAuthorities`; se a hierarquia não carregar, `getProjectDetail` também falha com 503 `ORG_UNAVAILABLE` para Presidente e Vice, e o texto acima, que mantinha a leitura, não vale mais (D-38, D-40, R8.13). Projeto concluído exibe `completedValue` congelado, inclusive zero (D-33, D-41). Cargo oficial (`officialTitle`) e rótulo de exercício (`actingLabel`) saem separados (D-44)
  - [x] 6.4 Implementar `lib/execucao/service.ts`
    - Orquestra repositório e `lib/permissions.ts`: recarrega a situação da unidade no instante da ação; quando a permissão de gerência falha e a unidade está `UNMANAGED`, responde 409 `NO_MANAGER_AVAILABLE` em vez de 403; mapeia as regras de sequência para 422 (`STAGE_NEEDS_TEAM`, `STAGE_NOT_ACTIVE`, `PLAN_LOCKED`, `NOT_LAST_COMPLETED_STAGE`, `STAGES_PENDING`, `PROJECT_ALREADY_COMPLETED`) e textos vazios para 400 `BLANK_REQUIRED_TEXT`
    - Valida que `stageId`/`projectId` pertencem um ao outro e nunca confia em papel enviado pelo cliente; autor sempre da sessão
    - _Requirements: 2.9, 3.7, 3.12, 3.14, 4.9, 5.4, 5.9, 6.3, 6.6, 8.5, 8.6_
  - [ ] 6.5 Escrever testes de integração do repositório (`scitec_test`)
    - `tests/execucao/integration/project-lifecycle.int.test.ts`: ciclo completo (criar via dublê de `PlanReader` → confirmar equipe → iniciar → concluir etapas → concluir projeto, verificando `completedValue` e remoção da equipe); idempotência e índice único de Projeto por Card; reabertura com a seguinte `LIBERADA` voltando a `PENDENTE` com eventos; duas tentativas simultâneas de iniciar a mesma etapa (uma vence); cancelamento por reversão comercial; pendência do cliente afetando prazos futuros sem alterar o original
    - NÃO VERIFICADA: escrita e compilada, nunca executada; pendente de npm run test:int em banco *_test
    - Observação: o arquivo escrito é `tests/execucao/integration/repository.int.test.ts` (o nome citado acima, `project-lifecycle.int.test.ts`, não foi usado)
    - _Requirements: 1.2, 1.3, 2.8, 2.12, 3.8, 3.10, 4.17, 6.4, 7.1_
- [ ] 7. Rotas de API de projeto
  - [x] 7.1 Criar as rotas de leitura de projeto
    - `GET /api/projects` (lista de resumos), `GET /api/projects/[id]/summary` (todo membro ativo), `GET /api/projects/[id]` (detalhe; 403 sem corpo do detalhe) e `GET /api/projects/[id]/proposal` (PDF atual por `ProposalPdfReader`, sem ampliar acesso às demais versões)
    - Cabeçalhos de download no mesmo padrão da rota de anexo existente (`nosniff`, `Cache-Control: private, no-store`, CSP restritiva); `runtime = 'nodejs'`, `dynamic = 'force-dynamic'`, `withAuth`
    - _Requirements: 8.1, 8.2, 8.3, 8.5, 8.10_
  - [x] 7.2 Criar as rotas de etapa
    - `POST /api/projects/[id]/stages/[stageId]/team`, `/start`, `/complete` e `/reopen`, com esquemas `zod` em `lib/execucao/validations.ts` (arquivo compartilhado com 7.3 e 7.4, que por isso executam depois, em sequência) (nota e justificativa obrigatórias, sem espaços em branco, até 1.000 caracteres)
    - _Requirements: 2.8, 2.9, 4.4, 5.1, 5.3, 5.4, 5.5, 5.9_
  - [x] 7.3 Criar as rotas de plano, sugestões de prazo e pendências
    - `PATCH /api/projects/[id]/plan`; `POST` de sugestão de prazo por etapa e geral; `PATCH` para aprovar/recusar; `POST` e `PATCH .../end` de pendência do cliente (`canHandleClientPendency`)
    - _Requirements: 2.6, 2.7, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 3.10, 3.12, 3.14_
  - [ ] 7.4 Criar as rotas de conclusão e cancelamento do projeto
    - `POST /api/projects/[id]/complete` e `/cancel` (somente `isProjectDirector`; 422 quando há etapa pendente ou o projeto já está concluído)
    - _Requirements: 6.1, 6.2, 6.3, 6.5, 6.6, 6.7_
  - [ ] 7.5 Estender a matriz de acesso às rotas de projeto
    - `tests/access/project-routes.test.ts`: personas Presidente, Vice, titular da Diretoria de Projetos, gerente oficial de unidade participante, gerente de unidade não participante, quem cobre a vacância, assessor com delegação, membro da equipe ativa, membro da unidade de origem do Card sem participar, assessor comum, pendente e inativo
    - Resumo liberado a todo membro ativo; detalhe, ações de gestão e rotas de etapa negados com 403 sem vazar campos; 409 `NO_MANAGER_AVAILABLE` quando a unidade não tem ninguém autorizado
    - _Requirements: 8.1, 8.3, 8.4, 8.5, 8.6, 4.9_
  - [ ] 7.6 Escrever testes de rota para as respostas de erro
    - `tests/execucao/routes-errors.test.ts` (serviço simulado): cada linha da tabela de falhas do design (400, 403, 409, 422) devolve a mensagem em português e nunca detalhe técnico
    - _Requirements: 2.9, 3.7, 3.12, 5.2, 5.4, 6.3, 6.6, 6.7_
- [x] 8. Notificações
  - [x] 8.1 Implementar `lib/execucao/recipients.ts` (puro)
    - Destinatários por evento (criação do projeto, liberação de etapa, confirmação de equipe, conclusão de etapa, alteração de etapas futuras, sugestão de prazo): gerente oficial ativo, ou o `Responsavel_Imediato` e o assessor com delegação quando a unidade está em vacância; titulares do papel da Diretoria; pessoas da equipe
    - Sem destinatário duplicado; quem executa a ação nunca recebe notificação sobre ela, em nenhum evento, mesmo quando seria o único destinatário (a ação permanece no histórico; D-30, R9.9). `FUTURE_STAGES_CHANGED` notifica a Diretoria de Projetos e os gerentes das unidades afetadas (D-29, R9.3, R9.8)
    - _Requirements: 4.2, 4.3, 4.5, 4.7, 5.7, 9.3, 9.7, 9.8_
    - Revisão pós-Bloco 2: regra do autor e destinatários de `FUTURE_STAGES_CHANGED` aplicadas conforme o sub-bullet acima (D-29, D-30)
  - [x] 8.2 Escrever testes unitários de `recipients.ts`
    - `tests/execucao/recipients.test.ts`: cada evento; vacância com cobertura; vacância com delegação; unidade `UNMANAGED` sem destinatário (o bloqueio é só sinal de interface, pendência técnica P-11); deduplicação
    - _Requirements: 4.7, 9.7, 9.8_
  - [x] 8.3 Implementar `lib/execucao/notify.ts`
    - `recordNotifications(tx, inputs)` grava `Notification` na mesma transação do evento; `flushPendingEmails(sender, max)` tenta o e-mail **depois do commit**, marca `ENVIADO`/`FALHOU`, registra `emailAttempts`/`emailLastError` sem detalhe sensível e nunca lança para a ação de negócio
    - Interface `EmailSender` injetada e `NoopEmailSender` (sem provedor configurado: a notificação interna é gravada e o e-mail permanece `PENDENTE` para nova tentativa; falha visível a quem tem permissão sobre o projeto)
    - Conteúdo do e-mail só com nome do projeto e link, sem valores nem notas internas (pendência técnica P-1)
    - _Requirements: 9.3, 9.4, 9.5, 9.6_
    - Revisão pós-Bloco 2: `EMAIL_MAX_ATTEMPTS = 5` (a primeira tentativa conta) e `EMAIL_SEND_TIMEOUT_MS = 10000` por tentativa; depois de envio bem-sucedido, nenhum lembrete nem outro e-mail por falta de resposta; `recordNotifications` não grava para o autor (D-30, D-35, R9.9, R9.10)
  - [x] 8.4 Escrever property test: Notificação não derruba a ação
    - `tests/execucao/notify.p13.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário de rastreio `Feature: execucao-projetos, Property 13`
    - `EmailSender` falso que falha, atrasa e funciona; o estado de negócio final é idêntico, exceto `emailStatus`
    - **Property 13: Notificação não derruba a ação**
    - **Validates: Requirements 9.5, 9.6**
  - [x] 8.5 Criar as rotas da Caixa de notificações
    - `GET /api/notifications` (somente as da própria pessoa; contagem de não lidas) e `PATCH /api/notifications/[id]/read`; cobrir o caso em arquivo próprio `tests/access/notifications-routes.test.ts` (uma pessoa nunca lê notificação de outra)
    - _Requirements: 9.1, 9.2_
  - [x] 8.6 Ligar as notificações aos eventos do serviço
    - Em `service.ts`, chamar `recordNotifications` dentro da transação de cada evento do requisito 9.8 e `flushPendingEmails` depois da resposta, com captura de erro
    - Pendência técnica P-1: registrar em `design.md` a escolha do provedor de e-mail, a política de nova tentativa e a variável de ambiente antes de implementar um `EmailSender` concreto; **não implementar o remetente concreto sem essa decisão técnica registrada** (propor opções e pedir confirmação)
    - _Requirements: 9.3, 9.4, 9.5, 9.6, 9.8_
- [ ] 9. Interface
  - [x] 9.1 Acrescentar o item "Projetos" à navegação lateral
    - Em `lib/navigation/config.ts` e `build.ts`: rótulo, ícone `lucide-react` e rota `/projetos`, visível a todo membro ativo; atualizar `tests/navigation/*` e o `docs/DESIGN.md` (seção Navegação)
    - _Requirements: 8.1_
  - [x] 9.2 Criar a lista `/projetos`
    - `app/projetos/page.tsx` e `components/execucao/ProjectSummaryCard.tsx`, `StatusBadge.tsx` (texto e ícone, nunca só cor, com "atrasado" destacado), filtro por `Status_Geral`; estados `LoadingState`/`EmptyState`/`ErrorState`; título da página "Projetos"; somente `components/ui` e tokens
    - _Requirements: 8.1, 8.2, 8.8_
  - [x] 9.3 Criar a página `/projetos/[id]`
    - Resumo sempre; seções do detalhe (`StageTimeline`, prazos original/vigente/efetivo, equipe ativa, pendências do cliente, histórico) só quando a API devolve os campos; link para o PDF da proposta pelo resumo; o `Valor_Previsto` rotulado como valor previsto, sem afirmar faturamento ou pagamento
    - Selo de autoridade por etapa (gerente, cobertura, delegação) e aviso em texto "Designe um(a) gerente para <Unidade> para continuar" quando `UNMANAGED` (pendência técnica P-14: apenas sinal de interface, sem persistir bloqueio)
    - Alinhamento pós-Bloco 2: exibir lado a lado o cargo oficial (`officialTitle`) e o rótulo de exercício (`actingLabel`) de cada pessoa que responde pela etapa (D-44); tratar 503 `ORG_UNAVAILABLE` com aviso temporário e nova tentativa, também para Presidência e Vice (D-38, D-40)
    - _Requirements: 3.16, 4.9, 6.9, 8.2, 8.3, 8.8, 8.11_
  - [ ] 9.4 Criar as ações de etapa e de projeto
    - Modais com `components/ui/Modal`, `Field` e `Input/Textarea/DateInput`: confirmar equipe e iniciar, concluir etapa (nota e link opcional), reabrir última etapa (justificativa), sugerir prazo (etapa ou geral), aprovar/recusar sugestão, abrir/encerrar pendência do cliente, alterar plano futuro, concluir projeto (nota ou link) e cancelar execução (justificativa)
    - Ações ocultas ou desabilitadas para quem não tem permissão (o servidor segue como autoridade); mensagens de erro do servidor exibidas com `role="alert"`; entrega de etapa só com nota e link (anexo de arquivo é pendência técnica P-8)
    - _Requirements: 2.8, 3.4, 3.5, 3.6, 3.8, 3.10, 5.1, 5.3, 5.5, 6.1, 6.2, 6.5, 8.7_
  - [x] 9.5 Criar a Caixa de notificações na interface
    - `components/execucao/NotificationsDrawer.tsx` reaproveitando `components/ui/Drawer.tsx`, com sino e contagem de não lidas na barra superior (`SciTecNavbar`) e acesso por teclado; marcar como lida; indicação de falha de e-mail só a quem tem permissão sobre o projeto
    - _Requirements: 9.1, 9.5_
  - [x] 9.6 Acrescentar vacância e delegação à tela `/team`
    - Na aba "Departamentos e setores": selo "Sem gerente" para unidade em vacância e, para quem pode, "Delegar" (lista só os assessores ativos da própria unidade) e "Revogar delegação"; nomeação de gerente exibida só a quem `canManageManagers(actor, unitCode)` autoriza; nenhuma tela de organograma completa
    - _Requirements: 4.8, 4.9, 4.10, 4.12, 11.6, 11.11_
  - [ ] 9.7 Escrever testes de componentes e de acessibilidade
    - `// @vitest-environment jsdom` em `tests/execucao/components/*.test.tsx`: `StatusBadge` (texto e ícone), `ProjectSummaryCard`, detalhe oculto sem permissão, modais com foco preso/Esc, `NotificationsDrawer` (foco, Esc, `role="status"`/`role="alert"`), selo "Sem gerente" e botão "Delegar" só para quem pode
    - `tests/ui/design-guard.test.ts` continua passando (sem `<input>` cru, sem cor fora dos tokens, sem emoji)
    - _Requirements: 8.7, 8.8, 9.1_
- [ ] 10. Painel de execução
  - [x] 10.1 Implementar o painel de execução no servidor
    - `lib/execucao/dashboard.ts` e `GET /api/dashboards/execucao?periodo=7d|30d|90d|tudo`: quantidades por `Status_Geral` (atrasado calculado com `deadlines.ts`; demais por agregação no banco), `Valor_de_Projeto_Concluido` por data de conclusão em America/Sao_Paulo (`periodWindow` de `lib/dashboards/period.ts`), cada projeto uma única vez, cancelados fora da soma, detalhe por unidade e por prazo só para quem passa em `canViewProjectDetail`
    - O indicador monetário é rotulado como valor de projetos concluídos, sem faturamento nem recebimento, e fica separado do indicador de ganhos comerciais
    - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7, 10.8_
  - [ ] 10.2 Escrever testes do painel de execução
    - `tests/execucao/dashboard.test.ts` (dublê) e `tests/execucao/integration/dashboard.int.test.ts` (`scitec_test`): limites do período, projeto cancelado fora da soma, projeto concluído contado uma vez, projeto cancelado com Card ganho não vira concluído, resposta sem campos do detalhe para quem não tem acesso
    - _Requirements: 10.3, 10.5, 10.6, 10.7, 10.8_
  - [x] 10.3 Exibir o painel de execução na interface
    - Seção "Execução de projetos" em `/projetos` e na página do painel da unidade de vendas (código lido da configuração, não fixado no componente), com `PeriodSelector` existente, estados de carregamento/vazio/erro e texto que diferencia valor de projetos concluídos de faturamento
    - _Requirements: 10.1, 10.3, 10.4, 10.5, 10.7_
- [ ] 11. Documentação e verificações finais
  - [x] 11.1 Atualizar a documentação do projeto
    - `docs/PLANO-INTEGRACAO.md`: seção 4 (gerência oficial única, mesma pessoa em várias unidades, cobertura de vacância, delegação, papel da Diretoria de Projetos, nomeação pela liderança responsável) e seção 8 (registro da etapa, decisões e pendências); `docs/DESIGN.md` (item de navegação e Caixa de notificações); `docs/DEPLOY-VARIAVEIS.md` somente se uma variável de e-mail for decidida (P-1)
    - Registrar em `docs/HANDOFF.md` as pendências técnicas abertas (P-1, P-6, P-7, P-8, P-11, P-14) e a dependência da Spec do fluxo comercial (portas da tarefa 6.1)
    - _Requirements: 11.2, 12.2_
  - [ ] 11.2 Rodar as verificações automáticas
    - `npm test`, `npx tsc --noEmit` e `npm run build`; `npm run test:int` **somente** com `TEST_DATABASE_URL` de um banco terminado em `_test` (nunca `RUN_DB_TESTS=1 npm test`, nunca `scitec_dev`/produção); não rodar seed nem `prisma migrate reset`
    - _Requirements: 12.2, 12.4_
  - [ ] 11.3 Preparar a entrega
    - Roteiro manual de teclado, leitor de tela e temas claro/escuro no texto do PR (validação completa de WCAG exige tecnologias assistivas); registrar como **não verificado**: aplicação da migração fora do `scitec_test`, e-mail real, integração com o Fechamento da Spec do fluxo
    - Commits `[kiro] T<n>: ...` na branch `etapa-9-execucao-projetos` e PR; não editar `tasks.meta.json` nem `.config.kiro` manualmente
    - _Requirements: 12.4_

- [ ] 12. Alinhar a `capacity` do `EngineActor` com o fluxo comercial (D-51; tarefa futura, do dono desta Spec)
- [x] 12.1 Acrescentar `COMMERCIAL_EDITOR` ao contrato de capacidade
    - Em `lib/execucao/project-engine.ts`, ampliar `EngineCapacity` com `'COMMERCIAL_EDITOR'` (o `makeEvent` já copia `actor.capacity` para `metadata.capacity` e só acrescenta `delegatedById` na delegação, então nenhuma regra de transição muda); em `lib/execucao/types.ts`, ampliar `ProjectEventDTO.capacity`; em `lib/execucao/views.ts`, incluir o valor em `CAPACITIES`; em `app/projetos/[id]/page.tsx`, acrescentar em `CAPACITY_LABEL` o rótulo "Edição comercial do Card". A capacidade representa a autorização usada no evento, mesmo se a pessoa também tiver função de gerência; não altera permissões nem indicadores.
    - Não alterar `actingCapacity` (continua devolvendo só `OFFICIAL`, `COVERAGE`, `DELEGATION` ou `null`) nem as permissões; `COMMERCIAL_EDITOR` nunca é calculado por esta Spec, só recebido pelas funções `createProjectFromCardPlan` e `cancelProjectByCommercialReversal`
    - Os arquivos são escritos só por esta tarefa; a Spec do fluxo comercial (tarefa 6.13) fica bloqueada até ela terminar
    - _Requirements: 4.15, 7.1_
  - [ ] 12.2 Escrever os testes do novo valor de capacidade
    - `tests/execucao/commercial-editor-capacity.test.ts`: `decideProjectCreation` e `cancelProject` (origem `COMMERCIAL_REVERSAL`) com `capacity: 'COMMERCIAL_EDITOR'` gravam `metadata.capacity` igual a `'COMMERCIAL_EDITOR'` em todos os eventos e nenhum `delegatedById`; a leitura de eventos em `views.ts` devolve o valor em vez de `null`
    - _Requirements: 4.15, 7.1_

## Notes

- Cada propriedade das Correctness Properties (1 a 20) tem sub-tarefa e arquivo próprios.
- As transições de etapa e de projeto ficam em funções puras (`project-engine.ts`) para os testes de propriedade rodarem offline; o repositório só aplica o resultado e grava os eventos. Isso detalha o `design.md` sem alterar nenhuma regra.
- A integração com Postgres (3.4, 4.10, 6.5, 10.2) fica pulada sem `RUN_DB_TESTS=1` e exige um banco descartável `*_test`.
- Nenhuma tarefa aplica migração em banco de desenvolvimento ou produção; a aplicação acontece no deploy, pela pessoa responsável.
- Regra do grafo: nenhuma tarefa da mesma onda escreve no mesmo arquivo. As sequências forçadas por arquivo compartilhado são `2.5 → 2.6 → 2.7` (`lib/permissions.ts`), `7.2 → 7.3 → 7.4` (`lib/execucao/validations.ts`), `3.3 → 4.1` (`lib/users.ts`), `6.2 → 6.3 → 6.4 → 8.6` (`lib/execucao/repository.ts` e `service.ts`) e `9.2 → 9.3 → 9.4` (`app/projetos/[id]/page.tsx` e componentes).
- Tarefas da mesma onda rodam em paralelo na mesma árvore de trabalho: `tsc`, `build` e `npm test` completos dentro de uma tarefa só valem para os arquivos dela; a verificação global autoritativa é a 11.2, que só começa depois de todas as demais.
- Validação completa de WCAG exige teste manual com tecnologias assistivas; o roteiro fica no PR.

## Task Dependency Graph

```json
{
  "waves": [
    {"id": 0, "tasks": ["1.1"]},
    {"id": 1, "tasks": ["2.1", "3.1", "5.1", "5.5"]},
    {"id": 2, "tasks": ["2.2", "2.5", "3.2", "5.2", "5.6", "5.8"]},
    {"id": 3, "tasks": ["2.3", "2.4", "2.6", "3.3", "5.3", "5.4", "5.7", "5.9", "5.18"]},
    {"id": 4, "tasks": ["2.7", "3.4", "4.1", "5.10", "5.11", "5.12", "5.13", "5.14", "5.15", "5.16", "5.17", "5.19", "6.1", "8.1"]},
    {"id": 5, "tasks": ["2.8", "4.2", "6.2", "8.2", "8.3"]},
    {"id": 6, "tasks": ["2.9", "2.10", "4.3", "4.4", "4.5", "6.3", "6.5", "8.4", "8.5"]},
    {"id": 7, "tasks": ["4.6", "4.7", "4.8", "4.9", "4.10", "6.4", "9.5", "9.6", "10.1"]},
    {"id": 8, "tasks": ["7.1", "7.2", "8.6", "10.2"]},
    {"id": 9, "tasks": ["7.3", "9.1", "9.2"]},
    {"id": 10, "tasks": ["7.4", "9.3", "10.3", "11.1"]},
    {"id": 11, "tasks": ["7.5", "7.6", "9.4"]},
    {"id": 12, "tasks": ["9.7"]},
    {"id": 13, "tasks": ["12.1"]},
    {"id": 14, "tasks": ["12.2"]},
    {"id": 15, "tasks": ["11.2"]},
    {"id": 16, "tasks": ["11.3"]}
  ]
}
```
