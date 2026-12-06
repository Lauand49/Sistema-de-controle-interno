# Implementation Plan: Fluxo comercial do funil de vendas e indicadores de vendas

## Overview

Implementação incremental em TypeScript (Next.js 14 App Router + Prisma/Postgres), seguindo o `design.md` e o `requirements.md` desta Spec como fonte de verdade. Ordem pensada para reduzir retrabalho: branch e linha de base → módulos puros (tipo de etapa, valores, validadores, regras de passagem, motor de decisão comercial) → modelo de dados e migração → permissões → repositórios e serviço → rotas → painel de Negócios → interface → testes de integração → documentação e verificações.

Escopo: somente a Spec `fluxo-comercial-funil-dashboard`. **Não há tarefa para a Spec `execucao-projetos` nem alteração em `lib/execucao/*`.** O contrato com a execução é cumprido por esta Spec assim:

- fornece as implementações reais das portas de `lib/execucao/ports.ts` (`PlanReader`, `CardValueReader`, `ProposalPdfReader`) sobre `CardProjectPlan`/`CardProjectPlanUnit` confirmados, `Card.finalNegotiatedValue` e a versão atual do PDF da proposta (tarefa 6.5);
- chama `createProjectFromCardPlan(tx, { plans }, cardId, closedBy, now?)` (de `lib/execucao/repository.ts`) **dentro da transação do Fechamento** (tarefa 6.7; D-52), com `closedBy` montado por `buildCommercialEngineActor` (capacidade `COMMERCIAL_EDITOR`, tarefa 6.13; D-61);
- chama `cancelProjectByCommercialReversal(tx, projectId, actor, now?)` na Reabertura e no Cancelamento comerciais com o Projeto `AGUARDANDO_ALOCACAO` (o `projectId` é lido do Projeto não cancelado do Card), com `actor` montado pelo mesmo `buildCommercialEngineActor`, e mapeia a recusa do módulo de execução com `EM_ANDAMENTO` ou `CONCLUIDO` (tarefa 6.6; D-52, D-61).

A troca das portas provisórias de `lib/execucao/route-deps.ts` pelas reais pertence ao dono da Spec de execução; fica registrada como dependência nas Notes (D-1). O quarto valor de capacidade `COMMERCIAL_EDITOR` pertence à Spec de execução (D-51); sua tarefa 12.1 foi concluída e a tarefa 6.13 desta Spec também foi concluída.

Convenções:
- Branch própria `etapa-10-fluxo-comercial` (nome sugerido, a confirmar); nenhum commit direto em `main` nem nas branches `etapa-*` existentes; commits `[kiro] T<n>: ...`.
- Testes novos em `tests/commercial/` (unitários `{modulo}.test.ts`; cada propriedade do design em arquivo próprio `{modulo}.p{N}.property.test.ts`, com `fc.assert(..., { numRuns: 100 })` e o comentário `Feature: fluxo-comercial-funil-dashboard, Property N`). Geradores e dublês em `tests/commercial/support/` (um arquivo por área, para evitar conflitos entre tarefas paralelas). Testes de componentes com `// @vitest-environment jsdom` na primeira linha. `npm test` roda offline (sem rede e sem chaves).
- Testes de ACESSO (matriz de personas por rota) em arquivos próprios em `tests/access/commercial-*.test.ts`, sem editar `tests/access/matrix.test.ts`. Personas mínimas: sem sessão, pendente, inativo, Presidente, Vice, titular do Papel_Diretoria_de_Projetos, gerente de Negócios, assessor de Negócios (membro com `canEditUnit`), membro de outra unidade e pessoa sem vínculo.
- Testes de ROTAS (erros e validações) em `tests/commercial/routes-errors-*.test.ts` com serviço simulado: cada linha da tabela de falhas do design devolve mensagem em português, sem detalhe técnico.
- Testes de integração com banco só em `tests/commercial/integration/*.int.test.ts`, com `assertTestDatabase()` no `beforeAll`, rodados somente com `npm run test:int` e `TEST_DATABASE_URL` de banco terminado em `_test`. Nunca `RUN_DB_TESTS=1 npm test`, nunca `scitec_dev` nem produção.
- **NENHUMA tarefa aplica migração em desenvolvimento ou produção, apaga dados, roda seed ou `prisma migrate reset`.** A migração é ADITIVA, gerada offline por `prisma migrate diff`, com o carimbo formado pela data e hora reais da geração, posteriores a `20261205160857` (a migração `20261205160857_execucao_projetos` já existe; D-53); não se escreve aqui um valor de carimbo. Ela só é aplicada em `scitec_test` pelos testes de integração. **Ordem de implantação (D-51):** a migração é aplicada ANTES de publicar o novo código, pela pessoa responsável pelo deploy; nenhuma tarefa a aplica em desenvolvimento ou produção. Preservar os índices parciais do `schema.prisma`; `CardAttachment` não é alterada nem perde linhas.
- Toda rota nova: `runtime = 'nodejs'`, `dynamic = 'force-dynamic'`, `withAuth`; permissão decidida por funções de `lib/permissions.ts` (fonte única) com carga escopada por ação (`withUnitOrg`/`loadActorOrgForUnits`, `projectAuthority: true` onde o papel da Diretoria é exigido); falha fechada 503 `ORG_UNAVAILABLE` para todos, sem cache de autorização; a UI nunca é autoridade (D-38 e D-50 da Spec de execução); autor sempre da sessão; mensagens em português sem detalhe técnico.
- UI nova usa `components/ui`, tokens do Tailwind e `lucide-react` (guia `docs/DESIGN.md`); sem emoji como ícone, sem cor fixa fora dos tokens, temas claro e escuro; guarda `tests/ui/design-guard.test.ts` continua passando.
- PDFs e anexos seguem o padrão existente (`CardAttachment`, `app/api/cards/[id]/attachment`: validação da assinatura do conteúdo real, limite de 10 MB, cabeçalhos de download `nosniff`/`Cache-Control: private, no-store`, `CardActivity` por evento); nada é armazenado fora desse padrão.
- Dados de teste existentes: nenhuma tarefa cria Evento_Comercial, Projeto ou plano retroativo, nem reclassifica, move, converte valores textuais ou apaga Cards (D-16, D-26, D-45, D-50, R16.5, R16.8); a limpeza dos dados de teste fica fora desta Spec e **não** tem tarefa.
- Se surgir dúvida de produto durante a implementação, parar e perguntar; os bloqueios B-1 a B-8 e as lacunas L-1 a L-4 foram resolvidos pelas decisões D-41 a D-61; L-5 é operacional e L-6 aguarda decisão sobre sincronização dos campos de reunião, conforme Notes.

## Tasks

- [ ] 1. Branch e linha de base
  - [ ] 1.1 Criar a branch e registrar a linha de base verde
    - Criar `etapa-10-fluxo-comercial` a partir da branch que contém `etapa-9-execucao-projetos` (`git switch -c ...`); nenhum commit direto em `main` nem em `etapa-*` existentes
    - Rodar `npm test`, `npx tsc --noEmit` e `npm run build` para registrar a linha de base antes de alterar código
    - Confirmar por leitura (sem editar) que `lib/execucao/ports.ts` e as funções `createProjectFromCardPlan` e `cancelProjectByCommercialReversal` de `lib/execucao/repository.ts` existem, e anotar as assinaturas reais: `createProjectFromCardPlan(tx, { plans }, cardId, closedBy, now?)` e `cancelProjectByCommercialReversal(tx, projectId, actor, now?)` (D-52; o design já usa essas assinaturas)
    - Não rodar `prisma migrate dev/reset`, seed nem testes de integração contra `scitec_dev` ou produção (AGENTS.md)
    - _Requirements: 16.1, 18.7_
  - [ ] 1.2 Preservar o oráculo do comportamento atual do gate
    - Criar `tests/funnel/support/legacy-funnel-gate.ts` com uma cópia **autônoma** (sem importar `lib/funnel-gate.ts` nem `lib/validations.ts`) de `phaseKind`, `computeTransition` e das funções de diagnóstico de que ele depende, extraída do estado atual do repositório (`git show HEAD:lib/funnel-gate.ts` e `HEAD:lib/validations.ts`), antes de qualquer reescrita
    - Serve só de oráculo para a Property 1 e para os testes de compatibilidade; não é importado por código de produção
    - _Requirements: 1.3, 4.7, 5.9, 7.8_

