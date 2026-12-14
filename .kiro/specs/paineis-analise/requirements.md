# Requirements Document

## Introduction

Etapa 12 do Sistema Interno SciTec jr. (branch `etapa-12-redesign-paineis`, a partir de `11beef08`, que contém a Etapa 11). Transforma `/paineis` em uma área de análise com três visões (Geral, Negócios e Projetos), gráficos variados, filtros úteis salvos na URL e identidade visual própria nos temas claro e escuro. Parte das specs `.kiro/specs/dashboards/`, `.kiro/specs/fluxo-comercial-funil-dashboard/` e `.kiro/specs/home-paineis-demo/`. Não há migração nem campo novo no banco.

## Glossary

- **Sistema**: o Sistema Interno SciTec jr.
- **Area_de_Analise**: o conjunto de páginas sob `/paineis`.
- **Visao**: uma das três páginas Geral (`/paineis`), Negócios (`/paineis/negocios`) e Projetos (`/paineis/projetos`).
- **Diretorio**: a área secundária com departamentos, setores e membros (`/paineis/diretorio`), que mantém os links para `/paineis/unidades/[code]` e `/paineis/membros/[userId]`.
- **Situacao_Atual**: indicador sobre o estado de agora, que não muda com as datas do filtro.
- **No_Periodo**: indicador sobre eventos com data dentro do período filtrado.
- **Periodo**: 7, 30 ou 90 dias ou intervalo personalizado, em datas do fuso America/Sao_Paulo.
- **Periodo_Anterior**: janela de mesma duração imediatamente antes do Periodo.
- **Recorte**: o conjunto de filtros ativos mais a seleção feita ao clicar num gráfico (série, etapa, setor, grupo de prazo).
- **Agregador**: a função única que filtra os registros de um Recorte; gráfico, total e lista de detalhes a usam.
- **Membro_de_Negocios**: pessoa ativa com departamento NEGOCIOS ou gerente de NEGOCIOS (`canViewUnit(p, 'NEGOCIOS')`).
- **Acima_do_Departamento**: pessoa ativa com `globalRole` (Presidência e Vice-Presidência).
- **DIREX**: Diretoria Executiva. Não há papel com esse nome no sistema (ver Requirement 1).
- **Ganho_Comercial**: indicador "ganhos" das métricas comerciais oficiais; não é faturamento.
- **Dados_Demonstrativos**: registros fictícios com prefixo `[DEMO]`, só em `scitec_test`.

## Requirements

### Requirement 1: Acesso por visão

**User Story:** Como membro da EJ, quero usar as visões que meu perfil permite, sem receber dados restritos de outras áreas.

#### Acceptance Criteria

1. THE Sistema SHALL permitir a Visao Geral a todo membro ativo.
2. THE Sistema SHALL permitir a Visao Projetos a todo membro ativo, com os indicadores agregados visíveis a todos e as listas detalhadas, pendências, valores e links individuais sujeitos a `canViewProjectDetail`.
3. THE Sistema SHALL permitir a Visao Negócios somente a Membros_de_Negocios e a quem está Acima_do_Departamento, por uma função em `lib/permissions.ts` que reaproveita `canViewUnitDashboard(p, 'NEGOCIOS')`.
4. WHERE o papel DIREX não puder ser identificado por um `globalRole` ou `OrgRole.code`, THE Sistema SHALL NOT ampliar o acesso por conta dele e SHALL registrar o ponto de decisão no HANDOFF e na descrição do PR.
5. THE Sistema SHALL aplicar as mesmas funções de permissão ao menu, à URL direta, aos filtros e às respostas de cada API de gráfico e de lista.
6. WHEN uma pessoa sem acesso abrir uma Visao ou chamar sua API, THE Sistema SHALL responder 403 sem dados e a interface SHALL mostrar a mensagem de acesso negado com link para a Visao Geral.
7. THE Visao Geral SHALL mostrar o resumo comercial somente a quem pode ver a Visao Negócios, com link para ela.
8. THE API de uma Visao SHALL NOT incluir dados de Negócios, em nenhum campo, para quem não pode ver a Visao Negócios.

### Requirement 2: Visão Geral

**User Story:** Como membro da EJ, quero saber o estado dos projetos e o que exige minha ação.

#### Acceptance Criteria

1. THE Visao Geral SHALL mostrar projetos ativos, projetos atrasados, projetos entregues no período e próximos vencimentos.
2. THE Visao Geral SHALL mostrar a série de entregas por período, como atividade No_Periodo.
3. THE Visao Geral SHALL mostrar a seção "Atenção agora" com itens acionáveis e links, incluindo somente o que a pessoa pode acessar.
4. THE Visao Geral SHALL mostrar, para pessoas autorizadas, o resumo comercial com ganhos, propostas e perdas e o link para a Visao Negócios, diferenciando Ganho_Comercial de faturamento.

