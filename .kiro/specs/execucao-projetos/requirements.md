# Requirements Document

> Execução pós-venda dos projetos.

## Introduction

Esta Spec define o acompanhamento operacional depois que uma oportunidade comercial é ganha. Ela é conectada a `.kiro/specs/fluxo-comercial-funil-dashboard/requirements.md` (chamada aqui de "Spec do fluxo comercial"): o Fechamento em GANHO só ocorre com o Plano_do_Projeto confirmado e cria um Projeto ligado ao Card; o Projeto acompanha as unidades participantes até a entrega.

Os fluxos e etapas variam por projeto. A proposta informa quais unidades participam e a sequência de trabalho; a IA pode sugerir essa estrutura a partir do PDF, e o Papel_Diretoria_de_Projetos confirma ou corrige o plano antes do Fechamento. A sequência de cada projeto é própria, pode omitir unidades e só pode ser alterada nas etapas que ainda não foram iniciadas.

Esta Spec também define como a estrutura organizacional (quem responde a quem, quem gerencia cada unidade e quem cobre uma gerência vaga) é representada **em dados configuráveis**, usando a estrutura da SciTec jr. como configuração inicial. Ela não cria tela completa de administração do organograma e não introduz multi-organização.

Este documento contém somente requisitos. Design e tarefas virão em etapas posteriores. Nenhum código, migração ou dado é alterado nesta etapa.

Estrutura do documento: glossário; (A) fatos encontrados no código; (B) decisões já definidas; (C) dúvidas de produto, resolvidas e abertas; (D) pendências técnicas para o desenho; requisitos em EARS; escopo excluído; rastreabilidade.

## Glossary

- **Sistema**: o Sistema Interno SciTec jr. (Next.js + Prisma + Postgres), no módulo de projetos, notificações e painéis.
- **Servidor**: as rotas de API do Sistema, que verificam sessão e permissão por `lib/permissions.ts`.
- **Interface**: telas e modais do Sistema, construídos com `components/ui` e os tokens de `docs/DESIGN.md`.
- **Card**: o `Card` do funil de vendas; representa a oportunidade comercial. O estado comercial do Card é separado do estado do Projeto.
- **Projeto**: registro operacional ligado a um único Card comercial ganho. Um Card tem no máximo um Projeto não cancelado por vez.
- **Estado_do_Projeto**: valor gravado do Projeto: `AGUARDANDO_ALOCACAO`, `EM_ANDAMENTO`, `CONCLUIDO` ou `CANCELADO`.
- **Status_Geral**: rótulo exibido no resumo do Projeto: "aguardando alocação", "em andamento", "atrasado", "concluído" ou "cancelado". "Atrasado" é calculado e nunca gravado.
- **Atrasado**: condição de um Projeto aberto (Estado_do_Projeto `AGUARDANDO_ALOCACAO` ou `EM_ANDAMENTO`) cujo Prazo_Efetivo geral já passou ou que tem Etapa_Ativa cujo Prazo_Efetivo já passou. O dia civil do prazo é comparado com o dia atual em America/Sao_Paulo, pela mesma convenção dos painéis atuais. Um prazo afetado por Pendencia_do_Cliente aberta não conta como vencido enquanto a espera durar. A Etapa_Ativa considerada é a liberada e ainda não concluída, inclusive a que não foi iniciada.
- **Unidade**: departamento ou setor, conforme a estrutura configurada para a EJ.
- **Plano_do_Projeto**: conjunto de unidades participantes, a ordem em que trabalham, a quantidade planejada de pessoas por unidade, o prazo geral e o prazo de cada unidade participante. Cada unidade aparece no máximo uma vez e o plano tem ao menos uma unidade para ser confirmado. É definido no Card antes do Fechamento e passa a ser a base do Projeto.
- **Etapa_do_Projeto**: trabalho de uma unidade participante, com posição na sequência, prazo, entrega esperada e gerente responsável.
- **Etapa_Ativa**: Etapa_do_Projeto já liberada (disponível ao gerente da unidade) e ainda não concluída. Há no máximo uma por vez.
- **Etapa_Iniciada**: Etapa_Ativa cujo Gerente_da_Unidade confirmou a Equipe_Ativa e acionou explicitamente o início. A liberação automática da etapa seguinte apenas a torna disponível; não a inicia.
- **Prazo_Original**: prazo definido na confirmação do Plano_do_Projeto; nunca é sobrescrito.
- **Prazo_Vigente**: prazo em vigor, igual ao Prazo_Original ou ao último novo prazo aprovado de uma Sugestao_de_Prazo. Os valores anteriores ficam no histórico.
- **Prazo_Efetivo**: Prazo_Vigente acrescido do total dos períodos de Pendencia_do_Cliente que afetaram aquele prazo (prazo geral, prazo da etapa afetada ou prazo de etapa futura). O Prazo_Original e o Prazo_Vigente permanecem preservados; o Prazo_Efetivo é calculado.
- **Pendencia_do_Cliente**: registro de uma dependência do cliente que impede avançar o trabalho, ligado a uma Etapa_do_Projeto não concluída (a etapa afetada), com motivo, início, fim e autor. Enquanto aberta, pausa o prazo geral, o prazo da etapa afetada e os prazos das etapas futuras; ao terminar, prorroga esses prazos pelo tempo pausado. Etapas concluídas não são afetadas.
- **Papel_Diretoria_de_Projetos**: papel configurável por dados, concedido a pessoas pela Presidência ou pela Vice-Presidência, que representa a Diretoria de Projetos. É o responsável geral de todo Projeto e a única autoridade de conclusão. Pode ter mais de uma pessoa titular.
- **Responsavel_Geral**: o Papel_Diretoria_de_Projetos; nenhuma pessoa específica é selecionada como responsável geral do Projeto.
- **Papel_de_Direcao**: papel de topo ou de diretoria na Estrutura_Organizacional (na configuração inicial: Presidência, Vice-Presidência, Diretoria de Projetos e Diretoria Comercial).
- **Estrutura_Organizacional**: configuração em dados que descreve os Papeis_de_Direcao, a quem cada um responde, a qual Papel_de_Direcao cada Unidade responde e quem é o gerente oficial de cada Unidade.
- **Superior_da_Unidade**: o Papel_de_Direcao imediatamente acima de uma Unidade na Estrutura_Organizacional.
- **Gerente_da_Unidade**: pessoa designada como gerente oficial de uma Unidade. Cada Unidade tem no máximo um gerente oficial; uma mesma pessoa pode ser gerente oficial de mais de uma Unidade, desde que seja membro ativo de cada uma (D-39). No modelo atual isso significa o seu único departamento mais os setores de que é membro; gerenciar dois ou mais departamentos é uma questão aberta (D-39).
- **Gerente_Ativo**: Gerente_da_Unidade cuja conta está ativa.
- **Vacancia**: situação de uma Unidade sem Gerente_Ativo (sem gerente oficial designado ou com o gerente oficial inativo).
- **Cadeia_de_Cobertura**: sequência de Papeis_de_Direcao que se obtém subindo a Estrutura_Organizacional a partir do Superior_da_Unidade até o topo.
- **Responsavel_Imediato**: os titulares ativos do Superior_da_Unidade de uma Unidade em Vacancia; se esse papel não tiver titular ativo, os titulares ativos do primeiro papel acima, na Cadeia_de_Cobertura, que tenha algum.
- **Delegacao_Temporaria**: ato explícito pelo qual o Responsavel_Imediato transfere as ações do gerente de uma Unidade em Vacancia a um assessor ativo da própria Unidade. Acrescenta as permissões delegadas sem retirar as do Responsavel_Imediato. É registrada, auditável e revogável a qualquer momento por quem a concedeu ou pela Presidência ou Vice-Presidência, e só tem efeito enquanto durar a Vacancia.
- **Nomeacao_Formal**: designação do gerente oficial de uma Unidade, registrada na auditoria, feita por quem a hierarquia autoriza.
- **Cobertura_de_Vacancia**: assunção temporária, pelo Responsavel_Imediato, ou delegação temporária a um assessor (Delegacao_Temporaria), de **todas** as permissões do gerente da Unidade em Vacancia (inclusive fora do fluxo de projetos, como aprovar usuários) e do recebimento das notificações correspondentes, enquanto durar a Vacancia.
- **Equipe_Ativa**: pessoas selecionadas pelo Gerente_da_Unidade para trabalhar na Etapa_do_Projeto atual. Os nomes ficam disponíveis durante a execução e não são mantidos após a conclusão nem após o cancelamento do Projeto.
- **Resumo_do_Projeto**: visão somente leitura, visível a todo Membro_Ativo, com nome, descrição breve, Valor_Previsto, PDF_da_Proposta (versão atual) e Status_Geral.
- **Detalhe_Operacional**: sequência e andamento das etapas, prazos por unidade, Equipe_Ativa, registros internos (notas, entregas, justificativas, sugestões, pendências e histórico) e ações de gestão do Projeto.
- **Membro_Ativo**: usuário com status `ATIVO`.
- **Valor_Final_Negociado**: valor acordado no fechamento comercial, mantido no Card; definido na Spec do fluxo comercial. O valor originalmente proposto (Valor_Original_da_Proposta) permanece separado.
- **Valor_Previsto**: o Valor_Final_Negociado atualmente confirmado no Card, exibido no Resumo_do_Projeto.
- **Valor_de_Projeto_Concluido**: Valor_Final_Negociado vigente no momento da conclusão do Projeto, congelado e somado ao indicador. Não representa valor faturado nem recebido.
- **Sugestao_de_Prazo**: proposta de novo prazo ou entrega registrada por um Gerente_da_Unidade de unidade participante para uma Etapa_Ativa ou futura da sua Unidade, ou para o prazo geral do Projeto, com motivo, pendente até a decisão do Papel_Diretoria_de_Projetos; só passa a valer depois de aprovada.
- **Notificacao_Interna**: aviso gravado para uma pessoa e exibido na Caixa_de_Notificacoes.
- **Caixa_de_Notificacoes**: lista das notificações da pessoa dentro do Sistema, com indicação de lidas e não lidas, acessível pelo menu.
- **Aviso_por_Email**: mensagem de e-mail que acompanha uma Notificacao_Interna.
- **Painel_de_Execucao**: painel de acompanhamento dos Projetos.
- **IA**: leitura do PDF_da_Proposta pelo Gemini já integrada ao Sistema (`lib/proposal-extraction.ts`).
- **Presidencia**: pessoas com `globalRole` `PRESIDENTE`. **Vice-Presidencia**: pessoas com `globalRole` `VICE_PRESIDENTE`.

