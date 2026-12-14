# Design Document — Fluxo comercial do funil de vendas e indicadores de vendas

## Overview

Esta etapa reescreve a movimentação de cards do funil de vendas em torno de um **Tipo_de_Etapa explícito
e persistido**, em vez da dedução por nome em português hoje feita por `phaseKind()`
(`lib/funnel-gate.ts`). A partir desse tipo, o Servidor passa a exigir, na ordem RD → RP → Fechamento, o
diagnóstico, o PDF da proposta, o Plano_do_Projeto confirmado e os valores comerciais — e a gravar cada
marco como um `CommercialEvent` imutável. O painel de Negócios ganha indicadores de ganhos, revertidos,
perdidos e propostas calculados por agregação no banco.

Três decisões centrais moldam a arquitetura:

| Tema | Decisão | Motivo |
|---|---|---|
| Compatibilidade do anexo | A tabela `CardAttachment` existente (um PDF por card) **não é alterada nem perde linhas**. O PDF já gravado é dado de teste (D-59): permanece intocado no banco, mas fica fora da leitura, exibição e validação do fluxo comercial novo; não é migrado, numerado nem contado no limite de 20. Toda escrita nova (versões do PDF da proposta e documentos do diagnóstico das reuniões RD) vai para uma tabela nova, `CardDocumentAttachment`, com `purpose` e `version`. | R16.1 proíbe remover ou alterar colunas/tabelas existentes; `cardId @unique` em `CardAttachment` é incompatível com "vários anexos por finalidade" (R6.1), então a única forma aditiva é uma tabela paralela. A limpeza dos anexos de teste fica fora desta Spec. |
| Fronteira com a execução | O Plano_do_Projeto (unidades, sequência, prazos) é modelado **aqui** (`CardProjectPlan`/`CardProjectPlanUnit`), porque é confirmado **antes** do Fechamento, no Card. No Fechamento, esta Spec chama `lib/execucao/repository.ts#createProjectFromCardPlan(tx, { plans }, cardId, closedBy, now?)` **dentro da mesma transação**; a partir daí, o Projeto e tudo o que acontece com ele pertencem só à Spec de execução. | `.kiro/specs/execucao-projetos/requirements.md` R1, R2; D-27. |
| Tipo de etapa como dado, com compatibilidade retroativa | `Phase.stageType` é uma coluna nova, `NAO_CLASSIFICADA` por padrão; enquanto for esse valor, **todo** o comportamento atual (`phaseKind` por nome) continua valendo tal como está. Só uma Etapa explicitamente classificada usa as regras novas desta Spec. | R1.3, R1.4; R16.2, R16.7 — zero mudança de comportamento para funis não classificados. |

### Decisões confirmadas incorporadas a este design

Os IDs são os de `requirements.md` (D-41 a D-76). D-41 a D-54 resolvem PT-1, PT-4, PT-5, PT-6, PT-8, PT-10, PT-12 e PT-13 e os bloqueios B-1 a B-8 do `tasks.md`; D-55 a D-61 resolvem L-1 a L-4; D-62 a D-64 definem a criação direta de Card; D-65 e D-66 definem o destino sem classificação; D-67 define o conflito entre o valor digitado e o sugerido pelo PDF; D-68 mantém os nomes de código dos erros (`PROJECT_ALREADY_COMPLETED`, `CONCURRENT_MODIFICATION`); D-69 a D-72 (lote 2 da Etapa 10) definem o diagnóstico por documento, a extração por IA só em RP classificada, as reuniões depois da Reabertura e a prova das sugestões de plano; D-73 a D-76 (lote 3 da Etapa 10) definem os documentos de diagnóstico por rodada, `PERDIDO` para `GANHO` direto, o funil comercial misto e a reunião de rodada anterior como evidência.

| Decisão | Efeito no design |
|---|---|
| D-41 Reuniões individuais | Tabela `CardMeeting` (tipo RD/RP, marcada, realizada, anotações); o gate lê `meetings` em `CardGateFacts`; rotas `meetings`; Card criado direto na RP registra a reunião RD e o diagnóstico na tela da RP, sem mudar de Etapa. |
| D-42 Formatos do diagnóstico | PDF, JPG/JPEG, PNG e WebP por assinatura do conteúdo (seção "Assinaturas aceitas"). O documento é de uma reunião RD (D-57). |
| D-43 IA sugere plano | Rota de extração devolve `planSuggestions` transitório com evidência; sem prazo e sem tamanho de equipe; só o Plano_Rascunho salvo por uma pessoa persiste. |
| D-44 Plano após Reversão | `reopenCard` e `cancelCard` devolvem o plano a rascunho (`confirmed = false`), sem apagar linhas. |
| D-45 Ganho legado | `moveCard`, `adjustValue`, `reopenCard` e `cancelCard` recusam Card em GANHO sem `CLOSED_WON` (`LEGACY_WON_CARD`). |
| D-46 Leitura de valores | `GET /api/cards/[id]/commercial` devolve `CardCommercialDTO` (inclui `ValueHistoryDTO`). |
| D-47 Versões do PDF | No máximo 20 versões novas por Card (`CardDocumentAttachment`, `purpose = PROPOSTA`); a 21ª é recusada. O anexo legado não conta (D-59). |
| D-48 Reabrir cancelado | `reopenCard` limpa `Card.cancelledAt` e preserva o evento `CANCELLED`. |
| D-49 Valor original | Enviado na Movimentação da primeira conclusão da RP (`originalProposalValue`), confirmado por uma pessoa. |
| D-50 Valores textuais | Nenhuma conversão de `CardFieldValue`; colunas numéricas novas começam nulas. |
| D-51 Implantação | Migração aditiva antes do código; ver "Ordem de implantação". |
| D-52 Contratos de execução | Assinaturas reais, ver "Contrato com `lib/execucao`". |
| D-53 Ordem da migração | Carimbo real posterior a `20261205160857_execucao_projetos`. |
| D-54 Permissões | Só em `lib/permissions.ts`. |
| D-55 Reunião marcada = 1ª reunião RD | A saída de `REUNIAO_MARCADA` exige uma `CardMeeting` `type = RD` com `scheduledAt`; o horário realizado entra na mesma reunião (`heldAt`); nenhum Card novo. `CardMeeting.scheduledAt` é a fonte de verdade; evitar pedir a mesma informação duas vezes nos campos legados `meeting_date`/`meeting_time` (L-6). |
| D-56 Reunião futura sem avançar | `meetingWindow` (puro, `meetings.ts`) aceita agendar (`heldAt` vazio) com o Card em Etapa aberta anterior ou igual à do tipo; `heldAt` só na Etapa do tipo. Registrar nunca muda `Card.phaseId`. |
| D-57 Documento por reunião RD | `CardDocumentAttachment.meetingId` (único, nulo para a proposta) liga no máximo um documento a cada `CardMeeting` RD; 10 MB; PDF, JPG/JPEG, PNG, WebP por assinatura; sem limite de quantidade além de um por reunião. |
| D-58 Ocultar reunião após o Fechamento | `CardMeeting.hiddenAt/hiddenById/hiddenByName/hiddenReason` + `CommercialEvent` `MEETING_HIDDEN`; o registro e o documento permanecem; reuniões ocultas saem das listas e do gate. Antes do fechamento, a exclusão física continua. |
| D-59 Anexo legado é dado de teste | Permanece intocado no banco, mas o fluxo novo ignora e não exibe; sem migração, numeração ou contagem no limite de 20. A limpeza geral de dados de teste fica fora desta Spec. |
| D-60 Reversão devolve o plano a rascunho | Já em `reopenCard` e `cancelCard` (D-44); confirmado para as duas ações. |
| D-61 Autoria real | `buildCommercialEngineActor` (`lib/commercial/engine-actor.ts`) monta o `EngineActor` com `capacity = 'COMMERCIAL_EDITOR'`; depende da tarefa 12.1 da Spec de execução (D-51 dela). |
| D-62 Precificação em funil classificado | Funil classificado com Etapa `RP`: cria o Card na RP com `createdDirectlyInRp = true`. Funil classificado (ou misto, D-64) sem `RP`: 422 `NO_RP_STAGE` antes de qualquer gravação, orientando configurar a RP; o fallback "primeira Etapa" não vale mais para funis classificados. A interface preserva "salvar só a precificação". |
| D-64 Funil misto (resolve L-7) | Funil misto sem Etapa `RP` oficial: 422 `NO_RP_STAGE` antes de qualquer gravação, mesmo com coluna legada "Proposta"; busca por nome só em funil 100% legado; misto com `RP` cria na RP (`createdDirectlyInRp = true`). |
| D-65 Reabertura e destino sem classificação | `reverseCommercialCard` chama `isUnclassifiedTargetBlocked` logo após validar a Etapa de destino e antes de qualquer gravação; 422 `UNCLASSIFIED_TARGET_STAGE` com `canClassify`. `CommercialActions` desabilita essas Etapas (usa `unitCode` do `GET /commercial`) e mostra a mensagem do servidor com link para `/pipe`. |
| D-66 Bloqueio só no fluxo comercial | `isUnclassifiedTargetBlocked(source, target, unitCode)` em `lib/stage-type.ts` é o ponto único; "comercial" = `isCommercialFlowUnit(unitCode)` (`COMMERCIAL_CONFIG.salesUnitCode`). Vale em `move` (simulação e real), `moveCommercialCard` e Reabertura. Funil operacional segue as regras normais; OUTRA em funil comercial é classificada e continua bloqueada. |
| D-67 Conflito de valor do PDF | `applyProposalSuggestions` chama `detectSuggestionConflict` (`lib/commercial/value-divergence.ts`) só para o campo de valor: se difere do digitado (ou há formato ambíguo/inválido), preserva o digitado e devolve `valueConflict`; `ProposalValueChoice` pede "Manter o valor digitado" ou "Usar o valor sugerido". Nada grava; vazio, igual ou sem sugestão não avisa; o aviso do `finalPrice` segue independente. Req. 8.18. |
| D-68 Nomes de código de erro | Mantidos os nomes do código: `PROJECT_ALREADY_COMPLETED` (422) e `CONCURRENT_MODIFICATION` (409), em vez de `PROJECT_COMPLETED` e `CARD_PHASE_CONFLICT`. Sem mudança de comportamento. |
| D-63 Funis legados | Etapa `NAO_CLASSIFICADA` aceita criação direta (mesmo chamada "Ganho" ou final); só `stageType === 'GANHO'` bloqueia; `PERDIDO` não é bloqueado; legado migra classificando, sem heurística de nome. |
| D-69 Diagnóstico por documento | Sem o campo `diagnostic_conclusions` na RD, o modal orienta anexar o documento à reunião RD (não cria o campo, não guarda texto fora de `CardFieldValue`); com o campo, mantém o texto e aceita também o documento. Em Etapa classificada, o campo configurado do diagnóstico não conta como obrigatório pendente se há documento de reunião RD não oculta (`lib/funnel-gate.ts` e modal); só `diagnostic_conclusions` vale como registro. `NAO_CLASSIFICADA` segue o legado. Ajusta o Req. 5.8. |
| D-70 Extração por IA só em RP classificada | A rota `extract` exige `stageType === 'RP'`; Etapa `NAO_CLASSIFICADA` (mesmo chamada "Proposta") recebe 422 `STAGE_NOT_CLASSIFIED_RP` com `canClassify`, antes de reservar cota e de gravar `CardActivity`; classificada que não é RP segue 400. Interface sem botão de IA nem leitura automática, com orientação e link para `/pipe` se `canClassify`. Exceção explícita ao Req. 1.3 e 7.8, só para a extração; o `dryRun` de `move` devolve `canClassify`. |
| D-71 Reuniões depois de Reabrir | Regra pura em `meetings.ts` (`meetingRound`, `isCardClosedForMeetings`, `meetingCardLock`, `canEditMeeting`): fronteira de rodada = evento mais recente entre `CLOSED_WON`, `CANCELLED` e `REOPENED`; reunião de rodada encerrada se `createdAt <= fronteira` (empate = encerrada). Card aberto depois de Reabrir aceita criar e editar reuniões novas; as da rodada encerrada dão 409 `MEETING_CLOSED_ROUND` (PATCH) e 409 `MEETING_USE_HIDE` (DELETE). Card fechado: PATCH 409 sem `code`, POST 422 `MEETING_OUT_OF_WINDOW` ou 409 `MEETING_CARD_CLOSED`. Sem coluna de rodada e sem migração; lacunas e proposta aditiva (`CardMeeting.closingEventId`) em "Reuniões depois da Reabertura". |
| D-72 Origem verificada de `IA_SUGERIDO` | A rota `extract` grava um `CardActivity` (`COMMENT`, `metadata.action = 'PROPOSAL_EXTRACTION_REQUESTED'`) com `planSuggestions` `[{ unitCode, order }]` e devolve `suggestionRef`; o `PATCH project-plan` verifica cada item `IA_SUGERIDO` na transação (`lib/commercial/plan-suggestion-proof.ts`) e rebaixa para `MANUAL` o que não tem prova (`downgraded`), sem falhar a gravação. Sem migração; lacuna e proposta aditiva (`CardPlanSuggestion`) em "`project-plan`". |
| D-73 Documento de diagnóstico por rodada | `meetingDocumentCardLock` e `canChangeMeetingDocument` (`lib/commercial/meetings.ts`, reutilizam `meetingRound` e `isCardClosedForMeetings`): depois de Reabrir, anexar, substituir e remover só valem para reunião RD válida da rodada atual com o Card aberto; reunião de rodada encerrada, oculta ou Card fechado (ganho vigente, cancelado, legado em `GANHO`): `POST` (substituir) e `DELETE` respondem 409 `MEETING_DOCUMENT_LOCKED`, sem alterar o documento nem gravar `CardActivity`. `GET` segue por `canViewUnit`. Na dúvida, bloqueia (relógio atrasado, reunião criada no instante da reabertura, reunião gravada durante o fechamento, legado sem `CLOSED_WON`, data inválida). A janela de Etapa continua só no servidor. |
| D-74 `PERDIDO` para `GANHO` | Entrada em `GANHO` classificado vindo de `PERDIDO` é Fechamento: valida tudo antes de escrever (PDF atual, Plano_Confirmado, valor final > 0, valor original congelado ou informado, justificativa se divergem, campos da Etapa `GANHO`); sem reunião, diagnóstico nem bloqueio de pular RD/RP. Falhou: o Card fica em `PERDIDO`, sem gravação parcial. Eventos: só `CLOSED_WON` (Primeiro_Fechamento preservado) e Projeto; nunca `LOST` nem `REOPENED`. Origem `NAO_CLASSIFICADA`: legado. Property 6 inclui este ponto de congelamento. |
| D-75 Funil comercial misto | `computeTransition` aceita `unitCode` opcional; origem `NAO_CLASSIFICADA` avança, mas não pula RD/RP oficiais (`skipped-RD`/`skipped-RP`, "O Card precisa passar pela etapa RD/RP"); `createdDirectlyInRp` isenta só a RD; funil operacional e destino `NAO_CLASSIFICADA` inalterados. Origem `NAO_CLASSIFICADA` direto para `GANHO` classificado em funil misto é bloqueada se pular RD/RP oficiais (decisão do dono confirmada); sem pulo, é Fechamento via `moveCommercialCard`; o PDF só vale por versão atual em `CardDocumentAttachment(purpose = 'PROPOSTA')` (D-59), nunca pelo anexo legado. |
| D-76 Reunião de rodada anterior como evidência | O gate não filtra por rodada: `hasHeldMeeting` (`meetings.ts`), `moveCommercialCard` (`!hiddenAt`) e `move/route.ts` (`hiddenAt: null`); a reunião realizada antes da reabertura cumpre a exigência se não oculta e com tipo e `heldAt` corretos; os anexos dela continuam não alteráveis (D-73). Prova: `tests/commercial/meeting-previous-round-evidence.test.ts`. |

