import { NextResponse } from 'next/server';
import { withAuth, notFound } from '@/lib/api';
import { markNotificationRead } from '@/lib/execucao/inbox';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Marca como lida uma notificação da própria pessoa; de outra pessoa responde 404. */
export const PATCH = withAuth<{ id: string }>(async (_req, { params, actor }) => {
  const ok = await markNotificationRead(actor.id, params.id);
  if (!ok) throw notFound('Notificação não encontrada.');
  return NextResponse.json({ ok: true });
});