---

## (A) Fatos encontrados no código

Verificados lendo os arquivos citados. Linhas com `~` são aproximadas.

- **F-1. Papéis globais.** `lib/permissions.ts` conhece só `GlobalRole` `PRESIDENTE` e `VICE_PRESIDENTE` (~55). Presidência e Vice acessam tudo (`canViewUnit`, ~169). Não existem Diretoria Comercial nem Diretoria de Projetos como papel, cargo ou unidade; a expressão "diretoria de projetos" só aparece em texto de um card do seed (`prisma/seed.ts` ~598).
- **F-2. Gerência hoje.** Nomear ou remover gerentes é `isGlobal` (`canManageManagers`, `lib/permissions.ts` ~200). Aprovar usuários no departamento exige ser Presidência/Vice ou gerente do departamento (`canApproveUserInto`, ~210). Um departamento e um setor têm no máximo um gerente: índices únicos parciais `User_one_manager_per_department` e `SectorMember_one_manager_per_sector` (`prisma/migrations/20260929000000_init/migration.sql` ~366-371). Cada pessoa pertence a no máximo um departamento (`User.departmentId`), e `docs/PLANO-INTEGRACAO.md` seção 4 define que nomear novo gerente rebaixa o anterior.
- **F-3. Unidades.** `DEPARTMENTS` (Negócios, AdmJurFin, Gente, Mídias) e `SECTORS` (Tecnologia e Software, Engenharia e Inovação, Design e Concepção, Ciência e Consultoria, Dados e Inteligência) são constantes em `lib/permissions.ts` (~13-26); `Unit` no banco tem `code`, `name` e `type` (`prisma/schema.prisma` ~88-99). Não há relação "unidade responde a papel" no modelo.
- **F-4. Notificações e e-mail.** Não há tabela de notificações, serviço de e-mail nem dependência de envio de e-mail (busca em `package.json`, `app`, `lib`, `components`, `prisma/schema.prisma`); o único mecanismo de aviso é o toast (`components/ui/ClientToaster.tsx`).
- **F-5. Prazos nos painéis.** O prazo de tarefas e solicitações é lido pela parte de data em UTC (`dueDayKey`, `lib/dashboards/period.ts` ~35) e "hoje" e os períodos usam America/Sao_Paulo (`docs/PLANO-INTEGRACAO.md` 8.3).
- **F-6. Painéis só com contagens.** `lib/dashboards/types.ts` (cabeçalho) declara que as respostas não expõem valores de campos de cards. O financeiro (`FinancialTransaction`) é restrito a AdmJurFin e Presidência (`canAccessFinance`, `lib/permissions.ts` ~354).
- **F-7. Não há entidade de projeto nem de contrato.** O objeto mais próximo é o `Card` (`prisma/schema.prisma` ~184-205). O diretório de pessoas ativas está em `/api/users` e é carregado por `ProfileContext`.
- **F-8. IA existente.** `extractProposalFromPdf` devolve apenas valor, escopo, validade, data de envio e observações (`lib/proposal-extraction.ts` ~17-24); não sugere unidades nem sequência. Os demais fatos do anexo e da extração estão na Spec do fluxo comercial.

## (B) Decisões já definidas

