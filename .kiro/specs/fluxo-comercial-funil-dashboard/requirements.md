# Requirements Document

## Introduction

Esta Spec aprimora o fluxo comercial do funil de vendas de Negócios e seus indicadores de vendas. O funil inicial da SciTec jr. segue cinco etapas: Reunião marcada, RD (Reunião de Diagnóstico), RP (Reunião de Proposta), Fechado/Ganho e Perdido. O funil comercial termina em Ganho ou Perdido. Ao ganhar a venda, o Sistema cria um Projeto separado e ligado ao Card, acompanhado pela Spec `.kiro/specs/execucao-projetos/requirements.md` ("Spec de execução"). O objetivo desta Spec é:

- identificar o tipo de cada etapa por configuração explícita, e não pelo nome em português;
- impedir que um card avance sem cumprir os requisitos da etapa de destino, na interface e no servidor;
- exigir o Plano_do_Projeto confirmado antes do Fechamento, para que o Projeto nasça com unidades, sequência e quantidade planejada de pessoas;
- registrar fechamento, valor original da proposta, valor final negociado, reabertura e cancelamento com justificativa e histórico, sem exclusão física;
- mostrar no painel de Negócios os indicadores de ganhos, revertidos, perdidos e propostas, sem tratar ganho comercial como faturamento nem como projeto concluído.

Esta Spec **complementa** `.kiro/specs/funil-negocios/` (layout em seções empilhadas, campos por etapa, PDF da proposta com IA, "Abrir no Funil") e `.kiro/specs/dashboards/` (painéis de contagem). A execução pós-venda, a estrutura organizacional, as notificações, a visibilidade do Projeto e a conclusão ficam na Spec de execução.

Este documento contém requisitos e as decisões que os sustentam. O design e as tarefas estão em `design.md` e `tasks.md`. Nenhum código, migração ou dado é alterado pela escrita destes documentos.

Estrutura do documento: glossário; (A) fatos encontrados no código; (B) decisões já definidas pelo usuário (D-1 a D-40), decisões confirmadas na revisão das pendências técnicas (D-41 a D-54) e decisões adicionais sobre reuniões, documentos, ocultação, anexos legados, plano e autoria (D-55 a D-61) criação direta de Card (D-62 a D-64) destino sem classificação (D-65 a D-68) e decisões do lote 2 da Etapa 10 sobre diagnóstico por documento, extração por IA, reuniões depois da Reabertura e prova das sugestões de plano (D-69 a D-72) e do lote 3 sobre documentos de diagnóstico por rodada, `PERDIDO` para `GANHO`, funil comercial misto e reuniões de rodada anterior como evidência (D-73 a D-76) — leia o conjunto como D-69 a D-76; (C) histórico das perguntas respondidas; (D) dúvidas ainda abertas; (E) premissas de redação e pendências técnicas para o desenho; requisitos em EARS; escopo excluído; rastreabilidade. Linhas citadas em (A) são aproximadas (marcadas com `~`) e podem se deslocar com edições futuras.

## Glossary

- **Sistema**: o Sistema Interno SciTec jr. (Next.js + Prisma + Postgres), no módulo de funis e painéis.
- **Funil_de_Vendas**: o `Pipe` da unidade `NEGOCIOS` localizado por `findSalesPipe` (`lib/units.ts`).
- **Etapa**: uma `Phase` do Funil_de_Vendas.
- **Tipo_de_Etapa**: classificação explícita e persistida de uma Etapa. Valores previstos: `REUNIAO_MARCADA`, `RD`, `RP`, `GANHO`, `PERDIDO`, `OUTRA` e `NAO_CLASSIFICADA` (padrão de Etapas ainda não classificadas). Os nomes dos valores são provisórios; o design os define.
- **RD**: Reunião de Diagnóstico. Etapa em que o caso do possível projeto é diagnosticado, em uma ou mais reuniões; todo Card passa por ela antes da RP.
- **RP**: Reunião de Proposta. Reunião em que a proposta é apresentada ao cliente.
- **Card**: o `Card` do Funil_de_Vendas; representa uma oportunidade comercial.
- **Projeto**: registro operacional criado no Fechamento e ligado ao Card, definido na Spec de execução. O estado comercial do Card é separado do Estado_do_Projeto.
- **Estado_do_Projeto**: `AGUARDANDO_ALOCACAO`, `EM_ANDAMENTO`, `CONCLUIDO` ou `CANCELADO` (Spec de execução).
- **Papel_Diretoria_de_Projetos**: papel configurável por dados, concedido a pessoas pela Presidência ou pela Vice-Presidência, que representa a Diretoria de Projetos. Prepara e finaliza a proposta e confirma o Plano_do_Projeto; é o responsável geral do Projeto (definido na Spec de execução).
- **Plano_do_Projeto**: conjunto de unidades participantes, ordem de trabalho, quantidade planejada de pessoas por unidade, prazo geral e prazo de cada unidade participante, guardado no Card antes do Fechamento. Cada unidade aparece no máximo uma vez; o plano precisa de ao menos uma unidade para ser confirmado.
- **Plano_Confirmado**: Plano_do_Projeto que o Papel_Diretoria_de_Projetos confirmou e que não foi alterado depois da confirmação. Qualquer alteração exige nova confirmação.
- **Plano_Rascunho**: Plano_do_Projeto salvo no Card sem confirmação. É o estado de um plano em elaboração, de um plano alterado depois de confirmado e de um plano que sofreu Reversao, seja Reabertura ou Cancelamento (D-44, D-60).
- **Card_Legado_em_Ganho**: Card que está em uma Etapa GANHO e não tem Evento_Comercial de fechamento. É dado legado ou de teste (D-45).
- **Requisito_de_Etapa**: condição que o Card precisa cumprir para entrar em uma Etapa ou sair dela (campos, registro escrito, anexo, plano).
- **Movimentacao**: mudança de Etapa de um Card pela rota `PATCH /api/cards/[id]/move`, a única rota que muda a Etapa.
- **Registro_do_Diagnostico**: texto no campo dedicado "Conclusão do diagnóstico"; não há tamanho mínimo, e um Documento_do_Diagnostico também atende ao requisito.
- **Reuniao_Registrada**: registro individual de uma reunião do Card, com tipo (`RD` ou `RP`), data e hora marcadas, data e hora realizadas, anotações e, nas de tipo RD, no máximo um Documento_do_Diagnostico (D-41, D-57). Um Card pode ter várias. A "Reunião marcada" do funil é o agendamento da PRIMEIRA Reuniao_Registrada de tipo RD, no mesmo Card; quando a reunião acontece, a data e hora realizadas são registradas nessa mesma Reuniao_Registrada (D-55). Nenhum outro Card é criado.
- **Reuniao_Oculta**: Reuniao_Registrada retirada da visualização depois do Fechamento, com justificativa. O registro original, o documento e o Evento_Comercial da ocultação permanecem no banco e no histórico de auditoria; nada é apagado (D-58).
- **Documento_do_Diagnostico**: arquivo anexado a uma Reuniao_Registrada de tipo RD (no máximo um por reunião), que identifica o diagnóstico do possível projeto. Aceita PDF, JPG/JPEG, PNG e WebP, verificados pela assinatura do conteúdo, com até 10 MB; não há limite de quantidade além de um por Reuniao_Registrada de tipo RD (D-42, D-57).
- **Anexo_Legado_de_Teste**: linha de `CardAttachment` gravada antes desta Spec. É dado de teste: não é migrada, não conta no limite de 20 versões e será limpa antes do lançamento, fora desta Spec (D-59).
- **Capacidade_do_Autor**: condição sob a qual a pessoa agiu, gravada em `ProjectEvent.metadata.capacity` pelas funções da Spec de execução. Quem fecha ou reverte o ganho por `canEditUnit` é registrado como `COMMERCIAL_EDITOR`, e não como gerente oficial, cobertura ou delegação (D-61).
- **PDF_da_Proposta**: arquivo PDF da proposta anexado ao Card, com finalidade "PROPOSTA" (`CardAttachment`, `kind` "PROPOSTA"). A proposta é preparada e finalizada pela Diretoria de Projetos. Cada arquivo anexado é uma Versao_da_Proposta; o PDF_da_Proposta atual é a versão mais recente. O Card aceita até 20 versões (D-47), sem contar o Anexo_Legado_de_Teste (D-59).
- **Versao_da_Proposta**: cada PDF anexado como proposta ou como correção dela. As versões anteriores são preservadas no histórico, somente para leitura. Uma versão não tem valor financeiro próprio e não cria nem altera nenhum valor do Card.
- **Extracao_por_IA**: leitura do PDF_da_Proposta pelo Gemini que devolve sugestões de campos (`lib/proposal-extraction.ts`).
- **Sugestao**: valor ou item de plano proposto pela Extracao_por_IA, nunca gravado nem confirmado sem ação humana.
- **Conclusao_da_RP**: saída de um Card da Etapa RP para uma Etapa posterior diferente de PERDIDO.
- **Valor_Original_da_Proposta**: valor da primeira proposta, informado e confirmado por uma pessoa com base no PDF_da_Proposta na PRIMEIRA Conclusao_da_RP (D-49), congelado nesse momento e preservado sem alteração posterior. As mudanças posteriores de valor acontecem só no Valor_Final_Negociado, por Ajuste_de_Valor, e ficam no histórico.
- **Valor_Final_Negociado**: valor acordado no Fechamento, registrado separadamente do Valor_Original_da_Proposta. É o valor ganho; não é faturamento nem recebimento.
- **Ajuste_de_Valor**: alteração do Valor_Final_Negociado depois de registrado, com justificativa, autor e data.
- **Fechamento**: ato de levar um Card para uma Etapa do tipo GANHO.
- **Primeiro_Fechamento**: o Evento_Comercial de fechamento mais antigo do Card.
- **Reabertura**: ato de devolver à condição de aberto um Card fechado como ganho, movendo-o para uma Etapa aberta anterior a GANHO. Cards Perdidos não recebem uma nova ação especial de reabertura nesta Spec.
- **Cancelamento**: ato de encerrar comercialmente um Card em ganho, que permanece na Etapa GANHO marcado como "cancelado". Não se confunde com o cancelamento da execução do Projeto, tratado na Spec de execução.
- **Reversao**: Reabertura ou Cancelamento de um ganho comercial.
- **Evento_Comercial**: registro imutável de um marco comercial do Card (conclusão da RP, plano confirmado, fechamento, perda, Ajuste_de_Valor, Reabertura, Cancelamento), com autor, data e hora, justificativa quando exigida, e dados antes e depois.
- **Ganho_Vigente**: Card cujo estado atual é ganho: fechado e não revertido por Reabertura nem por Cancelamento.
- **Data_de_Fechamento**: instante em que o Card entra em uma Etapa do tipo GANHO, registrado automaticamente pelo Servidor.
- **Painel_de_Negocios**: painel da unidade de vendas (hoje `NEGOCIOS`) em `/paineis/unidades/NEGOCIOS`.
- **Servidor**: as rotas de API do Sistema, que verificam sessão e permissão por `lib/permissions.ts`.
- **Interface**: telas do funil e modais, construídas com `components/ui` e os tokens de `docs/DESIGN.md`.
- **Pessoa_Autorizada**: usuário ativo que `lib/permissions.ts` autoriza para a ação em questão. Para ações comerciais desta Spec, aplica-se o acesso atual de edição da unidade (`canEditUnit`); a confirmação do Plano_do_Projeto exige o Papel_Diretoria_de_Projetos.
- **Presidencia** e **Vice-Presidencia**: pessoas com `globalRole` `PRESIDENTE` e `VICE_PRESIDENTE`.

---

## (A) Fatos encontrados no código

Cada fato foi verificado lendo o arquivo indicado nesta sessão. Itens do relatório de investigação que não foram confirmados estão em "A.2 Itens não confirmados ou divergentes".

### A.1 Fatos confirmados

