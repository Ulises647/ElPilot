// Coordinates for navigation always increase towards the presenter's RIGHT.
// MediaPipe sees an unmirrored camera. inspectHand already mirrors the palm.
// Anatomy is used to keep tracks separate, never to select a direction.
/**
 * Maximum gap in milliseconds bridged across an edge-on hand turn during a swipe.
 * @type {number}
 */
export const swipeGapMs=245
/**
 * Checks whether a command string is a horizontal swipe direction.
 * @param {string} k - Command name to check.
 * @returns {k is 'next' | 'prev'}
 */
export const isSwipe=k=>k==='next'||k==='prev'
const command=dx=>dx<0?'next':'prev'
const bases=[5,9,13,17]
const middle=xs=>{const a=xs.slice().sort((a,b)=>a-b);return (a[1]+a[2])/2}

/**
 * Extracts normalized horizontal swipe features for a single hand frame.
 * Coordinates increase toward the presenter's right (mirrored X scaled by aspect ratio).
 * @param {import('./types.mjs').DetectedHand | undefined} h - Unmirrored MediaPipe hand.
 * @param {import('./types.mjs').HandInspection | null} a - Output of `inspectHand()` (mirrored X/palmX).
 * @param {number} t - Frame timestamp in milliseconds on the `performance.now()` clock.
 * @param {number} aspect - Viewport width/height aspect ratio.
 * @returns {Object | null} Normalized observation, or `null` if the hand is invalid or low-confidence.
 */
export function observe(h,a,t,aspect){
 if(!a||!h||!Number.isFinite(h.score)||h.score<.60||h.score>1||a.side==='any')return null
 const p=h.lm
 const x=i=>(p[i][0]-p[0][0])*aspect/a.size,y=i=>(p[i][1]-p[0][1])/a.size
 const side=a.side==='Right'?1:-1
 const face=-side*(x(5)*y(17)-y(5)*x(17))
 const extended=bases.filter(i=>Math.hypot(x(i+3),y(i+3))>1.28*Math.hypot(x(i),y(i))).length
 const free=!a.folded&&!a.tilt&&!a.aim&&!a.v&&a.gap>=.32&&a.middleGap>=.36
 const ready=free&&extended>=3
 let fingers=null,screen=null
 if(ready){
  const dx=bases.map(i=>x(i)-x(i+3)),dy=bases.map(i=>y(i+3)-y(i))
  if(dx.filter((v,i)=>Math.hypot(v,dy[i])>.43).length>=3){
   screen={dx,dy,bend:middle(dx),tip:middle(bases.map(i=>-x(i+3)))}
   // Preserve the learned TCN input convention, independent of navigation.
   fingers={dx:dx.map(v=>-side*v),dy,bend:-side*screen.bend,tip:-side*screen.tip}
  }
 }
 return {side:a.side,x:(a.palmX-.5)*aspect,y:a.palmY,s:a.size,t,aspect,
   wrist:(.5-p[0][0])*aspect,wy:p[0][1],face,extended,fingers,screen,ready,
   tip:middle(bases.map(i=>(.5-p[i+3][0])*aspect)),
   blocked:a.folded||!!a.tilt||a.gap<.28||a.middleGap<.30,
   front:ready&&face>.22&&y(9)<-.34,edge:free&&extended>=2&&Math.abs(face)<.21}
}

