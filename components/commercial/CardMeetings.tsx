'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarClock, Check, Download, EyeOff, FileUp, Lock, Plus, Save, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/Button';
import { Input, Select, Textarea } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { COMMERCIAL_CONFIG } from '@/lib/commercial/config';
import { instantToLocalMeetingDateTime, meetingWindow } from '@/lib/commercial/meetings';
import type { StageType } from '@/lib/stage-type';

type MeetingType = 'RD' | 'RP';
type MeetingAction = 'scheduled' | 'held';
type Meeting = { id: string; type: MeetingType; scheduledAt: string | null; heldAt: string | null; notes: string | null; document: { fileName: string } | null; /** D-71: reunião de uma negociação já encerrada (só pode ser ocultada). */ roundEnded?: boolean };

const MAX_FILE_BYTES = COMMERCIAL_CONFIG.attachments.maxFileBytes;
const DOCUMENT_MIME_TYPES: readonly string[] = COMMERCIAL_CONFIG.attachments.diagnosticMimeTypes;
const ACTION_LABEL: Record<MeetingAction, string> = { scheduled: 'Agendar', held: 'Registrar realização' };
const ROUND_ENDED_NOTE = 'Reunião de uma negociação já encerrada: o registro fica preservado e só pode ser ocultado com justificativa.';
const LOCKED_GUIDANCE = 'O documento está bloqueado depois do Fechamento (MEETING_DOCUMENT_LOCKED). Para corrigir, registre uma observação no histórico do Card.';
const DOCUMENT_ROUND_NOTE = 'O documento desta reunião fica preservado. Para retirá-la da lista, oculte a reunião com uma justificativa.';
const typeLabel = (type: MeetingType) => COMMERCIAL_CONFIG.stageLabels[type];
const formatMoment = (iso: string | null) => {
  if (!iso) return null;
  const { date, time } = instantToLocalMeetingDateTime(new Date(iso));
  return `${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(0, 4)} às ${time}`;
};

interface CardMeetingsProps {
  cardId: string;
  canEdit?: boolean;
  createdDirectlyInRp?: boolean;
  stageType?: string;
  /** Chamado depois de qualquer alteração aceita, para quem hospeda recalcular as pendências. */
  onChanged?: () => void;
}

/**
 * Reuniões do Card (RD e RP). As combinações de tipo e ação oferecidas são exatamente as que `meetingWindow`
 * aceita para a Etapa atual; agendar ou registrar nunca muda a Etapa do Card. O servidor valida de novo.
 */
