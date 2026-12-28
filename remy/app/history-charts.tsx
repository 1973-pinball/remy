"use client";

import { useMemo, useState } from 'react';
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis, ScatterChart, Scatter } from 'recharts';
import { addDays, localDate, profileOf, type Entry } from '@/lib/domain';
import { exertionHistory } from '@/lib/exertion-history';
import { rollingHistory, calendarDays, regressionObservations, interpolatedRegressionObservations, fitEnergyRegression, cumulativeEnergyWeight, type HistoryRange, type Observation } from '@/lib/history-analytics';
import type { NutritionHistoryDay } from '@/lib/nutrition-history';
import type { WeightHistoryPoint } from '@/lib/weight-history';
import type { EnergyPoint } from '@/lib/energy-chart-window';
import styles from './nutrition-trends.module.css';

const format=(date:string)=>new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',timeZone:'UTC'}).format(new Date(date+'T12:00:00Z'));
const number=(n:number|null,digits=2)=>n===null?'—':n.toLocaleString('en-US',{maximumFractionDigits:digits});
type Series={key:string;label:string;color:string;observations:Observation[];sum?:boolean;onlyObserved?:boolean};
type PlotRow={date:string;[key:string]:string|number|null};
const colors = {
  violet: 'var(--primary)',
  gold: '#f1bf5a',
  cyan: '#65d4ff',
  mint: '#8be66b',
};
const gridStroke = 'var(--border)';
const axisColor = 'var(--muted-foreground)';
const axisTick = { fill: axisColor, fontSize: 11 };
const cursor = { stroke: axisColor, strokeOpacity: 0.5 };
const activeDot = { r: 5, stroke: 'var(--card)' };

