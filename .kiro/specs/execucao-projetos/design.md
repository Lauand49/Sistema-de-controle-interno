# Design Document — Execução pós-venda dos projetos

## Overview

Esta etapa entrega o módulo de execução que nasce quando um Card é fechado em GANHO na Spec do fluxo
comercial (`.kiro/specs/fluxo-comercial-funil-dashboard/`, chamada aqui de "Spec do fluxo"). O Fechamento,
implementado naquela Spec, chama uma função de criação idempotente deste módulo dentro da **mesma transação**
do banco; a partir daí, todo o ciclo de vida do Projeto — plano, etapas, equipes, prazos, pendências do
cliente, conclusão e cancelamento — é responsabilidade exclusiva deste módulo.

Quatro decisões centrais moldam a arquitetura:

| Tema | Decisão | Motivo |
|---|---|---|
| Fronteira entre Specs | O Plano_do_Projeto (unidades, sequência, prazos) é criado e confirmado **no Card**, na Spec do fluxo (tabelas `CardProjectPlan`/`CardProjectPlanUnit`, ver o `design.md` daquela Spec). Esta Spec só lê o plano confirmado, no instante do Fechamento, para gravar o `Project` e as `ProjectStage`. Depois de criado, o Projeto tem sua própria cópia estrutural (unidades, ordem, prazos, tamanho planejado). | O requisito 9 da Spec do fluxo exige o plano **antes** do Fechamento; o Projeto só existe **depois** dele (D-1/D-27). |
| Estrutura organizacional como dados | Papéis de direção, a quem cada papel responde, a qual papel cada unidade responde, o gerente oficial de cada unidade e as delegações temporárias ficam em tabelas novas (`OrgRole`, `OrgRoleHolder`, `UnitManagerAssignment`, `ManagerDelegation`, coluna `Unit.reportsToRoleId`). A estrutura da SciTec (D-16) é só o conteúdo inicial, carregado por migração de dados idempotente; nenhuma relação vira `if` no código. | R11.1, R11.2, R11.8; adaptabilidade para outras EJs sem multi-organização. |
| Gerência oficial única | `UnitManagerAssignment.unitId` é **único**: cada unidade tem no máximo um gerente oficial; `userId` não é único, então a mesma pessoa pode gerenciar várias unidades, desde que seja membro ativo de cada uma (D-37, D-39). No modelo atual isso é o seu único departamento (`User.departmentId` é único) mais os setores de que é membro (`SectorMember`); gerenciar dois ou mais departamentos está fora do escopo (D-39, D-48). **Não existe tabela de múltiplos gerentes oficiais.** As colunas legadas (`User.departmentRole`, `SectorMember.role`) e seus índices únicos parciais permanecem como estão e são mantidas em sincronia por um único serviço de escrita (`lib/org/manager-service.ts`). | D-17, R4.1, R4.2, R12.5: remove a contradição entre gerência única, gerência múltipla e a antiga reconciliação adiada. |
| Permissões numa só fonte, sem banco | `lib/permissions.ts` continua sendo a **única** fonte das decisões. `Person` ganha um campo opcional `org` (dados puros: papéis, unidades gerenciadas, cobertas, delegadas e nomeáveis). Ele **não** viaja em toda requisição autenticada: cada ação protegida o carrega na hora, restrito às unidades que toca (`loadActorOrgForUnits`, `loadUnitAuthorities`), sem cache e falhando fechado com `OrgUnavailableError` (503 `ORG_UNAVAILABLE`) para todos, inclusive Presidência e Vice (D-38). O resumo `org` de `/api/me` serve só para orientar a interface e não é autoritativo. As funções de gerência existentes passam todas por um mesmo predicado, `isUnitManager`, que considera cobertura e delegação quando `org` está presente; nas áreas que ainda não carregam `org`, vale só o gerente oficial pelas colunas legadas (ver "Conflitos e pontos abertos", item 1). | R4.6, R11.9, R11.10, R11.14. |

Tudo o que é específico da SciTec (a lista de departamentos/setores, a estrutura D-16, os nomes dos papéis)
vive em dados, nunca em condicional de componente ou de rota — seguindo o padrão já usado por
`lib/navigation/config.ts`.

### Referências de pesquisa

Não houve necessidade de pesquisa externa: todas as decisões de produto já estavam registradas no
`requirements.md` desta Spec e da Spec do fluxo, e os padrões técnicos (repositório + serviço puro,
migração aditiva, notificação como efeito colateral fora da transação) já existem no código
(`lib/dashboards/`, `lib/leads/`, `docs/PLANO-INTEGRACAO.md` seção 4).

## Architecture

```mermaid
flowchart TB
  subgraph Fluxo["Spec do fluxo comercial (fora deste módulo)"]
    MOVE["PATCH /api/cards/[id]/move<br/>Fechamento em GANHO"]
  end

  subgraph Execucao["Módulo de execução (esta Spec)"]
    CREATE["execucao/repository.ts<br/>createProjectFromCardPlan(tx, cardId)"]
    REPO["execucao/repository.ts<br/>(import 'server-only', Prisma)"]
    SERVICE["execucao/service.ts<br/>permissões + DTOs"]
    PURE["Módulos puros:<br/>lib/org/graph.ts · deadlines.ts · status.ts"]
    NOTIFY["notify.ts<br/>grava Notification na transação;<br/>tenta e-mail depois de comitar"]
    ROUTES["app/api/projects/**<br/>app/api/org/**<br/>app/api/notifications/**"]
    UI["Telas: /projetos, /projetos/[id],<br/>painel /paineis/unidades/NEGOCIOS (execução)"]
  end

  MOVE -- "mesma transação" --> CREATE
  CREATE --> REPO
  ROUTES --> SERVICE --> REPO
  SERVICE --> PURE
  REPO --> PURE
  REPO -. "após o commit" .-> NOTIFY
  UI --> ROUTES
```

### Ciclo de vida do Projeto

```mermaid
stateDiagram-v2
  [*] --> AGUARDANDO_ALOCACAO: Fechamento (mesma transação)
  AGUARDANDO_ALOCACAO --> EM_ANDAMENTO: gerente da 1ª etapa confirma equipe e inicia (R1.9/R5.1)
  EM_ANDAMENTO --> CONCLUIDO: Diretoria conclui (todas as etapas concluídas) (R6.1-6.4)
  AGUARDANDO_ALOCACAO --> CANCELADO: Diretoria cancela, ou Reversão comercial (R6.5, R7.1)
  EM_ANDAMENTO --> CANCELADO: Diretoria cancela a execução (R6.5)
  CONCLUIDO --> [*]
  CANCELADO --> [*]
```

`EM_ANDAMENTO`, `CONCLUIDO` e `CANCELADO` nunca voltam para um estado anterior (R6.7, R7.3). Reabrir o
ganho comercial com Projeto `AGUARDANDO_ALOCACAO` cancela o Projeto na mesma transação (R7.1); com
`EM_ANDAMENTO` ou `CONCLUIDO`, a reversão comercial é recusada (R7.2, R7.3) — a transição correspondente
nem aparece no diagrama acima porque pertence à Spec do fluxo, não a este módulo.

### Sequência de uma etapa

```mermaid
sequenceDiagram
  participant G as Gerente_da_Unidade (ou cobertura)
  participant S as Servidor (service.ts)
  participant R as repository.ts
  participant N as notify.ts

  G->>S: POST /stages/[id]/team (membros)
  S->>R: confirmTeam(tx, stageId, memberIds)
  R-->>S: ProjectStage atualizada
  G->>S: POST /stages/[id]/start
  S->>R: startStage(tx, stageId) [verifica Etapa_Ativa + equipe confirmada]
  R->>R: se 1ª etapa: Project.status = EM_ANDAMENTO
  R-->>S: ok
  S-->>N: (após commit) notificar equipe
  G->>S: POST /stages/[id]/complete (nota, link?)
  S->>R: completeStage(tx, stageId, nota)
  R->>R: libera a próxima etapa (status LIBERADA, não INICIADA)
  R-->>S: ok
  S-->>N: (após commit) notificar Diretoria + gerente da próxima unidade
```

### Estados de uma etapa e reabertura

```mermaid
stateDiagram-v2
  [*] --> PENDENTE
  PENDENTE --> LIBERADA: etapa anterior concluída (ou 1ª etapa na criação do Projeto)
  LIBERADA --> INICIADA: gerente confirma a equipe e inicia (R5.1)
  INICIADA --> CONCLUIDA: gerente conclui com nota (R5.3)
  CONCLUIDA --> LIBERADA: Diretoria reabre a ÚLTIMA concluída (R2.8)
  LIBERADA --> PENDENTE: a etapa seguinte volta a PENDENTE quando a anterior é reaberta (R2.12)
```

A reabertura nunca atinge uma etapa cuja seguinte já foi iniciada ou concluída (R2.13). A liberação original
da etapa seguinte permanece no histórico (evento `STAGE_RELEASED`, nunca alterado); a reversão é um evento próprio
(`STAGE_RELEASE_REVERTED`). "Preservar a liberação" vale para o histórico, não para a coluna: `releasedAt` guarda só a
liberação vigente e é `null` enquanto a etapa está `PENDENTE`; se for liberada de novo, recebe um novo `releasedAt`.

## Components and Interfaces

### Estrutura de arquivos

```
lib/org/                       # estrutura organizacional (compartilhada pelas duas Specs)
  types.ts                     # PersonOrg, OrgSnapshot, UnitAuthority (isomórfico, sem Prisma)
  graph.ts                     # puro: coverageChain, unitAuthority, derivePersonOrg
  load.ts                      # import 'server-only': lê OrgSnapshot do banco e deriva PersonOrg
  manager-service.ts           # import 'server-only': ÚNICO escritor de gerência oficial, delegação e nomeação
lib/execucao/
  types.ts                     # DTOs isomórficos (Resumo_do_Projeto, Detalhe_Operacional, StatusGeral)
  deadlines.ts                 # puro: Prazo_Vigente, Prazo_Efetivo (pausas), Atrasado
  status.ts                    # puro: computeStatusGeral
  repository.ts                # import 'server-only'; Prisma; escrita e leitura do Projeto
  service.ts                   # orquestra repository + regras de lib/permissions.ts + DTOs
  notify.ts                    # grava Notification; dispara e-mail fora da transação
app/api/
  projects/route.ts                              # GET lista (painel) — Req. 10
  projects/[id]/route.ts                         # GET Detalhe_Operacional — Req. 8
  projects/[id]/summary/route.ts                 # GET Resumo_do_Projeto — Req. 8
  projects/[id]/plan/route.ts                    # PATCH unidades/sequência futuras — Req. 2
  projects/[id]/complete/route.ts                # POST conclusão — Req. 6
  projects/[id]/cancel/route.ts                  # POST cancelamento da execução — Req. 6
  projects/[id]/stages/[stageId]/team/route.ts   # POST confirma Equipe_Ativa — Req. 3, 4
  projects/[id]/stages/[stageId]/start/route.ts  # POST inicia a etapa — Req. 5
  projects/[id]/stages/[stageId]/complete/route.ts # POST conclui a etapa — Req. 5
  projects/[id]/stages/[stageId]/reopen/route.ts # POST reabre a última etapa concluída — Req. 2.8
  projects/[id]/stages/[stageId]/deadline-suggestions/route.ts       # POST sugestão — Req. 3
  projects/[id]/stages/[stageId]/deadline-suggestions/[sid]/route.ts # PATCH aprova/recusa — Req. 3
  projects/[id]/deadline-suggestions/route.ts                        # POST sugestão de prazo geral — Req. 3.2
  projects/[id]/stages/[stageId]/pendencies/route.ts                 # POST abre pendência — Req. 3
  projects/[id]/stages/[stageId]/pendencies/[pid]/end/route.ts       # PATCH encerra pendência — Req. 3
  dashboards/execucao/route.ts                   # GET Painel_de_Execucao — Req. 10
  org/roles/[code]/grant/route.ts                # POST concede papel — Req. 11.4
  org/roles/[code]/revoke/route.ts               # POST revoga papel — Req. 11.4
  units/[code]/manager/route.ts                  # (existente) nomeação do gerente oficial, estendida — Req. 11.6, 11.7
  units/[code]/delegation/route.ts               # POST delega / DELETE revoga delegação temporária — Req. 4.10-4.12
  notifications/route.ts                         # GET Caixa_de_Notificacoes — Req. 9.1
  notifications/[id]/read/route.ts               # PATCH marca como lida — Req. 9.1
```

