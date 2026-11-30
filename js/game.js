import { rules } from './config.js';
import { generateQuestion } from './questions.js';

export const width = 112;
export const height = 22;
const center = 11;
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
  const terrain = Array.from({length:height}, (_, y) => Array.from({length:width}, (_, x) => {
    if (x === 0 || x === width-1 || y === 0 || y === height-1) return 'forest';
    const site = sites.find(site => site.x === x);
    if (site) return y === site.y ? 'road' : 'rock';
    if (Math.abs(y-center) <= 4) return 'road';
    const noise = ((x*199+y*71+stage*57) ^ (x*y*43)) % 100;
    return noise < 17 ? 'forest' : noise < 23 ? 'rock' : 'grass';
  }));
  return {sites,terrain,castle:{x:105,y:center}};
}

export function makeUnit(id, side, x, y, rank=0, king=false, stage=1) {
  const stats = rules.ranks[rank];
  const bonus = king && side === 'red' ? stage : 0;
  const maxHp = king ? (side === 'blue' ? 160 : 68+bonus*9) : stats.hp;
  return {id,side,x,y,rank,king,hp:maxHp,maxHp,attack:king ? 18+bonus : stats.attack,
    defense:king ? 6+Math.floor(bonus/2) : stats.defense, xp:stats.xp, cooldown:0, immune:0};
}

export function startStage(stage, level, carry={}) {
  const map = makeMap(stage);
  const player = makeUnit(0,'blue',5,center,0,true);
  const units = [player, makeUnit(1,'red',map.castle.x,map.castle.y,0,true,stage)];
  const count = Math.min(rules.limit, Math.max(rules.initialArmy,carry.army ?? 0));
  for (let i=0; i<count; i++) {
    const soldier = makeUnit(i+2,'blue',2+(i%4)*.65,center-3+(Math.floor(i/4)%10)*.63);
    if (carry.veterans?.[i]) {
      soldier.xp = carry.veterans[i];
      promote(soldier);
      soldier.hp = soldier.maxHp;
    }
    units.push(soldier);
  }
  const enemies = Math.min(rules.limit, rules.enemyInitial+(stage-1)*rules.enemyGrowth);
  for (let i=0; i<enemies; i++) {
    const zone = i%3;
    const slot = Math.floor(i/3);
    const rank = Math.min(3, Math.floor((stage-1+(i%5))/4));
    units.push(makeUnit(units.length,'red',32+zone*27+(slot%7)*2,center-3+(slot%6)*1.2,rank));
  }
  return {stage,level,units,clock:0,completed:[],event:null,result:null,attackMultiplier:1,defenseMultiplier:1,
    previous:null,retries:{},carry,combatClock:0,effects:[],nextId:units.length};
}

