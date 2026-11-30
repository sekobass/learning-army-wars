import test from 'node:test';
import assert from 'node:assert/strict';
import {army,makeMap,makeUnit,startStage,tick,visit,answer,strike} from '../js/game.js';

const idle={x:0,y:0};
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
function run(map,state,seconds,input=idle) {
  for(let i=0;i<Math.ceil(seconds*30);i++) tick(map,state,input,1/30,0);
}

test('patrols move immediately and launch an attack against an idle player from the starting position',()=>{
  const map=makeMap(1), state=startStage(1,1);
  const units=army(state,'red').map(u=>[u,{x:u.x,y:u.y}]);
  const allies=state.units.filter(u=>u.side==='blue');
  run(map,state,1.5);
  assert.ok(units.some(([u,initial])=>dist(u,initial)>.5));
  run(map,state,8);
  assert.equal(state.units[0].x,5);
  assert.ok(allies.some(u=>u.hp<u.maxHp || u.side==='red'),'enemies should initiate combat without player input');
});

function scenario(stage,squads) {
  const state=startStage(stage,1), map=makeMap(stage);
  const [king,enemy]=state.units;
  king.x=10;
  const ally=makeUnit(2,'blue',11,11);
  state.units=[king,enemy,ally];
  const groups=squads.map(([x,y])=>Array.from({length:4},(_,i)=>{
    const u=makeUnit(state.units.length,'red',x+(i%2)*.45,y+Math.floor(i/2)*.45);
    u.homeX=u.x;u.homeY=u.y;
    state.units.push(u);
    return u;
  }));
  return {state,map,groups,king,ally};
}

test('a detected allied soldier takes fire, and retreating triggers pursuit beyond initial sight range',()=>{
  const {state,map,groups:[squad],king,ally}=scenario(6,[[13,10]]);
  run(map,state,.65);
  assert.ok(ally.hp<ally.maxHp || squad.some(u=>u.cooldown>0));
  const front=Math.min(...squad.map(u=>u.x));
  const before=king.x;
  run(map,state,.8,{x:-1,y:0});
  assert.ok(king.x<before-4);
  assert.ok(squad.some(u=>u.x<front-1.6),'the original squad must follow, not resume its patrol');
});

test('a neighboring squad outside initial sight joins combat on a second approach',()=>{
  const {state,map,groups:[north,south]}=scenario(8,[[13,8],[19,14]]);
  run(map,state,1.2);
  assert.ok(north.some(u=>u.y>9 && u.homeY<9 && u.lastMelee>=0));
  run(map,state,1.1);
  assert.ok(south.some(u=>u.x<15 && u.y<13),'southern squad reinforced the first contact');
  assert.ok(north.some(u=>u.hp<u.maxHp || u.side==='blue' || u.cooldown>0));
});

test('castle guards remain in the castle district during an early sortie',()=>{
  const map=makeMap(10), state=startStage(10,1);
  const guards=army(state,'red').filter(u=>u.x>79)
    .sort((a,b)=>dist(a,map.castle)-dist(b,map.castle)).slice(0,5);
  run(map,state,8);
  assert.ok(guards.every(u=>dist(u,map.castle)<4));
  assert.ok(guards.every(u=>u.hp===u.maxHp));
});


test('a pursuing squad routes around a rock barrier instead of stalling at contact',()=>{
  const {state,map,groups:[squad]}=scenario(6,[[14,11]]);
  for(let y=10;y<=13;y++) map.terrain[y][13]='rock';
  run(map,state,2.2);
  assert.ok(squad.some(u=>u.x<12.5 && u.lastMelee>=0));
  assert.ok(squad.every(u=>map.terrain[Math.round(u.y)][Math.round(u.x)]!=='rock'));
});

test('learning pauses an active enemy approach and an answer leaves the enemy roster intact',()=>{
  const {state,map,groups:[squad]}=scenario(6,[[13,10]]);
  run(map,state,.5);
  visit(state,map.sites[0],0);
  const frozen=structuredClone(state.units);
  const time=state.clock;
  run(map,state,5,{x:1,y:0});
  assert.deepEqual(state.units,frozen);
  assert.equal(state.clock,time);
  const ids=army(state,'red').map(u=>u.id);
  answer(state,state.event.question.correct,1);
  assert.deepEqual(army(state,'red').map(u=>u.id),ids);
  run(map,state,2);
  assert.equal(squad[0].x,frozen.find(u=>u.id===squad[0].id).x);
});


test('an X-axis pass marks every live enemy, including distant castle guards',()=>{
  const {state,map,king,groups:[guards]}=scenario(8,[[106,17]]);
  state.completed=[0,1,2];
  king.x=105.95;
  const distant=guards[0];
  for(const u of guards) {
    u.x=106;
    u.immune=1;
  }
  run(map,state,1/30,{x:1,y:0});
  assert.ok(guards.every(u=>u.pursuingKing));
  assert.ok(dist(king,distant)>5);
  assert.equal(state.units[1].pursuingKing,undefined);
  run(map,state,.5,{x:-1,y:0});
  assert.ok(guards.every(u=>u.pursuingKing));
});

test('pursuit survives reload and follows a distant king after a return trip',()=>{
  const {state,map,groups:[squad]}=scenario(6,[[12,10]]);
  run(map,state,1/30);
  assert.ok(squad.every(u=>u.pursuingKing));
  const resumed=JSON.parse(JSON.stringify(state));
  const unit=resumed.units.find(u=>u.id===squad[0].id), player=resumed.units[0];
  resumed.clock=120;
  player.x=21;player.y=11;
  const before=unit.x;
  run(map,resumed,1);
  assert.ok(unit.x>before+1);
  player.x=5;
  const retreat=unit.x;
  run(map,resumed,1.5);
  assert.ok(unit.x<retreat-1 && unit.pursuingKing);
});

test('defeat and defection clear an individual pursuit flag',()=>{
  for(const roll of [0,.99]){
    const {state,groups:[squad],ally}=scenario(5,[[12,10]]);
    const enemy=squad[0];
    enemy.hp=1;enemy.pursuingKing=true;
    strike(state,ally,enemy,()=>roll);
    assert.equal(enemy.pursuingKing,undefined);
    assert.ok(roll===0?enemy.side==='blue':enemy.hp===0);
  }
});


test('a living allied blocker holds a pursuer in melee until the route clears',()=>{
  const {state,map,king,ally,groups:[squad]}=scenario(6,[[12,11]]);
  const enemy=squad[0];
  state.units=[...state.units.slice(0,3),enemy];
  king.x=16;ally.x=12.4;ally.y=11;
  enemy.pursuingKing=true;
  const before=enemy.x;
  run(map,state,1/30);
  assert.equal(enemy.x,before);
  assert.ok(enemy.lastMelee>=0);
  assert.ok(ally.lastMelee>=0);
  assert.equal(enemy.pursuingKing,true);
  ally.hp=0;
  run(map,state,.25);
  assert.ok(enemy.x>before+.25);
  assert.equal(enemy.pursuingKing,true);
});
