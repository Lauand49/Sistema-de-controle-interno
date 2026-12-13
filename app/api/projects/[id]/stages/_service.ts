import 'server-only';

/**
 * Serviço de execução usado pelas rotas de etapa. Criado por requisição (sem estado entre requisições).
 * As ações de etapa não consultam valor nem PDF, mas recebem as portas comerciais reais (as mesmas de
 * `lib/execucao/route-deps.ts`) para que nenhuma delas falhe se o serviço passar a lê-las.
 */
import { commercialCardValueReader, commercialProposalPdfReader } from '@/lib/commercial/execucao-ports';
import { createDefaultDeps, createExecucaoService } from '@/lib/execucao/service';

export function stageService() {
  return createExecucaoService(
    createDefaultDeps({ values: commercialCardValueReader, proposalPdfs: commercialProposalPdfReader }),
  );
}

/** Lê o corpo JSON; corpo ausente vale `{}` (a validação acusa o campo faltante). */
export async function readJson(req: Request): Promise<unknown> {
  const text = await req.text();
  return text.trim() ? JSON.parse(text) : {};
}
