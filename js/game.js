import { recordEnemyAttack, clearEnemyOrder } from './enemy-activity.js';
import { moveEnemies, markEnemyPursuit, releaseEnemy } from './enemy-ai.js';
import { rules, rankFor, growthFor } from './config.js';
import { generateQuestion, newQuestionHistory, queueReview } from './questions.js';

export const width = 112;
export const height = 22;
const center = 11;
const standaloneGate={x:90,y:center};
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
const distance = (a,b) => Math.hypot(a.x-b.x,a.y-b.y);
const facilityRows = [
  ['village','spring','training'], ['village','training','checkpoint'],
  ['spring','checkpoint','village'], ['training','village','spring'],
  ['village','checkpoint','training'], ['training','spring','checkpoint'],
  ['spring','village','checkpoint'], ['checkpoint','village','training'],
  ['training','checkpoint','spring'], ['village','training','checkpoint']
];

export function makeMap(stage) {
  const sites = facilityRows[stage-1].map((type,id) => ({
    id, type, x:25+id*27, y: id === 1 ? center : center + ((stage+id/2)%2 ? 3 : -3)
  }));
  const roadGate=sites.find(site=>site.type==='checkpoint') ?? standaloneGate;
  const passages=roadGate===standaloneGate ? [...sites,roadGate] : sites;
  const terrain = Array.from({length:height}, (_, y) => Array.from({length:width}, (_, x) => {
    if (x === 0 || x === width-1 || y === 0 || y === height-1) return 'forest';
    const site = passages.find(site => site.x === x);
    if (site) return y === site.y ? 'road' : 'rock';
    if (Math.abs(y-center) <= 4) return 'road';
    const noise = ((x*199+y*71+stage*57) ^ (x*y*43)) % 100;
    return noise < 17 ? 'forest' : noise < 23 ? 'rock' : 'grass';
  }));
  const spawns=enemySpawns(terrain,sites,roadGate,stage);
  connectSpawnRoutes(terrain,passages,spawns);
  return {sites,roadGate,passages,terrain,castle:{x:105,y:center},spawns};
}

function enemySpawns(terrain,sites,roadGate,stage) {
  const enemies=Math.min(rules.limits.red,rules.enemyInitial+(stage-1)*rules.enemyGrowth);
  const zones=[[],[],[],[]];
  for (let x=13;x<=104;x++) for (let y=2;y<height-2;y++) {
    if (terrain[y][x]==='rock' || terrain[y][x]==='forest') continue;
    const zone=sites.filter(site=>site.x<x).length;
    // Distribute among unique, traversable cells. The center road stays navigable.
    if (Math.abs(y-center)>=4 && Math.abs(y-center)<=8) zones[zone].push({x,y});
  }
  for (const cells of zones) {
    const order=({x,y})=>((x*73856093)^(y*19349663)^(stage*83492791))>>>0;
    cells.sort((a,b)=>order(a)-order(b));
  }
  const spawns=Array.from({length:enemies},(_,i)=>{
    const zone=i%4, slot=Math.floor(i/4);
    const cells=zones[zone];
    return cells[Math.floor(slot*cells.length/Math.ceil(enemies/4))];
  });
  // Reposition existing infantry on both sides of the learning gates.
  for(const [i,x] of [16,33,60,98].entries()) spawns[i]={x,y:center};
  const count=stage<5 ? 2 : 3;
  for(let i=0;i<count;i++) spawns[4+i]={x:roadGate.x-2-i,y:roadGate.y+(i===2?1:0),guard:true};
  return spawns;
}

