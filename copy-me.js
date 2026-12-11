import { demoStarted } from './demo-measurement.js';
import {mascot,overlayMascot,pop,shake,confetti,sound} from './game-kit.js';
import {openCamera,closeCamera,loadTracker,cameraMessage} from './camera-kit.js';
// Copy Me (owner pick 2026-12-11, draft): the mascot shows a row of hand signs, the player repeats them in order.
// Each round adds one sign. A wrong sign or running out of time costs a life; three lives per game.
// Camera mode reads the sign with MediaPipe Hand Landmarker on this device; the buttons under the stage (or keys 1-5) always work too.
const SIGNS=['fist','open','peace','point','thumb'];
const SIGN_NAMES={fist:'Fist',open:'Open hand',peace:'Peace sign',point:'Point up',thumb:'Thumbs up'};
// Easy uses three signs and a slower demo.
const SPEEDS={easy:{signs:['fist','open','peace'],show:1100,answer:8},normal:{signs:SIGNS,show:850,answer:6},hard:{signs:SIGNS,show:600,answer:4}};
const HOLD=300,WRONG_HOLD=700,LIVES=3,START_LENGTH=2;
const pick=list=>list[Math.floor(Math.random()*list.length)];

// Drawn hands (right hand, palm towards the viewer) so every sign shares the game kit art style.
const FINGERS=[[-15,-35],[-4.5,-40],[6,-36],[16,-28]];
export function handIcon(sign,className='copy-hand'){
 const up={open:[1,1,1,1],peace:[1,1,0,0],point:[1,0,0,0]}[sign]||[0,0,0,0];
 const fingers=FINGERS.map(([x,top],i)=>up[i]?`<rect x="${x-5.5}" y="${top}" width="11" height="${-top+6}" rx="5.5"/>`:`<rect x="${x-5.5}" y="-14" width="11" height="18" rx="5.5"/>`).join('');
 const thumb=sign==='open'?'<rect x="-5.5" y="-30" width="11" height="32" rx="5.5" transform="translate(-21 16) rotate(-38)"/>'
  :sign==='thumb'?'<rect x="-35" y="-42" width="14" height="46" rx="7"/>'
  :'<rect x="-25" y="-1" width="34" height="12" rx="6"/>';
 return `<svg class="${className}" viewBox="-50 -50 100 100" aria-hidden="true" focusable="false"><g fill="#f3e7ff" stroke="#6b52c9" stroke-width="3" stroke-linejoin="round" transform="scale(1.12) translate(2 2)">${sign==='thumb'?thumb:''}<rect x="-24" y="-8" width="47" height="44" rx="15"/>${fingers}${sign==='thumb'?'':thumb}</g></svg>`;
}

// Sign from 21 hand landmarks. A finger is straight when its tip is clearly farther from the wrist than its middle joint,
// which works whichever way the hand is turned. `aspect` corrects the 4:3 camera frame.
export function readSign(lm,aspect=4/3){
 const d=(a,b)=>Math.hypot((lm[a].x-lm[b].x)*aspect,lm[a].y-lm[b].y);
 const palm=d(0,9)||1e-6;
 const up=[[8,6],[12,10],[16,14],[20,18]].map(([tip,joint])=>d(0,tip)>d(0,joint)*1.12);
 const count=up.filter(Boolean).length;
 if(count===4)return 'open';
 if(up[0]&&up[1]&&!up[2]&&!up[3])return 'peace';
 if(up[0]&&!up[1]&&!up[2]&&!up[3])return 'point';
 if(count===0){
  const thumbOut=d(4,5)>palm*.6,highest=[8,12,16,20].every(i=>lm[4].y<lm[i].y-palm*.15);
  return thumbOut&&highest?'thumb':'fist';
 }
 return null;
}

