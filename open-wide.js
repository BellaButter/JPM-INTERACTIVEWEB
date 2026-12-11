import { demoStarted } from './demo-measurement.js?v=2';
import {icon,mascot,overlayMascot,pop,shake,confetti,lowTime,sound} from './game-kit.js';
import {openCamera,closeCamera,loadTracker,cameraMessage,toBox} from './camera-kit.js';
// Open Wide (owner pick 2026-12-11, draft): the mascot tosses snacks across the screen and the player catches them with their mouth.
// Camera mode: MediaPipe Face Landmarker finds the mouth on this device; an open mouth (jawOpen blendshape) eats anything it touches.
// Snacks +10, gold stars +30, bombs -15 (never below zero). Without a camera, tapping a snack eats it.
// "Mascot mask" puts the mascot's head over the player's face; its mouth opens with theirs.
const FOODS=['strawberry','cherry','grapes','orange','watermelon','lemon'];
const LEVELS={easy:{every:1100,bomb:.12,star:.08,gravity:.55},normal:{every:850,bomb:.2,star:.08,gravity:.7},hard:{every:650,bomb:.28,star:.1,gravity:.9}};
const OPEN=.3,CLOSE=.2;

function maskSvg(){
 return `<svg class="wide-mask" viewBox="-100 -100 200 200" aria-hidden="true" focusable="false"><defs><radialGradient id="wide-mask-b" cx="35%" cy="28%" r="78%"><stop offset="0" stop-color="#fff"/><stop offset=".7" stop-color="#e9e9f2"/><stop offset="1" stop-color="#c3c5d6"/></radialGradient><linearGradient id="wide-mask-r" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#8a63f2"/><stop offset="1" stop-color="#5f86f5"/></linearGradient></defs><circle r="80" fill="url(#wide-mask-b)"/><rect x="-60" y="-56" width="120" height="62" rx="30" fill="url(#wide-mask-r)"/><rect x="-55" y="-51" width="110" height="52" rx="26" fill="#0b0b12"/><ellipse cx="-26" cy="-25" rx="10" ry="14" fill="#f2f3ff"/><ellipse cx="26" cy="-25" rx="10" ry="14" fill="#f2f3ff"/><ellipse class="wide-mask-mouth" cx="0" cy="36" rx="22" ry="5" fill="#1a1a24"/><ellipse class="wide-mask-tongue" cx="0" cy="44" rx="11" ry="0" fill="#ff6b9a"/></svg>`;
}

