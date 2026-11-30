const activity=new WeakMap();
const tracked=new WeakMap();

export function activityOf(unit) {
  if (!activity.has(unit)) {
    activity.set(unit,{x:unit.x,y:unit.y,still:0,maxStill:0,distance:0,attacks:0,
      replans:0,lastAttack:null,lastAttackTarget:null,target:null,reason:'pending'});
  }
  return activity.get(unit);
}

export function enableEnemyActivity(state) {
  tracked.set(state,new Map(state.units.filter(u=>u.side==='red' && !u.king).map(u=>[u.id,u])));
}

export function trackEnemy(state,unit) {
  if (unit.side==='red' && !unit.king) tracked.get(state)?.set(unit.id,unit);
}

export function recordEnemyAttack(state,attacker,defender) {
  if (attacker.side!=='red' || attacker.king) return;
  const log=activityOf(attacker);
  log.attacks++;
  log.lastAttack=state.clock;
  log.lastAttackTarget=defender.id;
  log.target=defender.id;
  log.still=0;
}

export function enemyActivitySnapshot(state) {
  if (!state) return null;
  const units=tracked.has(state) ? [...tracked.get(state).values()]
    : state.units.filter(u=>u.side==='red' && !u.king && u.hp>0);
  return {stage:state.stage,clock:state.clock,paused:Boolean(state.event || state.result),
    soldiers:units.map(u=>{
      const log=activityOf(u);
      const reason=u.hp<=0 ? 'defeated' : u.side==='blue' ? 'defected' : log.reason;
      return {...log,id:u.id,side:u.side,hp:u.hp,pursuing:Boolean(u.pursuingKing),
        x:u.x,y:u.y,cooldown:u.cooldown,immune:u.immune,reason};
    })};
}

export function clearEnemyOrder(unit) {
  const log=activity.get(unit);
  if (log) log.target=null;
}
