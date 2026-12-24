import {test} from 'node:test';
import assert from 'node:assert/strict';
import {rollingHistory, regressionObservations, fitEnergyRegression} from '../lib/history-analytics';
import {addDays} from '../lib/domain';
test('calendar rolling window ignores absence and weights ETL by classified calories',()=>{
 const items=[{date:'2026-01-01',value:100,weight:100},{date:'2026-01-03',value:50,weight:300}];
 assert.deepEqual(rollingHistory(items,['2026-01-03'],3),[{date:'2026-01-03',count:2,value:62.5}]);
 assert.equal(rollingHistory(items,['2026-01-03'],2)[0].value,50);
 assert.equal(rollingHistory(items,['2026-01-03'],3,true)[0].value,null);
 assert.equal(rollingHistory([{date:'2026-01-03',value:0}],['2026-01-03'],1)[0].value,0);
});
test('OLS computes slope, intercept, r and confidence interval',()=>{
 const fit=fitEnergyRegression([{x:-2,y:-.9},{x:-1,y:-.8},{x:1,y:-.2},{x:2,y:-.1}])!;
 assert.ok(Math.abs(fit.slope-.22)<1e-10);
 assert.ok(Math.abs(fit.intercept+.5)<1e-10);
 assert.ok(Math.abs(fit.rSquared!-fit.r!**2)<1e-10);
 assert.ok(fit.slopeInterval[0]<fit.slope&&fit.slopeInterval[1]>fit.slope);
 assert.equal(fitEnergyRegression([{x:1,y:1},{x:1,y:2},{x:1,y:3}]),null);
 assert.equal(fitEnergyRegression([{x:1,y:1},{x:2,y:2}]),null);
});
test('nonoverlapping blocks use dated endpoints and all intervening complete days',()=>{
 const days=Array.from({length:14},(_,i)=>({date:addDays('2026-01-01',i),netKcal:i<7?500:-200,complete:true}));
 const weights=[0,5,7,12].map((i)=>({date:days[i].date,weightLb:180-i/5,measurementDateKnown:true}));
 const result=regressionObservations(days,weights,'2026-01-01','2026-01-14',7);
 assert.equal(result.points.length,2);
 assert.equal(result.points[0].x,.5);
 assert.ok(Math.abs(result.points[0].y+1.4)<1e-10);
 assert.equal(result.points[1].x,-.2);
 days[0].complete=false;
 assert.equal(regressionObservations(days,weights,'2026-01-01','2026-01-14',7).missingEnergy,1);
 assert.equal(regressionObservations(days,weights,'2026-01-01','2026-01-14',7,true).points.length,2);
 days[0].netKcal=null as unknown as number;
 assert.equal(regressionObservations(days,weights,'2026-01-01','2026-01-14',7,true).missingEnergy,1);
 weights[0].measurementDateKnown=false;
 assert.equal(regressionObservations(days,weights,'2026-01-01','2026-01-14',7).missingWeight,1);
});
