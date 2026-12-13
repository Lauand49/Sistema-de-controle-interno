'use client';
import { useCallback, useEffect, useState } from 'react';
import type { NavUnit } from '@/lib/navigation/config';

export type NavUnitsStatus = 'loading' | 'ready' | 'error';

/** Aceita só o formato esperado de `/api/units`; `null` = resposta inválida (conta como falha). */
export function parseUnits(data: unknown): NavUnit[] | null {
  if (!Array.isArray(data)) return null;
  return data
    .filter((u): u is NavUnit => !!u && typeof u.code === 'string' && typeof u.name === 'string' && (u.type === 'DEPARTAMENTO' || u.type === 'SETOR'))
    .map((u) => ({ code: u.code, name: u.name, type: u.type }));
}

/**
 * Carrega as unidades que alimentam a navegação. Distingue lista vazia válida (`ready`, sem unidades)
 * de falha (`error`); `retry` repete a consulta.
 */
export function useNavUnits(profileId: string | undefined) {
  const [units, setUnits] = useState<NavUnit[]>([]);
  const [status, setStatus] = useState<NavUnitsStatus>('loading');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!profileId) return;
    let cancelled = false;
    setStatus('loading');
    fetch('/api/units')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((d) => {
        if (cancelled) return;
        const parsed = parseUnits(d);
        if (parsed === null) {
          setStatus('error');
          return;
        }
        setUnits(parsed);
        setStatus('ready');
      })
      .catch(() => {
        if (!cancelled) setStatus('error');
      });
    return () => {
      cancelled = true;
    };
  }, [profileId, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { units, status, failed: status === 'error', retry };
}
