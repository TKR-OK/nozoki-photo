import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const html=readFileSync(new URL('../legacy.html',import.meta.url),'utf8'),markup=html.split('<script type="module">')[0];
const legacyIds=["gl","start","startStep1","btnBegin","startStep2","btnSampleChar","shelfStart","btnSample","fileStart","startHint","bar","shelfOpen","fileOpen","lblDepth","fileDepth","btnEstimate","btnView","layerSample","layerSampleStatus","btnRig","btnMotion","btnRecenter","btnSettings","tiltPreview","tiltPlay","tiltClose","tiltTime","tiltSeek","armDepthControls","armFront","armBack","notice","imageChooser","folderTitle","pickFolder","pickImages","closeChooser","folderHint","folderImages","folderInput","imagesInput","shelf","shelfArchive","shelfSelect","shelfClose","shelfActions","shelfCount","shelfAI","shelfAll","shelfReview","shelfDetails","shelfDelete","shelfKeep","shelfBackup","shelfMessage","shelfGrid","shelfRelink","setupGuide","setupTitle","btnSetupClose","setupStatus","setupDepth","btnSetupRead","btnSetupEstimate","setupFocal","setupAutoFocal","setupInvert","setupFocalRange","setupFocalOut","btnSetupPrev","btnSetupEdit","btnSetupNext","hud","toast","busy","busyText","poseStatus","poseStatusText","poseCancel","ov","safeProbe","rigbar","rigHint","btnFit","btnRigDone","arrowTools","arrowSelect","arrowMode","arrowSpeed","arrowRate","arrowDelay","arrowDelayOut","arrowPattern","arrowRemove","arrowPreview","arrowRestart","arrowClock","arrowPlay","headTools","headAuto","headPointMode","headTemplate","headFeather","headRoll","headPreview","headHeight","boneTools","btnRigAuto","btnRigAutoWorker","btnRigTpl","btnPins","fileRig","rigParts","boneChoice","boneSelect","boneEnabled","btnRigClear","pinTools","pinMode","pinAdd","pinRemove","softTools","softName","softVal","softOut","softPair","btnSoftAll","eyeTools","btnEyeAuto","btnSeedFace","editEye","eyePoint","btnPlaceEye","mouthRestLabel","mouthRest","btnMouthPreview","eyeStatus","paintTools","brushMat","brushSize","hangGain","softGain","btnUndo","btnClearMask","cutTools","btnCutAI","cutTapRange","cutTapSize","btnCutAuto","cutThr","cutThrOut","cutMat","cutBrushWidth","cutSize","cutMagicRange","cutMagicTolerance","btnCutUndo","btnCutClear","backgroundAI","backgroundStatus","backgroundFile","backgroundUseRow","backgroundUse","panel","btnClose","btnShowSetup","panelBackgroundStatus","panelBackgroundAI","tiltStart","perspective","btnFocusPick","btnFocusClear","focalRange","layerEnabled","layerFields","layerPart","layerOffset","layerOffsetText","layerReset","layerGuide","headYaw","headPitch","eyeTravel","pullReach","boneStretchOut","boneStretch","boneFollowOut","boneFollow","releaseSway","armMeshEnabled","legMeshEnabled","clothesAI","clothesStatus","armMeshSettings","armRestAI","armRestAIWorker","armRestStatus","armMeshSide","armRestPosition","armLength","armWidth","armDepth","armMeshHint","breathRate","breathGain","blinkRate","blinkGain","edgeBlur","btnSaveDepth","btnResetSettings","ver"];
const legacyKeys=["hangGain","softGain","setupOnOpen","autoBackground","viewStyle","parallax","pan","perspective","range","focalAuto","focal","autoCenter","invX","invY","panInv","orient","rigOn","sway","bounce","idle","gestures","mouthMotion","headYaw","headPitch","eyeTravel","puppetDrag","pullReach","releaseSway","breathRate","breathGain","blinkRate","blinkGain","edgeBlur","cutOn","shadow","shadowBlur","maxSide","renderScale","depthInvert","estBackend","estRes","hud"];
function region(a,b){const start=html.indexOf(a),end=html.indexOf(b,start+1);assert.ok(start>=0&&end>start,a);return html.slice(start,end);}
test('three tasks, old configuration/input IDs preserved but puppet tools inert',()=>{
 const ids=[...markup.matchAll(/\sid="([^"]+)"/g)].map(m=>m[1]),keys=[...markup.matchAll(/\sdata-k="([^"]+)"/g)].map(m=>m[1]);
 assert.equal(new Set(ids).size,ids.length);
 assert.equal(new Set(keys).size,keys.length);
 assert.ok(legacyIds.every(id=>ids.includes(id)));assert.ok(legacyKeys.every(id=>keys.includes(id)));
 const menu=region('<nav id="bar"','</nav>'),retired=region('<div id="retiredMotionControls"','<dialog id="volumeDialog"');
 assert.deepEqual([...menu.matchAll(/\sid="([^"]+)"/g)].map(m=>m[1]),['bar','viewMode','createMode','btnSettings']);
 assert.match(retired,/hidden inert aria-hidden="true"/);
 for(const id of ['layerEnabled','layerSample','armMeshEnabled','pullReach'])assert.ok(retired.includes('id="'+id+'"'));
 assert.match(region('<aside id="viewTray"','</aside>'),/id="tiltStart"/);
 assert.match(html,/const SEGMENTED_PUPPET_ENABLED = false;/);
 assert.match(region('function loadMotion(', 'function paintTarget('),/if\(CHARACTER_TOOLS_ENABLED\)loadPhotoEyes\(key\)/);
 assert.match(region('function endRigEdit(', 'const setupTitles'),/if\(CHARACTER_TOOLS_ENABLED&&editMode!=='cut'\)\{saveRig\(\);saveMask\(\);\}/);
});
test('iPad width/height layout and direct 45/90 routes without motion permission',()=>{
 const css=region('<style>','</style>'),modal=region('<dialog id="volumeDialog"','</dialog>');
 const angles=[...modal.matchAll(/data-volume-angle="([^"]+)"/g)].map(m=>+m[1]);
 assert.deepEqual(angles,[-90,-45,0,45,90]);
 assert.match(css,/grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
 assert.match(css,/max-height:480px\) and \(min-width:620px\)/);
 assert.match(region('<div id="start">','<nav id="bar"'),/id="startStep2"><button[^>]+id="btnVolumeSample"/);
 assert.match(html,/#showTaskMenu.*addEventListener\('click',showUI\)/);
});
test('actual guide distinguishes absent, loading and ready depth/contour',()=>{
 const code=region('function renderSetup() {','function showUI() {');
 const pre=`
 const img={src:{}},setup={src:img.src,active:true,step:0,checking:false};let depth=null,cut=null,motionReady=null,rigEdit=false,rig=null;
 const rows=['depth','cut','character','volume'].map(k=>({dataset:{ready:k},setAttribute(n,v){this[n]=v},removeAttribute(n){delete this[n]}}));
 const document={body:{classList:{toggle(){}}},querySelectorAll:()=>rows};const nodes={};const $=id=>nodes[id]??={};
 const setupTitles=['深度を用意','被写体の輪郭','骨格・表情（任意）','立体ビュー'];function syncFocalControls(){}
 `;
 const h=new Function(pre+code+`return {renderSetup,rows,nodes,setup,set(d,c,r){depth=d;cut=c;motionReady=r?img.src:null}}`)();
 h.renderSetup();assert.equal(h.nodes['#btnSetupNext'].disabled,true);
 h.set({},null,false);h.setup.step=1;h.renderSetup();assert.equal(h.nodes['#btnSetupEdit'].disabled,true);assert.equal(h.rows[0].textContent,'深度 ✓');
 h.set({},{},true);h.setup.step=2;h.renderSetup();assert.equal(h.rows[2]['aria-current'],'step');assert.equal(h.nodes['#btnSetupNext'].textContent,'省略して次へ');
 h.setup.step=3;h.renderSetup();assert.equal(h.rows[3]['aria-current'],'step');assert.equal(h.nodes['#btnSetupNext'].textContent,'立体で見る');
});
