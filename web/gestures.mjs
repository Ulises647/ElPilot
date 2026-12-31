import {indexGuide} from './pointing.mjs';
import {SwipeEngine,observe} from './swipe.mjs';
// Handestro — adapted from Lipit El hand/gestures, personal, quick, adaptive10
// and precision. No DOM, network access, timers or synthetic OS input here.
// Inputs are unmirrored MediaPipe hands. Outputs use mirrored screen coordinates.
import {IntentFilter,temporalPolicy} from './temporal.mjs';
import {OneEuroCursor as Cursor} from './one-euro.mjs';

const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
const setting = (v, fallback, lo, hi) => Number.isFinite(v) ? clamp(v, lo, hi) : fallback;
const valid = p => Array.isArray(p) && p.length === 21 && p.every(q => q &&
  Number.isFinite(q[0]) && Number.isFinite(q[1]) && Number.isFinite(q[2] ?? 0));
const pointDistance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const palmDistance = (a, b, aspect) => Math.hypot((a.palmX - b.palmX) * aspect, a.palmY - b.palmY);
const defaultZone = {x0:.24, y0:.14, x1:.76, y1:.70};
const distance3 = (p, i, j) => Math.hypot(p[i][0]-p[j][0], p[i][1]-p[j][1], p[i][2]-p[j][2]);

/**
 * Inspects a detected hand and normalizes finger extensions and pinch separations relative to hand size.
 * Where available, world coordinates avoid a false pinch from 2D overlap.
 * @param {import('./types.mjs').DetectedHand} hand - Unmirrored MediaPipe hand.
 * @param {number} [aspect=16/9] - Viewport width/height aspect ratio in `(0, 8)`.
 * @returns {import('./types.mjs').HandInspection | null}
 */
