import test from 'node:test';
import assert from 'node:assert/strict';
import {answer,advance,army,makeMap,makeUnit,passable,startStage,carryForward,stageReport,strike,tick,tickCheckpoint,visit} from '../js/game.js';
import {rules} from '../js/config.js';
import {generateQuestion,bank,categories,newQuestionHistory,queueReview} from '../js/questions.js';
import {csv,load,save,summary} from '../js/storage.js';

const randomGenerator=(seed)=>()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);

function finishCheckpoint(state) {
  for(let i=0;i<300 && tickCheckpoint(state,1/30,()=>0);i++) {}
  if(state.event.answer.battle) assert.equal(state.event.answer.battle.phase,'done');
}

test('bank has 1000 unique questions, 20 per category and level, and four unambiguous choices',()=>{
  const all=bank.flat();
  assert.equal(all.length,1000);
  assert.equal(new Set(all.map(q=>q.id)).size,1000);
  assert.equal(new Set(all.map(q=>q.passage+' '+q.prompt)).size,1000);
  for(const list of bank){
    for(const category of categories) assert.equal(list.filter(q=>q.category===category).length,20);
    for(const q of list){
      assert.equal(q.options.length,4,q.id);
      assert.equal(new Set(q.options).size,4,q.id);
      assert.equal(q.options.filter(option=>option===q.correct).length,1,q.id);
      assert.ok(q.explanation.length>0,q.id);
    }
  }
  assert.ok(bank[0].every(q=>q.passage.length<=54));
});

test('draws exhaust a level before repeating, including after reload and reviews',()=>{
  const random=randomGenerator(123);
  for(let level=1;level<=10;level++){
    let history=newQuestionHistory(), previous;
    let ids=new Set(), review;
    const correctPositions=new Set();
    for(let i=0;i<205;i++){
      if(i%100===0) ids=new Set();
      if(i===25) history=JSON.parse(JSON.stringify(history));
      const q=generateQuestion(level,history,random);
      assert.ok(!ids.has(q.id));
      assert.notEqual(q.category,previous?.category);
      if(review && q.category===review.category){
        assert.notEqual(q.scenario,review.scenario);
        review=null;
      }
      if(i===4){queueReview(history,q);review=q;}
      ids.add(q.id);
      correctPositions.add(q.options.indexOf(q.correct));
      previous=q;
    }
    assert.equal(correctPositions.size,4);
    assert.equal(review,null);
  }
});

test('movement, pursuit and wall gates require all three facilities in order',()=>{
  for(let stage=1;stage<=10;stage++){
    const map=makeMap(stage), state=startStage(stage,1);
    for(const site of map.sites){
      assert.equal(map.terrain.filter(row=>row[site.x]==='road').length,1);
      assert.equal(passable(map,state,site.x,site.y),false);
      assert.equal(passable(map,state,site.x,site.y,'king'),site.id===0 && site!==map.roadGate);
    }
    const original=state.units[2].x;
    for(let i=0;i<40;i++) tick(map,state,{x:1,y:0},1/30);
    assert.ok(state.units[0].x>12);
    assert.ok(state.units[2].x>original+5);
    visit(state,map.sites[2],0);
    assert.equal(state.event,null);
  }
});

test('contact inflicts persistent damage, recruits defeated units and grants rank experience',()=>{
  const state=startStage(1,1);
  const map=makeMap(1);
  const blue=state.units[2], red=state.units.find(u=>u.side==='red'&&!u.king);
  state.units=[...state.units.slice(0,2),blue,red];
  blue.x=red.x=8;blue.y=red.y=11;
  red.hp=1;
  blue.hp=10;
  strike(state,blue,red,()=>0);
  assert.equal(red.side,'blue');
  assert.equal(blue.rank,1);
  assert.ok(blue.hp<blue.maxHp);
  assert.ok(red.immune>0);
  const enemy=makeUnit(80,'red',8,11);
  const after=red.hp;
  strike(state,enemy,red,()=>0);
  assert.equal(red.hp,after);
  for(let i=0;i<65;i++) tick(map,state,{x:0,y:0},1/30);
  strike(state,enemy,red,()=>0);
  assert.ok(red.hp<after);
  const afterFirstBattle=red.hp;
  const otherEnemy=makeUnit(81,'red',8,11);
  strike(state,otherEnemy,red,()=>0);
  assert.ok(red.hp<afterFirstBattle);
});

