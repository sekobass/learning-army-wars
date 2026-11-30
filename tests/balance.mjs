import {army,attackOf,defenseOf,startStage,makeMap,answer,advance,tickCheckpoint,tick} from '../js/game.js';

function randomGenerator(seed) {
  return ()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
}

function command(state,map,mode) {
  const king=state.units[0], enemy=state.units[1];
  const site=map.sites[state.completed.length];
  const target=site ?? enemy;
  const dx=target.x-king.x,dy=target.y-king.y;
  const allies=army(state,'blue');
  if (mode==='tactical' && site===undefined && allies.length>0 && Math.abs(dx)<8) {
    const nearby=allies.filter(u=>Math.abs(u.x-king.x)<4 && Math.abs(u.y-king.y)<4);
    if (nearby.length===0 && Math.abs(dx)>4) return {x:0,y:0};
    // Pause to regroup, then engage from within reach of the front ranks.
    if (dx>1.35 && dx<2.3 && nearby.some(u=>u.x>king.x+.65)) {
      return {x:0,y:Math.abs(dy)>.22?Math.sign(dy):0};
    }
  }
  return {
    x:Math.abs(dx)>.24 && !(site && Math.abs(dx)<1.3 && Math.abs(dy)>.22)?Math.sign(dx):0,
    y:Math.abs(dy)>.22?Math.sign(dy):0
  };
}

function run(stage,carry,rate,seed,mode) {
  const random=randomGenerator(seed);
  const learningRandom=randomGenerator(seed^0x729ab43c);
  Math.random=random;
  const quota=Math.round(stage*9*rate)-Math.round((stage-1)*9*rate);
  const responses=Array.from({length:9},(_,i)=>i<quota);
  for(let i=8;i>0;i--){
    const j=Math.floor(learningRandom()*(i+1));
    [responses[i],responses[j]]=[responses[j],responses[i]];
  }
  const state=startStage(stage,1,carry), map=makeMap(stage);
  for(let i=0;i<4200 && !state.result;i++){
    if(state.event){
      if (!state.event.answer) {
        const q=state.event.question;
        const correct=responses.shift();
        answer(state,correct?q.correct:q.options.find(x=>x!==q.correct),i);
      }
      tickCheckpoint(state,1/15,random);
      advance(state,i);
    } else {
      tick(map,state,command(state,map,mode),1/30,i);
    }
  }
  const soldiers=army(state,'blue'), red=army(state,'red');
  const party=[state.units[0],...soldiers];
  const avg=fn=>party.reduce((sum,u)=>sum+fn(state,u),0)/party.length;
  return {result:state.result ?? 'timeout',blue:soldiers.length,red:red.length,kingHp:state.units[0].hp,
    attack:avg(attackOf),defense:avg(defenseOf),atkMod:state.attackMultiplier,defMod:state.defenseMultiplier,
    carry:{army:soldiers.length,veterans:soldiers.map(u=>u.xp).sort((a,b)=>b-a)}};
}

const original=Math.random;
const rates=[1,.8,.6,.4], seeds=[12,35,81,2026,9821,12981,32217,61906];
const numbers=process.argv.includes('--detail');
try {
  for (const mode of ['tactical','rush']) {
    for (const rate of mode==='rush'?[1]:rates) {
      const all=Array.from({length:10},()=>[]);
      let campaigns=0;
      for (const seed of seeds) {
        let carry={}, unbeaten=true;
        for(let stage=1;stage<=10;stage++){
          const sample=run(stage,carry,rate,seed+stage*193,mode);
          all[stage-1].push(sample);
          if(sample.result!=='clear') unbeaten=false;
          // Continue the controlled comparison on later stages even if a run failed.
          carry=sample.result==='clear'?sample.carry:{};
        }
        campaigns+=Number(unbeaten);
      }
      const samples=all.flat(), count=(items,value)=>items.filter(r=>r.result===value).length;
      const average=(items,key)=>(items.reduce((sum,r)=>sum+r[key],0)/items.length).toFixed(2);
      const summarize=items=>[count(items,'clear'),count(items,'over'),count(items,'timeout'),
        ...['blue','red','attack','defense','atkMod','defMod','kingHp'].map(key=>average(items,key))].join('\t');
      console.log(`${mode} ${Math.round(rate*100)}% | clears\tover\ttimeout\tblue\tred\tatk\tdef\tatk ×\tdef ×	kingHP`);
      console.log(`ALL ${summarize(samples)} | unbeaten campaigns ${campaigns}/${seeds.length}`);
      if(numbers) all.forEach((items,i)=>console.log(`ST${i+1} ${summarize(items)}`));
    }
  }
} finally {
  Math.random=original;
}
