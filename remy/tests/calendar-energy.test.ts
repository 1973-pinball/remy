import assert from 'node:assert/strict';
import test from 'node:test';
import { calendarDayEnergy } from '../lib/calendar-energy';
import type { Entry } from '../lib/domain';

const cycle=(id:string,start:string,end:string|null,kcal:number,updatedAt:string):Entry=>({
  id,kind:'recovery',localDate:null,source:'whoop',sourceId:id,revision:1,updatedAt,
  data:{start,end,scoreState:'SCORED',kilojoules:kcal*4.184},
});
const now='2026-01-03T23:00:00Z';
test('ongoing cycle crossing midnight allocates only today through the stale reading',()=>{
  const records=[cycle('open','2026-01-02T05:00:00Z',null,3000,'2026-01-03T11:00:00Z')];
  const day=calendarDayEnergy(records,'2026-01-03',now);
  assert.equal(day.burnKcal,600);
  assert.equal(day.status,'in-progress');
  assert.equal(day.asOf,'2026-01-03T11:00:00.000Z');
  assert.equal(day.burnCoveredHours,6);
  assert.equal(calendarDayEnergy(records,'2026-01-02',now).burnKcal,null);
});
test('adjacent completed and ongoing cycles are allocated once to the same day',()=>{
  const records=[
    cycle('closed','2026-01-02T11:00:00Z','2026-01-03T11:00:00Z',2400,'2026-01-03T11:00:00Z'),
    cycle('open','2026-01-03T11:00:00Z',null,900,'2026-01-03T20:00:00Z'),
  ];
  const result=calendarDayEnergy(records,'2026-01-03',now);
  assert.equal(result.burnKcal,1500);
  assert.equal(result.burnCoveredHours,15);
});
test('historical complete date uses full covered period, and a gap is unknown',()=>{
  const records=[cycle('closed','2026-01-01T23:00:00Z','2026-01-03T11:00:00Z',3600,'2026-01-03T11:00:00Z')];
  assert.equal(calendarDayEnergy(records,'2026-01-02',now).burnKcal,2400);
  assert.equal(calendarDayEnergy(records,'2026-01-01',now).status,'partial');
  assert.equal(calendarDayEnergy(records,'2026-01-01',now).burnKcal,null);
});
test('overlaps, missing today, and future observations remain unknown',()=>{
  const first=cycle('first','2026-01-03T05:00:00Z','2026-01-03T13:00:00Z',800,'2026-01-03T13:00:00Z');
  const second=cycle('overlapping','2026-01-03T12:00:00Z',null,600,'2026-01-03T18:00:00Z');
  assert.equal(calendarDayEnergy([first,second],'2026-01-03',now).status,'overlap');
  assert.equal(calendarDayEnergy([first,second],'2026-01-03',now).burnKcal,null);
  assert.equal(calendarDayEnergy([cycle('stale','2026-01-02T00:00:00Z',null,2000,'2026-01-03T04:59:00Z')],'2026-01-03',now).burnKcal,null);
  assert.equal(calendarDayEnergy([cycle('future','2026-01-02T00:00:00Z',null,2000,'2026-01-04T00:00:00Z')],'2026-01-03',now).burnKcal,null);
});
test('DST spring-forward date uses 23 elapsed hours',()=>{
  const records=[cycle('dst','2026-03-08T05:00:00Z','2026-03-09T04:00:00Z',2300,'2026-03-09T05:00:00Z')];
  const day=calendarDayEnergy(records,'2026-03-08','2026-03-09T12:00:00Z');
  assert.equal(day.hours,23);assert.equal(day.burnKcal,2300);
});
