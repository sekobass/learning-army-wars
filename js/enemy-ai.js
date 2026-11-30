const plans=new WeakMap();
const stepTime=.24;
const sq=(x,y)=>x*x+y*y;
const gap=(a,b)=>sq(a.x-b.x,a.y-b.y);

function navigation(map,state) {
  const width=map.terrain[0].length, height=map.terrain.length;
  const cell=(x,y)=>Math.round(x)+Math.round(y)*width;
  const point=index=>({x:index%width,y:Math.floor(index/width)});
  const closed=new Set(map.sites.filter(site=>!state.completed.includes(site.id)).map(site=>site.x));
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
  function waypoint(unit,target,detour=false) {
    const from=cell(unit.x,unit.y), goal=cell(target.x,target.y);
    if (from===goal) return target;
    if (!open[goal]) return unit;
    const dx=target.x-unit.x,dy=target.y-unit.y;
    const steps=Math.ceil(Math.max(Math.abs(dx),Math.abs(dy))*3);
    let clear=!detour;
    for(let i=1;clear && i<steps;i++){
      if(!open[cell(unit.x+dx*i/steps,unit.y+dy*i/steps)]) {clear=false;break;}
    }
    if(clear) return target;
    // Consecutive soldiers reuse route costs to the same destination cell.
    const dist=field(goal);
    if (dist[from]<1) return unit;
    let best=from;
    for (const next of [from-1,from+1,from-width,from+width]) {
      if (dist[next]>=0 && dist[next]<dist[best]) best=next;
    }
    return !detour && best===goal && gap(unit,target)<1.4 ? target : point(best);
  }
  return {cell,open,waypoint,field};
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
    const passed=previousX<=unit.x && unit.x<king.x;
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

export function moveEnemies(map,state,enemies,blue,dt,move) {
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
  if(plan.gates!==state.completed.length){
    plan.gates=state.completed.length;plan.nav=navigation(map,state);plan.next=0;
  }
  if(state.clock>=plan.next){
    plan.next=state.clock+stepTime;
    selectOrders(plan,map,state,enemies,[...blue.filter(u=>u.hp>0 && u.side==='blue' && !u.immune),king],king);
  }
  const nav=plan.nav;
  const occupied=new Map();
  for(const u of enemies){
    if(u.side!=='red' || u.hp<=0) continue;
    const key=nav.cell(u.x,u.y);
    if(!occupied.has(key)) occupied.set(key,[]);
    occupied.get(key).push(u);
  }
  for(const [index,group] of plan.groups.entries()){
    for(const [slot,u] of group.units.entries()){
      if (u.side!=='red'||u.hp<=0||u.immune) continue;
      // A soldier in melee reach can intercept a pursuer, without clearing its order.
      if (u.pursuingKing && blue.some(ally=>{
        if (ally.side!=='blue' || ally.hp<=0 || ally.immune>0 || gap(u,ally)>.9**2) return false;
        if (!nav.open[nav.cell((u.x+ally.x)/2,(u.y+ally.y)/2)]) return false;
        return (ally.x-u.x)*(king.x-u.x)+(ally.y-u.y)*(king.y-u.y)>0;
      })) continue;
      const target=u.pursuingKing ? king : group.target;
      const chasing=target?.hp>0 && target.side==='blue';
      let x,y;
      if(chasing){
        const side=Math.sign(group.anchor.y-target.y)||((index%2)*2-1);
        const angle=u.pursuingKing ? u.id*2.399 : slot*2.399+index*.7;
        const radius=u.pursuingKing ? .55+(u.id%7)*.09 : .67;
        x=target.x+Math.cos(angle)*radius;
        y=target.y+Math.sin(angle)*radius*.78+side*.24;
        if(!nav.open[nav.cell(x,y)])({x,y}=target);
      }else{
        const anchor=group.guard
          ? {x:map.castle.x+1+(slot%2),y:map.castle.y+(slot-2)*.8}
          : {x:u.homeX??group.anchor.x,y:u.homeY??group.anchor.y};
        const step=Math.floor(state.clock/2.4+index*.31+slot*.17)%4;
        const dx=[-1,0,1,0][step],dy=[0,1,0,-1][step];
        x=anchor.x+dx*(group.guard?.34:1.4);
        y=anchor.y+dy*(group.guard?.34:1.4);
        if(!nav.open[nav.cell(x,y)] || (!group.guard && Math.abs(anchor.y-11)>=4 && Math.abs(y-11)<3.7)) ({x,y}=anchor);
      }
      const point=nav.waypoint(u,{x,y});
      let dx=point.x-u.x,dy=point.y-u.y;
      for(const other of occupied.get(nav.cell(u.x,u.y)) ?? []){
        if(other===u) continue;
        const d=Math.hypot(u.x-other.x,u.y-other.y);
        if(d<.48){
          dx+=(d>.001?(u.x-other.x)/d:(u.id<other.id?-1:1))*.35;
          dy+=(d>.001?(u.y-other.y)/d:0)*.35;
        }
      }
      const length=Math.hypot(dx,dy);
      if(length>.045){
        const speed=u.pursuingKing?2.8+state.stage*.045:chasing?3.55+state.stage*.055:1.22;
        const scale=Math.min(1,speed*dt/length);
        const oldX=u.x,oldY=u.y;
        move(u,dx*scale,dy*scale);
        if (u.x===oldX && u.y===oldY) {
          const next=nav.waypoint(u,{x,y},true);
          const dx=next.x-u.x,dy=next.y-u.y;
          const scale=Math.min(1,speed*dt/(Math.hypot(dx,dy)||1));
          move(u,dx*scale,dy*scale);
        }
      }
    }
  }
}
