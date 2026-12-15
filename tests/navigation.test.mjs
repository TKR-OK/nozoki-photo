import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8'),markup=html.split('<script type="module">')[0];
const legacyIds=["gl","start","startStep1","btnBegin","startStep2","btnSampleChar","shelfStart","btnSample","fileStart","startHint","bar","shelfOpen","fileOpen","lblDepth","fileDepth","btnEstimate","btnView","layerSample","layerSampleStatus","btnRig","btnMotion","btnRecenter","btnSettings","tiltPreview","tiltPlay","tiltClose","tiltTime","tiltSeek","armDepthControls","armFront","armBack","notice","imageChooser","folderTitle","pickFolder","pickImages","closeChooser","folderHint","folderImages","folderInput","imagesInput","shelf","shelfArchive","shelfSelect","shelfClose","shelfActions","shelfCount","shelfAI","shelfAll","shelfReview","shelfDetails","shelfDelete","shelfKeep","shelfBackup","shelfMessage","shelfGrid","shelfRelink","setupGuide","setupTitle","btnSetupClose","setupStatus","setupDepth","btnSetupRead","btnSetupEstimate","setupFocal","setupAutoFocal","setupInvert","setupFocalRange","setupFocalOut","btnSetupPrev","btnSetupEdit","btnSetupNext","hud","toast","busy","busyText","poseStatus","poseStatusText","poseCancel","ov","safeProbe","rigbar","rigHint","btnFit","btnRigDone","arrowTools","arrowSelect","arrowMode","arrowSpeed","arrowRate","arrowDelay","arrowDelayOut","arrowPattern","arrowRemove","arrowPreview","arrowRestart","arrowClock","arrowPlay","headTools","headAuto","headPointMode","headTemplate","headFeather","headRoll","headPreview","headHeight","boneTools","btnRigAuto","btnRigAutoWorker","btnRigTpl","btnPins","fileRig","rigParts","boneChoice","boneSelect","boneEnabled","btnRigClear","pinTools","pinMode","pinAdd","pinRemove","softTools","softName","softVal","softOut","softPair","btnSoftAll","eyeTools","btnEyeAuto","btnSeedFace","editEye","eyePoint","btnPlaceEye","mouthRestLabel","mouthRest","btnMouthPreview","eyeStatus","paintTools","brushMat","brushSize","hangGain","softGain","btnUndo","btnClearMask","cutTools","btnCutAI","cutTapRange","cutTapSize","btnCutAuto","cutThr","cutThrOut","cutMat","cutBrushWidth","cutSize","cutMagicRange","cutMagicTolerance","btnCutUndo","btnCutClear","backgroundAI","backgroundStatus","backgroundFile","backgroundUseRow","backgroundUse","panel","btnClose","btnShowSetup","panelBackgroundStatus","panelBackgroundAI","tiltStart","perspective","btnFocusPick","btnFocusClear","focalRange","layerEnabled","layerFields","layerPart","layerOffset","layerOffsetText","layerReset","layerGuide","headYaw","headPitch","eyeTravel","pullReach","boneStretchOut","boneStretch","boneFollowOut","boneFollow","releaseSway","armMeshEnabled","legMeshEnabled","clothesAI","clothesStatus","armMeshSettings","armRestAI","armRestAIWorker","armRestStatus","armMeshSide","armRestPosition","armLength","armWidth","armDepth","armMeshHint","breathRate","breathGain","blinkRate","blinkGain","edgeBlur","btnSaveDepth","btnResetSettings","ver"];
const legacyKeys=["hangGain","softGain","setupOnOpen","autoBackground","viewStyle","parallax","pan","perspective","range","focalAuto","focal","autoCenter","invX","invY","panInv","orient","rigOn","sway","bounce","idle","gestures","mouthMotion","headYaw","headPitch","eyeTravel","puppetDrag","pullReach","releaseSway","breathRate","breathGain","blinkRate","blinkGain","edgeBlur","cutOn","shadow","shadowBlur","maxSide","renderScale","depthInvert","estBackend","estRes","hud"];
function region(a,b){const start=html.indexOf(a),end=html.indexOf(b,start+1);assert.ok(start>=0&&end>start,a);return html.slice(start,end);}
test('four primary tasks, and legacy controls reachable with no duplicate setting/ID',()=>{
 const ids=[...markup.matchAll(/\sid="([^"]+)"/g)].map(m=>m[1]),keys=[...markup.matchAll(/\sdata-k="([^"]+)"/g)].map(m=>m[1]);
 assert.equal(new Set(ids).size,ids.length);
 assert.ok(legacyIds.every(id=>ids.includes(id)));assert.ok(legacyKeys.every(id=>keys.includes(id)));
 const menu=region('<nav id="bar"','</nav>');
 assert.deepEqual([...menu.matchAll(/\sid="([^"]+)"/g)].map(m=>m[1]),['bar','viewMode','createMode','motionMode','btnSettings']);
 const move=region('<aside id="motionTray"','</aside>'),view=region('<aside id="viewTray"','</aside>');
 for(const id of ['layerEnabled','btnRig','tiltStart','layerSample','closeMotionTray'])assert.ok(move.includes('id="'+id+'"'));
 for(const id of ['btnMotion','btnRecenter','viewClean'])assert.ok(view.includes('id="'+id+'"'));
 assert.match(region('<div id="rigbar"','<div id="panel">'),/class="editor-secondary"/);
});
test('portrait-height allowance and direct recovery when canvas actions are hidden',()=>{
 const css=region('<style>','</style>');
 assert.match(css,/repeat\(4,minmax\(0,1fr\)\)/);
 assert.match(css,/width:min\(96vw,474px\)/);
 assert.match(css,/max-height:480px/);
 assert.match(html,/#showTaskMenu.*addEventListener\('click',showUI\)/);
});
test('actual setup UI labels map cut then bone and do not mark unready items as done',()=>{
 const body=region('function renderSetup() {','function showUI() {');
 const p=String.raw`
 const img={src:{}},setup={src:img.src,active:true,step:2,checking:false};let depth={},cut=null,rig={};
 const rows=['depth','cut','rig','play'].map(k=>({dataset:{ready:k},setAttribute(n,v){this[n]=v},removeAttribute(n){delete this[n]}}));
 const doc={body:{classList:{toggle(){}}},querySelectorAll:()=>rows};
 const nodes={};const $=id=>nodes[id]??={};
 const setupTitles=['深度マップ','焦点の調整','人物の切り抜き','骨格','動作確認'];function syncFocalControls(){}
 `;
 const run=new Function(p+'const document=doc;'+body+'return {renderSetup,rows,nodes,setup}');const h=run();
 h.renderSetup();assert.equal(h.rows[0].textContent,'深度 ✓');assert.equal(h.rows[1].textContent,'切り抜き');assert.equal(h.rows[1]['aria-current'],'step');assert.equal(h.rows[2].textContent,'骨格 ✓');
 h.setup.step=3;h.renderSetup();assert.equal(h.rows[2]['aria-current'],'step');
});
test('actual view/motion functions close other trays and reuse a single front/back control',()=>{
 const body=region('function toggleViewTray(force)','$(\'#motionMode\').addEventListener');
 const harness=String.raw`
 const nodes={},node=id=>nodes[id]??={hidden:true,setAttribute(k,v){this[k]=v},classList:{contains(){return false}},append(el){el.parentElement=this}};
 const $=id=>node(id);let calls=0,uiTimer=null;function showUI(){calls++}function closePanel(){}function clearTimeout(){}
 `;
 const h=new Function(harness+body+'return {toggleViewTray,toggleMotionTray,$};')();
 h.toggleMotionTray(true);assert.equal(h.$('#motionTray').hidden,false);assert.equal(h.$('#armDepthControls').parentElement,h.$('#motionDepthDock'));
 h.toggleViewTray(true);assert.equal(h.$('#motionTray').hidden,true);assert.equal(h.$('#viewTray').hidden,false);assert.equal(h.$('#armDepthControls').parentElement,h.$('#viewerDepthDock'));
 h.toggleViewTray(false);assert.equal(h.$('#viewMode')['aria-expanded'],'false');
});