- **D-1. Criação e estados do Projeto.** O Fechamento em GANHO, que só ocorre com o Plano_do_Projeto confirmado, cria ou recupera de forma idempotente um Projeto ligado ao Card. Estados: `AGUARDANDO_ALOCACAO` (inicial), `EM_ANDAMENTO`, `CONCLUIDO`, `CANCELADO`. O Projeto passa de `AGUARDANDO_ALOCACAO` para `EM_ANDAMENTO` quando o gerente da primeira unidade confirma a equipe e inicia a etapa. Quem fecha continua sendo quem tem `canEditUnit` na unidade do Card.
- **D-2. Plano por projeto.** Cada Projeto tem unidades e sequência próprias; algumas unidades podem não participar. A ordem é sequencial, uma Etapa_Ativa por vez. Cada unidade aparece no máximo uma vez no plano e o plano tem ao menos uma unidade para ser confirmado.
- **D-3. Plano sugerido por IA.** Na RP, a IA pode sugerir unidades e sequência usando somente o que esteja identificável no PDF. O Papel_Diretoria_de_Projetos confirma ou corrige antes do Fechamento; o plano fica salvo no Card até o Fechamento. Alterar um plano confirmado exige nova confirmação do Papel_Diretoria_de_Projetos.
- **D-4. Responsável geral.** O Responsavel_Geral é o Papel_Diretoria_de_Projetos, que é a única autoridade que marca o Projeto como concluído. O papel é concedido pela Presidência ou pela Vice-Presidência, é configurável por dados e nunca é inferido pelo texto do nome de um cargo. Preservam-se as permissões próprias do papel e o histórico das ações. Nenhuma pessoa específica é selecionada como responsável geral.
- **D-5. Prazos e entregas.** O Fechamento exige prazo geral e prazo para cada unidade participante, definidos pelo Papel_Diretoria_de_Projetos no Plano_do_Projeto. A entrega esperada de cada etapa também é definida pelo papel, sem ser condição do Fechamento.
- **D-6. Alocação de pessoas.** O plano informa as unidades e a quantidade planejada de pessoas por unidade; a quantidade é meta, não trava. A primeira etapa é liberada para a unidade responsável alocar a equipe. O gerente escolhe a equipe, e o Sistema registra a quantidade real.
- **D-7. Notificações.** Cada aviso é uma Notificacao_Interna (Caixa_de_Notificacoes) mais Aviso_por_Email. A ação de negócio nunca depende do e-mail: a notificação interna é sempre gravada, o e-mail é tentado de novo e a falha fica visível a quem tem permissão.
- **D-8. Equipe.** A Equipe_Ativa é visível enquanto o Projeto estiver em andamento e é removida na conclusão e no cancelamento. Permanecem o Responsavel_Geral, as unidades, os prazos, as entregas, as justificativas e o histórico de ações.
- **D-9. Etapa de unidade.** A liberação automática da etapa seguinte apenas a disponibiliza. Uma etapa é iniciada quando o gerente confirma a equipe e aciona explicitamente o início. O gerente da unidade (ou quem estiver cobrindo a vacância) conclui a etapa com uma nota breve, podendo incluir link ou arquivo. A Diretoria e o gerente seguinte são avisados.
- **D-10. Alterações após o início.** O Papel_Diretoria_de_Projetos altera unidades e sequência somente de etapas ainda não iniciadas; gerentes afetados são avisados; etapas concluídas ficam preservadas. **Exceção:** o Papel_Diretoria_de_Projetos pode reabrir a última etapa concluída, com justificativa, enquanto a etapa seguinte ainda não tiver sido iniciada; a reabertura fica no histórico. Se a etapa seguinte estiver liberada e ainda não iniciada, ela volta para `PENDENTE`, preservando no histórico (evento) a liberação anterior, de modo que reste uma só etapa disponível por vez (D-26). Os prazos de uma etapa ativa ou futura mudam por Sugestao_de_Prazo aprovada (D-12).
- **D-11. Conclusão do Projeto.** Só o Papel_Diretoria_de_Projetos conclui, depois de todas as etapas previstas concluídas, registrando nota ou link da entrega final.
- **D-12. Ajuste de prazo.** O gerente pode sugerir ajuste de prazo para uma etapa ativa ou futura; O prazo geral também só muda por Sugestao_de_Prazo registrada por um gerente e aprovada pelo Papel_Diretoria_de_Projetos. O novo prazo só passa a valer após aprovação. A decisão e o motivo ficam no histórico.
- **D-13. Dependência do cliente.** Se houver dependência do cliente, o Sistema registra a pendência e pausa o prazo geral, o da etapa afetada e os das etapas futuras; ao terminar a espera, o fim é registrado, a contagem é retomada e esses prazos são prorrogados pelo tempo pausado. Etapas concluídas não mudam. As datas originais e o histórico são preservados. Registram e encerram a pendência somente o gerente da unidade afetada (ou quem cobre a vacância) e o Papel_Diretoria_de_Projetos.
- **D-14. Cancelamento da execução.** O Papel_Diretoria_de_Projetos cancela um Projeto em execução com justificativa, preservando o histórico, sem contar como concluído e mantendo o fechamento comercial como ganho.
- **D-15. Indicador de valor.** Ao concluir, o Valor_Final_Negociado vigente é congelado e somado, uma vez, ao Valor_de_Projeto_Concluido, separado de faturamento e recebimento.
- **D-16. Estrutura organizacional inicial (configuração, não regra fixa).** Presidência no topo; abaixo dela, Vice-Presidência, Diretoria de Projetos e Diretoria Comercial. A Vice-Presidência responde por AdmJurFin e Gente. A Diretoria de Projetos responde por Design e Concepção, Tecnologia e Software, Dados e Inteligência Artificial (a unidade `DADOS_INTELIGENCIA` do sistema atual; o nome exibido vem dos dados da Unidade), Ciência e Consultoria e Engenharia e Inovação. A Diretoria Comercial responde por Negócios e Mídias. Subsetores ficam fora de escopo. Assessores ficam abaixo dos gerentes. Essas relações são dados configuráveis, nunca regras fixas no código.
- **D-17. Gerência oficial única.** Cada Unidade tem um único gerente oficial. Uma mesma pessoa pode gerenciar mais de uma Unidade, desde que seja membro ativo de cada uma (D-37, D-39). Não existem gerências oficiais múltiplas para uma Unidade (esta decisão substitui a antiga previsão de gerente adicional concedido pela Presidência).
- **D-18. Vacância.** Se uma Unidade não tiver Gerente_Ativo, o Responsavel_Imediato pode assumir as ações do gerente ou delegá-las temporariamente a um assessor. Se não houver titular disponível nesse nível, a cobertura sobe pela hierarquia. A delegação é explícita, auditável e revogável por quem a concedeu ou pela Presidência ou Vice-Presidência; ela **acrescenta** as permissões delegadas ao assessor e o responsável acima mantém as suas próprias e pode continuar agindo pela unidade. Quem cobre ou recebe delegação tem **todas** as permissões do gerente da Unidade coberta, inclusive fora do fluxo de projetos, como aprovar usuários, e recebe as notificações correspondentes. Se ninguém autorizado estiver disponível, a ação é bloqueada e o Sistema sinaliza que é necessário designar alguém. A delegação só pode recair sobre um assessor ativo da própria unidade em vacância. Se o assessor delegado for nomeado gerente, registra-se a nomeação formal. A relação "Unidade responde a Papel_de_Direcao" é configurável.
- **D-19. Adaptabilidade.** Hierarquia, nomes, unidades, autoridade de conclusão e relações de reporte são dados configuráveis por cópia de EJ; o Sistema prepara o modelo de dados agora, sem tela completa de administração do organograma e sem multi-organização.
- **D-20. Relação com o ganho comercial.** Reabrir ou cancelar o ganho comercial só é permitido com Projeto `AGUARDANDO_ALOCACAO` (o Projeto é cancelado junto) ou `CANCELADO`; é bloqueado com Projeto `EM_ANDAMENTO` (a Diretoria cancela a execução primeiro) ou `CONCLUIDO`. O Ajuste_de_Valor é permitido até a conclusão do Projeto e bloqueado depois. O Projeto lê o valor do Card, sem cópia, até a conclusão. Cancelado o Projeto, o ganho pode ser revertido e um novo Fechamento cria outro Projeto.
- **D-21. Visibilidade.** Todo Membro_Ativo vê o Resumo_do_Projeto, inclusive o Valor_Previsto (o Valor_Final_Negociado atualmente confirmado no Card), o PDF_da_Proposta e o indicador Valor_de_Projeto_Concluido, somente para leitura. O Detalhe_Operacional é restrito ao Papel_Diretoria_de_Projetos, aos gerentes das unidades participantes (inclusive em Cobertura_de_Vacancia) e à Equipe_Ativa. A unidade de origem do Card vê o Card e o Resumo_do_Projeto e só vê o Detalhe_Operacional se também participar do Projeto. A visão resumida não concede edição nem movimentação. **Ajuste (D-28):** a Presidência e a Vice-Presidência também têm acesso ao Detalhe_Operacional de todo Projeto, somente para leitura, sem nenhuma permissão de escrita nova.
- **D-22. Status geral.** Cinco rótulos no resumo; "atrasado" é derivado (Projeto aberto com prazo geral vencido ou Etapa_Ativa com prazo vencido, considerando pausas).
- **D-23. Notificação interna.** É uma caixa dentro do Sistema (lista, não lidas, acesso pelo menu), além do e-mail.
- **D-24. Dados atuais.** Os registros atuais são de teste. Não criar histórico de execução a partir deles. A limpeza futura só será preparada quando a pessoa usuária declarar que a aplicação está pronta para uso real, preservando contas de acesso e configurações; nenhuma limpeza agora.
- **D-25. Nomeação de gerente.** A nomeação do gerente oficial de uma Unidade pode ser feita pela liderança responsável por ela (o Superior_da_Unidade), respeitando a hierarquia; a Presidência e a Vice-Presidência mantêm as permissões que já têm.
- **D-26. Reabertura de etapa e liberação.** Ao reabrir uma etapa concluída, se a etapa seguinte estiver liberada mas ainda não iniciada, ela volta para `PENDENTE`; a liberação anterior permanece no histórico (evento `STAGE_RELEASED`), não na coluna da etapa: o `releasedAt` é limpo (null) enquanto ela estiver `PENDENTE`, e uma nova liberação grava um novo `releasedAt`. Há no máximo uma etapa disponível por vez.
- **D-27. Delegação e revogação.** A delegação temporária a um assessor acrescenta as permissões delegadas: o responsável acima mantém as suas próprias permissões e pode continuar agindo pela unidade. A delegação pode ser revogada por quem a concedeu ou pela Presidência ou Vice-Presidência.
- **D-28. Detalhe para Presidência e Vice.** A Presidência e a Vice-Presidência têm acesso ao Detalhe_Operacional completo de todo Projeto (R8.3), somente para leitura. Isso não cria permissão de escrita: as ações de gestão continuam restritas a quem as recebe por esta Spec. Ajusta D-21.
- **D-29. Mudanças no plano.** Uma mudança no plano de etapas futuras (evento `FUTURE_STAGES_CHANGED`) notifica a Diretoria de Projetos (titulares do Papel_Diretoria_de_Projetos) e os gerentes das unidades afetadas, sujeito à regra de D-30 (R2.6, R9.3, R9.8).
- **D-30. Autor não é notificado.** Quem executa uma ação não recebe notificação sobre ela, em nenhum evento; a ação permanece no histórico do Projeto. Vale também quando a pessoa seria o único destinatário (R9.9).
- **D-31. Uma delegação ativa por unidade.** Uma Unidade só pode ter uma Delegacao_Temporaria ativa. Uma nova delegação é recusada com 409 `DELEGATION_ALREADY_ACTIVE` até que a atual seja revogada (R4.19).
- **D-32. Rótulos de quem exerce a gerência.** A Interface identifica quem assume a vacância como "Gerente em exercício por cobertura hierárquica" e quem recebeu delegação como "Gerente em exercício por delegação", sempre mantendo visível o cargo oficial da pessoa. Os textos são constantes em `lib/org/labels.ts` (R4.20).
- **D-33. Valor do projeto concluído.** Um Projeto concluído exibe o `completedValue` congelado (R6.10, R8.12), não o valor atual do Card (inclusive zero; D-41).
- **D-34. Valor final obrigatório.** Não é permitido concluir um Projeto sem valor final: erro 422 `FINAL_VALUE_REQUIRED`. O valor é decimal no formato `^\d+(\.\d{1,2})?$`. Repetir a conclusão de um Projeto já concluído é idempotente (R6.11, R6.12). O valor zero é aceito (D-41).
- **D-35. Política de e-mail.** Até cinco tentativas no total (a primeira conta) e timeout de dez segundos por tentativa (`EMAIL_MAX_ATTEMPTS` e `EMAIL_SEND_TIMEOUT_MS` em `lib/execucao/notify.ts`). Depois de um envio bem-sucedido, não há lembrete nem outro e-mail por falta de resposta (R9.10).
- **D-36. Falha ao carregar a hierarquia.** Se a hierarquia organizacional não carregar, ficam bloqueadas só as ações de projeto e de organização que dependem dela, inclusive para Presidência e Vice; não se recorre às permissões antigas. As demais áreas do Sistema seguem com a derivação atual (R11.14). **Ajuste (D-38, D-40):** o bloqueio é o erro `OrgUnavailableError` (503 `ORG_UNAVAILABLE`), e a leitura do detalhe, que monta a autoridade por etapa, também falha com 503 para Presidente e Vice. O texto anterior, que mantinha a leitura com hierarquia indisponível, deixou de valer.
- **D-37. Gerente é membro da unidade.** A pessoa nomeada gerente oficial deve ser membro ativo da unidade (departamento: `User.departmentId`; setor: `SectorMember`); caso contrário, 422 `MANAGER_NOT_MEMBER`. Sem pessoa elegível, aplicam-se a cobertura e a delegação de D-18. Isso substitui a possibilidade de gerir um departamento alheio e ajusta D-17 e R4.1: "uma pessoa em várias unidades" significa o seu departamento e os setores de que é membro (R4.21; ver D-39 e D-47).
- **D-38. Autorização no servidor, sem carga global por requisição.** A interface pode mostrar cargo e permissões do perfil (`/api/me`, que devolve um resumo `org` **não autoritativo**) para orientar a navegação, mas essa informação nunca é a fonte final. O servidor valida cada ação protegida com dados atuais e necessários àquela ação: carga escopada às unidades que a ação toca (`loadActorOrgForUnits`, `loadUnitAuthorities` em `lib/org/load.ts`), sem carregar a hierarquia inteira em toda requisição autenticada (`getActor`/`withAuth` devolvem só dados básicos, sem `org`). A verificação **falha fechada**: se a leitura falhar, `OrgUnavailableError` (503 `ORG_UNAVAILABLE`, erro temporário) vale para **todos**, inclusive Presidência e Vice, nas ações que dependem da hierarquia; as demais áreas seguem. O servidor não confia em permissões enviadas pelo navegador e não usa cache de autorização: uma delegação revogada deixa de valer na próxima verificação (R4.18, R11.9, R11.14). Substitui o texto anterior de que `Person.org` era recalculado em toda requisição autenticada.
- **D-39. Uma pessoa gerencia várias unidades, sendo membro ativo de cada uma; um único gerente oficial por unidade.** No modelo de dados atual, `User.departmentId` é único (uma pessoa pertence a UM departamento) e `SectorMember` permite VÁRIOS setores. Logo, hoje "várias unidades" significa o próprio departamento mais os setores de que a pessoa é membro. Gerenciar DOIS OU MAIS DEPARTAMENTOS exigiria associação a vários departamentos, que é mudança de dados fora do escopo decidido; foi registrado como questão C-12, **fechada em D-48** (fora do escopo); o modelo não é alterado (R4.1, R4.21).
- **D-40. Leitura do detalhe por Presidência e Vice.** Presidência e Vice leem o Detalhe_Operacional sem nenhuma permissão nova de escrita (D-28). Com a hierarquia indisponível, a leitura do detalhe, que monta a autoridade por etapa, também falha com 503 temporário (D-38); o texto antigo que mantinha essa leitura foi removido (R8.13, R11.14).
- **D-41. Valor final zero.** A conclusão aceita R$ 0,00 (`'0'`, `'0.0'`, `'0.00'`) e recusa valor ausente, vazio ou inválido com 422 `FINAL_VALUE_REQUIRED`. O projeto concluído exibe o `completedValue` congelado, inclusive zero ("R$ 0,00"). Substitui a antiga observação aberta sobre `0.00` (R6.11, R6.14).
- **D-42. Aviso de alteração de plano.** Alterações de plano (`FUTURE_STAGES_CHANGED`) avisam a Diretoria de Projetos e os gerentes das unidades afetadas; o autor da ação não é notificado e a ação permanece no histórico (reforça D-29 e D-30; R9.8, R9.9).
- **D-43. Uma delegação ativa por unidade.** Uma nova delegação é recusada (409 `DELEGATION_ALREADY_ACTIVE`) enquanto houver outra ativa na unidade (reforça D-31; R4.19).
- **D-44. Cargo oficial e rótulo de exercício separados.** `personTitle` devolve só o cargo oficial; os rótulos de exercício (cobertura e delegação) vêm separados em `personActingLabels`. `StageAuthorityDTO` traz o rótulo da etapa em `actingLabel` e, em cada pessoa de `people`, `officialTitle` e `actingLabel` em campos distintos. A interface (Bloco 4) deve exibir os dois lado a lado; os DTOs de membros e de painéis ganharão um campo `actingLabels` quando a interface exigir. Substitui o texto anterior de que `personTitle` acrescentava o rótulo (ajusta D-32, R4.20).
- **D-45. Remover etapa futura com histórico é bloqueado.** `changeFuturePlan` que remove uma etapa futura com histórico ligado (`ClientPendency`, `ProjectDeadlineSuggestion` ou `ProjectEvent` com `metadata.stageId`, **inclusive** os eventos de liberação `STAGE_RELEASED` e `STAGE_RELEASE_REVERTED`, conforme D-49) é recusada com `ExecucaoError` `STAGE_HAS_HISTORY` (409) e nada é apagado (R2.14). **Ajuste (D-49):** a exceção dos eventos de liberação foi retirada; qualquer evento ligado à etapa conta como histórico.
- **D-46. Política de e-mail.** Até cinco tentativas no total (a primeira conta), timeout de dez segundos por tentativa e nenhuma mensagem adicional depois de envio bem-sucedido; vale o texto de D-35 (R9.10), sem mudança.
- **D-47. Gerente nomeado é membro ativo da unidade.** Vale o texto de D-37 (R4.21): fora da unidade, 422 `MANAGER_NOT_MEMBER`. É a base de D-39.
- **D-48. Um departamento e vários setores por pessoa.** Cada pessoa pertence a UM departamento (`User.departmentId`) e pode participar de VÁRIOS setores (`SectorMember`); isso confirma o modelo atual. Fecha a questão C-12: a gerência de vários departamentos fica **fora** do escopo. "Várias unidades" significa o próprio departamento mais os setores de que a pessoa é membro ativo, e cada unidade tem um único gerente oficial (confirma D-39 e D-47; R4.1, R4.21).
- **D-49. Qualquer evento impede remover etapa futura.** QUALQUER evento ligado à etapa, inclusive `STAGE_RELEASED` e `STAGE_RELEASE_REVERTED`, impede a remoção da etapa futura: a alteração é recusada com 409 `STAGE_HAS_HISTORY` e nada é apagado. Substitui a exceção dos eventos de liberação registrada em D-45 (R2.14).
- **D-50. Cobertura e delegação valem também fora dos projetos.** A cobertura hierárquica e a delegação concedem as permissões de gerente também FORA dos projetos: funil, card, campos, tarefas, solicitações, leads, auditoria, usuários e painéis. A verificação é escopada por ação, com `loadActorOrgForUnits`/`loadUnitAuthorities` por meio do helper `withUnitOrg`, **falha fechada** com 503 `ORG_UNAVAILABLE`, sem cache de autorização e sem carregar a hierarquia inteira em toda requisição (reforça D-38). Fecha o conflito entre R4.6 e D-18 apontado em "Conflitos e pontos abertos" do `design.md`; a implementação está em andamento (rotas de cards/pipes/fields, tasks/requests/leads, audit/users/dashboards).
- **D-51. Capacidade `COMMERCIAL_EDITOR` para autoria comercial.** Quem fecha ou reverte o ganho por `canEditUnit` é registrado com `COMMERCIAL_EDITOR`, mesmo que também seja gerente, porque a capacidade descreve a autorização usada naquela ação comercial, não todos os papéis da pessoa. O rótulo no histórico será "Edição comercial do Card". Nenhum indicador ou relatório será alterado para agrupar por essa capacidade. O valor é aceito no contrato de eventos e não concede permissões nem altera a autoridade para ações de execução. A implementação aditiva fica nas tarefas 12.1 e 12.2 do `tasks.md`.

