import {timingSafeEqual} from 'node:crypto';
import {config,syncSource,configuredSources,PROVIDERS} from '@/lib/connections';
import {createAdminClient} from '@/lib/supabase/admin';
import {approvedJournalUser} from '@/lib/access-requests';
import {isAllowedEmail} from '@/lib/supabase/config';
import {runScheduledSync,scheduledSyncPlan} from '@/lib/scheduled-sync';
import {json} from '@/lib/http';
export const runtime='nodejs';
export const maxDuration=300;
async function scheduledSync(request:Request){
  const c=config(),secret=c.CRON_SECRET,supplied=request.headers.get('authorization')??'';
  if(!secret||secret.length<32||!c.SYNC_OWNER_ID||!c.REMY_ALLOWED_EMAIL)return json({error:'Scheduled synchronization is not configured.'},503);
  const expected=Buffer.from(`Bearer ${secret}`),actual=Buffer.from(supplied);
  if(expected.length!==actual.length||!timingSafeEqual(expected,actual))return json({error:'Unauthorized'},401);
  const now=new Date(),deadline=now.getTime()+230_000;
  const plan=scheduledSyncPlan(now,PROVIDERS);
  try{
    const db=createAdminClient();
    const {data,error}=await db.auth.admin.getUserById(c.SYNC_OWNER_ID);
    if(error||!data.user||!data.user.email_confirmed_at||!isAllowedEmail(data.user.email)||data.user.deleted_at||(data.user.banned_until&&Date.parse(data.user.banned_until)>Date.now()))return json({error:'Scheduled owner must be the confirmed allowed user.'},403);
    const owners=[c.SYNC_OWNER_ID];
    // Only approved requests; check current verified identity again for each
    // account before any provider credentials are read or synced.
    let last='';
    for(;;){
      let query=db.from('remy_access_requests').select('user_id').eq('access_status','approved').order('user_id').limit(100);
      if(last)query=query.gt('user_id',last);
      const page=await query;
      if(page.error)throw new Error('Unable to enumerate approved accounts.');
      const rows=page.data??[];
      owners.push(...rows.map(row=>row.user_id));
      if(rows.length<100)break;
      last=rows.at(-1)!.user_id;
    }
    const result=await runScheduledSync(owners,plan.providers,{
      eligible:async(owner)=>{
        const {data,error}=await db.auth.admin.getUserById(owner),user=data.user;
        if(error||!user||user.id!==owner||!user.email_confirmed_at||!user.email||user.deleted_at||(user.banned_until&&(!Number.isFinite(Date.parse(user.banned_until))||Date.parse(user.banned_until)>Date.now())))return false;
        return owner===c.SYNC_OWNER_ID?isAllowedEmail(user.email):approvedJournalUser(user);
      },
      configured:configuredSources,
      sync:async(owner,provider)=>{const result=await syncSource(owner,provider,undefined,plan.mode);if(!result.complete)throw new Error('Provider sync did not complete.');return result;},
      canStart:()=>Date.now()<deadline,
    });
    return json({...result,mode:plan.mode},result.failed||result.unprocessed?207:200);
  }catch{return json({error:'Scheduled synchronization could not access its private configuration.'},503);}
}
export const GET=scheduledSync;
export const POST=scheduledSync;

