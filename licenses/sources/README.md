# Third-party source material

`three-0.170.0.tgz` is the unmodified npm source package for Three.js r170,
including `src/`, `examples/jsm/controls/OrbitControls.js`, package metadata and
MIT license. Source: https://registry.npmjs.org/three/-/three-0.170.0.tgz

SHA-256: `4a608a355dcaba72e0e5383cdc814303f5b6060b43c238cdf6932dceb699238d`

It accompanies the installable product package because the runtime Three.js modules are
minified esm.sh builds. Original Multinode modules are distributed as editable
source. There is no Multinode frontend build step.
The runtime OrbitControls import is adjusted to the adjacent local Three module.
This archive retains MIT and is not RMS-authored GPL code.

Room 3D also includes `TransformControls.mjs` from the same Three.js r170 package
(`examples/jsm/controls/TransformControls.js`). Its only vendor-source adaptation
is the bare `three` import, redirected to `../../../three.mjs`. The MIT license
is retained in `licenses/three-LICENSE.txt`.
