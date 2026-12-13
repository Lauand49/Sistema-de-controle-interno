# Implementation Plan: Fluxo comercial do funil de vendas e indicadores de vendas

## Overview

Implementação incremental em TypeScript (Next.js 14 App Router + Prisma/Postgres), seguindo o `design.md` e o `requirements.md` desta Spec como fonte de verdade. Ordem pensada para reduzir retrabalho: branch e linha de base → módulos puros (tipo de etapa, valores, validadores, regras de passagem, motor de decisão comercial) → modelo de dados e migração → permissões → repositórios e serviço → rotas → painel de Negócios → interface → testes de integração → documentação e verificações.

Escopo: somente a Spec `fluxo-comercial-funil-dashboard`. **Não há tarefa para a Spec `execucao-projetos` nem alteração em `lib/execucao/*`.** O contrato com a execução é cumprido por esta Spec assim:

- fornece as implementações reais das portas de `lib/execucao/ports.ts` (`PlanReader`, `CardValueReader`, `ProposalPdfReader`) sobre `CardProjectPlan`/`CardProjectPlanUnit` confirmados, `Card.finalNegotiatedValue` e a versão atual do PDF da proposta (tarefa 6.5);
- chama `createProjectFromCardPlan(tx, { plans }, cardId, closedBy, now?)` (de `lib/execucao/repository.ts`) **dentro da transação do Fechamento** (tarefa 6.7; D-52), com `closedBy` montado por `buildCommercialEngineActor` (capacidade `COMMERCIAL_EDITOR`, tarefa 6.13; D-61);
- chama `cancelProjectByCommercialReversal(tx, projectId, actor, now?)` na Reabertura e no Cancelamento comerciais com o Projeto `AGUARDANDO_ALOCACAO` (o `projectId` é lido do Projeto não cancelado do Card), com `actor` montado pelo mesmo `buildCommercialEngineActor`, e mapeia a recusa do módulo de execução com `EM_ANDAMENTO` ou `CONCLUIDO` (tarefa 6.6; D-52, D-61).

A troca das portas provisórias de `lib/execucao/route-deps.ts` pelas reais já foi feita (D-1, resolvida; ver Notes): `getExecucaoService` usa `commercialCardValueReader` e `commercialProposalPdfReader`, e `getProposalPdfFile` usa `readCurrentProposalPdfFile` (`lib/commercial/execucao-ports.ts`). O quarto valor de capacidade `COMMERCIAL_EDITOR` pertence à Spec de execução (D-51); sua tarefa 12.1 foi concluída e a tarefa 6.13 desta Spec também foi concluída.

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
- Se surgir dúvida de produto durante a implementação, parar e perguntar; os bloqueios B-1 a B-8 e as lacunas L-1 a L-4 foram resolvidos pelas decisões D-41 a D-61; L-5 é operacional e L-6 foi aprovada (a reunião registrada é a fonte de verdade, sem sincronizar os campos legados de reunião); D-65 e D-66 decidem o destino sem classificação (reabertura recusa antes de gravar; bloqueio só no fluxo comercial, sendo a unidade de vendas o critério), conforme Notes; D-67 decide o conflito entre o valor digitado e o sugerido pelo PDF (escolha explícita, sem gravar).

## Tasks

- [x] 1. Branch e linha de base
  - [x] 1.1 Registrar a verificação atual (branch já existente)
    - A branch `etapa-10-fluxo-comercial` já existe e não é recriada; nenhum commit direto em `main` nem em `etapa-*` existentes
    - Verificação atual sobre o diff local, sem commit (2026-12-10): `npx tsc --noEmit` limpo e `npm run build` passando nesta execução; referência da rodada anterior de `npm test` offline: 3299 passando, 82 ignorados, 0 falhas (317 arquivos). Não é linha de base histórica (registro em `docs/HANDOFF.md`)
    - Confirmar por leitura (sem editar) que `lib/execucao/ports.ts` e as funções `createProjectFromCardPlan` e `cancelProjectByCommercialReversal` de `lib/execucao/repository.ts` existem, e anotar as assinaturas reais: `createProjectFromCardPlan(tx, { plans }, cardId, closedBy, now?)` e `cancelProjectByCommercialReversal(tx, projectId, actor, now?)` (D-52; o design já usa essas assinaturas)
    - Não rodar `prisma migrate dev/reset`, seed nem testes de integração contra `scitec_dev` ou produção (AGENTS.md)
    - _Requirements: 16.1, 18.7_
  - [x] 1.2 Preservar o oráculo do comportamento atual do gate
    - Criar `tests/funnel/support/legacy-funnel-gate.ts` com uma cópia **autônoma** (sem importar `lib/funnel-gate.ts` nem `lib/validations.ts`) de `phaseKind`, `computeTransition` e das funções de diagnóstico de que ele depende, extraída do estado atual do repositório (`git show HEAD:lib/funnel-gate.ts` e `HEAD:lib/validations.ts`), antes de qualquer reescrita
    - Serve só de oráculo para a Property 1 e para os testes de compatibilidade; não é importado por código de produção
    - _Requirements: 1.3, 4.7, 5.9, 7.8_

- [x] 2. Módulos puros e configuração
  - [x] 2.1 Implementar `lib/stage-type.ts` (puro e isomórfico)
    - `STAGE_TYPES`, `StageType`, `UNIQUE_STAGE_TYPES`, `suggestStageType(phaseName)` (só para a ação de classificação; nunca chamada pela Movimentação) e `validatePipeStageTypes(phases)` (unicidade por tipo único e GANHO/PERDIDO obrigatoriamente `isFinal`), conforme o design; reaproveitar `normalizePhaseName` de `lib/validations.ts` sem alterá-lo
    - Mensagens de erro em português
    - _Requirements: 1.1, 1.2, 1.5, 1.6, 1.7, 16.3, 16.4_
  - [x] 2.2 Criar a configuração comercial por dados em `lib/commercial/config.ts`
    - Código da unidade de vendas (hoje `NEGOCIOS`), rótulos neutros por `StageType` (ex.: "Reunião de diagnóstico" para RD), tipos padrão do funil inicial da SciTec, nomes dos campos de agendamento da reunião marcada (`meeting_date`, `meeting_time`, F-4), do registro do diagnóstico (`diagnostic_conclusions`) e dos valores, tipos de reunião (`RD`, `RP`), rótulos de reunião ("Marcada", "Realizada", "Ocultar reunião"), formatos aceitos do Documento_do_Diagnostico (D-42, D-57), limite de 20 versões novas do PDF da proposta (D-47, D-59) e limite de justificativa (1.000 caracteres), no padrão de `lib/navigation/config.ts`; nenhum "RD", "RP", "Diagnóstico" ou "Proposta" fixo em componente ou regra
    - Reuniões RD e RP não usam campos de `CardFieldValue`: são registros `CardMeeting` (D-41; resolve o bloqueio B-1); a "Reunião marcada" é o agendamento da primeira reunião RD (D-55)
    - _Requirements: 1.10, 4.9, 6.12, 17.1, 17.2, 17.3, 17.6_
  - [x] 2.3 Definir tipos e DTOs em `lib/commercial/types.ts`
    - `CommercialEventType` (`RP_CONCLUDED`, `PLAN_CONFIRMED`, `CLOSED_WON`, `LOST`, `VALUE_ADJUSTED`, `REOPENED`, `CANCELLED`, `MEETING_HIDDEN`), `CommercialEventDTO` (com `meeting` opcional), `HiddenMeetingSnapshotDTO`, `ValueHistoryDTO`, `ProjectPlanDTO`, `MeetingDTO` (com `document` sem binário), `CardCommercialDTO` (histórico comercial, `ValueHistoryDTO`, plano, marca de cancelado, marca `legacyWon` e versões novas do PDF; anexos legados não entram no DTO, D-59), `PlanDraftSuggestionDTO` (unidades existentes com `evidence`, sem prazo e sem tamanho de equipe, D-43), `CardGateFacts` (fatos do Card lidos do banco para o gate: valores de campos, existência de ao menos uma versão nova do PDF da proposta, plano confirmado, valor original congelado, valor final, `createdDirectlyInRp`, lista de `meetings` não ocultas com `type`, `scheduledAt`, `heldAt` e `hasDocument`, estado de ganho vigente e `legacyWon`) e funções puras `serializeEventMetadata`/`parseEventMetadata` (JSON)
    - Sem Prisma, sem Node, sem `server-only`; DTOs sem conteúdo binário e sem valores de campos de terceiros
    - _Requirements: 4.9, 8.13, 14.1, 14.4, 14.8, 18.2, 18.6_
  - [x] 2.4 Implementar `lib/commercial/money.ts` (puro)
    - Conversão texto → decimal só para o formato inequívoco `"1234.56"` (ponto decimal, sinal opcional; qualquer outra entrada devolve "sem conversão segura"), usada para valores novos informados por pessoas e **nunca** para converter valores textuais existentes (D-50), formatação para exibição em reais, validação "número maior que zero com duas casas", diferença absoluta e percentual entre valor original e final (aritmética decimal sem `float`)
    - _Requirements: 3.9, 10.2, 10.3, 10.4, 10.5, 10.14, 16.10_
  - [x] 2.5 Implementar `lib/commercial/validators.ts` (puro)
    - Justificativa (texto vazio ou só de espaços recusado; máximo de 1.000 caracteres), data `AAAA-MM-DD` existente no calendário, horário `HH:MM`, e validação de campos `CURRENCY`/`DATE`
    - Mensagens em português; sem dependência de rede
    - _Requirements: 3.9, 3.10, 4.5, 10.8, 12.2, 14.7_
  - [x] 2.6 Implementar `lib/commercial/meetings.ts` (puro)
    - Funções puras sobre `CardMeeting` (D-41): converter data e hora locais (America/Sao_Paulo) em instante e voltar (round-trip), validar data e horário com `validators.ts`, `hasHeldMeeting(meetings, type)` (só conta reunião não oculta com `heldAt`; reunião só marcada não atende), `hasScheduledMeeting(meetings, type)` (só conta reunião não oculta com `scheduledAt`; usada na saída de REUNIAO_MARCADA, D-55), `hasDiagnosticDocument(meetings)` (alguma reunião RD não oculta com `hasDocument`, D-57), `meetingWindow(stageType, createdDirectlyInRp, type, { scheduled, held })` (aceita ou recusa com a Etapa aceita no texto, conforme a tabela do design: agendar em Etapa aberta anterior ou igual à do tipo, realizada só na Etapa do tipo, RD também na RP criada direto; o resultado nunca altera a Etapa do Card, D-56) e `decideHideMeeting(meeting, cardHasClosing, justification)` (devolve os marcadores de ocultação e os dados do `MEETING_HIDDEN`, sem tocar nos campos originais; recusa sem fechamento ou com justificativa vazia ou acima de 1.000 caracteres; idempotente se já oculta, D-58)
    - Resolve o bloqueio B-1; os campos `meeting_date`/`meeting_time` continuam no funil padrão e não são lidos pelo gate das Etapas classificadas (D-55; ver lacuna L-6)
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.9, 4.10, 4.12, 4.13, 4.15, 4.16, 4.17, 5.3_
  - [x] 2.7 Criar os esquemas `zod` de entrada em `lib/commercial/validations.ts`
    - Corpos das rotas: movimentação (`dryRun`, valores de campos, motivo da perda, `originalProposalValue` informado na primeira conclusão da RP, valor final negociado, justificativa, etapa de reabertura), anexo da proposta (`purpose = PROPOSTA`), reunião (`type`, data e hora marcadas, data e hora realizadas, anotações), ocultação de reunião (`justification`), plano do projeto (quantidade de pessoas e prazo por unidade opcionais no rascunho e obrigatórios na confirmação), ajuste de valor, reabertura, cancelamento e classificação de etapa; textos em branco → 400 `BLANK_REQUIRED_TEXT`; sem campo de identificador de usuário (o autor vem da sessão)
    - Arquivo escrito só por esta tarefa; as rotas apenas importam
    - _Requirements: 3.1, 3.9, 3.10, 4.9, 7.9, 9.2, 10.8, 12.2, 13.2, 14.7_
  - [x] 2.8 Escrever testes unitários de `lib/stage-type.ts`
    - `tests/commercial/stage-type.test.ts`: `suggestStageType` ("Diagnóstico" → RD, "Proposta" → RP, "Reunião marcada", "Fechado/Ganho", "Perdido", nome sem correspondência → `NAO_CLASSIFICADA`); `validatePipeStageTypes` com repetição de tipo, GANHO/PERDIDO não final e funil sem RD (aceito)
    - _Requirements: 1.6, 1.7, 16.3, 16.4, 17.5_
  - [x] 2.9 Escrever property test: Unicidade por tipo
    - `tests/commercial/stage-type.p3.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário `Feature: fluxo-comercial-funil-dashboard, Property 3`
    - **Property 3: Unicidade por tipo**
    - **Validates: Requirements 1.6, 1.7**
  - [x] 2.10 Escrever testes unitários de `money.ts`
    - `tests/commercial/money.test.ts`: `"1234.56"` converte; `"1.234,56"`, `"12,5"`, `"R$ 10"`, vazio e `"abc"` não convertem; zero e negativo recusados no Fechamento; diferença absoluta e percentual com original diferente do final
    - _Requirements: 10.2, 10.4, 10.5, 10.14, 16.10_
  - [x] 2.11 Escrever property test: Conversão de valor textual é só do inequívoco
    - `tests/commercial/money.p15.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário `Feature: fluxo-comercial-funil-dashboard, Property 15`
    - Incluir o round-trip: valor válido convertido e formatado volta ao mesmo número
    - **Property 15: Conversão de valor textual é só do inequívoco**
    - **Validates: Requirements 10.4, 16.10**
  - [x] 2.12 Escrever testes unitários de `validators.ts`
    - `tests/commercial/validators.test.ts`: 29/02 em ano bissexto e não bissexto, `31/04`, `24:00`, `9:5`, justificativa de 1.000 e 1.001 caracteres, só espaços, tabulação e quebra de linha
    - _Requirements: 3.9, 3.10, 4.5, 14.7_
  - [x] 2.13 Escrever testes de round-trip do `metadata` do Evento_Comercial
    - `tests/commercial/metadata.test.ts`: `parseEventMetadata(serializeEventMetadata(x))` equivalente a `x` para `attachmentVersion`, valores, justificativa com acentos e caracteres especiais; entrada corrompida devolve erro tratado
    - _Requirements: 14.1, 18.6_
  - [x] 2.14 Escrever testes unitários de `meetings.ts`
    - `tests/commercial/meetings.test.ts`: reunião só marcada não atende a saída; uma e várias reuniões realizadas de tipo RD e de tipo RP; data inexistente e horário inválido recusados; round-trip data/hora local → instante → data/hora local; tipo `RD` realizado aceito com o Card em RD e em RP criado direto, recusado com o Card em RP não criado direto; tipo `RP` realizado recusado com o Card em RD; agendar a RD com o Card em REUNIAO_MARCADA e a RP com o Card em RD aceito sem mudar a Etapa; agendar com o Card em Etapa posterior ou final recusado com a Etapa aceita; `hasScheduledMeeting` e `hasDiagnosticDocument` ignoram reunião oculta; `decideHideMeeting` recusa sem fechamento, justificativa vazia ou só de espaços e acima de 1.000 caracteres, e é idempotente
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.9, 4.10, 4.12, 4.13, 4.15, 4.16, 4.17_
  - [x] 2.15 Escrever property test: Agendar ou registrar reunião nunca muda a Etapa e respeita a janela
    - `tests/commercial/meetings.p22.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário `Feature: fluxo-comercial-funil-dashboard, Property 22`; todas as combinações de tipo, Tipo_de_Etapa, `createdDirectlyInRp` e agendada/realizada
    - **Property 22: Agendar ou registrar reunião nunca muda a Etapa e respeita a janela**
    - **Validates: Requirements 4.4, 4.10, 4.12, 4.13**
- [x] 2.16 Escrever property test: Ocultar reunião preserva o registro e deixa auditoria
    - `tests/commercial/meetings.p23.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário `Feature: fluxo-comercial-funil-dashboard, Property 23`; reuniões com e sem documento, justificativas válidas e inválidas, ocultação repetida
    - **Property 23: Ocultar reunião preserva o registro e deixa auditoria**
    - **Validates: Requirements 4.15, 4.16, 4.17, 5.1, 5.3, 14.1**
    - Evidência offline concluída em `tests/commercial/meetings.p23.property.test.ts`: a decisão pura emite um único resumo de auditoria, preserva todos os campos da reunião (incluindo a presença do documento) e a ocultação repetida é idempotente. A persistência de um único evento e a preservação dos bytes do documento continuam cobertas pela integração 10.8.
    - Lote 5 (2026-12-11): EXECUTADO em `scitec_test` local com `npm run test:int`; 14 testes aprovados em `tests/commercial/integration/reunioes-legado.int.test.ts` (tarefa 10.8). Critérios cobertos: 10 chamadas simultâneas ao hide, reunião e bytes do documento intactos, exatamente 1 `CommercialEvent` `MEETING_HIDDEN` e 1 `CardActivity` de ocultação, com e sem documento (Property 23, requisitos 4.15, 4.16, 4.17, 5.1, 5.3, 14.1). Risco restante: executado só em PostgreSQL 16 local (Homebrew) e banco descartável `scitec_test`; não rodado em Neon/outra versão nem com carga real; sem verificação manual no navegador.