function connectSpawnRoutes(terrain,sites,spawns) {
  const cell=(x,y)=>x+y*width;
  const point=id=>[id%width,Math.floor(id/width)];
  const directions=[1,-1,width,-width];
  const gates=new Set(sites.map(site=>site.x));
  const bounds=id=>{
    const [x,y]=point(id);
    return x>0 && x<width-1 && y>0 && y<height-1;
  };
  const open=id=>{
    const [x,y]=point(id);
    return terrain[y][x]==='road' || terrain[y][x]==='grass';
  };
  const connected=new Set([cell(5,center)]);
  function flood(start) {
    const queue=[start];
    for(let i=0;i<queue.length;i++){
      for(const offset of directions){
        const next=queue[i]+offset;
        if(bounds(next) && !connected.has(next) && open(next)){
          connected.add(next);queue.push(next);
        }
      }
    }
  }
  flood(cell(5,center));
  for(const {x,y} of spawns){
    const start=cell(x,y);
    if(connected.has(start)) continue;
    const back=new Map([[start,null]]),queue=[start];
    for(let i=0;i<queue.length;i++){
      const here=queue[i];
      if(connected.has(here)){
        for(let id=back.get(here);id!==null;id=back.get(id)){
          const [x,y]=point(id);
          if(!open(id)) terrain[y][x]='grass';
        }
        flood(here);
        break;
      }
      for(const offset of directions){
        const next=here+offset;
        if(bounds(next) && !gates.has(point(next)[0]) && !back.has(next)){
          back.set(next,here);queue.push(next);
        }
      }
    }
  }
}

export function makeUnit(id, side, x, y, rank=0, king=false, stage=1) {
  const wins=king ? 0 : rules.ranks[rank].wins;
  const factor=growthFor(wins);
  const enemy=side==='red', bonus=king && enemy ? stage : 0;
  const baseMaxHp=king ? (enemy ? rules.enemyKingHealth[stage-1] : stage===rules.stages ? rules.finalAllyKingHp : 215) : enemy ? rules.enemyHealth[stage-1] : 32;
  const baseAttack=king ? (bonus===rules.stages ? rules.finalKingAttack : 18+Math.ceil(bonus*.65)) : enemy ? rules.enemyAttack[stage-1] : 8;
  const maxHp=baseMaxHp*factor;
  return {id,side,x,y,rank,king,wins,baseMaxHp,baseAttack,hp:maxHp,maxHp,attack:baseAttack*factor,
    defense:king ? 6+Math.floor(bonus/3) : 2,dead:false,pursuingKing:false,cooldown:0,immune:0};
}

const alive=u=>!u.dead && u.hp>0;
export const army=(state,side)=>state.units.filter(u=>u.side===side && !u.king && alive(u));
const stageStats=initial=>({initial,defeated:0,deaths:0,recruits:0,answered:0,correct:0});

export function stageReport(state) {
  const soldiers=army(state,'blue');
  const ranks=rules.ranks.map(()=>0);
  soldiers.forEach(u=>ranks[u.rank]++);
  return {stage:state.stage,...state.stats,ranks,survivors:soldiers.length,
    hp:soldiers.length ? soldiers.reduce((sum,u)=>sum+u.hp/u.maxHp,0)/soldiers.length : null,
    reinforcement:state.stage<rules.stages ? Math.min(rules.reinforcements,rules.limits.blue-soldiers.length) : 0};
}

export function carryForward(state) {
  return {soldiers:army(state,'blue').map(u=>({...u})),nextId:state.nextId,
    reports:[...state.reports,stageReport(state)]};
}

