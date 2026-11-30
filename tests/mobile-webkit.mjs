import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {setTimeout as delay} from 'node:timers/promises';

const {default: playwright}=await import(process.env.PLAYWRIGHT_MODULE ?? 'playwright');
const engine=process.env.PLAYWRIGHT_ENGINE ?? 'webkit';
const browser=await playwright[engine].launch({
  ...(process.env.PLAYWRIGHT_EXECUTABLE && {executablePath:process.env.PLAYWRIGHT_EXECUTABLE})
});
const types={html:'text/html',css:'text/css',js:'text/javascript'};
const server=createServer(async(req,res)=>{
  const name=new URL(req.url,'http://localhost').pathname
    .replace(/^\/learning-army-wars\//,'') || 'index.html';
  if (!/^(index\.html|style\.css|js\/[a-z-]+\.js)$/.test(name)) {
    res.writeHead(404).end();
    return;
  }
  const type=types[name.split('.').at(-1)];
  res.writeHead(200,{'Content-Type':type+'; charset=utf-8'});
  res.end(await readFile(new URL('../'+name,import.meta.url)));
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const url='http://127.0.0.1:'+server.address().port+'/learning-army-wars/';

try {
  const page=await browser.newPage({...playwright.devices['iPhone 13 Mini']});
  page.setDefaultTimeout(4000);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  const portrait={width:375,height:812},landscape={width:812,height:375};
  const visible=selector=>page.locator(selector).waitFor({state:'visible'});
  const hidden=selector=>page.locator(selector).waitFor({state:'hidden'});
  const tap=selector=>page.locator(selector).tap();
  const readSave=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('chiryaku-wars-v1')));
  const saveNow=()=>page.evaluate(()=>window.dispatchEvent(new Event('pagehide')));
  const orientationHint='#start-rotation-hint';
  await page.setViewportSize(portrait);
  await page.goto(url);
  await visible('#new');
  await hidden('#rotate-device');

  for (const [selector,title] of [['#help','遊び方'],['#level-home','学習レベル設定'],
    ['#history','学習記録'],['#settings','設定']]){
    await tap(selector);
    await visible('#panel[open]');
    assert.equal(await page.locator('#panel h2').textContent(),title);
    await page.getByRole('button',{name:'閉じる',exact:true}).tap();
  }

  await tap('#new');
  await visible(orientationHint);
  await hidden('#play');
  assert.equal(await page.locator(orientationHint).textContent(),'端末を横向きにしてください');
  assert.equal(await readSave(),null);

  // Turning while a title submenu is open must keep its buttons operable.
  await tap('#help');
  await page.setViewportSize(landscape);
  await hidden(orientationHint);
  await hidden('#play');
  await page.getByRole('button',{name:'閉じる',exact:true}).tap();
  await visible('#joystick');

  const initial=(await readSave()).progress.units[0];
  await page.evaluate(()=>{
    const stick=document.querySelector('#joystick');
    stick.addEventListener('pointerdown',event=>{
      if (event.isTrusted) stick.dataset.testPointer=event.pointerType;
    });
  });
  await tap('#joystick');
  assert.equal(await page.locator('#joystick').getAttribute('data-test-pointer'),'touch');
  await hidden('#joystick.engaged');

  // Playwright WebKit can tap but does not expose a held touch/drag. Exercise the
  // app's pointer path with a synthetic drag and substitute capture for that ID.
  await page.evaluate(()=>{
    const stick=document.querySelector('#joystick');
    const capture=stick.setPointerCapture.bind(stick);
    stick.setPointerCapture=id=>{if(id!==999) capture(id);};
  });
  const stick=page.locator('#joystick');
  const {x,y,width,height}=await stick.boundingBox();
  const center={pointerId:999,pointerType:'touch',clientX:x+width/2,clientY:y+height/2};
  await stick.dispatchEvent('pointerdown',center);
  await stick.dispatchEvent('pointermove',{...center,clientX:center.clientX+width*.6,clientY:center.clientY-height*.6});
  await delay(750);
  await stick.dispatchEvent('pointerup',center);
  assert.equal(await stick.evaluate(el=>el.classList.contains('engaged')),false);
  await saveNow();
  const moved=(await readSave()).progress.units[0];
  assert.ok(moved.x>initial.x+1 && moved.y<initial.y-1);
  await delay(170);
  await saveNow();
  assert.equal((await readSave()).progress.units[0].x,moved.x);

  await page.setViewportSize(portrait);
  await visible('#rotate-device');
  const paused=(await readSave()).progress.clock;
  await delay(170);
  await saveNow();
  assert.equal((await readSave()).progress.clock,paused);

  await page.reload();
  await visible('#resume');
  await hidden('#rotate-device');
  await tap('#resume');
  await visible(orientationHint);
  await hidden('#play');
  await page.setViewportSize(landscape);
  await visible('#joystick');
  assert.equal((await readSave()).progress.units[0].x,moved.x);

  await page.reload();
  await tap('#new');
  await visible('#panel[open]');
  await page.getByRole('button',{name:'実行する',exact:true}).tap();
  await visible('#joystick');
  assert.equal((await readSave()).progress.units[0].x,5);

  assert.deepEqual(errors,[]);
  console.log(`${engine}: portrait title/menu taps, rotation startup, landscape startup, saved resume, joystick and pause passed`);
} finally {
  await browser.close();
  server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
}
