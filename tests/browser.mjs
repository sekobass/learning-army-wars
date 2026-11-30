import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';

const checkout=fileURLToPath(new URL('../',import.meta.url));
const prefix='/learning-army-wars/';
const temp=await mkdtemp(join(tmpdir(),'chiryaku-test-'));
const types={html:'text/html',js:'text/javascript',css:'text/css'};
const server=createServer(async(req,res)=>{
  const pathname=new URL(req.url,'http://localhost').pathname;
  if(!pathname.startsWith(prefix)){res.writeHead(404).end();return;}
  const file=pathname.slice(prefix.length)||'index.html';
  if(!/^(index\.html|style\.css|js\/[a-z-]+\.js)$/.test(file)){res.writeHead(404).end();return;}
  const contents=await readFile(join(checkout,file));
  res.setHeader('Content-Type',types[file.split('.').at(-1)]+'; charset=utf-8');
  res.end(contents);
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const browser=spawn(process.env.CHROMIUM||'chromium',['--headless','--no-sandbox','--disable-dev-shm-usage',
  '--remote-debugging-port=0','--user-data-dir='+temp,'about:blank'],{stdio:'ignore'});
let ws;
const errors=[];
let messageId=0;
const pending=new Map();
function call(method,params={}){
  return new Promise((resolve,reject)=>{
    const id=++messageId;
    const timer=setTimeout(()=>{pending.delete(id);reject(new Error('CDP timeout: '+method));},5000);
    pending.set(id,reply=>{
      clearTimeout(timer);
      if(reply.error) reject(new Error(reply.error.message));
      else resolve(reply.result);
    });
    ws.send(JSON.stringify({id,method,params}));
  });
}
async function evaluate(expression){
  const {result,exceptionDetails}=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
  if(exceptionDetails) throw Error(exceptionDetails.text+': '+(exceptionDetails.exception?.description??expression));
  return result.value;
}
async function until(fn,timeout=7000){
  const end=Date.now()+timeout;
  while(Date.now()<end){
    const value=await fn();
    if(value)return value;
    await delay(40);
  }
  throw new Error('Timed out: '+fn);
}
const check=expression=>until(()=>evaluate(expression));
const click=async selector=>{
  const point=await evaluate(`(() => {const el=document.querySelector(${JSON.stringify(selector)}); if(!el||el.disabled||!el.getClientRects().length)return null; el.scrollIntoView({block:'nearest'}); const box=el.getBoundingClientRect(); return {x:box.x+box.width/2,y:box.y+box.height/2};})()`);
  assert.ok(point,selector);
  await call('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...point});
  await call('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...point});
};
const saved='JSON.parse(localStorage.getItem("chiryaku-wars-v1"))';
const touch=(type,point)=>call('Input.dispatchTouchEvent',{type,touchPoints:point?[point]:[]});
const hiddenStick='getComputedStyle(document.querySelector("#joystick")).display==="none"';
const activeStick='document.querySelector("#joystick").classList.contains("engaged")';
const flushSave=()=>evaluate('window.dispatchEvent(new PageTransitionEvent("pagehide"))');
const storedKing=()=>evaluate(saved+'.progress.units[0]');
async function viewport(width,height,mobile,dpr=1) {
  await call('Emulation.setDeviceMetricsOverride',{width,height,mobile,deviceScaleFactor:dpr,
    screenOrientation:width>height?{type:'landscapePrimary',angle:90}:{type:'portraitPrimary',angle:0}});
}
async function loadFixture(data) {
  const {identifier}=await call('Page.addScriptToEvaluateOnNewDocument',{
    source:`localStorage.setItem("chiryaku-wars-v1",${JSON.stringify(data)})`
  });
  await call('Page.reload');
  await check('document.querySelector("#hero")?.width===544');
  await call('Page.removeScriptToEvaluateOnNewDocument',{identifier});
}
const down=key=>call('Input.dispatchKeyEvent',{type:'keyDown',key});
const up=key=>call('Input.dispatchKeyEvent',{type:'keyUp',key});
try {
  const port=await until(async()=>{
    try{return (await readFile(join(temp,'DevToolsActivePort'),'utf8')).split('\n')[0];}
    catch{return false;}
  });
  const [page]=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();
  ws=new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{
    ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',reject,{once:true});
  });
  ws.addEventListener('message',event=>{
    const reply=JSON.parse(event.data);
    if(reply.method==='Runtime.exceptionThrown') errors.push(reply.params.exceptionDetails.exception?.description??reply.params.exceptionDetails.text);
    if(reply.method==='Network.responseReceived' && reply.params.response.status>=400 ) errors.push(reply.params.response.url);
    if(reply.method==='Network.loadingFailed' && !reply.params.canceled) errors.push(reply.params.errorText);
    if(pending.has(reply.id)){
      const handler=pending.get(reply.id);pending.delete(reply.id);handler(reply);
    }
  });
  for(const domain of ['Page','Runtime','Network']) await call(domain+'.enable');
  await viewport(1280,800,false);
  // A touchscreen PC retains the desktop layout and its keyboard.
  await call('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});
  await call('Page.navigate',{url:'http://127.0.0.1:'+server.address().port+prefix+'?debug-enemies=1'});
  await check('document.querySelector("#hero")?.width===544');
  await click('#new');
  await check('!document.querySelector("#play").hidden');
  assert.equal(await evaluate(hiddenStick),true);
  await down('ArrowRight');await delay(1050);await up('ArrowRight');
  await check(saved+'?.progress.units[0].x>10');
  assert.ok(await evaluate(saved+'.progress.units[2].x>8'));
  await down('s');await delay(435);await up('s');
  await down('d');
  await check('document.querySelector("#lesson").open');
  await up('d');
  const before=await evaluate(saved+'.progress.clock');
  await down('ArrowRight');await delay(250);await up('ArrowRight');
  assert.equal(await evaluate(saved+'.progress.clock'),before);
  const correct=await evaluate(saved+'.progress.event.question.correct');
  const matching=await evaluate(`Array.from(document.querySelectorAll(".options button")).findIndex(x=>x.textContent===${JSON.stringify(correct)})+1`);
  await click('.options button:nth-child('+matching+')');
  await check('document.querySelector(".duel")?.textContent.includes("正解")');
  const firstId=await evaluate(saved+'.answers[0].questionId');
  assert.equal(await evaluate(saved+'.answers.length'),1);
  await call('Page.reload');
  await check('document.querySelector("#hero")?.width===544');
  await click('#resume');
  await check('document.querySelector(".duel")?.textContent.includes("正解")');
  assert.equal(await evaluate(saved+'.answers.length'),1);
  await check('!document.querySelector("#lesson .actions button").disabled');
  await click('#lesson .actions button');
  assert.notEqual(await evaluate(saved+'.progress.event.question.id'),firstId);
  assert.equal(await evaluate(saved+'.questionHistory.seen[1].includes('+JSON.stringify(firstId)+')'),true);
  const wrong=await evaluate('Array.from(document.querySelectorAll(".options button")).findIndex(x=>x.textContent!=='+saved+'.progress.event.question.correct)+1');
  await click('.options button:nth-child('+wrong+')');
  await check('document.querySelector(".duel")?.textContent.includes("不正解")');
  await check('!document.querySelector("#lesson .actions button").disabled');
  await click('#lesson .actions button');
  await click('.options button:first-child');
  await check('!document.querySelector("#lesson .actions button").disabled');
  await click('#lesson .actions button');
  await check('!document.querySelector("#lesson").open');
  assert.deepEqual(await evaluate(saved+'.progress.completed'),[0]);
  await click('#menu');
  const byText=(text)=>evaluate(`Array.from(document.querySelectorAll("#panel button")).findIndex(x=>x.textContent===${JSON.stringify(text)})`);
  const panelClick=async text=>{
    const index=await byText(text);
    const sel=await evaluate(`(() => {const el=document.querySelectorAll("#panel button")[${index}]; if(!el)return null; el.id="browser-check-target";return "#browser-check-target";})()`);
    assert.ok(sel,text);
    await click(sel);
  };
  await panelClick('ステージを再挑戦');
  await panelClick('実行する');
  assert.equal(await evaluate(saved+'.progress.units[0].x'),5);
  assert.equal(await evaluate(saved+'.answers.length'),3);
  await click('#menu');
  await panelClick('進行データを消去');
  await panelClick('実行する');
  assert.equal(await evaluate(saved+'.progress'),null);
  assert.equal(await evaluate(saved+'.questionHistory.seen[1].length'),3);
  assert.equal(await evaluate(saved+'.answers.length'),3);
  await click('#history');
  await check('document.querySelector("#panel").textContent.includes("累計 3問")');
  await panelClick('学習記録を消去');
  await panelClick('実行する');
  assert.equal(await evaluate(saved+'.answers.length'),0);
  await panelClick('閉じる');
  await click('#new');
  // Place the two kings in contact in a saved end-of-stage position.
  async function loadFinalBattle(defeated) {
    await click('#menu');
    await panelClick('タイトルへ');
    await evaluate(`(() => {
      const data=${saved};
      const state=data.progress;
      const [blue,red]=state.units;
      const survivor=state.units[2];
      if(survivor){survivor.hp=13;survivor.cooldown=3;}
      state.units=survivor?[blue,red,survivor]:[blue,red];
      blue.x=104.5;red.x=105;blue.y=red.y=11;
      state.completed=[0,1,2];
      state.roadGate={guards:[],open:true,recovered:true};
      state.combatClock=0;
      ${defeated==='red'?'red.hp=1':'blue.hp=1;blue.cooldown=5'};
      localStorage.setItem("chiryaku-wars-v1",JSON.stringify(data));
    })()`);
    await call('Page.reload');
    await check('document.querySelector("#hero")?.width===544');
    await click('#resume');
  }
  await loadFinalBattle('red');
  await check('document.querySelector("#panel h2")?.textContent.includes("クリア")');
  assert.equal(await evaluate(saved+'.clears.length'),1);
  await check('document.querySelector(".battle-report").textContent.includes("味方生存1人")');
  await panelClick('次のステージ');
  assert.equal(await evaluate(saved+'.progress.stage'),2);
  assert.equal(await evaluate(saved+'.progress.units.find(u=>u.id===2).hp'),13);
  assert.equal(await evaluate(saved+'.progress.stats.initial'),11);
  await loadFinalBattle('blue');
  await check('document.querySelector("#panel h2")?.textContent==="ゲームオーバー"');
  await panelClick('ステージを再挑戦');
  assert.equal(await evaluate(saved+'.progress.result'),null);
  await click('#menu');
  await panelClick('タイトルへ');
  await evaluate(`(() => {
    const data=${saved};
    data.progress.completed=[0,1];
    data.progress.units.filter(u=>data.progress.roadGate.guards.includes(u.id)).forEach(u=>{u.dead=true;u.hp=0;});
    data.progress.units[0].x=78.3;
    data.progress.units[0].y=14;
    localStorage.setItem("chiryaku-wars-v1",JSON.stringify(data));
  })()`);
  await call('Page.reload');
  await check('document.querySelector("#hero")?.width===544');
  await click('#resume');
  await down('ArrowRight');
  await check('document.querySelector("#lesson").open');
  await up('ArrowRight');
  const checkpointCorrect=await evaluate(saved+'.progress.event.question.correct');
  const correctIndex=await evaluate(`Array.from(document.querySelectorAll(".options button")).findIndex(x=>x.textContent===${JSON.stringify(checkpointCorrect)})+1`);
  await click('.options button:nth-child('+correctIndex+')');
  await check('document.querySelector(".duel")?.textContent==="関所で交戦中" && !!document.querySelector("#checkpoint-battle")');
  await check('document.querySelector(".duel")?.textContent.includes("勝利")');
  assert.equal(await evaluate(saved+'.progress.event.answer.battle.phase'),'done');
  assert.equal(await evaluate(`(() => {
    const state=${saved}.progress;
    const unit=state.units.find(u=>u.id===state.event.answer.battle.red);
    return unit.side==='blue' || unit.hp===0;
  })()`),true);
  const largeSave=await evaluate(`(async () => {
    const {startStage}=await import('./js/game.js');
    const data=${saved};
    data.progress=startStage(10,1,{soldiers:startStage(1,1).units.filter(u=>u.side==='blue'&&!u.king)});
    return JSON.stringify(data);
  })()`);
  async function benchmarkLargeArmy(label) {
    await call('Emulation.setCPUThrottlingRate',{rate:4});
    const frameTimes=await evaluate(`new Promise(resolve=>{
      const gaps=[];let last;
    function step(t){
      if(last!==undefined) gaps.push(t-last);
      last=t;
      if(gaps.length<45) requestAnimationFrame(step);
      else resolve(gaps);
    }
    requestAnimationFrame(step);
  })`);
    const p95=frameTimes.sort((a,b)=>a-b)[Math.floor(frameTimes.length*.95)];
    assert.ok(p95<55,`110 allies + 300 enemies, ${label} frame p95 ${p95.toFixed(1)} ms`);
    console.log(`110 allies + 300 enemies, ${label} Chromium, 4× CPU slowdown, p95 frame interval ${p95.toFixed(1)} ms`);
    await call('Emulation.setCPUThrottlingRate',{rate:1});
  }
  await loadFixture(largeSave);
  await click('#resume');
  await benchmarkLargeArmy('desktop');
  const androidTablet='Mozilla/5.0 (Linux; Android 14; Tablet) AppleWebKit/537.36 Chrome/130.0 Safari/537.36';
  await call('Emulation.setUserAgentOverride',{userAgent:androidTablet,platform:'Linux armv8l'});
  await viewport(920,620,true,2);
  await loadFixture(largeSave);
  assert.equal(await evaluate(saved+'?.progress.stage'),10);
  await check('!document.querySelector("#resume").disabled');
  await click('#resume');
  await check('document.querySelector("#status").textContent.includes("300人")');
  await check('document.querySelector("#status").textContent.includes("110人")');
  await benchmarkLargeArmy('mobile');
  await until(()=>evaluate(saved+`?.progress.units.some(u=>u.side==='red' && !u.king && u.lastMelee>0)`),10000);
  assert.equal(await evaluate(saved+'.progress.units[0].x'),5);
  assert.equal(await evaluate('chiryakuEnemyDebug().soldiers.length'),300);
  assert.ok(await evaluate('chiryakuEnemyDebug().soldiers.some(u=>u.distance>0 && u.attacks>0 && u.lastAttackTarget!==null)'));
  console.log('Stage 10 enemy patrol initiated combat without player input');

  const fixtures=await evaluate(`(async () => {
    const {startStage,makeMap,visit}=await import('./js/game.js');
    const {bank}=await import('./js/questions.js');
    const data=${saved};
    data.level=10;
    data.progress=startStage(1,10);
    data.progress.units=data.progress.units.filter(u=>u.king || u.side==='blue');
    const motion=JSON.stringify(data);
    visit(data.progress,makeMap(1).sites[0],Date.now());
    data.progress.event.question=bank[9].reduce((longest,q)=>q.passage.length>longest.passage.length?q:longest);
    return {motion,lesson:JSON.stringify(data)};
  })()`);
  const profiles=[
    {name:'iPhone 13 mini',width:812,height:375,dpr:3,platform:'iPhone',
      ua:'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Version/17.5 Mobile/15E148 Safari/604.1',safe:44},
    {name:'Android phone',width:800,height:360,dpr:2.75,platform:'Linux armv8l',
      ua:'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 Chrome/130.0 Mobile Safari/537.36',safe:20},
    {name:'iPad desktop-class user agent',width:1180,height:820,dpr:2,platform:'MacIntel',
      ua:'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.5 Safari/605.1',safe:0},
    {name:'Android tablet',width:1280,height:800,dpr:2,platform:'Linux armv8l',ua:androidTablet,safe:0}
  ];
  for(const {name,width,height,dpr,platform,ua,safe} of profiles){
    await call('Emulation.setUserAgentOverride',{userAgent:ua,platform});
    await viewport(width,height,true,dpr);
    await call('Emulation.setSafeAreaInsetsOverride',{insets:{left:safe,right:safe,bottom:10,top:0}});
    if(name==='iPhone 13 mini'){
      await loadFixture(largeSave);
      await click('#resume');
      await benchmarkLargeArmy('iPhone 13 mini emulation');
    }
    await loadFixture(fixtures.motion);
    await click('#resume');
    await check(`!(${hiddenStick}) && !document.querySelector("#play").hidden`);
    const box=await evaluate(`(() => {
      const {x,y,width}=document.querySelector('#joystick').getBoundingClientRect();
      return {x,y,width};
    })()`);
    assert.ok(box.x>=safe && box.width>=80,name);
    assert.equal(await evaluate(`document.scrollingElement.scrollHeight===innerHeight &&
      document.scrollingElement.scrollWidth===innerWidth &&
      document.querySelector('.map-pane').getBoundingClientRect().right<=innerWidth-${safe}`),true,name);
    const center={x:box.x+box.width/2,y:box.y+box.width/2};
    await touch('touchStart',center);
    await check(activeStick);
    await delay(160);
    await touch('touchEnd');
    await check('!'+activeStick);
    await flushSave();
    const initial=await storedKing();
    assert.equal(initial.x,5,name);
    assert.equal(initial.y,11,name);

    await touch('touchStart',center);
    await touch('touchMove',{x:center.x+box.width*.82,y:center.y-box.width*.82});
    await delay(580);
    await touch('touchEnd');
    await check('!'+activeStick);
    await flushSave();
    const end=await storedKing();
    const dx=end.x-initial.x,dy=initial.y-end.y;
    assert.ok(dx>1.8 && dy>1.8 && Math.abs(dx-dy)<.3,name+' diagonal movement outside the joystick');
    assert.ok(Math.hypot(dx,dy)<5.1,name+' normalized speed');
    await delay(220);
    await flushSave();
    const stopped=await storedKing();
    assert.equal(stopped.x,end.x,name);
    assert.equal(stopped.y,end.y,name);
    assert.equal(await evaluate('scrollX+scrollY'),0,name);

    await touch('touchStart',center);
    await touch('touchMove',{x:center.x+box.width*.38,y:center.y});
    await check(activeStick);
    await touch('touchCancel');
    await check('!'+activeStick);
    await touch('touchStart',center);
    await touch('touchMove',{x:center.x+box.width*.38,y:center.y});
    await evaluate('window.dispatchEvent(new Event("blur"))');
    await check('!'+activeStick);
    await touch('touchEnd');
    await touch('touchStart',center);
    await touch('touchMove',{x:center.x+box.width*.38,y:center.y});
    await check(activeStick);
    await viewport(height,width,true,dpr);
    await check('!document.querySelector("#rotate-device").hidden && !('+activeStick+')');
    await touch('touchEnd');
    await flushSave();
    const pausedClock=await evaluate(saved+'.progress.clock');
    await delay(230);
    await flushSave();
    assert.equal(await evaluate(saved+'.progress.clock'),pausedClock,name+' portrait pause');
    await viewport(width,height,true,dpr);
    await check('document.querySelector("#rotate-device").hidden');
    await delay(180);
    await flushSave();
    assert.ok(await evaluate(saved+'.progress.clock')>pausedClock,name+' landscape resume');

    await loadFixture(fixtures.lesson);
    await click('#resume');
    await check('document.querySelector("#lesson").open');
    assert.equal(await evaluate(`document.querySelector("#lesson .passage").textContent.length>75 &&
      [...document.querySelectorAll('.options button')].every(b=>b.getBoundingClientRect().height>=44 &&
        b.getBoundingClientRect().right<=innerWidth-${safe}) &&
      document.querySelector('#lesson').scrollWidth===document.querySelector('#lesson').clientWidth`),true,name+' readable lesson');
    await viewport(height,width,true,dpr);
    await check('!document.querySelector("#rotate-device").hidden && document.querySelector("#lesson").open');
    await viewport(width,height,true,dpr);
    await check('document.querySelector("#rotate-device").hidden && document.querySelector("#lesson").open');
    for(let i=0;i<3;i++){
      await click('.options button:first-child');
      await click('#lesson .actions button');
    }
    await check('!document.querySelector("#lesson").open && !('+hiddenStick+')');
    assert.equal(await evaluate(saved+'.progress.completed[0]'),0,name);
    console.log(name+': orientation, pointer capture, dead zone, normalized diagonal, cancel/release, lesson and resume');
  }

  const contactFixture=await evaluate(`(async () => {
    const {startStage}=await import('./js/game.js');
    const data=${saved}, state=startStage(1,1);
    const ally=state.units[2], enemy=state.units.find(u=>u.side==='red'&&!u.king);
    ally.x=5.8;ally.y=11;ally.hp=1;
    enemy.x=6.5;enemy.y=11;
    state.units=state.units.filter(u=>u.king || u.id===ally.id || u.id===enemy.id);
    state.units.filter(u=>u.side==='blue').forEach(u=>u.cooldown=2);
    data.progress=state;
    return JSON.stringify(data);
  })()`);
  await loadFixture(contactFixture);
  await click('#resume');
  await check(saved+`.progress.units.find(u=>u.id===2).dead===true`);
  assert.ok(await evaluate(saved+'.progress.units[0].hp>0'));
  await call('Page.reload');
  await check('document.querySelector("#hero")?.width===544');
  await click('#resume');
  assert.equal(await evaluate(saved+'.progress.units.find(u=>u.id===2).dead'),true);
  assert.equal(await evaluate(saved+'.progress.stats.initial'),100);
  console.log('Stage 1 allied death was permanent across reload while the king remained alive');

  const roadFixture=await evaluate(`(async () => {
    const {startStage}=await import('./js/game.js');
    const data=${saved}, stage=startStage(1,1);
    stage.completed=[0,1,2];
    const king=stage.units[0], ally=stage.units[2];
    king.x=88.65; king.hp=80.123456; ally.x=88.45; ally.y=11; ally.hp=16;
    stage.units=stage.units.filter(u=>u.king || u.id===ally.id || stage.roadGate.guards.includes(u.id));
    stage.units.filter(u=>stage.roadGate.guards.includes(u.id)).forEach((u,i)=>{
      u.x=89;u.y=11+i*.12;u.hp=1;u.cooldown=3;
    });
    data.progress=stage;
    return JSON.stringify(data);
  })()`);
  await loadFixture(roadFixture);
  await click('#resume');
  await check('document.querySelector("#status").textContent.includes("80 / 215")');
  await down('ArrowRight');
  await check('document.querySelector("#notice").textContent.includes("部隊のHPが回復した！")');
  await up('ArrowRight');
  assert.equal(await evaluate(saved+'.progress.roadGate.recovered'),true);
  await call('Page.reload');
  await check('document.querySelector("#hero")?.width===544');
  await click('#resume');
  await check('!document.querySelector("#play").hidden');
  assert.equal(await evaluate(saved+'.progress.roadGate.recovered'),true);
  assert.equal(await evaluate('document.querySelector("#notice").hidden'),true);

  const lastStage=JSON.parse(largeSave);
  lastStage.progress.result='clear';
  lastStage.progress.units[1].hp=0;
  lastStage.progress.units[1].dead=true;
  lastStage.progress.reports=[{stage:1,defeated:2,deaths:1,recruits:1,answered:9,correct:7}];
  await loadFixture(JSON.stringify(lastStage));
  await click('#resume');
  await check('document.querySelector("#panel").textContent.includes("累計戦績")');
  await check('document.querySelector("#panel").textContent.includes("記録 2ステージ")');

  assert.deepEqual(errors,[]);
  console.log('Chromium checks passed: subpath, keyboard, touch, pursuit, quiz, reload, restart, independent resets, clear and game-over, checkpoint battle, runtime errors');
} finally {
  if (ws?.readyState===WebSocket.OPEN) {
    await call('Browser.close').catch(()=>browser.kill());
    ws.close();
  } else {
    browser.kill();
  }
  server.closeAllConnections();
  server.close();
  if(browser.exitCode===null) await new Promise(resolve=>browser.once('exit',resolve));
  await rm(temp,{recursive:true,force:true,maxRetries:8,retryDelay:120});
}