export function CardMeetings({ cardId, canEdit = false, createdDirectlyInRp = false, stageType = 'NAO_CLASSIFICADA', onChanged }: CardMeetingsProps) {
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState(false);
  const [type, setType] = useState<MeetingType>('RD');
  const [action, setAction] = useState<MeetingAction>('scheduled');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [closed, setClosed] = useState(false);
  const [hideId, setHideId] = useState<string | null>(null);
  const [hideReason, setHideReason] = useState('');
  const [hideError, setHideError] = useState('');
  const [error, setError] = useState('');

  const options = useMemo(() => {
    const combos: { type: MeetingType; action: MeetingAction }[] = [];
    for (const meetingType of COMMERCIAL_CONFIG.meetingTypes) {
      for (const meetingAction of ['scheduled', 'held'] as const) {
        const allowed = meetingWindow(stageType as StageType, createdDirectlyInRp, meetingType, { scheduled: meetingAction === 'scheduled', held: meetingAction === 'held' });
        if (allowed.ok) combos.push({ type: meetingType, action: meetingAction });
      }
    }
    return combos;
  }, [stageType, createdDirectlyInRp]);
  const typeOptions = [...new Set(options.map((option) => option.type))];
  const actionOptions = options.filter((option) => option.type === type).map((option) => option.action);
  useEffect(() => {
    if (options.length === 0) return;
    const current = options.find((option) => option.type === type && option.action === action);
    if (current) return;
    const sameType = options.find((option) => option.type === type);
    const next = sameType ?? options[0];
    setType(next.type);
    setAction(next.action);
  }, [options, type, action]);

  const canHoldExisting = useCallback((meeting: Meeting) => meetingWindow(stageType as StageType, createdDirectlyInRp, meeting.type, { scheduled: !!meeting.scheduledAt, held: true }).ok, [stageType, createdDirectlyInRp]);

  const load = useCallback(async () => {
    try {
      const response = await fetch(`/api/cards/${cardId}/meetings`, { cache: 'no-store' });
      if (!response.ok) throw new Error();
      const data = await response.json();
      setMeetings(data.meetings ?? []);
      setClosed(Boolean(data.closed));
      setLoadError('');
    } catch { setLoadError('Não foi possível carregar as reuniões.'); }
    finally { setLoading(false); }
  }, [cardId]);
  // Recarrega quando a Etapa muda (por exemplo, depois de reabrir o Card), sem nova consulta a /commercial.
  useEffect(() => { void load(); }, [load, stageType]);

  /** Envia uma chamada; qualquer recusa do servidor vira mensagem visível (role="alert"). */
  const run = async (request: () => Promise<Response>, fallback: string, success: string, afterOk?: () => void) => {
    setBusy(true); setError('');
    try {
      const response = await request();
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        const locked = data.code === 'MEETING_DOCUMENT_LOCKED';
        setError(locked ? LOCKED_GUIDANCE : data.error ?? fallback);
        return false;
      }
      afterOk?.();
      await load(); onChanged?.(); toast.success(success);
      return true;
    } catch { setError(`${fallback} Verifique a conexão e tente novamente.`); return false; }
    finally { setBusy(false); }
  };

  const create = async () => {
    if (!date || !time) { setError('Informe a data e o horário da reunião.'); return; }
    await run(
      () => fetch(`/api/cards/${cardId}/meetings`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type, [action]: { date, time } }) }),
      'Não foi possível registrar a reunião.',
      action === 'scheduled' ? 'Reunião agendada.' : 'Realização da reunião registrada.',
      () => { setDate(''); setTime(''); },
    );
  };

  const markHeld = (meeting: Meeting) => {
    const { date: day, time: clock } = instantToLocalMeetingDateTime(new Date());
    return run(
      () => fetch(`/api/cards/${cardId}/meetings/${meeting.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: meeting.type, held: { date: day, time: clock } }) }),
      'Não foi possível registrar a reunião realizada.', 'Realização da reunião registrada.',
    );
  };

  const uploadDocument = (meetingId: string, file?: File) => {
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) { setError('O arquivo tem mais de 10 MB. Envie um PDF, JPG, PNG ou WebP de até 10 MB.'); return; }
    if (file.type && !DOCUMENT_MIME_TYPES.includes(file.type)) { setError('Formato não aceito. Use PDF, JPG, PNG ou WebP.'); return; }
    const form = new FormData(); form.append('file', file);
    return run(
      () => fetch(`/api/cards/${cardId}/meetings/${meetingId}/document`, { method: 'POST', body: form }),
      'Não foi possível anexar o documento.', 'Documento do diagnóstico salvo.',
    );
  };

  const removeDocument = (meetingId: string) => {
    if (!window.confirm('Remover o documento desta reunião? A remoção fica no histórico do Card.')) return;
    return run(() => fetch(`/api/cards/${cardId}/meetings/${meetingId}/document`, { method: 'DELETE' }), 'Não foi possível remover o documento.', 'Documento removido.');
  };

  const saveNotes = (meeting: Meeting) => run(
    () => fetch(`/api/cards/${cardId}/meetings/${meeting.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ notes: meeting.notes ?? '' }) }),
    'Não foi possível salvar as anotações.', 'Anotações salvas.',
  );

  const deleteMeeting = (meeting: Meeting) => {
    if (!window.confirm('Excluir esta reunião? O registro ficará no histórico de atividades do Card.')) return;
    return run(() => fetch(`/api/cards/${cardId}/meetings/${meeting.id}`, { method: 'DELETE' }), 'Não foi possível excluir a reunião.', 'Reunião excluída.');
  };

  const hideMeeting = async () => {
    if (!hideId) return;
    const justification = hideReason.trim();
    if (justification.length < 1 || justification.length > COMMERCIAL_CONFIG.maxJustificationLength) { setHideError('Informe uma justificativa de 1 a 1.000 caracteres.'); return; }
    setBusy(true); setHideError('');
    try {
      const response = await fetch(`/api/cards/${cardId}/meetings/${hideId}/hide`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ justification }) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) { setHideError(data.error ?? 'Não foi possível ocultar a reunião.'); return; }
      setHideId(null); setHideReason(''); await load(); onChanged?.(); toast.success('Reunião ocultada. O registro continua no histórico.');
    } catch { setHideError('Não foi possível ocultar a reunião. Verifique a conexão e tente novamente.'); }
    finally { setBusy(false); }
  };

  if (loading) return <p className="text-xs text-fg-muted">Carregando reuniões…</p>;
  const formEnabled = canEdit && !closed && options.length > 0;
  return <section className="space-y-3 border-t border-border pt-5" aria-labelledby="meetings-title">
    <h3 id="meetings-title" className="text-xs font-semibold uppercase tracking-wider text-fg-muted">Reuniões</h3>
    {loadError && <p role="alert" className="text-xs text-danger-soft">{loadError}</p>}
    {!loadError && meetings.length === 0 && <p className="text-xs text-fg-muted">Nenhuma reunião registrada.</p>}
    {error && <p role="alert" className="rounded-control border border-danger/40 bg-danger-subtle px-3 py-2 text-sm text-danger-soft">{error}</p>}
    <ul className="space-y-2">{meetings.map((meeting) => {
      const scheduled = formatMoment(meeting.scheduledAt);
      const held = formatMoment(meeting.heldAt);
      const label = typeLabel(meeting.type);
      /** Card fechado ou reunião de negociação encerrada: nada é alterado nem excluído, só ocultado. */
      const locked = closed || Boolean(meeting.roundEnded);
      /** D-73: documento do diagnóstico só muda em reunião da rodada atual de Card aberto (depois de reabrir, também). */
      const documentEditable = canEdit && !locked;
      return <li key={meeting.id} className="space-y-2 rounded-control border border-border p-3">
        <div className="flex items-center justify-between gap-2"><span className="text-sm font-medium">{label} ({meeting.type})</span><span className="text-xs text-fg-muted">{meeting.heldAt ? COMMERCIAL_CONFIG.meetingLabels.held : COMMERCIAL_CONFIG.meetingLabels.scheduled}</span></div>
        <dl className="space-y-0.5 text-xs text-fg-muted">
          {scheduled && <div className="flex items-center gap-1"><CalendarClock className="h-3.5 w-3.5" aria-hidden="true" /><dt>{COMMERCIAL_CONFIG.meetingLabels.scheduled}:</dt><dd>{scheduled}</dd></div>}
          {held && <div className="flex items-center gap-1"><Check className="h-3.5 w-3.5" aria-hidden="true" /><dt>{COMMERCIAL_CONFIG.meetingLabels.held}:</dt><dd>{held}</dd></div>}
          {meeting.type === 'RD' && <div className="flex items-center gap-1"><dt>Documento:</dt><dd>{meeting.document ? meeting.document.fileName : 'sem documento'}</dd></div>}
        </dl>
        {meeting.document && <a className="inline-flex min-h-10 items-center gap-1 text-xs text-primary-soft underline" href={`/api/cards/${cardId}/meetings/${meeting.id}/document?download=1`}><Download className="h-3.5 w-3.5" aria-hidden="true" />Baixar documento</a>}
        <label className="block space-y-1 text-xs text-fg-muted">Anotações<Textarea value={meeting.notes ?? ''} maxLength={10000} disabled={!canEdit || locked || busy} onChange={(event) => setMeetings((current) => current.map((item) => item.id === meeting.id ? { ...item, notes: event.target.value } : item))} /></label>
        <div className="flex flex-wrap items-center gap-2">
          {canEdit && !locked && <Button size="sm" variant="secondary" icon={Save} disabled={busy} onClick={() => void saveNotes(meeting)}>Salvar anotações</Button>}
          {canEdit && !locked && !meeting.heldAt && canHoldExisting(meeting) && <Button size="sm" variant="secondary" icon={Check} disabled={busy} onClick={() => void markHeld(meeting)}>Registrar como realizada agora</Button>}
          {documentEditable && meeting.type === 'RD' && meeting.heldAt && <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-control text-xs text-primary-soft focus-within:ring-2 focus-within:ring-primary"><FileUp className="h-4 w-4" aria-hidden="true" />{meeting.document ? 'Substituir documento do diagnóstico' : 'Enviar documento do diagnóstico'}<input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" className="sr-only" disabled={busy} onChange={(event) => { void uploadDocument(meeting.id, event.target.files?.[0]); event.target.value = ''; }} /></label>}
          {documentEditable && meeting.document && <Button size="sm" variant="ghost" icon={Trash2} disabled={busy} onClick={() => void removeDocument(meeting.id)}>Remover documento</Button>}
          {canEdit && !locked && <Button size="sm" variant="ghost" icon={Trash2} disabled={busy} onClick={() => void deleteMeeting(meeting)}>Excluir reunião</Button>}
          {canEdit && locked && <Button size="sm" variant="ghost" icon={EyeOff} onClick={() => { setHideId(meeting.id); setHideError(''); }}>{COMMERCIAL_CONFIG.meetingLabels.hide}</Button>}
        </div>
        {meeting.roundEnded && <p className="flex items-start gap-1 text-xs text-fg-muted"><Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />{ROUND_ENDED_NOTE}</p>}
        {!closed && meeting.roundEnded && meeting.type === 'RD' && meeting.document && <p className="flex items-start gap-1 text-xs text-fg-muted"><Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />{DOCUMENT_ROUND_NOTE}</p>}
        {closed && meeting.type === 'RD' && <p className="flex items-start gap-1 text-xs text-fg-muted"><Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />{LOCKED_GUIDANCE}</p>}
      </li>;
    })}</ul>
    {formEnabled && <div className="space-y-2 rounded-control border border-border p-3">
      <div className="grid gap-2 sm:grid-cols-[9rem_11rem_1fr_7rem_auto] sm:items-end">
        <Select aria-label="Tipo de reunião" value={type} onChange={(event) => setType(event.target.value as MeetingType)}>{typeOptions.map((meetingType) => <option key={meetingType} value={meetingType}>{meetingType}: {typeLabel(meetingType)}</option>)}</Select>
        <Select aria-label="Ação" value={action} onChange={(event) => setAction(event.target.value as MeetingAction)}>{actionOptions.map((meetingAction) => <option key={meetingAction} value={meetingAction}>{ACTION_LABEL[meetingAction]}</option>)}</Select>
        <Input type="date" aria-label="Data da reunião" value={date} onChange={(event) => setDate(event.target.value)} />
        <Input type="time" aria-label="Horário da reunião" value={time} onChange={(event) => setTime(event.target.value)} />
        <Button size="sm" icon={Plus} loading={busy} onClick={() => void create()}>{ACTION_LABEL[action]}</Button>
      </div>
      <p className="text-xs text-fg-muted">Data no formato dia/mês/ano e horário no formato HH:mm (24 horas), no horário de Brasília. Agendar ou registrar uma reunião não muda a Etapa do Card.</p>
    </div>}
    {canEdit && !closed && options.length === 0 && stageType !== 'NAO_CLASSIFICADA' && <p className="text-xs text-fg-muted">Nesta Etapa não é possível agendar nem registrar reuniões.</p>}
    {hideId && <Modal title="Ocultar reunião" onClose={() => !busy && setHideId(null)} closeOnBackdrop={false} footer={<><Button variant="ghost" onClick={() => setHideId(null)} disabled={busy}>Voltar</Button><Button variant="danger" loading={busy} disabled={!hideReason.trim()} onClick={() => void hideMeeting()}>{COMMERCIAL_CONFIG.meetingLabels.hide}</Button></>}>
      <div className="space-y-3"><p className="text-sm text-fg-muted">A reunião deixará de aparecer e de atender requisitos das Etapas, mas o registro e o documento continuam no histórico do Card.</p><label className="block space-y-1 text-sm text-fg">Justificativa obrigatória (até 1.000 caracteres)<Textarea value={hideReason} maxLength={COMMERCIAL_CONFIG.maxJustificationLength} onChange={(event) => setHideReason(event.target.value)} /></label>{hideError && <p role="alert" className="text-sm text-danger-soft">{hideError}</p>}</div>
    </Modal>}
  </section>;
}
