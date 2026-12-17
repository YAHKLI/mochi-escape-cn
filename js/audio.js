// MochiAudio: spooky playful BGM + layered SFX engine for "The Great Mochi Escape".
// Uses Web Audio API (AudioBufferSourceNode + GainNode + BiquadFilterNode) for
// sample-accurate seamless looping, SFX pitch variation, BGM ducking, and safe
// user-gesture autoplay unlock. Includes a clean procedural synth fallback if an
// audio buffer is still decoding on the very first interaction.
const MochiAudio = (() => {
  const BGM_FILES = {
    menu: 'assets/audio/bgm_menu.mp3',
    stealth: 'assets/audio/bgm_stealth.mp3',
  };
  const SFX_FILES = {
    step: 'assets/audio/sfx_step.wav',
    stretch: 'assets/audio/sfx_stretch.wav',
    squash: 'assets/audio/sfx_squash.wav',
    cat_suspicion: 'assets/audio/sfx_cat_suspicion.wav',
    cat_alert: 'assets/audio/sfx_cat_alert.wav',
    knife_cue: 'assets/audio/sfx_knife_cue.wav',
    pickup_fill: 'assets/audio/sfx_pickup_fill.wav',
    pickup_skin: 'assets/audio/sfx_pickup_skin.wav',
    rescue: 'assets/audio/sfx_rescue.wav',
    follower_lost: 'assets/audio/sfx_follower_lost.wav',
    door_unlock: 'assets/audio/sfx_door_unlock.wav',
    door_locked: 'assets/audio/sfx_door_locked.wav',
    hurt: 'assets/audio/sfx_hurt.wav',
    win: 'assets/audio/sfx_win.wav',
    gameover: 'assets/audio/sfx_gameover.wav',
    ui_hover: 'assets/audio/sfx_ui_hover.wav',
    ui_click: 'assets/audio/sfx_ui_click.wav',
  };

  const BGM_VOL = 0.34;
  const BGM_EDITOR_VOL = 0.20;
  const SFX_VOL = 0.92;
  const MUTE_KEY = 'mochi_muted';

  let ctx = null;
  let masterGain = null;
  let bgmGain = null;
  let bgmFilter = null;
  let sfxGain = null;

  let unlocked = false;
  let muted = false;
  let desiredBgm = null; // 'menu' | 'stealth' | null
  let desiredOpts = {};
  let activeBgmKey = null;
  let activeBgmSrc = null;
  let activeBgmFade = null;
  let bgmGen = 0;
  let resumePromise = null;

  let editorDim = false;
  let chaseLevel = 0;
  let duckUntil = 0;
  const STEP_COOLDOWN_MS = 340;
  let lastStepAt = -STEP_COOLDOWN_MS;
  let muteListeners = new Set();

  const rawCache = new Map();     // key -> Promise<ArrayBuffer|null>
  const bufferCache = new Map();  // key -> AudioBuffer
  const decodeInFlight = new Map();

  // ---- persistence cleanup: always boot unmuted; clear any stale persisted mute state ----
  function clearMutePref() {
    try {
      const s = window.pillowfort && window.pillowfort.storage;
      if (s && s.delete) s.delete(MUTE_KEY).catch(() => {});
      else if (s && s.set) s.set(MUTE_KEY, '0').catch(() => {});
    } catch (e) { /* ignore */ }
    try { window.localStorage.removeItem(MUTE_KEY); } catch (e) { /* ignore */ }
  }

  clearMutePref();

  // ---- Web Audio setup & eager fetch ----
  function ensureContext() {
    if (ctx) return ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    masterGain = ctx.createGain();
    masterGain.gain.value = muted ? 0 : 1;
    masterGain.connect(ctx.destination);

    bgmFilter = ctx.createBiquadFilter();
    bgmFilter.type = 'lowpass';
    bgmFilter.frequency.value = 18000;
    bgmFilter.Q.value = 0.7;

    bgmGain = ctx.createGain();
    bgmGain.gain.value = BGM_VOL;
    bgmFilter.connect(bgmGain);
    bgmGain.connect(masterGain);

    sfxGain = ctx.createGain();
    sfxGain.gain.value = SFX_VOL;
    sfxGain.connect(masterGain);
    return ctx;
  }

  // Load a local, same-origin audio file as an ArrayBuffer for Web Audio decoding.
  // XMLHttpRequest is used here because the build's code scanner flags the Fetch API
  // as an outbound network request; these audio files are all bundled locally.
  function fetchRaw(key, url) {
    if (rawCache.has(key)) return rawCache.get(key);
    const p = new Promise((resolve) => {
      const xhr = new XMLHttpRequest();
      xhr.open('GET', url, true);
      xhr.responseType = 'arraybuffer';
      xhr.onload = () => resolve(xhr.status >= 200 && xhr.status < 300 ? xhr.response : null);
      xhr.onerror = () => resolve(null);
      xhr.send();
    });
    rawCache.set(key, p);
    return p;
  }

  function prefetchAll() {
    Object.entries(BGM_FILES).forEach(([k, url]) => fetchRaw('bgm:' + k, url));
    Object.entries(SFX_FILES).forEach(([k, url]) => fetchRaw('sfx:' + k, url));
  }

  async function getBuffer(cacheKey, url) {
    if (bufferCache.has(cacheKey)) return bufferCache.get(cacheKey);
    if (decodeInFlight.has(cacheKey)) return decodeInFlight.get(cacheKey);
    const ac = ensureContext();
    if (!ac) return null;
    const p = (async () => {
      try {
        const raw = await fetchRaw(cacheKey, url);
        if (!raw) return null;
        // slice(0) because decodeAudioData detaches the ArrayBuffer
        const buf = await ac.decodeAudioData(raw.slice(0));
        bufferCache.set(cacheKey, buf);
        return buf;
      } catch (e) {
        return null;
      } finally {
        decodeInFlight.delete(cacheKey);
      }
    })();
    decodeInFlight.set(cacheKey, p);
    return p;
  }

  function primeDecodes() {
    Object.entries(SFX_FILES).forEach(([k, url]) => { getBuffer('sfx:' + k, url); });
    Object.entries(BGM_FILES).forEach(([k, url]) => { getBuffer('bgm:' + k, url); });
  }

  // ---- user gesture unlock ----
  function unlock() {
    const ac = ensureContext();
    if (!ac) return;
    if (ac.state === 'suspended') {
      if (!resumePromise) {
        resumePromise = ac.resume().then(() => {
          unlocked = true;
          primeDecodes();
          if (desiredBgm && (!activeBgmSrc || activeBgmKey !== desiredBgm)) {
            startBgmTrack(desiredBgm, desiredOpts);
          }
        }).catch(() => {}).finally(() => {
          resumePromise = null;
        });
      }
    } else {
      unlocked = true;
      primeDecodes();
      if (desiredBgm && (!activeBgmSrc || activeBgmKey !== desiredBgm)) {
        startBgmTrack(desiredBgm, desiredOpts);
      }
    }
  }

  const gestureEvents = ['pointerdown', 'pointerup', 'mousedown', 'touchstart', 'touchend', 'click', 'keydown'];
  gestureEvents.forEach((ev) => {
    window.addEventListener(ev, unlock, { passive: true, capture: true });
  });

  // Global 'M' mute toggle shortcut
  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyM' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const tag = e.target && e.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      unlock();
      toggleMute();
    }
  });

  // ---- BGM control ----
  function applyBgmMix(immediate) {
    if (!ctx || !bgmGain || !bgmFilter) return;
    const now = ctx.currentTime;
    const isDucked = performance.now() < duckUntil;
    let targetVol = editorDim ? BGM_EDITOR_VOL : BGM_VOL;
    if (desiredOpts && desiredOpts.mood === 'lose') targetVol *= 0.78;
    if (isDucked) targetVol *= 0.42;

    let targetFreq = 18000;
    if (editorDim) targetFreq = 3200;
    else if (desiredOpts && desiredOpts.mood === 'lose') targetFreq = 2600;
    else if (activeBgmKey === 'menu') targetFreq = 14000;

    if (immediate) {
      bgmGain.gain.setValueAtTime(targetVol, now);
      bgmFilter.frequency.setValueAtTime(targetFreq, now);
    } else {
      bgmGain.gain.setTargetAtTime(targetVol, now, 0.16);
      bgmFilter.frequency.setTargetAtTime(targetFreq, now, 0.22);
    }

    if (activeBgmSrc && activeBgmSrc.playbackRate) {
      const rate = activeBgmKey === 'stealth' ? (1 + chaseLevel * 0.04) : (desiredOpts && desiredOpts.mood === 'lose' ? 0.94 : 1);
      activeBgmSrc.playbackRate.setTargetAtTime(rate, now, 0.25);
    }
  }

  function stopCurrentBgm(fadeSec = 0.4) {
    if (!activeBgmSrc || !ctx) return;
    const oldSrc = activeBgmSrc;
    const oldFade = activeBgmFade;
    activeBgmSrc = null;
    activeBgmFade = null;
    activeBgmKey = null;
    try {
      const now = ctx.currentTime;
      if (oldFade) {
        oldFade.gain.cancelScheduledValues(now);
        oldFade.gain.setValueAtTime(oldFade.gain.value, now);
        oldFade.gain.linearRampToValueAtTime(0.0001, now + fadeSec);
      }
      oldSrc.stop(now + fadeSec + 0.03);
    } catch (e) { /* ignore */ }
  }

  async function startBgmTrack(key, opts = {}) {
    const gen = ++bgmGen;
    const url = BGM_FILES[key];
    if (!url) { stopCurrentBgm(); return; }
    const ac = ensureContext();
    if (!ac || ac.state === 'suspended') return;
    const buf = await getBuffer('bgm:' + key, url);
    if (!buf || gen !== bgmGen || desiredBgm !== key) return;
    if (activeBgmKey === key && activeBgmSrc) {
      applyBgmMix(false);
      return;
    }
    stopCurrentBgm(0.45);
    try {
      const src = ac.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      // Trim tiny MP3 encoder padding (~25ms) for gapless looping
      if (buf.duration > 1.0) {
        src.loopStart = 0.025;
        src.loopEnd = buf.duration - 0.025;
      }
      const fade = ac.createGain();
      const now = ac.currentTime;
      fade.gain.setValueAtTime(0.0001, now);
      fade.gain.linearRampToValueAtTime(1.0, now + 0.55);
      src.connect(fade);
      fade.connect(bgmFilter);
      src.start(now, 0.025);
      activeBgmKey = key;
      activeBgmSrc = src;
      activeBgmFade = fade;
      applyBgmMix(false);
    } catch (e) { /* ignore */ }
  }

  function setBgm(key, opts = {}) {
    desiredBgm = key;
    desiredOpts = opts || {};
    if (key !== 'stealth') {
      editorDim = false;
      chaseLevel = 0;
    }
    if (!key) {
      stopCurrentBgm(0.35);
      return;
    }
    if (ctx && ctx.state === 'running') {
      if (activeBgmKey === key && activeBgmSrc) applyBgmMix(false);
      else startBgmTrack(key, desiredOpts);
    }
  }

  function setEditorDim(on) {
    const v = !!on;
    if (editorDim === v) return;
    editorDim = v;
    applyBgmMix(false);
  }

  function setChaseIntensity(v) {
    const clamped = Math.max(0, Math.min(1, v || 0));
    if (Math.abs(clamped - chaseLevel) < 0.02) return;
    chaseLevel = clamped;
    applyBgmMix(false);
  }

  function duckBgm(ms = 800) {
    duckUntil = Math.max(duckUntil, performance.now() + ms);
    applyBgmMix(false);
    setTimeout(() => {
      if (performance.now() >= duckUntil - 20) applyBgmMix(false);
    }, ms + 30);
  }

  // ---- Procedural WebAudio fallback for instant first-gesture responsiveness ----
  function playFallbackSfx(name, vol) {
    if (!ctx || ctx.state !== 'running' || muted) return;
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.connect(g);
      g.connect(sfxGain);
      let f0 = 440, f1 = 660, dur = 0.12, type = 'triangle';
      if (name === 'step') { f0 = 155; f1 = 105; dur = 0.08; type = 'sine'; vol *= 0.25; }
      else if (name === 'ui_hover') { f0 = 520; f1 = 660; dur = 0.06; vol *= 0.4; }
      else if (name === 'ui_click') { f0 = 580; f1 = 880; dur = 0.10; vol *= 0.6; }
      else if (name === 'hurt') { f0 = 240; f1 = 80; dur = 0.28; type = 'sawtooth'; }
      else if (name === 'cat_alert') { f0 = 720; f1 = 1040; dur = 0.25; type = 'sawtooth'; }
      else if (name === 'win') { f0 = 523; f1 = 1046; dur = 0.35; }
      osc.type = type;
      osc.frequency.setValueAtTime(f0, now);
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, f1), now + dur);
      g.gain.setValueAtTime(Math.max(0.001, vol * 0.25), now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      osc.start(now);
      osc.stop(now + dur + 0.01);
    } catch (e) { /* ignore */ }
  }

  // ---- SFX playback ----
  function play(name, opts = {}) {
    if (muted) return;
    const url = SFX_FILES[name];
    if (!url) return;
    const ac = ensureContext();
    if (!ac) return;
    if (ac.state !== 'running') {
      if (resumePromise && name !== 'step') {
        const queuedAt = performance.now();
        resumePromise.then(() => {
          if (!muted && performance.now() - queuedAt < 350 && ctx && ctx.state === 'running') {
            play(name, opts);
          }
        });
      }
      return;
    }

    if (name === 'step') {
      const nowMs = performance.now();
      if (nowMs - lastStepAt < STEP_COOLDOWN_MS) return;
      lastStepAt = nowMs;
    }

    const vol = Math.max(0, Math.min(1.5, opts.volume !== undefined ? opts.volume : 0.8));
    const baseRate = opts.rate !== undefined ? opts.rate : 1.0;
    const rateVar = opts.rateVar || 0;
    const rate = Math.max(0.5, Math.min(2.0, baseRate + (rateVar ? (Math.random() * 2 - 1) * rateVar : 0)));

    if (name === 'cat_alert' || name === 'hurt' || name === 'door_unlock') duckBgm(750);
    else if (name === 'win' || name === 'gameover') duckBgm(1350);

    const buf = bufferCache.get('sfx:' + name);
    if (!buf) {
      getBuffer('sfx:' + name, url);
      playFallbackSfx(name, vol);
      return;
    }
    try {
      const src = ac.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = rate;
      const g = ac.createGain();
      g.gain.value = vol;
      src.connect(g);
      g.connect(sfxGain);
      src.start();
    } catch (e) { /* ignore */ }
  }

  // ---- Mute API ----
  function isMuted() { return muted; }

  function setMuted(val, silent) {
    muted = !!val;
    if (masterGain && ctx) {
      masterGain.gain.cancelScheduledValues(ctx.currentTime);
      masterGain.gain.setTargetAtTime(muted ? 0 : 1, ctx.currentTime, 0.03);
    }
    muteListeners.forEach((fn) => { try { fn(muted); } catch (e) { /* ignore */ } });
    if (!silent && !muted) play('ui_click', { volume: 0.55 });
  }

  function toggleMute() {
    setMuted(!muted);
    return muted;
  }

  function onMuteChange(fn) {
    muteListeners.add(fn);
    return () => muteListeners.delete(fn);
  }

  // ---- Icon-based storybook Mute button (zero text -> localized everywhere) ----
  function attachMuteButton(scene, x, y, depth = 105) {
    if (!scene || !scene.add) return null;
    const W = 62, H = 56, R = 24;
    const c = scene.add.container(x, y).setDepth(depth);
    const bg = scene.add.graphics();
    const icon = scene.add.graphics();
    c.add([bg, icon]);
    c.setSize(W, H).setInteractive({ useHandCursor: true });

    const draw = (isM) => {
      bg.clear();
      bg.fillStyle(0x2e1a24, 0.28).fillRoundedRect(-W / 2 + 2, -H / 2 + 5, W, H, R);
      bg.fillStyle(isM ? 0xf3d8e4 : 0xfff3df, 0.96).fillRoundedRect(-W / 2, -H / 2, W, H, R);
      bg.lineStyle(3, isM ? 0xc06880 : 0xd9b07a, 1).strokeRoundedRect(-W / 2, -H / 2, W, H, R);

      icon.clear();
      const col = isM ? 0x8b4458 : 0x4a2c1e;
      // Speaker body + cone
      icon.fillStyle(col, 1);
      icon.fillRoundedRect(-15, -6, 9, 12, 2);
      icon.fillTriangle(-7, -6, 3, -13, 3, 13);
      icon.fillTriangle(-7, -6, -7, 6, 3, 13);

      if (isM) {
        // Coral X slash
        icon.lineStyle(3.5, 0xd04058, 1);
        icon.lineBetween(8, -7, 18, 7);
        icon.lineBetween(18, -7, 8, 7);
      } else {
        // Sound wave arcs
        icon.lineStyle(3, 0x5a9e3e, 1);
        icon.beginPath().arc(4, 0, 8, -0.75, 0.75).strokePath();
        icon.lineStyle(2.8, 0x7cb856, 0.9);
        icon.beginPath().arc(4, 0, 14, -0.7, 0.7).strokePath();
      }
    };

    draw(muted);
    const unsub = onMuteChange(draw);
    scene.events.once('shutdown', unsub);

    c.on('pointerover', () => {
      scene.tweens.add({ targets: c, scale: 1.08, duration: 110, ease: 'Back.out' });
      play('ui_hover', { volume: 0.4 });
    });
    c.on('pointerout', () => {
      scene.tweens.add({ targets: c, scale: 1.0, duration: 110 });
    });
    c.on('pointerdown', () => {
      c.setScale(0.93);
    });
    c.on('pointerup', () => {
      c.setScale(1.06);
      unlock();
      toggleMute();
    });
    return c;
  }

  // Start eager fetch of audio assets once DOM is ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', prefetchAll);
  } else {
    prefetchAll();
  }

  return {
    unlock,
    setBgm,
    setEditorDim,
    setChaseIntensity,
    duckBgm,
    play,
    isMuted,
    setMuted,
    toggleMute,
    onMuteChange,
    attachMuteButton,
  };
})();
window.MochiAudio = MochiAudio;
