"use client";
import { useMemo } from 'react';
import { Flame, Footprints, Moon, Sparkles, Utensils } from 'lucide-react';
import { summarize, type Entry } from '@/lib/domain';
import { recoveryForDate } from '@/lib/recovery-context';
import { overviewEnergy } from '@/lib/overview-energy';
import { calendarDayEnergy } from '@/lib/calendar-energy';
import { formatEtlPercentBounds, nutritionHistory, shareExplanation } from '@/lib/nutrition-history';
import { milesFromMeters } from '@/lib/run-distance';
import styles from './journal-layout.module.css';
const amount=(n:number|null|undefined,unit='')=>n==null?'—':`${n.toLocaleString('en-US',{maximumFractionDigits:1})}${unit}`;
export function TodayOverview({records,date,onAdjust,onConnections,onClassify}:{records:Entry[];date:string;onAdjust:()=>void;onConnections:()=>void;onClassify:()=>void}) {
 const summary=useMemo(()=>summarize(records,date),[records,date]);
 const recovery=useMemo(()=>recoveryForDate(records,date,summary.profile.timezone,summary.generatedAt).selected,[records,date,summary.profile.timezone,summary.generatedAt]);
 const nutrition=useMemo(()=>nutritionHistory(records,date,1)[0],[records,date]);
 const runs=summary.workouts.filter(r=>/run|treadmill/i.test(r.data.sport));
 const knownDistance=runs.filter(r=>r.data.distanceMeters!=null),knownDuration=runs.filter(r=>r.data.durationSec!=null);
 const distance=knownDistance.length?milesFromMeters(knownDistance.reduce((n,r)=>n+r.data.distanceMeters!,0)):null;
 const minutes=knownDuration.length?knownDuration.reduce((n,r)=>n+r.data.durationSec!,0)/60:null;
 const {cycles}=useMemo(()=>overviewEnergy(records,summary.recovery,recovery?.id??null,date,summary.profile.timezone,summary.generatedAt),[records,summary,recovery?.id,date]);
 const daily=useMemo(()=>calendarDayEnergy(records,date,summary.generatedAt),[records,date,summary.generatedAt]);
 const burn=daily.burnKcal,scale=Math.max(summary.totals.calories??0,burn??0,1);
 const etlValue=nutrition.etlPercentBounds
  ? formatEtlPercentBounds(nutrition.etlPercentBounds)
  : nutrition.etlPercent==null?'—':amount(nutrition.etlPercent,'%');
 const etlStatus=nutrition.etlPercentBounds
  ? 'Possible range · review a legacy entry'
  : nutrition.etlPercent==null?'Not enough classified intake'
  : nutrition.etlPercentRange?'Reviewed daily estimate':'Classified intake';
 const clockFormatter=useMemo(()=>new Intl.DateTimeFormat('en-US',{timeZone:summary.profile.timezone,month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}),[summary.profile.timezone]);
 const clock=(instant:string|null)=>instant?clockFormatter.format(new Date(instant)):'ongoing';
 return <section className={styles.dailyOverview} aria-labelledby="daily-signals-heading">
  <header className={styles.overviewHeader}>
   <div><p className="eyebrow">TODAY AT A GLANCE</p><h2 id="daily-signals-heading">Your daily signals</h2></div>
   <span>Updated from your journal and connected records</span>
  </header>
  <dl className={styles.metricRail}>
   <div className={`${styles.metric} ${styles.etlMetric}`}>
    <dt>ETL balance</dt><dd>{etlValue}</dd><span>{etlStatus}</span>
    {summary.meals.length>0&&nutrition.shareStatus!=='known'&&<button type="button" className={styles.metricAction} onClick={onClassify}><Sparkles size={13}/> Review & classify</button>}
    <small className="sr-only">{shareExplanation[nutrition.shareStatus]}</small>
   </div>
   <div className={`${styles.metric} ${styles.foodMetric}`}>
    <dt>Food logged</dt><dd>{amount(summary.totals.calories)}<small> kcal</small></dd>
    <span>{summary.nutritionSource==='historical-summary'?'Historical daily estimate':summary.meals.length?`${summary.meals.length} ${summary.meals.length===1?'entry':'entries'}`:'No food logged'}</span>
   </div>
   <div className={`${styles.metric} ${styles.recoveryMetric}`}>
    <dt>Recovery</dt><dd>{amount(recovery?.recovery,'%')}</dd><span>{recovery?'WHOOP recovery':'No recovery synced'}</span>
   </div>
   <div className={`${styles.metric} ${styles.strainMetric}`}>
    <dt>Strain</dt><dd>{amount(recovery?.strain)}{recovery?.strain!=null&&<small> / 21</small>}</dd><span>{recovery?'WHOOP cycle score':'No strain synced'}</span>
   </div>
  </dl>
  <div className={styles.overview}>
  <section className={`card ${styles.energy}`}>
   <div className={styles.sectionHead}><h2>Food & energy</h2><button type="button" className="text-button" onClick={onAdjust}>Daily target</button></div>
   <div className={styles.energyPair}>
    <div><span><Utensils size={15}/>Food logged</span><strong>{amount(summary.totals.calories)}<small>kcal</small></strong>
     {summary.totals.calories!=null&&<div className={styles.energyTrack} aria-hidden="true"><i style={{width:`${summary.totals.calories/scale*100}%`}}/></div>}
     <p>{summary.nutritionSource==='historical-summary'?'Historical daily estimate':summary.meals.length?`${summary.meals.length} food entries${summary.nutrientCoverage.calories.known<summary.meals.length?` · ${summary.nutrientCoverage.calories.known}/${summary.meals.length} calorie estimates known`:''}`:'No food logged yet'}</p>
    </div>
    <div><span><Flame size={15}/>Estimated calendar-day burn</span><strong>{amount(burn)}<small>kcal</small></strong>
     {burn!==null&&<div className={`${styles.energyTrack} ${styles.burnTrack}`} aria-hidden="true"><i style={{width:`${burn/scale*100}%`}}/></div>}
     <p>{daily.status==='in-progress'?'WHOOP · through last recorded reading':daily.status==='complete'?'WHOOP · full calendar day':daily.status==='overlap'?'Overlapping cycle coverage':daily.status==='partial'?'Incomplete day coverage':'WHOOP estimate unavailable'}</p>
    </div>
   </div>
   {daily.asOf&&<p className={styles.period}>{clock(daily.periodStart)} → {clock(daily.asOf)} · {summary.profile.timezone}</p>}
   <p className={styles.smallNote}>Food and burn use the same local calendar date. WHOOP cycle energy is allocated by elapsed time, so burn is approximate. Today's estimate stops at the last recorded reading. Workout calories are not added again. <button type="button" className="text-button" onClick={onConnections}>Sync WHOOP</button></p>
   {cycles.length>0&&<details className={styles.smallDetails}><summary>Source WHOOP cycle details ({cycles.length})</summary><dl>{cycles.map(c=><div key={c.id} id={c.id}><dt>{clock(c.start)} → {clock(c.end)}{c.cycleMetricsScope==='after-selected-period'?' · not yet completed':c.cycleMetricsScope==='ongoing-cycle'?' · in progress':''}</dt><dd>{amount(c.expenditureKcal,' kcal')}</dd></div>)}</dl></details>}
   <div className={styles.macros}>
    {(['protein','carbs','fat','fiber'] as const).map(key=><div key={key}><span>{key==='carbs'?'Carbohydrate':key}</span><strong>{amount(summary.totals[key])}<small>g</small></strong><small>{summary.nutritionSource==='historical-summary'?'Source estimate':summary.nutrientCoverage[key].known<summary.meals.length?`${summary.nutrientCoverage[key].known}/${summary.meals.length} meals known`:'Recorded amount'}{key==='protein'?' · usual priority 120–135 g':''}</small></div>)}
   </div>
  </section>
  <section className={`card ${styles.movement}`}>
   <div className={styles.sectionHead}><h2><Footprints size={18}/>Running & recovery</h2></div>
   <div className={styles.runHeadline}><strong>{amount(distance)}<small>mi</small></strong><span>{minutes==null?'No recorded run duration':`${amount(minutes)} minutes`}{runs.length>1?` · ${runs.length} runs`:''}</span></div>
   {runs.length>0&&(knownDistance.length<runs.length||knownDuration.length<runs.length)&&<p className={styles.smallNote}>Known distance for {knownDistance.length}/{runs.length} runs · duration for {knownDuration.length}/{runs.length}. Totals are partial.</p>}
   {runs.length?<div className={styles.runList}>{runs.map(run=><div id={run.id} key={run.id}><strong>{run.data.title}</strong><span>{run.source==='strava'?'Strava':'Recorded run'} · {amount(run.data.distanceMeters==null?null:milesFromMeters(run.data.distanceMeters),' mi')} · {amount(run.data.durationSec==null?null:run.data.durationSec/60,' min')}{run.data.avgHr!=null?` · ${amount(run.data.avgHr)} bpm`:''}</span></div>)}</div>:<p className={styles.smallNote}>No run is recorded for this date. <button type="button" className="text-button" onClick={onConnections}>Check connections</button></p>}
   <div className={styles.recoveryPair}><div><span>WHOOP recovery</span><strong>{amount(recovery?.recovery,'%')}</strong></div><div><span><Moon size={12}/>Sleep</span><strong>{amount(recovery?.sleepHours,' h')}</strong></div><div><span>WHOOP strain</span><strong>{amount(recovery?.strain)}</strong></div></div>
   {recovery&&<p className={styles.smallNote}>{recovery.dateBasis==='sleep-completion'?`Sleep ended ${recovery.sleepCompletedLocal}.`:'Sleep completion time is missing; this date is provisional.'} Strain is a WHOOP cycle score (0–21), not a calendar-day total.</p>}
   {summary.plans[0]&&<div className={styles.nextRun}><small>UP NEXT · {summary.plans[0].localDate}</small><strong>{summary.plans[0].data.title}</strong><span>{amount(summary.plans[0].data.durationSec==null?null:summary.plans[0].data.durationSec/60,' min')} · {summary.plans[0].data.intensity||'Effort unspecified'}</span></div>}
  </section>
  </div>
 </section>;
}