export function startStage(stage, level, carry={}) {
  const map=makeMap(stage);
  const units=[makeUnit(0,'blue',5,center,0,true,stage),makeUnit(1,'red',map.castle.x,map.castle.y,0,true,stage)];
  const soldiers=(carry.soldiers ?? []).filter(u=>u.side==='blue' && alive(u));
  let nextId=Math.max(2,carry.nextId ?? 2,...soldiers.map(u=>u.id+1));
  const additions=stage===1 ? rules.initialArmy : rules.reinforcements;
  const count=Math.min(rules.limits.blue,soldiers.length+additions);
  for (let i=0;i<count;i++) {
    const x=1.5+(i%12)*.55, y=center-3.6+Math.floor(i/12)*.45;
    const unit=soldiers[i] ? {...soldiers[i],x,y,cooldown:0,immune:0} : makeUnit(nextId++,'blue',x,y);
    units.push(unit);
  }
  const guards=[];
  for (const {x,y,guard} of map.spawns) {
    const unit=makeUnit(nextId++,'red',x,y,0,false,stage);
    unit.homeX=x;unit.homeY=y;
    if(guard) guards.push(unit.id);
    units.push(unit);
  }
  return {stage,level,units,balanceVersion:5,roadGate:{guards,open:false,recovered:false},clock:0,completed:[],event:null,result:null,attackMultiplier:1,defenseMultiplier:1,
    questionHistory:newQuestionHistory(),carry,combatClock:0,effects:[],nextId,
    stats:stageStats(count),reports:carry.reports ?? []};
}

export function migrateProgress(state) {
  if (!state || state.balanceVersion>=5) return state;
  if (state.balanceVersion<4 || state.balanceVersion===undefined) migrateSoldiers(state);
  const {roadGate:gate,terrain}=makeMap(state.stage);
  const king=state.units[0];
  const direction=king.x>=gate.x ? 1 : -1;
  const inDuel=state.event?.answer?.battle?.red;
  const guards=state.result ? [] : army(state,'red').filter(u=>u.id!==inDuel)
    .sort((a,b)=>distance(a,gate)-distance(b,gate)).slice(0,state.stage<5?2:3);
  guards.forEach((u,i)=>{
    u.x=u.homeX=gate.x+direction*(2+i);
    u.y=u.homeY=gate.y;
  });
  // An old save can be standing in the column where the new wall was built.
  for(const unit of state.units){
    if (state.result || Math.round(unit.x)!==gate.x) continue;
    unit.x=gate.x+(unit.x>=gate.x?.55:-.55);
    const tile=terrain[Math.round(unit.y)][Math.round(unit.x)];
    if (tile==='rock' || tile==='forest') unit.y=gate.y;
  }
  state.roadGate={guards:guards.map(u=>u.id),open:Boolean(state.result),recovered:Boolean(state.result)};
  state.balanceVersion=5;
  return state;
}

function migrateSoldiers(state) {
  for(const unit of state.units) {
    unit.wins=unit.king ? 0 : Math.max(0,unit.xp ?? 0);
    const factor=growthFor(unit.wins);
    unit.rank=rankFor(unit.wins);
    unit.baseMaxHp=unit.maxHp/factor;
    unit.baseAttack=unit.attack/factor;
    unit.dead=unit.hp<=0;
    unit.pursuingKing=Boolean(unit.pursuingKing);
    delete unit.xp;
  }
  state.attackMultiplier ??= 1;
  state.defenseMultiplier ??= 1;
  state.nextId=Math.max(state.nextId ?? 2,...state.units.map(u=>u.id+1));
  // Earlier saves stored the retry input as a count and XP list, without wounds or IDs.
  const previous=state.carry ?? {};
  const legacySoldiers=Array.from({length:previous.army ?? 0},(_,i)=>{
    const unit=makeUnit(state.nextId++,'blue',2,center);
    unit.wins=previous.veterans?.[i] ?? 0;
    applyGrowth(unit);
    return unit;
  });
  state.carry={soldiers:legacySoldiers,nextId:state.nextId,reports:[]};
  state.reports=[];
  state.stats=stageStats(null);

}

export const attackOf = (state,u) => u.attack*(u.side === 'blue' ? state.attackMultiplier : 1);
export const defenseOf = (state,u) => u.defense*(u.side === 'blue' ? (state.defenseMultiplier ?? 1) : 1);
export function passable(map,state,x,y,side='blue') {
  const col = Math.floor(x+.5), row = Math.floor(y+.5);
  const terrain = map.terrain[row]?.[col];
  if (!terrain || terrain === 'rock' || terrain === 'forest') return false;
  if (col===map.roadGate?.x && !state.roadGate.open) return false;
  const site = map.sites.find(site => site.x === col);
  return !site || state.completed.includes(site.id) || (side==='king' && site.id===state.completed.length);
}

