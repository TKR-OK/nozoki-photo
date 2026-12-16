# Vendored viewer runtime

Built from Three.js npm package `three@0.175.0` (MIT; see THREE-LICENSE.txt) with esbuild 0.25.3. The app loads this script from its own origin and does not need a third-party runtime CDN.

Entry:
```js
export {WebGLRenderer,PerspectiveCamera,Scene,Color,Group,HemisphereLight,DirectionalLight,AmbientLight,Box3,Vector3,GridHelper,SRGBColorSpace,ACESFilmicToneMapping,AnimationMixer,LoadingManager,MathUtils} from 'three';
export {OrbitControls} from 'three/addons/controls/OrbitControls.js';
export {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
```

Build in an isolated directory containing the entry:
```bash
npm install --no-audit --no-fund three@0.175.0 esbuild@0.25.3
./node_modules/.bin/esbuild entry.mjs --bundle --minify --format=esm --target=safari16 --legal-comments=inline --outfile=runtime.mjs
```

