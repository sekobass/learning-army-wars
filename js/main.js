import {enableEnemyActivity,enemyActivitySnapshot} from './enemy-activity.js';
import {makeMap,startStage,stageReport,carryForward,tick,answer,advance,army,attackOf,defenseOf,tickCheckpoint} from './game.js';
import {facilities,rules} from './config.js';
import {kinds,categories,newQuestionHistory} from './questions.js';
import {drawHero,drawBattle,drawCheckpoint,formatHp} from './draw.js';
import {load,save,summary,csv} from './storage.js';

const $=id=>document.getElementById(id);
const pane=$('panel'), lesson=$('lesson'), rotate=$('rotate-device'), joystick=$('joystick');
const restored=load();
const data=restored.data;
let state=data.progress, map, playing=false, shownResult=false, noticeTimer;
const debuggingEnemies=new URLSearchParams(location.search).get('debug-enemies')==='1';
if (debuggingEnemies) {
  window.chiryakuEnemyDebug=()=>enemyActivitySnapshot(state);
}
const keys=new Set();
const stick={id:null,x:0,y:0};
const portrait=matchMedia('(orientation: portrait)');
const {userAgent,platform,maxTouchPoints}=navigator;
const mobile=navigator.userAgentData?.mobile || /Android|iPhone|iPad|iPod/i.test(userAgent) ||
  (platform==='MacIntel' && maxTouchPoints>1);
document.documentElement.classList.toggle('mobile',mobile);
const needsLandscape=()=>mobile && portrait.matches;
const orientationPaused=()=>playing && needsLandscape();
let pendingStart=null, wasPaused=false, rotationFrame=0;
function stopStick() {
  const id=stick.id;
  stick.id=null;stick.x=0;stick.y=0;
  joystick.style.setProperty('--stick-x','0px');
  joystick.style.setProperty('--stick-y','0px');
  joystick.classList.remove('engaged');
  if (id!==null && joystick.hasPointerCapture(id)) joystick.releasePointerCapture(id);
}
function stopInput() {
  keys.clear();stopStick();
}
function syncOrientation() {
  const paused=orientationPaused();
  const hint=$('start-rotation-hint');
  rotate.hidden=!paused;
  hint.hidden=playing || !pendingStart || !needsLandscape();
  document.documentElement.classList.toggle('rotation-paused',paused);
  if (paused!==wasPaused) {
    wasPaused=paused;
    stopInput();
    if (paused) persist();
  }
  if (pendingStart && !needsLandscape() && !pane.open) {
    const start=pendingStart;
    pendingStart=null;
    start();
  }
}
function scheduleOrientation() {
  if (rotationFrame) return;
  rotationFrame=requestAnimationFrame(()=>{
    rotationFrame=0;
    syncOrientation();
  });
}
if (mobile) {
  if (portrait.addEventListener) portrait.addEventListener('change',scheduleOrientation);
  else portrait.addListener(scheduleOrientation);
  for (const type of ['resize','orientationchange','pageshow']) {
    window.addEventListener(type,scheduleOrientation);
  }
  window.visualViewport?.addEventListener('resize',scheduleOrientation);
  pane.addEventListener('close',scheduleOrientation);
}

function requestStart(start) {
  if (!needsLandscape()) {
    pendingStart=null;
    $('start-rotation-hint').hidden=true;
    start();
  } else {
    pendingStart=start;
    syncOrientation();
    $('start-rotation-hint').scrollIntoView({block:'nearest'});
  }
}

function notify(message) {
  $('notice').textContent=message;
  $('notice').hidden=false;
  clearTimeout(noticeTimer);
  noticeTimer=setTimeout(()=>$('notice').hidden=true,3500);
}
function persist() {
  data.progress=state;
  if (state) data.questionHistory=state.questionHistory;
  if (!save(data)) notify('保存できませんでした。ブラウザーの保存設定を確認してください。');
}
if (restored.error) notify('保存データを読み込めませんでした。');

