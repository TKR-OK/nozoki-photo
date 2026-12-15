import test from 'node:test';
import assert from 'node:assert/strict';
import {cutout} from '../studio/cutout.mjs';

test('rejects wrong dimensions and pre-cancelled input before creating a worker',async()=>{
  await assert.rejects(cutout({w:4,h:4,rgba:new Uint8ClampedArray(63)}),TypeError);
  const controller=new AbortController();
  controller.abort();
  await assert.rejects(cutout({w:4,h:4,rgba:new Uint8ClampedArray(64),signal:controller.signal}),{name:'AbortError'});
});

test('transfers only a copy, resolves the mask and terminates the worker',async t=>{
  let instance;
  t.mock.method(globalThis,'setTimeout',()=>0);
  const restoreWorker=globalThis.Worker,restoreCanvas=globalThis.OffscreenCanvas;
  globalThis.OffscreenCanvas=class {};
  globalThis.Worker=class{
    constructor(){instance=this;}
    terminate(){this.terminated=true;}
    postMessage(data,buffers){
      const copy=structuredClone(data,{transfer:buffers});
      queueMicrotask(()=>this.onmessage({data:{mask:new Uint8Array(copy.w*copy.h).fill(copy.pixels[0])}}));
    }
  };
  try{
    const rgba=new Uint8ClampedArray(64).fill(255);
    const mask=await cutout({w:4,h:4,rgba});
    assert.ok(instance.terminated);
    assert.equal(rgba.length,64);
    assert.deepEqual(mask,new Uint8Array(16).fill(255));
  }finally{
    globalThis.Worker=restoreWorker;
    globalThis.OffscreenCanvas=restoreCanvas;
  }
});

test('cancellation during inference terminates worker and rejects',async()=>{
  const restoreWorker=globalThis.Worker,restoreCanvas=globalThis.OffscreenCanvas;
  let terminated=false;
  globalThis.OffscreenCanvas=class {};
  globalThis.Worker=class{
    postMessage(){}
    terminate(){terminated=true;}
  };
  try{
    const controller=new AbortController();
    const result=cutout({w:4,h:4,rgba:new Uint8ClampedArray(64),signal:controller.signal});
    controller.abort();
    await assert.rejects(result,{name:'AbortError'});
    assert.ok(terminated);
  }finally{
    globalThis.Worker=restoreWorker;
    globalThis.OffscreenCanvas=restoreCanvas;
  }
});