- [x] 3. Regras de passagem, anexos e motor de decisão comercial (sem banco)
  - [x] 3.1 Reescrever `lib/funnel-gate.ts` por Tipo_de_Etapa
    - `FlowPhase` ganha `stageType`; `effectiveKind` usa `phaseKind(nome)` **somente** para `NAO_CLASSIFICADA` (comportamento atual preservado) e o mapeamento 1:1 por tipo nas demais, sem olhar o nome
    - Requisitos novos computados a partir de `CardGateFacts` (sem I/O): reunião marcada (ao menos uma `CardMeeting` de tipo RD não oculta com `scheduledAt` na saída de REUNIAO_MARCADA, D-55; os campos `meeting_date`/`meeting_time` deixam de ser lidos pelo gate das Etapas classificadas), ao menos uma `CardMeeting` de tipo RD realizada na saída da RD e de tipo RP realizada na saída da RP (D-41), saída de RD (registro do diagnóstico não vazio ou documento de uma reunião RD não oculta, D-57), saída de RP (PDF atual, valor original informado na primeira conclusão da RP quando ainda não congelado (D-49), plano confirmado e valor final para GANHO, campos obrigatórios da RP), impedimento de pular RD e RP (exceto Card `createdDirectlyInRp`, cujo diagnóstico e reunião RD realizada passam a ser exigidos na saída da RP, lidos de `facts.meetings` sem alterar o cálculo dos campos das etapas puladas), dispensa para PERDIDO e para trás; `ready` é a conjunção de todos os itens, mantendo a forma de resposta 422 `PHASE_GATE_VALIDATION_FAILED` com a lista de pendências
    - Etapa de tipo `OUTRA` e funil sem RD ou sem RP não geram erro (R17.5)
    - _Requirements: 1.3, 1.4, 1.5, 1.9, 3.1, 3.2, 3.7, 4.1, 4.2, 4.3, 4.6, 4.7, 4.10, 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.9, 5.10, 7.1, 7.2, 7.3, 7.4, 7.5, 7.7, 7.8, 7.9, 9.6, 10.2, 17.5_
