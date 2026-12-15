'use client';
import React from 'react';
import { FilterX, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import type { FilterChip } from '@/lib/paineis/filter-chips';
import type { FilterKey } from '@/lib/paineis/query-edit';
/**
 * Chips dos filtros ativos, cada um com "remover", e o botão "Limpar filtros" (só aparece com filtro ativo).
 * Sem filtro ativo mostra uma linha discreta dizendo isso, para o estado ser sempre legível em texto.
 */
export function ActiveFilters({
  chips,
  onRemove,
  onClear,
}: {
  chips: readonly FilterChip[];
  onRemove: (key: FilterKey) => void;
  onClear: () => void;
}) {
  if (chips.length === 0) {
    return <p className="text-xs text-fg-muted">Nenhum filtro ativo.</p>;
  }
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filtros ativos">
      <ul className="flex flex-wrap items-center gap-2">
        {chips.map((chip) => (
          <li key={chip.key}>
            <span className="inline-flex min-h-8 items-center gap-1 rounded-full border border-primary/40 bg-primary-subtle py-0.5 pl-3 pr-1 text-xs text-primary-soft">
              <span className="font-medium">{chip.name}:</span>
              <span className="max-w-[12rem] truncate" title={chip.value}>
                {chip.value}
              </span>
              <button
                type="button"
                onClick={() => onRemove(chip.key)}
                aria-label={`Remover filtro ${chip.name}: ${chip.value}`}
                className="inline-flex h-7 w-7 items-center justify-center rounded-full hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </span>
          </li>
        ))}
      </ul>
      <Button variant="ghost" size="sm" icon={FilterX} onClick={onClear}>
        Limpar filtros
      </Button>
    </div>
  );
}