test('quiz holds time and movement, locks answer, and reports victory exactly when correct',()=>{
  for(const type of ['village','spring','training','checkpoint']){
    for(const correct of [true,false]){
      const map=makeMap(1), state=startStage(1,1);
      const site={...map.sites[0],type};
      visit(state,site,1000);
      const frozen=structuredClone(state);
      tick(map,state,{x:1,y:0},.5);
      assert.deepEqual(state,frozen);
      const q=state.event.question;
      const pick=correct?q.correct:q.options.find(option=>option!==q.correct);
      if(type==='spring') state.units[0].hp=correct?80:1;
      const sides=state.units.map(({id,side})=>[id,side]);
      const enemyCount=army(state,'red').length;
      const row=answer(state,pick,1234);
      assert.equal(row.correct,correct);
      assert.equal(row.elapsed,234);
      assert.equal(state.event.answer.correct,correct);
      assert.equal(answer(state,q.correct,1235),null);
      assert.equal(state.result,null);
      assert.deepEqual(state.units.map(({id,side})=>[id,side]),sides);
      assert.equal(army(state,'red').length,enemyCount);
      assert.equal(army(state,'blue').length,100);
      if(type==='village') assert.equal(state.defenseMultiplier,correct?1.02:.97);
      if(type==='spring') assert.equal(state.units[0].hp,correct?80+Math.round(state.units[0].maxHp*rules.springHeal):1);
      if(type==='training') assert.equal(state.attackMultiplier,correct?1.02:.97);
      if(type==='checkpoint') {
        assert.equal(advance(state,1250),false);
        finishCheckpoint(state);
        assert.equal(army(state,correct?'red':'blue').length,correct?enemyCount-1:99);
      }
      assert.ok(advance(state,1300));
      assert.notEqual(state.event.question.category,q.category);
    }
  }
});

test('asymmetric army limits, shortage, and immunity during defection',()=>{
  const state=startStage(10,1,{soldiers:Array.from({length:200},(_,i)=>makeUnit(i+2,'blue',2,11))});
  const map=makeMap(10);
  assert.equal(army(state,'blue').length,rules.limits.blue);
  while(army(state,'red').length<400) state.units.push(makeUnit(state.nextId++,'red',103,11));
  visit(state,map.sites[0],0);
  assert.equal(answer(state,state.event.question.correct,1).correct,true);
  assert.equal(army(state,'blue').length,200);
  advance(state,1);
  state.units=state.units.filter(u=>u.king||u.side==='red');
  const q=state.event.question;
  assert.equal(answer(state,q.options.find(option=>option!==q.correct),2).correct,false);
  assert.equal(army(state,'blue').length,0);
  assert.equal(army(state,'red').length,400);
});

test('normal combat defeats the allied king without changing allegiance',()=>{
  const state=startStage(1,1);
  const [king,enemy]=state.units;
  king.hp=1;
  strike(state,enemy,king,()=>0);
  assert.equal(state.result,'over');
  assert.equal(king.side,'blue');
});

