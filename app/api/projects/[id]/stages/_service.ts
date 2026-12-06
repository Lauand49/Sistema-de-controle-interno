import 'server-only';

/**
 * Serviço de execução usado pelas rotas de etapa. Criado por requisição (sem estado entre requisições).
 * As ações de etapa não usam as portas de valor final nem de PDF da proposta; se algum dia usarem,
 * a falha é explícita (500 genérico) em vez de silenciosa.
 */
import { createDefaultDeps, createExecucaoService } from '@/lib/execucao/service';

const unused = (name: string) => () => {
  throw new Error(`Porta ${name} não é usada pelas rotas de etapa.`);
};

export function stageService() {
  return createExecucaoService(
    createDefaultDeps({
      values: { readFinalNegotiatedValue: unused('values') as never },
      proposalPdfs: { readCurrentProposalPdf: unused('proposalPdfs') as never },
    }),
  );
}

/** Lê o corpo JSON; corpo ausente vale `{}` (a validação acusa o campo faltante). */
export async function readJson(req: Request): Promise<unknown> {
  const text = await req.text();
  return text.trim() ? JSON.parse(text) : {};
}
