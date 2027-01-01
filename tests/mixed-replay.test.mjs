import {test} from 'node:test';
import assert from 'node:assert/strict';
import {GestureEngine} from '../web/gestures.mjs';
import {fixture} from './fixture.mjs';

test('Mixed sequence keeps dwell, pinch, interrupted drag, scroll and pause in order',()=>{
  const engine=new GestureEngine(), actual=[];
  let frame=0;
  function feed(pose,count,y=.55,dwell=false){
    for(let i=0;i<count;i++,frame++) {
      const hands=pose?[fixture(pose,.5,y)]:[];
      const {events}=engine.update(hands,frame*33,{right:true,dwell});
      for(const event of events) actual.push([frame,event]);
    }
  }
  feed('point',50,.55,true);
  feed(null,2);
  feed('point',8);feed('pinch',3);feed('point',4);
  feed('right',5);feed('point',8);
  feed('pinch',18);feed(null,3);
  feed('v',7);feed('v',5,.46);feed('v',5,.56);feed('fist',5);
  feed('open',52);
  // Reference trace from 88bd380. Keep both events at frame 93 in order.
  const at=(frame,type)=>[frame,{type,x:.45272836538461536,y:.4651785714285715}];
  const moves=(a,b)=>Array.from({length:b-a+1},(_,i)=>at(a+i,'move'));
  const expected=[
    ...moves(2,38),at(39,'click'),...moves(42,49),...moves(54,59),
    at(63,'click'),...moves(64,66),at(72,'right'),...moves(73,79),
    at(93,'down'),...moves(93,97),[98,{type:'up'}],
    [108,{type:'wheel',delta:3}],[113,{type:'wheel',delta:-3}],[146,{type:'pause'}]
  ];
  assert.deepEqual(actual,expected);
});
