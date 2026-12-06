## Etapa 9 — execução de projetos (branch `etapa-9-execucao-projetos`, em andamento)

- Spec: `.kiro/specs/execucao-projetos/` (requisitos D-1 a D-50; `design.md`, "Conflitos e pontos abertos"; `tasks.md`). Registro e decisões: `docs/PLANO-INTEGRACAO.md` seção 4 (bloco "Gerência oficial, cobertura e delegação") e 8.10. Navegação e sino: `docs/DESIGN.md`.
- **Nada foi commitado nem enviado ao remoto por esta documentação.**

### Dependência da Spec do fluxo comercial (BLOQUEIO)

- As portas da tarefa 6.1 (`PlanReader`, `CardValueReader`, `ProposalPdfReader`, em `lib/execucao/ports.ts`) só têm dublês (`tests/execucao/support/fake-ports.ts`). As tabelas `CardProjectPlan`/`CardProjectPlanUnit`, `Card.finalNegotiatedValue` e `CardDocumentAttachment` pertencem à Spec `.kiro/specs/fluxo-comercial-funil-dashboard/` e **não existem**. O ponto em que o Fechamento chama `createProjectFromCardPlan` também é daquela Spec.
- **Leitor real do valor final do Card ausente → tarefa 7.4 (`POST /api/projects/[id]/complete` e `/cancel`) e a conclusão de projeto estão BLOQUEADAS.** Sem ele não há como congelar `completedValue` (D-15, D-34) com dado real.
- `ProposalPdfReader` pode ler o `CardAttachment` atual como solução provisória.

### Pendências técnicas abertas (spec, seção D)

| Id | Assunto | Situação |
|---|---|---|
| P-1 | E-mail: provedor, variável de ambiente, política e conteúdo | **Não decidido pelo dono.** Só existe `NoopEmailSender` (e-mail fica `PENDENTE`; a notificação interna é gravada). Não escreva um remetente concreto nem edite `docs/DEPLOY-VARIAVEIS.md` antes da decisão. Política já fixada: até 5 tentativas, 10 s por tentativa (`lib/execucao/notify.ts`). |
| P-6 | IA sugerir unidades, sequência e prazos a partir do PDF | Aberta. `extractProposalFromPdf` (`lib/proposal-extraction.ts`) só devolve valor, escopo, validade, data de envio e observações. |
| P-7 | Seleção da equipe: diretório de origem, mínimo para iniciar, quantidade real | Aberta. |
| P-8 | Entrega com arquivo (etapa e final): armazenamento, tipos, limite | Aberta (hoje o PDF fica no Postgres; ver Etapa 7). |
| P-11 | Quem recebe o sinal "é necessário designar alguém" com unidade `UNMANAGED` | Aberta. `recipients.ts` não gera destinatário nesse caso. |
| P-14 | Como a interface mostra e persiste o bloqueio por falta de pessoa autorizada | Aberta (a API responde 409 `NO_MANAGER_AVAILABLE`). |

### Testes e migração NÃO executados

- **Testes de integração 3.4 (`tests/execucao/integration/migration.int.test.ts`) e 6.5 (`repository.int.test.ts`) foram escritos e só compilados; os testes 4.10 (`tests/execucao/integration/manager-service.int.test.ts`) e 10.2 (`tests/execucao/integration/dashboard.int.test.ts`) também foram escritos e compilam, e ficam `skipped` sem `TEST_DATABASE_URL`.** Nenhum deles foi executado. (A tarefa 4.10 ainda aparece desmarcada em `tasks.md`.) Exigem `npm run test:int` com `TEST_DATABASE_URL` de banco terminado em `_test` (nunca `RUN_DB_TESTS=1 npm test`, nunca `scitec_dev`/produção).
- **Migração `prisma/migrations/20261205160857_execucao_projetos` não foi aplicada** em nenhum banco (nem em `scitec_test`). Aplicar com `npx prisma migrate deploy` pela pessoa responsável; não rodar seed nem `prisma migrate reset`.
- Verificações globais (11.2) e entrega (11.3) ainda não feitas.

### Lacunas conhecidas (não corrigidas)