export function inspectHand(hand, aspect = 16/9) {
  if (!valid(hand?.lm) || !(aspect > 0 && aspect < 8)) return null;
  const p = hand.lm;
  const len = (i,j) => Math.hypot((p[i][0]-p[j][0])*aspect,p[i][1]-p[j][1]);
  const size = Math.max(len(0,9), .88*len(5,17));
  if (size < .018 || size > .75 || len(0,9) < .23*size) return null;
  if (p.some(q => q[0]<-.15 || q[0]>1.15 || q[1]<-.15 || q[1]>1.15)) return null;
  const w = hand.world;
  const ws = valid(w) && w.every(q => Number.isFinite(q[2])) ? distance3(w,0,9) : 0;
  const world = ws >= .025 && ws <= .20;
  const L = world ? (i,j)=>distance3(w,i,j) : len;
  const scale = Math.max(L(0,9),.87*L(5,17));
  const gapTo = i => world ? L(4,i)/scale :
    Math.hypot(len(4,i),.48*aspect*((p[4][2]??0)-(p[i][2]??0)))/scale;
  const extension = [5,9,13,17].map(i => L(0,i+3)/Math.max(L(0,i),1e-5));
  const [index, middle, ring, little] = extension;
  const palmX = 1-(p[0][0]+p[5][0]+p[9][0]+p[17][0])/4;
  const palmY = (p[0][1]+p[5][1]+p[9][1]+p[17][1])/4;
  const rawGap = gapTo(8), middleGap = gapTo(12);
  const projectedGap = len(4,8)/size;
  const curled = extension.filter(e => e < 1.30).length;
  const folded = curled===4 && index<1.13 && L(8,5)<.59*scale;
  const fingersDown = ring<1.39 && little<1.39;
  const straightAim = index>1.43 && middle<1.39 && fingersDown;
  const v = index>1.46 && middle>1.46 && fingersDown && len(8,12)>.32*size;
  const open = extension.every(e=>e>1.39) && index>1.49 && middle>1.49 &&
    len(8,20)>.68*size && len(4,9)>.70*size && rawGap>.54 && middleGap>.54;

  // ThumbGate: reject sideways thumbs, bent thumbs and pointing fingers.
  const dy = p[2][1]-p[4][1], dir = Math.sign(dy), reach = len(2,4);
  const far = clamp((.085-size)/.056);
  const down = dir<0 && curled===4;
  const margin = [6,8,10,12,14,16,18,20].map(i=>(p[i][1]-p[4][1])*dir/size);
  const tilt = curled>=3 && Math.max(...extension)<1.44 && reach>.50*size &&
    Math.abs(dy)>(.49-.075*far)*size && Math.abs(dy)>((down?.71:.78)-.06*far)*reach &&
    reach>.85*(len(2,3)+len(3,4)) && (p[3][1]-p[4][1])*dir>.085*size &&
    (p[2][1]-p[3][1])*dir>.08*size && len(4,8)>.39*size && len(4,5)>.27*size &&
    (palmY-p[4][1])*dir>(down?.43:.52)*size && margin[1]>.06 &&
    Math.min(...margin)>-.045 && margin.filter(m=>m>.07).length>=7 ? dir : 0;
  const leftShape=!folded && !tilt && (index>1.08 || L(8,5)>.43*scale) &&
    L(8,12)>.28*scale && L(4,0)>.85*scale;
  // An occluded fingertip can drift in the world fit. Only discount a
  // moderate discrepancy when the image landmarks *also* have usable depth,
  // the two distal segments converge and the other fingers stay clear.
  // Plain 2D overlap (including zero-filled z) never overrides 3D separation.
  let gap=rawGap;
  // Beyond half a palm, only consider a disagreement dominated by the
  // world fit's depth axis. A large planar separation still vetoes contact.
  if(world && rawGap>.20 && rawGap<=.59 && projectedGap<=.18 &&
     (rawGap<=.50 || Math.abs(w[4][2]-w[8][2])>.75*rawGap*scale) &&
     leftShape && fingersDown && middle<1.39 && !v && !open &&
     middleGap>.52 && len(4,12)>.35*size && len(8,12)>.35*size &&
     [0,4,8].every(i=>Number.isFinite(p[i][2]))){
    const depth=i=>(p[i][2]-p[0][2])*aspect/size;
    const dz=Math.abs(depth(4)-depth(8));
    const dot=(p[4][0]-p[3][0])*(p[8][0]-p[7][0])*aspect*aspect+
      (p[4][1]-p[3][1])*(p[8][1]-p[7][1]);
    const thumb=len(3,4),tip=len(7,8);
    if(Math.max(Math.abs(depth(4)),Math.abs(depth(8)))>.04 && dz<.25 &&
       Math.min(thumb,tip)>.06*size && dot<-.10*thumb*tip &&
       len(3,7)>Math.max(.26,1.75*projectedGap)*size){
      // Use the existing image-space z weight and retain a penalty for
      // disagreement with the world estimate. No acceptance limit changes.
      gap=Math.min(rawGap,Math.hypot(projectedGap,.48*dz,.25*rawGap));
    }
  }
  // A soft point may be curled enough to resemble a fist by tip
  // distance alone. Keep thumb contacts, V, and an open palm separate.
  // A rolled pointing hand can put its thumb at the top of the image.
  // In that case two projecting index joints distinguish it from a thumb
  // command, whose index folds in with the other three fingers.
  const guide=!v&&!open&&fingersDown&&middle<1.39&&gap>.46&&
    projectedGap>.23&&middleGap>.35&&len(8,12)>.27*size ?
    indexGuide(p,aspect,size,index):null;
  return {
    x:guide?.x??(1-p[8][0]), y:guide?.y??p[8][1], guide,
    palmX,palmY,size,gap,middleGap,far,
    rawGap,projectedGap,contactAdjusted:gap<rawGap,
    aim:straightAim||!!guide, v, open, folded:folded&&!guide, tilt:guide?0:tilt,leftShape,
    rightShape:index>1.40 && fingersDown && middle>1.04 &&
      L(12,9)>.30*scale && L(8,12)>.40*scale,
    // The bundled worker already reports anatomical labels on raw frames.
    side:['Left','Right'].includes(hand.handed)?hand.handed:'any'
  };
}

// Only for open-hand navigation. An idle hand hanging below the active
// region is not a zoom partner. During a roll MediaPipe may return the same
// wrist twice. If two separate hands are up, never collapse them to one.
/**
 * Filters a pair of hands for open-hand navigation, ignoring an idle lower hand
 * or duplicate detections of the same wrist.
 * @param {import('./types.mjs').DetectedHand[]} raw - Unmirrored MediaPipe hands.
 * @param {number} k - Viewport width/height aspect ratio.
 * @returns {import('./types.mjs').DetectedHand[]}
 */
