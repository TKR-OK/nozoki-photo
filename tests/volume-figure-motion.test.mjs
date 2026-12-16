import {test} from 'node:test';
import assert from 'node:assert/strict';
import {bindFigureMotion} from '../studio/figure-motion.mjs';
const bind=(coords,mask=new Uint8Array(400).fill(255))=>bindFigureMotion({w:20,h:20,mask,
  positions:new Float32Array(coords.length*1.5),uv:Float32Array.from(coords)});
test('bilinear source motion is smooth and duplicate seam UVs stay welded',()=>{
  const off=new Float32Array(1200), target=new Float32Array(9);
  off[(5*20+3)*3+2]=1.25;
  off[(5*20+4)*3+2]=.25;
  off[(6*20+3)*3+2]=.75;
  off[(6*20+4)*3+2]=1.25;
  const apply=bind([3.25,5.5,3.25,5.5,4,6]);
  assert.strictEqual(apply(off,target),target);
  assert.deepEqual([...target],[0,0,.9375,0,0,.9375,0,0,1.25]);
});
test('isolated diagonal pixels do not exchange motion, even with a global connection',()=>{
  const mask=new Uint8Array(400),off=new Float32Array(1200),target=new Float32Array(9);
  for(const [x,y] of [[3,5],[4,6],[3,4],[4,4],[5,4],[5,5],[5,6]])mask[y*20+x]=255;
  off[(6*20+4)*3+2]=1.25;
  bind([3.15,5.15,4,6,3.9,5.1],mask)(off,target);
  assert.deepEqual([...target],[0,0,0,0,0,1.25,0,0,0]);
});
test('unmatched UVs remain neutral; extreme and nonfinite offsets stay bounded',()=>{
  const off=new Float32Array(1200), target=new Float32Array(9).fill(99);
  off[(19*20+19)*3]=100;
  off[(19*20+19)*3+1]=NaN;
  off[(19*20+19)*3+2]=-100;
  bind([-1,2,NaN,2,19,19])(off,target);
  assert.ok(target.slice(0,6).every(x=>x===0));
  assert.equal(target[6],1.5);
  assert.equal(target[7],0);
  assert.ok(Math.abs(target[8]+1.8)<1e-6);
});
test('foreground transfer stays continuous when nearest pixel changes inside a partial cell',()=>{
  const mask=new Uint8Array(400),off=new Float32Array(1200),target=new Float32Array(6);
  for(const [x,y] of [[3,5],[4,5],[4,6]]){mask[y*20+x]=255;off[(y*20+x)*3+2]=1.25;}
  bind([3.4999,5.36,3.5001,5.36],mask)(off,target);
  assert.ok(Math.abs(target[2]-target[5])<.001);
  assert.ok(target[2]>.2);
});