- **DTO da Caixa de notificações sem `emailStatus`:** `lib/execucao/inbox.ts` não o expõe, então o aviso "Falha no envio do e-mail" de `NotificationsDrawer` nunca aparece. Quem tem permissão sobre o projeto deveria ver a falha (D-7).
- **Hierarquia inteira em dois pontos:** a seleção de destinatários de notificação (`loadRecipientsSnapshot`) e `/api/me` e `/api/units` usam a carga ampla da hierarquia, contra a regra de carga escopada de D-38. `manager-service.grantDelegation` também usa `loadOrgSnapshot` (`design.md`, item 3).
- **Aviso duplicado ao concluir etapa:** concluir uma etapa pode avisar a mesma pessoa mais de uma vez (eventos `STAGE_COMPLETED` e `STAGE_RELEASED` em `service.ts`). Causa exata não investigada nesta rodada; sem tratamento.
- **`PROJECT_CREATED` fora do serviço:** o evento nasce em `createProjectFromCardPlan`, não em `service.ts`, então a notificação de criação não é ligada pelo serviço (depende do Fechamento da outra Spec).
- **`members` POST/DELETE** leem a hierarquia fora da transação (`design.md`, item 4).
- **D-50** (cobertura e delegação fora dos projetos, 503 `ORG_UNAVAILABLE`): implementado com `withUnitOrg`/`withNegociosOrg`/`withAllUnitsOrg` (`lib/api.ts`, `lib/org/all-units.ts`, `lib/leads/negocios-actor.ts`) em cards, pipes e fields, tasks, requests, tools/leads, lead-miner, audit, users (`/api/users`, `/api/users/[id]`) e dashboards (`/api/dashboards`, `units/[code]`, `members/[userId]`), conferido por grep. Exceções reais: `/api/me` e `GET /api/units` fazem carga ampla da hierarquia (só orientam a interface); as páginas cliente de `app/paineis` usam `/api/me` (via `ProfileContext`) só para orientar a navegação, não como autoridade; `/api/units/[code]/members|manager|delegation`, `/api/users/[id]/hierarchy`, `/api/finance`, `/api/tools/pricing` e `/api/dashboards/execucao` usam `withAuth` e a autorização própria (serviços de gerência ou rotas de projeto), sem esses helpers.
- **Rotas com `stageId` na URL:** as de decisão de sugestão de prazo (`stages/[stageId]/deadline-suggestions/[sid]`) e de encerramento de pendência (`stages/[stageId]/pendencies/[pid]/end`) respondem 404 com corpo `{ error }` (padrão `notFound`) quando a sugestão/pendência não pertence à etapa da URL; a checagem vem antes de qualquer permissão (`lib/execucao/service.ts`, `decideDeadlineSuggestion` e `endClientPendency`).
- Tarefas concluídas: 7.3, 9.1, 9.2, 9.3 e 10.3. Pendente: 7.4 (rotas de conclusão/cancelamento; não existe leitor real do valor final do Card e não se usa valor provisório). 9.4 (ações de etapa e projeto na interface) fica para onda posterior. Ainda sem testes 7.5, 7.6, 9.7.
- `ProjectSummaryDTO` não tem `completedValue`: a página `/projetos/[id]` usa `predictedValue`, já preenchido com o valor congelado quando o projeto está concluído.
- **Continuação após interrupção do Kiro:** a tarefa 12.1 foi implementada sem testes: `EngineCapacity`, `ProjectEventDTO`, a lista de capacidades em `views.ts` e o rótulo da página de detalhe agora aceitam `COMMERCIAL_EDITOR`. A tarefa 12.2 (testes específicos), a validação geral 11.2 e a entrega 11.3 seguem pendentes.

### Decisões do dono ainda pendentes

- E-mail (P-1) e as demais pendências técnicas acima.
- Limpeza dos dados de teste quando a aplicação for declarada pronta para uso real (D-24). Nada foi limpo.

## Reestruturação visual (tema claro/escuro/sistema)
- Guia: `docs/DESIGN.md`. Plano: seção 8.9. Cores só por tokens (`app/globals.css` + `tailwind.config.js`); paleta crua do Tailwind é barrada por `tests/ui/design-guard.test.ts`.
- Tema: `lib/theme.ts` (script do `<head>`), `contexts/ThemeContext.tsx`, `components/ui/ThemeSelector.tsx`. Preferência em `localStorage` (`scitec-theme`).
- Departamentos: classes `dept-neg|adm|gente|midias`. Ação primária: `primary` = roxo da marca (tokens `--brand*`).
- Não verificado: revisão manual em todas as telas com dados reais (o banco de desenvolvimento tinha 1 card e nenhum lead/tarefa) e em navegadores além do Chrome.
# Handoff — SciTec jr. (Minerador de Leads, pós-Etapa 3 + Etapa 4 em arquivos)

