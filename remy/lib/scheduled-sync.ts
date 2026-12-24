/** Bounded daily fanout. A user's failures never prevent other users from syncing.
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
        stats.failed+=Object.keys(config.configurationErrors).length;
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