// The wrist and the palm centre move together on a real sweep. Combining them
// reduces the apparent horizontal movement of the knuckles during a hand flip.
const anchor=q=>.6*q.x+.4*q.wrist
function palmStroke(track){
 const end=track.at(-1)
 if(!end.ready||end.y>.71)return null
 const n=track.length
 for(let i=n-3;i>=0;i--){
  const a=track[i],dt=end.t-a.t
  if(dt>540)break
  if(!a.ready||dt<72)continue
  const dx=anchor(end)-anchor(a),d=Math.sign(dx),travel=Math.abs(dx)
  const size=(a.s+end.s)*.5,k=a.aspect
  const minimum=Math.max(.103*k,Math.min(.15*k,2.23*size))
  if(travel<minimum||travel*1000/dt<.43*k||travel>Math.max(9*size,.55*k)||
     (end.wrist-a.wrist)*d<.57*travel||Math.abs(end.y-a.y)>.68*travel)continue
  let reverse=0,maxStep=0,peakY=0,valid=true
  for(let j=i+1;j<n;j++){
   const u=track[j-1],v=track[j]
   const step=d*(anchor(v)-anchor(u)),gap=v.t-u.t
   // A brief edge-on occlusion may hide the middle of a wrist turn.
   // Do not join unrelated stationary positions across a gap.
   const turn=gap>155&&gap<=swipeGapMs&&u.face*v.face<-.03&&j>i+1&&j<n-1
   if(gap>155&&!turn||v.s/a.s<.50||v.s/a.s>1.85||
      Math.abs(step)>Math.max(.205*k,2.45*size)&&!turn){valid=false;break}
   if(!turn)maxStep=Math.max(maxStep,step)
   reverse+=Math.max(0,-step)
   peakY=Math.max(peakY,Math.abs(v.y-a.y))
  }
  if(!valid||maxStep>.72*travel||reverse>.20*travel||peakY>.72*travel)continue
  return {dx,kind:'palm',durationMs:Math.round(dt)}
 }
 return null
}

// With a stationary palm, compare each fingertip to its own knuckle.
// A compact slap can also turn the whole wrist, briefly hiding the fingers.
function fingerStroke(track){
 const end=track.at(-1),pre=track.at(-2),n=track.length
 const f=end.screen,p=pre.screen
 if(end.y>.71||!f||!p||end.t-pre.t>150||Math.abs(f.bend)<.26)return null
 for(let i=n-4;i>=0;i--){
  const a=track[i],b=track[i+1],dt=end.t-a.t,start=a.screen
  if(dt>440)break
  if(dt<72||!start||!b.screen||b.t-a.t>150)continue
  const deltas=f.dx.map((x,j)=>x-start.dx[j])
  const dx=middle(deltas),d=Math.sign(dx),travel=Math.abs(dx)
  const turned=end.face*a.face<-.035&&pre.face*b.face<-.02
  if(travel<.55||travel>2.1||travel*1000/dt<1.45||
     d*f.bend<.26||d*start.bend>.21||d*(f.tip-start.tip)<.31||
     d*(p.bend-start.bend)<.49*travel||d*(b.screen.bend-start.bend)>.50*travel)continue
  // A counter-flick while the entire arm is sweeping must not win.
  // With no palm turn, an oblique hand can mimic a small finger flick
  // while being raised to talk. Require a clear lateral finish.
  if(!turned&&((end.extended<4&&travel<.67)||
    (Math.abs(end.face)<.19&&Math.abs(a.face)<.29&&travel<.78)||
    (Math.abs(f.bend)<.43&&travel<.91)))continue
  if((!turned&&Math.abs(end.y-a.y)>.27*a.s)||Math.abs(end.y-a.y)>.67*a.s||d*(end.wrist-a.wrist)<-.32*a.s||Math.abs(end.wy-a.wy)>.67*a.s)continue
  const moving=deltas.filter((v,j)=>d*v>=Math.max(.33,.52*travel)&&
    d*(p.dx[j]-start.dx[j])>.32*Math.abs(v)&&
    Math.abs(f.dy[j]-start.dy[j])<.92*Math.abs(v)+.06)
  if(moving.length<3)continue
  let valid=true,reverse=0,previous=start
  for(let j=i+1;j<n;j++){
   const q=track[j],gap=q.t-track[j-1].t
   if((!q.screen||gap>150)&&!turned||gap>swipeGapMs||
      q.s/a.s<.52||q.s/a.s>1.67||Math.abs(q.wrist-a.wrist)>1.28*a.s||
      Math.abs(q.wy-a.wy)>.71*a.s){valid=false;break}
   if(!q.screen)continue
   reverse+=Math.max(0,d*(previous.bend-q.screen.bend))
   previous=q.screen
  }
  if(valid&&reverse<.24*travel)return {dx,kind:'fingers',durationMs:Math.round(dt)}
 }
 return null
}

