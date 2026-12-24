import test from 'node:test';
import assert from 'node:assert/strict';
import {runScheduledSync,scheduledSyncPlan,syncWindow} from '../lib/scheduled-sync';

test('scheduled fanout deduplicates, revalidates, isolates provider errors and skips unapproved users',async()=>{
 const checked:string[]=[],configured:string[]=[],calls:string[]=[];
 const stats=await runScheduledSync(['owner','approved','pending','denied','approved'],['whoop','strava'],{
  eligible:async id=>{checked.push(id);return ['owner','approved'].includes(id);},
  configured:async id=>{configured.push(id);return {authorized:{whoop:true,strava:id==='approved'},configurationErrors:{}};},
  sync:async (id,provider)=>{calls.push(id+':'+provider);if(id==='owner')throw new Error('provider failure');},
  canStart:()=>true,
 },2);
 assert.deepEqual(checked.sort(),['approved','denied','owner','pending']);
 assert.deepEqual(configured.sort(),['approved','owner']);
 assert.deepEqual(calls.sort(),['approved:strava','approved:whoop','owner:whoop']);
 assert.deepEqual(stats,{eligible:2,skipped:2,succeeded:2,failed:1,unprocessed:0});
});
test('budget exhaustion is reported rather than silently skipping users',async()=>{
 const result=await runScheduledSync(['owner','approved'],['whoop'],{
  eligible:async()=>true,configured:async()=>({authorized:{},configurationErrors:{}}),sync:async()=>{},canStart:()=>false,
 });
 assert.equal(result.unprocessed,2);assert.equal(result.eligible,0);
});


test('hourly schedule syncs WHOOP and Strava, noon UTC reconciles all providers',()=>{
 const providers=['whoop','strava','tredict','runna'];
 for(let hour=0;hour<24;hour++){
  const date=new Date(Date.UTC(2026,11,24,hour,14));
  assert.deepEqual(scheduledSyncPlan(date,providers),hour===12?{mode:'full',providers}:{mode:'recent',providers:['whoop','strava']});
 }
});
test('recent sync retains overlap and catches up after missed or partial syncs',()=>{
 const now=Date.parse('2026-12-24T12:00:00Z');
 const previous={complete:true,windowEnd:'2026-12-24T11:00:00Z'};
 assert.deepEqual(syncWindow('whoop','recent',previous,now),{since:'2026-12-21T11:00:00.000Z',until:'2026-12-24T12:00:00.000Z',mode:'recent'});
 const failed={complete:false,windowEnd:'2026-12-24T11:00:00Z',lastCompleteWindowEnd:'2026-12-16T12:00:00Z'};
 assert.equal(syncWindow('strava','recent',failed,now).since,'2026-12-13T12:00:00.000Z');
 for(const p of [undefined,{complete:false,windowEnd:'2026-12-24T11:00:00Z'},{complete:true,windowEnd:'invalid'},{complete:true,windowEnd:'2026-12-25T12:00:00Z'},{lastCompleteWindowEnd:'2026-01-01T12:00:00Z'}]){
  assert.equal(syncWindow('whoop','recent',p,now).mode,'full');
  assert.equal(syncWindow('whoop','recent',p,now).since,'2026-09-25T12:00:00.000Z');
 }
 assert.equal(syncWindow('whoop','full',previous,now).mode,'full');
 assert.equal(syncWindow('tredict','recent',previous,now).mode,'full');
});