### `lib/org/types.ts` e `lib/org/graph.ts` (puros — Req. 4, 11)

`PersonOrg` é o único dado organizacional que `lib/permissions.ts` conhece. É calculado no servidor na hora de
cada ação protegida, restrito às unidades que a ação toca, e nunca é confiado ao cliente (D-38). A requisição
autenticada comum (`getActor`/`withAuth`) devolve só os dados básicos, sem `org`. Só `/api/me` devolve um resumo
`org` (carga ampla, só para usuários ATIVOS), para a interface esconder ou mostrar ações; esse resumo **não é
autoritativo**: nenhuma rota confia nele nem em permissões enviadas pelo navegador. Se a leitura falhar, `/api/me`
responde sem `org` e com `orgUnavailable: true`.

```ts
export interface PersonOrg {
  /** codes dos Papeis_de_Direcao de que a pessoa é titular ativa. */
  roles: string[];
  /** Verdadeiro se algum desses papéis é o Papel_Diretoria_de_Projetos (OrgRole.isProjectAuthority). */
  projectAuthority: boolean;
  /** Unidades de que é gerente oficial (UnitManagerAssignment). */
  managedUnits: string[];
  /** Unidades em Vacancia que a pessoa cobre por ser Responsavel_Imediato. */
  coveredUnits: string[];
  /** Unidades em Vacancia em que tem Delegacao_Temporaria ativa e eficaz. */
  delegatedUnits: string[];
  /** Unidades cujo gerente oficial a pessoa pode nomear (titular do Superior_da_Unidade). */
  appointableUnits: string[];
}

export interface OrgSnapshot {
  roles: { code: string; reportsToCode: string | null; isProjectAuthority: boolean }[];
  unitSuperior: Record<string, string>;                  // unitCode -> roleCode
  roleHolders: Record<string, string[]>;                 // roleCode -> userIds ATIVOS
  managers: Record<string, { userId: string; active: boolean } | null>; // unitCode -> gerente oficial
  delegations: { unitCode: string; delegateId: string; delegateActive: boolean }[]; // só não revogadas
}

export type UnitAuthority =
  | { status: 'MANAGED'; managerId: string }
  | { status: 'VACANT'; responsibleRole: string; responsibleIds: string[]; delegateIds: string[] }
  | { status: 'UNMANAGED' }; // vaga, sem titular em nenhum nível da cadeia e sem delegação ativa
```

```ts
/** Cadeia_de_Cobertura: do Superior_da_Unidade até o topo, sem repetir papéis (ciclo-seguro). */
export function coverageChain(s: OrgSnapshot, unitCode: string): string[];

/**
 * Situação de uma Unidade no momento da ação (R4.18): gerente oficial ativo → MANAGED; senão,
 * Responsavel_Imediato = titulares ativos do primeiro papel da cadeia que tenha algum; delegações não
 * revogadas cujo assessor está ativo só contam enquanto a Unidade está em Vacancia.
 */
export function unitAuthority(s: OrgSnapshot, unitCode: string): UnitAuthority;

/** Deriva o PersonOrg de uma pessoa a partir de um snapshot (o mesmo cálculo serve a testes e ao servidor). */
export function derivePersonOrg(s: OrgSnapshot, userId: string, unitCodes: readonly string[]): PersonOrg;
```

Regras codificadas em `unitAuthority`:

- `MANAGED` exige gerente oficial **ativo**; gerente oficial inativo ou ausente é `Vacancia` (glossário).
- O `Responsavel_Imediato` é o primeiro papel da cadeia com titular ativo; se o `Superior_da_Unidade` não
  tiver titular ativo, a busca sobe (R4.8). Papéis cuja fonte é `User.globalRole` (Presidência,
  Vice-Presidência) têm titulares = usuários ativos com esse `globalRole`.
- Delegação eficaz = unidade `VACANT` **e** delegação não revogada **e** assessor ativo. Voltar a ter
  gerente ativo torna toda delegação ineficaz sem apagar nada (R4.13).
- `UNMANAGED` só ocorre sem gerente, sem titular na cadeia **e** sem delegação eficaz (R4.9).

`lib/org/load.ts` expõe a leitura da hierarquia em duas formas (D-38):

- **Carga escopada por ação** (padrão para ações protegidas): `loadActorOrgForUnits(db, actor, unitCodes, opts)`
  devolve o ator com `org` restrito às unidades pedidas; `loadUnitAuthorities(unitCodes, db)` e
  `loadUnitAuthority(unitCode, db)` devolvem a situação (`MANAGED`, `VACANT`, `UNMANAGED`) dessas unidades. Leem só
  as unidades, atribuições de gerência e delegações delas, a cadeia de cobertura (papéis e titulares apenas desses
  papéis) e os papéis da própria pessoa (`opts.projectAuthority` inclui o papel da Diretoria de Projetos). As
  ações de escrita passam o `tx` da transação, para ler no mesmo ponto em que gravam (R4.18).
- **Carga ampla** (`loadOrgSnapshot`, `loadPersonOrg`): hierarquia inteira; usada só onde a ação realmente precisa
  de tudo (`/api/me` e `grantDelegation`, ver "Conflitos e pontos abertos", item 3).

Regras comuns: sem memoização nem cache entre requisições (uma delegação revogada deixa de valer na próxima
leitura); qualquer erro de leitura lança `OrgUnavailableError` (`lib/org/errors.ts`; 503, `code = 'ORG_UNAVAILABLE'`,
corpo `{ error }` sem detalhe técnico, tratado por `errorResponse` em `lib/api.ts`), nunca devolve `org` vazio ou
parcial em silêncio, e vale para todos, inclusive Presidência e Vice. Hoje as rotas que carregam a hierarquia por
ação são `/api/me`, `/api/org/roles/[code]/grant|revoke`, `/api/units/[code]/manager`, `/delegation`,
`/members` e `/members/[userId]`, `/api/users/[id]/hierarchy`, além de `lib/execucao/repository.ts` (autoridade por
etapa). `findUserDTO` **não** carrega `org`.

### `lib/org/manager-service.ts` (`import 'server-only'`)

Único ponto de escrita da gerência oficial. Todas as rotas que hoje mudam `User.departmentRole` ou
`SectorMember.role` passam a chamá-lo (`/api/units/[code]/manager`, `/api/units/[code]/members/[userId]`,
`/api/users/[id]/hierarchy` — desativação e troca de departamento):

- `appointManager(tx, unitCode, userId, actor, { confirmReplace })`: valida `canManageManagers(actor,
  unitCode)` (hierarquia); exige que a pessoa nomeada seja membro ativo da unidade (departamento: `User.departmentId`; setor: `SectorMember`), senão 422 `MANAGER_NOT_MEMBER` (D-37, R4.21); se houver gerente anterior e `confirmReplace` for falso, responde 409 com
  `confirmReplace` (comportamento atual); grava/atualiza `UnitManagerAssignment` (um por unidade),
  espelha nas colunas legadas quando a unidade for o departamento da pessoa ou um setor, rebaixa o
  anterior (Assessor/Membro) e registra `AuditLog` `UNIT_MANAGER_APPOINTED` com `before/after`. Se a pessoa
  nomeada tinha `ManagerDelegation` ativa para essa unidade, a delegação é revogada na mesma transação e a
  auditoria marca `fromDelegation: true` (Nomeacao_Formal, R4.14).
- `clearManager(tx, unitCode, actor)`: usado pela desativação de conta e pela troca de departamento;
  remove o vínculo e registra `UNIT_MANAGER_CLEARED`.
- `grantDelegation(tx, unitCode, delegateId, actor, reason)`: exige `canDelegateManager(actor, unitCode)`,
  `unitAuthority(...).status === 'VACANT'` (R4.11), a elegibilidade do assessor (predicado
  `isEligibleDelegate`, ver abaixo) e a ausência de outra delegação ativa na unidade (409 `DELEGATION_ALREADY_ACTIVE` até a atual ser revogada; D-31, R4.19, reforçado pelo índice `ManagerDelegation_one_active_per_unit`); registra `MANAGER_DELEGATION_GRANTED` na auditoria.
- `revokeDelegation(tx, delegationId, actor)`: exige `canRevokeDelegation(actor, delegation)` (quem concedeu a
  delegação, ou Presidência/Vice; D-27); encerra só as permissões delegadas, mantendo as do Responsavel_Imediato;
  registra `MANAGER_DELEGATION_REVOKED`. `grantDelegation` não altera `coveredUnits` de ninguém: a delegação
  **acrescenta** `delegatedUnits` ao assessor.

`isEligibleDelegate(snapshot, unitCode, userId)` implementa a regra confirmada (D-18, R4.10, R4.11): a pessoa
é **ativa**, é **membro da própria unidade em vacância** (`User.departmentId` do departamento, ou
`SectorMember` do setor) e é do tipo **Assessor** (`personType = ASSESSOR`: sem cargo de gerente, sem
`globalRole`), o que também exclui o gerente de outra unidade. Qualquer outra pessoa recebe 422
`DELEGATE_NOT_ELIGIBLE`.

### `lib/execucao/deadlines.ts` (puro — Req. 3)

Todas as comparações são por **dia civil** (R3.9, R3.10, P-10), reaproveitando `lib/dashboards/period.ts`
(`dueDayKey`, `saoPauloDayKey`, `addDays`), exatamente como já fazem os painéis de tarefas. Os prazos do
Projeto são colunas `DATE` (meia-noite UTC, mesma convenção de `Task.dueDate`).

```ts
export interface PauseInterval { startedAt: Date; endedAt: Date | null; stageOrder: number }

/**
 * Uma Pendencia_do_Cliente aberta na etapa de ordem p afeta: o prazo geral, o prazo da própria etapa e os
 * prazos das etapas futuras (ordem >= p) que ainda não foram concluídas. Etapas concluídas não mudam (R3.11).
 */
export function pausesAffecting(
  target: { kind: 'GENERAL' } | { kind: 'STAGE'; order: number; completed: boolean },
  pendencies: readonly PauseInterval[],
): PauseInterval[];

/**
 * Dias civis pausados: união dos intervalos [dia de início, dia de fim) em America/Sao_Paulo, de modo que
 * pendências sobrepostas não contem o mesmo dia duas vezes. Pausa aberta usa `now` como fim provisório.
 */
export function pausedDays(pauses: readonly PauseInterval[], now: Date): number;

/** Prazo_Efetivo = Prazo_Vigente + dias pausados (chave 'AAAA-MM-DD'; o Prazo_Original nunca muda). */
export function effectiveDayKey(currentDue: Date, pauses: readonly PauseInterval[], now: Date): string;

/** Atrasado: não há pausa aberta afetando o prazo e Prazo_Efetivo < hoje (R3.9). */
export function isLate(effectiveKey: string, hasOpenPause: boolean, todayKey: string): boolean;
```

