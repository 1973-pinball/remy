"use client";

import { useMemo, useState } from "react";
import { Activity, Info } from "lucide-react";
import { HistoryCharts } from "./history-charts";
import { formatEtlPercentBounds, nutritionHistory, shareExplanation, type NutritionHistoryDay } from "@/lib/nutrition-history";
import { dailyEnergyHistory, nutritionPeriodSummary, type SummaryRange } from "@/lib/thirty-day-summary";
import { weightHistory } from "@/lib/weight-history";
import { type EnergyPoint } from "@/lib/energy-chart-window";
import { localDate, profileOf, type Entry } from "@/lib/domain";
import styles from "./nutrition-trends.module.css";

const nutrients = [
  {key:"protein",label:"Protein",color:"#735191",dash:undefined},
  {key:"carbs",label:"Carbs",color:"#af8540",dash:undefined},
  {key:"fat",label:"Fat",color:"#a16e91",dash:"7 3"},
  {key:"fiber",label:"Fiber",color:"#527fa5",dash:"2 3"},
] as const;
const shares = [
  {key:"etlPercent",label:"ETL balance",color:"#735191",dash:undefined},
  {key:"flexPercent",label:"Flex",color:"#af8540",dash:"7 3"},
  {key:"runFuelPercent",label:"Running fuel",color:"#527fa5",dash:"2 3"},
] as const;
const fullDate = (date:string) => new Intl.DateTimeFormat("en-US",{month:"short",day:"numeric",year:"numeric",timeZone:"UTC"}).format(new Date(`${date}T12:00:00Z`));
const value = (amount:number|null, unit:string) => amount == null ? "Unknown" : `${amount.toLocaleString("en-US",{maximumFractionDigits:1})}${unit === "%" ? "" : " "}${unit}`;
const sourceLabel = (day:NutritionHistoryDay) => day.source === "historical-summary" ? "Historical estimate · day coverage unknown"
  : day.source === "unknown" ? "No saved intake" : day.foodComplete ? "Saved food" : "Saved food · coverage unknown";
function AverageStat({label,amount,unit,coverage,tone,signed=false}:{label:string;amount:number|null;unit:string;coverage:string;tone?:"tan"|"purple";signed?:boolean}) {
  const formatted=amount===null?'—':`${signed&&amount>0?'+':''}${amount.toLocaleString('en-US',{maximumFractionDigits:unit==='kcal/day'?0:1})}`;
  return <div className={`${styles.averageStat}${tone?` ${styles[tone]}`:''}`}>
    <dt>{label}</dt><dd>{formatted}<small>{unit}</small></dd><p>{coverage}</p>
  </div>;
}

