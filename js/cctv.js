// CCTV footage filter: a pointer-transparent DOM overlay that tracks the Phaser canvas.
// Layers: animated film grain, faint scanlines, soft vignette, slow rolling band,
// a blinking record dot with a fake timestamp, and an occasional brief tracking glitch.
(function () {
  const CFG = {
    grainAlpha: 9,        // 0-255 per-pixel max grain opacity (subtle)
    grainFps: 14,
    scanAlpha: 0.07,      // darkness of each scanline
    vignette: 0.38,       // edge darkness
    glitchMin: 7000, glitchMax: 15000, // ms between glitches
  };
  const NW = 256, NH = 256; // grain tile, repeated at 1 CSS px per speck (fine + cheap)

  let wrap, grainCv, grainCtx, fxCv, fxCtx, dot, clock, frames = [], target = null, corners = [], lastMode = '';

  function build() {
    wrap = document.createElement('div');
    wrap.id = 'cctv-overlay';
    Object.assign(wrap.style, { position: 'fixed', left: '0', top: '0', width: '0', height: '0', pointerEvents: 'none', zIndex: '50', overflow: 'hidden' });

    grainCv = document.createElement('div');
    Object.assign(grainCv.style, { position: 'absolute', inset: '0', mixBlendMode: 'overlay', opacity: '0.7',
      backgroundRepeat: 'repeat', backgroundSize: NW + 'px ' + NH + 'px' });
    const tile = document.createElement('canvas');
    tile.width = NW; tile.height = NH;
    grainCtx = tile.getContext('2d');

    const scan = document.createElement('div');
    Object.assign(scan.style, { position: 'absolute', inset: '0',
      background: `repeating-linear-gradient(to bottom, rgba(0,0,0,0) 0px, rgba(0,0,0,0) 2px, rgba(0,0,0,${CFG.scanAlpha}) 3px, rgba(0,0,0,0) 4px)` });

    const vig = document.createElement('div');
    Object.assign(vig.style, { position: 'absolute', inset: '0',
      background: `radial-gradient(ellipse at center, rgba(0,0,0,0) 58%, rgba(10,14,20,${CFG.vignette}) 100%)` });

    // effects canvas: rolling band + glitch tears (full-res-ish, drawn only when needed)
    fxCv = document.createElement('canvas');
    fxCv.width = 960; fxCv.height = 540;
    Object.assign(fxCv.style, { position: 'absolute', inset: '0', width: '100%', height: '100%' });
    fxCtx = fxCv.getContext('2d');

    dot = document.createElement('div');
    Object.assign(dot.style, { position: 'absolute', right: '3.4%', top: '4.4%', width: '0.9%', paddingTop: '0.9%', borderRadius: '50%',
      background: '#ff3b3b', boxShadow: '0 0 8px rgba(255,60,60,0.8)', opacity: '0.75' });

    // fake CCTV timestamp beside the record dot (font size set in track() from overlay width)
    clock = document.createElement('div');
    Object.assign(clock.style, { position: 'absolute', right: '4.9%', top: '3.75%', lineHeight: '1',
      fontFamily: '"Courier New", ui-monospace, Menlo, Consolas, monospace', fontWeight: '700', letterSpacing: '0.06em',
      color: 'rgba(240,244,236,0.85)', textShadow: '0 0 3px rgba(0,0,0,0.85), 1px 1px 0 rgba(0,0,0,0.6)', whiteSpace: 'nowrap' });

    // CCTV viewfinder: thin inset border + soft corner brackets
    const frame = document.createElement('div');
    const LINE = 'rgba(255,248,236,0.55)', GLOW = '0 0 2px rgba(40,24,30,0.45)';
    Object.assign(frame.style, { position: 'absolute', inset: '1.6%', border: '1px solid rgba(255,248,236,0.16)', borderRadius: '6px' });
    const corner = (v, h) => {
      const c = document.createElement('div');
      Object.assign(c.style, { position: 'absolute', width: '4.2%', height: '7.4%', [v]: '-1px', [h]: '-1px',
        ['border' + v[0].toUpperCase() + v.slice(1)]: '2px solid ' + LINE,
        ['border' + h[0].toUpperCase() + h.slice(1)]: '2px solid ' + LINE,
        ['border' + v[0].toUpperCase() + v.slice(1) + h[0].toUpperCase() + h.slice(1) + 'Radius']: '6px',
        filter: 'drop-shadow(' + GLOW.replace(/^0 0 /, '0 0 ') + ')' });
      frame.appendChild(c);
      corners.push(c);
    };
    corner('top', 'left'); corner('top', 'right'); corner('bottom', 'left'); corner('bottom', 'right');

    wrap.append(grainCv, fxCv, scan, vig, frame, dot, clock);
    document.body.appendChild(wrap);

    // pre-bake a few grain frames
    for (let f = 0; f < 6; f++) {
      const img = grainCtx.createImageData(NW, NH), d = img.data;
      for (let i = 0; i < d.length; i += 4) {
        const v = Math.random() * 255;
        d[i] = d[i + 1] = d[i + 2] = v;
        d[i + 3] = Math.random() * CFG.grainAlpha * 2.2;
      }
      grainCtx.putImageData(img, 0, 0);
      frames.push('url(' + tile.toDataURL() + ')');
    }
  }

  function track() {
    if (!target || !target.isConnected) target = document.querySelector('#game-container canvas');
    if (!target) return;
    const r = target.getBoundingClientRect();
    const s = wrap.style;
    const px = (v) => Math.round(v) + 'px';
    if (s.left !== px(r.left)) s.left = px(r.left);
    if (s.top !== px(r.top)) s.top = px(r.top);
    if (s.width !== px(r.width)) s.width = px(r.width);
    if (s.height !== px(r.height)) s.height = px(r.height);
    // portrait screens: size/place the REC dot, clock and corner brackets from the width so they
    // stay small and tucked in the top-right corner, above the HUD pills
    const portrait = r.height > r.width;
    const mode = portrait ? 'p' + Math.round(r.width) : 'l';
    if (mode !== lastMode) {
      lastMode = mode;
      if (portrait) {
        const w = r.width;
        Object.assign(dot.style, { right: px(w * 0.045), top: px(w * 0.047), width: px(w * 0.022), paddingTop: px(w * 0.022) });
        Object.assign(clock.style, { right: px(w * 0.08), top: px(w * 0.04) });
        corners.forEach(c => { c.style.width = px(w * 0.07); c.style.height = px(w * 0.07); });
      } else {
        Object.assign(dot.style, { right: '3.4%', top: '4.4%', width: '0.9%', paddingTop: '0.9%' });
        Object.assign(clock.style, { right: '4.9%', top: '3.75%' });
        corners.forEach(c => { c.style.width = '4.2%'; c.style.height = '7.4%'; });
      }
    }
    const fs = px(portrait ? Math.max(11, r.width * 0.032) : Math.max(9, r.width * 0.0145));
    if (clock.style.fontSize !== fs) clock.style.fontSize = fs;
  }

  // Portrait touch phones ("lite"): the full-screen mix-blend-mode overlay forces an expensive
  // whole-page blend every frame on mobile GPUs, so the grain uses normal blending there; the fx
  // canvas shrinks to a quarter of the pixels and redraws at ~20 fps, grain swaps at 8 fps, and
  // the canvas rect is re-measured on resize / twice a second instead of every frame.
  // Desktop / landscape keep the original look and timing.
  let lite = false, rectDirty = true, lastTrack = 0, lastFx = -1e9;
  const GRAIN_OP = { full: ['0.7', '1'], lite: ['0.45', '0.8'] };
  window.addEventListener('resize', () => { rectDirty = true; });
  function setLite(on) {
    if (on === lite) return;
    lite = on;
    grainCv.style.mixBlendMode = on ? 'normal' : 'overlay';
    grainCv.style.opacity = on ? GRAIN_OP.lite[0] : GRAIN_OP.full[0];
    if (on) { fxCv.width = 480; fxCv.height = 270; } else { fxCv.width = 960; fxCv.height = 540; }
    rectDirty = true; lastFx = -1e9;
  }

  const CLOCK_START = 2 * 3600 + 14 * 60 + 5;
  let lastClock = -1, lastGrain = 0, gi = 0, nextGlitch = 0, glitchEnd = 0, glitchSeed = 0;
  function tick(now) {
    requestAnimationFrame(tick);
    // only show the CCTV look during gameplay/ending, never on the title screen
    const g = window.mochiGame;
    const onTitle = !g || !g.scene || g.scene.isActive('TitleScreen') || !g.scene.getScenes(true).length;
    const disp = onTitle ? 'none' : '';
    if (wrap.style.display !== disp) { wrap.style.display = disp; rectDirty = true; }
    if (onTitle) return;
    setLite(!!(window.TouchUI && TouchUI.portraitTouch && TouchUI.portraitTouch()));
    if (!lite || rectDirty || now - lastTrack > 500) { rectDirty = false; lastTrack = now; track(); }
    const op = lite ? GRAIN_OP.lite : GRAIN_OP.full;
    if (now - lastGrain > 1000 / (lite ? 8 : CFG.grainFps)) {
      lastGrain = now;
      gi = (gi + 1 + Math.floor(Math.random() * 3)) % frames.length;
      grainCv.style.backgroundImage = frames[gi];
      grainCv.style.backgroundPosition = Math.floor(Math.random() * NW) + 'px ' + Math.floor(Math.random() * NH) + 'px';
    }
    // record dot blink
    dot.style.visibility = Math.floor(now / 800) % 2 ? 'hidden' : 'visible';
    // ticking fake timestamp, starts at 02:14:05
    const t = (CLOCK_START + Math.floor(now / 1000)) % 86400;
    if (t !== lastClock) {
      lastClock = t;
      const p2 = (n) => String(n).padStart(2, '0');
      clock.textContent = p2(Math.floor(t / 3600)) + ':' + p2(Math.floor(t / 60) % 60) + ':' + p2(t % 60);
    }

    const W = fxCv.width, H = fxCv.height;
    if (lite) {
      // ~20 fps is plenty for a band that crosses the screen in 9 s; glitches keep full rate
      const glitching = now < glitchEnd || (nextGlitch && now > nextGlitch);
      if (!glitching && now - lastFx < 50) return;
      lastFx = now;
    }
    fxCtx.clearRect(0, 0, W, H);
    // slow rolling brightness band
    const by = ((now / 9000) % 1) * (H + 120) - 60;
    const grad = fxCtx.createLinearGradient(0, by - 50, 0, by + 50);
    grad.addColorStop(0, 'rgba(255,255,255,0)');
    grad.addColorStop(0.5, 'rgba(255,255,255,0.035)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    fxCtx.fillStyle = grad;
    fxCtx.fillRect(0, by - 50, W, 100);

    // occasional brief glitch
    if (!nextGlitch) nextGlitch = now + CFG.glitchMin * 0.6;
    if (now > nextGlitch && now > glitchEnd) {
      glitchEnd = now + 110 + Math.random() * 160;
      nextGlitch = glitchEnd + CFG.glitchMin + Math.random() * (CFG.glitchMax - CFG.glitchMin);
      glitchSeed = Math.random() * 1000;
    }
    if (now < glitchEnd) {
      const k = Math.floor(now / 40) + glitchSeed;
      const rnd = (i) => { const x = Math.sin(k * 12.9898 + i * 78.233) * 43758.5453; return x - Math.floor(x); };
      for (let i = 0; i < 5; i++) {
        const y = rnd(i) * H, h = 2 + rnd(i + 10) * 14, off = (rnd(i + 20) - 0.5) * 40;
        fxCtx.fillStyle = `rgba(80,255,240,${0.08 + rnd(i + 30) * 0.08})`;
        fxCtx.fillRect(off, y, W, h);
        fxCtx.fillStyle = `rgba(255,70,170,${0.06 + rnd(i + 40) * 0.07})`;
        fxCtx.fillRect(-off, y + h * 0.5, W, h * 0.6);
      }
      // a bright tracking tear line
      const ty = rnd(99) * H;
      fxCtx.fillStyle = 'rgba(255,255,255,0.22)';
      fxCtx.fillRect(0, ty, W, 2);
      if (grainCv.style.opacity !== op[1]) grainCv.style.opacity = op[1];
    } else if (grainCv.style.opacity !== op[0]) grainCv.style.opacity = op[0];
  }

  function start() { build(); requestAnimationFrame(tick); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
