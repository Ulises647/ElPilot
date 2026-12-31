import {cameraPlan} from './camera-plan.mjs'
import {LatestCapture} from './capture.mjs'
import {languages} from './languages.mjs'

// Check only the local bundle headers. MediaPipe still owns the actual load.
// Unsupported HEAD or a transient network error must not masquerade as a 404.
async function modelMissing(file){
 const response=await fetch('/models/'+file,{
  method:'HEAD',mode:'same-origin',cache:'no-store',signal:AbortSignal.timeout(3000)
 }).catch(()=>null)
 return response&&(response.status===404||response.status===410||
   (response.ok&&response.headers.get('content-length')==='0'))
}
/**
 * Verifies that the required local MediaPipe model files are present and non-empty.
 * @param {boolean} [pose=false] - Whether to also check for the pose landmarker model.
 * @returns {Promise<void>}
 */
export async function checkTrackingModels(pose=false){
 if(await modelMissing('hand_landmarker.task')){
  const error=new Error(languages.tr.modelMissing)
  error.name='MissingHandModel'
  throw error
 }
 if(pose&&await modelMissing('pose_landmarker_lite.task')){
  const error=new Error('Gövde takibi dosyaları eksik. Ayarlar’dan gövde takibini kapat veya yeniden derlemeden önce node scripts/setup.mjs komutunu çalıştır.')
  error.name='MissingPoseModel'
  throw error
 }
}
// Camera frames stay in this browser. Only one inference at a time.
// TrackProcessor continues consuming new frames when another app has focus.
/**
 * Manages camera capture and single-flight MediaPipe worker inference.
 */