function move(map,state,u,dx,dy) {
  const side = u.id===0 ? 'king' : u.side;
  if (passable(map,state,u.x+dx,u.y,side)) u.x += dx;
  if (passable(map,state,u.x,u.y+dy,side)) u.y += dy;
}

function steer(map,state,u,target,speed,dt) {
  let dx = target.x-u.x, dy=target.y-u.y;
  const gate = map.passages.find(site => Math.floor(u.x+.5)===site.x ||
    (u.x<site.x && target.x>site.x) || (u.x>site.x && target.x<site.x));
  if (gate) {
    if (Math.abs(u.x-gate.x)>1.55) {
      const approach = gate.x + (u.x<gate.x ? -1.15 : 1.15);
      dx = approach-u.x;
      dy = gate.y-u.y;
    } else if (Math.abs(u.y-gate.y)>.24) {
      dx=0;
      dy=gate.y-u.y;
    } else {
      dy=0;
    }
  }
  const length=Math.hypot(dx,dy);
  if (length>.05) {
    const scale=Math.min(1,speed*dt/length);
    move(map,state,u,dx*scale,dy*scale);
  }
}

function effect(state,u,label,color) {
  if (state.event?.answer?.battle) return;
  state.effects.push({x:u.x,y:u.y,label,color,until:state.clock+.75});
  if (state.effects.length>100) state.effects.shift();
}

function applyGrowth(unit) {
  const fraction=unit.hp/unit.maxHp;
  const factor=growthFor(unit.wins);
  unit.rank=rankFor(unit.wins);
  unit.maxHp=unit.baseMaxHp*factor;
  unit.attack=unit.baseAttack*factor;
  unit.hp=unit.maxHp*fraction;
}

function recruit(state,unit) {
  unit.side='blue';
  unit.pursuingKing=false;
  clearEnemyOrder(unit);
  releaseEnemy(state,unit);
  delete unit.homeX;
  delete unit.homeY;
  delete unit.lastMelee;
  delete unit.lastKingHit;
  unit.hp=unit.maxHp*rules.turnHealth;
  unit.immune=rules.immunity;
  unit.cooldown=rules.immunity;
  state.stats.recruits++;
  effect(state,unit,'寝返り','#89cafa');
}

const guardedKingHit=(attacker,defender)=>attacker.side==='red' && defender.king && defender.side==='blue';

function changeArmyHp(state, amount, minimum=0) {
  let total=0;
  for (const unit of [state.units[0],...army(state,'blue')]) {
    const before=unit.hp;
    unit.hp=clamp(before+amount(unit),minimum,unit.maxHp);
    total+=unit.hp-before;
  }
  return total;
}

function updateRoadGate(map,state,king) {
  const gate=state.roadGate;
  if (!gate.open && !state.units.some(u=>u.side==='red' && alive(u) && gate.guards.includes(u.id))) {
    gate.open=true;
  }
  const lessonDone=map.roadGate.id===undefined ? state.completed.length===map.sites.length
    : state.completed.includes(map.roadGate.id);
  if (gate.open && !gate.recovered && king.x>=map.roadGate.x && lessonDone) {
    gate.recovered=true;
    gate.restoredHp=changeArmyHp(state,unit=>unit.maxHp*rules.roadGateHeal);
  }
}

export function strike(state,attacker,defender,random=Math.random) {
  if (defender.king && defender.side==='red' && (!state.roadGate.recovered || state.completed.length!==3)) return;
  if (!alive(attacker) || !alive(defender) || attacker.immune>0 || defender.immune>0 ||
      attacker.side===defender.side || attacker.cooldown>0 || state.event || state.result) return;
  if (guardedKingHit(attacker,defender)) {
    if (state.clock<(defender.guardUntil ?? 0)) return;
    defender.guardUntil=state.clock+rules.kingHitInterval;
    attacker.lastKingHit=state.clock;
  }
  attacker.lastMelee=defender.lastMelee=state.clock;
  combatHit(state,attacker,defender,damageOf(state,attacker,defender,random()),random);
}

