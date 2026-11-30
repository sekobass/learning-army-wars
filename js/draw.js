import { height,width } from './game.js';
import { facilities } from './config.js';

const colors={grass:'#658651',road:'#a19460',forest:'#35583c',rock:'#586359'};
const tint=(x,y)=>((x*51+y*79)^(x*y*11))&15;

function rectangle(c,color,x,y,w,h) {
  c.fillStyle=color;
  c.fillRect(Math.floor(x),Math.floor(y),Math.ceil(w),Math.ceil(h));
}

function tree(c,x,y,s) {
  rectangle(c,'#28392b',x+s*.42,y+s*.48,s*.18,s*.44);
  rectangle(c,'#273e31',x+s*.15,y+s*.32,s*.71,s*.5);
  rectangle(c,'#376143',x+s*.16,y+s*.19,s*.6,s*.45);
  rectangle(c,'#4f7950',x+s*.34,y+s*.04,s*.32,s*.41);
  rectangle(c,'#648853',x+s*.28,y+s*.28,s*.22,s*.15);
}

function tower(c,x,y,s) {
  rectangle(c,'#343d3c',x-s*.62,y-s*.62,s*1.24,s*1.1);
  rectangle(c,'#9b9c78',x-s*.54,y-s*.55,s*1.08,s*.88);
  rectangle(c,'#c6b98d',x-s*.54,y-s*.55,s*.22,s*.88);
  for(let i=-2;i<=2;i++) rectangle(c,'#d5c597',x+i*s*.22-s*.075,y-s*.68,s*.15,s*.2);
  rectangle(c,'#333537',x-s*.13,y-s*.11,s*.26,s*.44);
  rectangle(c,'#432b2a',x,y-s*1.18,s*.045,s*.53);
  rectangle(c,'#b44f44',x+s*.045,y-s*1.16,s*.45,s*.22);
  rectangle(c,'#ec9a65',x+s*.05,y-s*1.15,s*.42,s*.05);
}

function soldier(c,u,x,y,s) {
  const blue=u.side==='blue';
  const coat=blue?'#4176b2':'#b7514d', light=blue?'#91bee4':'#f58c70';
  const scale=s/(u.king?14:19);
  const pix=(color,dx,dy,w,h)=>rectangle(c,color,x+dx*scale,y+dy*scale,w*scale,h*scale);
  pix('#273725',-5,4,11,2);
  pix('#28312e',-4,2,3,3);pix('#28312e',1,2,3,3);
  pix('#28312e',-5,-4,10,7);pix(coat,-4,-3,8,5);pix(light,-3,-3,3,4);
  pix('#e8b984',-2,-7,5,4);
  pix(u.king?'#f8d272':'#b6bdae',-3,-9,7,2);
  if(u.king){pix('#f8d272',-3,-11,1,2);pix('#f8d272',0,-11,1,2);pix('#f8d272',3,-11,1,2);}
  else if(u.rank){
    const insignia=['','#e5e0c6','#9ee1a7','#e7a2ff','#ffe192'][u.rank];
    pix(insignia,1,-10,2,2);
    if(u.rank>=2) pix(insignia,-4,-2,u.rank,2);
  }
  pix('#cddacf',5,-6,1,7);pix('#ecd69c',4,-1,3,1);
  if(u.hp<u.maxHp){pix('#332a27',-4,6,8,1);pix(light,-4,6,8*u.hp/u.maxHp,1);}
}

function tile(c,terrain,x,y,s,col,row) {
  const noise=tint(col,row);
  rectangle(c,colors[terrain],x,y,s+1,s+1);
  if(noise>5) rectangle(c,terrain==='road'?'#b4a471':'#73915a',x+s*.15,y+s*.72,s*.2,s*.08);
  if(terrain==='forest') tree(c,x,y,s);
  if(terrain==='rock'){
    rectangle(c,'#404a43',x+s*.1,y+s*.38,s*.8,s*.48);
    rectangle(c,'#818473',x+s*.16,y+s*.21,s*.66,s*.47);
    rectangle(c,'#a1a08a',x+s*.24,y+s*.17,s*.4,s*.15);
  }
}

export function drawHero(canvas) {
  canvas.width=544; canvas.height=312;
  const c=canvas.getContext('2d'), s=16;
  for(let y=0;y<20;y++) for(let x=0;x<34;x++){
    const trail=25-(y-7)*.64;
    const terrain=Math.abs(x-trail)<2.7?'road':tint(x,y)%5===0?'forest':'grass';
    tile(c,terrain,x*s,y*s,s,x,y);
  }
  for(let i=0;i<7;i++) tower(c,372+i*19,86+(i%2)*9,32);
  tower(c,425,94,69);
  for(let i=0;i<34;i++){
    const red=i>=19, n=red?i-19:i;
    const x=(red?381:222)+(n%6)*16+Math.floor(n/6)*9;
    const y=(red?142:214)+Math.floor(n/6)*17+(n%2)*4;
    soldier(c,{side:red?'red':'blue',king:n===0,rank:n%4,hp:10,maxHp:10},x,y,23);
  }
  for(let i=0;i<30;i++){
    const x=(i*53)%544, y=7+(i*39)%302;
    if(x<155 || x>474) tree(c,x,y,22+(i%4)*7);
  }
}