> **Etapa 4 (deploy):** branch `etapa-4-deploy` (a partir de `etapa-3-melhorias`), só arquivos e guias; **nada foi implantado**. Resumo e pendências logo abaixo; registro completo em `docs/PLANO-INTEGRACAO.md` 8.5 e texto do PR em `docs/PR-ETAPA-4.md`.

Atualizado ao fim dos ajustes pós-etapa 3 (T1–T6) e das correções da revisão (P1–P5). Leia junto com `docs/PLANO-INTEGRACAO.md` (seção 8.4 e 8.4.1) e `AGENTS.md`.


## Etapa 7 — funil: Diagnóstico, PDF, janela do card (branch `etapa-7-funil-melhorias`)

- Detalhes e decisões: `docs/PLANO-INTEGRACAO.md` seção 8.8. **Aplicar a migração `20261111000000_card_attachments`** (`npx prisma migrate deploy`) antes de usar o anexo.
- Regra do Diagnóstico: `lib/validations.ts` (`evaluateDiagnosticGate`) + `app/api/cards/[id]/move/route.ts`. Anexo: `lib/card-attachment.ts` + `app/api/cards/[id]/attachment/route.ts` + `components/modals/CardAttachmentSection.tsx`.
- **Rodada 2:** regra de movimentação em `lib/funnel-gate.ts`; campos padrão em `lib/funnel-template.ts`. Para funis já existentes, use o botão "Aplicar campos padrão" na página do setor Negócios. A janela de movimentação consulta `PATCH /api/cards/[id]/move` com `dryRun`. Kanban horizontal em `components/kanban/KanbanColumn.tsx`. Detalhes: plano 8.8.1.
- **Rodada 3:** etapas empilhadas na vertical (`KanbanColumn`/`KanbanBoard`); leitura do PDF da proposta por IA em `lib/proposal-extraction.ts` + `app/api/cards/[id]/attachment/extract/route.ts` + `getProposalAiDeps()` (`lib/leads/deps.ts`, modelo `gemini-3.8-flash` ou `GEMINI_MODEL`). Só sugere; nada grava sem a pessoa confirmar. Spec: `.kiro/specs/funil-negocios/`. Plano 8.8.2.
- Não verificado: aparência no navegador (inclusive o funil empilhado com cards reais) e upload real contra o Postgres (testes usam Prisma simulado). Pendente: criação direta de card em fase posterior ao Diagnóstico não passa pela regra (decisão do dono).


## Etapa 6 — revisão de design (branch `etapa-6-design`)

- Guia: `docs/DESIGN.md`. Auditoria: `docs/DESIGN-AUDITORIA.md`. Conferência manual: `docs/DESIGN-CHECKLIST.md`. PR: `docs/PR-ETAPA-6.md`. Plano: seção 8.7.
- Regra: UI nova usa `components/ui` e os tokens; sem emoji como ícone; sem azul sólido como primário. A guarda é `tests/ui/design-guard.test.ts` (lista de exceções documentada).
- **Rodada 2 feita:** menu com rótulos a partir de xl; `PageHeader`/`StatCard`/`EmptyState`/`LoadingState`/`ErrorState` nas telas e nos painéis; modais em `Modal`; controles crus trocados; guarda ampliada.
- **Rodada 3 feita:** menu do perfil com ícones uniformes; "Novo card"/"Nova solicitação" com rótulo a partir de 1024px e "Mais" (Equipe, Painéis) entre 1280 e 1535px; tabelas com largura mínima em contêiner rolável; 15 botões de gradiente trocados por `Button`; rótulos ligados por `htmlFor`/`id` (inclusive dentro de `.map()`); blocos de acesso restrito e fila vazia com `ErrorState`/`EmptyState`.
- **Ainda fora do padrão (de propósito ou por falta de escopo):** `ContatoTabs`, kanban do Gente, badges, `StopRunButton` e `DiscardedLeadsDrawer` (fora do pedido); links estilizados como botão primário (`<Link>` com gradiente: paineis, miner, ferramentas, perfil "Entrar"), botões primários de estado ativo/inativo (abas da navbar) e botões secundários/ghost escritos à mão (só o primário foi migrado); estado "Triagem concluída" do lead-filter; cores de departamento (azul, rosa, âmbar) e o gradiente azul do cartão em `/tools`, que são identidade e estão na lista de exceções do teste de guarda. Conferir tudo no navegador com o checklist.
- **Rodada 4:** `ButtonLink`/`buttonVariants` e botões secundários migrados; "Triagem concluída" em `EmptyState`; restam só os itens de "melhoria futura" do `DESIGN.md`.
- **Rodada 5:** `IconButton`, `danger-ghost`, tons de `Badge`, `ContatoTabs` em `Tabs`, `NavLink` da navbar, `StopRunButton` com `Button` e `Drawer` feitos; pendente só o kanban do Gente (SectorTaskBoard) e gradientes das exceções do guarda.
- **Achados de lógica não alterados:** o campo "Gerente Responsável" (funil de Negócios, fase Ganho) é texto livre (`prisma/seed.ts`); o texto da atividade "Demanda intersetorial ... CONCLUÍDA" é gravado pela API (`app/api/requests/[id]/route.ts`) e não foi trocado para "Solicitação" (formato de dado salvo).