## (C) Dúvidas de produto

### Resolvidas (não reabrir)

| Dúvida | Resposta registrada |
|---|---|
| C-1 Gatilho de `EM_ANDAMENTO` | O gerente da primeira unidade confirma a equipe e inicia a etapa (D-1). |
| C-2 O que é "etapa iniciada" | O gerente confirma a equipe e aciona explicitamente o início; a liberação automática só disponibiliza a etapa (D-9). |
| C-3 Prazos antes do Fechamento | O Fechamento exige prazo geral e prazo de cada unidade participante (D-5). |
| C-4 Sugestão de prazo em etapa iniciada | O gerente pode sugerir para etapa ativa ou futura; a Diretoria aprova ou recusa (D-12). |
| C-5 Vacância sem titular acima | A cobertura sobe pela hierarquia; sem ninguém autorizado, a ação é bloqueada e sinalizada (D-18). |
| C-6 Alcance da cobertura | Todas as permissões do gerente da unidade coberta, inclusive fora de projetos (D-18). |
| C-7 Valor previsto | O Valor_Final_Negociado atualmente confirmado no Card; o valor original permanece separado (D-21). |
| C-8 Unidade de origem e detalhe | Vê o Card e o resumo; o detalhe só se também participar do Projeto (D-21). |
| C-11 Quem pode receber uma delegação temporária | Assessores ativos da própria unidade em vacância (D-18, R4.10, R4.11). |
| C-10 Prazo geral depois do Fechamento | Só muda por Sugestao_de_Prazo registrada por um gerente de unidade participante e aprovada pelo Papel_Diretoria_de_Projetos (D-12, R3.2, R3.4). |
| C-9 Quem registra a pendência do cliente | O gerente da unidade da etapa afetada (ou quem cobre a vacância) e o Papel_Diretoria_de_Projetos, para registrar e para encerrar (D-13, R3.14). |

### Abertas (dependem do usuário)

| Dúvida | Situação |
|---|---|
| C-12 Uma pessoa pode gerenciar dois ou mais **departamentos**? | **Fechada (D-48).** Cada pessoa pertence a um único departamento (`User.departmentId`) e pode participar de vários setores; a gerência de vários departamentos fica fora do escopo. "Várias unidades" é o próprio departamento mais os setores de que é membro ativo, com um único gerente oficial por unidade (D-39, D-47). O modelo não foi alterado. |


### Premissas de redação a revisar

Redigidas para manter o texto consistente, sem decisão explícita do usuário:

- **PR-E1.** (Resolvida: a pausa prorroga o prazo geral, o da etapa afetada e os das etapas futuras pelo tempo pausado; ver D-13.)
- **PR-E2.** "Atrasado" considera a Etapa_Ativa (liberada e não concluída), inclusive a que ainda não foi iniciada.
- **PR-E3.** (Resolvida: ver D-13 e R3.8.)
- **PR-E4.** O Responsavel_Imediato é o conjunto dos titulares ativos do primeiro nível da Cadeia_de_Cobertura que tenha algum (R4.6, R4.8).
- **PR-E5.** (Resolvida: ver D-27.)
- **PR-E6.** (Resolvida: ver D-27.)

## (D) Pendências técnicas para o desenho (não são decisões de produto)

- **P-1. E-mail e notificações.** Não existe provedor de e-mail nem tabela de notificações (F-4): escolher provedor, política de nova tentativa, o que as mensagens contêm (sem valores nem notas internas) e a tabela da Caixa_de_Notificacoes.
- **P-2. Permissões baseadas em dados.** (Tratada no design.) Os papéis, a gerência oficial, as delegações e a cobertura chegam a `lib/permissions.ts` como dados da própria `Person`, carregados no servidor por ação protegida e escopados às unidades que ela toca (D-38); restam a enumeração e o teste de todas as funções de gerência afetadas.
- **P-3. Gerência oficial única por unidade com uma pessoa em várias unidades.** (Tratada no design.) `User.departmentRole`/`SectorMember.role` e os índices únicos parciais continuam como estão; um vínculo único por unidade (`UnitManagerAssignment.unitId`) guarda o gerente oficial. A pessoa gerencia o seu departamento e os setores de que é membro (D-39); gerenciar mais de um departamento está fora do escopo (D-48, C-12 fechada). Restam: backfill sem perda de dados, escrita única por um serviço (todas as rotas que mudam gerência) e a atualização de `docs/PLANO-INTEGRACAO.md` seção 4 na implementação.
- **P-4. Modelo da estrutura.** (Tratada no design.) Papeis_de_Direcao, reporte entre papéis, vínculo Unidade→Superior_da_Unidade, gerente oficial por unidade e delegações como dados; carga inicial da estrutura da SciTec; mecanismo mínimo para a Presidência conceder e revogar o Papel_Diretoria_de_Projetos, sem tela completa de organograma.
- **P-5. Unicidade do Projeto.** Garantir no banco um único Projeto não cancelado por Card e a criação idempotente dentro da transação do Fechamento.
- **P-6. Extensão da IA.** `extractProposalFromPdf` não sugere unidades, sequência nem prazos (F-8): estender o esquema validado, mapear nomes para unidades existentes e deixar sem sugestão o que não casar.
- **P-7. Seleção da equipe.** Definir de qual diretório saem as pessoas selecionáveis (membros da unidade, ou também de outras unidades), a quantidade mínima de pessoas para iniciar e como a quantidade real é registrada.
- **P-8. Entrega com arquivo.** Armazenamento, tipos e limite do arquivo opcional da entrega de etapa e da entrega final.
- **P-9. Congelamento do valor.** Onde e como o Valor_de_Projeto_Concluido congelado é gravado e como o bloqueio do Ajuste_de_Valor após a conclusão é imposto.
- **P-10. Dias civis.** Reaproveitar `dueDayKey` e "hoje" em America/Sao_Paulo para "atrasado" (F-5), e calcular o Prazo_Efetivo somando períodos pausados em dias civis.
- **P-11. Vacância dinâmica.** A Vacancia, a Cadeia_de_Cobertura e a eficácia das delegações são derivadas no momento da ação (não gravadas); definir os destinatários do sinal de "é necessário designar alguém" quando ninguém autorizado estiver disponível.
- **P-12. Modelo das pendências do cliente.** Representar a Pendencia_do_Cliente ligada à etapa afetada, com início e fim, e calcular o Prazo_Efetivo do prazo geral, da etapa afetada e das etapas futuras a partir dos períodos de pausa, sem sobrescrever o Prazo_Original nem o Prazo_Vigente.
- **P-13. Reabertura de etapa.** (Resolvida: D-26 e R2.8; a etapa seguinte liberada e não iniciada volta a `PENDENTE`, com a liberação anterior no histórico.)
- **P-14. Projeto sem gerente em cobertura bloqueada.** Definir como a Interface mostra e persiste o bloqueio por falta de pessoa autorizada.

