# Piloto — Negócios e Projetos

Roteiro curto para testar com pessoas reais o caminho do lead ao projeto, a Home e os painéis. Duração: 1 a 2 semanas.

## Participantes

| Papel | Quantos | O que representa |
|---|---|---|
| Gerente de Negócios | 1 | Classifica o funil, acompanha a equipe, fecha negócios |
| Assessor de Negócios | 2 | Trabalham os leads, marcam reuniões, anexam RD e RP |
| Titular da Diretoria de Projetos | 1 | Confirma o plano do projeto, acompanha a execução |
| Gerente de Setor | 1 | Recebe e executa uma etapa do projeto |
| Presidência | 1 | Acompanha pela Visão da Presidência; tira dúvidas de permissão |

Uma pessoa coordena o piloto (sugestão: a Presidência). Ela junta os relatos e decide quando encerrar.

## Pré-requisitos (decisões do dono, antes de começar)

1. **Carimbo da migração** `20261211201100_tem_contato_tab_vertical`: confirmar o nome antes de aplicar em qualquer banco além de `scitec_test`. Depois de aplicada, não se renomeia.
2. **Acesso da Diretoria de Projetos ao Card do funil de Negócios:** hoje ela não abre o Card pela interface. Decidir se ganha acesso (leitura ou atalho a partir do plano) ou se o piloto segue assim, com o plano confirmado por outro caminho combinado.
3. **Ambiente do piloto:** **não usar produção sem autorização expressa do dono.** Usar um ambiente próprio, com **banco do piloto separado** (nem `scitec_dev`, nem produção, nem `scitec_test`, que é apagado pelos testes).
4. **Sem dados reais de clientes** até o dono autorizar. Use empresas fictícias ou dados públicos combinados.
5. Contas `@scitecjr.com` das seis pessoas aprovadas, cada uma no departamento e setor certos, com o gerente oficial de Negócios e do setor nomeados e o papel da Diretoria de Projetos concedido.

## Roteiro

**Semana 1 — montar e fazer o primeiro negócio**

1. **Gerente de Negócios:** no funil de Negócios, classifica cada etapa (Reunião marcada, RD, RP, Ganho, Perdido, Outra). Confere se nenhuma ficou "não classificada".
2. **Assessores:** cada um pega 2 ou 3 leads da triagem e converte em Card na etapa Reunião marcada.
3. **Assessores:** registram a reunião de diagnóstico no Card e anexam o documento de RD; movem o Card para RD.
4. **Assessores:** anexam o PDF da proposta (RP), revisam as sugestões lidas pela IA e movem o Card para RP.
5. **Diretoria de Projetos:** revisa e confirma o plano do projeto de pelo menos um Card em RP.
6. **Gerente de Negócios:** faz o fechamento (Ganho) de um Card com plano confirmado, informando o valor final. O sistema cria o projeto.
7. **Diretoria de Projetos e Gerente de Setor:** abrem o projeto criado; o gerente de setor aloca a equipe e inicia a etapa da sua unidade.

**Semana 1 e 2 — acompanhar**

8. **Todos, uma vez por dia:** abrem a Home e anotam se ela mostra o que precisam fazer (reuniões próximas, cards ativos, propostas pendentes, pendências do projeto).
9. **Gerente de Negócios e Presidência:** comparam os números da Home com o painel de Negócios e a Visão da Presidência no mesmo período.
10. **Gerente de Setor:** registra uma pendência do cliente no projeto e depois a encerra; confere se ela aparece e some no painel de execução.

**Semana 2 — testar a volta**

11. **Gerente de Negócios:** faz **uma** reabertura ou **um** cancelamento de teste num Card ganho combinado antes (não num negócio que importa), e todos conferem o efeito no projeto, na Home e nos painéis.
12. **Assessores:** levam mais 1 ou 2 Cards até o fechamento sem ajuda, para ver se o caminho ficou claro.

## O que observar

- **Números da Home × painel:** os indicadores comerciais devem bater com o painel de Negócios no mesmo período. Lembrete: "propostas em aberto" do painel conta só a etapa RP classificada do funil de Negócios; a lista de propostas pendentes da Home pode incluir RP de outras unidades visíveis. Diferença por esse motivo não é erro.
- **Tempo para achar o que fazer:** quanto tempo cada pessoa leva, ao abrir o sistema, para saber a próxima ação.
- **Travas que confundem:** mensagens que impedem mover um Card, fechar um negócio ou confirmar um plano e que a pessoa não entendeu.
- Permissões: alguém viu algo que não devia, ou não conseguiu fazer algo que é do seu papel?
- Celular: algo ilegível ou cortado (títulos longos já aparecem com reticências; é conhecido).

## Como reportar problemas

Cada relato, numa planilha ou canal único combinado, com:

- quem (papel), data e hora;
- onde (tela ou endereço) e o que tentou fazer;
- o que esperava e o que aconteceu (texto da mensagem, se houver);
- captura de tela, **sem dados reais de clientes**.

O coordenador classifica cada relato em: erro, trava confusa, número divergente, sugestão.

## Critérios para encerrar

O piloto termina quando, o que vier primeiro:

- pelo menos 3 Cards fizeram o caminho completo (lead → reunião → RD → RP → plano → fechamento → projeto) e a reabertura ou o cancelamento de teste foi feito; **e**
- nenhum erro aberto impede o fluxo, e os números da Home e do painel bateram nas comparações; **ou**
- passaram 2 semanas (o coordenador decide se estende ou para e corrige).

Ao final, o coordenador entrega ao dono a lista de relatos classificados e a recomendação: seguir para produção, corrigir antes ou repetir o piloto.

## O que fica fora

- Produção e dados reais de clientes (sem autorização do dono).
- Minerador de leads (só a triagem e a conversão de leads entram).
- Outros departamentos além de Negócios e do setor participante.
- Teste com leitor de tela, que deve ser feito à parte.
- Mudanças de permissão ou de estrutura durante o piloto, salvo a decisão do item 2 dos pré-requisitos.