### Referências de pesquisa

Não houve necessidade de pesquisa externa: as decisões de produto já estavam fechadas no
`requirements.md`; os padrões técnicos (funções puras + rota fina, migração aditiva com SQL bruto para
regras não representáveis em `schema.prisma`, DTO sem dado sensível) já existem no código
(`lib/funnel-gate.ts`, `lib/dashboards/`, a migração inicial do projeto).

## Architecture

```mermaid
flowchart TB
  subgraph UI["Interface"]
    PTM["PhaseTransitionModal<br/>(dryRun → pendências)"]
    PLAN["ProjectPlanEditor<br/>(RP, Papel_Diretoria_de_Projetos)"]
    ATT["CardAttachmentSection<br/>(2 blocos: diagnóstico / proposta)"]
  end

  subgraph API["app/api/cards/[id]/**"]
    MOVE["PATCH .../move"]
    ATTR[".../attachment/[purpose] (PROPOSTA)"]
    EXTR[".../attachment/extract"]
    PLANR[".../project-plan"]
    VALUE[".../value-adjustment"]
    REV[".../reopen · .../cancel"]
    MEET[".../meetings (+ hide, document)"]
    READ[".../commercial (GET)"]
  end

  subgraph Pure["Módulos puros"]
    GATE["funnel-gate.ts<br/>computeTransition (reescrito p/ Tipo_de_Etapa)"]
    STAGETYPE["stage-type.ts<br/>novo"]
  end

  subgraph Repo["lib/commercial/repository.ts (Prisma)"]
    TX["Movimentacao em $transaction:<br/>valores + fase + CardActivity + CommercialEvent (+ Projeto)"]
  end

  subgraph Exec["Spec de execução"]
    CREATE["createProjectFromCardPlan(tx, { plans }, cardId, closedBy)"]
  end

  PTM -->|dryRun| MOVE
  PLAN --> PLANR
  ATT --> ATTR
  ATT --> EXTR
  PTM --> MEET
  PTM --> READ
  MOVE --> GATE
  MOVE --> TX
  TX -->|Fechamento válido| CREATE
  VALUE --> TX
  REV --> TX
  GATE --> STAGETYPE
```

### Linha do tempo de um Card até o Fechamento

```mermaid
sequenceDiagram
  participant U as Interface
  participant M as PATCH .../move
  participant G as funnel-gate.ts
  participant D as banco (transação)

  U->>M: mover p/ RP, dryRun=true
  M->>G: computeTransition(RD→RP)
  G-->>M: requer Registro_do_Diagnostico OU Documento_do_Diagnostico
  M-->>U: 200 dryRun (pendências)
  U->>M: mover p/ RP, dryRun=false (com o diagnóstico e a reunião RD realizada registrados)
  M->>D: upsert valores + Phase + CardActivity + CommercialEvent(RP_CONCLUDED, 1ª vez→congela Valor_Original_da_Proposta informado pela pessoa)
  D-->>U: 200 Card atualizado
  U->>M: anexar PDF (purpose=PROPOSTA)
  U->>M: confirmar Plano_do_Projeto (Papel_Diretoria_de_Projetos)
  U->>M: mover p/ GANHO, dryRun=true
  M->>G: computeTransition(RP→GANHO)
  G-->>M: requer PDF + Plano_Confirmado + Valor_Final_Negociado
  U->>M: mover p/ GANHO, dryRun=false
  M->>D: (mesma transação) fase + CommercialEvent(CLOSED_WON) + createProjectFromCardPlan
  D-->>U: 200 Card em GANHO + Project criado
```

## Components and Interfaces

### Estrutura de arquivos

```
lib/
  funnel-gate.ts          # reescrito: computeTransition por Tipo_de_Etapa, com fallback NAO_CLASSIFICADA
  stage-type.ts           # novo, puro: StageType, migração de nome→sugestão, validação de unicidade/isFinal
  card-attachment.ts      # ganha funções por `purpose` (mantém as atuais para compatibilidade de import)
  commercial/
    types.ts              # DTOs (CommercialEventDTO, ProjectPlanDTO, ValueHistoryDTO)
    repository.ts          # import 'server-only'; toda escrita de Movimentacao/valor/plano/reversão
    # As rotas autenticadas orquestram permissões e repository.ts; não há service.ts separado.
    meetings.ts            # puro: validação, janela de registro (meetingWindow) e decisão de ocultação de Reuniao_Registrada
    engine-actor.ts        # puro: buildCommercialEngineActor (capacity 'COMMERCIAL_EDITOR', D-61); bloqueado pela tarefa 12.1 da Spec de execução
    # Permissões comerciais ficam em lib/permissions.ts (D-54); NÃO existe lib/commercial/permissions.ts
  dashboards/
    commercial-metrics.ts  # puro: ganhos/revertidos/perdidos/propostas a partir de linhas agregadas
app/api/cards/[id]/
  move/route.ts                 # reescrito sobre funnel-gate novo
  attachment/[purpose]/route.ts # novo: GET/POST/DELETE do PDF da proposta (purpose = PROPOSTA; substitui attachment/route.ts)
  attachment/extract/route.ts   # ajustado: lê por Tipo_de_Etapa RP, chama commercial/repository
  project-plan/route.ts         # novo: GET/PATCH do Plano_do_Projeto (Req. 9)
  meetings/route.ts             # novo: GET/POST de Reuniao_Registrada (Req. 4)
  meetings/[meetingId]/route.ts # novo: PATCH/DELETE de Reuniao_Registrada
  meetings/[meetingId]/hide/route.ts     # novo: POST ocultar reunião depois do Fechamento (D-58)
  meetings/[meetingId]/document/route.ts # novo: GET/POST/DELETE do Documento_do_Diagnostico da reunião RD (D-57)
  commercial/route.ts           # novo: GET CardCommercialDTO (histórico comercial e de valores, D-46)
  value-adjustment/route.ts     # novo: POST Ajuste_de_Valor (Req. 10.6-10.9)
  reopen/route.ts               # novo: POST Reabertura (Req. 12)
  cancel/route.ts               # novo: POST Cancelamento comercial (Req. 12)
app/api/cards/route.ts                                   # ajustado: POST recusa criação direta só em stageType GANHO (Req. 3.11, D-63)
app/api/tools/pricing/route.ts                           # ajustado: RP por stageType; funil classificado ou misto sem RP = 422 `NO_RP_STAGE` (Req. 3.11, D-62 a D-64)
app/api/pipes/[id]/phases/[phaseId]/stage-type/route.ts  # novo: classificação de Etapa (Req. 16.3)
app/api/dashboards/units/[code]/route.ts                 # ajustado: novos indicadores quando a unidade é a de vendas
```

### `lib/stage-type.ts` (puro — Req. 1)

```ts
export const STAGE_TYPES = ['REUNIAO_MARCADA', 'RD', 'RP', 'GANHO', 'PERDIDO', 'OUTRA', 'NAO_CLASSIFICADA'] as const;
export type StageType = (typeof STAGE_TYPES)[number];

/** Tipos que só podem aparecer uma vez por funil (Req. 1.6). */
export const UNIQUE_STAGE_TYPES: readonly StageType[] = ['REUNIAO_MARCADA', 'RD', 'RP', 'GANHO', 'PERDIDO'];

/** Sugestão pelo nome atual, para a ação de classificação (Req. 16.3); nunca aplicada sem confirmação. */
export function suggestStageType(phaseName: string): StageType {
  const n = normalizePhaseName(phaseName); // reaproveita de lib/validations.ts
  if (n.includes('perdido')) return 'PERDIDO';
  if (n.includes('ganho') || n.includes('fechado')) return 'GANHO';
  if (n.includes('proposta') || n === 'rp') return 'RP';
  if (n.includes('diagnostico') || n === 'rd') return 'RD';
  if (n.includes('reuniao')) return 'REUNIAO_MARCADA';
  return 'NAO_CLASSIFICADA';
}

export function validatePipeStageTypes(
  phases: readonly { id: string; stageType: StageType; isFinal: boolean }[],
): { ok: true } | { ok: false; error: string } {
  for (const t of UNIQUE_STAGE_TYPES) {
    if (phases.filter((p) => p.stageType === t).length > 1) {
      return { ok: false, error: `Só pode haver uma etapa do tipo ${t} por funil.` };
    }
  }
  for (const p of phases) {
    if ((p.stageType === 'GANHO' || p.stageType === 'PERDIDO') && !p.isFinal) {
      return { ok: false, error: 'Etapas do tipo GANHO ou PERDIDO precisam estar marcadas como finais.' };
    }
  }
  return { ok: true };
}
```

`suggestStageType` só é chamada pela rota de classificação (Req. 16.3), nunca pela Movimentação: depois
que uma Etapa tem `stageType ≠ NAO_CLASSIFICADA`, `funnel-gate.ts` nunca mais olha o nome.

### `lib/funnel-gate.ts` (reescrito — Req. 1, 3, 4, 5, 6, 7, 10, 11)

