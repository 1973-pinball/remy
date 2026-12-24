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
export type RegressionPoint = {from:string; through:string; days:number; x:number; y:number};

/** Each block is disjoint. Use the first and last actual dated weigh-ins inside
 * the block, with energy dates [first, last). Rates normalize unequal observed
 * spans; snapshots with unknown measurement dates and partial days are excluded. */
export function regressionObservations(days: readonly RegressionDay[], weights: readonly RegressionWeight[], from: string, through: string, window: number, includeUnverified = false) {
  if(!Number.isInteger(window)||window<3||window>90)throw new Error('Invalid regression window');
  const index=new Map(days.map(d=>[d.date,d]));
  const points:RegressionPoint[]=[];
  let blocks=0, missingWeight=0, missingEnergy=0;
  const dated=weights.filter(w=>w.measurementDateKnown&&finite(w.weightLb)&&w.weightLb>0).sort((a,b)=>a.date.localeCompare(b.date));
  // Anchor to the end of the selected completed history; discard the leading fragment.
  for(let end=through;addDays(end,1-window)>=from;end=addDays(end,-window)){
    const start=addDays(end,1-window);blocks++;
    const readings=dated.filter(w=>w.date>=start&&w.date<=end);
    const first=readings[0], last=readings.at(-1);
    const span=first&&last?calendarDays(first.date,last.date)-1:0;
    if(!first||!last||span<Math.ceil(window/2)){missingWeight++;continue;}
    let sum=0, valid=true;
    for(let date=first.date;date<last.date;date=addDays(date,1)){
      const d=index.get(date);
      if(!d||!finite(d.netKcal)||(!includeUnverified&&!d.complete)){valid=false;break;}
      sum+=d.netKcal;
    }
    if(!valid){missingEnergy++;continue;}
    points.push({from:first.date,through:last.date,days:span,x:sum/span/1000,y:(last.weightLb-first.weightLb)/span*7});
  }
  return {points:points.reverse(),blocks,missingWeight,missingEnergy};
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