test('full campaign can clear all 10 stages at LV1',()=>{
  const original=Math.random;
  Math.random=randomGenerator(2026);
  try {
    let carry={};
    for(let stage=1;stage<=10;stage++){
      const state=startStage(stage,1,carry), map=makeMap(stage);
      let lessons=0;
      for(let i=0;i<4500&&!state.result;i++){
        const king=state.units[0], site=map.sites[state.completed.length], target=site??state.units[1];
        if(state.event){
          answer(state,state.event.question.correct,i);
          finishCheckpoint(state);
          advance(state,i);
          lessons++;
          continue;
        }
        const dy=target.y-king.y, dx=target.x-king.x;
        if (!site && dx>1.35 && dx<2.3 && army(state,'blue').some(u=>u.x>king.x+.65 && Math.abs(u.x-king.x)<4 && Math.abs(u.y-king.y)<4)) {
          tick(map,state,{x:0,y:Math.abs(dy)>.22?Math.sign(dy):0},1/30,i);
          continue;
        }
        tick(map,state,{
          x:Math.abs(dx)>.24 && !(Math.abs(dx)<1.3 && Math.abs(dy)>.22) ? Math.sign(dx):0,
          y:Math.abs(dy)>.22 ? Math.sign(dy):0
        },1/30,i);
      }
      assert.equal(state.result,'clear','stage '+stage);
      assert.equal(lessons,9);
      assert.deepEqual(state.completed,[0,1,2]);
      assert.equal(state.units[1].side,'red');
      carry=carryForward(state);
    }
  } finally {
    Math.random=original;
  }
});

test('progress and answered question round-trip and stats/CSV match records',()=>{
  let value;
  const storage={setItem:(_,data)=>value=data,getItem:()=>value};
  const {data}=load(storage);
  const state=startStage(1,1);
  visit(state,makeMap(1).sites[0],0);
  data.answers.push(answer(state,state.event.question.correct,250));
  data.progress=state;
  data.questionHistory=state.questionHistory;
  assert.equal(save(data,storage),true);
  const loaded=load(storage).data;
  assert.deepEqual(loaded,data);
  assert.deepEqual(summary(loaded.answers),{count:1,correct:1,rate:100});
  assert.match(csv(loaded),/0\.25/);
  loaded.progress=null;
  save(loaded,storage);
  assert.equal(load(storage).data.answers.length,1);
});

test('600 soldiers can share a battlefield and resolve combat within the tick budget',()=>{
  const state=startStage(10,1,{soldiers:Array.from({length:200},(_,i)=>makeUnit(i+2,'blue',2,11))});
  const map=makeMap(10);
  while(army(state,'red').length<400) state.units.push(makeUnit(state.nextId++,'red',20,11));
  const [king,enemy]=state.units;
  king.x=7;enemy.x=105;
  state.units.filter(u=>!u.king).forEach((u,i)=>{
    u.x=18+(i%10)*.08;
    u.y=11+(i%12)*.08;
  });
  const start=performance.now();
  for(let i=0;i<120;i++) tick(map,state,{x:0,y:0},1/30);
  const average=(performance.now()-start)/120;
  assert.ok(average<1000/30,`${average.toFixed(2)} ms averaged per tick`);
  assert.ok(state.units.some(u=>!u.king && u.hp<u.maxHp));
  assert.ok(army(state,'blue').length<=200 && army(state,'red').length<=400);
});

test('checkpoint deploys existing soldiers, resolves damage on contact and preserves the world clock',()=>{
  for(const correct of [true,false]){
    const state=startStage(2,1);
    const site={...makeMap(2).sites[2],id:0};
    visit(state,site,0);
    const q=state.event.question;
    const before=structuredClone(state.units);
    answer(state,correct?q.correct:q.options.find(x=>x!==q.correct),1);
    assert.deepEqual(state.units,before);
    const battle=state.event.answer.battle;
    const blue=state.units.find(u=>u.id===battle.blue);
    const red=state.units.find(u=>u.id===battle.red);
    tickCheckpoint(state,1/30);
    assert.equal(battle.phase,'approach');
    assert.equal(blue.hp,blue.maxHp);
    assert.equal(red.hp,red.maxHp);
    while(!battle.hit) tickCheckpoint(state,1/30);
    assert.ok(Math.abs(blue.x-red.x)<=1.02);
    assert.ok(red.hp<red.maxHp);
    assert.equal(red.side,'red');
    finishCheckpoint(state);
    assert.equal(blue.side,'blue');
    assert.equal(blue.dead,!correct);
    assert.equal(red.side,correct?'blue':'red');
    assert.ok((correct?blue:red).hp<(correct?blue:red).maxHp);
    assert.equal(red.immune>0,correct);
    assert.equal(state.clock,0);
    assert.deepEqual(state.units[0],before[0]);
  }
});