- **F-1. Tipo de Etapa deduzido pelo nome.** `phaseKind()` em `lib/funnel-gate.ts:12-20` classifica por substring do nome normalizado (`perdido`, `ganho`/`fechado`, `diagnostico`, `proposta`, `reuniao`, senão `other`). `Phase` (`prisma/schema.prisma` ~149-164) tem `isFinal` e `order`, sem coluna de tipo.
- **F-2. O nome também é lido em outros pontos.** `evaluateDiagnosticGate` procura `diagnostico` por nome (`lib/validations.ts` ~164-166, `normalizePhaseName` ~106); `isProposalPhaseName` (`lib/card-attachment.ts`, última função) procura `proposta`; a precificação procura `proposta` em minúsculas (`app/api/tools/pricing/route.ts` ~89); a extração usa `phaseKind(...) === 'proposta'` (`app/api/cards/[id]/attachment/extract/route.ts`); modais usam `phaseKind` (`components/modals/PhaseTransitionModal.tsx` ~57) e `isProposalPhaseName` (`components/modals/CardDetailModal.tsx` ~161).
- **F-3. Modelo do Card.** `Card` (`schema.prisma` ~184-205) tem título, descrição, ordem, fase, responsável, `createdAt`/`updatedAt`. Não tem valor, cliente, data de fechamento nem estado de ganho/cancelado.
- **F-4. Valores de campos são texto.** `CardFieldValue.value String?` (`schema.prisma` ~239-252), único por `(cardId, fieldId)`. Campos do modelo padrão em `lib/funnel-template.ts` (`SALES_TEMPLATE`): `proposal_value`, `proposal_validity`, `proposal_sent_date` (alias `presentation_date`), `final_value`, `closing_date` (alias `contract_signed_date`), entre outros. Não há tipo de campo "data e hora": a reunião usa `meeting_date` (DATE) e `meeting_time` (TEXT).
- **F-5. Formato legado dos valores desconhecido.** `moneyToStored` (`lib/proposal-extraction.ts`) grava ponto decimal ("12500.5") e `normalizeDecimalInput` (`lib/ui/format.ts:29`) converte "1.234,56" em "1234.56", mas valores antigos digitados sem essas funções podem estar em outro formato. O código não permite saber quais existem (ver R10.4 e R16.10).
- **F-6. Histórico.** `CardActivity` (`schema.prisma` ~254-269) tem `type` (comentário: PHASE_CHANGE, CARD_CREATED, FIELD_UPDATED, COMMENT), `description`, `metadata` em texto JSON e `userId` com `onDelete: SetNull`. `PHASE_CHANGE` é gravado em `app/api/cards/[id]/move/route.ts` (~114-127) com `fromPhaseId/Name` e `toPhaseId/Name`. Os eventos de anexo usam `type: 'COMMENT'` (`app/api/cards/[id]/attachment/route.ts`).
- **F-7. Exclusão física.** `DELETE /api/cards/[id]` faz `prisma.card.delete` (`app/api/cards/[id]/route.ts` ~58-63) e exige apenas `canEditUnit`; valores, atividades e anexo vão por cascata (`onDelete: Cascade` em `schema.prisma`).
- **F-8. Edição de campos fora da Movimentacao.** `PATCH /api/cards/[id]` grava `fieldValues` (inclusive `final_value`, `proposal_value`, `closing_date`) para quem tem `canEditUnit`, sem justificativa e sem validar a Etapa; só registra uma atividade `FIELD_UPDATED` com os rótulos, sem valores antes/depois (`app/api/cards/[id]/route.ts` ~36-58).
- **F-9. Regras atuais de passagem.** `computeTransition` (`lib/funnel-gate.ts`) exige, para avançar, os campos obrigatórios da Etapa de origem e das puladas; para entrar em Etapa final (`isFinal`) exige também os campos dela; para `perdido` exige só os campos de perda; movimento para trás ou na mesma Etapa não exige nada. A rota responde 422 `PHASE_GATE_VALIDATION_FAILED` com `diagnosticProgress`, `missingFields` e `attachment` (`move/route.ts` ~85-105) e aceita `dryRun` (`lib/validations.ts` ~32).
- **F-10. Regra atual de saída do Diagnóstico.** Sair do Diagnóstico exige ao menos **um campo** do Diagnóstico preenchido (texto com só espaços não conta), além dos obrigatórios; sem campos configurados, a movimentação é recusada com `NO_FIELDS` (`lib/validations.ts` ~150-180). Não existe exigência de anexo nem de registro escrito de conteúdo mínimo definido.
- **F-11. Regra atual do PDF.** O PDF é exigido só para entrar em `ganho` quando o card passa pela Proposta (`attachmentRequired`, `lib/funnel-gate.ts`, ~95-98). **Não** é exigido para concluir a Proposta nem para ir a `perdido`. Se a Etapa de origem for posterior à Proposta, o PDF não é exigido.
- **F-12. Anexo.** `CardAttachment` (`schema.prisma` ~207-220): um por card (`cardId @unique`), `kind` padrão "PROPOSTA", `Bytes`, limite de 10 MB e conteúdo `%PDF-` (`lib/card-attachment.ts`). `POST` exige `canEditUnit` e **só aceita anexar com o card na Etapa cujo nome contém "proposta"** (`attachment/route.ts` ~78-82); `DELETE` remove sem restrição de Etapa. Cada anexo e remoção gera `CardActivity` do tipo `COMMENT`. Há um único anexo por card, então anexar um documento de diagnóstico substituiria o PDF da proposta.
- **F-13. Extração por IA existente.** `POST /api/cards/[id]/attachment/extract` exige `canEditUnit` e Etapa "proposta", lê o PDF salvo, chama `extractProposalFromPdf` e **não grava nada**; devolve sugestões por campo (`valor`, `escopo`, `validade`, `envio`, `observacoes`) com status `FOUND`/`REVIEW`/`NOT_FOUND`, ou `unavailable` com mensagem em português. O prompt manda não inventar e devolver `null` para ausência; `validade` em prazo ("30 dias") vira só orientação (`lib/proposal-extraction.ts`). Na interface, `CardAttachmentSection` chama a rota; `applyProposalSuggestions` coloca os valores no formulário com avisos "confira antes de confirmar", sem salvar (`components/modals/CardAttachmentSection.tsx`, `CardDetailModal.tsx`, `PhaseTransitionModal.tsx`). Consome a cota mensal do Gemini (`reserve('gemini', ...)`).
- **F-14. "Diretoria de Projetos" não é unidade.** `lib/permissions.ts` fixa `DEPARTMENTS` (Negócios, AdmJurFin, Gente, Mídias) e `SECTORS` (cinco setores); a expressão "diretoria de projetos" aparece apenas no texto de um card do seed (`prisma/seed.ts` ~598). Não há unidade, cargo ou permissão com esse nome; a decisão é representá-la por um papel configurável por dados (D-28), definido na Spec de execução.
- **F-15. Permissões do funil.** `canViewUnit` = Presidência/Vice ou membro da unidade; `canEditUnit` é igual a `canViewUnit` (`lib/permissions.ts` ~169-181). `canUseNegociosTools` e `canAssignLeads` (~309-317) cobrem ferramentas e leads; `canAccessFinance` (~354) cobre AdmJurFin. Nenhuma função distingue quem pode fechar, reabrir, cancelar ou alterar valor.
- **F-16. Movimentação não é atômica nem tem controle de concorrência.** `move/route.ts` lê o card, calcula os requisitos, grava valores (`upsertCardFieldValues`), atualiza a fase (`card.update`) e cria a atividade em chamadas separadas, sem `$transaction`, sem verificar se a fase do card mudou desde a leitura, e sem chave de idempotência. Mover para a Etapa em que o card já está passa (`direction: 'same'`) e reordena, sem atividade.
- **F-17. Precificação.** `PricingProposal` (`schema.prisma` ~222-237) tem `finalPrice Decimal(12,2)` e `cardId @unique`. `app/api/tools/pricing/route.ts` (~82-165) cria um card diretamente na Etapa "proposta" (ou na primeira) e grava `proposal_value`. Portanto cards podem nascer em Etapa posterior sem passar pelas anteriores (já registrado como observação em `docs/PLANO-INTEGRACAO.md` 8.8). `findSalesPipe` (`lib/units.ts` ~41-56) procura funil da unidade NEGOCIOS preferindo "Vendas" no nome.
- **F-18. Conversão de lead.** `app/api/tools/leads/[id]/convert/route.ts` cria o card na primeira Etapa, exigindo edição em NEGOCIOS.
- **F-19. Contrato.** Não existe entidade de contrato; só a solicitação "Minuta de Contrato" a AdmJurFin em `components/modals/ClosedDealContractModal.tsx`, sem chave estrangeira para o card.
- **F-20. Painéis.** `lib/dashboards/` agrega só contagens e não expõe valores de campos dos cards. Cards por Etapa vêm de `cardRowsByPhase` (`repository.ts` ~274, usado em `service.ts` ~231-235) e são "foto atual" (não dependem do período). Leads e conversão existem só quando `code === 'NEGOCIOS'` (`service.ts` ~238). Períodos 7d/30d/90d/tudo em America/Sao_Paulo (`period.ts`). Não existe indicador de ganhos, perdidos ou propostas.
- **F-21. Financeiro.** `FinancialTransaction` (`schema.prisma` ~648-661) usa `amount Float`, `relatedCardId` sem chave estrangeira, e só é acessível a AdmJurFin e Presidência (`canAccessFinance`). Não há vínculo confiável entre valor ganho e valor faturado/recebido.
- **F-22. Padrão de configuração por dados.** `lib/navigation/config.ts` é o padrão recente de configuração por dados; `lib/funnel-template.ts` já usa `aliases` para nomes legados de campos (`main_pain`, `presentation_date`, `contract_signed_date`).
- **F-23. Convenções de repositório.** Migrações aditivas com a data real no nome (`AGENTS.md`); testes de integração só em banco terminado em `_test`; `npm test` roda offline.

### A.2 Itens não confirmados ou divergentes do relatório

- O relatório afirma que a rota de anexo só aceita a fase "Proposta" e que a interação com a nova RP precisa ser relatada. **Confirmado** (F-12). O efeito: se a Etapa RP for nomeada de modo que o nome não contenha "proposta" (ex.: "RP"), `isProposalPhaseName` falha e o anexo é recusado. Isso reforça R1 e R6.
- O relatório diz que o gate exige o PDF para ir a Ganho passando pela Proposta. **Confirmado** (F-11). Complemento: o PDF **não** é exigido para concluir a Proposta (ir de Proposta a outra Etapa que não seja Ganho).
- O relatório não menciona que o formato de `closing_date` é texto sem validação de data real no servidor e que `PATCH /api/cards/[id]` altera valores sem justificativa (F-8). Isso é relevante para os requisitos 8 e 9.
- A existência de dados de produção (cards, Etapas renomeadas, formatos de valor) **não pôde ser verificada** a partir do código. Não há acesso ao banco nesta etapa.

---

## (B) Decisões já definidas pelo usuário

- **D-1. Fluxo inicial.** Reunião marcada → RD → RP → Fechado/Ganho, com Perdido como encerramento alternativo. Os nomes podem variar entre EJs.
- **D-2. Tipo explícito de Etapa.** A lógica usa tipos ou configuração explícita de etapa, sem comparar rótulos em português. Sem multi-organização; a meta é permitir cópias adaptáveis por EJ.
- **D-3. Interface na passagem.** Ao mover um card, aparece interface para preencher o que falta na Etapa de destino; o card só avança quando os requisitos são atendidos.
- **D-4. Validação dupla.** Interface e servidor; chamada direta à API não pode burlar.
- **D-5. Saída de RD.** Exige registro escrito do diagnóstico **ou** documento anexado que identifique o diagnóstico do possível projeto.
- **D-6. Conclusão de RP.** Exige o PDF da proposta anexado. A proposta é preparada e finalizada pela Diretoria de Projetos.
- **D-7. IA reaproveitada.** Se a extração por IA já existe, reaproveitá-la: valores extraídos são apresentados para conferência humana antes de salvar e a IA não inventa dados ausentes.
- **D-8. Preservação.** Preservar edição das Etapas, permissões, histórico e navegação existentes.
- **D-9. Fechamento conta uma vez.** Ao entrar em Fechado/Ganho, o Card conta uma vez como oportunidade ganha, pela data do primeiro fechamento. Reabrir e fechar novamente não duplica o indicador.
- **D-10. Dois valores.** Preservar o valor original da proposta e registrar separadamente o valor final negociado.
- **D-11. Alteração de valor.** Exige justificativa e registro de quem alterou e quando.
- **D-12. Reabrir e cancelar.** Deve existir forma de reabrir ou cancelar uma oportunidade fechada, com justificativa; preservar histórico; não apagar fisicamente o card.
- **D-13. Efeito na contagem.** A Spec define como reabertura/cancelamento afeta a contagem atual de ganhos e como manter os registros históricos.
- **D-14. Sem faturamento no funil.** Ganho comercial não é projeto concluído, faturamento ou pagamento recebido. O valor de projetos concluídos fica na Spec de execução, separado do valor recebido.
- **D-15. Compatibilidade.** Adaptar "Diagnóstico" para RD e "Proposta" para RP preservando dados; sem migração destrutiva; sem reclassificar cards sem regra segura.
- **D-16. Dados de demonstração.** Os registros existentes são de teste. Não criar eventos retroativos para esses cards. Em etapa futura, quando a pessoa usuária declarar que a aplicação está pronta para uso real, planejar a limpeza dos registros de teste, preservando usuários e configurações. Não limpar dados agora.
- **D-17. Confirmação do fechamento.** Antes de mover um Card para Fechado/Ganho, a Interface deve pedir confirmação contextual.
- **D-18. Formato dos valores.** Campos monetários devem exibir dica de formato. Os valores atuais são demonstrativos.
- **D-19. Divisão das Specs.** Esta Spec cobre a etapa comercial até o ganho/perda. A execução pós-venda é tratada em Spec conectada e separada.
- **D-20. Permissões comerciais.** Manter o acesso atual `canEditUnit` para fechar, reabrir, cancelar e alterar valores; registrar autor, data e justificativa quando aplicável.
- **D-21. Reuniões.** Reunião marcada exige data e horário agendados; RD e RP exigem data e horário realizados.
- **D-22. Diagnóstico.** Exigir o campo dedicado "Conclusão do diagnóstico" sem tamanho mínimo ou um documento de diagnóstico.
- **D-23. Anexos.** Permitir vários anexos por Card, identificados por finalidade. PDF da proposta somente em PDF; documento de diagnóstico aceita PDF ou imagens comuns.
- **D-24. Divergência de valor.** Prevalece o valor confirmado por uma pessoa; a Interface avisa quando divergir do PDF ou da precificação.
- **D-25. Exclusão.** Bloquear exclusão física de Card com fechamento comercial; orientar Cancelar ou Reabrir com justificativa.
- **D-26. Cards atuais.** Ignorar fechamentos retroativos dos registros de teste. A limpeza será planejada para uma instrução futura explícita e preservará usuários e configurações.
- **D-27. Plano antes do Fechamento.** O Fechamento exige o Plano_do_Projeto confirmado pelo Papel_Diretoria_de_Projetos e guardado no Card, incluindo prazo geral e prazo de cada unidade participante. Alterar um plano confirmado exige nova confirmação. Ao fechar, o Sistema cria o Projeto a partir desse plano. Quem fecha continua sendo quem tem `canEditUnit` na unidade do Card (D-20).
- **D-28. Papel da Diretoria de Projetos.** É um papel configurável por dados, concedido pela Presidência ou pela Vice-Presidência e verificado em `lib/permissions.ts`; não cria unidade nova e não é inferido pelo nome do cargo. É o responsável geral do Projeto, sem pessoa específica.
- **D-29. Reverter o ganho e o Projeto.** Reabrir ou cancelar o ganho só é permitido com o Projeto `AGUARDANDO_ALOCACAO` (o Projeto é cancelado junto) ou `CANCELADO`. Com o Projeto `EM_ANDAMENTO`, a ação é bloqueada e a Diretoria cancela a execução primeiro. Com o Projeto `CONCLUIDO`, é bloqueada.
- **D-30. Ajuste de valor e Projeto.** O Ajuste_de_Valor é permitido até o Projeto ser concluído. O Projeto lê o valor do Card, sem cópia. Ao concluir, o valor vigente é congelado e somado; depois da conclusão o ajuste é bloqueado.
- **D-31. Projeto cancelado.** Um Card tem no máximo um Projeto não cancelado por vez. Cancelado o Projeto, o ganho pode ser revertido e um novo Fechamento cria outro Projeto.
- **D-32. Contagem de ganhos.** "Ganhos" no período são os Cards em Ganho_Vigente cujo Primeiro_Fechamento caiu no período, cada Card uma vez. Reversões aparecem num indicador separado "Revertidos", na data em que ocorreram, e os eventos originais ficam preservados.
- **D-33. Contagem de perdidos.** "Perdidos" conta só os Cards que estão em PERDIDO agora, pela data do último evento de perda. O movimento para trás continua como hoje.
- **D-34. Propostas.** Dois indicadores: "propostas concluídas no período" (Cards que concluíram a RP avançando, não para PERDIDO, uma vez por Card, pela data da primeira conclusão) e "propostas em aberto agora" (Cards na RP neste momento).
- **D-35. Cancelamento comercial.** O Card permanece na Etapa GANHO marcado como "cancelado", fora de Ganho_Vigente e fora da contagem de cards por etapa de GANHO. Só volta ao fluxo pela Reabertura, com justificativa e permissão, para uma Etapa aberta, e pode ser fechado de novo.
- **D-36. RD e RP obrigatórias.** Não é permitido pular a RD nem a RP: o Card passa por uma ou mais reuniões de diagnóstico antes da RP e só chega a GANHO passando pela RP. A precificação pode criar o Card direto na RP; esse Card só conclui a RP com o diagnóstico exigido (R5.10).
- **D-37. Notificações.** Notificação interna é uma caixa dentro do Sistema mais e-mail; a ação de negócio nunca depende do e-mail (definido na Spec de execução).
- **D-38. Visibilidade do Projeto.** Todo membro ativo vê um resumo somente leitura do Projeto (inclusive o valor final negociado atualmente confirmado e o PDF da proposta) e o indicador de valor de projetos concluídos; o detalhe operacional é restrito. A unidade de origem do Card vê o Card e o resumo e só vê o detalhe operacional se também participar do Projeto (definido na Spec de execução).
- **D-39. Versões do PDF da proposta.** O PDF_da_Proposta não pode ser excluído enquanto houver ganho vigente. Uma correção é anexada como nova versão, preservando a anterior no histórico.
- **D-40. Valores da proposta e das negociações.** O valor original da proposta, confirmado a partir do PDF, fica congelado quando a RP é concluída pela primeira vez; o valor negociado é registrado separadamente. Se o valor negociado mudar, exige-se justificativa e mantém-se o histórico. As versões anteriores dos PDFs permanecem no histórico, sem valor financeiro próprio por versão.

### Decisões confirmadas na revisão das pendências técnicas (D-41 a D-54)

Estas decisões resolvem as pendências PT-1, PT-4, PT-5, PT-6, PT-8, PT-10, PT-12 e PT-13 e os bloqueios B-1 a B-8 do `tasks.md`. Onde houver diferença com D-1 a D-40, vale esta lista.

