"use client";
import { useMemo } from 'react';
import { Activity } from 'lucide-react';
import { localDate, profileOf, type Entry } from '@/lib/domain';
import { completedCycleHistory, exertionHistory } from '@/lib/exertion-history';
import styles from './nutrition-trends.module.css';
const format=(date:string)=>new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',timeZone:'UTC'}).format(new Date(`${date}T12:00:00Z`));
export function HistoryExertion({records,selectedDate}:{records:Entry[];selectedDate:string}){
 const history=useMemo(()=>{
  const today=localDate(new Date(),profileOf(records).timezone);
  const dates=records.filter(entry=>!entry.deleted&&['workout','recovery'].includes(entry.kind)&&entry.localDate&&entry.localDate<=today).map(entry=>entry.localDate!).sort();
  const from=dates[0]??selectedDate,through=dates.at(-1)??selectedDate;
  return{from,through,range:Math.max(1,Math.round((Date.parse(through+'T12:00:00Z')-Date.parse(from+'T12:00:00Z'))/86400000)+1)};
 },[records,selectedDate]);
 const days=useMemo(()=>exertionHistory(records,history.through,history.range),[records,history]);
 const completedCycles=useMemo(()=>completedCycleHistory(records,history.through,history.range),[records,history]);
 return <section className={`card ${styles.root}`}><header className={styles.header}><div><p className={styles.eyebrow}><Activity size={14}/> TRAINING &amp; RECOVERY</p><h2>Recorded activity &amp; cycle details</h2><p className={styles.subtitle}>Full saved history · {format(history.from)} – {format(history.through)}</p></div></header>
  <div className={styles.note}><p>Gaps mean no known value, not zero. {days.some(day=>day.distanceKnown<day.runCount||day.durationKnown<day.runCount)?'Some run totals are partial; known-run coverage is shown in the daily table. ':''}Recovery uses local sleep completion; rows without that timestamp are marked provisional. Strain and expenditure cover the physiological cycle, with later totals withheld from earlier dates.</p></div>
  <details className={styles.values}><summary>Completed WHOOP cycles · {completedCycles.length} periods</summary><p className={styles.shareNote}>Cycles completed within this range, shown as their full periods. These estimates are not calendar-day food totals, and running calories are not added to them.</p>{completedCycles.length?<div className={styles.tableScroll}><table><thead><tr><th>Full cycle period</th><th>Estimated kcal</th><th>Strain</th><th>Recovery</th><th>Sleep</th><th>Attribution</th></tr></thead><tbody>{completedCycles.map(cycle=><tr key={cycle.id} id={cycle.id}><th>{cycle.localStart} → {cycle.localEnd}</th><td>{cycle.expenditureKcal?.toLocaleString()??'—'}</td><td>{cycle.strain??'—'}</td><td>{cycle.recovery==null?'—':`${cycle.recovery}%`}</td><td>{cycle.sleepHours==null?'—':`${cycle.sleepHours.toFixed(1)} h`}</td><td>{cycle.recoveryDate??'Unknown date'} · {cycle.dateBasis==='sleep-completion'?'sleep ended':cycle.dateBasis==='cycle-start-fallback'?'provisional cycle start':'unknown'}</td></tr>)}</tbody></table></div>:<p className={styles.shareNote}>No completed cycle is available in this range.</p>}</details>
  <details className={styles.values}><summary>Daily activity & cycle estimates</summary><div className={styles.tableScroll}><table><thead><tr><th>Date</th><th>Run miles</th><th>Minutes</th><th>Recovery</th><th>Strain</th><th>Cycle kcal</th><th>WHOOP period</th></tr></thead><tbody>{days.map(day=><tr key={day.date}><th>{format(day.date)}</th><td>{day.miles??'—'}{day.distanceKnown<day.runCount&&` (${day.distanceKnown}/${day.runCount} runs known)`}</td><td>{day.minutes??'—'}{day.durationKnown<day.runCount&&` (${day.durationKnown}/${day.runCount} runs known)`}</td><td>{day.recovery==null?'—':`${day.recovery}%`}{day.recoveryDateBasis==='cycle-start-fallback'?' · provisional':''}</td><td>{day.strain??'—'}</td><td>{day.burn??'—'}{day.cycleMetricsScope==='ongoing-cycle'?' · in progress':''}</td><td>{day.period??'—'}</td></tr>)}</tbody></table></div></details>
 </section>;
}