export function navigationHands(raw,k){
 if(!Array.isArray(raw)||raw.length!==2)return raw
 const [a,b]=raw.map(h=>inspectHand(h,k))
 if(!a||!b||!raw.every(h=>h.score>=.55&&h.score<=1))return raw
 const upper=a.palmY<b.palmY?0:1
 const high=upper?b:a,low=upper?a:b
 if(low.palmY>.69&&high.palmY<.40&&low.palmY-high.palmY>.39&&
    raw[1-upper].lm[12][1]>low.palmY&&high.gap>.44&&high.middleGap>.46&&
    !high.aim&&!high.v&&!high.folded&&!high.tilt)return [raw[upper]]
 const same=[0,5,9,17,8,12].every(i=>{
   const p=raw[0].lm[i],q=raw[1].lm[i]
   return Math.hypot((p[0]-q[0])*k,p[1]-q[1])<(i===0 ? .32 : 1.00)*Math.min(a.size,b.size)
 })
 if(same&&observe(raw[0],a,0,k)?.ready&&observe(raw[1],b,0,k)?.ready)return [raw[raw[0].score>=raw[1].score?0:1]]
 return raw
}

/**
 * Normalizes the dwell-click delay in milliseconds to one of the supported values.
 * @param {number} value - Requested delay in milliseconds.
 * @returns {1200 | 1800 | 2400}
 */
export const dwellDelay=value=>[1200,1800,2400].includes(value)?value:1200;

/**
 * Stateful gesture recognizer converting unmirrored hand frames into mirrored cursor and bridge command events.
 */
