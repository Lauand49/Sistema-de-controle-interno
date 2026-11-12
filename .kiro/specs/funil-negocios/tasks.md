# Tarefas

- [x] 1. Etapas empilhadas na vertical, faixa horizontal de cards por etapa, seção inteira como área de soltura
- [x] 2. Revisar campos padrão por etapa (já conformes; sem duplicatas)
- [x] 3. Cliente Gemini com PDF + resposta estruturada; modelo padrão da leitura (`gemini-3.8-flash`, `GEMINI_MODEL` prevalece)
- [x] 4. `lib/proposal-extraction.ts` (prompt, schema, validação, falhas amigáveis, cota)
- [x] 5. Rota `POST /api/cards/[id]/attachment/extract` (permissão, fase, sem gravação)
- [x] 6. Interface: "Preencher com IA", dicas por campo, revisão antes de salvar (detalhes e janela de movimentação)
- [x] 7. Testes (extração, rota, interface, layout)
- [x] 8. Documentação (plano 8.8.2, HANDOFF, DESIGN, variáveis de ambiente)
- [ ] 9. Conferência manual no navegador com funil real e chamada real ao Gemini com PDF (fora do ambiente de teste)