export const army = (state,side) => state.units.filter(u => u.side === side && !u.king && u.hp>0);
export const attackOf = (state,u) => u.attack*(u.side === 'blue' ? state.attackMultiplier : 1);
export const defenseOf = (state,u) => u.defense*(u.side === 'blue' ? (state.defenseMultiplier ?? 1) : 1);
export function passable(map,state,x,y,side='blue') {
  const col = Math.floor(x+.5), row = Math.floor(y+.5);
  const terrain = map.terrain[row]?.[col];
  if (!terrain || terrain === 'rock' || terrain === 'forest') return false;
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
  const gate = map.sites.find(site => Math.floor(u.x+.5)===site.x ||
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

function promote(u) {
  while (rules.ranks[u.rank+1]?.xp <= u.xp) {
    const stats=rules.ranks[++u.rank];
    u.hp+=stats.hp-u.maxHp;
    u.maxHp=stats.hp;
    u.attack=stats.attack;
    u.defense=stats.defense;
  }
}

function turn(state,u,side) {
  if (army(state,side).length >= rules.limit) {
    // A defeated recruit waits off the battlefield if the winning army is full.
    u.hp=0;
    return false;
  }
  u.side=side;
  u.hp=Math.max(1,Math.round(u.maxHp*rules.turnHealth));
  u.immune=rules.immunity;
  u.cooldown=rules.immunity;
  effect(state,u,'寝返り',side==='blue' ? '#89cafa' : '#ff8a80');
  return true;
}

export function strike(state,attacker,defender,random=Math.random) {
  if (attacker.hp<=0 || defender.hp<=0 || attacker.immune>0 || defender.immune>0 ||
      attacker.side===defender.side || attacker.cooldown>0 || state.event || state.result) return;
  combatHit(state,attacker,defender,damageOf(state,attacker,defender,random()));
}

function damageOf(state,attacker,defender,roll=0) {
  return Math.max(1,Math.round(attackOf(state,attacker)-defenseOf(state,defender)+roll*3));
}

function combatHit(state,attacker,defender,damage) {
  attacker.cooldown=.68;
  effect(state,attacker,'⚔','#fff2cf');
  defender.hp=Math.max(0,defender.hp-damage);
  effect(state,defender,'−'+damage,'#ffdf9a');
  if (defender.hp>0) return false;
  if (!attacker.king) {
    attacker.xp++;
    promote(attacker);
  }
  effect(state,attacker,'勝利','#fff1b1');
  effect(state,defender,'敗北','#ff9e93');
  if (defender.king) {
    state.result=defender.side==='red' ? 'clear' : 'over';
  } else {
    turn(state,defender,attacker.side);
  }
  return true;
}

function openQuestion(state, now) {
  const level = state.level;
  const list = state.retries[level] ??= [];
  const retryIndex = list.findIndex(item => item.wait<=0 && item.template!==state.previous?.template);
  const retry = retryIndex<0 ? null : list.splice(retryIndex,1)[0].template;
  list.forEach(item => item.wait--);
  state.event.question=generateQuestion(level,state.previous,retry);
  state.previous=state.event.question;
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
  let change='';
  let battle=null;
  switch(event.site.type) {
    case 'village':
      state.defenseMultiplier=(state.defenseMultiplier ?? 1)*(correct ? 1+rules.villageDefense : 1-rules.villageDefense);
      change=`味方の防御力 ${correct ? '+' : '−'}${Math.round(rules.villageDefense*100)}%`;
      break;
    case 'spring': {
      const rate=correct ? rules.springHeal : -rules.springHurt;
      for (const u of [state.units[0], ...army(state,'blue')]) {
        u.hp=clamp(u.hp+Math.round(u.maxHp*rate),1,u.maxHp);
      }
      change=correct ? '味方全体のHPが回復' : '味方全体のHPが減少';
      break;
    }
    case 'training':
      state.attackMultiplier*=correct ? 1+rules.training : 1-rules.training;
      change=`味方の攻撃力 ${correct ? '+' : '−'}${Math.round(rules.training*100)}%`;
      break;
    case 'checkpoint': {
      const nearest=side=>army(state,side).sort((a,b)=>
        a.immune-b.immune || distance(a,event.site)-distance(b,event.site))[0];
      const blue=nearest('blue'), red=nearest('red');
      if (blue && red) {
        battle={blue:blue.id,red:red.id,phase:'deploy',wait:0,turn:'blue',hit:null};
      } else {
        change=red ? '味方の兵士がいないため、関所の戦闘は発生しません。'
          : '敵の兵士がいないため、関所の戦闘は発生しません。';
      }
      break;
    }
  }
  const retries=state.retries[q.level] ??= [];
  if (!correct && !retries.some(item=>item.template===q.template)) {
    retries.push({template:q.template,wait:1});
  }
  event.answer={option,correct,change,battle};
  return {date:new Date(now).toISOString(),level:q.level,passage:q.passage,prompt:q.prompt,
    selection:option,correctAnswer:q.correct,correct,elapsed:Math.max(0,now-event.started),kind:q.kind};
}

// Only the two participants move and fight. The overworld clock stays paused.
export function tickCheckpoint(state,dt) {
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
  const defeated=combatHit(state,attacker,target,dealt);
  battle.hit={side:battle.turn,damage:dealt};
  battle.wait=.36;
  battle.turn=battle.turn==='blue' ? 'red' : 'blue';
  if (defeated) {
    battle.phase='finish';
    battle.wait=.72;
    result.change=target.side===attacker.side ? '敗れた兵士が勝った軍に寝返った' : '勝った軍が満員のため、敗れた兵士は戦場を離れた';
  }
  return true;
}

export function advance(state,now) {
  const event=state.event;
  if (!event?.answer || (event.answer.battle && event.answer.battle.phase!=='done')) return false;
  if (++event.index===3) {
    state.completed.push(event.site.id);
    state.event=null;
    state.units=state.units.filter(u=>u.king || u.hp>0);
  } else {
    event.answer=null;
    openQuestion(state,now);
  }
  return true;
}

export function tick(map,state,input,dt,now=Date.now()) {
  if (state.event || state.result) return;
  state.clock+=dt;
  const [king]=state.units;
  const length=Math.hypot(input.x,input.y) || 1;
  move(map,state,king,input.x*7*dt/length,input.y*7*dt/length);
  const site=map.sites[state.completed.length];
  if (site && distance(king,site)<.65) {
    visit(state,site,now);
    return;
  }
  const blue=army(state,'blue'), red=army(state,'red');
  const enemyKing=state.units[1];
  const teams={blue:[king,...blue],red:[enemyKing,...red]};
  for (const u of state.units) {
    if (u.hp<=0) continue;
    u.cooldown=Math.max(0,u.cooldown-dt);
    u.immune=Math.max(0,u.immune-dt);
  }
  state.combatClock-=dt;
  if (state.combatClock<=0) {
    state.combatClock=.12;
    const targets=[new Map(),new Map()];
    for (const [index,team] of Object.values(teams).entries()) {
      for (const u of team) {
        const key=Math.floor(u.x/2)+100*Math.floor(u.y/2);
        if (!targets[index].has(key)) targets[index].set(key,[]);
        targets[index].get(key).push(u);
      }
    }
    for (const [index,team] of Object.values(teams).entries()) {
      for (const u of team) {
        if (u.immune || u.side!==(index===0?'blue':'red')) continue;
        const cx=Math.floor(u.x/2), cy=Math.floor(u.y/2);
        let closest=null, best=1.02;
        for (let y=cy-1;y<=cy+1;y++) for (let x=cx-1;x<=cx+1;x++) {
          for (const enemy of targets[1-index].get(x+100*y) ?? []) {
            const gap=distance(u,enemy);
            if (gap<best && enemy.hp>0 && !enemy.immune && enemy.side!==u.side &&
                passable(map,state,(u.x+enemy.x)/2,(u.y+enemy.y)/2)) {
              best=gap; closest=enemy;
            }
          }
        }
        if (closest) strike(state,u,closest);
        if (state.result) return;
      }
    }
    state.units=state.units.filter(u=>u.king || u.hp>0);
  }
  const formation=state.direction ??= 1;
  if (input.x) state.direction=Math.sign(input.x);
  blue.forEach((u,i)=>{
    if (u.side!=='blue' || u.hp<=0) return;
    const column=Math.floor(i/9), row=i%9;
    const target={x:clamp(king.x+formation*(1.45-column*.62),1,width-2),
      y:clamp(king.y+(row-4)*.67,1,height-2)};
    steer(map,state,u,target,8.3,dt);
  });
  for (const u of red) {
    if (u.side==='red' && u.hp>0 && distance(u,king)<6.3) steer(map,state,u,king,3.2,dt);
  }
  if (state.completed.length===3 && distance(enemyKing,king)<5) steer(map,state,enemyKing,king,2.6,dt);
  state.effects=state.effects.filter(item=>item.until>state.clock);
}
