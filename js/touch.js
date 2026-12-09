// Mobile / touch support.
// Landscape touch: the platform touch gamepad (D-pad + Squeeze/Stretch buttons), unchanged.
// Portrait touch: no D-pad — drag anywhere on the screen to steer the mochi (floating invisible stick),
// plus Stretch / Squeeze buttons stacked vertically in the bottom-right corner.
// Also blocks page scroll/zoom gestures. Desktop keyboard/mouse play is unchanged.
(function () {
  const mq = (q) => { try { return !!(window.matchMedia && window.matchMedia(q).matches); } catch (e) { return false; } };
  let touchUsed = false;
  const isTouch = () => touchUsed || mq('(pointer: coarse)') || ('ontouchstart' in window) || (navigator.maxTouchPoints || 0) > 0;
  const isPortrait = () => (typeof PORTRAIT !== 'undefined' ? PORTRAIT : (window.innerHeight > window.innerWidth));
  // portrait phone mode: drag-to-move + stacked buttons instead of the gamepad
  const portraitTouch = () => isTouch() && isPortrait();

  const TouchUI = {
    isTouch,
    portraitTouch,
    get touch() { return isTouch(); },
    // live portrait-touch input, read by the level scene each frame
    moveX: 0, moveY: 0,
    stretch: false, squeeze: false,
  };
  window.TouchUI = TouchUI;

  const markTouch = () => {
    if (!touchUsed) { touchUsed = true; document.documentElement.classList.add('touch'); }
  };
  if (isTouch()) document.documentElement.classList.add('touch');
  window.addEventListener('touchstart', markTouch, { passive: true, capture: true });

  // ---- block page scroll / pinch zoom / double-tap zoom / long-press menus ----
  const stop = (e) => { if (e.cancelable) e.preventDefault(); };
  document.addEventListener('gesturestart', stop, { passive: false });
  document.addEventListener('gesturechange', stop, { passive: false });
  document.addEventListener('touchmove', (e) => { if (e.touches && e.touches.length > 1) stop(e); }, { passive: false });
  document.addEventListener('contextmenu', (e) => { if (isTouch()) stop(e); });
  let lastTouchEnd = 0;
  document.addEventListener('touchend', (e) => {
    const now = Date.now();
    if (now - lastTouchEnd < 320 && e.target && e.target.tagName !== 'CANVAS') stop(e);
    lastTouchEnd = now;
  }, { passive: false });

  const label = (key, fallback) => {
    const s = (window.I18N && I18N.t(key)) || fallback;
    return s && s !== key ? s : fallback;
  };
  // the live level scene, only while the mochi is actually controllable
  function playScene() {
    const g = window.mochiGame;
    if (!g || !g.scene) return null;
    const s = g.scene.getScenes(true)[0];
    if (!s || !s.scene) return null;
    const key = s.scene.key;
    if (key === 'TitleScreen' || key === 'EndingScreen') return null;
    if (!s.player || s.state !== 'play' || s.editorOn || s.sandboxPopupOpen || s.leaving) return null;
    return s;
  }
  function wantedControls() {
    if (!playScene()) return null;
    if (portraitTouch()) return null; // portrait uses drag + stacked buttons (below)
    return {
      dpad: 'wasd',
      a: { label: label('touch_stretch', 'Stretch'), key: 'X' },
      b: { label: label('touch_squeeze', 'Squeeze'), key: 'Z' },
    };
  }

  // ---- portrait: vertically stacked Stretch / Squeeze buttons ----
  let pad = null;
  const btnState = { stretch: new Set(), squeeze: new Set() };
  function refreshButtons() {
    TouchUI.stretch = btnState.stretch.size > 0;
    TouchUI.squeeze = btnState.squeeze.size > 0;
    if (!pad) return;
    pad.stretch.classList.toggle('on', TouchUI.stretch);
    pad.squeeze.classList.toggle('on', TouchUI.squeeze);
  }
  function releaseButtons() {
    btnState.stretch.clear(); btnState.squeeze.clear();
    refreshButtons();
  }
  // little hand-drawn mochi icons: tall & slim (stretch) / low & wide (squeeze), with motion arrows
  const ICONS = {
    stretch: `<svg viewBox="0 0 64 64" aria-hidden="true">
      <path d="M32 3 l7 8 h-14z M32 61 l7 -8 h-14z" fill="#4a2c1e"/>
      <rect x="21" y="14" width="22" height="36" rx="11" fill="#b6e08f" stroke="#4a2c1e" stroke-width="3.5"/>
      <ellipse cx="27" cy="22" rx="3" ry="5" fill="#fff" opacity="0.7"/>
      <path d="M25.5 29 l4 2 M38.5 29 l-4 2" stroke="#4a2c1e" stroke-width="2.6" stroke-linecap="round"/>
      <circle cx="28" cy="34" r="2" fill="#4a2c1e"/><circle cx="36" cy="34" r="2" fill="#4a2c1e"/></svg>`,
    squeeze: `<svg viewBox="0 0 64 64" aria-hidden="true">
      <path d="M32 24 l-7 -9 h14z M32 50 l-7 9 h14z" fill="#4a2c1e"/>
      <rect x="9" y="27" width="46" height="20" rx="10" fill="#b6e08f" stroke="#4a2c1e" stroke-width="3.5"/>
      <ellipse cx="18" cy="32" rx="5" ry="2.4" fill="#fff" opacity="0.7"/>
      <path d="M24 33 l4 1.6 M40 33 l-4 1.6" stroke="#4a2c1e" stroke-width="2.6" stroke-linecap="round"/>
      <circle cx="28" cy="38" r="2" fill="#4a2c1e"/><circle cx="36" cy="38" r="2" fill="#4a2c1e"/></svg>`,
  };
  function makeButton(kind, text) {
    const b = document.createElement('div');
    b.className = 'mochi-tbtn mochi-tbtn-' + kind;
    b.innerHTML = '<div class="mochi-tface">' + ICONS[kind] + '<span class="mochi-tlbl"></span></div>';
    b.querySelector('.mochi-tlbl').textContent = text;
    const set = btnState[kind];
    const down = (e) => {
      stop(e); e.stopPropagation();
      set.add(e.pointerId);
      try { b.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      refreshButtons();
    };
    const up = (e) => { stop(e); e.stopPropagation(); set.delete(e.pointerId); refreshButtons(); };
    b.addEventListener('pointerdown', down);
    b.addEventListener('pointerup', up);
    b.addEventListener('pointercancel', up);
    b.addEventListener('lostpointercapture', (e) => { set.delete(e.pointerId); refreshButtons(); });
    // keep touches on the buttons away from the canvas / page (no synthetic mouse, no Phaser input)
    ['touchstart', 'touchmove', 'touchend', 'mousedown', 'mouseup', 'click'].forEach((t) =>
      b.addEventListener(t, (e) => { stop(e); e.stopPropagation(); }, { passive: false }));
    return b;
  }
  function ensurePad() {
    if (pad) return pad;
    const css = document.createElement('style');
    // cozy storybook candy buttons: pastel rim + cream face, chunky ink outline, soft drop "biscuit" base,
    // glossy top-left highlight, mochi icon + ink-stroked cream label (matches the in-canvas MenuUI pills)
    css.textContent = `
      #mochi-tpad { --b: clamp(78px, 22vw, 100px); position: fixed; z-index: 60; display: none; flex-direction: column;
        align-items: center; gap: clamp(14px, 2.2vh, 22px);
        right: calc(clamp(12px, 4vw, 24px) + env(safe-area-inset-right, 0px));
        bottom: calc(clamp(16px, 2.6vh, 30px) + env(safe-area-inset-bottom, 0px));
        pointer-events: none; contain: layout style; }
      .mochi-tbtn { --rim: #b6e08f; --rimDark: #6e9e4c; position: relative; pointer-events: auto; touch-action: none;
        width: var(--b); height: var(--b); border-radius: 50%; padding: 6px; box-sizing: border-box;
        background: radial-gradient(circle at 35% 28%, #fff 0, var(--rim) 46%, var(--rimDark) 100%);
        border: 4px solid #4a2c1e;
        box-shadow: 0 7px 0 #4a2c1e, 0 11px 10px rgba(46,26,36,0.35);
        transition: transform 70ms ease, box-shadow 70ms ease;
        -webkit-user-select: none; user-select: none; -webkit-tap-highlight-color: transparent; }
      .mochi-tbtn-squeeze { --rim: #ffbccb; --rimDark: #cf6f88; }
      .mochi-tbtn::after { content: ''; position: absolute; left: 17%; top: 9%; width: 34%; height: 20%; border-radius: 50%;
        background: rgba(255,255,255,0.75); transform: rotate(-24deg); pointer-events: none; }
      .mochi-tface { width: 100%; height: 100%; border-radius: 50%; box-sizing: border-box;
        background: radial-gradient(circle at 40% 30%, #fffdf6, #fff6e6 55%, #f6d59b 100%);
        border: 3px solid rgba(74,44,30,0.85); box-shadow: inset 0 -4px 0 rgba(185,133,80,0.35), inset 0 2px 0 #fff;
        display: flex; flex-direction: column; align-items: center; justify-content: center; overflow: hidden; }
      .mochi-tbtn::before { content: ''; position: absolute; inset: -7px; border-radius: 50%; }
      .mochi-tface svg { width: calc(var(--b) * 0.42); height: calc(var(--b) * 0.42); margin-top: 2px; }
      .mochi-tlbl { max-width: calc(var(--b) * 0.76); overflow: hidden; white-space: nowrap; text-overflow: clip; margin-top: -1px;
        font: bold clamp(12px, calc(var(--b) * 0.137), 14px) 'Arial Rounded MT Bold', 'Trebuchet MS', sans-serif; color: #fff6e6; letter-spacing: 0.2px;
        -webkit-text-stroke: 3px #4a2c1e; paint-order: stroke fill; text-shadow: 0 1px 0 #4a2c1e; }
      .mochi-tbtn.on { transform: translateY(6px) scale(0.96); box-shadow: 0 1px 0 #4a2c1e, 0 3px 4px rgba(46,26,36,0.3); }
      .mochi-tbtn.on .mochi-tface { background: radial-gradient(circle at 40% 30%, #fffbe9, #ffe9b8 60%, #f6d59b 100%); }
    `;
    document.head.appendChild(css);
    const root = document.createElement('div');
    root.id = 'mochi-tpad';
    const stretch = makeButton('stretch', label('touch_stretch', 'Stretch'));
    const squeeze = makeButton('squeeze', label('touch_squeeze', 'Squeeze'));
    root.appendChild(stretch); // top
    root.appendChild(squeeze); // bottom
    document.body.appendChild(root);
    pad = { root, stretch, squeeze, shown: false };
    return pad;
  }
  function showPad(on) {
    if (!on && !pad) return;
    const p = ensurePad();
    if (p.shown === on) return;
    p.shown = on;
    p.root.style.display = on ? 'flex' : 'none';
    if (on) {
      p.stretch.querySelector('.mochi-tlbl').textContent = label('touch_stretch', 'Stretch');
      p.squeeze.querySelector('.mochi-tlbl').textContent = label('touch_squeeze', 'Squeeze');
    } else releaseButtons();
  }

  // ---- portrait: drag anywhere to steer (floating invisible stick) ----
  const DEAD = 22;      // game px (~8 css px): tiny taps don't jitter
  const LEASH = 140;    // origin follows the finger past this radius so reversing feels instant
  let drag = null;      // { id, ox, oy }
  function clearDrag() { drag = null; TouchUI.moveX = 0; TouchUI.moveY = 0; }
  // called from the level scene's create()
  TouchUI.attachDrag = function (scene) {
    clearDrag();
    const inp = scene.input;
    const onDown = (p, over) => {
      if (!portraitTouch() || drag || !playScene()) return;
      if (over && over.length) return; // a UI button was hit
      drag = { id: p.id, ox: p.x, oy: p.y };
      TouchUI.moveX = 0; TouchUI.moveY = 0;
    };
    const onMove = (p) => {
      if (!drag || p.id !== drag.id) return;
      if (!p.isDown) { clearDrag(); return; }
      let dx = p.x - drag.ox, dy = p.y - drag.oy;
      const d = Math.hypot(dx, dy);
      if (d > LEASH) {
        drag.ox = p.x - dx / d * LEASH; drag.oy = p.y - dy / d * LEASH;
        dx = p.x - drag.ox; dy = p.y - drag.oy;
      }
      if (d < DEAD) { TouchUI.moveX = 0; TouchUI.moveY = 0; return; }
      const l = Math.hypot(dx, dy) || 1;
      TouchUI.moveX = dx / l; TouchUI.moveY = dy / l;
    };
    const onUp = (p) => { if (drag && p.id === drag.id) clearDrag(); };
    inp.on('pointerdown', onDown);
    inp.on('pointermove', onMove);
    inp.on('pointerup', onUp);
    inp.on('pointerupoutside', onUp);
    inp.on('gameout', clearDrag);
    scene.events.once('shutdown', () => {
      inp.off('pointerdown', onDown); inp.off('pointermove', onMove);
      inp.off('pointerup', onUp); inp.off('pointerupoutside', onUp); inp.off('gameout', clearDrag);
      clearDrag();
    });
  };

  // ---- sync: platform gamepad (landscape) / portrait pad ----
  let lastSig = '';
  function syncControls() {
    const c = wantedControls();
    const portraitOn = portraitTouch() && !!playScene();
    showPad(portraitOn);
    if (!portraitOn && drag) clearDrag();
    if (!window.pillowfort?.gamepad) return;
    const sig = c ? JSON.stringify(c) : 'null';
    if (sig === lastSig) return;
    lastSig = sig;
    try { window.pillowfort?.gamepad?.setControls(c); } catch (e) { /* ignore */ }
  }
  TouchUI.sync = syncControls;
  TouchUI.controls = wantedControls;

  function start() {
    setInterval(syncControls, 120);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
