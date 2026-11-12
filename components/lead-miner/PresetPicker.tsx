'use client';
/**
 * Escolha de Preset (Req. 10.2): marca exatamente os nichos do preset; o usuário pode ajustar
 * nichos individuais em seguida no `NicheChecklist`.
 */
import React from 'react';
import { Layers } from 'lucide-react';
import type { PresetId } from '@/lib/leads/config';
import { PRESET_OPTIONS, presetNiches } from './mining-form-helpers';

export interface PresetPickerProps {
  /** Preset que coincide com a seleção atual (null = seleção personalizada). */
  active: PresetId | null;
  onPick: (preset: PresetId) => void;
  disabled?: boolean;
}

export const PresetPicker: React.FC<PresetPickerProps> = ({ active, onPick, disabled = false }) => (
  <fieldset className="space-y-2">
    <legend className="flex items-center gap-1.5 text-sm font-semibold text-fg">
      <Layers className="h-4 w-4 text-primary-soft" aria-hidden="true" />
      Preset
    </legend>
    <div className="flex flex-wrap gap-2">
      {PRESET_OPTIONS.map((opt) => {
        const pressed = active === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            disabled={disabled}
            aria-pressed={pressed}
            onClick={() => onPick(opt.id)}
            title={opt.description}
            className={`rounded-control border px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:cursor-not-allowed disabled:opacity-50 ${
              pressed
                ? 'border-primary/40 bg-primary-subtle text-primary-soft'
                : 'border-border-strong bg-surface-raised text-fg-muted hover:border-primary/40 hover:text-fg'
            }`}
          >
            {opt.label}
            <span className="ml-1 font-normal text-fg-muted">({presetNiches(opt.id).length})</span>
          </button>
        );
      })}
    </div>
    <p className="text-xs text-fg-muted">
      {active ? 'Os nichos do preset foram marcados; ajuste-os abaixo se quiser.' : 'Seleção personalizada de nichos.'}
    </p>
  </fieldset>
);

export default PresetPicker;