- [ ] 2. Módulos puros e configuração
  - [ ] 2.1 Implementar `lib/stage-type.ts` (puro e isomórfico)
    - `STAGE_TYPES`, `StageType`, `UNIQUE_STAGE_TYPES`, `suggestStageType(phaseName)` (só para a ação de classificação; nunca chamada pela Movimentação) e `validatePipeStageTypes(phases)` (unicidade por tipo único e GANHO/PERDIDO obrigatoriamente `isFinal`), conforme o design; reaproveitar `normalizePhaseName` de `lib/validations.ts` sem alterá-lo
    - Mensagens de erro em português
    - _Requirements: 1.1, 1.2, 1.5, 1.6, 1.7, 16.3, 16.4_
  - [ ] 2.2 Criar a configuração comercial por dados em `lib/commercial/config.ts`
    - Código da unidade de vendas (hoje `NEGOCIOS`), rótulos neutros por `StageType` (ex.: "Reunião de diagnóstico" para RD), tipos padrão do funil inicial da SciTec, nomes dos campos de agendamento da reunião marcada (`meeting_date`, `meeting_time`, F-4), do registro do diagnóstico (`diagnostic_conclusions`) e dos valores, tipos de reunião (`RD`, `RP`), rótulos de reunião ("Marcada", "Realizada", "Ocultar reunião"), formatos aceitos do Documento_do_Diagnostico (D-42, D-57), limite de 20 versões novas do PDF da proposta (D-47, D-59) e limite de justificativa (1.000 caracteres), no padrão de `lib/navigation/config.ts`; nenhum "RD", "RP", "Diagnóstico" ou "Proposta" fixo em componente ou regra
    - Reuniões RD e RP não usam campos de `CardFieldValue`: são registros `CardMeeting` (D-41; resolve o bloqueio B-1); a "Reunião marcada" é o agendamento da primeira reunião RD (D-55)
    - _Requirements: 1.10, 4.9, 6.12, 17.1, 17.2, 17.3, 17.6_
  - [ ] 2.3 Definir tipos e DTOs em `lib/commercial/types.ts`
    - `CommercialEventType` (`RP_CONCLUDED`, `PLAN_CONFIRMED`, `CLOSED_WON`, `LOST`, `VALUE_ADJUSTED`, `REOPENED`, `CANCELLED`, `MEETING_HIDDEN`), `CommercialEventDTO` (com `meeting` opcional), `HiddenMeetingSnapshotDTO`, `ValueHistoryDTO`, `ProjectPlanDTO`, `MeetingDTO` (com `document` sem binário), `CardCommercialDTO` (histórico comercial, `ValueHistoryDTO`, plano, marca de cancelado, marca `legacyWon` e versões novas do PDF; anexos legados não entram no DTO, D-59), `PlanDraftSuggestionDTO` (unidades existentes com `evidence`, sem prazo e sem tamanho de equipe, D-43), `CardGateFacts` (fatos do Card lidos do banco para o gate: valores de campos, existência de ao menos uma versão nova do PDF da proposta, plano confirmado, valor original congelado, valor final, `createdDirectlyInRp`, lista de `meetings` não ocultas com `type`, `scheduledAt`, `heldAt` e `hasDocument`, estado de ganho vigente e `legacyWon`) e funções puras `serializeEventMetadata`/`parseEventMetadata` (JSON)
    - Sem Prisma, sem Node, sem `server-only`; DTOs sem conteúdo binário e sem valores de campos de terceiros
    - _Requirements: 4.9, 8.13, 14.1, 14.4, 14.8, 18.2, 18.6_
  - [ ] 2.4 Implementar `lib/commercial/money.ts` (puro)
    - Conversão texto → decimal só para o formato inequívoco `"1234.56"` (ponto decimal, sinal opcional; qualquer outra entrada devolve "sem conversão segura"), usada para valores novos informados por pessoas e **nunca** para converter valores textuais existentes (D-50), formatação para exibição em reais, validação "número maior que zero com duas casas", diferença absoluta e percentual entre valor original e final (aritmética decimal sem `float`)
    - _Requirements: 3.9, 10.2, 10.3, 10.4, 10.5, 10.14, 16.10_
  - [ ] 2.5 Implementar `lib/commercial/validators.ts` (puro)
    - Justificativa (texto vazio ou só de espaços recusado; máximo de 1.000 caracteres), data `AAAA-MM-DD` existente no calendário, horário `HH:MM`, e validação de campos `CURRENCY`/`DATE`
    - Mensagens em português; sem dependência de rede
    - _Requirements: 3.9, 3.10, 4.5, 10.8, 12.2, 14.7_
  - [ ] 2.6 Implementar `lib/commercial/meetings.ts` (puro)
    - Funções puras sobre `CardMeeting` (D-41): converter data e hora locais (America/Sao_Paulo) em instante e voltar (round-trip), validar data e horário com `validators.ts`, `hasHeldMeeting(meetings, type)` (só conta reunião não oculta com `heldAt`; reunião só marcada não atende), `hasScheduledMeeting(meetings, type)` (só conta reunião não oculta com `scheduledAt`; usada na saída de REUNIAO_MARCADA, D-55), `hasDiagnosticDocument(meetings)` (alguma reunião RD não oculta com `hasDocument`, D-57), `meetingWindow(stageType, createdDirectlyInRp, type, { scheduled, held })` (aceita ou recusa com a Etapa aceita no texto, conforme a tabela do design: agendar em Etapa aberta anterior ou igual à do tipo, realizada só na Etapa do tipo, RD também na RP criada direto; o resultado nunca altera a Etapa do Card, D-56) e `decideHideMeeting(meeting, cardHasClosing, justification)` (devolve os marcadores de ocultação e os dados do `MEETING_HIDDEN`, sem tocar nos campos originais; recusa sem fechamento ou com justificativa vazia ou acima de 1.000 caracteres; idempotente se já oculta, D-58)
    - Resolve o bloqueio B-1; os campos `meeting_date`/`meeting_time` continuam no funil padrão e não são lidos pelo gate das Etapas classificadas (D-55; ver lacuna L-6)
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.9, 4.10, 4.12, 4.13, 4.15, 4.16, 4.17, 5.3_
  - [ ] 2.7 Criar os esquemas `zod` de entrada em `lib/commercial/validations.ts`
    - Corpos das rotas: movimentação (`dryRun`, valores de campos, motivo da perda, `originalProposalValue` informado na primeira conclusão da RP, valor final negociado, justificativa, etapa de reabertura), anexo da proposta (`purpose = PROPOSTA`), reunião (`type`, data e hora marcadas, data e hora realizadas, anotações), ocultação de reunião (`justification`), plano do projeto (quantidade de pessoas e prazo por unidade opcionais no rascunho e obrigatórios na confirmação), ajuste de valor, reabertura, cancelamento e classificação de etapa; textos em branco → 400 `BLANK_REQUIRED_TEXT`; sem campo de identificador de usuário (o autor vem da sessão)
    - Arquivo escrito só por esta tarefa; as rotas apenas importam
    - _Requirements: 3.1, 3.9, 3.10, 4.9, 7.9, 9.2, 10.8, 12.2, 13.2, 14.7_
  - [ ] 2.8 Escrever testes unitários de `lib/stage-type.ts`
    - `tests/commercial/stage-type.test.ts`: `suggestStageType` ("Diagnóstico" → RD, "Proposta" → RP, "Reunião marcada", "Fechado/Ganho", "Perdido", nome sem correspondência → `NAO_CLASSIFICADA`); `validatePipeStageTypes` com repetição de tipo, GANHO/PERDIDO não final e funil sem RD (aceito)
    - _Requirements: 1.6, 1.7, 16.3, 16.4, 17.5_
  - [ ] 2.9 Escrever property test: Unicidade por tipo
    - `tests/commercial/stage-type.p3.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário `Feature: fluxo-comercial-funil-dashboard, Property 3`
    - **Property 3: Unicidade por tipo**
    - **Validates: Requirements 1.6, 1.7**
  - [ ] 2.10 Escrever testes unitários de `money.ts`
    - `tests/commercial/money.test.ts`: `"1234.56"` converte; `"1.234,56"`, `"12,5"`, `"R$ 10"`, vazio e `"abc"` não convertem; zero e negativo recusados no Fechamento; diferença absoluta e percentual com original diferente do final
    - _Requirements: 10.2, 10.4, 10.5, 10.14, 16.10_
  - [ ] 2.11 Escrever property test: Conversão de valor textual é só do inequívoco
    - `tests/commercial/money.p15.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário `Feature: fluxo-comercial-funil-dashboard, Property 15`
    - Incluir o round-trip: valor válido convertido e formatado volta ao mesmo número
    - **Property 15: Conversão de valor textual é só do inequívoco**
    - **Validates: Requirements 10.4, 16.10**
  - [ ] 2.12 Escrever testes unitários de `validators.ts`
    - `tests/commercial/validators.test.ts`: 29/02 em ano bissexto e não bissexto, `31/04`, `24:00`, `9:5`, justificativa de 1.000 e 1.001 caracteres, só espaços, tabulação e quebra de linha
    - _Requirements: 3.9, 3.10, 4.5, 14.7_
  - [ ] 2.13 Escrever testes de round-trip do `metadata` do Evento_Comercial
    - `tests/commercial/metadata.test.ts`: `parseEventMetadata(serializeEventMetadata(x))` equivalente a `x` para `attachmentVersion`, valores, justificativa com acentos e caracteres especiais; entrada corrompida devolve erro tratado
    - _Requirements: 14.1, 18.6_
  - [ ] 2.14 Escrever testes unitários de `meetings.ts`
    - `tests/commercial/meetings.test.ts`: reunião só marcada não atende a saída; uma e várias reuniões realizadas de tipo RD e de tipo RP; data inexistente e horário inválido recusados; round-trip data/hora local → instante → data/hora local; tipo `RD` realizado aceito com o Card em RD e em RP criado direto, recusado com o Card em RP não criado direto; tipo `RP` realizado recusado com o Card em RD; agendar a RD com o Card em REUNIAO_MARCADA e a RP com o Card em RD aceito sem mudar a Etapa; agendar com o Card em Etapa posterior ou final recusado com a Etapa aceita; `hasScheduledMeeting` e `hasDiagnosticDocument` ignoram reunião oculta; `decideHideMeeting` recusa sem fechamento, justificativa vazia ou só de espaços e acima de 1.000 caracteres, e é idempotente
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.9, 4.10, 4.12, 4.13, 4.15, 4.16, 4.17_
  - [ ] 2.15 Escrever property test: Agendar ou registrar reunião nunca muda a Etapa e respeita a janela
    - `tests/commercial/meetings.p22.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário `Feature: fluxo-comercial-funil-dashboard, Property 22`; todas as combinações de tipo, Tipo_de_Etapa, `createdDirectlyInRp` e agendada/realizada
    - **Property 22: Agendar ou registrar reunião nunca muda a Etapa e respeita a janela**
    - **Validates: Requirements 4.4, 4.10, 4.12, 4.13**
  - [ ] 2.16 Escrever property test: Ocultar reunião preserva o registro e deixa auditoria
    - `tests/commercial/meetings.p23.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário `Feature: fluxo-comercial-funil-dashboard, Property 23`; reuniões com e sem documento, justificativas válidas e inválidas, ocultação repetida
    - **Property 23: Ocultar reunião preserva o registro e deixa auditoria**
    - **Validates: Requirements 4.15, 4.16, 4.17, 5.1, 5.3, 14.1**
