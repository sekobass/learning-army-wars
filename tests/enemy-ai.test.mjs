import test from 'node:test';
import assert from 'node:assert/strict';
import {markEnemyPursuit,moveEnemies} from '../js/enemy-ai.js';
import {activityOf,enemyActivitySnapshot} from '../js/enemy-activity.js';
const enemyAttacked=u=>activityOf(u).attacks>0;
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
  run(map,state,.92);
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

test('every stage infantryman starts pursuit on an X-axis pass and reaches attack range from its spawn',()=>{
  for(let stage=1;stage<=10;stage++){
    const map=makeMap(stage), roster=startStage(stage,1);
    const guards=army(roster,'red');
    for(const soldier of guards){
      const u={...soldier};
      const king={...roster.units[0],x:u.x+.01,cooldown:120};
      const state={...roster,units:[king,{...roster.units[1],hp:0},u],
        effects:[],completed:[0,1,2]};
      markEnemyPursuit(state,king,u.x-.01);
      assert.equal(u.pursuingKing,true,'stage '+stage+' soldier '+u.id);
      king.x=5;
      for(let i=0;i<1800 && !enemyAttacked(u);i++) tick(map,state,idle,1/30,0);
      const entry=enemyActivitySnapshot(state).soldiers[0];
      assert.ok(entry.attacks>0,JSON.stringify({stage,x:soldier.x,y:soldier.y,...entry}));
      assert.ok(entry.distance>0);
      assert.ok(entry.maxStill<=2.03);
    }
  }
});

test('leftward X passes trigger pursuit, and defections are initialized even far from the king',()=>{
  const {state,map,king,ally,groups:[squad]}=scenario(7,[[20,13]]);
  king.x=19.99;king.y=5;
  markEnemyPursuit(state,king,20.5);
  assert.ok(squad.every(u=>u.pursuingKing));
  king.x=6;king.y=11;ally.x=19;ally.y=11;ally.hp=1;
  const red=squad[0];
  strike(state,red,ally,()=>0);
  assert.equal(ally.pursuingKing,true);
  assert.equal(ally.side,'red');
  const resumed=JSON.parse(JSON.stringify(state));
  resumed.units= resumed.units.filter(u=>u.king || u.id===ally.id);
  resumed.units[0].cooldown=20;
  const renewed=resumed.units[2];
  run(map,resumed,1);
  assert.equal(enemyActivitySnapshot(resumed).soldiers[0].reason,'immunity');
  run(map,resumed,8);
  assert.equal(renewed.pursuingKing,true);
  assert.ok(enemyActivitySnapshot(resumed).soldiers[0].attacks>0);
});

test('a blocked pursuit schedules a replan at two active seconds and resumes when the route clears',()=>{
  const {state,map,king,ally,groups:[squad]}=scenario(6,[[14,11]]);
  const u=squad[0];u.pursuingKing=true;
  ally.hp=0;
  const advance=(duration,move)=>{
    for(let i=0;i<Math.round(duration*30);i++){
      state.clock+=1/30;
      moveEnemies(map,state,[u],[],1/30,move,()=>null);
    }
  };
  const still=()=>{};
  advance(1,still);
  assert.equal(enemyActivitySnapshot(state).soldiers[0].replans,0);
  advance(1.1,still);
  assert.equal(enemyActivitySnapshot(state).soldiers[0].replans,1);
  advance(.4,(soldier,dx,dy)=>{soldier.x+=dx;soldier.y+=dy;});
  assert.ok(u.x<14);
  assert.equal(enemyActivitySnapshot(state).soldiers[0].target,king.id);
});

test('in-range pursuers take turns hitting the king and immediately retarget a defeated ally',()=>{
  const {state,map,king,ally,groups:[squad]}=scenario(6,[[10.4,11]]);
  king.cooldown=30;
  ally.x=10.8;ally.y=11;ally.hp=1;ally.cooldown=30;
  for(const u of squad) u.pursuingKing=true;
  run(map,state,.2);
  assert.equal(ally.side,'red');
  run(map,state,4);
  for(const u of squad) assert.ok(activityOf(u).attacks>0,'soldier '+u.id);
  assert.ok(squad.some(u=>activityOf(u).target===king.id));
});
