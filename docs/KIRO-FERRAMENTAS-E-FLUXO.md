# Kiro: recursos e fluxo recomendado para este projeto

Pesquisa nas fontes oficiais do Kiro, consultada em 2026-12-04. A lista de recursos e disponibilidade pode mudar por versão, plano, região e cliente; confira o changelog antes de depender de uma função nova.

## Como Kiro organiza o trabalho

Kiro IDE, CLI, Web e Mobile usam o mesmo agente-base. O IDE tem recursos próprios de edição, indexação e Specs; steering, hooks, MCP, agentes personalizados, skills e powers são conceitos do agente e podem ter suporte em várias superfícies.

| Recurso | Melhor uso neste projeto | Cuidados para qualidade e custo |
|---|---|---|
| **Steering** (`.kiro/steering/`) | Regras estáveis: contexto do produto EJ, arquitetura, identidade visual, segurança e práticas do repositório. | É carregado como contexto; manter curto e sem duplicar AGENTS, README e docs. Se uma regra deve valer sempre, registrar aqui. |
| **Memory** | Preferências pessoais e aprendizados úteis entre sessões. Desde IDE 1.6.2 pode sincronizar entre dispositivos, importar/exportar memórias de outros assistentes e mostrar frequência de uso. | Sincronização é opcional para a conta. Revisar antes de importar; não guardar segredos. Regras obrigatórias do projeto continuam em steering, que é versionado com o repositório. |
| **Specs** | Funcionalidades amplas: requisitos/aceite → desenho técnico → tarefas verificáveis. Bugfix Specs para investigar causa e prevenir regressões. | Para mudança pequena e bem definida, usar uma tarefa curta; Quick Spec evita gates e só é adequado quando os requisitos já estão claros. Analisar lacunas de requisito antes de implementar algo ambíguo. |
| **Skills** (`.kiro/skills/`) | Procedimentos especializados e repetíveis, como revisar uma alteração de Prisma ou fazer revisão visual. | Carregamento progressivo: Kiro descobre nome/descrição e abre o conteúdo quando a tarefa combina. Criar só quando o fluxo se repete; descrição precisa e conteúdo acionável. Agentes personalizados precisam declarar as skills em `resources`. |
| **Hooks** (`.kiro/hooks/`) | Automação determinística: impedir comandos perigosos sem precondições, atualizar arquivo derivado ou fazer checagem curta ao finalizar. | Evitar build/teste caro a cada gravação. Permission Request Hooks podem responder a prompts de ferramenta; manter regras estreitas, seguras e auditáveis. |
| **Agentes personalizados** | Perfis com escopo e ferramentas restritas, por exemplo explorador de arquitetura ou revisor visual. | Steering não é incluído automaticamente em todos os agentes personalizados; declarar recursos. Agente adicional custa contexto/execução; usar quando a tarefa puder ser isolada. |
| **Workflows / multi-agent** (`.kiro/workflows/`) | Tarefa grande que ganha com etapas explícitas, agentes especializados e uma revisão independente. É possível aprovar o plano e acompanhar/pausar cada etapa. | Agentes e sessões adicionais consomem mais contexto/créditos. Para economizar, manter **Only when asked** e usar workflow só quando a tarefa for realmente ampla; tarefas pequenas ficam no chat atual. |
| **MCP** | Conectar ferramentas/fontes externas quando o código e as fontes locais não bastam. | Cada servidor adiciona ferramentas/contexto. Instalar apenas o necessário e verificar origem, permissões, OAuth e segredos. |
| **Powers** | Pacotes que unem MCP, skills e conhecimento para uma integração/domínio específico e ativam conforme contexto. | Não instalar vários por precaução: contexto e ferramentas demais podem aumentar ruído e custo. Avaliar primeiro se skill, MCP ou docs oficiais já resolvem. |
| **Sessões na nuvem** | Deixar tarefa longa rodando em sandbox gerenciado e retomar no IDE, web ou celular. Aprovações aguardam você se estiver desconectado. | Repositório conectado é clonado no servidor; arquivos locais não commitados não são enviados. Para este projeto, publicar a branch antes de começar; verificar dados e segredos enviados ao ambiente. |
| **Dev Containers / Remote SSH** | Reproduzir dependências do projeto em container ou trabalhar em máquina Linux remota. | Só vale ativar se houver Docker/host remoto e um problema concreto de ambiente. Revisar `.devcontainer` e host SSH antes de executar código. |
| **Approve for me** | Permitir que Kiro aprove ações que julgar rotineiras e seguras, bloqueie as arriscadas e pergunte quando não tiver certeza. | Não equivale a aprovar tudo nem garante que a tarefa continuará sem interrupções. Regras explícitas de negar/perguntar/aprovar vêm primeiro. Usar para reduzir prompts repetitivos, mantendo limites claros. |
| **Kiro Reviewer** | Revisão auxiliar depois de uma alteração, antes de PR, quando disponível. | Em prévia no changelog consultado: IDE local, agente padrão, limitado para mudanças grandes, usa créditos e pode não estar habilitado em toda conta/região. Não substitui revisão humana nem testes. |
| **Checkpoints / fork / compaction** | Recuperar estado, experimentar alternativa de prompt sem perder a conversa, ou continuar chat longo. | Após compaction, conferir se steering/skills relevantes continuam carregados; registrar decisões duráveis fora do transcript. |