function damageOf(state,attacker,defender,roll=0) {
  const pressure=attacker.side==='red' && !attacker.king ? rules.enemyHitMultiplier : 1;
  return Math.max(1,Math.round((attackOf(state,attacker)-defenseOf(state,defender)+roll*3)*pressure));
}

function combatHit(state,attacker,defender,damage,random) {
  recordEnemyAttack(state,attacker,defender);
  attacker.cooldown=.68;
  effect(state,attacker,'⚔','#fff2cf');
  defender.hp=Math.max(0,defender.hp-damage);
  effect(state,defender,'−'+Number(damage.toFixed(2)),'#ffdf9a');
  if (defender.hp>0) return false;
  defender.pursuingKing=false;
  if (!defender.king && !attacker.king) {
    attacker.wins++;
    applyGrowth(attacker);
  }
  effect(state,attacker,'勝利','#fff1b1');
  effect(state,defender,'敗北','#ff9e93');
  if (defender.king) {
    defender.dead=true;
    state.result=defender.side==='red' ? 'clear' : 'over';
  } else if(defender.side==='blue') {
    defender.dead=true;
    state.stats.deaths++;
  } else {
    state.stats.defeated++;
    const joins=random()<rules.enemyDefection;
    if (joins && army(state,'blue').length<rules.limits.blue) recruit(state,defender);
    else defender.dead=true;
  }
  return true;
}

function openQuestion(state, now) {
  state.questionHistory ??= newQuestionHistory();
  state.event.question=generateQuestion(state.level,state.questionHistory);
  state.event.started=now;
}
export function visit(state,site,now) {
  if (state.event || state.result || state.completed.includes(site.id) || site.id!==state.completed.length) return;
  state.event={site,index:0,answer:null};
  openQuestion(state,now);
}

export function answer(state,option,now) {
  const event=state.event;
  if (!event || event.answer || !event.question.options.includes(option)) return null;
  const q=event.question;
  const correct=option===q.correct;
  state.stats.answered++;
  state.stats.correct+=Number(correct);
  let change='';
  let battle=null, effect=null;
  const adjust=(key,label)=>{
    const rate=correct ? rules.correctBoost : -rules.wrongPenalty;
    const before=state[key] ?? 1;
    state[key]=clamp(before*(1+rate),rules.minimumMultiplier,rules.maximumMultiplier);
    const after=state[key];
    effect={label,relativeChange:(after/before-1)*100,current:after*100};
    if (after===before) return `味方の${label}は${correct?'上限':'下限'}に達しています。`;
    return `味方の${label}が${after>before?'上昇':'低下'}しました。`;
  };
  switch(event.site.type) {
    case 'village':
      change=adjust('defenseMultiplier','防御力');
      break;
    case 'spring': {
      const rate=correct ? rules.springHeal : -rules.springHurt;
      const hp=changeArmyHp(state,unit=>Math.round(unit.maxHp*rate),1);
      effect={hp};
      change=hp===0 ? '味方全体のHPに変化はありません。'
        : correct ? '味方全体のHPが回復しました。' : '味方全体のHPが減少しました。';
      break;
    }
    case 'training':
      change=adjust('attackMultiplier','攻撃力');
      break;
    case 'checkpoint': {
      const nearest=side=>army(state,side).sort((a,b)=>
        a.immune-b.immune || distance(a,event.site)-distance(b,event.site))[0];
      const blue=nearest('blue');
      const red=army(state,'red').filter(u=>!state.roadGate.guards.includes(u.id))
        .sort((a,b)=>a.immune-b.immune || distance(a,event.site)-distance(b,event.site))[0];
      if (blue && red) {
        battle={blue:blue.id,red:red.id,phase:'deploy',wait:0,turn:'blue',hit:null};
      } else {
        change=red ? '味方の兵士がいないため、関所の戦闘は発生しません。'
          : '敵の兵士がいないため、関所の戦闘は発生しません。';
      }
      break;
    }
  }
  if (!correct) queueReview(state.questionHistory ??= newQuestionHistory(),q);
  event.answer={option,correct,change,battle,effect};
  return {date:new Date(now).toISOString(),level:q.level,questionId:q.id ?? null,passage:q.passage,prompt:q.prompt,
    selection:option,correctAnswer:q.correct,correct,elapsed:Math.max(0,now-event.started),kind:q.kind};
}