export function setupOpenWide(t){
 const $=selector=>document.querySelector(selector);
 const stage=$('.wide-stage');if(!stage)return;
 const brand=$('#wide-brand'),color=$('#wide-color'),duration=$('#wide-duration'),level=$('#wide-level'),look=$('#wide-look'),resetButton=$('#wide-reset-settings');
 const board=$('#wide-board'),overlay=$('#wide-overlay'),start=$('#wide-start'),startTap=$('#wide-start-tap'),stop=$('#wide-stop'),status=$('#wide-status'),best=$('#wide-best');
 const settings=[brand,color,duration,level,look,resetButton];
 const fill=(text,values)=>Object.entries(values).reduce((out,[key,value])=>out.replaceAll('{'+key+'}',value),t(text));
 const setMood=overlayMascot(overlay);
 const video=document.createElement('video');video.className='wide-video';video.muted=true;video.playsInline=true;video.setAttribute('aria-hidden','true');
 const thrower=document.createElement('div');thrower.className='wide-thrower';
 const mouthRing=document.createElement('span');mouthRing.className='wide-mouth';mouthRing.hidden=true;
 const mask=document.createElement('div');mask.className='wide-mask-holder';mask.hidden=true;mask.innerHTML=maskSvg();
 const hint=document.createElement('p');hint.className='shape-hand-hint';hint.hidden=true;
 board.append(video,thrower,mask,mouthRing,hint);
 let state='ready',mode='tap',stream=null,landmarker=null,loop=0,items=[],score=0,eaten=0,bombs=0,bestScore=0,remaining=30,deadline=0,nextSpawn=0,lastFrame=0,lastSeen=0,lastVideoTime=-1,open=false,mood='',moodUntil=0;

 const rules=()=>LEVELS[level.value]||LEVELS.normal;
 function preview(){$('#wide-brand-preview').textContent=brand.value.trim()||t('Your brand');stage.dataset.color=color.value;}
 function hud(){$('#wide-score').textContent=score;$('#wide-eaten').textContent=eaten;$('#wide-time').textContent=Math.ceil(remaining);lowTime($('#wide-time'),state==='playing'?Math.ceil(remaining):0);}
 function setState(next){state=next;stage.dataset.state=next;const busy=next==='playing'||next==='loading';settings.forEach(control=>control.disabled=busy);stop.disabled=!busy;start.disabled=startTap.disabled=next==='loading';}
 function setThrower(next,ms=0){if(next!==mood){mood=next;thrower.innerHTML=mascot(next,'wide-thrower-svg');}moodUntil=ms?performance.now()+ms:0;}

 // Snacks leave the mascot's hands in an arc and fall under gravity (board heights per second squared).
 function spawn(){
  const r=rules(),roll=Math.random(),kind=roll<r.bomb?'bomb':roll<r.bomb+r.star?'star':FOODS[Math.floor(Math.random()*FOODS.length)];
  const el=document.createElement('span');el.className='wide-item'+(kind==='bomb'?' is-bomb':'');el.innerHTML=icon(kind,'wide-item-svg');
  board.append(el);
  const W=board.clientWidth,H=board.clientHeight,target=.12+Math.random()*.76,time=1.1+Math.random()*.5;
  items.push({el,kind,x:W*.5,y:H*.16,vx:(target-.5)*W/time,vy:-H*(.05+Math.random()*.15),spin:(Math.random()-.5)*360,angle:0,size:Math.max(44,W*.085)});
  thrower.classList.remove('is-toss');void thrower.offsetWidth;thrower.classList.add('is-toss');
 }
 function remove(item){item.el.remove();items=items.filter(other=>other!==item);}
 function eat(item){
  const {x,y}=item;remove(item);
  if(item.kind==='bomb'){bombs++;score=Math.max(0,score-15);pop(board,x,y,'−15','bad');shake(board);sound.play('bad');setThrower('sad',900);status.textContent=t('Bomb! −15 points.');}
  else{const points=item.kind==='star'?30:10;score+=points;eaten++;pop(board,x,y,'+'+points);sound.play('good');setThrower(item.kind==='star'?'wow':'happy',700);}
  hud();
 }
 // Eat everything within reach of a point (the mouth in camera mode, a tap otherwise).
 function chomp(x,y,reach){
  for(const item of [...items])if(Math.hypot(item.x-x,item.y-y)<reach+item.size*.35)eat(item);
 }
 function frame(now){
  loop=requestAnimationFrame(frame);
  const dt=Math.min(.05,(now-(lastFrame||now))/1000);lastFrame=now;
  if(mode==='hand')trackFace(now);
  if(state!=='playing')return;
  if(moodUntil&&now>moodUntil)setThrower('ready');
  if(now>=nextSpawn){spawn();nextSpawn=now+rules().every*(.75+Math.random()*.5);}
  const H=board.clientHeight,g=rules().gravity*H;
  for(const item of [...items]){
   item.vy+=g*dt;item.x+=item.vx*dt;item.y+=item.vy*dt;item.angle+=item.spin*dt;
   // Snacks bounce off the sides and the top, so every one stays on screen until it falls out at the bottom.
   const half=item.size/2,W=board.clientWidth;
   if(item.x<half){item.x=half;item.vx=Math.abs(item.vx)*.8;}else if(item.x>W-half){item.x=W-half;item.vx=-Math.abs(item.vx)*.8;}
   if(item.y<half){item.y=half;item.vy=Math.abs(item.vy);}
   if(item.y-item.size>H){remove(item);continue;}
   item.el.style.width=item.el.style.height=item.size+'px';
   item.el.style.transform=`translate(${item.x-item.size/2}px,${item.y-item.size/2}px) rotate(${item.angle}deg)`;
  }
 }

 // ---- Camera ----
 function trackFace(now){
  if(!landmarker||video.readyState<2)return;
  // Only read new camera frames, so the tracker never falls behind the picture on screen.
  if(video.currentTime===lastVideoTime)return;lastVideoTime=video.currentTime;
  let result;try{result=landmarker.detectForVideo(video,now);}catch{return;}
  const lm=result.faceLandmarks?.[0];
  if(!lm){mouthRing.hidden=true;mask.hidden=true;hint.hidden=state!=='playing'||now-lastSeen<1200;return;}
  lastSeen=now;hint.hidden=true;
  const jaw=result.faceBlendshapes?.[0]?.categories.find(c=>c.categoryName==='jawOpen')?.score??0;
  open=open?jaw>CLOSE:jaw>OPEN;
  const P=i=>toBox(lm[i],video,board),[ux,uy]=P(13),[lx,ly]=P(14),[ax,ay]=P(61),[bx,by]=P(291);
  const mx=(ux+lx)/2,my=(uy+ly)/2,mouthWidth=Math.hypot(bx-ax,by-ay),reach=Math.max(28,mouthWidth*.75);
  mouthRing.hidden=false;mouthRing.classList.toggle('is-open',open);
  mouthRing.style.width=mouthRing.style.height=reach*2+'px';mouthRing.style.transform=`translate(${mx-reach}px,${my-reach}px)`;
  if(look.value==='mask'){
   const [cx,cy]=P(234),[dx,dy]=P(454),[fx,fy]=P(10),[hx,hy]=P(152),size=Math.hypot(dx-cx,dy-cy)*1.55,angle=Math.atan2(dy-cy,dx-cx)*180/Math.PI;
   mask.hidden=false;mask.style.width=mask.style.height=size+'px';
   mask.style.transform=`translate(${(fx+hx)/2-size/2}px,${(fy+hy)/2-size/2}px) rotate(${angle}deg)`;
   mask.querySelector('.wide-mask-mouth').setAttribute('ry',String(5+Math.min(1,jaw)*26));
   mask.querySelector('.wide-mask-tongue').setAttribute('ry',String(open?Math.min(1,jaw)*12:0));
  }else mask.hidden=true;
  if(state==='playing'&&open)chomp(mx,my,reach);
 }
 function stopCamera(){closeCamera(video,stream);stream=null;board.classList.remove('is-camera');mouthRing.hidden=true;mask.hidden=true;hint.hidden=true;open=false;}

 function run(){clearInterval(timer);timer=setInterval(()=>{remaining=Math.max(0,(deadline-performance.now())/1000);hud();if(remaining<=0)finish();},100);}
 let timer=0;
 async function begin(choice){
  mode=choice;let fallback='';
  if(choice==='hand'){
   setState('loading');$('#wide-result').textContent=t('Starting the camera…');$('#wide-result-copy').textContent=t('Allow camera access when your browser asks.');best.hidden=true;
   try{
    stream=await openCamera(video,[640,480]);
    $('#wide-result').textContent=t('Loading face tracking…');$('#wide-result-copy').textContent=t('This takes a few seconds the first time.');
    landmarker=await loadTracker('face');
    board.classList.add('is-camera');lastSeen=performance.now();
   }catch(error){stopCamera();mode='tap';fallback=cameraMessage(error,t);}
   if(state!=='loading'){stopCamera();return;}
  }
  demoStarted('open-wide',{play_mode:fallback?'camera_failed':mode==='tap'?'tap':'camera'});
  items.forEach(item=>item.el.remove());items=[];score=0;eaten=0;bombs=0;remaining=Number(duration.value);overlay.hidden=true;setState('playing');setThrower('ready');
  nextSpawn=performance.now()+600;deadline=performance.now()+remaining*1000;run();hud();
  cancelAnimationFrame(loop);lastFrame=0;loop=requestAnimationFrame(frame);
  status.textContent=fallback?fallback+' '+t('Playing by tapping for now.'):mode==='hand'?t('Open your mouth to catch the snacks. Keep it shut for bombs!'):t('Tap the snacks to eat them. Leave the bombs alone!');
 }
 function finish(){
  clearInterval(timer);cancelAnimationFrame(loop);stopCamera();setState('result');overlay.hidden=false;items.forEach(item=>item.el.remove());items=[];
  bestScore=Math.max(bestScore,score);const good=eaten>=10;setMood(good?'happy':'sad');if(good){confetti(stage);sound.play('win');}else sound.play('lose');
  $('#wide-result').textContent=fill('{score} points',{score});
  $('#wide-result-copy').textContent=fill('{eaten} snacks eaten · {bombs} bombs',{eaten,bombs});
  best.textContent=fill('Best this visit: {best}',{best:bestScore});best.hidden=false;
  start.textContent=t('Play again with the camera');startTap.textContent=t('Play again by tapping');status.textContent=fill('Round over: {score} points.',{score});
 }
 function reset(message){
  clearInterval(timer);cancelAnimationFrame(loop);stopCamera();items.forEach(item=>item.el.remove());items=[];score=0;eaten=0;remaining=Number(duration.value);setState('ready');overlay.hidden=false;setMood('ready');setThrower('ready');best.hidden=true;
  $('#wide-result').textContent=t('Hungry?');$('#wide-result-copy').textContent=t('The mascot tosses snacks your way. Open your mouth to catch them, but keep it shut when a bomb flies by.');
  start.textContent=t('Play with the camera');startTap.textContent=t('Play by tapping');hud();if(message)status.textContent=message;
 }
 // Tap mode: a tap is a bite at that spot.
 board.addEventListener('pointerdown',event=>{
  if(state!=='playing'||mode!=='tap')return;
  const rect=board.getBoundingClientRect();chomp(event.clientX-rect.left,event.clientY-rect.top,18);
 });
 hint.textContent=t('Show your face to the camera.');
 start.addEventListener('click',()=>begin('hand'));
 startTap.addEventListener('click',()=>begin('tap'));
 stop.addEventListener('click',()=>reset(t('Round ended. You can change the settings now.')));
 document.addEventListener('visibilitychange',()=>{if(state!=='playing')return;if(document.hidden)clearInterval(timer);else{deadline=performance.now()+remaining*1000;run();}});
 [brand,color].forEach(control=>control.addEventListener('input',preview));
 duration.addEventListener('change',()=>{remaining=Number(duration.value);hud();});
 resetButton.addEventListener('click',()=>{brand.value='';color.value='violet';duration.value='30';level.value='normal';look.value='face';preview();reset();});
 preview();reset();
}
