/**
 * Configuração de execução das rotas comerciais da Etapa 10 (tarefas 7.1 a 7.8, 7.10, 7.24 e 7.26): como as demais rotas
 * de execução e de leads, usam o runtime Node.js (Buffer, Prisma) e nunca são servidas do cache (`force-dynamic`), e
 * todas passam por `withAuth`.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROTAS = [
  'app/api/cards/[id]/move/route.ts',
  'app/api/cards/[id]/attachment/[purpose]/route.ts',
  'app/api/cards/[id]/attachment/extract/route.ts',
  'app/api/cards/[id]/project-plan/route.ts',
  'app/api/cards/[id]/value-adjustment/route.ts',
  'app/api/cards/[id]/reopen/route.ts',
  'app/api/cards/[id]/cancel/route.ts',
  'app/api/cards/[id]/commercial/route.ts',
  'app/api/cards/[id]/meetings/route.ts',
  'app/api/cards/[id]/meetings/[meetingId]/route.ts',
  'app/api/cards/[id]/meetings/[meetingId]/hide/route.ts',
  'app/api/pipes/route.ts',
  'app/api/pipes/[id]/phases/[phaseId]/stage-type/route.ts',
];

describe.each(ROTAS)('%s', (rota) => {
  const fonte = readFileSync(path.join(process.cwd(), rota), 'utf8');
  it("declara runtime 'nodejs' e dynamic 'force-dynamic'", () => {
    expect(fonte).toMatch(/^export const runtime = 'nodejs';$/m);
    expect(fonte).toMatch(/^export const dynamic = 'force-dynamic';$/m);
  });
  it('todo método HTTP exportado é envolvido por withAuth (sessão obrigatória)', () => {
    const metodos = [...fonte.matchAll(/^export const (GET|POST|PATCH|PUT|DELETE) = (\w+)/gm)];
    expect(metodos.length).toBeGreaterThan(0);
    for (const [, , envoltorio] of metodos) expect(envoltorio).toBe('withAuth');
  });
});