## Fluxo recomendado para o trabalho da EJ

1. **Tarefa pequena e visual:** prompt delimitado, componentes/telas afetados, aceite, checagem visual; não gerar spec completa.
2. **Bug reproduzível:** usar Bugfix Spec se envolver múltiplas camadas, regra de acesso ou risco de regressão; pedir reprodução, causa-raiz e correção mínima.
3. **Feature ou mudança de dados:** Feature Spec com requisito, arquitetura, migração e tarefas; validar os requisitos antes de implementar.
4. **Antes de cada solicitação ao Kiro:** escolher modelo/esforço pela dificuldade e custo; informar isso explicitamente à pessoa usuária junto do prompt, incluindo modo e política de alteração.
5. **Antes de sugerir skill:** conferir se existe um procedimento reutilizável e se o steering/spec não bastam. Para tarefa única, não criar skill.
6. **Ao concluir:** resumo curto de arquivos alterados, decisão técnica, checagens realmente executadas e pendências. Não afirmar teste, build, upload ou revisão que não ocorreu.

Para este produto, as orientações permanentes atuais são: cada EJ poderá ter estrutura e nomenclatura próprias; SciTec é a implementação inicial, não um molde obrigatório; manter a identidade roxa e os temas claro/escuro; privilegiar UI corporativa, funcional e arredondada; e separar mudanças de navegação, dados e lógica em etapas revisáveis.

## Recursos recentes confirmados no changelog

- **Kiro IDE 1.6.32, 2026-12-02:** versão IDE mais recente listada nesta consulta; reforça Workspace Trust e valida links de instalação MCP.
- **Kiro Reviewer, IDE 1.6.8, 2026-12-01:** revisão assistida em prévia; usa créditos e, no lançamento, tinha limites por tamanho da alteração. Deixar em “Only when asked” para evitar revisão automática e custo inesperado.
- **Memory Across Devices, IDE 1.6.2, 2026-11-30:** sincroniza memórias da conta, permite importar/exportar e mostra uso. Para este projeto, sincronizar só se for útil entre dispositivos; preferências globais podem ir para Memory, requisitos de produto e regras de engenharia ficam no steering versionado.
- **Approve for me, IDE 1.4.154, 2026-11-10:** pode aceitar ações avaliadas como seguras, bloquear as inseguras e pedir decisão se houver dúvida. É uma forma mais controlada de reduzir interrupções do que aprovar automaticamente tudo.
- **Sessões Cloud, Remote SSH e Dev Containers, IDE 1.5.11, 2026-11-20:** continuar em sandbox Kiro ou usar ambiente Linux/container próprio. Sessões Cloud clonam o remoto e não incluem alterações que estejam apenas no computador local.
- **Workflows multi-agent:** úteis para tarefa grande com plano, implementação e revisão separada; têm custo de contexto maior. Manter “Only when asked” como padrão econômico e pedir workflow explicitamente nas mudanças amplas.

O changelog oficial consultado em 4/12/2026 mostrava 1.6.32 como a versão IDE mais recente listada. A janela “What’s new” da captura agrupa capacidades de versões diferentes; não significa que todas chegaram numa única atualização. Confirmar no próprio Kiro se auto-update, disponibilidade regional e recursos do plano estão habilitados.

## Configuração recomendada para o momento

- **Memory:** habilitar se quiser persistir preferências pessoais; manter sincronização desligada até decidir que quer usar as mesmas memórias em todos os dispositivos. Importar apenas memórias revisadas e sem informações sensíveis.
- **Workflows:** deixar em “Only when asked” para segurar o gasto de créditos. Pedir workflow para arquitetura ampla, migração ou entrega com revisão independente; não para ajustes pequenos.
- **Approve for me:** pode reduzir prompts de ações repetitivas, mas não é um modo de almoço garantido: ações incertas ainda pedem resposta. Usar depois de revisar regras de permissão; não liberar comandos ou integrações indiscriminadamente.
- **Cloud Sessions:** não iniciar para o estado atual do projeto enquanto houver alterações só locais. Primeiro publicar a branch desejada; a sessão remota parte do repositório conectado.
- **Dev Containers / Remote SSH:** deixar para quando houver necessidade de padronizar dependências entre desenvolvedores ou trabalhar num host remoto. Não são pré-requisitos para continuar desenvolvendo localmente.

## Fontes oficiais

- [Como Kiro funciona](https://kiro.dev/docs/how-kiro-works/)
- [Specs](https://kiro.dev/docs/specs/)
- [Steering](https://kiro.dev/docs/steering/)
- [Memory](https://kiro.dev/docs/memory/)
- [Novidades de Memory entre dispositivos](https://kiro.dev/blog/memory/)
- [Skills](https://kiro.dev/docs/skills/)
- [Hooks](https://kiro.dev/docs/hooks/)
- [Agentes personalizados](https://kiro.dev/docs/custom-agents/)
- [Workflows](https://kiro.dev/docs/workflows/)
- [MCP](https://kiro.dev/docs/cli/mcp/)
- [Powers](https://kiro.dev/docs/powers/)
- [Sessões Cloud](https://kiro.dev/docs/cloud-sessions/)
- [Ambientes remotos](https://kiro.dev/docs/ide/remote-development/)
- [Permissões e Approve for me](https://kiro.dev/docs/cli/chat/permissions/)
- [Changelog do IDE](https://kiro.dev/changelog/ide/)