Limitação conhecida (P-10): pausas menores que um dia civil contam zero dias.

### `lib/execucao/status.ts` (puro — Req. 8.9)

```ts
export type StatusGeral = 'aguardando_alocacao' | 'em_andamento' | 'atrasado' | 'concluido' | 'cancelado';

export function computeStatusGeral(input: {
  status: 'AGUARDANDO_ALOCACAO' | 'EM_ANDAMENTO' | 'CONCLUIDO' | 'CANCELADO';
  isLateOverall: boolean; // true se o prazo geral OU o da Etapa_Ativa estiverem atrasados (R8.9)
}): StatusGeral {
  if (input.status === 'CANCELADO') return 'cancelado';
  if (input.status === 'CONCLUIDO') return 'concluido';
  if (input.isLateOverall) return 'atrasado';
  return input.status === 'AGUARDANDO_ALOCACAO' ? 'aguardando_alocacao' : 'em_andamento';
}
```

### Integração com `lib/permissions.ts` (fonte única — Req. 4, 11)

`lib/permissions.ts` continua isomórfico e sem Prisma. A mudança é pequena e central:

```ts
export interface Person {
  // ...campos existentes inalterados...
  /** Dados organizacionais já resolvidos no servidor (ver lib/org/types.ts). Ausente = comportamento atual. */
  org?: PersonOrg;
  /** Verdadeiro quando a hierarquia não pôde ser carregada (D-36, R11.14); só `/api/me` o preenche, para orientar a
   *  interface. Nas funções de permissão bloqueia as ações de projeto e de organização que dependem do grafo
   *  (canManageManagers, canDelegateManager, canRevokeDelegation, canManageOrgRoles, isProjectDirector, canActOnStage,
   *  canHandleClientPendency), inclusive para Presidência/Vice, sem recorrer às permissões antigas. As demais áreas
   *  seguem com a derivação atual. No servidor, a falha real de leitura nunca chega como flag: lança
   *  `OrgUnavailableError` (503), inclusive na leitura do detalhe por Presidente/Vice (D-38, D-40). */
  orgUnavailable?: boolean;
}

/** Unidades em que a pessoa exerce hoje as ações de gerente: oficial, cobertura ou delegação. */
export function managerUnitCodes(p: Person | null | undefined): Set<string>;

/** Substitui a implementação atual; todas as funções de gerência abaixo dependem dela. */
export function isUnitManager(p: Person | null | undefined, unitCode: string): boolean;

/** Como a pessoa atua numa unidade: usado para marcar "em cobertura" no histórico e na auditoria (R4.15). */
export function actingCapacity(p: Person | null | undefined, unitCode: string): 'OFFICIAL' | 'COVERAGE' | 'DELEGATION' | null;
```

Quando `p.org` está presente, `managerUnitCodes` é a união de `org.managedUnits`, `org.coveredUnits` e
`org.delegatedUnits`. Sem `org` (clientes e testes antigos), vale a derivação atual a partir de
`departmentRole`/`sectors`, o que mantém todos os testes existentes verdes. Depois do backfill (ver "Migração"),
as duas fontes coincidem para os gerentes atuais.

Funções existentes que passam a refletir a cobertura (todas por meio de `isUnitManager`/`managerUnitCodes`):

| Função | Mudança |
|---|---|
| `isUnitManager` | usa `managerUnitCodes` (oficial, cobertura ou delegação) |
| `isDepartmentManager`, `managedSectors`, `isSectorManager` | passam a derivar de `managerUnitCodes`, separando departamentos e setores; novo `managesAnyDepartment` para usos que hoje assumem "o próprio departamento" |
| `canViewUnit` / `canEditUnit` | quem gerencia ou cobre a unidade também a vê e edita, mesmo sem ser membro |
| `canApproveUserInto`, `canManageSectorMembers` | herdam de `isUnitManager` |
| `canViewPendingUsers` | `isGlobal` ou `managesAnyDepartment` |
| `canDeactivate` | gerente (oficial ou cobrindo) do departamento do alvo, via `isUnitManager` |
| `canViewAudit` | `isGlobal` ou gerencia/cobre alguma unidade |
| `progressScope` | `'ALL'` se `isUnitManager(actor, target.departmentCode)`; setores compartilhados vêm de `managerUnitCodes` |
| `canAssignLeads`, `canDeleteRequest` | herdam de `isUnitManager` |
| `personType` / `personTitle` / `personActingLabels` | `personTitle` devolve **só o cargo oficial** (não acrescenta rótulo de exercício); `personActingLabels` devolve, em separado, os rótulos de cobertura e de delegação (constantes em `lib/org/labels.ts`), só para quem é Assessor e exerce por cobertura ou delegação (D-32, D-44). Como o gerente oficial é sempre membro da unidade (D-37), não há gerente de departamento alheio |
| `canManageManagers` | **muda de assinatura**: `(actor, unitCode)` = `isGlobal(actor)` ou `org.appointableUnits` contém a unidade (titular do Superior_da_Unidade; D-25, R11.6) |
| `canManageVice` | inalterada (só Presidência) |

Funções novas, todas puras sobre `Person` e dados de fato do recurso:

```ts
export function isProjectDirector(p: Person | null | undefined): boolean;       // org.projectAuthority
export function canManageOrgRoles(p: Person | null | undefined): boolean;       // Presidência/Vice (R11.4)
export function canDelegateManager(p: Person | null | undefined, unitCode: string): boolean; // org.coveredUnits (Responsavel_Imediato)
export function canRevokeDelegation(p: Person | null | undefined, delegation: { grantedById: string }): boolean; // quem concedeu, ou Presidência/Vice (D-27)
export function canViewProjectSummary(p: Person | null | undefined): boolean;   // todo Membro_Ativo (R8.1)
export function canViewProjectDetail(
  p: Person | null | undefined,
  facts: { participatingUnitCodes: readonly string[]; activeTeamMemberIds: readonly string[] },
): boolean; // Presidência/Vice (leitura, D-28), Diretoria, gerente/cobertura/delegação de unidade participante, Equipe_Ativa (R8.3)
export function canActOnStage(p: Person | null | undefined, stageUnitCode: string): boolean; // isUnitManager (R5.9)
export function canHandleClientPendency(p: Person | null | undefined, stageUnitCode: string): boolean; // canActOnStage || isProjectDirector (R3.14)
```

O estado `UNMANAGED` (vaga sem ninguém) nunca é decidido por `lib/permissions.ts`: como ninguém passa em
`isUnitManager`, a função devolve `false` como hoje. A **mensagem específica** ("designe um gerente",
R4.9) é escolhida pela rota/serviço, que consulta `unitAuthority` ao receber um `false` e responde 409
`NO_MANAGER_AVAILABLE` em vez de 403.

### `lib/execucao/repository.ts` (`import 'server-only'`)

Única camada com Prisma do Projeto. Funções chave (assinaturas; a implementação completa é tarefa de código):

- `createProjectFromCardPlan(tx, cardId, closedBy)`: lê `CardProjectPlan`/`CardProjectPlanUnit` confirmados
  (tabelas da Spec do fluxo), cria `Project` (`AGUARDANDO_ALOCACAO`) e uma `ProjectStage` por unidade do plano
  (a primeira `LIBERADA`, com `releasedAt`; as demais `PENDENTE`), grava `ProjectEvent` `PROJECT_CREATED` e
  `STAGE_RELEASED` e devolve o `Project`. **Idempotente**: se já existir `Project` não cancelado para o
  `cardId`, devolve-o sem criar nada (R1.2, R1.3). Na criação concorrente para o mesmo Card, a violação P2002 do índice `Project_one_open_per_card` é tratada sob SAVEPOINT (a transação do Fechamento continua utilizável) e a função devolve o Projeto vencedor. Chamada **dentro** da transação do Fechamento; se o `tx`
  for revertido, nada deste módulo persiste (R1.7).
- `confirmStageTeam(tx, stageId, userIds, actor)`: grava `ProjectStageMember`, `actualSize`, evento
  `TEAM_CONFIRMED`. Usa guarda otimista: `updateMany` condicionado ao `status` esperado e ao `actualSize` lido, com `count === 1`; caso contrário, 409 `CONCURRENT_MODIFICATION`.
- `startStage(tx, stageId, actor)`: exige `status = LIBERADA` e equipe confirmada (R5.2); grava
  `startedAt/By`, `status = INICIADA`; se for a primeira etapa, `Project.status = EM_ANDAMENTO` (R1.9). A
  gravação usa `updateMany` com a condição de estado esperada e verifica `count === 1` (concorrência
  otimista).
- `completeStage(tx, stageId, note, link, actor)`: exige `status = INICIADA` (R5.10); grava
  `completedAt/By/Note/Link`; **libera a próxima** (`status = LIBERADA`, `releasedAt`, evento `STAGE_RELEASED`;
  nunca `INICIADA`) e mantém, por construção, no máximo uma etapa `LIBERADA`/`INICIADA` (R2.4).
- `reopenLastCompletedStage(tx, projectId, justification, actor)`: exige a etapa `S` ser a última
  `CONCLUIDA` e a seguinte `N` **não** ser `INICIADA`/`CONCLUIDA` (R2.8, R2.13). Na mesma transação:
  1. `S` volta a `LIBERADA` (novo início explícito é exigido; a equipe confirmada permanece), com
     `reopenedAt` e `reopenJustification`; o `completionNote` anterior é preservado no evento
     `STAGE_REOPENED`, não sobrescrito;
  2. se `N` existe e está `LIBERADA`, volta a `PENDENTE` e `releasedAt` é limpo (`null`), **preservando a liberação
     anterior no histórico** (o evento `STAGE_RELEASED` original permanece; uma nova liberação grava novo `releasedAt`) e gravando
     `STAGE_RELEASE_REVERTED` (R2.12, D-26);
  3. o resultado mantém no máximo **uma** etapa `LIBERADA`/`INICIADA` (Property 15).
- `changeFuturePlan(tx, projectId, changes, actor)`: só altera `ProjectStage` que não seja
  `INICIADA`/`CONCLUIDA` (R2.6, R2.7). Grava em ordem que não colide com `@@unique([projectId, unitId])`: remoções,
  etapas mantidas, trocas de unidade em ordem topológica e, por fim, etapas novas. Em ciclo de trocas (A↔B), usa uma
  unidade livre temporária; se não houver unidade livre, responde 422 `PLAN_UNIT_SWAP_UNSUPPORTED`. Remover uma
  etapa futura com histórico ligado é bloqueado: `ExecucaoError` `STAGE_HAS_HISTORY` (409), nada é apagado. Conta como
  histórico qualquer `ClientPendency`, `ProjectDeadlineSuggestion` ou `ProjectEvent` com `metadata.stageId` da etapa,
  inclusive os eventos de liberação `STAGE_RELEASED` e `STAGE_RELEASE_REVERTED` (D-45 ajustado por D-49, R2.14; ver
  "Conflitos e pontos abertos", item 6). Registra `FUTURE_STAGES_CHANGED` e notifica a Diretoria de Projetos e os gerentes das unidades
  afetadas, exceto o autor (D-29, D-30, D-42).
