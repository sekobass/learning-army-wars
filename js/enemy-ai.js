import { activityOf } from './enemy-activity.js';

const plans=new WeakMap();
const stepTime=.24;
const sq=(x,y)=>x*x+y*y;
const gap=(a,b)=>sq(a.x-b.x,a.y-b.y);

function navigation(map,state) {
  const width=map.terrain[0].length, height=map.terrain.length;
  const cell=(x,y)=>Math.round(x)+Math.round(y)*width;
  const point=index=>({x:index%width,y:Math.floor(index/width)});
  const closed=new Set(map.sites.filter(site=>!state.completed.includes(site.id)).map(site=>site.x));
  if(map.roadGate && !state.roadGate.open) closed.add(map.roadGate.x);
  const open=new Uint8Array(width*height);
  map.terrain.forEach((row,y)=>row.forEach((kind,x)=>{
    if (kind!=='forest' && kind!=='rock' && !closed.has(x)) open[y*width+x]=1;
  }));
  const fields=new Map();
  const offsets=[-1,1,-width,width];
  function field(goal) {
    if (fields.has(goal)) return fields.get(goal);
    const dist=new Int16Array(open.length).fill(-1);
    if (open[goal]) {
      const queue=new Uint16Array(open.length);
      let first=0,last=0;
      queue[last++]=goal;dist[goal]=0;
      while(first<last){
        const current=queue[first++];
        for(const offset of offsets){
          const next=current+offset;
          if(!open[next] || dist[next]>=0) continue;
          dist[next]=dist[current]+1;queue[last++]=next;
        }
      }
    }
    if(fields.size>=256) fields.delete(fields.keys().next().value);
    fields.set(goal,dist);
    return dist;
  }
  let refreshClock=-1;
  const refreshed=new Set();
  function refresh(target,clock) {
    if (refreshClock!==clock) {refreshClock=clock;refreshed.clear();}
    const goal=cell(target.x,target.y);
    if (!refreshed.has(goal)) {fields.delete(goal);refreshed.add(goal);}
  }
  function waypoint(unit,target,detour=false) {
    const from=cell(unit.x,unit.y), goal=cell(target.x,target.y);
    if (from===goal) return target;
    if (!open[goal]) return null;
    const dx=target.x-unit.x,dy=target.y-unit.y;
    const steps=Math.ceil(Math.max(Math.abs(dx),Math.abs(dy))*3);
    let clear=!detour && steps<=24;
    for(let i=1;clear && i<steps;i++){
      if(!open[cell(unit.x+dx*i/steps,unit.y+dy*i/steps)]) {clear=false;break;}
    }
    if(clear) return target;
    // Consecutive soldiers reuse route costs to the same destination cell.
    const dist=field(goal);
    if (dist[from]<1) return null;
    let best=from;
    for (const next of [from-1,from+1,from-width,from+width]) {
      if (dist[next]>=0 && dist[next]<dist[best]) best=next;
    }
    if (best===from) return null;
    // Align inside the current tile before stepping into a neighbor at a corner.
    const center=point(from), next=point(best);
    if (detour && gap(unit,center)>.18**2) return center;
    return !detour && best===goal && gap(unit,target)<1.4 ? target : next;
  }
  return {cell,open,waypoint,field,refresh};
}

const sector=(map,x)=>map.sites.filter(site=>site.x<x).length;
const average=units=>({
  x:units.reduce((sum,u)=>sum+u.x,0)/units.length,
  y:units.reduce((sum,u)=>sum+u.y,0)/units.length
});

