/** O serviço das rotas de etapa recebe as portas comerciais reais (não leitores que lançam erro). */
import { describe, expect, it, vi } from 'vitest';

const captured = vi.hoisted(() => ({ ports: null as null | Record<string, unknown> }));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/prisma', () => ({ prisma: {} }));
vi.mock('@/lib/execucao/service', async (orig) => {
  const real = await orig<typeof import('@/lib/execucao/service')>();
  return {
    ...real,
    createDefaultDeps: (ports: Record<string, unknown>) => {
      captured.ports = ports;
      return real.createDefaultDeps(ports as never);
    },
  };
});

import { stageService } from '@/app/api/projects/[id]/stages/_service';
import { commercialCardValueReader, commercialProposalPdfReader } from '@/lib/commercial/execucao-ports';

describe('stageService', () => {
  it('usa commercialCardValueReader e commercialProposalPdfReader', () => {
    stageService();
    expect(captured.ports?.values).toBe(commercialCardValueReader);
    expect(captured.ports?.proposalPdfs).toBe(commercialProposalPdfReader);
  });
});