- `recordDeadlineSuggestion` / `decideDeadlineSuggestion`: grava `ProjectDeadlineSuggestion`; ao aprovar,
  atualiza `dueDateCurrent` (ou `Project.generalDueDateCurrent`), preservando `*Original` (R3.4-R3.6).
- `openClientPendency(tx, stageId, reason, actor)` / `endClientPendency(tx, pendencyId, actor)`: gravam a
  pendência ligada à etapa afetada (não concluída); o atraso é sempre **derivado** por `deadlines.ts`, nunca
  gravado (R3.8-R3.11, R4.18).
- `completeProject(tx, projectId, note, link, actor)`: exige todas as `ProjectStage` `CONCLUIDA` (R6.2);
  grava `completedAt`, `completedValue` = Valor_Final_Negociado lido do Card (congelado, R6.4), remove
  `ProjectStageMember` (D-8), evento `PROJECT_COMPLETED`. Sem valor final (ausente, vazio ou fora de `^\d+(\.\d{1,2})?$`), recusa com 422 `FINAL_VALUE_REQUIRED` (D-34, R6.11); o valor zero (`0`, `0.0`, `0.00`) é aceito e congelado como está (D-41, R6.13). Repetir em Projeto já `CONCLUIDO` é idempotente e não altera `completedValue` (R6.12).
- `cancelProjectExecution(tx, projectId, reason, actor)`: exige `status` ≠ `CONCLUIDO` (R6.7); grava
  `cancelledAt/Reason/By`, remove `ProjectStageMember`, evento `PROJECT_CANCELLED`.
- `cancelProjectByCommercialReversal(tx, projectId, actor)`: usado pela Spec do fluxo quando o Projeto está
  `AGUARDANDO_ALOCACAO` (R7.1); mesma gravação, evento `COMMERCIAL_REVERSAL`.
- `getProjectSummary(projectId)` / `getProjectDetail(projectId, actor)`: montam os DTOs de `types.ts`,
  aplicando `canViewProjectDetail` **no servidor** (R8.2-R8.6).

Toda ação de escrita de etapa grava o `ProjectEvent` com `metadata.capacity` (`OFFICIAL`, `COVERAGE` ou
`DELEGATION`, via `actingCapacity`) e, em delegação, `delegatedById` (R4.15). As duas funções chamadas pela Spec
do fluxo comercial (`createProjectFromCardPlan` e `cancelProjectByCommercialReversal`) recebem também um
`EngineActor` cuja `capacity` pode ser `COMMERCIAL_EDITOR` (D-51, contrato abaixo). Toda escrita atômica roda em
`prisma.$transaction`, como a Movimentação da Spec do fluxo.

### `lib/execucao/notify.ts`

```ts
export interface NotificationInput {
  userId: string;
  type: string; // 'PROJECT_CREATED' | 'STAGE_RELEASED' | ...
  title: string;
  body?: string;
  projectId?: string;
}

/** Política de e-mail (D-35, R9.10): total de tentativas (a primeira conta) e timeout por tentativa. */
export const EMAIL_MAX_ATTEMPTS = 5;
export const EMAIL_SEND_TIMEOUT_MS = 10_000;

export interface EmailSender {
  send(to: string, subject: string, body: string): Promise<void>;
}

/** Grava a(s) Notificacao_Interna NA MESMA transação do evento de negócio (D-7, R9.3). */
export async function recordNotifications(tx: Db, inputs: NotificationInput[]): Promise<void>;

/**
 * Tenta o e-mail de notificações pendentes, DEPOIS do commit da transação (nunca dentro dela, para não
 * acoplar uma chamada de rede à atomicidade do negócio, R9.6). Falha marca `emailStatus = 'FALHOU'` e fica
 * visível a quem tem permissão sobre o Projeto (R9.5); não lança para quem chamou a ação de negócio.
 */
export async function flushPendingEmails(sender: EmailSender, max = 50): Promise<void>;
```

`recordNotifications` nunca grava notificação para o autor da ação (`actorId`), em nenhum evento, mesmo que seja o único destinatário; a ação permanece no `ProjectEvent` (D-30, R9.9). Depois de um envio bem-sucedido não há lembrete nem outro e-mail por falta de resposta (R9.10); a política de nova tentativa (P-1) fica definida por `EMAIL_MAX_ATTEMPTS`/`EMAIL_SEND_TIMEOUT_MS` (D-35, D-46: até cinco tentativas no total e dez segundos por tentativa).

As rotas chamam `recordNotifications` dentro da transação e, **depois** de responder, disparam
`flushPendingEmails` em segundo plano (fire-and-forget com captura de erro). O provedor de e-mail concreto
(SMTP, Resend etc.) e a política de nova tentativa são decisões de implementação (pendência técnica P-1);
o `EmailSender` injetado permite testar `notify.ts` sem rede, no padrão já usado por `lib/leads/ai.ts`
(cliente de IA injetado) e `lib/leads/deps.ts`.

### Rotas de API (seleção; todas usam `withAuth` + funções de `lib/permissions.ts`)

| Rota | Quem pode (função em `lib/permissions.ts`) | Requisito |
|---|---|---|
| `GET /api/projects/[id]/summary` | Todo `Membro_Ativo` (`canViewProjectSummary`) | R8 |
| `GET /api/projects/[id]` | `canViewProjectDetail`: Presidência/Vice (somente leitura, D-28), Diretoria, gerente/cobertura/delegação de unidade participante, Equipe_Ativa | R8 |
| `POST .../stages/[sid]/team`, `.../start`, `.../complete` | `canActOnStage` (gerente oficial, cobertura ou delegação da unidade da etapa) | R3, R4, R5 |
| `POST .../stages/[sid]/reopen` | `isProjectDirector` | R2.8 |
| `PATCH /api/projects/[id]/plan` | `isProjectDirector` | R2 |
| `POST .../deadline-suggestions` | `canActOnStage` (etapa) ou gerente de unidade participante (prazo geral) | R3.4 |
| `PATCH .../deadline-suggestions/[sid]` | `isProjectDirector` | R3.5, R3.6 |
| `POST .../pendencies`, `PATCH .../pendencies/[pid]/end` | `canHandleClientPendency` | R3.14 |
| `POST /api/projects/[id]/complete`, `.../cancel` | `isProjectDirector` | R6 |
| `GET /api/dashboards/execucao` | Todo `Membro_Ativo` para contagens e `Valor_de_Projeto_Concluido`; detalhe por unidade exige `canViewProjectDetail` | R10 |
| `POST /api/org/roles/[code]/grant`\|`revoke` | `canManageOrgRoles` (Presidência ou Vice) | R11.4 |
| `PUT /api/units/[code]/manager` (existente) | `canManageManagers(actor, unitCode)`: Presidência, Vice ou titular do Superior_da_Unidade | R11.6, R11.7 |
| `POST/DELETE /api/units/[code]/delegation` | `canDelegateManager` (Responsavel_Imediato) / `canRevokeDelegation` (quem concedeu, Presidência ou Vice) | R4.10-R4.12 |
| `GET /api/notifications`, `PATCH /api/notifications/[id]/read` | A própria pessoa | R9 |

Toda rota que recebe `stageId`/`projectId` valida, no servidor, que a etapa pertence ao projeto informado
e recalcula a permissão a partir do banco, nunca de um papel/flag enviado pelo cliente. A permissão é decidida com a hierarquia lida na hora, escopada às unidades da ação
(`loadActorOrgForUnits`/`loadUnitAuthorities`; D-38). Quando a permissão
de gerência falha e a unidade está `UNMANAGED`, a resposta é 409 `NO_MANAGER_AVAILABLE` (R4.9); caso
contrário, 403.

### Telas e componentes

- `/projetos` (hub, com filtro por Status_Geral — lista o Resumo_do_Projeto de todos, visível a todo
  Membro_Ativo).
- `/projetos/[id]` (Resumo_do_Projeto sempre; Detalhe_Operacional só quando a API devolve os campos —
  a tela oculta as seções quando o campo correspondente vier `null`/ausente, nunca decide por conta
  própria o que mostrar).
- Seção "Execução de projetos" no `Painel_de_Negocios` existente (`/paineis/unidades/[code]`) somando os
  indicadores de `GET /api/dashboards/execucao`, preservando o indicador comercial já existente sem somar
  um ao outro (R10.7).
- Caixa de notificações como um `Drawer` (reaproveitando `components/ui/Drawer.tsx`) acionado por um sino
  no cabeçalho, com contagem de não lidas.
- Na tela `/team`, aba "Departamentos e setores" (já existente), cada unidade em vacância mostra o selo "Sem gerente" e, para quem pode, as ações "Delegar" e "Revogar delegação"; nenhuma tela completa de organograma é criada (R11.11).
- Todos os novos componentes em `components/execucao/`, usando `components/ui`, ícones `lucide-react` e os
  tokens de `docs/DESIGN.md` (sem `slate-*`/`purple-*`, sem cor fixa fora dos tokens).

## Data Models

### Alterações em `prisma/schema.prisma`

Todas as mudanças são **adições**: tabelas novas e colunas novas e opcionais em `Unit`. Nenhuma coluna,
tabela, índice ou constraint existente é removida ou tem seu tipo alterado (R12.2). A linha "um gerente
por departamento/setor" (`User.departmentRole`, `SectorMember.role`, os dois índices únicos parciais da
migração inicial) permanece intocada.

