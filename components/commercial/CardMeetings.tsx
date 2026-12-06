'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { CalendarClock, Check, Download, EyeOff, FileUp, Plus, Save, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Textarea } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';

type Meeting = { id: string; type: 'RD' | 'RP'; scheduledAt: string | null; heldAt: string | null; notes: string | null; document: { fileName: string } | null };
const localParts = (iso: string | null) => {
  if (!iso) return { date: '', time: '' };
  const value = new Date(iso);
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(value);
  const p = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
};

export function CardMeetings({ cardId, canEdit = false, createdDirectlyInRp = false, stageType = 'NAO_CLASSIFICADA', onChanged }: { cardId: string; canEdit?: boolean; createdDirectlyInRp?: boolean; stageType?: string; onChanged?: () => void }) {
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [type, setType] = useState<'RD' | 'RP'>('RD');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [closed, setClosed] = useState(false);
  const [hideId, setHideId] = useState<string | null>(null);
  const [hideReason, setHideReason] = useState('');
  const [message, setMessage] = useState('');
  const meetingTypes: ('RD' | 'RP')[] = stageType === 'REUNIAO_MARCADA'
    ? ['RD']
    : stageType === 'RD'
      ? ['RD', 'RP']
      : stageType === 'RP' && createdDirectlyInRp
        ? ['RD', 'RP']
        : stageType === 'RP' ? ['RP'] : [];
  useEffect(() => { if (!meetingTypes.includes(type) && meetingTypes[0]) setType(meetingTypes[0]); }, [stageType, createdDirectlyInRp]);

  const load = useCallback(async () => {
    try {
      const response = await fetch(`/api/cards/${cardId}/meetings`, { cache: 'no-store' });
      if (!response.ok) throw new Error();
      const data = await response.json();
      setMeetings(data.meetings ?? []);
      setClosed(Boolean(data.closed));
    } catch { toast.error('Não foi possível carregar as reuniões.'); }
    finally { setLoading(false); }
  }, [cardId]);
  useEffect(() => { void load(); }, [load]);

  const create = async () => {
    if (!date || !time) { toast.error('Informe data e horário.'); return; }
    setBusy(true);
    try {
      const response = await fetch(`/api/cards/${cardId}/meetings`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type, scheduled: { date, time } }) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error ?? 'Não foi possível registrar a reunião.');
      setDate(''); setTime(''); await load(); onChanged?.(); toast.success('Reunião agendada.');
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Erro ao agendar.'); }
    finally { setBusy(false); }
  };

  const markHeld = async (meeting: Meeting) => {
    const held = new Date().toISOString();
    const local = localParts(held);
    setBusy(true);
    try {
      const response = await fetch(`/api/cards/${cardId}/meetings/${meeting.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: meeting.type, held: local }) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error ?? 'Não foi possível registrar a reunião realizada.');
      await load(); onChanged?.(); toast.success('Realização da reunião registrada.');
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Erro ao registrar a reunião.'); }
    finally { setBusy(false); }
  };

  const uploadDocument = async (meetingId: string, file?: File) => {
    if (!file) return;
    const form = new FormData(); form.append('file', file);
    setBusy(true);
    try {
      const response = await fetch(`/api/cards/${cardId}/meetings/${meetingId}/document`, { method: 'POST', body: form });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error ?? 'Não foi possível anexar o documento.');
      await load(); onChanged?.(); toast.success('Documento de diagnóstico anexado.');
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Erro ao anexar documento.'); }
    finally { setBusy(false); }
  };

  const saveNotes = async (meeting: Meeting) => {
    setBusy(true);
    try {
      const response = await fetch(`/api/cards/${cardId}/meetings/${meeting.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ notes: meeting.notes ?? '' }) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error ?? 'Não foi possível salvar as anotações.');
      await load(); onChanged?.(); toast.success('Anotações salvas.');
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Erro ao salvar as anotações.'); }
    finally { setBusy(false); }
  };

  const hideMeeting = async () => {
    if (!hideId) return;
    setBusy(true); setMessage('');
    try {
      const response = await fetch(`/api/cards/${cardId}/meetings/${hideId}/hide`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ justification: hideReason }) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error ?? 'Não foi possível ocultar a reunião.');
      setHideId(null); setHideReason(''); await load(); onChanged?.(); toast.success('Reunião ocultada. O registro continua no histórico.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Erro ao ocultar a reunião.'); }
    finally { setBusy(false); }
  };

  const deleteMeeting = async (meeting: Meeting) => {
    if (!window.confirm('Excluir esta reunião? O registro ficará no histórico de atividades do Card.')) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/cards/${cardId}/meetings/${meeting.id}`, { method: 'DELETE' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error ?? 'Não foi possível excluir a reunião.');
      await load(); onChanged?.(); toast.success('Reunião excluída.');
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Erro ao excluir a reunião.'); }
    finally { setBusy(false); }
  };

  if (loading) return <p className="text-xs text-fg-muted">Carregando reuniões…</p>;
  return <section className="space-y-3 border-t border-border pt-5" aria-labelledby="meetings-title">
    <h3 id="meetings-title" className="text-xs font-semibold uppercase tracking-wider text-fg-muted">Reuniões</h3>
    {meetings.length === 0 && <p className="text-xs text-fg-muted">Nenhuma reunião registrada.</p>}
    <div className="space-y-2">{meetings.map((meeting) => {
      const scheduled = localParts(meeting.scheduledAt);
      return <div key={meeting.id} className="rounded-control border border-border p-3 space-y-2">
        <div className="flex items-center justify-between gap-2"><span className="font-medium text-sm">{meeting.type === 'RD' ? 'Reunião de diagnóstico (RD)' : 'Reunião de proposta (RP)'}</span><span className="text-xs text-fg-muted">{meeting.heldAt ? 'Realizada' : 'Agendada'}</span></div>
        {meeting.scheduledAt && <p className="text-xs text-fg-muted flex items-center gap-1"><CalendarClock className="h-3.5 w-3.5" /> {scheduled.date} às {scheduled.time}</p>}
        {meeting.document && <p className="text-xs text-fg-muted">Diagnóstico: {meeting.document.fileName}</p>}
        {meeting.document && <a className="inline-flex min-h-10 items-center gap-1 text-xs text-primary-soft underline" href={`/api/cards/${cardId}/meetings/${meeting.id}/document?download=1`}><Download className="h-3.5 w-3.5" aria-hidden="true"/>Baixar documento</a>}
        <label className="block space-y-1 text-xs text-fg-muted">Anotações<Textarea value={meeting.notes ?? ''} maxLength={10000} disabled={!canEdit || closed || busy} onChange={(event) => setMeetings((current) => current.map((item) => item.id === meeting.id ? { ...item, notes: event.target.value } : item))}/></label>
        {canEdit && !closed && <Button size="sm" variant="secondary" icon={Save} disabled={busy} onClick={() => void saveNotes(meeting)}>Salvar anotações</Button>}
        {canEdit && !meeting.heldAt && <Button size="sm" variant="secondary" icon={Check} disabled={busy} onClick={() => void markHeld(meeting)}>Registrar como realizada</Button>}
        {canEdit && meeting.type === 'RD' && meeting.heldAt && !closed && <label className="inline-flex min-h-10 items-center gap-2 text-xs text-primary-soft cursor-pointer"><FileUp className="h-4 w-4" /> {meeting.document ? 'Substituir registro do diagnóstico' : 'Anexar registro do diagnóstico'}<input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" className="sr-only" disabled={busy} onChange={(event) => void uploadDocument(meeting.id, event.target.files?.[0])} /></label>}
        {canEdit && !closed && <Button size="sm" variant="ghost" icon={Trash2} disabled={busy} onClick={() => void deleteMeeting(meeting)}>Excluir reunião</Button>}
        {canEdit && closed && <Button size="sm" variant="ghost" icon={EyeOff} onClick={() => { setHideId(meeting.id); setMessage(''); }}>Ocultar reunião</Button>}
      </div>;
    })}</div>
    {canEdit && !closed && meetingTypes.length > 0 && <div className="grid gap-2 rounded-control border border-border p-3 sm:grid-cols-[8rem_1fr_7rem_auto]">
      <select aria-label="Tipo de reunião" className="min-h-10 rounded-control border border-border-control bg-surface-input px-3 text-sm" value={meetingTypes.includes(type) ? type : meetingTypes[0]} onChange={(event) => setType(event.target.value as 'RD' | 'RP')}>{meetingTypes.map((meetingType) => <option key={meetingType} value={meetingType}>{meetingType}</option>)}</select>
      <Input type="date" aria-label="Data da reunião" value={date} onChange={(event) => setDate(event.target.value)} />
      <Input type="time" aria-label="Horário da reunião" value={time} onChange={(event) => setTime(event.target.value)} />
      <Button size="sm" icon={Plus} loading={busy} onClick={() => void create()}>Agendar</Button>
    </div>}
    {hideId && <Modal title="Ocultar reunião" onClose={() => !busy && setHideId(null)} closeOnBackdrop={false} footer={<><Button variant="ghost" onClick={() => setHideId(null)} disabled={busy}>Voltar</Button><Button variant="danger" loading={busy} onClick={() => void hideMeeting()}>Ocultar reunião</Button></>}>
      <div className="space-y-3"><p className="text-sm text-fg-muted">A reunião deixará de aparecer e de atender requisitos das etapas, mas o registro e o documento serão preservados no histórico.</p><label className="block space-y-1 text-sm text-fg">Justificativa obrigatória<Textarea value={hideReason} maxLength={1000} onChange={(event) => setHideReason(event.target.value)}/></label>{message && <p role="alert" className="text-sm text-danger-soft">{message}</p>}</div>
    </Modal>}
  </section>;
}