---

## Requirements

### Requirement 1: Criar o Projeto no Fechamento

**User Story:** Como Papel_Diretoria_de_Projetos, quero receber um Projeto ligado à oportunidade ganha, para acompanhar a execução sem misturar o funil de vendas com o trabalho de entrega.

#### Acceptance Criteria

1. WHEN um Card for confirmado como GANHO com o Plano_do_Projeto confirmado, THE Servidor SHALL criar um Projeto ligado a esse Card com Estado_do_Projeto `AGUARDANDO_ALOCACAO`, na mesma transação do Fechamento.
2. IF o mesmo Fechamento for repetido, THEN THE Servidor SHALL devolver o mesmo Projeto e SHALL NOT criar duplicata.
3. THE Servidor SHALL manter no máximo um Projeto com Estado_do_Projeto diferente de `CANCELADO` por Card.
4. THE Projeto SHALL referenciar o Card de origem, o Plano_do_Projeto confirmado e o Responsavel_Geral (o Papel_Diretoria_de_Projetos), e SHALL ler o Valor_Final_Negociado do Card em vez de guardar uma cópia, até a conclusão do Projeto.
5. THE Sistema SHALL manter o estado comercial do Card separado do Estado_do_Projeto.
6. WHEN o Projeto for criado, THE Sistema SHALL gravar a criação no histórico do Projeto com a data, a hora e o autor do Fechamento.
7. IF a criação do Projeto falhar, THEN THE Servidor SHALL desfazer o Fechamento inteiro e SHALL responder com mensagem em português sem detalhes técnicos.
8. WHEN o Projeto for criado, THE Sistema SHALL liberar a primeira Etapa_do_Projeto da sequência para a unidade responsável alocar a equipe e SHALL manter o Estado_do_Projeto em `AGUARDANDO_ALOCACAO`.
9. WHEN o Gerente_da_Unidade da primeira etapa iniciar a etapa (requisito 5.1), THE Servidor SHALL alterar o Estado_do_Projeto para `EM_ANDAMENTO`.

### Requirement 2: Plano do Projeto, unidades e sequência

**User Story:** Como Papel_Diretoria_de_Projetos, quero definir o escopo e a ordem de trabalho de cada Projeto, para que cada equipe receba somente as etapas que lhe cabem.

#### Acceptance Criteria

1. THE Sistema SHALL permitir que o Plano_do_Projeto contenha somente algumas das unidades existentes e SHALL NOT exigir uma sequência padrão fixa.
2. IF o Plano_do_Projeto tiver zero unidades, THEN THE Servidor SHALL recusar a confirmação com mensagem em português.
3. IF uma mesma Unidade aparecer mais de uma vez no Plano_do_Projeto, THEN THE Servidor SHALL recusar o plano com mensagem em português.
4. THE Sistema SHALL executar uma Etapa_do_Projeto por vez, na ordem definida para o Projeto.
5. WHEN uma Etapa_do_Projeto for concluída, THE Sistema SHALL liberar a etapa seguinte da sequência, quando existir, apenas como disponível, sem iniciá-la.
6. WHEN o Papel_Diretoria_de_Projetos alterar unidades ou sequência de etapas que não são Etapas_Iniciadas, THE Servidor SHALL aplicar a alteração, SHALL preservar as etapas concluídas e SHALL avisar a Diretoria de Projetos e os gerentes das unidades afetadas, exceto o autor da alteração (D-29, D-30).
7. IF houver tentativa de alterar, remover ou reordenar uma Etapa_Iniciada ou concluída, THEN THE Servidor SHALL recusar a alteração com mensagem em português.
8. WHEN o Papel_Diretoria_de_Projetos reabrir a última Etapa_do_Projeto concluída, THE Servidor SHALL exigir justificativa escrita, SHALL permitir a reabertura somente se a etapa seguinte não for uma Etapa_Iniciada e SHALL registrar a reabertura no histórico.
9. IF a justificativa de reabertura de etapa for vazia ou só de espaços, THEN THE Servidor SHALL recusar a reabertura com mensagem em português.
10. THE Sistema SHALL aceitar como unidades do plano somente Unidades existentes na estrutura da EJ.
11. WHEN o Plano_do_Projeto confirmado for alterado antes do Fechamento, THE Servidor SHALL retirar a confirmação e SHALL exigir nova confirmação do Papel_Diretoria_de_Projetos.
12. WHEN a reabertura de uma etapa ocorrer e a etapa seguinte estiver liberada e não iniciada, THE Servidor SHALL voltar a etapa seguinte para `PENDENTE`, SHALL limpar o `releasedAt` dessa etapa (a coluna guarda apenas a liberação vigente e fica nula enquanto a etapa estiver `PENDENTE`), SHALL preservar a liberação anterior no histórico (o evento `STAGE_RELEASED` permanece e um `STAGE_RELEASE_REVERTED` é registrado), SHALL atribuir um novo `releasedAt` se a etapa for liberada novamente e SHALL manter no máximo uma Etapa_Ativa.
13. IF a etapa seguinte for uma Etapa_Iniciada ou concluída, THEN THE Servidor SHALL recusar a reabertura da etapa anterior com mensagem em português.
14. IF uma alteração do plano remover uma etapa futura que tenha histórico ligado (Pendencia_do_Cliente, Sugestao_de_Prazo ou qualquer evento do Projeto com `metadata.stageId` da etapa, inclusive os eventos de liberação `STAGE_RELEASED` e `STAGE_RELEASE_REVERTED`), THEN THE Servidor SHALL recusar a alteração com 409 `STAGE_HAS_HISTORY` e mensagem em português, sem apagar nada (D-45, D-49).

### Requirement 3: Prazos, pendências do cliente e tamanho planejado da equipe

**User Story:** Como responsável pelo Projeto, quero registrar prazo e entrega esperada por unidade e controlar as esperas do cliente, para acompanhar o combinado e identificar atrasos reais.

#### Acceptance Criteria

1. THE Servidor SHALL exigir, na confirmação do Plano_do_Projeto, o prazo geral e um prazo para cada unidade participante, e SHALL recusar a confirmação com mensagem em português se algum faltar.
2. THE Servidor SHALL permitir somente ao Papel_Diretoria_de_Projetos definir os prazos do plano e a entrega esperada de cada etapa, e SHALL alterar o prazo geral depois do Fechamento somente por Sugestao_de_Prazo aprovada.
3. WHEN o Papel_Diretoria_de_Projetos alterar diretamente o prazo ou a entrega esperada de uma etapa que não é Etapa_Iniciada nem concluída, THE Servidor SHALL aplicar a alteração, SHALL preservar o Prazo_Original e SHALL registrar autor e data.
4. WHEN um Gerente_da_Unidade de unidade participante registrar uma Sugestao_de_Prazo para uma Etapa_Ativa ou futura da sua Unidade, ou para o prazo geral do Projeto, THE Servidor SHALL gravar o novo prazo ou entrega proposto, o motivo, o autor e a data, SHALL manter o Prazo_Vigente inalterado e SHALL avisar o Papel_Diretoria_de_Projetos.
5. WHEN o Papel_Diretoria_de_Projetos aprovar uma Sugestao_de_Prazo, THE Servidor SHALL tornar o novo prazo o Prazo_Vigente, SHALL preservar o Prazo_Original e SHALL registrar a decisão, o autor e a data no histórico.
6. WHEN o Papel_Diretoria_de_Projetos recusar uma Sugestao_de_Prazo, THE Servidor SHALL registrar a recusa, o motivo, o autor e a data no histórico e SHALL manter o Prazo_Vigente.
7. IF o motivo de uma Sugestao_de_Prazo ou de sua recusa for vazio ou só de espaços, THEN THE Servidor SHALL recusar o registro com mensagem em português.
8. WHEN uma Pendencia_do_Cliente for registrada para uma Etapa_do_Projeto não concluída, THE Servidor SHALL gravar o motivo, o autor, a data e a hora de início, SHALL pausar a contagem do prazo geral, do prazo da etapa afetada e dos prazos das etapas futuras e SHALL preservar as datas originais e o histórico.
9. WHILE uma Pendencia_do_Cliente estiver aberta, THE Servidor SHALL NOT considerar vencidos, para fins de Atrasado, o prazo geral, o prazo da etapa afetada e os prazos das etapas futuras.
10. WHEN o término da espera do cliente for registrado, THE Servidor SHALL gravar a data, a hora e o autor do término, SHALL retomar a contagem e SHALL prorrogar o prazo geral, o prazo da etapa afetada e os prazos das etapas futuras pelo tempo pausado, de modo que o Prazo_Efetivo de cada um seja o Prazo_Vigente acrescido desse tempo.
11. THE Servidor SHALL NOT alterar o prazo de uma Etapa_do_Projeto concluída por causa de uma Pendencia_do_Cliente.
12. IF o motivo de uma Pendencia_do_Cliente for vazio ou só de espaços, THEN THE Servidor SHALL recusar o registro com mensagem em português.
13. THE Servidor SHALL manter o Prazo_Original e o histórico de Sugestoes_de_Prazo, de pendências e de pausas após a conclusão e após o cancelamento do Projeto.
14. THE Servidor SHALL permitir registrar e encerrar uma Pendencia_do_Cliente somente ao Gerente_da_Unidade da etapa afetada, a quem esteja em Cobertura_de_Vacancia dessa Unidade e ao Papel_Diretoria_de_Projetos, e SHALL negar a ação às demais pessoas com mensagem em português.
15. WHEN uma unidade for incluída no Plano_do_Projeto, THE Sistema SHALL registrar a quantidade planejada de pessoas para ela.
16. WHEN o Gerente_da_Unidade confirmar a Equipe_Ativa, THE Sistema SHALL registrar a quantidade real selecionada e SHALL permitir que seja diferente da quantidade planejada.
17. WHILE a Etapa_do_Projeto estiver ativa, THE Interface SHALL exibir o tamanho planejado e o tamanho real da equipe lado a lado.

