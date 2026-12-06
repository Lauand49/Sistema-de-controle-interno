---
inclusion: manual
---

# Fluxo de trabalho com recursos do Kiro

Use estas orientações quando a pessoa pedir planejamento do trabalho do Kiro, criação de steering/spec/skill/hook/workflow/agente, ou orientação sobre sessões locais/remotas:

- Leia `docs/KIRO-FERRAMENTAS-E-FLUXO.md` para comparar os recursos e confirmar qual se encaixa. Não carregue esse guia em tarefas comuns de implementação.
- Prefira steering curto para regras permanentes, Specs para features amplas ou bugs de várias camadas, e prompts delimitados para mudanças pequenas.
- Antes de criar skill, confirme que existe um procedimento recorrente que merece ser reutilizado; não crie skill para uma única tarefa.
- Use hooks apenas para ações determinísticas e baratas. Não rode build ou suíte de testes a cada gravação.
- Use agents, workflows, MCPs e Powers somente quando resolverem uma necessidade concreta; mais sessões e ferramentas podem aumentar o consumo de créditos e contexto.
- Sessões Cloud trabalham sobre uma cópia clonada do repositório, não sobre arquivos locais não publicados. Confira branch, remoto e segredos antes de usar.
- Para este produto, preserve: cópias adaptáveis a estruturas diferentes de EJ; SciTec como primeira referência; marca roxa, temas claro/escuro e interface funcional com cantos arredondados.
- As versões e recursos do Kiro mudam; confirme o changelog e a disponibilidade na conta antes de instruir alguém a usar recurso recente ou em prévia.