function groupSoldiers(map,state,enemies) {
  const groups=[];
  const remaining=[...enemies];
  const castle=map.castle;
  const guards=remaining.filter(u=>sector(map,u.x)===3).sort((a,b)=>gap(a,castle)-gap(b,castle)).slice(0,state.stage<5?3:5);
  const guardIds=new Set(guards.map(u=>u.id));
  if (guards.length) groups.push({units:guards,anchor:castle,guard:true});
  for(let zone=0;zone<=3;zone++){
    const area=remaining.filter(u=>!guardIds.has(u.id) && sector(map,u.x)===zone)
      .sort((a,b)=>Number(a.y>=11)-Number(b.y>=11) || a.x-b.x);
    const size=state.stage<5?3:4;
    const groupsInArea=Math.max(1,Math.min(Math.ceil(area.length/size),Math.floor(area.length/3)));
    for(let i=0;i<groupsInArea;i++){
      const units=area.slice(Math.floor(i*area.length/groupsInArea),Math.floor((i+1)*area.length/groupsInArea));
      if(units.length) groups.push({units,anchor:average(units),guard:false});
    }
  }
  return groups;
}

function nearest(items,point,range,usable=()=>true) {
  let selected=null,best=range**2;
  for(const item of items){
    const d=gap(item,point);
    if(d<best && usable(item)){selected=item;best=d;}
  }
  return selected;
}

function addRecruits(plan,map,enemies) {
  const assigned=new Set();
  for(const group of plan.groups){
    group.units=group.units.filter(u=>u.hp>0 && u.side==='red');
    group.units.forEach(u=>assigned.add(u.id));
  }
  plan.groups=plan.groups.filter(group=>group.units.length);
  for(const unit of enemies){
    if(unit.side!=='red' || unit.hp<=0 || assigned.has(unit.id)) continue;
    const group=plan.groups.find(g=>!g.guard && g.units.length<8 && gap(g.anchor,unit)<36 &&
      sector(map,g.anchor.x)===sector(map,unit.x));
    if(group) group.units.push(unit);
    else plan.groups.push({units:[unit],anchor:{x:unit.x,y:unit.y},guard:false});
  }
}

// Advancing past a soldier commits that individual to pursuit, even across a wall.
export function markEnemyPursuit(state,king,previousX) {
  const range=3.1+state.stage*.18;
  for (const unit of state.units) {
    if (unit.king || unit.side!=='red' || unit.hp<=0 || unit.pursuingKing) continue;
    const passed=previousX!==king.x && Math.min(previousX,king.x)<=unit.x &&
      unit.x<=Math.max(previousX,king.x);
    if (passed || gap(unit,king)<=range**2) unit.pursuingKing=true;
  }
}

function selectOrders(plan,map,state,enemies,allies,king) {
  addRecruits(plan,map,enemies);
  const nav=plan.nav;
  const patrol=plan.groups.map(group=>{
    const patrolUnits=group.units.filter(u=>!u.pursuingKing);
    if (!patrolUnits.length) {
      group.target=null;
      return null;
    }
    const center=average(patrolUnits);
    const target=nearest(allies,center,3.6+state.stage*.16,u=>u.id!==0)
      ?? nearest(allies,center,3.1+state.stage*.18);
    const active=allies.find(u=>u.id===group.targetId);
    const reachable=u=>{
      if (!u || u.hp<=0 || u.side!=='blue' || u.immune>0) return false;
      // Closed learning gates divide the map. Once opened, pursuit may cross them.
      const goal=nav.cell(u.x,u.y);
      return !!nav.open[goal] && nav.field(goal)[nav.cell(patrolUnits[0].x,patrolUnits[0].y)]>=0;
    };
    const closeToPost=u=>gap(u,map.castle)<2.4**2;
    if (group.guard) {
      group.target=(reachable(target) && closeToPost(target)) ? target
        : nearest(allies,map.castle,2.4,reachable);
      return null;
    }
    if(reachable(target)) group.alertUntil=state.clock+3.2;
    const remembered=reachable(active) && group.alertUntil>state.clock && gap(active,group.anchor)<17**2;
    const detected=(reachable(target) && gap(target,group.anchor)<15**2) ? target : remembered ? active : null;
    return {group,center,reachable,detected};
  }).filter(Boolean);
  const battles=[];
  for (const group of plan.groups) {
    const engaged=group.units.find(u=>state.clock-(u.lastMelee ?? -Infinity)<1.15);
    const target=engaged && nearest(allies,engaged,3.5);
    if (target) battles.push({group,center:engaged,detected:target});
  }
  const waiting=state.clock-plan.lastMoved>3.2;
  const maxGroups=state.stage<5 && !battles.length ? 1 : 2;
  const candidates=[];
  for(const item of patrol){
    const {group,center,reachable,detected}=item;
    const supporter=battles.find(b=>b.group!==group && gap(center,b.center)<(6+state.stage*.32)**2 &&
      gap(group.anchor,b.detected)<15**2 && reachable(b.detected));
    const sortie=waiting && gap(center,king)<(19+state.stage*.5)**2 && gap(group.anchor,king)<22**2 && reachable(king);
    // Send independent groups toward different nearby soldiers when possible.
    const available=detected ?? supporter?.detected ?? (sortie ?
      nearest(allies,center,22,u=>u.id!==0 && reachable(u)) ?? king : null);
    group.target=null;
    if(available){
      // Reserve the first slot for contact, then favor nearby reinforcements over idle sorties.
      const priority=(detected?0:supporter?18:45)+gap(center,available)*.13;
      candidates.push({...item,available,priority});
    }
  }
  candidates.sort((a,b)=>a.priority-b.priority);
  const used=new Set();
  for(const {group,available,center,reachable} of candidates.slice(0,maxGroups)){
    const other=used.has(available.id) && nearest(allies,center,11,u=>u.id!==0 && !used.has(u.id) && reachable(u));
    group.target=other || available;
    group.targetId=group.target.id;
    if (waiting || battles.some(b=>b.group===group)) group.alertUntil=state.clock+3.2;
    used.add(group.targetId);
  }
}

