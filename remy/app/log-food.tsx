"use client";

import { useEffect, useRef, useState, type FormEvent } from 'react';
import dynamic from 'next/dynamic';
import { Camera, LoaderCircle, Sparkles, X } from 'lucide-react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import type { Entry, Meal, Workout } from '@/lib/domain';
import type { CoachMessage, CoachProposal } from '@/lib/coach-types';
import { Field, MealDialog, type SaveRecord } from './forms';
import { preparePhoto } from '@/lib/food-photo';
import styles from './log-food.module.css';

type Photo = Awaited<ReturnType<typeof preparePhoto>>;
type Estimate = { message: Entry<CoachMessage>; proposals: Entry<CoachProposal>[] };
type RequestPayload = { id: string; date: string; message: string; style: 'short'; consent: true; image?: Photo };
const MealDraft = dynamic(() => import('./coach').then(module => module.MealDraft), {
  loading: () => <p className="microcopy" role="status">Opening your food estimate…</p>,
});

type LogFoodProps = {
  date: string; zone: string; records: Entry[]; workouts: Entry<Workout>[]; demo: boolean; authenticated: boolean;
  onSave: (record: SaveRecord) => Promise<void>; onChanged: () => Promise<void>;
  onDraftStateChange?: (hasDraft: boolean) => void;
  onReady?: () => void;
};
export function LogFoodComposer(props: LogFoodProps) {
  return <LogFoodFlow {...props} presentation="inline" />;
}
export function LogFoodDialog(props: LogFoodProps & { onClose: () => void }) {
  return <LogFoodFlow {...props} presentation="dialog" />;
}
function LogFoodFlow({ date, zone, records, workouts, demo, authenticated, onSave, onChanged, onDraftStateChange, onReady, onClose, presentation }: LogFoodProps & {
  presentation: 'inline' | 'dialog'; onClose?: () => void;
}) {
  const inline = presentation === 'inline';
  const [manual, setManual] = useState(demo);
  const [manualMounted, setManualMounted] = useState(demo);
  const [manualVersion, setManualVersion] = useState(0);
  const [manualDirty, setManualDirty] = useState(false);
  const [mealDate, setMealDate] = useState(date);
  const [dateTouched, setDateTouched] = useState(false);
  const [notes, setNotes] = useState('');
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [keepPhoto, setKeepPhoto] = useState(true);
  const [available, setAvailable] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [estimate, setEstimate] = useState<Estimate | null>(null);
  const mounted = useRef(true), lock = useRef(false), version = useRef(0);
  const pending = useRef<RequestPayload | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const controllers = useRef(new Set<AbortController>());
  const draftCallback = useRef(onDraftStateChange);
  const readyCallback = useRef(onReady);
  const hasDraft = !!notes.trim() || !!photo || photoBusy || !!estimate || busy || manualDirty || dateTouched;
  useEffect(() => { draftCallback.current = onDraftStateChange; }, [onDraftStateChange]);
  useEffect(() => { readyCallback.current = onReady; }, [onReady]);
  useEffect(() => { onDraftStateChange?.(hasDraft); }, [hasDraft, onDraftStateChange]);
  useEffect(() => { if (!hasDraft) setMealDate(date); }, [date, hasDraft]);
  useEffect(() => {
    mounted.current = true;
    readyCallback.current?.();
    const requests = controllers.current;
    return () => { mounted.current = false; version.current++; pending.current = null; for (const controller of requests) controller.abort(); requests.clear(); draftCallback.current?.(false); };
  }, []);
  useEffect(() => {
    if (demo || !authenticated) return;
    const controller = new AbortController();
    fetch('/api/coach', { cache: 'no-store', signal: controller.signal })
      .then(async response => { if (!response.ok) throw new Error(); const result = await response.json(); if (!controller.signal.aborted) setAvailable(result.available === true); })
      .catch(() => { if (!controller.signal.aborted) setAvailable(false); });
    return () => controller.abort();
  }, [demo, authenticated]);
  function clearPhoto() { version.current++; setPhoto(null); setPhotoBusy(false); pending.current = null; if (input.current) input.current.value = ''; }
  function reset(nextManual = manual) {
    clearPhoto(); setNotes(''); setEstimate(null); setError(''); setKeepPhoto(true);
    setMealDate(date); setDateTouched(false); setManualDirty(false); setManual(nextManual);
    setManualMounted(nextManual);
    setManualVersion(current => current + 1);
  }
  function finish() { if (inline) reset(); else onClose?.(); }
  async function choosePhoto(file?: File) {
    if (!file) return;
    const current = ++version.current;
    setPhoto(null); setPhotoBusy(true); setError(''); pending.current = null;
    try { const image = await preparePhoto(file); if (mounted.current && current === version.current) setPhoto(image); }
    catch (error) { if (mounted.current && current === version.current) setError(error instanceof Error ? error.message : 'Could not prepare this photo.'); }
    finally { if (mounted.current && current === version.current) setPhotoBusy(false); }
  }
  async function request(path: string, payload: unknown) {
    const controller = new AbortController(); controllers.current.add(controller);
    try {
      const response = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), signal: controller.signal });
      const result = await response.json(); if (!response.ok) throw new Error(result.error || 'Could not complete this request.'); return result;
    } finally { controllers.current.delete(controller); }
  }
  async function generate(event: FormEvent) {
    event.preventDefault();
    if (lock.current || demo || !authenticated || !available || photoBusy || (!photo && !notes.trim())) return;
    lock.current = true; setBusy(true); setError('');
    const message = notes.trim() || 'Estimate the food I ate in this photo as a meal draft. Ask if the portion is unclear.';
    if (!pending.current || pending.current.date !== mealDate || pending.current.message !== message || pending.current.image?.base64 !== photo?.base64)
      pending.current = { id: crypto.randomUUID(), date: mealDate, message, style: 'short', consent: true, ...(photo ? { image: photo } : {}) };
    try {
      const result: Estimate = await request('/api/coach', pending.current);
      if (!mounted.current) return;
      setEstimate(result); pending.current = null;
      await onChanged();
    } catch (error) { if (mounted.current) setError(error instanceof Error ? error.message : 'Could not estimate this meal.'); }
    finally { lock.current = false; if (mounted.current) setBusy(false); }
  }
  async function decide(proposal: Entry<CoachProposal>, decision: 'save' | 'dismiss', reviewedDate?: string, meal?: Meal) {
    if (lock.current) throw new Error('Wait for the current request to finish.');
    lock.current = true; setBusy(true);
    try {
      const result = await request('/api/coach/proposals', {
        id: proposal.id, revision: proposal.revision, decision,
        ...(decision === 'save' ? { date: reviewedDate, meal, ...(photo && keepPhoto ? { image: photo } : {}) } : {}),
      });
      if (!mounted.current) return;
      setEstimate(current => current ? { ...current, proposals: current.proposals.map(entry => entry.id === proposal.id ? result.proposal : entry) } : current);
      await onChanged();
      if (!mounted.current) return;
      if (decision === 'save') {
        toast('Food saved to your journal');
        if (estimate?.proposals.every(entry => entry.id === proposal.id || entry.data.status !== 'pending')) finish();
      }
    } finally { lock.current = false; if (mounted.current) setBusy(false); }
  }
  async function saveManual(record: SaveRecord) {
    if (lock.current) throw new Error('Wait for the current request to finish.');
    lock.current = true; setBusy(true);
    try { await onSave(record); }
    finally { lock.current = false; if (mounted.current) setBusy(false); }
  }
  const manualForm = <MealDialog key={manualVersion} entry={null} date={mealDate} zone={zone} workouts={workouts}
    presentation={presentation} descriptionId={inline ? manual ? 'today-food-description' : 'today-food-manual-description' : undefined} initialTitle={notes.slice(0, 300)}
    onDraftStateChange={setManualDirty} onSave={saveManual} onClose={finish} onSaved={finish} />;
  if (manual && !inline) return manualForm;
  const disabled = !authenticated || demo || available !== true;
  const content = <>
    {inline && manualMounted && <div className={styles.manualPanel} hidden={!manual}>
      {demo ? <p className={styles.sharing}>Sample mode · changes stay in this preview.</p> : <button type="button" className="text-button" disabled={busy} onClick={() => setManual(false)}>Use a description or photo</button>}
      {manualForm}
    </div>}
    <div hidden={manual}>
      {!estimate && <>
        {disabled && <p className={styles.sharing} role="status">{!authenticated ? 'Sign in for food estimates, or enter nutrition yourself.' : available === null ? 'Checking food estimates…' : 'Food estimates are unavailable. You can still enter nutrition yourself.'}</p>}
        <form onSubmit={generate} className={styles.form}>
          <fieldset disabled={busy || photoBusy}>
            <Field label="Food and portions (optional with a photo)"><Textarea id={inline ? manual ? 'today-food-estimate-description' : 'today-food-description' : undefined} rows={3} maxLength={6000} value={notes} onChange={event => { setNotes(event.target.value); pending.current = null; }} placeholder="A bowl of oats with blueberries, a coffee, a Maurten gel…" /></Field>
            <div className={styles.entryActions}>
              <Field label="Date eaten"><Input type="date" required value={mealDate} onChange={event => { setMealDate(event.target.value); setDateTouched(true); pending.current = null; }} /></Field>
              <button type="button" className={`quiet-button ${styles.choose}`} onClick={() => input.current?.click()}><Camera size={18} /> {photo ? 'Change photo' : 'Add photo'}</button>
              <input ref={input} className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" aria-label="Choose a food photo" onChange={event => void choosePhoto(event.target.files?.[0])} />
              <button type="button" className={`text-button ${styles.manual}`} onClick={() => { setManualMounted(true); setManual(true); }}>Enter numbers</button>
              {inline && hasDraft && <button type="button" className="text-button" onClick={() => reset(false)}>Clear draft</button>}
            </div>
          </fieldset>
          {photoBusy && <p className="muted" role="status">Preparing your photo…</p>}
          {photo && <div className={styles.preview}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`data:${photo.mimeType};base64,${photo.base64}`} alt="Selected food photo" />
            <button type="button" className="quiet-button" disabled={busy} onClick={clearPhoto} aria-label="Remove food photo"><X size={16} /></button>
          </div>}
          {error && <p className="error" role="alert">{error}</p>}
          <div className={styles.submitRow}>
            <p className={styles.sharing}>Estimate food shares this description, any photo and relevant journal context with OpenAI. <a href="/privacy" target="_blank" rel="noreferrer">Privacy</a></p>
            <button className="primary-button" disabled={disabled || busy || photoBusy || (!photo && !notes.trim())}>{busy ? <LoaderCircle size={16} className="animate-spin" /> : <Sparkles size={16} />} {busy ? 'Estimating…' : 'Estimate food'}</button>
          </div>
        </form>
      </>}
      {estimate && <div className={styles.review}>
        {estimate.proposals.length ? <details className={styles.estimateNotes}><summary>Estimate notes</summary><p className={styles.reply}>{estimate.message.data.text}</p></details> : <p className={styles.reply}>{estimate.message.data.text}</p>}
        {photo && <div className={styles.retention}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`data:${photo.mimeType};base64,${photo.base64}`} alt="Photo used for this meal estimate" />
          <div><p className={styles.sharing}>{keepPhoto ? 'This photo will be kept privately with the food you save.' : 'This photo won’t be attached to further saves. Photos already saved stay in your journal.'}</p><button type="button" className="text-button" disabled={busy} onClick={() => setKeepPhoto(!keepPhoto)}>{keepPhoto ? 'Don’t keep the photo' : 'Keep the photo'}</button></div>
        </div>}
        {estimate.proposals.map(proposal => <MealDraft key={proposal.id} entry={proposal} original={records.find(entry => entry.id === proposal.data.targetId) as Entry<Meal> | undefined} timezone={zone} disabled={busy} onDecision={decide} />)}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="form-actions"><button className="quiet-button" disabled={busy} onClick={() => { if (estimate.proposals.length && estimate.proposals.every(proposal => proposal.data.status !== 'pending')) { reset(false); } else { setEstimate(null); setError(''); } }}>{estimate.proposals.length && estimate.proposals.every(proposal => proposal.data.status !== 'pending') ? 'Log more food' : 'Edit description'}</button><button className="quiet-button" disabled={busy} onClick={finish}>{inline ? 'Clear' : 'Done'}</button></div>
      </div>}
    </div>
  </>;
  if (inline) return <section id="today-food-composer" className={`card ${styles.composer}`} aria-labelledby="today-food-heading">
    <header className={styles.header}><h2 id="today-food-heading">Log food</h2><p>What did you eat? Add it here, then review and save.</p></header>
    {content}
  </section>;
  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose?.(); }}>
    <DialogContent className={`form-dialog ${styles.dialog}`}>
      <DialogHeader><DialogTitle>Log food</DialogTitle><DialogDescription>Describe your food or add a photo. Review the estimate before saving it to your journal.</DialogDescription></DialogHeader>
      {content}
    </DialogContent>
  </Dialog>;
}