```prisma
// ── Estrutura organizacional configurável (Req. 11) ──

model OrgRole {
  id                 String    @id @default(uuid())
  code               String    @unique // PRESIDENCIA, VICE_PRESIDENCIA, DIRETORIA_PROJETOS, DIRETORIA_COMERCIAL, ...
  name               String
  reportsToId        String?
  reportsTo          OrgRole?  @relation("OrgRoleReports", fields: [reportsToId], references: [id], onDelete: SetNull)
  reports            OrgRole[] @relation("OrgRoleReports")
  /// Quando preenchido, os titulares do papel são os usuários ATIVOS com esse globalRole (Presidência/Vice);
  /// não há linhas em OrgRoleHolder para esses papéis.
  globalRole         GlobalRole?
  isProjectAuthority Boolean   @default(false) // marca o Papel_Diretoria_de_Projetos (D-4)
  createdAt          DateTime  @default(now())
  updatedAt          DateTime  @updatedAt

  units   Unit[]          // Unidades cujo Superior_da_Unidade é este papel
  holders OrgRoleHolder[]

  @@index([reportsToId])
}

/// Quem tem um Papel_de_Direcao cujo globalRole é nulo; várias pessoas por papel; revogação só por revokedAt.
model OrgRoleHolder {
  id          String    @id @default(uuid())
  roleId      String
  role        OrgRole   @relation(fields: [roleId], references: [id], onDelete: Cascade)
  userId      String
  user        User      @relation("OrgRoleHolderUser", fields: [userId], references: [id], onDelete: Cascade)
  grantedById String
  grantedBy   User      @relation("OrgRoleGrantedBy", fields: [grantedById], references: [id], onDelete: Restrict)
  grantedAt   DateTime  @default(now())
  revokedAt   DateTime?
  revokedById String?
  revokedBy   User?     @relation("OrgRoleRevokedBy", fields: [revokedById], references: [id], onDelete: SetNull)

  @@index([roleId, userId])
  @@index([userId])
}

/// Gerente OFICIAL de uma Unidade (D-17): `unitId` é único (um gerente oficial por unidade); `userId` não é
/// único (a mesma pessoa pode gerenciar várias unidades). Não existe tabela de gerências oficiais múltiplas.
model UnitManagerAssignment {
  id            String   @id @default(uuid())
  unitId        String   @unique
  unit          Unit     @relation(fields: [unitId], references: [id], onDelete: Cascade)
  userId        String
  user          User     @relation("ManagerAssignmentUser", fields: [userId], references: [id], onDelete: Restrict)
  appointedById String?
  appointedBy   User?    @relation("ManagerAssignmentBy", fields: [appointedById], references: [id], onDelete: SetNull)
  appointedAt   DateTime @default(now())
  updatedAt     DateTime @updatedAt

  @@index([userId])
}

/// Delegacao_Temporaria (D-18): o Responsavel_Imediato transfere as ações do gerente a um assessor enquanto a
/// Unidade estiver em Vacancia. Registro explícito, auditável e revogável; nunca é apagado.
model ManagerDelegation {
  id          String    @id @default(uuid())
  unitId      String
  unit        Unit      @relation(fields: [unitId], references: [id], onDelete: Cascade)
  delegateId  String
  delegate    User      @relation("ManagerDelegationDelegate", fields: [delegateId], references: [id], onDelete: Restrict)
  grantedById String
  grantedBy   User      @relation("ManagerDelegationGrantedBy", fields: [grantedById], references: [id], onDelete: Restrict)
  reason      String?
  grantedAt   DateTime  @default(now())
  revokedAt   DateTime?
  revokedById String?
  revokedBy   User?     @relation("ManagerDelegationRevokedBy", fields: [revokedById], references: [id], onDelete: SetNull)

  @@index([unitId])
  @@index([delegateId])
}

// ── Projeto e execução (Req. 1-10) ──

enum ProjectStatus {
  AGUARDANDO_ALOCACAO
  EM_ANDAMENTO
  CONCLUIDO
  CANCELADO
}

enum ProjectStageStatus {
  PENDENTE
  LIBERADA
  INICIADA
  CONCLUIDA
}

enum DeadlineSuggestionStatus {
  PENDENTE
  APROVADA
  RECUSADA
}

model Project {
  id                     String        @id @default(uuid())
  cardId                 String
  card                   Card          @relation("CardProjects", fields: [cardId], references: [id], onDelete: Restrict)
  status                 ProjectStatus @default(AGUARDANDO_ALOCACAO)
  generalDueDateOriginal DateTime
  generalDueDateCurrent  DateTime
  completedAt            DateTime?
  completedById          String?
  completedBy            User?         @relation("ProjectCompletedBy", fields: [completedById], references: [id], onDelete: SetNull)
  completionNote         String?
  completionLink         String?
  completedValue         Decimal?      @db.Decimal(12, 2) // Valor_de_Projeto_Concluido congelado (R6.4)
  cancelledAt            DateTime?
  cancelledById          String?
  cancelledBy             User?         @relation("ProjectCancelledBy", fields: [cancelledById], references: [id], onDelete: SetNull)
  cancelReason            String?
  cancelledByReversal     Boolean       @default(false) // true = veio de Reabertura/Cancelamento comercial (R7.1)
  createdAt               DateTime      @default(now())
  updatedAt                DateTime      @updatedAt

  stages      ProjectStage[]
  events      ProjectEvent[]
  pendencies  ClientPendency[]
  deadlineSuggestions ProjectDeadlineSuggestion[]
  notifications Notification[]

  @@index([cardId])
  @@index([status])
}

model ProjectStage {
  id             String             @id @default(uuid())
  projectId      String
  project        Project            @relation(fields: [projectId], references: [id], onDelete: Cascade)
  unitId         String
  unit           Unit               @relation(fields: [unitId], references: [id], onDelete: Restrict)
  order          Int
  status         ProjectStageStatus @default(PENDENTE)
  releasedAt     DateTime?          // só a liberação vigente; null enquanto PENDENTE; a anterior fica em ProjectEvent STAGE_RELEASED (R2.12)
  plannedSize    Int
  actualSize     Int?
  dueDateOriginal DateTime
  dueDateCurrent  DateTime
  deliverable     String?
  startedAt       DateTime?
  startedById     String?
  startedBy       User?             @relation("StageStartedBy", fields: [startedById], references: [id], onDelete: SetNull)
  completedAt     DateTime?
  completedById   String?
  completedBy     User?             @relation("StageCompletedBy", fields: [completedById], references: [id], onDelete: SetNull)
  completionNote  String?
  completionLink  String?
  reopenedAt      DateTime?
  reopenJustification String?
  createdAt       DateTime          @default(now())
  updatedAt       DateTime          @updatedAt

  team        ProjectStageMember[]
  deadlineSuggestions ProjectDeadlineSuggestion[]
  pendencies  ClientPendency[]

  @@unique([projectId, unitId]) // cada Unidade aparece no máximo uma vez no plano (D-2)
  @@index([projectId, order])
  @@index([unitId])
}

model ProjectStageMember {
  id       String       @id @default(uuid())
  stageId  String
  stage    ProjectStage @relation(fields: [stageId], references: [id], onDelete: Cascade)
  userId   String
  user     User         @relation(fields: [userId], references: [id], onDelete: Restrict)
  addedAt  DateTime     @default(now())

  @@unique([stageId, userId])
}

model ProjectDeadlineSuggestion {
  id                  String                   @id @default(uuid())
  projectId           String
  project              Project                  @relation(fields: [projectId], references: [id], onDelete: Cascade)
  stageId              String?                  // null = prazo geral do Projeto (R3.2, R3.4)
  stage                ProjectStage?            @relation(fields: [stageId], references: [id], onDelete: Cascade)
  proposedDueDate      DateTime?
  proposedDeliverable  String?
  reason               String
  status               DeadlineSuggestionStatus @default(PENDENTE)
  suggestedById        String
  suggestedBy          User                     @relation("DeadlineSuggestedBy", fields: [suggestedById], references: [id], onDelete: Restrict)
  decidedById          String?
  decidedBy            User?                    @relation("DeadlineDecidedBy", fields: [decidedById], references: [id], onDelete: SetNull)
  decisionReason       String?
  decidedAt            DateTime?
  createdAt            DateTime                 @default(now())

  @@index([projectId])
  @@index([stageId])
}

model ClientPendency {
  id          String       @id @default(uuid())
  projectId   String
  project     Project      @relation(fields: [projectId], references: [id], onDelete: Cascade)
  /// Etapa afetada (não concluída no registro). A pendência afeta o prazo geral, o desta etapa e os das etapas futuras.
  stageId     String
  stage       ProjectStage @relation(fields: [stageId], references: [id], onDelete: Cascade)
  reason      String
  startedAt   DateTime     @default(now())
  startedById String
  startedBy   User         @relation("PendencyStartedBy", fields: [startedById], references: [id], onDelete: Restrict)
  endedAt     DateTime?
  endedById   String?
  endedBy     User?        @relation("PendencyEndedBy", fields: [endedById], references: [id], onDelete: SetNull)
  createdAt   DateTime     @default(now())

  @@index([projectId])
  @@index([stageId])
}

/// Histórico imutável do Projeto (sem rota de edição ou exclusão — R12... equivalente ao CardActivity).
model ProjectEvent {
  id                String   @id @default(uuid())
  projectId         String
  project           Project  @relation(fields: [projectId], references: [id], onDelete: Cascade)
  type              String   // PROJECT_CREATED, STAGE_RELEASED, STAGE_RELEASE_REVERTED, TEAM_CONFIRMED, STAGE_STARTED,
                              // STAGE_COMPLETED, STAGE_REOPENED, PLAN_CHANGED, DEADLINE_SUGGESTED, DEADLINE_DECIDED,
                              // PENDENCY_STARTED, PENDENCY_ENDED, PROJECT_COMPLETED, PROJECT_CANCELLED, COMMERCIAL_REVERSAL
  description       String
  metadata          Json?    // inclui { capacity: 'OFFICIAL' | 'COVERAGE' | 'DELEGATION' | 'COMMERCIAL_EDITOR', delegatedById? } (R4.15, D-51)
  actorId           String?
  actorNameSnapshot String   // preserva o nome mesmo se a conta for desativada/excluída
  createdAt         DateTime @default(now())
  actor             User?    @relation(fields: [actorId], references: [id], onDelete: SetNull)

  @@index([projectId, createdAt])
  @@index([projectId, type])
}

/// Caixa_de_Notificacoes (Req. 9).
model Notification {
  id             String    @id @default(uuid())
  userId         String
  user           User      @relation(fields: [userId], references: [id], onDelete: Cascade)
  type           String
  title          String
  body           String?
  projectId      String?
  project        Project?  @relation(fields: [projectId], references: [id], onDelete: SetNull)
  readAt         DateTime?
  emailStatus    String    @default("PENDENTE") // PENDENTE, ENVIADO, FALHOU
  emailAttempts  Int       @default(0)
  emailLastError String?
  createdAt      DateTime  @default(now())

  @@index([userId, readAt])
  @@index([emailStatus])
}
```

E, em `Unit` (colunas e relações novas, opcionais; não alteram as existentes):

```prisma
model Unit {
  // ...campos existentes inalterados...
  reportsToRoleId String?
  reportsToRole   OrgRole? @relation(fields: [reportsToRoleId], references: [id], onDelete: SetNull)

  managerAssignment UnitManagerAssignment?
  delegations       ManagerDelegation[]
  projectStages     ProjectStage[]
}
```

E em `Card` (relação nova; a Spec do fluxo adiciona as demais colunas novas de `Card` no seu próprio
`design.md`):

```prisma
model Card {
  // ...campos existentes inalterados...
  projects Project[] @relation("CardProjects")
}
```

### Regras não representáveis no `schema.prisma` (SQL bruto na migração, mesmo padrão da migração inicial)

```sql
-- No máximo um Project não cancelado por Card (D-1/R1.3).
CREATE UNIQUE INDEX "Project_one_open_per_card"
  ON "Project"("cardId") WHERE "status" <> 'CANCELADO';

-- No máximo uma delegação ativa por Unidade (uma única pessoa age como gerente delegado; "um assessor").
CREATE UNIQUE INDEX "ManagerDelegation_one_active_per_unit"
  ON "ManagerDelegation"("unitId") WHERE "revokedAt" IS NULL;

-- Consulta de titulares ativos por papel.
CREATE INDEX "OrgRoleHolder_active" ON "OrgRoleHolder"("roleId") WHERE "revokedAt" IS NULL;
```

`UnitManagerAssignment.unitId` já é único pelo `@unique` do modelo, o que garante no banco a gerência
oficial única (R4.2).

### Migração `prisma/migrations/<data-real-do-dia>_execucao_projetos/migration.sql`

Gerada por `prisma migrate dev`, só com `CREATE TYPE`/`CREATE TABLE`/`ALTER TABLE ... ADD COLUMN`/
`CREATE INDEX`, mais o SQL acima e os dois blocos de dados abaixo acrescentados à mão. Roda com
`npx prisma migrate deploy`, aplicável antes ou depois de atualizar o código do Servidor sem quebrar rotas
não relacionadas (R12.2): nenhuma rota existente depende das tabelas novas até o deploy do código que as usa
(e, sem `Person.org`, `lib/permissions.ts` mantém a derivação atual).

**Backfill da gerência oficial (preserva as permissões atuais, R12.5).** Idempotente (`ON CONFLICT DO
NOTHING`); cada unidade já tem no máximo um gerente por causa dos índices parciais existentes:

```sql
INSERT INTO "UnitManagerAssignment" ("id", "unitId", "userId", "appointedAt", "updatedAt")
SELECT gen_random_uuid()::text, u."id", usr."id", now(), now()
FROM "User" usr JOIN "Unit" u ON u."id" = usr."departmentId"
WHERE usr."departmentRole" = 'GERENTE'
ON CONFLICT ("unitId") DO NOTHING;

INSERT INTO "UnitManagerAssignment" ("id", "unitId", "userId", "appointedAt", "updatedAt")
SELECT gen_random_uuid()::text, sm."unitId", sm."userId", now(), now()
FROM "SectorMember" sm
WHERE sm."role" = 'GERENTE'
ON CONFLICT ("unitId") DO NOTHING;
```

### Carga inicial da estrutura (D-16), também na migração

O seed do projeto **apaga dados** (`prisma/seed.ts`, protegido por `prisma/seed-guard.ts`) e não roda em
produção, então a estrutura inicial **não** vai para o seed: vai para a migração, como dado idempotente,
resolvendo as unidades por `code` (se uma unidade não existir na cópia da EJ, a linha correspondente é
simplesmente ignorada):

```sql
INSERT INTO "OrgRole" ("id","code","name","globalRole","isProjectAuthority","createdAt","updatedAt") VALUES
  (gen_random_uuid()::text, 'PRESIDENCIA',         'Presidência',          'PRESIDENTE',      false, now(), now()),
  (gen_random_uuid()::text, 'VICE_PRESIDENCIA',    'Vice-Presidência',     'VICE_PRESIDENTE', false, now(), now()),
  (gen_random_uuid()::text, 'DIRETORIA_PROJETOS',  'Diretoria de Projetos', NULL,             true,  now(), now()),
  (gen_random_uuid()::text, 'DIRETORIA_COMERCIAL', 'Diretoria Comercial',  NULL,              false, now(), now())
ON CONFLICT ("code") DO NOTHING;

UPDATE "OrgRole" SET "reportsToId" = (SELECT "id" FROM "OrgRole" WHERE "code" = 'PRESIDENCIA')
WHERE "code" IN ('VICE_PRESIDENCIA','DIRETORIA_PROJETOS','DIRETORIA_COMERCIAL') AND "reportsToId" IS NULL;

UPDATE "Unit" u SET "reportsToRoleId" = r."id"
FROM "OrgRole" r
WHERE u."reportsToRoleId" IS NULL AND r."code" = CASE u."code"
  WHEN 'ADMJURFIN' THEN 'VICE_PRESIDENCIA'  WHEN 'GENTE' THEN 'VICE_PRESIDENCIA'
  WHEN 'NEGOCIOS'  THEN 'DIRETORIA_COMERCIAL' WHEN 'MIDIAS' THEN 'DIRETORIA_COMERCIAL'
  WHEN 'DESIGN_CONCEPCAO' THEN 'DIRETORIA_PROJETOS' WHEN 'TEC_SOFTWARE' THEN 'DIRETORIA_PROJETOS'
  WHEN 'DADOS_INTELIGENCIA' THEN 'DIRETORIA_PROJETOS' WHEN 'CIENCIA_CONSULTORIA' THEN 'DIRETORIA_PROJETOS'
  WHEN 'ENG_INOVACAO' THEN 'DIRETORIA_PROJETOS' END;
```

A unidade `DADOS_INTELIGENCIA` é a "Dados e Inteligência Artificial" de D-16; o nome exibido continua vindo
de `Unit.name`, fora desta Spec. Nenhum titular é atribuído automaticamente: conceder o
`Papel_Diretoria_de_Projetos` a pessoas é ação da Presidência/Vice depois do deploy (R11.4), e as
Diretorias de Projetos e Comercial só ganham as permissões descritas em R11.13.

### DTOs (`lib/execucao/types.ts`)

```ts
export type StatusGeral = 'aguardando_alocacao' | 'em_andamento' | 'atrasado' | 'concluido' | 'cancelado';

/** Resumo_do_Projeto — visível a todo Membro_Ativo (Req. 8.1, 8.2). */
export interface ProjectSummaryDTO {
  id: string;
  name: string;         // título do Card de origem
  shortDescription: string;
  predictedValue: string | null; // Valor_Final_Negociado vigente, formatado (nunca o valor original)
  completedValue: string | null; // valor congelado; exibido no lugar do valor atual quando CONCLUIDO, inclusive zero ("R$ 0,00") (D-33, D-41, R6.10, R8.12)
  proposalPdf: { href: string } | null; // aponta para a versão atual do PDF (Spec do fluxo)
  status: StatusGeral;
}

/** Detalhe_Operacional — só para quem passa no requisito 8.3, inclusive Presidência e Vice em leitura (D-28). */
export interface ProjectDetailDTO extends ProjectSummaryDTO {
  stages: ProjectStageDTO[];
  generalDueDate: { original: string; current: string };
  responsibleRole: { code: string; name: string }; // Papel_Diretoria_de_Projetos (sem pessoa específica, D-4)
  pendencies: ClientPendencyDTO[];
  events: ProjectEventDTO[]; // ordem cronológica (Req. histórico)
}

export interface ProjectStageDTO {
  id: string;
  unit: { code: string; name: string };
  order: number;
  status: 'PENDENTE' | 'LIBERADA' | 'INICIADA' | 'CONCLUIDA';
  plannedSize: number;
  actualSize: number | null;
  dueDate: { original: string; current: string; effective: string; isLate: boolean };
  deliverable: string | null;
  team: { id: string; name: string }[] | null; // null após conclusão/cancelamento (D-8)
  /** Quem responde pelas ações de gerente da unidade desta etapa agora (R4.6-R4.9, P-14). */
  authority: StageAuthorityDTO;
}

/** Quem exerce a gerência da unidade da etapa, com o cargo oficial sempre visível (D-32, R4.20). */
export interface StageAuthorityDTO {
  status: 'MANAGED' | 'COVERED' | 'DELEGATED' | 'UNMANAGED';
  label: string;
  /** Rótulo de exercício da etapa (constantes em lib/org/labels.ts): 'Gerente em exercício por cobertura hierárquica'
   *  (COVERED), 'Gerente em exercício por delegação' (DELEGATED); null em MANAGED/UNMANAGED. */
  actingLabel: string | null;
  /** Cargo oficial e rótulo de exercício em campos distintos (D-44); a interface exibe os dois lado a lado. */
  people: AuthorityPersonDTO[];
}

export interface AuthorityPersonDTO {
  id: string;
  name: string;
  officialTitle: string | null; // cargo oficial (personTitle, sem rótulo); null se desconhecido
  actingLabel: string | null;   // rótulo de exercício da pessoa; null para o gerente oficial
}
```

Nenhum DTO devolve e-mail, `userId` bruto fora de `PersonBrief`-like `{ id, name }`, nem conteúdo de
notas internas para quem só tem o `ProjectSummaryDTO` — mesmo princípio de minimização de
`lib/dashboards/types.ts`.

## Correctness Properties

### Property 1: Idempotência da criação

Chamar `createProjectFromCardPlan` duas vezes para o mesmo `cardId` sem cancelar o primeiro Projeto nunca cria um segundo.

**Validates: Requirements 1.2, 1.3**

### Property 2: Transição de estado é um DAG

A partir de qualquer `ProjectStatus`, a função pura que calcula as transições permitidas nunca devolve um estado já visitado (sem ciclos): `AGUARDANDO_ALOCACAO → EM_ANDAMENTO → CONCLUIDO` e `{AGUARDANDO_ALOCACAO, EM_ANDAMENTO} → CANCELADO` são as únicas arestas.

**Validates: Requirements 1.1, 1.8, 1.9, 6.4, 6.5, 7.1**

### Property 3: No máximo uma etapa disponível por vez

Em qualquer Projeto e depois de qualquer sequência de operações válidas (iniciar, concluir, reabrir), no máximo uma `ProjectStage` tem `status ∈ {LIBERADA, INICIADA}`; a liberação da próxima só ocorre quando a anterior é `CONCLUIDA`.

**Validates: Requirements 2.4, 2.5, 2.12**

### Property 4: Iniciar exige equipe

`startStage` só muda `status` para `INICIADA` se houver Equipe_Ativa confirmada (ao menos um `ProjectStageMember`).

**Validates: Requirements 5.1, 5.2**

### Property 5: Prazo original nunca muda

Para toda `ProjectStage` e para `Project.generalDueDateOriginal`, nenhuma operação de sugestão aprovada, pendência do cliente ou reabertura altera o campo `*Original`; só o `*Current` muda, e só por decisão aprovada.

**Validates: Requirements 3.3, 3.4, 3.5, 3.6**

### Property 6: Prazo efetivo é monotônico e não conta pausas sobrepostas duas vezes

`effectiveDayKey` nunca é anterior ao Prazo_Vigente; crescer a duração de uma pausa (ou abrir uma nova) nunca reduz o resultado; duas pendências com intervalos sobrepostos prorrogam o prazo pela **união** dos dias pausados, e não pela soma.

**Validates: Requirements 3.8, 3.10**

### Property 7: Pendência aberta nunca atrasa o que ela afeta

Se existir uma `ClientPendency` aberta na etapa de ordem `p`, `isLate` devolve `false` para o prazo geral, para o prazo da etapa `p` e para os prazos das etapas futuras de ordem maior ou igual a `p` ainda não concluídas, para qualquer `now`; etapas já concluídas nunca têm o prazo alterado por ela.

**Validates: Requirements 3.9, 3.11**

### Property 8: Equipe some na conclusão e no cancelamento

Depois de `completeProject` ou `cancelProjectExecution`, nenhuma `ProjectStageMember` permanece ligada a uma `ProjectStage` do Projeto, mas `actualSize` de cada etapa continua o mesmo valor gravado antes da remoção.

**Validates: Requirements 4.17, 6.3, 6.4**

### Property 9: Valor concluído soma uma vez

Repetir a chamada de conclusão de um Projeto já `CONCLUIDO` não altera `completedValue` nem soma de novo ao indicador agregado do painel. Concluir sem valor final válido (`^\d+(\.\d{1,2})?$`) é recusado com `FINAL_VALUE_REQUIRED` e não altera o estado.

**Validates: Requirements 6.3, 6.4, 10.3**

### Property 10: A autoridade de uma unidade é única, determinística e sem excesso

Para qualquer `OrgSnapshot` e unidade, `unitAuthority` devolve exatamente um dos três resultados (`MANAGED`, `VACANT` com `responsibleIds` não vazio ou `delegateIds` ativos, ou `UNMANAGED`); e o papel escolhido nunca concede permissão sobre uma unidade diferente da avaliada.

**Validates: Requirements 4.6, 4.8, 4.9, 4.16, 4.18**

### Property 11: Cadeia de cobertura é finita e sem ciclos

Para qualquer grafo (inclusive malformado, com papel que responde a si mesmo direta ou indiretamente), `coverageChain` termina e nunca repete um `roleCode`.

**Validates: Requirements 4.8, 4.18**

### Property 12: Visibilidade é estritamente decrescente

O conjunto de campos que `getProjectDetail` devolve a uma pessoa sem acesso ao Detalhe_Operacional é sempre um subconjunto (na prática, vazio) do que `getProjectSummary` devolve a qualquer Membro_Ativo, e nunca o contrário.

**Validates: Requirements 8.2, 8.3, 8.5, 8.6**

### Property 13: Notificação não derruba a ação

