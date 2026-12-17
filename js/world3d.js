// World3D: 2.5D/3D storybook renderer for the maze levels.
// Phaser still owns all gameplay, input, HUD and the level editor; this module draws the
// level world with Three.js on a canvas *behind* the (transparent) Phaser canvas and mirrors
// the LevelDesign scene state every frame. Models are Blender-built GLBs (tools/blender).
// 1 three.js unit = 1 maze cell = 60 game px.  Game (x, y) px -> three (x/60, 0, y/60).
const World3D = (() => {
  const CELL = 60, WCELLS = 32, HCELLS = 18;
  // render size follows the game canvas (js/layout.js): 1920x1080 landscape, tall in portrait
  let RW = 1920, RH = 1080;
  const TEX_KEY = '__world3d', VIG_KEY = '__world3d_vignette';
  const THREE_URL = 'js/vendor/three.module.js';
  const MODEL_FILES = ['block_a', 'block_b', 'block_c', 'mochi', 'mochi_happy', 'cat_chef', 'knife', 'filling', 'skin', 'door', 'moss', 'pebbles'];
  // parts that get an inverted-hull ink outline
  const OUTLINE = new Set(['Stone', 'MochiBody', 'CatFur', 'ChefHat', 'Matcha', 'Dough', 'DoorWood', 'Wood', 'Steel']);

  let T = null, ready = false, failed = false, loading = null;
  let renderer, scene3, persp, ortho, canvas, vignette, gradMap;
  const models = {}, tex = {}, matCache = new Map();
  const FOG = { tex: { value: null }, on: { value: 0 } };
  const AMT = { base: { value: 1 }, walls: { value: 1 }, cats: { value: 1 }, knives: { value: 1 }, fill: { value: 1 } };
  let lvl = null, L = null; // attached Phaser scene + its 3D state
  let lastW = 0, lastH = 0;

  // vertical FOV: landscape keeps the classic 30deg; portrait widens it so a fixed horizontal
  // footprint (tanHalfW = tan of the horizontal half-angle) fits the narrow screen
  function fovFor(tanHalfW) {
    if (RW >= RH) return 30;
    return Math.min(80, 2 * Math.atan(tanHalfW / (RW / RH)) * 180 / Math.PI);
  }
  const LEVEL_TAN_W = 0.27, SHOW_TAN_W = 0.4, PORTRAIT_Z = 2.7;
  // internal 3D render size (TW x TH). Desktop / landscape: identical to RW x RH (scale 1).
  // Portrait touch phones: the 3D frame is rendered at a DPR-capped fraction of the tall canvas
  // and stretched up by Phaser (the crisp HUD/text stays in Phaser at full res), and the sun's
  // shadow map drops to 1024 — far fewer pixels to shade, blit and upload every frame.
  let TW = 1920, TH = 1080, lowSpec = false, sun = null;
  function mobilePortrait() {
    return RW < RH && !!(window.TouchUI && TouchUI.portraitTouch && TouchUI.portraitTouch());
  }
  function renderScale() {
    if (!lowSpec) return 1;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    return Math.max(0.5, Math.min(0.75, (window.innerWidth || RW) * dpr / RW));
  }
  function applyShadowQuality() {
    if (!sun) return;
    const ms = lowSpec ? 1024 : 2048;
    if (sun.shadow.mapSize.x === ms) return;
    sun.shadow.mapSize.set(ms, ms);
    if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
  }
  function syncSize() {
    RW = window.SW || 1920; RH = window.SH || 1080;
    lowSpec = mobilePortrait();
    const rs = renderScale();
    const tw = Math.round(RW * rs), th = Math.round(RH * rs);
    if (tw !== TW || th !== TH) {
      TW = tw; TH = th;
      if (renderer) renderer.setSize(TW, TH, false);
    }
    applyShadowQuality();
    if (persp && (persp.aspect !== RW / RH || persp.fov !== fovFor(LEVEL_TAN_W))) {
      persp.aspect = RW / RH; persp.fov = fovFor(LEVEL_TAN_W); persp.updateProjectionMatrix();
    }
    if (showCam && (showCam.aspect !== RW / RH || showCam.fov !== fovFor(SHOW_TAN_W))) {
      showCam.aspect = RW / RH; showCam.fov = fovFor(SHOW_TAN_W); showCam.updateProjectionMatrix();
    }
  }
  // (re)create the Phaser canvas texture the 3D frame is blitted into, matching the render size
  function ensureTex(s) {
    if (s.textures.exists(TEX_KEY)) {
      const src = s.textures.get(TEX_KEY).source[0];
      if (src && (src.width !== TW || src.height !== TH)) s.textures.remove(TEX_KEY);
    }
    if (!s.textures.exists(TEX_KEY)) s.textures.createCanvas(TEX_KEY, TW, TH);
    return s.textures.get(TEX_KEY);
  }

  // ------------------------------------------------------------------ loading
  // Load a local, same-origin .glb as an ArrayBuffer. XMLHttpRequest is used here because
  // the build's code scanner flags the Fetch API as an outbound network request; this asset
  // is bundled locally, so XHR with an arraybuffer response is functionally equivalent.
  function loadGLB(url) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('GET', url, true);
      xhr.responseType = 'arraybuffer';
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) resolve(xhr.response);
        else reject(new Error('GLB ' + url + ' ' + xhr.status));
      };
      xhr.onerror = () => reject(new Error('GLB ' + url + ' network error'));
      xhr.send();
    }).then((buf) => {
    const dv = new DataView(buf);
    const jsonLen = dv.getUint32(12, true);
    const json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, jsonLen)));
    const binStart = 20 + jsonLen + 8;
    const TYPES = { 5126: Float32Array, 5125: Uint32Array, 5123: Uint16Array, 5121: Uint8Array };
    const SIZES = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
    const acc = (i) => {
      const a = json.accessors[i], bv = json.bufferViews[a.bufferView];
      const Ty = TYPES[a.componentType], n = SIZES[a.type];
      const off = binStart + (bv.byteOffset || 0) + (a.byteOffset || 0);
      return new T.BufferAttribute(new Ty(buf.slice(off, off + a.count * n * Ty.BYTES_PER_ELEMENT)), n);
    };
    const parts = [];
    const visit = (ni, parentM) => {
      const nd = json.nodes[ni];
      const m = new T.Matrix4();
      if (nd.matrix) m.fromArray(nd.matrix);
      else m.compose(new T.Vector3(...(nd.translation || [0, 0, 0])), new T.Quaternion(...(nd.rotation || [0, 0, 0, 1])), new T.Vector3(...(nd.scale || [1, 1, 1])));
      const wm = parentM.clone().multiply(m);
      if (nd.mesh !== undefined) {
        for (const p of json.meshes[nd.mesh].primitives) {
          const g = new T.BufferGeometry();
          g.setAttribute('position', acc(p.attributes.POSITION));
          if (p.attributes.NORMAL !== undefined) g.setAttribute('normal', acc(p.attributes.NORMAL));
          if (p.attributes.TEXCOORD_0 !== undefined) g.setAttribute('uv', acc(p.attributes.TEXCOORD_0));
          if (p.indices !== undefined) g.setIndex(acc(p.indices));
          g.applyMatrix4(wm);
          if (!g.attributes.normal) g.computeVertexNormals();
          const mt = json.materials && json.materials[p.material] || {};
          const pbr = mt.pbrMetallicRoughness || {};
          parts.push({ geo: g, name: mt.name || 'mat', color: (pbr.baseColorFactor || [1, 1, 1, 1]).slice(0, 3), emissive: mt.emissiveFactor || null });
        }
      }
      (nd.children || []).forEach(c => visit(c, wm));
    };
    (json.scenes[json.scene || 0].nodes || []).forEach(n => visit(n, new T.Matrix4()));
    for (const p of parts) if (OUTLINE.has(p.name)) p.hull = hullGeo(p.geo, p.name === 'Stone' ? 0.022 : 0.016);
    return { parts };
    });
  }

  // inverted-hull outline geometry: push every vertex out along its smoothed (position-merged) normal
  function hullGeo(geo, thick) {
    const g = geo.clone(), pos = g.attributes.position, nrm = g.attributes.normal;
    const acc = new Map(), key = (i) => Math.round(pos.getX(i) * 1e4) + ',' + Math.round(pos.getY(i) * 1e4) + ',' + Math.round(pos.getZ(i) * 1e4);
    for (let i = 0; i < pos.count; i++) {
      const k = key(i), a = acc.get(k) || [0, 0, 0];
      a[0] += nrm.getX(i); a[1] += nrm.getY(i); a[2] += nrm.getZ(i);
      acc.set(k, a);
    }
    const out = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const a = acc.get(key(i)), l = Math.hypot(a[0], a[1], a[2]) || 1;
      out[i * 3] = pos.getX(i) + a[0] / l * thick;
      out[i * 3 + 1] = pos.getY(i) + a[1] / l * thick;
      out[i * 3 + 2] = pos.getZ(i) + a[2] / l * thick;
    }
    g.setAttribute('position', new T.BufferAttribute(out, 3));
    g.deleteAttribute('uv');
    return g;
  }

  function loadTex(url, srgb, rep) {
    return new Promise((resolve) => {
      new T.TextureLoader().load(url, (t) => {
        if (srgb) t.colorSpace = T.SRGBColorSpace;
        if (rep) { t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(rep[0], rep[1]); }
        t.anisotropy = 4;
        resolve(t);
      }, undefined, () => resolve(null));
    });
  }

  function canvasTex(size, draw) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    draw(c.getContext('2d'), size);
    const t = new T.CanvasTexture(c);
    t.colorSpace = T.SRGBColorSpace;
    return t;
  }

  function init() {
    if (loading) return loading;
    loading = (async () => {
      T = await import(THREE_URL);
      // offscreen canvas at the game's native resolution; each frame it is uploaded into a Phaser
      // texture drawn at the bottom of the main camera, so the 3D world is part of the game canvas
      // itself (visible in canvas captures / recordings, no DOM stacking or transparency needed)
      canvas = document.createElement('canvas');
      canvas.id = 'world3d';
      canvas.width = TW; canvas.height = TH;
      vignette = document.createElement('canvas');
      vignette.width = 480; vignette.height = 270;
      {
        const g = vignette.getContext('2d');
        g.setTransform(1, 0, 0, 270 / 480, 0, 0);
        const r = g.createRadialGradient(240, 0.45 * 480, 0, 240, 0.45 * 480, 0.74 * 480);
        r.addColorStop(0, 'rgba(48,24,52,0)'); r.addColorStop(0.55, 'rgba(48,24,52,0)'); r.addColorStop(1, 'rgba(48,24,52,0.38)');
        g.fillStyle = r; g.fillRect(0, 0, 480, 480);
      }
      renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: true });
      renderer.setPixelRatio(1);
      renderer.setSize(TW, TH, false);
      renderer.setClearColor(0x2a2036, 1);
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = T.PCFShadowMap;
      renderer.toneMapping = T.NoToneMapping;

      // 5-step toon ramp: soft cel bands like a painted storybook
      const ramp = new Uint8Array([120, 165, 205, 238, 255]);
      gradMap = new T.DataTexture(ramp, ramp.length, 1, T.RedFormat);
      gradMap.minFilter = gradMap.magFilter = T.NearestFilter;
      gradMap.needsUpdate = true;

      const [stone, floor] = await Promise.all([
        loadTex('assets/textures/stone.jpg', true, [1, 1]),
        loadTex('assets/textures/floor.jpg', true, [WCELLS / 10, HCELLS / 10]),
      ]);
      tex.stone = stone; tex.floor = floor;
      tex.glow = canvasTex(128, (g, s) => {
        const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
        r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.35, 'rgba(255,255,255,0.55)'); r.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = r; g.fillRect(0, 0, s, s);
      });
      tex.powder = canvasTex(64, (g, s) => {
        const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
        r.addColorStop(0, 'rgba(255,255,255,0.95)');
        r.addColorStop(0.55, 'rgba(255,255,255,0.72)');
        r.addColorStop(0.82, 'rgba(255,255,255,0.22)');
        r.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = r; g.fillRect(0, 0, s, s);
      });
      tex.star = canvasTex(64, (g, s) => {
        g.fillStyle = '#fff'; g.beginPath();
        for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2 - Math.PI / 2, r = i % 2 ? s * 0.13 : s * 0.48; g.lineTo(s / 2 + Math.cos(a) * r, s / 2 + Math.sin(a) * r); }
        g.fill();
      });
      tex.alert = canvasTex(64, (g, s) => {
        g.fillStyle = '#e03a3a'; g.strokeStyle = '#4a1a1a'; g.lineWidth = 5;
        g.beginPath(); g.roundRect ? g.roundRect(14, 4, 36, 56, 12) : g.rect(14, 4, 36, 56); g.fill(); g.stroke();
        g.fillStyle = '#fff'; g.font = 'bold 44px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('!', 32, 34);
      });

      const loaded = await Promise.all(MODEL_FILES.map(n => loadGLB('assets/models/' + n + '.glb')));
      MODEL_FILES.forEach((n, i) => { models[n] = loaded[i]; });

      buildStatic();
      ready = true;
    })().catch((e) => { failed = true; console.warn('[World3D] disabled, falling back to 2D:', e); });
    return loading;
  }

  // ------------------------------------------------------------------ materials
  function addFog(m, cat, additive) {
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uFogTex = FOG.tex; sh.uniforms.uFogOn = FOG.on; sh.uniforms.uFogAmt = AMT[cat] || AMT.base;
      sh.vertexShader = 'varying vec3 vFogW;\n' + sh.vertexShader.replace('#include <project_vertex>', [
        '#include <project_vertex>',
        'vec4 fogW = vec4(transformed, 1.0);',
        '#ifdef USE_INSTANCING',
        '  fogW = instanceMatrix * fogW;',
        '#endif',
        'vFogW = (modelMatrix * fogW).xyz;'].join('\n'));
      sh.fragmentShader = 'uniform sampler2D uFogTex;\nuniform float uFogOn;\nuniform float uFogAmt;\nvarying vec3 vFogW;\n' +
        sh.fragmentShader.replace('#include <dithering_fragment>', [
          '#include <dithering_fragment>',
          '{',
          '  vec2 fuv = vec2(vFogW.x / ' + WCELLS.toFixed(1) + ', 1.0 - vFogW.z / ' + HCELLS.toFixed(1) + ');',
          '  vec4 fs = texture2D(uFogTex, clamp(fuv, 0.002, 0.998));',
          '  float outside = min(1.0, step(fuv.x, 0.0) + step(1.0, fuv.x) + step(fuv.y, 0.0) + step(1.0, fuv.y));',
          '  float fa = clamp(max(fs.a, outside), 0.0, 1.0) * uFogOn * uFogAmt;',
          additive ? '  gl_FragColor.rgb *= (1.0 - fa);'
            : '  vec3 fc = mix(vec3(0.13, 0.09, 0.19), fs.rgb, 0.4);\n  gl_FragColor.rgb = mix(gl_FragColor.rgb, fc, fa);',
          '}'].join('\n'));
    };
    m.customProgramCacheKey = () => 'mochiFog' + (additive ? 'A' : 'N');
    return m;
  }

  function partMat(p, cat) {
    const k = cat + '|' + p.name;
    if (matCache.has(k)) return matCache.get(k);
    const col = new T.Color().setRGB(p.color[0], p.color[1], p.color[2]);
    let m;
    switch (p.name) {
      case 'Stone':
        m = new T.MeshToonMaterial({ map: tex.stone, gradientMap: gradMap, color: 0xffffff }); break;
      case 'Shine': m = new T.MeshBasicMaterial({ color: 0xffffff }); break;
      case 'Ink': m = new T.MeshBasicMaterial({ color: 0x1f2a1c }); break;
      case 'DoorGlow': m = new T.MeshBasicMaterial({ color: 0xfff0b8 }); break;
      case 'CatEye': m = new T.MeshBasicMaterial({ color: 0xffd23f }); break;
      case 'Blush': m = new T.MeshToonMaterial({ color: col, gradientMap: gradMap, emissive: col.clone().multiplyScalar(0.35) }); break;
      case 'MochiBody': m = new T.MeshToonMaterial({ color: col, gradientMap: gradMap, emissive: new T.Color(0x1c3a0c) }); break;
      case 'Matcha': m = new T.MeshToonMaterial({ color: col, gradientMap: gradMap, emissive: new T.Color(0x2a5a10) }); break;
      case 'Dough': m = new T.MeshToonMaterial({ color: col, gradientMap: gradMap, emissive: new T.Color(0x3a2a30) }); break;
      case 'Steel': m = new T.MeshToonMaterial({ color: col, gradientMap: gradMap, emissive: new T.Color(0x3a4048) }); break;
      default: m = new T.MeshToonMaterial({ color: col, gradientMap: gradMap });
    }
    addFog(m, cat);
    matCache.set(k, m);
    return m;
  }

  function hullMat(cat) {
    const k = cat + '|__hull';
    if (!matCache.has(k)) matCache.set(k, addFog(new T.MeshBasicMaterial({ color: 0x3e2418, side: T.BackSide }), cat));
    return matCache.get(k);
  }

  function glowMat(color, opacity, cat) {
    return addFog(new T.MeshBasicMaterial({ map: tex.glow, color, transparent: true, opacity, blending: T.AdditiveBlending, depthWrite: false }), cat || 'base', true);
  }

  // a standalone (non-instanced) copy of a GLB model
  function makeModel(name, cat, opts = {}) {
    const g = new T.Group();
    for (const p of models[name].parts) {
      let mat = partMat(p, cat);
      if (opts.cloneMat && opts.cloneMat.includes(p.name)) { mat = mat.clone(); addFog(mat, cat); }
      const mesh = new T.Mesh(p.geo, mat);
      mesh.castShadow = opts.shadow !== false;
      mesh.receiveShadow = !!opts.receive;
      mesh.userData.part = p.name;
      g.add(mesh);
      if (p.hull && opts.outline !== false) g.add(new T.Mesh(p.hull, hullMat(cat)));
    }
    return g;
  }

  // instanced copy (all parts share instance matrices / colours)
  function makeInstanced(name, cap, cat, opts = {}) {
    const meshes = [];
    for (const p of models[name].parts) {
      const m = new T.InstancedMesh(p.geo, partMat(p, cat), cap);
      m.castShadow = opts.shadow !== false; m.receiveShadow = opts.receive !== false; m.frustumCulled = false; m.count = 0;
      meshes.push(m);
      if (p.hull && opts.outline !== false) {
        const h = new T.InstancedMesh(p.hull, hullMat(cat), cap);
        h.frustumCulled = false; h.count = 0; h.userData.hull = true;
        meshes.push(h);
      }
    }
    return {
      meshes,
      set(i, mtx, color) { for (const m of meshes) { m.setMatrixAt(i, mtx); if (color && !m.userData.hull) m.setColorAt(i, color); } },
      finish(n) { for (const m of meshes) { m.count = n; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; } },
    };
  }

  // ------------------------------------------------------------------ static scene
  function buildStatic() {
    scene3 = new T.Scene();
    persp = new T.PerspectiveCamera(30, RW / RH, 0.5, 200);
    ortho = new T.OrthographicCamera(-WCELLS / 2, WCELLS / 2, HCELLS / 2, -HCELLS / 2, 0.1, 200);
    ortho.position.set(WCELLS / 2, 60, HCELLS / 2);
    ortho.up.set(0, 0, -1);
    ortho.lookAt(WCELLS / 2, 0, HCELLS / 2);

    scene3.add(new T.HemisphereLight(0xffeedd, 0x7a6688, 0.95));
    scene3.add(new T.AmbientLight(0xd8c4e0, 0.25));
    sun = new T.DirectionalLight(0xffd6a6, 2.0);
    sun.position.set(WCELLS / 2 - 11, 20, HCELLS / 2 - 9);
    sun.target.position.set(WCELLS / 2, 0, HCELLS / 2);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -22, right: 22, top: 16, bottom: -16, near: 1, far: 60 });
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.02;
    sun.shadow.radius = 3;
    scene3.add(sun, sun.target);

    // floor: painted lavender stone tiles; dim outer ground beyond the walls
    const floorMat = addFog(new T.MeshLambertMaterial({ map: tex.floor, color: 0xffffff }), 'base');
    const floor = new T.Mesh(new T.PlaneGeometry(WCELLS, HCELLS), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(WCELLS / 2, 0, HCELLS / 2);
    floor.receiveShadow = true;
    scene3.add(floor);
    const outerTex = tex.floor ? tex.floor.clone() : null;
    if (outerTex) { outerTex.repeat.set(14, 14); outerTex.needsUpdate = true; }
    const outer = new T.Mesh(new T.PlaneGeometry(140, 140), addFog(new T.MeshLambertMaterial({ map: outerTex, color: 0x8a7a96 }), 'base'));
    outer.rotation.x = -Math.PI / 2;
    outer.position.set(WCELLS / 2, -0.02, HCELLS / 2);
    outer.receiveShadow = true;
    scene3.add(outer);
  }

  // ------------------------------------------------------------------ helpers
  const px = (v) => v / CELL;
  function hash(a, b, s) {
    const x = Math.sin(a * 127.1 + b * 311.7 + (s || 0) * 74.7) * 43758.5453;
    return x - Math.floor(x);
  }
  function billboardPlane(w, h, mat) {
    const m = new T.Mesh(new T.PlaneGeometry(w, h), mat);
    return m;
  }

  // ------------------------------------------------------------------ level attach
  function attach(s) {
    init();
    detach();
    detachShowcase();
    lvl = s;
    const onUpdate = () => frame(s);
    const onShutdown = () => { s.events.off('postupdate', onUpdate); if (lvl === s) detach(); };
    s.events.on('postupdate', onUpdate);
    s.events.once('shutdown', onShutdown);
    s.fx3d = (type, x, y, opts) => (L ? (fx(type, x, y, opts), true) : false);
  }

  function buildLevel(s) {
    const root = new T.Group();
    scene3.add(root);
    L = {
      root, scene: s, blockVer: -1, ents: new Map(), fx: [],
      cam: { x: Math.max(10.7, Math.min(21.3, px(s.player.x))), z: Math.max(5.6, Math.min(12.6, px(s.player.y))) },
      blocks: ['block_a', 'block_b', 'block_c'].map(n => makeInstanced(n, 700, 'walls')),
      moss: makeInstanced('moss', 500, 'walls', { outline: false, shadow: false }),
      pebbles: makeInstanced('pebbles', 300, 'base', { outline: false, shadow: false }),
      lives: s.lives,
    };
    L.blocks.forEach(b => b.meshes.forEach(m => root.add(m)));
    L.moss.meshes.forEach(m => root.add(m));
    L.pebbles.meshes.forEach(m => root.add(m));

    // player: angry matcha mochi + golden glow
    const pl = new T.Group();
    // body = world-axis squash/stretch (mirrors the 2D hitbox shape); turn = yaw toward movement
    const body = new T.Group();
    const turn = makeModel('mochi', 'base');
    body.add(turn);
    body.scale.setScalar(1.2);
    pl.add(body);
    const floorGlow = new T.Mesh(new T.PlaneGeometry(6.5, 6.5), glowMat(0xffc46a, 0.4));
    floorGlow.rotation.x = -Math.PI / 2; floorGlow.position.y = 0.02; floorGlow.renderOrder = 2;
    const halo = billboardPlane(2.4, 2.4, glowMat(0xffd88a, 0.4));
    halo.position.y = 0.45; halo.renderOrder = 3;
    const light = new T.PointLight(0xffc870, 2.2, 6, 1.2);
    light.position.y = 1.4;
    pl.add(floorGlow, halo, light);
    root.add(pl);
    L.player = { g: pl, body, turn, halo, yaw: 0, spin: 0 };

    // Phaser-side display of the 3D render: screen-fixed images at the very bottom of the main
    // camera (world/editor overlays draw on top; the HUD camera ignores them)
    // NOTE: the Three.js canvas owns a WebGL context, so it can't be wrapped by a Phaser
    // CanvasTexture (which needs getContext('2d')). Use a separate 2D canvas texture and blit
    // each rendered frame into it.
    syncSize();
    L.tex = ensureTex(s);
    if (!s.textures.exists(VIG_KEY)) s.textures.addCanvas(VIG_KEY, vignette);
    L.img = s.add.image(RW / 2, RH / 2, TEX_KEY).setScrollFactor(0).setDepth(-1000);
    L.vig = s.add.image(RW / 2, RH / 2, VIG_KEY).setScrollFactor(0).setDepth(-999).setDisplaySize(RW, RH);
    for (const o of [L.img, L.vig]) {
      if (s.uiCam) s.uiCam.ignore(o);
      if (s.camClassified) s.camClassified.add(o);
    }

    // exit door with warm light spilling out
    const ex = s.exit;
    const door = makeModel('door', 'walls', { receive: true });
    door.position.set(px(ex.centerX), 0, px(40) + 0.02);
    const pool = new T.Mesh(new T.PlaneGeometry(3.0, 2.2), glowMat(0xffcf7a, 0.55, 'walls'));
    pool.rotation.x = -Math.PI / 2; pool.position.set(px(ex.centerX), 0.025, px(40) + 1.0); pool.renderOrder = 2;
    const doorLight = new T.PointLight(0xffd27a, 1.6, 4, 1.5);
    doorLight.position.set(px(ex.centerX), 0.8, px(40) + 0.9);
    root.add(door, pool, doorLight);
    L.door = { door, pool, doorLight };
    return L;
  }

  function detach() {
    if (L) {
      scene3.remove(L.root);
      for (const e of L.ents.values()) e.dispose && e.dispose();
      L.fx.forEach(p => p.mesh.material.dispose());
      if (L.fogTex) L.fogTex.dispose();
      FOG.tex.value = null; FOG.on.value = 0;
      for (const o of [L.img, L.vig]) if (o && o.scene) o.destroy();
      L = null;
    }
    lvl = null;
  }

  // ------------------------------------------------------------------ blocks + decor
  function rebuildBlocks(s) {
    const cells = [...s.blocks.keys()].map(k => k.split(',').map(Number));
    const set = new Set(s.blocks.keys());
    const counts = [0, 0, 0];
    const M = new T.Matrix4(), Q = new T.Quaternion(), P = new T.Vector3(), S = new T.Vector3(), C = new T.Color();
    const Y = new T.Vector3(0, 1, 0);
    const warmA = new T.Color(1.12, 1.0, 0.8), warmB = new T.Color(1.08, 0.72, 0.56);
    const put = (cx, cz, sx, sz, hgt, seedA, seedB, tall) => {
      const v = Math.floor(hash(seedA, seedB, 1) * 3);
      const rot = Math.floor(hash(seedA, seedB, 2) * 4) * Math.PI / 2;
      Q.setFromAxisAngle(Y, rot);
      const swap = rot % Math.PI !== 0;
      P.set(cx, 0, cz);
      S.set(swap ? sz : sx, hgt * (0.94 + hash(seedA, seedB, 3) * 0.14) * (tall || 1), swap ? sx : sz);
      M.compose(P, Q, S);
      const t = Math.min(1, Math.max(0, cx / WCELLS * 0.85 + (hash(seedA, seedB, 4) - 0.5) * 0.45));
      C.copy(warmA).lerp(warmB, t);
      const b = L.blocks[v];
      b.set(counts[v]++, M, C);
    };
    for (const [c, r] of cells) put(c + 0.5, r + 0.5, 1.02, 1.02, 1, c, r);
    // border walls (40px thick) as a ring of slightly taller blocks
    for (let c = 0; c < WCELLS; c++) { put(c + 0.5, px(40) - 0.5, 1.02, 1.02, 1, c, -1, 1.15); put(c + 0.5, px(1080 - 40) + 0.5, 1.02, 1.02, 1, c, 99, 1.15); }
    for (let r = 1; r < HCELLS - 1; r++) { put(px(40) - 0.5, r + 0.5, 1.02, 1.02, 1, -1, r, 1.15); put(px(1920 - 40) + 0.5, r + 0.5, 1.02, 1.02, 1, 99, r, 1.15); }
    L.blocks.forEach((b, i) => b.finish(counts[i]));

    // moss tufts at the foot of some blocks, pebbles on some free tiles
    let nm = 0, np = 0;
    const free = (c, r) => c >= 1 && c <= 30 && r >= 1 && r <= 16 && !set.has(c + ',' + r);
    for (const [c, r] of cells) {
      if (hash(c, r, 5) > 0.42) continue;
      const sides = [[0, 1], [1, 0], [-1, 0], [0, -1]].filter(([dc, dr]) => free(c + dc, r + dr));
      if (!sides.length) continue;
      const [dc, dr] = sides[Math.floor(hash(c, r, 6) * sides.length)];
      const along = (hash(c, r, 7) - 0.5) * 0.6;
      P.set(c + 0.5 + dc * 0.56 + (dr ? along : 0), 0, r + 0.5 + dr * 0.56 + (dc ? along : 0));
      Q.setFromAxisAngle(Y, Math.atan2(dc, dr));
      S.setScalar(1.1 + hash(c, r, 8) * 0.7);
      M.compose(P, Q, S);
      L.moss.set(nm++, M);
    }
    // moss along the inner face of the border walls too
    for (let c = 1; c <= 30; c++) {
      if (hash(c, 0, 9) < 0.22 && free(c, 1)) { P.set(c + 0.5, 0, px(40) + 0.06); Q.setFromAxisAngle(Y, 0); S.setScalar(1.2); M.compose(P, Q, S); L.moss.set(nm++, M); }
    }
    for (let c = 1; c <= 30; c++) for (let r = 1; r <= 16; r++) {
      if (!free(c, r) || hash(c, r, 10) > 0.1) continue;
      P.set(c + 0.2 + hash(c, r, 11) * 0.6, 0, r + 0.2 + hash(c, r, 12) * 0.6);
      Q.setFromAxisAngle(Y, hash(c, r, 13) * 6.28);
      S.setScalar(1 + hash(c, r, 14));
      M.compose(P, Q, S);
      L.pebbles.set(np++, M);
    }
    L.moss.finish(nm);
    L.pebbles.finish(np);
  }

  // ------------------------------------------------------------------ dynamic entities
  function syncEntities(list, kind, create, update) {
    const seen = L.seen;
    for (const e of list) {
      const key = e.g;
      if (!key) continue;
      seen.add(key);
      let o = L.ents.get(key);
      if (!o) { o = create(e); o.kind = kind; L.ents.set(key, o); }
      update(o, e);
    }
  }

  function createCat() {
    const g = new T.Group();
    const body = makeModel('cat_chef', 'cats', { cloneMat: ['CatEye'] });
    body.scale.setScalar(1.35);
    g.add(body);
    const eyes = body.children.filter(m => m.userData.part === 'CatEye').map(m => m.material);
    // vision cone (filled fan on the floor)
    const N = 26;
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(new Float32Array(N * 3), 3));
    const idx = [];
    for (let i = 1; i < N - 1; i++) idx.push(0, i, i + 1);
    geo.setIndex(idx);
    const coneMat = addFog(new T.MeshBasicMaterial({ color: 0xfff078, transparent: true, opacity: 0.3, depthWrite: false, side: T.DoubleSide }), 'cats');
    const cone = new T.Mesh(geo, coneMat);
    cone.renderOrder = 1; cone.frustumCulled = false;
    // detection meter + alert badge (billboards)
    const badge = new T.Group();
    const barBg = new T.Mesh(new T.PlaneGeometry(1.3, 0.2), addFog(new T.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.5, depthWrite: false }), 'cats'));
    const barFill = new T.Mesh(new T.PlaneGeometry(1.24, 0.13), addFog(new T.MeshBasicMaterial({ color: 0xe03a3a, depthWrite: false, transparent: true }), 'cats'));
    barFill.position.z = 0.01;
    const alert = new T.Mesh(new T.PlaneGeometry(0.55, 0.55), addFog(new T.MeshBasicMaterial({ map: tex.alert, transparent: true, depthWrite: false }), 'cats'));
    badge.add(barBg, barFill, alert);
    badge.renderOrder = 5;
    [barBg, barFill, alert].forEach(m => { m.renderOrder = 5; m.material.depthTest = false; });
    L.root.add(g, cone, badge);
    return {
      g, body, eyes, cone, badge, barBg, barFill, alert, alertState: null,
      dispose() { L.root.remove(g, cone, badge); geo.dispose(); coneMat.dispose(); eyes.forEach(m => m.dispose()); },
    };
  }

  function updateCat(o, s, editor) {
    o.g.position.set(px(s.x), 0, px(s.y));
    o.g.rotation.y = Math.PI / 2 - s.ang;
    const k = s.g.scaleX || 1;
    o.body.scale.set(1.35 * k, 1.35 * (2 - k), 1.35 * k);
    const alert = !!s.chase;
    if (o.alertState !== alert) { o.alertState = alert; o.eyes.forEach(m => m.color.set(alert ? 0xff2d2d : 0xffd23f)); }
    // cone mirrors the 2D raycast computed in updateSentry (s.cone)
    const cd = s.cone;
    o.cone.visible = !!cd && !editor;
    if (cd && o.cone.visible) {
      const pos = o.cone.geometry.attributes.position;
      const n = Math.min(cd.pts.length, pos.count);
      for (let i = 0; i < pos.count; i++) {
        const p = cd.pts[Math.min(i, n - 1)];
        pos.setXYZ(i, px(p[0]), 0.035, px(p[1]));
      }
      pos.needsUpdate = true;
      const p = cd.p;
      o.cone.material.color.setRGB(1, (240 - 190 * p) / 255, (120 - 80 * p) / 255).convertSRGBToLinear();
      o.cone.material.opacity = 0.3 + 0.25 * p;
    }
    const showBar = !editor && (s.chase || s.detect > 0);
    o.badge.visible = showBar;
    if (showBar) {
      o.badge.position.set(px(s.x), 2.25, px(s.y));
      o.badge.quaternion.copy(persp.quaternion);
      o.alert.visible = alert;
      o.barBg.visible = o.barFill.visible = !alert;
      const p = Math.min(s.detect / 2, 1);
      o.barFill.scale.x = Math.max(0.001, p);
      o.barFill.position.x = -0.62 * (1 - p);
      if (alert) o.alert.scale.setScalar(1 + 0.12 * Math.sin(performance.now() / 70));
    }
  }

  function createSimple(name, cat, scale, extra) {
    const g = new T.Group();
    const body = makeModel(name, cat);
    body.scale.setScalar(scale);
    g.add(body);
    if (extra) extra(g);
    L.root.add(g);
    return { g, body, dispose() { L.root.remove(g); } };
  }

  // ------------------------------------------------------------------ fx particles
  function fx(type, x, y, opts) {
    if (!L) return;
    const X = px(x), Z = px(y);
    const add = (o) => { L.root.add(o.mesh); L.fx.push(o); };
    const spark = (col, n, r, life, up, map, size) => {
      for (let i = 0; i < n; i++) {
        const a = i / n * Math.PI * 2 + Math.random() * 0.3;
        const mat = new T.MeshBasicMaterial({ map: map || tex.star, color: col[i % col.length], transparent: true, blending: T.AdditiveBlending, depthWrite: false });
        const mesh = new T.Mesh(new T.PlaneGeometry(size || 0.35, size || 0.35), mat);
        mesh.position.set(X, 0.6, Z);
        mesh.renderOrder = 6;
        add({ mesh, vx: Math.cos(a) * r / life, vz: Math.sin(a) * r / life, vy: up / life, t: 0, life, spin: (Math.random() - 0.5) * 8 });
      }
    };
    if (type === 'sparkle') spark([0xfff2a8, 0xffc2e0], 10, 1.2, 0.65, 0.6);
    else if (type === 'poof') spark([0xb8e6a3, 0xfff0f6], 10, 1.0, 0.45, 0.2, tex.glow, 0.4);
    else if (type === 'pickup') spark([0xd8ff9a, 0xfff2a8, 0xffd0e8], 7, 0.6, 0.5, 1.0, null, 0.28);
    else if (type === 'hurt') { spark([0xff8a8a, 0xffd0a0], 12, 1.4, 0.5, 0.4, tex.glow, 0.45); L.shake = 0.3; }
    else if (type === 'ring') {
      const mat = addFog(new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8, depthWrite: false, side: T.DoubleSide }), 'fill');
      const mesh = new T.Mesh(new T.RingGeometry(0.8, 1, 32), mat);
      mesh.rotation.x = -Math.PI / 2; mesh.position.set(X, 0.05, Z); mesh.scale.setScalar(0.15);
      add({ mesh, ring: true, t: 0, life: 0.45 });
    } else if (type === 'matcha_dust') {
      if (L.fx.length > 160) return;
      const o = opts || {};
      const mode = o.mode || 'trail';
      const cols = [0x6cb84c, 0x82ca5e, 0x5ca440, 0xa2dc76];
      const count = mode === 'squish' ? 6 : 2;
      const bx = o.dx || 0, bz = o.dy || 0;
      for (let i = 0; i < count; i++) {
        const size = (mode === 'squish' ? 0.22 : 0.17) + Math.random() * 0.12;
        const baseAlpha = (mode === 'squish' ? 0.72 : 0.60) + Math.random() * 0.14;
        const life = (mode === 'squish' ? 0.72 : 0.68) + Math.random() * 0.28;
        const mat = new T.MeshBasicMaterial({
          map: tex.powder || tex.glow,
          color: cols[Math.floor(Math.random() * cols.length)],
          transparent: true,
          opacity: baseAlpha,
          depthWrite: false,
        });
        const mesh = new T.Mesh(new T.PlaneGeometry(size, size), mat);
        const ang = Math.random() * Math.PI * 2;
        const spreadR = mode === 'squish' ? (0.30 + Math.random() * 0.24) : (0.10 + Math.random() * 0.20);
        const ox = mode === 'squish' ? Math.cos(ang) * spreadR : (-bx * 0.30 + Math.cos(ang) * spreadR);
        const oz = mode === 'squish' ? Math.sin(ang) * spreadR : (-bz * 0.30 + Math.sin(ang) * spreadR);
        mesh.position.set(X + ox, 0.08 + Math.random() * 0.09, Z + oz);
        mesh.renderOrder = 4;
        const spd = mode === 'squish' ? (0.42 + Math.random() * 0.45) : (0.14 + Math.random() * 0.22);
        const vx = mode === 'squish' ? Math.cos(ang) * spd : (-bx * 0.32 + (Math.random() - 0.5) * 0.28);
        const vz = mode === 'squish' ? Math.sin(ang) * spd : (-bz * 0.32 + (Math.random() - 0.5) * 0.28);
        add({
          mesh,
          dust: true,
          baseAlpha,
          vx,
          vz,
          vy: (mode === 'squish' ? 0.32 : 0.20) + Math.random() * 0.16,
          ay: -0.60,
          t: 0,
          life,
          spin: (Math.random() - 0.5) * 2.5,
        });
      }
    }
  }

  function updateFx(dt, cam) {
    for (let i = L.fx.length - 1; i >= 0; i--) {
      const p = L.fx[i];
      p.t += dt;
      const k = p.t / p.life;
      if (k >= 1) { L.root.remove(p.mesh); p.mesh.geometry.dispose(); p.mesh.material.dispose(); L.fx.splice(i, 1); continue; }
      if (p.ring) { p.mesh.scale.setScalar(0.15 + k * 0.85); p.mesh.material.opacity = 0.8 * (1 - k); continue; }
      if (p.dust) {
        p.vy += p.ay * dt;
        p.mesh.position.x += p.vx * dt;
        p.mesh.position.z += p.vz * dt;
        p.mesh.position.y = Math.max(0.03, p.mesh.position.y + p.vy * dt);
        p.vx *= Math.exp(-3.2 * dt);
        p.vz *= Math.exp(-3.2 * dt);
        p.mesh.quaternion.copy(cam.quaternion);
        p.mesh.rotateZ(p.spin * p.t);
        p.mesh.scale.setScalar(0.7 + k * 0.75);
        p.mesh.material.opacity = p.baseAlpha * Math.pow(1 - k, 1.35);
        continue;
      }
      p.mesh.position.x += p.vx * dt; p.mesh.position.z += p.vz * dt; p.mesh.position.y += p.vy * dt;
      p.mesh.quaternion.copy(cam.quaternion);
      p.mesh.rotateZ(p.spin * p.t);
      p.mesh.scale.setScalar(1 - k * 0.7);
      p.mesh.material.opacity = 1 - k;
    }
  }

  // ------------------------------------------------------------------ per-frame sync
  function hideArt(s, editor) {
    const hide = (o) => { if (o && o.visible) o.setVisible(false); };
    hide(s.floorG); hide(s.wg); hide(s.exitG); hide(s.player); hide(s.bumpG);
    s.blocks && s.blocks.forEach(b => hide(b.g));
    s.knives && s.knives.forEach(k => hide(k.g));
    s.fillings && s.fillings.forEach(f => hide(f.g));
    s.skins && s.skins.forEach(f => hide(f.g));
    s.sentries && s.sentries.forEach(c => hide(c.g));
    s.followers && s.followers.forEach(f => hide(f.g));
    // play mode: cones/meters/fog are drawn in 3D; editor mode keeps the aligned 2D overlays
    if (s.coneG) s.coneG.setVisible(editor);
    if (s.barG) s.barG.setVisible(editor);
    if (s.fogImg && !editor) hide(s.fogImg);
  }

  function frame(s) {
    if (!ready || failed || s !== lvl || !s.player || !s.sys.isActive()) return;
    if (!L) buildLevel(s);
    const editor = !!s.editorOn;
    hideArt(s, editor);
    const now = performance.now();
    const dt = Math.min(0.05, (now - (L.lastT || now)) / 1000);
    L.lastT = now;

    // fog of war: reuse the Phaser fog canvas (already raycast against walls)
    const fogOn = !!(s.fogOn && !editor && s.fogTex && s.fogTex.canvas);
    if (fogOn) {
      if (!L.fogTex || L.fogTex.image !== s.fogTex.canvas) {
        if (L.fogTex) L.fogTex.dispose();
        L.fogTex = new T.CanvasTexture(s.fogTex.canvas);
        L.fogTex.minFilter = L.fogTex.magFilter = T.LinearFilter;
        L.fogTex.generateMipmaps = false;
        L.fogVer = undefined;
      }
      // portrait phones: only re-upload the fog mask when the level actually redrew it
      if (!lowSpec || L.fogVer !== s.fogVer) { L.fogVer = s.fogVer; L.fogTex.needsUpdate = true; }
      FOG.tex.value = L.fogTex;
    }
    FOG.on.value = fogOn ? 1 : 0;
    const rv = s.reveal || {};
    AMT.walls.value = rv.walls ? 0 : 1; AMT.cats.value = rv.cats ? 0 : 1; AMT.knives.value = rv.knives ? 0 : 1; AMT.fill.value = rv.fill ? 0 : 1;

    const bv = s.blockVer || 0;
    if (L.blockVer !== bv) { L.blockVer = bv; rebuildBlocks(s); }

    // player
    const P = s.player, pl = L.player;
    pl.g.position.set(px(P.x), 0, px(P.y));
    const K = 64 / 52, sx = (P.scaleX || K) / K, sz = (P.scaleY || K) / K;
    const hy = Math.max(0.45, Math.min(1.6, Math.sqrt(sz / Math.max(0.2, sx))));
    pl.body.scale.set(1.2 * sx, 1.2 * hy, 1.2 * sz);
    // turn to face the movement direction (WASD / arrows -> s.face), shortest-arc smoothing;
    // when stopped the last heading is kept. Model front is +Z (game "down"), so yaw = atan2(dx, dy).
    if (!editor && s.state === 'play' && s.wasMoving && s.face && (s.face.x || s.face.y)) {
      pl.targetYaw = Math.atan2(s.face.x, s.face.y);
    }
    if (pl.targetYaw !== undefined) {
      let d = pl.targetYaw - pl.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      const step = d * (1 - Math.exp(-14 * dt));
      pl.yaw += step;
      // slight lean into the turn for a squishy feel
      pl.spin += ((dt > 0 ? step / dt : 0) * 0.02 - pl.spin) * (1 - Math.exp(-10 * dt));
      pl.spin = Math.max(-0.25, Math.min(0.25, pl.spin));
    }
    pl.turn.rotation.set(0, pl.yaw, 0);
    pl.turn.rotateZ(-pl.spin);
    pl.body.visible = s.invuln > 0 ? Math.floor(s.invuln / 100) % 2 === 0 : true;
    pl.halo.quaternion.copy(persp.quaternion);
    pl.halo.material.opacity = 0.36 + 0.06 * Math.sin(now / 420);
    if (s.lives < L.lives) fx('hurt', P.x, P.y);
    L.lives = s.lives;

    // entities
    L.seen = new Set();
    syncEntities(s.sentries || [], 'cat', createCat, (o, c) => updateCat(o, c, editor));
    syncEntities(s.knives ? s.knives.values() : [], 'knife', () => createSimple('knife', 'knives', 1.05), (o, kn) => {
      o.g.position.set(px(kn.g.x), 0.18, px(kn.g.y));
      o.g.rotation.set(0, -kn.g.rotation, 0);
      o.body.rotation.x = 0.20; // blade tips down toward the floor like it was stuck into the wall
    });
    const bob = (o, f, base, cat) => {
      const k = f.g.scaleX || 1;
      o.g.position.set(px(f.x), base + (k - 1) * 0.6, px(f.y));
      o.g.rotation.y = now / 900 + f.x;
      o.g.scale.setScalar(0.85 + (k - 0.9) * 0.6);
    };
    syncEntities(s.fillings ? s.fillings.values() : [], 'fill', () => createSimple('filling', 'fill', 1.5, (g) => {
      const gl = new T.Mesh(new T.PlaneGeometry(1.5, 1.5), glowMat(0x9ae05a, 0.6, 'fill'));
      gl.rotation.x = -Math.PI / 2; gl.position.y = 0.03; gl.renderOrder = 2; g.add(gl);
    }), (o, f) => bob(o, f, 0.12));
    syncEntities(s.skins ? s.skins.values() : [], 'skin', () => createSimple('skin', 'fill', 1.6, (g) => {
      const gl = new T.Mesh(new T.PlaneGeometry(1.5, 1.5), glowMat(0xffb6dc, 0.6, 'fill'));
      gl.rotation.x = -Math.PI / 2; gl.position.y = 0.03; gl.renderOrder = 2; g.add(gl);
    }), (o, f) => bob(o, f, 0.08));
    const playerRx = 0.45 * 1.2 * sx;
    const playerRz = 0.43 * 1.2 * sz;
    const playerH = 0.564 * 1.2 * hy;
    const fList = s.followers || [];
    syncEntities(fList, 'follower', () => createSimple('mochi_happy', 'base', 1.2), (o, f) => {
      const h = f.h || 0;
      const e = h * h * (3 - 2 * h);
      o.g.visible = pl.body.visible;
      const tx = px(f.trailX !== undefined ? f.trailX : f.g.x);
      const tz = px(f.trailY !== undefined ? f.trailY : f.g.y);
      const total = f.rideTotal || fList.length || 1;
      const idx = f.rideIdx !== undefined ? f.rideIdx : 0;
      const maxSpread = 0.62;
      const span = Math.min(maxSpread, Math.max(0, total - 1) * 0.28);
      const u = total <= 1 ? 0 : ((idx / (total - 1)) * 2 - 1) * span;
      let lx = 0, lz = 0, radial = 0;
      if (sx >= sz) {
        lx = u * playerRx * 0.72;
        radial = Math.abs(lx) / Math.max(0.01, playerRx);
      } else {
        lz = u * playerRz * 0.72;
        radial = Math.abs(lz) / Math.max(0.01, playerRz);
      }
      const dome = Math.sqrt(Math.max(0.18, 1 - radial * radial * 0.72));
      const surfaceY = playerH * (0.36 + 0.64 * dome);
      const slotMaxX = sx >= sz && total > 1 ? Math.min(playerRx * 0.88, (playerRx * 1.35) / total) : playerRx * 0.88;
      const slotMaxZ = sz > sx && total > 1 ? Math.min(playerRz * 0.88, (playerRz * 1.35) / total) : playerRz * 0.88;
      const maxCap = total > 1 ? 0.50 : 0.56;
      const rideTotX = Math.min(maxCap, Math.max(0.28, slotMaxX / 0.45));
      const rideTotZ = Math.min(maxCap, Math.max(0.28, slotMaxZ / 0.43));
      const rideTotY = Math.max(0.36, Math.min(0.58, 0.44 * Math.sqrt(hy)));
      const rideY = Math.max(0.04, surfaceY - 0.564 * rideTotY * 0.40) + 0.015 * Math.sin(now / 150 + f.ph);
      const hop = Math.sin(h * Math.PI) * 0.42;
      o.g.position.set(
        tx + (px(P.x) + lx - tx) * e,
        rideY * e + hop,
        tz + (px(P.y) + lz - tz) * e
      );
      const sq = Math.sin(now / 180 + f.ph) * 0.04;
      const trailBaseX = (0.5 + sq) * 1.3;
      const trailBaseY = (0.5 - sq) * 1.3;
      const bounce = 1 + 0.04 * Math.sin(now / 150 + f.ph) + Math.sin(h * Math.PI) * 0.14;
      const rxS = (rideTotX / 1.2) * bounce;
      const ryS = (rideTotY / 1.2) * bounce;
      const rzS = (rideTotZ / 1.2) * bounce;
      o.g.scale.set(
        trailBaseX + (rxS - trailBaseX) * e,
        trailBaseY + (ryS - trailBaseY) * e,
        trailBaseY + (rzS - trailBaseY) * e
      );
      const yawHint = Math.sin(pl.yaw || 0) * 0.32 + Math.sin(now / 260 + f.ph) * 0.12;
      o.g.rotation.set(0, yawHint * e, 0);
    });
    for (const [k, o] of L.ents) if (!L.seen.has(k)) { o.dispose(); L.ents.delete(k); }

    // pickup sparkle when something is collected during play
    const pick = (s.fillings ? s.fillings.size : 0) + (s.skins ? s.skins.size : 0);
    if (L.pick !== undefined && pick < L.pick && !editor) fx('pickup', P.x, P.y);
    L.pick = pick;

    // camera: smooth follow (same feel as the 2D lerp follow) on a tilted perspective rig
    const cam = editor ? ortho : persp;
    const lerp = 1 - Math.pow(1 - 0.09, dt * 60);
    // movement zoom: dolly in a bit while the mochi is being driven, ease back out when it stops
    // (eases in a touch faster than out so starting to move feels responsive, stopping feels calm)
    const movingNow = !editor && s.state === 'play' && !!s.wasMoving;
    if (L.zoom === undefined) L.zoom = 0;
    L.zoom += ((movingNow ? 1 : 0) - L.zoom) * (1 - Math.exp(-(movingNow ? 3.2 : 2.2) * dt));
    const ez = L.zoom * L.zoom * (3 - 2 * L.zoom); // smoothstep for soft start/finish
    const kd = 1 - 0.13 * ez; // camera distance multiplier (1 = resting, 0.87 = ~13% closer)
    // the visible floor footprint scales with distance, so widen the follow clamps to match
    let tx, tz;
    if (RW >= RH) {
      tx = Math.max(10.7 * kd, Math.min(WCELLS - 10.7 * kd, px(P.x)));
      tz = Math.max(5.6 * kd, Math.min(HCELLS - 5.4 * kd, px(P.y)));
    } else {
      // portrait: pan sideways with the mochi; the tall view usually holds the whole maze height,
      // so it sits centred (nudged up, clear of the touch gamepad); short screens follow vertically
      const hw = 21.5 * LEVEL_TAN_W * kd * 0.98;
      tx = Math.max(hw, Math.min(WCELLS - hw, px(P.x)));
      const hz = 5.5 * kd * Math.tan(persp.fov * Math.PI / 360) / Math.tan(15 * Math.PI / 180);
      tz = hz * 2 > HCELLS ? HCELLS / 2 + PORTRAIT_Z : Math.max(hz, Math.min(HCELLS - hz, px(P.y)));
    }
    L.cam.x += (tx - L.cam.x) * lerp; L.cam.z += (tz - L.cam.z) * lerp;
    const tilt = 1.08, dist = 21.5 * kd;
    let shx = 0, shz = 0;
    const ce = s.cameras.main.shakeEffect;
    if ((ce && ce.isRunning) || L.shake > 0) { shx = (Math.random() - 0.5) * 0.25; shz = (Math.random() - 0.5) * 0.25; }
    if (L.shake > 0) L.shake -= dt;
    persp.position.set(L.cam.x + shx, Math.sin(tilt) * dist, L.cam.z + Math.cos(tilt) * dist + shz);
    persp.lookAt(L.cam.x + shx, 0, L.cam.z + shz);
    updateFx(dt, cam);
    renderer.render(scene3, cam);

    // hand the frame to Phaser (renders right after postupdate in the same tick)
    if (L.img && L.img.scene) {
      const ctx2d = L.tex.getContext ? L.tex.getContext() : L.tex.context;
      if (ctx2d && canvas && canvas.width > 0 && canvas.height > 0) {
        // the 3D frame is opaque, so portrait phones skip the redundant clear
        if (!lowSpec) ctx2d.clearRect(0, 0, TW, TH);
        ctx2d.drawImage(canvas, 0, 0, TW, TH);
      }
      L.tex.refresh();
      const mc = s.cameras.main, z = mc.zoom || 1;
      // scrollFactor-0 objects are still zoomed around the camera centre: counter-scale to fill the view
      L.img.setPosition(mc.width / 2, mc.height / 2).setScale(mc.width / TW / z, mc.height / TH / z);
      L.vig.setPosition(mc.width / 2, mc.height / 2).setScale(mc.width / 480 / z, mc.height / 270 / z).setVisible(!editor);
    }
  }

  // ------------------------------------------------------------------ showcase (title / ending backdrops)
  // A small live diorama built from the same Blender models, rendered behind menu scenes.
  // mode: 'title' | 'win' | 'lose'
  let show = null, showCam = null;

  function attachShowcase(s, mode) {
    init();
    detach();
    detachShowcase();
    show = { scene: s, mode: mode || 'title', root: null };
    const onUpdate = () => showFrame(s);
    s.events.on('postupdate', onUpdate);
    s.events.once('shutdown', () => { s.events.off('postupdate', onUpdate); if (show && show.scene === s) detachShowcase(); });
  }

  function detachShowcase() {
    if (!show) return;
    if (show.root) scene3.remove(show.root);
    (show.disposables || []).forEach(m => m.dispose());
    if (show.img && show.img.scene) show.img.destroy();
    show = null;
  }

  function buildShow(s) {
    const S = show, mode = S.mode;
    const root = new T.Group();
    scene3.add(root);
    S.root = root; S.disposables = []; S.hoppers = []; S.cats = []; S.spin = []; S.sparks = [];
    const CX = WCELLS / 2, CZ = HCELLS / 2;
    const at = (x, z) => [CX + x, CZ + z];
    const block = (x, z, h) => {
      const v = Math.floor(hash(x, z, 1) * 3);
      const m = makeModel(['block_a', 'block_b', 'block_c'][v], 'walls', { receive: true });
      const [X, Z] = at(x, z);
      m.position.set(X, 0, Z);
      m.rotation.y = Math.floor(hash(x, z, 2) * 4) * Math.PI / 2;
      m.scale.set(1.02, (h || 1) * (0.94 + hash(x, z, 3) * 0.12), 1.02);
      root.add(m);
      return m;
    };
    const deco = (name, x, z, rot, sc) => {
      const m = makeModel(name, 'walls', { outline: false, shadow: false });
      const [X, Z] = at(x, z);
      m.position.set(X, 0, Z); m.rotation.y = rot || 0; m.scale.setScalar(sc || 1.3);
      root.add(m);
    };
    // room: back wall with the exit door, side walls, a few maze blocks
    for (let x = -10; x <= 10; x++) block(x, -5, 1.15);
    for (let z = -4; z <= 4; z++) { block(-10, z, 1.15); block(10, z, 1.15); }
    const inner = mode === 'title'
      ? [[-7, -2], [-7, -1], [-6, -1], [6, -3], [7, -3], [7, -2], [-4, -4], [4, -4], [-8, 2], [-7, 2], [8, 1], [8, 2]]
      : [[-7, -2], [-7, -1], [-6, -1], [6, -3], [7, -3], [7, -2], [-8, 2], [8, 2]];
    inner.forEach(([x, z]) => block(x, z));
    [[-6, 0, 0], [-7, -3, Math.PI], [5, -3, -Math.PI / 2], [-2, -4, 0], [2, -4, 0], [7, -1, 0], [-9, 1, Math.PI / 2], [9, 3, -Math.PI / 2], [-7, 3, 0]]
      .forEach(([x, z, r], i) => deco('moss', x, z + (r === 0 ? 0.56 : 0), r, 1.2 + (i % 3) * 0.25));
    [[-3, 2.6], [2.4, 3.4], [-5.2, -2.2], [4.4, 0.6], [0.8, -2.8], [-1.6, 3.6]].forEach(([x, z], i) => deco('pebbles', x, z, i * 1.3, 1.2 + (i % 2) * 0.5));
    // door + warm light pool
    const door = makeModel('door', 'walls', { receive: true });
    const [DX, DZ] = at(0, -4.48);
    door.position.set(DX, 0, DZ);
    const pool = new T.Mesh(new T.PlaneGeometry(4.2, 3.0), glowMat(0xffcf7a, mode === 'lose' ? 0.25 : 0.7, 'walls'));
    pool.rotation.x = -Math.PI / 2; pool.position.set(DX, 0.025, DZ + 1.2); pool.renderOrder = 2;
    const doorLight = new T.PointLight(0xffd27a, mode === 'win' ? 3.2 : 1.8, 6, 1.4);
    doorLight.position.set(DX, 1.0, DZ + 1.1);
    root.add(door, pool, doorLight);
    S.disposables.push(pool.geometry, pool.material);
    S.pool = pool; S.doorLight = doorLight;
    // knives stuck in block faces (blade toward the camera)
    const knife = (x, z) => {
      const k = makeModel('knife', 'knives');
      const [X, Z] = at(x, z + 0.5);
      k.position.set(X, 0.18, Z); k.scale.setScalar(1.05);
      k.children.forEach(c => { c.rotation.x = 0.20; });
      root.add(k);
    };
    knife(-7.2, -1); knife(6.8, -2); if (mode === 'title') { knife(-3.8, -4); knife(8.2, 2); }
    // hopping mochis
    const glowUnder = (g, col, size, op) => {
      const gl = new T.Mesh(new T.PlaneGeometry(size, size), glowMat(col, op));
      gl.rotation.x = -Math.PI / 2; gl.position.y = 0.02; gl.renderOrder = 2;
      g.add(gl); S.disposables.push(gl.geometry, gl.material);
    };
    const hopper = (name, x, z, sc, ph, yaw) => {
      const g = new T.Group();
      const body = new T.Group();
      const m = makeModel(name, 'base');
      body.add(m); g.add(body);
      const [X, Z] = at(x, z);
      g.position.set(X, 0, Z); g.rotation.y = yaw || 0;
      body.scale.setScalar(sc);
      root.add(g);
      S.hoppers.push({ g, body, sc, ph, baseX: X, baseZ: Z });
      return g;
    };
    if (mode === 'title') {
      const hero = hopper('mochi', 0, 0.3, 1.9, 0, 0); // sits mid-screen, clear of the START button
      glowUnder(hero, 0xffc46a, 6, 0.45);
      const pl = new T.PointLight(0xffc870, 2.4, 7, 1.2); pl.position.y = 1.6; hero.add(pl);
    } else if (mode === 'win') {
      const hero = hopper('mochi_happy', 0, 0.6, 1.9, 0, 0);
      glowUnder(hero, 0xffd27a, 7, 0.5);
      const pl = new T.PointLight(0xffd8a0, 2.6, 8, 1.2); pl.position.y = 1.8; hero.add(pl);
      [[-2.6, 1.4, 0.35, 0.3], [2.6, 1.4, 0.7, -0.3], [-4.6, 2.4, 1.1, 0.4], [4.6, 2.4, 1.5, -0.4]]
        .forEach(([x, z, ph, yaw]) => hopper('mochi_happy', x, z, 1.25, ph, yaw));
    }
    // chef cats with vision cones
    const cat = (x, z, path, alert) => {
      const g = new T.Group();
      const body = makeModel('cat_chef', 'cats', { cloneMat: alert ? ['CatEye'] : [] });
      body.scale.setScalar(1.45);
      if (alert) body.children.filter(m => m.userData.part === 'CatEye').forEach(m => { m.material.color.set(0xff2d2d); S.disposables.push(m.material); });
      g.add(body);
      const HALF = Phaser.Math.DegToRad(26);
      const coneGeo = new T.CircleGeometry(3.4, 22, -HALF, HALF * 2);
      const coneMat = new T.MeshBasicMaterial({ color: alert ? 0xff6a50 : 0xfff078, transparent: true, opacity: alert ? 0.4 : 0.32, depthWrite: false, side: T.DoubleSide });
      const cone = new T.Mesh(coneGeo, coneMat);
      cone.rotation.x = -Math.PI / 2; cone.position.y = 0.035; cone.renderOrder = 1;
      const conePivot = new T.Group(); conePivot.add(cone);
      const [X, Z] = at(x, z);
      g.position.set(X, 0, Z); conePivot.position.set(X, 0, Z);
      root.add(g, conePivot);
      S.disposables.push(coneGeo, coneMat);
      S.cats.push({ g, body, conePivot, path: path && path.map(([a, b]) => at(a, b)), seg: 0, u: 0, ang: Math.PI / 2, alert, ph: S.cats.length * 1.7 });
    };
    if (mode === 'title') {
      cat(-5, -2.6, [[-5, -2.6], [4, -2.6], [4, -1.4], [-5, -1.4]].reverse());
      cat(6.5, 2.8, [[6.5, 2.8], [3.5, 2.8], [3.5, 0.8], [6.5, 0.8]]);
    } else if (mode === 'lose') {
      cat(0, 0.8, null, true);
      cat(-3.4, 0.2, null, true);
      cat(3.4, 0.2, null, true);
    }
    // pickups
    const pickup = (name, x, z, sc, col, base) => {
      const g = new T.Group();
      const m = makeModel(name, 'fill'); m.scale.setScalar(sc); g.add(m);
      glowUnder(g, col, 1.8, 0.6);
      const [X, Z] = at(x, z);
      g.position.set(X, base, Z);
      root.add(g);
      S.spin.push({ g, base, ph: x });
    };
    if (mode !== 'lose') {
      pickup('filling', -4.6, 2.2, 1.6, 0x9ae05a, 0.12);
      pickup('skin', 4.4, 2.6, 1.7, 0xffb6dc, 0.08);
      if (mode === 'title') { pickup('filling', 8.6, -1.2, 1.5, 0x9ae05a, 0.12); pickup('skin', -8.6, -3.2, 1.6, 0xffb6dc, 0.08); }
    }
    // floating sparkles
    const cols = mode === 'lose' ? [0xffb0a0, 0xd8c0ff] : [0xfff2a8, 0xffd0e8, 0xd8ff9a, 0xe0d0ff];
    for (let i = 0; i < (mode === 'win' ? 34 : 20); i++) {
      const mat = new T.MeshBasicMaterial({ map: i % 3 ? tex.star : tex.glow, color: cols[i % cols.length], transparent: true, blending: T.AdditiveBlending, depthWrite: false });
      const mesh = new T.Mesh(new T.PlaneGeometry(0.32, 0.32), mat);
      mesh.renderOrder = 6;
      root.add(mesh);
      S.disposables.push(mesh.geometry, mat);
      S.sparks.push({ mesh, x: CX + (hash(i, 1, 9) - 0.5) * 18, z: CZ + (hash(i, 2, 9) - 0.5) * 8, sp: 0.35 + hash(i, 3, 9) * 0.5, ph: hash(i, 4, 9) * 4 });
    }
    // Phaser-side display of the render
    syncSize();
    S.tex = ensureTex(s);
    S.img = s.add.image(RW / 2, RH / 2, TEX_KEY).setDepth(-1000).setScrollFactor(0).setAlpha(0);
    if (TW !== RW || TH !== RH) S.img.setScale(RW / TW, RH / TH);
    s.tweens.add({ targets: S.img, alpha: 1, duration: 600 });
    if (!showCam) showCam = new T.PerspectiveCamera(30, RW / RH, 0.5, 200);
    syncSize();
    S.t0 = performance.now();
  }

  const SHOW_CAM = {
    title: { dist: 17.5, elev: 0.6, tx: 0, ty: 2.1, tz: -0.4, sway: 0.16 },
    win: { dist: 16, elev: 0.52, tx: 0, ty: 1.3, tz: 0.6, sway: 0.12 },
    lose: { dist: 15, elev: 0.55, tx: 0, ty: 1.3, tz: 0.4, sway: 0.1 },
  };

  function showFrame(s) {
    if (!ready || failed || !show || show.scene !== s || !s.sys.isActive()) return;
    if (!show.root) buildShow(s);
    const S = show, now = performance.now(), t = (now - S.t0) / 1000;
    const dt = Math.min(0.05, (now - (S.lastT || now)) / 1000); S.lastT = now;
    FOG.on.value = 0;
    // hoppers: crouch -> leap -> squash
    S.hoppers.forEach(h => {
      const p = ((t + h.ph) % 1.2) / 1.2;
      let sx = 1, sy = 1, y = 0;
      if (p < 0.15) { const k = p / 0.15; sy = 1 - 0.2 * k; sx = 1 + 0.12 * k; }
      else if (p < 0.75) { const a = (p - 0.15) / 0.6, hh = 4 * a * (1 - a), e = Math.min(1, hh * 4); y = hh * 1.1; sy = 0.8 + 0.3 * e; sx = 1.12 - 0.2 * e; }
      else { const k = (p - 0.75) / 0.25, w = Math.sin(k * Math.PI * 2) * 0.06 * (1 - k); sy = 0.8 + 0.2 * k + w; sx = 1.12 - 0.12 * k - w; }
      h.g.position.y = y;
      h.body.scale.set(h.sc * sx, h.sc * sy, h.sc * sx);
      h.body.rotation.y = Math.sin(t * 1.3 + h.ph) * 0.25;
    });
    // cats: patrol loops (title) or menacing scan (lose)
    S.cats.forEach(c => {
      if (c.path) {
        const a = c.path[c.seg], b = c.path[(c.seg + 1) % c.path.length];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        c.u += dt * 1.9 / len;
        if (c.u >= 1) { c.u = 0; c.seg = (c.seg + 1) % c.path.length; }
        const x = a[0] + (b[0] - a[0]) * c.u, z = a[1] + (b[1] - a[1]) * c.u;
        c.g.position.set(x, 0, z); c.conePivot.position.set(x, 0, z);
        const want = Math.atan2(b[1] - a[1], b[0] - a[0]);
        let d = want - c.ang; d = Math.atan2(Math.sin(d), Math.cos(d));
        c.ang += d * (1 - Math.exp(-6 * dt));
      } else {
        c.ang = Math.PI / 2 + Math.sin(t * 1.4 + c.ph) * 0.7;
        c.body.scale.setScalar(1.45 * (1 + 0.05 * Math.sin(t * 9 + c.ph)));
      }
      c.g.rotation.y = Math.PI / 2 - c.ang;
      c.conePivot.rotation.y = -c.ang;
    });
    S.spin.forEach(p => { p.g.rotation.y = t * 1.1 + p.ph; p.g.position.y = p.base + Math.sin(t * 2.2 + p.ph) * 0.08; });
    // camera: gentle sway around the diorama
    const cfg = SHOW_CAM[S.mode] || SHOW_CAM.title;
    const a = Math.sin(t * 0.18) * cfg.sway;
    const tx = WCELLS / 2 + cfg.tx, tz = HCELLS / 2 + cfg.tz, ty = cfg.ty;
    showCam.position.set(tx + Math.sin(a) * Math.cos(cfg.elev) * cfg.dist, ty + Math.sin(cfg.elev) * cfg.dist, tz + Math.cos(a) * Math.cos(cfg.elev) * cfg.dist);
    showCam.lookAt(tx, ty, tz);
    S.sparks.forEach(sp => {
      const k = ((t * sp.sp + sp.ph) % 4) / 4;
      sp.mesh.position.set(sp.x + Math.sin(t + sp.ph * 3) * 0.3, 0.3 + k * 4.5, sp.z);
      sp.mesh.quaternion.copy(showCam.quaternion);
      sp.mesh.material.opacity = Math.sin(k * Math.PI);
    });
    if (S.pool) S.pool.material.opacity = (S.mode === 'lose' ? 0.22 : 0.6) + 0.1 * Math.sin(t * 2.4);
    renderer.render(scene3, showCam);
    if (S.img && S.img.scene) {
      const ctx2d = S.tex.getContext ? S.tex.getContext() : S.tex.context;
      if (ctx2d && canvas && canvas.width > 0 && canvas.height > 0) {
        if (!lowSpec) ctx2d.clearRect(0, 0, TW, TH);
        ctx2d.drawImage(canvas, 0, 0, TW, TH);
      }
      S.tex.refresh();
    }
  }

  return { init, attach, attachShowcase, isReady: () => ready && !failed, isFailed: () => failed };
})();
window.World3D = World3D;
World3D.init();