test('checkpoint does not spawn soldiers when an army has none',()=>{
  for(const side of ['blue','red']){
    const state=startStage(2,1);
    state.units=state.units.filter(u=>u.king || u.side!==side);
    const site={...makeMap(2).sites[2],id:0};
    visit(state,site,0);
    const before=structuredClone(state.units);
    answer(state,state.event.question.correct,1);
    assert.equal(state.event.answer.battle,null);
    assert.equal(tickCheckpoint(state,1),false);
    assert.deepEqual(state.units,before);
    assert.equal(advance(state,2),true);
  }
});

test('village defense applies to normal damage and resets on the next stage',()=>{
  const losses=[true,false].map(correct=>{
    const state=startStage(1,1);
    visit(state,makeMap(1).sites[0],0);
    for(let i=0;i<3;i++){
      const q=state.event.question;
      answer(state,correct?q.correct:q.options.find(x=>x!==q.correct),1);
      advance(state,2);
    }
    const [blue,red]=state.units;
    strike(state,red,blue,()=>0);
    return blue.maxHp-blue.hp;
  });
  assert.ok(losses[0]<losses[1]);
  assert.equal(startStage(2,1).defenseMultiplier,1);
});

test('enemy rosters increase across the campaign without exceeding the limit',()=>{
  const counts=Array.from({length:10},(_,i)=>army(startStage(i+1,1),'red').length);
  assert.deepEqual(counts,[30,60,90,120,150,180,210,240,270,300]);
});

test('enemy defection uses a 20% threshold and an allied defeat is always permanent',()=>{
  for(const [attackerSide,roll,result] of [['blue',.199,'blue'],['blue',.20,'defeated'],['red',.999,'defeated']]){
    const state=startStage(1,1);
    const attacker=makeUnit(1000,attackerSide,8,11);
    const defender=makeUnit(1001,attackerSide==='blue'?'red':'blue',8,11);
    defender.hp=1;
    state.units.push(attacker,defender);
    strike(state,attacker,defender,()=>roll);
    assert.equal(defender.hp>0?defender.side:'defeated',result);
  }

});

test('old saves resume the same stage and question with converted stats, and preserve history',()=>{
  let raw;
  const storage={setItem:(_,value)=>raw=value,getItem:()=>raw};
  const state=startStage(3,2);
  delete state.balanceVersion;
  delete state.questionHistory;
  state.defenseMultiplier=1.9;
  state.attackMultiplier=.01;
  state.units[2].rank=3;
  state.units[2].hp=30;
  state.units[2].maxHp=60;
  const original={level:2,progress:state,answers:[{kind:'短い文章題'}],clears:[{stage:2}]};
  raw=JSON.stringify(original);
  const {data}=load(storage);
  assert.equal(data.progress.stage,3);
  assert.deepEqual(data.answers,original.answers);
  assert.deepEqual(data.clears,original.clears);
  assert.equal(data.progress.units[2].hp,30);
  assert.equal(data.progress.defenseMultiplier,1.9);
  assert.equal(data.progress.attackMultiplier,.01);
  visit(data.progress,makeMap(3).sites[0],0);
  const id=data.progress.event.question.id;
  save(data,storage);
  const resumed=load(storage).data;
  assert.equal(resumed.progress.event.question.id,id);
  assert.deepEqual(resumed.questionHistory.seen[2],[id]);
});


