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
  await call('Emulation.setDeviceMetricsOverride',{width:1280,height:800,deviceScaleFactor:1,mobile:false});
  await call('Page.navigate',{url:'http://127.0.0.1:'+server.address().port+prefix});
  await check('document.querySelector("#hero")?.width===544');
  await click('#new');
  await check('!document.querySelector("#play").hidden');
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
  await call('Emulation.setDeviceMetricsOverride',{width:920,height:620,deviceScaleFactor:2,mobile:true});
  await call('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});
  await check('getComputedStyle(document.querySelector("#controls")).display==="grid"');
  const point=await evaluate('(() => {const r=document.querySelector("[data-dir=right]").getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()');
  const start=await evaluate(saved+'.progress.units[0].x');
  await call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
  await delay(1050);
  await call('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await check(saved+'.progress.units[0].x>'+String(start+5));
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
      state.units=[blue,red];
      blue.x=104.5;red.x=105;blue.y=red.y=11;
      state.completed=[0,1,2];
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
  await panelClick('次のステージ');
  assert.equal(await evaluate(saved+'.progress.stage'),2);
  await loadFinalBattle('blue');
  await check('document.querySelector("#panel h2")?.textContent==="ゲームオーバー"');
  await panelClick('ステージを再挑戦');
  assert.equal(await evaluate(saved+'.progress.result'),null);
  await click('#menu');
  await panelClick('タイトルへ');
  await evaluate(`(() => {
    const data=${saved};
    data.progress.completed=[0,1];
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
    data.progress=startStage(10,1);
    return JSON.stringify(data);
  })()`);
  // Install the fixture on the new document, after the outgoing page has saved.
  const {identifier}=await call('Page.addScriptToEvaluateOnNewDocument',{
    source:`localStorage.setItem("chiryaku-wars-v1",${JSON.stringify(largeSave)})`
  });
  await call('Page.reload');
  await check('document.querySelector("#hero")?.width===544 && '+saved+'?.progress.stage===10');
  await call('Page.removeScriptToEvaluateOnNewDocument',{identifier});
  await check('!document.querySelector("#resume").disabled');
  await click('#resume');
  await check('document.querySelector("#status").textContent.includes("300人")');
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
  assert.ok(p95<55,`300-enemy tablet frame p95 ${p95.toFixed(1)} ms`);
  console.log(`300-enemy Chromium tablet emulation, 4× CPU slowdown, p95 frame interval ${p95.toFixed(1)} ms`);
  await call('Emulation.setCPUThrottlingRate',{rate:1});
  await until(()=>evaluate(saved+`?.progress.units.some(u=>u.side==='red' && !u.king && u.lastMelee>0)`),10000);
  assert.equal(await evaluate(saved+'.progress.units[0].x'),5);
  console.log('Stage 10 enemy patrol initiated combat without player input');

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