Uma falha simulada do `EmailSender` nunca impede que `recordNotifications` e a transação de negócio terminem com sucesso; o estado do Projeto depois da falha é idêntico ao estado com um `EmailSender` que sempre funciona, exceto pelo `emailStatus`.

**Validates: Requirements 9.5, 9.6**

### Property 14: Alteração de plano respeita o início

`changeFuturePlan` nunca altera `unitId` ou `order`, nem exclui uma `ProjectStage` cujo `status` seja `INICIADA` ou `CONCLUIDA`.

**Validates: Requirements 2.6, 2.7**

### Property 15: Reabertura de etapa mantém uma só etapa disponível e preserva a liberação

`reopenLastCompletedStage` só é aceita quando a etapa é a última `CONCLUIDA` e a seguinte não é `INICIADA`/`CONCLUIDA`. Aplicada com sucesso: a etapa reaberta fica `LIBERADA`; se a seguinte estava `LIBERADA`, volta a `PENDENTE` com `releasedAt` nulo; o evento `STAGE_RELEASED` original permanece intacto no histórico (a preservação é do evento, não da coluna); se ela for liberada de novo, recebe um novo `releasedAt`; um `STAGE_RELEASE_REVERTED` e um `STAGE_REOPENED` com a justificativa são gravados; e restam no máximo uma etapa `LIBERADA`/`INICIADA`.

**Validates: Requirements 2.8, 2.9, 2.12, 2.13**

### Property 16: Gerência oficial única, uma pessoa em várias unidades

Para qualquer sequência de nomeações, cada unidade tem no máximo um `UnitManagerAssignment`; a mesma pessoa pode estar em vários, mas somente nas unidades de que é membro ativo (seu único departamento, pois `User.departmentId` é único, e os setores de que participa; nomear quem não é membro é recusado com `MANAGER_NOT_MEMBER`, D-37, D-39, D-47; gerenciar dois ou mais departamentos não é representável e está fora do escopo, D-48); nomear um novo gerente faz o anterior deixar de ser o gerente oficial daquela unidade e não afeta as demais unidades dele.

**Validates: Requirements 4.1, 4.2, 4.21, 11.7**

### Property 17: A cobertura chega a todas as funções de gerência

Para toda função de gerência de `lib/permissions.ts` (aprovar usuário no departamento, gerir membros do setor, desativar conta do departamento, ver auditoria, escopo de progresso, atribuir leads, excluir solicitações, decidir etapa de projeto) e toda unidade `U` em `coveredUnits ∪ delegatedUnits` de uma pessoa, o resultado para `U` é igual ao do gerente oficial de `U`; e é igual ao de um não gerente para qualquer unidade fora desse conjunto.

**Validates: Requirements 4.6, 4.10, 4.16, 11.10**

### Property 18: A nomeação respeita a hierarquia

`canManageManagers(actor, unit)` é verdadeiro se e somente se o ator é Presidência/Vice ou titular ativo do `Superior_da_Unidade` dessa unidade; titulares de outros papéis e assessores nunca podem nomear.

**Validates: Requirements 11.6**

### Property 19: A delegação só tem efeito durante a vacância e termina na nomeação

Uma `ManagerDelegation` é eficaz se e somente se a unidade está `VACANT`, a delegação não foi revogada e o assessor está ativo; ao nomear gerente oficial uma pessoa que tinha delegação ativa naquela unidade, a delegação é encerrada, a nomeação formal é registrada na auditoria e as permissões do ex-delegado passam a ser as de gerente oficial, sem lacuna nem duplicidade.

**Validates: Requirements 4.10, 4.11, 4.12, 4.13, 4.14**

### Property 20: A delegação acrescenta e a revogação é restrita

Conceder ou revogar uma `ManagerDelegation` nunca altera `coveredUnits` nem `managedUnits` de ninguém: o Responsavel_Imediato mantém as suas permissões e continua podendo agir pela unidade, e o assessor ganha ou perde somente as permissões delegadas. Só quem concedeu a delegação, a Presidência ou a Vice-Presidência podem revogá-la; qualquer outra pessoa, inclusive outro titular do mesmo papel, recebe 403. Uma unidade nunca tem duas delegações ativas: a segunda é recusada com 409 `DELEGATION_ALREADY_ACTIVE`.

**Validates: Requirements 4.10, 4.12, 4.19**

## Error Handling

### Princípios

- Toda recusa de regra de produto responde com mensagem em português e nunca com detalhe técnico (stack,
  SQL, nome de coluna) — mesmo padrão de `lib/api.ts#errorResponse`.
- `UNMANAGED` em `unitAuthority` (vaga, sem titular em toda a cadeia e sem delegação ativa, R4.9) responde **409** com um corpo
  `{ error: 'NO_MANAGER_AVAILABLE', unit: { code, name } }`; a interface mostra "Designe um(a) gerente
  para <Unidade> para continuar" com um atalho para a tela de gerências, se a pessoa tiver permissão de
  designar.
- Regras de sequência violadas (concluir etapa fora de ordem, alterar etapa iniciada, reabrir etapa que
  não é a última) respondem **422** com um código por caso (`STAGE_NOT_ACTIVE`, `STAGE_ALREADY_STARTED`,
  `PLAN_LOCKED`, `NOT_LAST_COMPLETED_STAGE`), no mesmo espírito do `PHASE_GATE_VALIDATION_FAILED` já usado
  pela Spec do fluxo.
- Falha ao ler a hierarquia necessária à ação responde **503** `ORG_UNAVAILABLE` (temporário) para todos, inclusive
  Presidência e Vice; a verificação falha fechada e nunca recorre a permissões antigas (D-38).
- Falta de permissão responde **403** sem revelar se o recurso existe (mesmo princípio de
  `lib/api-error.ts#forbidden`); recurso inexistente responde **404**.
- Justificativas e notas vazias ou só com espaços respondem **400** antes de qualquer leitura adicional
  do banco.

### Tabela de falhas

| Situação | Resposta | Origem |
|---|---|---|
| Unidade da etapa sem gerente, sem titular na cadeia e sem delegação ativa | 409 `NO_MANAGER_AVAILABLE` | R4.9 |
| Iniciar etapa sem equipe confirmada | 422 `STAGE_NEEDS_TEAM` | R5.2 |
| Concluir etapa que não é a ativa/iniciada | 422 `STAGE_NOT_ACTIVE` | R5.10 |
| Alterar/remover/reordenar etapa iniciada ou concluída | 422 `PLAN_LOCKED` | R2.7 |
| Reabrir etapa que não é a última concluída, ou cuja seguinte já iniciou | 422 `NOT_LAST_COMPLETED_STAGE` | R2.8, R2.13 |
| Concluir Projeto com etapa pendente | 422 `STAGES_PENDING` | R6.2 |
| Cancelar Projeto já `CONCLUIDO` | 422 `PROJECT_ALREADY_COMPLETED` | R6.7 |
| Justificativa/nota/motivo vazio | 400 `BLANK_REQUIRED_TEXT` | R2.9, R3.7, R3.11, R5.4, R6.3, R6.6 |
| Pessoa sem permissão de ação | 403 (sem detalhe do Projeto) | R8.5, R11 |
| Pessoa sem Detalhe_Operacional pedindo detalhe | 403 (resposta igual à de "sem permissão") | R8.5 |
| Conceder ou revogar papel por quem não é Presidência/Vice | 403 | R11.4 |
| Delegação em unidade que não está em vacância | 409 `UNIT_NOT_VACANT` | R4.11 |
| Delegação a pessoa que não é assessor ativo da própria unidade | 422 `DELEGATE_NOT_ELIGIBLE` | R4.10, R4.11 |
| Nomear gerente sem estar na hierarquia da unidade | 403 | R11.6 |
| Substituir gerente oficial sem confirmação | 409 `CONFIRM_REPLACE` (comportamento atual) | R11.7 |
| Nova delegação com outra já ativa na unidade | 409 `DELEGATION_ALREADY_ACTIVE` | R4.19, D-31 |
| Nomear gerente quem não é membro ativo da unidade | 422 `MANAGER_NOT_MEMBER` | R4.21, D-37 |
| Concluir Projeto sem valor final válido | 422 `FINAL_VALUE_REQUIRED` | R6.11, D-34 |
| Confirmar equipe/alterar etapa com mudança concorrente | 409 `CONCURRENT_MODIFICATION` | R5, repositório |
| Troca de unidades entre etapas sem unidade livre | 422 `PLAN_UNIT_SWAP_UNSUPPORTED` | R2.6 |
| Ação de projeto/organização, ou leitura do detalhe, com a hierarquia indisponível (falha de leitura), inclusive Presidência/Vice | 503 `ORG_UNAVAILABLE` (`OrgUnavailableError`, erro temporário, corpo só `{ error }`), sem recorrer às permissões antigas | R8.13, R11.14, D-36, D-38, D-40 |
| Remover etapa futura com histórico ligado | 409 `STAGE_HAS_HISTORY` (`ExecucaoError`), nada é apagado | R2.14, D-45, D-49 |

## Revisão pós-Bloco 2: repositório e riscos

Decisões D-28 a D-50 (ver `requirements.md`) refletidas acima. Correções técnicas registradas para a implementação:

- **Criação concorrente de Projeto.** Duas requisições de Fechamento para o mesmo Card podem violar o índice `Project_one_open_per_card` (P2002). `createProjectFromCardPlan` trata o erro sob SAVEPOINT, para não abortar a transação do Fechamento, e devolve o Projeto vencedor (R1.2, R1.3).
- **`confirmStageTeam` com guarda otimista.** `updateMany` condicionado ao `status` da etapa e ao `actualSize` lido; `count !== 1` resulta em `CONCURRENT_MODIFICATION`, no mesmo padrão de `startStage`.
- **`changeFuturePlan` e `@@unique([projectId, unitId])`.** A gravação segue a ordem: remoções, mantidas, trocas em ordem topológica, novas. Ciclos de troca usam uma unidade livre temporária; sem unidade livre, erro `PLAN_UNIT_SWAP_UNSUPPORTED`.
- **Hierarquia indisponível (D-36, D-38, D-40).** `lib/org/load.ts` lança `OrgUnavailableError` (503 `ORG_UNAVAILABLE`) quando a leitura necessária à ação falha, para todos, inclusive Presidência e Vice, e também na leitura do detalhe (que monta a autoridade por etapa). `Person.orgUnavailable` existe só como sinal de `/api/me` para a interface; `lib/permissions.ts` nega as funções que dependem do grafo (inclusive para Presidência/Vice) e não recorre às permissões antigas nelas. O texto antigo que mantinha a leitura por Presidente/Vice com a hierarquia indisponível foi removido.
- **Rótulos de exercício (D-32, D-44).** Constantes em `lib/org/labels.ts`; `personTitle` traz só o cargo oficial, `personActingLabels` traz os rótulos, e `StageAuthorityDTO` traz `actingLabel` e, em cada pessoa, `officialTitle` e `actingLabel` separados. A interface (Bloco 4) exibe os dois lado a lado; os DTOs de membros e de painéis precisarão de um campo `actingLabels` quando a interface exigir.
- **Valor final zero (D-41).** `0.00` é aceito na conclusão e exibido como "R$ 0,00" no projeto concluído. Substitui a antiga observação aberta sobre esse valor.
- **Notificações (D-42, D-46).** `FUTURE_STAGES_CHANGED` avisa a Diretoria de Projetos e os gerentes das unidades afetadas, exceto o autor (`recipients.ts` remove o autor em todo evento). E-mail: `EMAIL_MAX_ATTEMPTS = 5` (a primeira conta) e `EMAIL_SEND_TIMEOUT_MS = 10000` por tentativa; nenhuma mensagem adicional depois de envio bem-sucedido (D-35).
- **Delegação (D-43).** `grantDelegation` recusa nova delegação com outra ativa (409 `DELEGATION_ALREADY_ACTIVE`), além do índice `ManagerDelegation_one_active_per_unit`.