test('learning stat bounds apply separately to attack and defense',()=>{
  for(const [type,key] of [['village','defenseMultiplier'],['training','attackMultiplier']]){
    for(const correct of [true,false]){
      const state=startStage(1,1);
      state[key]=correct?1.049:.71;
      const site={...makeMap(1).sites[0],type};
      visit(state,site,0);
      const q=state.event.question;
      answer(state,correct?q.correct:q.options.find(x=>x!==q.correct),1);
      const {relativeChange,current}=state.event.answer.effect;
      assert.equal(state[key],correct?rules.maximumMultiplier:rules.minimumMultiplier);
      assert.ok(Math.abs(relativeChange-(state[key]/(correct?1.049:.71)-1)*100)<1e-9);
      assert.equal(current,state[key]*100);
    }
  }
});

test('learning reports actual HP and multiplicative effects without changing individual stats',()=>{
  const state=startStage(1,1);
  const king=state.units[0];
  const blue=army(state,'blue')[0];
  state.attackMultiplier=.97;
  const attack=blue.attack;
  visit(state,{...makeMap(1).sites[0],type:'training'},0);
  answer(state,state.event.question.correct,1);
  assert.equal(state.attackMultiplier,.97*1.02);
  assert.equal(state.event.answer.effect.relativeChange.toFixed(1),'2.0');
  assert.equal(state.event.answer.effect.current.toFixed(1),'98.9');
  assert.equal(blue.attack,attack);
  state.event=null;
  king.hp-=2.25;
  blue.hp-=1;
  visit(state,{...makeMap(1).sites[0],type:'spring'},2);
  answer(state,state.event.question.correct,3);
  assert.equal(state.event.answer.effect.hp,3.25);
});

test('partial joystick deflection scales movement and diagonals stay within full speed',()=>{
  const map=makeMap(1);
  for(const [{x,y},expected] of [
    [{x:.5,y:0},3.5], [{x:1,y:0},7], [{x:1,y:-1},7], [{x:.3,y:-.4},3.5]
  ]){
    const state=startStage(1,1);
    const king=state.units[0];
    const start={x:king.x,y:king.y};
    // The road can accommodate all directions for this short sample.
    for(let i=0;i<15;i++) tick(map,state,{x,y},1/30,0);
    assert.ok(Math.abs(Math.hypot(king.x-start.x,king.y-start.y)-expected/2)<.001);
  }
});

test('stage-specific enemies use the configured starting values and common cooldown',()=>{
  const state=startStage(1,1);
  const blue=makeUnit(1000,'blue',12,11), red=makeUnit(1001,'red',12,11);
  assert.equal(red.maxHp,rules.enemyHealth[0]);
  assert.equal(red.attack,rules.enemyAttack[0]);
  assert.equal(red.defense,blue.defense);
  strike(state,red,blue,()=>0);
  assert.equal(blue.hp,32-Math.round((red.attack-2)*rules.enemyHitMultiplier));
  strike(state,blue,red,()=>0);
  assert.equal(red.hp,red.maxHp-6);
  assert.equal(red.cooldown,.68);
  assert.equal(blue.cooldown,.68);
});

test('a victory changes maximum HP while preserving the damage fraction',()=>{
  const state=startStage(1,1);
  for (const side of ['blue','red']){
    const attacker=makeUnit(1000,side,12,11);
    const defender=makeUnit(1001,side==='blue'?'red':'blue',12,11);
    attacker.hp=17;defender.hp=1;
    const fraction=attacker.hp/attacker.maxHp;
    strike(state,attacker,defender,()=>.5);
    assert.equal(attacker.rank,1);
    assert.equal(attacker.maxHp,attacker.baseMaxHp*1.05);
    assert.equal(attacker.attack,attacker.baseAttack*1.05);
    assert.ok(Math.abs(attacker.hp/attacker.maxHp-fraction)<1e-9);
  }
});