O formato de `FlowPhase` ganha `stageType: StageType`; `computeTransition` deixa de chamar `phaseKind()` e
passa a decidir por `stageType`, com uma única regra de compatibilidade:

```ts
function effectiveKind(phase: FlowPhase): PhaseKind {
  if (phase.stageType === 'NAO_CLASSIFICADA') return phaseKind(phase.name); // comportamento atual (F-1)
  return STAGE_TYPE_TO_KIND[phase.stageType]; // mapeamento 1:1, sem olhar o nome
}
```

Novos requisitos computados (além dos já existentes `missingFields`/`diagnostic`/`attachment`), todos a
partir de `CardGateFacts` lidos do banco (sem I/O dentro da função pura):

- `meetingRequirements` (D-41, D-55): saindo de `REUNIAO_MARCADA`, ao menos uma `CardMeeting` `type = RD`
  não oculta com `scheduledAt` preenchido (Req. 4.1; os campos `meeting_date`/`meeting_time` deixam de ser lidos
  pelo gate, e a regra de campos obrigatórios configurados na Etapa continua como hoje, lacuna L-6); saindo de
  `RD`, ao menos uma `CardMeeting` `type = RD` não oculta com `heldAt` preenchido (Req. 4.3); saindo de `RP`, ao
  menos uma `CardMeeting` `type = RP` não oculta com `heldAt` preenchido (Req. 4.2). Reuniões só marcadas (sem
  `heldAt`) não atendem as duas últimas, e reuniões ocultas não atendem nenhuma (D-58).
- `diagnosticRequirement` (substitui/estende `diagnostic`): para sair de `RD` sem ir para `PERDIDO`, exige
  `Registro_do_Diagnostico` não vazio **ou** ao menos uma `CardMeeting` `type = RD` não oculta com documento
  (`CardDocumentAttachment` com `meetingId` ligado a ela; `facts.meetings[].hasDocument`, D-57) (Req. 5). **Não permite pular `RD`** (Req. 5.6): se o funil tem uma Etapa `RD` e a origem é anterior a ela e o
  destino é posterior, a Movimentação é recusada antes mesmo de avaliar outros requisitos — **exceto**
  quando o Card foi criado diretamente em `RP` pela precificação (Req. 3.11). Para esse Card
  (`facts.createdDirectlyInRp`), o diagnóstico e a `CardMeeting` `type = RD` realizada passam a ser exigidos
  **na saída da RP** (Req. 5.10), lidos de `facts.meetings` e do registro/documento do diagnóstico no próprio
  Card; o cálculo dos campos das Etapas puladas (`computeTransition`, F-9) **não muda** (D-41, PT-13).
  **D-69:** em Etapa classificada, o campo configurado do diagnóstico (`diagnostic_conclusions`) não entra em
  `missingFields` quando já há documento de reunião RD não oculta, e é o único campo que vale como
  Registro_do_Diagnostico; se a RD não tem esse campo, o gate não o cria e a Interface orienta o documento
  (Req. 5.8). `NAO_CLASSIFICADA` mantém o legado (Req. 5.9).
- `attachmentRequirement` (substitui `attachment`): PDF obrigatório para toda saída de `RP` que não seja
  para `PERDIDO` (Req. 7.1), e não é mais satisfeito só por "passar pela Proposta" — é satisfeito por ter
  um `CardDocumentAttachment(purpose=PROPOSTA)` (qualquer versão vigente); linhas legadas de
  `CardAttachment` são ignoradas pelo fluxo novo (D-59).
- `originalValueRequirement` (D-49): saindo de `RP` sem ir para `PERDIDO`, se `facts.originalProposalValue`
  é nulo, exige `originalProposalValue` no corpo da Movimentação, número maior que zero com duas casas
  (Req. 7.9); a pessoa informa e confirma o valor com base no PDF (a interface pré-preenche com a sugestão
  da IA, quando houver, mas nada é gravado sem a confirmação). Se já está congelado, o campo é ignorado.
- `projectPlanRequirement`: para alvo `GANHO`, exige `CardProjectPlan.confirmed = true` e
  `confirmedAt` posterior à última alteração do plano (Req. 9.6).
- `valueRequirement`: para alvo `GANHO`, exige `Valor_Final_Negociado` numérico > 0 (Req. 10.2).

`ready` passa a ser a conjunção de todos os itens acima, mantendo a mesma forma de resposta (`422
PHASE_GATE_VALIDATION_FAILED` com a lista de pendências) usada hoje.

**Casos de borda do gate (lote 3).**

- **`PERDIDO` para `GANHO` (D-74).** Entrar em `GANHO` classificado vindo de `PERDIDO` é tratado como
  Fechamento, não como movimento "para trás". Exige, sem exceção: `hasProposalPdf` (só
  `CardDocumentAttachment`), `Plano_Confirmado`, `Valor_Final_Negociado` > 0, `Valor_Original_da_Proposta`
  (já congelado, ou informado no corpo; neste caso é congelado e grava `RP_CONCLUDED`), justificativa quando os
  dois valores divergem (`JUSTIFICATION_REQUIRED`, no engine) e os campos obrigatórios da Etapa `GANHO`. NÃO
  reexige reunião realizada, diagnóstico nem o bloqueio de pular RD/RP (a origem é posterior). Toda a
  validação vem antes de qualquer escrita; escritas e criação do Projeto ficam na mesma transação; se algo
  falhar o Card permanece em `PERDIDO`. Eventos gravados: só `CLOSED_WON` (um novo apenas se não há ganho
  vigente; o Primeiro_Fechamento é preservado) e o Projeto; nunca `LOST` nem `REOPENED`. Origem
  `NAO_CLASSIFICADA`: legado inalterado.
- **Funil comercial misto (D-75).** `computeTransition(..., unitCode?)`: sem `unitCode` vale a estrutura do
  funil. Origem `NAO_CLASSIFICADA` pode avançar, mas não pode pular uma RD ou RP oficiais (`stageType`
  `RD`/`RP`) quando exigidas (pendência `skipped-RD`/`skipped-RP`, "O Card precisa passar pela etapa RD/RP", no
  `dryRun` e no 422); `createdDirectlyInRp` isenta só a RD. Funis operacionais seguem as regras normais;
  destinos `NAO_CLASSIFICADA` (`UNCLASSIFIED_TARGET_STAGE`) e funil 100% legado ficam inalterados (Property 1).
  Origem `NAO_CLASSIFICADA` para `GANHO` classificado em funil misto é Fechamento: a rota `move` usa
  `moveCommercialCard` (antes caía no ramo legado e deixava o Card em `GANHO` sem `CLOSED_WON` nem Projeto) e
  o `dryRun` lista plano, valor final e PDF como pendências; o PDF só é satisfeito por uma versão atual da proposta
  em `CardDocumentAttachment` (`purpose = 'PROPOSTA'`, D-59). `repository.ts` e a rota `move` passam o `unitCode`.
  Decisão do dono confirmada: ir direto a `GANHO` pulando uma RD/RP oficiais é recusado (422
  `skipped-RD`/`skipped-RP`, sem gravação); `createdDirectlyInRp` isenta só a RD; `PERDIDO` para `GANHO` segue
  permitido (D-74). Evidência: `tests/commercial/closing-writes.test.ts` (bloco "D-75 confirmada") e `tests/commercial/gate-mixed-funnel.test.ts`.
- **Reunião de rodada anterior (D-76).** O gate não filtra por rodada: `hasHeldMeeting` considera visível,
  tipo e `heldAt`; `moveCommercialCard` usa `!hiddenAt` e a rota `move` usa `hiddenAt: null`. Descartar uma
  reunião antiga exige ocultá-la com justificativa (D-58).

### `lib/commercial/repository.ts` (`import 'server-only'`)

Funções chave (assinaturas representativas):

