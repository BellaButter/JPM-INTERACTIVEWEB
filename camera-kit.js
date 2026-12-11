// Camera helpers for the camera games (draft 2026-12-11: Copy Me, Open Wide). Everything runs on the visitor's device:
// MediaPipe files load from our own site (vendor/mediapipe, Apache 2.0) only when a camera round starts, and no frame is recorded or sent.
const VISION=new URL('./vendor/mediapipe/tasks-vision-0.10.14',import.meta.url).href;
const MODELS={hand:new URL('./vendor/mediapipe/hand_landmarker.task',import.meta.url).href,face:new URL('./vendor/mediapipe/face_landmarker.task',import.meta.url).href};
const cache={};

// size: requested frame size. The trackers shrink frames anyway, so smaller frames only cut the work per frame.
export async function openCamera(video,size=[960,720]){
 if(!navigator.mediaDevices?.getUserMedia)throw new Error('no camera');
 const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'user',width:{ideal:size[0]},height:{ideal:size[1]}},audio:false});
 video.srcObject=stream;await video.play();return stream;
}
export function closeCamera(video,stream){stream?.getTracks().forEach(track=>track.stop());video.srcObject=null;}

// kind: 'hand' (Hand Landmarker, up to 2 hands) or 'face' (Face Landmarker with blendshapes, 1 face). Errors carry .tracker=true.
export function loadTracker(kind){
 cache[kind]??=(async()=>{
  try{
   const vision=await import(VISION+'/vision_bundle.mjs');
   const files=await vision.FilesetResolver.forVisionTasks(VISION+'/wasm');
   const Task=kind==='face'?vision.FaceLandmarker:vision.HandLandmarker;
   const options=delegate=>({baseOptions:{modelAssetPath:MODELS[kind],delegate},runningMode:'VIDEO',...(kind==='face'?{numFaces:1,outputFaceBlendshapes:true}:{numHands:1})});
   try{return await Task.createFromOptions(files,options('GPU'));}catch{return await Task.createFromOptions(files,options('CPU'));}
  }catch(error){delete cache[kind];error.tracker=true;throw error;}
 })();
 return cache[kind];
}

// Why the camera did not start, in words the player can act on.
export function cameraMessage(error,t){
 const name=error?.name||'';
 if(!window.isSecureContext||!navigator.mediaDevices?.getUserMedia)return t('This browser window cannot use the camera. Open the page in Chrome or Safari.');
 if(name==='NotAllowedError'||name==='SecurityError')return t('Camera access was blocked. Allow the camera in the address bar, then try again.');
 if(name==='NotFoundError'||name==='OverconstrainedError')return t('No camera was found on this device.');
 if(name==='NotReadableError')return t('The camera is in use by another app. Close it and try again.');
 if(error?.tracker)return t('Camera tracking could not load. Check the internet connection and try again.');
 return t('Camera unavailable. Playing by tapping instead.');
}

// A landmark (0..1, camera coordinates) -> pixels inside `box`, matching a mirrored, object-fit: cover video.
export function toBox(p,video,box){
 const W=box.clientWidth,H=box.clientHeight,vw=video.videoWidth||4,vh=video.videoHeight||3,s=Math.max(W/vw,H/vh);
 return [(1-p.x)*vw*s-(vw*s-W)/2,p.y*vh*s-(vh*s-H)/2];
}