- **D-41. Reuniões como registros individuais.** As reuniões RD e RP têm registros individuais (Reuniao_Registrada), cada um com tipo (RD ou RP), data e hora MARCADAS, data e hora REALIZADAS e anotações. Um Card criado direto na RP registra a reunião RD e o diagnóstico na tela da RP, sem mudar de Etapa. Resolve PT-1 e PT-13.
- **D-42. Formatos do Documento_do_Diagnostico.** PDF, JPG/JPEG, PNG e WebP, verificados pela assinatura do conteúdo e não só pela extensão ou pelo tipo informado pelo cliente; limite de 10 MB, o padrão atual dos anexos (F-12). Resolve PT-4.
- **D-43. Sugestão de plano pela IA.** A IA sugere apenas Unidades EXISTENTES e uma sequência claramente identificável, mostrando a evidência extraída do PDF para cada unidade. Não infere prazo nem tamanho de equipe. Nada é salvo sem confirmação humana. Resolve PT-5.
- **D-44. Plano depois da Reversao.** Depois da Reabertura ou do Cancelamento do ganho, o plano permanece salvo no Card como Plano_Rascunho, sem confirmação. Precisa ser revisado e confirmado de novo para um novo Fechamento. Resolve PT-6.
- **D-45. Cards antigos em Ganho.** Card_Legado_em_Ganho é dado legado ou de teste: não pode ser reaberto nem cancelado pelo novo fluxo, não entra nos indicadores e será limpo antes do lançamento. A limpeza fica fora desta Spec, e nenhuma tarefa apaga dados. Resolve PT-8.
- **D-46. Rota de leitura do histórico de valores.** Existe uma rota de leitura do histórico comercial e de valores do Card, protegida pelas permissões de detalhe do Card (D-38). Resolve a lacuna de leitura registrada em B-6.
- **D-47. Versões do PDF da proposta.** Até 20 versões por Card, preservando as anteriores. A 21ª é recusada com erro em português. Resolve PT-12.
- **D-48. Reabrir um ganho cancelado.** Ao reabrir um ganho cancelado, o Sistema limpa `cancelledAt` e preserva o evento de cancelamento no histórico.
- **D-49. Valor original da proposta.** O Valor_Original_da_Proposta é informado e confirmado por uma pessoa, com base no PDF, na PRIMEIRA Conclusao_da_RP. Resolve a primeira parte de B-5.
- **D-50. Valores textuais atuais.** Os valores textuais atuais (dados de teste) NÃO são convertidos. Os campos numéricos novos começam nulos. Resolve a segunda parte de B-5.
- **D-51. Ordem de implantação.** A migração aditiva é aplicada ANTES de publicar o novo código. Nenhuma tarefa desta Spec aplica migração em desenvolvimento ou produção. Resolve PT-10 e B-7.
- **D-52. Contratos com a Spec de execução.** Esta Spec usa as assinaturas reais de `lib/execucao/repository.ts`: `createProjectFromCardPlan(tx, { plans }, cardId, closedBy, now?)` e `cancelProjectByCommercialReversal(tx, projectId, actor, now?)`, sem alterar `lib/execucao/*`. Resolve a parte de contrato de B-8.
- **D-53. Ordem da migração comercial.** A migração comercial vem DEPOIS de `20261205160857_execucao_projetos`: o nome usa a data e a hora reais da geração, posteriores a `20261205160857`, geradas offline na implementação. Resolve a parte de carimbo de B-8.
- **D-54. Permissões em arquivo único.** As permissões comerciais ficam em `lib/permissions.ts` (R13.1). Não existe `lib/commercial/permissions.ts`.

### Decisões adicionais confirmadas (D-55 a D-61)

Estas decisões resolvem as lacunas L-1 a L-4 do `tasks.md`. Onde houver diferença com D-1 a D-54, vale esta lista; D-41 a D-54 permanecem como estão, exceto onde o texto abaixo diz que uma delas foi refinada.

- **D-55. "Reunião marcada" é o agendamento da primeira reunião RD.** A Etapa "Reunião marcada" corresponde ao agendamento da PRIMEIRA reunião de diagnóstico, registrada como Reuniao_Registrada de tipo RD no MESMO Card. Quando a reunião acontece, o horário REALIZADO é registrado nessa mesma Reuniao_Registrada. Nenhum outro Card é criado. Refina D-21 e D-41. Resolve a primeira parte de L-2.
- **D-56. Reunião futura sem avançar o Card.** É permitido agendar uma reunião futura (data e hora marcadas, sem realizadas) enquanto o Card ainda está em Etapa anterior à da reunião. O agendamento NÃO muda a Etapa do Card. A data e hora realizadas continuam só aceitas com o Card na Etapa do tipo da reunião (RD na RD; RP na RP). Resolve a segunda parte de L-2.
- **D-57. Um documento de diagnóstico por reunião RD.** Cada Reuniao_Registrada de tipo RD pode ter um Documento_do_Diagnostico, de até 10 MB, em PDF, JPG/JPEG, PNG ou WebP, verificado pela assinatura do conteúdo. Não há limite de quantidade além de um por reunião RD. Refina D-42, D-23 e D-5 (o documento deixa de ser do Card e passa a ser da reunião). Resolve L-3.
- **D-58. Ocultar reunião depois do Fechamento, sem apagar.** Depois do fechamento, uma Reuniao_Registrada pode ser retirada da visualização com justificativa obrigatória; a ação e o registro original permanecem no histórico de auditoria (ocultação lógica, nada é apagado). Antes do fechamento a reunião continua podendo ser excluída, com `CardActivity`. Substitui a premissa "a exclusão da reunião fica bloqueada depois do fechamento" de L-4(c).
- **D-59. PDFs de proposta antigos são dados de teste e ficam fora do fluxo novo.** Os anexos já gravados em `CardAttachment` não são migrados, exibidos como versões novas, usados para satisfazer os requisitos do fluxo comercial nem contados no limite de 20. A tabela e os registros existentes permanecem intocados; a limpeza geral dos dados de teste será feita em etapa futura, fora desta Spec. Nenhuma tarefa desta Spec apaga dados.
- **D-60. Reversão devolve o plano a rascunho.** A Reabertura e o Cancelamento comercial mantêm o plano salvo no Card como Plano_Rascunho e retiram a sua confirmação. Confirma D-44 para as duas ações e resolve L-4(d).
- **D-61. Autoria real de quem fecha ou reverte.** Quem tem permissão comercial para editar o Card (`canEditUnit`, com carga escopada) pode fechar ou reverter o ganho (confirma D-20). A capacidade registrada descreve a autorização usada naquela ação: sempre `COMMERCIAL_EDITOR`, mesmo se a pessoa também for gerente; não concede permissões de execução nem altera indicadores. O rótulo no histórico é "Edição comercial do Card". A Spec de execução implementou o quarto valor na tarefa 12.1; esta Spec monta o autor comercial em `lib/commercial/engine-actor.ts` na tarefa 6.13. Nenhuma das Specs altera permissões de execução.

### Decisões de criação direta de Card (D-62 a D-64)

Estas decisões aplicam-se a `POST /api/cards` e à precificação (`app/api/tools/pricing/route.ts`). Refinam R3.11 e substituem, para funis classificados, o comportamento de F-17 de criar o Card na Etapa "proposta" ou, na falta dela, na primeira Etapa. Neste texto, "funil classificado" é o funil de vendas cujas Etapas foram classificadas por Tipo_de_Etapa diferente de NAO_CLASSIFICADA (R1.1, R1.3, R1.4, R16.3), e "funil legado" é o que só tem Etapas NAO_CLASSIFICADA. "Funil misto" é o que tem Etapas dos dois tipos (parte classificada, parte NAO_CLASSIFICADA); na precificação ele segue a regra do funil classificado (D-64, que resolve a lacuna L-7 do `tasks.md`).

- **D-62. Precificação: botão "Criar card" permanece e a RP é obrigatória em funil classificado.** O botão "Criar card" continua existindo. Em funil classificado com Etapa RP, o Servidor cria o Card direto na RP e grava `createdDirectlyInRp = true` (R3.11, R5.10). Em funil classificado ou misto SEM Etapa RP, a API recusa com 422, antes de qualquer gravação (nenhum Card, valor ou `PricingProposal` criado por essa chamada), com mensagem em português que orienta configurar a RP. Nesse caso a Interface mostra a orientação, preserva a opção de salvar só a precificação e leva a pessoa com permissão ao caminho existente de configuração do funil (classificação de Etapa, tarefa 7.10) para tentar de novo. Responde a pergunta do design sobre o fallback: o fallback "primeira Etapa" deixa de valer para funis classificados e mistos.
- **D-63. Funis legados: só GANHO classificado bloqueia a criação direta.** Uma Etapa NAO_CLASSIFICADA continua aceitando criação direta de Card, inclusive se chamada "Ganho" ou marcada como final, e a precificação em funil legado mantém o comportamento atual (F-17). A recusa de criação direta vale somente quando `stageType === 'GANHO'`. A criação direta em PERDIDO não é bloqueada por esta Spec. Funis legados passam a ter as regras novas classificando as Etapas (R16.3), não por heurística de nome. Vale para `POST /api/cards` e para a precificação.
- **D-64. Funil misto na precificação segue o classificado (resolve L-7).** Funil misto (Etapas classificadas e NAO_CLASSIFICADA) sem Etapa RP oficial (nenhuma Etapa com `stageType === 'RP'`) responde 422 `NO_RP_STAGE` antes de qualquer gravação (nem `PricingProposal`), igual ao funil classificado sem RP, mesmo que exista uma coluna legada chamada "Proposta". A busca por nome ("proposta") só vale em funil totalmente legado (todas as Etapas NAO_CLASSIFICADA). Funil misto COM RP cria o Card na RP oficial com `createdDirectlyInRp = true`. A interface trata `NO_RP_STAGE` do mesmo modo nos três casos e preserva "Salvar só a precificação". A ordem de verificação é: RP ausente (`NO_RP_STAGE`) antes da recusa de GANHO; com RP, o destino é sempre a RP.

### Decisões de destino sem classificação (D-65 e D-66)

Estas decisões aplicam-se à Movimentacao (`PATCH /api/cards/[id]/move`, simulação e real, e `moveCommercialCard`) e à Reabertura (`POST /api/cards/[id]/reopen`, `reverseCommercialCard`). Código estável da recusa: 422 `UNCLASSIFIED_TARGET_STAGE`. A decisão fica num único ponto, `isUnclassifiedTargetBlocked` em `lib/stage-type.ts`.

- **D-65. Reabertura recusa destino NAO_CLASSIFICADA antes de gravar.** No fluxo comercial (D-66), a Reabertura recusa uma Etapa de destino NAO_CLASSIFICADA com 422 `UNCLASSIFIED_TARGET_STAGE`, antes de qualquer gravação (nenhum `CardActivity`, Evento_Comercial, mudança de Etapa, de `cancelledAt` ou de plano, e nenhum cancelamento de Projeto). A mensagem orienta escolher outra Etapa ou classificar a Etapa, conforme a pessoa possa ou não classificar (`canClassify`). A interface não oferece essas Etapas como destino e mostra a mensagem do servidor, com link para o funil quando a pessoa pode classificar. As demais restrições da Reabertura não mudam (R12).
- **D-66. O bloqueio vale só no fluxo comercial.** O fluxo comercial é o do funil da unidade de vendas (`COMMERCIAL_CONFIG.salesUnitCode`), o mesmo critério que decide onde a tela de classificação aparece e quem classifica Etapas. Nele, Card em Etapa classificada, inclusive OUTRA, não vai para Etapa NAO_CLASSIFICADA; Card em Etapa NAO_CLASSIFICADA (funil legado ou misto) segue livre. Funis operacionais (outras unidades) seguem as regras normais, inclusive OUTRA para NAO_CLASSIFICADA. Ter uma Etapa OUTRA não torna o funil comercial.

### Decisão sobre conflito de valor do PDF (D-67)

- **D-67. Conflito entre o valor digitado e o valor sugerido pelo PDF exige escolha explícita (detalha D-24).** Quando a Extracao_por_IA trouxer um valor de proposta diferente do já digitado no formulário, a Interface não o substitui: o valor digitado fica preservado e a pessoa escolhe "Manter o valor digitado" ou "Usar o valor sugerido". A comparação é feita em centavos (`detectSuggestionConflict`, `lib/commercial/value-divergence.ts`). Formato ambíguo ou inválido em qualquer dos lados conta como conflito e nunca é convertido nem substituído em silêncio (D-18). Campo vazio, valores iguais ou sugestão ausente não geram aviso. A sugestão nunca é gravada: a escolha só altera o formulário, e a gravação continua sendo do Salvar ou do confirmar da pessoa. O aviso de divergência com o `finalPrice` da precificação (D-24) continua independente e não depende desta escolha. Implementado em `applyProposalSuggestions` (`lib/proposal-extraction.ts`) e `components/commercial/ProposalValueChoice.tsx`, usado em `CardDetailModal` e `PhaseTransitionModal`.

### Decisão sobre nomes de códigos de erro (D-68)

- **D-68. Os nomes de código existentes prevalecem sobre os nomes antes previstos.** O código de erro do ajuste de valor com Projeto `CONCLUIDO` é `PROJECT_ALREADY_COMPLETED` (422, `lib/commercial/engine.ts`), e o da modificação concorrente do mesmo Card é `CONCURRENT_MODIFICATION` (409, `lib/commercial/repository.ts`). Os nomes `PROJECT_COMPLETED` e `CARD_PHASE_CONFLICT`, usados em versões anteriores desta spec, ficam abandonados. Não muda comportamento, status HTTP nem requisito; só o nome do código citado em `design.md` e `tasks.md`.

### Decisões do lote 2 da Etapa 10 (D-69 a D-72)

Aprovadas na implementação do lote 2 de 4 (2026-12-10). Já estão no código; onde houver diferença com texto anterior desta Spec, vale esta lista (ajustes em R5.8, R8.2/R8.15 e R4.11/R4.15 indicados abaixo).