test('enemy melee strikes allied soldiers before the king and cannot burst down the king in one round',()=>{
  const map=makeMap(1),state=startStage(1,1);
  const [king,enemyKing]=state.units;
  king.x=12;king.y=11;
  const ally=makeUnit(2,'blue',12.7,11);
  const red=makeUnit(3,'red',12.1,11);
  red.hp=1;
  state.units=[king,enemyKing,ally,red];
  tick(map,state,{x:0,y:0},1/30,0);
  assert.equal(ally.hp,ally.maxHp);
  assert.ok(king.cooldown>0); // The doomed enemy had been hit, but did not get an attack.
  assert.ok(red.hp===0 || red.side==='blue');
  const striker=makeUnit(4,'red',12.1,11);
  ally.cooldown=king.cooldown=3;
  state.units=[king,enemyKing,ally,striker];
  state.combatClock=0;
  tick(map,state,{x:0,y:0},1/30,0);
  assert.ok(ally.hp<ally.maxHp);
  assert.equal(king.hp,king.maxHp);

  const second=makeUnit(5,'red',12,11),third=makeUnit(6,'red',12,11);
  strike(state,second,king,()=>0);
  const wounded=king.hp;
  assert.ok(wounded<king.maxHp);
  strike(state,third,king,()=>0);
  assert.equal(king.hp,wounded);
  state.clock+=rules.kingHitInterval;
  strike(state,third,king,()=>0);
  assert.ok(king.hp<wounded);
});

test('version-2 saved wounds, allies, and active pursuits survive the enemy HP migration',()=>{
  const state=startStage(1,1);
  state.balanceVersion=2;
  const wounded=army(state,'red')[0], full=army(state,'red')[1];
  wounded.maxHp=full.maxHp=32;
  wounded.hp=19;wounded.pursuingKing=true;
  full.hp=32;
  const blue=army(state,'blue')[0];
  blue.hp=11;
  const storage={getItem:()=>JSON.stringify({progress:state})};
  const {data}=load(storage);
  assert.equal(data.progress.balanceVersion,5);
  assert.equal(data.progress.units.find(u=>u.id===wounded.id).maxHp,32);
  assert.equal(data.progress.units.find(u=>u.id===wounded.id).hp,19);
  assert.equal(data.progress.units.find(u=>u.id===wounded.id).pursuingKing,true);
  assert.equal(data.progress.units.find(u=>u.id===full.id).hp,32);
  assert.equal(data.progress.units.find(u=>u.id===blue.id).hp,11);
});

test('defeat is counted once, growth caps at 200%, and both units keep their identities',()=>{
  const state=startStage(1,1);
  const unit=state.units[2];
  unit.hp=16;
  for(let i=0;i<22;i++){
    const foe=makeUnit(state.nextId++,'red',6,11);
    foe.hp=1;
    state.units.push(foe);
    unit.cooldown=0;
    strike(state,unit,foe,()=>.99);
    assert.equal(foe.dead,true);
    unit.cooldown=0;
    strike(state,unit,foe,()=>0);
    assert.equal(unit.wins,i+1);
  }
  assert.equal(unit.rank,4);
  assert.equal(unit.maxHp,64);
  assert.equal(unit.attack,16);
  assert.ok(Math.abs(unit.hp-32)<1e-9);
  assert.equal(stageReport(state).defeated,22);
});

