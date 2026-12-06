import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/api';
import { listInbox, parseInboxLimit } from '@/lib/execucao/inbox';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Notificações da própria pessoa (mais recentes primeiro) e a contagem de não lidas. */
export const GET = withAuth(async (req, { actor }) => {
  const url = new URL(req.url);
  const data = await listInbox(actor.id, {
    unreadOnly: url.searchParams.get('unread') === 'true',
    limit: parseInboxLimit(url.searchParams.get('limit')),
  });
  return NextResponse.json(data);
});
