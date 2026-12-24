import test from 'node:test';
import assert from 'node:assert/strict';
import {runScheduledSync} from '../lib/scheduled-sync';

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