## Etapa 5 — revisão de acesso, dados e painéis (branch `etapa-5-revisao-acesso`)

- Relatório: `docs/AUDITORIA-ACESSO.md` (inventário, achados L-01, A-01, A-04 a A-06, decisões D-01 a D-08). Texto do PR: `docs/PR-ETAPA-5.md`. Plano: seção 8.6.
- **Laço ao deslogar:** cliente e servidor discordavam sobre "estar logado". Ver `contexts/ProfileContext.tsx` (`endSession`) e `app/login/page.tsx`. Não mexa em `middleware.ts` para isso.
- **Testes:** `npm test` roda tudo offline. `tests/auth/` usa o middleware real (precisa de `server.deps.inline: ['next-auth']` no `vitest.config.ts`). `tests/access/matrix.test.ts` lista à mão quem pode o quê (não deriva de `lib/permissions.ts`): ao mudar uma regra, atualize a linha correspondente.
- **Pendente do dono:** decisões D-01 a D-08 (principalmente D-02, diretório de pessoas, e D-06, `/api/health` pública).
- **Não verificado:** navegador real; Postgres real; nenhum teste de integração rodou.

## Etapa 4 — deploy (arquivos prontos, nada implantado)

- **Guias:** `docs/DEPLOY-VARIAVEIS.md`, `docs/DEPLOY-BANCO.md`, `docs/DEPLOY-CLOUD-RUN.md`, `docs/DEPLOY-GUIA-PRESIDENTE.md`. Arquivos: `Dockerfile`, `.dockerignore`, `cloudbuild.yaml`, `cloudrun.service.yaml`, `.github/workflows/ci.yml`, `app/api/health/route.ts`, `lib/env.ts`, `instrumentation*.ts`.
- **Decisões:** imagem `node:24-bookworm-slim`; Prisma `binaryTargets = ["native","debian-openssl-3.0.x"]`; Cloud Run `southamerica-east1`, `max-instances=1`, cobrança por requisição, timeout 300 s; Neon `aws-sa-east-1`; migrações por job separado com URL direta.
- **Pendências que exigem decisão/pessoa:**
  1. **`/api/health` pública** (uma linha em `isPublicPath` do `middleware.ts`): não feita, exige autorização do dono. Hoje responde 401 sem sessão; o Cloud Run usa sonda TCP por isso.
  2. Presidente: projeto GCP na organização, faturamento, alertas, OAuth **Interno**, chaves restritas, segredos (`DEPLOY-GUIA-PRESIDENTE.md`).
  3. Renomear ou não as migrações `20261015`–`20261020` (checklist em `DEPLOY-BANCO.md`); e-mail do site (LGPD).
  4. Rodar `docker build` (Docker não estava instalado), `npm run test:int` em `scitec_test`, e aplicar as migrações `20261019` e `20261020` nos bancos usados.
  5. CODEOWNERS: `.github/` e `prisma/` (binaryTargets) pedem revisão de `@Lauand49` ou `@brinelso`.

## Onde estamos (Etapa 3 e correções)