// Only the two participants move and fight. The overworld clock stays paused.
export function tickCheckpoint(state,dt,random=Math.random) {
  const event=state.event, result=event?.answer, battle=result?.battle;
  if (!battle || battle.phase==='done') return false;
  const blue=state.units.find(u=>u.id===battle.blue);
  const red=state.units.find(u=>u.id===battle.red);
  const units={blue,red};
  if (battle.phase==='deploy') {
    blue.x=event.site.x-2; red.x=event.site.x+2;
    blue.y=red.y=event.site.y;
    battle.phase='approach';
    return true;
  }
  for (const unit of [blue,red]) {
    unit.immune=Math.max(0,unit.immune-dt);
    unit.cooldown=Math.max(0,unit.cooldown-dt);
  }
  if (battle.phase==='approach') {
    const step=Math.min(.5*Math.max(0,distance(blue,red)-.7),2.5*dt);
    blue.x+=step;red.x-=step;
    if (distance(blue,red)<.72) battle.phase='fight';
    return true;
  }
  battle.wait=Math.max(0,battle.wait-dt);
  if (battle.phase==='finish') {
    if (!battle.wait) battle.phase='done';
    return true;
  }
  if (battle.wait || blue.immune || red.immune || distance(blue,red)>1.02) return true;
  const attacker=units[battle.turn];
  const target=attacker===blue ? red : blue;
  if (attacker.cooldown) return true;
  const wins=(attacker===blue)===result.correct;
  const base=damageOf(state,attacker,target);
  // The designated victor can take damage, but the opponent cannot land a finishing blow.
  const damage=wins ? Math.max(base,Math.ceil(target.maxHp/4)) : Math.min(base,Math.max(0,target.hp-1));
  const dealt=Math.min(target.hp,damage);
  const defeated=combatHit(state,attacker,target,dealt,random);
  battle.hit={side:battle.turn,damage:dealt};
  battle.wait=.36;
  battle.turn=battle.turn==='blue' ? 'red' : 'blue';
  if (defeated) {
    battle.phase='finish';
    battle.wait=.72;
    result.change=target.side===attacker.side ? '敗れた兵士が勝った軍に寝返った' : '敗れた兵士は戦闘で撃破された';
  }
  return true;
}

export function advance(state,now) {
  const event=state.event;
  if (!event?.answer || (event.answer.battle && event.answer.battle.phase!=='done')) return false;
  if (++event.index===3) {
    state.completed.push(event.site.id);
    state.event=null;

  } else {
    event.answer=null;
    openQuestion(state,now);
  }
  return true;
}

const meleeReachSquared=1.02**2;

function findMeleeTarget(map,state,attacker,candidates) {
  let selected=null, best=Infinity;
  for(const enemy of candidates){
    if(enemy.hp<=0 || enemy.immune || enemy.side===attacker.side) continue;
    const gap=(attacker.x-enemy.x)**2+(attacker.y-enemy.y)**2;
    const priority=gap+(attacker.side==='red' && !attacker.king && enemy.king ? meleeReachSquared : 0);
    if(gap<meleeReachSquared && priority<best &&
      passable(map,state,(attacker.x+enemy.x)/2,(attacker.y+enemy.y)/2)){
      best=priority;selected=enemy;
    }
  }
  return selected;
}