- **D-69. Diagnóstico sem o campo "Conclusão do diagnóstico" orienta o documento (R5.8; tarefa 9.8).** Quando a Etapa RD não tem o campo "Conclusão do diagnóstico", o modal de transição ORIENTA anexar o documento à reunião RD: não cria o campo e não guarda o texto fora de `CardFieldValue`. Quando o campo existe, o modal preserva a opção de escrever o texto e continua aceitando também o documento. **Ajuste de R5.8:** a Interface não "oferece o campo padrão" quando ele falta; ela orienta o documento. O campo padrão continua existindo no funil criado por "Criar funil de vendas" ou pelo modelo (`lib/funnel-template.ts`). Corolário já implementado: em Etapa classificada, o campo configurado do diagnóstico NÃO conta como obrigatório pendente quando já existe documento de reunião RD não oculta (R5.1 a R5.3, D-22), no Servidor (`lib/funnel-gate.ts`) e no modal; a Etapa NAO_CLASSIFICADA segue o comportamento legado (R5.9). Também: em Etapa classificada, somente o campo `diagnostic_conclusions` vale como Registro_do_Diagnostico (a decisão não olha o nome de outro campo), e o texto "finalizada pela Diretoria de Projetos" (R7.6) está na seção do PDF da proposta.
- **D-70. Extração por IA só em Etapa classificada oficialmente como RP (R8.2, R8.15; tarefa 7.4).** A rota `POST /api/cards/[id]/attachment/extract` só aceita o Card em Etapa com `stageType === 'RP'`. Uma Etapa NAO_CLASSIFICADA chamada "Proposta" NÃO é elegível. Servidor: 422 `STAGE_NOT_CLASSIFIED_RP`, com `canClassify` e orientação (classificar a Etapa ou pedir a quem tem permissão), devolvido antes de reservar cota e antes de gravar `CardActivity`; Etapa classificada que não é RP continua recusada com 400. Interface: sem botão de IA e sem leitura automática, com orientação (e link para `/pipe` quando `canClassify`). **Exceção explícita a R1.3 e R7.8**, que mantêm o comportamento por nome em Etapa NAO_CLASSIFICADA: ela vale para o PDF obrigatório e para o anexo, mas NÃO para a extração por IA. O `dryRun` de `move` devolve `canClassify`.
- **D-71. Reuniões depois de Reabrir um Card (R4.11, R4.15; tarefa 7.24).** Após a REABERTURA de um Card, é permitido criar e editar reuniões da nova negociação. As reuniões que já faziam parte de um fechamento anterior ficam preservadas: `PATCH` responde 409 `MEETING_CLOSED_ROUND`, `DELETE` responde 409 `MEETING_USE_HIDE`, e elas só podem ser ocultadas com justificativa (D-58). Card fechado (ganho vigente, cancelado ou legado em GANHO) segue bloqueado: `PATCH` 409 sem `code`, `POST` 422 `MEETING_OUT_OF_WINDOW` ou 409 `MEETING_CARD_CLOSED`. Regra pura em `lib/commercial/meetings.ts` (`meetingRound`, `isCardClosedForMeetings`, `meetingCardLock`, `canEditMeeting`): a fronteira de rodada é o evento mais recente entre `CLOSED_WON`, `CANCELLED` e `REOPENED`; uma reunião é de rodada encerrada se `createdAt` for menor ou igual à fronteira (empate conta como encerrada; na dúvida, bloqueia). Não há coluna de rodada e não há migração. O `GET` de reuniões devolve `closed`, `hasClosing` e `roundEnded` por reunião, e a interface está em `CardMeetings`. **Lacunas registradas (não resolvidas):** (1) reunião gravada durante o próprio fechamento; (2) relógio atrasado logo depois de reabrir; (3) Card legado em GANHO sem `CLOSED_WON` não tem saída de ocultação; (4) `CLOSED_WON` sem `REOPENED` em Etapa aberta é tratado como fechado, o que é mais restritivo que `hasCurrentClosing` do engine. **Menor alteração futura proposta (não aplicada):** coluna aditiva `CardMeeting.closingEventId String?`, sem migração agora.
- **D-72. `IA_SUGERIDO` só é gravado com a origem verificada (R8.13, R8.14, R8.17; tarefa 7.5).** O Servidor só grava `source = 'IA_SUGERIDO'` quando consegue VERIFICAR que a unidade veio de uma extração DO PRÓPRIO Card; o rótulo enviado pelo cliente não basta. Mecanismo, sem migração: a rota de extração grava um `CardActivity` (`COMMENT`, `metadata.action === 'PROPOSAL_EXTRACTION_REQUESTED'`, sem conteúdo do PDF) e, depois, grava nele a lista `planSuggestions` (`[{ unitCode, order }]`); a resposta devolve `suggestionRef` (id da atividade). O `PATCH .../project-plan` aceita `suggestionRef` e, para cada item `IA_SUGERIDO`, verifica na transação (`lib/commercial/plan-suggestion-proof.ts`) que a atividade existe, é do mesmo Card, é `COMMENT` de extração e lista aquele `unitCode` (a ordem NÃO é exigida). Um plano já gravado do mesmo Card como `IA_SUGERIDO` continua comprovado. Sem prova, o item é gravado como `MANUAL` (rebaixamento; a resposta inclui `downgraded`) e a gravação nunca falha por isso. Referência de outro Card nunca comprova, e itens manuais continuam `MANUAL`. Se a gravação da metadata falhar, `suggestionRef` é `null` (falha segura). **Lacuna aberta para revisão:** a prova significa "esta extração do Card sugeriu a unidade"; ela não amarra a pessoa, a versão do PDF nem a evidência, e nada no banco impede outro código de gravar um `COMMENT` com essa `action`. **Menor alteração aditiva proposta (não aplicada):** tabela `CardPlanSuggestion { id, cardId, userId, pdfVersion, unitCodes }` com chave estrangeira opcional em `CardProjectPlanUnit`, ou uma coluna tipada `kind` em `CardActivity`.

### Decisões do lote 3 da Etapa 10 (D-73 a D-76)

Aprovadas no lote 3 de 4 (2026-12-10). Já estão no código; onde houver diferença com texto anterior desta Spec, vale esta lista (ajustes em R4.3, R4.11, R5.1, R5.6, R6.5, R6.8, R7.3 e R11 indicados abaixo).

- **D-73. Documentos de diagnóstico depois de Reabrir: só na rodada atual (R6.5, R6.8, R4.11; tarefas 6.2 e 7.27).** Depois de REABRIR um Card, anexar, substituir ou remover Documento_do_Diagnostico é permitido APENAS para reuniões válidas da RODADA ATUAL, enquanto o Card estiver aberto, respeitando as permissões (`canEditUnit`, `canAttachCardDocument`) e as restrições existentes: só reunião RD não oculta; janela de Etapa (`REUNIAO_MARCADA` ou `RD`; `RP` só se `createdDirectlyInRp`); assinatura PDF/JPG/PNG/WebP; 10 MB. Os documentos de rodadas encerradas ficam PRESERVADOS: `POST` (substituir) e `DELETE` em reunião de rodada encerrada respondem 409 `MEETING_DOCUMENT_LOCKED` (a mensagem orienta ocultar a reunião com justificativa, D-58), sem alterar o documento e sem gravar `CardActivity`. Card fechado (ganho vigente, cancelado ou legado em GANHO) continua bloqueado. `GET` (download) segue por `canViewUnit`, inclusive de reunião de rodada encerrada. Implementação em `lib/commercial/meetings.ts` (`meetingDocumentCardLock`, `canChangeMeetingDocument`), reutilizando `meetingRound` e `isCardClosedForMeetings` (D-71); consumidores: a rota `meetings/[meetingId]/document` e `CardMeetings`. Cenários em que, na dúvida, bloqueia: relógio atrasado logo depois de reabrir ou reunião criada no mesmo instante da reabertura; reunião gravada durante o próprio fechamento; legado em GANHO sem `CLOSED_WON` (`DELETE` passa a 409; `POST` segue 422 pela janela de Etapa); data inválida nos eventos. `DELETE` em reunião oculta passa a 409 `MEETING_DOCUMENT_LOCKED` (preserva o documento). A janela de Etapa do documento continua validada só no Servidor (a Interface oferece enviar sempre que a reunião RD já foi realizada). **Ajuste de R6.5 e R6.8:** o 409 vale para Card fechado e para reunião de rodada encerrada, não mais "sempre que há Evento_Comercial de fechamento".
- **D-74. `PERDIDO` para `GANHO` direto é permitido quando o fechamento é válido (R11, R12.16, R3; tarefas 3.1 e 3.4).** Mover um Card de `PERDIDO` para uma Etapa `GANHO` classificada é PERMITIDO quando todas as validações de fechamento aplicáveis passam. Se alguma falhar, o Card FICA em `PERDIDO`, sem gravações parciais: a validação completa vem antes de qualquer escrita, e as escritas e a criação do Projeto ficam na mesma transação. Requisitos aplicados ao entrar em `GANHO` classificado vindo de `PERDIDO`: PDF da proposta atual (`hasProposalPdf`, só `CardDocumentAttachment`), Plano_Confirmado, Valor_Final_Negociado maior que zero, Valor_Original_da_Proposta (congelado ou informado no corpo; nesse caso é congelado e grava `RP_CONCLUDED`), justificativa quando os valores divergem (validada no engine, `JUSTIFICATION_REQUIRED`) e os campos obrigatórios da Etapa `GANHO`. NÃO reexige reunião realizada, diagnóstico nem o bloqueio de pular RD/RP (a origem é posterior). Eventos: só `CLOSED_WON` (o Primeiro_Fechamento é preservado; um novo `CLOSED_WON` só nasce se não há ganho vigente) e o Projeto, como num Fechamento; nunca `LOST` nem `REOPENED`. Origem `NAO_CLASSIFICADA`: legado inalterado. Consequência para a Property 6 do `design.md`: o valor original é congelado uma única vez, e `PERDIDO` para `GANHO` passa a ser um dos pontos de congelamento quando o valor ainda está vazio.
- **D-75. Funil comercial misto: origem legada avança sem pular RD/RP oficiais (R5.6, R7.3; D-63, D-66).** Em funil comercial misto, o Card pode avançar a partir de uma Etapa legada `NAO_CLASSIFICADA`, mas a origem legada NÃO permite pular uma RD ou RP OFICIAIS (`stageType` RD ou RP) quando exigidas: pendência `skipped-RD` ou `skipped-RP`, com a mensagem "O Card precisa passar pela etapa RD/RP", tanto no `dryRun` quanto no 422. `createdDirectlyInRp` continua isentando só a RD. Funis operacionais (unidade que não é a de vendas) seguem as regras normais. Destinos `NAO_CLASSIFICADA` (`UNCLASSIFIED_TARGET_STAGE`) e funil 100% legado ficam inalterados (Property 1). `computeTransition` recebe `unitCode` opcional (sem ele vale a estrutura do funil); `repository.ts` e a rota `move` o passam. **Decisão do dono CONFIRMADA:** a origem `NAO_CLASSIFICADA` pode sair, mas ir direto a `GANHO` classificado é BLOQUEADO quando isso pula uma RD ou RP oficiais (422 `PHASE_GATE_VALIDATION_FAILED` com `skipped-RD`/`skipped-RP`, também no `dryRun`, sem nenhuma gravação). Só quando nada oficial é pulado (por exemplo, origem legada posterior à RP) a entrada em `GANHO` é um Fechamento completo, via `moveCommercialCard`. `PERDIDO` para `GANHO` direto segue permitido por D-74, com as validações de Fechamento. O PDF da proposta, quando exigido, só é satisfeito por uma versão atual em `CardDocumentAttachment` (`purpose = 'PROPOSTA'`); anexos legados de `CardAttachment` nunca satisfazem o gate (D-59). **Evidência:** `tests/commercial/closing-writes.test.ts` (bloco "D-75 confirmada") e `tests/commercial/gate-mixed-funnel.test.ts`.
- **D-76. Reunião realizada em rodada anterior pode cumprir o requisito da Etapa (R4.3, R4.2, R5.1; relação com D-71 e D-73).** Depois da Reabertura, uma Reuniao_Registrada REALIZADA em rodada anterior PODE cumprir o requisito da Etapa se ainda atender aos critérios aplicáveis (não oculta, tipo e `heldAt` corretos); os demais requisitos continuam valendo (PDF, plano, valor, diagnóstico). Aproveitar uma reunião anterior como EVIDÊNCIA não permite ALTERAR os anexos dela (D-73). O gate não filtra por rodada: `lib/commercial/meetings.ts` (`hasHeldMeeting`: visível, tipo, `heldAt`), `repository.ts` (`moveCommercialCard`, `!hiddenAt`) e `move/route.ts` (`hiddenAt: null`). Quem quiser descartar uma reunião antiga a oculta com justificativa (D-58). Prova: `tests/commercial/meeting-previous-round-evidence.test.ts`.

**Contrato HTTP de `LEGACY_WON_CARD` (R12.16, D-45, D-68; sem decisão nova).** Mover, reabrir e cancelar um Card_Legado_em_Ganho respondem 409 `LEGACY_WON_CARD`; ajustar o valor de um Card legado responde 422 `LEGACY_WON_CARD`, com ou sem outro Evento_Comercial. O legado é, por definição, `GANHO` sem `CLOSED_WON`; um texto anterior do `design.md` dizia 409 `CARD_NOT_WON` "quando não há nenhum" evento, o que contradiz R12.16 e foi corrigido.

---

## (C) Histórico das perguntas originais, já respondidas

**As perguntas Q-1 a Q-14 foram respondidas e não são pendências.** Este quadro registra apenas a resposta; as decisões vigentes estão em (B).

| Pergunta | Resposta registrada |
|---|---|
| Q-1 Quem fecha, reabre, cancela e altera valor | Manter `canEditUnit` (D-20). |
| Q-2 "Diretoria de Projetos" como unidade | Não criar unidade; evoluída em D-28 para papel configurável por dados. |
| Q-3 Data_de_Fechamento | Instante em que o Card entra em GANHO, registrado pelo Servidor. |
| Q-4 Reaberto e fechado de novo | O primeiro fechamento permanece como o ganho do Card (D-9, D-32). |
| Q-5 Cancelar reduz a contagem atual | Sim: sai de Ganho_Vigente; reversões em indicador separado (D-32, D-35). |
| Q-6 Reabrir Card perdido | Sem ação especial nesta Spec; movimento para trás como hoje (D-33). |
| Q-7 Reunião registrada como requisito | Sim: data e horário (D-21). |
| Q-8 Formato legado dos valores | Substituída por D-50: os valores textuais atuais não são convertidos; os campos numéricos novos começam nulos (R10.4). |
| Q-9 Registro escrito mínimo do diagnóstico | Campo dedicado, sem mínimo de caracteres, ou documento (D-22). |
| Q-10 Documento do diagnóstico | PDF ou imagem comum; vários anexos por finalidade (D-23). Formatos exatos em D-42. |
| Q-11 Fonte do valor da proposta | Prevalece o valor confirmado por uma pessoa, com aviso de divergência (D-24). |
| Q-12 Exclusão de Card | Bloquear exclusão física de Card com fechamento (D-25). |
| Q-13 Faturamento | Fora desta Spec; valor de projeto concluído está na Spec de execução. |
| Q-14 Cards existentes em Etapas finais | Ignorar: são dados de teste (D-26). |

---

## (D) Dúvidas de produto

### Resolvidas (não reabrir)

As dúvidas da Spec de execução que afetavam esta Spec foram respondidas:

| Dúvida | Resposta registrada |
|---|---|
| C-1 Gatilho de `EM_ANDAMENTO` | O gerente da primeira unidade confirma a equipe e inicia a etapa (R12.3). |
| C-3 Prazos antes do Fechamento | O Fechamento exige prazo geral e prazo de cada unidade participante (R9.3). |
| C-7 Valor previsto | O valor final negociado atualmente confirmado no Card; o original permanece separado (R10.12). |
| C-8 Unidade de origem e detalhe | Vê o Card e o resumo; o detalhe só se também participar do Projeto (R13.7). |
| Pular a RD | Não permitido (R5.6). |
| CF-1 Precificação direto na RP e a RD | A criação direta na RP continua permitida, e o Card só conclui a RP com o diagnóstico exigido (R5.10, R5.11). |
| Alterar plano confirmado | Exige nova confirmação (R9.8). |
| Excluir o PDF da proposta | Bloqueado com ganho vigente; correção entra como nova versão (R6.7, R6.9). |
| Valor da primeira proposta | Congelado na primeira conclusão da RP, informado e confirmado por uma pessoa com base no PDF (R10.1, D-49). |
| Valor por versão do PDF | Não existe: versões ficam no histórico, sem valor financeiro próprio (R6.7, R10.15). |

### Abertas (dependem do usuário)

Nenhuma dúvida de produto bloqueia os requisitos. As dúvidas C-9 e C-10 da Spec de execução também foram respondidas. A compatibilidade técnica dos campos legados `meeting_date`/`meeting_time` está registrada nas Notes de `tasks.md`; eles não substituem nem alteram o registro da reunião RD definido em D-55.

## (E) Premissas de redação e pendências técnicas

### Premissas de redação a revisar

- **PR-F1.** Versões anteriores do PDF_da_Proposta ficam somente para leitura no histórico do Card, visíveis a quem tem `canViewUnit` (R6.7, R6.11), e novas versões também são aceitas com o Card em Ganho_Vigente (R6.4), por ser a forma de correção que você definiu após o fechamento.
- **PR-F2.** (Resolvida: a IA extrai dados somente quando o PDF da proposta é anexado na RP, R8.2 e R8.15; uma nova versão anexada em Ganho_Vigente não passa pela extração e não tem valor financeiro, R10.15.)

### Pendências técnicas para o desenho (não são decisões de produto)

