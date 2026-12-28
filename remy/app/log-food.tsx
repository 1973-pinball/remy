"use client";

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Camera, Check, LoaderCircle, Pencil, Plus, X } from 'lucide-react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import type { Entry, Meal, Workout } from '@/lib/domain';
import { foodLogDefinitelyRejected, latestFoodReceipt, reconcileFoodReceipts, type FoodReceipt } from '@/lib/food-log-client';
import { Field, MealDialog, type SaveRecord } from './forms';
import { preparePhoto } from '@/lib/food-photo';
import styles from './log-food.module.css';

type Photo = Awaited<ReturnType<typeof preparePhoto>>;
type LogResult = { status: 'saved' | 'needs-info'; meals: Entry<Meal>[]; message: string };
type RequestPayload = { id: string; date: string; message: string; style: 'short'; consent: true; image?: Photo };
type RequestFailure = Error & { status?: number; retrySameRequest?: boolean };

type LogFoodProps = {
  date: string; zone: string; records: Entry[]; workouts: Entry<Workout>[]; demo: boolean; authenticated: boolean;
  onSave: (record: SaveRecord) => Promise<void>; onChanged: () => Promise<void>;
  onDraftStateChange?: (hasDraft: boolean) => void;
  onReady?: () => void;
  initialText?: string;
  initialDate?: string;
  onSaved?: () => void;
  onDismiss?: () => void;
};
export function LogFoodComposer(props: LogFoodProps) {
  return <LogFoodFlow {...props} presentation="inline" />;
}
export function LogFoodDialog(props: LogFoodProps & { onClose: () => void }) {
  return <LogFoodFlow {...props} presentation="dialog" />;
}
function LogFoodFlow({ date, zone, records, workouts, demo, authenticated, onSave, onChanged, onDraftStateChange, onReady, initialText, initialDate, onSaved, onDismiss, onClose, presentation }: LogFoodProps & {
  presentation: 'inline' | 'dialog'; onClose?: () => void;
}) {
  const inline = presentation === 'inline';
  const [manual, setManual] = useState(demo);
  const [manualMounted, setManualMounted] = useState(demo);
  const [manualVersion, setManualVersion] = useState(0);
  const [manualDirty, setManualDirty] = useState(false);
  const [mealDate, setMealDate] = useState(initialDate ?? date);
  const [dateTouched, setDateTouched] = useState(!!initialDate && initialDate !== date);
  const [notes, setNotes] = useState(initialText ?? '');
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [available, setAvailable] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [retryPending, setRetryPending] = useState(false);
  const [receipts, setReceipts] = useState<FoodReceipt[]>([]);
  const [editing, setEditing] = useState<Entry<Meal> | null>(null);
  const mounted = useRef(true), lock = useRef(false), version = useRef(0);
  const pending = useRef<RequestPayload | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const controllers = useRef(new Set<AbortController>());
  const draftCallback = useRef(onDraftStateChange);
  const readyCallback = useRef(onReady);
  const recordsRef = useRef(records);
  const manualId = useRef<string | null>(null);
  useEffect(() => { recordsRef.current = records; setReceipts(current => reconcileFoodReceipts(current, records)); }, [records]);
  const hasDraft = !!notes.trim() || !!photo || photoBusy || busy || manualDirty || dateTouched || retryPending || !!editing;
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
    clearPhoto(); setNotes(''); setError(''); setInfo(''); setRetryPending(false);
    setMealDate(date); setDateTouched(false); setManualDirty(false); setManual(nextManual);
    setManualMounted(nextManual);
    setManualVersion(current => current + 1);
    manualId.current = null;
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
      const result = await response.json();
      if (!response.ok) throw Object.assign(new Error(result.error || 'Could not complete this request.'), { status: response.status, retrySameRequest: result.retrySameRequest === true });
      return result;
    } finally { controllers.current.delete(controller); }
  }
  async function logFood(event: FormEvent) {
    event.preventDefault();
    if (lock.current || demo || !authenticated || (!available && !retryPending) || photoBusy || (!pending.current && !photo && !notes.trim())) return;
    lock.current = true; setBusy(true); setError(''); setInfo('');
    if (!pending.current) pending.current = {
      id: crypto.randomUUID(), date: mealDate,
      message: notes.trim() || 'Log the food I ate in this photo. Ask if the food or portion cannot be identified.',
      style: 'short', consent: true, ...(photo ? { image: photo } : {}),
    };
    try {
      const result: LogResult = await request('/api/food-log', pending.current);
      if (!mounted.current) return;
      if (!['saved', 'needs-info'].includes(result.status) || !Array.isArray(result.meals) || typeof result.message !== 'string' || result.status === 'needs-info' && result.meals.length) {
        throw new Error('The save response could not be confirmed.');
      }
      pending.current = null; setRetryPending(false);
      if (result.status === 'needs-info') { setInfo(result.message); return; }
      setReceipts(result.meals.map(saved => ({ id: saved.id, saved, snapshotRecords: recordsRef.current })));
      reset(false);
      if (!result.meals.length) setInfo(result.message);
      toast(result.meals.length ? 'Food logged. You can edit it anytime.' : result.message);
      if (result.meals.length) onSaved?.();
      try { await onChanged(); }
      catch { if (mounted.current) setInfo('Your food is saved. Refresh the journal to update its totals.'); }
    } catch (error) {
      if (!mounted.current) return;
      const failure = error as RequestFailure;
      const rejected = foodLogDefinitelyRejected(failure.status, failure.retrySameRequest, retryPending);
      if (rejected) pending.current = null;
      setRetryPending(!rejected);
      setError(failure.message || 'Could not confirm this food log.');
    } finally { lock.current = false; if (mounted.current) setBusy(false); }
  }
  async function saveManual(record: SaveRecord) {
    if (lock.current) throw new Error('Wait for the current request to finish.');
    lock.current = true; setBusy(true);
    try {
      const id = record.id ?? (manualId.current ??= `${demo ? 'sample-' : ''}${crypto.randomUUID()}`);
      await onSave({ ...record, id });
      if (!mounted.current) return;
      onSaved?.();
      // A normal save can resolve after queuing an offline draft. Only actual
      // journal records prove a cloud save; sample writes are synchronous state.
      const saved = demo ? { id, kind: 'meal' as const, localDate: record.localDate, source: 'fixture', sourceId: id,
        revision: (record.revision ?? 0) + 1, updatedAt: new Date().toISOString(), data: record.data as Meal } : undefined;
      setReceipts(current => [{ id, saved, snapshotRecords: recordsRef.current, updatedFromRevision: record.revision }, ...current.filter(receipt => receipt.id !== id)].slice(0, 6));
    }
    finally { lock.current = false; if (mounted.current) setBusy(false); }
  }
  const manualForm = <MealDialog key={manualVersion} entry={null} date={mealDate} zone={zone} workouts={workouts}
    presentation={presentation} descriptionId={inline ? manual && !editing ? 'today-food-description' : 'today-food-manual-description' : undefined} initialTitle={notes.slice(0, 300)}
    onDraftStateChange={setManualDirty} onSave={saveManual} onClose={finish} onSaved={finish} />;
  if (manual && !inline) return manualForm;
  const disabled = !authenticated || demo || (!retryPending && available !== true);
  const receiptMeals = receipts.map(receipt => latestFoodReceipt(receipt, records)).filter((meal): meal is Entry<Meal> => !!meal);
  const receiptUpdated = receiptMeals.some(meal => receipts.some(receipt => receipt.id === meal.id && receipt.updatedFromRevision != null && meal.revision > receipt.updatedFromRevision));
  const content = <>
    {receiptMeals.length > 0 && <section className={styles.receipt} aria-label="Recently logged food">
      <p className={styles.receiptHeading} role="status"><Check size={17} /> {receiptUpdated ? 'Food updated' : demo ? 'Saved in sample' : 'Food logged'}</p>
      {receiptMeals.map(meal => <article key={meal.id} className={styles.receiptRow}>
        <div><strong>{meal.data.title}</strong><p>{meal.localDate} · {meal.data.calories == null ? 'Calories unknown' : `${meal.data.confidence === 'estimate' ? '~' : ''}${Math.round(meal.data.calories).toLocaleString()} kcal${meal.data.confidence === 'estimate' ? ' estimated' : ''}`}</p></div>
        <button type="button" className="quiet-button" disabled={busy || retryPending || !!editing} aria-label={`Edit ${meal.data.title}`} onClick={() => setEditing(meal)}><Pencil size={15} /> Edit</button>
      </article>)}
    </section>}
    {editing && <section className={styles.manualPanel} aria-label="Edit logged food">
      <h3 className={styles.editHeading}>Edit logged food</h3>
      <MealDialog key={`edit:${editing.id}:${editing.revision}`} entry={editing} date={editing.localDate ?? date} zone={zone} workouts={workouts}
        presentation="inline" descriptionId={inline ? 'today-food-description' : undefined} onSave={saveManual}
        onClose={() => setEditing(null)} onSaved={() => setEditing(null)} />
    </section>}
    <div hidden={!!editing}>
      {inline && manualMounted && <div className={styles.manualPanel} hidden={!manual}>
        {demo ? <p className={styles.sharing}>Sample mode · changes stay in this preview.</p> : <button type="button" className="text-button" disabled={busy || retryPending} onClick={() => setManual(false)}>Use a description or photo</button>}
        {manualForm}
      </div>}
      <div hidden={manual}>
        {disabled && <p className={styles.sharing} role="status">{!authenticated ? 'Sign in to log food from a description or photo, or enter nutrition yourself.' : available === null ? 'Getting food logging ready…' : 'Food estimates are unavailable. You can still enter nutrition yourself.'}</p>}
        <form onSubmit={logFood} className={styles.form}>
          <fieldset disabled={busy || photoBusy || retryPending}>
            <Field label="Food and portions (optional with a photo)"><Textarea id={inline ? manual || editing ? 'today-food-estimate-description' : 'today-food-description' : undefined} rows={3} maxLength={6000} value={notes} onChange={event => { setNotes(event.target.value); pending.current = null; setInfo(''); }} placeholder="A bowl of oats with blueberries, a coffee, a Maurten gel…" /></Field>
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
            <button type="button" className="quiet-button" disabled={busy || retryPending} onClick={clearPhoto} aria-label="Remove food photo"><X size={16} /></button>
          </div>}
          {photo && <p className={styles.sharing}>This photo will be kept privately with the food you log.</p>}
          {info && <p className={styles.feedback} role="status">{info}</p>}
          {error && <p className="error" role="alert">{error}</p>}
          {retryPending && <p className={styles.feedback}>This save hasn’t been confirmed. Retry checks the same request without logging it twice. Your description and photo are held until it’s resolved.</p>}
          <div className={styles.submitRow}>
            <p className={styles.sharing}>Log food saves an estimate and sends this description, any photo, the selected date and your time zone to OpenAI. You can edit afterward. <a href="/privacy" target="_blank" rel="noreferrer">Privacy</a></p>
            <button className="primary-button" disabled={disabled || busy || photoBusy || (!retryPending && !photo && !notes.trim())}>{busy ? <LoaderCircle size={16} className="animate-spin" /> : <Plus size={16} />} {busy ? 'Logging…' : retryPending ? 'Retry safely' : 'Log food'}</button>
          </div>
        </form>
      </div>
    </div>
  </>;
  if (inline) return <section id="today-food-composer" className={`card ${styles.composer}`} aria-labelledby="today-food-heading">
    <header className={styles.header}><div><h2 id="today-food-heading">Log food</h2><p>{initialText ? 'Review this device draft, then let Remy classify it before it reaches your journal.' : 'What did you eat? Log it now; edit anything afterward.'}</p></div>{onDismiss&&<button type="button" className={styles.dismiss} disabled={hasDraft} title={hasDraft?'Clear or finish this draft before closing.':'Close food logger'} onClick={onDismiss}><X size={18}/><span className="sr-only">Close food logger</span></button>}</header>
    {content}
  </section>;
  return <Dialog open onOpenChange={open => { if (!open && !busy && !retryPending) onClose?.(); }}>
    <DialogContent className={`form-dialog ${styles.dialog}`} showCloseButton={!busy && !retryPending}>
      <DialogHeader><DialogTitle>Log food</DialogTitle><DialogDescription>Describe your food or add a photo. Log it in one step and edit anything afterward.</DialogDescription></DialogHeader>
      {content}
    </DialogContent>
  </Dialog>;
}
