import test from 'node:test';
import assert from 'node:assert/strict';
import {fitFigure} from '../studio/figure.mjs';

function fixture(){
  const w=111,h=149,points=Array(33).fill(null),mask=new Uint8Array(w*h);
  const landmark={0:[55,19],11:[41,36],12:[69,36],13:[31,54],14:[79,54],15:[24,71],16:[86,71],19:[21,77],20:[89,77],
    23:[46,69],24:[64,69],25:[42,98],26:[68,98],27:[40,126],28:[70,126],31:[38,133],32:[72,133]};
  for(const [i,[x,y]] of Object.entries(landmark))points[i]={x,y,visibility:.99};
  const areas=[[55,18,13,15],[55,48,20,27],[55,68,19,14],[31,55,14,15],[79,55,14,15],
    [24,71,10,15],[86,71,10,15],[45,93,13,29],[65,93,13,29],[40,123,8,17],[70,123,8,17]];
  for(let y=0;y<h;y++)for(let x=0;x<w;x++)
    if(areas.some(([a,b,c,d])=>((x-a)/c)**2+((y-b)/d)**2<=1))mask[y*w+x]=255;
  return {w,h,points,mask,normalized:false};
}

test('canonical template is a single welded front shell',()=>{
  const f=fitFigure(fixture());assert.ok(f);
  const N=f.positions.length/3;
  assert.ok(N>1500&&Math.max(...f.positions.filter((_,i)=>i%3===2))>9);
  const rim=new Map(),adj=Array.from({length:N},()=>[]);
  const edge=(a,b)=>{adj[a].push(b);adj[b].push(a);const i=Math.min(a,b)*N+Math.max(a,b);rim.set(i,(rim.get(i)||0)+1);};
  for(let i=0;i<f.indices.length;i+=3){
    const [a,b,c]=f.indices.slice(i,i+3);edge(a,b);edge(b,c);edge(c,a);
  }
  const visited=new Set([0]),todo=[0];
  for(const a of todo)for(const b of adj[a])if(!visited.has(b)){visited.add(b);todo.push(b);}
  assert.equal(visited.size,N);
  for(const [e,count] of rim){
    assert.ok(count<=2);
    if(count===1){assert.equal(f.positions[Math.floor(e/N)*3+2],0);assert.equal(f.positions[(e%N)*3+2],0);}
  }
  assert.ok(f.coverage>.85&&f.folded<.10);
});
test('proportion edits preserve topology, controls retain pixels and alter depth',()=>{
  const s=fixture(),base=fitFigure(s),more=fitFigure({...s,offsets:{x:2,y:1,depth:1.2,hips:1.04}});
  assert.ok(base&&more);
  assert.deepEqual(base.indices,more.indices);
  assert.ok(more.positions.filter((_,i)=>i%3===2).some((v,i)=>v>base.positions[i*3+2]+1));
  assert.ok(fitFigure({...s,preset:'feminine'}));
});
test('pathological fits give a safe fallback',()=>{
  const s=fixture();
  s.points[11]={...s.points[11],visibility:0};
  assert.equal(fitFigure(s),null);
  const p=fixture();assert.equal(fitFigure({...p,mask:new Uint8Array(p.w*p.h)}),null);
  p.points[26].y=10;assert.equal(fitFigure(p),null);
});

test('four selectable priors produce materially distinct welded geometry',()=>{
  const s=fixture();
  const shell=['balanced','athletic','feminine','stylized'].map(preset=>fitFigure({...s,preset}));
  assert.ok(shell.every(f=>f?.coverage>.78));
  assert.equal(new Set(shell.map(f=>f.indices.length)).size,4);
});

test('orientation changes the actual mesh and its UV, not just the guides',()=>{
  const s=fixture(),neutral=fitFigure(s),zero=fitFigure({...s,placement:{yaw:0,pitch:0,roll:0,x:0,y:0,scale:1}});
  assert.deepEqual(neutral.positions,zero.positions);
  const tilted=fitFigure({...s,placement:{yaw:35,pitch:20}});
  assert.ok(tilted);
  assert.deepEqual(tilted.indices,neutral.indices);
  assert.ok(tilted.positions.some((v,i)=>i%3===2&&Math.abs(neutral.positions[i]-v)>3));
  assert.ok(tilted.uv.some((v,i)=>Math.abs(neutral.uv[i]-v)>1));
  assert.deepEqual(tilted.guides,neutral.guides);
  for(let i=0;i<tilted.positions.length/3;i++){
    assert.ok(Math.abs(tilted.uv[i*2]-Math.max(0,Math.min(s.w-1,tilted.positions[i*3])))<1e-5);
  }
});

test('image-space edited guides do not receive placement translation, scale, or roll twice',()=>{
  const s=fixture(),base=fitFigure(s);
  const baked=fitFigure({...s,pointsInImage:true,placement:{x:20,y:-10,scale:1.4,roll:22}});
  assert.ok(baked);
  assert.deepEqual(base.positions,baked.positions);
  assert.deepEqual(base.guides,baked.guides);
  const raw=fitFigure({...s,placement:{x:7,y:-3,scale:.9,roll:10}});
  assert.ok(raw);
  assert.notDeepEqual(raw.guides,base.guides);
});
