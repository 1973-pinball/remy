/** Bounded scheduled fanout. A user's failures never prevent other users from syncing.
 * The caller checks identity/approval immediately before dispatch; no request
 * parameter can choose a journal. Return only aggregate operational counts. */
export async function runScheduledSync(
  owners: readonly string[],
  providers: readonly string[],
  dependencies: {
    eligible: (owner:string)=>Promise<boolean>;
    configured: (owner:string)=>Promise<{authorized:Record<string,boolean>;configurationErrors:Record<string,string>}>;
    sync: (owner:string,provider:string)=>Promise<unknown>;
    canStart:()=>boolean;
  },
  concurrency=4,
) {
  const ids=[...new Set(owners)];
  const stats={eligible:0,skipped:0,succeeded:0,failed:0,unprocessed:0};
  let cursor=0;
  async function worker(){
    while(cursor<ids.length&&dependencies.canStart()){
      const owner=ids[cursor++];
      try{
        if(!await dependencies.eligible(owner)){stats.skipped++;continue;}
        stats.eligible++;
        const config=await dependencies.configured(owner);
        stats.failed+=providers.filter(provider=>config.configurationErrors[provider]).length;
        const selected=providers.filter(provider=>config.authorized[provider]&&!config.configurationErrors[provider]);
        const results=await Promise.allSettled(selected.map(provider=>dependencies.sync(owner,provider)));
        for(const result of results) if(result.status==='fulfilled')stats.succeeded++;else stats.failed++;
      }catch{stats.failed++;}
    }
  }
  await Promise.all(Array.from({length:Math.min(concurrency,ids.length)},()=>worker()));
  stats.unprocessed=ids.length-cursor;
  return stats;
}


export type SyncMode = 'full'|'recent';
const DAY=86_400_000;
export const RECENT_PROVIDERS = ['whoop','strava'] as const;
/** One hourly platform schedule. The noon UTC invocation reconciles all
 * providers; every other run only refreshes WHOOP and Strava. */
export function scheduledSyncPlan(now:Date, providers: readonly string[]) {
  const mode:SyncMode=now.getUTCHours()===12?'full':'recent';
  return {mode,providers:mode==='full'?providers:providers.filter(p=>RECENT_PROVIDERS.some(recent=>recent===p))};
}
/** Advance only from a completed window, not a partial or failed attempt.
 * Overlap three days to catch delayed scores and overnight cycles. Extend
 * backwards after missed runs (up to the full retained 90-day fetch). */
export function syncWindow(source:string, mode:SyncMode, previous:Record<string,unknown>|undefined, now:number) {
  const fullStart=now-90*DAY;
  const candidate=previous?.lastCompleteWindowEnd??(previous?.complete===true?previous.windowEnd:undefined);
  const watermark=typeof candidate==='string'?Date.parse(candidate):NaN;
  const recent=mode==='recent'&&RECENT_PROVIDERS.some(p=>p===source)&&Number.isFinite(watermark)&&watermark<=now;
  const start=recent?Math.max(fullStart,watermark-3*DAY):fullStart;
  return {since:new Date(start).toISOString(),until:new Date(now).toISOString(),mode:start===fullStart?'full' as const:'recent' as const};
}
