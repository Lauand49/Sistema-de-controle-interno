/**
 * Utilitários das rotas de API: sessão obrigatória, carregamento do ator a partir do
 * banco em toda requisição e tratamento padronizado de erros.
 */
import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { ZodError } from 'zod';
import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { findUserDTO } from '@/lib/users';
import type { User as Actor } from '@/types';
import { ApiError, forbidden } from '@/lib/api-error';
import { OrgUnavailableError } from '@/lib/org/errors';
import { loadActorOrgForUnits, type OrgDb } from '@/lib/org/load';
import type { PersonOrg } from '@/lib/org/types';

export type { Actor };
export { ApiError, forbidden, notFound, badRequest } from '@/lib/api-error';

/** Lança 403 se a condição for falsa. */
export function assert(condition: unknown, message?: string): asserts condition {
  if (!condition) throw forbidden(message);
}

/**
 * Usuário da sessão atual, lido do banco (status e vínculos sempre atualizados). Só dados básicos:
 * sem `org`. Ações que dependem da hierarquia usam `loadActorOrgForUnits` (lib/org/load.ts).
 */
export async function getActor(): Promise<Actor | null> {
  const session = await auth();
  const uid = session?.user?.id;
  if (!uid) return null;
  return findUserDTO(uid);
}

/**
 * Enriquece o ator com a hierarquia (gerência oficial, cobertura e delegação) RESTRITA às unidades
 * da ação protegida. Chame logo antes de `canViewUnit`/`canEditUnit`/qualquer permissão de gerência,
 * quando a unidade já é conhecida (do funil/card carregado ou informada no POST).
 *
 * Regras de uso:
 *  - Use SOMENTE na ação protegida, com o valor devolvido apenas nessa requisição. Nunca guarde o
 *    resultado em variável de módulo, sessão ou cache: uma delegação revogada deve deixar de valer
 *    na leitura seguinte.
 *  - Falha fechado: qualquer erro de leitura lança `OrgUnavailableError` (vira 503 em `errorResponse`),
 *    para todos os perfis. Nunca devolve ator sem `org` em silêncio.
 *  - Passe `opts.db` com o `tx` para ler no mesmo ponto em que a ação grava.
 *  - Carga ampla (todas as unidades) só quando a ação realmente avalia todas elas; documente no chamador.
 */
export async function withUnitOrg<A extends Actor>(
  actor: A,
  unitCodes: readonly string[],
  opts: { db?: OrgDb; projectAuthority?: boolean } = {},
): Promise<A & { org: PersonOrg }> {
  const { db = prisma, ...scope } = opts;
  return loadActorOrgForUnits(db, actor, unitCodes, scope);
}

export function errorResponse(error: unknown) {
  if (error instanceof OrgUnavailableError) {
    // Hierarquia indisponível: 503 temporário, corpo só { error } (sem detalhe técnico).
    return NextResponse.json({ error: error.message }, { status: 503 });
  }
  if (error instanceof ApiError) {
    return NextResponse.json({ error: error.message, ...error.extra }, { status: error.status });
  }
  if (error instanceof ZodError) {
    // Regras com contrato estável marcam a issue com `params: { code }` (ex.: INVALID_PROJECT_PLAN); o campo `error` continua em texto.
    const params = (error.errors[0] as { params?: { code?: unknown } } | undefined)?.params;
    const code = typeof params?.code === 'string' ? params.code : undefined;
    return NextResponse.json(
      { error: error.errors[0]?.message || 'Dados inválidos.', ...(code ? { code } : {}), details: error.errors },
      { status: 400 }
    );
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2025') {
      return NextResponse.json({ error: 'Registro não encontrado.' }, { status: 404 });
    }
    if (error.code === 'P2034') {
      // Transação Serializable abortada por escrita simultânea (ex.: duas Movimentações do mesmo Card, Req. 3.5).
      return NextResponse.json({ error: 'Outra pessoa alterou estes dados ao mesmo tempo. Atualize e tente novamente.', code: 'CONCURRENT_MODIFICATION' }, { status: 409 });
    }
    if (error.code === 'P2002') {
      return NextResponse.json({ error: 'Registro duplicado ou conflito de unicidade.' }, { status: 409 });
    }
  }
  if (error instanceof SyntaxError) {
    return NextResponse.json({ error: 'Corpo da requisição inválido.' }, { status: 400 });
  }
  console.error('[api] erro inesperado:', error);
  return NextResponse.json({ error: 'Erro interno do servidor.' }, { status: 500 });
}

type RouteContext<P> = { params: P };
type Handler<P> = (req: Request, ctx: { params: P; actor: Actor }) => Promise<Response>;

/**
 * Envolve uma rota exigindo sessão e conta ATIVA.
 * `allowInactive` permite que PENDENTE acesse (ex.: /api/me).
 */
export function withAuth<P = Record<string, never>>(
  handler: Handler<P>,
  opts: { allowInactive?: boolean } = {}
) {
  return async (req: Request, ctx: RouteContext<P>) => {
    try {
      const actor = await getActor();
      if (!actor) throw new ApiError(401, 'Não autenticado.');
      if (actor.status !== 'ATIVO' && !opts.allowInactive) {
        throw new ApiError(
          403,
          actor.status === 'PENDENTE'
            ? 'Sua conta aguarda aprovação de um gerente.'
            : 'Sua conta está desativada.'
        );
      }
      return await handler(req, { params: ctx?.params, actor });
    } catch (error) {
      return errorResponse(error);
    }
  };
}
