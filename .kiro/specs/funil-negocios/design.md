# Design: funil de Negócios

- **Layout:** `components/kanban/KanbanBoard.tsx` (coluna `flex-col`), `KanbanColumn.tsx` (seção `w-full`, faixa `overflow-x-auto overscroll-x-contain`, `useDroppable` na seção), `KanbanCard.tsx` (rola até o card destacado).
- **Regras de movimentação:** `lib/funnel-gate.ts` (`computeTransition`), usada por `PATCH /api/cards/[id]/move` (inclui `dryRun`). Janela: `components/modals/PhaseTransitionModal.tsx`.
- **Campos padrão:** `lib/funnel-template.ts` (`SALES_TEMPLATE`, `missingTemplateFields`), `POST /api/pipes/[id]/default-fields`.
- **Anexo:** `CardAttachment` (BYTEA, 1 por card), `app/api/cards/[id]/attachment/route.ts`.
- **Leitura por IA:**
  - `lib/proposal-extraction.ts`: prompt fixo, `PROPOSAL_RESPONSE_SCHEMA`, `parseProposalResponse` (zod + normalização), `extractProposalFromPdf` (cota, timeout, falhas amigáveis), `applyProposalSuggestions` (formulário).
  - `lib/leads/deps.ts`: `createGeminiClient().generateFromPdf` (inlineData base64, `responseSchema`), `getProposalAiDeps()` (modelo `GEMINI_MODEL` ou `gemini-3.8-flash`; cota `gemini` em `ApiUsage`).
  - `POST /api/cards/[id]/attachment/extract`: `canEditUnit`, fase Proposta, PDF anexado; devolve sugestões por `fieldId` (casa por nome, com equivalentes) ou `status: 'unavailable'`. Não grava campos.
  - UI: `CardAttachmentSection` (`onSuggestions`, botão "Preencher com IA", mensagem de estado) e `DynamicField` (`hint`). Confirmação: "Salvar Alterações" (detalhes) ou confirmar a movimentação.