export function releaseEnemy(state,unit) {
  for(const group of plans.get(state)?.groups ?? []){
    const index=group.units.indexOf(unit);
    if(index>=0) group.units.splice(index,1);
  }
}

export function moveEnemies(map,state,enemies,blue,dt,move,meleeTarget) {
  const king=state.units[0];
  let plan=plans.get(state);
  if (!plan) {
    plan={groups:groupSoldiers(map,state,enemies),marker:{x:king.x,y:king.y},lastMoved:state.clock,
      next:0,gates:-1};
    plans.set(state,plan);
  }
  if (gap(king,plan.marker)>.45**2) {
    plan.marker={x:king.x,y:king.y};plan.lastMoved=state.clock;
  }
  const gateVersion=state.completed.length*2+Number(state.roadGate.open);
  if(plan.gates!==gateVersion){
    plan.gates=gateVersion;plan.nav=navigation(map,state);plan.next=0;
  }
  if(state.clock>=plan.next){
    plan.next=state.clock+stepTime;
    selectOrders(plan,map,state,enemies,[...blue.filter(u=>u.hp>0 && u.side==='blue' && !u.immune),king],king);
  }
  const nav=plan.nav;
  const closedGates=map.sites.filter(site=>!state.completed.includes(site.id));
  if(map.roadGate && !state.roadGate.open) closedGates.push(map.roadGate);
  const occupied=new Map();
  for(const u of enemies){
    if(u.side!=='red' || u.hp<=0) continue;
    const key=nav.cell(u.x,u.y);
    if(!occupied.has(key)) occupied.set(key,[]);
    occupied.get(key).push(u);
  }
  for(const [index,group] of plan.groups.entries()){
    for(const [slot,u] of group.units.entries()){
      if (u.side!=='red'||u.hp<=0) continue;
      const log=activityOf(u);
      if (u.immune) {
        log.reason='immunity';
        log.still=0;
        continue;
      }
      const contact=u.pursuingKing && meleeTarget(u);
      if (contact) {
        log.target=contact.id;
        log.reason=u.cooldown ? 'attack-cooldown'
          : contact.king && state.clock<(contact.guardUntil ?? 0) ? 'king-guard' : 'melee';
        log.still=0;
        continue;
      }
      const target=u.pursuingKing ? king : group.target;
      const chasing=target?.hp>0 && target.side==='blue';
      let x,y;
      if(chasing){
        log.target=target.id;
        if (u.pursuingKing) {
          const gate=closedGates.filter(site=>
            (u.x<site.x && target.x>=site.x || u.x>site.x && target.x<=site.x))
            .sort((a,b)=>Math.abs(a.x-u.x)-Math.abs(b.x-u.x))[0];
          x=gate ? gate.x+Math.sign(u.x-gate.x) : target.x;
          y=gate ? gate.y : target.y;
          log.reason=gate && sq(u.x-x,u.y-y)<.18**2 ? 'closed-gate' : 'pursuit';
        } else {
          const side=Math.sign(group.anchor.y-target.y)||((index%2)*2-1);
          const angle=slot*2.399+index*.7;
          x=target.x+Math.cos(angle)*.67;
          y=target.y+Math.sin(angle)*.52+side*.24;
          if(!nav.open[nav.cell(x,y)])({x,y}=target);
          log.reason='squad';
        }
      }else{
        log.target=null;
        log.reason=group.guard?'guard':'patrol';
        const anchor=group.guard
          ? {x:map.castle.x+1+(slot%2),y:map.castle.y+(slot-2)*.8}
          : {x:u.homeX??group.anchor.x,y:u.homeY??group.anchor.y};
        const step=Math.floor(state.clock/2.4+index*.31+slot*.17)%4;
        const dx=[-1,0,1,0][step],dy=[0,1,0,-1][step];
        x=anchor.x+dx*(group.guard?.34:1.4);
        y=anchor.y+dy*(group.guard?.34:1.4);
        if(!nav.open[nav.cell(x,y)] || (!group.guard && Math.abs(anchor.y-11)>=4 && Math.abs(y-11)<3.7)) ({x,y}=anchor);
      }
      const goal={x,y};
      const oldX=u.x,oldY=u.y;
      const speed=u.pursuingKing?2.8+state.stage*.045:chasing?3.55+state.stage*.055:1.22;
      const step=(dx,dy)=>{
        const length=Math.hypot(dx,dy);
        if(length<.001) return;
        const scale=Math.min(1,speed*dt/length);
        move(u,dx*scale,dy*scale);
      };
      const replan=u.pursuingKing && log.still+dt>=2;
      if(replan){
        nav.refresh(goal,state.clock);
        log.replans++;
        log.still=0;
      }
      const point=nav.waypoint(u,goal,replan);
      if(!point){
        log.reason='no-route';
      }else{
        let dx=point.x-u.x,dy=point.y-u.y;
        let pushX=0,pushY=0;
        for(const other of occupied.get(nav.cell(u.x,u.y)) ?? []){
          if(other===u) continue;
          const d=Math.hypot(u.x-other.x,u.y-other.y);
          if(d<.48){
            pushX+=d>.001?(u.x-other.x)/d:(u.id<other.id?-1:1);
            pushY+=d>.001?(u.y-other.y)/d:0;
          }
        }
        // Separation may steer sideways, but cannot cancel or reverse progress.
        const forward=Math.hypot(dx,dy);
        if(forward>.01 && !replan && log.reason!=='closed-gate'){
          const lateral=(dx*pushY-dy*pushX)/forward;
          const shift=Math.max(-.25,Math.min(.25,lateral*.13));
          dx-=dy/forward*shift;
          dy+=(point.x-u.x)/forward*shift;
        }
        step(dx,dy);
        if(u.x===oldX && u.y===oldY){
          const detour=nav.waypoint(u,goal,true);
          if(detour) step(detour.x-u.x,detour.y-u.y);
        }
      }
      const traveled=Math.hypot(u.x-oldX,u.y-oldY);
      if (!traveled && log.reason==='pursuit') log.reason='blocked-step';
      log.distance+=traveled;
      if(!u.pursuingKing || log.reason==='closed-gate' || u.cooldown){
        log.still=0;
      }else if(sq(u.x-log.x,u.y-log.y)>.075**2){
        log.x=u.x;log.y=u.y;log.still=0;
      }else{
        log.still+=dt;
        log.maxStill=Math.max(log.maxStill,log.still);
      }
    }
  }
}
