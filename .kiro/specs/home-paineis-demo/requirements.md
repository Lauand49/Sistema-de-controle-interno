# Requirements Document

## Introduction

Etapa 11 do Sistema Interno SciTec jr. (branch `etapa-11-home-paineis`, a partir de `etapa-10-fluxo-comercial`). Três lotes, nesta ordem: (1) corrigir os indicadores da página inicial, que hoje identificam propostas e ganhos pelo nome das colunas e somam todos os cards em "Cards Ativos"; (2) acrescentar gráficos aos painéis de Negócios, de Projetos e da Presidência; (3) montar uma demonstração com dados fictícios no banco `scitec_test`, com capturas em desktop e celular. O piloto com Negócios e Projetos só começa depois da avaliação do dono.

Pontos de partida: `.kiro/specs/dashboards/` (painéis, períodos, escopo), `.kiro/specs/fluxo-comercial-funil-dashboard/` (Tipo_de_Etapa, Evento_Comercial, métricas comerciais, D-32 a D-35) e `.kiro/specs/execucao-projetos/` (status de projeto, prazos, pendências do cliente).

## Glossary

- **Sistema**: o Sistema Interno SciTec jr.
- **Home**: a página `/` (`app/page.tsx`).
- **API_Home**: rota `GET /api/home`, que monta os dados da Home no servidor para a pessoa da sessão.
- **Metricas_Comerciais**: o resultado de `calculateCommercialMetrics` sobre `loadCommercialAggregates` (`lib/dashboards/`), as mesmas do Painel_de_Negocios.
- **Ganho_Comercial**: o indicador "ganhos" das Metricas_Comerciais. Não é faturamento nem pagamento recebido.
- **Card_Ativo**: Card em Etapa aberta, isto é, Etapa não final cujo tipo efetivo não é ganho nem perdido, e sem `cancelledAt`.
- **Tipo_Efetivo**: `stageType` da Etapa quando classificada; `phaseKind(nome)` quando `NAO_CLASSIFICADA` (regra legada).
- **Proposta_Pendente**: Card_Ativo em Etapa de Tipo_Efetivo RP.
- **Proxima_Reuniao**: `CardMeeting` não oculta, sem `heldAt`, com `scheduledAt` entre agora e 14 dias depois.
- **Tarefa_Atrasada**: tarefa aberta (TODO ou IN_PROGRESS) com prazo em dia anterior a hoje, pela regra já usada nos painéis.
- **Projeto_Com_Atencao**: projeto aberto com etapa atrasada ou pendência do cliente aberta (`ClientPendency` sem `endedAt`).
- **Grafico**: componente de barras em SVG e HTML com o valor escrito em cada barra e uma tabela equivalente, construído com os tokens do Tailwind.
- **Situacao_Atual**: indicador calculado sobre o estado de agora, sem depender do período.
- **Atividade_no_Periodo**: indicador calculado sobre eventos com data dentro do período escolhido.
- **Dados_Demonstrativos**: registros fictícios com o prefixo `[DEMO]`, gravados somente em `scitec_test`.

## Requirements

### Requirement 1: Indicadores comerciais da Home

**User Story:** Como membro da EJ, quero que a Home mostre os mesmos números do painel de Negócios, para não ver valores diferentes em cada tela.

#### Acceptance Criteria

1. THE API_Home SHALL calcular propostas e ganhos com as Metricas_Comerciais, para o mesmo período e a mesma unidade de vendas usados pelo Painel_de_Negocios.
2. THE API_Home SHALL calcular Cards_Ativos pelo Tipo_Efetivo de cada Etapa, excluindo Etapas finais, Etapas de tipo ganho ou perdido e Cards com `cancelledAt`.
3. WHILE uma Etapa for `NAO_CLASSIFICADA`, THE API_Home SHALL decidir o tipo da Etapa por `phaseKind(nome)`, como no fluxo legado.
4. THE API_Home SHALL contar somente Cards de unidades que a pessoa pode ver por `canViewUnit`.
5. WHERE a pessoa não puder ver o painel da unidade de vendas, THE API_Home SHALL omitir as Metricas_Comerciais da resposta.
6. THE Home SHALL rotular o Ganho_Comercial como ganho comercial e SHALL NOT apresentá-lo como faturamento ou pagamento recebido.

### Requirement 2: Home orientada à ação

**User Story:** Como membro da EJ, quero ver ao entrar o que preciso fazer, para agir sem procurar em cada tela.

#### Acceptance Criteria

