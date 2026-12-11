import { demoStarted } from './demo-measurement.js?v=2';
import {pop,shake,confetti,sound,lowTime} from './game-kit.js';
import {openCamera,closeCamera,loadTracker,cameraMessage} from './camera-kit.js';
// Copy Me (owner pick 2026-12-11, draft; rules revised by the owner the same day): the game shows a row of hand signs,
// the player repeats them in order, and each round adds one sign. A wrong sign shows what went wrong, replays the same row
// and the player copies it again from the first sign; only the clock (30/60/90 s for the whole game) ends the game.
// No mascot on this stage: a coloured label says whether to watch, copy, or copy again.
// Camera mode reads the sign with MediaPipe Hand Landmarker on this device; the buttons under the stage (or keys 1-5) always work too.
const SIGNS=['fist','open','peace','point','thumb'];
const SIGN_NAMES={fist:'Fist',open:'Open hand',peace:'Peace sign',point:'Point up',thumb:'Thumbs up'};
// Easy uses three signs and a slower demo.
const SPEEDS={easy:{signs:["fist","open","peace"],show:1100},normal:{signs:SIGNS,show:850},hard:{signs:SIGNS,show:600}};
const HOLD=300,WRONG_HOLD=700,START_LENGTH=2;
const pick=list=>list[Math.floor(Math.random()*list.length)];

