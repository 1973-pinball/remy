import {test} from 'node:test';
import assert from 'node:assert/strict';
import {rollingHistory, regressionObservations, fitEnergyRegression, cumulativeEnergyWeight} from '../lib/history-analytics';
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
test('dated intervals cross arbitrary calendar boundaries and do not duplicate energy dates',()=>{
 const days=Array.from({length:15},(_,i)=>({date:addDays('2026-01-01',i),netKcal:i<7?500:-200,complete:true}));
 const weights=[0,5,7,12].map(i=>({date:days[i].date,weightLb:180-i/5,measurementDateKnown:true}));
 const result=regressionObservations(days,weights,'2026-01-01','2026-01-15',7);
 assert.equal(result.points.length,2);
 assert.equal(result.points[0].x,.5);
 assert.ok(Math.abs(result.points[0].y+1.4)<1e-10);
 assert.equal(result.points[1].x,-.2);
 assert.equal(result.points[0].through,result.points[1].from);
 days[0].complete=false;
 assert.equal(regressionObservations(days,weights,'2026-01-01','2026-01-15',7).missingEnergy,1);
 assert.equal(regressionObservations(days,weights,'2026-01-01','2026-01-15',7,true).points.length,2);
 days[0].netKcal=null as unknown as number;
 assert.equal(regressionObservations(days,weights,'2026-01-01','2026-01-15',7,true).missingEnergy,1);
 const relaxed=regressionObservations(days,weights,'2026-01-01','2026-01-15',7,true,80);
 assert.equal(relaxed.points.length,2);
 assert.equal(relaxed.points[0].matchedDays,6);
 assert.equal(relaxed.points[0].x,.5,'missing date is not treated as zero or imputed into total');
 weights[0].measurementDateKnown=false;
 const observed=regressionObservations(days,weights,'2026-01-01','2026-01-15',7,true,80);
 assert.equal(observed.datedWeights,3);
 assert.ok(observed.points.every(p=>p.from!=='2026-01-01'));
});

test('cumulative subtotal leaves missing days blank and counts unverified separately',()=>{
 const days=[{date:'2026-01-01',netKcal:100,complete:true},{date:'2026-01-02',netKcal:null,complete:false},{date:'2026-01-03',netKcal:-50,complete:false},{date:'2026-01-04',netKcal:0,complete:true},{date:'2026-01-05',netKcal:1000,complete:true}];
 const weights=[{date:'2025-12-31',weightLb:180,measurementDateKnown:true},{date:'2026-01-01',weightLb:178,measurementDateKnown:true},{date:'2026-01-02',weightLb:999,measurementDateKnown:false},{date:'2026-01-04',weightLb:176,measurementDateKnown:true}];
 const r=cumulativeEnergyWeight(days,weights,'2026-01-01','2026-01-04',3);
 assert.deepEqual(r.rows.map(d=>d.cumulativeKcal),[100,null,50,50]);
 assert.deepEqual(r.rows.map(d=>d.weightLb),[179,null,null,176]);
 assert.deepEqual(r.rows.map(d=>d.matchedDays),[1,1,2,3]);
 assert.equal(r.totalKcal,50);assert.equal(r.verifiedDays,2);assert.equal(r.totalDays,4);
 const empty=cumulativeEnergyWeight([],[],'2026-01-01','2026-01-02',7);
 assert.equal(empty.totalKcal,null);assert.equal(empty.matchedDays,0);
 assert.ok(empty.rows.every(d=>d.cumulativeKcal===null&&d.weightLb===null));
 const rebased=cumulativeEnergyWeight(days,weights,'2026-01-03','2026-01-04',7);
 assert.equal(rebased.totalKcal,-50);
 assert.equal(rebased.rows[1].weightLb,178);
});