1. THE Home SHALL mostrar as Proximas_Reunioes em ordem de data, no máximo 5, cada uma com link para o Card.
2. THE Home SHALL mostrar as Propostas_Pendentes, no máximo 5, cada uma com link para o Card.
3. THE Home SHALL mostrar as Tarefas_Atrasadas atribuídas à pessoa, no máximo 5, com link para as tarefas.
4. THE Home SHALL mostrar os Projetos_Com_Atencao cujo detalhe a pessoa pode ver por `canViewProjectDetail`, no máximo 5, com link para o projeto.
5. THE API_Home SHALL incluir em cada seção somente dados que a pessoa pode acessar pelas funções de `lib/permissions.ts`.
6. WHILE os dados estiverem carregando, THE Home SHALL mostrar o estado de carregamento de `components/ui`.
7. WHEN uma seção não tiver itens, THE Home SHALL mostrar uma mensagem de vazio em português.
8. IF a API_Home falhar, THEN THE Home SHALL mostrar a mensagem de erro com a ação "Tentar de novo", sem exibir números parciais como se fossem válidos.

### Requirement 3: Gráficos do painel de Negócios

**User Story:** Como gestor de Negócios, quero ver em gráficos onde estão os cards, os leads e os ganhos, para entender o funil rápido.

#### Acceptance Criteria

1. THE Painel_de_Negocios SHALL mostrar um Grafico de cards por Etapa, rotulado como Situacao_Atual.
2. THE Painel_de_Negocios SHALL mostrar um Grafico de leads por status, rotulado como Situacao_Atual.
3. WHERE o período escolhido tiver data inicial e existir ao menos um Primeiro_Fechamento de Ganho_Vigente no período, THE Painel_de_Negocios SHALL mostrar a série semanal de ganhos, rotulada como Atividade_no_Periodo.
4. THE Sistema SHALL calcular a série semanal de modo que a soma das semanas seja igual ao indicador de ganhos do mesmo período.
5. IF o período for "tudo" ou não houver ganhos no período, THEN THE Painel_de_Negocios SHALL omitir a série e SHALL mostrar o motivo em texto.

### Requirement 4: Gráficos do painel de Projetos e da Presidência

**User Story:** Como Diretoria de Projetos e Presidência, quero ver o estado dos projetos e as pendências, para cobrar quem precisa agir.

#### Acceptance Criteria

1. THE Painel_de_Execucao SHALL mostrar um Grafico de projetos por status, rotulado como Situacao_Atual.
2. WHERE a pessoa puder ver o detalhe operacional, THE Painel_de_Execucao SHALL mostrar as etapas atrasadas e as pendências do cliente abertas, com o projeto, a unidade e a data de início da pendência.
3. WHERE a pessoa for da Presidência ou da Vice-Presidência, THE tela de painéis SHALL reunir os indicadores comerciais e de projetos que ela pode ver.
4. THE Sistema SHALL calcular os gráficos no servidor por agregação, sem enviar ao navegador valores de campos de Cards.

### Requirement 5: Legibilidade e acessibilidade dos gráficos

**User Story:** Como membro da EJ, quero ler os gráficos no celular e nos dois temas, sem depender de cor ou de passar o mouse.

#### Acceptance Criteria

1. THE Grafico SHALL escrever o valor numérico de cada barra em texto visível.
2. THE Grafico SHALL oferecer uma tabela equivalente acessível a leitores de tela.
3. THE Grafico SHALL usar somente os tokens do Tailwind e funcionar nos temas claro e escuro.
4. THE Grafico SHALL caber em telas de 360 px de largura sem rolagem horizontal da página.
5. THE Grafico SHALL indicar em texto se o indicador é Situacao_Atual ou Atividade_no_Periodo.

### Requirement 6: Demonstração com dados fictícios

**User Story:** Como dono do sistema, quero ver o dashboard com dados de uma EJ fictícia, para avaliar antes do piloto.

#### Acceptance Criteria

1. THE Sistema SHALL gravar Dados_Demonstrativos somente em banco cujo nome termina em `_test`, lido de `TEST_DATABASE_URL` e verificado por `assertTestDatabase`.
2. THE script de demonstração SHALL NOT ler `DATABASE_URL`, SHALL NOT apagar registros sem o prefixo `[DEMO]` e SHALL poder ser repetido sem duplicar registros.
3. THE Dados_Demonstrativos SHALL incluir projetos de site, software e dados, propostas ganhas e perdidas, etapas em andamento e atrasadas, pendências do cliente e tarefas com prazos diferentes, sem nomes reais de clientes ou membros.
4. THE Interface SHALL identificar os Dados_Demonstrativos pelo prefixo `[DEMO]` nos nomes.
5. THE validação da demonstração SHALL comparar os números exibidos com consultas diretas ao banco `scitec_test`.

### Requirement 7: Qualidade

**User Story:** Como mantenedor, quero a etapa testada, para publicar sem regressão.

#### Acceptance Criteria

1. THE Sistema SHALL manter `npm test`, `npx tsc --noEmit` e `npm run build` passando.
2. THE Sistema SHALL ter testes de integração da API_Home e dos novos agregados, rodados com `npm run test:int` em `scitec_test`.
3. THE Sistema SHALL respeitar `tests/ui/design-guard.test.ts`.