- **PT-1. (Resolvida pela D-41.)** As reuniões RD e RP são registros individuais (Reuniao_Registrada), sem campos repetidos. Os campos de reunião deixam de ser usados para RD e RP; o funil existente não precisa ser completado com campos novos de reunião, e o campo "Conclusão do diagnóstico" continua sendo completado sem duplicar (`missingTemplateFields`, F-22).
- **PT-2.** O funil atual cria o Card pela conversão de lead na primeira etapa (F-18): verificar se já fornece data e horário agendados; a regra de saída (R4.1) vale mesmo assim.
- **PT-3.** `CardAttachment` tem `cardId @unique` (F-12): permitir um anexo por finalidade e várias versões do PDF_da_Proposta exige alterar a unicidade por migração aditiva.
- **PT-4. (Resolvida pela D-42.)** PDF, JPG/JPEG, PNG e WebP, validados pela assinatura do conteúdo.
- **PT-5. (Resolvida pela D-43.)** A sugestão da IA é devolvida pela rota de extração e não é gravada; só vira dado do Card quando uma pessoa a aplica ao Plano_Rascunho. O Plano_do_Projeto é guardado no Card (`CardProjectPlan`, `CardProjectPlanUnit`), conforme o `design.md`.
- **PT-6. (Resolvida pela D-44.)** O plano permanece no Card como Plano_Rascunho e exige nova confirmação (R9.6, R9.12).
- **PT-7.** Código de resposta para conflito de movimentações simultâneas (hoje não existe) e para as novas recusas, mantendo 422 `PHASE_GATE_VALIDATION_FAILED` para requisitos não atendidos (F-9).
- **PT-8. (Resolvida pela D-45.)** Card_Legado_em_Ganho não pode ser reaberto nem cancelado pelo novo fluxo; não há Reabertura sem referência a fechamento (R12.16).
- **PT-9.** Agregações dos painéis no banco, índices e desempenho (resposta de `dryRun`, sem ler conteúdo binário dos anexos).
- **PT-10. (Resolvida pela D-51.)** Implantação em uma etapa: a migração aditiva é aplicada antes do novo código; o código anterior continua funcionando sobre o banco migrado (R16.12, R16.13). Os testes de migração aditiva ficam na tarefa 4.4.
- **PT-11.** Marcação de "cancelado" no Card (coluna, estado ou derivação a partir de Eventos_Comerciais).
- **PT-13. (Resolvida pela D-41.)** O Card criado direto na RP registra a Reuniao_Registrada de tipo RD e o diagnóstico na tela da RP; o Servidor lê esses registros como fatos do Card, sem alterar o cálculo dos campos das Etapas puladas (`computeTransition`, F-9).
- **PT-12. (Resolvida pela D-47 e D-59.)** Todas as versões novas ficam preservadas, até 20 por Card (no máximo 20 x 10 MB de conteúdo por Card), sem contar o Anexo_Legado_de_Teste.
- **PT-14. (Resolvida pela D-61, bloqueada na execução.)** O valor de `capacity` do `EngineActor` passado a `createProjectFromCardPlan` e a `cancelProjectByCommercialReversal` é `COMMERCIAL_EDITOR`; o tipo `EngineCapacity` só admite esse valor depois da tarefa 12.1 da Spec de execução.

---

## Requirements

### Requirement 1: Tipo explícito de Etapa

**User Story:** Como administrador de uma EJ, quero que cada Etapa do funil tenha um tipo configurado, para que a lógica de passagem funcione com nomes de Etapa diferentes dos da SciTec jr.

#### Acceptance Criteria

1. THE Sistema SHALL armazenar o Tipo_de_Etapa de cada Etapa do Funil_de_Vendas como atributo persistido, independente do nome da Etapa.
2. THE Sistema SHALL aceitar, no mínimo, os Tipos_de_Etapa REUNIAO_MARCADA, RD, RP, GANHO, PERDIDO, OUTRA e NAO_CLASSIFICADA.
3. WHILE uma Etapa tiver o Tipo_de_Etapa NAO_CLASSIFICADA, THE Sistema SHALL aplicar a essa Etapa o comportamento atual de `phaseKind` (F-1), de modo que nenhuma regra existente mude para funis ainda não classificados, com a única exceção da Extracao_por_IA, que exige Etapa classificada como RP (R8.2, D-70).
4. WHILE uma Etapa tiver um Tipo_de_Etapa diferente de NAO_CLASSIFICADA, THE Servidor SHALL decidir regras de passagem, anexo, extração por IA, fechamento e painel usando apenas o Tipo_de_Etapa, sem comparar o nome da Etapa.
5. WHEN uma Etapa for renomeada, THE Sistema SHALL manter o Tipo_de_Etapa inalterado.
6. THE Sistema SHALL permitir no máximo uma Etapa de cada um dos tipos REUNIAO_MARCADA, RD, RP, GANHO e PERDIDO por Funil_de_Vendas e SHALL recusar com mensagem em português uma configuração que repita um desses tipos.
7. IF uma Etapa do tipo GANHO ou PERDIDO não estiver marcada como final, THEN THE Sistema SHALL recusar a configuração com mensagem em português.
8. THE Sistema SHALL substituir as consultas por nome em `isProposalPhaseName`, `evaluateDiagnosticGate`, na rota de extração, na precificação e nos modais pelo Tipo_de_Etapa nas Etapas classificadas (F-2), e SHALL manter a escolha atual de Etapa na precificação e em `POST /api/cards` para Etapas NAO_CLASSIFICADA, sem heurística nova de nome (D-63).
9. WHERE a EJ usar nomes de Etapa diferentes, THE Sistema SHALL funcionar apenas com a configuração do Tipo_de_Etapa, sem alteração de código.
10. THE Sistema SHALL manter os valores padrão de nome, ícone e tipo do funil inicial da SciTec em arquivo de configuração por dados, separado dos componentes (padrão de `lib/navigation/config.ts`, F-22).

### Requirement 2: Interface de passagem entre Etapas

**User Story:** Como membro da equipe comercial, quero ver o que falta ao mover um card, para completar os requisitos da Etapa de destino sem tentativa e erro.

#### Acceptance Criteria

1. WHEN uma pessoa iniciar a Movimentacao de um Card para frente por arrastar e soltar, seletor ou janela do card, THE Interface SHALL consultar os requisitos com `dryRun` e abrir a janela de transição.
2. THE Interface SHALL listar na janela de transição os campos obrigatórios e opcionais pendentes, o anexo exigido, o registro do diagnóstico exigido, a data e o horário de reunião exigidos, o Plano_do_Projeto pendente e, em Fechamento, os valores a registrar.
3. WHILE houver Requisito_de_Etapa não atendido, THE Interface SHALL manter o botão de confirmação desabilitado ou bloquear o envio, e SHALL indicar em texto cada pendência.
4. WHEN a pessoa cancelar a janela de transição, THE Interface SHALL manter o Card na Etapa de origem e SHALL descartar os valores digitados que não foram salvos.
5. IF a gravação da Movimentacao falhar, THEN THE Interface SHALL manter a janela aberta, exibir a mensagem em português devolvida pelo Servidor e manter o Card na Etapa de origem.
6. WHEN a Movimentacao for para trás ou for reordenação na mesma Etapa de um Card que não esteja em GANHO, THE Interface SHALL mover o Card sem exigir campos novos, preservando o comportamento atual (F-9).
7. THE Interface SHALL ser operável por teclado, com foco preso e retorno de foco ao fechar, rótulos ligados por `htmlFor` e mensagens de erro com `role="alert"`, usando `components/ui` e os tokens de `docs/DESIGN.md`.
8. THE Interface SHALL usar ícones `lucide-react` e SHALL funcionar nos temas claro e escuro, sem emoji como ícone nem cores fixas fora dos tokens.
9. THE Interface SHALL manter o layout em seções empilhadas, a rolagem por Etapa, a edição de campos de Etapa e o link "Abrir no Funil" já existentes em `.kiro/specs/funil-negocios/`.
10. WHEN a pessoa tentar mover um Card para GANHO sem Plano_Confirmado, THE Interface SHALL indicar em texto que o plano do projeto precisa ser confirmado pelo Papel_Diretoria_de_Projetos e SHALL manter a confirmação desabilitada.

### Requirement 3: Validação, atomicidade e idempotência no Servidor

**User Story:** Como responsável pelo funil, quero que as regras valham mesmo em chamadas diretas à API, para que ninguém avance um card sem cumprir os requisitos.

#### Acceptance Criteria

1. WHEN o Servidor receber uma Movimentacao, THE Servidor SHALL verificar a sessão e a permissão em `lib/permissions.ts` e SHALL calcular os Requisitos_de_Etapa a partir do estado gravado no banco, ignorando indicações de pronto vindas do cliente.
2. IF algum Requisito_de_Etapa não estiver atendido, THEN THE Servidor SHALL responder 422 com o código `PHASE_GATE_VALIDATION_FAILED`, a lista de pendências e uma mensagem em português, sem alterar o Card.
3. THE Servidor SHALL gravar, na mesma transação do banco, os valores de campos enviados, a nova Etapa, o `CardActivity` de `PHASE_CHANGE`, os Eventos_Comerciais decorrentes da Movimentacao e, no Fechamento, o Projeto.
4. IF qualquer parte da transação da Movimentacao falhar, THEN THE Servidor SHALL desfazer todas as alterações da transação e responder com erro em português.
5. WHEN duas Movimentacoes do mesmo Card forem enviadas ao mesmo tempo, THE Servidor SHALL aceitar uma e recusar a outra com mensagem de conflito em português quando a Etapa do Card tiver mudado desde a leitura inicial.
6. WHEN o Servidor receber uma Movimentacao cuja Etapa de destino seja igual à Etapa atual e que repita um envio já aplicado, THE Servidor SHALL responder sucesso sem criar novo `PHASE_CHANGE` e sem criar novo Evento_Comercial.
7. THE Servidor SHALL tratar a Etapa de destino pelo Tipo_de_Etapa, validando que ela pertence ao mesmo funil do Card; na criação direta de Card, o Tipo_de_Etapa decide só quando a Etapa está classificada (critério 11).
8. WHEN `PATCH /api/cards/[id]` receber `fieldValues` que alterem o campo do Valor_Final_Negociado ou a data de fechamento de um Card que tenha Evento_Comercial de fechamento, THE Servidor SHALL recusar a alteração por essa rota e SHALL indicar a rota de Ajuste_de_Valor (F-8).
9. WHEN o Servidor receber o valor de um campo do tipo CURRENCY ou DATE, THE Servidor SHALL validar o formato (número com ponto decimal; data AAAA-MM-DD existente no calendário) antes de gravar.
10. IF o valor de um campo CURRENCY ou DATE for inválido, THEN THE Servidor SHALL responder 400 com mensagem em português, sem gravar nada.
11. THE Servidor SHALL aplicar as regras deste requisito também às criações de Card que escolham diretamente uma Etapa posterior (`POST /api/cards` e precificação, F-17), nos termos de D-62 e D-63:
    - recusar a criação direta somente em Etapa com `stageType === 'GANHO'`; Etapa NAO_CLASSIFICADA (inclusive de nome "Ganho" ou marcada como final) e Etapa PERDIDO não são bloqueadas;
    - na precificação, em funil classificado com Etapa RP, criar o Card na RP com `createdDirectlyInRp = true`;
    - na precificação, em funil classificado sem Etapa RP, responder 422 antes de qualquer gravação, com mensagem em português que orienta configurar a RP, SHALL NOT usar a primeira Etapa como alternativa, e a Interface SHALL mostrar a orientação, preservar a opção de salvar só a precificação e levar quem tem permissão à configuração do funil para tentar de novo;
    - na precificação, em funil legado, manter o comportamento atual.
12. IF, no fluxo comercial (D-66), a Etapa de origem do Card for classificada (inclusive OUTRA) e a Etapa de destino da Movimentacao for NAO_CLASSIFICADA, THEN THE Servidor SHALL responder 422 `UNCLASSIFIED_TARGET_STAGE` com mensagem em português e `canClassify`, tanto na simulação quanto na movimentação real, sem gravar nada; em funil operacional, THE Servidor SHALL aplicar apenas as regras normais, inclusive para OUTRA para NAO_CLASSIFICADA (D-66).

### Requirement 4: Data e horário das reuniões

**User Story:** Como Papel_Diretoria_de_Projetos, quero que cada reunião tenha data e horário registrados, para saber quando o diagnóstico e a proposta aconteceram.

#### Acceptance Criteria

1. WHEN uma Movimentacao partir de uma Etapa REUNIAO_MARCADA para uma Etapa posterior diferente de PERDIDO, THE Servidor SHALL exigir ao menos uma Reuniao_Registrada de tipo RD, não oculta, com data e hora marcadas (D-55). Os campos `meeting_date` e `meeting_time` (F-4) continuam no funil padrão, e a regra atual de campos obrigatórios configurados na Etapa continua valendo sem alteração (D-8; ver lacuna L-6).
2. WHEN uma Movimentacao partir de uma Etapa RP para uma Etapa posterior diferente de PERDIDO, THE Servidor SHALL exigir ao menos uma Reuniao_Registrada de tipo RP com data e hora realizadas.
3. WHEN uma Movimentacao partir de uma Etapa RD para uma Etapa posterior diferente de PERDIDO, THE Servidor SHALL exigir ao menos uma Reuniao_Registrada de tipo RD com data e hora realizadas. Uma reunião realizada em rodada anterior, depois de uma Reabertura, continua válida se não estiver oculta e tiver tipo e data realizada corretos; o gate não filtra por rodada (D-76).
4. THE Sistema SHALL permitir mais de uma Reuniao_Registrada de cada tipo por Card, e SHALL aceitar a data e hora realizadas de uma reunião de tipo RD somente com o Card na RD (ou na RP, quando criado diretamente nela), e de tipo RP somente com o Card na RP (D-56).
5. IF a data de uma reunião não existir no calendário ou o horário não estiver no formato HH:MM, THEN THE Servidor SHALL recusar o registro e a Movimentacao com mensagem em português.
6. WHEN a Movimentacao for para PERDIDO ou para trás, THE Servidor SHALL dispensar os requisitos de data e horário.
7. WHILE uma Etapa tiver o Tipo_de_Etapa NAO_CLASSIFICADA, THE Servidor SHALL manter para essa Etapa os requisitos atuais de campos, sem exigir a Reuniao_Registrada desta Spec, e SHALL continuar aceitando a criação direta de Card nela (D-63).
8. THE Interface SHALL pedir a Reuniao_Registrada faltante na janela de transição, com dica de formato de data e horário.
9. THE Sistema SHALL guardar cada Reuniao_Registrada com tipo (RD ou RP), data e hora marcadas, data e hora realizadas e anotações, e SHALL permitir que a data e hora realizadas fiquem vazias enquanto a reunião estiver só marcada (D-41).
10. WHERE um Card tiver sido criado diretamente na Etapa RP (precificação, requisito 3.11), THE Sistema SHALL aceitar o registro de Reuniao_Registrada de tipo RD com o Card na RP, sem mudar a Etapa do Card.
11. WHEN uma pessoa alterar ou excluir uma Reuniao_Registrada, THE Servidor SHALL registrar `CardActivity` com autor e data, e SHALL recusar a exclusão física enquanto o Card tiver Evento_Comercial de fechamento, orientando a ocultação com justificativa (D-58). Depois da Reabertura, o Servidor SHALL permitir criar e editar reuniões da nova negociação e SHALL preservar as reuniões de um fechamento anterior (409 `MEETING_CLOSED_ROUND` na edição, 409 `MEETING_USE_HIDE` na exclusão, apenas ocultação com justificativa); Card fechado segue bloqueado (D-71). O anexo de documento segue regra própria por rodada (R6.8, D-73).
12. WHEN uma pessoa agendar uma Reuniao_Registrada (data e hora marcadas, sem realizadas) com o Card em Etapa aberta anterior ou igual à Etapa do tipo da reunião, THE Servidor SHALL aceitar o registro e SHALL manter inalterada a Etapa do Card (D-56).
13. IF uma Reuniao_Registrada for agendada ou realizada com o Card em Etapa posterior à do tipo da reunião, em Etapa final ou em Etapa de tipo OUTRA ou NAO_CLASSIFICADA, THEN THE Servidor SHALL recusar o registro com mensagem em português que informa a Etapa aceita (D-56).
14. WHEN a primeira Reuniao_Registrada de tipo RD for agendada ou realizada, THE Sistema SHALL gravá-la no mesmo Card e SHALL NOT criar outro Card (D-55).
15. WHEN uma pessoa ocultar uma Reuniao_Registrada de um Card que tenha Evento_Comercial de fechamento, informando justificativa, THE Servidor SHALL marcá-la como Reuniao_Oculta, SHALL retirá-la da visualização e das exigências de Etapa, SHALL criar um Evento_Comercial de ocultação com autor, data, justificativa e o tipo, a data marcada e a data realizada da reunião, e SHALL manter o registro original e o documento sem alteração (D-58).
16. IF a justificativa da ocultação for vazia, só de espaços ou maior que 1.000 caracteres, ou o Card não tiver Evento_Comercial de fechamento, THEN THE Servidor SHALL recusar a ocultação com mensagem em português, sem gravar nada.
17. WHEN a ocultação de uma Reuniao_Oculta for repetida, THE Servidor SHALL responder sucesso sem criar novo Evento_Comercial.