- [x] 3.2 Estender `lib/card-attachment.ts` para finalidade e versão
    - Finalidades `PROPOSTA` e `DIAGNOSTICO`; identificação do formato pela **assinatura do conteúdo** (PDF `%PDF-`; JPEG `FF D8 FF`; PNG `89 50 4E 47 0D 0A 1A 0A`; WebP `RIFF` + `WEBP` nos bytes 8–11), ignorando extensão e `Content-Type` do cliente, com `mimeType` derivado da assinatura (D-42); limite de 10 MB por arquivo; `PROPOSTA` aceita só PDF e o documento do diagnóstico aceita PDF, JPG/JPEG, PNG e WebP; decisão pura "qual Etapa aceita a proposta" por Tipo_de_Etapa (proposta em RP ou Ganho_Vigente); a decisão "quando um documento do diagnóstico é aceito" depende da reunião (RD não oculta, Etapa do Card em REUNIAO_MARCADA ou RD, ou RP quando o Card nasceu nela; recusa para reunião RP ou oculta, D-57), calculada em `meetings.ts` e apenas consumida aqui; `isProposalPhaseName` deixa de ser consultada para etapas classificadas e é mantida só para `NAO_CLASSIFICADA`; mensagem de recusa informa a Etapa aceita e, para formato inválido, a lista de formatos aceitos
    - Concluída no lote 4: o gate da movimentação usa a versão atual de `CardDocumentAttachment(purpose = PROPOSTA)` inclusive para Etapas `NAO_CLASSIFICADA`; regressão para simulação e movimentação real em `tests/commercial/closing-writes.test.ts`. A rota antiga que consultava nomes foi removida sem apagar linhas legadas.
    - Resolve o bloqueio B-2 (D-42)
    - _Requirements: 1.8, 6.1, 6.2, 6.4, 6.5, 6.6, 6.10_
  - [x] 3.3 Ajustar `lib/funnel-template.ts` para o tipo de etapa
    - Substituir o uso de `phaseKind` por `StageType` nas etapas classificadas e garantir no modelo padrão o campo "Conclusão do diagnóstico" (`diagnostic_conclusions`), completando funis existentes sem duplicar (`aliases`, `missingTemplateFields`); nomes vindos de `lib/commercial/config.ts`
    - Não acrescentar campos de data e hora realizadas de RD/RP ao modelo: as reuniões RD e RP são registros `CardMeeting` (D-41; resolve o bloqueio B-1); os campos `meeting_date`/`meeting_time` da Reunião marcada permanecem como estão
    - _Requirements: 1.8, 1.10, 4.7, 5.8, 16.11_
  - [x] 3.4 Implementar `lib/commercial/engine.ts` (decisões puras)
    - Funções sobre objetos simples, aplicadas depois pelo repositório sem mudar nenhuma regra: `decideMove` (eventos a gravar, congelamento do Valor_Original_da_Proposta na primeira conclusão da RP com o valor informado e confirmado pela pessoa (D-49), idempotência para o mesmo destino, guarda de concorrência otimista pela fase lida, Fechamento com valor > 0 e justificativa quando os valores divergem, recusa de qualquer saída de GANHO de Card_Legado_em_Ganho com `LEGACY_WON_CARD`), `decideAdjust` (só em Ganho_Vigente, Projeto não `CONCLUIDO`, justificativa obrigatória, recusa Card_Legado_em_Ganho), `decideReversal` (Reabertura e Cancelamento conforme o estado do Projeto; devolve o plano a rascunho mantendo suas unidades (D-44); Reabertura de Card cancelado limpa `cancelledAt` e preserva o evento de cancelamento (D-48); recusa Card_Legado_em_Ganho, D-45), `currentProposalVersion` (versão nova mais recente ou `null`, ignorando anexos legados de teste, D-59), `nextAttachmentVersion` (numeração a partir de 1 só para as versões novas; recusa a 21ª versão nova com `PROPOSAL_VERSION_LIMIT`, D-47, D-59), `canDeleteProposalVersion` (nunca com ganho vigente) e `buildValueHistory`
    - Cada função devolve o novo estado e a lista de eventos a gravar; sem Prisma
    - Histórico (lote 2, 2026-12-10): `currentProposalVersion`, `nextAttachmentVersion`, `canDeleteProposalVersion` e `buildValueHistory` existiam e estavam testadas, mas não estavam ligadas às rotas
    - Fechada no lote 3 (2026-12-10): as funções puras estão ligadas às rotas `commercial` e `attachment/[purpose]`; evidência: `tests/commercial/commercial-route-dto.test.ts`. Acréscimos do lote 3: `PERDIDO` para `GANHO` classificado é tratado como Fechamento e validado por inteiro antes de qualquer escrita (D-74; `tests/commercial/engine-perdido-to-ganho.test.ts`, `tests/commercial/gate-perdido-to-ganho.test.ts`)
    - _Requirements: 3.3, 3.5, 3.6, 6.7, 6.9, 6.10, 6.12, 9.12, 10.1, 10.2, 10.5, 10.6, 10.7, 10.9, 10.10, 10.11, 10.15, 11.1, 11.2, 11.5, 11.12, 12.3, 12.5, 12.6, 12.8, 12.9, 12.10, 12.16, 14.1_
  - [x] 3.5 Escrever testes unitários do gate por Tipo_de_Etapa
    - `tests/commercial/gate-stage-types.test.ts` e `tests/commercial/support/arb-gate.ts`: cada saída (REUNIAO_MARCADA exige reunião RD com data marcada, e reunião oculta não atende; RD, RP, GANHO, PERDIDO), pendências em português, documento do diagnóstico de reunião RD atende à saída da RD e o de reunião oculta não, renomear a etapa não muda o resultado, funil sem RD, Card `createdDirectlyInRp` sem RD (exige reunião RD realizada e diagnóstico na saída da RP), reunião só marcada que não libera a saída, primeira saída da RP sem valor original informado, texto do diagnóstico só com espaços, movimento para trás
    - _Requirements: 1.4, 4.1, 4.2, 4.3, 4.6, 5.1, 5.2, 5.3, 5.4, 5.5, 5.7, 5.10, 7.1, 7.4, 7.5, 17.5_
  - [x] 3.6 Escrever property test: Compatibilidade de `NAO_CLASSIFICADA`
    - `tests/commercial/gate.p1.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário `Feature: fluxo-comercial-funil-dashboard, Property 1`; compara `computeTransition` novo com o oráculo `tests/funnel/support/legacy-funnel-gate.ts` sobre entradas geradas
    - **Property 1: Compatibilidade de `NAO_CLASSIFICADA`**
    - **Validates: Requirements 1.3**
  - [x] 3.7 Escrever property test: `stageType` nunca é lido por nome fora da compatibilidade
    - `tests/commercial/gate.p2.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário `Feature: fluxo-comercial-funil-dashboard, Property 2`; renomear etapas classificadas (qualquer string) não altera `computeTransition`, a decisão de anexo por etapa nem a decisão de extração
    - **Property 2: `stageType` nunca é lido por nome fora da compatibilidade**
    - **Validates: Requirements 1.5, 1.9**
    - Histórico (lote 2, 2026-12-10): a decisão de extração por RP era verificada só na rota `extract` (`tests/funnel/proposal-extract-route.test.ts`, D-70), sem função pura para a propriedade
    - Fechada no lote 3 (2026-12-10): a decisão de elegibilidade da extração virou função pura e tem a propriedade própria; evidência: `tests/commercial/extraction-eligibility.p2.property.test.ts`
  - [x] 3.8 Escrever property test: RD e RP nunca são puláveis
    - `tests/commercial/gate.p4.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário `Feature: fluxo-comercial-funil-dashboard, Property 4`
    - **Property 4: RD e RP nunca são puláveis**
    - **Validates: Requirements 5.6, 7.3**
  - [x] 3.9 Escrever property test: Diagnóstico exigido uma vez, no lugar certo
    - `tests/commercial/gate.p5.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário `Feature: fluxo-comercial-funil-dashboard, Property 5`
    - **Property 5: Diagnóstico exigido uma vez, no lugar certo**
    - **Validates: Requirements 5.10, 5.11**
  - [x] 3.10 Escrever property test: PDF obrigatório é satisfeito por qualquer versão vigente
    - `tests/commercial/gate.p7.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário `Feature: fluxo-comercial-funil-dashboard, Property 7`; exigência satisfeita se e somente se houver ao menos uma versão nova da proposta; anexo legado não conta (D-59)
    - **Property 7: PDF obrigatório é satisfeito por qualquer versão vigente**
    - **Validates: Requirements 6.1, 6.10**
    - Histórico (lote 2, 2026-12-10): a origem de `hasProposalPdf` (existência de `CardDocumentAttachment` com `purpose = PROPOSTA`, sem o `CardAttachment` legado) era verificada no repositório, não no gate puro
    - Fechada no lote 3 (2026-12-10): a origem de `hasProposalPdf` está provada com banco simulado em `tests/commercial/closing-writes.test.ts` e `tests/commercial/execucao-ports.test.ts`; a prova com Postgres real continua na integração 10.5 (não executada)
  - [x] 3.11 Atualizar os testes existentes do gate
    - Ajustar `tests/funnel/transition-flow.test.ts` e `tests/phase-gate-test.ts` à nova forma de `FlowPhase` (campo `stageType`), mantendo os casos atuais como prova de compatibilidade (`NAO_CLASSIFICADA`); acrescentar o novo caso de criação direta na RP
    - Arquivos escritos só por esta tarefa
    - _Requirements: 1.3, 5.9, 5.10, 7.8_
  - [x] 3.12 Atualizar `tests/funnel/diagnostic-gate.test.ts`
    - Manter os casos de `evaluateDiagnosticGate` (comportamento atual para `NAO_CLASSIFICADA`) e acrescentar os casos de Card criado diretamente na RP; arquivo escrito só por esta tarefa
    - _Requirements: 5.9, 5.10, 5.11_
  - [x] 3.13 Escrever testes de `card-attachment.ts` por finalidade
    - `tests/commercial/card-attachment.test.ts` e ajuste de `tests/funnel/attachment.test.ts` (arquivo escrito só por esta tarefa): PDF aceito na proposta e imagem recusada na proposta; PDF, JPEG, PNG e WebP aceitos como documento do diagnóstico; conteúdo falso com extensão `.pdf` ou `Content-Type` de imagem recusado; GIF e outros formatos recusados com a lista de formatos aceitos; 10 MB e 10 MB + 1 byte; Etapa aceita por finalidade; mensagem com a Etapa aceita
    - _Requirements: 6.2, 6.4, 6.5, 6.6_
  - [x] 3.14 Escrever testes unitários de `engine.ts`
    - `tests/commercial/engine.test.ts` e `tests/commercial/support/arb-commercial.ts`: primeira conclusão da RP sem valor original informado é recusada; com valor informado congela o valor; segunda conclusão não pede nem altera; Fechamento sem valor ou com valor zero recusado; divergência sem justificativa recusada; mover para o mesmo destino sem novo evento; ajuste com Projeto `CONCLUIDO` recusado; Reabertura e Cancelamento por estado do Projeto; cancelamento limpa Ganho_Vigente; reabrir Card cancelado limpa `cancelledAt` e mantém o evento de cancelamento; Reabertura e Cancelamento devolvem o plano a rascunho; Card_Legado_em_Ganho recusado em todas as ações; 20ª versão nova aceita e 21ª recusada; anexos legados não mudam gate nem numeração; fechar de novo mantém o Primeiro_Fechamento
    - _Requirements: 3.6, 6.12, 7.9, 9.12, 10.1, 10.2, 10.5, 10.9, 11.2, 11.12, 12.3, 12.6, 12.9, 12.10, 12.16_
  - [x] 3.15 Escrever property test: Valor original é congelado uma única vez
    - `tests/commercial/engine.p6.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário `Feature: fluxo-comercial-funil-dashboard, Property 6`; sequências aleatórias de idas e vindas por RP
    - **Property 6: Valor original é congelado uma única vez**
    - **Validates: Requirements 10.1, 10.10**
  - [x] 3.16 Escrever property test: Nenhuma exclusão de PDF com ganho vigente
    - `tests/commercial/engine.p8.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário `Feature: fluxo-comercial-funil-dashboard, Property 8`
    - **Property 8: Nenhuma exclusão de PDF com ganho vigente**
    - **Validates: Requirements 6.9**
  - [x] 3.17 Escrever property test: Idempotência da Movimentação
    - `tests/commercial/engine.p9.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário `Feature: fluxo-comercial-funil-dashboard, Property 9`
    - **Property 9: Idempotência da Movimentação**
    - **Validates: Requirements 3.6, 11.2**
  - [x] 3.18 Escrever property test: Concorrência otimista nunca perde uma escrita silenciosamente
    - `tests/commercial/engine.p10.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário `Feature: fluxo-comercial-funil-dashboard, Property 10`; modelo puro da guarda pela fase lida (exatamente uma aplicada, a outra recebe conflito); a prova com Postgres está na tarefa 10.2
    - **Property 10: Concorrência otimista nunca perde uma escrita silenciosamente**
    - **Validates: Requirements 3.5**
  - [x] 3.19 Escrever property test: Reversão exige o estado certo do Projeto
    - `tests/commercial/engine.p13.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário `Feature: fluxo-comercial-funil-dashboard, Property 13`
    - **Property 13: Reversão exige o estado certo do Projeto**
    - **Validates: Requirements 12.3**
  - [x] 3.20 Escrever property test: Ajuste de valor nunca altera o valor original
    - `tests/commercial/engine.p14.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário `Feature: fluxo-comercial-funil-dashboard, Property 14`
    - **Property 14: Ajuste de valor nunca altera o valor original**
    - **Validates: Requirements 10.10**
  - [x] 3.21 Escrever property test: Anexar versões do PDF nunca mexe em valores
    - `tests/commercial/engine.p16.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário `Feature: fluxo-comercial-funil-dashboard, Property 16`; inclui sequências com o Card em Ganho_Vigente e a leitura de versões anteriores com o mesmo conteúdo
    - **Property 16: Anexar versões do PDF nunca mexe em valores**
    - **Validates: Requirements 6.7, 10.15**
  - [x] 3.22 Escrever property test: O histórico do valor negociado é completo e ordenado
    - `tests/commercial/engine.p17.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário `Feature: fluxo-comercial-funil-dashboard, Property 17`
    - **Property 17: O histórico do valor negociado é completo e ordenado**
    - **Validates: Requirements 10.5, 10.6, 10.7, 10.11**
    - Histórico (lote 2, 2026-12-10): a rota `commercial` montava o histórico de valores inline, sem chamar `buildValueHistory`, e a propriedade não cobria o que o usuário recebe
    - Fechada no lote 3 (2026-12-10): a rota `commercial` usa `buildValueHistory`; evidência: `tests/commercial/commercial-route-dto.test.ts`

  - [x] 3.23 Escrever property test: Reversão devolve o plano a rascunho sem perder conteúdo
    - `tests/commercial/engine.p18.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário `Feature: fluxo-comercial-funil-dashboard, Property 18`
    - **Property 18: Reversão devolve o plano a rascunho sem perder conteúdo**
    - **Validates: Requirements 9.6, 9.12, 12.8**
  - [x] 3.24 Escrever property test: Formato do diagnóstico é decidido pela assinatura do conteúdo
    - `tests/commercial/card-attachment.p19.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário `Feature: fluxo-comercial-funil-dashboard, Property 19`; bytes, nomes e `Content-Type` aleatórios, incluindo assinaturas válidas com extensão trocada e extensão `.pdf` com conteúdo inválido
    - **Property 19: Formato do diagnóstico é decidido pela assinatura do conteúdo**
    - **Validates: Requirements 6.2**
  - [x] 3.25 Escrever property test: Limite de 20 versões do PDF da proposta
    - `tests/commercial/engine.p20.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário `Feature: fluxo-comercial-funil-dashboard, Property 20`; inclui o caso do anexo legado, que não conta no limite e não recebe número de versão (D-59)
    - **Property 20: Limite de 20 versões do PDF da proposta**
    - **Validates: Requirements 6.7, 6.10, 6.12**
  - [x] 3.26 Escrever property test: Card legado em Ganho nunca é revertido nem contado
    - `tests/commercial/engine.p21.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário `Feature: fluxo-comercial-funil-dashboard, Property 21`; a parte "não aparece nos indicadores" usa `commercial-metrics.ts` (tarefa 8.1) com dados em memória
    - **Property 21: Card legado em Ganho nunca é revertido nem contado**
    - **Validates: Requirements 12.16, 15.14**

- [x] 4. Modelo de dados e migração
  - [x] 4.1 Atualizar `prisma/schema.prisma` (somente adições)
    - Enum `StageType`; `Phase.stageType` (padrão `NAO_CLASSIFICADA`); em `Card`: `originalProposalValue`, `finalNegotiatedValue` (`Decimal(12,2)`, nulos em todo Card existente, D-50), `cancelledAt`, `createdDirectlyInRp` e as relações; modelos `CardMeeting` (tipo RD/RP, `scheduledAt`, `heldAt`, `notes`, autor, marcadores de ocultação `hiddenAt`/`hiddenById`/`hiddenByName`/`hiddenReason` e a relação `document`; `onDelete: Restrict` no Card; relações nomeadas com `User` (`CardMeetingCreatedBy`, `CardMeetingHiddenBy`); D-41, D-58), `CardDocumentAttachment` (`@@unique([cardId, purpose, version])`, `meetingId` opcional e único para o documento de diagnóstico da reunião RD, `onDelete: Cascade` na reunião, sem coluna de valor; D-57), `CardProjectPlan`, `CardProjectPlanUnit` (`@@unique([planId, unitId])`, `onDelete: Restrict` na unidade, `plannedSize` e `dueDate` opcionais para o Plano_Rascunho) e `CommercialEvent` (`onDelete: Restrict` no Card); relações inversas nomeadas em `User` e `Unit`
    - Não alterar nem remover colunas, tabelas, índices ou constraints existentes; `CardAttachment` fica exatamente como está
    - _Requirements: 1.1, 4.9, 6.10, 9.2, 10.3, 10.4, 14.1, 16.1, 16.6_
  - [x] 4.2 Gerar e revisar a migração aditiva com data e hora reais
    - `npx prisma migrate diff --from-migrations prisma/migrations --to-schema-datamodel prisma/schema.prisma --script` (sem tocar em nenhum banco); salvar em `prisma/migrations/<carimbo>_fluxo_comercial/migration.sql`, em que `<carimbo>` é a data e a hora reais da geração, posteriores a `20261205160857` (a migração `20261205160857_execucao_projetos` já existe e esta vem depois dela; D-53); o nome `20261205000000` citado em versão anterior do design ordenaria antes e **não** deve ser usado; remover qualquer `DROP INDEX` dos índices parciais existentes
    - Acrescentar à mão o índice único parcial `Phase_unique_stage_type_per_pipe` e os `CHECK` `Phase_won_lost_must_be_final` e `CardDocumentAttachment_purpose_meeting` (`DIAGNOSTICO` exige `meetingId`; `PROPOSTA` exige `meetingId` nulo)
    - Sem backfill de eventos, planos, reuniões, Projetos, valores nem reclassificação; todas as `Phase` existentes recebem `NAO_CLASSIFICADA` pelo `DEFAULT`; **nenhum valor textual de `CardFieldValue` é convertido** e as colunas numéricas novas ficam nulas (D-50; resolve o bloqueio B-5)
    - Não aplicar a migração em `scitec_dev` nem em produção (D-51); ela só é aplicada em `scitec_test` pelos testes de integração
    - _Requirements: 1.6, 1.7, 10.4, 16.1, 16.2, 16.5, 16.8, 16.9, 16.13_
  - [x] 4.3 Gerar o cliente Prisma e ajustar os tipos compartilhados
    - `npx prisma generate`; ajustar `types/index.ts` apenas com os tipos novos necessários (`stageType` em fase, campos comerciais do Card em DTO sem conteúdo binário); `npx tsc --noEmit` deve passar
    - _Requirements: 16.12, 18.2_
  - [x] 4.4 Escrever testes de integração da migração (`scitec_test`)
    - `tests/commercial/integration/migration.int.test.ts` com `assertTestDatabase()` no `beforeAll`: aplica as migrações sobre um banco com Cards, Etapas, valores de campos em texto e `CardAttachment` pré-existentes; nenhuma linha de `CardAttachment` muda; os valores textuais de `CardFieldValue` permanecem idênticos e `originalProposalValue`/`finalNegotiatedValue` ficam nulos; todas as `Phase` ficam `NAO_CLASSIFICADA`; a migração comercial é aplicada depois de `20261205160857_execucao_projetos`; o índice parcial rejeita duas etapas RP no mesmo funil; o `CHECK` rejeita GANHO não final; o `CHECK` de propósito rejeita `DIAGNOSTICO` sem `meetingId` e `PROPOSTA` com `meetingId`, e a unicidade de `meetingId` rejeita um segundo documento na mesma reunião; excluir Card com `CommercialEvent` ou `CardMeeting` falha por `Restrict`; nenhum evento, reunião, plano ou Projeto foi criado; consultas das funcionalidades existentes (colunas anteriores à migração) seguem funcionando
    - Rodar somente com `npm run test:int` e `TEST_DATABASE_URL` terminada em `_test`
    - _Requirements: 1.6, 1.7, 10.4, 12.11, 16.1, 16.2, 16.5, 16.6, 16.8, 16.12, 16.13_
    - Lote 5 (2026-12-11): EXECUTADO em `scitec_test` local com `npm run test:int`; 11 testes aprovados em `tests/commercial/integration/migration.int.test.ts` (arquivo executado, não pulado). Critérios cobertos: os da tarefa e dos requisitos listados acima. Risco restante: executado só em PostgreSQL 16 local (Homebrew) e banco descartável `scitec_test`; não rodado em Neon/outra versão nem com carga real; sem verificação manual no navegador.
- [x] 5. Permissões
  - [x] 5.1 `lib/permissions.ts`: funções das ações comerciais
    - Criar, no arquivo único de permissões (e **não** em `lib/commercial/permissions.ts`, que o design antigo citava; D-54), `canCloseCard`, `canAdjustCardValue`, `canReopenOrCancelCard`, `canAttachCardDocument`, `canManageCardMeetings` (`canEditUnit`), `canConfirmProjectPlan` (reaproveita `isProjectDirector`), `canViewProjectPlan` (`canViewUnit` da unidade do Card ou Papel_Diretoria_de_Projetos) e `canViewCardCommercialDetail` (`canViewUnit` da unidade do Card ou Papel_Diretoria_de_Projetos, usada pela rota de leitura do histórico e dos valores, D-46), todas negando quando a hierarquia está indisponível (`orgUnavailable`), sem alterar `canViewUnit`/`canEditUnit` para as demais operações; isomórficas (sem Prisma)
    - Fechamento, ajuste, Reabertura, Cancelamento, reuniões e anexos = `canEditUnit` (D-20); confirmar o plano = papel da Diretoria; Presidência e Vice têm `canEditUnit` sobre todas as unidades
    - _Requirements: 4.9, 9.9, 9.10, 13.1, 13.4, 13.5, 13.6, 13.8, 13.9, 13.10, 14.8_
  - [x] 5.2 Escrever testes unitários das permissões comerciais
    - `tests/commercial/permissions.test.ts`: cada função (inclusive `canViewCardCommercialDetail` e `canManageCardMeetings`) com `org` presente, ausente e indisponível; membro de outra unidade negado; assessor da unidade de Negócios permitido; titular da Diretoria confirma o plano mas só edita o que `canEditUnit` permitir; pendente e inativo negados
    - _Requirements: 9.9, 13.1, 13.4, 13.5, 13.8, 13.9_

- [x] 6. Persistência e orquestração comercial (repositório consolidado)
  - [x] 6.1 Persistir eventos comerciais e montar histórico em `lib/commercial/repository.ts` e rotas comerciais
    - `import 'server-only'`; gravação do `CommercialEvent` com `actorNameSnapshot` e `metadata` serializado, leitura cronológica do histórico do Card (DTO sem dados sensíveis), marca do Primeiro_Fechamento (evento de fechamento mais antigo) e consulta de Ganho_Vigente; nenhuma função de edição ou exclusão de evento
    - Consultas sem ler conteúdo binário dos anexos. Não criar `repo-events.ts` nem `service.ts`; as rotas existentes orquestram repositório e permissões. Evidência: `tests/commercial/commercial-route-dto.test.ts`, `tests/commercial/commercial-detail-access.test.ts`, `tests/access/commercial-value-reversal-routes.test.ts`.
    - _Requirements: 11.6, 11.12, 12.7, 14.1, 14.2, 14.3, 14.5, 18.2_
  - [x] 6.2 Persistir documentos por finalidade e versões pelas rotas existentes
    - `upsertDocumentAttachment` (só para `PROPOSTA`: nova linha em `CardDocumentAttachment` com `version = max + 1` a partir de 1; anexos legados de `CardAttachment` são ignorados e não ocupam número nem contam no limite; com 20 versões novas já guardadas, recusa a 21ª com `PROPOSAL_VERSION_LIMIT` sem gravar nada, D-47, D-59), `getCurrentAttachment` (versão nova mais recente ou `null`), `listVersions` (só versões novas, metadados, sem binário; sem indicador de anexo antigo) e, para o diagnóstico, `upsertMeetingDocument`, `getMeetingDocument` e `removeMeetingDocument` por `meetingId` (D-57: só reunião RD não oculta do Card; no máximo um por reunião, e anexar de novo com o Card aberto substitui o anterior; D-73: com o Card fechado (ganho vigente, cancelado ou legado em GANHO) ou a reunião de rodada encerrada, a substituição e a remoção são recusadas com 409 `MEETING_DOCUMENT_LOCKED`, sem alterar o documento nem gravar `CardActivity`, e depois de Reabrir só as reuniões da rodada atual aceitam anexar, substituir e remover; regra em `meetingDocumentCardLock` e `canChangeMeetingDocument` de `lib/commercial/meetings.ts`); `CardActivity` para cada anexo, nova versão e remoção/substituição do diagnóstico, sem conteúdo do arquivo; o `mimeType` gravado vem da assinatura (D-42)
    - Remoção de `PROPOSTA` nunca ocorre (a rota responde 409)
    - O layout mantém `lib/commercial/repository.ts` consolidado; anexos e documentos de reunião são gravados pelas rotas atuais. Evidência: `tests/commercial/card-attachment.test.ts`, `tests/commercial/document-rounds.test.ts`, `tests/commercial/closing-writes.test.ts`, `tests/access/commercial-attachment-routes.test.ts`.
    - _Requirements: 5.3, 6.1, 6.5, 6.7, 6.8, 6.9, 6.10, 6.11, 6.12, 18.2_
  - [x] 6.3 Persistir rascunho, confirmação e reversão do plano em `lib/commercial/repository.ts`
    - `getProjectPlan`, `updateProjectPlanDraft` e `confirmProjectPlan` sobre `CardProjectPlan`/`CardProjectPlanUnit`; o rascunho aceita quantidade de pessoas e prazos em branco; qualquer escrita depois de confirmado zera `confirmed`/`confirmedAt`; recusa plano com unidade repetida e, na confirmação, plano sem unidades ou com prazo geral, prazo de unidade ou quantidade de pessoas ausente; grava o evento `PLAN_CONFIRMED`; o Projeto nunca é criado aqui
    - `resetPlanToDraft(tx, cardId)` usada pela Reabertura e pelo Cancelamento: `confirmed = false`, `confirmedAt = null`, `confirmedById = null`, sem apagar o plano nem suas unidades (D-44; resolve o bloqueio B-3)
    - Aplicação de sugestão da IA: grava `source: 'IA_SUGERIDO'` somente quando uma pessoa a aplica ao rascunho e salva (D-43)
    - Evidência: `tests/commercial/project-plan-writes.test.ts`, `tests/commercial/reversal-writes.test.ts`, `tests/commercial/closing-writes.test.ts`.
    - _Requirements: 8.14, 8.17, 9.1, 9.2, 9.3, 9.4, 9.5, 9.7, 9.8, 9.11, 9.12, 14.1_
  - [x] 6.4 Ajustar valores e ler histórico comercial em `lib/commercial/repository.ts` e rotas
    - `adjustValue` (exige Ganho_Vigente e Projeto não `CONCLUIDO`, justificativa, evento `VALUE_ADJUSTED` com valor anterior e novo, atualiza `Card.finalNegotiatedValue`) e `getValueHistory` (valor original congelado, valor vigente e lista cronológica de `CLOSED_WON`/`VALUE_ADJUSTED`)
    - Lê o estado do Projeto do Card em `Project` (Prisma) na mesma transação; não importa nem altera `lib/execucao/*`
    - Evidência: `tests/commercial/value-adjustment-route.test.ts`, `tests/commercial/commercial-route-dto.test.ts`, `tests/access/commercial-value-reversal-routes.test.ts`.
    - _Requirements: 10.5, 10.6, 10.7, 10.8, 10.9, 10.10, 10.11, 10.12, 14.1_
  - [x] 6.5 Implementar as portas reais da execução em `lib/commercial/execucao-ports.ts`
    - `PlanReader.readConfirmedPlan(cardId)` sobre o plano confirmado (`unitCode`, `plannedSize`, `dueDate` por unidade, na ordem; `generalDueDate`; `null` sem plano confirmado), `CardValueReader.readFinalNegotiatedValue(cardId)` (texto decimal com ponto e duas casas, `null` sem valor) e `ProposalPdfReader.readCurrentProposalPdf(cardId)` (versão atual: a maior `version` de `CardDocumentAttachment` com `purpose = 'PROPOSTA'`; sem fallback para o `CardAttachment` legado, que é dado de teste e não é lido, D-47 e D-59; sem versão nova devolve `null`), conforme os tipos de `lib/execucao/ports.ts`; função auxiliar que devolve os bytes do PDF atual para uso do dono da Spec de execução
    - Não editar `lib/execucao/*` nesta tarefa; a troca das portas provisórias em `lib/execucao/route-deps.ts` era a dependência D-1 e já foi feita pelo dono da Spec de execução
    - A versão atual do PDF não cai no `CardAttachment` legado: o leitor devolve `null` quando não há versão nova (D-47, D-59)
    - Leitor do plano confirmado é ligado ao `tx` da movimentação para que a criação do Projeto leia o mesmo estado transacional; a conferência offline está em `tests/commercial/closing-writes.test.ts` e `tests/commercial/execucao-ports.test.ts`.
    - _Requirements: 9.2, 10.12, 10.3, 11.11, 17.6_
  - [x] 6.6 Reverter ou cancelar ganho na transação comercial consolidada
    - `reopenCard` (move para a Etapa aberta escolhida, evento `REOPENED` referenciando o evento de fechamento vigente e `PHASE_CHANGE`, limpa `cancelledAt` quando o Card estava cancelado e preserva o evento `CANCELLED`, na mesma transação; D-48) e `cancelCard` (mantém a Etapa GANHO, grava `Card.cancelledAt` e evento `CANCELLED`, sem excluir); ambos recusam Card_Legado_em_Ganho (GANHO sem `CLOSED_WON`) com `LEGACY_WON_CARD` (409 na reabertura e no cancelamento, como no design) sem gravar nada (D-45) e devolvem o plano a rascunho pela `resetPlanToDraft` da 6.3 (D-44)
    - Ambos localizam o Projeto não cancelado do Card (`tx.project.findFirst({ where: { cardId, status: { not: 'CANCELADO' } } })`) e, se existir, chamam `cancelProjectByCommercialReversal(tx, project.id, actor, now)` de `lib/execucao/repository.ts` (assinatura real: `(tx, projectId, actor, now?)`, D-52); Projeto `CANCELADO` ou ausente: segue sem chamar; bloqueios do Projeto viram 422 `PROJECT_NOT_REVERSIBLE` com orientação. O `EngineActor` vem de `buildCommercialEngineActor(sessão)` (capacidade `COMMERCIAL_EDITOR`, D-61).
    - Mantém intactos o evento de fechamento, os ajustes, os valores e os anexos; Card cancelado só volta ao fluxo pela Reabertura (resolve os bloqueios B-4, B-6 e B-8)
    - Evidência: `tests/commercial/reversal-writes.test.ts`, `tests/commercial/reversal-project-blocked.test.ts`, `tests/access/commercial-value-reversal-routes.test.ts`.
    - _Requirements: 9.12, 12.1, 12.2, 12.3, 12.5, 12.6, 12.7, 12.8, 12.9, 12.10, 12.15, 12.16, 12.17, 14.1_
  - [x] 6.7 Movimentar Card e criar Projeto no Fechamento na transação de `lib/commercial/repository.ts`
    - `moveCard` em `prisma.$transaction`: valores de campos, nova fase, `CardActivity` `PHASE_CHANGE` (metadata compatível com o formato atual), eventos comerciais decorrentes (`RP_CONCLUDED` com `attachmentVersion` e congelamento do `Card.originalProposalValue` com o valor informado e confirmado pela pessoa na primeira saída da RP (D-49), `CLOSED_WON`, `LOST` com o motivo) e, no Fechamento válido, a chamada a `createProjectFromCardPlan(tx, { plans }, cardId, closedBy, now)` de `lib/execucao/repository.ts` (assinatura real, D-52) na **mesma transação**, com `closedBy = buildCommercialEngineActor(sessão)` da tarefa 6.13 (capacidade `COMMERCIAL_EDITOR`, D-61; contrato já disponível na Spec de execução) e com o `PlanReader` real da tarefa 6.5 (se lançar `ExecucaoError`, a transação inteira é revertida; `NO_CONFIRMED_PLAN` é mapeado para a pendência de plano do 422)
    - Concorrência otimista: `updateMany` condicionado à fase lida, `count === 1`, senão 409 `CONCURRENT_MODIFICATION`; mesmo destino repetido responde sucesso sem novo `PHASE_CHANGE`, evento nem Projeto; Card em Ganho_Vigente movido para etapa anterior vira Reabertura (delegando à 6.6) com justificativa; Card_Legado_em_Ganho movido para fora de GANHO é recusado com 409 `LEGACY_WON_CARD` (D-45; o ajuste de valor em Card legado segue 422 `LEGACY_WON_CARD` sempre, com ou sem outro Evento_Comercial); entra em `GANHO` só com o `CommercialEvent` e o Projeto criados juntos; Card com Projeto não cancelado devolve o existente sem criar outro
    - Carrega os fatos de reunião pela `loadMeetingFacts` da 6.12; nenhum valor textual existente é convertido (D-50; resolve o bloqueio B-5)
    - Lote 4: erros conhecidos e corrigíveis do Fechamento (`NO_CONFIRMED_PLAN`, `UNIT_NOT_FOUND`, `EMPTY_PLAN`, `DUPLICATE_UNIT`) viram 422 com orientação específica; falhas inesperadas continuam 500 genérico. A transação relê e valida o plano confirmado antes de gravar. Lote 5 (2026-12-11): a atomicidade do Fechamento foi provada com Postgres real (integração 10.3, 2 testes aprovados): erro conhecido `NO_CONFIRMED_PLAN` → 422 e nada persiste; erro inesperado → 500 genérico e nada persiste. A decisão D-75 segue confirmada pelo dono e coberta também pelos testes de integração do fluxo (10.1, 5 testes aprovados). PDF atual coberto em `dryRun` e movimentação real. O caminho direto `NAO_CLASSIFICADA` → `GANHO` em funil misto (D-75) foi confirmado pelo dono: bloqueado quando pula RD/RP oficiais; testes em `tests/commercial/closing-writes.test.ts`.
    - _Requirements: 3.3, 3.4, 3.5, 3.6, 3.7, 7.9, 10.1, 10.2, 10.5, 10.4, 11.1, 11.2, 11.4, 11.5, 11.6, 11.11, 11.12, 11.13, 12.14, 12.16, 14.4_
  - [x] 6.8 Classificar Tipo_de_Etapa pela rota autorizada
    - Classificação explícita de Etapa: grava `stageType` só com confirmação de Pessoa_Autorizada, valida `validatePipeStageTypes` sobre o funil inteiro (unicidade e GANHO/PERDIDO finais), mantém `NAO_CLASSIFICADA` sem correspondência clara, nunca move nem reclassifica Cards e nunca cria eventos retroativos; regras novas valem só para movimentações posteriores à classificação
    - Evidência: `tests/commercial/stage-type.test.ts`, `tests/commercial/stage-type.p3.property.test.ts`, `tests/access/commercial-stage-type-routes.test.ts`.
    - _Requirements: 1.5, 1.6, 1.7, 16.3, 16.4, 16.5, 16.7, 16.8_
  - [x] 6.9 Orquestrar rotas autenticadas com permissões e repositório consolidado
    - Orquestra repositórios e `lib/permissions.ts`: carrega o ator com `withUnitOrg(actor, [unitCode], { projectAuthority: true })` só para a unidade do Card, no instante da ação, sem cache; 403 sem revelar dados do Card; mapeia erros do repositório e do módulo de execução para os códigos do design (`PHASE_GATE_VALIDATION_FAILED`, `CONCURRENT_MODIFICATION`, `USE_VALUE_ADJUSTMENT_ROUTE`, `PROPOSAL_LOCKED`, `PROJECT_ALREADY_COMPLETED`, `PROJECT_NOT_REVERSIBLE`, `BLANK_REQUIRED_TEXT`, `INVALID_PROJECT_PLAN`, `MEETING_USE_HIDE`, `MEETING_DOCUMENT_LOCKED`, `MEETING_HIDE_NOT_ALLOWED`); valida que o Card pertence ao funil da Etapa de destino; autor sempre da sessão
    - `dryRun` calcula requisitos do banco, inclusive reuniões, sem carregar binários; as rotas existentes cobrem operações de reunião/documento e leitura comercial. Não há `lib/commercial/service.ts` separado.
    - Não existe serviço comercial separado: as rotas autenticadas orquestram permissões e `repository.ts`. Evidência: `tests/access/commercial-card-routes.test.ts`, `tests/access/commercial-meetings-routes.test.ts`, `tests/commercial/move-dryrun-can-classify.test.ts`, `tests/commercial/routes-errors-move-cards.test.ts`.
    - _Requirements: 3.1, 3.2, 3.7, 4.9, 4.15, 9.9, 13.1, 13.2, 13.3, 14.6, 14.8, 18.1, 18.2, 18.9_
  - [x] 6.10 Cobrir a orquestração de rotas/repositório com banco simulado
    - Cobertos: gate recusado sem escrita, acesso negado sem evento, `dryRun` sem efeitos, hierarquia indisponível, erros corrigíveis do Fechamento com orientação específica e erro inesperado com mensagem pública genérica. Evidência: `tests/commercial/closing-writes.test.ts`, `tests/commercial/move-dryrun-can-classify.test.ts`, `tests/access/commercial-card-routes.test.ts`, `tests/commercial/routes-errors-move-cards.test.ts`.
    - _Requirements: 3.1, 3.2, 13.2, 13.3, 14.6_
  - [x] 6.11 Escrever testes de contrato das portas reais
    - `tests/commercial/execucao-ports.test.ts` (banco simulado): `readConfirmedPlan` devolve `null` sem plano confirmado e unidades na ordem; `readFinalNegotiatedValue` devolve texto com duas casas e `null` sem valor; `readCurrentProposalPdf` escolhe a versão mais recente e não cai no `CardAttachment` legado: devolve `null` sem versão nova (D-47, D-59); os resultados satisfazem os tipos de `lib/execucao/ports.ts`
    - _Requirements: 9.2, 10.12, 6.10_

  - [x] 6.12 Persistir reuniões e carregar fatos para o gate em `lib/commercial/repository.ts`
    - As rotas existentes persistem reuniões e respeitam `meetingWindow` sem alterar a Etapa; `loadMeetingFacts(tx, cardId)` devolve de reuniões visíveis apenas `type`, `scheduledAt`, `heldAt` e presença do documento, sem binário. Evidência: `tests/commercial/meetings.test.ts`, `tests/commercial/meeting-hide-writes.test.ts`, `tests/commercial/closing-writes.test.ts`, `tests/commercial/meeting-previous-round-evidence.test.ts`.
    - Resolve o bloqueio B-1; o autor vem sempre da sessão; as rotas existentes de documento da reunião fazem as gravações.
    - O layout consolidado em `repository.ts` foi mantido conforme decisão aprovada; a verificação relacional com Postgres continua na tarefa 10.8.
    - _Requirements: 4.2, 4.3, 4.4, 4.9, 4.10, 4.11, 4.12, 4.13, 4.14, 4.15, 4.16, 4.17, 5.10, 5.11, 14.1_

  - [x] 6.13 Implementar `lib/commercial/engine-actor.ts` (puro)
    - Confirmado que `EngineCapacity` em `lib/execucao/project-engine.ts` inclui `'COMMERCIAL_EDITOR'`; esta Spec não altera `lib/execucao/*`
    - `buildCommercialEngineActor(actor: { id: string; name: string }): EngineActor` devolve `{ id, name, capacity: 'COMMERCIAL_EDITOR', delegatedById: null }`: a capacidade real de quem fecha ou reverte por `canEditUnit` (D-20, D-61), nunca `OFFICIAL`, `COVERAGE` ou `DELEGATION`; `id` e `name` vêm sempre da sessão, nunca do corpo da requisição; importa só o tipo `EngineActor` de `lib/execucao/project-engine.ts`
    - _Requirements: 11.13, 12.17, 13.2_
  - [x] 6.14 Escrever property test: Autor comercial é gravado com a capacidade real
    - `tests/commercial/engine-actor.p24.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário `Feature: fluxo-comercial-funil-dashboard, Property 24`; pessoas geradas com e sem gerência (oficial, cobertura, delegação), Presidente e Vice
    - **Property 24: Autor comercial é gravado com a capacidade real**
    - **Validates: Requirements 11.13, 12.17**
    - Evidência (lote 3, 2026-12-10): `tests/commercial/engine-actor.p24.property.test.ts`

- [ ] 7. Rotas de API
  - [x] 7.1 Reescrever `app/api/cards/[id]/move/route.ts`
    - Sobre `service`/`gate` novos: `dryRun`, 422 `PHASE_GATE_VALIDATION_FAILED` com as pendências (inclui reunião realizada, valor original na primeira saída da RP e plano), 409 `CONCURRENT_MODIFICATION`, 409 `LEGACY_WON_CARD` para Card_Legado_em_Ganho na Movimentação (alinhado ao design e ao código; ajustar valor em Card legado segue 422 `LEGACY_WON_CARD` sempre, com ou sem Evento_Comercial)
    - Lote 3 (2026-12-10): em funil comercial misto, origem `NAO_CLASSIFICADA` para `GANHO` classificado passa a desviar para `moveCommercialCard` (D-75; confirmado pelo dono); `unitCode` é repassado a `computeTransition`; `PERDIDO` para `GANHO` é Fechamento validado antes de escrever (D-74); mantém o formato de resposta atual para etapas não classificadas; `runtime = 'nodejs'`, `dynamic = 'force-dynamic'`, `withAuth`
    - _Requirements: 3.1, 3.2, 3.5, 3.6, 7.9, 12.14, 12.16_
  - [x] 7.2 Criar `app/api/cards/[id]/attachment/[purpose]/route.ts`
    - Só `purpose = PROPOSTA` (um `purpose` diferente responde 400 orientando a rota do documento da reunião, D-57): GET (`canViewUnit`; serve somente a versão nova mais recente; `?meta=1` lista somente versões novas, sem binário), POST (`canEditUnit`; vínculo só do identificador da URL; versão nova da `PROPOSTA` em RP ou Ganho_Vigente, só PDF pela assinatura do conteúdo, recusando a 21ª versão nova com 422 `PROPOSAL_VERSION_LIMIT`) e DELETE (sempre 409 `PROPOSAL_LOCKED`, orientando anexar nova versão); cabeçalhos de download no padrão da rota atual; recusa com a Etapa aceita no texto
    - O documento do diagnóstico NÃO passa por esta rota: usa `meetings/[meetingId]/document` (tarefa 7.27)
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.6, 6.7, 6.9, 6.10, 6.11, 6.12_
  - [x] 7.3 Estender `lib/proposal-extraction.ts` com o rascunho de plano
    - Sugerir como rascunho do plano somente unidades e sequência claramente identificáveis no PDF; associar cada nome apenas a unidades existentes (função pura de correspondência recebendo a lista de unidades) e devolver, para cada unidade, a `evidence` extraída do PDF; **não inferir prazo nem quantidade de pessoas** (campos ausentes do esquema da resposta); deixar sem sugestão o ausente ou incerto; validar a resposta por `zod` com o esquema `PlanDraftSuggestionDTO` (nome do tipo mantido; o campo da resposta da rota de extração é `planSuggestions`, tipo `PlanUnitSuggestion[]` em `lib/proposal-extraction.ts`); nenhum dado do Card, do cliente ou do usuário vai à IA; a sugestão é transitória e nada é gravado sem confirmação humana (D-43; resolve o bloqueio B-3)
    - _Requirements: 8.5, 8.8, 8.9, 8.13, 8.14, 8.16, 8.17_
  - [x] 7.4 Ajustar `app/api/cards/[id]/attachment/extract/route.ts`
    - Decide a Etapa RP por `stageType` efetivo, lê o PDF atual por `getCurrentAttachment`, registra `CardActivity` da solicitação (sem conteúdo do PDF), conta a cota mensal da IA e devolve apenas sugestões (valores em `suggestions` e rascunho do plano em `planSuggestions`, sem gravar nada); `unavailable` com mensagem em português
    - Decisão D-70 aplicada em 2026-12-10: a extração só vale em Etapa com `stageType === 'RP'`; `NAO_CLASSIFICADA` recebe 422 `STAGE_NOT_CLASSIFIED_RP` com `canClassify` antes de reservar cota e gravar `CardActivity`; a rota também devolve `suggestionRef` (D-72, ver 7.5). Evidência: `tests/funnel/proposal-extract-route.test.ts`, `tests/ui/phase-transition-extraction.test.tsx`, `tests/ui/card-attachment.test.tsx`
    - _Requirements: 8.1, 8.2, 8.7, 8.11, 8.12, 8.15_
  - [x] 7.5 Criar `app/api/cards/[id]/project-plan/route.ts`
    - GET (`canViewProjectPlan`) e PATCH (somente Papel_Diretoria_de_Projetos, com `withUnitOrg(..., { projectAuthority: true })`); `confirm: true` recusa plano sem unidades, com unidade repetida ou sem prazos (400 `INVALID_PROJECT_PLAN`); `source: 'IA_SUGERIDO'` só para sugestão aplicada sem edição; plano sugerido pela IA nunca é confirmado sem a ação do papel
    - Decisão D-72 aplicada em 2026-12-10: o PATCH aceita `suggestionRef` e só grava `IA_SUGERIDO` com a origem verificada na transação (`lib/commercial/plan-suggestion-proof.ts`); sem prova, o item vira `MANUAL` e a resposta inclui `downgraded`. Lacuna aberta: a prova não amarra pessoa, versão do PDF nem evidência. Evidência: `tests/commercial/plan-suggestion-proof.test.ts`, `tests/commercial/project-plan-writes.test.ts`, `tests/commercial/project-plan-editor.test.tsx`
    - _Requirements: 8.14, 9.1, 9.3, 9.4, 9.5, 9.7, 9.8, 9.9, 9.10, 13.5_
  - [x] 7.6 Criar `app/api/cards/[id]/value-adjustment/route.ts`
    - POST (`canEditUnit`; justificativa obrigatória; Card em Ganho_Vigente; 422 `PROJECT_ALREADY_COMPLETED` com Projeto concluído)
    - _Requirements: 10.6, 10.7, 10.8, 10.9, 13.4_
  - [x] 7.7 Criar `app/api/cards/[id]/reopen/route.ts` e `app/api/cards/[id]/cancel/route.ts`
    - POST (`canEditUnit`; justificativa obrigatória; Reabertura com Etapa aberta de destino anterior a GANHO; 422 `PROJECT_NOT_REVERSIBLE` conforme o estado do Projeto); dois arquivos independentes
    - _Requirements: 12.1, 12.2, 12.3, 12.4, 12.5, 12.6, 12.9, 13.4_
  - [x] 7.8 Criar `app/api/cards/[id]/commercial/route.ts` (leitura do histórico e dos valores)
    - GET protegido por `canViewCardCommercialDetail` (`canViewUnit` da unidade do Card ou Papel_Diretoria_de_Projetos; 403 para as demais pessoas, sem revelar dados do Card): devolve o `CardCommercialDTO` do design (eventos comerciais em ordem cronológica, `ValueHistoryDTO` com valor original, valor vigente e ajustes, `ProjectPlanDTO`, marca de cancelado, marca `legacyWon` e metadados das versões do PDF); sem conteúdo binário nem valores de campos de terceiros
    - Rota prevista no design e confirmada pela decisão D-46 (resolve a lacuna de leitura do bloqueio B-6)
    - Evidência (lote 3, 2026-12-10): `tests/commercial/commercial-route-dto.test.ts`; `valueHistory.original.fromAttachmentVersion` vem de `RP_CONCLUDED.metadata.attachmentVersion`
    - _Requirements: 10.11, 13.7, 14.3, 14.8_
  - [x] 7.9 Ajustar `app/api/cards/[id]/route.ts` (PATCH e DELETE)
    - PATCH recusa `fieldValues` que alterem o valor final ou a data de fechamento de Card com Evento_Comercial de fechamento (409 `USE_VALUE_ADJUSTMENT_ROUTE`) e valida campos `CURRENCY` e `DATE` antes de gravar (400); DELETE recusa a exclusão física de Card com Evento_Comercial de fechamento (409), orientando Cancelar ou Reabrir; a exclusão de Card_Legado_em_Ganho segue como hoje (a limpeza dos dados de teste está fora desta Spec)
    - _Requirements: 3.8, 3.9, 3.10, 12.11, 12.12_
    - Pendente nesta tarefa (não concluída): o nome do campo de data de fechamento ainda é a constante local `CLOSING_FIELD_NAMES` na rota; a orientação de Cancelar/Reabrir na interface (9.9) depende da exclusão bloqueada; confirmar que a rota `value-adjustment` existe e responde como o 409 `USE_VALUE_ADJUSTMENT_ROUTE` indica
  - [x] 7.10 Criar a rota de classificação de etapa e validar `isFinal` nas rotas de funil
    - `app/api/pipes/[id]/phases/[phaseId]/stage-type/route.ts` (PATCH, `canEditUnit` da unidade do funil, só com confirmação; usa `repo-stage-type`); `app/api/pipes/[id]/route.ts` e `app/api/pipes/route.ts` passam a recusar, com mensagem em português, configuração que repita um tipo único ou deixe GANHO/PERDIDO não final
    - _Requirements: 1.6, 1.7, 16.3, 16.4, 13.4_
  - [x] 7.11 Ajustar a precificação `app/api/tools/pricing/route.ts`
    - Localizar a Etapa RP por `stageType` (com o comportamento atual para `NAO_CLASSIFICADA`), marcar `Card.createdDirectlyInRp = true` quando o Card nasce na RP; aviso de divergência entre o valor confirmado e o `finalPrice` do `PricingProposal` vinculado fica exposto à interface
    - Regra de criação (D-62, D-63; critério de "funil classificado" descrito em requirements.md; funil misto: D-64, resolve L-7): o botão "Criar card" permanece; funil classificado ou misto com RP cria o Card direto na RP (`createdDirectlyInRp = true`); funil classificado ou misto SEM RP responde 422 `NO_RP_STAGE` antes de qualquer gravação, mesmo com coluna legada "Proposta" (D-64), orientando configurar a RP, sem o fallback "primeira Etapa"; a interface mostra a orientação, preserva a opção de salvar só a precificação e leva quem tem permissão ao caminho existente de configuração do funil (rota de classificação da 7.10) para tentar de novo; funil legado (todas `NAO_CLASSIFICADA`; só aqui vale a busca por nome "proposta", senão a primeira Etapa) mantém o comportamento atual e aceita criação direta mesmo em Etapa chamada "Ganho" ou final; só `stageType === 'GANHO'` bloqueia e `PERDIDO` não é bloqueado
    - Concluída: recusa 422 `NO_RP_STAGE` para funil classificado e misto sem RP (D-62 a D-64); aviso de divergência do `finalPrice` exposto à interface (`PricingDivergenceNotice`); conflito com o valor sugerido pelo PDF resolvido por escolha explícita (D-67, R8.18: `applyProposalSuggestions`, `ProposalValueChoice` no `CardDetailModal` e no `PhaseTransitionModal`)
    - _Requirements: 1.8, 3.11, 5.10, 8.10_
  - [ ] 7.12 Ajustar a criação de Card em `app/api/cards/route.ts` e verificar a conversão de lead
    - `POST /api/cards` recusa criação direta somente em Etapa com `stageType === 'GANHO'` (D-63): Etapa `NAO_CLASSIFICADA` (inclusive chamada "Ganho" ou marcada como final) e `PERDIDO` continuam aceitas, sem heurística de nome; verificar (e só alterar se necessário) `app/api/tools/leads/[id]/convert/route.ts` quanto a data e horário agendados (PT-2); registrar o resultado da verificação na descrição do commit
    - Implementado e testado: `POST /api/cards` recusa (422) criação direta só em Etapa `GANHO`; `NAO_CLASSIFICADA` (inclusive chamada "Ganho") e `PERDIDO` são aceitas (`tests/commercial/card-create-no-won.test.ts`). Conversão de lead verificada em `app/api/tools/leads/[id]/convert/route.ts` (sem alteração na rota): preenche só `company_name`, `meeting_date` (do corpo `meetingDate` ou a data de hoje) e `contact_person`; não lê nem grava `meeting_time` e não cria `CardMeeting`. Esse comportamento está fixado por teste no mesmo arquivo. L-6 aprovada: o `CardMeeting` é a fonte de verdade e a conversão não sincroniza `meeting_date`/`meeting_time`; isso é aceito
    - Única pendência: registrar a PT-2 (resultado acima) na descrição do commit da tarefa
    - _Requirements: 3.11, 4.1_
  - [x] 7.13 Remover a rota antiga de anexo único
    - Excluir `app/api/cards/[id]/attachment/route.ts` (substituída por `[purpose]`), depois de confirmar por busca que nenhum componente, teste ou rota ainda a usa
    - Concluída no lote 4: consumidores de produção conferidos; PDF atual em `CardDocumentAttachment(purpose = PROPOSTA)` satisfaz o gate legado em simulação e movimentação real, e o endpoint antigo foi removido. Linhas legadas foram preservadas; evidência em `tests/commercial/closing-writes.test.ts` e `tests/access/commercial-attachment-routes.test.ts`.
    - _Requirements: 6.1, 1.8_
  - [x] 7.14 Escrever testes da sugestão de plano pela IA
    - `tests/commercial/proposal-plan-suggestion.test.ts` e ajuste de `tests/funnel/proposal-extraction.test.ts` (arquivo escrito só por esta tarefa): nome que não corresponde a unidade existente fica sem sugestão; conteúdo ausente ou incerto fica em branco; resposta fora do esquema é recusada; `tests/commercial/proposal-plan-suggestion.test.ts` já cobre esses casos
    - Evidência (lote 3, 2026-12-10): `tests/commercial/proposal-plan-suggestion.test.ts` e o bloco de integração de `tests/funnel/proposal-extraction.test.ts`
    - _Requirements: 8.5, 8.9, 8.13, 8.14_
  - [x] 7.15 Escrever testes de ACESSO das rotas de Card
    - `tests/access/commercial-card-routes.test.ts`: `move`, `commercial` (histórico), `PATCH` e `DELETE` de `cards/[id]`, com as personas do Overview; sem sessão → 401, pendente/inativo → 403, membro de outra unidade → 403 sem corpo do Card, Presidente/Vice/assessor de Negócios autorizados
    - _Requirements: 13.2, 13.3, 13.4, 13.8, 13.9, 18.4_
  - [x] 7.16 Escrever testes de ACESSO das rotas de anexo e extração
    - `tests/access/commercial-attachment-routes.test.ts`: GET/POST/DELETE do PDF da proposta (`purpose = PROPOSTA`; outro `purpose` responde 400), `?meta=1` e `extract`; membro de outra unidade sem acesso às versões anteriores nem ao anexo antigo
    - _Requirements: 6.3, 6.11, 8.2, 13.3, 18.4_
  - [x] 7.17 Escrever testes de ACESSO da rota do plano
    - `tests/access/commercial-plan-routes.test.ts`: PATCH só para o titular do Papel_Diretoria_de_Projetos (negado para gerente de Negócios sem o papel e para Presidência/Vice sem o papel, conforme as funções de `lib/permissions.ts`); GET para `canViewUnit` e para o papel; 503 `ORG_UNAVAILABLE` falha fechada
    - _Requirements: 9.9, 9.10, 13.5, 18.4_
  - [x] 7.18 Escrever testes de ACESSO das rotas de valor e reversão
    - `tests/access/commercial-value-reversal-routes.test.ts`: `value-adjustment`, `reopen` e `cancel` com as personas do Overview; justificativa enviada com id de usuário forjado no corpo é ignorada (autor da sessão)
    - _Requirements: 13.2, 13.3, 13.4, 18.4_
  - [x] 7.19 Escrever testes de ACESSO da rota de classificação de etapa
    - `tests/access/commercial-stage-type-routes.test.ts`: PATCH de `stage-type` e validação de `isFinal` em `pipes`; membro de outra unidade negado; sem confirmação recusado
    - _Requirements: 16.3, 13.8, 18.4_
  - [x] 7.20 Escrever testes de ROTAS (erros) de Movimentação e Card
    - `tests/commercial/routes-errors-move-cards.test.ts` (serviço simulado): pular RD/RP, saída sem diagnóstico/PDF/plano/valor (422), conflito 409 `CONCURRENT_MODIFICATION`, PATCH de valor de Card fechado (409 `USE_VALUE_ADJUSTMENT_ROUTE`), data e valor inválidos (400), exclusão de Card com fechamento (409), criação direta em GANHO recusada; mensagens em português sem detalhe técnico
    - _Requirements: 3.2, 3.5, 3.8, 3.10, 3.11, 5.6, 7.3, 12.11_
  - [x] 7.21 Escrever testes de ROTAS (erros) de anexo e extração
    - `tests/commercial/routes-errors-attachments.test.ts` e ajuste de `tests/funnel/proposal-extract-route.test.ts` (arquivo escrito só por esta tarefa): anexo da proposta fora da Etapa aceita (400 com a Etapa), arquivo falso, acima de 10 MB, 21ª versão nova recusada (com anexo legado no Card, o legado não conta), exclusão de `PROPOSTA` com ganho vigente (409 `PROPOSAL_LOCKED`), extração fora da RP, IA sem chave/cota
    - _Requirements: 6.2, 6.6, 6.9, 8.2, 8.7_
  - [x] 7.22 Escrever testes de ROTAS (erros) de plano, valor e reversão
    - `tests/commercial/routes-errors-plan-value-reversal.test.ts`: plano sem unidades ou com unidade repetida (400 `INVALID_PROJECT_PLAN`), justificativa vazia (400 `BLANK_REQUIRED_TEXT`), justificativa acima de 1.000 caracteres, ajuste com Projeto `CONCLUIDO` (422 `PROJECT_ALREADY_COMPLETED`), Reabertura/Cancelamento com Projeto `EM_ANDAMENTO`/`CONCLUIDO` (422 `PROJECT_NOT_REVERSIBLE`)
    - _Requirements: 9.4, 9.5, 10.8, 10.9, 12.2, 12.3, 14.7_
  - [x] 7.23 Escrever testes das rotas de criação de Card
    - `tests/commercial/routes-creation.test.ts`: precificação cria Card na RP com `createdDirectlyInRp`, recusa GANHO, funil sem etapa classificada mantém o comportamento atual; `POST /api/cards` recusa só `stageType === 'GANHO'` e aceita `NAO_CLASSIFICADA` (inclusive "Ganho") e `PERDIDO`; funil classificado ou misto sem RP: precificação responde 422 `NO_RP_STAGE` sem gravar nada, com ou sem coluna legada "Proposta"; misto com RP cria na RP; `saveOnly` grava só a proposta (D-62 a D-64)
    - _Requirements: 3.11, 5.10, 7.8_

  - [x] 7.24 Criar as rotas de reunião `app/api/cards/[id]/meetings/route.ts` e `app/api/cards/[id]/meetings/[meetingId]/route.ts`
    - GET e POST em `meetings/route.ts`; PATCH e DELETE em `[meetingId]/route.ts` (dois arquivos independentes); `canViewUnit` para leitura (sem reuniões ocultas) e `canEditUnit` para escrita; janela de `meetingWindow` (agendar em Etapa anterior ou igual; realizada só na Etapa do tipo; RD também na RP criada direto), 422 com a Etapa aceita; 400 `INVALID_MEETING_DATETIME`; exclusão física recusada com fechamento comercial (409 `MEETING_USE_HIDE`); registrar ou agendar nunca muda a Etapa (D-41, D-56)
    - Decisão D-71 aplicada em 2026-12-10: depois de Reabrir, criar e editar reuniões da nova negociação é permitido; reuniões de rodada encerrada ficam preservadas (PATCH 409 `MEETING_CLOSED_ROUND`, DELETE 409 `MEETING_USE_HIDE`); Card fechado segue bloqueado. Regra pura em `lib/commercial/meetings.ts` (`meetingRound`, `isCardClosedForMeetings`, `meetingCardLock`, `canEditMeeting`), sem migração. Lacunas registradas em `requirements.md` (D-71). Evidência: `tests/commercial/meetings-rounds.test.ts`, `tests/commercial/routes-errors-meetings-rounds.test.ts`, `tests/commercial/components/card-meetings-rounds.test.tsx`
    - _Requirements: 4.4, 4.5, 4.9, 4.10, 4.11, 4.12, 4.13, 5.11, 13.4_
  - [x] 7.25 Escrever testes de ACESSO e de erros das rotas de reunião
    - `tests/access/commercial-meetings-routes.test.ts` e `tests/commercial/routes-errors-meetings.test.ts` (rotas `meetings`, `hide` e `document`): personas do Overview (membro de outra unidade negado, sem sessão 401, pendente e inativo 403); data inexistente e horário inválido (400); reunião fora da janela (422 com a Etapa no texto); agendar com o Card em Etapa anterior sem mudar a Etapa; exclusão física com fechamento (409 `MEETING_USE_HIDE`); ocultar com fechamento e justificativa válida (reunião some da lista, evento `MEETING_HIDDEN` gravado, registro e documento preservados), sem fechamento (422), sem justificativa e com justificativa acima de 1.000 caracteres (400), repetida (sucesso sem novo evento); documento: formato inválido (415), acima de 10 MB (413), em reunião RP ou oculta (422), substituir com o Card aberto e recusar com o Card fechado ou em reunião de rodada encerrada (409 `MEETING_DOCUMENT_LOCKED`, D-73; `tests/commercial/document-rounds.test.ts`); autor da sessão, ignorando id forjado no corpo; Card criado direto na RP registra RD sem mudar de Etapa
    - _Requirements: 4.4, 4.5, 4.10, 4.11, 4.12, 4.13, 4.15, 4.16, 4.17, 6.2, 6.6, 6.8, 13.2, 13.3, 18.4_
  - [x] 7.26 Criar `app/api/cards/[id]/meetings/[meetingId]/hide/route.ts`
    - POST (`canEditUnit`; corpo `{ justification }`, autor da sessão; só com `CommercialEvent` de fechamento no Card, senão 422 `MEETING_HIDE_NOT_ALLOWED`; justificativa vazia, só de espaços ou acima de 1.000 caracteres, 400; repetir é idempotente e responde sucesso sem novo evento); usa `hideMeeting` do serviço; não apaga a reunião nem o documento (D-58)
    - _Requirements: 4.15, 4.16, 4.17, 13.2, 13.4, 14.1_
  - [x] 7.27 Criar `app/api/cards/[id]/meetings/[meetingId]/document/route.ts`
    - GET (`canViewUnit`; baixa o documento com `nosniff` e `Cache-Control: private, no-store`; 404 sem documento), POST (`canEditUnit`; só reunião RD não oculta, Etapa do Card conforme a janela; PDF, JPG/JPEG, PNG ou WebP pela assinatura do conteúdo, até 10 MB, 415 com a lista de formatos e 413; substitui o documento anterior da mesma reunião com o Card aberto) e DELETE (`canEditUnit`); com o Card fechado (ganho vigente, cancelado ou legado em GANHO), reunião de rodada encerrada ou reunião oculta, POST de substituição e DELETE respondem 409 `MEETING_DOCUMENT_LOCKED`, sem alterar o documento nem gravar `CardActivity`; autor da sessão; `CardActivity` pelo repositório (D-57)
    - Decisão D-73 aplicada em 2026-12-10: depois de Reabrir, anexar, substituir e remover valem só para reuniões da rodada atual com o Card aberto (`canEditUnit`/`canAttachCardDocument`; janela de Etapa só no servidor); o download (GET) segue por `canViewUnit`, inclusive de rodada encerrada. Cenários em que, na dúvida, bloqueia: relógio atrasado logo depois de reabrir ou reunião criada no mesmo instante; reunião gravada durante o fechamento; legado em GANHO sem `CLOSED_WON` (DELETE 409; POST segue 422 pela janela); data inválida nos eventos. Evidência: `tests/commercial/document-rounds.test.ts`, `tests/commercial/components/card-meetings-documents-rounds.test.tsx`
    - _Requirements: 5.3, 6.1, 6.2, 6.5, 6.6, 6.8, 13.2, 13.4_

- [x] 8. Painel de Negócios
  - [x] 8.1 Implementar `lib/dashboards/commercial-metrics.ts` (puro)
    - A partir de linhas agregadas (por tipo de evento e data), calcular `CommercialCounts`: ganhos (Ganho_Vigente com Primeiro_Fechamento no período, uma vez por Card), revertidos (Reaberturas e Cancelamentos por data, cada tipo separado), perdidos (em PERDIDO agora, evento de perda mais recente no período), propostas concluídas (primeira conclusão da RP no período, sem os que saíram para PERDIDO) e propostas em aberto agora (sem filtro de período); Card sem Evento_Comercial correspondente nunca conta
    - _Requirements: 15.1, 15.2, 15.3, 15.4, 15.5, 15.6, 15.8, 15.14_
  - [x] 8.2 Escrever testes unitários de `commercial-metrics.ts`
    - `tests/dashboards/commercial-metrics.test.ts`: limites do período em America/Sao_Paulo, período "tudo", Card fechado, reaberto e fechado de novo conta uma vez, Cancelamento fora de ganhos e dentro de revertidos, proposta que saiu para PERDIDO não conta, Cards de teste sem evento fora de todos os indicadores
    - _Requirements: 15.2, 15.3, 15.4, 15.5, 15.8, 15.14_
  - [x] 8.3 Escrever property test: Contagens do painel não se sobrepõem
    - `tests/dashboards/commercial-metrics.p12.property.test.ts` com `fc.assert(..., { numRuns: 100 })` e o comentário `Feature: fluxo-comercial-funil-dashboard, Property 12`
    - **Property 12: Contagens do painel não se sobrepõem**
    - **Validates: Requirements 15.2, 15.4, 15.5**
  - [x] 8.4 Implementar `lib/dashboards/commercial-repository.ts`
    - Agregação no banco (`groupBy`/`count`) sobre `CommercialEvent` e sobre `Card` por `Phase.stageType`; nenhuma consulta lê `CardFieldValue`, `description`, dados de contato nem o binário dos anexos; código da unidade de vendas vem de `lib/commercial/config.ts`
    - _Requirements: 15.9, 15.11, 18.2_
  - [x] 8.5 Ligar os indicadores comerciais ao painel da unidade de vendas
    - `lib/dashboards/service.ts`, `lib/dashboards/types.ts`, `lib/dashboards/repository.ts` (excluir da contagem de cards por Etapa de GANHO o Card cancelado) e `app/api/dashboards/units/[code]/route.ts`: os novos indicadores só aparecem para a unidade de vendas, com as mesmas permissões e o mesmo escopo (`canViewUnitDashboard`, `progressScope`); respostas sem valores de campos de Cards; indicadores comerciais distintos dos de projetos por estado, sem somá-los
    - Estes arquivos são escritos só por esta tarefa
    - _Requirements: 15.1, 15.7, 15.9, 15.10, 15.11, 15.12, 15.13_
  - [x] 8.6 Escrever testes de ACESSO do painel comercial
    - `tests/access/commercial-dashboard-routes.test.ts`: unidade de vendas × outra unidade, personas do Overview, resposta sem valores nem campos de Cards
    - _Requirements: 15.11, 15.12, 18.4_
  - [x] 8.7 Exibir os indicadores no painel de Negócios
    - Novo `components/dashboards/CommercialSummary.tsx` (ganhos, revertidos por tipo, perdidos, propostas concluídas e em aberto agora) e ligação na página `app/paineis/unidades/[code]/page.tsx` somente para a unidade de vendas lida da configuração; `PeriodSelector` existente; estados de carregamento/vazio/erro; texto que indica que ganho comercial não é faturamento nem projeto concluído
    - _Requirements: 15.1, 15.9, 15.10, 17.1_

- [x] 9. Interface
  - [x] 9.1 Acrescentar dica e formatação de valores em `lib/ui/format.ts`
    - Dica de formato para campos monetários, exibição em reais e conversão só do inequívoco (usa `lib/commercial/money.ts`); valores ambíguos nunca são corrigidos em silêncio
    - _Requirements: 10.14, 16.10_
  - [x] 9.2 Criar `components/commercial/ProjectPlanEditor.tsx`
    - Lista de unidades com ordem (botões "mover para cima/baixo" acessíveis por teclado), quantidade planejada de pessoas, prazo geral e prazo por unidade, aviso de unidade repetida, "Usar sugestão da IA" (rótulo "a conferir"); editável somente para quem tem o papel (a rota continua sendo a autoridade); somente leitura para os demais
    - _Requirements: 8.13, 8.14, 9.1, 9.2, 9.8, 13.6, 2.7_
  - [x] 9.3 Criar `components/commercial/ValueComparison.tsx` e `ValueAdjustmentModal.tsx`
    - Valor original e valor final lado a lado com a diferença absoluta e percentual e campo de justificativa quando diferirem; modal de Ajuste_de_Valor com justificativa obrigatória; aviso de divergência com o PDF ou com a precificação mantendo o valor confirmado pela pessoa
    - Concluída: o aviso de divergência com o PDF é a escolha explícita "Manter o valor digitado" / "Usar o valor sugerido" (D-67, `ProposalValueChoice`); com a precificação, `PricingDivergenceNotice`; ambos mantêm o valor da pessoa e não gravam
    - _Requirements: 8.10, 10.5, 10.6, 10.11, 10.14_
  - [x] 9.4 Criar `components/commercial/ReversalModals.tsx`
    - Modais de confirmação para Reabrir (com escolha da Etapa aberta de destino) e Cancelar, com justificativa obrigatória e mensagem do servidor com `role="alert"`; orientação "cancele a execução na tela do projeto" quando o servidor devolver `PROJECT_NOT_REVERSIBLE`
    - _Requirements: 12.1, 12.2, 12.3, 12.12, 2.7_
  - [x] 9.5 Criar `components/commercial/CommercialHistory.tsx`
    - Eventos comerciais em ordem cronológica, distintos dos comentários, com autor, data, valores antes e depois e justificativa; eventos de ocultação de reunião com a justificativa e os dados da reunião (tipo, marcada, realizada); indicação de Card cancelado
    - _Requirements: 14.3, 10.11, 4.15_
  - [x] 9.6 Criar `components/commercial/StageTypeClassifier.tsx`
    - Ação explícita de classificação de etapas do funil com o tipo sugerido pelo nome, escolha manual quando não houver correspondência, confirmação antes de gravar e rótulos neutros da configuração
    - _Requirements: 16.3, 16.4, 17.2_
  - [x] 9.7 Reescrever `components/modals/CardAttachmentSection.tsx` em dois blocos
    - Só o bloco "PDF da proposta" (o documento do diagnóstico passa a viver dentro de cada reunião RD, em `CardMeetings`, tarefa 9.17; D-57), com histórico de versões novas somente leitura; anexos legados de teste não são exibidos nem usados (D-59); extração por IA oferecida somente ao anexar com o Card em RP e nunca ao anexar nova versão em Ganho_Vigente; exclusão do PDF da proposta indisponível, com orientação de anexar nova versão; usa a rota `attachment/PROPOSTA`
    - Arquivo escrito só por esta tarefa
    - _Requirements: 6.1, 6.7, 6.9, 8.3, 8.15, 2.7_
  - [x] 9.8 Estender `components/modals/PhaseTransitionModal.tsx`
    - Seções condicionais: reuniões registradas (`CardMeetings`, tarefa 9.17: marcada, realizada, anotações e documento, com dica de formato; a saída de REUNIAO_MARCADA pede o agendamento da primeira reunião RD; o Card criado direto na RP registra a reunião RD e o diagnóstico nesta janela, sem mudar de Etapa), diagnóstico (texto, ou documento PDF, JPG/JPEG, PNG ou WebP anexado a uma reunião RD), PDF da proposta com o texto "finalizada pela Diretoria de Projetos", valor original da proposta (campo obrigatório só na primeira saída da RP, pré-preenchido com a sugestão da IA a conferir, D-49), plano do projeto (`ProjectPlanEditor`, com a evidência da sugestão da IA ao lado de cada unidade) e, em GANHO, os dois valores lado a lado, justificativa e confirmação explícita do Fechamento; lista cada pendência em texto, mantém o botão desabilitado enquanto houver pendência, mantém a janela aberta e o Card na origem se a gravação falhar; foco preso, `htmlFor`, `role="alert"`
    - Decisão D-69 aplicada em 2026-12-10: sem o campo "Conclusão do diagnóstico" na RD, o modal orienta anexar o documento à reunião RD (não cria o campo nem guarda o texto fora de `CardFieldValue`); com o campo, mantém o texto e aceita também o documento; em Etapa classificada o campo configurado não conta como pendente quando há documento de reunião RD não oculta (`lib/funnel-gate.ts` e modal). Evidência: `tests/ui/phase-transition-diagnostic-paths.test.tsx`, `tests/ui/phase-transition-required-conclusion.test.tsx`, `tests/commercial/gate-diagnostic-document.test.ts`, `tests/funnel/diagnostic-gate.test.ts`
    - _Requirements: 2.2, 2.3, 2.4, 2.5, 2.7, 2.8, 2.10, 4.8, 5.8, 5.11, 7.6, 7.9, 8.17, 10.5, 11.8, 11.10_
  - [x] 9.9 Atualizar `components/modals/CardDetailModal.tsx`
    - Usar `stageType` em vez de `isProposalPhaseName`; exibir os dois valores e o histórico de ajustes, o histórico comercial, o editor do plano na RP, os botões Reabrir, Cancelar e Ajustar valor (ocultos ou desabilitados sem permissão), a marca "cancelado", a orientação ao tentar excluir Card com fechamento e o link "Abrir no Funil" já existente
    - _Requirements: 1.8, 2.9, 10.11, 12.12, 13.6, 14.3_
  - [x] 9.10 Atualizar `components/kanban/KanbanBoard.tsx` e `KanbanCard.tsx`
    - Consultar `dryRun` apenas em movimentos para frente; mover para trás ou reordenar sem exigir campos novos (exceto Card em GANHO, que abre o modal de Reabertura com justificativa); marca "cancelado" no cartão
    - _Requirements: 2.1, 2.6, 12.13, 12.14_
  - [x] 9.11 Ligar o classificador de etapas à página do funil
    - Incluir `StageTypeClassifier` em `app/pipe/page.tsx` (ou na página de funil que lista as etapas, confirmando por busca) para quem tem `canEditUnit`, sem alterar a edição de Etapas existente
    - _Requirements: 16.3, 2.9_
  - [x] 9.12 Escrever testes dos componentes novos
    - `tests/commercial/components/*.test.tsx` (`// @vitest-environment jsdom`): `ProjectPlanEditor` (reordenar por teclado, unidade repetida, somente leitura), `ValueComparison` e `ValueAdjustmentModal` (diferença, justificativa obrigatória), `ReversalModals` (foco preso, Esc, `role="alert"`), `CommercialHistory` e `StageTypeClassifier` (sugestão e confirmação); `tests/ui/design-guard.test.ts` continua passando
    - _Requirements: 2.7, 2.8, 9.2, 10.5, 12.2, 14.3, 16.3_
  - [x] 9.13 Atualizar `tests/ui/card-attachment.test.tsx`
    - Bloco único do PDF da proposta, histórico de versões novas; anexos legados de teste não são exibidos nem usados (D-59); extração só na RP, exclusão indisponível; arquivo escrito só por esta tarefa
    - _Requirements: 6.1, 6.9, 8.15_
  - [x] 9.14 Atualizar `tests/ui/phase-transition-modal.test.tsx`
    - Pendências por tipo de etapa, botão desabilitado, cancelamento descarta valores não salvos, falha de gravação mantém a janela, confirmação do Fechamento; arquivo escrito só por esta tarefa
    - _Requirements: 2.2, 2.3, 2.4, 2.5, 2.10, 11.10_
  - [x] 9.15 Atualizar `tests/ui/card-detail-modal.test.tsx`
    - Valores, histórico, botões por permissão, marca "cancelado", orientação de exclusão; arquivo escrito só por esta tarefa
    - _Requirements: 10.11, 12.12, 13.6_
  - [x] 9.16 Escrever testes do Kanban em GANHO
    - `tests/commercial/components/kanban-ganho.test.tsx`: arrastar Card de GANHO para etapa anterior abre o modal de Reabertura; mover para trás nas demais etapas não pede campos; `dryRun` só para frente
    - _Requirements: 2.1, 2.6, 12.14_

  - [x] 9.17 Criar `components/commercial/CardMeetings.tsx`
    - Lista das Reuniao_Registrada não ocultas do Card (tipo, marcada, realizada, anotações e documento) e formulário de nova reunião com data e horário e dica de formato; oferece só as combinações aceitas por `meetingWindow` (agendar em Etapa anterior ou igual, realizada na Etapa do tipo, RD também na RP criada direto), sem mudar a Etapa; enviar, baixar e substituir o documento do diagnóstico por reunião RD (PDF, JPG/JPEG, PNG ou WebP, até 10 MB; substituir só antes do Fechamento); depois do Fechamento, ação "Ocultar reunião" em modal com justificativa obrigatória e aviso de que o registro continua no histórico; rótulos vindos de `lib/commercial/config.ts`; mensagens do servidor com `role="alert"`; foco, `htmlFor` e teclado; `components/ui` e tokens
    - _Requirements: 4.4, 4.8, 4.9, 4.10, 4.12, 4.13, 4.15, 5.11, 6.5, 6.8, 2.7_
  - [x] 9.18 Escrever testes do componente `CardMeetings`
    - `tests/commercial/components/card-meetings.test.tsx` (`// @vitest-environment jsdom`): lista e formulário, tipo oferecido por Etapa, agendar sem mudar a Etapa, Card criado direto na RP registra a RD sem mudar de Etapa, data e horário inválidos com `role="alert"`, documento da reunião RD (enviar, substituir antes do Fechamento, bloqueado depois), "Ocultar reunião" só depois do Fechamento com justificativa obrigatória e reunião oculta fora da lista; `tests/ui/design-guard.test.ts` continua passando
    - _Requirements: 4.4, 4.5, 4.10, 4.12, 4.15, 4.16, 5.11, 6.8, 2.7_

- [x] 10. Testes de integração com banco (`scitec_test`)
  - [x] 10.1 Fluxo completo do Fechamento
    - `tests/commercial/integration/fluxo-completo.int.test.ts` com `assertTestDatabase()`: Reunião marcada → RD (diagnóstico) → RP (PDF e plano confirmado) → GANHO (valor final e confirmação) com o repositório e o `PlanReader` reais; verifica `CommercialEvent`, `Card.originalProposalValue`/`finalNegotiatedValue` e o `Project` criado por `createProjectFromCardPlan` com as etapas do plano e `ProjectEvent.metadata.capacity = 'COMMERCIAL_EDITOR'` nos eventos de criação (só depois da tarefa 12.1 da Spec de execução); fechar de novo cria um só Primeiro_Fechamento
    - _Requirements: 3.3, 10.1, 10.2, 11.1, 11.4, 11.11, 11.12_
    - Lote 5 (2026-12-11): EXECUTADO em `scitec_test` local com `npm run test:int`; 5 testes aprovados em `tests/commercial/integration/fluxo-completo.int.test.ts` (arquivo executado, não pulado). Critérios cobertos: os da tarefa e dos requisitos listados acima. Risco restante: executado só em PostgreSQL 16 local (Homebrew) e banco descartável `scitec_test`; não rodado em Neon/outra versão nem com carga real; sem verificação manual no navegador.
  - [x] 10.2 Concorrência da Movimentação
    - `tests/commercial/integration/concorrencia.int.test.ts`: duas Movimentações simultâneas do mesmo Card; uma aplicada e a outra com 409 `CONCURRENT_MODIFICATION`
    - _Requirements: 3.5_
    - Lote 5 (2026-12-11): EXECUTADO em `scitec_test` local com `npm run test:int`; 4 testes aprovados em `tests/commercial/integration/concorrencia.int.test.ts` (arquivo executado, não pulado). Critérios cobertos: os da tarefa e dos requisitos listados acima. Prova confirmada com Postgres real: com chamadas simultâneas, exatamente uma Movimentação é aplicada, as demais respondem 409 `CONCURRENT_MODIFICATION` e há um só `PHASE_CHANGE`. Risco restante: executado só em PostgreSQL 16 local (Homebrew) e banco descartável `scitec_test`; não rodado em Neon/outra versão nem com carga real; sem verificação manual no navegador.
  - [x] 10.3 Atomicidade do Fechamento com a execução
    - `tests/commercial/integration/atomicidade.int.test.ts`: quando `createProjectFromCardPlan` lança (leitor de plano que falha), nada da Movimentação persiste (fase, valores, `CommercialEvent`, `CardActivity`)
    - **Property 11: Transação é tudo ou nada com a execução**
    - **Validates: Requirements 3.3, 3.4**
    - Lote 5 (2026-12-11): EXECUTADO em `scitec_test` local com `npm run test:int`; 2 testes aprovados em `tests/commercial/integration/atomicidade.int.test.ts` (arquivo executado, não pulado). Critérios cobertos: os da tarefa e dos requisitos listados acima. Prova confirmada com Postgres real: quando o Fechamento falha, nada persiste (fase, valores, `CommercialEvent`, `CardActivity`); erro conhecido `NO_CONFIRMED_PLAN` vira 422 e erro inesperado vira 500 genérico. Correção de teste: o corpo do Fechamento com valores divergentes agora envia `justification` (asserções não relaxadas). Risco restante: executado só em PostgreSQL 16 local (Homebrew) e banco descartável `scitec_test`; não rodado em Neon/outra versão nem com carga real; sem verificação manual no navegador.
  - [x] 10.4 Reversão comercial com o Projeto real
    - `tests/commercial/integration/reversao.int.test.ts`: Reabertura e Cancelamento com Projeto `AGUARDANDO_ALOCACAO` (Projeto cancelado na mesma transação), `CANCELADO` (permitido) e `EM_ANDAMENTO`/`CONCLUIDO` (recusado); Card cancelado fora da contagem de GANHO; novo Fechamento cria outro Projeto; o evento `COMMERCIAL_REVERSAL` do Projeto grava `capacity = 'COMMERCIAL_EDITOR'` e nenhum `delegatedById` (só depois da tarefa 12.1 da Spec de execução); Reabertura e Cancelamento devolvem o plano a rascunho
    - _Requirements: 12.3, 12.5, 12.6, 12.7, 12.9, 12.10, 11.11_
    - Lote 5 (2026-12-11): EXECUTADO em `scitec_test` local com `npm run test:int`; 11 testes aprovados em `tests/commercial/integration/reversao.int.test.ts` (arquivo executado, não pulado). Critérios cobertos: os da tarefa e dos requisitos listados acima. Risco restante: executado só em PostgreSQL 16 local (Homebrew) e banco descartável `scitec_test`; não rodado em Neon/outra versão nem com carga real; sem verificação manual no navegador.
  - [x] 10.5 Anexos legados, versões e exclusão
    - `tests/commercial/integration/anexos.int.test.ts`: a linha legada de `CardAttachment` continua intacta, é lida como anexo antigo sem número de versão e não conta no limite; versões novas de `PROPOSTA` começam em 1; documento do diagnóstico ligado a uma reunião RD em `CardDocumentAttachment` (um por reunião; o `CHECK` rejeita documento sem reunião); versões anteriores legíveis com o mesmo conteúdo; exclusão de `PROPOSTA` com ganho vigente bloqueada; exclusão física de Card com fechamento bloqueada pelo banco
    - _Requirements: 6.7, 6.9, 6.10, 12.11, 16.6_
    - Lote 5 (2026-12-11): EXECUTADO em `scitec_test` local com `npm run test:int`; 8 testes aprovados em `tests/commercial/integration/anexos.int.test.ts` (arquivo executado, não pulado). Critérios cobertos: os da tarefa e dos requisitos listados acima. Fixture do teste ajustada para `version = max + 1`. Risco restante: executado só em PostgreSQL 16 local (Homebrew) e banco descartável `scitec_test`; não rodado em Neon/outra versão nem com carga real; sem verificação manual no navegador.
  - [x] 10.6 Painel comercial com dados reais
    - `tests/commercial/integration/dashboard.int.test.ts`: limites do período, Card fechado/reaberto/fechado contado uma vez, cancelados em revertidos, Cards sem evento fora dos indicadores, cards por Etapa sem o cancelado em GANHO
    - _Requirements: 15.2, 15.3, 15.4, 15.5, 15.7, 15.14_
    - Lote 5 (2026-12-11): EXECUTADO em `scitec_test` local com `npm run test:int`; 11 testes aprovados em `tests/commercial/integration/dashboard.int.test.ts` (arquivo executado, não pulado). Critérios cobertos: os da tarefa e dos requisitos listados acima. Fixture do gerente passou a usar `UnitManagerAssignment`. Risco restante: executado só em PostgreSQL 16 local (Homebrew) e banco descartável `scitec_test`; não rodado em Neon/outra versão nem com carga real; sem verificação manual no navegador.
  - [x] 10.7 Plano e valores com banco
    - `tests/commercial/integration/plano-valores.int.test.ts`: plano alterado depois de confirmado volta a não confirmado e bloqueia o Fechamento; ajustes de valor mantêm o valor original e produzem histórico completo e ordenado; ajuste bloqueado com Projeto `CONCLUIDO`
    - _Requirements: 9.6, 9.8, 10.6, 10.7, 10.9, 10.10, 10.11_
    - Lote 5 (2026-12-11): EXECUTADO em `scitec_test` local com `npm run test:int`; 12 testes aprovados em `tests/commercial/integration/plano-valores.int.test.ts` (arquivo executado, não pulado). Critérios cobertos: os da tarefa e dos requisitos listados acima. Risco restante: executado só em PostgreSQL 16 local (Homebrew) e banco descartável `scitec_test`; não rodado em Neon/outra versão nem com carga real; sem verificação manual no navegador.

  - [x] 10.8 Reuniões, Card criado direto na RP e legado em Ganho
    - `tests/commercial/integration/reunioes-legado.int.test.ts` com `assertTestDatabase()`: reunião só marcada não libera a saída da RD; Card criado direto na RP registra a reunião RD e o diagnóstico sem mudar de Etapa e conclui a RP; Card_Legado_em_Ganho (GANHO sem `CLOSED_WON`) recusa Reabertura, Cancelamento, ajuste e movimento para fora de GANHO sem gravar nada, e não conta nos indicadores; reabrir um ganho cancelado limpa `cancelledAt` e mantém o evento de cancelamento; Reabertura e Cancelamento devolvem o plano a rascunho com as unidades intactas; a 21ª versão nova do PDF é recusada; a saída de REUNIAO_MARCADA exige reunião RD com data marcada; agendar a RP com o Card na RD não muda a Etapa; depois do Fechamento, ocultar uma reunião a tira da lista e do gate, grava `MEETING_HIDDEN` e preserva o registro e o documento no banco
    - _Requirements: 4.1, 4.3, 4.10, 4.12, 4.15, 5.10, 6.12, 9.12, 12.9, 12.16, 15.14_
    - Lote 5 (2026-12-11): EXECUTADO em `scitec_test` local com `npm run test:int`; 14 testes aprovados em `tests/commercial/integration/reunioes-legado.int.test.ts` (arquivo executado, não pulado). Critérios cobertos: os da tarefa e dos requisitos listados acima. Inclui a prova de persistência da tarefa 2.16 / Property 23 com Postgres real: 10 chamadas simultâneas ao hide, reunião e bytes do documento intactos, exatamente 1 `CommercialEvent` `MEETING_HIDDEN` e 1 `CardActivity` de ocultação, com e sem documento. Correção de código achada pela execução: a rota `meetings/[meetingId]/document` gravava `version` 1 fixo e o 2º documento de diagnóstico do mesmo Card dava 409 pelo índice único (cardId, purpose, version); agora trava o Card com `FOR UPDATE` e grava max(version)+1. Risco restante: executado só em PostgreSQL 16 local (Homebrew) e banco descartável `scitec_test`; não rodado em Neon/outra versão nem com carga real; sem verificação manual no navegador.

- [x] 11. Documentação
  - [x] 11.1 Atualizar `docs/PLANO-INTEGRACAO.md`
    - Registrar na seção 8 a etapa desta Spec (branch, decisões D-41 a D-61, limitações e lacunas remanescentes), a linha da tabela de etapas e, na seção 4, a regra de "ganho comercial não é faturamento" e as novas funções de permissão; informar que a migração **não** foi aplicada fora de `scitec_test`
    - _Requirements: 16.1, 16.9, 15.10_
  - [x] 11.2 Atualizar `docs/HANDOFF.md`
    - Registrar as pendências técnicas abertas, o registro de que a troca das portas provisórias em `lib/execucao/route-deps.ts` e do leitor de bytes do PDF (D-1) já foi feita, a decisão de capacidade `COMMERCIAL_EDITOR` e a tarefa 6.13 já concluída, a ordem de implantação (migração antes do código), a regra de nenhuma limpeza de dados de teste (inclusive dos anexos legados de proposta, D-59) e o que **não foi verificado** (migração fora de `scitec_test`, IA real, fluxo no navegador)
    - _Requirements: 16.9, 16.12, 18.3_

- [ ] 12. Verificações finais e entrega
  - [x] 12.1 Rodar as verificações automáticas
    - `npm test` completo: 370 arquivos passaram, 11 ignorados; 4.074 testes passaram, 82 ignorados, 0 falhas. `npx tsc --noEmit` e `npm run build` passaram. `tests/ui/design-guard.test.ts` passou na suíte completa. `TEST_DATABASE_URL` não está configurada e não há `.env.test`; portanto `npm run test:int` não foi executado e as provas de banco seguem abertas. Não foi rodado seed nem `prisma migrate reset`.
    - Rodada atual, Lote 5 (2026-12-11), somada ao histórico acima (que fica como registro): offline após as correções: `npx tsc --noEmit` exit 0; `npm test` exit 0 com 370 arquivos passando e 20 ignorados (390), 4.087 testes passando e 160 ignorados (4.247); `npm run build` exit 0; `git diff --check` exit 0. Integração: `npm run test:int` contra `scitec_test` (PostgreSQL 16 local, porta 5432; `.env.test` ignorado pelo git; `scitec_dev` não foi tocado), 3 execuções do agente e 2 do orquestrador, todas iguais: 19 arquivos passaram e 1 falhou (20); 148 testes passaram e 12 ignorados (160). Os 9 arquivos comerciais executaram: atomicidade 2, concorrencia 4, fluxo-completo 5, anexos 8, reversao 11, plano-valores 12, reunioes-legado 14, dashboard 11, migration 11 (78 testes). Única falha: `tests/lead-miner/integration/routes.int.test.ts` (12 ignorados após falha no `beforeAll`: busca usuários do seed e `scitec_test` está sem usuários); não é do fluxo comercial; seed não foi rodado por regra do `AGENTS.md`. Nenhum seed nem `prisma migrate reset` foi rodado.
    - _Requirements: 18.3, 18.4, 18.5, 18.7_
  - [-] 12.2 Preparar a entrega
    - Estado (2026-12-11): roteiro manual ESCRITO em `docs/HANDOFF.md`; a parte D foi executada por HTTP (15 passos, pelo agente, 2026-12-11) contra `next dev` + `scitec_test`; A (teclado), B (leitor de tela), C (temas) e a aparência de D seguem PENDENTES por falta de navegador controlável e de leitor de tela (execução pelo dono). `npm run test:int`: 20 arquivos e 160 testes aprovados, 0 ignorados (o item de `tests/lead-miner/integration/routes.int.test.ts` foi resolvido: o teste cria os próprios usuários). Texto de entrega em `docs/PR-ETAPA-10.md` (nenhum commit, push ou PR foi criado). Publicar o PR é decisão do dono; não editar `tasks.meta.json` nem `.config.kiro` manualmente.
    - _Requirements: 16.1, 18.7_

## Notes

- Cada propriedade das Correctness Properties (1 a 24) tem sub-tarefa e arquivo próprios. As Properties 1 a 10, 12 e 13 a 24 rodam offline sobre módulos puros (`gate`, `engine`, `money`, `card-attachment`, `meetings`, `engine-actor`, `commercial-metrics`); a Property 10 também é provada com Postgres na 10.2, e a Property 11 é verificada **só** por teste de integração (10.3), porque exige transação real.
- As decisões do gate e do ciclo comercial ficam em funções puras (`lib/funnel-gate.ts`, `lib/commercial/engine.ts`) para os testes de propriedade rodarem offline. A implementação mantém `lib/commercial/repository.ts` consolidado e as rotas existentes orquestram autenticação/permissões; não criar arquivos `repo-*.ts` nem `service.ts` separados.
- As permissões comerciais ficam em `lib/permissions.ts` (R13.1), e não em `lib/commercial/permissions.ts` como o design citava.
- A integração com Postgres (4.4, 10.1 a 10.7) fica pulada sem `npm run test:int` e exige um banco descartável `*_test`. Nenhuma tarefa aplica migração em banco de desenvolvimento ou produção; a aplicação acontece no deploy, pela pessoa responsável, com a migração **antes** do código novo.
- Regra do grafo: nenhuma tarefa da mesma onda escreve no mesmo arquivo. Sequências forçadas por arquivo compartilhado: `4.1 → 4.2 → 4.3` (`prisma/schema.prisma`, migração, cliente gerado); `3.1 → 3.3` (`lib/funnel-gate.ts` consumido por `lib/funnel-template.ts`); `9.7 → 9.8 → 9.9 → 9.10` (modais e quadro compartilham componentes); `7.2 + 9.7 + 9.9 → 7.13` (a rota antiga só é removida quando nada mais a usa); `6.1 → 6.3/6.4/6.6 → 6.7 → 6.9` (cada repositório importa o anterior); `6.13 → 6.6/6.7` (o `EngineActor` comercial vem de `lib/commercial/engine-actor.ts`, escrito só pela 6.13); `7.24 → 7.25` e `7.26/7.27 → 7.25` (os testes das rotas de reunião só rodam depois de todas elas); `8.4 → 8.5` (`lib/dashboards/*`). `lib/permissions.ts` só é escrito pela 5.1; `lib/commercial/validations.ts` só pela 2.7; `lib/commercial/config.ts` só pela 2.2; arquivos de teste já existentes têm um único dono (3.11, 3.12, 3.13, 7.14, 7.21, 9.13, 9.14, 9.15).
- Tarefas da mesma onda rodam em paralelo na mesma árvore de trabalho: `tsc`, `build` e `npm test` completos dentro de uma tarefa só valem para os arquivos dela; a verificação global autoritativa é a 12.1, que só começa depois de todas as demais. A geração do cliente Prisma (4.3) precisa terminar antes das tarefas que importam os modelos novos (ondas 4 em diante).
- **Dependência D-2 (resolvida):** a tarefa 12.1 da Spec de execução acrescentou `COMMERCIAL_EDITOR` ao contrato, DTO, leitura de eventos e rótulo. A 6.13 desta Spec também foi concluída. A 6.14 testa o autor comercial nesta Spec e não depende do teste complementar 12.2 da execução.
- **Dependência D-1 (resolvida; era fora desta Spec):** `lib/execucao/route-deps.ts` já usa as portas reais: `getExecucaoService` passa `commercialCardValueReader` (`Card.finalNegotiatedValue`) e `commercialProposalPdfReader` (maior `version` de `CardDocumentAttachment` com `purpose = 'PROPOSTA'`), e `getProposalPdfFile` devolve os bytes por `readCurrentProposalPdfFile`. Não há fallback para o `CardAttachment` legado (D-47, D-59). As rotas `POST /api/projects/[id]/complete` e `/cancel` (tarefa 7.4 da execução) existem. Esta Spec continua sem editar `lib/execucao/*`.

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

As decisões D-55 a D-61 resolveram L-1 a L-4. Permanecem L-5 (nome de branch, sem impacto de produto), L-6 (compatibilidade técnica, sem bloqueio) e L-7 (funil misto, resolvida por D-64). Há ainda falhas de teste pendentes de diagnóstico e o estado das tarefas 7.9, 7.11 e 7.12, registrados abaixo.

- **L-1 (resolvida por D-61):** todo evento comercial de fechamento/reversão usa `COMMERCIAL_EDITOR`, mesmo se o autor também for gerente; o rótulo é "Edição comercial do Card" e nenhum relatório novo agrupa por essa capacidade. A tarefa 12.1 da Spec de execução e a tarefa 6.13 desta Spec estão concluídas.
- **L-2 Janelas de registro de reunião: resolvida** pelas decisões D-55 e D-56 (tabela de `meetingWindow` no design).
- **L-3 Limite de versões do diagnóstico: resolvida** pela decisão D-57 (10 MB por documento, um por reunião RD, sem outro limite de quantidade).
- **L-4 (resolvida pelas decisões confirmadas):** anexos legados são ignorados pelo fluxo novo e não contam; Card_Legado_em_Ganho não pode ser movido para fora de GANHO nem por arraste; reunião oculta não satisfaz gates após uma Reabertura; após o Fechamento, substituir/remover documento de reunião é bloqueado e a reunião pode ser ocultada com justificativa; Reabertura e Cancelamento devolvem o plano a rascunho. Esses comportamentos constam dos requisitos, design e tarefas.
- **L-5 Nome da branch.** `etapa-10-fluxo-comercial` é sugestão a confirmar (já registrado em Convenções); não bloqueia nenhuma tarefa de código.
- **L-6 (decisão aprovada):** a reunião registrada (`CardMeeting.scheduledAt`) é a fonte de verdade para o agendamento da primeira RD e para o gate de `REUNIAO_MARCADA` (D-55). Os campos configuráveis antigos `meeting_date`/`meeting_time` permanecem só para compatibilidade com funis existentes e **não são sincronizados** com `CardMeeting`; a conversão de lead continua gravando apenas `meeting_date`, e isso é aceito. Nada a implementar.
- **Destino sem classificação (D-65 e D-66, decididas; sem ponto em aberto).** (1) A Reabertura recusa destino `NAO_CLASSIFICADA` com 422 `UNCLASSIFIED_TARGET_STAGE` antes de qualquer gravação (`reverseCommercialCard`), e `CommercialActions` não oferece essas Etapas e mostra a mensagem do servidor. (2) O bloqueio vale só no fluxo comercial: `isUnclassifiedTargetBlocked(source, target, unitCode)` (`lib/stage-type.ts`) usa `COMMERCIAL_CONFIG.salesUnitCode`; em funil comercial, origem classificada (inclusive `OUTRA`) não vai para `NAO_CLASSIFICADA`; funis operacionais seguem as regras normais, inclusive `OUTRA` para `NAO_CLASSIFICADA`. Cobertura: `tests/commercial/move-unclassified-target.test.ts`, `reopen-unclassified-target.test.ts`, `gate-legacy-meeting-fields.test.ts` e `tests/ui/commercial-actions-reopen.test.tsx`.
- **Conflito de valor do PDF (D-67, decidida e implementada).** Valor sugerido pelo PDF diferente do digitado (inclusive formato ambíguo/inválido, D-18) exige escolha explícita entre manter o digitado e usar o sugerido; o digitado é preservado até a escolha, a sugestão nunca grava e o aviso do `finalPrice` é independente (R8.18).
- **Decisões do lote 2 (D-69 a D-72, decididas e implementadas; lacunas registradas, não resolvidas).** D-69: diagnóstico sem o campo padrão orienta o documento (tarefa 9.8). D-70: extração por IA só em Etapa classificada como RP (7.4). D-71: reuniões da nova negociação depois de Reabrir, reuniões de rodada encerrada preservadas (7.24); lacunas e a alteração aditiva futura `CardMeeting.closingEventId` em `requirements.md`. D-72: `IA_SUGERIDO` só com origem verificada por `suggestionRef` (7.5); lacuna: a prova não amarra pessoa, versão do PDF nem evidência. Nenhuma migração foi criada ou aplicada por essas decisões.
- **Decisões do lote 3 (D-73 a D-76, decididas e implementadas; pendências em `docs/HANDOFF.md`).** D-73: documentos de diagnóstico só em reuniões da rodada atual de Card aberto; 409 `MEETING_DOCUMENT_LOCKED` nos demais casos (6.2, 7.27). D-74: `PERDIDO` para `GANHO` direto é Fechamento validado antes de escrever (3.4, 6.7). D-75: funil comercial misto, origem `NAO_CLASSIFICADA` não pula RD/RP oficiais e vai a `GANHO` classificado por `moveCommercialCard` (confirmado pelo dono: pular RD/RP oficiais é bloqueado; 7.1). D-76: reunião realizada de rodada anterior pode cumprir o requisito, sem poder alterar seus anexos (`tests/commercial/meeting-previous-round-evidence.test.ts`). Contrato `LEGACY_WON_CARD`: mover, reabrir e cancelar 409; ajustar valor 422, com ou sem Evento_Comercial. Nenhuma migração foi criada ou aplicada.
- **L-7 Funil misto (resolvida por D-64).** Na precificação, funil misto sem Etapa RP oficial responde 422 `NO_RP_STAGE` antes de qualquer gravação, mesmo com coluna legada "Proposta"; a busca por nome só vale em funil 100% legado; misto com RP cria na RP (`createdDirectlyInRp = true`). Implementado em `app/api/tools/pricing/route.ts` e `classifyPipe` (`lib/stage-type.ts`); cobertura em `tests/commercial/pricing-create-card.test.ts`.

#### Falhas de teste pendentes de diagnóstico

Observadas no `npm test` completo depois do lote das tarefas 7.9, 7.11 e 7.12. A causa não foi investigada: não se afirma que sejam anteriores ao lote nem que ele as causou. Todas tocam arquivos com alterações locais, sem commit, de navegação ou de projetos.

- `tests/auth/logout-loop.test.tsx`: "ATIVO: carrega perfil e diretório, sem navegar".
- `tests/execucao/projects-list-ui.test.tsx`: "filtra por Status_Geral".
- `tests/navigation/build.test.ts` (3 casos): "presidência vê todas as unidades...", "funciona com unidades de outra EJ" e "ordem dos destinos principais".
- `tests/navigation/sidebar.test.tsx`: "Departamentos e Setores abrem e fecham listas independentes".

#### Estado das tarefas 7.9, 7.11 e 7.12

Situação das tarefas 7.9, 7.11 e 7.12:

- **7.9:** concluída.
- **7.11:** concluída (aviso de divergência R8.10 com a precificação e conflito com o PDF por escolha explícita, D-67; 9.3 também concluída). A regra de D-62 a D-64 (funil classificado ou misto sem RP = 422 `NO_RP_STAGE`; legado inalterado) está na rota e na interface.
- **7.12:** implementada e testada (`POST /api/cards` só recusa `GANHO`, D-63; conversão de lead verificada e fixada por teste). A única pendência é registrar a PT-2 na descrição do commit (`meeting_date` gravada, `meeting_time` não, sem `CardMeeting`; a conversão não sincroniza e isso é aceito, L-6).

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