### Requirement 4: Gerência oficial, vacância, delegação e equipes

**User Story:** Como gerente de unidade, quero receber a etapa do Projeto quando ela estiver disponível para meu setor, para escolher as pessoas que executarão o trabalho, mesmo quando a gerência estiver vaga e houver cobertura ou delegação.

#### Acceptance Criteria

1. THE Sistema SHALL manter, para cada Unidade, no máximo um gerente oficial e SHALL permitir que uma mesma pessoa seja gerente oficial de mais de uma Unidade, desde que seja membro ativo de cada uma (R4.21). No modelo atual, isso abrange o departamento da pessoa (`User.departmentId` é único) e os setores de que ela é membro; gerenciar dois ou mais departamentos não é suportado, decisão fechada em D-48 (D-39, C-12).
2. THE Sistema SHALL NOT permitir mais de um gerente oficial para a mesma Unidade.
3. WHEN o Projeto for criado, THE Sistema SHALL avisar os Gerentes_Ativos de todas as unidades participantes, conforme o requisito 9.
4. WHEN uma Etapa_do_Projeto for liberada, THE Sistema SHALL avisar o Gerente_Ativo daquela Unidade para confirmar a Equipe_Ativa e iniciar a etapa.
5. WHEN um Gerente_da_Unidade confirmar a Equipe_Ativa, THE Sistema SHALL mostrar os nomes no Projeto enquanto ele estiver em andamento e SHALL avisar as pessoas selecionadas, conforme o requisito 9.
6. WHILE uma Unidade estiver em Vacancia, THE Servidor SHALL conceder ao Responsavel_Imediato todas as permissões do gerente da Unidade em Vacancia, inclusive as que não pertencem ao fluxo de projetos, como aprovar usuários. **Decisão (D-50):** as permissões de gerente por cobertura ou delegação valem também fora dos projetos (funil, card, campos, tarefas, solicitações, leads, auditoria, usuários e painéis), por verificação escopada por ação (`loadActorOrgForUnits`/`loadUnitAuthorities` via `withUnitOrg`), falha fechada com 503 `ORG_UNAVAILABLE` e sem cache. **Estado atual:** já aplicadas nas rotas de organização (papéis, nomeação, delegação, membros de setor, hierarquia de usuários, `/api/me`) e no repositório de projetos (D-38); em implementação nas rotas de cards/pipes/fields, tasks/requests/leads e audit/users/dashboards. Até concluir, essas áreas valem só pelo gerente oficial nas colunas legadas espelhadas (acesso a menos, nunca a mais). Ver "Conflitos e pontos abertos" no `design.md`.
7. WHILE uma Unidade estiver em Vacancia, THE Sistema SHALL enviar ao Responsavel_Imediato e, se houver, ao assessor com Delegacao_Temporaria as notificações que seriam enviadas ao gerente da Unidade, exceto a quem executou a ação (R9.9).
8. IF o Superior_da_Unidade de uma Unidade em Vacancia não tiver titular ativo, THEN THE Servidor SHALL subir pela Cadeia_de_Cobertura até o primeiro papel com titular ativo e SHALL tratar esses titulares como o Responsavel_Imediato.
9. IF uma Unidade estiver em Vacancia, nenhum nível da Cadeia_de_Cobertura tiver titular ativo e não houver Delegacao_Temporaria ativa, THEN THE Servidor SHALL bloquear a ação que exige o gerente e THE Interface SHALL sinalizar em texto que é necessário designar alguém.
10. WHEN o Responsavel_Imediato registrar uma Delegacao_Temporaria para um assessor ativo da própria Unidade (pessoa de tipo Assessor, isto é, sem cargo de gerente, Presidência ou Vice, que é membro da Unidade), THE Servidor SHALL conceder ao assessor todas as permissões do gerente da Unidade em Vacancia enquanto durarem a Vacancia e a delegação, SHALL registrar quem delegou, a quem, para qual Unidade, a data e a hora, SHALL manter a Cobertura_de_Vacancia do Responsavel_Imediato e SHALL permitir ao Responsavel_Imediato continuar agindo pela Unidade com as suas próprias permissões.
11. IF a Unidade não estiver em Vacancia, ou a pessoa indicada não for um assessor ativo da própria Unidade, THEN THE Servidor SHALL recusar a Delegacao_Temporaria com mensagem em português.
12. WHEN quem concedeu uma Delegacao_Temporaria ou a Presidência ou a Vice-Presidência a revogarem, THE Servidor SHALL encerrar de imediato as permissões delegadas ao assessor, SHALL manter as permissões do Responsavel_Imediato e SHALL registrar quem revogou e quando.
13. WHEN uma Unidade deixar de estar em Vacancia, THE Servidor SHALL encerrar a Cobertura_de_Vacancia e as Delegacoes_Temporarias dessa Unidade, sem apagar o histórico das ações feitas durante a cobertura.
14. WHEN um assessor com Delegacao_Temporaria ativa for nomeado gerente oficial da Unidade, THE Servidor SHALL registrar a Nomeacao_Formal na auditoria, SHALL torná-lo o gerente oficial e SHALL encerrar a delegação.
15. WHEN uma ação for feita em Cobertura_de_Vacancia, THE Sistema SHALL registrar no histórico a pessoa que agiu, a indicação de que a ação ocorreu em cobertura ou por delegação e, no caso de delegação, quem delegou.
16. THE Servidor SHALL limitar a Cobertura_de_Vacancia às permissões do gerente da Unidade em Vacancia, sem conceder as permissões de gerência de outras Unidades.
17. WHEN o Projeto for concluído ou cancelado, THE Servidor SHALL remover a Equipe_Ativa do registro operacional e SHALL manter os dados de D-8.
18. THE Servidor SHALL determinar a Vacancia, a Cadeia_de_Cobertura e a eficácia de cada Delegacao_Temporaria no momento da ação, a partir da gerência oficial, dos titulares dos papéis, das delegações e do status das contas, sem depender de um estado gravado.
19. IF uma Delegacao_Temporaria ativa já existir para a Unidade, THEN THE Servidor SHALL recusar uma nova delegação com 409 `DELEGATION_ALREADY_ACTIVE` e mensagem em português, até que a atual seja revogada (D-31).
20. THE Interface SHALL identificar quem assume a vacância como "Gerente em exercício por cobertura hierárquica" e quem recebeu delegação como "Gerente em exercício por delegação", mantendo visível o cargo oficial da pessoa (D-32). THE Servidor SHALL fornecer o cargo oficial e o rótulo de exercício em campos separados (`personTitle` e `personActingLabels`; `officialTitle` e `actingLabel` em `StageAuthorityDTO`), e THE Interface SHALL exibir os dois lado a lado (D-44).
21. IF a pessoa indicada como gerente oficial não for membro ativo da Unidade (departamento: `User.departmentId`; setor: `SectorMember`), THEN THE Servidor SHALL recusar a nomeação com 422 `MANAGER_NOT_MEMBER` e mensagem em português; sem pessoa elegível, valem a Cobertura_de_Vacancia e a Delegacao_Temporaria (D-37).

### Requirement 5: Iniciar e concluir etapas e registrar entregas

**User Story:** Como gerente, quero iniciar a etapa da minha unidade com a equipe escolhida e concluí-la com o registro do que foi feito, para que a próxima unidade possa começar.

#### Acceptance Criteria

1. WHEN o Gerente_da_Unidade da Etapa_Ativa confirmar a Equipe_Ativa e acionar explicitamente o início, THE Servidor SHALL marcar a etapa como Etapa_Iniciada e SHALL registrar data, hora e autor.
2. IF a Etapa_do_Projeto não for a Etapa_Ativa ou não tiver Equipe_Ativa confirmada, THEN THE Servidor SHALL recusar o início com mensagem em português.
3. WHEN o Gerente_da_Unidade concluir uma Etapa_Iniciada, THE Servidor SHALL exigir uma nota breve sobre o trabalho realizado.
4. IF a nota for vazia ou só de espaços, THEN THE Servidor SHALL recusar a conclusão da etapa com mensagem em português.
5. WHERE o Gerente_da_Unidade informar um link ou arquivo com a entrega, THE Servidor SHALL registrá-lo junto à etapa, sem exigir um formato único de evidência.
6. WHEN uma Etapa_do_Projeto for concluída, THE Servidor SHALL registrar data, hora e autor e SHALL liberar a próxima etapa da sequência.
7. WHEN uma etapa for concluída, THE Sistema SHALL avisar os titulares do Papel_Diretoria_de_Projetos e os Gerentes_Ativos da próxima unidade, conforme o requisito 9.
8. WHEN a última etapa for concluída, THE Sistema SHALL aguardar a confirmação final do Papel_Diretoria_de_Projetos, sem marcar o Projeto como concluído automaticamente.
9. THE Servidor SHALL permitir iniciar e concluir uma Etapa_do_Projeto somente a um Gerente_da_Unidade da Unidade da etapa ou a quem esteja em Cobertura_de_Vacancia dessa Unidade.
10. IF uma Etapa_do_Projeto não for uma Etapa_Iniciada, THEN THE Servidor SHALL recusar sua conclusão com mensagem em português.