// Drawn hands (right hand, palm towards the viewer) so every sign shares the game kit art style.
const FINGERS=[[-15,-35],[-4.5,-40],[6,-36],[16,-28]];
export function handIcon(sign,className='copy-hand'){
 // Thumbs up is drawn as a sideways fist (fingers rolled across the front, thumb up) so it never looks like "point up".
 if(sign==='thumb')return `<svg class="${className}" viewBox="-50 -50 100 100" aria-hidden="true" focusable="false"><g fill="#f3e7ff" stroke="#6b52c9" stroke-width="3" stroke-linejoin="round"><rect x="-9" y="-44" width="17" height="44" rx="8.5"/><rect x="-16" y="-8" width="44" height="46" rx="12"/><rect x="-30" y="-6" width="36" height="11" rx="5.5"/><rect x="-30" y="5" width="36" height="11" rx="5.5"/><rect x="-28" y="16" width="34" height="11" rx="5.5"/><rect x="-24" y="27" width="30" height="10" rx="5"/></g></svg>`;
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
 const brand=$('#copy-brand'),color=$('#copy-color'),speed=$('#copy-speed'),duration=$('#copy-duration'),resetButton=$('#copy-reset-settings');
 const play=$('#copy-play'),overlay=$('#copy-overlay'),start=$('#copy-start'),startTap=$('#copy-start-tap'),stop=$('#copy-stop'),status=$('#copy-status'),best=$('#copy-best');
 const phase=$('#copy-phase'),card=$('#copy-card'),dots=$('#copy-dots'),seen=$('#copy-seen'),bar=$('#copy-timer'),pad=$('#copy-pad'),compare=$('#copy-compare');
 const settings=[brand,color,speed,duration,resetButton];
 const fill=(text,values)=>Object.entries(values).reduce((out,[key,value])=>out.replaceAll('{'+key+'}',value),t(text));
 const video=document.createElement('video');video.className='copy-video';video.muted=true;video.playsInline=true;video.setAttribute('aria-hidden','true');
 play.prepend(video);
 let state='ready',mode='tap',stream=null,landmarker=null,loop=0,run=0,timers=[],clock=0;
 let seq=[],step=0,round=0,cleared=0,misses=0,score=0,bestScore=0,total=60,remaining=60,deadline=0,last=null,cand=null,candSince=0,lastSeen=0;

 const rules=()=>SPEEDS[speed.value]||SPEEDS.normal;
 const later=(fn,ms)=>{const id=run;timers.push(setTimeout(()=>{if(id===run)fn();},ms));};
 const clearTimers=()=>{timers.forEach(clearTimeout);timers=[];};
 function preview(){$('#copy-brand-preview').textContent=brand.value.trim()||t('Your brand');stage.dataset.color=color.value;}
 function hud(){
  $('#copy-round').textContent=Math.max(1,round);$('#copy-score').textContent=score;$('#copy-time').textContent=Math.ceil(remaining);
  const playing=state!=='ready'&&state!=='result'&&state!=='loading';lowTime($('#copy-time'),playing?Math.ceil(remaining):0);
  bar.style.width=(playing?remaining/total*100:0)+'%';
 }
 function setState(next){
  state=next;stage.dataset.state=next;const busy=next!=='ready'&&next!=='result';
  settings.forEach(control=>control.disabled=busy);stop.disabled=!busy;start.disabled=startTap.disabled=next==='loading';
  pad.querySelectorAll('button').forEach(button=>button.disabled=next!=='input'||!rules().signs.includes(button.dataset.sign));
 }
 // The label above the card: what the player should do right now.
 function setPhase(kind,text){phase.dataset.phase=kind;phase.textContent=text;}
 function drawDots(active=-1){
  dots.replaceChildren(...seq.map((_,i)=>{const dot=document.createElement('i');if(state==='input'&&i<step)dot.className='is-done';if(i===active)dot.className='is-active';return dot;}));
 }
 function showCard(sign,kind=''){card.dataset.kind=kind;card.innerHTML=sign?handIcon(sign):'<span>?</span>';card.setAttribute('aria-label',sign?t(SIGN_NAMES[sign]):'');if(sign){card.classList.remove('is-new');void card.offsetWidth;card.classList.add('is-new');}}

 // Show the whole row, one sign at a time.
 function demo(){
  setState('show');step=0;cand=null;last=null;showCard(null,'wait');drawDots();
  setPhase('watch',fill('Watch: {n} signs',{n:seq.length}));
  status.textContent=fill('Round {n}: watch, then copy {count} signs in order.',{n:round,count:seq.length});
  const {show}=rules();
  seq.forEach((sign,i)=>{later(()=>{showCard(sign,'show');drawDots(i);setPhase('watch',fill('Watch: sign {i} of {n}',{i:i+1,n:seq.length}));sound.play('tick');},350+i*show);later(()=>showCard(null,'wait'),350+i*show+show-170);});
  later(yourTurn,350+seq.length*show+120);
 }
 function yourTurn(){
  setState('input');step=0;showCard(null,'turn');drawDots();
  // A sign still held from before the turn only counts once the hand changes (unless it is already the right one).
  last=cand!==seq[0]?cand:null;
  turnLabel();
  if(mode==='tap')pad.querySelector('button:not(:disabled)')?.focus({preventScroll:true});
 }
 function turnLabel(){
  setPhase('turn',fill('Your turn: sign {i} of {n}',{i:step+1,n:seq.length}));
  status.textContent=mode==='hand'?t('Your turn! Show the signs to the camera.'):t('Your turn! Tap the signs in order.');
 }
 function answer(sign){
  if(state!=='input')return;
  if(sign!==seq[step]){wrong(sign);return;}
  step++;score+=10;last=sign;showCard(sign,'right');pop(play,play.clientWidth/2,play.clientHeight*.4,'+10');sound.play('good');drawDots();hud();
  if(step>=seq.length){
   score+=20;cleared++;hud();setState('between');setPhase('clear',fill('Round {n} clear! +20',{n:round}));sound.play('win');if(cleared%3===0)confetti(stage,30);
   later(()=>{round++;seq.push(pick(rules().signs.filter(s=>s!==seq.at(-1))));hud();demo();},1100);
  }else{turnLabel();later(()=>{if(state==='input')showCard(null,'turn');},400);}
 }
 // A wrong sign: show it next to the right one, then replay the same row and copy it again from the first sign.
 function wrong(sign){
  const right=seq[step];misses++;setState('between');sound.play('bad');shake(play);
  setPhase('wrong',t('Wrong sign! Copy again from the start'));card.hidden=true;dots.hidden=true;
  compare.hidden=false;
  compare.innerHTML=`<figure class="is-wrong">${handIcon(sign,'copy-compare-hand')}<figcaption>${t('You did')}<strong>${t(SIGN_NAMES[sign])}</strong></figcaption></figure><figure class="is-right">${handIcon(right,'copy-compare-hand')}<figcaption>${t('The right sign')}<strong>${t(SIGN_NAMES[right])}</strong></figcaption></figure>`;
  status.textContent=fill('Wrong sign: you did {wrong}, the right sign was {right}. Watch the row again and copy it from the start.',{wrong:t(SIGN_NAMES[sign]),right:t(SIGN_NAMES[right])});
  later(()=>{compare.hidden=true;card.hidden=false;dots.hidden=false;demo();},2200);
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
  if(sign!==cand){cand=sign;candSince=now;return;}
  if(!sign||sign===last)return;
  const held=now-candSince;
  if(sign===seq[step]?held>=HOLD:held>=WRONG_HOLD)answer(sign);
 }
 function runClock(){clearInterval(clock);clock=setInterval(()=>{remaining=Math.max(0,(deadline-performance.now())/1000);hud();if(remaining<=0)finish();},100);}

 async function begin(choice){
  run++;clearTimers();clearInterval(clock);mode=choice;let fallback='';
  if(choice==='hand'){
   setState('loading');compare.hidden=true;$('#copy-result').textContent=t('Starting the camera…');$('#copy-result-copy').textContent=t('Allow camera access when your browser asks.');best.hidden=true;
   const id=run;
   try{
    stream=await openCamera(video,[640,480]);
    $('#copy-result').textContent=t('Loading hand tracking…');$('#copy-result-copy').textContent=t('This takes a few seconds the first time.');
    landmarker=await loadTracker('hand');
    play.classList.add('is-camera');lastSeen=performance.now();cancelAnimationFrame(loop);loop=requestAnimationFrame(track);
   }catch(error){stopCamera();mode='tap';fallback=cameraMessage(error,t);}
   if(id!==run){stopCamera();return;}
  }
  demoStarted('copy-me',{play_mode:fallback?'camera_failed':mode==='tap'?'tap':'camera'});
  score=0;round=1;cleared=0;misses=0;seq=[];const signs=rules().signs;
  for(let i=0;i<START_LENGTH;i++)seq.push(pick(signs.filter(s=>s!==seq.at(-1))));
  total=remaining=Number(duration.value);overlay.hidden=true;setState('show');deadline=performance.now()+total*1000;runClock();hud();demo();
  if(fallback)status.textContent=fallback+' '+t('Playing by tapping for now.');
 }
 function stopCamera(){cancelAnimationFrame(loop);loop=0;closeCamera(video,stream);stream=null;play.classList.remove('is-camera');seen.hidden=true;}
 // The game ends only when the clock runs out.
 function finish(){
  run++;clearTimers();clearInterval(clock);stopCamera();setState('result');overlay.hidden=false;compare.hidden=true;card.hidden=false;dots.hidden=false;
  showCard(null,'wait');setPhase('over',t('Time is up!'));
  bestScore=Math.max(bestScore,score);if(cleared>=3){confetti(stage);sound.play('win');}else sound.play('lose');
  $('#copy-result').textContent=t('Time is up!');
  $('#copy-result-copy').textContent=fill('{score} points · {rounds} rounds cleared · {misses} wrong signs',{score,rounds:cleared,misses});
  best.textContent=fill('Best this visit: {best}',{best:bestScore});best.hidden=false;
  start.textContent=t('Play again with your hand');startTap.textContent=t('Play again by tapping');
  status.textContent=fill('Time is up: {score} points.',{score});
  hud();
 }
 function reset(message){
  run++;clearTimers();clearInterval(clock);stopCamera();score=0;round=0;cleared=0;seq=[];total=remaining=Number(duration.value);setState('ready');overlay.hidden=false;compare.hidden=true;card.hidden=false;dots.hidden=false;best.hidden=true;showCard(null,'wait');drawDots();
  setPhase('ready',t('Ready'));
  $('#copy-result').textContent=t('Can you copy the signs?');$('#copy-result-copy').textContent=t('Watch the hand signs, then copy them in the same order. Each round adds one more. Get one wrong and you copy the row again from the start.');
  start.textContent=t('Play with your hand (camera)');startTap.textContent=t('Play by tapping');hud();if(message)status.textContent=message;
 }

 pad.replaceChildren(...SIGNS.map((sign,i)=>{const button=document.createElement('button');button.type='button';button.className='copy-pad-key';button.dataset.sign=sign;button.innerHTML=handIcon(sign,'copy-pad-hand')+`<span>${i+1}</span><small>${t(SIGN_NAMES[sign])}</small>`;button.setAttribute('aria-label',`${i+1}: ${t(SIGN_NAMES[sign])}`);button.addEventListener('click',()=>answer(sign));return button;}));
 stage.addEventListener('keydown',event=>{const sign=SIGNS[Number(event.key)-1];if(sign&&state==='input'&&rules().signs.includes(sign)){event.preventDefault();answer(sign);}});
 start.addEventListener('click',()=>begin('hand'));
 startTap.addEventListener('click',()=>begin('tap'));
 stop.addEventListener('click',()=>reset(t('Game ended. You can change the settings now.')));
 document.addEventListener('visibilitychange',()=>{if(state==='ready'||state==='result'||state==='loading')return;if(document.hidden)clearInterval(clock);else{deadline=performance.now()+remaining*1000;runClock();}});
 [brand,color].forEach(control=>control.addEventListener('input',preview));
 duration.addEventListener('change',()=>{total=remaining=Number(duration.value);hud();});
 speed.addEventListener('change',()=>pad.querySelectorAll('button').forEach(button=>button.hidden=!rules().signs.includes(button.dataset.sign)));
 resetButton.addEventListener('click',()=>{brand.value='';color.value='violet';speed.value='normal';duration.value='60';speed.dispatchEvent(new Event('change'));preview();reset();});
 preview();reset();speed.dispatchEvent(new Event('change'));
}
