# Etapa 12 — Área de análise em /paineis (2026-12-14)
Este bloco é o estado mais recente. Spec: `.kiro/specs/paineis-analise/`. Branch `etapa-12-redesign-paineis` (a partir de `11beef08`, topo da `etapa-10-fluxo-comercial`). Sem migração e sem campo novo no schema. PR aberto com base `etapa-10-fluxo-comercial` (PR #16 ainda aberto): **depois do merge do #16, trocar a base do PR para `main`.** `scitec_dev` e `DATABASE_URL` não foram tocados; nenhum seed nem `prisma migrate reset` foi rodado.

## Resumo da Etapa 12 (Lotes 1 a 3)
- `/paineis` virou a área de análise com três visões: **Geral**, **Negócios** e **Projetos**; o antigo hub foi para `/paineis/diretorio`. Período 7/30/90 dias ou personalizado, comparação com o período anterior (só em indicadores "No período"), filtros com chips, estado na URL, lista do recorte (`DrillDownPanel`) e rótulo de escopo ("Situação atual" ou "No período") em todo indicador.
- **Gráficos sem biblioteca** (decisão R6.7, detalhada no Lote 2 abaixo): cinco componentes HTML/SVG em `components/charts/`, com valor em texto, tabela equivalente só para leitor de tela, teclado e padrão além da cor. Reavaliar uma biblioteca só se surgirem eixos, zoom ou tooltips.
- Guia visual: seção "Área de análise" em `docs/DESIGN.md`.

## Lote 4 (refinamento dos gráficos, tarefas 4.1 a 4.5; Spec `paineis-analise`, R8)
Commits `189418c` (T4.0, spec) a `T4.5`. Sem migração, sem campo novo, sem dependência nova.
- **Componentes novos** (`components/charts/`): `ChartFrame` (título, escopo, total principal, "Ver dados" com retorno do foco ao botão, Esc fecha), `ColumnChart` (colunas simples, eixo inteiro desde zero via `niceIntegerTicks`, valor acima de toda coluna positiva, sem rolagem), `HorizontalBars` (nome completo à esquerda, valor à direita; no celular o nome fica acima da barra, sem truncar), `PairedBars` (no prazo × atrasadas por setor), `CounterStrip` (faixa de contadores) e `GroupedColumns` com totais no cabeçalho e seletor de série abaixo de 640 px (mesma escala nas três séries). Padrões por métrica estão em `docs/DESIGN.md`.
- **Geral e Projetos:** "Atenção agora" com seis itens e "Ver todos"; "Entregas por período" em colunas com "N entregas no período" visível sem mouse; comparação com os dois intervalos.
- **Negócios:** "Cards por etapa" com bloco "Desfechos" (Ganho e Perdido) e destaque da etapa aberta; origem e responsável em barras horizontais; conversão como "20% · 3 de 15 cards" (numerador e denominador).
- **Rótulo "Próximos 7 dias" e regra KPI × faixa:** a faixa "Próximos 7 dias" começa **amanhã** (quem vence hoje fica em "Hoje"). O KPI "Vencem em até 7 dias" soma **Hoje + Próximos 7 dias** e não inclui atrasados (na demo 1 + 1 = 2). A nota está escrita na tela, abaixo de "Próximos vencimentos".
- **Correções da T4.5 (achadas na validação no navegador, com teste offline):** (1) "Pular para o conteúdo" não era o primeiro Tab: a barra lateral (AppShell) vem antes do layout de `/paineis`; o link foi para o `AppShell` (só em `/paineis`, alvo `#conteudo`), teste `tests/navigation/skip-link.test.tsx`; (2) em 360 px as cinco semanas de 30 dias de Negócios rolavam dentro do gráfico e cortavam o último rótulo ("13/1"): `GROUP_W_NARROW` 56 → 48 e rótulo com `px-1`; (3) `HorizontalBars` truncava nomes em duas linhas com reticências, e "[DEMO] Assessor de…" ficava ambíguo: sem truncar e com a barra abaixo do nome no celular. Testes em `tests/charts/chart-base.test.tsx`. A observação 3 da conferência T3.3 (sem "pular para o conteúdo") está superada.
- **Capturas antes e depois** (`/tmp/demo-shots/etapa12-lote4/{antes,depois}/`, 55 PNGs + `_log.txt` cada; não commitadas): "antes" do commit `98ec779` (worktree, porta 3200), "depois" do HEAD (porta 3100), ambos em `scitec_test` (`current_database()` = `scitec_test`), Presidente demo, mesmos período e filtros. Geral e Projetos 30 e 90 dias, Negócios 30 dias; desktop 1440, celular 390 e 360; claro e escuro; mais o recorte "entregas-zoom-*" do gráfico de entregas. Entregas na demo: 30 dias = 1 entrega, valor 1 em 06/12 visível sem mouse; 90 dias = 5 entregas e colunas 1 + 2 + 1 + 1 = 5 (o "antes" tinha o total só no texto de apoio e zeros impressos em todas as semanas).
- **Validação no navegador** (`resultado-teclado.txt`, `resultado-validacao.txt` na mesma pasta): sem rolagem horizontal da página em 360, 390 e 1440 (30 casos por lado); Tab, Enter, Espaço e Esc; foco volta ao "Ver dados" e ao elemento que abriu o detalhe; nenhum dos 45 primeiros Tabs sem anel de foco; período sem entregas ("0 entregas no período", eixo 0 a 2); intervalo personalizado; Negócios com todos os valores zero (conversão "Indisponível" com o motivo, "Nenhum lead no período"); seletor de série no celular (Propostas, Ganhos, Perdas, `aria-pressed`, mesma escala); legenda com texto, sem depender de cor; Assessor de Mídias em Projetos: "4 itens que você não tem permissão de detalhar. Eles contam no total, mas não aparecem na lista."
- **Resultados (HEAD do T4.5):** `npx tsc --noEmit` ok; `npm test` 4347 passaram, 182 pulados (4343 do HEAD anterior + 4 testes novos), 0 falhas; `npm run test:int` 182 aprovados (23 arquivos); `npm run build` ok; `npm run demo:verify` 830/830 e 102 da Etapa 11.
- **Observações:** (a) no 90 dias de Negócios, em 360 e 390 px, as 13 semanas rolam dentro do gráfico (por projeto, a página não rola); (b) uma primeira execução de `test:int` falhou em dois arquivos (dashboards e lead-miner routes) e não se repetiu em duas execuções seguintes (suspeita de concorrência com servidores `next dev` que estavam ligados ao mesmo banco); (c) `test:int` apaga linhas da demo no `scitec_test`: depois dele rode `npm run demo:fixtures` (idempotente) antes de `demo:verify`, senão a contagem cai para 827; (d) `DonutChart`, `LineSeries`, `StackedBars` e `DeadlineTimeline` ficaram sem uso nas telas (só em testes); não foram removidos; (e) leitor de tela real continua não testado.
## Resultados da rodada final (T3.4, HEAD `fd1a1f0` + commit do HANDOFF)
- `npx tsc --noEmit`: exit 0.
- `npm test`: exit 0; 388 arquivos aprovados e 23 pulados (411); 4.311 testes aprovados e 177 pulados (4.488); 0 falhas.
- `npm run build`: exit 0.
- `npm run demo:fixtures:clean` antes da integração: nenhum registro da demonstração restou.
- `npm run test:int` (só `scitec_test`): 23 arquivos e 177 testes aprovados, 0 falhas, 0 pulados.
- `npm run demo:fixtures` e `npm run demo:verify`: exit 0; **102 indicadores da Etapa 11 e 830/830 indicadores da Etapa 12 batem** com SQL independente (5 personas; tabela em `/tmp/demo-verify-etapa12.txt`, fora do Git).

## Conferência manual (T3.3)
Capturas em `/tmp/demo-shots/etapa12/` (**53 arquivos, PNGs e notas, não commitados**): Geral, Negócios e Projetos em desktop 1440 px e celular 390 px, temas claro e escuro, com e sem lista aberta; uma captura por perfil (`perfil-*`); filtros recarregados; parâmetro inválido; teclado. Notas: `resultado-capturas.txt` (sem rolagem horizontal em 1440, 390 e 360 px), `resultado-filtros.txt`, `resultado-perfis.txt`, `resultado-teclado.txt`, `prova-banco.txt`, `sql-projetos-status.txt`. Teclado: Tab alcança os elementos do gráfico, setas navegam, Enter e Espaço abrem a lista, Esc e "Voltar" fecham, o foco volta ao elemento de origem, sem elemento focado sem anel visível. A T3.3 também corrigiu o plural "1 projetos" nas descrições de Projetos.

## Observações da conferência (pendências de baixo risco, não corrigidas)
1. **Espaço vazio em "Próximos vencimentos"** (Geral e Projetos): quando há poucos vencimentos, o cartão fica mais alto que o conteúdo e sobra espaço em branco ao lado do gráfico vizinho.
2. **Seletor de período em acesso negado:** na tela "Sem acesso" de Negócios (403) o seletor de período ainda aparece; não faz nada útil. Só cosmético, nenhum dado é exibido.
3. **Sem "pular para o conteúdo":** a barra lateral e a `PanelNav` vêm antes do conteúdo, e não há link de salto. Hoje o teclado atravessa o menu inteiro (cerca de 41 a 48 Tabs até o primeiro gráfico).
4. **Leitor de tela real (VoiceOver/NVDA) não testado.** Só verificamos a estrutura: tabelas equivalentes presentes (3 a 4 por visão), rótulos e ordem de foco. Como na Etapa 11, o leitor pode ler a lista das barras e depois a tabela (conteúdo repetido).
## O que o Lote 1 entregou
- **Rotas:** `/paineis` = Geral; `/paineis/negocios`; `/paineis/projetos`; `/paineis/diretorio` (antigo hub, com a Visão da Presidência de antes). `/paineis/unidades/[code]` e `/paineis/membros/[userId]` seguem. `app/paineis/layout.tsx` agora monta a barra superior e o `PanelNav`; o `DashboardShell` deixou de renderizar a barra.
- **APIs:** `GET /api/paineis/{geral,negocios,projetos}` (`lib/paineis/*`). Cada indicador traz `scope` `ATUAL` ou `PERIODO`. Parâmetros inválidos → 400; Negócios sem acesso → 403 (decidido antes de ler os parâmetros); hierarquia indisponível → 503 para todos que dependem dela, inclusive Presidência em Geral e Projetos.
- **Período e filtros:** `lib/paineis/params.ts` (parser e serialização) e `analysisWindow` em `lib/dashboards/period.ts` (7d, 30d, 90d, `custom` com `de`/`ate`, no máximo 366 dias, `comparar=1`). Os presets terminam hoje e cobrem N dias inteiros em America/Sao_Paulo; o período anterior tem os mesmos dias e termina um milissegundo antes do início do atual. `parsePeriodo`/`periodWindow` (usados pelos painéis antigos, com "tudo") não mudaram.
- **Filtros ainda não alteram números.** O Lote 1 só valida e devolve `filters` com `appliedFilters: []`; o Agregador único com filtros é do Lote 2 (tarefa 2.2).
## Matriz de acesso (decidida no servidor por `lib/permissions.ts`)
| Perfil | Geral | Negócios | Projetos |
|---|---|---|---|
| Presidência, Vice | tudo, com resumo comercial | sim | agregados e detalhe de todos |
| Gerente e assessor de Negócios | agregados, resumo comercial, propostas e reuniões | sim | agregados; detalhe só dos projetos de que participa |
| Titular da Diretoria de Projetos | agregados, sem comercial | 403 | agregados e detalhe de todos |
| Demais membros ativos (Gente, Mídias, AdmJurFin, sem vínculo) | agregados e tarefas próprias; a chave `commercial` não existe | 403 | agregados; detalhe só dos projetos de que participa |
| Pendente, inativo, sem sessão | 403, 403, 401 | idem | idem |
## Pontos de decisão do dono
- **DIREX.** Não existe papel DIREX no código nem no schema (papéis semeados: PRESIDENCIA e VICE_PRESIDENCIA com `globalRole`; DIRETORIA_PROJETOS e DIRETORIA_COMERCIAL, esta sem permissão). Nada foi ampliado: a Visão Negócios é de membros de Negócios, Presidência e Vice. Para incluir a DIREX, diga quem é (por exemplo titulares de DIRETORIA_PROJETOS e DIRETORIA_COMERCIAL, ou um papel novo).
- **Filtro "responsável" em Projetos.** O schema não tem responsável do projeto. O único vínculo confiável é a equipe da etapa (`ProjectStageMember`, o mesmo usado por `canViewProjectDetail`). O parser aceita `resp` em Projetos com esse significado ("pessoa na equipe de alguma etapa"); a tela deve rotulá-lo assim, não como "responsável" (Lote 2).
- **Diretoria de Projetos e o plano comercial** continua pendente (bloco da Etapa 11): a Diretoria vê os agregados de Projetos e o detalhe de todo projeto, mas recebe 403 em Negócios e não abre o Card do funil; decidir se ganha leitura do Card/plano ou um atalho. A Etapa 12 não alterou isso.
## Limites do Lote 1 (superados em parte pelos Lotes 2 e 3 abaixo)
- Os indicadores de projetos usam só os projetos abertos para "ativos", "atrasados" e prazos; "entregues" conta `CONCLUIDO` com `completedAt` na janela. Nenhum gráfico novo: prazos e situação aparecem como cartões; os gráficos são do Lote 2.
- `detail` em Projetos (etapas atrasadas, pendências, valor concluído) só existe para quem vê detalhe de algum projeto; para os demais vale `null`.
- A demonstração `[DEMO]` foi limpa com `npm run demo:fixtures:clean` antes de `npm run test:int`; recarregue com `npm run demo:fixtures` se precisar dela.
## Lote 2 (tarefas 2.1 a 2.3): gráficos, agregadores e rotas de detalhe
**Decisão sobre biblioteca de gráficos (R6.7): nenhuma.** Os cinco gráficos novos são HTML/SVG próprios em `components/charts/` (`GroupedColumns`, `StackedBars`, `LineSeries`, `DonutChart`, `DeadlineTimeline`, com `chart-kit.tsx` de apoio). Motivo: as formas são simples; valor em texto, tabela `sr-only` (dentro de um `div`, lição da Etapa 11), teclado e tema ficam sob nosso controle; nenhuma dependência, nenhum problema de SSR e de tokens. Cada série tem cor de token (`chart-1` a `chart-6` ou `danger`) E padrão `<pattern>` SVG diferente (sólido, listras, pontos, grade...), então não depende de cor. Reavaliar se surgirem eixos, zoom ou tooltips.
- **Agregadores puros** (`lib/paineis/negocios-aggregate.ts`, `projetos-aggregate.ts`, `buckets.ts`): cada gráfico tem UMA função de itens; gráfico, total e lista agrupam/contam os mesmos itens (Property 1). Situação atual não recebe janela (Property 2). Repositórios server-only: `negocios-repository.ts` (cards, etapas e leads com as colunas mínimas, sem valores nem contatos; eventos vêm de `loadCommercialAggregates`) e `projetos-repository.ts` (abertos por `loadOpenProjectsForPanels`; encerrados com colunas mínimas).
- **Séries de Negócios** seguem `commercial-metrics` (`pickInstantByCard`, exportado para isso): propostas = primeira conclusão da RP sem saída para PERDIDO; ganhos = Primeiro_Fechamento de Ganho_Vigente; perdas = LOST mais recente de card em PERDIDO. Sem filtros, os totais são iguais a `calculateCommercialMetrics` (conferido por property test). Buckets: semanas de 7 dias a partir de `de`, ou meses do calendário (primeiro/último cortados pelo período); bucket sem evento vale 0.
- **Pipeline** (Situação atual) não conta card cancelado e não recebe janela. **Propostas em aberto** do topo agora saem do agregador (cards em etapa RP, sem cancelados); sem filtros coincide com `proposalsOpenNow`.
- **Origem do lead: parcial.** `ProspectLead` não tem campo de origem. O único vínculo existente é `companyId` → `Company.fonte` (GOOGLE, OSM, MISTA, do minerador); o card herda a origem do lead cujo `pipeCardId` é o dele. Leads sem empresa minerada (planilha) ficam em "Sem origem registrada". Se NENHUM lead tem origem, `leadsByOrigin` é `null` e `unavailable.leadsByOrigin` explica. O filtro `origem` aceita GOOGLE, OSM, MISTA e SEM_ORIGEM. Volume de leads: criados no período, exceto status RAW (planilha ainda não triada).
- **Responsável dos leads:** `ProspectLead.assignedTo` (null → "Sem responsável"). Filtros `resp` e `origem` valem para leads; `etapa` não se aplica a leads.
- **Conversão** só existe como coorte: cards criados no período que hoje estão em Ganho_Vigente ÷ cards criados no período (mesmos filtros). A resposta traz coorte, datas, numerador e denominador; sem card criado no período é `null` com o motivo em `unavailable.conversion`.
- **Filtros de Projetos:** `setor` (projeto: tem etapa da unidade; etapa: unidade executora), `situacao` (status geral), `prazo` (grupo do projeto aberto; encerrados não têm grupo e saem), `etapas` (**novo parâmetro**: `no_prazo` ou `atrasada`, situação da ETAPA ativa, vindo da barra empilhada) e `resp` (pessoa na equipe de alguma etapa, **não** responsável do projeto). `resp` só casa com projeto cujo detalhe a pessoa vê, para o filtro não revelar quem está em projeto restrito. Entregas usam semanas até 98 dias e meses acima disso (`autoAgrupar`). `statusCounts` e `detail` seguem sem filtro.
- **Rotas novas:** `GET /api/paineis/negocios/cards` (403 antes de ler parâmetros; id, título, etapa, responsável, `serie`, `at`, link `/pipe?openCard=<id>`) e `GET /api/paineis/projetos/lista?alvo=etapas|prazo|status|entregas[&bucket=AAAA-MM-DD]` (itens só de projetos com `canViewProjectDetail`; `total` e `hiddenCount` contam o recorte inteiro). `/api/paineis/negocios` e `/projetos` devolvem os gráficos (`groupedSeries`, `pipelineByPhase`, `leadsByOrigin`, `leadsByAssignee`, `conversion`, `unavailable`, `filterOptions`; `charts`, `filterOptions`) e `appliedFilters` reais.
- **Limites:** (as telas passaram a usar os componentes na tarefa 2.4, já entregue.) `filterOptions` de Projetos não lista pessoas (resp) porque o nome da equipe de projeto restrito não pode vazar. A leitura de cards, leads e projetos encerrados traz todas as linhas das colunas mínimas (sem paginação): aceitável para o volume de uma EJ, a revisar se crescer.
- **Verificação (Lote 2 parcial):** consultas dos repositórios executadas uma vez em `scitec_test` (teste descartável, não commitado). Testes de integração dedicados ficam na tarefa 2.5.
---
# Etapa 11 — Home, gráficos e demonstração (2026-12-13)
Este bloco é o estado mais recente. Spec: `.kiro/specs/home-paineis-demo/`. Nenhum push nem PR foi feito; `tasks.meta.json` não foi editado; nenhum seed nem `prisma migrate reset` foi rodado; `scitec_dev` e `DATABASE_URL` não foram tocados. Sem migração e sem alteração de schema nesta etapa.

## Branch e commits
Branch `etapa-11-home-paineis`, a partir de `cc15836`. Commits (`git log --oneline cc15836..HEAD`, do mais antigo ao mais novo):
- `0d0f53a` T1.1-T1.3: cards ativos e próximas reuniões da Home (puros) com Properties 2 e 3
- `477b4d6` T1.4-T1.5: `GET /api/home` com métricas comerciais oficiais e escopo por permissões; Property 1
- `0b49e89` T1.6-T1.7: Home sobre `/api/home` (indicadores, ações, estados) e testes de acesso e de componente
- `8fd281b` T1.8: integração da Home (comercial igual ao painel, cards ativos, regra legada e escopo)
- `a585df2` T1.x: spec com o Lote 1 marcado
- `eebe77e` T2.1: `BarChart` e `WeeklySeries` (valor em texto, tabela sr-only, rótulo de escopo, tokens, 360 px)
- `1cbd1b2` T2.2-T2.3: série semanal de ganhos (`wonSeries`) no painel de Negócios; Property 4
- `7eae5b7` T2.4: gráficos em `PipePhases`, `LeadsSummary` e `CommercialSummary`
- `26601c3` T2.5: painel de execução com projetos por situação em gráfico e pendências do cliente abertas
- `8ed83f9` T2.6: Visão da Presidência em `/paineis` (comercial e execução, mesmo período)
- `ece90a0` T2.7: integração das pendências do cliente em `scitec_test`
- `c5c4882` T3.1: fixtures da demonstração (`scripts/demo`, `demo:fixtures`, `demo:fixtures:clean`)
- `52e6b37` T3.2: conferência da demonstração (serviço × SQL, 102 indicadores)
- `cf9f682` T3.3: tabela sr-only dos gráficos dentro de um `div` sr-only (a `<table>` alargava a página para 495 px no celular de 390 px)
- `926e7ef` T3.3: funil da demonstração com o campo `final_value` na etapa Ganho
- commits `[kiro] T3.4: ...` deste bloco (desempate da ordem de eventos no teste de integração; HANDOFF, roteiro do piloto e `tasks.md`)

## O que mudou, por lote
- **Home sobre `/api/home`** (`app/api/home/route.ts`, `lib/home/*`, `components/home/HomeOverview.tsx`, `app/page.tsx`): indicadores comerciais calculados pelas mesmas regras oficiais do painel de Negócios (`lib/home/commercial.ts`), cards ativos e próximas reuniões (funções puras), ações e estados de carregamento/erro, escopo pelas permissões do servidor (`lib/permissions.ts`), não pela interface.
- **Gráficos** (`components/charts/BarChart.tsx`, `WeeklySeries.tsx`, `ChartScope.tsx`): sem biblioteca; cada barra traz o valor em texto, há tabela equivalente só para leitor de tela e rótulo de escopo; só tokens do Tailwind; funcionam em 360 px. Usados em `PipePhases`, `LeadsSummary`, `CommercialSummary` e no painel de execução.
- **Série semanal** (`lib/dashboards/commercial-series.ts`, `wonSeries` em `lib/dashboards/service.ts`): ganhos por semana no painel de Negócios; quando omitida, o painel diz o motivo.
- **Pendências do cliente** (`lib/execucao/dashboard.ts`, `components/execucao/ExecutionDashboardSection.tsx`): projetos por situação em gráfico e lista de pendências do cliente abertas.
- **Visão da Presidência** (`app/paineis/page.tsx`): comercial e execução no mesmo período, só para quem tem o escopo.
- **Demonstração** (`scripts/demo/`): `fixtures.ts`, `clean.ts`, `verify.ts`, `env.ts`, `lib.ts`; só `TEST_DATABASE_URL` de banco `*_test` (`assertTestDatabase`), idempotente, prefixo `[DEMO]`.
- Ajustes de apoio: `lib/request-visibility.ts` e `app/api/requests/route.ts` (visibilidade de solicitações reaproveitada pela Home), `lib/funnel-gate.ts` (exporta `stageEffectiveKind`, tipo efetivo da etapa usado pelo gate e pela Home).

## Decisões
- **Sem biblioteca de gráficos.** Barras em HTML/CSS com tokens; menos peso e controle de acessibilidade e tema.
- **Série semanal só com período com início** (7/30/90 dias). Em "todo o período" a série é omitida com o motivo na tela.
- **Seção de projetos com falha isolada.** Se a parte de execução falhar, a Home responde com `projectsUnavailable` e mostra o restante; o comercial não cai junto.
- **"Propostas em aberto" × "lista de propostas pendentes" podem diferir.** O indicador do painel conta Cards na etapa RP **classificada** do funil de Negócios. A lista da Home usa o tipo efetivo RP em **qualquer** unidade visível ao usuário. Números diferentes entre os dois não são erro.

## Resultados da verificação (2026-12-13)
- `npx tsc --noEmit`: exit 0.
- `npm test`: exit 0; 380 arquivos aprovados e 22 pulados (402); 4.137 testes aprovados e 165 pulados (4.302); 0 falhas.
- `npm run build`: exit 0.
- `npm run demo:fixtures:clean`: exit 0, nenhum registro da demonstração restou.
- `npm run test:int` (só `scitec_test`): 1ª rodada com 1 falha em `tests/execucao/integration/repository.int.test.ts` ("é idempotente por Card…"): os eventos `PROJECT_CREATED` e `STAGE_RELEASED` são gravados com o mesmo `createdAt` e a ordem vinha do uuid. **Classe: teste instável (não é desta etapa).** Correção: a consulta do teste desempata por `type` depois de `createdAt` (asserções não relaxadas). 2ª rodada: **22 arquivos e 165 testes aprovados, 0 falhas, 0 pulados.** Observação: a linha do tempo do produto também ordena só por `createdAt`; eventos da mesma operação podem aparecer em ordem variável (cosmético, não corrigido).
- `npm run demo:fixtures` e `npm run demo:verify`: exit 0; **"Todos os 102 indicadores batem"** (100%). Saída em `/tmp/demo-verify-final.txt` (fora do Git).

## Conferência visual (T3.3)
Capturas em `/tmp/demo-shots/` (**não commitadas**): `a-home-presidente-desktop-claro.png`, `a2-home-gerente-negocios-desktop.png`, `b-home-presidente-desktop-escuro.png`, `c-home-presidente-celular-390.png`, `d-painel-negocios-presidente-desktop.png`, `d2-painel-negocios-gerente-desktop.png`, `e-painel-negocios-celular-390.png`, `f-projetos-presidente-desktop.png`, `f2-projetos-gerente-negocios-desktop.png`, `f3-projetos-diretoria-desktop.png`, `fluxo-1-janela-transicao-pendencias.png`, `fluxo-2-janela-fechamento-pendencias.png`, `fluxo-3-confirmacao-fechamento.png`, `fluxo-4-projetos-lista-diretoria.png`, `fluxo-5-projeto-criado-detalhe-diretoria.png`, `fluxo-6-projeto-detalhe-gerente-negocios.png`, `fluxo-7-home-presidente-apos-fechamento.png`, `fluxo-8-painel-negocios-apos-fechamento.png`, `g-paineis-visao-presidencia-desktop.png`, `h-home-assessor-midias-desktop.png`, `h2-painel-negocios-negado-assessor-midias.png`. Notas de apoio na mesma pasta: `teclado-home-painel.txt`, `teclado-modal.txt`, `prova-banco.txt`, `demo-verify-apos-fluxo.txt`, `sql-antes-do-fluxo.json`, `extract.json`.

## Como carregar, conferir e limpar a demonstração
```bash
npm run demo:fixtures        # carrega/atualiza os registros [DEMO] em scitec_test (idempotente)
npm run demo:verify          # compara os indicadores do serviço com SQL direto; deve terminar em "Todos os N indicadores batem"
npm run demo:fixtures:clean  # apaga só os registros [DEMO] e confere que nada restou
```
Os três usam só `TEST_DATABASE_URL` (de `.env.test`) e recusam banco que não termine em `_test`.
**Atenção:** a demonstração nomeia gerentes oficiais (`UnitManagerAssignment`) que conflitam com os testes de integração. **Rode `npm run demo:fixtures:clean` antes de `npm run test:int`** e recarregue a demonstração depois, se precisar.

## Pendências de validação
1. **Diretoria de Projetos não abre o Card do funil de Negócios pela interface.** No fluxo da conferência, o plano foi confirmado pela API, de dentro da sessão dela. Decisão de produto pendente: dar à Diretoria acesso de leitura ao Card (ou um atalho a partir do plano) ou manter assim.
2. **Leitor de tela real (VoiceOver/NVDA) não executado.** A tabela sr-only faz o leitor ler a lista das barras e também a tabela (conteúdo repetido); avaliar com leitor real.
3. **Bug antigo, fora do escopo:** CSV UTF-8 sem BOM na Triagem Rápida quebra os acentos.
4. No celular, títulos longos ficam truncados com reticências.
5. Campos nativos de data/hora sem contorno de foco nas subpartes, no Chrome.
6. Migrações `20261206034814_fluxo_comercial` e `20261211201100_tem_contato_tab_vertical` só aplicadas em `scitec_test`; o carimbo da segunda ainda precisa da confirmação do dono (ver bloco da Etapa 10 abaixo).
7. `prisma/seed-demo.ts` (pré-existente, sem commit, autor não identificado) lê `DATABASE_URL` e é seed: **não foi usado** nem commitado, assim como a linha `db:seed:demo` do `package.json`.

Roteiro do piloto: `docs/PILOTO-NEGOCIOS-PROJETOS.md`.

# Etapa 10 — Lote 5: integração executada em `scitec_test` (2026-12-11)

Este bloco é o estado mais recente. Onde os blocos abaixo dizem que a integração "não foi executada", vale este bloco. Nenhum commit, branch, push ou PR foi criado; o diff local foi preservado; `tasks.meta.json` não foi editado; nenhum seed nem `prisma migrate reset` foi rodado. `scitec_dev` não foi tocado.

## Antes da publicação (ATENÇÃO)

- **Este diff não é só do fluxo comercial.** Contém correções do Lead Miner e de infraestrutura de testes, feitas durante a validação com Postgres real: `lib/leads/pipeline.ts` (race em `runBatch`: `if (next >= items.length) return;` após o `await`, com teste offline em `tests/lead-miner-ajustes/pipeline-cancel.test.ts`); `tests/lead-miner/integration/routes.int.test.ts` (agora autossuficiente); ajustes nos testes de integração de `execucao` e `dashboards`; `vitest.config.ts` (`fileParallelism` desligado só com `RUN_DB_TESTS=1`). A rota `app/api/cards/[id]/meetings/[meetingId]/document/route.ts` (versão do documento = max+1 com `FOR UPDATE`) é do fluxo comercial. Sugestão ao dono: avaliar separar em commits/PRs distintos (`lead-miner`, `infra de testes de integração`, `fluxo comercial`).
- **Duas migrações, só aplicadas em `scitec_test`** (nenhum banco de desenvolvimento ou produção as aplicou): `20261206034814_fluxo_comercial` (comercial) e `20261211201100_tem_contato_tab_vertical`. Esta última não é comercial: faz `CREATE OR REPLACE` da função de banco já existente `company_set_tem_contato()` (trigger de `Company.temContato`), trocando o conjunto de caracteres em branco para `E' \t\n\r\f\u000b'` (antes `\v`, que em `E'..'` do Postgres vira a letra "v"), e depois recalcula as linhas existentes com `UPDATE "Company" SET "telefone" = "telefone"`. As migrações antigas não foram editadas.
- **Ordem de implantação:** migrações antes do código, pela pessoa responsável. O carimbo `20261211201100` precisa de confirmação do dono (o `AGENTS.md` pede a data real do dia, e a pasta aparece depois de `20261206034814_fluxo_comercial`). Depois de aplicada, não renomear.

## Como rodar a integração local

```bash
createdb scitec_test                 # PostgreSQL 16 local (Homebrew), porta 5432; o nome DEVE terminar em _test
cp .env.test.example .env.test       # ajustar TEST_DATABASE_URL para scitec_test (arquivo ignorado pelo git; nunca em log nem em Git)
npm run test:int                     # = RUN_DB_TESTS=1 vitest run integration/
```

Com `RUN_DB_TESTS=1` o `vitest.config.ts` passa a usar `fileParallelism: false` (os arquivos compartilham o mesmo banco; em paralelo davam deadlock).

## Resultados (`npm run test:int`)

- **Final (esta rodada):** `npm run test:int`: 20 arquivos e 160 testes aprovados, 0 falhas, 0 ignorados (inclui os 9 comerciais e `tests/lead-miner/integration/routes.int.test.ts`, que agora cria e limpa os próprios usuários, a gerência oficial e o funil em `scitec_test`, com prefixo `rtint-<uuid8>`; timeouts de 30 s nos testes 'sem sessão → 401' e 'fora de Negócios → 403').
- Histórico, **SUPERADO** pela execução final acima: 19 arquivos passaram e 1 falhou (20); 148 testes passaram e 12 ignorados (160).
- Os 9 arquivos comerciais executaram (não foram pulados), 78 testes aprovados: atomicidade 2, concorrencia 4, fluxo-completo 5, anexos 8, reversao 11, plano-valores 12, reunioes-legado 14, dashboard 11, migration 11.
- Também aprovados: dashboards (14); execucao: repository 13, manager-service 8, migration 7, dashboard 2; lead-miner pipeline (9); lead-miner-enrichment: repository 5, migration 4, reanalysis 3, tem-contato-trigger 5.
- Provas pedidas, confirmadas em Postgres real: 10.2 concorrência (exatamente uma Movimentação aplicada, as demais 409 `CONCURRENT_MODIFICATION`, um só `PHASE_CHANGE`); 10.3 atomicidade do Fechamento (nada persiste na falha; `NO_CONFIRMED_PLAN` → 422; erro inesperado → 500 genérico); 10.8 + 2.16 (10 chamadas simultâneas ao hide: reunião e bytes do documento intactos, exatamente 1 `CommercialEvent` `MEETING_HIDDEN` e 1 `CardActivity` de ocultação, com e sem documento).
- Offline depois das correções: `npx tsc --noEmit` exit 0; `npm test` exit 0 com 370 arquivos passando e 20 ignorados (390), 4.087 testes passando e 160 ignorados (4.247); `npm run build` exit 0; `git diff --check` exit 0.

## Falhas achadas e correções

| Classe | Falha | Correção |
|---|---|---|
| infra | deadlocks entre arquivos que compartilham o banco | `vitest.config.ts`: `fileParallelism: process.env.RUN_DB_TESTS !== '1'` |
| código | rota `meetings/[meetingId]/document` gravava `version` 1 fixo; o 2º documento de diagnóstico do mesmo Card dava 409 pelo índice único (cardId, purpose, version) | trava o Card com `FOR UPDATE` e grava max(version)+1 |
| código + migração | tem-contato: `\v` não é escape válido em `E'..'` no Postgres; telefone `"\v"` contava como contato | NOVA migração aditiva `prisma/migrations/20261211201100_tem_contato_tab_vertical` (a antiga não foi editada) |
| código | `lib/leads/pipeline.ts` `runBatch`: o worker lia `items[next++]` após `await` e podia pegar `undefined` | `if (next >= items.length) return;` + teste offline de regressão em `tests/lead-miner-ajustes/pipeline-cancel.test.ts` |
| teste | atomicidade: corpo do Fechamento com valores divergentes sem justificativa | adicionada `justification` (asserções NÃO relaxadas) |
| teste | dashboards: fixture do gerente | passou a usar `UnitManagerAssignment` |
| teste | execucao/repository: escopo de ports, evento esperado, stage por id | evento esperado `COMMERCIAL_REVERSAL` (design e `project-engine.test`); stage por id |
| teste | manager-service | cobre 403 `FORBIDDEN` (pessoa recarregada) e 409 `UNIT_NOT_VACANT` (cobertura velha) |
| teste | anexos/fixture | `version = max + 1` |
| teste | `tests/access/support/commercial-mocks.ts` | passou a aceitar `$queryRaw` e `aggregate` |

## Nova migração e o carimbo

- `20261211201100_tem_contato_tab_vertical`: aditiva, redefine `company_set_tem_contato()` para tratar `\t` e `\v` como branco (a função TypeScript `temContato()` já descartava ambos). Aplicada **só em `scitec_test`**; nenhum banco de desenvolvimento ou produção a recebeu.
- **O dono deve confirmar o carimbo** `20261211201100` (data/hora do relógio do agente) contra a regra de data real do `AGENTS.md` antes de qualquer banco compartilhado aplicá-la. Depois de aplicada, não renomear.
- Ordem de implantação (inalterada): `20261205160857_execucao_projetos`, depois `20261206034814_fluxo_comercial`, depois `20261211201100_tem_contato_tab_vertical`, tudo **antes** do código novo, pela pessoa responsável.

## Item `tests/lead-miner/integration/routes.int.test.ts` [RESOLVIDO: o teste agora cria os próprios usuários; texto abaixo é histórico]

- Única falha da integração (12 testes ignorados após falha no `beforeAll`). Ele busca usuários do seed (`gabriel.santos@scitecjr.com`, `joao.vaz@scitecjr.com` e outros) e `scitec_test` está sem usuários (`NotFoundError: No User found`). Não é do fluxo comercial.
- Para fechar: rodar o seed em `scitec_test` com `SEED_CONFIRM_DB=scitec_test` (decisão do dono; agentes não rodam seed) **ou** alterar o teste para criar os próprios usuários.

## Roteiro manual escrito × verificação executada

**Roteiro manual escrito:** seção "Roteiro manual da Etapa 10" abaixo (A teclado, B leitor de tela, C temas, D fluxo ponta a ponta).

**Verificação executada em 2026-12-11 (agente, sem navegador): só a parte D, por HTTP, contra o servidor real.** Nenhum passo de teclado, leitor de tela, tema ou aparência foi executado. Não foram verificados também: IA real com chave, migração fora de `scitec_test`, outras instâncias.

- **Ambiente:** `next dev` local na porta 3100, ligado ao banco `scitec_test` (variáveis sobrescritas na linha de comando, `NODE_ENV=development`, `DEV_LOGIN=true`; nada impresso). Sessão obtida pelo provedor de login de desenvolvimento do Auth.js (CSRF + `callback/dev-login`) para três pessoas de teste: Presidente, titular da Diretoria de Projetos e Assessor de Negócios. Dados com prefixo `cmman_` (usuários, `OrgRoleHolder`, funil classificado REUNIAO_MARCADA/RD/RP/GANHO/PERDIDO e cards), criados por script em `/tmp`.
- **Prova do banco:** o script conectou-se a `current_database() = scitec_test`; `pg_stat_activity` mostrou as conexões do servidor (12) só em `scitec_test`, nenhuma em outro banco; os cards criados pelas rotas estavam em `scitec_test`. `scitec_dev` não foi consultado (só `psql -l`).
- **Limpeza:** servidor parado; dados `cmman_` removidos (contagens 0 de usuários, funil, cards, projetos, eventos, notificações, atividades e auditoria); scripts temporários apagados; `git status` com as mesmas 211 entradas de antes; `.env.test` segue ignorado.
- **Primeira rodada abortada:** falha do próprio script (formatação de log) no passo D11; os cards foram apagados e a sequência rodou inteira de novo. Os resultados da tabela D são da segunda rodada. Na primeira, a reabertura feita por Assessor de Negócios retornou 200 (por desenho, D-20), caso que o roteiro não prevê.
- **Observações para o dono (não são bugs; nada foi alterado):** (1) `dryRun` do Fechamento com valor final diferente do original responde `ready:true`; só a movimentação real exige a justificativa (422 `JUSTIFICATION_REQUIRED`). Conferir na tela se a interface pede a justificativa antes do envio. (2) O documento do diagnóstico sozinho libera a saída da RD (sem campo de conclusão preenchido). (3) Assessor de Negócios pode reabrir e cancelar por `canEditUnit` (D-20). O texto do passo D5 do roteiro foi corrigido (a trava do PDF vale no Fechamento). Nenhum bug de código foi encontrado.

### Passos PENDENTES (a pessoa responsável executa no navegador)

| Passos | Motivo | O que fazer |
|---|---|---|
| A1–A10 (foco preso, retorno de foco, Tab/Shift+Tab, Esc, mover etapa para cima/baixo, arrastar no Kanban, abas) | Sem navegador controlável neste ambiente | Rodar `npm run dev` com banco de teste, entrar com o login de desenvolvimento e executar cada passo com teclado/mouse |
| B1–B6 (anúncios de leitor de tela, `role="alert"`, rótulos, abas, texto alternativo, histórico) | Sem leitor de tela | Executar com VoiceOver/NVDA e registrar o que foi anunciado |
| C1–C7 (temas claro/escuro/sistema, contraste, badges, `ValueComparison`, `CommercialHistory`, `StageTypeClassifier`, cores fixas) | Sem navegador e sem inspeção visual | Alternar os temas e conferir; procurar cores fixas no inspetor |
| Aparência de D1–D15 | Só o contrato HTTP foi observado; telas, modais, mensagens exibidas, conversão de lead (D1) e "alterar o plano volta a não confirmado" (D7) não | Repetir D1–D15 na interface e registrar o resultado de tela |

A única checagem feita com navegador foi um `--dump-dom` do Chrome sem interface em `/login` (HTTP 200, botão de entrada presente). Não vale como verificação de acessibilidade, tema ou aparência.

## Roteiro manual da Etapa 10

Pré-requisitos: `npm run dev`, login de desenvolvimento (`DEV_LOGIN=true`), usuário com acesso a Negócios (Presidência ou gerência de Negócios), um funil com etapas RD/RP/Ganho classificadas, uma unidade de execução com gerente. Preencha a última coluna a cada passo executado (data e pessoa). Em A, B e C ela está vazia porque nada foi executado; em D está preenchida só com o que o agente observou por HTTP em 2026-12-11.

### A. Teclado

| # | Passo | Resultado esperado | Executado? (data/quem) |
|---|---|---|---|
| A1 | Abrir `PhaseTransitionModal` (mover um Card de fase). Pressionar Tab repetidamente | O foco circula só dentro do modal; nunca vai para a página atrás | |
| A2 | No mesmo modal, Shift+Tab a partir do primeiro campo | O foco vai ao último controle do modal (preso) | |
| A3 | Pressionar Esc | O modal fecha sem gravar; o foco volta ao elemento que o abriu | |
| A4 | Repetir A1–A3 em `CardDetailModal` | Mesmo comportamento; retorno de foco ao cartão | |
| A5 | Repetir A1–A3 nos modais de Reabertura e Cancelamento (`ReversalModals`) | Mesmo comportamento | |
| A6 | Repetir A1–A3 em `ValueAdjustmentModal` | Mesmo comportamento | |
| A7 | Abrir o modal de ocultar reunião e repetir A1–A3 | Mesmo comportamento; Esc não oculta a reunião | |
| A8 | No plano do projeto, focar uma etapa e usar os botões "mover para cima" e "mover para baixo" só com teclado (Enter/Espaço) | A ordem muda; o foco permanece utilizável; leitor/rótulo indica a nova posição | |
| A9 | No Kanban, arrastar um Card para outra fase com o mouse | O Card muda de fase (ou abre o modal de passagem se houver pendência); sem erro no console | |
| A10 | Tab pela barra de abas do painel de Negócios e do Card | Cada aba recebe foco visível; setas/Enter ativam conforme o componente `Tabs` | |

### B. Leitor de tela

| # | Passo | Resultado esperado | Executado? (data/quem) |
|---|---|---|---|
| B1 | Percorrer os campos dos modais comerciais | Cada campo é anunciado com seu rótulo (`htmlFor`/`id` ligados) | |
| B2 | Tentar mover um Card com pendências (sem PDF, sem plano) | A lista de pendências é anunciada automaticamente (`role="alert"`) | |
| B3 | Provocar um erro do servidor (ex.: Fechamento sem plano confirmado) | A mensagem de erro com orientação é anunciada (`role="alert"`) | |
| B4 | Navegar pelas abas do Card e do painel | O nome da aba e o estado "selecionada" são anunciados | |
| B5 | Percorrer ícones e imagens decorativos e informativos | Informativos têm texto alternativo; decorativos são ignorados | |
| B6 | Abrir o histórico comercial | Eventos são lidos em ordem, com data, tipo e autor | |

### C. Temas claro, escuro e sistema

| # | Passo | Resultado esperado | Executado? (data/quem) |
|---|---|---|---|
| C1 | Alternar entre claro, escuro e sistema (e mudar o tema do sistema operacional com "sistema") | O tema acompanha; sem recarga; sem cor fixa fora dos tokens | |
| C2 | Conferir o contraste das pendências em cada tema | Texto legível (contraste adequado) sobre o fundo | |
| C3 | Conferir os badges (fase, status, prioridade) | Legíveis e distintos nos dois temas | |
| C4 | Conferir `ValueComparison` (valor original × atual) | Diferença visível e legível; sem cor como única indicação | |
| C5 | Conferir `CommercialHistory` | Linhas, datas e rótulos legíveis nos dois temas | |
| C6 | Conferir `StageTypeClassifier` (classificação de etapa) | Opções e estado selecionado legíveis nos dois temas | |
| C7 | Procurar no inspetor por cores fixas (`slate-*`, `purple-*`, `bg-white`, hex) nessas telas | Nenhuma | |

### D. Fluxo comercial ponta a ponta (navegador)

| # | Passo | Resultado esperado | Executado? (data/quem) e resultado |
|---|---|---|---|
| D1 | Criar um Card em "Reunião marcada" (ou converter um lead) | Card criado; a conversão de lead grava `meeting_date` e não cria `CardMeeting` (PT-2) | EXECUTADO 2026-12-11 (agente, via HTTP): `POST /api/cards` em "Reunião marcada" → 201. Conversão de lead (`meeting_date`, sem `CardMeeting`) NÃO exercitada. |
| D2 | Tentar sair de "Reunião marcada" sem reunião RD com data | Bloqueio com pendência explicando | EXECUTADO 2026-12-11 (agente, via HTTP): `dryRun` Reunião marcada→RD sem RD → 200 `ready:false` com a pendência "agendar a RD"; sem `dryRun` → 422 `PHASE_GATE_VALIDATION_FAILED`. Pular a RD (→RP) e ir direto a Ganho → 422 nos dois. |
| D3 | Registrar a reunião RD, anexar o documento do diagnóstico e mover para RD | Movimento aceito; documento ligado à reunião | EXECUTADO 2026-12-11 (agente, via HTTP): RD agendada 201; `dryRun` ready; mover → 200; RD realizada (PATCH) 200; documento do diagnóstico (PDF) → 201. Sem documento e sem conclusão preenchida o `dryRun` RD→RP bloqueia ("registre ao menos uma conclusão"); com o documento ele libera: o documento sozinho satisfaz a saída da RD. Ligação documento→reunião confirmada no banco. |
| D4 | Anexar um 2º documento de diagnóstico no mesmo Card (outra reunião) | Aceito (sem 409) | EXECUTADO 2026-12-11 (agente, via HTTP): 2ª RD (agendada+realizada) 201 e 2º documento no mesmo Card → 201 (sem 409); versões 1 e 2 no banco. |
| D5 | Tentar fechar (sair da RP para Ganho) sem PDF da proposta | A trava do PDF vale no Fechamento/saída da RP: `dryRun` do fechamento sem PDF responde `ready:false` com a pendência de PDF e fechar sem PDF responde 422. Não existe bloqueio ao mover para a RP | EXECUTADO 2026-12-11 (agente, via HTTP): mover RD→RP 200. A trava de PDF vale na saída da RP: `dryRun` do fechamento sem PDF e sem plano → `ready:false`; fechar sem PDF → 422. O bloqueio na entrada da RP descrito na versão anterior deste passo não existe no código (a regra do PDF está no Fechamento); o texto do passo foi corrigido. |
| D6 | Anexar o PDF da proposta; informar o valor original e confirmar | Valor original congelado ao sair da RP pela primeira vez | EXECUTADO 2026-12-11 (agente, via HTTP): PDF da proposta v1 → 201; arquivo que não é PDF → 415 `UNSUPPORTED_FILE_TYPE`; fechar com PDF e sem plano → 422. Valor original gravado no Fechamento: 5000.00 (banco). |
| D7 | A Diretoria de Projetos monta e confirma o plano (etapas por unidade) | Plano confirmado; alterá-lo depois volta a "não confirmado" | EXECUTADO 2026-12-11 (agente, via HTTP): Assessor e Presidência tentam confirmar → 403 (só a Diretoria); Diretoria salva rascunho 200 `confirmed:false` e confirma 200 `confirmed:true`. NÃO conferido: "alterar o plano depois volta a não confirmado". |
| D8 | Mover para Ganho (Fechamento) com valor final e confirmação | Card em Ganho; Projeto criado com as etapas do plano; um só evento de fechamento | EXECUTADO 2026-12-11 (agente, via HTTP): valor final ≠ original sem justificativa → 422 `JUSTIFICATION_REQUIRED` (o `dryRun` correspondente respondeu `ready:true`; ver Observações); fechar com valores iguais → 200. Banco: 1 Projeto `AGUARDANDO_ALOCACAO` com 2 etapas; eventos `CLOSED_WON` 1, `PLAN_CONFIRMED` 1, `RP_CONCLUDED` 1. |
| D9 | Repetir o Fechamento | Nenhum segundo Projeto nem segundo Primeiro_Fechamento | EXECUTADO 2026-12-11 (agente, via HTTP): repetir o Fechamento → 200 sem efeito; banco: 1 Projeto e 1 `CLOSED_WON`. |
| D10 | Ajustar o valor final com justificativa | Valor original mantido; histórico mostra o ajuste em ordem | EXECUTADO 2026-12-11 (agente, via HTTP): ajuste sem justificativa → 400; com justificativa → 200; banco: original 5000.00 mantido, final 5200.00. A ordem do histórico na tela NÃO foi vista. |
| D11 | Reabrir o ganho com justificativa (Projeto aguardando alocação) | Card volta à etapa anterior; Projeto cancelado; plano volta a rascunho | EXECUTADO 2026-12-11 (agente, via HTTP): Diretoria sem vínculo com Negócios → 403; reabrir sem justificativa → 400; com justificativa → 200. Banco: Card em "Reunião de proposta", Projeto `CANCELADO`, plano `confirmed=false`. Um Assessor de Negócios também consegue reabrir (por desenho, D-20: `canEditUnit`). |
| D12 | Fechar de novo e depois Cancelar o ganho | Card cancelado fora da contagem de Ganho; novo Fechamento criaria outro Projeto | EXECUTADO 2026-12-11 (agente, via HTTP): fechar sem reconfirmar o plano → 422; Diretoria reconfirma 200; novo Fechamento 200 criou outro Projeto (1 `CANCELADO` + 1 `AGUARDANDO_ALOCACAO`); cancelar sem justificativa → 400, com → 200; banco: Card com `cancelledAt` e 2 Projetos `CANCELADO`. |
| D13 | Tentar reabrir/cancelar com Projeto em andamento ou concluído | Recusado com mensagem clara | EXECUTADO 2026-12-11 (agente, via HTTP): com o Projeto em `EM_ANDAMENTO` e depois `CONCLUIDO`, reabrir e cancelar → 422 `PROJECT_NOT_REVERSIBLE` com mensagem clara. O status do Projeto foi colocado nesses valores por UPDATE SQL em `scitec_test` (a execução real do Projeto não foi percorrida). |
| D14 | Ocultar uma reunião após o Fechamento (com justificativa) | Some da lista e do gate; histórico registra a ocultação; o documento segue no banco | EXECUTADO 2026-12-11 (agente, via HTTP): ocultar sem justificativa → 400; com → 200; a reunião some de `GET .../meetings` (`hasClosing:true`); banco: documento continua (1) e 1 evento `MEETING_HIDDEN`. NÃO conferido: aparência na tela. |
| D15 | Abrir o painel de Negócios e conferir os indicadores | Ganhos, revertidos e cards por etapa batem com o que foi feito; Card cancelado não conta em Ganho; é indicador comercial, não faturamento | EXECUTADO 2026-12-11 (agente, via HTTP; só o JSON de `GET /api/dashboards/units/NEGOCIOS?periodo=tudo`): antes tudo 0; depois `wins:1, reopened:1, cancelled:1, lost:0, proposalsCompleted:2, proposalsOpenNow:0`, coerente com os fatos (Card A reaberto, refechado e cancelado fica fora de Ganho; Card B ganho vigente). O painel também responde 200 com `commercial` para Assessor de Negócios. NÃO visto: tela do painel. |


# Etapa 10 — fechamento do lote 4 (2026-12-10)

Este bloco é o estado mais recente e **substitui os totais e verificações de lotes anteriores** registrados abaixo. A branch local permanece `etapa-10-fluxo-comercial`; o checkout contém mudanças locais pré-existentes e as deste lote, preservadas. Nenhuma branch, commit, push, PR, merge, seed ou migração foi criada/executada neste lote.

- **PDF e compatibilidade:** o gate de saída de Etapa `NAO_CLASSIFICADA` usa a versão atual `CardDocumentAttachment` de finalidade `PROPOSTA` na simulação e na movimentação. A rota antiga de anexo único foi removida sem excluir dados de `CardAttachment`, que não satisfazem mais o gate. Testes de regressão em `tests/commercial/closing-writes.test.ts`.
- **Repositório e plano:** mantido `lib/commercial/repository.ts` consolidado. `loadMeetingFacts` lê reuniões visíveis e presença de documento sem carregar bytes. O fechamento relê e valida plano confirmado e data geral dentro da transação antes de chamar a criação do Projeto. Cobertura de serviços/rotas e reunião em `tests/commercial/closing-writes.test.ts`.
- **Erros:** erros de fechamento conhecidos e corrigíveis mostram orientação específica (422) no modal. Falhas não mapeadas permanecem como erro interno com mensagem pública genérica; há cobertura para ambos os caminhos.
- **Logout-loop:** aumentado o timeout dos mesmos `findByText` que falhavam intermitentemente sob carga; nenhuma asserção foi removida ou relaxada. A suíte completa passou, incluindo `tests/auth/logout-loop.test.tsx`.
- **Propriedade 5:** o texto do design foi conferido com R5.10–R5.11: Card criado diretamente na RP exige registro/documento do diagnóstico e reunião RD realizada ao sair da RP; não há saída por RD para esse Card. A Property 5 não foi ampliada para impor comportamento além dos requisitos.
- **D-75 (CONFIRMADA pelo dono):** em funil misto, origem legada pode avançar, mas ir direto a `GANHO` pulando RD/RP oficiais é bloqueado (422 `skipped-RD`/`skipped-RP`, sem gravação); `createdDirectlyInRp` isenta só a RD; `PERDIDO` para `GANHO` segue permitido (D-74). Evidência: `tests/commercial/closing-writes.test.ts` (bloco "D-75 confirmada") e `tests/commercial/gate-mixed-funnel.test.ts`. A documentação segue nunca aceitando `CardAttachment` legado como PDF da proposta (D-59).
- **Verificações offline finais (substituem as anteriores):** `npx tsc --noEmit` exit 0; `npm test` exit 0 com 370 arquivos passando e 20 ignorados (390) e 4.085 testes passando e 160 ignorados (4.245); os ignorados incluem os testes novos de integração. `npm run build` exit 0; `git diff --check` exit 0. Nenhum teste de integração, seed ou reset foi executado. `tests/auth/logout-loop.test.tsx` já oscilou antes sob carga (timeout de `findByText`); se voltar, registrar a primeira falha.
- **Diferença 4.098 → 4.074 (rodada anterior):** `tests/funnel/attachment.test.ts` removido (−13, rota antiga removida); `tests/access/commercial-attachment-routes.test.ts` −20 (blocos do anexo legado); +4 em `tests/commercial/closing-writes.test.ts`; +1 em `phase-transition-modal`; as 4 falhas de `tests/auth/logout-loop.test.tsx` passaram a aprovar (só os timeouts de `findByText` subiram para 5.000 ms); 5 testes restaurados em `tests/commercial/card-attachment.test.ts`.
- **Integração (escrita, NÃO executada) [SUPERADO pelo Lote 5: executada em `scitec_test`, ver o bloco no topo]:** não há `TEST_DATABASE_URL` no ambiente e `.env.test` não existe; `npm run test:int` não foi executado e nenhum banco foi acessado. Foram escritos, em `tests/commercial/integration/`: `support.ts`, `migration.int.test.ts` (4.4), `fluxo-completo.int.test.ts` (10.1), `concorrencia.int.test.ts` (10.2), `atomicidade.int.test.ts` (10.3), `reversao.int.test.ts` (10.4), `anexos.int.test.ts` (10.5), `dashboard.int.test.ts` (10.6), `plano-valores.int.test.ts` (10.7) e `reunioes-legado.int.test.ts` (10.8, mais a prova de persistência da 2.16/Property 23: 10 chamadas simultâneas ao hide, reunião e documento intactos, um único `MEETING_HIDDEN` e uma única `CardActivity`). As tarefas 4.4, 10.1–10.8 e 2.16 permanecem ABERTAS: o aceite depende de `npm run test:int` com `TEST_DATABASE_URL` de banco terminado em `_test` (comando exato do `AGENTS.md`). Riscos que só a execução real confirma: mensagens de erro do Prisma para CHECK/unique/FK; janela da corrida com `pg_sleep` de 1,5 s; triggers de teste criados e removidos; `connection_limit=12`; helper `closedWonCard`; `CREATE DATABASE` permitido ao usuário do banco; relógio e rodadas D-73/D-76; datas de 2037 no painel. Nenhuma credencial foi consultada ou exibida.
- **Implantação e verificações externas:** a migração comercial precisa ser aplicada pelo responsável pelo deploy antes do código novo; não foi aplicada aqui. IA com chave real, fluxo no navegador e acessibilidade manual não foram verificados (o fluxo D1–D15 foi exercitado só por HTTP no Lote 5; ver o bloco no topo). Nenhuma limpeza de dados de teste ou anexos legados foi feita; a limpeza continua fora do escopo.
- **Roteiro para futura entrega (não executado; agora escrito, ver "Roteiro manual da Etapa 10" no topo, ainda não executado):** testar por teclado a abertura/fechamento dos modais, ordem de foco e retorno do foco; conferir rótulos e mensagens com leitor de tela; conferir temas claro/escuro; percorrer um Card por RD, RP, ganho, reversão e painel. Registrar explicitamente como não verificados o fluxo manual, a IA real e a migração fora de `scitec_test`.
- **Estado de tarefas (atualizado):** fonte da contagem é o `tasks.md` da Spec comercial: 128 subtarefas numeradas, 126 concluídas. Abertas: **7.12** (falta só registrar a nota PT-2 na descrição do commit; nenhum commit foi criado) e **12.2** (execução manual A/B/C e da aparência de D pelo dono, e decisão de publicar). Pais abertos: 7 (por 7.12) e 12. Tarefas-pai 3 e 11 sincronizadas como concluídas. `tasks.meta.json` não foi editado manualmente. (Contagem anterior, de 116 concluídas, superada.)
- **Publicação:** o estado do PR existente foi consultado anteriormente: PRs #12 e #13 estão fechados/mesclados em `main`. Nenhum PR novo foi aberto. A nota **PT-2** da tarefa 7.12 foi preservada para a futura descrição do commit.

## Etapa 9 — execução de projetos (branch `etapa-9-execucao-projetos`, em andamento)

- Spec: `.kiro/specs/execucao-projetos/` (requisitos D-1 a D-50; `design.md`, "Conflitos e pontos abertos"; `tasks.md`). Registro e decisões: `docs/PLANO-INTEGRACAO.md` seção 4 (bloco "Gerência oficial, cobertura e delegação") e 8.10. Navegação e sino: `docs/DESIGN.md`.
- **Nada foi commitado nem enviado ao remoto por esta documentação.**

### Verificação atual, tarefa 1.1 da Spec `fluxo-comercial-funil-dashboard` (2026-12-10)

- Branch `etapa-10-fluxo-comercial` já existia (não foi criada). Verificação feita sobre o **diff local não commitado** (118 arquivos alterados em `git status`); nenhum commit, push, PR, migração, seed ou teste de integração. Não é linha de base histórica.
- `npx tsc --noEmit`: limpo (rodado em 2026-12-10, ~08:06). `npm run build`: passou, saída em `/tmp/build.log` (concluído às 08:07:56, -03).
- `npm test` offline: ver a rodada de 2026-12-10 mais abaixo (3499 testes passando na última verificação completa; o orquestrador re-executa ao final). A referência antiga (3299 passando, 317 arquivos) está superada.
- Assinaturas conferidas por leitura em `lib/execucao/repository.ts` (portas `PlanReader`, `CardValueReader`, `ProposalPdfReader` em `lib/execucao/ports.ts`): `createProjectFromCardPlan(tx, { plans }, cardId, closedBy, now = new Date())` e `cancelProjectByCommercialReversal(tx, projectId, actor, now = new Date())`. Coincidem com `design.md` e `tasks.md`.

### Rodada de 2026-12-10, Spec `fluxo-comercial-funil-dashboard` (branch `etapa-10-fluxo-comercial`; diff local preservado, sem commit/push/PR/migração/seed)

**Entregas desta rodada**
- **1.1:** a branch já existia; verificação atual com `tsc` e `npm run build` em 2026-12-10 (ver a seção anterior). Sem commit.
- **7.27 (documento de diagnóstico):** o upload (`meetings/[meetingId]/document`) confere a Etapa pelo `stageType`: aceita `REUNIAO_MARCADA` e `RD`; `RP` só se o Card tem `createdDirectlyInRp`. Fora disso, 422 `MEETING_DOCUMENT_NOT_ALLOWED`. O `DELETE` **não** confere a Etapa (decisão de implementação) e só é bloqueado depois do Fechamento (409 `MEETING_DOCUMENT_LOCKED`). O contrato `?meta=1` foi preservado.
- **Bloco 8 (painel comercial de Negócios) está implementado** (corrige qualquer texto que diga que o painel comercial não foi feito): `commercial-metrics` puro; `commercial-repository` com `groupBy`/`count`; saídas da RP para `PERDIDO` excluídas na própria consulta; primeiro fechamento, perda mais recente e reaberturas; foto atual para propostas em aberto e cards por etapa; Card cancelado fora da contagem de GANHO também em `memberCardPhases`. **Isso muda o painel de membro** (`/paineis/membros/[userId]`); vale revisar.
- **Verificação do painel comercial:** feita **somente com testes simulados** (avaliador em memória). Ele **ainda precisa passar em Postgres real**: `tests/commercial/integration/dashboard.int.test.ts` (tarefa 10.6), com `npm run test:int` em banco `*_test`. Não rodou.

**Revisão de rotas e modais: lacunas corrigidas**
- `runtime = 'nodejs'` e `dynamic = 'force-dynamic'` em 11 rotas.
- `lib/api.ts`: erro `P2034` vira 409 `CONCURRENT_MODIFICATION`.
- Fechamento: o valor final do corpo é usado.
- Saída de GANHO para etapa anterior vira Reabertura.
- Plano devolvido a rascunho por `cardProjectPlan.updateMany` (antes, escrita relacional dentro de `updateMany`).
- Reabertura grava `PHASE_CHANGE` e `metadata.closingEventId`; destino da reabertura precisa ser aberto e anterior a GANHO.
- Ocultar reunião é atômico.
- A extração por IA grava `CardActivity`.
- `matchPlanUnits` compara por palavra inteira.
- Consulta única a `/commercial` com `useCommercialResource`/`CommercialDataBoundary` e novo `refetch` depois das ações.
- `PhaseTransitionModal`: pendências em texto e botão desabilitado.

**Verificação completa mais recente (referência; o orquestrador re-executa ao final):** `tsc` limpo; `npm test` offline com 323 arquivos, 3499 testes passando, 82 ignorados, 0 falhas.

**Falha intermitente observada:** `tests/auth/logout-loop.test.tsx`, bloco "sessão de usuário existente", 4 casos (ATIVO carrega perfil, ~linha 283; ATIVO em /login, ~293; ATIVO clica em sair, ~322; logout que falha por rede, ~335). Erro: `TestingLibraryElementError: Unable to find an element with the text: pagina:/:u1@scitecjr.com` (a tela ficou em "carregando"; `findByText` com o timeout padrão de 1 s sob a carga da suíte completa). Passa isolado (13/13) e na rodada seguinte da suíte completa. Não há linha de base comparável, então não se afirma se é anterior ao diff.

**PT-2 (tarefa 7.12), para a descrição do futuro commit:** a conversão de lead (`app/api/tools/leads/[id]/convert/route.ts`) grava `meeting_date` (corpo `meetingDate` ou hoje), **não** grava `meeting_time` e **não** cria `CardMeeting`. A conversão não sincroniza com `CardMeeting`, e isso é aceito (L-6).

**Decisões de produto ainda ABERTAS** (uma por vez será levada ao usuário)
- (a) R5.8, campo "Conclusão do diagnóstico" quando a RD não tem o campo: A manter a orientação por documento (recomendada); B criar o campo padrão ao classificar a RD; C guardar fora de `CardFieldValue`.
- (b) Extração por IA em Etapa `NAO_CLASSIFICADA`: A manter exigindo RP classificada (recomendada); B cair para o nome da Etapa.
- (c) `PATCH` de reunião depois do Fechamento: A manter bloqueado, com `code`; B liberar se o Card foi reaberto (recomendada).
- (d) `source` `IA_SUGERIDO` é aceito do cliente (limitação registrada).
- (e) `fromAttachmentVersion` fica `null` no histórico de valores até a tarefa 6.7 gravar `metadata.attachmentVersion` em `RP_CONCLUDED`.

### Lote 2 de 4 (Etapa 10), 2026-12-10

Spec `.kiro/specs/fluxo-comercial-funil-dashboard/`, branch `etapa-10-fluxo-comercial`. Diff local preservado, sem commit/push/PR/migração/seed. Decisões novas D-69 a D-72 em `requirements.md` (seção B) e resumidas em `design.md`.

**1. Escopo e referência.** Antes do lote: 3.508 testes passando e 82 ignorados. Rodada final do lote, `npm test` offline: 360 arquivos passando, 3.990 testes passando, 82 ignorados, 0 falhas; `tsc` limpo. Esta é uma verificação do diff local, não uma linha de base histórica. A referência de 3.499 testes da rodada anterior (acima) está superada. O orquestrador re-executa ao final.

**2. Falha intermitente.** Na 1ª rodada completa do lote falhou 1 teste: `tests/auth/logout-loop.test.tsx` > "sessão de usuário existente > ATIVO: carrega perfil e diretório, sem navegar" (1021 ms), `TestingLibraryElementError: Unable to find an element with the text: pagina:/:u1@scitecjr.com` (a tela ficou em "carregando"). Isolado passou 13/13 e a suíte completa seguinte passou sem falhas. Não há linha de base comparável, então não se afirma se a falha é anterior ao diff. Causa provável: `findByText` com o timeout padrão de 1 s sob a carga da suíte completa. É um dos casos já listados em "Falha intermitente observada" acima (naquela rodada falharam 4; nesta, 1).

**3. Entregas por área (tarefas da Spec).**
- **1.2** oráculo do gate: `tests/funnel/support/legacy-funnel-gate.ts`, extraído do commit `a42c144`.
- **2.8 a 2.15** testes e propriedades dos módulos puros (tipo de etapa, valores, validadores, metadata, reuniões).
- **3.1** gate reescrito por Tipo_de_Etapa; **3.5, 3.6, 3.8, 3.9** testes do gate e propriedades correspondentes; **3.11, 3.12** testes antigos do gate atualizados; **3.13 a 3.21** anexos por finalidade, testes e propriedades do engine; **3.23 a 3.26** propriedades de plano, assinatura, limite de versões e legado em Ganho.
- **7.4** extração por IA só em RP classificada (D-70); **7.5** `suggestionRef` e prova de `IA_SUGERIDO` (D-72); **7.24** reuniões depois de Reabrir (D-71); **9.8** diagnóstico por documento no modal (D-69).

**4. Bugs reais corrigidos neste lote.**
- Gate `proposal-pdf` em Etapa `NAO_CLASSIFICADA`.
- Diagnóstico decidido por nome em origem classificada (agora só `diagnostic_conclusions` vale).
- `percentageChangeBasisPoints` com valor original negativo.
- Engine: `PERDIDO` → `GANHO` tratado como Fechamento; `PERDIDO` repetido exige motivo e grava `LOST`; ajuste em legado sem eventos devolve `LEGACY_WON_CARD`; reversão fora de `GANHO` devolve `CARD_NOT_WON`; valor original nunca é sobrescrito; justificativa aparada; desempate em `buildValueHistory`.
- Campo obrigatório de diagnóstico dispensado quando há documento de reunião RD não oculta (D-69).

**5. Tarefas que ficaram ABERTAS, com a lacuna exata.**
- **2.16:** "exatamente um `CommercialEvent`" e "documento preservado" dependem do repositório e do banco (integração 10.8).
- **3.2:** `isProposalPhaseName` só deixa de ser consultada quando a rota antiga `attachment/route.ts` for removida (7.13, lote 3).
- **3.4:** `currentProposalVersion`, `nextAttachmentVersion`, `canDeleteProposalVersion` e `buildValueHistory` existem e estão testadas, mas não estão ligadas às rotas (lote 3).
- **3.7:** a decisão de extração por RP é verificada na rota `extract` (`tests/funnel/proposal-extract-route.test.ts`), mas falta função pura para a propriedade.
- **3.10:** a origem de `hasProposalPdf` (`CardDocumentAttachment`) é verificada no repositório (lote 3 e integração 10.5).
- **3.22:** a rota `commercial` monta o histórico inline, sem `buildValueHistory` (lote 3).
- Mais as tarefas dos lotes 3 e 4 (rotas e repositórios restantes, integração, documentação e verificações finais).

**6. PENDÊNCIAS DE PRODUTO abertas.** Levar ao usuário uma pergunta por vez. As decisões (a) a (d) da lista anterior ("Decisões de produto ainda ABERTAS", acima) foram resolvidas por D-69, D-70, D-71 e D-72; a (e) segue aberta (item (h) abaixo).

- **(a) Funil misto: Card em Etapa `NAO_CLASSIFICADA` pode pular RD/RP.** Efeito hoje: o Card sai de uma Etapa não classificada direto para depois de uma RD ou RP classificada, sem diagnóstico nem PDF.
  - A: manter. Menos atrito para quem ainda está classificando o funil; o gate fica furável durante a transição.
  - B: recusar sempre que houver RD/RP explícita entre origem e destino. Fecha o atalho; exige classificar as Etapas antes de usar o funil misto. **Recomendada.**
- **(b) `PERDIDO` → `GANHO` no gate.** Hoje é tratado como "para trás", sem exigir PDF, diagnóstico nem plano, embora o engine o trate como Fechamento.
  - A: o gate trata a entrada em `GANHO` sempre como "para frente" (exige o que o Fechamento exige). **Recomendada.**
  - B: proibir sair de `PERDIDO` direto para `GANHO`.
  - C: manter como está.
- **(c) Documento da reunião depois de reabrir.** As rotas de documento recusam `POST`/`DELETE` com 409 `MEETING_DOCUMENT_LOCKED` se existe qualquer `CLOSED_WON`, mesmo com o Card reaberto; isso conflita com a D-71, que libera as reuniões da nova negociação.
  - A: liberar o documento nas reuniões da rodada atual de Card aberto. **Recomendada.**
  - B: manter o bloqueio.
- **(d) Gate e reuniões realizadas da rodada anterior.** Depois de reabrir, o gate ainda conta reuniões realizadas antes do fechamento anterior.
  - A: manter (a pessoa não precisa repetir o que já foi feito). **Recomendada.**
  - B: contar só a rodada atual (exige repetir RD e RP).
- **(e) Property 5.** Ajustar o texto "nunca à saída de RD" para "na saída da Etapa em que o Card está" (texto da propriedade no `design.md`).
- **(f) Mensagem 422 do servidor em Etapa classificada não cita o documento (R5.4).** A interface orienta o documento (D-69), mas o texto do 422 do servidor não o cita. Decidir se passa a citar.
- **(g) Prova de `IA_SUGERIDO` (D-72).** A rota rebaixa para `MANUAL` o item sem prova (decidido), mas a prova não amarra pessoa, versão do PDF nem evidência, e nada no banco impede outro código de gravar um `COMMENT` com a `action` de extração. Alteração aditiva proposta, não aplicada: tabela `CardPlanSuggestion { id, cardId, userId, pdfVersion, unitCodes }` com FK opcional em `CardProjectPlanUnit`, ou coluna tipada `kind` em `CardActivity`. Decidir se vale a migração.
- **(h) `fromAttachmentVersion`** fica `null` no histórico de valores e `RP_CONCLUDED.metadata.attachmentVersion` ainda não é gravado (tarefa 6.7, lote 3).
- **(i) Código de `LEGACY_WON_CARD` no ajuste.** `repository.ts` mapeia `LEGACY_WON_CARD` do ajuste para 422, enquanto o `design.md` diz 409 em movimento e reversão; conferir e alinhar no lote 3.
- **(j) Rotas `commercial` e `attachment/[purpose]` não usam as funções puras do engine** (`currentProposalVersion`, `nextAttachmentVersion`, `canDeleteProposalVersion`, `buildValueHistory`) (lote 3).

**Não verificado neste lote [a integração foi executada depois, no Lote 5]:** nenhuma migração foi aplicada, nenhum teste de integração foi executado, nada foi verificado em Postgres real nem no navegador. As decisões D-69 a D-72 não exigem migração. A nota **PT-2 da tarefa 7.12** (acima, "Conversão de lead") continua valendo para a descrição do futuro commit.

### Lote 3 de 4 (Etapa 10), 2026-12-10

Spec `.kiro/specs/fluxo-comercial-funil-dashboard/`, branch `etapa-10-fluxo-comercial`. Diff local preservado; sem commit, push, PR, migração, seed ou teste de integração. Esta seção só documenta; os números finais de testes serão acrescentados pelo orquestrador.

**1. Escopo.** Decisões novas D-73 a D-76 (aprovadas neste lote; `requirements.md`, seção B, resumidas no `design.md`), correção do contrato HTTP de `LEGACY_WON_CARD` e ligação de funções puras e do DTO às rotas.

**2. Decisões e arquivos principais.**
- **D-73 (documento de diagnóstico por rodada).** Depois de Reabrir, anexar, substituir e remover documento só vale para reunião RD válida da rodada atual, com o Card aberto. Rodada encerrada, reunião oculta ou Card fechado (ganho vigente, cancelado, legado em GANHO): `POST` (substituir) e `DELETE` respondem 409 `MEETING_DOCUMENT_LOCKED`, sem alterar o documento nem gravar `CardActivity`. `GET` segue por `canViewUnit`. Arquivos: `lib/commercial/meetings.ts` (`meetingDocumentCardLock`, `canChangeMeetingDocument`), rota `app/api/cards/[id]/meetings/[meetingId]/document/route.ts`, componente `CardMeetings`.
- **D-74 (`PERDIDO` para `GANHO`).** Permitido como Fechamento quando todas as validações passam (PDF atual, Plano_Confirmado, valor final > 0, valor original, justificativa se divergem, campos da Etapa `GANHO`); validação completa antes de escrever; se falhar, o Card fica em `PERDIDO`. Grava só `CLOSED_WON` e o Projeto, nunca `LOST` nem `REOPENED`. Arquivos: `lib/funnel-gate.ts`, `lib/commercial/engine.ts`, `lib/commercial/repository.ts`.
- **D-75 (funil comercial misto).** Origem `NAO_CLASSIFICADA` avança, mas não pula RD/RP oficiais (`skipped-RD`/`skipped-RP`); `createdDirectlyInRp` isenta só a RD; `computeTransition` recebe `unitCode` opcional. Origem `NAO_CLASSIFICADA` para `GANHO` classificado em funil misto passa a ser Fechamento: a rota `move` desvia para `moveCommercialCard` (antes deixava o Card em `GANHO` sem `CLOSED_WON` nem Projeto). **Decisão do dono confirmada:** o salto direto a `GANHO` que pula RD/RP oficiais é bloqueado; o desvio só ocorre quando nada oficial é pulado (testes em `tests/commercial/closing-writes.test.ts` (bloco "D-75 confirmada") e `tests/commercial/gate-mixed-funnel.test.ts`). Arquivos: `lib/funnel-gate.ts`, `lib/commercial/repository.ts`, `app/api/cards/[id]/move/route.ts`.
- **D-76 (reunião de rodada anterior como evidência).** Uma reunião realizada em rodada anterior ainda cumpre o requisito da Etapa se não estiver oculta e tiver tipo e `heldAt` corretos; os anexos dela não podem ser alterados (D-73). Arquivos: `lib/commercial/meetings.ts` (`hasHeldMeeting`), `repository.ts` (`!hiddenAt`), `move/route.ts` (`hiddenAt: null`).
- **Contrato `LEGACY_WON_CARD`.** Mover, reabrir e cancelar Card legado em GANHO: 409. Ajustar valor: 422, com ou sem outro Evento_Comercial. O `design.md` dizia 409 `CARD_NOT_WON` quando não há evento; foi corrigido.
- **Também neste lote:** `RP_CONCLUDED` grava `metadata.attachmentVersion`; `GET commercial` devolve `valueHistory.original.fromAttachmentVersion` e usa `buildValueHistory`; `NO_CONFIRMED_PLAN` do Projeto vira 422 `PHASE_GATE_VALIDATION_FAILED`; o hide de reunião grava `CardActivity` (`COMMENT`, sem a justificativa) na mesma transação.

**3. Evidências.**
- Testes novos em `tests/commercial/`: `gate-perdido-to-ganho`, `gate-mixed-funnel`, `engine-perdido-to-ganho`, `document-rounds`, `components/card-meetings-documents-rounds`, `extraction-eligibility.p2.property`, `closing-writes`, `meeting-hide-writes`, `meeting-previous-round-evidence`, `execucao-ports`, `engine-actor.p24.property`; também `commercial-route-dto`, `proposal-plan-suggestion` e o bloco de integração de `tests/funnel/proposal-extraction.test.ts`.
- Ajustes em testes existentes: `engine.p6` ganhou a exceção `PERDIDO` para `GANHO` (ponto extra de congelamento do valor original); testes de reunião que fixavam o comportamento antigo foram atualizados; mocks de `routes-errors-attachments` foram ajustados.
- Resultado numérico do lote 3: ver relatório final do orquestrador.

**4. Auditoria da rota legada `app/api/cards/[id]/attachment/route.ts` (tarefas 7.13 e 3.2 ABERTAS).** Não há chamador de produção na interface. Mas o gate legado (Etapa `NAO_CLASSIFICADA`) lê `CardAttachment` pela rota `move` (`hasAttachment`), e só a rota antiga escrevia nessa tabela. A rota nova anexa em `CardDocumentAttachment` mesmo em `NAO_CLASSIFICADA` (`canAttachProposal` decide pelo nome). Hoje, em funil 100% legado, a pessoa anexa o PDF pela interface e o gate continua pedindo PDF, o que descumpre R7.8. É um defeito pré-existente e independente da remoção; remover a rota antiga o mantém e o perpetua.

**5. Perguntas de produto/arquitetura ABERTAS** (levar ao usuário uma por vez).
- **(a) O PDF novo (`CardDocumentAttachment`) deve satisfazer o gate legado em Etapa `NAO_CLASSIFICADA`?**
  - A: sim; passar `hasAttachment = documentAttachments.length > 0` na rota `move`/repositório e remover a rota antiga. Efeito: o defeito acima some e 7.13 e 3.2 fecham; mantém D-59. **Recomendada.**
  - B: manter a rota antiga como shim só para `NAO_CLASSIFICADA`. Efeito: mantém duas tabelas e dois caminhos de escrita.
  - C: exigir classificar antes. Efeito: quebra R7.8 e R1.3.
- **(b) Layout:** criar `repo-*.ts` e `service.ts` (tarefas 6.1 a 6.12)?
  - A: dividir depois.
  - B: adaptar o texto das tarefas ao layout atual e fechar as lacunas de comportamento. **Recomendada.**
  - C: dividir agora (maior diff e risco, sem mudar comportamento).
- **(c) Funil com só o GANHO classificado, sem RD nem RP:** a entrada em `GANHO` ainda segue o fluxo antigo e não gera Fechamento. Decidir se passa a gerar.
- **(d) Desvio da rota `move` em funil comercial misto (D-75):** RESOLVIDA, decisão do dono confirmada (ver D-75).
- **(e) Demais `ExecucaoError` do Fechamento** (além de `NO_CONFIRMED_PLAN`) ainda viram 500.
- **(f) Tarefa 6.12 e o hide:** continua aberta pelo layout (`repo-meetings.ts`, `loadMeetingFacts`) e pela integração 10.8.
- **(g) Pendências do lote 2 que seguem abertas:** (e) texto da Property 5 ("na saída da Etapa em que o Card está"); (f) a mensagem 422 do servidor não cita o documento (R5.4); (g) prova de `IA_SUGERIDO` sem amarrar pessoa, versão do PDF e evidência (tabela `CardPlanSuggestion` proposta, não aplicada).
- **Resolvidas pelo lote 3:** as decisões (a) a (d) do lote 2 viraram D-75 (funil misto), D-74 (`PERDIDO` para `GANHO`), D-73 (documento depois de reabrir) e D-76 (reunião da rodada anterior); (h) `fromAttachmentVersion` agora é gravado e lido; (i) o contrato de `LEGACY_WON_CARD` foi registrado (409 mover/reabrir/cancelar; 422 ajustar valor); (j) as funções puras do engine estão ligadas às rotas `commercial` e `attachment/[purpose]`.

**6. Não verificado [Postgres real: executado no Lote 5, ver topo].** Postgres real (integração 10.1 a 10.8 e a migração 4.4: escritas, não executadas à época), navegador e IA real. Nenhuma migração foi aplicada e nenhum teste de integração foi executado. As decisões D-73 a D-76 não exigem migração.

**7. Falha intermitente.** O detalhe de `tests/auth/logout-loop.test.tsx` registrado na rodada e no lote 2 acima continua valendo. Resultado do lote 3: ver relatório final.

A nota **PT-2 da tarefa 7.12** (conversão de lead não grava `meeting_time` nem cria `CardMeeting`; aceito, L-6) continua valendo para a descrição do futuro commit.

### Dependência da Spec do fluxo comercial (resolvida no código; atualizado na tarefa 7.12 da Spec comercial)
- As portas da tarefa 6.1 (`PlanReader`, `CardValueReader`, `ProposalPdfReader`, em `lib/execucao/ports.ts`) agora têm implementações reais em `lib/commercial/execucao-ports.ts`. `lib/execucao/route-deps.ts` liga `commercialCardValueReader` (`Card.finalNegotiatedValue`) e `commercialProposalPdfReader` (maior `version` de `CardDocumentAttachment` com `purpose = 'PROPOSTA'`; sem fallback para o `CardAttachment` legado, D-47 e D-59), e `getProposalPdfFile` usa `readCurrentProposalPdfFile`. O Fechamento comercial chama `createProjectFromCardPlan` e a Reabertura/Cancelamento chamam `cancelProjectByCommercialReversal` (`lib/commercial/repository.ts`).
- As rotas `POST /api/projects/[id]/complete` e `/cancel` (tarefa 7.4) existem (`app/api/projects/[id]/complete/route.ts`, `.../cancel/route.ts`) e o valor final é lido do Card pela porta, não do corpo da requisição. O bloqueio antigo não vale mais. Continua **não verificado** com banco real (migrações não aplicadas; testes de integração não executados).
- Texto antigo de tarefas e notas que ainda diga "leitor provisório" ou "bloqueada" está desatualizado.
### Bloqueio de destino sem classificação (Spec do fluxo comercial; D-65 e D-66 decididas, sem ponto em aberto)
`isUnclassifiedTargetBlocked(source, target, unitCode)` (`lib/stage-type.ts`) é o ponto único de decisão (422 `UNCLASSIFIED_TARGET_STAGE`).
- **D-66, fluxo comercial.** "Comercial" = funil da unidade de vendas (`COMMERCIAL_CONFIG.salesUnitCode`, via `isCommercialFlowUnit`), o mesmo critério da tela de classificação (`StageTypeClassifier`) e de `canClassify`. Nele, Card em etapa classificada, **inclusive `OUTRA`**, não vai para `NAO_CLASSIFICADA`; origem `NAO_CLASSIFICADA` segue livre. Funis operacionais seguem as regras normais, inclusive `OUTRA` para `NAO_CLASSIFICADA`; ter etapa `OUTRA` não torna o funil comercial. Vale em `PATCH /api/cards/[id]/move` (simulação e real), `moveCommercialCard` e na reabertura.
- **D-65, reabertura.** `reverseCommercialCard` (`REOPEN`) recusa destino `NAO_CLASSIFICADA` antes de qualquer gravação (sem evento, atividade, mudança de etapa/`cancelledAt`/plano, nem cancelamento de projeto). A rota devolve `canClassify`; `CommercialActions` desabilita essas etapas (`unitCode` e `canClassify` vêm de `GET /api/cards/[id]/commercial`) e mostra a mensagem do servidor com link para `/pipe` quando a pessoa pode classificar.
- Testes: `tests/commercial/move-unclassified-target.test.ts`, `reopen-unclassified-target.test.ts`, `gate-legacy-meeting-fields.test.ts`, `tests/ui/commercial-actions-reopen.test.tsx`.
### Conversão de lead (PT-2, verificado na tarefa 7.12; L-6 aprovada, nada a implementar)
`app/api/tools/leads/[id]/convert/route.ts` grava `meeting_date` (corpo `meetingDate` ou a data de hoje), mas não grava `meeting_time` e não cria `CardMeeting` RD. Sem pendência: L-6 aprovada (a reunião registrada, `CardMeeting.scheduledAt`, é a fonte de verdade; a conversão não sincroniza `meeting_date`/`meeting_time` e isso é aceito). Registrar na descrição do commit da 7.12.

Reverificado depois: `POST /api/cards` recusa criação direta só com `stageType === 'GANHO'` (`app/api/cards/route.ts`, D-63; `NAO_CLASSIFICADA` e `PERDIDO` aceitas; teste `tests/commercial/card-create-no-won.test.ts`). A conversão segue sem mudança na rota e agora tem teste que fixa os campos gravados (`meeting_date` sim; `meeting_time` e `CardMeeting` não), no mesmo arquivo. A tarefa 7.12 está implementada e testada; a única pendência é registrar a PT-2 na descrição do commit.

### Aviso de divergência de valor (R8.10, D-24; tarefa 7.11)
- Aviso comparando o valor confirmado com o `finalPrice` da precificação ligada ao Card por `cardId`: `lib/commercial/value-divergence.ts` + `components/commercial/PricingDivergenceNotice.tsx`. Aparece no `PhaseTransitionModal` (`pricingFinalPrice` no dry-run de `move`) e no "Histórico comercial" (`CommercialActions`; `GET /api/cards/[id]/commercial` devolve `pricingFinalPrice`, string com 2 casas ou null). Só informa; nunca grava nem corrige o valor.
- **D-67 (conflito com o valor do PDF; R8.18; concluída, tarefas 7.11 e 9.3 concluídas).** Quando a extração por IA traz um valor de proposta diferente do já digitado, a pessoa escolhe "Manter o valor digitado" ou "Usar o valor sugerido"; o digitado é preservado até a escolha. Formato ambíguo ou inválido em qualquer lado conta como conflito, sem conversão silenciosa (D-18). A sugestão nunca grava: só o formulário muda, e quem grava é o Salvar ou o confirmar da pessoa. Campo vazio, valor igual ou sugestão ausente não geram aviso; o aviso do `finalPrice` da precificação segue independente. Código: `detectSuggestionConflict` (`lib/commercial/value-divergence.ts`), `applyProposalSuggestions` (`lib/proposal-extraction.ts`), `components/commercial/ProposalValueChoice.tsx` (em `CardDetailModal` e `PhaseTransitionModal`); `ValueComparison` (9.3) existe.
### Fluxo comercial: D-68 e pendências abertas (Spec `fluxo-comercial-funil-dashboard`; nada implementado por esta documentação)
- **D-68.** Mantidos os nomes de código: `PROJECT_ALREADY_COMPLETED` (422, ajuste de valor com Projeto `CONCLUIDO`) e `CONCURRENT_MODIFICATION` (409, Movimentação concorrente do mesmo Card). `PROJECT_COMPLETED` e `CARD_PHASE_CONFLICT` foram abandonados; `requirements.md`, `design.md` e `tasks.md` já usam os nomes do código.
- **(1)** Resolvido: a rota `meetings/[meetingId]/document` confere a Etapa pelo `stageType` (`canAttachDiagnosticDocument`; 422 `MEETING_DOCUMENT_NOT_ALLOWED`). Remover antes do Fechamento não depende da Etapa.
- **(2)** Resolvido: design e tarefas usam `?meta=1`, o parâmetro real da rota e da interface.
- **(3)** O "sem confirmação recusado" da 7.19 é feito pela interface, que envia `stageType` explícito; não é garantido pelo servidor.
- **(4)** Códigos novos `MEETING_OUT_OF_WINDOW` (`lib/commercial/meetings.ts`), `MEETING_DOCUMENT_NOT_ALLOWED` e `UNKNOWN_ATTACHMENT_PURPOSE` (rotas de documento e de `attachment/[purpose]`) já estão na tabela de falhas do `design.md` e existem no código.
- **(5)** A divisão do repositório em `repo-*.ts`, o `service.ts` e a remoção de `attachment/route.ts` ficam para um lote que verifique os consumidores antes de mexer.

### Pendências técnicas abertas (spec, seção D)

| Id | Assunto | Situação |
|---|---|---|
| P-1 | E-mail: provedor, variável de ambiente, política e conteúdo | **Não decidido pelo dono.** Só existe `NoopEmailSender` (e-mail fica `PENDENTE`; a notificação interna é gravada). Não escreva um remetente concreto nem edite `docs/DEPLOY-VARIAVEIS.md` antes da decisão. Política já fixada: até 5 tentativas, 10 s por tentativa (`lib/execucao/notify.ts`). |
| P-6 | IA sugerir unidades, sequência e prazos a partir do PDF | Aberta. `extractProposalFromPdf` (`lib/proposal-extraction.ts`) só devolve valor, escopo, validade, data de envio e observações. |
| P-7 | Seleção da equipe: diretório de origem, mínimo para iniciar, quantidade real | Aberta. |
| P-8 | Entrega com arquivo (etapa e final): armazenamento, tipos, limite | Aberta (hoje o PDF fica no Postgres; ver Etapa 7). |
| P-11 | Quem recebe o sinal "é necessário designar alguém" com unidade `UNMANAGED` | Aberta. `recipients.ts` não gera destinatário nesse caso. |
| P-14 | Como a interface mostra e persiste o bloqueio por falta de pessoa autorizada | Aberta (a API responde 409 `NO_MANAGER_AVAILABLE`). |

### Testes e migração NÃO executados [atualizado no Lote 5: os testes de integração de `tests/execucao/integration/` foram executados em `scitec_test`: repository 13, manager-service 8, migration 7, dashboard 2; a migração `20261205160857_execucao_projetos` foi exercitada só em `scitec_test`, não em outro banco]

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
- Tarefas concluídas: 7.3, 9.1, 9.2, 9.3 e 10.3. Rotas 7.4 (`complete` e `cancel`) existem e usam o leitor real do valor final do Card (`commercialCardValueReader`); a 7.4 segue sem testes de integração com banco. 9.4 (ações de etapa e projeto na interface) fica para onda posterior. Ainda sem testes 7.5, 7.6, 9.7.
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
- [Atualização Lote 5: `npm run test:int` foi executado em `scitec_test`; tem-contato-trigger passou com 5 testes e exigiu a nova migração `20261211201100`.] Rodar `npm run test:int` num `scitec_test` (nada de integração foi executado nestas correções, incluindo o teste novo do trigger) e aplicar `npx prisma migrate deploy` nos bancos que o time usa.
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
- [Atualização Lote 5: executados em `scitec_test` em 2026-12-11; ver topo.] Os testes de integração **não foram executados** nesta rodada de correções (nem contra `scitec_test`). As alterações neles (trava, `migration.int` sem as migrações 16+ no banco intermediário, `reanalysis.int` com `beforeAll`) estão validadas só por `tsc`; rode `npm run test:int` num `scitec_test` antes de confiar nelas.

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
