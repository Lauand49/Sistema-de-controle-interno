'use client';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Bell, Check, MailWarning } from 'lucide-react';
import { Drawer } from '@/components/ui/Drawer';
import { Button } from '@/components/ui/Button';
import { Badge, EmptyState, ErrorState, LoadingState } from '@/components/ui/Display';

/**
 * Notificação como a API devolve (`GET /api/notifications`). `emailStatus` é opcional de propósito: o DTO atual
 * não o expõe. Se o servidor passar a enviá-lo apenas a quem tem permissão sobre o projeto, a falha aparece aqui.
 */
export interface NotificationItem {
  id: string;
  type: string;
  title: string;
  body: string | null;
  projectId: string | null;
  readAt: string | null;
  createdAt: string;
  emailStatus?: string | null;
}

interface Inbox {
  notifications: NotificationItem[];
  unreadCount: number;
}

const POLL_MS = 60_000;

function parseInbox(data: unknown): Inbox | null {
  if (!data || typeof data !== 'object') return null;
  const d = data as { notifications?: unknown; unreadCount?: unknown };
  if (!Array.isArray(d.notifications) || typeof d.unreadCount !== 'number') return null;
  return { notifications: d.notifications as NotificationItem[], unreadCount: d.unreadCount };
}

function formatWhen(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' });
}

/** Sino com contagem de não lidas e painel lateral com a Caixa de notificações da própria pessoa. */
export const NotificationsDrawer: React.FC = () => {
  const [open, setOpen] = useState(false);
  const [inbox, setInbox] = useState<Inbox | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [markError, setMarkError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const load = useCallback(async (showSpinner: boolean) => {
    if (showSpinner) setLoading(true);
    try {
      const res = await fetch('/api/notifications');
      if (!res.ok) throw new Error(String(res.status));
      const parsed = parseInbox(await res.json());
      if (!parsed) throw new Error('formato');
      if (alive.current) {
        setInbox(parsed);
        setFailed(false);
      }
    } catch {
      if (alive.current) setFailed(true);
    } finally {
      if (alive.current && showSpinner) setLoading(false);
    }
  }, []);

  // Contagem do sino: ao montar e a cada minuto.
  useEffect(() => {
    void load(false);
    const t = setInterval(() => void load(false), POLL_MS);
    return () => clearInterval(t);
  }, [load]);

  const openDrawer = () => {
    setMarkError(null);
    setOpen(true);
    void load(true);
  };

  const markRead = async (id: string) => {
    setBusyId(id);
    setMarkError(null);
    try {
      const res = await fetch(`/api/notifications/${encodeURIComponent(id)}/read`, { method: 'PATCH' });
      if (!res.ok) throw new Error(String(res.status));
      if (!alive.current) return;
      setInbox((cur) => {
        if (!cur) return cur;
        const wasUnread = cur.notifications.some((n) => n.id === id && !n.readAt);
        return {
          notifications: cur.notifications.map((n) => (n.id === id && !n.readAt ? { ...n, readAt: new Date().toISOString() } : n)),
          unreadCount: wasUnread ? Math.max(0, cur.unreadCount - 1) : cur.unreadCount,
        };
      });
    } catch {
      if (alive.current) setMarkError('Não foi possível marcar a notificação como lida. Tente novamente.');
    } finally {
      if (alive.current) setBusyId(null);
    }
  };

  const unread = inbox?.unreadCount ?? 0;
  const label = unread > 0 ? `Notificações, ${unread} não ${unread === 1 ? 'lida' : 'lidas'}` : 'Notificações, nenhuma não lida';

  return (
    <>
      <button
        type="button"
        onClick={openDrawer}
        aria-label={label}
        title="Notificações"
        aria-haspopup="dialog"
        aria-expanded={open}
        className="relative min-w-10 min-h-10 inline-flex items-center justify-center rounded-control text-fg-muted hover:text-fg bg-surface-raised hover:bg-surface-hover border border-border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
      >
        <Bell className="w-4 h-4" aria-hidden="true" />
        {unread > 0 && (
          <span
            aria-hidden="true"
            className="absolute -top-1.5 -right-1.5 min-w-[1.125rem] h-[1.125rem] px-1 rounded-full bg-primary text-primary-foreground text-[11px] font-semibold leading-[1.125rem] text-center"
          >
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>

      {open && (
        <Drawer
          onClose={() => setOpen(false)}
          title="Notificações"
          description={unread > 0 ? `${unread} ${unread === 1 ? 'não lida' : 'não lidas'}` : 'Tudo em dia'}
          icon={<Bell className="w-5 h-5 text-primary-soft shrink-0" aria-hidden="true" />}
        >
          <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-3">
            {markError && (
              <p role="alert" className="rounded-control border border-danger/40 bg-danger-subtle px-3 py-2 text-xs text-fg">
                {markError}
              </p>
            )}
            {loading && !inbox ? (
              <LoadingState label="Carregando notificações…" />
            ) : failed && !inbox ? (
              <ErrorState
                title="Não foi possível carregar as notificações"
                description="Verifique a conexão e tente novamente."
                action={
                  <Button size="sm" variant="secondary" onClick={() => void load(true)}>
                    Tentar de novo
                  </Button>
                }
              />
            ) : inbox && inbox.notifications.length === 0 ? (
              <EmptyState icon={Bell} title="Nenhuma notificação" description="Quando algo acontecer nos seus projetos, aparece aqui." />
            ) : (
              <ul className="space-y-2" aria-label="Lista de notificações">
                {inbox?.notifications.map((n) => (
                  <li key={n.id} className="rounded-card border border-border bg-surface-raised p-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-fg break-words">{n.title}</p>
                        {n.body && <p className="text-xs text-fg-muted mt-0.5 break-words">{n.body}</p>}
                        <p className="text-[11px] text-fg-muted mt-1">{formatWhen(n.createdAt)}</p>
                      </div>
                      {!n.readAt && <Badge tone="primary">Nova</Badge>}
                    </div>
                    {n.emailStatus === 'FALHOU' && (
                      <p role="alert" className="mt-2 flex items-center gap-1.5 text-xs text-warning-soft">
                        <MailWarning className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        Falha no envio do e-mail desta notificação.
                      </p>
                    )}
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      {n.projectId && (
                        <Link
                          href={`/projetos/${encodeURIComponent(n.projectId)}`}
                          onClick={() => setOpen(false)}
                          className="inline-flex items-center min-h-10 px-2 text-xs font-semibold text-primary-soft hover:underline rounded-control focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                        >
                          Abrir projeto
                        </Link>
                      )}
                      {!n.readAt && (
                        <Button size="sm" variant="secondary" disabled={busyId === n.id} onClick={() => void markRead(n.id)} aria-label={`Marcar como lida: ${n.title}`}>
                          <Check className="w-3.5 h-3.5" aria-hidden="true" />
                          Marcar como lida
                        </Button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Drawer>
      )}
    </>
  );
};
