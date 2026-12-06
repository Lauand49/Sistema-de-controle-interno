'use client';

import React from 'react';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="pt-BR">
      <body className="bg-surface text-fg flex items-center justify-center min-h-screen p-6">
        <div className="max-w-md w-full bg-surface-raised border border-border rounded-3xl p-8 text-center space-y-4 shadow-overlay">
          <h2 className="text-xl font-semibold text-fg">Falha Global na Aplicação</h2>
          <p className="text-xs text-fg-muted">
            {error?.message || 'Ocorreu um erro crítico ao renderizar o layout.'}
          </p>
          <button
            onClick={() => reset()}
            className="min-h-10 px-5 py-2 text-sm font-semibold text-primary-foreground bg-primary hover:bg-primary-hover rounded-control transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
          >
            Recarregar Aplicação
          </button>
        </div>
      </body>
    </html>
  );
}
