# Requisitos: funil de Negócios (etapas empilhadas, campos por etapa, PDF da proposta com IA)

## Layout
1. As etapas aparecem como seções de largura total, empilhadas verticalmente na ordem: Reunião marcada, Diagnóstico, Proposta, Fechado/Ganho, Perdido. Nunca lado a lado.
2. Em cada etapa os cards ficam lado a lado numa faixa com rolagem horizontal independente; a rolagem vertical da página não é capturada pela faixa.
3. Cada etapa mostra nome, contagem, configuração de campos e "Adicionar card". Há indicadores quando existem cards fora da área visível.
4. Arrastar e soltar funciona entre as seções; a seção inteira é a área de soltura. Acessível por teclado.

## Campos e conclusão
5. Campos por etapa conforme `lib/funnel-template.ts` (sem duplicar campos equivalentes; configuração existente preservada).
6. Fechado/Ganho e Perdido abrem a janela de conclusão ao receber o card.

## Movimentação
7. Toda tentativa de mover (arrastar, seletor, API) obedece à mesma validação no servidor (`lib/funnel-gate.ts`). A janela mostra origem e destino, permite cancelar e não move com pendências ou falha ao salvar.

## Proposta com IA
8. A pessoa anexa só o PDF. O servidor valida formato real, tamanho (10 MB) e permissão.
9. A IA (Gemini, só no servidor) sugere: valor proposto, escopo, validade, data de envio e observações, com resposta estruturada validada por schema.
10. As sugestões são apresentadas para revisão e edição; nada é salvo sem confirmação. Ausente ou incerto fica em branco e sinalizado. A IA nunca inventa nem deduz.
11. Sem chave, sem cota, erro ou timeout: o PDF é mantido, a mensagem é clara em português (sem erro técnico) e o preenchimento manual continua.
12. Só o PDF e um prompt fixo vão à IA; a chave não chega ao navegador; o arquivo e os dados respeitam as permissões do card; consulta, download e substituição continuam disponíveis.

## "Abrir no Funil"
13. Abre `/pipe?openCard=<id>` em nova aba (`rel="noopener noreferrer"`), destaca o card e mostra mensagem se ele não existir ou não estiver acessível.