- Branch de trabalho: `etapa-3-melhorias` (a partir de `etapa-2-paineis`). **Nada foi enviado ao remoto** (sem `git push`) e **o PR ainda não foi aberto**. As PRs das Etapas 0–2 também estão pendentes; o PR desta branch deve ter base `etapa-2-paineis` (retargetar para `main` depois).
- Etapa 3 (spec `.kiro/specs/lead-miner-enrichment/`) concluída. Depois dela, cinco ajustes sem spec, um commit `[kiro] T<n>: ...` cada:

| Tarefa | Resultado | Migração |
|---|---|---|
| T1 Parar mineração | status `CANCELADA`, `POST /runs/[id]/cancel`, botão "Parar" (Minerar e Minerações), aborta a análise em curso | `20261016000000_mining_run_cancelada` |
| T2 Localização em cascata | UF → Cidade (IBGE) → Bairro (OSM), comboboxes, caches em memória, digitação livre como fallback | nenhuma |
| T4 Abas com/sem contato | `Company.temContato` (trigger), `emailOsm`, filtro `contato`, contadores por filtro | `20261017000000_company_tem_contato` |
| T3 Resultados progressivos | polling de 3 s, selo "analisando…", ordem `recentes`, contadores ao vivo, coluna "Contato" | nenhuma |
| T5 Avaliação dos sem contato | Gemini em lote (10), teto 30 por mineração, fallback por regras "sem IA", botão "Avaliar", seção na Ficha | `20261018000000_company_avaliacao` |
| T6 Documentação | `PLANO-INTEGRACAO.md` 8.4.1 e este arquivo | — |
| P1 (correção) Proteção do banco de dev | testes de integração só em `*_test` (`npm run test:int`), trava no seed | — |
| P2 (correção) Parar interrompe a descoberta | `AbortSignal` até Nominatim, Overpass e Google Places | — |
| P3 (correção) Avaliação automática no servidor | disparo único ao concluir, no lote que conclui | `20261019000000_mining_run_avaliacao_iniciada` |
| P4 (correção) Regra de contato única | `temContato()` TS + trigger alinhado | `20261020000000_tem_contato_whitespace` |
| P5 (correção) Documentação | 8.4.1, este arquivo, `docs/PR-ETAPA-3.md` | — |

Detalhes, decisões e limitações de cada uma: `docs/PLANO-INTEGRACAO.md`, seção 8.4.1.

## Como a mineração avança (quem dispara cada etapa)

1. **Criar** (`POST /runs`): o servidor grava a mineração `PENDENTE`. Nada roda em segundo plano: não há worker, fila nem cron.
2. **Descoberta e análise são dirigidas pelo navegador do autor** (`hooks/lead-miner/driveRun.ts`): ele chama `POST /runs/[id]/discover` enquanto `PENDENTE` e `POST /runs/[id]/batch` enquanto `EM_ANDAMENTO`, um passo de até ~55 s por requisição (`maxDuration` 60), com retentativa em falha de rede.
3. **Dentro de cada passo tudo é do servidor**: as consultas a Nominatim/Overpass/Google Places, a análise (site, PageSpeed, CNPJ, IA) e a gravação. O servidor marca a mineração `CONCLUIDA` na requisição de lote que termina o último item.
4. **Sem a aba do autor aberta a mineração para** e retoma quando ele volta (estado no banco); isso NÃO foi reestruturado. "Parar" é um `POST /cancel` de qualquer usuário autorizado.
5. **Avaliação automática dos sem contato (P3)**: é disparada pelo servidor, na mesma requisição de lote que vê `CONCLUIDA` (`lib/leads/auto-evaluation.ts`), uma única vez (marca atômica `MiningRun.avaliacaoIniciadaEm`, migração `20261019000000`). Depende do navegador só na medida em que o lote final depende dele; o botão "Avaliar" continua existindo.

## Onde mora a regra de contato (`temContato`)

Em **dois lugares que devem mudar juntos**: a função SQL `company_set_tem_contato()` (criada em `prisma/migrations/20261017000000_company_tem_contato`, redefinida em `20261020000000_tem_contato_whitespace`, que é a versão vigente) e a função TypeScript pura `temContato()` em `lib/leads/contact.ts`. Mudar a regra = migração NOVA (`CREATE OR REPLACE FUNCTION` + backfill) + função TS + rodar `npm run test:int` (teste `tem-contato-trigger.int.test.ts`, só em `scitec_test`). Nunca editar migração antiga.