export function tick(map,state,input,dt,now=Date.now()) {
  if (state.event || state.result) return;
  state.clock+=dt;
  const [king]=state.units;
  const previousX=king.x;
  const length=Math.max(1,Math.hypot(input.x,input.y));
  move(map,state,king,input.x*7*dt/length,input.y*7*dt/length);
  markEnemyPursuit(state,king,previousX);
  updateRoadGate(map,state,king);
  const site=map.sites[state.completed.length];
  if (site && distance(king,site)<.65) {
    visit(state,site,now);
    return;
  }
  const blue=[], red=[];
  const enemyKing=state.units[1];
  for (const u of state.units) {
    if (u.hp<=0) continue;
    u.cooldown=Math.max(0,u.cooldown-dt);
    u.immune=Math.max(0,u.immune-dt);
    if (!u.king) (u.side==='blue'?blue:red).push(u);
  }
  const teams=[[king,...blue],state.roadGate.recovered && state.completed.length===3?[enemyKing,...red]:red];
  state.combatClock-=dt;
  if (state.combatClock<=0) {
    state.combatClock=.12;
    const targets=[new Map(),new Map()];
    for (const [index,team] of teams.entries()) {
      for (const u of team) {
        const key=Math.floor(u.x/2)+100*Math.floor(u.y/2);
        if (!targets[index].has(key)) targets[index].set(key,[]);
        targets[index].get(key).push(u);
      }
    }
    const kingCandidates=[];
    for (const [index,team] of teams.entries()) {
      for (const u of team) {
        if (u.hp<=0 || u.cooldown || u.immune || u.side!==(index===0?'blue':'red')) continue;
        const cx=Math.floor(u.x/2), cy=Math.floor(u.y/2);
        const nearby=[];
        for (let y=cy-1;y<=cy+1;y++) for (let x=cx-1;x<=cx+1;x++) {
          const bucket=targets[1-index].get(x+100*y);
          if(bucket) nearby.push(...bucket);
        }
        const closest=findMeleeTarget(map,state,u,nearby);
        if (index===1 && closest===king && guardedKingHit(u,king)) kingCandidates.push(u);
        else if (closest) strike(state,u,closest);
        if (state.result) return;
      }
    }
    if (kingCandidates.length && state.clock>=(king.guardUntil ?? 0)){
      // Preserve the king's hit interval while letting waiting attackers take turns.
      let next=kingCandidates[0];
      for(const u of kingCandidates){
        if((u.lastKingHit ?? -Infinity)<(next.lastKingHit ?? -Infinity)) next=u;
      }
      strike(state,next,king);
      if(state.result) return;
    }

  }
  const formation=state.direction ??= 1;
  if (input.x) state.direction=Math.sign(input.x);
  const broad=(state.stage>=8 && blue.length>=58) || (state.stage===7 && blue.length>=67);
  const finalFront=state.stage===rules.stages && blue.length>=48;
  const ranksAcross=blue.length<=25 ? 5 : finalFront ? 15 : broad ? 13 : 11;
  const spacing=blue.length<=25 ? .26 : finalFront ? .58 : broad ? .53 : .49;
  blue.forEach((u,i)=>{
    if (u.side!=='blue' || u.hp<=0) return;
    const column=Math.floor(i/ranksAcross), row=i%ranksAcross;
    const target={x:clamp(king.x+formation*(1.65-column*.58),1,width-2),
      y:clamp(king.y+(row-(ranksAcross-1)/2)*spacing,1,height-2)};
    steer(map,state,u,target,8.3,dt);
  });
  moveEnemies(map,state,red,blue,dt,
    (u,dx,dy)=>move(map,state,u,dx,dy),
    u=>findMeleeTarget(map,state,u,teams[0]));
  if (state.roadGate.recovered && state.completed.length===3 && distance(enemyKing,king)<5) steer(map,state,enemyKing,king,2.6,dt);
  state.effects=state.effects.filter(item=>item.until>state.clock);
}