### Requirement 5: Saída de RD

**User Story:** Como Papel_Diretoria_de_Projetos, quero que um card só saia da RD com o diagnóstico registrado, para que a proposta parta de um diagnóstico documentado.

#### Acceptance Criteria

1. WHEN uma Movimentacao partir de uma Etapa RD para uma Etapa posterior diferente de PERDIDO, THE Servidor SHALL exigir um Registro_do_Diagnostico ou um Documento_do_Diagnostico anexado a alguma Reuniao_Registrada de tipo RD do Card que não esteja oculta (D-57); o documento de uma reunião de rodada anterior continua valendo como evidência, mas não pode ser alterado (D-76, D-73).
2. WHEN o Card tiver um Registro_do_Diagnostico não vazio, THE Servidor SHALL considerar atendido o requisito de saída de RD, sem exigir tamanho mínimo.
3. WHEN uma Reuniao_Registrada de tipo RD não oculta do Card tiver um Documento_do_Diagnostico anexado, THE Servidor SHALL considerar atendido o requisito de saída de RD.
4. IF nenhum Registro_do_Diagnostico válido e nenhum Documento_do_Diagnostico existir, THEN THE Servidor SHALL recusar a Movimentacao com 422 e SHALL informar que é preciso escrever o diagnóstico ou anexar o documento.
5. THE Servidor SHALL desconsiderar texto composto só por espaços como Registro_do_Diagnostico.
6. WHERE o Funil_de_Vendas tiver uma Etapa RD, THE Servidor SHALL recusar com mensagem em português a Movimentacao que leve um Card de uma Etapa anterior à RD para uma Etapa posterior à RD sem passar por ela (por exemplo, de REUNIAO_MARCADA para RP), orientando que o Card passe por uma ou mais reuniões de diagnóstico; em funil comercial misto, a origem NAO_CLASSIFICADA não permite pular uma RD oficial, e `createdDirectlyInRp` isenta somente a RD (D-75).
7. WHEN a Movimentacao for para PERDIDO ou para trás, THE Servidor SHALL dispensar o requisito de saída de RD.
8. WHILE a RD não tiver campo para o Registro_do_Diagnostico configurado ("Conclusão do diagnóstico", `diagnostic_conclusions`, F-4), THE Interface SHALL orientar anexar o Documento_do_Diagnostico a uma Reuniao_Registrada de tipo RD, sem criar o campo e sem guardar o texto fora de `CardFieldValue`, e THE Servidor SHALL indicar por que a Movimentacao está bloqueada em vez de aceitá-la; WHILE o campo existir, THE Interface SHALL preservar a opção de escrever o texto e continuar aceitando também o documento, e o campo configurado do diagnóstico SHALL NOT contar como obrigatório pendente quando já houver Documento_do_Diagnostico de reunião RD não oculta, em Etapa classificada (D-69; o campo padrão continua no funil criado por "Criar funil de vendas" e pelo modelo).
9. WHILE uma Etapa tiver o Tipo_de_Etapa NAO_CLASSIFICADA, THE Servidor SHALL manter o comportamento atual de "ao menos um campo do Diagnóstico preenchido" (F-10), sem alterá-lo até que a Etapa seja classificada como RD.
10. WHERE um Card tiver sido criado diretamente na Etapa RP (precificação, requisito 3.11), THE Servidor SHALL exigir, para a Conclusao_da_RP, o requisito de saída de RD do critério 1 e ao menos uma Reuniao_Registrada de tipo RD com data e hora realizadas (requisito 4.3).
11. WHEN a Conclusao_da_RP exigir o diagnóstico de um Card criado diretamente na RP, THE Interface SHALL pedir o Registro_do_Diagnostico e a Reuniao_Registrada de tipo RD na tela da RP, SHALL permitir anexar o Documento_do_Diagnostico à reunião RD registrada e SHALL NOT mudar a Etapa do Card ao registrá-los (D-41, D-57).

### Requirement 6: Anexos do diagnóstico e da proposta

**User Story:** Como membro da equipe, quero anexar o documento do diagnóstico e o PDF da proposta no momento certo, mantendo as correções da proposta como versões, para que cada exigência tenha o arquivo correspondente e nada se perca.

#### Acceptance Criteria

1. THE Sistema SHALL permitir que um Card tenha, ao mesmo tempo, um Documento_do_Diagnostico em cada Reuniao_Registrada de tipo RD e versões do PDF_da_Proposta, distinguidos por finalidade, sem que um substitua o outro (F-12, D-57).
2. THE Servidor SHALL aceitar como PDF_da_Proposta somente arquivo PDF e SHALL aceitar como Documento_do_Diagnostico arquivo PDF, JPG/JPEG, PNG ou WebP, validando a assinatura do conteúdo real do arquivo (e não a extensão nem o tipo informado pelo cliente) e o limite de 10 MB (D-42).
3. WHEN uma pessoa anexar um arquivo, THE Servidor SHALL verificar `canEditUnit` da unidade do Card e SHALL tomar o vínculo do Card apenas do identificador da URL.
4. WHILE o Card estiver em uma Etapa RP ou em Ganho_Vigente, THE Servidor SHALL aceitar o anexo do PDF_da_Proposta como Versao_da_Proposta, determinando a Etapa pelo Tipo_de_Etapa.
5. WHILE o Card estiver em uma Etapa REUNIAO_MARCADA ou RD, ou em uma Etapa RP quando tiver sido criado diretamente nela, THE Servidor SHALL aceitar o anexo do Documento_do_Diagnostico a uma Reuniao_Registrada de tipo RD não oculta, no máximo um por reunião; um novo anexo à mesma reunião substitui o anterior, enquanto o Card estiver aberto e a reunião for da rodada atual (D-57, D-73). Depois de uma Reabertura, o anexo só é permitido a reuniões válidas da rodada atual.
6. IF uma pessoa tentar anexar um arquivo em uma Etapa que não aceita aquela finalidade, a uma reunião de tipo RP, a uma Reuniao_Oculta, a um Card fechado (ganho vigente, cancelado ou legado em GANHO) ou a uma reunião de rodada encerrada (D-73), THEN THE Servidor SHALL recusar com mensagem em português que informa em qual Etapa ou condição o anexo é aceito.
7. WHEN uma nova Versao_da_Proposta for anexada, THE Servidor SHALL torná-la o PDF_da_Proposta atual, SHALL preservar a versão anterior no histórico do Card, somente para leitura, SHALL registrar `CardActivity` com autor, data, nome do arquivo e finalidade e SHALL NOT criar nem alterar nenhum valor financeiro do Card.
8. WHEN um anexo do diagnóstico for incluído, substituído ou removido de uma Reuniao_Registrada, THE Servidor SHALL registrar `CardActivity` com autor, data, nome do arquivo, finalidade e a reunião; WHILE o Card estiver fechado (ganho vigente, cancelado ou legado em GANHO) ou a reunião for de rodada encerrada, THE Servidor SHALL recusar a substituição e a remoção do documento de uma reunião com 409 `MEETING_DOCUMENT_LOCKED`, sem alterar o documento e sem gravar `CardActivity`, com mensagem em português que orienta a ocultar a reunião com justificativa; o download (`GET`) segue por `canViewUnit`, inclusive de rodada encerrada (premissa de L-4, D-73).
9. IF o Card tiver Ganho_Vigente, THEN THE Servidor SHALL recusar a exclusão do PDF_da_Proposta, de qualquer Versao_da_Proposta, com mensagem em português que orienta anexar a correção como nova versão.
10. THE Sistema SHALL manter sem alteração o Anexo_Legado_de_Teste já gravado em `CardAttachment`, SHALL NOT migrá-lo, exibi-lo no novo fluxo comercial, usá-lo para satisfazer a exigência do PDF_da_Proposta, numerá-lo ou contá-lo no limite de 20 versões (D-59). A limpeza desses dados de teste fica fora desta Spec.
11. IF uma pessoa sem `canViewUnit` da unidade do Card pedir um anexo ou uma versão anterior do Card, THEN THE Servidor SHALL negar o acesso; o acesso de todo membro ativo ao PDF_da_Proposta atual ocorre somente pelo resumo do Projeto, definido na Spec de execução.
12. IF o Card já tiver 20 Versoes_da_Proposta novas e uma pessoa tentar anexar a 21ª, THEN THE Servidor SHALL recusar o anexo com mensagem em português que informa o limite de 20 versões e SHALL preservar as versões existentes; o Anexo_Legado_de_Teste não entra nessa contagem (D-47, D-59).

### Requirement 7: Conclusão da RP e PDF da proposta

**User Story:** Como Papel_Diretoria_de_Projetos, quero que a RP só seja concluída com o PDF da proposta anexado, para que nenhuma oportunidade avance sem proposta formal.

#### Acceptance Criteria

1. WHEN uma Movimentacao partir de uma Etapa RP para uma Etapa posterior diferente de PERDIDO, THE Servidor SHALL exigir o PDF_da_Proposta anexado ao Card.
2. IF o PDF_da_Proposta não estiver anexado, THEN THE Servidor SHALL recusar a Movimentacao com 422 e SHALL informar que o PDF da proposta é obrigatório.
3. WHERE o Funil_de_Vendas tiver uma Etapa RP, THE Servidor SHALL recusar com mensagem em português a Movimentacao que leve um Card de uma Etapa anterior à RP para GANHO ou para uma Etapa posterior à RP sem passar por ela, sem prejuízo da criação direta na RP pela precificação (requisito 3.11); em funil comercial misto, a origem NAO_CLASSIFICADA não permite pular uma RP oficial (D-75).
4. WHEN a Movimentacao for para PERDIDO ou para trás, THE Servidor SHALL dispensar o PDF_da_Proposta.
5. WHEN uma Movimentacao partir de uma Etapa RP para uma Etapa posterior diferente de PERDIDO, THE Servidor SHALL exigir os campos obrigatórios da RP configurados na Etapa (valor proposto, escopo, validade e data de envio no funil padrão, F-4).
6. WHEN o PDF_da_Proposta for obrigatório, THE Interface SHALL mostrar o componente de anexo na própria janela de transição, com texto informando que a proposta é finalizada pela Diretoria de Projetos.
7. THE Servidor SHALL manter a exigência de PDF para entrar em GANHO, coberta pelos requisitos 1 e 3 por Tipo_de_Etapa (F-11).
8. WHILE uma Etapa tiver o Tipo_de_Etapa NAO_CLASSIFICADA, THE Servidor SHALL manter a regra atual do PDF (exigido apenas para entrar em ganho, F-11).
9. WHEN uma Movimentacao partir de uma Etapa RP para uma Etapa posterior diferente de PERDIDO e o Card ainda não tiver Valor_Original_da_Proposta, THE Servidor SHALL exigir o valor informado e confirmado por uma pessoa com base no PDF_da_Proposta, número maior que zero com duas casas (D-49).

### Requirement 8: Extração por IA com conferência humana

**User Story:** Como membro da equipe, quero que a IA sugira os dados do PDF da proposta, para economizar digitação sem aceitar dados inventados.

#### Acceptance Criteria

1. THE Sistema SHALL reaproveitar `extractProposalFromPdf` e a rota `POST /api/cards/[id]/attachment/extract` para sugerir valor, escopo, validade, data de envio e observações do PDF_da_Proposta (F-13).
2. WHEN a rota de extração for chamada, THE Servidor SHALL verificar `canEditUnit`, SHALL exigir que o Card esteja em Etapa classificada oficialmente como RP (`stageType === 'RP'`; uma Etapa NAO_CLASSIFICADA, ainda que chamada "Proposta", não é elegível e recebe 422 `STAGE_NOT_CLASSIFIED_RP` com `canClassify`, antes de reservar cota e de gravar `CardActivity`, D-70, exceção a R1.3 e R7.8) e SHALL devolver apenas Sugestoes, sem gravar valores de campos.
3. WHEN a Interface receber Sugestoes, THE Interface SHALL preencher o formulário com os valores encontrados, SHALL sinalizar cada campo como "a conferir" e SHALL manter em branco os campos não encontrados com aviso.
4. THE Interface SHALL gravar um valor sugerido somente depois que a pessoa confirmar o formulário.
5. IF a IA não encontrar uma informação, THEN THE Sistema SHALL manter o campo em branco, sem calcular, deduzir ou preencher valor padrão.
6. WHEN a validade estiver escrita como prazo (por exemplo, "30 dias"), THE Sistema SHALL exibir o prazo apenas como orientação e SHALL manter em branco o campo de data.
7. IF a IA estiver sem chave, sem cota, indisponível ou exceder o tempo, THEN THE Sistema SHALL manter o PDF anexado, SHALL exibir mensagem em português sem detalhes técnicos e SHALL manter o preenchimento manual disponível.
8. THE Servidor SHALL enviar à IA apenas o PDF e o prompt fixo, sem dados do Card, do cliente ou do usuário, e SHALL manter a chave de API fora do navegador.
9. THE Servidor SHALL tratar o conteúdo do PDF como dado e SHALL validar a resposta da IA por schema antes de devolvê-la.
10. WHEN o valor da proposta confirmado pela pessoa divergir do valor extraído do PDF ou do `finalPrice` de um `PricingProposal` vinculado ao Card, THE Interface SHALL exibir um aviso de divergência e SHALL manter o valor que a pessoa confirmar (D-24).
11. THE Servidor SHALL registrar em `CardActivity` que uma extração foi solicitada, com autor e data, sem registrar o conteúdo do PDF.
12. THE Sistema SHALL contar cada chamada da extração na cota mensal da IA já existente.
13. WHEN a IA analisar o PDF da proposta, THE Sistema SHALL sugerir como rascunho do Plano_do_Projeto somente as unidades e a sequência claramente identificáveis no documento, SHALL associar cada nome apenas a Unidades existentes, SHALL devolver para cada unidade sugerida a evidência extraída do PDF e SHALL deixar sem sugestão o conteúdo ausente, incerto ou sem correspondência (D-43).
14. THE Sistema SHALL NOT confirmar um Plano_do_Projeto a partir de uma Sugestao da IA sem a confirmação do Papel_Diretoria_de_Projetos.
15. THE Interface SHALL oferecer a Extracao_por_IA somente quando um PDF_da_Proposta for anexado com o Card em Etapa classificada como RP, e SHALL NOT oferecê-la ao anexar uma nova Versao_da_Proposta com o Card em Ganho_Vigente, nem com o Card em Etapa NAO_CLASSIFICADA, caso em que SHALL mostrar a orientação de classificar a Etapa, com link para o funil quando a pessoa puder classificar (D-70).
16. THE Sistema SHALL NOT inferir prazo nem quantidade de pessoas por unidade na sugestão da IA; esses campos ficam em branco para preenchimento humano (D-43).
17. THE Interface SHALL exibir a evidência extraída do PDF ao lado de cada unidade sugerida, e THE Sistema SHALL NOT gravar nenhuma sugestão antes de uma pessoa aplicá-la ao Plano_Rascunho e salvá-lo; THE Servidor SHALL gravar `source = 'IA_SUGERIDO'` somente para a unidade cuja origem verificar em uma extração do próprio Card (`suggestionRef`), e SHALL gravar como `MANUAL` o item sem prova, sem falhar a gravação (D-72).
18. WHEN a Extracao_por_IA sugerir um valor de proposta diferente do já digitado (inclusive formato ambíguo ou inválido em qualquer lado), THE Interface SHALL preservar o valor digitado e SHALL exigir a escolha explícita entre "Manter o valor digitado" e "Usar o valor sugerido" (D-67); campo vazio, valor igual ou sugestão ausente SHALL NOT gerar aviso, e a escolha SHALL NOT gravar o valor.