## Conflitos e pontos abertos

Itens em que o código atual não cumpre por inteiro o texto desta Spec, ou em que há decisão pendente do dono. Nenhum
deles foi corrigido nesta rodada de documentação.

1. **R4.6 em áreas existentes (D-50): em implementação: rotas de cards/pipes/fields, tasks/requests/leads,
   audit/users/dashboards.** D-50 decidiu que cobertura e delegação concedem as permissões de gerente também fora dos
   projetos, por verificações escopadas por ação (`loadActorOrgForUnits`/`loadUnitAuthorities` via helper
   `withUnitOrg`), fail-closed com 503 `ORG_UNAVAILABLE`, sem cache e sem carregar a hierarquia inteira em toda
   requisição. Isso fecha o conflito R4.6/D-18; a descrição abaixo é o estado anterior, que vale até a conclusão da
   implementação. A requisição normal (`getActor`/`withAuth`) não traz mais `org` (D-38). Por isso as
   rotas e páginas de funil (`/api/pipes`, `/api/fields`, `pipes/[id]/default-fields`), card (`/api/cards`,
   `cards/[id]`, `move`, `attachment`, `attachment/extract`), tarefa (`/api/tasks`), solicitação (`/api/requests`),
   lead (`/api/tools/leads/[id]/convert`, `lead-miner/assignees`, `lead-miner/companies/assign`), auditoria
   (`/api/audit`), usuários (`/api/users`, `/api/users/[id]`) e painéis (`/paineis/unidades/[code]`) não aplicam
   cobertura nem delegação; valem apenas o gerente oficial pelas colunas legadas espelhadas (`departmentRole`,
   `SectorMember.role`) e a Presidência/Vice. O risco é acesso a **menos**, nunca a mais. O custo aceito (D-50) é
   uma leitura escopada extra por ação e 503 `ORG_UNAVAILABLE` nessas áreas quando a hierarquia falhar.
2. **Gerência de vários departamentos (D-39, D-48, C-12): fechada.** `User.departmentId` é único e `SectorMember`
   permite vários setores; "várias unidades" é o próprio departamento mais os setores de que a pessoa é membro ativo,
   com um único gerente oficial por unidade. Gerenciar dois ou mais departamentos fica fora do escopo (D-48); o
   modelo não foi alterado.
3. **`manager-service.grantDelegation` usa o snapshot inteiro.** Ao avaliar a vacância ele chama `loadOrgSnapshot`
   (carga ampla) em vez da carga escopada à unidade. É correto, mas foge da regra de D-38; migrar para
   `loadUnitAuthorities` é pendência de refinamento.
4. **Leitura de hierarquia fora de transação em `members` POST/DELETE.** As rotas `/api/units/[code]/members` (POST) e
   `/members/[userId]` (DELETE) chamam `loadActorOrgForUnits(prisma, ...)` antes de abrir `prisma.$transaction`; a
   decisão de permissão pode, em tese, ficar defasada em relação à gravação (janela curta). Mover a leitura para dentro
   da transação é pendência.
5. **Integração 3.4 e 6.5 não executadas.** Os testes de integração `tests/execucao/integration/migration.int.test.ts`
   (3.4) e `repository.int.test.ts` (6.5; a tarefa cita o nome `project-lifecycle.int.test.ts`, mas o arquivo escrito
   se chama `repository.int.test.ts`) foram escritos e compilados, mas nunca executados, porque não há
   banco `*_test` disponível (regra de `AGENTS.md`: `npm run test:int` só em banco terminado em `_test`). Os de 4.10 e
   10.2 ainda não foram escritos.
6. **D-45 / D-49, eventos de liberação (decidido).** Qualquer evento ligado à etapa, inclusive `STAGE_RELEASED` e
   `STAGE_RELEASE_REVERTED`, impede a remoção da etapa futura (409 `STAGE_HAS_HISTORY`). D-49 substitui a exceção de
   D-45. Pendência de código: `stagesHaveHistory` ainda ignora os eventos de liberação e deve ser alinhado.

7. **`capacity` do `EngineActor` para o Fechamento e a Reversão comerciais (D-51; contrato implementado, teste pendente).**
   Estado atual do contrato: `EngineCapacity = 'OFFICIAL' | 'COVERAGE' | 'DELEGATION' | 'COMMERCIAL_EDITOR'` e
   `EngineActor.capacity` é obrigatório (`lib/execucao/project-engine.ts`). `createProjectFromCardPlan(tx, { plans },
   cardId, closedBy, now?)` entrega `closedBy` a `decideProjectCreation`, que o usa nos eventos `PROJECT_CREATED` e
   `STAGE_RELEASED`; `cancelProjectByCommercialReversal(tx, projectId, actor, now?)` entrega `actor` a `cancelProject`
   (origem `COMMERCIAL_REVERSAL`). Em ambos, `makeEvent` grava `metadata.capacity = actor.capacity` em
   `ProjectEvent.metadata`; nenhuma decisão de permissão usa esse valor. Quem fecha ou reverte pela Spec comercial tem
   `canEditUnit` e não é necessariamente gerente; os três valores existentes seriam falsos para essa pessoa, e o tipo
   impede um quarto valor. A tarefa 12.1 ampliou o tipo, o DTO, o reconhecimento em `views.ts` e o rótulo em
   `app/projetos/[id]/page.tsx`.
   **Alinhamento decidido (D-51):** acrescentar `COMMERCIAL_EDITOR` a `EngineCapacity`, ao `ProjectEventDTO.capacity`
   (`lib/execucao/types.ts`), à lista de `views.ts` e ao rótulo "Edição comercial do Card" no histórico, nas tarefas
   12.1; os testes correspondentes permanecem na tarefa 12.2. A capacidade sempre descreve a autorização usada no evento comercial, mesmo se o autor também for
   gerente. Não altera permissões, `actingCapacity` ou indicadores; nenhum relatório agrupa por `capacity`. Até as
   tarefa 12.1 terminou; a tarefa 6.13 da Spec comercial pode prosseguir. A verificação automatizada do novo valor
   permanece pendente na tarefa 12.2.

### Verificação das tarefas de integração

| Tarefa | Estado | Observação |
|---|---|---|
| 3.4 Testes de integração da migração | **NÃO VERIFICADA até rodar com `npm run test:int` em banco terminado em `_test`** | Escrita e compilada (`tsc`), nunca executada. |
| 6.5 Testes de integração do repositório | **NÃO VERIFICADA até rodar com `npm run test:int` em banco terminado em `_test`** | Escrita e compilada (`tsc`), nunca executada. |

## Testing Strategy

### Ferramentas

Vitest 2.1.8 + `fast-check` 3.23.2 (já instalados); `tests/setup/no-network.ts` bloqueia rede em
`npm test`; integração só com `RUN_DB_TESTS=1`/`npm run test:int` e `TEST_DATABASE_URL` terminada em
`_test`, chamando `assertTestDatabase` — mesmo padrão de todo o repositório.

### Organização

```
tests/execucao/
  unit/
    org-graph.test.ts         # lib/org: coverageChain, unitAuthority, derivePersonOrg
    deadlines.test.ts         # effectiveDueDate, isLate
    status.test.ts            # computeStatusGeral
    permissions-coverage.test.ts # isUnitManager e TODAS as funções de gerência de lib/permissions.ts com cobertura/delegação
  integration/                # RUN_DB_TESTS=1 apenas
    project-lifecycle.int.test.ts
    stage-sequence.int.test.ts
    org-roles.int.test.ts
tests/access/
  matrix.test.ts               # acrescenta as novas rotas às personas × rotas existentes
```

### Testes de propriedade (fast-check)

Cobrem as Properties 2, 3, 5, 6, 7, 10, 11 e 14 acima, gerando grafos organizacionais aleatórios sem
ciclos, sequências de pausas com datas aleatórias e sequências de operações válidas/inválidas sobre
etapas.

### Testes unitários (exemplos e bordas)

- `unitAuthority` com: gerente oficial ativo; gerente oficial inativo (vacância); vacância coberta no 1º
  nível; vacância coberta só no 2º nível (ex.: setor sem gerente e Diretoria de Projetos também sem titular
  ativo, sobe até a Presidência pela cadeia); vacância sem nenhum titular em toda a cadeia e sem delegação
  (`UNMANAGED`); delegação ativa mantém a unidade operável mesmo sem titular na cadeia; delegação deixa de
  ser eficaz quando entra gerente ativo.
- Uma matriz de `lib/permissions.ts` com `org` presente e ausente: para cada função de gerência, resultado
  igual ao do gerente oficial dentro de `coveredUnits`/`delegatedUnits` e igual ao de quem não é gerente
  fora deles (Property 17); e `canManageManagers` só para Presidência/Vice e titular do Superior_da_Unidade
  (Property 18).
- `reopenLastCompletedStage`: seguinte `LIBERADA` volta a `PENDENTE` (com `STAGE_RELEASED` preservado e
  `STAGE_RELEASE_REVERTED` gravado, `releasedAt` nulo e novo `releasedAt` na nova liberação); seguinte `INICIADA` recusa (Property 15).
- `pausedDays` com pendências sobrepostas e com pendência em etapa futura e em etapa concluída.
- `effectiveDueDate` com pausa em aberto (`endedAt: null`) usando `now` como fim provisório; várias
  pausas não sobrepostas; pausa de duração zero.
- `completeStage`/`startStage` fora de ordem (erro esperado) e no fluxo correto.

### Testes de integração (Postgres, `RUN_DB_TESTS=1`)

- Ciclo completo: Fechamento (simulado) → `createProjectFromCardPlan` → confirmar equipe → iniciar →
  concluir todas as etapas → concluir o Projeto → verificar `completedValue` e remoção da equipe.
- Reversão comercial com Projeto `AGUARDANDO_ALOCACAO` cancela o Projeto na mesma transação; com
  `EM_ANDAMENTO` é recusada.
- Unicidade de Projeto não cancelado por Card (viola o índice parcial ao tentar criar um segundo).
- Concessão e revogação de `OrgRoleHolder`; nomeação de gerente oficial (substitui o anterior, uma pessoa em duas unidades, índice único por unidade); delegação (um único índice ativo por unidade, encerrada na nomeação do delegado, `fromDelegation` na auditoria); backfill de `UnitManagerAssignment` a partir de `User.departmentRole`/`SectorMember.role` num banco com dados anteriores, sem alterar nenhuma permissão existente.

### Testes de componentes (jsdom) e acessibilidade

- `ProjectSummaryCard`, `ProjectDetailPanel`, `StageTimeline`, `NotificationsDrawer`: foco visível, Esc
  fecha o Drawer, `role="status"`/`role="alert"` nos estados de carregamento e erro, sem `<input>` cru
  fora de `components/ui` (guarda de `tests/ui/design-guard.test.ts`).

### Critério de entrega

`npm run build` e `npm test` passando; `npm run test:int` passando num banco `*_test` antes de abrir o
PR; nenhuma migração aplicada a banco de desenvolvimento ou produção nesta etapa de design.
