import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {languages} from '../web/languages.mjs'
import {labels} from '../web/reader-controls.mjs'
import {PageGestures} from '../web/page-gestures.mjs'
import {fixture} from './fixture.mjs'
function rig(){
 let ts=0
 const g=new PageGestures()
 const trace=[]
 function feed(raw,count=1,dt=40){
  for(let i=0;i<count;i++){
   ts+=dt
   const state=g.update(typeof raw==='string'?[fixture(raw)]:raw,ts)
   if(state.action)trace.push(state.action)
  }
 }
 return {trace,feed}
}
test('All eight document locales cover static and dynamic keys',()=>{
 assert.deepEqual(Object.keys(languages),['en','de','fr','it','zh','es','ru','tr'])
 const html=readFileSync(new URL('../web/index.html',import.meta.url),'utf8')
 const required=Array.from(html.matchAll(/data-(?:label|hint)="([^"]+)"/g),m=>m[1])
 for(const [code,map] of Object.entries(languages)){
  assert.ok(html.includes('value="'+code+'"'))
  assert.deepEqual(Object.keys(map),Object.keys(languages.en))
  assert.deepEqual(Object.keys(labels(code)),Object.keys(labels('en')))
  for(const value of Object.values(labels(code)))assert.ok(value?.trim())
  for(const key of [...required,...Object.keys(languages.en)])assert.ok(map[key]?.trim(),code+' '+key)
 }
})
test('One action per hold with deliberate release',()=>{
 const {trace,feed}=rig()
 feed('next',46);feed('prev',25);assert.deepEqual(trace,['next'])
 feed([],9);feed('prev',35);assert.deepEqual(trace,['next','previous'])
})
test('Gaps, short thumb poses, invalid inputs, and fists are inert',()=>{
 const {trace,feed}=rig()
 feed('next',5);feed('next',5,320);feed('prev',4);feed('fist',30)
 feed([{...fixture('next'),score:.22}],30);feed([null],8);feed('open',30)
 assert.deepEqual(trace,[])
})
const pair=d=>[{...fixture('open',.5-d),handed:'Left'},fixture('open',.5+d)]
test('Two distinct hands move apart to zoom and a single held pose cannot repeat it',()=>{
 const {trace,feed}=rig()
 feed(pair(.19),10);feed(pair(.23),8);feed(pair(.19),7)
 assert.deepEqual(trace,['zoomIn','zoomOut'])
})
for(const [pose,raw] of [['no hands',[]],['one hand','open']]){
 test('Zoom starts from a fresh distance after '+pose+' during cooldown',()=>{
  const {trace,feed}=rig()
  feed(pair(.19),10);feed(pair(.23))
  feed(raw,3);feed(pair(.19),8)
  assert.deepEqual(trace,['zoomIn'])
  feed(pair(.23))
  assert.deepEqual(trace,['zoomIn','zoomIn'])
 })
}
test('One open palm swipe advances once',()=>{
 const {trace,feed}=rig()
 for(let i=0;i<9;i++)feed([fixture('open',.77-i*.038)])
 assert.deepEqual(trace,['next'])
})

import {parsePage,pageJump} from '../web/page-jump.mjs'
test('page entry rejects blank, fractional, out-of-range and unsafe values',()=>{
 for(const value of ['',' ','0','-1','1.5','1e2','4','999999999999999999999'])assert.equal(parsePage(value,3),null)
 for(const value of ['1','2','3'])assert.equal(parsePage(value,3),Number(value))
 assert.equal(parsePage('1',0),null)
})
test('page entry uses current total, cancels and resets pending drafts',()=>{
 const el=()=>({hidden:false,value:'',focus(){this.focused=true},select(){},setAttribute(k,v){this[k]=v},removeAttribute(k){delete this[k]}})
 const button=el(),form=el(),input=el(),cancel=el(),error=el(),pages=[]
 const jump=pageJump({button,form,input,cancel,error,invalid:n=>'1–'+n,go:n=>pages.push(n)})
 jump.update(1,3)
 button.onclick()
 input.value='4';form.onsubmit({preventDefault(){}})
 assert.equal(error.hidden,false);assert.deepEqual(pages,[])
 jump.update(1,4);form.onsubmit({preventDefault(){}})
 assert.deepEqual(pages,[4]);assert.equal(form.hidden,true);assert.equal(button.focused,true)
 button.onclick();input.value='2';cancel.onclick();assert.deepEqual(pages,[4])
 button.onclick();jump.reset();assert.equal(input.value,'')
 jump.update(1,0);assert.equal(button.disabled,true)
})
test('a visible page error follows the total and the language, a draft without one is left alone',()=>{
 const el=()=>({hidden:true,value:'',textContent:'',focused:0,focus(){this.focused++},select(){},setAttribute(k,v){this[k]=v},removeAttribute(k){delete this[k]}})
 const button=el(),form=el(),input=el(),cancel=el(),error=el(),pages=[]
 let text=n=>'Enter 1 to '+n
 const jump=pageJump({button,form,input,cancel,error,invalid:n=>text(n),go:n=>pages.push(n)})
 const submit=value=>{input.value=value;form.onsubmit({preventDefault(){}})}
 const shown=()=>[error.hidden,error.textContent,input['aria-invalid'],input.value]
 jump.update(1,3);button.onclick()
 input.value='9';jump.update(1,4);jump.refresh()
 assert.deepEqual(shown(),[true,'',undefined,'9'])
 jump.update(1,3);submit('4')
 assert.deepEqual(shown(),[false,'Enter 1 to 3','true','4'])
 const focused=input.focused
 jump.update(1,4)
 assert.deepEqual(shown(),[true,'',undefined,'4'])
 jump.update(1,3);submit('5');jump.update(1,4)
 assert.deepEqual(shown(),[false,'Enter 1 to 4','true','5'])
 text=n=>'1 ile '+n+' arasında'
 jump.refresh()
 assert.deepEqual(shown(),[false,'1 ile 4 arasında','true','5'])
 assert.equal(input.focused,focused+1);assert.equal(form.hidden,false);assert.deepEqual(pages,[])
 form.onkeydown({key:'Escape',preventDefault(){},stopPropagation(){}})
 assert.equal(form.hidden,true);assert.deepEqual(shown(),[true,'',undefined,''])
 jump.refresh();assert.equal(error.hidden,true)
})