### Requirement 9: Plano do projeto confirmado antes do Fechamento

**User Story:** Como Papel_Diretoria_de_Projetos, quero confirmar as unidades e a sequência do projeto antes de o negócio ser fechado, para que o Projeto nasça pronto para a alocação das equipes.

#### Acceptance Criteria

1. WHILE um Card estiver em uma Etapa RP, THE Servidor SHALL permitir ao Papel_Diretoria_de_Projetos criar, editar e confirmar o Plano_do_Projeto do Card.
2. THE Plano_do_Projeto SHALL conter as unidades participantes, a ordem de trabalho, a quantidade planejada de pessoas por unidade, o prazo geral e o prazo de cada unidade participante, e SHALL poder omitir unidades existentes; enquanto for Plano_Rascunho, a quantidade de pessoas e os prazos podem estar em branco, e só a confirmação os exige.
3. IF o prazo geral ou o prazo de alguma unidade participante faltar, THEN THE Servidor SHALL recusar a confirmação do plano com mensagem em português.
4. IF o Plano_do_Projeto tiver zero unidades, THEN THE Servidor SHALL recusar a confirmação com mensagem em português.
5. IF uma mesma Unidade aparecer mais de uma vez no Plano_do_Projeto, THEN THE Servidor SHALL recusar o plano com mensagem em português.
6. WHEN uma Movimentacao levar um Card para GANHO sem Plano_Confirmado, THE Servidor SHALL recusar a Movimentacao com 422, informando em português que o plano do projeto precisa ser confirmado.
7. WHEN o Papel_Diretoria_de_Projetos confirmar o plano, THE Servidor SHALL registrar um Evento_Comercial de plano confirmado com autor, data e hora.
8. WHEN o Plano_do_Projeto for alterado depois de confirmado, THE Servidor SHALL retirar a confirmação e SHALL exigir nova confirmação do Papel_Diretoria_de_Projetos antes do Fechamento.
9. IF uma pessoa sem o Papel_Diretoria_de_Projetos tentar criar, editar ou confirmar o plano, THEN THE Servidor SHALL negar a ação com mensagem em português.
10. THE Servidor SHALL permitir ver o Plano_do_Projeto a quem tem `canViewUnit` da unidade do Card e ao Papel_Diretoria_de_Projetos.
11. THE Sistema SHALL NOT criar o Projeto antes do Fechamento; o plano permanece no Card até o Fechamento.
12. WHEN uma Reversao (Reabertura ou Cancelamento) for confirmada, THE Servidor SHALL manter o plano salvo no Card, SHALL retirar a confirmação (o plano passa a Plano_Rascunho) e SHALL exigir nova revisão e confirmação do Papel_Diretoria_de_Projetos antes de um novo Fechamento (D-44, D-60).

### Requirement 10: Valor original e valor final negociado

**User Story:** Como gestor comercial, quero preservar o valor da proposta e registrar o valor negociado, para saber quanto a negociação mudou o valor original.

#### Acceptance Criteria

1. WHEN o Card concluir a RP pela primeira vez, THE Servidor SHALL congelar o Valor_Original_da_Proposta com o valor informado e confirmado por uma pessoa com base no PDF_da_Proposta (com a sugestão da IA conferida, quando houver) e SHALL registrar autor, data e a versão do PDF em um Evento_Comercial de conclusão da RP (D-49).
2. WHEN o Card entrar em GANHO, THE Servidor SHALL exigir o Valor_Final_Negociado, SHALL validar que é número maior que zero e SHALL registrá-lo separadamente do Valor_Original_da_Proposta.
3. THE Sistema SHALL armazenar o Valor_Original_da_Proposta e o Valor_Final_Negociado em formato numérico decimal com duas casas, sem depender do texto livre de `CardFieldValue`.
4. THE Sistema SHALL NOT converter os valores textuais existentes em `CardFieldValue`, SHALL manter o texto original intacto e SHALL iniciar o Valor_Original_da_Proposta e o Valor_Final_Negociado numéricos como nulos em todo Card existente; um valor numérico só passa a existir quando uma pessoa o informa e o confirma (D-50).
5. WHEN o Valor_Final_Negociado for diferente do Valor_Original_da_Proposta no Fechamento, THE Interface SHALL exibir os dois valores lado a lado com a diferença absoluta e percentual, e THE Servidor SHALL exigir justificativa escrita.
6. WHILE o Card estiver em Ganho_Vigente e o Projeto não estiver `CONCLUIDO`, THE Servidor SHALL permitir ao usuário com `canEditUnit` alterar o Valor_Final_Negociado por Ajuste_de_Valor, com justificativa escrita.
7. WHEN o Ajuste_de_Valor for aceito, THE Servidor SHALL gravar um Evento_Comercial com valor anterior, valor novo, autor, data, hora e justificativa.
8. IF a justificativa do Ajuste_de_Valor for vazia ou só de espaços, THEN THE Servidor SHALL recusar a alteração com mensagem em português.
9. IF o Projeto do Card estiver `CONCLUIDO`, THEN THE Servidor SHALL recusar o Ajuste_de_Valor com mensagem em português.
10. THE Sistema SHALL manter o Valor_Original_da_Proposta inalterado por qualquer Ajuste_de_Valor e por qualquer retorno do Card à RP.
11. WHEN a Interface exibir um Card fechado, THE Interface SHALL mostrar o Valor_Original_da_Proposta, o Valor_Final_Negociado atual e o histórico de Ajustes_de_Valor.
12. THE Sistema SHALL exibir no resumo do Projeto, como valor previsto, o Valor_Final_Negociado atualmente confirmado no Card, sem exibir o Valor_Original_da_Proposta.
13. THE Sistema SHALL tratar o Valor_Final_Negociado como valor ganho, sem representar faturamento ou recebimento.
14. THE Interface SHALL exibir dica de formato nos campos monetários e SHALL converter somente valores inequívocos, sem inferir ou corrigir silenciosamente valores ambíguos (D-18).
15. THE Sistema SHALL NOT criar valor financeiro próprio para uma Versao_da_Proposta, e SHALL manter inalterados o Valor_Original_da_Proposta e o Valor_Final_Negociado quando uma nova versão for anexada; o valor negociado só muda por Ajuste_de_Valor, com justificativa e histórico.

### Requirement 11: Fechamento

**User Story:** Como gestor comercial, quero que o fechamento seja registrado uma única vez e com dados confiáveis, para que o painel não conte o mesmo projeto mais de uma vez.

#### Acceptance Criteria

1. WHEN uma Movimentacao válida levar um Card para uma Etapa GANHO, THE Servidor SHALL criar um Evento_Comercial de fechamento com autor, data e hora gerados pelo Servidor, Valor_Original_da_Proposta e Valor_Final_Negociado.
2. WHEN o mesmo pedido de Fechamento for repetido para um Card que já está em GANHO, THE Servidor SHALL responder sucesso sem criar novo Evento_Comercial e sem criar novo Projeto.
3. THE Servidor SHALL permitir o Fechamento a quem tem `canEditUnit` na unidade do Card, desde que o Plano_Confirmado exista.
4. WHEN o Fechamento ocorrer, THE Servidor SHALL registrar `PHASE_CHANGE`, o Evento_Comercial e o Projeto na mesma transação (requisito 3.3).
5. WHEN a Movimentacao levar o Card para PERDIDO, THE Servidor SHALL exigir o motivo da perda, SHALL criar um Evento_Comercial de perda com autor e data e SHALL manter o Card.
6. THE Servidor SHALL registrar a Data_de_Fechamento como o instante em que o Card entra em GANHO, sem depender de campo editável.
7. IF o campo `closing_date` existente for mantido, THEN THE Servidor SHALL tratá-lo apenas como informação suplementar e SHALL usar a Data_de_Fechamento automática na contagem do painel.
8. THE Sistema SHALL manter a janela de conclusão já existente para GANHO e PERDIDO (`PhaseTransitionModal`), acrescentando os campos de valor e justificativa deste requisito.
9. THE Sistema SHALL manter a criação de solicitação de minuta de contrato a AdmJurFin como está, sem criar entidade de contrato (F-19).
10. WHEN uma pessoa confirmar a Movimentacao para GANHO, THE Interface SHALL solicitar confirmação explícita do Fechamento, mostrando o Valor_Final_Negociado e que o Card contará uma vez como oportunidade ganha.
11. WHEN o Fechamento válido for confirmado e o Card não tiver Projeto não cancelado, THE Servidor SHALL criar o Projeto com o Plano_Confirmado, conforme a Spec de execução; se já existir um Projeto não cancelado do Card, THE Servidor SHALL devolvê-lo sem criar outro.
12. THE Servidor SHALL marcar como Primeiro_Fechamento o Evento_Comercial de fechamento mais antigo do Card e SHALL manter essa marca em fechamentos seguintes.
13. WHEN o Servidor chamar a criação do Projeto no Fechamento, THE Servidor SHALL informar como autor a pessoa da sessão com a Capacidade_do_Autor `COMMERCIAL_EDITOR` e sem `delegatedById`, e SHALL NOT informá-la como gerente oficial, em cobertura ou por delegação (D-61).
14. WHEN uma Movimentacao levar um Card de PERDIDO para uma Etapa GANHO classificada, THE Servidor SHALL tratá-la como Fechamento e SHALL validar tudo antes de gravar (PDF_da_Proposta atual, Plano_Confirmado, Valor_Final_Negociado maior que zero, Valor_Original_da_Proposta congelado ou informado, justificativa se os valores divergem e campos obrigatórios da Etapa GANHO), sem exigir de novo reunião realizada, diagnóstico nem a passagem por RD ou RP; IF alguma validação falhar, THEN THE Servidor SHALL manter o Card em PERDIDO, sem gravações parciais, e SHALL registrar somente `CLOSED_WON` (nunca `LOST` nem `REOPENED`) e o Projeto (D-74).

### Requirement 12: Reabertura e cancelamento de oportunidade fechada

**User Story:** Como gestor comercial, quero reabrir ou cancelar um fechamento com justificativa, para corrigir erros e registrar desistências sem perder o histórico.

#### Acceptance Criteria

1. THE Sistema SHALL oferecer a ação Reabertura e a ação Cancelamento para Cards em Ganho_Vigente, ambas exigindo justificativa escrita.
2. IF a justificativa for vazia ou só de espaços, THEN THE Servidor SHALL recusar a ação com mensagem em português.
3. WHEN uma Reversao for solicitada, THE Servidor SHALL aplicar a regra do estado do Projeto: permitir com Projeto `AGUARDANDO_ALOCACAO` (cancelando o Projeto na mesma transação) ou `CANCELADO`; recusar com Projeto `EM_ANDAMENTO`, orientando que a Diretoria de Projetos cancele a execução primeiro; recusar com Projeto `CONCLUIDO`.
4. THE Servidor SHALL permitir a Reabertura e o Cancelamento a quem tem `canEditUnit` na unidade do Card.
5. WHEN a Reabertura for confirmada, THE Servidor SHALL mover o Card para a Etapa aberta escolhida de tipo anterior a GANHO, SHALL criar um Evento_Comercial de Reabertura referenciando o Evento_Comercial de fechamento e SHALL registrar `PHASE_CHANGE`, tudo na mesma transação.
6. WHEN o Cancelamento for confirmado, THE Servidor SHALL criar um Evento_Comercial de Cancelamento referenciando o fechamento, SHALL manter o Card na Etapa GANHO marcado como "cancelado" e SHALL NOT excluí-lo.
7. WHEN uma Reversao ocorrer, THE Servidor SHALL tirar o Card do conjunto Ganho_Vigente e, no caso do Cancelamento, da contagem de cards por Etapa de GANHO.
8. THE Servidor SHALL manter intactos o Evento_Comercial de fechamento, os Ajustes_de_Valor, os valores e os anexos do Card em qualquer Reversao, e SHALL aplicar a regra do requisito 9.12 ao plano.
9. WHEN um Card cancelado for reaberto com justificativa e permissão, THE Servidor SHALL movê-lo para uma Etapa aberta, SHALL limpar `cancelledAt`, SHALL preservar o Evento_Comercial de Cancelamento no histórico, e o Card poderá ser fechado de novo conforme o requisito 11 (D-48).
10. WHEN um Card revertido for fechado novamente, THE Servidor SHALL manter o Card contado uma única vez, pela data do Primeiro_Fechamento, e SHALL criar um novo Projeto conforme o requisito 11.11.
11. THE Servidor SHALL recusar a exclusão física de um Card que tenha Evento_Comercial de fechamento, com mensagem em português que indica Cancelamento ou Reabertura.
12. WHEN uma pessoa tentar excluir fisicamente um Card com fechamento comercial, THE Interface SHALL orientar Cancelar ou Reabrir com justificativa.
13. THE Sistema SHALL manter o movimento para trás já existente (arrastar para uma Etapa anterior) sem alteração para Cards que não estejam em GANHO, inclusive os Cards em PERDIDO (F-9).
14. WHEN um Card em Ganho_Vigente for movido para uma Etapa anterior por qualquer rota, THE Servidor SHALL tratar o movimento como Reabertura e SHALL exigir justificativa, a permissão do critério 4 e a regra do estado do Projeto do critério 3.
15. WHEN o Evento_Comercial de Reabertura referenciar o fechamento, THE Servidor SHALL referenciar o Evento_Comercial de fechamento vigente do Card.
16. IF um Card for Card_Legado_em_Ganho, THEN THE Servidor SHALL recusar a Reabertura, o Cancelamento, o Ajuste_de_Valor e a saída de GANHO por qualquer rota, com mensagem em português que informa tratar-se de registro legado (409 `LEGACY_WON_CARD` para mover, reabrir e cancelar; 422 `LEGACY_WON_CARD` para o Ajuste_de_Valor, com ou sem outro Evento_Comercial), SHALL NOT criar Evento_Comercial retroativo e SHALL manter esse Card fora dos indicadores (D-45, R15.14).
17. WHEN o Servidor chamar o cancelamento do Projeto na Reabertura ou no Cancelamento, THE Servidor SHALL informar como autor a pessoa da sessão com a Capacidade_do_Autor `COMMERCIAL_EDITOR` e sem `delegatedById` (D-61).
18. IF a Etapa de destino da Reabertura for NAO_CLASSIFICADA no fluxo comercial, THEN THE Servidor SHALL responder 422 `UNCLASSIFIED_TARGET_STAGE` com mensagem em português que orienta escolher outra Etapa ou classificá-la, antes de qualquer gravação, e THE Interface SHALL NOT oferecer essa Etapa como destino (D-65, D-66).

### Requirement 13: Permissões

**User Story:** Como Presidente, quero que fechar, alterar valor, reabrir, cancelar e confirmar o plano tenham permissão verificada no servidor, para proteger os números do painel e o fluxo de execução.

#### Acceptance Criteria