function MetricChart({title,unit,series,dates,window,raw,domain,zero=false}:{title:string;unit:string;series:Series[];dates:string[];window:number;raw:boolean;domain?:[number,number];zero?:boolean}) {
 const [hidden,setHidden]=useState<string[]>([]);
 const rows=useMemo(()=>{
  const plot:PlotRow[]=dates.map(date=>({date}));
  for(const s of series){
   const index=new Map(s.observations.map(o=>[o.date,o.value]));
   const rolling=rollingHistory(s.observations,dates,window,s.sum);
   rolling.forEach((o,i)=>{
    const actual=index.get(o.date)??null;
    plot[i][s.key]=s.onlyObserved&&actual===null?null:o.value;
    plot[i][s.key+'Count']=o.count;
    plot[i][s.key+'Raw']=actual;
   });
  }
  return plot;
 },[series,dates,window]);
 const active=series.filter(s=>!hidden.includes(s.key));
 const hasData=rows.some(row=>active.some(s=>row[s.key]!==null||(raw&&row[s.key+'Raw']!==null)));
 const showLegend=series.length>1;
 return <section className={styles.panel}>
  <div className={styles.panelHeader}><div><h3>{title}</h3><p>{unit} · {window===1?'Daily':`${window}-day ${series.some(s=>s.sum)?'total':'average'}`}</p></div></div>
  {showLegend&&<div className={styles.legend} role="group" aria-label={`Visible ${title} series`}>{series.map(s=><button type="button" key={s.key} aria-pressed={!hidden.includes(s.key)} onClick={()=>setHidden(old=>old.includes(s.key)?old.filter(k=>k!==s.key):[...old,s.key])}><i style={{background:s.color}}/>{s.label}</button>)}</div>}
  <div className={styles.chart} aria-label={`${title} history chart`}>
   {hasData?<ResponsiveContainer width="100%" height="100%" initialDimension={{width:320,height:220}}>
    <LineChart data={rows} accessibilityLayer margin={{top:12,right:12,left:0,bottom:4}}>
     <CartesianGrid vertical={false} stroke={gridStroke} strokeDasharray="3 4"/>
     <XAxis dataKey="date" tickFormatter={format} tick={axisTick} tickLine={false} axisLine={false} minTickGap={38} interval="preserveStartEnd"/>
     <YAxis width={49} domain={domain??(zero||series.some(s=>s.onlyObserved)?['auto','auto']:[0,'auto'])} tick={axisTick} axisLine={false} tickLine={false} tickCount={5} tickFormatter={n=>number(Number(n),1)}/>
     {zero&&<ReferenceLine y={0} stroke={axisColor} strokeOpacity={0.65} strokeDasharray="4 4"/>}
     <Tooltip filterNull={false} cursor={cursor} content={({active:show,payload})=>{
      const row=payload?.[0]?.payload as PlotRow|undefined;
      return show&&row?<div className={styles.tooltip}><strong>{format(String(row.date))}, {String(row.date).slice(0,4)}</strong><dl>{active.map(s=><div key={s.key}><dt><i style={{background:s.color}}/>{s.label}</dt><dd>{number(row[s.key] as number|null,1)} {unit}<small>{row[s.key+'Count']}/{window} {s.onlyObserved?'dated readings':'dates'}{raw&&window>1?` · daily ${number(row[s.key+'Raw'] as number|null,1)}`:''}</small></dd></div>)}</dl></div>:null;
     }}/>
     {active.map(s=><Line key={s.key} dataKey={s.key} name={s.label} stroke={s.color} fill={s.color} strokeWidth={2.5} dot={s.onlyObserved?{r:3}:rows.length<40?{r:2}:false} activeDot={activeDot} connectNulls={!!s.onlyObserved} isAnimationActive={false}/>)}
     {raw&&window>1&&active.map(s=><Line key={s.key+'Raw'} dataKey={s.key+'Raw'} name={s.label+' daily'} stroke="none" dot={{r:2,fill:s.color,fillOpacity:.35,stroke:'none'}} activeDot={{...activeDot,r:3,fill:s.color}} connectNulls={false} isAnimationActive={false}/>)}
    </LineChart>
   </ResponsiveContainer>:<p className={styles.noSeries}>No known values for this selection.</p>}
  </div>
 </section>;
}
function WindowInput({label,value,setValue,min=1}:{label:string;value:number;setValue:(value:number)=>void;min?:number}) {
 const [draft,setDraft]=useState(String(value));
 return <label className={styles.windowInput}>{label}<input type="number" min={min} max={90} step={1} value={draft} onChange={e=>{
  const next=e.target.value;setDraft(next);const n=Number(next);if(next&&Number.isInteger(n)&&n>=min&&n<=90)setValue(n);
 }} onBlur={()=>setDraft(String(value))}/><span>days</span></label>;
}
function CumulativePanel({days,weights,from,through,window}:{days:Parameters<typeof cumulativeEnergyWeight>[0];weights:WeightHistoryPoint[];from:string;through:string;window:number}) {
 const result=useMemo(()=>cumulativeEnergyWeight(days,weights,from,through,window),[days,weights,from,through,window]);
 const {rows}=result;
 return <section className={`${styles.panel} ${styles.regressionPanel}`} aria-labelledby="cumulative-energy-title">
  <div className={styles.panelHeader}><div><h3 id="cumulative-energy-title">Cumulative calorie balance vs. smoothed weight</h3><p>Same calendar dates · separate scales</p></div></div>
  <div className={styles.regressionStats}>
   <div><span>Logged net subtotal (kcal)</span><strong>{number(result.totalKcal,0)}</strong></div>
   <div><span>Matched days</span><strong>{result.matchedDays}/{result.totalDays}</strong></div>
   <div><span>Verified food-log days</span><strong>{result.verifiedDays}/{result.matchedDays}</strong></div>
  </div>
  <p className={styles.shareNote}>Subtotal starts at zero for this lookback and sums only matched logged intake minus estimated burn. Missing days leave gaps and are not estimated; unverified food logs are included. This is not a measured total energy balance.</p>
  <div className={styles.cumulativePlots}>
   <div><div className={styles.legend}><span><i style={{background:colors.violet}}/>Cumulative logged net (kcal)</span></div>
    <div className={styles.chart} aria-label="Cumulative logged calorie balance chart">{result.matchedDays>0?<ResponsiveContainer width="100%" height="100%" initialDimension={{width:320,height:220}}>
     <LineChart data={rows} accessibilityLayer margin={{top:12,right:12,left:0,bottom:4}}>
      <CartesianGrid vertical={false} stroke={gridStroke} strokeDasharray="3 4"/>
      <XAxis dataKey="date" tickFormatter={format} tick={axisTick} tickLine={false} axisLine={false} minTickGap={38} interval="preserveStartEnd"/>
      <YAxis width={57} domain={[(min:number)=>Math.min(0,min),(max:number)=>Math.max(0,max)]} tick={axisTick} axisLine={false} tickLine={false} tickCount={5} tickFormatter={n=>Math.abs(Number(n))>=1000?number(Number(n)/1000,1)+'k':number(Number(n),0)}/>
      <ReferenceLine y={0} stroke={axisColor} strokeOpacity={0.65} strokeDasharray="4 4"/>
      <Tooltip filterNull={false} cursor={cursor} content={({active,payload})=>{const row=payload?.[0]?.payload as typeof rows[number]|undefined;return active&&row?<div className={styles.tooltip}><strong>{format(row.date)}, {row.date.slice(0,4)}</strong><p>{row.cumulativeKcal===null?'No matched energy for this date':number(row.cumulativeKcal,0)+' kcal logged subtotal'}</p><p>{row.matchedDays}/{row.elapsedDays} matched days · {row.verifiedDays} verified</p></div>:null;}}/>
      <Line dataKey="cumulativeKcal" name="Cumulative logged net" stroke={colors.violet} fill={colors.violet} strokeWidth={2} dot={{r:2}} activeDot={activeDot} connectNulls={false} isAnimationActive={false}/>
     </LineChart>
    </ResponsiveContainer>:<p className={styles.noSeries}>No matched energy days in this lookback.</p>}</div>
   </div>
   <div><div className={styles.legend}><span><i style={{background:colors.cyan}}/>{window}-day smoothed weight (lb)</span></div>
    <div className={styles.chart} aria-label="Smoothed dated weight chart">{rows.some(r=>r.weightLb!==null)?<ResponsiveContainer width="100%" height="100%" initialDimension={{width:320,height:220}}>
     <LineChart data={rows} accessibilityLayer margin={{top:12,right:12,left:0,bottom:4}}>
      <CartesianGrid vertical={false} stroke={gridStroke} strokeDasharray="3 4"/>
      <XAxis dataKey="date" tickFormatter={format} tick={axisTick} tickLine={false} axisLine={false} minTickGap={38} interval="preserveStartEnd"/>
      <YAxis width={57} domain={['auto','auto']} tick={axisTick} axisLine={false} tickLine={false} tickCount={5} tickFormatter={n=>number(Number(n),1)}/>
      <Tooltip filterNull={false} cursor={cursor} content={({active,payload})=>{const row=payload?.[0]?.payload as typeof rows[number]|undefined;return active&&row?<div className={styles.tooltip}><strong>{format(row.date)}, {row.date.slice(0,4)}</strong><p>{row.weightLb===null?'No dated weigh-in':number(row.weightLb,1)+' lb · '+row.weightCount+' dated readings in trailing window'}</p></div>:null;}}/>
      <Line dataKey="weightLb" name="Smoothed weight" stroke={colors.cyan} fill={colors.cyan} strokeWidth={2.5} dot={{r:3}} activeDot={activeDot} connectNulls isAnimationActive={false}/>
     </LineChart>
    </ResponsiveContainer>:<p className={styles.noSeries}>No dated weigh-ins in this lookback.</p>}</div>
   </div>
  </div>
  <p className={styles.shareNote}>Weight is averaged over the selected rolling calendar window and plotted only at dated weigh-ins. Connected points guide the eye; intervening weights are unknown. Comparing the two trajectories is descriptive, not a regression or proof of causation.</p>
 </section>;
}
function RegressionPanel({days,weights,from,through}:{days:Parameters<typeof regressionObservations>[0];weights:WeightHistoryPoint[];from:string;through:string}) {
 const [window,setWindow]=useState(7),[includeUnverified,setIncludeUnverified]=useState(true),[coverage,setCoverage]=useState(80),[interpolate,setInterpolate]=useState(false);
 const sample=useMemo(()=>(interpolate?interpolatedRegressionObservations:regressionObservations)(days,weights,from,through,window,includeUnverified,coverage),[days,weights,from,through,window,includeUnverified,coverage,interpolate]);
 const fit=useMemo(()=>fitEnergyRegression(sample.points),[sample]);
 const comparison=useMemo(()=>[7,14,21,28].map(target=>{
  const result=(interpolate?interpolatedRegressionObservations:regressionObservations)(days,weights,from,through,target,includeUnverified,coverage);
  return {target,result,fit:fitEnergyRegression(result.points)};
 }),[days,weights,from,through,includeUnverified,coverage,interpolate]);
 const fitted=fit&&sample.points.length?[
  {x:Math.min(...sample.points.map(p=>p.x)),y:0},
  {x:Math.max(...sample.points.map(p=>p.x)),y:0},
 ].map(p=>({...p,y:fit.intercept+fit.slope*p.x})): [];
 return <section className={`${styles.panel} ${styles.regressionPanel}`} aria-labelledby="energy-regression-title">
  <div className={styles.panelHeader}><div><h3 id="energy-regression-title">Energy balance vs. weight change</h3><p>Descriptive regression of saved weight change on logged energy balance</p></div></div>
  <div className={styles.historyControls}><WindowInput label="Target regression window" min={3} value={window} setValue={setWindow}/><label className={styles.historyCheck}><input type="checkbox" checked={includeUnverified} onChange={e=>setIncludeUnverified(e.target.checked)}/>Include unverified food-log coverage</label><label className={styles.windowInput}>Minimum matched days<select value={coverage} onChange={e=>setCoverage(Number(e.target.value))}>{[50,60,70,80,90,100].map(n=><option key={n} value={n}>{n}%</option>)}</select></label><label className={styles.historyCheck}><input type="checkbox" checked={interpolate} onChange={e=>setInterpolate(e.target.checked)}/>Interpolate weigh-ins (exploratory)</label></div><p className={styles.shareNote}>{interpolate||includeUnverified||coverage<100?'Exploratory · incomplete coverage can bias estimates.':'Strict · all intervening days must have complete food and burn coverage.'} {sample.datedWeights} dated weigh-ins in this lookback. {interpolate&&`Fixed calendar intervals, with linear interpolation only between weigh-ins no more than 28 days apart. ${sample.points.reduce((sum,p)=>sum+(p.estimatedEndpoints??0),0)}/${sample.points.length*2} included endpoints are estimated; estimates are not independent measurements.`}</p>
  <div className={styles.regressionStats}>
   {([{label:'Correlation',value:fit?.r??null},{label:'R²',value:fit?.rSquared??null},{label:'Beta',value:fit?.slope??null},{label:'Intercept',value:fit?.intercept??null}] as const).map(s=><div key={s.label}><span>{s.label}</span><strong>{number(s.value,3)}</strong></div>)}
   <div><span>Observations</span><strong>{sample.points.length}/{sample.blocks}</strong></div>
  </div>
  <div className={styles.windowComparison}><h4>Compare regression windows</h4><div className={styles.tableScroll}><table><thead><tr><th scope="col">Target</th><th scope="col">Used / candidates</th><th scope="col">r</th><th scope="col">R²</th><th scope="col">Beta</th>{interpolate&&<th scope="col">Estimated ends</th>}</tr></thead><tbody>{comparison.map(c=><tr key={c.target}><th scope="row">{c.target}d</th><td>{c.result.points.length}/{c.result.blocks}</td><td>{number(c.fit?.r??null,3)}</td><td>{number(c.fit?.rSquared??null,3)}</td><td>{number(c.fit?.slope??null,3)}</td>{interpolate&&<td>{c.result.points.reduce((sum,p)=>sum+(p.estimatedEndpoints??0),0)}/{c.result.points.length*2}</td>}</tr>)}</tbody></table></div><p className={styles.shareNote}>Same lookback and coverage settings; interval sets differ. Small samples can produce extreme correlations. {interpolate&&"Estimated endpoints can introduce dependency and distort correlations. "}Beta is lb/week per 1,000 kcal/day.</p></div>
  {sample.points.length>0?<div className={styles.regressionChart} aria-label="Scatter plot of energy balance versus change in weight">
   <ResponsiveContainer width="100%" height="100%" initialDimension={{width:330,height:270}}>
    <ScatterChart margin={{left:0,right:18,top:16,bottom:32}}>
     <CartesianGrid stroke={gridStroke} strokeDasharray="3 4"/>
     <XAxis type="number" dataKey="x" name="Net logged energy" unit="" tickCount={5} tick={axisTick} axisLine={{stroke:gridStroke}} tickLine={{stroke:gridStroke}} domain={['auto','auto']} label={{value:'Matched net energy (1,000 kcal/day)',position:'bottom',offset:12,...axisTick}}/>
     <YAxis type="number" dataKey="y" name="Weight change" width={44} tickCount={5} tick={axisTick} axisLine={{stroke:gridStroke}} tickLine={{stroke:gridStroke}} domain={['auto','auto']} label={{value:'lb/week',angle:-90,position:'insideLeft',...axisTick,fontSize:10}}/>
     <ReferenceLine x={0} stroke={axisColor} strokeOpacity={0.65} strokeDasharray="4 3"/>
     <ReferenceLine y={0} stroke={axisColor} strokeOpacity={0.65} strokeDasharray="4 3"/>
     <Tooltip cursor={cursor} content={({active,payload})=>{const p=payload?.[0]?.payload;return active&&p?<div className={styles.tooltip}><strong>{p.from?`${format(p.from)} – ${format(p.through)}`:'Fitted value'}</strong><p>{number(p.x*1000,0)} kcal/day · {number(p.y)} lb/week{p.days?` · ${p.matchedDays}/${p.days} matched days · ${p.verifiedDays} verified${interpolate?` · ${p.estimatedEndpoints??0}/2 estimated endpoints`:""}`:''}</p></div>:null;}}/>
     <Scatter name="Observed windows" data={sample.points} fill={colors.violet} isAnimationActive={false}/>
     {fitted.length>0&&<Scatter name="OLS fit" data={fitted} line={{stroke:colors.cyan,strokeWidth:2}} shape={()=> <g/>} isAnimationActive={false}/>}
    </ScatterChart>
   </ResponsiveContainer>
  </div>:<p className={styles.classificationEmpty}>No eligible intervals yet. Try a longer target window or review missing weigh-in or energy coverage.</p>}
  <p className={styles.shareNote}>{fit?`Beta: lb/week per 1,000 kcal/day; intercept: lb/week at zero logged net energy. ${interpolate?"Confidence interval omitted because interpolated weights are dependent.":`Approximate 95% slope interval: ${number(fit.slopeInterval[0],3)} to ${number(fit.slopeInterval[1],3)} (ordinary OLS assumptions; uncertainty may be understated).`} `:'At least three eligible observations with different net energy values are required to fit a line. '}{sample.missingWeight} candidate intervals lacked suitable weigh-in spacing; {sample.missingEnergy} fell below matched-day coverage.</p>
  <details className={styles.values}><summary>Method and coverage</summary><p className={styles.shareNote}>{interpolate?"Start at the first dated weigh-in and use fixed non-overlapping target-length calendar windows. Estimate only bracketed endpoints within gaps of at most 28 days; no extrapolation. Keep estimates out of the headline weight plots.":"Start and end at dated weigh-ins, selecting the nearest interval to the target length (half to twice the target)."} Energy dates never overlap; adjacent intervals can share a weigh-in, so residuals may be dependent. X is the average logged net energy on matched dates only, not an imputed full-period balance; Y is weight change normalized to lb/week (estimated endpoints in interpolation mode). Unknown-date WHOOP profile weights are excluded. Known partial meal totals and incomplete burn are excluded. The exploratory switch permits logged estimates not marked complete; the minimum coverage setting determines how many intervening dates must be matched. Missing dates are not zero or inferred. The fit does not establish causation, measurement accuracy, or dietary needs.</p>
  <div className={styles.tableScroll}><table><thead><tr><th>Interval</th><th>Matched days</th><th>Weight change rate</th><th>Result</th></tr></thead><tbody>{sample.points.map(p=><tr key={p.from+':'+p.through}><th>{p.from} – {p.through}</th><td>{p.matchedDays}/{p.days} ({number(p.coverage,0)}%)</td><td>{number(p.y)} lb/week</td><td>Included · {p.verifiedDays} verified days{interpolate?` · ${p.estimatedEndpoints??0}/2 estimated endpoints`:""}</td></tr>)}{sample.excluded.map(p=><tr key={p.from+':'+p.through}><th>{p.from} – {p.through}</th><td>{p.matchedDays}/{p.days}</td><td>—</td><td>Excluded · {p.reason}</td></tr>)}</tbody></table></div></details>
 </section>;
}
export function HistoryCharts({records,selectedDate,nutrition,energy,weights}:{records:Entry[];selectedDate:string;nutrition:NutritionHistoryDay[];energy:EnergyPoint[];weights:WeightHistoryPoint[]}) {
 const [range,setRange]=useState<HistoryRange>(180),[window,setWindow]=useState(7),[raw,setRaw]=useState(false);
 const yesterday=addDays(localDate(new Date(),profileOf(records).timezone),-1),through=selectedDate<yesterday?selectedDate:yesterday;
 const firstRecord=records.filter(e=>!e.deleted&&e.localDate&&['meal','dailySummary','day','workout','recovery'].includes(e.kind)&&e.localDate<=through).map(e=>e.localDate!).sort()[0];
 const from=range==='all'?[firstRecord,energy[0]?.date,weights[0]?.date].filter((d):d is string=>!!d&&d<=through).sort()[0]??through:addDays(through,1-range);
 const dates=useMemo(()=>Array.from({length:Math.max(0,calendarDays(from,through))},(_,i)=>addDays(from,i)),[from,through]);
 const training=useMemo(()=>exertionHistory(records,through,calendarDays(addDays(from,1-window),through)),[records,from,through,window]);
 const firstRun=records.filter(e=>!e.deleted&&e.kind==='workout'&&e.localDate&&/run|treadmill/i.test(String(e.data.sport))).map(e=>e.localDate!).sort()[0];
 const series=useMemo(()=>{
  const make=(key:string,label:string,color:string,observations:Observation[],extras:Partial<Series>={}):Series=>({key,label,color,observations,...extras});
  const e=(key:'calories'|'burnKcal'|'netKcal',label:string,color:string)=>make(key,label,color,energy.map(d=>({date:d.date,value:d[key]})));
  const n=(key:'protein'|'carbs'|'fat'|'fiber',label:string,color:string)=>make(key,label,color,nutrition.map(d=>({date:d.date,value:d[key]})));
  const share=(key:'etlPercent'|'flexPercent'|'runFuelPercent',label:string,color:string)=>make(key,label,color,nutrition.map(d=>({date:d.date,value:d[key],weight:d.calories??0})));
  return {
   energy:[e('calories','Logged food',colors.violet),e('burnKcal','Estimated burn',colors.gold)],
   net:[e('netKcal','Logged − burned',colors.violet)],
   weight:[make('weight','Weight',colors.cyan,weights.map(w=>({date:w.date,value:w.weightLb})),{onlyObserved:true})],
   nutrients:[n('protein','Protein',colors.violet),n('carbs','Carbs',colors.gold),n('fat','Fat',colors.cyan),n('fiber','Fiber',colors.mint)],
   shares:[share('etlPercent','ETL',colors.violet),share('flexPercent','Flex',colors.gold),share('runFuelPercent','Running fuel',colors.cyan)],
   running:[make('miles','Saved distance',colors.violet,training.map(d=>({date:d.date,value:d.runCount===0&&firstRun&&d.date>=firstRun?0:d.distanceKnown===d.runCount?d.miles:null})),{sum:true})],
   duration:[make('minutes','Saved duration',colors.gold,training.map(d=>({date:d.date,value:d.runCount===0&&firstRun&&d.date>=firstRun?0:d.durationKnown===d.runCount?d.minutes:null})),{sum:true})],
   recovery:[make('recovery','Recovery',colors.mint,training.map(d=>({date:d.date,value:d.recovery})))],
   strain:[make('strain','Strain',colors.gold,training.map(d=>({date:d.date,value:d.strain})))],
   sleep:[make('sleep','Sleep',colors.cyan,training.map(d=>({date:d.date,value:d.sleepHours})))],
  };
 },[energy,nutrition,weights,training,firstRun]);
 const regressionDays=useMemo(()=>{
  const intake=new Map(nutrition.map(d=>[d.date,d]));
  return energy.map(d=>{
   const food=intake.get(d.date);
   const coverage=food?.coverage.calories;
   return {date:d.date,netKcal:coverage&&coverage.total>0&&coverage.known===coverage.total?d.netKcal:null,complete:!!food?.foodComplete};
  });
 },[energy,nutrition]);
 return <>
  <div className={styles.chartHeading}><div><h3>History trends</h3><p>Through {format(through)}, {through.slice(0,4)} · completed local dates</p></div></div>
  <div className={styles.historyControls}>
   <div className={styles.ranges} role="group" aria-label="History charts lookback">{([30,90,180,365,'all'] as const).map(option=><button type="button" key={option} aria-pressed={range===option} onClick={()=>setRange(option)}>{option==='all'?'All':option===365?'1Y':`${option}D`}</button>)}</div>
   <WindowInput label="Rolling window" value={window} setValue={setWindow}/><label className={styles.historyCheck}><input type="checkbox" checked={raw} onChange={e=>setRaw(e.target.checked)}/>Show daily points</label>
  </div>
  <p className={styles.shareNote}>Each rolling average uses known values within the selected calendar window, with coverage in the tooltip. ETL shares are calorie-weighted. Running totals require a full window of saved-run coverage; missing syncs can understate them. Weight is plotted only on observed dates, not filled forward. Estimates are not measured daily energy balance.</p>
  <div className={styles.analyticsGrid}>
   <MetricChart title="Food & estimated burn" unit="kcal/day" series={series.energy} dates={dates} window={window} raw={raw}/>
   <MetricChart title="Logged energy balance" unit="kcal/day" series={series.net} dates={dates} window={window} raw={raw} zero/>
   <MetricChart title="Weight" unit="lb" series={series.weight} dates={dates} window={window} raw={raw}/>
   <MetricChart title="Nutrients" unit="g/day" series={series.nutrients} dates={dates} window={window} raw={raw}/>
   <MetricChart title="Eat to Live balance" unit="%" series={series.shares} dates={dates} window={window} raw={raw} domain={[0,100]}/>
   <MetricChart title="Running distance" unit="mi" series={series.running} dates={dates} window={window} raw={raw}/>
   <MetricChart title="Running duration" unit="min" series={series.duration} dates={dates} window={window} raw={raw}/>
   <MetricChart title="WHOOP recovery" unit="%" series={series.recovery} dates={dates} window={window} raw={raw} domain={[0,100]}/>
   <MetricChart title="WHOOP sleep" unit="h" series={series.sleep} dates={dates} window={window} raw={raw}/>
   <MetricChart title="WHOOP strain" unit="score" series={series.strain} dates={dates} window={window} raw={raw} domain={[0,21]}/>
  </div>
  <CumulativePanel days={regressionDays} weights={weights} from={from} through={through} window={window}/>
  <RegressionPanel days={regressionDays} weights={weights} from={from} through={through}/>
 </>;
}