- [ ] 3. Regras de passagem, anexos e motor de decisão comercial (sem banco)
  - [ ] 3.1 Reescrever `lib/funnel-gate.ts` por Tipo_de_Etapa
    - `FlowPhase` ganha `stageType`; `effectiveKind` usa `phaseKind(nome)` **somente** para `NAO_CLASSIFICADA` (comportamento atual preservado) e o mapeamento 1:1 por tipo nas demais, sem olhar o nome
    - Requisitos novos computados a partir de `CardGateFacts` (sem I/O): reunião marcada (ao menos uma `CardMeeting` de tipo RD não oculta com `scheduledAt` na saída de REUNIAO_MARCADA, D-55; os campos `meeting_date`/`meeting_time` deixam de ser lidos pelo gate das Etapas classificadas), ao menos uma `CardMeeting` de tipo RD realizada na saída da RD e de tipo RP realizada na saída da RP (D-41), saída de RD (registro do diagnóstico não vazio ou documento de uma reunião RD não oculta, D-57), saída de RP (PDF atual, valor original informado na primeira conclusão da RP quando ainda não congelado (D-49), plano confirmado e valor final para GANHO, campos obrigatórios da RP), impedimento de pular RD e RP (exceto Card `createdDirectlyInRp`, cujo diagnóstico e reunião RD realizada passam a ser exigidos na saída da RP, lidos de `facts.meetings` sem alterar o cálculo dos campos das etapas puladas), dispensa para PERDIDO e para trás; `ready` é a conjunção de todos os itens, mantendo a forma de resposta 422 `PHASE_GATE_VALIDATION_FAILED` com a lista de pendências
    - Etapa de tipo `OUTRA` e funil sem RD ou sem RP não geram erro (R17.5)
    - _Requirements: 1.3, 1.4, 1.5, 1.9, 3.1, 3.2, 3.7, 4.1, 4.2, 4.3, 4.6, 4.7, 4.10, 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.9, 5.10, 7.1, 7.2, 7.3, 7.4, 7.5, 7.7, 7.8, 7.9, 9.6, 10.2, 17.5_
  - [ ] 3.2 Estender `lib/card-attachment.ts` para finalidade e versão
    - Finalidades `PROPOSTA` e `DIAGNOSTICO`; identificação do formato pela **assinatura do conteúdo** (PDF `%PDF-`; JPEG `FF D8 FF`; PNG `89 50 4E 47 0D 0A 1A 0A`; WebP `RIFF` + `WEBP` nos bytes 8–11), ignorando extensão e `Content-Type` do cliente, com `mimeType` derivado da assinatura (D-42); limite de 10 MB por arquivo; `PROPOSTA` aceita só PDF e o documento do diagnóstico aceita PDF, JPG/JPEG, PNG e WebP; decisão pura "qual Etapa aceita a proposta" por Tipo_de_Etapa (proposta em RP ou Ganho_Vigente); a decisão "quando um documento do diagnóstico é aceito" depende da reunião (RD não oculta, Etapa do Card em REUNIAO_MARCADA ou RD, ou RP quando o Card nasceu nela; recusa para reunião RP ou oculta, D-57), calculada em `meetings.ts` e apenas consumida aqui; `isProposalPhaseName` deixa de ser consultada para etapas classificadas e é mantida só para `NAO_CLASSIFICADA`; mensagem de recusa informa a Etapa aceita e, para formato inválido, a lista de formatos aceitos
    - Resolve o bloqueio B-2 (D-42)
    - _Requirements: 1.8, 6.1, 6.2, 6.4, 6.5, 6.6, 6.10_
  - [ ] 3.3 Ajustar `lib/funnel-template.ts` para o tipo de etapa
    - Substituir o uso de `phaseKind` por `StageType` nas etapas classificadas e garantir no modelo padrão o campo "Conclusão do diagnóstico" (`diagnostic_conclusions`), completando funis existentes sem duplicar (`aliases`, `missingTemplateFields`); nomes vindos de `lib/commercial/config.ts`
    - Não acrescentar campos de data e hora realizadas de RD/RP ao modelo: as reuniões RD e RP são registros `CardMeeting` (D-41; resolve o bloqueio B-1); os campos `meeting_date`/`meeting_time` da Reunião marcada permanecem como estão
    - _Requirements: 1.8, 1.10, 4.7, 5.8, 16.11_
  - [ ] 3.4 Implementar `lib/commercial/engine.ts` (decisões puras)
    - Funções sobre objetos simples, aplicadas depois pelo repositório sem mudar nenhuma regra: `decideMove` (eventos a gravar, congelamento do Valor_Original_da_Proposta na primeira conclusão da RP com o valor informado e confirmado pela pessoa (D-49), idempotência para o mesmo destino, guarda de concorrência otimista pela fase lida, Fechamento com valor > 0 e justificativa quando os valores divergem, recusa de qualquer saída de GANHO de Card_Legado_em_Ganho com `LEGACY_WON_CARD`), `decideAdjust` (só em Ganho_Vigente, Projeto não `CONCLUIDO`, justificativa obrigatória, recusa Card_Legado_em_Ganho), `decideReversal` (Reabertura e Cancelamento conforme o estado do Projeto; devolve o plano a rascunho mantendo suas unidades (D-44); Reabertura de Card cancelado limpa `cancelledAt` e preserva o evento de cancelamento (D-48); recusa Card_Legado_em_Ganho, D-45), `currentProposalVersion` (versão nova mais recente ou `null`, ignorando anexos legados de teste, D-59), `nextAttachmentVersion` (numeração a partir de 1 só para as versões novas; recusa a 21ª versão nova com `PROPOSAL_VERSION_LIMIT`, D-47, D-59), `canDeleteProposalVersion` (nunca com ganho vigente) e `buildValueHistory`
    - Cada função devolve o novo estado e a lista de eventos a gravar; sem Prisma
    - _Requirements: 3.3, 3.5, 3.6, 6.7, 6.9, 6.10, 6.12, 9.12, 10.1, 10.2, 10.5, 10.6, 10.7, 10.9, 10.10, 10.11, 10.15, 11.1, 11.2, 11.5, 11.12, 12.3, 12.5, 12.6, 12.8, 12.9, 12.10, 12.16, 14.1_
  - [ ] 3.5 Escrever testes unitários do gate por Tipo_de_Etapa
    - `tests/commercial/gate-stage-types.test.ts` e `tests/commercial/support/arb-gate.ts`: cada saída (REUNIAO_MARCADA exige reunião RD com data marcada, e reunião oculta não atende; RD, RP, GANHO, PERDIDO), pendências em português, documento do diagnóstico de reunião RD atende à saída da RD e o de reunião oculta não, renomear a etapa não muda o resultado, funil sem RD, Card `createdDirectlyInRp` sem RD (exige reunião RD realizada e diagnóstico na saída da RP), reunião só marcada que não libera a saída, primeira saída da RP sem valor original informado, texto do diagnóstico só com espaços, movimento para trás
    - _Requirements: 1.4, 4.1, 4.2, 4.3, 4.6, 5.1, 5.2, 5.3, 5.4, 5.5, 5.7, 5.10, 7.1, 7.4, 7.5, 17.5_
  - [ ] 3.6 Escrever property test: Compatibilidade de `NAO_CLASSIFICADA`
    - `tests/commercial/gate.p1.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário `Feature: fluxo-comercial-funil-dashboard, Property 1`; compara `computeTransition` novo com o oráculo `tests/funnel/support/legacy-funnel-gate.ts` sobre entradas geradas
    - **Property 1: Compatibilidade de `NAO_CLASSIFICADA`**
    - **Validates: Requirements 1.3**
  - [ ] 3.7 Escrever property test: `stageType` nunca é lido por nome fora da compatibilidade
    - `tests/commercial/gate.p2.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário `Feature: fluxo-comercial-funil-dashboard, Property 2`; renomear etapas classificadas (qualquer string) não altera `computeTransition`, a decisão de anexo por etapa nem a decisão de extração
    - **Property 2: `stageType` nunca é lido por nome fora da compatibilidade**
    - **Validates: Requirements 1.5, 1.9**
  - [ ] 3.8 Escrever property test: RD e RP nunca são puláveis
    - `tests/commercial/gate.p4.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário `Feature: fluxo-comercial-funil-dashboard, Property 4`
    - **Property 4: RD e RP nunca são puláveis**
    - **Validates: Requirements 5.6, 7.3**
  - [ ] 3.9 Escrever property test: Diagnóstico exigido uma vez, no lugar certo
    - `tests/commercial/gate.p5.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário `Feature: fluxo-comercial-funil-dashboard, Property 5`
    - **Property 5: Diagnóstico exigido uma vez, no lugar certo**
    - **Validates: Requirements 5.10, 5.11**
  - [ ] 3.10 Escrever property test: PDF obrigatório é satisfeito por qualquer versão vigente
    - `tests/commercial/gate.p7.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário `Feature: fluxo-comercial-funil-dashboard, Property 7`; exigência satisfeita se e somente se houver ao menos uma versão nova da proposta; anexo legado não conta (D-59)
    - **Property 7: PDF obrigatório é satisfeito por qualquer versão vigente**
    - **Validates: Requirements 6.1, 6.10**
  - [ ] 3.11 Atualizar os testes existentes do gate
    - Ajustar `tests/funnel/transition-flow.test.ts` e `tests/phase-gate-test.ts` à nova forma de `FlowPhase` (campo `stageType`), mantendo os casos atuais como prova de compatibilidade (`NAO_CLASSIFICADA`); acrescentar o novo caso de criação direta na RP
    - Arquivos escritos só por esta tarefa
    - _Requirements: 1.3, 5.9, 5.10, 7.8_
  - [ ] 3.12 Atualizar `tests/funnel/diagnostic-gate.test.ts`
    - Manter os casos de `evaluateDiagnosticGate` (comportamento atual para `NAO_CLASSIFICADA`) e acrescentar os casos de Card criado diretamente na RP; arquivo escrito só por esta tarefa
    - _Requirements: 5.9, 5.10, 5.11_
  - [ ] 3.13 Escrever testes de `card-attachment.ts` por finalidade
    - `tests/commercial/card-attachment.test.ts` e ajuste de `tests/funnel/attachment.test.ts` (arquivo escrito só por esta tarefa): PDF aceito na proposta e imagem recusada na proposta; PDF, JPEG, PNG e WebP aceitos como documento do diagnóstico; conteúdo falso com extensão `.pdf` ou `Content-Type` de imagem recusado; GIF e outros formatos recusados com a lista de formatos aceitos; 10 MB e 10 MB + 1 byte; Etapa aceita por finalidade; mensagem com a Etapa aceita
    - _Requirements: 6.2, 6.4, 6.5, 6.6_
  - [ ] 3.14 Escrever testes unitários de `engine.ts`
    - `tests/commercial/engine.test.ts` e `tests/commercial/support/arb-commercial.ts`: primeira conclusão da RP sem valor original informado é recusada; com valor informado congela o valor; segunda conclusão não pede nem altera; Fechamento sem valor ou com valor zero recusado; divergência sem justificativa recusada; mover para o mesmo destino sem novo evento; ajuste com Projeto `CONCLUIDO` recusado; Reabertura e Cancelamento por estado do Projeto; cancelamento limpa Ganho_Vigente; reabrir Card cancelado limpa `cancelledAt` e mantém o evento de cancelamento; Reabertura e Cancelamento devolvem o plano a rascunho; Card_Legado_em_Ganho recusado em todas as ações; 20ª versão nova aceita e 21ª recusada; anexos legados não mudam gate nem numeração; fechar de novo mantém o Primeiro_Fechamento
    - _Requirements: 3.6, 6.12, 7.9, 9.12, 10.1, 10.2, 10.5, 10.9, 11.2, 11.12, 12.3, 12.6, 12.9, 12.10, 12.16_
  - [ ] 3.15 Escrever property test: Valor original é congelado uma única vez
    - `tests/commercial/engine.p6.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário `Feature: fluxo-comercial-funil-dashboard, Property 6`; sequências aleatórias de idas e vindas por RP
    - **Property 6: Valor original é congelado uma única vez**
    - **Validates: Requirements 10.1, 10.10**
  - [ ] 3.16 Escrever property test: Nenhuma exclusão de PDF com ganho vigente
    - `tests/commercial/engine.p8.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário `Feature: fluxo-comercial-funil-dashboard, Property 8`
    - **Property 8: Nenhuma exclusão de PDF com ganho vigente**
    - **Validates: Requirements 6.9**
  - [ ] 3.17 Escrever property test: Idempotência da Movimentação
    - `tests/commercial/engine.p9.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário `Feature: fluxo-comercial-funil-dashboard, Property 9`
    - **Property 9: Idempotência da Movimentação**
    - **Validates: Requirements 3.6, 11.2**
  - [ ] 3.18 Escrever property test: Concorrência otimista nunca perde uma escrita silenciosamente
    - `tests/commercial/engine.p10.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário `Feature: fluxo-comercial-funil-dashboard, Property 10`; modelo puro da guarda pela fase lida (exatamente uma aplicada, a outra recebe conflito); a prova com Postgres está na tarefa 10.2
    - **Property 10: Concorrência otimista nunca perde uma escrita silenciosamente**
    - **Validates: Requirements 3.5**
  - [ ] 3.19 Escrever property test: Reversão exige o estado certo do Projeto
    - `tests/commercial/engine.p13.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário `Feature: fluxo-comercial-funil-dashboard, Property 13`
    - **Property 13: Reversão exige o estado certo do Projeto**
    - **Validates: Requirements 12.3**
  - [ ] 3.20 Escrever property test: Ajuste de valor nunca altera o valor original
    - `tests/commercial/engine.p14.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário `Feature: fluxo-comercial-funil-dashboard, Property 14`
    - **Property 14: Ajuste de valor nunca altera o valor original**
    - **Validates: Requirements 10.10**
  - [ ] 3.21 Escrever property test: Anexar versões do PDF nunca mexe em valores
    - `tests/commercial/engine.p16.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário `Feature: fluxo-comercial-funil-dashboard, Property 16`; inclui sequências com o Card em Ganho_Vigente e a leitura de versões anteriores com o mesmo conteúdo
    - **Property 16: Anexar versões do PDF nunca mexe em valores**
    - **Validates: Requirements 6.7, 10.15**
  - [ ] 3.22 Escrever property test: O histórico do valor negociado é completo e ordenado
    - `tests/commercial/engine.p17.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário `Feature: fluxo-comercial-funil-dashboard, Property 17`
    - **Property 17: O histórico do valor negociado é completo e ordenado**
    - **Validates: Requirements 10.5, 10.6, 10.7, 10.11**

  - [ ] 3.23 Escrever property test: Reversão devolve o plano a rascunho sem perder conteúdo
    - `tests/commercial/engine.p18.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário `Feature: fluxo-comercial-funil-dashboard, Property 18`
    - **Property 18: Reversão devolve o plano a rascunho sem perder conteúdo**
    - **Validates: Requirements 9.6, 9.12, 12.8**
  - [ ] 3.24 Escrever property test: Formato do diagnóstico é decidido pela assinatura do conteúdo
    - `tests/commercial/card-attachment.p19.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário `Feature: fluxo-comercial-funil-dashboard, Property 19`; bytes, nomes e `Content-Type` aleatórios, incluindo assinaturas válidas com extensão trocada e extensão `.pdf` com conteúdo inválido
    - **Property 19: Formato do diagnóstico é decidido pela assinatura do conteúdo**
    - **Validates: Requirements 6.2**
  - [ ] 3.25 Escrever property test: Limite de 20 versões do PDF da proposta
    - `tests/commercial/engine.p20.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário `Feature: fluxo-comercial-funil-dashboard, Property 20`; inclui o caso do anexo legado, que não conta no limite e não recebe número de versão (D-59)
    - **Property 20: Limite de 20 versões do PDF da proposta**
    - **Validates: Requirements 6.7, 6.10, 6.12**
  - [ ] 3.26 Escrever property test: Card legado em Ganho nunca é revertido nem contado
    - `tests/commercial/engine.p21.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário `Feature: fluxo-comercial-funil-dashboard, Property 21`; a parte "não aparece nos indicadores" usa `commercial-metrics.ts` (tarefa 8.1) com dados em memória
    - **Property 21: Card legado em Ganho nunca é revertido nem contado**
    - **Validates: Requirements 12.16, 15.14**

- [ ] 4. Modelo de dados e migração
  - [ ] 4.1 Atualizar `prisma/schema.prisma` (somente adições)
    - Enum `StageType`; `Phase.stageType` (padrão `NAO_CLASSIFICADA`); em `Card`: `originalProposalValue`, `finalNegotiatedValue` (`Decimal(12,2)`, nulos em todo Card existente, D-50), `cancelledAt`, `createdDirectlyInRp` e as relações; modelos `CardMeeting` (tipo RD/RP, `scheduledAt`, `heldAt`, `notes`, autor, marcadores de ocultação `hiddenAt`/`hiddenById`/`hiddenByName`/`hiddenReason` e a relação `document`; `onDelete: Restrict` no Card; relações nomeadas com `User` (`CardMeetingCreatedBy`, `CardMeetingHiddenBy`); D-41, D-58), `CardDocumentAttachment` (`@@unique([cardId, purpose, version])`, `meetingId` opcional e único para o documento de diagnóstico da reunião RD, `onDelete: Cascade` na reunião, sem coluna de valor; D-57), `CardProjectPlan`, `CardProjectPlanUnit` (`@@unique([planId, unitId])`, `onDelete: Restrict` na unidade, `plannedSize` e `dueDate` opcionais para o Plano_Rascunho) e `CommercialEvent` (`onDelete: Restrict` no Card); relações inversas nomeadas em `User` e `Unit`
    - Não alterar nem remover colunas, tabelas, índices ou constraints existentes; `CardAttachment` fica exatamente como está
    - _Requirements: 1.1, 4.9, 6.10, 9.2, 10.3, 10.4, 14.1, 16.1, 16.6_
  - [ ] 4.2 Gerar e revisar a migração aditiva com data e hora reais
    - `npx prisma migrate diff --from-migrations prisma/migrations --to-schema-datamodel prisma/schema.prisma --script` (sem tocar em nenhum banco); salvar em `prisma/migrations/<carimbo>_fluxo_comercial/migration.sql`, em que `<carimbo>` é a data e a hora reais da geração, posteriores a `20261205160857` (a migração `20261205160857_execucao_projetos` já existe e esta vem depois dela; D-53); o nome `20261205000000` citado em versão anterior do design ordenaria antes e **não** deve ser usado; remover qualquer `DROP INDEX` dos índices parciais existentes
    - Acrescentar à mão o índice único parcial `Phase_unique_stage_type_per_pipe` e os `CHECK` `Phase_won_lost_must_be_final` e `CardDocumentAttachment_purpose_meeting` (`DIAGNOSTICO` exige `meetingId`; `PROPOSTA` exige `meetingId` nulo)
    - Sem backfill de eventos, planos, reuniões, Projetos, valores nem reclassificação; todas as `Phase` existentes recebem `NAO_CLASSIFICADA` pelo `DEFAULT`; **nenhum valor textual de `CardFieldValue` é convertido** e as colunas numéricas novas ficam nulas (D-50; resolve o bloqueio B-5)
    - Não aplicar a migração em `scitec_dev` nem em produção (D-51); ela só é aplicada em `scitec_test` pelos testes de integração
    - _Requirements: 1.6, 1.7, 10.4, 16.1, 16.2, 16.5, 16.8, 16.9, 16.13_
  - [ ] 4.3 Gerar o cliente Prisma e ajustar os tipos compartilhados
    - `npx prisma generate`; ajustar `types/index.ts` apenas com os tipos novos necessários (`stageType` em fase, campos comerciais do Card em DTO sem conteúdo binário); `npx tsc --noEmit` deve passar
    - _Requirements: 16.12, 18.2_
  - [ ] 4.4 Escrever testes de integração da migração (`scitec_test`)
    - `tests/commercial/integration/migration.int.test.ts` com `assertTestDatabase()` no `beforeAll`: aplica as migrações sobre um banco com Cards, Etapas, valores de campos em texto e `CardAttachment` pré-existentes; nenhuma linha de `CardAttachment` muda; os valores textuais de `CardFieldValue` permanecem idênticos e `originalProposalValue`/`finalNegotiatedValue` ficam nulos; todas as `Phase` ficam `NAO_CLASSIFICADA`; a migração comercial é aplicada depois de `20261205160857_execucao_projetos`; o índice parcial rejeita duas etapas RP no mesmo funil; o `CHECK` rejeita GANHO não final; o `CHECK` de propósito rejeita `DIAGNOSTICO` sem `meetingId` e `PROPOSTA` com `meetingId`, e a unicidade de `meetingId` rejeita um segundo documento na mesma reunião; excluir Card com `CommercialEvent` ou `CardMeeting` falha por `Restrict`; nenhum evento, reunião, plano ou Projeto foi criado; consultas das funcionalidades existentes (colunas anteriores à migração) seguem funcionando
    - Rodar somente com `npm run test:int` e `TEST_DATABASE_URL` terminada em `_test`
    - _Requirements: 1.6, 1.7, 10.4, 12.11, 16.1, 16.2, 16.5, 16.6, 16.8, 16.12, 16.13_
- [ ] 5. Permissões
  - [ ] 5.1 `lib/permissions.ts`: funções das ações comerciais
    - Criar, no arquivo único de permissões (e **não** em `lib/commercial/permissions.ts`, que o design antigo citava; D-54), `canCloseCard`, `canAdjustCardValue`, `canReopenOrCancelCard`, `canAttachCardDocument`, `canManageCardMeetings` (`canEditUnit`), `canConfirmProjectPlan` (reaproveita `isProjectDirector`), `canViewProjectPlan` (`canViewUnit` da unidade do Card ou Papel_Diretoria_de_Projetos) e `canViewCardCommercialDetail` (`canViewUnit` da unidade do Card ou Papel_Diretoria_de_Projetos, usada pela rota de leitura do histórico e dos valores, D-46), todas negando quando a hierarquia está indisponível (`orgUnavailable`), sem alterar `canViewUnit`/`canEditUnit` para as demais operações; isomórficas (sem Prisma)
    - Fechamento, ajuste, Reabertura, Cancelamento, reuniões e anexos = `canEditUnit` (D-20); confirmar o plano = papel da Diretoria; Presidência e Vice têm `canEditUnit` sobre todas as unidades
    - _Requirements: 4.9, 9.9, 9.10, 13.1, 13.4, 13.5, 13.6, 13.8, 13.9, 13.10, 14.8_
  - [ ] 5.2 Escrever testes unitários das permissões comerciais
    - `tests/commercial/permissions.test.ts`: cada função (inclusive `canViewCardCommercialDetail` e `canManageCardMeetings`) com `org` presente, ausente e indisponível; membro de outra unidade negado; assessor da unidade de Negócios permitido; titular da Diretoria confirma o plano mas só edita o que `canEditUnit` permitir; pendente e inativo negados
    - _Requirements: 9.9, 13.1, 13.4, 13.5, 13.8, 13.9_

- [ ] 6. Repositórios e serviço comercial
  - [ ] 6.1 Implementar `lib/commercial/repo-events.ts`
    - `import 'server-only'`; gravação do `CommercialEvent` com `actorNameSnapshot` e `metadata` serializado, leitura cronológica do histórico do Card (DTO sem dados sensíveis), marca do Primeiro_Fechamento (evento de fechamento mais antigo) e consulta de Ganho_Vigente; nenhuma função de edição ou exclusão de evento
    - Consultas sem ler conteúdo binário dos anexos
    - _Requirements: 11.6, 11.12, 12.7, 14.1, 14.2, 14.3, 14.5, 18.2_
  - [ ] 6.2 Implementar `lib/commercial/repo-documents.ts`
    - `upsertDocumentAttachment` (só para `PROPOSTA`: nova linha em `CardDocumentAttachment` com `version = max + 1` a partir de 1; anexos legados de `CardAttachment` são ignorados e não ocupam número nem contam no limite; com 20 versões novas já guardadas, recusa a 21ª com `PROPOSAL_VERSION_LIMIT` sem gravar nada, D-47, D-59), `getCurrentAttachment` (versão nova mais recente ou `null`), `listVersions` (só versões novas, metadados, sem binário; sem indicador de anexo antigo) e, para o diagnóstico, `upsertMeetingDocument`, `getMeetingDocument` e `removeMeetingDocument` por `meetingId` (D-57: só reunião RD não oculta do Card; no máximo um por reunião, e anexar de novo antes do Fechamento substitui o anterior; depois do Fechamento a substituição e a remoção são recusadas com `MEETING_DOCUMENT_LOCKED`); `CardActivity` para cada anexo, nova versão e remoção/substituição do diagnóstico, sem conteúdo do arquivo; o `mimeType` gravado vem da assinatura (D-42)
    - Remoção de `PROPOSTA` nunca ocorre (a rota responde 409)
    - _Requirements: 5.3, 6.1, 6.5, 6.7, 6.8, 6.9, 6.10, 6.11, 6.12, 18.2_
  - [ ] 6.3 Implementar `lib/commercial/repo-plan.ts`
    - `getProjectPlan`, `updateProjectPlanDraft` e `confirmProjectPlan` sobre `CardProjectPlan`/`CardProjectPlanUnit`; o rascunho aceita quantidade de pessoas e prazos em branco; qualquer escrita depois de confirmado zera `confirmed`/`confirmedAt`; recusa plano com unidade repetida e, na confirmação, plano sem unidades ou com prazo geral, prazo de unidade ou quantidade de pessoas ausente; grava o evento `PLAN_CONFIRMED`; o Projeto nunca é criado aqui
    - `resetPlanToDraft(tx, cardId)` usada pela Reabertura e pelo Cancelamento: `confirmed = false`, `confirmedAt = null`, `confirmedById = null`, sem apagar o plano nem suas unidades (D-44; resolve o bloqueio B-3)
    - Aplicação de sugestão da IA: grava `source: 'IA_SUGERIDO'` somente quando uma pessoa a aplica ao rascunho e salva (D-43)
    - _Requirements: 8.14, 8.17, 9.1, 9.2, 9.3, 9.4, 9.5, 9.7, 9.8, 9.11, 9.12, 14.1_
  - [ ] 6.4 Implementar `lib/commercial/repo-value.ts`
    - `adjustValue` (exige Ganho_Vigente e Projeto não `CONCLUIDO`, justificativa, evento `VALUE_ADJUSTED` com valor anterior e novo, atualiza `Card.finalNegotiatedValue`) e `getValueHistory` (valor original congelado, valor vigente e lista cronológica de `CLOSED_WON`/`VALUE_ADJUSTED`)
    - Lê o estado do Projeto do Card em `Project` (Prisma) na mesma transação; não importa nem altera `lib/execucao/*`
    - _Requirements: 10.5, 10.6, 10.7, 10.8, 10.9, 10.10, 10.11, 10.12, 14.1_
  - [ ] 6.5 Implementar as portas reais da execução em `lib/commercial/execucao-ports.ts`
    - `PlanReader.readConfirmedPlan(cardId)` sobre o plano confirmado (`unitCode`, `plannedSize`, `dueDate` por unidade, na ordem; `generalDueDate`; `null` sem plano confirmado), `CardValueReader.readFinalNegotiatedValue(cardId)` (texto decimal com ponto e duas casas, `null` sem valor) e `ProposalPdfReader.readCurrentProposalPdf(cardId)` (versão atual: nova tabela ou linha legada), conforme os tipos de `lib/execucao/ports.ts`; função auxiliar que devolve os bytes do PDF atual para uso do dono da Spec de execução
    - Não editar `lib/execucao/*`; a troca das portas provisórias em `lib/execucao/route-deps.ts` é dependência registrada (D-1)
    - _Requirements: 9.2, 10.12, 10.3, 11.11, 17.6_
  - [ ] 6.6 Implementar `lib/commercial/repo-reversal.ts`
    - `reopenCard` (move para a Etapa aberta escolhida, evento `REOPENED` referenciando o evento de fechamento vigente e `PHASE_CHANGE`, limpa `cancelledAt` quando o Card estava cancelado e preserva o evento `CANCELLED`, na mesma transação; D-48) e `cancelCard` (mantém a Etapa GANHO, grava `Card.cancelledAt` e evento `CANCELLED`, sem excluir); ambos recusam Card_Legado_em_Ganho (GANHO sem `CLOSED_WON`) com 422 `LEGACY_WON_CARD` sem gravar nada (D-45) e devolvem o plano a rascunho pela `resetPlanToDraft` da 6.3 (D-44)
    - Ambos localizam o Projeto não cancelado do Card (`tx.project.findFirst({ where: { cardId, status: { not: 'CANCELADO' } } })`) e, se existir, chamam `cancelProjectByCommercialReversal(tx, project.id, actor, now)` de `lib/execucao/repository.ts` (assinatura real: `(tx, projectId, actor, now?)`, D-52); Projeto `CANCELADO` ou ausente: segue sem chamar; o `ExecucaoError` `REVERSAL_BLOCKED_IN_PROGRESS` ou `REVERSAL_BLOCKED_COMPLETED` é mapeado para 422 `PROJECT_NOT_REVERSIBLE` com a orientação em português; o `EngineActor` vem de `buildCommercialEngineActor(sessão)` da tarefa 6.13 (capacidade `COMMERCIAL_EDITOR`, sem `delegatedById`; D-61), e **esta tarefa só pode ser concluída depois da 6.13, que está bloqueada pela tarefa 12.1 da Spec de execução**
    - Mantém intactos o evento de fechamento, os ajustes, os valores e os anexos; Card cancelado só volta ao fluxo pela Reabertura (resolve os bloqueios B-4, B-6 e B-8)
    - _Requirements: 9.12, 12.1, 12.2, 12.3, 12.5, 12.6, 12.7, 12.8, 12.9, 12.10, 12.15, 12.16, 12.17, 14.1_
  - [ ] 6.7 Implementar `lib/commercial/repo-move.ts` (Movimentação transacional)
    - `moveCard` em `prisma.$transaction`: valores de campos, nova fase, `CardActivity` `PHASE_CHANGE` (metadata compatível com o formato atual), eventos comerciais decorrentes (`RP_CONCLUDED` com `attachmentVersion` e congelamento do `Card.originalProposalValue` com o valor informado e confirmado pela pessoa na primeira saída da RP (D-49), `CLOSED_WON`, `LOST` com o motivo) e, no Fechamento válido, a chamada a `createProjectFromCardPlan(tx, { plans: commercialPlanReader }, cardId, closedBy, now)` de `lib/execucao/repository.ts` (assinatura real, D-52) na **mesma transação**, com `closedBy = buildCommercialEngineActor(sessão)` da tarefa 6.13 (capacidade `COMMERCIAL_EDITOR`, D-61; **bloqueada pela tarefa 12.1 da Spec de execução**) e com o `PlanReader` real da tarefa 6.5 (se lançar `ExecucaoError`, a transação inteira é revertida; `NO_CONFIRMED_PLAN` é mapeado para a pendência de plano do 422)
    - Concorrência otimista: `updateMany` condicionado à fase lida, `count === 1`, senão 409 `CARD_PHASE_CONFLICT`; mesmo destino repetido responde sucesso sem novo `PHASE_CHANGE`, evento nem Projeto; Card em Ganho_Vigente movido para etapa anterior vira Reabertura (delegando à 6.6) com justificativa; Card_Legado_em_Ganho movido para fora de GANHO é recusado com 422 `LEGACY_WON_CARD` (D-45); entra em `GANHO` só com o `CommercialEvent` e o Projeto criados juntos; Card com Projeto não cancelado devolve o existente sem criar outro
    - Carrega os fatos de reunião pela `loadMeetingFacts` da 6.12; nenhum valor textual existente é convertido (D-50; resolve o bloqueio B-5)
    - _Requirements: 3.3, 3.4, 3.5, 3.6, 3.7, 7.9, 10.1, 10.2, 10.5, 10.4, 11.1, 11.2, 11.4, 11.5, 11.6, 11.11, 11.12, 11.13, 12.14, 12.16, 14.4_
  - [ ] 6.8 Implementar `lib/commercial/repo-stage-type.ts`
    - Classificação explícita de Etapa: grava `stageType` só com confirmação de Pessoa_Autorizada, valida `validatePipeStageTypes` sobre o funil inteiro (unicidade e GANHO/PERDIDO finais), mantém `NAO_CLASSIFICADA` sem correspondência clara, nunca move nem reclassifica Cards e nunca cria eventos retroativos; regras novas valem só para movimentações posteriores à classificação
    - _Requirements: 1.5, 1.6, 1.7, 16.3, 16.4, 16.5, 16.7, 16.8_
  - [ ] 6.9 Implementar `lib/commercial/service.ts`
    - Orquestra repositórios e `lib/permissions.ts`: carrega o ator com `withUnitOrg(actor, [unitCode], { projectAuthority: true })` só para a unidade do Card, no instante da ação, sem cache; 403 sem revelar dados do Card; mapeia erros do repositório e do módulo de execução para os códigos do design (`PHASE_GATE_VALIDATION_FAILED`, `CARD_PHASE_CONFLICT`, `USE_VALUE_ADJUSTMENT_ROUTE`, `PROPOSAL_LOCKED`, `PROJECT_COMPLETED`, `PROJECT_NOT_REVERSIBLE`, `BLANK_REQUIRED_TEXT`, `INVALID_PROJECT_PLAN`, `MEETING_USE_HIDE`, `MEETING_DOCUMENT_LOCKED`, `MEETING_HIDE_NOT_ALLOWED`); valida que o Card pertence ao funil da Etapa de destino; autor sempre da sessão
    - `dryRun` calcula os requisitos a partir do banco (inclusive as reuniões registradas), sem carregar o binário dos anexos; expõe também as operações de reunião, inclusive ocultar (6.12), e de documento da reunião (6.2), aplicando `meetingWindow` (2.6) à Etapa do Card antes de aceitar o documento e a leitura `getCardCommercial` para a rota 7.8
    - _Requirements: 3.1, 3.2, 3.7, 4.9, 4.15, 9.9, 13.1, 13.2, 13.3, 14.6, 14.8, 18.1, 18.2, 18.9_
  - [ ] 6.10 Escrever testes unitários do serviço com banco simulado
    - `tests/commercial/service.test.ts` e `tests/commercial/support/fake-commercial-repo.ts`: pendência recusada sem alterar o Card nem criar evento, permissão negada sem evento, `dryRun` sem efeitos, mapeamento de erros do módulo de execução, hierarquia indisponível → 503 `ORG_UNAVAILABLE` também para Presidência e Vice
    - _Requirements: 3.1, 3.2, 13.2, 13.3, 14.6_
  - [ ] 6.11 Escrever testes de contrato das portas reais
    - `tests/commercial/execucao-ports.test.ts` (banco simulado): `readConfirmedPlan` devolve `null` sem plano confirmado e unidades na ordem; `readFinalNegotiatedValue` devolve texto com duas casas e `null` sem valor; `readCurrentProposalPdf` escolhe a versão mais recente e cai na linha legada; os resultados satisfazem os tipos de `lib/execucao/ports.ts`
    - _Requirements: 9.2, 10.12, 6.10_

  - [ ] 6.12 Implementar `lib/commercial/repo-meetings.ts`
    - `import 'server-only'`; `listMeetings` (omite reuniões ocultas), `createMeeting`, `updateMeeting`, `deleteMeeting` e `hideMeeting` sobre `CardMeeting` (D-41, D-55, D-56, D-58): valida data e hora com `validators.ts`/`meetings.ts`, aplica `meetingWindow` (agendar em Etapa anterior ou igual à do tipo e realizada só na Etapa do tipo, RD também na RP criada direto; nunca muda a Etapa), registra `CardActivity` com autor e data, recusa a exclusão física enquanto o Card tem `CommercialEvent` de fechamento (409 `MEETING_USE_HIDE`) e, depois do Fechamento, oculta a reunião com justificativa na mesma transação: marcadores de ocultação, `CommercialEvent` `MEETING_HIDDEN` (justificativa e dados da reunião) e `CardActivity`, sem apagar a reunião nem o documento (idempotente; recusa sem fechamento com 422 `MEETING_HIDE_NOT_ALLOWED`); `loadMeetingFacts(tx, cardId)` devolve, das reuniões não ocultas, `type`, `scheduledAt`, `heldAt` e `hasDocument` para o gate
    - Resolve o bloqueio B-1; o autor vem sempre da sessão; as funções de documento da reunião ficam em `repo-documents.ts` (6.2)
    - _Requirements: 4.2, 4.3, 4.4, 4.9, 4.10, 4.11, 4.12, 4.13, 4.14, 4.15, 4.16, 4.17, 5.10, 5.11, 14.1_

  - [x] 6.13 Implementar `lib/commercial/engine-actor.ts` (puro)
    - Confirmado que `EngineCapacity` em `lib/execucao/project-engine.ts` inclui `'COMMERCIAL_EDITOR'`; esta Spec não altera `lib/execucao/*`
    - `buildCommercialEngineActor(actor: { id: string; name: string }): EngineActor` devolve `{ id, name, capacity: 'COMMERCIAL_EDITOR', delegatedById: null }`: a capacidade real de quem fecha ou reverte por `canEditUnit` (D-20, D-61), nunca `OFFICIAL`, `COVERAGE` ou `DELEGATION`; `id` e `name` vêm sempre da sessão, nunca do corpo da requisição; importa só o tipo `EngineActor` de `lib/execucao/project-engine.ts`
    - _Requirements: 11.13, 12.17, 13.2_
  - [ ] 6.14 Escrever property test: Autor comercial é gravado com a capacidade real
    - `tests/commercial/engine-actor.p24.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário `Feature: fluxo-comercial-funil-dashboard, Property 24`; pessoas geradas com e sem gerência (oficial, cobertura, delegação), Presidente e Vice
    - **Property 24: Autor comercial é gravado com a capacidade real**
    - **Validates: Requirements 11.13, 12.17**

- [ ] 7. Rotas de API
  - [ ] 7.1 Reescrever `app/api/cards/[id]/move/route.ts`
    - Sobre `service`/`gate` novos: `dryRun`, 422 `PHASE_GATE_VALIDATION_FAILED` com as pendências (inclui reunião realizada, valor original na primeira saída da RP e plano), 409 `CARD_PHASE_CONFLICT`, 422 `LEGACY_WON_CARD` para Card_Legado_em_Ganho; mantém o formato de resposta atual para etapas não classificadas; `runtime = 'nodejs'`, `dynamic = 'force-dynamic'`, `withAuth`
    - _Requirements: 3.1, 3.2, 3.5, 3.6, 7.9, 12.14, 12.16_
  - [ ] 7.2 Criar `app/api/cards/[id]/attachment/[purpose]/route.ts`
    - Só `purpose = PROPOSTA` (um `purpose` diferente responde 400 orientando a rota do documento da reunião, D-57): GET (`canViewUnit`; serve somente a versão nova mais recente; `?versions=1` lista somente versões novas, sem binário), POST (`canEditUnit`; vínculo só do identificador da URL; versão nova da `PROPOSTA` em RP ou Ganho_Vigente, só PDF pela assinatura do conteúdo, recusando a 21ª versão nova com 422 `PROPOSAL_VERSION_LIMIT`) e DELETE (sempre 409 `PROPOSAL_LOCKED`, orientando anexar nova versão); cabeçalhos de download no padrão da rota atual; recusa com a Etapa aceita no texto
    - O documento do diagnóstico NÃO passa por esta rota: usa `meetings/[meetingId]/document` (tarefa 7.27)
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.6, 6.7, 6.9, 6.10, 6.11, 6.12_
  - [ ] 7.3 Estender `lib/proposal-extraction.ts` com o rascunho de plano
    - Sugerir como rascunho do plano somente unidades e sequência claramente identificáveis no PDF; associar cada nome apenas a unidades existentes (função pura de correspondência recebendo a lista de unidades) e devolver, para cada unidade, a `evidence` extraída do PDF; **não inferir prazo nem quantidade de pessoas** (campos ausentes do esquema da resposta); deixar sem sugestão o ausente ou incerto; validar a resposta por `zod` com o esquema `PlanDraftSuggestionDTO`; nenhum dado do Card, do cliente ou do usuário vai à IA; a sugestão é transitória e nada é gravado sem confirmação humana (D-43; resolve o bloqueio B-3)
    - _Requirements: 8.5, 8.8, 8.9, 8.13, 8.14, 8.16, 8.17_
  - [ ] 7.4 Ajustar `app/api/cards/[id]/attachment/extract/route.ts`
    - Decide a Etapa RP por `stageType` efetivo, lê o PDF atual por `getCurrentAttachment`, registra `CardActivity` da solicitação (sem conteúdo do PDF), conta a cota mensal da IA e devolve apenas sugestões (valores e rascunho do plano, sem gravar nada); `unavailable` com mensagem em português
    - _Requirements: 8.1, 8.2, 8.7, 8.11, 8.12, 8.15_
  - [ ] 7.5 Criar `app/api/cards/[id]/project-plan/route.ts`
    - GET (`canViewProjectPlan`) e PATCH (somente Papel_Diretoria_de_Projetos, com `withUnitOrg(..., { projectAuthority: true })`); `confirm: true` recusa plano sem unidades, com unidade repetida ou sem prazos (400 `INVALID_PROJECT_PLAN`); `source: 'IA_SUGERIDO'` só para sugestão aplicada sem edição; plano sugerido pela IA nunca é confirmado sem a ação do papel
    - _Requirements: 8.14, 9.1, 9.3, 9.4, 9.5, 9.7, 9.8, 9.9, 9.10, 13.5_
  - [ ] 7.6 Criar `app/api/cards/[id]/value-adjustment/route.ts`
    - POST (`canEditUnit`; justificativa obrigatória; Card em Ganho_Vigente; 422 `PROJECT_COMPLETED` com Projeto concluído)
    - _Requirements: 10.6, 10.7, 10.8, 10.9, 13.4_
  - [ ] 7.7 Criar `app/api/cards/[id]/reopen/route.ts` e `app/api/cards/[id]/cancel/route.ts`
    - POST (`canEditUnit`; justificativa obrigatória; Reabertura com Etapa aberta de destino anterior a GANHO; 422 `PROJECT_NOT_REVERSIBLE` conforme o estado do Projeto); dois arquivos independentes
    - _Requirements: 12.1, 12.2, 12.3, 12.4, 12.5, 12.6, 12.9, 13.4_
  - [ ] 7.8 Criar `app/api/cards/[id]/commercial/route.ts` (leitura do histórico e dos valores)
    - GET protegido por `canViewCardCommercialDetail` (`canViewUnit` da unidade do Card ou Papel_Diretoria_de_Projetos; 403 para as demais pessoas, sem revelar dados do Card): devolve o `CardCommercialDTO` do design (eventos comerciais em ordem cronológica, `ValueHistoryDTO` com valor original, valor vigente e ajustes, `ProjectPlanDTO`, marca de cancelado, marca `legacyWon` e metadados das versões do PDF); sem conteúdo binário nem valores de campos de terceiros
    - Rota prevista no design e confirmada pela decisão D-46 (resolve a lacuna de leitura do bloqueio B-6)
    - _Requirements: 10.11, 13.7, 14.3, 14.8_
  - [ ] 7.9 Ajustar `app/api/cards/[id]/route.ts` (PATCH e DELETE)
    - PATCH recusa `fieldValues` que alterem o valor final ou a data de fechamento de Card com Evento_Comercial de fechamento (409 `USE_VALUE_ADJUSTMENT_ROUTE`) e valida campos `CURRENCY` e `DATE` antes de gravar (400); DELETE recusa a exclusão física de Card com Evento_Comercial de fechamento (409), orientando Cancelar ou Reabrir; a exclusão de Card_Legado_em_Ganho segue como hoje (a limpeza dos dados de teste está fora desta Spec)
    - _Requirements: 3.8, 3.9, 3.10, 12.11, 12.12_
  - [ ] 7.10 Criar a rota de classificação de etapa e validar `isFinal` nas rotas de funil
    - `app/api/pipes/[id]/phases/[phaseId]/stage-type/route.ts` (PATCH, `canEditUnit` da unidade do funil, só com confirmação; usa `repo-stage-type`); `app/api/pipes/[id]/route.ts` e `app/api/pipes/route.ts` passam a recusar, com mensagem em português, configuração que repita um tipo único ou deixe GANHO/PERDIDO não final
    - _Requirements: 1.6, 1.7, 16.3, 16.4, 13.4_
  - [ ] 7.11 Ajustar a precificação `app/api/tools/pricing/route.ts`
    - Localizar a Etapa RP por `stageType` (com o comportamento atual para `NAO_CLASSIFICADA`), marcar `Card.createdDirectlyInRp = true` quando o Card nasce na RP, recusar a criação direta em Etapa GANHO e manter permitida a criação em RP; aviso de divergência entre o valor confirmado e o `finalPrice` do `PricingProposal` vinculado fica exposto à interface
    - _Requirements: 1.8, 3.11, 5.10, 8.10_
  - [ ] 7.12 Ajustar a criação de Card em `app/api/cards/route.ts` e verificar a conversão de lead
    - `POST /api/cards` recusa criação direta em Etapa GANHO; verificar (e só alterar se necessário) `app/api/tools/leads/[id]/convert/route.ts` quanto a data e horário agendados (PT-2); registrar o resultado da verificação na descrição do commit
    - _Requirements: 3.11, 4.1_
  - [ ] 7.13 Remover a rota antiga de anexo único
    - Excluir `app/api/cards/[id]/attachment/route.ts` (substituída por `[purpose]`), depois de confirmar por busca que nenhum componente, teste ou rota ainda a usa
    - _Requirements: 6.1, 1.8_
  - [ ] 7.14 Escrever testes da sugestão de plano pela IA
    - `tests/commercial/proposal-plan-suggestion.test.ts` e ajuste de `tests/funnel/proposal-extraction.test.ts` (arquivo escrito só por esta tarefa): nome que não corresponde a unidade existente fica sem sugestão; conteúdo ausente ou incerto fica em branco; resposta fora do esquema é recusada
    - _Requirements: 8.5, 8.9, 8.13, 8.14_
  - [ ] 7.15 Escrever testes de ACESSO das rotas de Card
    - `tests/access/commercial-card-routes.test.ts`: `move`, `commercial` (histórico), `PATCH` e `DELETE` de `cards/[id]`, com as personas do Overview; sem sessão → 401, pendente/inativo → 403, membro de outra unidade → 403 sem corpo do Card, Presidente/Vice/assessor de Negócios autorizados
    - _Requirements: 13.2, 13.3, 13.4, 13.8, 13.9, 18.4_
  - [ ] 7.16 Escrever testes de ACESSO das rotas de anexo e extração
    - `tests/access/commercial-attachment-routes.test.ts`: GET/POST/DELETE do PDF da proposta (`purpose = PROPOSTA`; outro `purpose` responde 400), `?versions=1` e `extract`; membro de outra unidade sem acesso às versões anteriores nem ao anexo antigo
    - _Requirements: 6.3, 6.11, 8.2, 13.3, 18.4_
  - [ ] 7.17 Escrever testes de ACESSO da rota do plano
    - `tests/access/commercial-plan-routes.test.ts`: PATCH só para o titular do Papel_Diretoria_de_Projetos (negado para gerente de Negócios sem o papel e para Presidência/Vice sem o papel, conforme as funções de `lib/permissions.ts`); GET para `canViewUnit` e para o papel; 503 `ORG_UNAVAILABLE` falha fechada
    - _Requirements: 9.9, 9.10, 13.5, 18.4_
  - [ ] 7.18 Escrever testes de ACESSO das rotas de valor e reversão
    - `tests/access/commercial-value-reversal-routes.test.ts`: `value-adjustment`, `reopen` e `cancel` com as personas do Overview; justificativa enviada com id de usuário forjado no corpo é ignorada (autor da sessão)
    - _Requirements: 13.2, 13.3, 13.4, 18.4_
  - [ ] 7.19 Escrever testes de ACESSO da rota de classificação de etapa
    - `tests/access/commercial-stage-type-routes.test.ts`: PATCH de `stage-type` e validação de `isFinal` em `pipes`; membro de outra unidade negado; sem confirmação recusado
    - _Requirements: 16.3, 13.8, 18.4_
  - [ ] 7.20 Escrever testes de ROTAS (erros) de Movimentação e Card
    - `tests/commercial/routes-errors-move-cards.test.ts` (serviço simulado): pular RD/RP, saída sem diagnóstico/PDF/plano/valor (422), conflito 409 `CARD_PHASE_CONFLICT`, PATCH de valor de Card fechado (409 `USE_VALUE_ADJUSTMENT_ROUTE`), data e valor inválidos (400), exclusão de Card com fechamento (409), criação direta em GANHO recusada; mensagens em português sem detalhe técnico
    - _Requirements: 3.2, 3.5, 3.8, 3.10, 3.11, 5.6, 7.3, 12.11_
  - [ ] 7.21 Escrever testes de ROTAS (erros) de anexo e extração
    - `tests/commercial/routes-errors-attachments.test.ts` e ajuste de `tests/funnel/proposal-extract-route.test.ts` (arquivo escrito só por esta tarefa): anexo da proposta fora da Etapa aceita (400 com a Etapa), arquivo falso, acima de 10 MB, 21ª versão nova recusada (com anexo legado no Card, o legado não conta), exclusão de `PROPOSTA` com ganho vigente (409 `PROPOSAL_LOCKED`), extração fora da RP, IA sem chave/cota
    - _Requirements: 6.2, 6.6, 6.9, 8.2, 8.7_
  - [ ] 7.22 Escrever testes de ROTAS (erros) de plano, valor e reversão
    - `tests/commercial/routes-errors-plan-value-reversal.test.ts`: plano sem unidades ou com unidade repetida (400 `INVALID_PROJECT_PLAN`), justificativa vazia (400 `BLANK_REQUIRED_TEXT`), justificativa acima de 1.000 caracteres, ajuste com Projeto `CONCLUIDO` (422 `PROJECT_COMPLETED`), Reabertura/Cancelamento com Projeto `EM_ANDAMENTO`/`CONCLUIDO` (422 `PROJECT_NOT_REVERSIBLE`)
    - _Requirements: 9.4, 9.5, 10.8, 10.9, 12.2, 12.3, 14.7_
  - [ ] 7.23 Escrever testes das rotas de criação de Card
    - `tests/commercial/routes-creation.test.ts`: precificação cria Card na RP com `createdDirectlyInRp`, recusa GANHO, funil sem etapa classificada mantém o comportamento atual; `POST /api/cards` recusa GANHO
    - _Requirements: 3.11, 5.10, 7.8_

  - [ ] 7.24 Criar as rotas de reunião `app/api/cards/[id]/meetings/route.ts` e `app/api/cards/[id]/meetings/[meetingId]/route.ts`
    - GET e POST em `meetings/route.ts`; PATCH e DELETE em `[meetingId]/route.ts` (dois arquivos independentes); `canViewUnit` para leitura (sem reuniões ocultas) e `canEditUnit` para escrita; janela de `meetingWindow` (agendar em Etapa anterior ou igual; realizada só na Etapa do tipo; RD também na RP criada direto), 422 com a Etapa aceita; 400 `INVALID_MEETING_DATETIME`; exclusão física recusada com fechamento comercial (409 `MEETING_USE_HIDE`); registrar ou agendar nunca muda a Etapa (D-41, D-56)
    - _Requirements: 4.4, 4.5, 4.9, 4.10, 4.11, 4.12, 4.13, 5.11, 13.4_
  - [ ] 7.25 Escrever testes de ACESSO e de erros das rotas de reunião
    - `tests/access/commercial-meetings-routes.test.ts` e `tests/commercial/routes-errors-meetings.test.ts` (rotas `meetings`, `hide` e `document`): personas do Overview (membro de outra unidade negado, sem sessão 401, pendente e inativo 403); data inexistente e horário inválido (400); reunião fora da janela (422 com a Etapa no texto); agendar com o Card em Etapa anterior sem mudar a Etapa; exclusão física com fechamento (409 `MEETING_USE_HIDE`); ocultar com fechamento e justificativa válida (reunião some da lista, evento `MEETING_HIDDEN` gravado, registro e documento preservados), sem fechamento (422), sem justificativa e com justificativa acima de 1.000 caracteres (400), repetida (sucesso sem novo evento); documento: formato inválido (415), acima de 10 MB (413), em reunião RP ou oculta (422), substituir antes do Fechamento e recusar depois (409 `MEETING_DOCUMENT_LOCKED`); autor da sessão, ignorando id forjado no corpo; Card criado direto na RP registra RD sem mudar de Etapa
    - _Requirements: 4.4, 4.5, 4.10, 4.11, 4.12, 4.13, 4.15, 4.16, 4.17, 6.2, 6.6, 6.8, 13.2, 13.3, 18.4_
  - [ ] 7.26 Criar `app/api/cards/[id]/meetings/[meetingId]/hide/route.ts`
    - POST (`canEditUnit`; corpo `{ justification }`, autor da sessão; só com `CommercialEvent` de fechamento no Card, senão 422 `MEETING_HIDE_NOT_ALLOWED`; justificativa vazia, só de espaços ou acima de 1.000 caracteres, 400; repetir é idempotente e responde sucesso sem novo evento); usa `hideMeeting` do serviço; não apaga a reunião nem o documento (D-58)
    - _Requirements: 4.15, 4.16, 4.17, 13.2, 13.4, 14.1_
  - [ ] 7.27 Criar `app/api/cards/[id]/meetings/[meetingId]/document/route.ts`
    - GET (`canViewUnit`; baixa o documento com `nosniff` e `Cache-Control: private, no-store`; 404 sem documento), POST (`canEditUnit`; só reunião RD não oculta, Etapa do Card conforme a janela; PDF, JPG/JPEG, PNG ou WebP pela assinatura do conteúdo, até 10 MB, 415 com a lista de formatos e 413; substitui o documento anterior da mesma reunião antes do Fechamento) e DELETE (`canEditUnit`; antes do Fechamento); depois do Fechamento POST de substituição e DELETE respondem 409 `MEETING_DOCUMENT_LOCKED`; autor da sessão; `CardActivity` pelo repositório (D-57)
    - _Requirements: 5.3, 6.1, 6.2, 6.5, 6.6, 6.8, 13.2, 13.4_

- [ ] 8. Painel de Negócios
  - [ ] 8.1 Implementar `lib/dashboards/commercial-metrics.ts` (puro)
    - A partir de linhas agregadas (por tipo de evento e data), calcular `CommercialCounts`: ganhos (Ganho_Vigente com Primeiro_Fechamento no período, uma vez por Card), revertidos (Reaberturas e Cancelamentos por data, cada tipo separado), perdidos (em PERDIDO agora, evento de perda mais recente no período), propostas concluídas (primeira conclusão da RP no período, sem os que saíram para PERDIDO) e propostas em aberto agora (sem filtro de período); Card sem Evento_Comercial correspondente nunca conta
    - _Requirements: 15.1, 15.2, 15.3, 15.4, 15.5, 15.6, 15.8, 15.14_
  - [ ] 8.2 Escrever testes unitários de `commercial-metrics.ts`
    - `tests/dashboards/commercial-metrics.test.ts`: limites do período em America/Sao_Paulo, período "tudo", Card fechado, reaberto e fechado de novo conta uma vez, Cancelamento fora de ganhos e dentro de revertidos, proposta que saiu para PERDIDO não conta, Cards de teste sem evento fora de todos os indicadores
    - _Requirements: 15.2, 15.3, 15.4, 15.5, 15.8, 15.14_
  - [ ] 8.3 Escrever property test: Contagens do painel não se sobrepõem
    - `tests/dashboards/commercial-metrics.p12.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário `Feature: fluxo-comercial-funil-dashboard, Property 12`
    - **Property 12: Contagens do painel não se sobrepõem**
    - **Validates: Requirements 15.2, 15.4, 15.5**
  - [ ] 8.4 Implementar `lib/dashboards/commercial-repository.ts`
    - Agregação no banco (`groupBy`/`count`) sobre `CommercialEvent` e sobre `Card` por `Phase.stageType`; nenhuma consulta lê `CardFieldValue`, `description`, dados de contato nem o binário dos anexos; código da unidade de vendas vem de `lib/commercial/config.ts`
    - _Requirements: 15.9, 15.11, 18.2_
  - [ ] 8.5 Ligar os indicadores comerciais ao painel da unidade de vendas
    - `lib/dashboards/service.ts`, `lib/dashboards/types.ts`, `lib/dashboards/repository.ts` (excluir da contagem de cards por Etapa de GANHO o Card cancelado) e `app/api/dashboards/units/[code]/route.ts`: os novos indicadores só aparecem para a unidade de vendas, com as mesmas permissões e o mesmo escopo (`canViewUnitDashboard`, `progressScope`); respostas sem valores de campos de Cards; indicadores comerciais distintos dos de projetos por estado, sem somá-los
    - Estes arquivos são escritos só por esta tarefa
    - _Requirements: 15.1, 15.7, 15.9, 15.10, 15.11, 15.12, 15.13_
  - [ ] 8.6 Escrever testes de ACESSO do painel comercial
    - `tests/access/commercial-dashboard-routes.test.ts`: unidade de vendas × outra unidade, personas do Overview, resposta sem valores nem campos de Cards
    - _Requirements: 15.11, 15.12, 18.4_
  - [ ] 8.7 Exibir os indicadores no painel de Negócios
    - Novo `components/dashboards/CommercialSummary.tsx` (ganhos, revertidos por tipo, perdidos, propostas concluídas e em aberto agora) e ligação na página `app/paineis/unidades/[code]/page.tsx` somente para a unidade de vendas lida da configuração; `PeriodSelector` existente; estados de carregamento/vazio/erro; texto que indica que ganho comercial não é faturamento nem projeto concluído
    - _Requirements: 15.1, 15.9, 15.10, 17.1_

- [ ] 9. Interface
  - [ ] 9.1 Acrescentar dica e formatação de valores em `lib/ui/format.ts`
    - Dica de formato para campos monetários, exibição em reais e conversão só do inequívoco (usa `lib/commercial/money.ts`); valores ambíguos nunca são corrigidos em silêncio
    - _Requirements: 10.14, 16.10_
  - [ ] 9.2 Criar `components/commercial/ProjectPlanEditor.tsx`
    - Lista de unidades com ordem (botões "mover para cima/baixo" acessíveis por teclado), quantidade planejada de pessoas, prazo geral e prazo por unidade, aviso de unidade repetida, "Usar sugestão da IA" (rótulo "a conferir"); editável somente para quem tem o papel (a rota continua sendo a autoridade); somente leitura para os demais
    - _Requirements: 8.13, 8.14, 9.1, 9.2, 9.8, 13.6, 2.7_
  - [ ] 9.3 Criar `components/commercial/ValueComparison.tsx` e `ValueAdjustmentModal.tsx`
    - Valor original e valor final lado a lado com a diferença absoluta e percentual e campo de justificativa quando diferirem; modal de Ajuste_de_Valor com justificativa obrigatória; aviso de divergência com o PDF ou com a precificação mantendo o valor confirmado pela pessoa
    - _Requirements: 8.10, 10.5, 10.6, 10.11, 10.14_
  - [ ] 9.4 Criar `components/commercial/ReversalModals.tsx`
    - Modais de confirmação para Reabrir (com escolha da Etapa aberta de destino) e Cancelar, com justificativa obrigatória e mensagem do servidor com `role="alert"`; orientação "cancele a execução na tela do projeto" quando o servidor devolver `PROJECT_NOT_REVERSIBLE`
    - _Requirements: 12.1, 12.2, 12.3, 12.12, 2.7_
  - [ ] 9.5 Criar `components/commercial/CommercialHistory.tsx`
    - Eventos comerciais em ordem cronológica, distintos dos comentários, com autor, data, valores antes e depois e justificativa; eventos de ocultação de reunião com a justificativa e os dados da reunião (tipo, marcada, realizada); indicação de Card cancelado
    - _Requirements: 14.3, 10.11, 4.15_
  - [ ] 9.6 Criar `components/commercial/StageTypeClassifier.tsx`
    - Ação explícita de classificação de etapas do funil com o tipo sugerido pelo nome, escolha manual quando não houver correspondência, confirmação antes de gravar e rótulos neutros da configuração
    - _Requirements: 16.3, 16.4, 17.2_
  - [ ] 9.7 Reescrever `components/modals/CardAttachmentSection.tsx` em dois blocos
    - Só o bloco "PDF da proposta" (o documento do diagnóstico passa a viver dentro de cada reunião RD, em `CardMeetings`, tarefa 9.17; D-57), com histórico de versões novas somente leitura; anexos legados de teste não são exibidos nem usados (D-59); extração por IA oferecida somente ao anexar com o Card em RP e nunca ao anexar nova versão em Ganho_Vigente; exclusão do PDF da proposta indisponível, com orientação de anexar nova versão; usa a rota `attachment/PROPOSTA`
    - Arquivo escrito só por esta tarefa
    - _Requirements: 6.1, 6.7, 6.9, 8.3, 8.15, 2.7_
  - [ ] 9.8 Estender `components/modals/PhaseTransitionModal.tsx`
    - Seções condicionais: reuniões registradas (`CardMeetings`, tarefa 9.17: marcada, realizada, anotações e documento, com dica de formato; a saída de REUNIAO_MARCADA pede o agendamento da primeira reunião RD; o Card criado direto na RP registra a reunião RD e o diagnóstico nesta janela, sem mudar de Etapa), diagnóstico (texto, ou documento PDF, JPG/JPEG, PNG ou WebP anexado a uma reunião RD), PDF da proposta com o texto "finalizada pela Diretoria de Projetos", valor original da proposta (campo obrigatório só na primeira saída da RP, pré-preenchido com a sugestão da IA a conferir, D-49), plano do projeto (`ProjectPlanEditor`, com a evidência da sugestão da IA ao lado de cada unidade) e, em GANHO, os dois valores lado a lado, justificativa e confirmação explícita do Fechamento; lista cada pendência em texto, mantém o botão desabilitado enquanto houver pendência, mantém a janela aberta e o Card na origem se a gravação falhar; foco preso, `htmlFor`, `role="alert"`
    - _Requirements: 2.2, 2.3, 2.4, 2.5, 2.7, 2.8, 2.10, 4.8, 5.8, 5.11, 7.6, 7.9, 8.17, 10.5, 11.8, 11.10_
  - [ ] 9.9 Atualizar `components/modals/CardDetailModal.tsx`
    - Usar `stageType` em vez de `isProposalPhaseName`; exibir os dois valores e o histórico de ajustes, o histórico comercial, o editor do plano na RP, os botões Reabrir, Cancelar e Ajustar valor (ocultos ou desabilitados sem permissão), a marca "cancelado", a orientação ao tentar excluir Card com fechamento e o link "Abrir no Funil" já existente
    - _Requirements: 1.8, 2.9, 10.11, 12.12, 13.6, 14.3_
  - [ ] 9.10 Atualizar `components/kanban/KanbanBoard.tsx` e `KanbanCard.tsx`
    - Consultar `dryRun` apenas em movimentos para frente; mover para trás ou reordenar sem exigir campos novos (exceto Card em GANHO, que abre o modal de Reabertura com justificativa); marca "cancelado" no cartão
    - _Requirements: 2.1, 2.6, 12.13, 12.14_
  - [ ] 9.11 Ligar o classificador de etapas à página do funil
    - Incluir `StageTypeClassifier` em `app/pipe/page.tsx` (ou na página de funil que lista as etapas, confirmando por busca) para quem tem `canEditUnit`, sem alterar a edição de Etapas existente
    - _Requirements: 16.3, 2.9_
  - [ ] 9.12 Escrever testes dos componentes novos
    - `tests/commercial/components/*.test.tsx` (`// @vitest-environment jsdom`): `ProjectPlanEditor` (reordenar por teclado, unidade repetida, somente leitura), `ValueComparison` e `ValueAdjustmentModal` (diferença, justificativa obrigatória), `ReversalModals` (foco preso, Esc, `role="alert"`), `CommercialHistory` e `StageTypeClassifier` (sugestão e confirmação); `tests/ui/design-guard.test.ts` continua passando
    - _Requirements: 2.7, 2.8, 9.2, 10.5, 12.2, 14.3, 16.3_
  - [ ] 9.13 Atualizar `tests/ui/card-attachment.test.tsx`
    - Bloco único do PDF da proposta, histórico de versões novas; anexos legados de teste não são exibidos nem usados (D-59); extração só na RP, exclusão indisponível; arquivo escrito só por esta tarefa
    - _Requirements: 6.1, 6.9, 8.15_
  - [ ] 9.14 Atualizar `tests/ui/phase-transition-modal.test.tsx`
    - Pendências por tipo de etapa, botão desabilitado, cancelamento descarta valores não salvos, falha de gravação mantém a janela, confirmação do Fechamento; arquivo escrito só por esta tarefa
    - _Requirements: 2.2, 2.3, 2.4, 2.5, 2.10, 11.10_
  - [ ] 9.15 Atualizar `tests/ui/card-detail-modal.test.tsx`
    - Valores, histórico, botões por permissão, marca "cancelado", orientação de exclusão; arquivo escrito só por esta tarefa
    - _Requirements: 10.11, 12.12, 13.6_
  - [ ] 9.16 Escrever testes do Kanban em GANHO
    - `tests/commercial/components/kanban-ganho.test.tsx`: arrastar Card de GANHO para etapa anterior abre o modal de Reabertura; mover para trás nas demais etapas não pede campos; `dryRun` só para frente
    - _Requirements: 2.1, 2.6, 12.14_

  - [ ] 9.17 Criar `components/commercial/CardMeetings.tsx`
    - Lista das Reuniao_Registrada não ocultas do Card (tipo, marcada, realizada, anotações e documento) e formulário de nova reunião com data e horário e dica de formato; oferece só as combinações aceitas por `meetingWindow` (agendar em Etapa anterior ou igual, realizada na Etapa do tipo, RD também na RP criada direto), sem mudar a Etapa; enviar, baixar e substituir o documento do diagnóstico por reunião RD (PDF, JPG/JPEG, PNG ou WebP, até 10 MB; substituir só antes do Fechamento); depois do Fechamento, ação "Ocultar reunião" em modal com justificativa obrigatória e aviso de que o registro continua no histórico; rótulos vindos de `lib/commercial/config.ts`; mensagens do servidor com `role="alert"`; foco, `htmlFor` e teclado; `components/ui` e tokens
    - _Requirements: 4.4, 4.8, 4.9, 4.10, 4.12, 4.13, 4.15, 5.11, 6.5, 6.8, 2.7_
  - [ ] 9.18 Escrever testes do componente `CardMeetings`
    - `tests/commercial/components/card-meetings.test.tsx` (`// @vitest-environment jsdom`): lista e formulário, tipo oferecido por Etapa, agendar sem mudar a Etapa, Card criado direto na RP registra a RD sem mudar de Etapa, data e horário inválidos com `role="alert"`, documento da reunião RD (enviar, substituir antes do Fechamento, bloqueado depois), "Ocultar reunião" só depois do Fechamento com justificativa obrigatória e reunião oculta fora da lista; `tests/ui/design-guard.test.ts` continua passando
    - _Requirements: 4.4, 4.5, 4.10, 4.12, 4.15, 4.16, 5.11, 6.8, 2.7_

- [ ] 10. Testes de integração com banco (`scitec_test`)
  - [ ] 10.1 Fluxo completo do Fechamento
    - `tests/commercial/integration/fluxo-completo.int.test.ts` com `assertTestDatabase()`: Reunião marcada → RD (diagnóstico) → RP (PDF e plano confirmado) → GANHO (valor final e confirmação) com o repositório e o `PlanReader` reais; verifica `CommercialEvent`, `Card.originalProposalValue`/`finalNegotiatedValue` e o `Project` criado por `createProjectFromCardPlan` com as etapas do plano e `ProjectEvent.metadata.capacity = 'COMMERCIAL_EDITOR'` nos eventos de criação (só depois da tarefa 12.1 da Spec de execução); fechar de novo cria um só Primeiro_Fechamento
    - _Requirements: 3.3, 10.1, 10.2, 11.1, 11.4, 11.11, 11.12_
  - [ ] 10.2 Concorrência da Movimentação
    - `tests/commercial/integration/concorrencia.int.test.ts`: duas Movimentações simultâneas do mesmo Card; uma aplicada e a outra com 409 `CARD_PHASE_CONFLICT`
    - _Requirements: 3.5_
  - [ ] 10.3 Atomicidade do Fechamento com a execução
    - `tests/commercial/integration/atomicidade.int.test.ts`: quando `createProjectFromCardPlan` lança (leitor de plano que falha), nada da Movimentação persiste (fase, valores, `CommercialEvent`, `CardActivity`)
    - **Property 11: Transação é tudo ou nada com a execução**
    - **Validates: Requirements 3.3, 3.4**
  - [ ] 10.4 Reversão comercial com o Projeto real
    - `tests/commercial/integration/reversao.int.test.ts`: Reabertura e Cancelamento com Projeto `AGUARDANDO_ALOCACAO` (Projeto cancelado na mesma transação), `CANCELADO` (permitido) e `EM_ANDAMENTO`/`CONCLUIDO` (recusado); Card cancelado fora da contagem de GANHO; novo Fechamento cria outro Projeto; o evento `COMMERCIAL_REVERSAL` do Projeto grava `capacity = 'COMMERCIAL_EDITOR'` e nenhum `delegatedById` (só depois da tarefa 12.1 da Spec de execução); Reabertura e Cancelamento devolvem o plano a rascunho
    - _Requirements: 12.3, 12.5, 12.6, 12.7, 12.9, 12.10, 11.11_
  - [ ] 10.5 Anexos legados, versões e exclusão
    - `tests/commercial/integration/anexos.int.test.ts`: a linha legada de `CardAttachment` continua intacta, é lida como anexo antigo sem número de versão e não conta no limite; versões novas de `PROPOSTA` começam em 1; documento do diagnóstico ligado a uma reunião RD em `CardDocumentAttachment` (um por reunião; o `CHECK` rejeita documento sem reunião); versões anteriores legíveis com o mesmo conteúdo; exclusão de `PROPOSTA` com ganho vigente bloqueada; exclusão física de Card com fechamento bloqueada pelo banco
    - _Requirements: 6.7, 6.9, 6.10, 12.11, 16.6_
  - [ ] 10.6 Painel comercial com dados reais
    - `tests/commercial/integration/dashboard.int.test.ts`: limites do período, Card fechado/reaberto/fechado contado uma vez, cancelados em revertidos, Cards sem evento fora dos indicadores, cards por Etapa sem o cancelado em GANHO
    - _Requirements: 15.2, 15.3, 15.4, 15.5, 15.7, 15.14_
  - [ ] 10.7 Plano e valores com banco
    - `tests/commercial/integration/plano-valores.int.test.ts`: plano alterado depois de confirmado volta a não confirmado e bloqueia o Fechamento; ajustes de valor mantêm o valor original e produzem histórico completo e ordenado; ajuste bloqueado com Projeto `CONCLUIDO`
    - _Requirements: 9.6, 9.8, 10.6, 10.7, 10.9, 10.10, 10.11_

  - [ ] 10.8 Reuniões, Card criado direto na RP e legado em Ganho
    - `tests/commercial/integration/reunioes-legado.int.test.ts` com `assertTestDatabase()`: reunião só marcada não libera a saída da RD; Card criado direto na RP registra a reunião RD e o diagnóstico sem mudar de Etapa e conclui a RP; Card_Legado_em_Ganho (GANHO sem `CLOSED_WON`) recusa Reabertura, Cancelamento, ajuste e movimento para fora de GANHO sem gravar nada, e não conta nos indicadores; reabrir um ganho cancelado limpa `cancelledAt` e mantém o evento de cancelamento; Reabertura e Cancelamento devolvem o plano a rascunho com as unidades intactas; a 21ª versão nova do PDF é recusada; a saída de REUNIAO_MARCADA exige reunião RD com data marcada; agendar a RP com o Card na RD não muda a Etapa; depois do Fechamento, ocultar uma reunião a tira da lista e do gate, grava `MEETING_HIDDEN` e preserva o registro e o documento no banco
    - _Requirements: 4.1, 4.3, 4.10, 4.12, 4.15, 5.10, 6.12, 9.12, 12.9, 12.16, 15.14_

- [ ] 11. Documentação
  - [ ] 11.1 Atualizar `docs/PLANO-INTEGRACAO.md`
    - Registrar na seção 8 a etapa desta Spec (branch, decisões D-41 a D-61, limitações e lacunas remanescentes), a linha da tabela de etapas e, na seção 4, a regra de "ganho comercial não é faturamento" e as novas funções de permissão; informar que a migração **não** foi aplicada fora de `scitec_test`
    - _Requirements: 16.1, 16.9, 15.10_
  - [ ] 11.2 Atualizar `docs/HANDOFF.md`
    - Registrar as pendências técnicas abertas, a dependência de troca das portas provisórias em `lib/execucao/route-deps.ts` e do leitor de bytes do PDF (D-1), a decisão de capacidade `COMMERCIAL_EDITOR` e a tarefa 6.13 já concluída, a ordem de implantação (migração antes do código), a regra de nenhuma limpeza de dados de teste (inclusive dos anexos legados de proposta, D-59) e o que **não foi verificado** (migração fora de `scitec_test`, IA real, fluxo no navegador)
    - _Requirements: 16.9, 16.12, 18.3_

- [ ] 12. Verificações finais e entrega
  - [ ] 12.1 Rodar as verificações automáticas
    - `npm test`, `npx tsc --noEmit` e `npm run build`; `npm run test:int` **somente** com `TEST_DATABASE_URL` de um banco terminado em `_test` (nunca `RUN_DB_TESTS=1 npm test`, nunca `scitec_dev`/produção); não rodar seed nem `prisma migrate reset`; confirmar `tests/ui/design-guard.test.ts` verde
    - _Requirements: 18.3, 18.4, 18.5, 18.7_
  - [ ] 12.2 Preparar a entrega
    - Roteiro manual de teclado, leitor de tela e temas claro/escuro no texto do PR; registrar como **não verificado** o que não foi executado (migração fora do `scitec_test`, IA com chave real, fluxo no navegador, troca das portas em `route-deps.ts`); commits `[kiro] T<n>: ...` na branch `etapa-10-fluxo-comercial`, PR com base na branch mais recente; não editar `tasks.meta.json` nem `.config.kiro` manualmente
    - _Requirements: 16.1, 18.7_

## Notes

- Cada propriedade das Correctness Properties (1 a 24) tem sub-tarefa e arquivo próprios. As Properties 1 a 10, 12 e 13 a 24 rodam offline sobre módulos puros (`gate`, `engine`, `money`, `card-attachment`, `meetings`, `engine-actor`, `commercial-metrics`); a Property 10 também é provada com Postgres na 10.2, e a Property 11 é verificada **só** por teste de integração (10.3), porque exige transação real.
- As decisões do gate e do ciclo comercial ficam em funções puras (`lib/funnel-gate.ts`, `lib/commercial/engine.ts`) para os testes de propriedade rodarem offline; os repositórios só aplicam o resultado e gravam os eventos. Isso detalha o `design.md` sem alterar nenhuma regra. O `lib/commercial/repository.ts` do design foi dividido por área (`repo-events`, `repo-documents`, `repo-plan`, `repo-value`, `repo-reversal`, `repo-move`, `repo-stage-type`) para evitar conflitos entre tarefas paralelas.
- As permissões comerciais ficam em `lib/permissions.ts` (R13.1), e não em `lib/commercial/permissions.ts` como o design citava.
- A integração com Postgres (4.4, 10.1 a 10.7) fica pulada sem `npm run test:int` e exige um banco descartável `*_test`. Nenhuma tarefa aplica migração em banco de desenvolvimento ou produção; a aplicação acontece no deploy, pela pessoa responsável, com a migração **antes** do código novo.
- Regra do grafo: nenhuma tarefa da mesma onda escreve no mesmo arquivo. Sequências forçadas por arquivo compartilhado: `4.1 → 4.2 → 4.3` (`prisma/schema.prisma`, migração, cliente gerado); `3.1 → 3.3` (`lib/funnel-gate.ts` consumido por `lib/funnel-template.ts`); `9.7 → 9.8 → 9.9 → 9.10` (modais e quadro compartilham componentes); `7.2 + 9.7 + 9.9 → 7.13` (a rota antiga só é removida quando nada mais a usa); `6.1 → 6.3/6.4/6.6 → 6.7 → 6.9` (cada repositório importa o anterior); `6.13 → 6.6/6.7` (o `EngineActor` comercial vem de `lib/commercial/engine-actor.ts`, escrito só pela 6.13); `7.24 → 7.25` e `7.26/7.27 → 7.25` (os testes das rotas de reunião só rodam depois de todas elas); `8.4 → 8.5` (`lib/dashboards/*`). `lib/permissions.ts` só é escrito pela 5.1; `lib/commercial/validations.ts` só pela 2.7; `lib/commercial/config.ts` só pela 2.2; arquivos de teste já existentes têm um único dono (3.11, 3.12, 3.13, 7.14, 7.21, 9.13, 9.14, 9.15).
- Tarefas da mesma onda rodam em paralelo na mesma árvore de trabalho: `tsc`, `build` e `npm test` completos dentro de uma tarefa só valem para os arquivos dela; a verificação global autoritativa é a 12.1, que só começa depois de todas as demais. A geração do cliente Prisma (4.3) precisa terminar antes das tarefas que importam os modelos novos (ondas 4 em diante).
- **Dependência D-2 (resolvida):** a tarefa 12.1 da Spec de execução acrescentou `COMMERCIAL_EDITOR` ao contrato, DTO, leitura de eventos e rótulo. A 6.13 desta Spec também foi concluída. A 6.14 testa o autor comercial nesta Spec e não depende do teste complementar 12.2 da execução.
- **Dependência D-1 (fora desta Spec):** `lib/execucao/route-deps.ts` ainda usa leitores provisórios (valor `null`; PDF lido só de `CardAttachment`) e `getProposalPdfFile` lê apenas a linha legada. A troca pelas portas reais da 6.5 e pelo leitor de bytes da versão atual é do dono da Spec de execução; esta Spec não edita `lib/execucao/*`. Sem essa troca, o resumo do Projeto não mostra o valor previsto nem as versões novas do PDF.

### Bloqueios resolvidos (B-1 a B-8) e pendências técnicas fechadas

As decisões D-41 a D-54 estão em `requirements.md` (seção B) e no `design.md`. Nenhuma tarefa abaixo depende mais de resposta do usuário por causa destes itens.

| Bloqueio ou pendência | Resolvido por | Efeito nas tarefas |
|---|---|---|
| **B-1** (PT-1, PT-13) campos de reunião, várias reuniões de diagnóstico, Card criado direto na RP | D-41 | `CardMeeting` (4.1), `meetings.ts` (2.6), `repo-meetings.ts` (6.12), rotas (7.24), componente (9.17); 2.2, 3.1 e 3.3 sem dependência pendente |
| **B-2** (PT-4) formatos de imagem do diagnóstico | D-42 | PDF, JPG/JPEG, PNG e WebP por assinatura (3.2, 3.13, 3.24, 7.2) |
| **B-3** (PT-5, PT-6) esquema da sugestão da IA e plano depois da Reversão | D-43, D-44 | Sugestão com evidência, sem prazo e sem tamanho (7.3); plano volta a rascunho (3.4, 3.23, 6.3, 6.6) |
| **B-4** (PT-8) Reabertura sem evento de fechamento | D-45 | Card_Legado_em_Ganho recusado, sem evento retroativo (3.4, 3.26, 6.6, 7.1, 10.8) |
| **B-5** origem do valor original e conversão dos valores textuais | D-49, D-50 | Valor original informado na primeira saída da RP (3.1, 6.7; R7.9); nenhuma conversão (4.2, 4.4) |
| **B-6** (PT-12) rota de leitura, estado ao reabrir cancelado, retenção de versões | D-46, D-47, D-48 | Rota `commercial` (7.8); `cancelledAt` limpo (6.6); limite de 20 versões (3.4, 3.25, 6.2, 7.2) |
| **B-7** (PT-10, R16.12) antes e depois da migração | D-51 | Migração antes do código; código anterior segue funcionando sobre o banco migrado (4.2, 4.4, 11.2) |
| **B-8** contrato com a Spec de execução e carimbo da migração | D-52, D-53 | Assinaturas reais em 1.1, 6.6 e 6.7; carimbo posterior a `20261205160857` em 4.2 |

### Lacunas remanescentes (sem resposta; não decididas pelo agente)

As decisões D-55 a D-61 resolveram L-1 a L-4. Permanecem L-5 (nome de branch, sem impacto de produto) e L-6 (compatibilidade técnica, sem bloqueio).

- **L-1 (resolvida por D-61):** todo evento comercial de fechamento/reversão usa `COMMERCIAL_EDITOR`, mesmo se o autor também for gerente; o rótulo é "Edição comercial do Card" e nenhum relatório novo agrupa por essa capacidade. A tarefa 12.1 da Spec de execução e a tarefa 6.13 desta Spec estão concluídas.
- **L-2 Janelas de registro de reunião: resolvida** pelas decisões D-55 e D-56 (tabela de `meetingWindow` no design).
- **L-3 Limite de versões do diagnóstico: resolvida** pela decisão D-57 (10 MB por documento, um por reunião RD, sem outro limite de quantidade).
- **L-4 (resolvida pelas decisões confirmadas):** anexos legados são ignorados pelo fluxo novo e não contam; Card_Legado_em_Ganho não pode ser movido para fora de GANHO nem por arraste; reunião oculta não satisfaz gates após uma Reabertura; após o Fechamento, substituir/remover documento de reunião é bloqueado e a reunião pode ser ocultada com justificativa; Reabertura e Cancelamento devolvem o plano a rascunho. Esses comportamentos constam dos requisitos, design e tarefas.
- **L-5 Nome da branch.** `etapa-10-fluxo-comercial` é sugestão a confirmar (já registrado em Convenções); não bloqueia nenhuma tarefa de código.
- **L-6 (decisão pendente):** `CardMeeting.scheduledAt` é a fonte de verdade para o agendamento da primeira RD e para o gate de `REUNIAO_MARCADA` (D-55). Os campos configuráveis antigos `meeting_date`/`meeting_time` permanecem para compatibilidade com funis existentes; não devem exigir preenchimento duplicado pela pessoa. A sincronização automática com esses campos aguarda confirmação do dono.

## Task Dependency Graph

```json
{
  "waves": [
    {"id": 0, "tasks": ["1.1"]},
    {"id": 1, "tasks": ["1.2", "2.1", "2.3", "2.4", "2.5", "4.1", "5.1", "8.1"]},
    {"id": 2, "tasks": ["2.2", "2.7", "2.8", "2.9", "2.10", "2.11", "2.12", "2.13", "3.1", "3.2", "3.4", "4.2", "5.2", "8.2", "8.3"]},
    {"id": 3, "tasks": ["2.6", "3.3", "3.5", "3.6", "3.7", "3.8", "3.9", "3.10", "3.11", "3.12", "3.13", "3.14", "3.15", "3.16", "3.17", "3.18", "3.19", "3.20", "3.21", "3.22", "4.3", "7.3", "9.1", "3.23", "3.24", "3.25", "3.26"]},
    {"id": 4, "tasks": ["2.14", "2.15", "2.16", "4.4", "6.1", "6.2", "6.8", "6.13", "7.11", "7.12", "7.14", "8.4", "9.2", "9.3", "9.4", "9.5", "9.6", "9.7", "9.17"]},
    {"id": 5, "tasks": ["6.3", "6.4", "6.5", "6.6", "6.14", "7.10", "7.23", "8.5", "9.8", "6.12"]},
    {"id": 6, "tasks": ["6.7", "6.11", "8.6", "8.7", "9.9", "9.10", "9.11", "9.12", "9.13", "9.14", "9.18"]},
    {"id": 7, "tasks": ["6.9", "9.15", "9.16"]},
    {"id": 8, "tasks": ["6.10", "7.1", "7.2", "7.4", "7.5", "7.6", "7.7", "7.8", "7.9", "7.24", "7.26", "7.27"]},
    {"id": 9, "tasks": ["7.13", "7.15", "7.16", "7.17", "7.18", "7.19", "7.20", "7.21", "7.22", "10.1", "10.2", "10.3", "10.4", "10.5", "10.6", "10.7", "7.25", "10.8"]},
    {"id": 10, "tasks": ["11.1", "11.2"]},
    {"id": 11, "tasks": ["12.1"]},
    {"id": 12, "tasks": ["12.2"]}
  ]
}
```