## Como validar

```bash
export PATH=$HOME/.local/bin:$PATH
npx prisma migrate deploy      # aplica as migrações novas (aditivas); as 20261019 e 20261020 NÃO foram aplicadas pelo agente
npx prisma generate
npx tsc --noEmit
npm test                       # offline; não usa RUN_DB_TESTS
npm run build
npm run dev                    # http://localhost:3000 (login de testes: joao.vaz@scitecjr.com)
```

Testes novos em `tests/lead-miner-ajustes/` (cancelamento, localidades, cascata do formulário, contato, resultados ao vivo, avaliação). As rotas novas também estão no teste de propriedade `routes-enrichment.p45` (401/403 sem efeitos).

Roteiro manual (Negócios, com `npm run dev`):

1. `/tools/lead-miner`: escolher UF, depois cidade (autocomplete), depois bairro; iniciar uma mineração e clicar em **Parar**.
2. `/tools/lead-miner/leads?runId=<id>` com a mineração rodando: lista atualizando a cada ~3 s, selo "analisando…", contadores ao vivo.
3. Abas **Com contato (N)** / **Sem contato (M)** e exportação CSV / mapa seguindo a aba.
4. Aba Sem contato: botão **Avaliar**; abrir a Ficha de um lead avaliado.

## Variáveis de ambiente

As mesmas do `.env.example`; nenhuma nova. Sem `GEMINI_API_KEY` a avaliação dos sem contato usa regras (rótulo "sem IA"). IBGE e Overpass não exigem chave. Nunca commitar `.env`.

## Pendente / próximos passos

- Abrir o PR de `etapa-3-melhorias` (base `etapa-2-paineis`) e fazer o `git push` quando o usuário autorizar.
- Decisões em aberto com o usuário:
  - e-mail de contato hoje vem só da tag OSM; extrair e-mail do site exige decidir sobre guardar dado pessoal (LGPD);
  - a mineração inteira depende do navegador do autor (ver "Como a mineração avança"); rodar sem ninguém na tela exige worker/cron (Etapa 4). A avaliação automática já é do servidor, mas só dispara quando o lote final chega;
  - se o lote final usar quase todo o orçamento de 60 s, a avaliação automática não tem tempo de chamar a IA e deixa os leads pendentes (não grava regras no lugar): use o botão "Avaliar".
- Etapa 4 (deploy) continua a fazer. Lembretes: limitadores em memória (Nominatim, BrasilAPI) e os caches de cidades/bairros são por instância (Cloud Run com `max-instances=1` ou mover para o banco); a purga do Cache_Google continua oportunista.
- **Migrações com data futura** (`20261015` a `20261020`, contra a regra de data real do `AGENTS.md`): NÃO renomear. Renomear só depois que o dono confirmar que nenhum banco compartilhado as aplicou; renomear uma já aplicada quebra o histórico do Prisma desse banco.
- Rodar `npm run test:int` num `scitec_test` (nada de integração foi executado nestas correções, incluindo o teste novo do trigger) e aplicar `npx prisma migrate deploy` nos bancos que o time usa.
- Limitações em `docs/PLANO-INTEGRACAO.md` 8.4.1 ("Limitações conhecidas e pendências"): aborto em multi-instância depende do fallback no banco, caches/limitadores por processo, e-mail do site (LGPD) sem decisão.
- Texto pronto do PR: `docs/PR-ETAPA-3.md` (o PR não foi aberto).

## Bloqueios

_Nenhum._

## Testes de integração e operações destrutivas

**Regra:** integração só contra `scitec_test`. Comando exato:

```bash
createdb scitec_test                   # uma vez; o nome do banco DEVE terminar em "_test"
cp .env.test.example .env.test         # ajuste TEST_DATABASE_URL (arquivo ignorado pelo git)
npm run test:int                       # = RUN_DB_TESTS=1 vitest run integration/
```