- `moveCard(tx, cardId, targetPhaseId, fieldValues, actor)`: dentro de `prisma.$transaction`, repete os
  passos de hoje (`upsertCardFieldValues`, `card.update`, `CardActivity` `PHASE_CHANGE`) e, conforme o
  `stageType` efetivo da origem/destino, grava os `CommercialEvent` correspondentes:
  - saída de `RP` (1ª vez): `RP_CONCLUDED` (com `metadata.attachmentVersion`), congela `Card.originalProposalValue` com o `originalProposalValue` do corpo da Movimentação, informado e confirmado pela pessoa com base no PDF (D-49);
  - entrada em `GANHO`: `CLOSED_WON` com `valueBefore=null`, `valueAfter=Valor_Final_Negociado`, e chama
    `createProjectFromCardPlan(tx, { plans: commercialPlanReader }, cardId, closedBy, now)` (assinatura
    real, com `closedBy = buildCommercialEngineActor(sessão)`, capacidade `COMMERCIAL_EDITOR`; ver "Contrato com
    `lib/execucao`") — se essa chamada lançar, a transação inteira é revertida
    (Req. 3.4, execução R1.7);
  - Card em GANHO sem `CLOSED_WON` (Card_Legado_em_Ganho): qualquer movimento para fora de `GANHO` é
    recusado com 409 `LEGACY_WON_CARD` (D-45, Req. 12.16);
  - `PERDIDO` para `GANHO` classificado: Fechamento validado por inteiro antes de escrever; grava só `CLOSED_WON` (e congela o valor original com `RP_CONCLUDED` se ainda vazio) e cria o Projeto, na mesma transação (D-74);
  - entrada em `PERDIDO`: `LOST` com o motivo;
  - repetir o mesmo destino (idempotência, Req. 3.6): não grava nenhum evento novo.
  - **Controle de concorrência otimista:** a atualização de fase usa
    `prisma.card.updateMany({ where: { id, phaseId: card.phaseId /* valor lido no início */ }, data: {...} })`
    e verifica `count === 1`; `count === 0` significa que outra Movimentação já mudou a fase, e a função
    lança um erro de conflito tratado pela rota como mensagem em português (Req. 3.5).
- `adjustValue(tx, cardId, newValue, justification, actor)`: recusa Card_Legado_em_Ganho (`LEGACY_WON_CARD`, 422, com ou sem outro Evento_Comercial); exige `Card` em `Ganho_Vigente`
  (`cancelledAt = null` e sem evento de Reabertura mais recente que o fechamento) e Projeto não
  `CONCLUIDO` (consulta ao módulo de execução); grava `VALUE_ADJUSTED` com `valueBefore/After` e
  atualiza `Card.finalNegotiatedValue`.
- `reopenCard(tx, cardId, targetPhaseId, justification, actor)` / `cancelCard(tx, cardId, justification,
  actor)`: recusam Card_Legado_em_Ganho (`LEGACY_WON_CARD`, D-45); localizam o Projeto não cancelado do
  Card (`tx.project.findFirst({ where: { cardId, status: { not: 'CANCELADO' } } })`) e, se existir, chamam
  `cancelProjectByCommercialReversal(tx, project.id, actor, now)` (assinatura real, com `actor =
  buildCommercialEngineActor(sessão)`, capacidade `COMMERCIAL_EDITOR`, D-61); a recusa do módulo de
  execução com `EM_ANDAMENTO`/`CONCLUIDO` vira 422 `PROJECT_NOT_REVERSIBLE`; sem Projeto não cancelado, não
  chamam a execução. Gravam `REOPENED`/`CANCELLED`. `cancelCard` mantém `phaseId` em `GANHO` e grava
  `Card.cancelledAt`. `reopenCard` limpa `Card.cancelledAt` (quando o Card estava cancelado) e preserva o
  evento `CANCELLED` (D-48). Ambos devolvem o plano a rascunho na mesma transação
  (`CardProjectPlan.confirmed = false`, `confirmedAt = null`, `confirmedById = null`), sem apagar o plano nem
  suas unidades (D-44).
- `listMeetings` / `createMeeting` / `updateMeeting` / `deleteMeeting` / `hideMeeting` (`CardMeeting`, D-41,
  D-55, D-56, D-58): validam data e hora (`validators.ts`), convertem data e hora locais de America/Sao_Paulo em
  instante (`DateTime`) e aplicam a **janela de registro** de `meetingWindow` (puro, em `meetings.ts`):

  | Tipo | Agendar (`heldAt` vazio): Etapa do Card | Realizada (`heldAt`): Etapa do Card |
  |---|---|---|
  | `RD` | `REUNIAO_MARCADA`, `RD`, ou `RP` quando `createdDirectlyInRp` | `RD`, ou `RP` quando `createdDirectlyInRp` |
  | `RP` | `REUNIAO_MARCADA`, `RD`, `RP` | `RP` |

  Qualquer outra Etapa (posterior, final, `OUTRA`, `NAO_CLASSIFICADA`) é recusada com a Etapa aceita no texto
  (Req. 4.13). Registrar ou alterar uma reunião **nunca** muda `Card.phaseId` (D-56). `listMeetings` omite as
  reuniões ocultas. `deleteMeeting` registra `CardActivity` e recusa a exclusão física quando o Card tem
  `CommercialEvent` de fechamento (Req. 4.11). `hideMeeting(tx, cardId, meetingId, justification, actor)` só
  vale com `CLOSED_WON` no Card: grava `hiddenAt`, `hiddenById`, `hiddenByName` e `hiddenReason` na reunião,
  grava um `CommercialEvent` `MEETING_HIDDEN` (justificativa e `metadata` com o tipo, a data marcada e a data
  realizada da reunião) e um `CardActivity`, tudo na mesma transação, **sem apagar** a reunião nem o documento;
  repetir a ocultação responde sucesso sem novo evento (Req. 4.15 a 4.17). `loadMeetingFacts` devolve, para as
  reuniões não ocultas, `type`, `scheduledAt`, `heldAt` e `hasDocument`.
  **Reuniões depois da Reabertura (D-71).** Quatro funções puras em `meetings.ts` decidem a edição, sem coluna
  de rodada e sem migração: `meetingRound` (fronteira = `occurredAt` do evento mais recente entre `CLOSED_WON`,
  `CANCELLED` e `REOPENED`), `isCardClosedForMeetings` (Card fechado: ganho vigente, cancelado ou legado em
  `GANHO`), `meetingCardLock` (motivo do bloqueio do Card) e `canEditMeeting`. Uma reunião é de rodada encerrada
  se `createdAt <= fronteira` (empate = encerrada; na dúvida, bloqueia). Resultado: Card aberto após Reabrir
  aceita `POST` e `PATCH` de reuniões da nova negociação; reunião de rodada encerrada responde 409
  `MEETING_CLOSED_ROUND` (`PATCH`) e 409 `MEETING_USE_HIDE` (`DELETE`), e só pode ser ocultada com
  justificativa (D-58); Card fechado responde `PATCH` 409 sem `code`, `POST` 422 `MEETING_OUT_OF_WINDOW` ou 409
  `MEETING_CARD_CLOSED`. `GET .../meetings` devolve `closed`, `hasClosing` e `roundEnded` por reunião, e
  `CardMeetings` usa esses campos para habilitar a edição. Lacunas conhecidas, não resolvidas: reunião gravada
  durante o próprio fechamento; relógio atrasado logo depois de reabrir; Card legado em `GANHO` sem
  `CLOSED_WON` sem saída de ocultação; `CLOSED_WON` sem `REOPENED` em Etapa aberta tratado como fechado (mais
  restritivo que `hasCurrentClosing` do engine). Menor alteração futura proposta (não aplicada): coluna
  aditiva `CardMeeting.closingEventId String?`, sem migração agora.
- `confirmProjectPlan(tx, cardId, plan, actor)` / `updateProjectPlanDraft(cardId, plan, actor)`: gravam
  `CardProjectPlan`/`CardProjectPlanUnit`; qualquer escrita no rascunho depois de confirmado zera
  `confirmed`/`confirmedAt` (Req. 9.8).
- `getValueHistory(cardId)`: devolve o valor original congelado, o valor negociado vigente e a lista cronológica de `CLOSED_WON`/`VALUE_ADJUSTED` (valor anterior e novo, autor, data, justificativa); não há valor por versão de PDF.
- `upsertDocumentAttachment(cardId, purpose, file, actor)` / `getCurrentAttachment(cardId, purpose)`:
  leem/escrevem em `CardDocumentAttachment`; para `purpose = PROPOSTA`, a "versão atual" é a de maior
  `version` da tabela nova; anexos legados de teste são ignorados (D-59). A numeração começa em 1 e, com 20 linhas
  novas de `PROPOSTA`, `upsertDocumentAttachment`
  lança o erro `PROPOSAL_VERSION_LIMIT` sem gravar nada.
- `upsertMeetingDocument(tx, meetingId, file, actor)` / `getMeetingDocument(meetingId)` / `removeMeetingDocument(...)`
  (D-57): só para `CardMeeting` `type = RD` não oculta do Card; no máximo uma linha com aquele `meetingId`
  (`@unique`); anexar de novo, com o Card aberto e a reunião na rodada atual, substitui a linha anterior (apaga a antiga e grava a nova, com
  `CardActivity`); com o Card fechado ou a reunião de rodada encerrada (D-73), a substituição e a remoção são recusadas (`MEETING_DOCUMENT_LOCKED`,
  orienta ocultar a reunião, sem alterar o documento nem gravar `CardActivity`). O `mimeType` gravado vem da assinatura do conteúdo.
- `getCardCommercial(cardId)` (D-46): monta o `CardCommercialDTO` (eventos em ordem cronológica,
  `ValueHistoryDTO`, `ProjectPlanDTO` e a marca de cancelado) lendo só metadados, sem binário de anexo e sem
  `CardFieldValue` de terceiros.

### Contrato com `lib/execucao` (D-52)

Lido de `lib/execucao/repository.ts` e `lib/execucao/ports.ts`; esta Spec não os altera.

```ts
// Tx = Prisma.TransactionClient; EngineActor inclui capacity: 'COMMERCIAL_EDITOR' (D-51 da Spec de execução)
createProjectFromCardPlan(
  tx: Tx,
  deps: { plans: PlanReader },
  cardId: string,
  closedBy: EngineActor,
  now?: Date,
): Promise<EngineProject>

cancelProjectByCommercialReversal(
  tx: Tx,
  projectId: string, // id do Projeto, não do Card
  actor: EngineActor,
  now?: Date,
): Promise<EngineProject>
```

- `createProjectFromCardPlan` é idempotente: se já existe Projeto não cancelado do Card, devolve-o sem criar nada. Lê o plano pela porta `PlanReader.readConfirmedPlan(cardId)` (implementada em `lib/commercial/execucao-ports.ts`) e lança `ExecucaoError` com `NO_CONFIRMED_PLAN` (sem plano confirmado), `UNIT_NOT_FOUND` ou o código de validação do motor. Qualquer erro reverte a transação do Fechamento.
- `cancelProjectByCommercialReversal` lança `ExecucaoError` com `REVERSAL_BLOCKED_IN_PROGRESS` (Projeto `EM_ANDAMENTO`) ou `REVERSAL_BLOCKED_COMPLETED` (`CONCLUIDO`); com `CANCELADO` aceita sem mudar nada. Esta Spec mapeia os dois códigos para 422 `PROJECT_NOT_REVERSIBLE` e `NO_CONFIRMED_PLAN` para 422 `PHASE_GATE_VALIDATION_FAILED` (pendência de plano).
- Os tipos `PlanReader`, `CardValueReader` e `ProposalPdfReader` vêm de `lib/execucao/ports.ts`. As implementações reais ficam em `lib/commercial/execucao-ports.ts`; a troca das portas provisórias em `lib/execucao/route-deps.ts` já foi feita (dependência D-1 do `tasks.md`, resolvida): `getExecucaoService` usa `commercialCardValueReader` e `commercialProposalPdfReader`.
- **Conflito de `capacity` e alinhamento mínimo (D-61).** Hoje `EngineCapacity = 'OFFICIAL' | 'COVERAGE' | 'DELEGATION'`
  (`lib/execucao/project-engine.ts`) e `EngineActor.capacity` é obrigatório. As duas funções acima passam o ator ao
  motor (`decideProjectCreation` nos eventos `PROJECT_CREATED` e `STAGE_RELEASED`; `cancelProject` com origem
  `COMMERCIAL_REVERSAL`), e `makeEvent` grava `metadata.capacity = actor.capacity` em `ProjectEvent.metadata`
  (R4.15 da Spec de execução). Quem fecha ou reverte aqui tem `canEditUnit` e não é necessariamente gerente: qualquer
  um dos três valores existentes o classificaria falsamente como gerente oficial, em cobertura ou em delegação,
  e o tipo não admite um quarto valor. Além disso, `views.ts` (lista `CAPACITIES`) devolveria `capacity: null` e
  `app/projetos/[id]/page.tsx` (`CAPACITY_LABEL`) não tem rótulo para um valor novo.
  **Alinhamento implementado:** a tarefa 12.1 da Spec de execução acrescentou `'COMMERCIAL_EDITOR'` a
  `EngineCapacity`, ao DTO, à lista `CAPACITIES` e ao rótulo. Nesta Spec, o módulo puro
  `lib/commercial/engine-actor.ts` (tarefa 6.13 concluída) expõe
  `buildCommercialEngineActor(actor: { id: string; name: string }): EngineActor` com `capacity: 'COMMERCIAL_EDITOR'`
  e `delegatedById: null`; as tarefas 6.6 e 6.7 só o chamam. Esta Spec não altera `lib/execucao/*`.
  **D-61, decisão confirmada:** quem fecha ou reverte é sempre registrado como `COMMERCIAL_EDITOR`, mesmo se também
  for gerente, porque a capacidade registra qual autorização foi usada na ação. O rótulo é "Edição comercial do
  Card". Nenhum indicador ou relatório novo agrupa por capacidade. Essa capacidade não concede permissões de execução.

### Assinaturas aceitas do Documento_do_Diagnostico (D-42)

`lib/card-attachment.ts` identifica o formato pelos primeiros bytes; extensão e `Content-Type` do cliente são ignorados, e o `mimeType` gravado é o derivado da assinatura.

| Formato | Assinatura | `mimeType` gravado |
|---|---|---|
| PDF | `%PDF-` | `application/pdf` |
| JPG/JPEG | `FF D8 FF` | `image/jpeg` |
| PNG | `89 50 4E 47 0D 0A 1A 0A` | `image/png` |
| WebP | `RIFF` (bytes 0–3) + `WEBP` (bytes 8–11) | `image/webp` |

O `PROPOSTA` aceita somente a assinatura de PDF; o documento do diagnóstico (de uma reunião RD, D-57) aceita as quatro. Limite de 10 MB por arquivo nas duas finalidades. Outro formato é recusado com 415 e mensagem em português que lista os formatos aceitos.

### Ajuste em `app/api/cards/[id]/attachment/[purpose]/route.ts`

Substitui `attachment/route.ts`. Com D-57, `purpose` só pode ser `PROPOSTA`; o documento do diagnóstico passa a
ter rota própria, por reunião (`meetings/[meetingId]/document`, ver "Rotas de reunião"). Um `purpose` diferente
de `PROPOSTA` responde 400 com a orientação em português.

- **GET**: `canViewUnit`; serve somente a versão atual da nova tabela;
  `?meta=1` lista somente as versões novas (metadados, sem binário, com numeração a partir de 1). Anexos
  legados de teste não são lidos nem exibidos.
- **POST**: `canEditUnit`; aceita com o Card em `RP` **ou em `Ganho_Vigente`** (Req. 6.4, para permitir a correção
  por nova versão depois do Fechamento) e recusa a 21ª versão nova com 422 `PROPOSAL_VERSION_LIMIT` (Req. 6.12,
  D-47, D-59); grava sempre uma nova linha em `CardDocumentAttachment` com `version = max(version) + 1` (ou `1`
  na primeira; anexos legados são ignorados).
- **DELETE**: para `PROPOSTA`, a rota sempre responde **409** orientando a anexar uma nova versão (Req. 6.9) — não
  existe mais exclusão de PDF de proposta por esta rota.

### Ajuste em `app/api/cards/[id]/attachment/extract/route.ts`

Mesma lógica, trocando `isProposalPhaseName`/`phaseKind` pelo `stageType` da fase, e lendo
o binário da versão atual via `getCurrentAttachment(cardId, 'PROPOSTA')`.

**Elegibilidade (D-70).** Só vale `stageType === 'RP'` oficial. Etapa `NAO_CLASSIFICADA`, ainda que chamada
"Proposta", é recusada com 422 `STAGE_NOT_CLASSIFIED_RP`, com `canClassify` (a mesma regra de quem classifica
Etapas) e a orientação "classifique a Etapa ou peça a quem tem permissão"; essa recusa vem **antes** de reservar
a cota da IA e antes de gravar `CardActivity`. Etapa classificada que não é RP continua com 400. É uma exceção
explícita ao Req. 1.3 e 7.8, só para a extração (o anexo e o PDF obrigatório seguem o legado por nome em
`NAO_CLASSIFICADA`). A interface não mostra o botão de IA nem faz a leitura automática nessas Etapas e exibe a
orientação, com link para `/pipe` quando `canClassify`; o `dryRun` de `move` devolve `canClassify`.

**Referência da sugestão (D-72).** Depois de validar a Etapa e reservar a cota, a rota grava um `CardActivity`
(`type: 'COMMENT'`, `metadata.action === 'PROPOSAL_EXTRACTION_REQUESTED'`, sem conteúdo do PDF) e, quando a IA
devolve `planSuggestions`, atualiza a `metadata` dessa atividade com a lista `[{ unitCode, order }]`. A resposta
inclui `suggestionRef` (o id da atividade). Se a gravação da `metadata` falhar, devolve `suggestionRef: null`
(falha segura: o plano aplicado depois será `MANUAL`). Além das sugestões de campos, devolve
`planSuggestions` (D-43; no código, `PlanUnitSuggestion[]` de `lib/proposal-extraction.ts`, mesmo formato do `PlanDraftSuggestionDTO`): só unidades **existentes** e sequência claramente identificável,
cada uma com a `evidence` extraída do PDF (trecho curto), **sem prazo e sem tamanho de equipe**. A função
pura de correspondência recebe a lista de unidades e descarta nomes sem correspondência. O resultado é
transitório: nada é gravado até uma pessoa aplicar a sugestão ao Plano_Rascunho e salvá-lo.

### `app/api/cards/[id]/project-plan/route.ts` (novo — Req. 9)

- **GET**: `canViewUnit` da unidade do Card **ou** `isProjectDirector` (papel da Diretoria de Projetos,
  decidido por `lib/permissions.ts` a partir de `Person.org`, dado carregado no servidor com o ator; ver o
  `design.md` da Spec de execução) devolve o rascunho atual.
- **PATCH**: só `isProjectDirector`; corpo `{ generalDueDate?, units: [{ unitCode, order, plannedSize?, dueDate? }], confirm: boolean }`; valida unidade única (Req. 9.5); com `confirm: true`, valida ao menos uma unidade (Req. 9.4) e
  prazo geral, prazo e quantidade de pessoas de cada unidade presentes (Req. 9.3); sem `confirm`, grava o
  Plano_Rascunho com campos em branco; grava
  `source: 'MANUAL'` por padrão. O corpo aceita `suggestionRef?` (id devolvido pela rota `extract`, D-72) e cada
  item pode vir marcado `IA_SUGERIDO` pelo botão "Usar sugestão da IA"; o rótulo do cliente **não basta**. Na
  mesma transação, `lib/commercial/plan-suggestion-proof.ts` verifica cada item `IA_SUGERIDO`: a atividade
  `suggestionRef` existe, é do mesmo Card, é `COMMENT` de extração (`metadata.action ===
  'PROPOSAL_EXTRACTION_REQUESTED'`) e lista aquele `unitCode` (a ordem não é exigida); um plano já gravado do
  mesmo Card como `IA_SUGERIDO` continua comprovado. Sem prova (referência ausente, de outro Card, de outro tipo
  de atividade ou sem a unidade), o item é gravado como `MANUAL` (rebaixamento) e a resposta traz `downgraded`
  com as unidades afetadas; a gravação nunca falha por isso. Itens `MANUAL` ficam `MANUAL`. **Lacuna aberta
  para revisão:** a prova significa "esta extração do Card sugeriu a unidade"; não amarra a pessoa, a versão do
  PDF nem a evidência, e nada no banco impede outro código de gravar um `COMMENT` com essa `action`. Menor
  alteração aditiva proposta (não aplicada): tabela `CardPlanSuggestion { id, cardId, userId, pdfVersion,
  unitCodes }` com chave estrangeira opcional em `CardProjectPlanUnit`, ou coluna tipada `kind` em
  `CardActivity`.

### Rotas de reunião e de leitura comercial (D-41, D-46)

| Rota | Permissão | Requisito |
|---|---|---|
| `GET .../meetings` | `canViewUnit` da unidade do Card; omite reuniões ocultas | R4.9 |
| `POST .../meetings` | `canEditUnit`; janela de `meetingWindow` (agendar em Etapa anterior ou igual; realizada só na Etapa do tipo; RD também na RP criada direto); nunca muda a Etapa | R4.4, R4.9, R4.10, R4.12, R4.13 |
| `PATCH/DELETE .../meetings/[meetingId]` | `canEditUnit`; exclusão física recusada com fechamento comercial (409 `MEETING_USE_HIDE`); depois de Reabrir, reunião de rodada encerrada: `PATCH` 409 `MEETING_CLOSED_ROUND`, `DELETE` 409 `MEETING_USE_HIDE`; Card fechado: `PATCH` 409 sem `code` (D-71) | R4.11 |
| `POST .../meetings/[meetingId]/hide` | `canEditUnit`; só com `CLOSED_WON` no Card; corpo `{ justification }`; repetir é idempotente | R4.15-R4.17, D-58 |
| `GET/POST/DELETE .../meetings/[meetingId]/document` | GET `canViewUnit` (download com `nosniff` e `Cache-Control: private, no-store`); POST/DELETE `canEditUnit`; só reunião RD não oculta; POST substitui o documento com o Card aberto e a reunião na rodada atual; POST (substituir) e DELETE respondem 409 `MEETING_DOCUMENT_LOCKED` para Card fechado (ganho vigente, cancelado, legado em GANHO), reunião de rodada encerrada ou reunião oculta, sem alterar o documento nem gravar `CardActivity`; GET de rodada encerrada segue por `canViewUnit` | R5.3, R6.1, R6.5, R6.8, D-57, D-73 |
| `GET .../commercial` | `canViewCardCommercialDetail` (`canViewUnit` da unidade do Card ou Papel_Diretoria_de_Projetos); 403 para as demais pessoas, sem revelar dados do Card | R14.8, R10.11 |

Corpo de `POST/PATCH meetings` (`meetingInputSchema`, `lib/commercial/validations.ts`): `{ type: 'RD' | 'RP', scheduled?: { date: 'AAAA-MM-DD', time: 'HH:MM' } | null, held?: { date: 'AAAA-MM-DD', time: 'HH:MM' } | null, notes?: string }`; ao menos um entre `scheduled` e `held` é obrigatório; data e hora de cada objeto vêm juntas. O autor vem da sessão. O autor vem da sessão.

### Rotas de valor e reversão

| Rota | Permissão | Requisito |
|---|---|---|
| `POST .../value-adjustment` | `canEditUnit`, Card em `Ganho_Vigente`, Projeto ≠ `CONCLUIDO` | R10.6-10.9 |
| `POST .../reopen` | `canEditUnit`, Projeto `AGUARDANDO_ALOCACAO` ou `CANCELADO`; recusa Card_Legado_em_Ganho | R12.1, R12.5, R12.16 |
| `POST .../cancel` | `canEditUnit`, Projeto `AGUARDANDO_ALOCACAO` ou `CANCELADO` | R12.1, R12.6 |
| `PATCH .../pipes/[id]/phases/[phaseId]/stage-type` | `canEditUnit` da unidade do funil | R16.3, R16.4 |

Reabrir/cancelar com Projeto `EM_ANDAMENTO`/`CONCLUIDO` responde 422 orientando "cancele a execução na
tela do projeto primeiro" (consistente com a tabela de erros da Spec de execução).

### Telas e componentes

- `PhaseTransitionModal` (já existe, `.kiro/specs/funil-negocios/`) ganha seções condicionais: reuniões
  registradas (`CardMeetings`: lista de `CardMeeting` com marcada, realizada, anotações e documento, mais o
  formulário de nova reunião; o Card criado direto na RP registra aqui a reunião RD e o diagnóstico, sem mudar
  de Etapa), diagnóstico (texto ou documento da reunião RD, D-57), anexo da proposta, valor original da proposta (campo obrigatório só na primeira saída da
  RP, com a sugestão da IA como pré-preenchimento a conferir), edição do Plano_do_Projeto (só
  visível/editável para quem tem o papel), e, em `GANHO`, os dois valores lado a lado com a diferença e o
  campo de justificativa quando diferirem (Req. 10.5). A lista de sugestão de unidades da IA mostra a
  evidência extraída do PDF ao lado de cada unidade (Req. 8.17).
  `ProposalValueChoice` (`components/commercial`, usado no `CardDetailModal` e no `PhaseTransitionModal`) aparece quando o valor sugerido pelo PDF difere do digitado: mostra os dois valores e exige escolher "Manter o valor digitado" ou "Usar o valor sugerido" (Req. 8.18, D-67); só altera o formulário, quem grava é o Salvar ou o confirmar.
- `CardAttachmentSection` passa a mostrar só o bloco "PDF da proposta", com o histórico de versões novas
  (somente leitura); anexos legados de teste não são exibidos nem usados (D-59). O
  "Documento do diagnóstico" deixa de ser um bloco do Card: aparece dentro de cada reunião RD em `CardMeetings`
  (D-57), com enviar, substituir (antes do Fechamento) e baixar.
- `CardMeetings` lista as reuniões não ocultas (tipo, marcada, realizada, anotações e documento) e oferece o
  formulário de agendamento ou de registro da realização, mostrando só as Etapas aceitas por `meetingWindow`.
  Depois do Fechamento, cada reunião ganha a ação "Ocultar reunião" (modal com justificativa obrigatória e aviso
  de que o registro continua no histórico); o histórico comercial exibe o evento de ocultação com a justificativa
  e os dados da reunião. Os rótulos de reunião ("Marcada", "Realizada", "Ocultar reunião") vêm de
  `lib/commercial/config.ts`. No histórico de execução, `COMMERCIAL_EDITOR` usa o rótulo "Edição comercial do Card"
  definido pela tarefa 12.1 da Spec de execução.
- `ProjectPlanEditor` (novo, dentro do `CardDetailModal`, visível só na `RP`): lista de unidades com
  arrastar para reordenar, campo de pessoas planejadas e dois prazos (geral e por unidade); botão "Usar
  sugestão da IA" quando a extração devolver um rascunho de plano.
- Botões "Reabrir" e "Cancelar" aparecem no `CardDetailModal` quando o Card está em `Ganho_Vigente`, cada
  um abrindo um `Modal` de confirmação com campo de justificativa obrigatório.
- Tudo em `components/ui`, ícones `lucide-react`, tokens de `docs/DESIGN.md`; nenhuma cor fixa fora dos
  tokens; foco preso e `role="alert"` nas mensagens de pendência.

### Painel de Negócios (`lib/dashboards/commercial-metrics.ts`, puro — Req. 15)

```ts
export interface CommercialCounts {
  won: number;          // Ganho_Vigente com Primeiro_Fechamento no período
  reverted: { reopened: number; cancelled: number }; // Req. 15.3
  lost: number;         // em PERDIDO agora, evento de perda mais recente no período
  proposalsConcluded: number; // 1ª Conclusao_da_RP no período, exceto quem foi para PERDIDO
  proposalsOpen: number;      // em RP agora (sem filtro de período)
}
```

As linhas agregadas vêm de `groupBy`/`count` sobre `CommercialEvent` (por `type` e `occurredAt`) e sobre
`Card.phaseId` (via `stageType`), seguindo o mesmo padrão de `lib/dashboards/filters.ts` +
`repository.ts`: nenhuma consulta nova lê `CardFieldValue`, `description` ou dados de contato — só
contagens (Req. 15.11). O código da unidade de vendas é lido de configuração (hoje `NEGOCIOS`), nunca
fixado em componente (Req. 15.9, mesmo padrão de `lib/navigation/config.ts`).

## Data Models

### Alterações em `prisma/schema.prisma`

Só adições — nenhuma coluna, tabela, índice ou constraint existente é removida ou tem o tipo alterado
(Req. 16.1). `Phase` e `Card` recebem colunas novas opcionais; `CardAttachment` fica **exatamente como
está**.

```prisma
enum StageType {
  REUNIAO_MARCADA
  RD
  RP
  GANHO
  PERDIDO
  OUTRA
  NAO_CLASSIFICADA
}

model Phase {
  // ...campos existentes inalterados...
  stageType StageType @default(NAO_CLASSIFICADA)
}

model Card {
  // ...campos existentes inalterados...
  originalProposalValue Decimal?  @db.Decimal(12, 2) // Valor_Original_da_Proposta: informado e confirmado por uma pessoa com base no PDF, congelado na 1ª conclusão da RP (Req. 10.1, D-49); nulo em todo Card existente (D-50)
  finalNegotiatedValue  Decimal?  @db.Decimal(12, 2) // Valor_Final_Negociado vigente (Req. 10.2); nulo em todo Card existente (D-50)
  cancelledAt           DateTime?                     // Cancelamento comercial (D-35): fica em GANHO, marcado
  createdDirectlyInRp   Boolean   @default(false)      // Req. 3.11/5.10: card nasceu na RP pela precificação

  commercialEvents    CommercialEvent[]
  projectPlan         CardProjectPlan?
  documentAttachments CardDocumentAttachment[]
  meetings            CardMeeting[]
}

/// Reunião RD ou RP do Card (D-41). `heldAt` nulo = reunião só marcada.
model CardMeeting {
  id           String    @id @default(uuid())
  cardId       String
  card         Card      @relation(fields: [cardId], references: [id], onDelete: Restrict)
  type         String    // RD | RP
  scheduledAt  DateTime?
  heldAt       DateTime?
  notes        String?
  createdById  String?
  createdBy    User?     @relation("CardMeetingCreatedBy", fields: [createdById], references: [id], onDelete: SetNull)
  createdByName String
  // Ocultação lógica depois do Fechamento (D-58): o registro e o documento permanecem.
  hiddenAt     DateTime?
  hiddenById   String?
  hiddenBy     User?     @relation("CardMeetingHiddenBy", fields: [hiddenById], references: [id], onDelete: SetNull)
  hiddenByName String?
  hiddenReason String?
  createdAt    DateTime  @default(now())
  updatedAt    DateTime  @updatedAt

  document CardDocumentAttachment? // Documento_do_Diagnostico (D-57): no máximo um, só em reunião RD

  @@index([cardId, type, heldAt])
  @@index([cardId, hiddenAt])
}

/// Documento do diagnóstico de uma reunião RD e versões do PDF da proposta (Req. 6). Tabela nova e paralela a
/// `CardAttachment`, que permanece intocada: o anexo antigo é dado de teste, não é migrado nem numerado (F-12, D-39, D-59).
model CardDocumentAttachment {
  id           String   @id @default(uuid())
  cardId       String
  card         Card     @relation(fields: [cardId], references: [id], onDelete: Cascade)
  purpose      String   // PROPOSTA | DIAGNOSTICO
  meetingId    String?  @unique // preenchido só para DIAGNOSTICO (um documento por reunião RD, D-57)
  meeting      CardMeeting? @relation(fields: [meetingId], references: [id], onDelete: Cascade)
  version      Int      // PROPOSTA: 1..20 (D-47); DIAGNOSTICO: sequência interna por Card, sem significado para a pessoa
  fileName     String
  mimeType     String
  sizeBytes    Int
  data         Bytes
  uploadedById String?
  uploadedBy   User?    @relation(fields: [uploadedById], references: [id], onDelete: SetNull)
  createdAt    DateTime @default(now())

  @@unique([cardId, purpose, version])
  @@index([cardId, purpose, createdAt])
}

/// Plano do projeto em elaboração/confirmação no Card, antes do Fechamento (Req. 9). Depois do Fechamento,
/// é só histórico: o Projeto (Spec de execução) tem sua própria cópia estrutural. Depois de uma Reversão
/// permanece salvo como rascunho (`confirmed = false`), sem apagar linhas (D-44).
model CardProjectPlan {
  id             String    @id @default(uuid())
  cardId         String    @unique
  card           Card      @relation(fields: [cardId], references: [id], onDelete: Cascade)
  generalDueDate DateTime?
  confirmed      Boolean   @default(false)
  confirmedById  String?
  confirmedBy    User?     @relation(fields: [confirmedById], references: [id], onDelete: SetNull)
  confirmedAt    DateTime?
  createdAt      DateTime  @default(now())
  updatedAt      DateTime  @updatedAt

  units CardProjectPlanUnit[]
}

model CardProjectPlanUnit {
  id          String          @id @default(uuid())
  planId      String
  plan        CardProjectPlan @relation(fields: [planId], references: [id], onDelete: Cascade)
  unitId      String
  unit        Unit            @relation(fields: [unitId], references: [id], onDelete: Restrict)
  order       Int
  plannedSize Int?            // nulo no Plano_Rascunho; a confirmação exige valor (Req. 9.2, 9.3)
  dueDate     DateTime?       // nulo no Plano_Rascunho; a confirmação exige valor (Req. 9.3)
  source      String          @default("MANUAL") // MANUAL | IA_SUGERIDO (Req. 8.13, D-43); IA_SUGERIDO só com origem verificada (D-72)

  @@unique([planId, unitId]) // cada Unidade aparece no máximo uma vez (Req. 9.5)
  @@index([planId, order])
}

/// Evento_Comercial: marco imutável do Card (Req. 14). Sem rota de edição/exclusão.
model CommercialEvent {
  id                String    @id @default(uuid())
  cardId            String
  card              Card      @relation(fields: [cardId], references: [id], onDelete: Restrict)
  type              String    // RP_CONCLUDED, PLAN_CONFIRMED, CLOSED_WON, LOST, VALUE_ADJUSTED, REOPENED, CANCELLED, MEETING_HIDDEN
  occurredAt        DateTime  @default(now())
  actorId           String?
  actor             User?     @relation(fields: [actorId], references: [id], onDelete: SetNull)
  actorNameSnapshot String
  fromPhaseId       String?
  toPhaseId         String?
  valueBefore       Decimal?  @db.Decimal(12, 2)
  valueAfter        Decimal?  @db.Decimal(12, 2)
  justification     String?
  metadata          Json?
  createdAt         DateTime  @default(now())

  @@index([cardId, occurredAt])
  @@index([cardId, type])
  @@index([type, occurredAt])
}
```

**Valores e histórico (Req. 10).** O modelo guarda apenas dois valores no `Card`: o
`originalProposalValue` (congelado) e o `finalNegotiatedValue` (vigente). Cada mudança do valor negociado é
um `CommercialEvent` do tipo `VALUE_ADJUSTED` (ou o `CLOSED_WON`, no fechamento) com `valueBefore`,
`valueAfter`, `justification`, autor e data; o histórico de valores é a leitura desses eventos por `type`,
sem tabela própria (lida por `GET .../commercial`, D-46). **`CardDocumentAttachment` não tem coluna de valor**: uma versão do PDF não cria nem
altera nenhum valor financeiro (R6.7, R10.15). O evento `RP_CONCLUDED` guarda em `metadata` o
`attachmentVersion` do PDF a partir do qual a pessoa confirmou o valor original, para auditoria. **Nenhum valor textual existente é convertido** (D-50): as colunas numéricas novas começam nulas em todo Card existente e só passam a ter valor pela confirmação humana.

`onDelete: Restrict` em `CommercialEvent.card` e, na prática, a ausência de qualquer `DELETE
/api/cards/[id]` que ignore essa restrição implementam o requisito 12.11 (bloquear exclusão física de
Card com fechamento) **no próprio banco**, sem depender só da checagem da rota.

### Regras não representáveis no `schema.prisma` (SQL bruto na migração)

```sql
-- Só uma Etapa de cada tipo "único" por funil (Req. 1.6) — reforço no banco, além da validação da API.
CREATE UNIQUE INDEX "Phase_unique_stage_type_per_pipe"
  ON "Phase"("pipeId", "stageType")
  WHERE "stageType" IN ('REUNIAO_MARCADA', 'RD', 'RP', 'GANHO', 'PERDIDO');

-- GANHO/PERDIDO precisam ser finais (Req. 1.7).
ALTER TABLE "Phase" ADD CONSTRAINT "Phase_won_lost_must_be_final"
  CHECK ("stageType" NOT IN ('GANHO', 'PERDIDO') OR "isFinal" = true);

-- O documento do diagnóstico pertence a uma reunião; o PDF da proposta pertence ao Card (D-57).
ALTER TABLE "CardDocumentAttachment" ADD CONSTRAINT "CardDocumentAttachment_purpose_meeting"
  CHECK (("purpose" = 'DIAGNOSTICO' AND "meetingId" IS NOT NULL) OR ("purpose" = 'PROPOSTA' AND "meetingId" IS NULL));
```

### Migração `prisma/migrations/<AAAAMMDDHHMMSS>_fluxo_comercial/migration.sql`

O carimbo `<AAAAMMDDHHMMSS>` é a data e a hora reais da geração, posteriores a `20261205160857` (a migração `20261205160857_execucao_projetos` já existe e a comercial depende dela na ordem de aplicação; D-53). Gerada offline por `prisma migrate diff` (tabelas novas, `ALTER TABLE "Phase" ADD COLUMN "stageType" ...`,
`ALTER TABLE "Card" ADD COLUMN ...`), com o SQL acima acrescentado à mão, sem backfill de valores (D-50) e sem tocar em nenhum banco. Todas as linhas existentes de
`Phase` recebem `stageType = 'NAO_CLASSIFICADA'` pelo próprio `DEFAULT` da coluna (Req. 16.2); nenhum
`Card` ou `CardAttachment` é tocado (Req. 16.6, 16.8).

### Ordem de implantação (D-51)

1. Gerar a migração offline e revisá-la (nenhuma tarefa a aplica em desenvolvimento ou produção).
2. **Aplicar a migração aditiva** no banco de destino com `prisma migrate deploy`, pela pessoa responsável pelo deploy.
3. **Só então publicar o novo código.** O novo código exige as colunas e tabelas novas e não tolera banco sem migração.
4. Retrocesso: o código anterior continua funcionando sobre o banco já migrado, porque a migração só adiciona (Req. 16.12); não há `DROP` nem alteração de coluna existente.

### DTOs (`lib/commercial/types.ts`)

```ts
export interface CommercialEventDTO {
  id: string;
  type: string;
  occurredAt: string;
  actorName: string;
  fromPhase: string | null;
  toPhase: string | null;
  valueBefore: string | null;
  valueAfter: string | null;
  justification: string | null;
  meeting?: HiddenMeetingSnapshotDTO | null; // só em MEETING_HIDDEN
}

export interface ValueHistoryDTO {
  original: { value: string; confirmedAt: string; confirmedBy: string; fromAttachmentVersion: number | null } | null;
  current: string | null;           // Valor_Final_Negociado vigente
  entries: CommercialEventDTO[];    // CLOSED_WON e VALUE_ADJUSTED, em ordem cronológica
}

export interface ProjectPlanDTO {
  confirmed: boolean; // false = Plano_Rascunho (inclusive depois de uma Reversão, D-44)
  confirmedAt: string | null;
  generalDueDate: string | null;
  units: { unitCode: string; unitName: string; order: number; plannedSize: number | null; dueDate: string | null; source: 'MANUAL' | 'IA_SUGERIDO' }[];
}

export interface MeetingDTO {
  id: string;
  type: 'RD' | 'RP';
  scheduledAt: string | null;
  heldAt: string | null;
  notes: string | null;
  createdByName: string;
  document: { fileName: string; mimeType: string; sizeBytes: number; uploadedAt: string } | null; // sem binário (D-57)
}

/** Dados da reunião guardados no evento de ocultação (D-58); a reunião oculta nunca aparece em MeetingDTO[]. */
export interface HiddenMeetingSnapshotDTO {
  meetingId: string;
  type: 'RD' | 'RP';
  scheduledAt: string | null;
  heldAt: string | null;
  hadDocument: boolean;
}

/** Resposta de GET .../commercial (D-46): somente quem tem permissão de detalhe do Card. */
export interface CardCommercialDTO {
  events: CommercialEventDTO[];   // ordem cronológica
  valueHistory: ValueHistoryDTO;
  plan: ProjectPlanDTO | null;
  cancelled: boolean;             // Card.cancelledAt != null
  legacyWon: boolean;             // Card_Legado_em_Ganho (D-45)
  proposalVersions: { version: number; fileName: string; uploadedAt: string }[]; // só versões novas (1..20), metadados, sem binário
}

/** Sugestão transitória da IA (D-43); não é gravada pela rota de extração. A resposta da rota expõe `planSuggestions` (`PlanUnitSuggestion[]`). */
export interface PlanDraftSuggestionDTO {
  units: { unitCode: string; unitName: string; order: number; evidence: string }[]; // sem prazo e sem tamanho de equipe
}
```

## Correctness Properties

### Property 1: Compatibilidade de `NAO_CLASSIFICADA`

Para toda Etapa com `stageType = NAO_CLASSIFICADA`, `computeTransition` produz exatamente o mesmo resultado que a versão atual baseada em `phaseKind()`, para qualquer combinação de origem/destino/valores/anexo — testado por igualdade estrutural entre as duas implementações sobre entradas geradas por `fast-check`.

**Validates: Requirements 1.3**

### Property 2: `stageType` nunca é lido por nome fora da compatibilidade

Para toda Etapa com `stageType ≠ NAO_CLASSIFICADA`, renomear a Etapa (qualquer string, inclusive vazia ou em outro idioma) não altera nenhum resultado de `computeTransition`, da extração, da precificação ou dos modais.

**Validates: Requirements 1.5, 1.9**

### Property 3: Unicidade por tipo

Nenhum funil passa `validatePipeStageTypes` com duas Etapas do mesmo tipo entre `REUNIAO_MARCADA`/`RD`/`RP`/`GANHO`/`PERDIDO`, nem com uma Etapa `GANHO`/`PERDIDO` não final — reforçado pelo índice parcial e pelo `CHECK` no banco (defesa em profundidade).

**Validates: Requirements 1.6, 1.7**

### Property 4: RD e RP nunca são puláveis

Exceto a exceção documentada da precificação: para todo par origem/destino em que a origem é anterior a uma Etapa `RD` (ou `RP`) existente e o destino é posterior a ela, e o Card não tem `createdDirectlyInRp = true`, `computeTransition` nunca devolve `ready: true`.

Em funil comercial misto, a origem `NAO_CLASSIFICADA` também não pula uma RD/RP oficial (D-75).

**Validates: Requirements 5.6, 7.3**

### Property 5: Diagnóstico exigido uma vez, no lugar certo

Para um Card com `createdDirectlyInRp = true`, o requisito de diagnóstico (registro, ou documento de uma reunião RD não oculta) e de ao menos uma `CardMeeting` de tipo `RD` realizada se aplica à saída de `RP`, nunca à saída de `RD` (que não existe para esse Card); para os demais, aplica-se só à saída de `RD`. Registrar a reunião RD, o documento e o diagnóstico com o Card na RP nunca muda a Etapa do Card.

**Validates: Requirements 4.3, 4.10, 5.10, 5.11**

### Property 6: Valor original é congelado uma única vez

Para qualquer sequência de idas e vindas de um Card por `RP`, `Card.originalProposalValue` só é gravado na primeira vez que o Card sai de `RP` para uma Etapa posterior diferente de `PERDIDO`; chamadas seguintes de `moveCard` nunca o sobrescrevem. Exceção de ponto de congelamento (D-74): `PERDIDO` para `GANHO` classificado também congela o valor quando ainda está vazio (informado no corpo, com `RP_CONCLUDED`).

**Validates: Requirements 10.1, 10.10**

### Property 7: PDF obrigatório é satisfeito por qualquer versão vigente

`attachmentRequirement` é satisfeito se e somente se existir uma linha nova em `CardDocumentAttachment(purpose=PROPOSTA)`; linhas legadas de `CardAttachment` são ignoradas (D-59).

**Validates: Requirements 6.1, 6.10**

### Property 8: Nenhuma exclusão de PDF com ganho vigente

Para todo Card com `Card.cancelledAt = null` e que já tenha um `CommercialEvent` do tipo `CLOSED_WON` sem `REOPENED`/`CANCELLED` posterior, a rota de exclusão de `PROPOSTA` nunca remove uma linha.

**Validates: Requirements 6.9**

### Property 9: Idempotência da Movimentação

Repetir a mesma Movimentação (mesmo `targetPhaseId`, mesma fase atual) nunca cria um segundo `CardActivity` `PHASE_CHANGE` nem um segundo `CommercialEvent` do mesmo marco.

**Validates: Requirements 3.6, 11.2**

### Property 10: Concorrência otimista nunca perde uma escrita silenciosamente

Se duas Movimentações do mesmo Card partirem da mesma fase lida, exatamente uma é aplicada e a outra recebe uma resposta de conflito, nunca as duas aplicadas nem as duas perdidas.

**Validates: Requirements 3.5**

### Property 11: Transação é tudo ou nada com a execução

Se `createProjectFromCardPlan` lançar durante um Fechamento, nenhuma das gravações da mesma Movimentação (fase, valores, `CommercialEvent`) persiste.

**Validates: Requirements 3.3, 3.4**

### Property 12: Contagens do painel não se sobrepõem

Para qualquer conjunto de Cards e eventos, a soma de "ganhos" e "revertidos" nunca conta o mesmo Card mais de uma vez no mesmo indicador no mesmo período, e "propostas concluídas" nunca inclui um Card cuja saída da RP foi para `PERDIDO`.

**Validates: Requirements 15.2, 15.4, 15.5**

### Property 13: Reversão exige o estado certo do Projeto

`reopenCard`/`cancelCard` só têm sucesso quando o Projeto ligado ao Card (se existir) está `AGUARDANDO_ALOCACAO` ou `CANCELADO`; com `EM_ANDAMENTO` ou `CONCLUIDO`, a operação é sempre recusada, para qualquer ordem de chamadas.

**Validates: Requirements 12.3**

### Property 14: Ajuste de valor nunca altera o valor original

Para qualquer sequência de `adjustValue` aceitos, `Card.originalProposalValue` permanece igual ao valor congelado na Conclusao_da_RP.

**Validates: Requirements 10.10**

### Property 15: Conversão de valor textual é só do inequívoco

Para qualquer string, a conversão para numérico só produz um resultado quando a string é exatamente um número no formato `"1234.56"` (ponto decimal, sinal opcional); qualquer outra entrada devolve "sem conversão segura".

**Validates: Requirements 10.4, 10.14, 16.10**

### Property 16: Anexar versões do PDF nunca mexe em valores

Para qualquer sequência de anexos de `PROPOSTA` e de `DIAGNOSTICO` (inclusive com o Card em `Ganho_Vigente`), `Card.originalProposalValue`, `Card.finalNegotiatedValue` e o conjunto de `CommercialEvent` do tipo `VALUE_ADJUSTED`/`CLOSED_WON` permanecem idênticos; e cada versão anterior continua legível, com o mesmo conteúdo, no histórico.

**Validates: Requirements 6.7, 10.15**

### Property 17: O histórico do valor negociado é completo e ordenado

Para qualquer sequência de fechamento e `adjustValue` aceitos, `getValueHistory` devolve exatamente um registro por mudança, em ordem cronológica, cada um com valor anterior, valor novo, autor, data e justificativa não vazia (exceto o fechamento sem diferença); o último `valueAfter` é igual a `finalNegotiatedValue`.

**Validates: Requirements 10.5, 10.6, 10.7, 10.11**

### Property 18: Reversão devolve o plano a rascunho sem perder conteúdo

Para qualquer plano confirmado e qualquer Reabertura ou Cancelamento aceito, o plano resultante tem `confirmed = false`, `confirmedAt = null` e exatamente as mesmas unidades, ordem, tamanhos e prazos de antes; e um Fechamento seguinte é recusado até nova confirmação.

**Validates: Requirements 9.6, 9.12, 12.8**

### Property 19: Formato do diagnóstico é decidido pela assinatura do conteúdo

Para qualquer sequência de bytes, qualquer nome de arquivo e qualquer `Content-Type` informado, o Documento_do_Diagnostico de uma reunião RD é aceito se e somente se os primeiros bytes coincidem com a assinatura de PDF, JPEG, PNG ou WebP e o tamanho é no máximo 10 MB; o `mimeType` gravado depende só da assinatura, e a finalidade `PROPOSTA` aceita somente a assinatura de PDF.

**Validates: Requirements 6.2**

### Property 20: Limite de 20 versões do PDF da proposta

Para qualquer sequência de anexos de `PROPOSTA`, com ou sem anexo legado no Card, o número de versões novas guardadas nunca passa de 20 (o anexo legado não entra na contagem nem recebe número); a 21ª tentativa é recusada, e as 20 versões anteriores permanecem legíveis com o mesmo conteúdo e com versões consecutivas a partir de 1.

**Validates: Requirements 6.7, 6.10, 6.12**

### Property 21: Card legado em Ganho nunca é revertido nem contado

Para qualquer Card em GANHO sem `CLOSED_WON`, Reabertura, Cancelamento, Ajuste_de_Valor e movimento para fora de GANHO são recusados sem gravar evento, e o Card não aparece em nenhum indicador comercial.

**Validates: Requirements 12.16, 15.14**

### Property 22: Agendar ou registrar reunião nunca muda a Etapa e respeita a janela

Para qualquer tipo de reunião (`RD` ou `RP`), qualquer `Tipo_de_Etapa` do Card, qualquer valor de `createdDirectlyInRp` e qualquer par (agendada, realizada), `meetingWindow` aceita o registro se e somente se a combinação está na tabela de janelas do design (agendar com o Card em Etapa aberta anterior ou igual à do tipo; realizada só na Etapa do tipo, ou na RP para RD de Card criado direto nela), e o resultado do registro nunca contém mudança de Etapa do Card.

**Validates: Requirements 4.4, 4.10, 4.12, 4.13**

### Property 23: Ocultar reunião preserva o registro e deixa auditoria

Para qualquer `CardMeeting` (com ou sem documento) de um Card com `CLOSED_WON` e qualquer justificativa válida, a decisão de ocultação mantém inalterados todos os campos originais da reunião e o documento, marca a reunião como oculta, produz exatamente um `CommercialEvent` `MEETING_HIDDEN` com a justificativa e os dados da reunião, e a reunião deixa de contar para as exigências de Etapa e para a lista; repetir a ocultação não produz novo evento; sem `CLOSED_WON` ou com justificativa vazia, só de espaços ou maior que 1.000 caracteres, a ocultação é recusada sem efeito.

**Validates: Requirements 4.15, 4.16, 4.17, 5.1, 5.3, 14.1**

### Property 24: Autor comercial é gravado com a capacidade real

Para qualquer pessoa da sessão (inclusive gerente oficial, em cobertura ou em delegação da unidade do Card, Presidente e Vice), `buildCommercialEngineActor` devolve `id` e `name` da sessão, `capacity` igual a `COMMERCIAL_EDITOR` e `delegatedById` nulo; nunca `OFFICIAL`, `COVERAGE` ou `DELEGATION`.

**Validates: Requirements 11.13, 12.17**

## Error Handling

### Princípios

Mesmos princípios já em vigor (`lib/api.ts#errorResponse`, `ApiError`): mensagem em português, sem
detalhe técnico; `422` para regra de negócio não atendida (mantendo `PHASE_GATE_VALIDATION_FAILED` para
a Movimentação); `403` sem revelar dados do Card; `409` para conflito de concorrência; `413`/`415` já
existentes para upload reaproveitados pela nova rota por `purpose`.

### Ajuste em `POST /api/cards` e `app/api/tools/pricing/route.ts` (Req. 1.8, 3.7, 3.11, 4.7; D-62 a D-64)

"Funil classificado" é o funil cujas Etapas têm `stageType ≠ NAO_CLASSIFICADA`; "funil legado" só tem Etapas `NAO_CLASSIFICADA` (Req. 1.3, 1.4, 16.3). "Funil misto" tem Etapas dos dois tipos e, na precificação, segue a regra do classificado (D-64, resolve L-7); `classifyPipe` (`lib/stage-type.ts`) devolve `LEGADO`, `CLASSIFICADO` ou `MISTO`.

- **`POST /api/cards`**: a Etapa de destino é recusada (422, mensagem em português) somente se `stageType === 'GANHO'`. `NAO_CLASSIFICADA` (inclusive de nome "Ganho" ou `isFinal`) e `PERDIDO` seguem aceitas; nada é decidido pelo nome.
- **Precificação, funil classificado com `RP`**: cria o Card na RP e grava `createdDirectlyInRp = true`.
- **Precificação, funil classificado ou misto sem `RP`** (D-64): 422 `NO_RP_STAGE` antes de qualquer gravação (nenhum Card, valor de campo ou `PricingProposal` criado pela chamada), com mensagem que orienta configurar a RP. Não há fallback para a primeira Etapa. A interface exibe a orientação, mantém a opção de salvar só a precificação e leva quem tem permissão (`canEditUnit` da unidade do funil, a mesma da rota de classificação) à configuração existente do funil para tentar de novo.
- **Precificação, funil misto com `RP`**: cria na RP oficial, `createdDirectlyInRp = true`; a coluna legada "Proposta" é ignorada.
- **Precificação, funil legado** (todas `NAO_CLASSIFICADA`): comportamento atual (Etapa de nome "proposta" ou a primeira), sem `createdDirectlyInRp`. A busca por nome só existe aqui.

### Tabela de falhas

| Situação | Resposta | Origem |
|---|---|---|
| Pular `RD` ou `RP` (sem a exceção da precificação) | 422 `PHASE_GATE_VALIDATION_FAILED` | Req. 5.6, 7.3 |
| Saída de `RD`/`RP` sem diagnóstico/PDF/plano/valor | 422 `PHASE_GATE_VALIDATION_FAILED` (lista de pendências) | Req. 4-10 |
| `POST /api/cards` com Etapa de destino `stageType === 'GANHO'` | 422 com mensagem em português, sem campo `code` (`ApiError(422, mensagem)` em `app/api/cards/route.ts` e, como defesa, em `pricing/route.ts`) | Req. 3.11, D-63 |
| Precificação em funil classificado ou misto sem Etapa `RP` | 422 `NO_RP_STAGE` antes de qualquer gravação, orientando configurar a RP (checado antes da recusa de GANHO) | Req. 3.11, D-62 |
| Criação direta em Etapa `NAO_CLASSIFICADA` (inclusive "Ganho" ou final) ou `PERDIDO` | Aceita (sem erro) | Req. 3.11, 4.7, D-63 |
| Movimentação (simulação ou real) de Etapa classificada, inclusive OUTRA, para Etapa `NAO_CLASSIFICADA` no funil comercial | 422 `UNCLASSIFIED_TARGET_STAGE` com `canClassify`, sem gravação; em funil operacional é aceita pelas regras normais | Req. 3.12, D-66 |
| Reabertura com Etapa de destino `NAO_CLASSIFICADA` no funil comercial | 422 `UNCLASSIFIED_TARGET_STAGE` (com `canClassify`) antes de qualquer gravação: sem evento, atividade, mudança de Etapa/`cancelledAt`/plano nem cancelamento de Projeto | Req. 12.18, D-65 |
| Duas Movimentações simultâneas do mesmo Card | 409 `CONCURRENT_MODIFICATION` | Req. 3.5 |
| `PATCH /api/cards/[id]` tentando alterar valor/data de Card já fechado | 409 `USE_VALUE_ADJUSTMENT_ROUTE` | Req. 3.8 |
| Anexo fora da Etapa aceita | 400 com a Etapa aceita no texto | Req. 6.6 |
| Anexo com finalidade diferente de `PROPOSTA` em `attachment/[purpose]` | 400 `UNKNOWN_ATTACHMENT_PURPOSE` (o documento do diagnóstico é anexado à reunião) | Req. 6.1 |
| Exclusão de `PROPOSTA` com ganho vigente | 409 `PROPOSAL_LOCKED` | Req. 6.9 |
| Ajuste de valor com Projeto `CONCLUIDO` | 422 `PROJECT_ALREADY_COMPLETED` | Req. 10.9 |
| Justificativa vazia (ajuste, reabertura, cancelamento, perda, ocultação de reunião) | 400 `BLANK_REQUIRED_TEXT` | Req. 4.16, 10.8, 12.2 |
| Fechamento, reversão ou ocultação com a hierarquia indisponível (falha de leitura), inclusive Presidência e Vice | 503 `ORG_UNAVAILABLE`, sem recorrer às permissões antigas | Req. 13.1, 13.3 |
| Reabrir/cancelar com Projeto `EM_ANDAMENTO`/`CONCLUIDO` | 422 `PROJECT_NOT_REVERSIBLE` | Req. 12.3 |
| Confirmar plano sem unidades, com unidade ou posição repetida, ou sem prazo (geral ou de unidade) e tamanho da equipe | 400 `INVALID_PROJECT_PLAN` | Req. 9.3, 9.4, 9.5 |
| Pessoa sem o papel da Diretoria tentando confirmar o plano | 403 | Req. 9.9, 13.5 |
| Exclusão física de Card com `CommercialEvent` | 409 (bloqueado também pelo `onDelete: Restrict`) | Req. 12.11 |
| 21ª versão nova do PDF da proposta (o anexo legado não conta) | 422 `PROPOSAL_VERSION_LIMIT` (mensagem informa o limite de 20) | Req. 6.12 |
| Arquivo do diagnóstico com assinatura fora de PDF/JPEG/PNG/WebP, ou acima de 10 MB | 415 `UNSUPPORTED_FILE_TYPE` com a lista de formatos aceitos / 413 `FILE_TOO_LARGE` | Req. 6.2 |
| Documento do diagnóstico em reunião de tipo RP, em reunião oculta ou em Etapa que não aceita | 422 `MEETING_DOCUMENT_NOT_ALLOWED` com a condição aceita no texto | Req. 6.6 |
| Substituir ou remover o documento de uma reunião de Card fechado (ganho vigente, cancelado ou legado em GANHO), de reunião de rodada encerrada depois de Reabrir ou de reunião oculta | 409 `MEETING_DOCUMENT_LOCKED` (orienta ocultar a reunião; documento e `CardActivity` inalterados) | Req. 6.5, 6.8, D-73 |
| Excluir fisicamente uma reunião de Card com fechamento, ou de rodada encerrada depois de Reabrir | 409 `MEETING_USE_HIDE` (orienta ocultar com justificativa) | Req. 4.11, D-71 |
| Editar (`PATCH`) reunião de rodada encerrada em Card reaberto | 409 `MEETING_CLOSED_ROUND` | Req. 4.11, D-71 |
| Editar (`PATCH`) reunião de Card fechado (ganho vigente, cancelado ou legado em GANHO) | 409 sem `code` | Req. 4.11, D-71 |
| Registrar reunião em Card fechado | 422 `MEETING_OUT_OF_WINDOW` ou 409 `MEETING_CARD_CLOSED` | Req. 4.13, D-71 |
| Extração por IA com o Card em Etapa `NAO_CLASSIFICADA` (mesmo chamada "Proposta") | 422 `STAGE_NOT_CLASSIFIED_RP` com `canClassify` e orientação, antes de reservar cota e gravar `CardActivity`; Etapa classificada que não é RP: 400 | Req. 8.2, 8.15, D-70 |
| Ocultar reunião de Card sem fechamento | 422 `MEETING_HIDE_NOT_ALLOWED` (antes do Fechamento, a reunião pode ser excluída) | Req. 4.16 |
| Ocultar reunião com justificativa vazia, só de espaços ou acima de 1.000 caracteres | 400 `BLANK_REQUIRED_TEXT` / 400 de tamanho | Req. 4.16 |
| Card em GANHO sem fechamento (legado): reabrir, cancelar ou mover | 409 `LEGACY_WON_CARD`; ajustar o valor: 422 `LEGACY_WON_CARD`, com ou sem Evento_Comercial (o legado é, por definição, `GANHO` sem `CLOSED_WON`) | Req. 12.16 |
| `PERDIDO` para `GANHO` com alguma validação de fechamento falhando | 422 `PHASE_GATE_VALIDATION_FAILED`; o Card permanece em `PERDIDO`, sem gravação parcial | Req. 11.14, D-74 |
| Reunião com data inexistente ou horário fora de `HH:MM` | 400 `INVALID_MEETING_DATETIME` | Req. 4.5 |
| Reunião agendada ou realizada em Etapa fora da janela de `meetingWindow` | 422 `MEETING_OUT_OF_WINDOW` com a Etapa aceita no texto | Req. 4.4, 4.10, 4.13 |
| Primeira saída da RP sem valor original informado | 422 `PHASE_GATE_VALIDATION_FAILED` (pendência `originalProposalValue`) | Req. 7.9 |
| Fechamento sem plano confirmado (inclui `NO_CONFIRMED_PLAN` da execução) | 422 `PHASE_GATE_VALIDATION_FAILED` | Req. 9.6 |
| Leitura de `GET .../commercial` sem permissão de detalhe | 403, sem revelar dados do Card | Req. 14.8 |

## Testing Strategy

### Ferramentas

Vitest 2.1.8 + `fast-check` 3.23.2; `tests/setup/no-network.ts`; integração só com `RUN_DB_TESTS=1`/
`npm run test:int` em banco `*_test`, com `assertTestDatabase`.

### Organização

```
tests/funnel/
  stage-type.test.ts              # suggestStageType, validatePipeStageTypes
  transition-flow.test.ts         # já existe: estende com os novos requisitos (reunião, RD/RP, plano, valor)
  diagnostic-gate.test.ts         # já existe: casos de createdDirectlyInRp
  attachment.test.ts              # já existe: estende para purpose/versão
  commercial-events.test.ts       # novo: idempotência, concorrência otimista, congelamento de valor
  value-adjustment.test.ts        # novo
  meetings.test.ts                # novo: Reuniao_Registrada, janelas, ocultação, Card criado direto na RP
  attachment-signatures.test.ts   # novo: PDF/JPEG/PNG/WebP por assinatura, limite de 20 versões novas (sem o anexo legado)
  engine-actor.test.ts            # novo: capacidade COMMERCIAL_EDITOR (depende da tarefa 12.1 da execução)
  reopen-cancel.test.ts           # novo: inclui o cruzamento com o estado do Projeto (dublê do módulo de execução)
tests/dashboards/
  commercial-metrics.test.ts      # novo: ganhos/revertidos/perdidos/propostas
tests/access/
  matrix.test.ts                  # acrescenta as novas rotas
```

### Testes de propriedade (fast-check)

Cobrem as Properties 1 a 10, 12 a 24 (a 11 é só de integração): comparação de `computeTransition` antigo vs. novo sobre
entradas geradas; sequências aleatórias de Movimentações válidas/inválidas por `RD`/`RP`; strings
aleatórias para a conversão de valor.

### Testes unitários (exemplos e bordas)

- `computeTransition` com funil só `NAO_CLASSIFICADA` (igual ao comportamento atual, caso a caso dos
  testes já existentes de `diagnostic-gate.test.ts`/`transition-flow.test.ts`).
- Card criado por precificação (`createdDirectlyInRp = true`) sem `RD` no funil: diagnóstico exigido na
  saída de `RP`.
- `CardDocumentAttachment`: upload de versão 1 e 2 de `PROPOSTA`, leitura da "versão atual"; anexo legado não é lido
  sem número; documento do diagnóstico enviado e substituído em uma reunião RD antes do Fechamento, recusado em
  reunião RP, em reunião oculta e (substituir/remover) depois do Fechamento; tentativa de excluir `PROPOSTA` com
  ganho vigente (409).
- `moveCard` com Card já em `GANHO` repetindo o mesmo destino (sem novo evento).

### Testes de integração (Postgres, `RUN_DB_TESTS=1`)

- Fluxo completo: Reunião → RD (diagnóstico) → RP (PDF + plano confirmado) → GANHO (valor, confirmação) →
  verifica `CommercialEvent`, `Card.originalProposalValue`/`finalNegotiatedValue` e a criação do `Project`
  (chamando o repositório real da Spec de execução).
- Dois clientes HTTP simulados movendo o mesmo Card ao mesmo tempo (conflito 409).
- Migração aplicada sobre um banco com Cards/Etapas/anexos pré-existentes: nenhuma linha de
  `CardAttachment` muda; `Phase.stageType` de todas vem `NAO_CLASSIFICADA`.

### Testes de componentes (jsdom) e acessibilidade

- `PhaseTransitionModal` com as novas seções: foco preso, `role="alert"` nas pendências, navegação por
  teclado no `ProjectPlanEditor` (arrastar com teclado via `components/ui` existente, se houver, ou
  botões "mover para cima/baixo" como alternativa acessível).
- Guarda de design (`tests/ui/design-guard.test.ts`) continua passando: sem `<input>` cru, sem cor fixa
  fora dos tokens.

### Critério de entrega

`npm run build` e `npm test` passando; `npm run test:int` passando num banco `*_test`, incluindo o teste
de migração sobre dados pré-existentes, antes de abrir o PR. Nenhuma migração aplicada a banco de
desenvolvimento ou produção nesta etapa de design.