export class GestureEngine {
  constructor(){this.filter=new IntentFilter(); this.reset();}
  /**
   * Resets all tracking state, releasing an active drag if needed.
   * @returns {import('./types.mjs').CommandEvent[]} Any synthetic release events (e.g. `{ type: 'up' }`).
   */
  reset() {
    const events = this.press?.drag ? [{type:'up'}] : [];
    this.cursor = new Cursor();
    this.mode=null;
    this.lastT=-Infinity;
    this.swipe=new SwipeEngine();
    this.pauseHeld=false;
    this.thumbLatched=false;this.thumbRest=null;
    this.clearTrack();
    return events;
  }
  clearTrack() {
    this.thumbPose=null;
    this.filter.reset();
    this.profiled=null;
    this.owner=null;
    this.swipe.clear();
    this.dwell=null;this.clickedAt=null;
    this.palm=null;
    this.scroll=null;
    this.press=null;
    this.double=null;
    this.aimSince=null;
    this.rightReady=-Infinity;
    this.trail=[];
    this.cursor.t=-Infinity;
  }
  /**
   * Processes one frame of unmirrored hand detections and returns the cursor state and emitted commands.
   * @param {import('./types.mjs').DetectedHand[]} hands - Unmirrored MediaPipe hands for this frame.
   * @param {number} t - Frame timestamp in milliseconds on the `performance.now()` clock.
   * @param {Object} [options] - Gesture configuration options.
   * @param {'desktop' | 'slides'} [options.mode='desktop'] - Active control mode.
   * @param {number} [options.aspect=16/9] - Viewport width/height aspect ratio.
   * @param {'Left' | 'Right' | 'any'} [options.hand] - Preferred anatomical hand in desktop mode.
   * @param {boolean} [options.thumbSlides] - Allow thumb up/down navigation in slides mode.
   * @param {{x0: number, y0: number, x1: number, y1: number}} [options.zone] - Active mirrored pointing zone in `[0, 1]`.
   * @param {number} [options.smoothing=0.47] - Cursor smoothing factor in `[0, 1]`.
   * @param {number} [options.pinch=0.32] - Pinch threshold relative to hand size in `[0.20, 0.45]`.
   * @param {boolean} [options.right=true] - Whether right-click pinch is enabled.
   * @param {boolean} [options.drag=true] - Whether pinch-drag is enabled.
   * @param {boolean} [options.dwell=false] - Whether dwell clicking is enabled.
   * @param {number} [options.dwellDelay=1200] - Dwell delay in milliseconds.
   * @param {string | null} [options.intent] - Optional learned pose label (`'point'`, `'pinch'`, `'v'`, `'idle'`).
   * @param {string[]} [options.temporalBlock] - Pose labels blocked by the temporal guard.
   * @returns {{x: number, y: number, visible: boolean, pose: string, progress: number, events: import('./types.mjs').CommandEvent[]}} Mirrored cursor state and command events.
   */
  update(hands,t,options={}) {
    const events=[];
    const c=this.cursor;
    // Count continuous confirmed pointing only. All other paths must cancel
    // the timer, including a V, a pending press and a single doubtful frame.
    const previousDwell=this.dwell;
    this.dwell=null;
    const result=(pose,visible=false,progress=0)=>({
      ...c.point(),visible,pose,progress:clamp(progress),events
    });
    const lost=reason=>{
      if(this.press?.drag)events.push({type:'up'});
      this.clearTrack();
      return result(reason);
    };
    const mode=options.mode??'desktop';
    if(!Number.isFinite(t) || (mode!=='desktop' && mode!=='slides'))return lost('Beklemede');
    const dt=t-this.lastT;
    this.lastT=t;
    const switched=this.mode!==null && this.mode!==mode;
    this.mode=mode;
    if(switched || (dt>230 && (this.owner || this.palm)) || dt<=0)return lost('Yeniden izleniyor');
    const aspect=setting(options.aspect,16/9,.2,5);
    if(mode==='slides')hands=navigationHands(hands,aspect);
    if(!Array.isArray(hands)||hands.length>1)return lost('Tek el göster');
    const h=hands[0],a=inspectHand(h,aspect);
    if(mode==='slides'){
      // Only the slide mode can bridge short gaps from the hand turning
      // edge-on. No visible hand means no input, including during a gap.
      const action=this.swipe.update(h,a,t,aspect);
      // Only a slide window opts in. Browser history, camera training and
      // model predictions must never gain an extra shortcut from this.
      if(options.thumbSlides){
        if(!h||a?.open){
          this.thumbRest??=t;
          if(t-this.thumbRest>=220)this.thumbLatched=false;
        }else this.thumbRest=null;
        if(!a?.tilt||!Number.isFinite(h.score)||h.score<.65||h.score>1||
           a.side==='any'||a.size<.035||dt>180||t-this.swipe.lastFire<720){
          this.thumbPose=null;
        }else if(!this.thumbLatched){
          this.palm=null;
          let p=this.thumbPose;
          if(!p||p.side!==a.side||p.tilt!==a.tilt||palmDistance(a,p,aspect)>.60*a.size)
            p=this.thumbPose={...a,since:t,n:0};
          const progress=(t-p.since)/400;
          if(++p.n>=5&&progress>=1){
            this.thumbPose=null;this.thumbLatched=true;
            events.push({type:p.tilt>0?'next':'prev'});
          }
          return result(p.tilt>0?'Başparmak · İleri':'Başparmak · Geri',false,progress);
        }
      }else this.thumbPose=null;
      if(!a||!Number.isFinite(h?.score)||h.score<.50){
        this.palm=null;
        return result('El bekleniyor');
      }
      if(action){
        this.palm=null;
        events.push({type:action});
        const method=this.swipe.trigger?.kind==='fingers'?'Parmak':'Avuç';
        return result((action==='next'?'İleri':'Geri')+' · '+method,false,1);
      }
      // Keep the centre available for a deliberate pause, but don't
      // pause when holding the starting pose out to either side.
      if(!a.open||Math.abs(a.palmX-.5)>.13||a.palmY>.77){
        this.palm=null;this.pauseHeld=false;
        return result('Sunuma hazır');
      }
    }
    if(!h)return lost('El bekleniyor');
    if(!a || !Number.isFinite(h.score??1) || (h.score??1)<.50)return lost('El net değil');
    if(mode==='desktop' && options.hand && options.hand!=='any' && (options.hand!==a.side || h.score<.64))
      return lost(options.hand==='Right'?'Sağ el bekleniyor':'Sol el bekleniyor');
    if(mode==='desktop' && this.owner) {
      const shift=palmDistance(a,this.owner,aspect);
      if((this.owner.side!==a.side && this.owner.side!=='any' && a.side!=='any') ||
        shift>Math.max(.106,1.19*a.size) || Math.abs(a.size/this.owner.size-1)>.60)
        return lost('El değişti');
    }
    const profiled=mode==='desktop'&&options.intent!=null;
    // Across a stall or a settings change, require a fresh target. Never
    // carry the start of a pinch, slide or scroll into a different stream.
    if(this.owner && (profiled!==this.profiled || (profiled && dt>temporalPolicy.maxGapMs && !a.open))){
      if(this.press?.drag) events.push({type:'up'});
      this.clearTrack();
    }
    this.profiled=profiled;
    if(mode==='desktop')this.owner=a;

    // One-way emergency pause. A tracking gap must never resume control.
    if(a.open) {
      this.filter.reset();
      if(this.press?.drag)events.push({type:'up'});
      this.press=this.scroll=null;
      this.trail=[];this.aimSince=null;this.double=null;this.rightReady=-Infinity;
      if(!this.palm || palmDistance(this.palm,a,aspect)>.82*a.size ||
          (mode==='slides'&&Math.hypot((this.palm.x-a.x)*aspect,this.palm.y-a.y)>.23*a.size))
        this.palm={...a,t,count:0};
      this.palm.count++;
      const pct=(t-this.palm.t)/750;
      if(pct>=1 && this.palm.count>=5 && !this.pauseHeld) {
        this.pauseHeld=true;
        events.push({type:'pause'});
      }
      return result(this.pauseHeld?'Duraklatıldı':'Duraklatmak için tut',false,pct);
    }
    this.palm=null;
    this.pauseHeld=false;
    // A learned pose may veto an action. It may never synthesize one.
    // In particular, a prediction cannot block a release or emergency pause.
    const intent=profiled?this.filter.update(options.intent,t):null;
    const permits=label=>!profiled || intent===label;
    const z=options.zone;
    const zone=z && [z.x0,z.y0,z.x1,z.y1].every(Number.isFinite)
      && z.x1-z.x0>=.10 && z.y1-z.y0>=.10 ? z : defaultZone;
    const sx=zone.x1-zone.x0, sy=zone.y1-zone.y0;
    const smoothing=setting(options.smoothing,.47,0,1);
    const limit=setting(options.pinch,.32,.20,.45);
    const apart=limit+.14;
    const movement=goal=>{
      c.follow(goal,t,smoothing,a.far);
      events.push({type:'move',...c.point()});
    };

    // Press is armed only by a recent pointing pose. Recover the target from
    // *before* index flexion so pressing doesn't move the selected icon.
    this.trail=this.trail.filter(p=>t-p.t<310);
    if(!this.press && this.trail.length) {
      // Time a possible contact from its first frame, concurrently with
      // the intent check. A candidate cannot emit a click or drag yet.
      const left=!options.temporalBlock?.includes('pinch') && (!profiled || options.intent==='pinch') && a.gap<=limit && a.leftShape && a.middleGap>limit+.05;
      const right=options.right!==false && t-this.rightReady<=310 &&
        a.middleGap<=limit && a.rightShape && a.gap>apart;
      const recent=this.trail.at(-1);
      if((left || right) && palmDistance(recent,a,aspect)<.65*a.size){
        let before=this.trail.findLast(q=>q.t<=recent.t-56) ?? this.trail[0];
        // Slow pinches can flex the index for over 200 ms before contact.
        // Walk back only through a closing gap at a nearly stationary palm.
        const key=left?'gap':'middleGap';
        for(let j=this.trail.length-1;j>0;j--){
          const prev=this.trail[j-1], now=this.trail[j];
          if(!(prev[key]-now[key]>.025) || palmDistance(prev,a,aspect)>.22*a.size)break;
          if(prev.t<before.t)before=prev;
        }
        const repeated=left && this.double && t-this.double.t<410 &&
          palmDistance(this.double,a,aspect)<.19*a.size && pointDistance(this.double,before)<.043;
        const target=repeated?this.double:before;
        const confirmed=!left || permits('pinch');
        if(confirmed)c.anchor(target,t);
        this.press={kind:left?'click':'right',t,frames:0,origin:a,confirmed,
          x:target.x,y:target.y,drag:false,releaseAt:null};
        this.double=null; this.aimSince=null; this.trail=[];
        this.rightReady=-Infinity; this.scroll=null;
      }
    }
    const b=this.press;
    if(b) {
      const left=b.kind==='click';
      const gap=left?a.gap:a.middleGap;
      const other=left?a.middleGap:a.gap;
      const shift=palmDistance(a,b.origin,aspect)/b.origin.size;
      const age=t-b.t;
      if(a.folded || a.tilt || other<=limit || (!left && options.right===false) ||
           (b.drag && options.drag===false))return lost('Beklemede');
      // Middle-finger contact has no trained class. It retains its own
      // geometry checks, between two confirmed pointing poses.
      if(left && profiled) {
        if(!b.confirmed && gap<=limit && permits('pinch')) {
          b.confirmed=true;
          c.anchor(b,t);
        }
        if(b.drag && !permits('pinch'))return lost('Bırakıldı');
        if(options.intent==='idle' || (gap<=limit && options.intent!=='pinch'))
          return lost('Beklemede');
      }
      if(gap>=apart || b.releaseAt!==null){
        if(b.drag) {
          events.push({type:'up'});
          this.press=null;
          return result('Bırakıldı',true);
        }
        if(b.releaseAt===null)b.releaseAt=t;
        if(!b.confirmed || gap<limit || t-b.releaseAt>170 || b.frames<2 || age>710 || shift>.45)
          return lost('Beklemede');
        if(a.aim && gap>=apart && permits('point')) {
          events.push({type:b.kind,x:b.x,y:b.y});
          if(options.dwell===true)this.clickedAt={x:b.x,y:b.y};
          if(left)this.double={x:b.x,y:b.y,t,palmX:a.palmX,palmY:a.palmY};
          this.press=null;
          this.aimSince=t-60;
          this.trail.push({x:b.x,y:b.y,t,palmX:a.palmX,palmY:a.palmY,gap:a.gap,middleGap:a.middleGap});
          c.anchor(b,t);
          return result(left?'Tık':'Sağ tık',true,1);
        }
        return result('İşaret et',true);
      }
      if(gap<=limit)b.frames++;
      if(!b.drag && age>630)return lost('Beklemede');
      if(!b.confirmed)return result('Kıstırma doğrulanıyor');
      if(left && options.drag!==false && !b.drag && b.frames>=3 &&
          permits('pinch') && (!profiled || gap<=limit) &&
          (age>=420 || (age>=110 && shift>.22))) {
        b.drag=true;
        events.push({type:'down',x:b.x,y:b.y});
      }
      if(b.drag) {
        movement({x:clamp(b.x+(a.palmX-b.origin.palmX)/sx),
                  y:clamp(b.y+(a.palmY-b.origin.palmY)/sy)});
        return result('Sürükleme',true,1);
      }
      return result(left?'Kıstırma':'Sağ tık',true,left && options.drag!==false?age/420:0);
    }

    if(a.v && !options.temporalBlock?.includes('v') && permits('v') && a.gap>apart && a.middleGap>apart) {
      this.trail=[];this.double=null;this.aimSince=null;this.rightReady=-Infinity;
      const s=this.scroll??={start:t,y:a.palmY,frames:0};
      s.frames++;
      if(t-s.start>=130 && s.frames>=3) {
        const step=clamp(.19*a.size,.010,.055);
        const n=clamp(Math.trunc((s.y-a.palmY)/step),-3,3);
        if(n) {
          events.push({type:'wheel',delta:n});
          s.y=Math.abs(n)===3 ? a.palmY : s.y-n*step;
        }
      } else s.y=a.palmY;
      return result('Kaydırma',true,(t-s.start)/130);
    }
    this.scroll=null;
    if(options.temporalBlock?.includes('point') || !a.aim || a.gap<apart || (profiled && options.intent!=='point')) {
      this.aimSince=null;
      if(a.tilt || a.folded || a.gap<=limit || options.intent==='idle' || options.temporalBlock?.includes('point')) {
        this.trail=[];this.double=null;this.rightReady=-Infinity;
      }
      return result(a.folded?'Yumruk':'İşaret et');
    }
    if(this.aimSince===null)this.aimSince=t;
    if(t-this.aimSince<48 || !permits('point'))return result('İşaret algılandı');
    movement({x:clamp((a.x-zone.x0)/sx),y:clamp((a.y-zone.y0)/sy)});
    this.trail.push({t,...c.point(),palmX:a.palmX,palmY:a.palmY,gap:a.gap,middleGap:a.middleGap});
    if(a.middleGap>apart)this.rightReady=t;
    if(options.dwell===true){
      const pt=c.point();
      // No repeat over the same icon. Use the filtered cursor for the
      // decision so a stationary tick never jumps back to an old target.
      if(this.clickedAt&&pointDistance(this.clickedAt,pt)<.022)return result('İmleç',true);
      this.clickedAt=null;
      const delay=dwellDelay(options.dwellDelay);
      const hold=this.dwell=previousDwell&&previousDwell.delay===delay&&dt<=150&&pointDistance(previousDwell,pt)<=.008 ?
        previousDwell:{...pt,t,n:0,delay};
      hold.n++;
      if(t-hold.t>=delay&&hold.n>=10){
        events.pop(); // replace this frame's move with one click at that point
        events.push({type:'click',...pt});
        this.clickedAt=pt;this.dwell=null;this.trail=[];this.double=null;
        this.aimSince=null;this.rightReady=-Infinity;
        return result('Sabit tık',true,1);
      }
      return result('Sabit tutarak tıkla',true,(t-hold.t)/delay);
    }
    return result(a.guide?'İmleç · Eklem yönü':'İmleç',true);
  }
}
