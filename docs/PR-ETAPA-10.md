# Texto do PR — Etapa 10 (Fluxo comercial e painel de Negócios)

> Rascunho pronto para colar. **NENHUM PR, commit, push ou branch foi criado.** O trabalho está no diff local da branch `etapa-10-fluxo-comercial` (que já existia), sem commit. Nada foi aplicado em banco de desenvolvimento ou produção.
> Spec: `.kiro/specs/fluxo-comercial-funil-dashboard/`. Estado da entrega: `docs/HANDOFF.md` (bloco "Lote 5").

## ATENÇÃO ANTES DE PUBLICAR

- **Este diff NÃO é só do fluxo comercial.** Contém correções do Lead Miner e de infraestrutura de testes feitas durante a validação com Postgres real: `lib/leads/pipeline.ts` (race em `runBatch`: `if (next >= items.length) return;` após o `await`, com teste offline em `tests/lead-miner-ajustes/pipeline-cancel.test.ts`); `tests/lead-miner/integration/routes.int.test.ts` (agora autossuficiente); ajustes nos testes de integração de `execucao` e `dashboards`; `vitest.config.ts` (`fileParallelism` desligado só com `RUN_DB_TESTS=1`). A rota `app/api/cards/[id]/meetings/[meetingId]/document/route.ts` (versão do documento = max+1 com `FOR UPDATE`) é do fluxo comercial. **Sugestão:** o dono avaliar separar em commits/PRs distintos (`lead-miner`, `infra de testes de integração`, `fluxo comercial`).
- **Há UMA MIGRAÇÃO NOVA além da comercial:** `prisma/migrations/20261211201100_tem_contato_tab_vertical`. Ela **altera uma função de banco já existente** (`CREATE OR REPLACE FUNCTION company_set_tem_contato()`, trigger de `Company.temContato`), trocando o conjunto de brancos para `E' \t\n\r\f\u000b'` (a versão anterior usava `\v`, que em `E'..'` do Postgres vira a letra "v"), e faz backfill com `UPDATE "Company" SET "telefone" = "telefone"`. Migrações antigas não foram editadas.
- **Aplicação:** esta migração e a comercial `20261206034814_fluxo_comercial` foram aplicadas **somente em `scitec_test`**; nenhum banco de desenvolvimento ou produção as aplicou.
- **Ordem de implantação:** migrações antes do código, pela pessoa responsável. O carimbo `20261211201100` precisa de confirmação do dono (o `AGENTS.md` pede a data real do dia, e a pasta aparece depois de `20261206034814_fluxo_comercial`).


## Título sugerido

```
Etapa 10: fluxo comercial (tipos de etapa, reuniões RD/RP, fechamento e reversão, plano de projeto, valores) e painel de Negócios
```

## Resumo

O Card de Negócios passa a seguir um fluxo comercial explícito: etapas com tipo (RD, RP, Ganho, Perdido, Outra, Não classificada), reuniões individuais, PDF da proposta versionado, plano de projeto confirmado pela Diretoria de Projetos, valores com histórico, Fechamento que cria o Projeto de execução na mesma transação, e Reabertura/Cancelamento do ganho. O painel de Negócios ganha indicadores comerciais. Ganho comercial é indicador comercial, **não faturamento**.

## O que mudou, por área

- **Banco:** migração aditiva `20261206034814_fluxo_comercial` (tipo de etapa, `CardMeeting`, `CardDocumentAttachment`, `CommercialEvent`, valores no Card, plano, CHECKs e índices parciais); `20261211201100_tem_contato_tab_vertical` (minerador, ver abaixo). Nenhuma linha existente é alterada; `CardAttachment` fica intacto.
- **Regras (`lib/commercial/`, `lib/stage-type.ts`):** gate de passagem por tipo de etapa, motor de decisão, regras puras de reunião e rodada, valores e divergência, sugestão de plano pela IA.
- **Permissões:** funções comerciais em `lib/permissions.ts` (fechar, ajustar valor, reabrir/cancelar, anexar, reuniões, plano), sempre verificadas no servidor.
- **Rotas:** `move`, `commercial`, reuniões (`meetings`, `hide`, `document`), anexos por finalidade (`attachment/[purpose]`, `extract`), plano do projeto, reabertura/cancelamento, painel; a rota antiga de anexo único foi removida sem apagar dados.
- **Interface:** `PhaseTransitionModal`, `CardDetailModal`, modais de reversão e de ajuste de valor, `ValueComparison`, `CommercialHistory`, `StageTypeClassifier`, reuniões e documentos, plano com mover para cima/baixo, painel comercial.
- **Execução de projetos:** o Fechamento chama `createProjectFromCardPlan` na mesma transação; autoria com capacidade `COMMERCIAL_EDITOR`.
- **Correções achadas pela integração (Lote 5):** versão do documento de diagnóstico (`max(version)+1` com `FOR UPDATE`); `runBatch` do minerador (worker lia `undefined`); trigger de contato tratando `\v`; `fileParallelism` desligado com `RUN_DB_TESTS=1`.

