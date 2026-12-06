'use client';

import React, { useState } from 'react';
import { ClipboardList, UserMinus, UserPlus, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/Display';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Field } from '@/components/ui/Field';
import { Input, Select } from '@/components/ui/Input';
import { teamApi, teamErrorMessage } from '@/components/team/teamApi';
import { canDelegateManager, canManageManagers, canRevokeDelegation, type Person } from '@/lib/permissions';
import { actingLabel } from '@/lib/org/labels';

export interface UnitSummary {
  id: string;
  code: string;
  name: string;
  type: 'DEPARTAMENTO' | 'SETOR';
  manager: { id: string; name: string; avatar: string | null } | null;
  memberCount: number;
  /** `null`/ausente: hierarquia não lida agora. */
  vacant?: boolean | null;
  acting?: { id: string; name: string; capacity: 'COVERAGE' | 'DELEGATION' }[];
  delegation?: { id: string; grantedById: string; grantedAt: string; delegate: { id: string; name: string } } | null;
  eligibleDelegates?: { id: string; name: string; avatar: string | null }[];
}

/**
 * Departamentos e setores com vacância e delegação.
 * As permissões aqui só orientam a interface; o servidor revalida cada ação (D-38).
 */
export function UnitsPanel({
  units,
  actor,
  onChanged,
}: {
  units: UnitSummary[];
  actor: Person | null;
  onChanged: () => void | Promise<void>;
}) {
  const [delegating, setDelegating] = useState<UnitSummary | null>(null);
  const [delegateId, setDelegateId] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const anyAppointable = units.some((u) => canManageManagers(actor, u.code));

  const run = async (fn: () => Promise<unknown>, okMessage: string): Promise<boolean> => {
    setBusy(true);
    setNotice(null);
    try {
      await fn();
      toast.success(okMessage);
      await onChanged();
      return true;
    } catch (err) {
      const message = teamErrorMessage(err);
      setNotice(message);
      toast.error(message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const openDelegate = (u: UnitSummary) => {
    setDelegating(u);
    setDelegateId(u.eligibleDelegates?.[0]?.id ?? '');
    setReason('');
  };

  const submitDelegate = async () => {
    if (!delegating || !delegateId) return;
    const unit = delegating;
    const ok = await run(() => teamApi.grantDelegation(unit.code, delegateId, reason), `Gerência de ${unit.name} delegada.`);
    if (ok) setDelegating(null);
  };

  const revoke = async (u: UnitSummary) => {
    if (!window.confirm(`Revogar a delegação da gerência de ${u.name}?`)) return;
    await run(() => teamApi.revokeDelegation(u.code), 'Delegação revogada.');
  };

  return (
    <section aria-label="Departamentos e setores" className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      {notice && !delegating && (
        <div
          role="alert"
          className="lg:col-span-2 flex items-start gap-2 rounded-card border border-warning/40 bg-warning-subtle p-3 text-xs text-warning-soft"
        >
          <TriangleAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{notice}</span>
        </div>
      )}
      {(['DEPARTAMENTO', 'SETOR'] as const).map((type) => (
        <div key={type} className="space-y-3">
          <h2 className="text-sm font-semibold text-fg flex items-center gap-2">
            <ClipboardList className="w-4 h-4 text-primary-soft" aria-hidden="true" />
            {type === 'DEPARTAMENTO' ? 'Departamentos' : 'Setores'}
          </h2>
          <ul className="space-y-2">
            {units
              .filter((u) => u.type === type)
              .map((u) => {
                const noManager = !u.manager && u.vacant !== false;
                const canDelegate = noManager && !u.delegation && canDelegateManager(actor, u.code);
                const canRevoke = !!u.delegation && canRevokeDelegation(actor, u.delegation);
                return (
                  <li
                    key={u.code}
                    data-unit={u.code}
                    className="flex flex-col gap-3 p-4 rounded-card bg-surface-raised/60 border border-border"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-semibold text-sm text-fg">{u.name}</p>
                        <p className="text-[11px] text-fg-muted">{u.memberCount} membro(s) ativo(s)</p>
                      </div>
                      <div className="text-right">
                        <p className="text-[11px] uppercase font-semibold text-fg-muted">Gerente</p>
                        {u.manager ? (
                          <p className="text-xs font-semibold text-primary-soft">{u.manager.name}</p>
                        ) : (
                          <Badge tone="warning" icon={TriangleAlert}>
                            Sem gerente
                          </Badge>
                        )}
                      </div>
                    </div>

                    {noManager && (u.acting?.length ?? 0) > 0 && (
                      <ul aria-label={`Em exercício em ${u.name}`} className="space-y-1 border-t border-border pt-2">
                        {u.acting!.map((a) => (
                          <li key={`${a.capacity}-${a.id}`} className="text-[11px] text-fg-muted">
                            <span className="font-semibold text-fg">{a.name}</span>
                            {' · '}
                            {actingLabel(a.capacity)}
                          </li>
                        ))}
                      </ul>
                    )}

                    {u.delegation && (
                      <p className="text-[11px] text-fg-muted">
                        Delegado a <span className="font-semibold text-fg">{u.delegation.delegate.name}</span> desde{' '}
                        {new Date(u.delegation.grantedAt).toLocaleDateString('pt-BR')}.
                      </p>
                    )}

                    {noManager && canManageManagers(actor, u.code) && (
                      <p className="text-[11px] text-fg-muted">
                        Para nomear o gerente, abra um membro da unidade na aba Membros.
                      </p>
                    )}

                    {(canDelegate || canRevoke) && (
                      <div className="flex flex-wrap gap-2">
                        {canDelegate && (
                          <Button size="sm" variant="secondary" icon={UserPlus} disabled={busy} onClick={() => openDelegate(u)}>
                            Delegar
                          </Button>
                        )}
                        {canRevoke && (
                          <Button size="sm" variant="danger" icon={UserMinus} disabled={busy} onClick={() => revoke(u)}>
                            Revogar delegação
                          </Button>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
          </ul>
        </div>
      ))}
      {anyAppointable && (
        <p className="lg:col-span-2 text-[11px] text-fg-muted">
          Para nomear gerentes ou mover pessoas entre setores, abra o membro na aba Membros (ícone de engrenagem).
        </p>
      )}

      {delegating && (
        <Modal
          onClose={() => setDelegating(null)}
          title={`Delegar a gerência de ${delegating.name}`}
          description="A delegação é temporária e vale enquanto a unidade estiver sem gerente."
          footer={
            <>
              <Button variant="secondary" onClick={() => setDelegating(null)}>
                Cancelar
              </Button>
              <Button loading={busy} disabled={!delegateId} onClick={submitDelegate}>
                Confirmar delegação
              </Button>
            </>
          }
        >
          {notice && (
            <p role="alert" className="mb-3 flex items-start gap-2 rounded-control border border-warning/40 bg-warning-subtle p-2 text-xs text-warning-soft">
              <TriangleAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{notice}</span>
            </p>
          )}
          {(delegating.eligibleDelegates?.length ?? 0) === 0 ? (
            <p className="text-sm text-fg-muted">Não há assessores ativos desta unidade disponíveis para receber a delegação.</p>
          ) : (
            <div className="space-y-4">
              <Field label="Assessor da unidade" required>
                <Select value={delegateId} onChange={(e) => setDelegateId(e.target.value)}>
                  {delegating.eligibleDelegates!.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Motivo" hint="Opcional. Fica registrado na auditoria.">
                <Input value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />
              </Field>
            </div>
          )}
        </Modal>
      )}
    </section>
  );
}