1. THE Servidor SHALL definir as regras de permissão de Fechamento, Ajuste_de_Valor, Reabertura, Cancelamento, anexos e confirmação do Plano_do_Projeto em `lib/permissions.ts` e SHALL usar essas funções tanto no Servidor quanto na Interface.
2. WHEN uma rota receber qualquer ação comercial, THE Servidor SHALL verificar a sessão e a permissão e SHALL tomar o autor da sessão, ignorando identificadores de usuário enviados pelo cliente.
3. IF a pessoa não tiver permissão, THEN THE Servidor SHALL responder 403 com mensagem em português, sem revelar dados do Card.
4. THE Servidor SHALL aplicar `canEditUnit` ao Fechamento, ao Ajuste_de_Valor, à Reabertura, ao Cancelamento e aos anexos, mantendo o acesso atual (D-20).
5. THE Servidor SHALL aplicar o Papel_Diretoria_de_Projetos à criação, edição e confirmação do Plano_do_Projeto.
6. WHILE uma pessoa não tiver permissão para uma ação, THE Interface SHALL ocultar ou desabilitar a ação, e SHALL manter o Servidor como autoridade da decisão.
7. THE Servidor SHALL manter o acesso da unidade de origem do Card ao Card, aos dados comerciais e ao resumo do Projeto conforme `canViewUnit`, e SHALL conceder o detalhe operacional do Projeto a uma pessoa dessa unidade somente se ela também participar do Projeto, conforme a Spec de execução.
8. THE Sistema SHALL manter inalteradas as permissões existentes de visualização e edição de funis (`canViewUnit`, `canEditUnit`) para as demais operações.
9. THE Sistema SHALL manter a Presidência e a Vice-Presidência com `canEditUnit` sobre todas as unidades e, portanto, com permissão para as ações comerciais desta Spec.
10. THE Sistema SHALL definir todas as funções de permissão comercial em `lib/permissions.ts` e SHALL NOT criar arquivo de permissões separado em `lib/commercial/` (D-54).

### Requirement 14: Histórico e auditoria

**User Story:** Como Presidente, quero um histórico completo das decisões comerciais, para auditar quem fez o quê e quando.

#### Acceptance Criteria

1. THE Sistema SHALL registrar um Evento_Comercial imutável para cada conclusão da RP, plano confirmado, fechamento, perda, Ajuste_de_Valor, Reabertura, Cancelamento e ocultação de reunião (D-58), com autor, data e hora gerados pelo Servidor, Etapa de origem e destino quando houver, valores antes e depois quando houver e justificativa quando exigida.
2. THE Sistema SHALL impedir a edição e a exclusão de um Evento_Comercial pela API.
3. WHEN uma pessoa com `canViewUnit` abrir o Card, THE Interface SHALL exibir os Eventos_Comerciais em ordem cronológica no histórico do Card, distinguindo-os de comentários.
4. THE Sistema SHALL manter o `CardActivity` de `PHASE_CHANGE` para toda mudança de Etapa, com `metadata` compatível com o formato atual (F-6).
5. WHEN o autor de um Evento_Comercial for desativado ou excluído, THE Sistema SHALL manter o evento com o nome do autor preservado.
6. WHEN o Servidor recusar uma ação comercial por permissão ou requisito, THE Servidor SHALL manter o estado do Card e SHALL NOT criar Evento_Comercial.
7. THE Sistema SHALL limitar cada justificativa a 1.000 caracteres e SHALL recusar texto maior com mensagem em português.
8. THE Servidor SHALL oferecer uma rota de leitura do histórico comercial e do histórico de valores do Card (Valor_Original_da_Proposta, Valor_Final_Negociado vigente e Ajustes_de_Valor), acessível a quem tem `canViewUnit` da unidade do Card ou o Papel_Diretoria_de_Projetos, e SHALL negar com 403 a demais pessoas, sem revelar dados do Card (D-46).

### Requirement 15: Impacto no painel de Negócios

**User Story:** Como gestor de Negócios, quero ver ganhos, revertidos, perdidos e propostas no painel, para acompanhar o desempenho comercial por período sem contar o mesmo card duas vezes.

#### Acceptance Criteria

1. THE Painel_de_Negocios SHALL exibir, para o período escolhido (7d, 30d, 90d, tudo), os indicadores "ganhos", "revertidos", "perdidos" e "propostas concluídas no período", e, sem filtro de período, "propostas em aberto agora".
2. THE Painel_de_Negocios SHALL calcular "ganhos" como os Cards em Ganho_Vigente cujo Primeiro_Fechamento caiu no período, no fuso America/Sao_Paulo, contando cada Card uma única vez.
3. THE Painel_de_Negocios SHALL calcular "revertidos" como a quantidade de Reaberturas e de Cancelamentos cuja data caiu no período, exibindo cada tipo, e SHALL preservar os eventos originais de fechamento.
4. THE Painel_de_Negocios SHALL calcular "perdidos" como os Cards que estão em Etapa PERDIDO agora e cujo evento de perda mais recente caiu no período, contando cada Card uma única vez.
5. THE Painel_de_Negocios SHALL calcular "propostas concluídas no período" como os Cards cuja primeira Conclusao_da_RP caiu no período, contando cada Card uma única vez e SHALL NOT contar o Card que saiu da RP para PERDIDO.
6. THE Painel_de_Negocios SHALL calcular "propostas em aberto agora" como os Cards que estão em Etapa RP neste momento.
7. THE Painel_de_Negocios SHALL manter os cards por Etapa como "foto atual", sem depender do período e sem contar na Etapa GANHO o Card marcado como cancelado (F-20).
8. WHEN o período for "tudo", THE Servidor SHALL incluir todos os eventos registrados.
9. THE Painel_de_Negocios SHALL exibir os novos indicadores somente para a unidade de vendas (como hoje ocorre com leads, F-20), sem fixar o código `NEGOCIOS` em componente de interface: o código vem de configuração.
10. THE Painel_de_Negocios SHALL NOT apresentar valores de propostas ou ganhos como faturamento ou pagamento recebido.
11. THE Servidor SHALL manter as respostas dos painéis do funil sem valores de campos de Cards; valores monetários aparecem apenas no resumo do Projeto e no indicador de valor de projetos concluídos definidos na Spec de execução.
12. THE Servidor SHALL aplicar aos novos indicadores as mesmas permissões e o mesmo escopo dos painéis atuais (`canViewUnitDashboard`, `progressScope`).
13. THE Sistema SHALL manter os indicadores comerciais distintos das quantidades de projetos por estado da Spec de execução, sem somá-los nem derivar um do outro.
14. THE Servidor SHALL NOT contar nos indicadores de ganhos, revertidos, perdidos e propostas o Card sem Evento_Comercial correspondente, como os Cards de teste existentes (D-26).

### Requirement 16: Compatibilidade e migração segura

**User Story:** Como mantenedor, quero adaptar "Diagnóstico" para RD e "Proposta" para RP sem perder dados, para que a mudança não quebre o funil em uso.

#### Acceptance Criteria

1. THE Sistema SHALL introduzir o Tipo_de_Etapa, o Evento_Comercial, o Plano_do_Projeto, os anexos por finalidade e por versão e os valores numéricos por migração aditiva, com a data real do dia no nome, sem remover nem alterar colunas ou tabelas existentes.
2. THE Sistema SHALL definir o Tipo_de_Etapa de toda Etapa existente como NAO_CLASSIFICADA na migração, preservando o comportamento atual (requisito 1.3).
3. THE Sistema SHALL oferecer uma ação explícita de classificação das Etapas do Funil_de_Vendas, que sugere o tipo pelo nome atual (por exemplo, "Diagnóstico" sugere RD, "Proposta" sugere RP) e exige confirmação de uma Pessoa_Autorizada antes de gravar.
4. IF uma Etapa não tiver correspondência clara com o nome atual, THEN THE Sistema SHALL manter NAO_CLASSIFICADA e SHALL pedir escolha manual.
5. THE Sistema SHALL NOT reclassificar Cards nem mover Cards entre Etapas durante a migração ou a classificação.
6. THE Sistema SHALL manter os Cards existentes nas Etapas atuais, com todos os valores de campos, anexos, atividades e responsáveis intactos.
7. WHEN uma Etapa for classificada como RD ou RP, THE Sistema SHALL aplicar as novas regras de saída apenas a movimentações realizadas depois da classificação, sem reavaliar Cards já posicionados em Etapas posteriores.
8. THE Sistema SHALL NOT criar Eventos_Comerciais, Projetos nem planos retroativos a partir de Cards existentes no ambiente atual, pois os registros atuais são dados de teste (D-16, D-26).
9. THE Sistema SHALL reservar a limpeza dos registros de teste para etapa futura, somente após declaração explícita da pessoa usuária de que a aplicação está pronta para uso real, preservando usuários e configurações; nenhuma limpeza ocorrerá nesta Spec.
10. THE Sistema SHALL NOT converter nenhum valor textual existente para numérico, nem na migração nem em rotina posterior (requisito 10.4, D-50); a conversão `"1234.56"` → número vale somente para valores novos informados por pessoas.
11. THE Sistema SHALL manter a leitura e a gravação dos campos de valor existentes (`proposal_value`, `final_value`) compatíveis com `lib/funnel-template.ts` e seus aliases (F-22).
12. WHILE a migração aditiva estiver aplicada e o código anterior ainda estiver publicado, THE Sistema SHALL funcionar sem erro de leitura nas funcionalidades existentes.
13. THE Sistema SHALL aplicar a migração aditiva ANTES de publicar o novo código, e nenhuma tarefa desta Spec SHALL aplicar migração em desenvolvimento ou produção (D-51). THE migração comercial SHALL ser ordenada depois de `20261205160857_execucao_projetos` (D-53).

### Requirement 17: Adaptabilidade para outras EJs

**User Story:** Como diretor de uma EJ diferente, quero copiar o Sistema e ajustar o fluxo comercial por configuração, para não reescrever código.

#### Acceptance Criteria

1. THE Sistema SHALL ler os nomes de Etapas, os Tipos_de_Etapa e os campos padrão do funil de vendas de um arquivo de configuração por dados, e SHALL NOT fixar "RD", "RP", "Diagnóstico" ou "Proposta" em componentes ou regras.
2. THE Sistema SHALL usar rótulos neutros na interface, derivados da configuração do Tipo_de_Etapa (por exemplo, "Reunião de diagnóstico" para RD), com padrão genérico por tipo.
3. THE Sistema SHALL preservar a identidade visual roxa, os temas claro e escuro e o estilo arredondado em qualquer rótulo configurado.
4. THE Sistema SHALL NOT introduzir multi-organização, telas administrativas de configuração geral ou campos de organização no banco.
5. WHERE uma EJ não tiver uma Etapa de algum tipo (por exemplo, sem RD), THE Servidor SHALL aplicar apenas as regras dos tipos existentes, sem erro.
6. THE Sistema SHALL ler a identificação da unidade de vendas, do papel que confirma o plano e da estrutura organizacional de dados configuráveis, conforme a Spec de execução.

### Requirement 18: Requisitos não funcionais

**User Story:** Como mantenedor, quero que a entrega seja segura, testável e rápida, para publicar sem risco.

#### Acceptance Criteria

1. THE Servidor SHALL responder à Movimentacao com `dryRun` em tempo adequado ao uso interativo, calculando requisitos com consultas limitadas por Card e por funil.
2. THE Servidor SHALL NOT carregar o conteúdo binário dos anexos nas consultas de requisitos e de painel; SHALL consultar apenas a existência e os metadados.
3. THE Sistema SHALL ter testes automáticos offline (`npm test`, sem rede e sem chaves) para as regras de Tipo_de_Etapa, reuniões, saída de RD, conclusão de RP, plano confirmado, Fechamento, Ajuste_de_Valor, Reabertura, Cancelamento, a relação com o estado do Projeto e a contagem do painel.
4. THE Sistema SHALL ter testes de matriz de permissões por rota para as novas ações, no padrão de `tests/access/`.
5. THE Sistema SHALL executar testes de integração com banco apenas em banco cujo nome termine em `_test`, por `npm run test:int`, e SHALL chamar `assertTestDatabase` em todo teste ou script destrutivo novo.
6. THE Sistema SHALL ter testes de round-trip para qualquer serialização nova (por exemplo, `metadata` JSON do Evento_Comercial) e para a conversão texto e numérico dos valores (valor válido convertido e formatado volta ao mesmo número).
7. THE Sistema SHALL manter `npm run build` e `npm test` passando e SHALL respeitar a guarda de design em `tests/ui/design-guard.test.ts`.
8. THE Sistema SHALL manter as chaves de API apenas no Servidor e SHALL NOT registrar em log o conteúdo dos PDFs nem valores de chaves.
9. THE Servidor SHALL registrar erros inesperados no log do Servidor e SHALL devolver à Interface apenas mensagens em português sem detalhes técnicos.

---

## Fora de escopo

- **Faturamento e recebimento**: nenhum indicador de faturado ou recebido e nenhuma ligação com `FinancialTransaction` (F-21). Evolução futura: fonte de verdade (AdmJurFin), vínculo por chave estrangeira com o Card e permissão de leitura.
- **Limpeza dos anexos de proposta legados (`CardAttachment`) e dos demais dados de teste**: não é feita por nenhuma tarefa desta Spec (D-16, D-59).
- **Multi-organização**: nenhuma tabela de organização e nenhuma tela administrativa geral de configuração (R17.4).
- **Contrato como entidade**: continua só a solicitação de minuta a AdmJurFin (F-19).
- **Migração destrutiva**: nenhuma remoção ou renomeação de colunas, tabelas, migrações aplicadas, Etapas ou Cards; nenhuma reclassificação automática de Cards (R16).
- **Reabertura de Card perdido**: sem ação especial; o movimento para trás continua como hoje (D-33).
- **Novo fluxo de lead, conversão ou minerador**: inalterados.
- **Execução de migração, seed ou testes de integração fora de `*_test`** nesta etapa.

## Rastreabilidade

| Requisito | Fatos | Decisões | Dúvidas e pendências |
|---|---|---|---|
| R1 Tipo de Etapa | F-1, F-2, F-22 | D-2, D-15, D-70 | PT-11 |
| R2 Interface de passagem | F-9, F-13 | D-3, D-8, D-27 | |
| R3 Servidor | F-8, F-9, F-16, F-17 | D-4, D-36, D-66, D-74 | PT-7 |
| R4 Reuniões | F-4, F-18 | D-21, D-36, D-41, D-55, D-56, D-58, D-71, D-73, D-76 | PT-2, L-6 |
| R5 Saída de RD | F-10 | D-5, D-22, D-36, D-41, D-57, D-69, D-75, D-76 | — |
| R6 Anexos | F-12, F-14 | D-5, D-6, D-23, D-39, D-42, D-47, D-57, D-59, D-73 | PT-3 |
| R7 Conclusão de RP | F-11, F-12, F-17 | D-6, D-36, D-49, D-75 | — |
| R8 IA com conferência | F-13, F-17 | D-7, D-24, D-43, D-67, D-70, D-72 | — |
| R9 Plano do projeto | F-14 | D-27, D-28, D-43, D-44, D-60 | — |
| R10 Valores | F-3, F-4, F-5, F-8 | D-10, D-11, D-24, D-30, D-40, D-49, D-50 | — |
| R11 Fechamento | F-6, F-9, F-19 | D-9, D-17, D-27, D-31, D-61, D-74 | PT-14 |
| R12 Reabertura e cancelamento | F-7, F-9 | D-12, D-25, D-29, D-31, D-33, D-35, D-44, D-45, D-48, D-60, D-61, D-65, D-66, D-74 | PT-11, PT-14 |
| R13 Permissões | F-15 | D-20, D-28, D-38, D-54 | — |
| R14 Histórico | F-6 | D-11, D-12, D-46, D-58 | |
| R15 Painel | F-20, F-21 | D-9, D-13, D-14, D-32, D-33, D-34, D-35 | PT-9 |
| R16 Compatibilidade | F-1, F-5, F-12, F-23 | D-15, D-16, D-26, D-50, D-51, D-53 | — |
| R17 Adaptabilidade | F-22 | D-2, D-28 | |
| R18 Não funcionais | F-23 | D-4 | |