export function NutritionTrends({records,selectedDate,onOpenDate}:{records:Entry[];selectedDate:string;onOpenDate:(date:string)=>void}) {
  const [range,setRange]=useState<SummaryRange>(30);
  const through=useMemo(()=>records.filter(e=>!e.deleted&&["meal","dailySummary"].includes(e.kind)&&e.localDate)
    .reduce((last,e)=>e.localDate!>last?e.localDate!:last,"")||selectedDate,[records,selectedDate]);
  const days=useMemo(()=>nutritionHistory(records,through,"all"),[records,through]);
  const averages=useMemo(()=>nutritionPeriodSummary(records,selectedDate,range),[records,selectedDate,range]);
  const weights=useMemo(()=>weightHistory(records),[records]);
  const energyDays=useMemo(()=>{
    const zone=profileOf(records).timezone,today=localDate(new Date(),zone);
    const cycleDates=records.filter(entry=>!entry.deleted&&entry.kind==='recovery').flatMap(entry=>[entry.data.start,entry.data.end]
      .filter((instant):instant is string=>typeof instant==='string'&&Number.isFinite(Date.parse(instant))).map(instant=>localDate(instant,zone)));
    const dates=[...days.filter(day=>day.source!=='unknown').map(day=>day.date),...weights.map(point=>point.date),...cycleDates].filter(date=>date<=today).sort();
    const start=dates[0]??through,end=dates.at(-1)??through;
    const foodByDate=new Map(days.map(day=>[day.date,day])),weightByDate=new Map(weights.map(point=>[point.date,point]));
    return dailyEnergyHistory(records,start,end).map(day=>{
      const food=foodByDate.get(day.date),weight=weightByDate.get(day.date);
      const calories=food?.calories??null;
      const netKcal=calories!==null&&Number.isFinite(calories)&&calories>=0&&day.burnStatus==='complete'&&day.burnKcal!==null&&Number.isFinite(day.burnKcal)?calories-day.burnKcal:null;
      return {...day,calories,netKcal,weightLb:weight?.weightLb??null,foodSource:food?sourceLabel(food):'No saved food for this date',weightSource:weight?.sourceLabel,rollingNetKcal:null} satisfies EnergyPoint;
    });
  },[records,days,weights,through]);
  const recorded=days.filter(day=>day.source!=="unknown").length;
  const rangeEstimates=averages.days.filter(day=>day.etlPercentRange!==null).length;
  const legacyEstimates=averages.days.filter(day=>day.shareBasis==='historical-conversation-estimate').length;
  return <section className={`card ${styles.root}`} aria-labelledby="nutrition-trends-heading">
    <header className={styles.header}>
      <div><p className={styles.eyebrow}><Activity size={14}/> YOUR SAVED HISTORY</p><h2 id="nutrition-trends-heading">Your daily averages</h2>
        <p className={styles.subtitle}>Food, estimated burn, and your Eat to Live balance.</p></div>
      <div className={styles.ranges} role="group" aria-label="Headline average lookback">{([7,14,30,"ytd","all"] as const).map(option=>
        <button type="button" key={option} aria-pressed={range===option} onClick={()=>setRange(option)}>{option==="all"?"All history":option==="ytd"?"YTD":`${option} days`}</button>)}</div>
    </header>
    <div className={styles.averageMeta}><span>{averages.dayCount?`${fullDate(averages.from)} – ${fullDate(averages.through)}`:`${averages.from.slice(0,4)} · No completed days yet`}</span><span>{averages.dayCount} completed {averages.dayCount===1?'day':'days'} · selection changes averages only</span></div>
    <dl className={styles.averageGrid} aria-label="Energy, running and nutrient averages">
      <AverageStat label="Calories eaten" amount={averages.nutrients.calories.average} unit="kcal/day" coverage={`${averages.nutrients.calories.knownDays}/${averages.dayCount} days with logged calories`} tone="purple"/>
      <AverageStat label="Estimated calories burned" amount={averages.burn.average} unit="kcal/day" coverage={`${averages.burn.knownDays}/${averages.dayCount} days covered by WHOOP`} tone="tan"/>
      <AverageStat label="Eaten − burned" amount={averages.comparison.differenceAverage} unit="kcal/day" signed coverage={`${averages.comparison.pairedDays}/${averages.dayCount} matched days${averages.comparison.pairedDays?` · ${Math.round(averages.comparison.intakeAverage!).toLocaleString()} − ${Math.round(averages.comparison.burnAverage!).toLocaleString()}`:' · no comparable daily values'}`}/>
      <AverageStat label="ETL balance" amount={averages.etl.percent} unit="%" coverage={`${averages.etl.classifiedDays}/${averages.dayCount} days classified${rangeEstimates?` · ${rangeEstimates} source ranges`:''}`} tone="purple"/>
      <AverageStat label="Miles/week" amount={averages.training.milesPerWeek} unit="mi/week" tone="tan" coverage={averages.training.runCount===0?'No saved runs in this range':averages.training.partial?`Partial · ${averages.training.knownDistanceRuns}/${averages.training.runCount} runs have distance`:`${value(averages.training.totalMiles,'mi')} · ${averages.training.runCount} saved ${averages.training.runCount===1?'run':'runs'} · ${averages.dayCount}-day rate`}/>
      {nutrients.map(n=><AverageStat key={n.key} label={n.label} amount={averages.nutrients[n.key].average} unit="g/day" coverage={`${averages.nutrients[n.key].knownDays}/${averages.dayCount} days with values${averages.nutrients[n.key].partialDays?` · ${averages.nutrients[n.key].partialDays} partial`:''}`}/>)}
    </dl>
    <details className={`${styles.values} ${styles.averageDetails}`}><summary>How these averages are calculated</summary><div className={styles.methodNotes}>
      <p>Intake averages use days with recorded values; missing days are not zero. {averages.nutrients.calories.partialDays>0?`${averages.nutrients.calories.partialDays} calorie totals have missing meal estimates. `:''}A logged day can still be incomplete.</p>
      <p>{averages.method.training}</p>
      <p>{averages.method.burn}</p><p>{averages.method.comparison} {averages.comparison.pairedDays>0?`For those matched days: ${value(averages.comparison.intakeAverage,'kcal/day')} eaten and ${value(averages.comparison.burnAverage,'kcal/day')} estimated burned.`:''}</p>
      <p>{averages.method.etl} {averages.etl.percent===null?'No complete ETL classification is available in this lookback.':''}</p>
      {rangeEstimates>0&&<p>{rangeEstimates} {rangeEstimates===1?'day was':'days were'} reported as a range. The graph and weighted average use the midpoint; the original range remains in the tooltip.</p>}
      {legacyEstimates>0&&<p>{legacyEstimates} earlier daily estimates use the original flex convention, which included any running fuel. They retain that source definition here; tooltips identify those dates.</p>}
      <p>Today is excluded from averages until it is complete as a calendar day. The date above sets the end of the lookback and recent graph views.</p>
    </div></details>
    <HistoryCharts records={records} selectedDate={selectedDate} nutrition={days} energy={energyDays} weights={weights}/>
    <details className={styles.values}><summary>About partial logs & missing values</summary><div className={styles.note}><Info size={16}/><p>These are recorded amounts, not assumed full-day intake. Known partial sums keep their coverage in the tooltip. Missing days are excluded from rolling averages; tooltips report known-day coverage. The weight graph uses only observed dates. The daily table shows possible ETL ranges when calories are known and flex classification is incomplete. ETL averages and the chart use classified values or reviewed estimates. Running-fuel percentages remain unknown when that breakdown is missing. Saved meals take precedence over historical nutrition totals for the same date.</p></div></details>
    <details className={styles.values}>
      <summary>Daily history · {recorded} recorded {recorded===1?'day':'days'}</summary>
      <div className={styles.tableScroll} tabIndex={0} role="region" aria-label="Daily nutrition history"><table>
        <thead><tr><th scope="col">Date</th><th scope="col">kcal</th>{nutrients.map(n=><th scope="col" key={n.key}>{n.label} · g</th>)}{shares.map(s=><th scope="col" key={s.key}>{s.label} · %</th>)}<th scope="col">Coverage</th></tr></thead>
        <tbody>{[...days].reverse().map(day=><tr key={day.date}><th scope="row"><button type="button" onClick={()=>onOpenDate(day.date)}>{fullDate(day.date)}</button></th>
          {(["calories","protein","carbs","fat","fiber","etlPercent","flexPercent","runFuelPercent"] as const).map(key=>
            key === "etlPercent" && day.etlPercentBounds
              ? <td key={key} title={shareExplanation[day.shareStatus]}>{formatEtlPercentBounds(day.etlPercentBounds)} possible</td>
              : <td key={key}>{day[key]==null?"—":day[key].toLocaleString("en-US",{maximumFractionDigits:1})}</td>
          )}
          <td>{sourceLabel(day)}{day.source==="meals"&&Object.values(day.coverage).some(c=>c.known<c.total)?" · some values missing":""}</td></tr>)}</tbody>
      </table></div>
    </details>
  </section>;
}

