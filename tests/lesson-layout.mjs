import assert from 'node:assert/strict';
import {mkdir,readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {startStage,makeMap,visit} from '../js/game.js';
import {bank} from '../js/questions.js';

const {default:playwright}=await import(process.env.PLAYWRIGHT_MODULE ?? 'playwright');
const engine=process.env.PLAYWRIGHT_ENGINE ?? 'webkit';
const browser=await playwright[engine].launch({executablePath:process.env.PLAYWRIGHT_EXECUTABLE});
const root=resolve(process.env.LESSON_CHECKOUT ?? fileURLToPath(new URL('../',import.meta.url)));
const before=Boolean(process.env.LESSON_CHECKOUT);
const screenshots=process.env.LESSON_SCREENSHOTS;
if (screenshots) await mkdir(screenshots,{recursive:true});
const server=createServer(async(req,res)=>{
  const file=new URL(req.url,'http://localhost').pathname.slice(1)||'index.html';
  if(!/^(index\.html|style\.css|js\/[a-z-]+\.js)$/.test(file)){res.writeHead(404).end();return;}
  const type=file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html';
  res.setHeader('Content-Type',type+'; charset=utf-8');
  res.end(await readFile(join(root,file)));
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const url='http://127.0.0.1:'+server.address().port;
const longer=(items,size)=>items.reduce((a,b)=>size(a)>=size(b)?a:b);
const longest=longer(bank.flat(),q=>q.passage.length);
const longestOption=longer(bank.flat(),q=>Math.max(...q.options.map(o=>o.length)));
const longestLv10=longer(bank[9],q=>q.passage.length);
const profiles=[
  ['desktop',null,1280,800],['iphone','iPhone 13 Mini',812,330],
  ['android','Pixel 7',720,300],['tablet','iPad Mini',1024,730]
];
const dimensions=page=>page.evaluate(()=>{
  const bounds=selector=>{
    const el=document.querySelector(selector),r=el.getBoundingClientRect();
    return {top:r.top,bottom:r.bottom,height:r.height,width:el.clientWidth,scrollWidth:el.scrollWidth};
  };
  return {header:bounds('.lesson-heading'),reading:bounds('.lesson-reading'),options:bounds('.options'),
    footer:document.querySelector('.lesson-footer')?bounds('.lesson-footer'):null,
    viewport:innerHeight,documentWidth:document.documentElement.scrollWidth,viewportWidth:innerWidth};
});

try{
  for(const [name,device,width,height] of profiles){
    if(before && name!=='iphone') continue;
    const page=await browser.newPage({...(device ? playwright.devices[device] : {}),viewport:{width,height}});
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.addInitScript(()=>{
      const fixture=sessionStorage.getItem('lesson-fixture');
      if(fixture) localStorage.setItem('chiryaku-wars-v1',fixture);
    });
    await page.goto(url);
    const screenshot=async(label)=>{
      if(screenshots && name==='iphone') await page.screenshot({
        path:join(screenshots,`lesson-${before?'before':'after'}-${label}.jpg`),quality:88,scale:'css'
      });
    };
    for(const [test,index] of [longest,longestOption,longestLv10,longestLv10].map((q,i)=>[q,i])){
      if(before && index!==3) continue;
      const state=startStage(1,test.level);
      visit(state,{...makeMap(1).sites[0],type:'village'},0);
      state.event.question=test;
      state.defenseMultiplier=.97;
      await page.evaluate(fixture=>sessionStorage.setItem('lesson-fixture',JSON.stringify(fixture)),
        {level:test.level,progress:state,answers:[],clears:[]});
      await page.reload();
      await page.locator('#resume').click();
      const choices=page.locator('.options button');
      const chosen=choices.nth(index);
      const next=page.getByRole('button',{name:'次の問題'});
      assert.equal(await choices.count(),4);
      assert.equal(await page.locator('.passage').textContent(),test.passage);
      assert.deepEqual(await choices.allTextContents(),test.options);
      if(index===3) await screenshot('question');
      if(!before && device && engine==='chromium' && index===3){
        await page.setViewportSize({width,height:265});
        const options=page.locator('.options');
        const scrollable=await options.evaluate(el=>el.scrollHeight>el.clientHeight);
        if(scrollable){
          const bounds=await options.boundingBox();
          const cdp=await page.context().newCDPSession(page);
          const point={x:Math.round(bounds.x+bounds.width/2),y:Math.round(bounds.y+bounds.height-18)};
          await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
          for(let delta=12;delta<=84;delta+=12) {
            await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{...point,y:point.y-delta}]});
          }
          await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
          await page.waitForFunction(()=>document.querySelector('.options').scrollTop>0);
          assert.equal(await page.locator('.feedback').count(),0);
          await cdp.detach();
        }
        await page.setViewportSize({width,height});
      }
      await page.locator('.lesson-reading').evaluate(el=>{el.scrollTop=el.scrollHeight;});
      await chosen.scrollIntoViewIfNeeded();
      if(device) await chosen.tap(); else await chosen.click();
      await next.waitFor();
      if(index===3) await screenshot('result');
      if(before) continue;
      let layout=await dimensions(page);
      assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('chiryaku-wars-v1')).progress.clock),0);
      assert.equal(layout.documentWidth,layout.viewportWidth);
      if (device) {
        assert.ok(layout.header.bottom<=layout.reading.top && layout.reading.bottom<=layout.footer.top);
        assert.ok(layout.options.bottom<=layout.footer.top && layout.footer.bottom<=layout.viewport);
        assert.ok(layout.reading.height>60);
        for(const region of [layout.reading,layout.options]) assert.ok(region.scrollWidth<=region.width);
      }
      assert.equal(await page.locator('.options [data-correct]').textContent(),test.correct);
      const feedback=await page.locator('.feedback').innerText();
      if(test.options[index]===test.correct) {
        assert.match(feedback,/今回の効果：＋2\.0％/);
        assert.match(feedback,/現在の防御力：98\.9％/);
      } else {
        assert.match(feedback,/今回の効果：−3\.0％/);
        assert.match(feedback,/現在の防御力：94\.1％/);
      }
      await page.locator('.lesson-reading').evaluate(el=>{el.scrollTop=0;});
      await page.locator('.passage').scrollIntoViewIfNeeded();
      assert.equal(await page.locator('.passage').textContent(),test.passage);
      if(device && index===3){
        await page.setViewportSize({width:375,height:812});
        await page.locator('#rotate-device').waitFor({state:'visible'});
        await page.setViewportSize({width,height:270});
        await next.waitFor({state:'visible'});
        layout=await dimensions(page);
        assert.ok(layout.footer.bottom<=layout.viewport && layout.reading.height>60);
        if(name==='iphone') {
          await page.locator('html').evaluate(el=>el.style.setProperty('--safe-bottom','21px'));
          layout=await dimensions(page);
          assert.ok(layout.footer.bottom<=layout.viewport-21);
          await page.locator('html').evaluate(el=>el.style.removeProperty('--safe-bottom'));
        }
        await page.setViewportSize({width,height:230});
        assert.equal(await page.locator('#lesson').evaluate(el=>getComputedStyle(el).overflowY),'auto');
        await next.scrollIntoViewIfNeeded();
        await next.tap();
        await page.setViewportSize({width,height});
      } else {
        await next.click();
      }
      assert.equal(await page.locator('.lesson-reading').evaluate(el=>el.scrollTop),0);
      assert.equal(await page.locator('.options').evaluate(el=>el.scrollTop),0);
    }
    assert.deepEqual(errors,[]);
    console.log(`${engine} ${name} ${before?'before':'after'}: longest passage, longest option, LV10`);
    await page.close();
  }
}finally{
  await browser.close();
  server.close();
}
