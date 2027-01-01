import {inspectHand,navigationHands} from './gestures.mjs'
import {SwipeEngine} from './swipe.mjs'

// A held thumb fires only once. Pinching, pointing, or resting a fist is inert.
// This local reader never arms the Windows driver.
export class PageGestures {
  constructor(){this.sweep=new SwipeEngine();this.reset()}
  reset(){
    this.sweep.reset()
    this.last=-Infinity
    this.thumb=null
    this.zoom=null
    this.locked=false
    this.cool=-Infinity
    this.rest=null
  }
  update(raw,t,aspect=16/9){
    const silent={state:'ready',progress:0}
    if(!Number.isFinite(t)||!Array.isArray(raw)||t<=this.last){this.reset();return silent}
    if(t-this.last>230){this.thumb=null;this.zoom=null;this.sweep.clear();this.rest=null}
    this.last=t
    raw=navigationHands(raw,aspect)
    const hands=raw.map(h=>h?.score>=.56&&h.score<=1?inspectHand(h,aspect):null)
    const valid=hands.every(h=>h&&h.size>=.035&&h.side!=='any')
    const one=hands.length===1&&valid?hands[0]:null
    if(!one?.tilt){
      this.thumb=null
      if(raw.length===0||one?.open){
        this.rest??=t
        if(t-this.rest>=220)this.locked=false
      }else this.rest=null
    }else this.rest=null
    const zoomPose=hands.length===2&&valid&&hands.every(h=>h.open)&&hands[0].side!==hands[1].side
    if(!zoomPose)this.zoom=null
    if(t<this.cool){
      // Keep tracking an explicit release so a fresh reverse stroke can
      // follow promptly, even if the hand was lowered during the cooldown.
      if(!raw.length)this.sweep.update(null,null,t,aspect)
      else if(one&&t>=this.cool-110&&this.cool===this.sweep.lastFire+730)
        this.sweep.update(raw[0],one,t,aspect)
      else if(raw.length>1)this.sweep.clear()
      return silent
    }
    if(zoomPose){
      this.sweep.clear()
      const [a,b]=hands
      const d=Math.hypot((a.palmX-b.palmX)*aspect,a.palmY-b.palmY)
      if(d<Math.max(.16,1.25*a.size,1.25*b.size)){this.zoom=null;return silent}
      if(!this.zoom||Math.abs(d-this.zoom.last)>.28*this.zoom.last){
        this.zoom={d,last:d,t};return silent
      }
      this.zoom.last=d
      const ratio=d/this.zoom.d
      if(t-this.zoom.t>=160&&(ratio>1.16||ratio<.86)){
        this.cool=t+140;this.zoom={d,last:d,t}
        return {action:ratio>1?'zoomIn':'zoomOut',state:'ready',progress:1}
      }
      return silent
    }
    if(raw.length>1){this.sweep.clear();return silent}
    const swipe=this.sweep.update(raw[0],one,t,aspect)
    if(swipe){this.thumb=null;this.cool=t+730;return {action:swipe==='next'?'next':'previous',progress:1,state:'ready'}}
    if(!one?.tilt)return silent
    if(this.locked)return {state:'release',progress:0}
    const action=one.tilt>0?'next':'previous'
    if(!this.thumb||this.thumb.side!==one.side||this.thumb.id!==action)this.thumb={side:one.side,id:action,t,n:0}
    const progress=Math.min(1,(t-this.thumb.t)/400)
    if(++this.thumb.n>=5&&progress===1){
      this.locked=true;this.cool=t+520;this.thumb=null
      return {action,state:'release',progress}
    }
    return {state:'holding',target:action,progress}
  }
}