### Requirement 6: Concluir ou cancelar o Projeto

**User Story:** Como Papel_Diretoria_de_Projetos, quero confirmar a entrega final ou cancelar a execução com justificativa, para manter o estado do Projeto confiável.

#### Acceptance Criteria

1. THE Servidor SHALL permitir marcar o Projeto como concluído somente ao Papel_Diretoria_de_Projetos.
2. WHEN o Papel_Diretoria_de_Projetos marcar um Projeto como concluído, THE Servidor SHALL exigir que todas as etapas previstas estejam concluídas e SHALL exigir nota ou link da entrega final.
3. IF a nota ou o link da entrega final estiver vazio, THEN THE Servidor SHALL recusar a conclusão com mensagem em português.
4. WHEN a conclusão for confirmada, THE Servidor SHALL gravar data e hora, SHALL alterar o Estado_do_Projeto para `CONCLUIDO`, SHALL congelar o Valor_de_Projeto_Concluido com o Valor_Final_Negociado vigente do Card e SHALL somá-lo uma única vez ao indicador.
5. WHEN o Papel_Diretoria_de_Projetos cancelar um Projeto em andamento ou aguardando alocação, THE Servidor SHALL exigir justificativa, SHALL alterar o Estado_do_Projeto para `CANCELADO`, SHALL manter o Card como ganho e SHALL NOT somar valor ao indicador.
6. IF a justificativa de cancelamento da execução for vazia ou só de espaços, THEN THE Servidor SHALL recusar o cancelamento com mensagem em português.
7. IF o Projeto estiver `CONCLUIDO`, THEN THE Servidor SHALL recusar seu cancelamento da execução com mensagem em português.
8. THE Sistema SHALL preservar o histórico de prazos, entregas, decisões, pendências e mudanças do Projeto após a conclusão e após o cancelamento.
9. THE Sistema SHALL identificar o Valor_de_Projeto_Concluido como valor de projetos concluídos, distinto de valor faturado e de valor recebido, e SHALL NOT afirmar que foi pago.
10. WHILE o Projeto estiver `CONCLUIDO`, THE Interface SHALL exibir o `completedValue` congelado (D-33).
11. IF o Papel_Diretoria_de_Projetos tentar concluir o Projeto sem valor final (ausente, vazio ou fora do formato), THEN THE Servidor SHALL recusar a conclusão com 422 `FINAL_VALUE_REQUIRED` e mensagem em português; o valor é decimal no formato `^\d+(\.\d{1,2})?$` (D-34).
12. IF a conclusão for repetida para um Projeto já `CONCLUIDO`, THEN THE Servidor SHALL tratá-la como idempotente, sem alterar o `completedValue` (D-34).
13. THE Servidor SHALL aceitar o valor final zero (`0`, `0.0`, `0.00`) na conclusão (D-41).
14. WHILE o Projeto estiver `CONCLUIDO` com `completedValue` zero, THE Interface SHALL exibir "R$ 0,00" (D-41).

### Requirement 7: Relação entre o ganho comercial e o Projeto

**User Story:** Como gestor comercial, quero que reverter ou ajustar um ganho respeite o andamento do Projeto, para que os indicadores e a execução não se contradigam.

#### Acceptance Criteria

1. WHEN uma Reabertura ou um Cancelamento do ganho comercial for solicitado e o Projeto estiver `AGUARDANDO_ALOCACAO`, THE Servidor SHALL executar a reversão e cancelar o Projeto na mesma transação, registrando no histórico do Projeto a origem da reversão.
2. IF uma Reabertura ou um Cancelamento do ganho comercial for solicitado e o Projeto estiver `EM_ANDAMENTO`, THEN THE Servidor SHALL recusar a ação com mensagem em português que orienta o Papel_Diretoria_de_Projetos a cancelar a execução primeiro.
3. IF uma Reabertura ou um Cancelamento do ganho comercial for solicitado e o Projeto estiver `CONCLUIDO`, THEN THE Servidor SHALL recusar a ação com mensagem em português.
4. WHEN uma Reabertura ou um Cancelamento do ganho comercial for solicitado e o Projeto estiver `CANCELADO`, THE Servidor SHALL permitir a ação e SHALL manter o Projeto cancelado preservado no histórico.
5. WHEN um Card revertido for fechado novamente, THE Servidor SHALL criar um novo Projeto para o Card e SHALL manter o Projeto cancelado anterior inalterado.
6. WHILE o Estado_do_Projeto for diferente de `CONCLUIDO`, THE Servidor SHALL permitir o Ajuste_de_Valor definido na Spec do fluxo comercial, e o Projeto SHALL passar a refletir o novo Valor_Final_Negociado do Card.
7. WHEN o Estado_do_Projeto for `CONCLUIDO`, THE Servidor SHALL recusar o Ajuste_de_Valor com mensagem em português.
8. THE Sistema SHALL manter inalterado o Valor_de_Projeto_Concluido de um Projeto concluído.

### Requirement 8: Visibilidade do Projeto

**User Story:** Como membro da EJ, quero ver um resumo dos projetos, para acompanhar o que a EJ está entregando sem acessar dados operacionais que não são meus.

#### Acceptance Criteria

1. THE Servidor SHALL permitir a todo Membro_Ativo consultar o Resumo_do_Projeto de qualquer Projeto, somente para leitura.
2. THE Resumo_do_Projeto SHALL conter nome, descrição breve, Valor_Previsto, a versão atual do PDF_da_Proposta e Status_Geral, e nenhum outro dado do Detalhe_Operacional.
3. THE Servidor SHALL permitir o acesso ao Detalhe_Operacional somente à Presidência e à Vice-Presidência (leitura, sem permissão de escrita nova; D-28), ao Papel_Diretoria_de_Projetos, aos Gerentes_da_Unidade das unidades participantes, a quem estiver em Cobertura_de_Vacancia dessas unidades e aos membros da Equipe_Ativa.
4. THE Servidor SHALL permitir à unidade de origem do Card ver o Card e o Resumo_do_Projeto conforme `canViewUnit`, e SHALL permitir o Detalhe_Operacional a uma pessoa dessa unidade somente se ela também se enquadrar no critério 3.
5. IF uma pessoa sem permissão pedir o Detalhe_Operacional, THEN THE Servidor SHALL negar o acesso com mensagem em português, sem devolver nenhum campo do detalhe.
6. THE Servidor SHALL NOT conceder permissão de edição, movimentação ou ação de gestão a quem tenha apenas o Resumo_do_Projeto.
7. THE Interface SHALL ocultar ou desabilitar as ações de gestão de quem não tem permissão, mantendo o Servidor como autoridade da decisão.
8. WHILE o Projeto tiver Status_Geral "atrasado", THE Interface SHALL exibir o rótulo com texto e ícone, sem depender apenas de cor.
9. THE Servidor SHALL calcular o Status_Geral: "cancelado" se o Estado_do_Projeto for `CANCELADO`; "concluído" se for `CONCLUIDO`; "atrasado" se o Projeto aberto atender à definição de Atrasado; "aguardando alocação" se o Estado_do_Projeto for `AGUARDANDO_ALOCACAO`; "em andamento" nos demais casos.
10. THE Servidor SHALL exibir a versão atual do PDF_da_Proposta a todo Membro_Ativo somente pelo Resumo_do_Projeto, sem ampliar o acesso aos demais anexos nem às versões anteriores do Card.
11. THE Resumo_do_Projeto SHALL exibir como Valor_Previsto o Valor_Final_Negociado atualmente confirmado no Card e SHALL NOT exibir o Valor_Original_da_Proposta.
12. WHILE o Projeto estiver `CONCLUIDO`, THE Resumo_do_Projeto SHALL exibir o `completedValue` congelado no lugar do valor atual do Card, inclusive quando for zero (D-33, D-41).
13. IF a hierarquia organizacional não puder ser carregada, THEN THE Servidor SHALL responder à leitura do Detalhe_Operacional com 503 `ORG_UNAVAILABLE` (erro temporário) também para a Presidência e a Vice-Presidência, porque a leitura monta a autoridade por etapa (D-40).

### Requirement 9: Notificações

**User Story:** Como pessoa envolvida em um Projeto, quero ser avisada dentro do sistema e por e-mail quando algo depender de mim, para agir no momento certo.

#### Acceptance Criteria