## Decisões D-41 a D-76 (uma linha cada)

- D-41 Reuniões são registros individuais (`CardMeeting`, RD/RP).
- D-42 Documento do diagnóstico: PDF, JPG/JPEG, PNG, WebP por assinatura, até 10 MB.
- D-43 A IA sugere só unidades existentes, com evidência; sem prazo nem tamanho de equipe.
- D-44 Reabertura e Cancelamento devolvem o plano a rascunho.
- D-45 Card legado em Ganho (sem `CLOSED_WON`) não é reaberto, cancelado, ajustado nem movido.
- D-46 `GET /api/cards/[id]/commercial` devolve o histórico comercial e de valores.
- D-47 No máximo 20 versões novas do PDF da proposta; o anexo legado não conta.
- D-48 Reabrir um ganho cancelado limpa `cancelledAt` e preserva o evento de cancelamento.
- D-49 O valor original é informado e confirmado na primeira conclusão da RP e congelado.
- D-50 Nenhuma conversão de valores textuais existentes.
- D-51 Migração aditiva antes do código.
- D-52 Contratos reais com `lib/execucao` (assinaturas).
- D-53 Carimbo da migração posterior a `20261205160857_execucao_projetos`.
- D-54 Permissões só em `lib/permissions.ts`.
- D-55 "Reunião marcada" é o agendamento da primeira reunião RD; `CardMeeting` é a fonte de verdade.
- D-56 Agendar reunião futura não avança a etapa; registrar nunca muda a fase.
- D-57 Um documento de diagnóstico por reunião RD.
- D-58 Depois do Fechamento, reunião só é ocultada (com justificativa e evento), nunca apagada.
- D-59 Anexo legado é dado de teste: intocado, ignorado pelo fluxo novo.
- D-60 Reversão devolve o plano a rascunho (Reabertura e Cancelamento).
- D-61 Autoria do Fechamento/Reversão com capacidade `COMMERCIAL_EDITOR`.
- D-62 Precificação em funil classificado cria o Card na RP; sem RP, 422 `NO_RP_STAGE`.
- D-63 Criação direta só é recusada em etapa `GANHO`; `NAO_CLASSIFICADA` e `PERDIDO` são aceitas.
- D-64 Funil misto sem RP oficial: 422 `NO_RP_STAGE`.
- D-65 Reabertura para etapa sem classificação é recusada (`UNCLASSIFIED_TARGET_STAGE`).
- D-66 O bloqueio de destino sem classificação vale só no fluxo comercial.
- D-67 Conflito de valor do PDF: o valor digitado é preservado e a pessoa escolhe.
- D-68 Códigos de erro mantidos com os nomes do código (`PROJECT_ALREADY_COMPLETED`, `CONCURRENT_MODIFICATION`).
- D-69 Diagnóstico por documento quando não há o campo `diagnostic_conclusions`.
- D-70 Extração por IA só em etapa RP classificada.
- D-71 Regras de reunião depois de Reabrir (rodadas e fronteira por evento).
- D-72 Origem verificada de `IA_SUGERIDO` no plano.
- D-73 Documento de diagnóstico só muda na rodada atual com o Card aberto.
- D-74 `PERDIDO` para `GANHO` é Fechamento e valida tudo antes de gravar.
- D-75 Funil misto: ir direto a `GANHO` pulando RD/RP oficiais é bloqueado (confirmada pelo dono).
- D-76 Reunião de rodada anterior vale como evidência se não estiver oculta.

## Migrações e implantação

Ordem (migração **antes** do código, pela pessoa responsável pelo deploy, com `npx prisma migrate deploy`):

1. `20261205160857_execucao_projetos` (Etapa 9, já existente).
2. `20261206034814_fluxo_comercial` (fluxo comercial).
3. `20261211201100_tem_contato_tab_vertical` (trigger `company_set_tem_contato()` passa a tratar `\t` e `\v` como branco; a migração antiga não foi editada).

Estado: **nada foi aplicado em desenvolvimento ou produção.** As migrações foram exercitadas apenas no banco descartável `scitec_test` local. O carimbo `20261211201100` veio do relógio do agente; o dono deve confirmá-lo contra a regra de data real do `AGENTS.md` antes de qualquer banco compartilhado aplicá-la (depois de aplicada, não renomear). Nenhuma limpeza de dados de teste ou de anexos legados foi feita.

## Como testar

```bash
export PATH=$HOME/.local/bin:$PATH
npx tsc --noEmit
npm test
npm run build
git diff --check
# integração (só contra banco *_test; nunca RUN_DB_TESTS=1 npm test)
createdb scitec_test && cp .env.test.example .env.test   # ajustar TEST_DATABASE_URL
npm run test:int
```

