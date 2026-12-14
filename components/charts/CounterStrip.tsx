'use client';
import React from 'react';
import Link from 'next/link';
import { FOCUS, fmtInt } from './chart-kit';

export interface CounterItem {
  key: string;
  label: string;
  value: number;
  danger?: boolean;
  href?: string;
  onSelect?: () => void;
  /** Faixa aberta no detalhe (`aria-pressed`, só em botão). */
  selected?: boolean;
}

/** Faixa de contadores na ordem recebida (sem minibarras); cada um pode ser link ou botão. */
export function CounterStrip({ items, ariaLabel }: { items: readonly CounterItem[]; ariaLabel: string }) {
  return (
    <ul aria-label={ariaLabel} className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
      {items.map((it) => {
        const body = (
          <>
            <span className={`block text-2xl font-semibold tabular-nums ${it.danger && it.value > 0 ? 'text-danger-soft' : 'text-fg'}`}>{fmtInt(it.value)}</span>
            <span className="block text-sm text-fg-muted">{it.label}</span>
          </>
        );
        const cls = `block h-full w-full rounded-control border border-border px-3 py-2 text-left`;
        return (
          <li key={it.key}>
            {it.href ? (
              <Link href={it.href} className={`${cls} hover:bg-surface-hover ${FOCUS}`}>
                {body}
              </Link>
            ) : it.onSelect ? (
              <button type="button" aria-pressed={it.selected ?? false} onClick={it.onSelect} className={`${cls} hover:bg-surface-hover aria-pressed:bg-primary-subtle ${FOCUS}`}>
                {body}
              </button>
            ) : (
              <div className={cls}>{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