export function setupCopyMe(t){
 const $=selector=>document.querySelector(selector);
 const stage=$('.copy-stage');if(!stage)return;
 const brand=$('#copy-brand'),color=$('#copy-color'),speed=$('#copy-speed'),resetButton=$('#copy-reset-settings');
 const play=$('#copy-play'),overlay=$('#copy-overlay'),start=$('#copy-start'),startTap=$('#copy-start-tap'),stop=$('#copy-stop'),status=$('#copy-status'),best=$('#copy-best');
 const host=$('#copy-mascot'),bubble=$('#copy-bubble'),dots=$('#copy-dots'),say=$('#copy-say'),seen=$('#copy-seen'),bar=$('#copy-timer'),pad=$('#copy-pad');
 const settings=[brand,color,speed,resetButton];
 const fill=(text,values)=>Object.entries(values).reduce((out,[key,value])=>out.replaceAll('{'+key+'}',value),t(text));
 const setMood=overlayMascot(overlay);
 const video=document.createElement('video');video.className='copy-video';video.muted=true;video.playsInline=true;video.setAttribute('aria-hidden','true');
 play.prepend(video);
 let state='ready',mode='tap',stream=null,landmarker=null,loop=0,run=0,timers=[];
 let seq=[],step=0,round=0,score=0,lives=LIVES,bestScore=0,stepDeadline=0,last=null,cand=null,candSince=0,lastSeen=0;

 const rules=()=>SPEEDS[speed.value]||SPEEDS.normal;
 const later=(fn,ms)=>{const id=run;timers.push(setTimeout(()=>{if(id===run)fn();},ms));};
 const clearTimers=()=>{timers.forEach(clearTimeout);timers=[];};
 function face(mood){host.innerHTML=mascot(mood,'copy-mascot-svg');}
 function preview(){$('#copy-brand-preview').textContent=brand.value.trim()||t('Your brand');stage.dataset.color=color.value;}
 function hud(){$('#copy-round').textContent=Math.max(1,round);$('#copy-score').textContent=score;$('#copy-lives').textContent=lives;}
 function setState(next){
  state=next;stage.dataset.state=next;const busy=next!=='ready'&&next!=='result';
  settings.forEach(control=>control.disabled=busy);stop.disabled=!busy;start.disabled=startTap.disabled=next==='loading';
  pad.querySelectorAll('button').forEach(button=>button.disabled=next!=='input'||!rules().signs.includes(button.dataset.sign));
 }
 function drawDots(active=-1){
  dots.replaceChildren(...seq.map((_,i)=>{const dot=document.createElement('i');if(state==='input'&&i<step)dot.className='is-done';if(i===active)dot.className='is-active';return dot;}));
 }
 function showSign(sign){bubble.innerHTML=sign?handIcon(sign):'';bubble.hidden=!sign;if(sign)bubble.setAttribute('aria-label',t(SIGN_NAMES[sign]));}
 function timerBar(seconds){bar.style.transition='none';bar.style.width='100%';void bar.offsetWidth;bar.style.transition=`width ${seconds}s linear`;bar.style.width='0%';}

 // The mascot plays the whole row, one sign at a time.
 function demo(){
  setState('show');face('ready');step=0;cand=null;last=null;bar.style.transition='none';bar.style.width='0%';
  say.textContent=fill('Watch: {n} signs',{n:seq.length});status.textContent=fill('Round {n}: watch the mascot, then copy {count} signs in order.',{n:round,count:seq.length});
  const {show}=rules();
  seq.forEach((sign,i)=>{later(()=>{showSign(sign);drawDots(i);sound.play('tick');},400+i*show);later(()=>showSign(null),400+i*show+show-180);});
  later(yourTurn,400+seq.length*show+150);
 }
 function yourTurn(){
  setState('input');step=0;face('wow');showSign(null);drawDots();
  // A sign still held from before the turn only counts once the hand changes (unless it is already the right one).
  last=cand!==seq[0]?cand:null;
  if(mode==='tap')pad.querySelector('button:not(:disabled)')?.focus({preventScroll:true});
  say.textContent=mode==='hand'?t('Your turn! Show the signs to the camera.'):t('Your turn! Tap the signs in order.');
  status.textContent=fill('Your turn: sign {i} of {n}.',{i:1,n:seq.length});
  nextStep();
 }
 function nextStep(){stepDeadline=performance.now()+rules().answer*1000;timerBar(rules().answer);}
 function answer(sign){
  if(state!=='input')return;
  demoStarted('copy-me');
  if(sign===seq[step]){
   step++;score+=10;last=sign;pop(play,play.clientWidth/2,play.clientHeight*.42,'+10');sound.play('good');showSign(sign);later(()=>{if(state==='input')showSign(null);},350);
   drawDots();hud();
   if(step>=seq.length){
    score+=20;hud();setState('between');face('happy');bar.style.transition='none';bar.style.width='0%';
    say.textContent=fill('Round {n} clear! +20',{n:round});sound.play('win');if(round%3===0)confetti(stage,30);
    later(()=>{round++;seq.push(pick(rules().signs.filter(s=>s!==seq.at(-1))));hud();demo();},1200);
   }else{status.textContent=fill('Your turn: sign {i} of {n}.',{i:step+1,n:seq.length});nextStep();}
  }else miss(fill('That was {wrong}. The mascot showed {right}.',{wrong:t(SIGN_NAMES[sign]),right:t(SIGN_NAMES[seq[step]])}),sign);
 }
 function miss(message,sign=null){
  lives--;hud();setState('between');face('sad');shake(play);sound.play('bad');bar.style.transition='none';bar.style.width='0%';
  showSign(seq[step]);say.textContent=message;status.textContent=message;last=sign;
  if(lives<=0)later(finish,1600);
  else later(()=>{say.textContent=t('Watch again.');demo();},1700);
 }

 // ---- Camera ----
 function track(now){
  loop=requestAnimationFrame(track);
  if(!landmarker||video.readyState<2)return;
  let hands;try{hands=landmarker.detectForVideo(video,now).landmarks;}catch{return;}
  const sign=hands[0]?readSign(hands[0],(video.videoWidth||4)/(video.videoHeight||3)):null;
  if(hands.length)lastSeen=now;
  seen.hidden=state==='ready'||state==='result';
  seen.innerHTML=sign?handIcon(sign,'copy-seen-hand'):`<span>${now-lastSeen>1200?t('Show your hand'):'?'}</span>`;
  if(state!=='input')return;
  if(now>stepDeadline){miss(t('Time is up for that sign.'));return;}
  if(sign!==cand){cand=sign;candSince=now;return;}
  if(!sign||sign===last)return;
  const held=now-candSince;
  if(sign===seq[step]&&held>=HOLD)answer(sign);
  else if(sign!==seq[step]&&held>=WRONG_HOLD)answer(sign);
 }
 function tick(){if(state==='input'&&mode==='tap'&&performance.now()>stepDeadline)miss(t('Time is up for that sign.'));}
 setInterval(tick,200);

 async function begin(choice){
  run++;clearTimers();mode=choice;let fallback='';
  if(choice==='hand'){
   setState('loading');$('#copy-result').textContent=t('Starting the camera…');$('#copy-result-copy').textContent=t('Allow camera access when your browser asks.');best.hidden=true;
   const id=run;
   try{
    stream=await openCamera(video,[640,480]);
    $('#copy-result').textContent=t('Loading hand tracking…');$('#copy-result-copy').textContent=t('This takes a few seconds the first time.');
    landmarker=await loadTracker('hand');
    play.classList.add('is-camera');lastSeen=performance.now();cancelAnimationFrame(loop);loop=requestAnimationFrame(track);
   }catch(error){stopCamera();mode='tap';fallback=cameraMessage(error,t);}
   if(id!==run){stopCamera();return;}
  }
  demoStarted('copy-me');
  score=0;lives=LIVES;round=1;seq=[];const signs=rules().signs;
  for(let i=0;i<START_LENGTH;i++)seq.push(pick(signs.filter(s=>s!==seq.at(-1))));
  overlay.hidden=true;hud();demo();
  if(fallback)status.textContent=fallback+' '+t('Playing by tapping for now.');
 }
 function stopCamera(){cancelAnimationFrame(loop);loop=0;closeCamera(video,stream);stream=null;play.classList.remove('is-camera');seen.hidden=true;}
 function finish(){
  run++;clearTimers();stopCamera();setState('result');overlay.hidden=false;showSign(null);bar.style.width='0%';
  bestScore=Math.max(bestScore,score);const longest=Math.max(0,seq.length-1);
  const good=longest>=4;setMood(good?'happy':'sad');if(good){confetti(stage);sound.play('win');}else sound.play('lose');
  $('#copy-result').textContent=fill('{score} points',{score});
  $('#copy-result-copy').textContent=fill('Longest row remembered: {n} signs',{n:longest});
  best.textContent=fill('Best this visit: {best}',{best:bestScore});best.hidden=false;
  start.textContent=t('Play again with your hand');startTap.textContent=t('Play again by tapping');status.textContent=fill('Game over: {score} points.',{score});
 }
 function reset(message){
  run++;clearTimers();stopCamera();score=0;round=0;lives=LIVES;seq=[];setState('ready');overlay.hidden=false;setMood('ready');best.hidden=true;face('ready');showSign(null);drawDots();
  bar.style.transition='none';bar.style.width='0%';say.textContent='';
  $('#copy-result').textContent=t('Can you copy me?');$('#copy-result-copy').textContent=t('Watch the mascot’s hand signs, then copy them in the same order. Each round adds one more.');
  start.textContent=t('Play with your hand (camera)');startTap.textContent=t('Play by tapping');hud();if(message)status.textContent=message;
 }

 pad.replaceChildren(...SIGNS.map((sign,i)=>{const button=document.createElement('button');button.type='button';button.className='copy-pad-key';button.dataset.sign=sign;button.innerHTML=handIcon(sign,'copy-pad-hand')+`<span>${i+1}</span>`;button.setAttribute('aria-label',`${i+1}: ${t(SIGN_NAMES[sign])}`);button.addEventListener('click',()=>answer(sign));return button;}));
 stage.addEventListener('keydown',event=>{const sign=SIGNS[Number(event.key)-1];if(sign&&state==='input'&&rules().signs.includes(sign)){event.preventDefault();answer(sign);}});
 start.addEventListener('click',()=>begin('hand'));
 startTap.addEventListener('click',()=>begin('tap'));
 stop.addEventListener('click',()=>reset(t('Game ended. You can change the settings now.')));
 [brand,color].forEach(control=>control.addEventListener('input',preview));
 speed.addEventListener('change',()=>pad.querySelectorAll('button').forEach(button=>button.hidden=!rules().signs.includes(button.dataset.sign)));
 resetButton.addEventListener('click',()=>{brand.value='';color.value='violet';speed.value='normal';speed.dispatchEvent(new Event('change'));preview();reset();});
 preview();reset();speed.dispatchEvent(new Event('change'));
}