### Requirement 3: Visão Negócios

**User Story:** Como gestor de Negócios, quero comparar propostas, ganhos e perdas e abrir os cards de cada recorte.

#### Acceptance Criteria

1. THE Visao Negócios SHALL mostrar colunas agrupadas de propostas concluídas, ganhos e perdas por semana ou por mês, escolhidos pela pessoa, como atividade No_Periodo.
2. WHEN a pessoa selecionar uma série ou um grupo de colunas, THE Visao SHALL abrir a lista de cards do recorte.
3. THE Visao Negócios SHALL mostrar a distribuição atual do pipeline por etapa, como Situacao_Atual, e SHALL abrir a lista de cards ao clicar numa etapa.
4. WHERE o dado existir, THE Visao Negócios SHALL mostrar o volume de leads por origem e por responsável.
5. THE Visao Negócios SHALL mostrar a taxa de conversão somente quando numerador e denominador forem da mesma coorte de cards, indicando a coorte e o denominador.
6. THE Visao Negócios SHALL diferenciar visualmente o Ganho_Comercial do faturamento, com rótulo e nota em texto.

### Requirement 4: Visão Projetos

**User Story:** Como Diretoria de Projetos e gerentes, quero ver onde os projetos estão no prazo ou atrasados e o que vence em breve.

#### Acceptance Criteria

1. THE Visao Projetos SHALL mostrar barras empilhadas de etapas ativas no prazo e atrasadas por setor executor, como Situacao_Atual.
2. THE Visao Projetos SHALL mostrar os próximos vencimentos em colunas ou linha do tempo por grupo de prazo (atrasado, hoje, 7 dias, 8 a 30 dias, depois), como Situacao_Atual.
3. THE Visao Projetos SHALL mostrar a evolução das entregas (No_Periodo) e a distribuição dos projetos por status (Situacao_Atual), com formas diferentes quando melhorarem a leitura.
4. WHEN a pessoa clicar num setor ou num grupo de prazo, THE Visao SHALL abrir a lista correspondente, limitada aos projetos cujo detalhe a pessoa pode ver; contagens agregadas SHALL permanecer visíveis a todos.
5. THE Agregador SHALL contar uma etapa como atrasada pela regra de `lib/execucao/deadlines.ts`.

### Requirement 5: Filtros e comportamento

**User Story:** Como membro, quero filtrar e compartilhar um recorte pela URL.

#### Acceptance Criteria

1. THE Area_de_Analise SHALL oferecer Periodo (7d, 30d, 90d e intervalo personalizado) e comparação com o Periodo_Anterior para indicadores históricos, com datas em America/Sao_Paulo.
2. THE Visao Negócios SHALL oferecer filtros de responsável, etapa e origem de lead, conforme os campos existentes.
3. THE Visao Projetos SHALL oferecer filtros de setor executor, situação e prazo, e de responsável somente se o vínculo for confiável.
4. THE Sistema SHALL guardar os filtros na URL, mostrar os filtros ativos e oferecer "Limpar filtros".
5. WHEN a pessoa clicar num gráfico, THE Sistema SHALL preservar os filtros ativos aplicáveis.
6. THE Sistema SHALL rotular cada gráfico e indicador como "Situação atual" ou "No período", e SHALL NOT transformar a Situacao_Atual em série histórica ao mudar as datas.
7. THE Agregador SHALL ser a mesma função para o gráfico, o total e a lista de detalhes do mesmo Recorte.
8. IF um parâmetro de filtro for inválido, THEN THE Sistema SHALL responder 400 com mensagem em português.

### Requirement 6: Interface, acessibilidade e identidade visual

**User Story:** Como membro, quero uma área legível e bonita em qualquer tela e tema.

#### Acceptance Criteria

1. THE Area_de_Analise SHALL ter uma barra de navegação entre Geral, Negócios e Projetos, e o Diretorio SHALL ficar em área secundária.
2. THE Visao SHALL mostrar no topo os indicadores de decisão e os gráficos principais acima da dobra quando possível, com os detalhes acionáveis logo abaixo.
3. THE Sistema SHALL usar os tokens do projeto e funcionar nos temas claro e escuro, sem cores fixas.
4. THE gráficos SHALL escrever os valores em texto visível, oferecer tabela equivalente e funcionar por teclado, sem depender de cor ou de hover.
5. THE Area_de_Analise SHALL funcionar sem rolagem horizontal da página em 360 e 390 px.
6. THE Visao SHALL tratar carregamento, erro (com "Tentar de novo") e ausência de dados.
7. THE Sistema SHALL registrar a escolha de usar ou não uma biblioteca de gráficos e o motivo.

### Requirement 7: Qualidade e demonstração

