import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const game=await import(process.env.COMBAT_CHECKOUT
  ? pathToFileURL(resolve(process.env.COMBAT_CHECKOUT,'js/game.js')) : '../js/game.js');
const {army,startStage,makeMap,answer,advance,tickCheckpoint,tick,stageReport,carryForward}=game;
const random=seed=>()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
const rates=(process.env.CAMPAIGN_RATES ?? '100,80,60,40').split(',').map(Number);
const seedCount=Number(process.env.CAMPAIGN_SEEDS ?? 20);
const original=Math.random;
const rush=process.env.CAMPAIGN_MODE==='rush';

function command(state,map) {
  const [king,enemy]=state.units;
  const site=map.sites[state.completed.length] ?? (state.roadGate && !state.roadGate.recovered ? map.roadGate : null);
  const target=site===map.roadGate ? {...site,x:site.x+.75} : site ?? enemy;
  const dx=target.x-king.x,dy=target.y-king.y;
  // Slow down near the enemy king while nearby allies can establish contact.
  if(!rush && !site && dx>1.35 && dx<2.3 && state.units.some(u=>u.side==='blue' && !u.king && u.hp>0 &&
      u.x>king.x+.65 && Math.abs(u.x-king.x)<4 && Math.abs(u.y-king.y)<4)){
    return {x:0,y:Math.abs(dy)>.22?Math.sign(dy):0};
  }
  if(rush) {
    return {x:site && Math.abs(dx)<1.3 && Math.abs(dy)>.22 ? 0 : dx<-.24?-1:1,
      y:Math.abs(dy)>.22?Math.sign(dy):0};
  }
  return {x:Math.abs(dx)>.24 && !(site && Math.abs(dx)<1.3 && Math.abs(dy)>.22)?Math.sign(dx):0,
    y:Math.abs(dy)>.22?Math.sign(dy):0};
}
function stageRun(stage,carry,percent,seed) {
  const combatRandom=random(seed+stage*193), quizRandom=random(seed^0x729ab43c^stage);
  Math.random=combatRandom;
  const state=startStage(stage,1,carry),map=makeMap(stage);
  const initial=army(state,'blue').length;
  let deaths=0,recruits=0;
  const correctCount=Math.round(stage*9*percent/100)-Math.round((stage-1)*9*percent/100);
  const choices=Array.from({length:9},(_,i)=>i<correctCount);
  for(let i=8;i>0;i--){
    const j=Math.floor(quizRandom()*(i+1));
    [choices[i],choices[j]]=[choices[j],choices[i]];
  }
  // Old builds lack explicit statistics; count side changes and HP-to-zero events.
  if(!stageReport) for(const u of state.units) {
    if(u.king) continue;
    let hp=u.hp, side=u.side;
    Object.defineProperties(u,{
      hp:{get:()=>hp,set:value=>{if(side==='blue' && hp>0 && value===0) deaths++;hp=value;}},
      side:{get:()=>side,set:value=>{if(side==='red' && value==='blue') recruits++;side=value;}}
    });
  }
  for(let i=0;i<4200&&!state.result;i++){
    if(state.event){
      if(!state.event.answer){
        const q=state.event.question;
        answer(state,choices.shift()?q.correct:q.options.find(x=>x!==q.correct),i);
      }
      tickCheckpoint(state,1/15,combatRandom);
      advance(state,i);
    }else tick(map,state,command(state,map),1/30,i);
  }
  const living=army(state,'blue');
  const fallback=()=>({initial,deaths,recruits,survivors:living.length,
    hp:living.length?living.reduce((sum,u)=>sum+u.hp/u.maxHp,0)/living.length:null,
    ranks:[0,1,2,3].map(rank=>living.filter(u=>u.rank===rank).length)});
  return {stage,result:state.result ?? 'timeout',...(stageReport?stageReport(state):fallback()),
    defeated:state.stats?.defeated ?? 0,
    guardsCleared:state.roadGate ? state.roadGate.guards.filter(id=>!state.units.some(u=>u.id===id && u.side==='red' && u.hp>0)).length : 0,
    carry:state.result==='clear' ? carryForward?carryForward(state):
      {army:living.length,veterans:living.map(u=>u.xp).sort((a,b)=>b-a)} : null};
}

try{
  for(const percent of rates){
    const byStage=Array.from({length:10},()=>[]);
    for(let i=0;i<seedCount;i++){
      const seed=2026+(i+Number(process.env.CAMPAIGN_SEED_OFFSET ?? 0))*7919;
      let carry={};
      for(let stage=1;stage<=10 && carry;stage++){
        const {carry:next,...sample}=stageRun(stage,carry,percent,seed);
        byStage[stage-1].push(sample);
        carry=next;
      }
    }
    const avg=(rows,f)=>rows.length?rows.reduce((n,r)=>n+f(r),0)/rows.length:null;
    const report=byStage.map((rows,i)=>{
      const cleared=rows.filter(r=>r.result==='clear');
      const survivors=cleared.map(r=>r.survivors).sort((a,b)=>a-b);
      return {stage:i+1,attempts:rows.length,clears:cleared.length,total:seedCount,
        over:rows.filter(r=>r.result==='over').length,timeouts:rows.filter(r=>r.result==='timeout').length,
        defeated:avg(rows,r=>r.defeated),minimumDefeated:cleared.length?Math.min(...cleared.map(r=>r.defeated)):null,
        minimumGuards:cleared.length?Math.min(...cleared.map(r=>r.guardsCleared)):null,
        initial:avg(rows,r=>r.initial),deaths:avg(rows,r=>r.deaths),recruits:avg(rows,r=>r.recruits),
        survivors:avg(rows,r=>r.survivors),hp:avg(rows.filter(r=>r.hp!==null),r=>r.hp),
        ranks:rows.length?rows[0].ranks.map((_,rank)=>avg(rows,r=>r.ranks[rank])):[],
        clearedSurvivors:avg(cleared,r=>r.survivors),
        spread:survivors.length ? [survivors[0],
          (survivors[Math.floor((survivors.length-1)/2)]+survivors[Math.floor(survivors.length/2)])/2,
          survivors.at(-1)] : null};
    });
    console.log(JSON.stringify({percent,seeds:seedCount,stages:report}));
  }
}finally{Math.random=original;}
