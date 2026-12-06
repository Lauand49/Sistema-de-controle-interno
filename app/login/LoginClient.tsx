'use client';

import React, { useEffect, useState } from 'react';
import { signIn } from 'next-auth/react';
import { AlertTriangle, ArrowRight, Code2, LogIn, ShieldCheck } from 'lucide-react';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { ThemeSelector } from '@/components/ui/ThemeSelector';

interface Props {
  callbackUrl: string;
  error: string | null;
  domain: string;
  devLoginEnabled: boolean;
  googleConfigured: boolean;
}

interface DevUser {
  email: string;
  name: string;
  title: string;
  status: string;
  avatar?: string | null;
}

const ERROR_MESSAGES: Record<string, string> = {
  Dominio: 'Use uma conta Google do Workspace da SciTec jr.',
  EmailNaoVerificado: 'O e-mail da conta Google não está verificado.',
  ContaDesativada: 'Sua conta foi desativada. Fale com o seu gerente ou com a Presidência.',
  AccessDenied: 'Acesso negado para esta conta.',
  CredentialsSignin: 'Não foi possível entrar com este e-mail.',
  Configuration: 'O login não está configurado corretamente no servidor.',
};

export function LoginClient({ callbackUrl, error, domain, devLoginEnabled, googleConfigured }: Props) {
  const [submitting, setSubmitting] = useState(false);
  const [devEmail, setDevEmail] = useState('');
  const [devUsers, setDevUsers] = useState<DevUser[]>([]);

  useEffect(() => {
    if (!devLoginEnabled) return;
    fetch('/api/dev/users')
      .then((r) => (r.ok ? r.json() : []))
      .then(setDevUsers)
      .catch(() => setDevUsers([]));
  }, [devLoginEnabled]);

  const errorMessage = error ? ERROR_MESSAGES[error] || 'Não foi possível entrar. Tente novamente.' : null;

  const handleGoogle = async () => {
    setSubmitting(true);
    await signIn('google', { callbackUrl });
  };

  const handleDevLogin = async (email: string) => {
    if (!email.trim()) return;
    setSubmitting(true);
    await signIn('dev-login', { email: email.trim().toLowerCase(), callbackUrl });
  };

  return (
    <main className="min-h-screen flex flex-col items-center justify-center bg-surface text-fg p-6">

      <div className="relative z-10 w-full max-w-md space-y-6">
        <div className="text-center space-y-3">
          <div className="flex items-center justify-center gap-3 pt-2">
            <div className="w-12 h-12 rounded-card bg-surface-raised border border-border p-2 flex items-center justify-center shadow-card">
              <img src="/brand/scitec-icon.png" alt="" className="w-full h-full object-contain" />
            </div>
            <h1 className="text-3xl font-semibold tracking-tight text-fg">SciTec jr.</h1>
          </div>
          <p className="text-sm text-fg-muted">
            Entre com a sua conta <span className="font-semibold text-fg">@{domain}</span>.
          </p>
        </div>

        {errorMessage && (
          <div role="alert" className="flex items-start gap-2 p-3 rounded-card border border-danger/30 bg-danger-subtle text-danger-soft text-xs">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{errorMessage}</span>
          </div>
        )}

        <div className="rounded-card border border-border bg-surface-raised p-6 space-y-4 shadow-card">
          <Button size="md" type="button" onClick={handleGoogle} disabled={submitting || !googleConfigured} className="w-full">
            <LogIn className="w-4 h-4" aria-hidden="true" /> Entrar com Google
          </Button>
          {!googleConfigured && (
            <p className="text-[11px] text-warning-soft text-center">
              Login Google ainda não configurado (AUTH_GOOGLE_ID / AUTH_GOOGLE_SECRET).
            </p>
          )}
          <p className="flex items-center justify-center gap-1.5 text-[11px] text-fg-muted">
            <ShieldCheck className="w-3.5 h-3.5 text-success-soft" aria-hidden="true" />
            Novos acessos ficam pendentes até a aprovação de um gerente.
          </p>
        </div>

        <ThemeSelector className="mx-auto max-w-xs" />
        {devLoginEnabled && (
          <section
            aria-labelledby="dev-login-title"
            className="rounded-card border border-warning/30 bg-warning-subtle p-5 space-y-4"
          >
            <div className="flex items-center gap-2">
              <Code2 className="w-4 h-4 text-warning-soft" aria-hidden="true" />
              <h2 id="dev-login-title" className="text-sm font-semibold text-warning-soft">
                Login de desenvolvimento
              </h2>
            </div>
            <p className="text-[11px] text-warning-soft">
              Disponível apenas com NODE_ENV=development e DEV_LOGIN=true. Qualquer e-mail @{domain} entra
              sem senha.
            </p>

            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                handleDevLogin(devEmail);
              }}
            >
              <label htmlFor="dev-email" className="sr-only">
                E-mail
              </label>
              <Input
                id="dev-email"
                type="email"
                required
                placeholder={`nome@${domain}`}
                value={devEmail}
                onChange={(e) => setDevEmail(e.target.value)}
                className="flex-1 placeholder:text-fg-muted"
              />
              <button
                type="submit"
                disabled={submitting}
                className="px-3 py-2 text-xs font-semibold rounded-control min-h-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus bg-warning hover:bg-warning/90 text-primary-foreground disabled:opacity-50"
              >
                Entrar
              </button>
            </form>

            {devUsers.length > 0 && (
              <ul className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
                {devUsers.map((u) => (
                  <li key={u.email}>
                    <button
                      type="button"
                      onClick={() => handleDevLogin(u.email)}
                      disabled={submitting}
                      className="w-full text-left px-3 py-2 rounded-control min-h-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus border border-border bg-surface-raised/70 hover:border-warning/40 flex items-center justify-between gap-2 disabled:opacity-50"
                    >
                      <span className="min-w-0">
                        <span className="block text-xs font-semibold text-fg truncate">{u.name}</span>
                        <span className="block text-[11px] text-fg-muted truncate">
                          {u.status === 'ATIVO' ? u.title : u.status} • {u.email}
                        </span>
                      </span>
                      <ArrowRight className="w-3.5 h-3.5 text-warning-soft shrink-0" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </div>
    </main>
  );
}
