import test from 'node:test';
import assert from 'node:assert/strict';
import {answer,advance,army,makeMap,makeUnit,passable,startStage,strike,tick,visit} from '../js/game.js';
import {rules} from '../js/config.js';
import {generateQuestion} from '../js/questions.js';
import {csv,load,save,summary} from '../js/storage.js';

const randomGenerator=(seed)=>()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);

test('every level offers four distinct choices with exactly one correct answer',()=>{
  const random=randomGenerator(123);
  for(let level=1;level<=10;level++){
    let previous=null;
    const correctPositions=new Set();
    for(let i=0;i<200;i++){
      const q=generateQuestion(level,previous,null,random);
      assert.equal(new Set(q.options).size,4);
      assert.equal(q.options.filter(option=>option===q.correct).length,1);
      assert.notEqual(q.template,previous?.template);
      assert.notEqual(q.passage,previous?.passage);
      correctPositions.add(q.options.indexOf(q.correct));
      previous=q;
    }
    assert.equal(correctPositions.size,4);
  }
});

test('movement, pursuit and wall gates require all three facilities in order',()=>{
  for(let stage=1;stage<=10;stage++){
    const map=makeMap(stage), state=startStage(stage,1);
    for(const site of map.sites){
      assert.equal(map.terrain.filter(row=>row[site.x]==='road').length,1);
      assert.equal(passable(map,state,site.x,site.y),false);
      assert.equal(passable(map,state,site.x,site.y,'king'),site.id===0);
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
  blue.hp=10;blue.xp=1;
  tick(map,state,{x:0,y:0},1/30);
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
      const row=answer(state,pick,1234);
      assert.equal(row.correct,correct);
      assert.equal(row.elapsed,234);
      assert.equal(state.event.answer.correct,correct);
      assert.equal(answer(state,q.correct,1235),null);
      assert.equal(state.result,null);
      if(type==='village') assert.equal(army(state,'blue').length,10+(correct?3:-3));
      if(type==='spring') assert.equal(state.units[0].hp,correct?112:1);
      if(type==='training') assert.equal(state.attackMultiplier,correct?1.05:.95);
      if(type==='checkpoint') assert.equal(army(state,correct?'red':'blue').length,correct?7:9);
      assert.ok(advance(state,1300));
      if(!correct){
        answer(state,state.event.question.correct,1400);
        advance(state,1400);
        assert.equal(state.event.question.template,q.template);
      }
    }
  }
});

test('100 soldiers per army, shortage, and immunity during defection',()=>{
  const state=startStage(10,1,{army:100});
  const map=makeMap(10);
  assert.equal(army(state,'blue').length,rules.limit);
  while(army(state,'red').length<100) state.units.push(makeUnit(state.nextId++,'red',103,11));
  visit(state,map.sites[0],0);
  assert.equal(answer(state,state.event.question.correct,1).correct,true);
  assert.equal(army(state,'blue').length,100);
  advance(state,1);
  state.units=state.units.filter(u=>u.king||u.side==='red');
  const q=state.event.question;
  assert.equal(answer(state,q.options.find(option=>option!==q.correct),2).correct,false);
  assert.equal(army(state,'blue').length,0);
  assert.equal(army(state,'red').length,100);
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
        const king=state.units[0], target=map.sites[state.completed.length]??map.castle;
        if(state.event){
          answer(state,state.event.question.correct,i);
          advance(state,i);
          lessons++;
          continue;
        }
        const dy=target.y-king.y, dx=target.x-king.x;
        tick(map,state,{
          x:Math.abs(dx)>.24 && !(Math.abs(dx)<1.3 && Math.abs(dy)>.22) ? Math.sign(dx):0,
          y:Math.abs(dy)>.22 ? Math.sign(dy):0
        },1/30,i);
      }
      assert.equal(state.result,'clear','stage '+stage);
      assert.equal(lessons,9);
      assert.deepEqual(state.completed,[0,1,2]);
      assert.equal(state.units[1].side,'red');
      const veterans=army(state,'blue').map(u=>u.xp).sort((a,b)=>b-a);
      carry={army:veterans.length,veterans};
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
  assert.equal(save(data,storage),true);
  const loaded=load(storage).data;
  assert.deepEqual(loaded,data);
  assert.deepEqual(summary(loaded.answers),{count:1,correct:1,rate:100});
  assert.match(csv(loaded),/0\.25/);
  loaded.progress=null;
  save(loaded,storage);
  assert.equal(load(storage).data.answers.length,1);
});

test('200 soldiers can share a battlefield and resolve combat within the tick budget',()=>{
  const state=startStage(10,1,{army:100});
  const map=makeMap(10);
  while(army(state,'red').length<100) state.units.push(makeUnit(state.nextId++,'red',20,11));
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
  assert.ok(army(state,'blue').length<=100 && army(state,'red').length<=100);
});