test('a wounded veteran and recruit survive stage carry, reload, and retry without healing or duplicating',()=>{
  const first=startStage(1,1);
  const veteran=first.units[2], dead=first.units[3], recruit=first.units.find(u=>u.side==='red'&&!u.king);
  veteran.hp=14;
  recruit.hp=1;recruit.pursuingKing=true;
  const oldAttack=recruit.attack, oldMax=recruit.maxHp;
  strike(first,veteran,recruit,()=>0);
  assert.equal(recruit.side,'blue');
  assert.equal(recruit.attack,oldAttack);
  assert.equal(recruit.maxHp,oldMax);
  assert.equal(recruit.hp,oldMax/2);
  assert.equal(recruit.pursuingKing,false);
  const red=first.units.find(u=>u.side==='red'&&!u.king);
  dead.hp=1;
  strike(first,red,dead,()=>0);
  const carry=carryForward(first);
  const second=startStage(2,1,carry);
  assert.equal(second.stats.initial,110);
  assert.equal(second.reports[0].deaths,1);
  assert.ok(!second.units.some(u=>u.id===dead.id));
  for(const template of [veteran,recruit]){
    const unit=second.units.find(u=>u.id===template.id);
    for(const field of ['hp','maxHp','baseMaxHp','attack','baseAttack','wins','rank','dead','side']){
      assert.equal(unit[field],template[field],field);
    }
  }
  const fresh=army(second,'blue').slice(-10);
  assert.ok(fresh.every(u=>u.hp===32&&u.maxHp===32&&u.attack===8&&u.wins===0));
  assert.equal(new Set(second.units.map(u=>u.id)).size,second.units.length);
  let raw;
  const storage={setItem:(_,value)=>raw=value,getItem:()=>raw};
  save({progress:second},storage);
  const loaded=load(storage).data.progress;
  assert.equal(loaded.units.length,second.units.length);
  assert.deepEqual(loaded.reports,second.reports);
  const retry=startStage(2,1,loaded.carry);
  assert.deepEqual(retry.units,second.units);
});

test('a full allied roster does not add or revive a defeated enemy',()=>{
  const carry={soldiers:Array.from({length:200},(_,i)=>makeUnit(i+2,'blue',3,11))};
  const state=startStage(2,1,carry);
  const defender=army(state,'red')[0];defender.hp=1;
  strike(state,state.units[2],defender,()=>0);
  assert.equal(army(state,'blue').length,200);
  assert.equal(defender.dead,true);
  assert.equal(stageReport(state).recruits,0);
  assert.equal(stageReport(state).defeated,1);
});

test('every stage has road soldiers, a full-height road gate and a live defense roster without extra enemies',()=>{
  for(let stage=1;stage<=10;stage++){
    const map=makeMap(stage), state=startStage(stage,1);
    assert.equal(army(state,'red').length,stage*30);
    assert.ok(army(state,'red').some(u=>u.y===11 && u.x<map.sites[0].x));
    for(const id of state.roadGate.guards) {
      const guard=state.units.find(u=>u.id===id);
      assert.ok(guard.hp>0 && guard.x<map.roadGate.x);
      assert.equal(map.terrain[guard.y][guard.x],'road');
    }
    assert.equal(map.terrain.filter(row=>row[map.roadGate.x]==='road').length,1);
    assert.ok(map.terrain.every((_,y)=>!passable(map,state,map.roadGate.x,y,'king')));
  }
});

test('defense must fall in combat and passage heals only living allies once across save and return',()=>{
  const map=makeMap(1),state=startStage(1,1);
  const [king,enemy]=state.units;
  const alive=state.units[2], dead=state.units[3];
  const guards=state.units.filter(u=>state.roadGate.guards.includes(u.id));
  state.units=[king,enemy,alive,dead,...guards];
  state.completed=[0,1,2];
  king.x=map.roadGate.x-.6;king.y=map.roadGate.y;king.hp=50;
  alive.hp=31;dead.hp=0;dead.dead=true;
  enemy.hp=1;
  strike(state,king,enemy,()=>.99);
  assert.equal(enemy.hp,1);
  for(const guard of guards){
    guard.hp=1;king.cooldown=0;
    strike(state,king,guard,()=>.99);
  }
  assert.equal(state.roadGate.recovered,false);
  tick(map,state,{x:1,y:0},1/30,0);
  assert.equal(state.roadGate.open,true);
  assert.equal(state.roadGate.recovered,false);
  for(let i=0;i<4;i++) tick(map,state,{x:1,y:0},1/30,0);
  assert.equal(king.hp,50+king.maxHp*.10);
  assert.equal(alive.hp,32);
  assert.equal(dead.hp,0);
  let raw;
  const storage={setItem:(_,value)=>raw=value,getItem:()=>raw};
  save({progress:state},storage);
  const resumed=load(storage).data.progress;
  resumed.units[0].hp=20;
  resumed.units[0].x=map.roadGate.x-.7;
  for(let i=0;i<6;i++) tick(map,resumed,{x:1,y:0},1/30,0);
  assert.equal(resumed.units[0].hp,20);
  assert.equal(resumed.roadGate.recovered,true);
});