Depois, percorrer o roteiro manual em `docs/HANDOFF.md` ("Roteiro manual da Etapa 10").

## Evidências

- **Offline:** `npx tsc --noEmit` exit 0; `npm test` exit 0 com 370 arquivos passando e 20 ignorados (390), 4.087 testes passando e 160 ignorados (4.247); `npm run build` exit 0; `git diff --check` exit 0.
- **Integração** (`npm run test:int`, PostgreSQL 16 local, `scitec_test`): **20 arquivos e 160 testes aprovados, 0 falhas, 0 ignorados.** Histórico, SUPERADO: 19 arquivos passaram e 1 falhou (20); 148 testes passaram e 12 ignorados (160). Comerciais (executaram, 78 testes): atomicidade 2, concorrencia 4, fluxo-completo 5, anexos 8, reversao 11, plano-valores 12, reunioes-legado 14, dashboard 11, migration 11. Também aprovados: dashboards 14; execucao (repository 13, manager-service 8, migration 7, dashboard 2); lead-miner pipeline 9; lead-miner-enrichment (repository 5, migration 4, reanalysis 3, tem-contato-trigger 5).
- **Provas com Postgres real:** concorrência (exatamente uma Movimentação aplicada, as demais 409 `CONCURRENT_MODIFICATION`, um só `PHASE_CHANGE`); atomicidade do Fechamento (nada persiste na falha; `NO_CONFIRMED_PLAN` → 422; erro inesperado → 500 genérico); ocultar reunião (10 chamadas simultâneas: reunião e bytes do documento intactos, 1 `MEETING_HIDDEN`, 1 `CardActivity`).

## Limitações e o que não foi verificado

- **Verificação manual no navegador: nenhuma** (teclado, leitor de tela, temas, aparência). Existe o roteiro escrito. Em 2026-12-11 o agente executou só o fluxo comercial D1–D15 **por HTTP** contra `next dev` + `scitec_test` com login de desenvolvimento (sem bug novo; ver `docs/HANDOFF.md`, "Roteiro manual escrito × verificação executada"). Passos A, B, C e a aparência de D seguem pendentes para uma pessoa.
- **IA real** (Gemini com chave) não foi exercitada.
- **Item `lead-miner/routes` (RESOLVIDO):** `tests/lead-miner/integration/routes.int.test.ts` agora cria e limpa os próprios usuários, a gerência oficial e o funil em `scitec_test` (prefixo `rtint-<uuid8>`); timeouts de 30 s nos testes 'sem sessão → 401' e 'fora de Negócios → 403'.
- Integração só em PostgreSQL 16 local; não foi rodada em Neon nem com várias instâncias.
- Seed e `prisma migrate reset` não foram rodados por regra do `AGENTS.md`.

## Riscos e decisões do dono

- Confirmar o carimbo da migração `20261211201100` antes de aplicá-la em banco compartilhado.
- Aplicar as migrações antes do código e, no deploy, pela pessoa responsável.
- Avaliar separar o diff em commits/PRs (lead-miner, infra de testes de integração, fluxo comercial).
- Executar e assinar o roteiro manual antes de publicar.
- Decidir se e quando publicar o PR (as PRs anteriores #12 e #13 constam como fechadas/mescladas em `main`; revisar a base).
- Limpeza de dados de teste e anexos legados segue fora do escopo.

## Saldo da Spec

128 subtarefas numeradas, 126 concluídas. Abertas: 7.12 (só registrar a nota PT-2 na descrição do commit, abaixo) e 12.2 (execução manual A/B/C e da aparência de D pelo dono, e decisão de publicar). Pais abertos: 7 (por 7.12) e 12.

## Descrição sugerida do commit

```
Etapa 10: fluxo comercial e painel de Negócios

Tipos de etapa, reuniões RD/RP, PDF da proposta versionado, plano de projeto,
Fechamento com criação do Projeto na mesma transação, Reabertura/Cancelamento,
valores com histórico e painel comercial. Decisões D-41 a D-76 na Spec
fluxo-comercial-funil-dashboard. Migrações aditivas: 20261206034814_fluxo_comercial
e 20261211201100_tem_contato_tab_vertical (aplicar antes do código).

PT-2 (tarefa 7.12): a conversão de lead (app/api/tools/leads/[id]/convert/route.ts)
foi verificada e não foi alterada. Ela grava meeting_date (do corpo meetingDate ou
a data de hoje), não grava meeting_time e não cria CardMeeting. O CardMeeting é a
fonte de verdade da reunião e a conversão não sincroniza meeting_date/meeting_time
(L-6 aprovada). Comportamento fixado por teste em tests/commercial/card-create-no-won.test.ts.

Verificação: tsc, npm test (370 arquivos / 4.087 testes), build e npm run test:int
em scitec_test local (20 arquivos, 160 testes aprovados, 0 ignorados). Sem verificação manual no navegador (fluxo D1–D15 exercitado só por HTTP em 2026-12-11).
```
