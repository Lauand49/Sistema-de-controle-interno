/**
 * Erro de hierarquia indisponível (sem Prisma/Node, para poder ser importado em qualquer lugar).
 *
 * Lançado quando a leitura das relações organizacionais necessárias a uma ação falha. A resposta é
 * 503 temporário, `{ error }` apenas (o código `ORG_UNAVAILABLE` fica na propriedade `code`, para
 * logs e testes). Vale para TODOS, inclusive Presidência e Vice: falhar fechado.
 */
import { ApiError } from '@/lib/api-error';

export const ORG_UNAVAILABLE_MESSAGE = 'Não foi possível verificar a hierarquia agora. Tente novamente em instantes.';

export class OrgUnavailableError extends ApiError {
  readonly code = 'ORG_UNAVAILABLE';
  constructor() {
    super(503, ORG_UNAVAILABLE_MESSAGE);
    this.name = 'OrgUnavailableError';
  }
}