1. THE Sistema SHALL oferecer a Caixa_de_Notificacoes acessível pelo menu, com lista das notificações da própria pessoa, indicação de lidas e não lidas e ação de marcar como lida.
2. THE Servidor SHALL entregar a cada pessoa somente as suas próprias notificações.
3. WHEN ocorrer um dos eventos de aviso (criação do Projeto, liberação de etapa, confirmação de equipe, conclusão de etapa, alteração de etapas futuras, Sugestao_de_Prazo registrada), THE Servidor SHALL gravar uma Notificacao_Interna para cada destinatário definido nesta Spec.
4. WHEN uma Notificacao_Interna for gravada, THE Sistema SHALL tentar o Aviso_por_Email correspondente.
5. IF o Aviso_por_Email falhar ou a pessoa não tiver e-mail utilizável, THEN THE Sistema SHALL manter a ação de negócio concluída e a Notificacao_Interna gravada, SHALL tentar o envio novamente e SHALL tornar a falha visível a quem tem permissão sobre o Projeto.
6. THE Sistema SHALL NOT bloquear nem desfazer o Fechamento, a liberação de etapa, a confirmação de equipe ou a conclusão por falha do e-mail.
7. WHEN o destinatário de um aviso for um Gerente_da_Unidade de uma Unidade em Vacancia, THE Sistema SHALL endereçar o aviso ao Responsavel_Imediato e, se houver, ao assessor com Delegacao_Temporaria.
8. WHEN o Projeto for criado, THE Servidor SHALL avisar os gerentes de todas as unidades participantes; WHEN uma etapa for liberada, THE Servidor SHALL avisar os gerentes da unidade; WHEN a equipe for confirmada, THE Servidor SHALL avisar as pessoas selecionadas; WHEN uma etapa for concluída, THE Servidor SHALL avisar os titulares do Papel_Diretoria_de_Projetos e os gerentes da próxima unidade; WHEN o plano de etapas futuras for alterado (`FUTURE_STAGES_CHANGED`), THE Servidor SHALL avisar a Diretoria de Projetos e os gerentes das unidades afetadas (D-29).
9. THE Servidor SHALL NOT notificar a pessoa que executou a ação sobre essa mesma ação, em nenhum evento, inclusive quando seria o único destinatário; a ação permanece no histórico (D-30).
10. THE Sistema SHALL tentar o Aviso_por_Email no máximo cinco vezes no total (a primeira conta), com timeout de dez segundos por tentativa (`EMAIL_MAX_ATTEMPTS`, `EMAIL_SEND_TIMEOUT_MS`), e SHALL NOT enviar lembrete nem outro e-mail por falta de resposta depois de um envio bem-sucedido (D-35).

### Requirement 10: Painel de execução

**User Story:** Como Papel_Diretoria_de_Projetos, quero visualizar projetos, prazos, entregas e valores concluídos, para acompanhar a execução e a entrega.

#### Acceptance Criteria

1. THE Painel_de_Execucao SHALL exibir a quantidade de projetos por Status_Geral e, para quem tem acesso ao Detalhe_Operacional, por unidade participante e por prazo.
2. THE Painel_de_Execucao SHALL destacar as etapas atrasadas usando o Prazo_Efetivo de cada unidade e o dia civil em America/Sao_Paulo.
3. THE Painel_de_Execucao SHALL exibir, para o período selecionado (7d, 30d, 90d, tudo), o Valor_de_Projeto_Concluido por data de conclusão em America/Sao_Paulo, contando o valor congelado de cada Projeto uma única vez.
4. THE Painel_de_Execucao SHALL identificar o indicador monetário como valor de projetos concluídos, separado de faturamento emitido e de pagamento recebido.
5. THE Servidor SHALL permitir a todo Membro_Ativo ver o Valor_de_Projeto_Concluido e as quantidades por Status_Geral, somente para leitura.
6. THE Servidor SHALL verificar as permissões antes de devolver qualquer campo do Detalhe_Operacional no painel.
7. THE Sistema SHALL manter o indicador de ganhos do Painel_de_Negocios (oportunidades ganhas vigentes) distinto das quantidades de projetos por estado, sem somá-los nem derivar um do outro.
8. WHILE um Projeto estiver `CANCELADO` e o Card continuar ganho, THE Sistema SHALL contar o Card como ganho vigente no indicador comercial e SHALL NOT contá-lo como projeto concluído.

### Requirement 11: Estrutura organizacional e autoridade configuráveis

**User Story:** Como mantenedor de uma cópia do Sistema para outra EJ, quero configurar unidades, relações de reporte, gerentes e papéis, para que a estrutura local funcione sem alterar regras centrais no código.

#### Acceptance Criteria

1. THE Sistema SHALL representar a Estrutura_Organizacional em dados: os Papeis_de_Direcao, a quem cada papel responde, o Superior_da_Unidade de cada Unidade, o gerente oficial de cada Unidade e as Delegacoes_Temporarias.
2. THE Sistema SHALL carregar como configuração inicial a estrutura descrita em D-16, sem codificar essas relações como condicionais no código.
3. THE Sistema SHALL permitir configurar uma estrutura diferente para outra EJ sem introduzir multi-organização.
4. THE Servidor SHALL permitir à Presidência ou à Vice-Presidência conceder e revogar o Papel_Diretoria_de_Projetos a pessoas, registrando quem concedeu ou revogou e quando.
5. WHEN a Presidência ou a Vice-Presidência concederem ou revogarem o papel, THE Servidor SHALL registrar a ação na auditoria existente.
6. THE Servidor SHALL permitir nomear ou substituir o gerente oficial de uma Unidade à Presidência, à Vice-Presidência e aos titulares ativos do Superior_da_Unidade dessa Unidade, e SHALL negar a nomeação a qualquer outra pessoa com mensagem em português.
7. WHEN um novo gerente oficial for nomeado para uma Unidade, THE Servidor SHALL exigir confirmação quando houver gerente anterior, SHALL fazer o anterior deixar de ser o gerente oficial e SHALL registrar a nomeação na auditoria.
8. THE Servidor SHALL NOT inferir autoridade pelo texto do nome de um cargo; toda autoridade vem do papel, da atribuição ou do vínculo configurado em dados.
9. THE Sistema SHALL manter as permissões no Servidor, com `lib/permissions.ts` como fonte única das decisões, sem tornar esse arquivo dependente do banco. THE Servidor SHALL carregar os dados organizacionais por ação protegida, restritos às unidades que a ação toca, com dados atuais e sem cache de autorização; THE Servidor SHALL NOT carregar a hierarquia inteira em toda requisição autenticada. A interface pode usar o resumo `org` de `/api/me` para orientar a navegação, mas esse resumo não é autoritativo (D-38).
10. THE Servidor SHALL aplicar a Cobertura_de_Vacancia e a Delegacao_Temporaria a todas as funções de permissão de gerência de unidade existentes em `lib/permissions.ts`, e não apenas às ações de projeto.
11. THE Sistema SHALL NOT criar, nesta entrega, uma tela completa de administração do organograma.
12. THE Sistema SHALL tratar subsetores como fora de escopo da estrutura inicial.
13. THE Sistema SHALL NOT conceder a titulares de Papeis_de_Direcao nenhuma permissão além das descritas nesta Spec, da nomeação de gerentes, da cobertura de vacância e das permissões que já possuem.
14. IF a leitura da hierarquia organizacional necessária a uma ação falhar, THEN THE Servidor SHALL falhar fechado com `OrgUnavailableError` (503 `ORG_UNAVAILABLE`, erro temporário, corpo só `{ error }`) para todos, inclusive a Presidência e a Vice-Presidência, nas ações de projeto e de organização que dependem dela, SHALL NOT recorrer às permissões antigas nessas ações, SHALL aplicar o mesmo 503 à leitura do Detalhe_Operacional (R8.13) e SHALL manter as demais áreas com a derivação atual (D-36, D-38, D-40).

### Requirement 12: Compatibilidade e dados de teste

**User Story:** Como mantenedor, quero proteger os dados existentes e preparar uma entrada em produção controlada, para não misturar demonstrações com projetos reais.

#### Acceptance Criteria

1. THE Sistema SHALL tratar os registros atuais como dados de teste e SHALL NOT gerar Projetos nem histórico de projetos concluídos a partir deles.
2. THE Sistema SHALL introduzir as novas estruturas por migração aditiva, sem remover nem alterar dados existentes, preservando usuários, unidades, etapas, configurações e permissões.
3. WHEN a pessoa usuária declarar explicitamente que a aplicação está pronta para uso real, THE Sistema SHALL NOT executar a limpeza dos registros de teste antes de um procedimento de limpeza ter sido preparado e revisado com a pessoa usuária.
4. THE Sistema SHALL NOT executar nenhuma limpeza de dados nesta Spec nem sem uma instrução futura explícita.
5. THE Sistema SHALL manter os gerentes oficiais atuais de cada Unidade como gerentes oficiais após a migração, sem alterar as permissões de ninguém, e SHALL NOT introduzir gerência oficial múltipla.

---

## Fora de escopo

- Tela completa de administração do organograma e multi-organização.
- Subsetores e qualquer detalhamento organizacional além da estrutura de D-16.
- Faturamento e recebimento: o Valor_de_Projeto_Concluido não é valor faturado nem recebido.
- Limpeza de dados de teste e reclassificação de dados existentes.
- Contrato como entidade (a solicitação de minuta a AdmJurFin permanece como está).

## Rastreabilidade

| Requisito | Fatos | Decisões | Dúvidas e pendências |
|---|---|---|---|
| R1 Criar Projeto | F-7 | D-1, D-6, D-20 | P-5 |
| R2 Plano | F-3, F-8 | D-2, D-3, D-10, D-26, D-29, D-30, D-42, D-45 | P-6 |
| R3 Prazos, pendências e equipe | F-5 | D-5, D-6, D-10, D-12, D-13 | P-10, P-12 |
| R4 Gerência oficial, vacância e delegação | F-1, F-2 | D-6, D-7, D-8, D-17, D-18, D-25, D-31, D-32, D-37, D-39, D-43, D-44, D-47 | P-2, P-3, P-7, P-11, P-14, C-12 |
| R5 Etapas | — | D-1, D-9 | P-8 |
| R6 Conclusão e cancelamento | F-6 | D-4, D-11, D-14, D-15, D-33, D-34, D-41 | P-9 |
| R7 Ganho comercial × Projeto | — | D-1, D-20 | — |
| R8 Visibilidade | F-6 | D-21, D-22, D-28, D-33, D-40, D-41 | — |
| R9 Notificações | F-4 | D-7, D-23, D-29, D-30, D-35, D-42, D-46 | P-1 |
| R10 Painel de execução | F-5, F-6 | D-15, D-21, D-22 | P-10 |
| R11 Estrutura organizacional | F-1, F-2, F-3 | D-4, D-16, D-17, D-18, D-19, D-25, D-36, D-38, D-40 | P-2, P-3, P-4 |
| R12 Compatibilidade | — | D-17, D-24 | P-3 |
