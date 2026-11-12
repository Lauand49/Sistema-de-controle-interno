'use client';

import React, { useEffect } from 'react';
import { RefreshCw, AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/Button';

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('App Error:', error);
  }, [error]);

  return (
    <div role="alert" className="min-h-screen flex flex-col items-center justify-center bg-surface text-fg p-6 text-center">
      <div className="space-y-4 max-w-md bg-surface-raised border border-border rounded-3xl p-8 shadow-overlay">
        <div className="w-12 h-12 rounded-card bg-danger-subtle border border-danger/30 text-danger-soft flex items-center justify-center mx-auto">
          <AlertTriangle className="w-6 h-6" aria-hidden="true" />
        </div>
        <h2 className="text-lg font-semibold text-fg">Ocorreu um erro inesperado</h2>
        <p className="text-xs text-fg-muted leading-relaxed">
          {error?.message || 'Houve uma falha temporária ao carregar a página.'}
        </p>
        <Button icon={RefreshCw} onClick={() => reset()}>
          Tentar novamente
        </Button>
      </div>
    </div>
  );
}