export class Tracker {
 /**
  * @param {(frame: import('./types.mjs').TrackerFrame, tracker: Tracker) => void} onResult - Called with each unmirrored detection frame.
  * @param {(message: string) => void} onError - Called when tracking fails fatally.
  * @param {(message: string) => void} info - Called with localized status updates.
  */
 constructor(onResult,onError,info){Object.assign(this,{onResult,onError,info});this.closed=false;this.grant=0;}
 /**
  * Starts camera capture and initializes the tracking worker.
  * @param {HTMLVideoElement} video - Video element bound to the camera stream.
  * @param {Object} prefs - Camera and processor preferences (e.g. `processor: 'cpu' | 'gpu'`).
  * @param {boolean} [pose=false] - Whether to enable body pose tracking.
  * @returns {Promise<void>}
  */
 async start(video,prefs,pose) {
  if (!navigator.mediaDevices?.getUserMedia) throw Error("Kamera için Handestro.exe ile aç.");
  await checkTrackingModels(pose)
  if(this.closed)return
  const {cam,zoom,pipeline,maxCap,minCap}=cameraPlan(prefs,pose)
  this.zoom=zoom;this.hybrid=pipeline==='hybrid';this.maxCap=maxCap;this.minCap=minCap
  this.stream=await navigator.mediaDevices.getUserMedia({video:cam,audio:false});
  if(this.closed){this.stop();return}
  this.video=video;
  video.srcObject=this.stream;
  const track=this.stream.getVideoTracks()[0];
  track.onended=()=>this.fail('Kamera bağlantısı kesildi. Kamerayı yeniden aç.');
  await video.play();
  if(this.closed)return;
  this.info(this.hybrid?'OpenCV ve el modeli yükleniyor…':'El modeli yükleniyor…');
  this.pose=pose;this.cap=maxCap;this.slow=0;
  this.cpu=prefs.processor==='cpu';
  this.setup();
  this.track=track
  this.startCapture()
  this.monitor=setInterval(()=>{
   const age=performance.now()-this.latest
   // Initial GPU compilation can outlast the normal stream watchdog.
   if(age<=(this.ready&&this.frames>0?4500:24000))return
   if(this.ready&&!this.busy&&this.captureMode!=='video')this.fallback()
   else this.retry('Kameradan yeni kare gelmedi. Kamerayı kullanan diğer uygulamaları kapatıp yeniden dene.')
  },800)
 }
 startCapture(mode='worker'){
  // Chrome/Edge can transfer the processor's stream to a dedicated reader.
  // The same single-slot strategy is used on browsers lacking that support.
  let stream
  if(mode!=='video'&&window.MediaStreamTrackProcessor){
   try{stream=new MediaStreamTrackProcessor({track:this.track,maxBufferSize:1}).readable}
   catch{}
  }
  if(stream&&mode==='worker'){
   let worker
   try{
    worker=new Worker('/capture-worker.mjs',{type:'module'})
    worker.onmessage=({data})=>{
     if(this.closed||this.source!==worker){data.bitmap?.close();return}
     if(data.error)this.fallback()
     else this.forward(data)
    }
    worker.onerror=e=>{
     e.preventDefault()
     if(!this.closed&&this.source===worker)this.fallback()
    }
    worker.postMessage({stream,origin:performance.timeOrigin,hybrid:this.hybrid},[stream])
    this.source=worker;this.captureMode='worker'
    this.requestFrame()
    return
   }catch{
    worker?.terminate()
    if(stream.locked)return this.startCapture('processor')
   }
  }
  const capture=this.source=new LatestCapture(packet=>this.forward(packet),()=>{
   if(this.source===capture)this.fallback()
  })
  capture.prepare(this.hybrid)
  if(stream){
   this.captureMode='processor'
   capture.read(stream)
  }else{
   this.captureMode='video'
   let t=-1
   const video=this.video
   this.pump=setInterval(()=>{
    if(video.readyState>=2 && video.currentTime!==t){t=video.currentTime;capture.offer(video)}
   },15)
  }
  this.requestFrame()
 }
 stopCapture(){
  clearInterval(this.pump)
  // Close queued VideoFrames and release WASM buffers before terminating.
  const source=this.source
  if(this.captureMode==='worker'&&source){
   const kill=setTimeout(()=>source.terminate(),500)
   source.onmessage=({data})=>{
    data.bitmap?.close()
    if(data.stopped){clearTimeout(kill);source.terminate()}
   }
   try{source.postMessage({stop:true})}catch{clearTimeout(kill);source.terminate()}
  }else source?.terminate?.()
  this.source?.stop?.()
  this.source=null
  ++this.grant
 }
 fallback(){
  if(this.closed)return
  if(this.track.readyState==='ended'||this.captureMode==='video'){
   this.fail('Kamera akışı kesildi. Tekrar açmayı dene.')
   return
  }
  this.stopCapture()
  this.info('Kamera tekrar bağlanıyor…')
  this.latest=performance.now()
  this.startCapture(this.captureMode==='worker'?'processor':'video')
 }
 requestFrame(){
  if(this.closed||!this.ready||this.busy||!this.source)return
  const permit={id:++this.grant,cap:this.cap,zoom:this.zoom,hybrid:this.hybrid}
  if(this.captureMode==='worker')this.source.postMessage(permit)
  else this.source.request(permit)
 }
 forward({id,ts,bitmap,pipeline}){
  if(this.closed||!this.ready||this.busy||id!==this.grant){bitmap.close();return}
  const now=performance.now()
  ts=Math.min(ts,now)
  if(!Number.isFinite(ts)||now-ts>180||ts-this.lastSent<=2){
   bitmap.close();this.requestFrame();return
  }
  this.lastSent=ts;this.busy=true;this.inflightPipeline=pipeline
  try{this.worker.postMessage({type:'frame',bitmap,ts},[bitmap])}
  catch{bitmap.close();this.retry()}
 }
 setup(){
  this.ready=false; this.busy=false;this.latest=performance.now();this.lastSent=-Infinity;
  this.frames=0;this.slow=0;this.quick=0;this.expired=0;
  const worker=this.worker=new Worker('/worker.js',{type:'module'});
  worker.onmessage=({data})=>{
   if(worker!==this.worker||this.closed)return;
   if(data.type==='ready'){
    this.ready=true;this.backend=data.delegate;this.withBody=data.body;this.latest=performance.now();
    if(this.pose&&!this.withBody)return this.fail('Gövde modeli açılamadı. Ayarlardan gövde takibini kapatıp yeniden dene.');
    this.requestFrame()
   }else if(data.type==='result'){
    this.busy=false;this.latest=performance.now();
    // Reduce transfer cost on slow machines without deferring the next frame.
    // No usable results from a GPU (including a software GPU). Use the
    // existing safe retry path once. It drops any preceding authorization.
    this.expired=this.latest-data.ts>=260&&data.ms>=200?this.expired+1:0
    if(!this.cpu&&this.backend==='GPU'&&this.expired>=4){
     this.inflightPipeline=null
     this.retry()
     return
    }
    if(++this.frames>3){
     const delay=this.latest-data.ts
     this.slow=Math.max(0,this.slow+(delay>90?1:-1))
     this.quick=delay<55?this.quick+1:0
     if(this.slow>=4){this.cap=this.minCap;this.slow=0;this.quick=0}
     if(this.quick>=100){this.cap=this.maxCap;this.quick=0}
    }
    data.pipeline=this.inflightPipeline
    if(data.pipeline)data.pipeline.delegate=this.backend
    this.inflightPipeline=null
    this.requestFrame()
    this.onResult(data,this)
   }else if(data.type==='error')this.retry()
  }
  worker.onerror=()=>{if(worker===this.worker)this.retry()};
  const base=location.origin;
  worker.postMessage({type:'init',cpu:this.cpu,wasmBase:base+'/wasm',model:base+'/models/hand_landmarker.task',poseModel:this.pose?base+'/models/pose_landmarker_lite.task':undefined})
 }
 retry(reason){
  if(this.closed)return;
  if(this.cpu){this.fail(reason||'Görüntü işlenemedi. Edge veya Chrome’da grafik hızlandırmayı ve WebGL desteğini kontrol et.');return}
  this.cpu=true;this.worker.terminate();
  this.info('CPU ile yeniden deneniyor…');this.setup()
 }
 fail(text){if(!this.closed)this.onError(text)}
 stop(){
  this.closed=true;this.ready=false;
  this.stopCapture();clearInterval(this.monitor);this.worker?.terminate();
  for(const track of this.stream?.getTracks()||[]) {track.onended=null;track.stop()}
  if(this.video?.srcObject===this.stream && this.video)this.video.srcObject=null;
 }
}
/**
 * Maps a camera or tracking error to a localized user-facing message.
 * @param {Error & {name?: string}} error - Error thrown while starting tracking.
 * @returns {string}
 */
export function explain(error){
 return ({
 NotAllowedError:'Kameraya erişim engellendi. Tarayıcıdaki kamera iznini ve Windows Ayarlar → Gizlilik ve güvenlik → Kamera → Masaüstü uygulamaları seçeneğini kontrol et.',
 NotFoundError:'Kamera bulunamadı. USB bağlantısını kontrol et veya Ayarlar’dan başka bir kamera seç.',
 NotReadableError:'Kamera görüntü vermiyor. Teams veya diğer kamera uygulamalarını kapatıp tekrar dene.',
 OverconstrainedError:'Seçili kamera kullanılamıyor. Ayarlardan varsayılan kamerayı seç.',
 AbortError:'Kamera başlatılamadı. USB bağlantısını kontrol edip yeniden dene.'
 })[error.name]||error.message||'Kamera başlatılamadı.'
}