// A fast turn can vanish edge-on, or briefly get the wrong handedness.
// Do not turn on an extrapolated trajectory. Require two strong samples at
// BOTH ends with the same anatomical label, an aligned wrist and multiple
// fingers, and observed motion beyond any single discontinuity.
function recoveredStroke(samples,flick){
 const n=samples.length,end=samples[n-1],pre=samples[n-2]
 if(n<4||end.y>.71||!end?.screen||!pre?.screen||pre.side!==end.side||end.t-pre.t>105)return null
 const k=end.aspect
 for(let i=n-4;i>=0;i--){
  const a=samples[i],b=samples[i+1],dt=end.t-a.t
  if(dt>575)break
  if(dt<100||!a.screen||!b.screen||a.side!==end.side||b.side!==end.side||b.t-a.t>105)continue
  const dx=end.x-a.x,d=Math.sign(dx),x=Math.abs(dx),s=(end.s+a.s)*.5
  const wrist=d*(end.wrist-a.wrist),tip=d*(end.tip-a.tip)
  if(x<.062*k||x>.46*k||tip<.10*k||Math.abs(end.y-a.y)>.48*x||
      Math.abs(end.wy-a.wy)>.62*x||end.s/a.s<.55||end.s/a.s>1.76)continue
  const sweep=x>=Math.max(.12*k,Math.min(.155*k,2.36*s))&&wrist>.58*x&&tip>.68*x
  const roll=flick&&a.face*end.face<-.085&&b.face*pre.face<-.065&&
    tip>Math.max(.123*k,1.85*s)&&tip>1.45*x&&wrist>-.24*s&&
    d*(end.screen.bend-a.screen.bend)>.91
  if(!(sweep||roll)||Math.max(x,tip)*1000/dt<.44*k)continue
  const axis=q=>roll ? .55*q.x+.45*q.tip : anchor(q)
  const length=d*(axis(end)-axis(a))
  let top=0,back=0,skip=0,good=0,prev=a,peak=0,invalid=false
  let maxWristStep=0
  for(let j=i+1;j<n;j++){
   const q=samples[j]
   // An incorrect side can be skipped, never counted as evidence of motion.
   // Explicit grasps and sustained pointing cancel the observation.
   if(q.side!==a.side||(!q.ready&&!(sweep&&q.extended>=1&&q.s>s*.72))){
    if(++skip>2||q.blocked){invalid=true;break}
    continue
   }
   const step=d*(axis(q)-axis(prev)),gap=q.t-prev.t
   if(gap>335||q.s/s<.48||q.s/s>1.78||Math.abs(q.y-a.y)>.64*x||
     (gap<85&&Math.abs(step)>.152*k)){invalid=true;break}
   maxWristStep=Math.max(maxWristStep,d*(q.wrist-prev.wrist))
   if(step>.005*k)good++
   peak=Math.max(peak,d*(axis(q)-axis(a)))
   top=Math.max(top,step);back+=Math.max(0,-step);prev=q
  }
  // At lower frame rates the fingers can point briefly against travel
  // before flipping over. Accept additional wrist evidence in that case.
  const snap=roll&&tip>2.8*s&&wrist>.39*s&&skip>0
  const backed=roll&&wrist-maxWristStep>.02*k&&wrist>.68*s
  if(invalid||back>.16*length||peak>length*1.14||
     (!backed&&(good<2||length-top<(snap ? .011 : .023)*k)))continue
  return {dx,kind:roll?'fingers':'palm',durationMs:Math.round(dt)}
 }
 return null
}

/**
 * Detects horizontal palm and finger swipe gestures for slide navigation.
 */