test('a quiz duel leaves the road defense intact and a correct spring answer heals 50%',()=>{
  const map=makeMap(1),state=startStage(1,1);
  const guards=state.roadGate.guards.map(id=>state.units.find(u=>u.id===id));
  const before=guards.map(u=>u.hp);
  visit(state,{...map.sites[0],type:'checkpoint',x:map.roadGate.x-2},0);
  answer(state,state.event.question.correct,1);
  assert.ok(!state.roadGate.guards.includes(state.event.answer.battle.red));
  finishCheckpoint(state);
  assert.deepEqual(guards.map(u=>u.hp),before);
  const spring=startStage(1,1);
  spring.units[2].hp=8.25;
  visit(spring,{...map.sites[0],type:'spring'},0);
  answer(spring,spring.event.question.correct,1);
  assert.equal(spring.units[2].hp,24.25);
});

test('HP display rounds without modifying underlying HP',async()=>{
  const {formatHp}=await import('../js/draw.js');
  const unit={hp:18.0199999,maxHp:35.9999999};
  assert.equal(formatHp(unit),'18 / 36');
  assert.equal(unit.hp,18.0199999);
});

test('a pre-gate save imports existing guards without healing or changing the roster',()=>{
  const old=startStage(1,1);
  old.balanceVersion=4;
  delete old.roadGate;
  old.completed=[0,1,2];
  old.units[0].x=94.25;
  old.units[0].hp=77;
  old.units[2].hp=13.25;
  const soldiers=army(old,'red').length;
  let raw=JSON.stringify({progress:old});
  const storage={getItem:()=>raw,setItem:(_,value)=>raw=value};
  const imported=load(storage).data;
  assert.equal(imported.progress.units[0].x,94.25);
  assert.equal(imported.progress.units[0].hp,77);
  assert.equal(imported.progress.units[2].hp,13.25);
  assert.equal(imported.progress.roadGate.recovered,false);
  assert.equal(army(imported.progress,'red').length,soldiers);
  assert.ok(imported.progress.roadGate.guards.every(id=>imported.progress.units.find(u=>u.id===id).x>90));
  save(imported,storage);
  assert.deepEqual(load(storage).data.progress.roadGate,imported.progress.roadGate);
});

test('a learning checkpoint heals exactly 10% after its three answers and crossing',()=>{
  const state=startStage(2,1), map=makeMap(2);
  const gate=map.roadGate;
  assert.equal(gate.type,'checkpoint');
  const king=state.units[0];
  state.completed=[0,1];
  king.x=gate.x-.6;king.y=gate.y;king.hp=50;
  for(const unit of state.units.filter(u=>state.roadGate.guards.includes(u.id))) {
    unit.hp=1;king.cooldown=0;
    strike(state,king,unit,()=>.99);
  }
  tick(map,state,{x:1,y:0},1/30,0);
  assert.equal(state.event.site.id,gate.id);
  assert.equal(state.roadGate.recovered,false);
  for(let i=0;i<3;i++){
    const q=state.event.question;
    answer(state,q.options.find(option=>option!==q.correct),i+1);
    finishCheckpoint(state);
    advance(state,i+1);
  }
  state.units=state.units.filter(u=>u.king || u.side==='blue');
  for(let i=0;i<6;i++) tick(map,state,{x:1,y:0},1/30,10);
  assert.equal(state.roadGate.recovered,true);
  assert.equal(king.hp,71.5);
});
