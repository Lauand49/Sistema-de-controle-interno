'use client';

import Link from 'next/link';
import { ArrowLeft, Home } from 'lucide-react';

export default function NotFound() {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-surface text-fg p-6 text-center">
      <div className="space-y-4 max-w-md">
        <div className="text-6xl font-semibold text-primary-soft">404</div>
        <h2 className="text-xl font-semibold text-fg">Página não encontrada</h2>
        <p className="text-xs text-fg-muted">
          O endereço que você tentou acessar não existe ou foi movido.
        </p>
        <div className="pt-2 flex items-center justify-center gap-3">
          <Link
            href="/"
            className="min-h-10 px-4 rounded-control from-primary-from to-primary-to hover:brightness-110 text-fg text-sm font-semibold transition-all inline-flex items-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
          >
            <Home className="w-4 h-4" aria-hidden="true" /> Ir para o Início
          </Link>
        </div>
      </div>
    </div>
  );
}