export class SwipeEngine{
 constructor(){this.reset()}
 reset(){this.lastFire=-Infinity;this.finish=null;this.lastSide=null;this.lastAction=null;this.clear()}
 clear(){this.track=[];this.recent=[];this.last=-Infinity;this.trigger=null;this.gone=null}
 /**
  * Updates swipe state with the latest frame.
  * @param {import('./types.mjs').DetectedHand | undefined} h - Unmirrored MediaPipe hand.
  * @param {import('./types.mjs').HandInspection | null} a - Output of `inspectHand()` (mirrored X/palmX).
  * @param {number} t - Frame timestamp in milliseconds on the `performance.now()` clock.
  * @param {number} [aspect=16/9] - Viewport width/height aspect ratio.
  * @param {{flick?: boolean}} [options] - Swipe detection options.
  * @returns {'next' | 'prev' | null} Triggered slide command, or `null`.
  */
 update(h,a,t,aspect=16/9,{flick=true}={}){
  this.trigger=null
  if(!Number.isFinite(t)||!Number.isFinite(aspect)||aspect<.2||aspect>5||t<=this.last){
   this.clear();return null
  }
  if(t-this.last>230)this.clear()
  this.last=t
  const q=observe(h,a,t,aspect),prev=this.track.at(-1)
  if(!q){
   if(h&&(!a||!Number.isFinite(h.score)||h.score<.45||h.score>1))this.recent=[]
   if(prev&&t-prev.t>swipeGapMs)this.track=[]
   if(h)this.gone=null
   else{
    this.gone??=t
    if(t-this.gone>=130&&t-this.lastFire>360)this.lastSide=null
   }
   return null
  }
  this.gone=null
  if(q.blocked||Math.abs((this.recent.at(-1)?.aspect??aspect)-aspect)>.045)this.recent=[]
  if(!q.ready&&!q.edge)this.track=[]
  if(prev&&(prev.side!==q.side||t-prev.t>swipeGapMs||Math.abs(prev.aspect-aspect)>.045||
            q.s/prev.s<.47||q.s/prev.s>2.12))this.track=[]
  // Share one cooldown between palm and finger paths. A hand being brought
  // back after a stroke must not immediately send the opposite command.
  if(t-this.lastFire<(q.side===this.lastSide?615:480))return null
  this.track=this.track.filter(v=>t-v.t<=540).slice(-70)
  if(q.ready||q.edge)this.track.push(q)
  this.recent=this.recent.filter(v=>t-v.t<=575).slice(-68)
  if(!q.blocked)this.recent.push(q)
  if(!q.ready||t-this.lastFire<(q.side===this.lastSide?730:620))return null
  const hit=(this.track.length>=3&&(palmStroke(this.track)||(flick&&fingerStroke(this.track))))||
   recoveredStroke(this.recent,flick)
  if(!hit)return null
  const action=command(hit.dx)
  const start=this.recent.find(v=>v.t>=t-hit.durationMs-1)
  this.track=[];this.recent=[]
  // A pronounced wrist turn after a pause is a new opposite command even
  // without lowering the hand. Keep the longer guard for ordinary returns.
  const pivot=!this.finish?.arm&&hit.kind==='fingers'&&start?.side===q.side&&start.face*q.face<-.10&&
   Math.abs(start.wrist-q.wrist)<1.1*q.s&&Math.abs(start.tip-q.tip)>1.9*q.s
  if(q.side===this.lastSide&&action!==this.lastAction&&t-this.finish.ended<(pivot?1050:1410))return null
  // Do not repeat a completed sweep when the wrist rolls in place at the
  // landing point. A second full arm sweep remains available immediately.
  if(hit.kind==='fingers'&&this.finish&&this.finish.arm&&q.side===this.lastSide&&
    action===this.lastAction&&t-this.lastFire<1520&&Math.abs(q.x-this.finish.x)<1.25*q.s&&
    Math.abs(q.y-this.finish.y)<.75*q.s&&Math.abs(q.tip-this.finish.tip)<1.2*q.s&&
    Math.abs(q.wrist-this.finish.wrist)<1.4*q.s){
    this.finish.ended=t
    return null
  }
  this.finish={ended:t,x:q.x,y:q.y,wrist:q.wrist,tip:q.tip,arm:hit.kind==='palm'||!!start&&Math.abs(start.wrist-q.wrist)>.09*aspect}
  this.lastFire=t;this.lastSide=q.side;this.lastAction=action
  this.trigger={kind:hit.kind,durationMs:hit.durationMs}
  return action
 }
}