**User Story:** Como mantenedor, quero a etapa testada e demonstrável com dados fictícios.

#### Acceptance Criteria

1. THE Sistema SHALL manter `npx tsc --noEmit`, `npm test` e `npm run build` passando, e `npm run test:int` em `scitec_test`.
2. THE Dados_Demonstrativos SHALL ser ampliados em `scripts/demo/` com volumes variados por semana e setor, semanas sem eventos e situações de prazo diferentes, somente em `scitec_test`.
3. THE validação SHALL comparar totais e listas filtradas com consultas diretas ao banco `scitec_test`.
4. THE entrega SHALL incluir capturas de Geral, Negócios e Projetos em desktop e celular.


### Requirement 8: Refinamento dos gráficos (Lote 4)

**User Story:** Como membro, quero ler total, valor de cada intervalo e nome da métrica sem passar o mouse.

#### Acceptance Criteria

1. THE gráfico "Entregas por período" (Geral e Projetos) SHALL ser de colunas verticais simples, com o total em destaque no cabeçalho ("1 entrega no período", "N entregas no período", "0 entregas no período"), valor acima de toda coluna positiva (inclusive a mais alta, com espaço reservado), eixo inteiro a partir de zero, datas na horizontal, intervalos com zero mantidos no eixo sem coluna, granularidade semanal e mensal preservada e datas de cada intervalo indicadas. Em Projetos, clicar numa coluna abre as entregas do intervalo; em Geral, o atalho para Projetos permanece.
2. THE "Projetos por situação" SHALL ser barras horizontais simples com escala comum, nome completo à esquerda, quantidade à direita, ordem do fluxo, atrasados em destaque, total no cabeçalho e abertura da lista por situação preservada.
3. THE "Etapas por setor" SHALL ser pares de barras horizontais "No prazo" e "Atrasadas" com a mesma escala a partir de zero em todos os setores, ordenados por atrasadas (desempate pelo nome do setor), valores ao lado das barras, nomes longos em até duas linhas e clique por setor e situação preservado.
4. THE "Próximos vencimentos" SHALL ser uma faixa de contadores na ordem fixa Atrasados, Hoje, Próximos 7 dias, 8 a 30 dias, Depois de 30 dias, sem minibarras, cada faixa com a lista correspondente onde já existe; a legenda SHALL explicitar qualquer diferença de regra entre o KPI de 7 dias e a faixa.
5. THE "Propostas, ganhos e perdas" SHALL ser colunas agrupadas (não empilhadas) na ordem fixa Propostas concluídas, Ganhos comerciais, Perdas, com os três totais no cabeçalho, valores positivos acima das colunas, escala inteira a partir de zero, Semana/Mês e lista por série e intervalo preservados; no celular, uma série por vez com seletor rotulado, mesma escala entre séries e os três totais visíveis.
6. THE "Cards por etapa" SHALL ser barras horizontais simples na ordem do funil, com força visual nas etapas abertas, Ganho e Perdido num bloco de desfechos abaixo com contagem e links de detalhe, e subtotal "Cards em andamento" calculado só com etapas abertas.
7. THE "Leads por origem" e "Leads por responsável" SHALL ser barras horizontais em ordem decrescente com números à direita, preservando "Sem origem registrada" e "Sem responsável"; a conversão SHALL permanecer indicador numérico, por exemplo "20% · 3 de 15 cards".
8. THE gráficos SHALL usar superfícies neutras e tokens (roxo para entregas e seleção, azul para propostas, verde para ganhos, vermelho para atraso e perda), preenchimentos sólidos sem hachura, gradiente, sombra ou trilha, séries diferenciadas também por texto, posição e ordem; rótulos de 14 px, total principal de 28 a 32 px, de 3 a 5 linhas de grade sem marcas fracionárias; área plotada na largura do cartão; cartões alinhados pelo topo.
9. THE Visao Geral SHALL mostrar até seis itens em "Atenção agora" com "Ver todos" que expande a lista na própria seção.
10. THE valor SHALL aparecer antes de qualquer interação; tooltip só acrescenta contexto; cada gráfico SHALL ter "Ver dados" (tabela dos mesmos valores), a página SHALL ter "Pular para o conteúdo", foco visível e retorno do foco ao fechar o detalhe.
11. THE comparação com o período anterior SHALL identificar os dois intervalos; zero observado SHALL ser diferente de dado indisponível; itens sem permissão de detalhar SHALL manter a contagem e informar quantos estão ocultos; as regras de acesso das APIs permanecem.
12. THE entrega SHALL incluir capturas antes e depois (mesmo perfil, período e filtros), com aproximação do gráfico de entregas, validação em desktop e 360/390 px nos temas claro e escuro, e PR #17 atualizado; o merge fica com o dono.
