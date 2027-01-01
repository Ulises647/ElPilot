import {cameraPicker,savedCamera,rememberCamera} from './camera-picker.mjs'
import {installDock} from './mode-dock.mjs'
import {interactive} from './interactive.mjs'
import {openDocument} from './readers/index.mjs'
import {Bridge,operatorPaused} from './bridge.mjs'
import {Tracker} from './tracking.mjs'
import {SignController,ACTIONS,DEFAULTS} from './signs/index.mjs'
import {ReaderHands} from './reader-hands.mjs'
import {readerControls,labels} from './reader-controls.mjs'
import {installIcons,art} from './art.mjs'
import {languages} from './languages.mjs'
import {pageJump} from './page-jump.mjs'

const $=id=>document.getElementById(id)
const all=selector=>document.querySelectorAll(selector)
const host=window.chrome?.webview
const store=(key,value)=>{
 try{
  if(value===undefined)return JSON.parse(localStorage.getItem('ep15.'+key))
  if(value===null)localStorage.removeItem('ep15.'+key)
  else localStorage.setItem('ep15.'+key,JSON.stringify(value))
  return true
 }catch{return null}
}
let language=store('language')
if(!Object.hasOwn(languages,language))language='en'
let t=languages[language], tracker=null, starting=false, reader=null, job=null
let filename='',step=1,level=100,transition=false,focus=false,feedbackTimer,issue=''
let cameraMsg='manual',detail='',lastFrame=-Infinity,lastNotice='',fps=0,frames=0
const standard=new ReaderHands(),saved=store('poses'),signs=new SignController({custom:saved})
const tools=readerControls($('stage'),$('gestures'))
$('remember').checked=!!saved
$('mode').checked=store('sign')===true
const bridge=new Bridge(s=>{
 if(operatorPaused(s))stop()
},()=>{stop();showError('lost');for(const button of all('[data-panel]'))button.disabled=true})
const local=!!bridge.token
if(local)bridge.start()
function showError(code=''){
 issue=Object.hasOwn(t,code)?code:(code?'invalidDocument':'')
 $('alert').hidden=!issue
 $('alert').querySelector('span').textContent=t[issue]||''
}
$('alert').querySelector('button').onclick=()=>showError()
function indicate(key,amount=0,target=''){
 cameraMsg=key;detail=target
 const msg=t[key]+(target?' · '+t[target]:'')
 if($('cameraStatus').textContent!==msg){
  $('cameraStatus').textContent=msg
  $('focusStatus').querySelector('span').textContent=msg
 }
 $('progress').style.width=(100*amount)+'%'
}
function cameraUI(){
 const active=!!tracker
 $('led').classList.toggle('on',active)
 $('cameraText').textContent=active?t.stop:t.start
 $('camera').classList.toggle('active',active)
 $('shade').hidden=active
 $('feed').hidden=!active
 $('lines').hidden=!active
 $('fps').hidden=!active||starting
 $('focusStatus').hidden=!focus||!active
 $('record').disabled=!active||starting

}
function guide(){
 const isSign=$('mode').checked, custom=signs.custom
 $('personal').hidden=!isSign
 $('guide').replaceChildren()
 if(isSign){
  const palm=new Image();palm.src='signs/palm.svg';palm.alt='';$('guide').append(palm)
 }
 $('guide').append(isSign?t.signHint:t.normalHint)
 $('gestures').replaceChildren()
 const sel=$('target').value
 $('target').replaceChildren()
 for(const a of ACTIONS){
  const el=document.createElement('div')
  el.className='pose';el.id='pose-'+a
  const icon=document.createElement('b')
  if(isSign&&custom[a]) icon.textContent='✓'
  else if(!isSign&&a.startsWith('zoom'))icon.textContent=a==='zoomIn'?'← →':'→ ←'
  else if(!isSign){
   const img=new Image()
   img.src='signs/palm.svg';img.alt=''
   icon.className='sweepHint'
   icon.append(img,a==='next'?'←':'→')
  }
  else {
   const img=new Image();img.src='signs/'+DEFAULTS[a]+'.svg';img.alt='';icon.append(img)
  }
  const caption=document.createElement('span')
  caption.textContent=t[a]+(isSign&&custom[a]?' · '+t.custom:'')
  el.append(icon,caption)
  $('gestures').append(el)
  $('target').append(new Option(t[a],a,false,a===sel))
 }
 tools.build(t,!!reader?.rotate,isSign)
}
// The page and zoom buttons show a value, so their names hold it as well as the action.
function nameValues(){
 for(const id of ['pages','scale'])$(id).setAttribute('aria-label',t[$(id).dataset.hint]+', '+$(id).textContent)
}
function translate(){
 t={...languages[language],...labels(language)}
 document.documentElement.lang=language==='zh'?'zh-Hans':language
 document.title='Handestro · '+t.documents
 $('language').value=language
 for(const e of all('[data-label]')) e.textContent=t[e.dataset.label]
 for(const e of all('[data-hint]')){
  const text=e.id==='full'&&focus?t.exit:t[e.dataset.hint]
  e.title=text;e.setAttribute('aria-label',text)
 }
 showError(issue);cameraUI();picker.paint();guide();indicate(cameraMsg,0,detail)
 jump.refresh()
 reader?.refreshTextLabels?.()
 if(!filename)demo()
 else nameValues()
}
$('language').disabled=false
$('language').onchange=e=>{language=e.target.value;store('language',language);translate()}
function resetGestures(keepPause=false){
 standard.reset(keepPause);signs.reset();tools.draw({});lastNotice=''
 for(const el of all('.pose.active'))el.classList.remove('active')
 indicate(!tracker?'manual':starting?'waiting':$('mode').checked?'idle':standard.paused?'paused':'ready')
}
function savePoses(){
 if(!store('poses',$('remember').checked?signs.custom:null))showError('storage')
}
$('mode').onchange=()=>{
 store('sign',$('mode').checked);guide();resetGestures()
 if(!$('mode').checked){$('customPanel').hidden=true;$('customize').setAttribute('aria-expanded','false')}
}
$('customize').onclick=()=>{
 $('customPanel').hidden=!$('customPanel').hidden
 $('customize').setAttribute('aria-expanded',String(!$('customPanel').hidden))
 if(!$('customPanel').hidden)$('customPanel').scrollIntoView({block:'nearest'})
 else resetGestures()
}
$('reset').onclick=()=>{signs.clear();savePoses();resetGestures();guide()}
$('remember').onchange=savePoses
$('record').onclick=()=>{
 if(!tracker||starting||!$('mode').checked)return
 signs.record($('target').value)
 indicate('recording',0,$('target').value)
 $('monitor').scrollIntoView({block:'nearest'})
}
const jump=pageJump({
 button:$('pages'),form:$('jumpForm'),input:$('jumpInput'),cancel:$('jumpCancel'),error:$('jumpError'),
 invalid:total=>t.jumpInvalid.replace('{total}',total),
 go:async page=>{
  if(!$('busy').hidden)return
  if(reader)await reader.goTo?.(page)
  else if(!filename){step=page;demo()}
 }
})
function update({page,total,zoomLevel}){
 $('pages').textContent=total?page+' / '+total:'HTML'
 jump.update(page,total,(!filename||!!reader?.goTo)&&$('busy').hidden)
 $('scale').textContent=zoomLevel+'%'
 nameValues()
 const limits={previous:!!total&&page<=1,next:!!total&&page>=total,zoomIn:zoomLevel>=300,zoomOut:zoomLevel<=50}
 all('[data-action]').forEach(el=>el.disabled=limits[el.dataset.action])
}
function demo(){
 $('mount').hidden=true;$('demo').hidden=false
 $('filename').textContent=t.demo
 $('close').hidden=true
 $('heading').textContent=t['h'+step]
 $('description').textContent=t['d'+step]
 $('number').textContent='0'+step+' / 03'
 $('art').innerHTML=art(step)
 $('demo').style.width=level===100?'':'min('+(level*.92)+'%,'+(level*1.41)+'cqh)'
 update({page:step,total:3,zoomLevel:level})
}
function closeFile(){
 jump.reset()
 job?.abort();job=null;reader?.destroy();reader=null
 filename='';step=1;level=100;$('play').hidden=true
 $('mount').replaceChildren();$('busy').hidden=true
 resetGestures(true);showError();demo();guide()
}
async function load(file,live=false){
 if(!file)return
 closeFile()
 const controller=job=new AbortController()
 filename=file.name
 $('filename').textContent=filename
 $('mount').hidden=false;$('demo').hidden=true;$('close').hidden=false;$('busy').hidden=false
 jump.update(0,0,false)
 try{
  const r=await (live?interactive:openDocument)(file,$('mount'),{onStop:stop,labels:()=>t,
   signal:controller.signal,onChange:s=>{if(job===controller)update(s)},
   onError:key=>{if(job===controller)showError(key)}
  })
  if(job!==controller){r.destroy();return}
  reader=r;$('play').hidden=!live;$('busy').hidden=true;update(reader);guide()
  $('stage').focus({preventScroll:true})
 }catch(e){
  if(job!==controller)return
  closeFile();showError(e.message||'invalidDocument')
 }
}
$('interactive').hidden=!local
$('interactive').onclick=()=>$('htmlFile').click()
$('htmlFile').onchange=e=>{
 const file=e.target.files[0];e.target.value=''
 if(file&&confirm(t.warning))load(file,true)
}
$('play').onclick=()=>reader?.play?.()
$('open').onclick=()=>$('file').click()
$('close').onclick=()=>{
 closeFile()
 $('open').focus({preventScroll:true})
}
$('file').onchange=e=>{load(e.target.files[0]);e.target.value=''}
addEventListener('dragover',e=>{e.preventDefault();$('drop').hidden=false})
addEventListener('dragleave',e=>{if(!e.relatedTarget)$('drop').hidden=true})
addEventListener('drop',e=>{
 e.preventDefault();$('drop').hidden=true
 if(e.dataTransfer.files.length===1)load(e.dataTransfer.files[0]);else showError('drop')
})
async function action(a,motion=false){
 if(!$('busy').hidden)return
 if(motion&&t[a]){
  clearTimeout(feedbackTimer)
  $('feedback').textContent=t[a];$('feedback').hidden=false
  feedbackTimer=setTimeout(()=>$('feedback').hidden=true,760)
 }
 const delta=a==='zoomIn'?1:a==='zoomOut'?-1:0
 if(reader){
  const active=reader
  if(delta)await active.zoom(delta)
  else if(a==='fit'){
   await active.resetZoom()
  }else if(['next','previous','home','end'].includes(a))await active[a]()
  return
 }
 if(a==='home')step=1
 if(a==='end')step=3
 if(a==='next'||a==='previous')step=Math.min(3,Math.max(1,step+(a==='next'?1:-1)))
 level=a==='fit'?100:Math.max(50,Math.min(300,level+delta*10))
 demo()
}
all('[data-action]').forEach(el=>el.onclick=()=>action(el.dataset.action))
$('scale').onclick=()=>action('fit')
function setFocus(active){
 focus=active
 document.body.classList.toggle('focus',active)
 $('full').setAttribute('aria-pressed',String(active))
 $('full').title=active?t.exit:t.full
 $('full').setAttribute('aria-label',$('full').title)
 cameraUI()
}
async function fullscreen(active){
 if(host){host.postMessage(active?'full-on':'full-off');setFocus(active);return}
 setFocus(active)
 try{
  if(active)await document.documentElement.requestFullscreen()
  else if(document.fullscreenElement)await document.exitFullscreen()
 }catch{} // The in-window focus view still works without fullscreen privileges.
}
$('full').onclick=()=>fullscreen(!focus)
document.addEventListener('fullscreenchange',()=>setFocus(!!document.fullscreenElement))
addEventListener('keydown',e=>{
 if(e.defaultPrevented)return
 if(e.key==='F8'){stop();e.preventDefault();return}
 if(e.key==='Escape'&&focus){fullscreen(false);return}
 if(e.ctrlKey||e.altKey||e.metaKey||e.target.closest?.('select,input:not([type=checkbox]),textarea'))return
 const cmd={ArrowLeft:'previous',ArrowRight:'next',PageUp:'previous',PageDown:'next',Home:'home',End:'end','+':'zoomIn','=':'zoomIn','-':'zoomOut','0':'fit'}[e.key]
 if(cmd){e.preventDefault();action(cmd)}
})
const ctx=$('lines').getContext('2d')
function overlay(hands,ratio){
 const canvas=ctx.canvas
 if(canvas.height!==Math.round(640/ratio))canvas.height=Math.round(640/ratio)
 ctx.clearRect(0,0,640,canvas.height)
 const draw=p=>[640*p[0],canvas.height*p[1]]
 ctx.lineWidth=3;ctx.strokeStyle='#bcfda3';ctx.fillStyle='white'
 for(const hand of hands){
  for(const path of [[0,1,2,3,4],[0,5,6,7,8],[5,9,10,11,12],[9,13,14,15,16],[13,17,18,19,20],[17,0]]){
   ctx.beginPath()
   for(const i of path)ctx.lineTo(...draw(hand.lm[i]))
   ctx.stroke()
  }
  for(const p of hand.lm){ctx.beginPath();ctx.arc(...draw(p),4,0,Math.PI*2);ctx.fill()}
 }
}
function onFrame(data,source){
 if(tracker!==source)return
 if(starting){starting=false;cameraUI()}
 const now=performance.now()
 if(now-data.ts>260||document.hidden||$('gestureDialog')?.open){resetGestures(true);overlay([],16/9);return}
 if(now-lastFrame>250)resetGestures(true)
 lastFrame=now
 frames++
 if(now-fps>=1000){$('fps').textContent=Math.round(frames*1000/(now-fps))+' fps';frames=0;fps=now}
 const ratio=data.w/data.h
 overlay(data.hands,ratio)
 if(!$('busy').hidden)return
 const state=$('mode').checked?signs.update(data.hands,data.ts,ratio):
  standard.update(data.hands,data.ts,ratio,!!reader?.rotate)
 if(state.powerOff){stop();return}
 if(!$('mode').checked)tools.draw(state,reader)
 indicate(state.error||state.state,state.progress,state.target)
 for(const a of ACTIONS)$('pose-'+a).classList.toggle('active',a===state.target||a===state.action)
 if(state.state==='saved'&&lastNotice!=='saved'){savePoses();guide()}
 lastNotice=state.state
 if(state.action)action(state.action,true)
}
function stop(){
 const old=tracker;tracker=null;old?.stop()
 starting=false;lastFrame=-Infinity;resetGestures();cameraUI()
 $('fps').textContent=''
 picker.paint()
 host?.postMessage('waiting')
}
const picker=cameraPicker({
 select:$('device'),button:$('refreshDevices'),hint:$('deviceHint'),copy:()=>t,initial:savedCamera(),
 activeId:()=>tracker?.stream?.getVideoTracks()[0]?.getSettings?.().deviceId||'',
 onLost:()=>{stop();showError('cameraMissing')},
 onSelect:id=>{
  rememberCamera(id)
  if(tracker)void start(id)
  else if(issue.startsWith('camera'))showError()
 }
})
async function start(device=picker.value){
 stop();showError()
 const fail=(code='cameraError')=>{
  if(tracker!==active)return
  stop();showError(code);void picker.refresh()
 }
 const active=tracker=new Tracker(onFrame,()=>fail(active.track?.readyState==='ended'?'cameraMissing':'cameraError'),()=>{})
 starting=true;fps=performance.now();frames=0;cameraUI();indicate('waiting')
 try{
  await active.start($('feed'),{device,resolution:'hd',pipeline:'hybrid',processor:'auto'},false)
  if(tracker!==active)return
  host?.postMessage('scene')
  void picker.refresh()
  cameraUI()
 }catch(e){
  fail(({MissingHandModel:'modelMissing',NotAllowedError:'cameraDenied',NotFoundError:'cameraMissing',OverconstrainedError:'cameraMissing',NotReadableError:'cameraBusy'})[e?.name]||'cameraError')
 }
}
$('camera').onclick=()=>tracker?stop():start()
$('stop').onclick=stop
document.addEventListener('visibilitychange',()=>{if(document.hidden)stop()})
host?.addEventListener('message',e=>{if(['camera-off','pause'].includes(e.data))stop()})
async function changePanel(panel){
 if(transition||!local||((reader||!$('busy').hidden)&&!confirm(t.switchPanel)))return
 try{sessionStorage.setItem('panel',panel)}catch{showError('storage');return}
 transition=true
 stop();closeFile()
 await bridge.call('pause')
 location.reload()
}
addEventListener('pagehide',()=>{
 stop();job?.abort()
 if(local&&!transition)bridge.detach()
})
addEventListener('pageshow',e=>{if(e.persisted)location.reload()})
installIcons();translate()
installDock({changePanel,local,signs})