- Os testes usam só `TEST_DATABASE_URL`; sem ela são pulados com mensagem. `tests/setup/integration-env.ts` fixa `DATABASE_URL` nessa URL (ou num destino inalcançável) antes de qualquer módulo carregar o Prisma, então nem `new PrismaClient()` sem argumentos alcança o banco de desenvolvimento.
- `assertTestDatabase(url)` (`tests/support/assert-test-db.ts`) lança erro se o nome do banco não terminar em `_test` ou se a URL não tiver banco. Está no `beforeAll` de todos os testes de integração, em `tests/lead-tools-test.ts` e, via `prisma/seed-guard.ts`, no seed (que aceita `_test` ou `SEED_CONFIRM_DB=<nome>`).
- Histórico: na T1, execuções com `RUN_DB_TESTS=1` e um script de verificação rodaram `deleteMany` no banco de desenvolvimento local (`scitec_dev`), apagando linhas de `Company`, `CompanyAnalysis` e relacionadas. O que havia nelas não foi conferido nem recuperado. A causa era `reanalysis.int.test.ts` (`new PrismaClient()` com o `.env` + `deleteMany()` sem filtro) e o fallback para `DATABASE_URL` nos demais; ambos foram removidos.
- Os testes de integração **não foram executados** nesta rodada de correções (nem contra `scitec_test`). As alterações neles (trava, `migration.int` sem as migrações 16+ no banco intermediário, `reanalysis.int` com `beforeAll`) estão validadas só por `tsc`; rode `npm run test:int` num `scitec_test` antes de confiar nelas.

### Inventário de operações destrutivas (grep de `deleteMany`/`TRUNCATE`/`DROP`/`DELETE FROM`/SQL cru; nada foi executado)

| Local | Operação | Modelos afetados | Proteção |
|---|---|---|---|
| `prisma/seed.ts:9-21` | `deleteMany()` sem filtro | AuditLog, SectorMember, CardActivity, CardFieldValue, Card, Field, Phase, Pipe, CrossDeptRequest, FinancialTransaction, ProspectLead, Task, User | `seed-guard.ts` (`*_test` ou `SEED_CONFIRM_DB`) |
| `tests/lead-miner-enrichment/integration/reanalysis.int.test.ts` (`beforeEach`) | `deleteMany()` sem filtro | CompanyAnalysis, MiningRunCompany, CompanyAlias, GooglePlaceCache, ProspectLead, MiningRun, Company | `assertTestDatabase` + cliente só com `TEST_DATABASE_URL` |
| `tests/lead-miner/integration/db-helpers-repo.ts` (`cleanup`) | `deleteMany` por prefixo/autor | Company, MiningRun, User | idem |
| `tests/lead-miner/integration/routes.int.test.ts` (`afterAll`) | `deleteMany` por ids criados | AuditLog, Card, ProspectLead, MiningRun, Company | idem |
| `tests/lead-miner-enrichment/integration/repository-enrichment.int.test.ts` (`afterAll`) | `deleteMany` por mês/prefixo/autor | ApiUsage, Company, MiningRun, User | idem |
| `tests/dashboards/integration/dashboards.int.test.ts` (`afterAll`) | `deleteMany` por ids criados; `UPDATE "Task"` por ids (SQL cru) | Task, CrossDeptRequest, ProspectLead, Card, Pipe, AuditLog, User | idem |
| `tests/lead-miner-enrichment/integration/migration.int.test.ts` | `CREATE DATABASE`/`DROP DATABASE … WITH (FORCE)` do banco descartável `lmint_mig_*_test`; `INSERT`/`DELETE FROM "CompanyAnalysis"` nele | banco descartável inteiro | nome do servidor e do descartável passam por `assertTestDatabase` |
| `tests/lead-tools-test.ts` | `deleteMany`/`delete` do que o script criou | CardActivity, Card, ProspectLead | `assertTestDatabase` (só `TEST_DATABASE_URL`) |
| `lib/leads/repository.ts:512,517`, `lib/leads/google-cache.ts:143` | código da aplicação (poda de redes do Google; purga do cache) | MiningRunCompany, Company (órfãs), GooglePlaceCache | escopo por mineração/expiração; não é teste |
| `tests/lead-miner-ajustes/cancel*.test.ts`, `tests/lead-miner-enrichment/pipeline-sources.test.ts`, `support/fake-prisma-cache.ts` | `deleteMany` em **fakes** em memória | — | não tocam banco |

Sem `TRUNCATE`, `DROP TABLE`, `prisma migrate reset` ou `db push` em `scripts/` (`generate-test-sheet.js`, `remove-bg.js` não usam banco), `package.json` ou `tests/`.