function create(tag,text='',className='') {
  const el=document.createElement(tag);
  el.textContent=text;
  if (className) el.className=className;
  return el;
}
function button(text,action,style='') {
  const el=create('button',text,style);
  el.addEventListener('click',action);
  return el;
}
function actions(...buttons) {
  const el=create('div','','actions');
  el.append(...buttons);
  return el;
}
const close=()=>pane.close();
const closeButton=()=>button('閉じる',close);
function panel(title,...content) {
  stopInput();
  const heading=create('h2',title);
  heading.id='panel-title';
  pane.setAttribute('aria-labelledby',heading.id);
  $('panel-content').replaceChildren(heading,...content);
  if (!pane.open) pane.showModal();
}
function confirmAction(title,message,next) {
  panel(title,create('p',message),actions(button('キャンセル',close),button('実行する',()=>{close();next();},'gold')));
}
function syncMenu() {
  $('level-label').textContent='LV'+data.level;
  $('resume').disabled=!state;
  $('menu').hidden=!playing;
}
function showTitle() {
  playing=false;
  stopInput();
  $('play').hidden=true;
  $('home').hidden=false;
  if (lesson.open) lesson.close();
  if (pane.open) close();
  persist(); syncMenu(); syncOrientation();
}
function run(next) {
  state=next;
  if (debuggingEnemies) enableEnemyActivity(state);
  map=makeMap(state.stage);
  playing=true;
  shownResult=false;
  $('home').hidden=true;
  $('play').hidden=false;
  if (pane.open) close();
  stopInput();
  syncMenu(); persist(); hud(); syncOrientation();
  if (state.event) renderLesson();
  if (state.result) resultPanel();
}
function begin(stage=1,carry={}) {
  const next=startStage(stage,data.level,carry);
  next.questionHistory=data.questionHistory;
  run(next);
}
function restartStage() {
  confirmAction('ステージを再挑戦','ステージの最初から再開します。これまでの学習記録は残ります。',()=>begin(state.stage,state.carry));
}
function levels() {
  const grid=create('div','','level-grid');
  kinds.forEach((kind,i)=>{
    const level=i+1;
    const el=button(`LV${level}  ${kind}`,()=>{
      data.level=level;
      if (state) state.level=level;
      persist();syncMenu();levels();
    });
    el.setAttribute('aria-pressed',String(data.level===level));
    grid.append(el);
  });
  panel('学習レベル設定',create('p','ステージに関係なく選べます。変更は次の問題から反映されます。'),grid,actions(closeButton()));
}
function help() {
  panel('遊び方',
    create('p','矢印キー、WASDキー、または画面左下のジョイスティックで、王様を動かします。味方兵士は王様についていき、敵に近づくと自動で戦います。'),
    create('p','岩の壁には学習施設のある通り道が一つあります。王様を施設の印まで進め、3問に答えて先へ進みます。回答に時間制限はありません。'),
    create('p','回答に応じて施設ごとの効果が発生します。関所では兵士同士が戦い、正解なら味方が勝ちます。敵の城で赤い王様を倒すとクリアです。王様のHPがなくなるとゲームオーバーです。'),
    actions(closeButton()));
}
function resetHistory() {
  confirmAction('学習記録を消去','すべての回答とステージクリアの履歴を消去します。',()=>{
    data.answers=[];data.clears=[];data.questionHistory=newQuestionHistory();
    if (state) state.questionHistory=data.questionHistory;
    persist();history();
  });
}
function settings() {
  panel(playing?'メニュー':'設定',actions(
    ...(playing?[button('進軍に戻る',close,'gold'),button('ステージを再挑戦',restartStage),button('タイトルへ',showTitle)]:[]),
    button('遊び方',help),button('学習記録',history),button('学習レベル設定',levels),
    button('進行データを消去',()=>confirmAction('進行データを消去','ステージの進行と保存中のゲームを消去します。学習記録と学習レベルは残ります。',()=>{
      state=null;showTitle();
    })),
    closeButton()));
}
function exportHistory() {
  const url=URL.createObjectURL(new Blob([csv(data)],{type:'text/csv;charset=utf-8'}));
  const a=document.createElement('a');
  a.href=url;a.download='chiryaku-wars-learning.csv';a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
const score=rows=>{
  const {count,correct,rate}=summary(rows);
  return rate===null?'—':`${correct}/${count}（${rate}%）`;
};
function history() {
  const totals=summary(data.answers);
  const overview=create('p',`累計 ${totals.count}問 ／ 正解 ${totals.correct}問 ／ 正答率 ${totals.rate ?? '—'}${totals.rate===null?'':'%'}`);
  const table=create('table');
  const labels=create('tr');
  for (const label of ['レベル','レベル別正答率','問題の種類','種類別正答率']) {
    const cell=create('th',label);cell.scope='col';labels.append(cell);
  }
  const head=create('thead');head.append(labels);table.append(head);
  const body=create('tbody');table.append(body);
  const reportKinds=[...new Set([...categories,...data.answers.map(x=>x.kind)])];
  for (let i=0; i<Math.max(kinds.length,reportKinds.length); i++) {
    const kind=reportKinds[i];
    const row=create('tr');
    for (const value of [i<kinds.length?'LV'+(i+1):'',i<kinds.length?score(data.answers.filter(x=>x.level===i+1)):'',
      kind ?? '',kind?score(data.answers.filter(x=>x.kind===kind)):'']) row.append(create('td',value));
    body.append(row);
  }
  const records=create('div','','records');
  const clearlist=create('ul');
  [...data.clears].reverse().forEach(row=>clearlist.append(create('li',`ステージ ${row.stage} ／ LV${row.level} ／ ${new Date(row.date).toLocaleString('ja-JP')}`)));
  records.append(create('h3','クリア履歴'),data.clears.length?clearlist:create('p','まだ記録はありません。'),create('h3','回答履歴'));
  [...data.answers].reverse().forEach(row=>{
    const detail=create('details');
    detail.append(create('summary',`${row.correct?'○':'×'} LV${row.level} ${row.prompt}`),
      create('p',row.passage),create('p',`回答：${row.selection} ／ 正解：${row.correctAnswer}`),
      create('p',`${new Date(row.date).toLocaleString('ja-JP')} ／ ${(row.elapsed/1000).toFixed(1)}秒`));
    records.append(detail);
  });
  panel('学習記録',overview,table,records,actions(button('CSV出力',exportHistory),button('学習記録を消去',resetHistory),closeButton()));
}

const signedEffect=(value,unit='％')=>{
  const amount=Math.abs(value).toFixed(1);
  return (amount==='0.0'?'':value<0?'−':'＋')+amount+unit;
};
let renderedQuestion;
function renderLesson() {
  const event=state.event, question=event.question, result=event.answer;
  const sameQuestion=lesson.open && renderedQuestion===question;
  const readingTop=sameQuestion ? lesson.querySelector('.lesson-reading').scrollTop : 0;
  const optionsTop=sameQuestion ? lesson.querySelector('.options').scrollTop : 0;
  const pageTop=sameQuestion ? lesson.scrollTop : 0;
  renderedQuestion=question;
  const label=create('h2',facilities[event.site.type].name);
  label.id='lesson-title';
  const heading=create('div','','lesson-heading');
  heading.append(label,create('strong',`LV${question.level}　${event.index+1} / 3 問`));
  const options=create('div','','options');
  question.options.forEach(option=>{
    const el=button(option,()=>{
      const entry=answer(state,option,Date.now());
      if (!entry) return;
      data.answers.push(entry);
      persist();renderLesson();
    });
    if (result) {
      el.disabled=true;
      if(option===question.correct) el.dataset.correct='';
      else if(option===result.option) el.dataset.wrong='';
    }
    options.append(el);
  });
  const reading=create('div','','lesson-reading');
  reading.append(create('p',question.passage,'passage'),create('p',question.prompt,'prompt'));
  const body=create('div','','lesson-body');
  body.append(reading,options);
  const content=$('lesson-content');
  content.replaceChildren(heading,body);
  if (result) {
    const feedback=create('div','','feedback');
    feedback.setAttribute('role','status');
    const battle=result.battle;
    const fighting=battle && battle.phase!=='done';
    const status=fighting ? '関所で交戦中' : battle ? (result.correct?'勝利！':'敗北') : (result.correct?'正解！':'不正解');
    feedback.append(create('div',status,`duel ${fighting?'':result.correct?'positive':'negative'}`));
    if (battle) {
      const canvas=create('canvas','','checkpoint-battle');
      canvas.id='checkpoint-battle';
      canvas.width=320;canvas.height=96;
      canvas.setAttribute('aria-label','関所の兵士と現在のHP');
      feedback.append(canvas);
      drawCheckpoint(canvas,state,battle);
    }
    if (!fighting) {
      feedback.append(create('p',result.change));
      const effect=result.effect;
      if (effect?.label) {
        const values=create('div','','lesson-effects');
        values.append(create('p',`今回の効果：${signedEffect(effect.relativeChange)}`,
          effect.relativeChange>0?'positive':effect.relativeChange<0?'negative':''),
          create('p',`現在の${effect.label}：${effect.current.toFixed(1)}％`));
        feedback.append(values);
      } else if (effect) {
        feedback.append(create('p',`部隊全体のHP変化：${signedEffect(effect.hp,' HP')}`,
          effect.hp>0?'positive':effect.hp<0?'negative':''));
      }
    }
    if (!result.correct) feedback.append(create('p',`正解：${question.correct}`),create('p',question.explanation));
    const footer=create('div','','lesson-footer');
    footer.append(feedback);
    if (!fighting) {
      const next=button(event.index===2?'進軍をつづける':'次の問題',()=>{
        advance(state,Date.now());persist();
        if (state.event) renderLesson();
        else lesson.close();
      },'gold');
      footer.append(actions(next));
    }
    content.append(footer);
  }
  if (!lesson.open) lesson.showModal();
  reading.scrollTop=readingTop;
  options.scrollTop=optionsTop;
  lesson.scrollTop=pageTop;
  if (result && (mobile || result.battle?.phase==='done')) {
    lesson.querySelector('.actions button')?.focus({preventScroll:true});
  } else if (result?.battle) {
    $('checkpoint-battle').scrollIntoView({block:'nearest'});
  }
}
lesson.addEventListener('cancel',e=>e.preventDefault());
pane.addEventListener('cancel',e=>{if (playing && state?.result) e.preventDefault();});

function resultPanel() {
  shownResult=true;
  if(state.result==='clear'){
    if (!state.recorded) {
      data.clears.push({date:new Date().toISOString(),stage:state.stage,level:state.level});
      state.recorded=true;
    }
    const report=stageReport(state);
    const stats=create('dl','','battle-report');
    const rate=(correct,total)=>total ? Math.round(100*correct/total)+'%' : '—';
    for(const [label,value] of [
      ['開始時の味方',report.initial===null?'—':report.initial+'人'],['敵兵撃破',report.defeated+'人'],
      ['味方兵死亡',report.deaths+'人'],['寝返りで加入',report.recruits+'人'],
      ['味方生存',report.survivors+'人'],
      ['階級別',report.ranks.map((count,i)=>rules.ranks[i].name+' '+count+'人').join(' ／ ')],
      ['平均HP残存率',report.hp===null?'—':Math.round(report.hp*100)+'%'],
      ['学習正解率',rate(report.correct,report.answered)],['次ステージの新兵',report.reinforcement+'人']
    ]) stats.append(create('dt',label),create('dd',value));
    const totals=create('section');
    if(state.stage===rules.stages) {
      const reports=[...state.reports,report];
      const total=key=>reports.reduce((sum,row)=>sum+row[key],0);
      totals.append(create('h3','累計戦績'),
        create('p',`記録 ${reports.length}ステージ ／ 敵兵撃破 ${total('defeated')}人 ／ 味方兵死亡 ${total('deaths')}人 ／ 寝返り加入 ${total('recruits')}人`),
        create('p',`学習 ${total('correct')}/${total('answered')}問正解（${rate(total('correct'),total('answered'))}）`));
    }
    const next=state.stage<rules.stages
      ? button('次のステージ',()=>begin(state.stage+1,carryForward(state)),'gold')
      : button('タイトルへ',showTitle,'gold');
    panel(state.stage===rules.stages?'全10ステージ クリア！':`ステージ ${state.stage} クリア！`,
      stats,...(state.stage===rules.stages?[totals]:[]),
      actions(next,...(state.stage<rules.stages?[button('タイトルへ',showTitle)]:[])));
  } else {
    panel('ゲームオーバー',create('p','味方の王様が倒れました。'),
      actions(button('ステージを再挑戦',()=>begin(state.stage,state.carry),'gold'),button('タイトルへ',showTitle)));
  }
  persist();
}

function hud() {
  const blue=army(state,'blue'),red=army(state,'red'), [king,enemy]=state.units;
  const percent=blue.length ? Math.round(100*blue.reduce((n,u)=>n+u.hp/u.maxHp,0)/blue.length) : 0;
  const power=list=>Math.round(list.reduce((n,u)=>n+(attackOf(state,u)+defenseOf(state,u))*u.hp/u.maxHp,0));
  const metrics=[
    ['ステージ',`${state.stage}/${rules.stages}`],['学習','LV'+state.level],
    ['味方',blue.length+'人'],['敵',red.length+'人'],
    ['王様HP',`${formatHp(king)}`],['味方平均HP',percent+'%'],
    ['味方戦闘力',power([king,...blue])],['敵戦闘力',power([enemy,...red])]
  ];
  const signature=JSON.stringify(metrics);
  if($('status').dataset.value!==signature){
    $('status').dataset.value=signature;
    $('status').replaceChildren(...metrics.map(([label,value])=>{
      const el=create('span',label);el.append(create('b',value));return el;
    }));
  }
  const site=map.sites[state.completed.length];
  const label=site===map.roadGate && !state.roadGate.open ? '▥ 関所の守備隊を倒す' : site ? `次の施設　${facilities[site.type].icon} ${facilities[site.type].name}　${state.completed.length}/3 通過` : !state.roadGate.open ? '▥ 防衛関所の守備隊を倒す' : !state.roadGate.recovered ? '▥ 防衛関所を通過する' : '♜ 敵の城へ進軍';
  $('site-label').textContent=label;
}

$('new').onclick=()=>requestStart(()=>{
  if (state) confirmAction('はじめから','保存中のゲームを最初からやり直します。学習記録は残ります。',()=>requestStart(()=>begin()));
  else begin();
});
$('resume').onclick=()=>{if(state) requestStart(()=>run(state));};
$('level-top').onclick=levels;
$('level-home').onclick=levels;
$('help').onclick=help;
$('history').onclick=history;
$('settings').onclick=settings;
$('menu').onclick=settings;
const keymap={arrowup:'up',w:'up',arrowleft:'left',a:'left',arrowdown:'down',s:'down',arrowright:'right',d:'right'};
window.addEventListener('keydown',e=>{
  const key=e.key.toLowerCase();
  if(playing && !orientationPaused() && !pane.open && !lesson.open && keymap[key]){
    e.preventDefault();keys.add(key);
  }
});
window.addEventListener('keyup',e=>keys.delete(e.key.toLowerCase()));
window.addEventListener('blur',stopInput);

function updateStick(event) {
  const {left,top,width,height}=joystick.getBoundingClientRect();
  const dx=event.clientX-left-width/2, dy=event.clientY-top-height/2;
  const radius=width*.32, distance=Math.hypot(dx,dy);
  const ratio=Math.min(1,distance/radius);
  const magnitude=Math.max(0,(ratio-.16)/.84);
  const x=distance ? dx/distance : 0, y=distance ? dy/distance : 0;
  stick.x=x*magnitude;stick.y=y*magnitude;
  joystick.style.setProperty('--stick-x',`${x*ratio*radius}px`);
  joystick.style.setProperty('--stick-y',`${y*ratio*radius}px`);
}
joystick.addEventListener('pointerdown',event=>{
  if(!mobile || !playing || orientationPaused() || pane.open || lesson.open || state.result ||
    event.pointerType==='mouse' || stick.id!==null) return;
  event.preventDefault();
  stick.id=event.pointerId;
  joystick.setPointerCapture(event.pointerId);
  joystick.classList.add('engaged');
  updateStick(event);
});
joystick.addEventListener('pointermove',event=>{
  if(event.pointerId===stick.id) updateStick(event);
});
for(const type of ['pointerup','pointercancel','lostpointercapture']){
  joystick.addEventListener(type,event=>{
    if(event.pointerId===stick.id) stopStick();
  });
}
joystick.addEventListener('contextmenu',event=>event.preventDefault());

function input() {
  const active=new Set([...keys].map(key=>keymap[key]));
  const x=Number(active.has('right'))-Number(active.has('left'));
  const y=Number(active.has('down'))-Number(active.has('up'));
  return x || y ? {x,y} : stick;
}

drawHero($('hero'));
syncMenu();
syncOrientation();
let previous=performance.now(), accumulated=0, saved=previous, updatedHud=0;
const timestep=1/30;
function frame(time) {
  const dt=Math.min(.09,(time-previous)/1000);
  previous=time;
  if(orientationPaused()) accumulated=0;
  else if(playing) {
    if(!pane.open && !state.event && !state.result && !document.hidden){
      accumulated+=dt;
      const direction=input();
      const recovered=state.roadGate.recovered;
      while(accumulated>=timestep && !state.event && !state.result){
        tick(map,state,direction,timestep);
        accumulated-=timestep;
      }
      if (!recovered && state.roadGate.recovered) {
        persist();
        notify(`部隊のHPが回復した！ 合計 ${state.roadGate.restoredHp.toFixed(1)} HP`);
      }
      if(state.event){
        stopInput();persist();renderLesson();
      }
    } else {
      accumulated=0;
    }
    if (lesson.open && !document.hidden && tickCheckpoint(state,dt)) {
      const battle=state.event.answer.battle;
      if (battle.phase==='done') {
        persist();renderLesson();
      } else {
        drawCheckpoint($('checkpoint-battle'),state,battle);
      }
    }
    if(state.result && !shownResult) resultPanel();
    if(!state.event) {
      if(time-updatedHud>=100){hud();updatedHud=time;}
      drawBattle($('battle'),$('minimap'),map,state);
    }
    if(time-saved>1500 && (!state.event || state.event.answer?.battle) && !pane.open){
      persist();saved=time;
    }
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
window.addEventListener('pagehide',()=>{stopInput();if(playing)persist();});
document.addEventListener('visibilitychange',()=>{
  if(document.hidden && playing){stopInput();persist();}
});
