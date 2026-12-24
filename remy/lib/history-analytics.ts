import { addDays } from './domain';

export type Observation = {date: string; value: number | null; weight?: number};
const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
export const calendarDays = (from: string, through: string) => Math.round((Date.parse(through+'T12:00:00Z')-Date.parse(from+'T12:00:00Z'))/86400000)+1;
export type HistoryRange = 30 | 90 | 180 | 365 | 'all';
export type HistoryWindow = {from: string; through: string};

/** A moving calendar window, not the last N recorded observations.
 * Missing values never become zero. Weighted shares use classified calories. */
export function rollingHistory(observations: readonly Observation[], dates: readonly string[], window: number, sum = false) {
  if (!Number.isInteger(window) || window < 1 || window > 90) throw new Error('Invalid smoothing window');
  const index = new Map(observations.map(o=>[o.date,o]));
  return dates.map(date=>{
    let count=0, total=0, denominator=0;
    for(let i=0;i<window;i++){
      const o=index.get(addDays(date,-i));
      if(!o || !finite(o.value)) continue;
      const weight=o.weight??1;
      if(!finite(weight)||weight<=0)continue;
      count++; total+=o.value*weight; denominator+=weight;
    }
    return {date,count,value:sum ? count===window?total:null : count>0?total/denominator:null};
  });
}
export type RegressionDay = {date: string; netKcal: number|null; complete: boolean};
export type RegressionWeight = {date: string; weightLb: number; measurementDateKnown: boolean};
export type RegressionPoint = {from:string; through:string; days:number; matchedDays:number; verifiedDays:number; coverage:number; x:number; y:number};
export type ExcludedRegressionInterval = {from:string;through:string;days:number;matchedDays:number;reason:'weigh-in spacing'|'energy coverage'};

/** Anchor disjoint energy intervals to actual dated weigh-ins. Pick the first
 * eligible later reading nearest the target duration (half to twice target).
 * A shared boundary weigh-in does not duplicate energy days. Coverage is
 * explicit: X is the mean on matched observed days, never an imputed total. */
export function regressionObservations(days: readonly RegressionDay[], weights: readonly RegressionWeight[], from: string, through: string, window: number, includeUnverified = false, minCoverage = 100) {
  if(!Number.isInteger(window)||window<3||window>90||!Number.isFinite(minCoverage)||minCoverage<50||minCoverage>100)throw new Error('Invalid regression settings');
  const index=new Map(days.map(d=>[d.date,d]));
  const points:RegressionPoint[]=[];
  const excluded:ExcludedRegressionInterval[]=[];
  let missingWeight=0, missingEnergy=0;
  const dated=[...new Map(weights.filter(w=>w.measurementDateKnown&&finite(w.weightLb)&&w.weightLb>0&&w.date>=from&&w.date<=through).map(w=>[w.date,w])).values()].sort((a,b)=>a.date.localeCompare(b.date));
  const minimum=Math.ceil(window/2), maximum=window*2;
  for(let i=0;i<dated.length-1;){
    const first=dated[i];
    let best=-1, distance=Infinity;
    for(let j=i+1;j<dated.length;j++){
      const span=calendarDays(first.date,dated[j].date)-1;
      if(span>maximum)break;
      if(span>=minimum&&Math.abs(span-window)<distance){best=j;distance=Math.abs(span-window);}
    }
    if(best<0){
      const next=dated[i+1];missingWeight++;
      excluded.push({from:first.date,through:next.date,days:calendarDays(first.date,next.date)-1,matchedDays:0,reason:'weigh-in spacing'});
      i++;continue;
    }
    const last=dated[best],span=calendarDays(first.date,last.date)-1;
    let sum=0,matchedDays=0,verifiedDays=0;
    for(let date=first.date;date<last.date;date=addDays(date,1)){
      const d=index.get(date);
      if(!d||!finite(d.netKcal)||(!includeUnverified&&!d.complete))continue;
      sum+=d.netKcal;matchedDays++;
      if(d.complete)verifiedDays++;
    }
    const coverage=100*matchedDays/span;
    if(matchedDays&&coverage>=minCoverage)points.push({from:first.date,through:last.date,days:span,matchedDays,verifiedDays,coverage,x:sum/matchedDays/1000,y:(last.weightLb-first.weightLb)/span*7});
    else {missingEnergy++;excluded.push({from:first.date,through:last.date,days:span,matchedDays,reason:'energy coverage'});}
    i=best;
  }
  return {points,blocks:points.length+missingWeight+missingEnergy,missingWeight,missingEnergy,excluded,datedWeights:dated.length};
}
const t95=[0,12.706,4.303,3.182,2.776,2.571,2.447,2.365,2.306,2.262,2.228,2.201,2.179,2.160,2.145,2.131,2.120,2.110,2.101,2.093,2.086,2.080,2.074,2.069,2.064,2.060,2.056,2.052,2.048,2.045,2.042];
/** Descriptive OLS. The conventional interval assumes independent homoskedastic
 * residuals; temporal dependence and measurement error can invalidate it. */
export function fitEnergyRegression(points: readonly {x:number;y:number}[]) {
  const n=points.length;
  if(n<3||points.some(p=>!finite(p.x)||!finite(p.y)))return null;
  const mx=points.reduce((s,p)=>s+p.x,0)/n, my=points.reduce((s,p)=>s+p.y,0)/n;
  const xx=points.reduce((s,p)=>s+(p.x-mx)**2,0), yy=points.reduce((s,p)=>s+(p.y-my)**2,0), xy=points.reduce((s,p)=>s+(p.x-mx)*(p.y-my),0);
  if(xx<=1e-12)return null;
  const slope=xy/xx, intercept=my-slope*mx;
  const r=yy>1e-12?Math.max(-1,Math.min(1,xy/Math.sqrt(xx*yy))):null;
  const sse=points.reduce((s,p)=>s+(p.y-intercept-slope*p.x)**2,0);
  const df=n-2, t=t95[Math.min(30,df)], se=Math.sqrt(sse/df/xx);
  return {n,slope,intercept,r,rSquared:r===null?null:r*r,slopeInterval:[slope-t*se,slope+t*se] as [number,number]};
}


/** Running subtotal of observed matched days only, and trailing mean of
 * genuinely dated weights. Missing energy remains null, never imputed.
 * Weight is only plotted at actual weigh-ins, including prior readings in
 * the trailing calendar window where available. */
export function cumulativeEnergyWeight(days: readonly RegressionDay[], weights: readonly RegressionWeight[], from: string, through: string, window: number) {
  const dates=Array.from({length:Math.max(0,calendarDays(from,through))},(_,i)=>addDays(from,i));
  const index=new Map(days.map(d=>[d.date,d]));
  const dated=new Map(weights.filter(w=>w.measurementDateKnown&&finite(w.weightLb)&&w.weightLb>0).map(w=>[w.date,w.weightLb]));
  const smoothed=rollingHistory([...dated].map(([date,value])=>({date,value})),dates,window);
  let total=0,matchedDays=0,verifiedDays=0;
  const rows=dates.map((date,i)=>{
    const d=index.get(date);
    const matched=!!d&&finite(d.netKcal);
    if(d&&finite(d.netKcal)){total+=d.netKcal;matchedDays++;if(d.complete)verifiedDays++;}
    return {date,cumulativeKcal:matched?total:null,matchedDays,verifiedDays,elapsedDays:i+1,
      weightLb:dated.has(date)?smoothed[i].value:null,weightCount:dated.has(date)?smoothed[i].count:0};
  });
  return {rows,totalKcal:matchedDays?total:null,matchedDays,verifiedDays,totalDays:dates.length};
}
