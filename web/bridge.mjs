// Session decisions must not depend on translated status messages.
/**
 * Returns whether the bridge state indicates an operator-initiated pause (`'hotkey'` or `'tray'`).
 * @param {{reasonCode?: string}} state - Bridge session state object.
 * @returns {boolean}
 */
export const operatorPaused=state=>['hotkey','tray'].includes(state.reasonCode)

/**
 * Single-flight loopback HTTP transport between the browser tracker and the desktop bridge.
 */
export class Bridge{
 /**
  * @param {(state: Object) => void} update - Called when the bridge revision changes.
  * @param {() => void} fail - Called when the loopback connection fails.
  */
 constructor(update,fail){
  this.update=update;this.fail=fail;this.seq=0;this.rev=0;this.ticket=0;this.mode='off';this.pending=[];
  const id=location.hash.slice(1)
  if(id){sessionStorage.setItem('elp',id);history.replaceState(null,'','/')}
  this.token=id||sessionStorage.getItem('elp');
  this.open=true;
 }
 clearPending(){this.pending=[];this.waiting=false}
 /**
  * Sends a single-flight RPC operation to the local bridge server.
  * @param {'hello' | 'poll' | 'frame' | 'pause' | 'detach' | 'quit'} op - Operation name.
  * @param {Object} [data={}] - Optional JSON payload merged into the request body.
  * @returns {Promise<Object | undefined>} Updated bridge state, or `undefined` if closed/ignored.
  */
 async call(op,data={}){
  if(!this.open)return;
  const final=op==='pause'||op==='quit'||op==='detach'
  if(final){this.pending=[];this.waiting=false}
  const seq=++this.seq;
  try{
   const r=await fetch('/api',{method:'POST',headers:{'X-ElPilot':this.token,'Content-Type':'application/json'},body:JSON.stringify({op,seq,rev:this.rev,ticket:this.ticket,...data}),signal:AbortSignal.timeout(2600),keepalive:final});
   if(!r.ok)throw Error(String(r.status));
   const s=await r.json();
   if(s.rev<this.rev||!this.open)return;
   const changed=this.rev!==s.rev;
   this.session=s.session;this.rev=s.rev;this.mode=s.mode;this.ticket=Math.max(this.ticket,s.ticket);
   if(changed){this.pending=[];this.waiting=false;this.update(s)}
   return s;
  }catch{
   if(!this.open)return;
   this.open=false;
   this.fail()
  }
 }
 async start(){
  if(!await this.call('hello'))return;
  this.poll=setInterval(()=>{
   if(this.open&&(!this.busy||performance.now()-this.sent>280))this.call('poll')
  },320)
 }
 // Never let a queue of mouse moves or a delayed response postpone release.
 interrupt(mode){
  this.pending=[];this.waiting=false
  if(!this.open||this.mode!==mode)return
  return this.call('frame',{mode,tracking:false,events:[]})
 }
 /**
  * Sends a frame's command events to the bridge, coalescing consecutive `move` events while a request is in flight.
  * @param {'desktop' | 'slides' | 'off'} mode - Active control mode.
  * @param {boolean} tracking - Whether a hand is currently being tracked.
  * @param {import('./types.mjs').CommandEvent[]} events - Command events using mirrored screen coordinates.
  * @returns {Promise<Object | undefined> | undefined}
  */
 frame(mode,tracking,events){
  if(!this.open||this.mode!==mode)return;
  if(!tracking)return this.interrupt(mode)
  const now=performance.now(),rev=this.rev;
  if(this.busy){
   const nav=e=>e.type==='forward'||e.type==='back'
   // Never merge a navigation command with queued pointer input.
   // Drop a delayed navigation in preference to a release or click.
   if(events.some(nav)&&this.pending.length)return
   if(events.length&&this.pending.some(nav))this.pending=[]
   for(const e of events){
    if(e.type==='move'&&this.pending.at(-1)?.type==='move')this.pending.pop();
    this.pending.push(e)
   }
   this.tracking=tracking;
   this.waiting=true;return;
  }
  this.busy=true;this.sent=now;
  this.call('frame',{mode,tracking,events}).finally(()=>{
   this.busy=false;
   if(!this.waiting)return;
   this.waiting=false;const next=this.pending;this.pending=[];
   if(rev!==this.rev||this.mode!==mode)return;
   if(performance.now()-now>165||next.length>5){this.call('pause');return}
   this.frame(mode,this.tracking,next)
  })
 }
 // Keep the loopback server briefly, but drop all input and stop polling now.
 detach(){
  if(!this.open)return
  this.call('detach',{session:this.session})
  this.open=false;clearInterval(this.poll)
 }
 quit(){
  if(!this.open)return;
  this.call('quit');this.open=false;clearInterval(this.poll)
 }
}