export const formatHp=unit=>`${Math.round(unit.hp)} / ${Math.round(unit.maxHp)}`;

export function drawBattle(canvas,minimap,map,state) {
  const w=Math.max(1,Math.round(canvas.clientWidth/2)), h=Math.max(1,Math.round(canvas.clientHeight/2));
  if(canvas.width!==w || canvas.height!==h){canvas.width=w;canvas.height=h;}
  const c=canvas.getContext('2d'), mc=minimap.getContext('2d'), king=state.units[0];
  const s=Math.max(10,Math.min(23,h/17));
  const ox=Math.max(0,Math.min(width-w/s,king.x-w/s*.44));
  const oy=Math.max(0,Math.min(height-h/s,king.y-h/s*.5));
  const X=x=>(x-ox)*s, Y=y=>(y-oy)*s;
  rectangle(c,'#304a32',0,0,w,h);
  for(let y=Math.max(0,Math.floor(oy));y<Math.min(height,oy+h/s+1);y++){
    for(let x=Math.max(0,Math.floor(ox));x<Math.min(width,ox+w/s+1);x++){
      tile(c,map.terrain[y][x],X(x-.5),Y(y-.5),s,x,y);
    }
  }
  c.font='bold 11px system-ui';c.textAlign='center';
  for(const site of map.sites){
    const info=facilities[site.type], opened=state.completed.includes(site.id);
    rectangle(c,'#293a30',X(site.x-.45),Y(site.y-.45),s*.9,s*.9);
    rectangle(c,opened?'#7bc58a':info.color,X(site.x-.37),Y(site.y-.37),s*.74,s*.74);
    c.fillStyle='#29362e';c.fillText(opened?'✓':info.icon,X(site.x),Y(site.y)+4);
  }
  const gate=map.roadGate;
  rectangle(c,state.roadGate.recovered?'#7bc58a':state.roadGate.open?'#e0b7ff':'#e59578',X(gate.x-.46),Y(gate.y-.46),s*.92,s*.92);
  c.fillStyle='#29362e';
  c.fillText(state.roadGate.recovered?'✓':'▥',X(gate.x),Y(gate.y)+4);
  tower(c,X(map.castle.x),Y(map.castle.y)-s*.8,s*2.8);
  const visible=state.units.filter(u=>!u.dead && u.hp>0 && X(u.x)>=-20 && X(u.x)<=w+20 && Y(u.y)>=-20 && Y(u.y)<=h+20);
  for(const u of visible.sort((a,b)=>a.y-b.y)){
    if(u.id===0) rectangle(c,'#ffdf8c',X(u.x)-s*.4,Y(u.y)+s*.38,s*.8,2);
    if(u.immune>0) c.globalAlpha=.72;
    soldier(c,u,X(u.x),Y(u.y),s);
    c.globalAlpha=1;
  }
  c.font='bold 8px system-ui';
  for(const e of state.effects){
    c.fillStyle=e.color;c.fillText(e.label,X(e.x),Y(e.y)-8-(.75-e.until+state.clock)*12);
  }
  rectangle(mc,'#354e38',0,0,224,44);
  rectangle(mc,'#8d8058',0,13,224,18);
  for(const site of map.sites){
    rectangle(mc,'#39413b',site.x*2-1,0,3,44);
    rectangle(mc,state.completed.includes(site.id)?'#99d890':facilities[site.type].color,site.x*2-3,site.y*2-3,7,7);
  }
  rectangle(mc,'#39413b',gate.x*2-1,0,3,44);
  rectangle(mc,state.roadGate.recovered?'#99d890':state.roadGate.open?'#e0b7ff':'#e59578',gate.x*2-3,gate.y*2-3,7,7);
  rectangle(mc,'#ef7e6e',map.castle.x*2-3,map.castle.y*2-3,7,7);
  rectangle(mc,'#a6e0ff',king.x*2-2,king.y*2-2,5,5);
  mc.strokeStyle='#f8e0a580';mc.strokeRect(ox*2,oy*2,Math.min(223,w/s*2),Math.min(43,h/s*2));
}

export function drawCheckpoint(canvas,state,battle) {
  const c=canvas.getContext('2d');
  const {site}=state.event;
  rectangle(c,'#284334',0,0,320,96);
  rectangle(c,'#897b54',0,25,320,57);
  rectangle(c,'#a59766',0,28,320,44);
  c.textAlign='center';
  c.font='bold 11px system-ui';
  for(const side of ['blue','red']){
    const unit=state.units.find(u=>u.id===battle[side]);
    const x=battle.phase==='deploy' ? (side==='blue'?56:264) : 160+(unit.x-site.x)*51;
    const swing=battle.hit && battle.hit.side===side && battle.phase==='fight' && battle.wait>.18;
    const offset=swing ? (side==='blue'?12:-12) : 0;
    if(unit.hp>0) soldier(c,unit,x+offset,56,36);
    c.fillStyle=unit.side==='blue'?'#b9dfff':'#ffc2b5';
    c.fillText(`HP ${formatHp(unit)}`,side==='blue'?52:268,16);
    if(battle.hit && battle.wait>.10 && battle.hit.side!==side){
      c.fillStyle='#fff0bf';
      c.fillText(battle.hit.damage ? '−'+Math.round(battle.hit.damage) : '防いだ',x,38);
    }
  }
}
