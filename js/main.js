const W = 1920, H = 1080;
const FONT = 'system-ui, -apple-system, sans-serif';
const HUD_FONT = "'Arial Rounded MT Bold', 'Trebuchet MS', system-ui, sans-serif";

// Starter maze for Level 1, used only when nothing has been saved for it yet.
// (# = block, F = filling, S = skin; rows 1..16, cols 1..30; 60px cells)
const DEFAULT_LEVEL1 = (() => {
  const rows = [
    '..........#.........#.........',
    '..........#.........#.........',
    '..####....#...####..#...####..',
    '..#.......#......#..#......#..',
    '..#..F....####...#..####...#..',
    '..#..............#.........#..',
    '..#####.....##...#.....S......',
    '............##.......####.....',
    '......#..............#........',
    '###...#....######....#.....###',
    '......#....#....#.........#...',
    '..S...#....#..F.#...###...#...',
    '...........#....#...###.......',
    '..####.....##..##.........F...',
    '.......#..............#.......',
    '.......#..............#.......',
  ];
  const d = { blocks: [], fillings: [], skins: [], knives: ['13,9,t,1', '7,13,t,1', '18,10,l,1', '26,12,r,1', '22,15,r,1', '10,3,r,1'] };
  rows.forEach((s, i) => [...s].forEach((ch, j) => {
    const cell = [j + 1, i + 1];
    if (ch === '#') d.blocks.push(cell); else if (ch === 'F') d.fillings.push(cell); else if (ch === 'S') d.skins.push(cell);
  }));
  const P = (c, r) => [c * 60 + 30, r * 60 + 30];
  d.cats = [
    [P(8, 6), P(16, 6), P(16, 8), P(8, 8)],
    [P(24, 11), P(29, 11), P(29, 15), P(24, 15)],
    [P(24, 1)],
  ];
  return d;
})();

// Persistent save store. Raw localStorage throws SecurityError inside the game
// iframe, so saves go through window.pillowfort.storage. Values are cached in
// memory (hydrated before the game boots) so reads stay synchronous.
const STORE_KEYS = ['mochi_levels', 'mochi_level_1', 'mochi_level_2', 'mochi_saved_level', 'mochi_lvl2_v1', 'mochi_lvl3_v1', 'mochi_lvl4_v1', 'mochi_lvl5_v1', 'mochi_progress'];
const MAX_CUSTOM_LEVELS = 40; // platform limit is 64 keys per player
// "First Tab in a level" Dev Note: scoped to the current playthrough only (in memory).
// Resets on page load and whenever a new playthrough starts (START GAME, PLAY AGAIN, RETRY).
let _devNoteAckRun = false;
function isDevNoteAcked() { return _devNoteAckRun; }
function markDevNoteAcked() { _devNoteAckRun = true; }
function resetDevNoteAck() { _devNoteAckRun = false; }
window.resetDevNoteAck = resetDevNoteAck;
const Store = {
  cache: {},
  getItem(k) { return Object.prototype.hasOwnProperty.call(this.cache, k) ? this.cache[k] : null; },
  // Updates the in-memory cache synchronously and returns a promise that settles
  // when the value is persisted (rejects if the platform refuses the write).
  setItem(k, v) {
    v = String(v);
    if (v.length > 60000) throw new Error(I18N.t('err_too_large', { n: v.length }));
    this.cache[k] = v;
    const s = window.pillowfort && window.pillowfort.storage;
    if (s) {
      const p = s.set(k, v);
      p.catch(e => console.warn('save failed', k, e));
      return p;
    }
    try { window.localStorage.setItem(k, v); } catch (e) { /* no persistent storage available */ }
    return Promise.resolve(v);
  },
  async loadKey(k) {
    const s = window.pillowfort && window.pillowfort.storage;
    let v = null, legacy = false;
    try { if (s) v = await s.get(k, null); } catch (e) { /* ignore */ }
    if (v == null) { try { v = window.localStorage.getItem(k); legacy = v != null; } catch (e) { /* blocked */ } }
    if (v != null) {
      if (typeof v !== 'string') v = JSON.stringify(v);
      this.cache[k] = v;
      if (s && legacy) s.set(k, v).catch(() => {}); // migrate old browser save
    }
  },
  async hydrate() {
    await Promise.all(STORE_KEYS.map(k => this.loadKey(k)));
    // custom levels each live under their own key (listed in mochi_levels)
    let list = [];
    try { list = JSON.parse(this.getItem('mochi_levels')) || []; } catch (e) { list = []; }
    if (Array.isArray(list)) await Promise.all(list.filter(e => e && e.key).map(e => this.loadKey(e.key)));
  },
};

// ---- custom level registry: mochi_levels = [{ name, key }], data in mochi_custom_<n> ----
const CustomLevels = {
  list() {
    try { const l = JSON.parse(Store.getItem('mochi_levels')); return Array.isArray(l) ? l.filter(e => e && e.name) : []; } catch (e) { return []; }
  },
  get(name) {
    const ent = this.list().find(l => l.name === name);
    if (!ent) return null;
    let d = ent.key ? Store.getItem(ent.key) : ent.data; // legacy entries stored data inline
    try { if (typeof d === 'string') d = JSON.parse(d); } catch (e) { d = null; }
    return d || null;
  },
  // writes level data (creating the entry if needed); returns a persistence promise
  save(name, data) {
    const list = this.list();
    let ent = list.find(l => l.name === name);
    const writes = [];
    if (!ent) {
      if (list.length >= MAX_CUSTOM_LEVELS) throw new Error(I18N.t('err_limit', { n: MAX_CUSTOM_LEVELS }));
      let n = 1;
      while (list.some(l => l.key === 'mochi_custom_' + n)) n++;
      ent = { name, key: 'mochi_custom_' + n };
      list.push(ent);
    } else if (!ent.key) {
      let n = 1;
      while (list.some(l => l.key === 'mochi_custom_' + n)) n++;
      ent.key = 'mochi_custom_' + n;
    }
    delete ent.data;
    writes.push(Store.setItem(ent.key, JSON.stringify(data)));
    writes.push(Store.setItem('mochi_levels', JSON.stringify(list.map(l => (l.key ? { name: l.name, key: l.key } : l)))));
    return Promise.all(writes);
  },
  nextName() {
    const list = this.list();
    let n = list.length + 1;
    while (list.some(l => l.name === 'Level ' + n || l.name === '第 ' + n + ' 关')) n++;
    return '第 ' + n + ' 关';
  },
};

const MochiRun = window.MochiRun = {
  levels: {},
  reset() { this.levels = {}; },
  recordClear(levelKey, stars, mochis, time) {
    if (!levelKey || levelKey === 'Sandbox') return;
    this.levels[levelKey] = {
      stars: Math.max(0, Number(stars) || 0),
      mochis: Math.max(0, Number(mochis) || 0),
      time: Math.max(0, Number(time) || 0),
    };
  },
  totals(extraMochis = 0) {
    let stars = 0, mochis = 0, time = 0, cleared = 0;
    for (const k of Object.keys(this.levels)) {
      const e = this.levels[k];
      if (!e) continue;
      cleared++;
      stars += e.stars || 0;
      mochis += e.mochis || 0;
      time += e.time || 0;
    }
    mochis += Math.max(0, Number(extraMochis) || 0);
    const totalLevels = (typeof LEVEL_INFO !== 'undefined' && Object.keys(LEVEL_INFO).length) || 5;
    return { stars, maxStars: totalLevels * 3, mochis, time, cleared };
  },
};

class LevelDesign extends Phaser.Scene {
  constructor(key) {
    super(key || 'Level1');
    this.levelKey = key || 'Level1';
    const m = /^Level([1-5])$/.exec(this.levelKey);
    this.levelNum = m ? Number(m[1]) : 0;
    this.isCustom = !this.levelNum;
    this.need = this.levelNum || 3;
    this.storeKey = 'mochi_level_' + (this.levelNum || 1);
  }

  getLevelList() { return CustomLevels.list(); }

  init(data) {
    this.startInEditor = !!(data && data.edit);
    this.sandboxAck = !!(data && data.acknowledged);
  }

  create() {
    this.state = 'play';
    this.leaving = false;
    this.sandboxPopupOpen = false;
    this.sandboxPopup = null;
    this.hudUi = null;
    this.bumpG = null; this.boxG = null; this.timerUi = null; this.tutBox = null;
    this.lives = 3;
    this.invuln = 0;
    this.elapsed = 0;
    this._lastTimerSec = -1;
    if (!this.isCustom && !this.sandbox && this.levelNum >= 1) {
      if (this.levelNum === 1) MochiRun.reset();
      else {
        for (const k of Object.keys(MochiRun.levels)) {
          const m = /^Level(\d+)$/.exec(k);
          if (!m || Number(m[1]) >= this.levelNum) delete MochiRun.levels[k];
        }
      }
    }
    this.keys = this.input.keyboard.addKeys('W,A,S,D,UP,DOWN,LEFT,RIGHT,R');
    this.input.keyboard.addCapture('UP,DOWN,LEFT,RIGHT,SPACE');
    if (window.TouchUI && TouchUI.attachDrag) TouchUI.attachDrag(this);

    // solid floor
    const g = this.add.graphics().setDepth(0);
    g.fillStyle(0xf7f2eb, 1).fillRect(0, 0, W, H);
    this.floorG = g;

    // design grid: 60px cells (32 x 18), press G to toggle
    const CELL = 60;
    this.gridLayer = this.add.container(0, 0).setDepth(6);
    const gg = this.add.graphics();
    gg.lineStyle(1, 0x7a5a4a, 0.35);
    for (let x = 0; x <= W; x += CELL) gg.lineBetween(x, 0, x, H);
    for (let y = 0; y <= H; y += CELL) gg.lineBetween(0, y, W, y);
    gg.lineStyle(2, 0x7a5a4a, 0.5);
    for (let x = 0; x <= W; x += CELL * 5) gg.lineBetween(x, 0, x, H);
    for (let y = 0; y <= H; y += CELL * 5) gg.lineBetween(0, y, W, y);
    this.gridLayer.add(gg);
    const lbl = { fontFamily: FONT, fontSize: '13px', color: '#7a5a4a', rtl: false };
    for (let c = 1; c < W / CELL - 1; c++) this.gridLayer.add(this.add.text(c * CELL + 3, CELL + 2, String(c), lbl));
    for (let r = 2; r < H / CELL - 1; r++) this.gridLayer.add(this.add.text(CELL + 3, r * CELL + 2, String(r), lbl));
    this.gridLayer.setVisible(false);

    // walls / counters [x,y,w,h]
    const full = [
      [0, 0, W, 40], [0, H - 40, W, 40], [0, 0, 40, H], [W - 40, 0, 40, H],
    ];
    const lows = [];
    const mkR = ([x, y, w, h]) => new Phaser.Geom.Rectangle(x, y, w, h);
    this.walls = full.map(mkR);
    this.lows = lows.map(mkR);
    this.solids = this.walls.concat(this.lows);
    // flour pits: only a STRETCHED mochi can bridge them; otherwise you are pushed back
    this.pits = [].map(mkR);
    this.lastSafe = { x: 180, y: H - 120 };
    this.initEditor();
    const pitG = this.add.graphics().setDepth(22);
    const hint = (x, y, t, col) => this.add.text(x, y, t, { fontFamily: FONT, fontSize: '22px', fontStyle: 'bold', color: col, align: 'center' }).setOrigin(0.5).setDepth(27);
    this.pits.forEach(r => {
      pitG.fillStyle(0x6b4a3a, 1).fillRoundedRect(r.x, r.y, r.width, r.height, 14);
      pitG.fillStyle(0x3d2a22, 1).fillRoundedRect(r.x + 8, r.y + 8, r.width - 16, r.height - 16, 10);
      pitG.fillStyle(0xffffff, 0.35);
      for (let i = 0; i < 14; i++) pitG.fillCircle(r.x + 14 + ((i * 53) % (r.width - 28)), r.y + 14 + ((i * 97) % (r.height - 28)), 4);
      hint(r.centerX, r.centerY, I18N.t('ed_flour_pit'), '#ffe9b0');
    });
    const wg = this.add.graphics().setDepth(20);
    this.wg = wg;
    this.baseWalls.forEach(r => {
      wg.fillStyle(0x000000, 0.15).fillRoundedRect(r.x + 6, r.y + 8, r.width, r.height, 12);
      wg.fillStyle(0xc9a27a, 1).fillRoundedRect(r.x, r.y, r.width, r.height, 12);
      wg.fillStyle(0xe8c9a0, 1).fillRoundedRect(r.x + 6, r.y + 6, r.width - 12, r.height - 12, 8);
    });

    this.lows.forEach(r => {
      wg.fillStyle(0x000000, 0.12).fillRoundedRect(r.x + 4, r.y + 6, r.width, r.height, 10);
      wg.fillStyle(0xe7a9b8, 1).fillRoundedRect(r.x, r.y, r.width, r.height, 10);
      wg.fillStyle(0xf6cdd6, 1).fillRoundedRect(r.x + 5, r.y + 5, r.width - 10, r.height - 14, 7);
    });

    // exit door
    this.exit = new Phaser.Geom.Rectangle(W - 160, 60, 110, 110);
    const eg = this.add.graphics().setDepth(25);
    this.exitG = eg;
    {
      const ex = this.exit.x, ey = this.exit.y;
      // warm light spilling out on the floor
      eg.fillStyle(0xffd27a, 0.18).fillEllipse(ex + 55, ey + 108, 150, 46);
      eg.fillStyle(0xffe3a0, 0.28).fillEllipse(ex + 55, ey + 106, 100, 28);
      // frame (rounded top = arch)
      eg.fillStyle(0x000000, 0.18).fillRoundedRect(ex + 4, ey + 6, 110, 106, { tl: 50, tr: 50, bl: 6, br: 6 });
      eg.fillStyle(0x6b3f22, 1).fillRoundedRect(ex, ey, 110, 106, { tl: 50, tr: 50, bl: 6, br: 6 });
      eg.fillStyle(0x8a5430, 1).fillRoundedRect(ex + 3, ey + 3, 104, 100, { tl: 47, tr: 47, bl: 4, br: 4 });
      // door planks
      const px = ex + 12, pw = 86, py = ey + 12;
      eg.fillStyle(0xc98f56, 1).fillRoundedRect(px, py, pw, 94, { tl: 40, tr: 40, bl: 2, br: 2 });
      const cols = [0xd9a066, 0xc48a50, 0xd29a5e, 0xbf8548];
      for (let i = 0; i < 4; i++) {
        const x0 = px + i * (pw / 4);
        eg.fillStyle(cols[i], 1).fillRect(x0 + 1, py + 22, pw / 4 - 2, 72);
        if (i === 1 || i === 2) eg.fillRect(x0 + 1, py + 8, pw / 4 - 2, 16);
        eg.lineStyle(1.5, 0x8a5430, 0.6).lineBetween(x0 + 6, py + 30, x0 + 6, py + 88);
      }
      eg.lineStyle(2, 0x7a4a28, 0.9);
      for (let i = 1; i < 4; i++) eg.lineBetween(px + i * (pw / 4), py + 6, px + i * (pw / 4), py + 94);
      // iron-ish bands
      eg.fillStyle(0x6b3f22, 0.8).fillRect(px, py + 38, pw, 5).fillRect(px, py + 74, pw, 5);
      // brass knob
      eg.fillStyle(0x000000, 0.25).fillCircle(ex + 85, ey + 64, 8);
      eg.fillStyle(0xd9a21e, 1).fillCircle(ex + 84, ey + 62, 7);
      eg.fillStyle(0xffe27a, 1).fillCircle(ex + 82, ey + 60, 3);
      // glowing gap at the bottom
      eg.fillStyle(0xfff0b8, 0.9).fillRect(px + 2, ey + 104, pw - 4, 3);
      eg.fillStyle(0xffe3a0, 0.5).fillRect(px + 2, ey + 100, pw - 4, 4);
    }

    // player
    const pg = this.add.graphics();
    pg.fillStyle(0x000000, 0.18).fillEllipse(0, 26, 70, 20);
    pg.fillStyle(0x9fd88a, 1).fillRoundedRect(-34, -30, 68, 60, 26);
    pg.fillStyle(0xb8e6a3, 1).fillRoundedRect(-26, -26, 40, 20, 10);
    pg.fillStyle(0x2d4a2d, 1).fillCircle(-12, -4, 4).fillCircle(12, -4, 4);
    pg.lineStyle(3, 0x2d4a2d).lineBetween(-20, -14, -7, -9).lineBetween(20, -14, 7, -9);
    pg.fillStyle(0xf4a3a3, 0.8).fillCircle(-22, 8, 5).fillCircle(22, 8, 5);
    this.player = this.add.container(180, H - 120, [pg]).setDepth(50);
    this.pr = 26;

    // rolling pins: [cx, cy, axis, range, speed]
    this.pins = [
    ].filter(p => p[4]).map(([cx, cy, axis, range, sp]) => {
      const c = this.add.graphics().setDepth(40);
      c.fillStyle(0xb98a5a, 1).fillRoundedRect(-65, -16, 130, 32, 14);
      c.fillStyle(0xd9ae7c, 1).fillRoundedRect(-50, -12, 100, 12, 6);
      c.fillStyle(0x8a5a30, 1).fillRoundedRect(-85, -7, 20, 14, 5).fillRoundedRect(65, -7, 20, 14, 5);
      return { g: c, cx, cy, axis, range, sp, t: Math.random() * 6 };
    });

    // cats (sentries are built by addSentry; editable in the level editor)
    this.cats = [];
    this.sentries = [];
    this.coneG = this.add.graphics().setDepth(45);
    this.barG = this.add.graphics().setDepth(60);
    this.pathG = this.add.graphics().setDepth(47);
    if (Array.isArray(this.savedCats)) this.savedCats.forEach(p => { if (p && p.length) this.addSentry(p); });
    else this.addSentry([[500, 300], [1400, 300], [1400, 800], [500, 800]]);

    // HUD
    this.hud = this.add.graphics().setDepth(100);
    this.msg = this.add.text(SW / 2, SH / 2, '', { fontFamily: HUD_FONT, fontSize: '96px', fontStyle: 'bold', color: '#ffe9a8', stroke: '#4a2a1e', strokeThickness: 18, align: 'center', shadow: { offsetX: 3, offsetY: 6, color: '#2e1a14', blur: 0, fill: true, stroke: true } }).setOrigin(0.5).setDepth(110);
    this.updateHud();

    // movement modes + debug panel
    this.vel = new Phaser.Math.Vector2(0, 0);
    this.face = new Phaser.Math.Vector2(1, 0);
    this.lungeT = 0; this.lungeCd = 0; this.form = 0;
    this.keys2 = this.input.keyboard.addKeys('Z,X');
    this.formTxt = this.add.text(W / 2, 52, '', { fontFamily: FONT, fontSize: '26px', fontStyle: 'bold', color: '#5a3a2a' }).setOrigin(0.5, 0).setDepth(100);

    // fog of war: the mochi only sees ~4 cells around it, and walls block its view
    this.fogOn = true;
    // low-res (1/4 scale) canvas mask, stretched up: gives a naturally soft, blurry edge
    this.fogScale = 4;
    const fogKey = 'fogTex_' + this.levelKey;
    if (this.textures.exists(fogKey)) this.textures.remove(fogKey);
    this.fogTex = this.textures.createCanvas(fogKey, W / this.fogScale, H / this.fogScale);
    this.fogImg = this.add.image(0, 0, fogKey).setOrigin(0, 0).setScale(this.fogScale).setDepth(90);
    

    // camera: zoomed in, smoothly follows the mochi, clamped to the room.
    // A second un-zoomed camera draws the HUD/editor UI (anything at depth >= 100).
    this.boxG = this.add.graphics().setDepth(70);
    this.uiCam = this.cameras.add(0, 0, SW, SH);
    this.camClassified = new WeakSet();
    const cam = this.cameras.main;
    cam.setBounds(0, 0, W, H);
    cam.setZoom(this.playZoom());
    cam.startFollow(this.player, true, 0.09, 0.09);
    cam.centerOn(this.player.x, this.player.y);
    this._stepAccum = 0;
    this._dustAccum = 0;
    this._prevForm = 0;
    this._knifeCueAt = 0;
    this._suspicionCueAt = 0;
    this._doorUnlocked = false;
    if (window.MochiAudio) {
      MochiAudio.setBgm('stealth');
      this.muteBtn = null;
    }
    this.showLevelBanner();
    this.initTutorial();
    if (this.sandbox && !this.sandboxAck) this.showSandboxNote();
    this.syncCams();
    // 2.5D storybook renderer (Three.js + Blender models) drawn under the Phaser canvas
    if (window.World3D) World3D.attach(this);
  }

  preload() {
    // Blender-rendered HUD icons
    if (!this.textures.exists('heart_full')) this.load.image('heart_full', 'assets/ui/heart_full.png');
    if (!this.textures.exists('heart_empty')) this.load.image('heart_empty', 'assets/ui/heart_empty.png');
    if (!this.textures.exists('mochi_icon')) this.load.image('mochi_icon', 'assets/ui/mochi_icon.png');
  }

  // gameplay camera zoom: desktop 1.5x; portrait frames ~11.5 maze cells across the narrow screen
  playZoom() { return PORTRAIT ? SW / 680 : 1.5; }

  syncCams() {
    for (const o of this.children.list) {
      if (this.camClassified.has(o)) continue;
      this.camClassified.add(o);
      if (o.depth >= 100) this.cameras.main.ignore(o);
      else this.uiCam.ignore(o);
    }
  }

  solidAt(x, y) {
    if (x < 40 || x > W - 40 || y < 40 || y > H - 40) return true;
    return this.blocks.has(Math.floor(x / 60) + ',' + Math.floor(y / 60));
  }

  drawFog() {
    if (!this.fogOn || !this.fogTex || !this.fogTex.context) return;
    const S = this.fogScale, ctx = this.fogTex.context;
    const cx = this.player.x, cy = this.player.y;
    // portrait phones: the fog only changes when the mochi moves (or walls / radius / 2D-fallback
    // visibility change), so skip the raycast + blurred canvas redraw on idle frames
    const lite = !!(window.TouchUI && TouchUI.portraitTouch && TouchUI.portraitTouch());
    const showImg = !!(this.fogImg && this.fogImg.visible);
    if (lite) {
      const fc = this._fogCache || (this._fogCache = {});
      const rx = Math.round(cx), ry = Math.round(cy), bv = this.blockVer || 0;
      if (fc.x === rx && fc.y === ry && fc.r === this.fogR && fc.bv === bv && fc.img === showImg) return;
      fc.x = rx; fc.y = ry; fc.r = this.fogR; fc.bv = bv; fc.img = showImg;
    } else this._fogCache = null;
    const R = this.fogR * 0.8, N = 120, STEP = 8;
    // raycast against walls/blocks
    const pts = [];
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      let r = 0;
      while (r < R) {
        r += STEP;
        if (this.solidAt(cx + ca * r, cy + sa * r)) break;
      }
      r = Math.min(r, R);
      pts.push([(cx + ca * r) / S, (cy + sa * r) / S]);
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.filter = 'none';
    ctx.clearRect(0, 0, W / S, H / S);
    const fg = ctx.createRadialGradient(cx / S, cy / S, 0, cx / S, cy / S, this.fogR / S);
    fg.addColorStop(0, 'rgba(34, 40, 82, 0.50)');
    fg.addColorStop(0.4, 'rgba(26, 30, 68, 0.66)');
    fg.addColorStop(0.75, 'rgba(18, 16, 46, 0.88)');
    fg.addColorStop(1, 'rgba(8, 6, 20, 1)');
    ctx.fillStyle = fg;
    ctx.fillRect(0, 0, W / S, H / S);
    // carve a soft lit area: radial gradient (opaque centre -> transparent edge), blurred
    const g = ctx.createRadialGradient(cx / S, cy / S, R * 0.35 / S, cx / S, cy / S, R / S);
    g.addColorStop(0, 'rgba(0,0,0,1)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalCompositeOperation = 'destination-out';
    ctx.filter = 'blur(2px)';
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < N; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();
    ctx.fill();
    ctx.filter = 'none';
    ctx.globalCompositeOperation = 'source-over';
    this.fogVer = (this.fogVer || 0) + 1;
    // the 3D renderer reads the fog canvas directly; on portrait phones only upload the Phaser
    // copy when the 2D fog image is actually on screen (editor / 2D fallback)
    if (!lite || showImg) this.fogTex.refresh();
  }

  initEditor() {
    const CELL = 60;
    const wpt = (p) => { const w = this.cameras.main.getWorldPoint(p.x, p.y); return { x: w.x, y: w.y }; };
    this.blocks = new Map();
    this.knives = new Map();
    this.knifeMode = false;
    this.skins = new Map(); this.skinMode = false; this.skinTotal = 0;
    this.followers = []; this.trail = []; this.fillHeld = 0; this.skinHeld = 0;
    this.fillings = new Map(); this.fillMode = false; this.fillTotal = 0; this.sliderDrag = false;
    this.fogR = this.fogR || 300;
    this.reveal = this.reveal || { walls: false, cats: false, knives: false, fill: false };
    // knife: 10x22 blade on a cell edge (t/b/l/r), 3 slots per edge (key: col,row,side,slot)
    const KL = 22, KW = 10;
    const slotPos = (i) => 10 + i * 20; // centre along the edge
    const knifeRect = (c, r, s, i) => {
      const x = c * CELL, y = r * CELL, o = slotPos(i) - KW / 2;
      if (s === 't') return new Phaser.Geom.Rectangle(x + o, y, KW, KL);
      if (s === 'b') return new Phaser.Geom.Rectangle(x + o, y + CELL - KL, KW, KL);
      if (s === 'l') return new Phaser.Geom.Rectangle(x, y + o, KL, KW);
      return new Phaser.Geom.Rectangle(x + CELL - KL, y + o, KL, KW);
    };
    const pickKnife = (p, c, r) => {
      const lx = p.x - c * CELL, ly = p.y - r * CELL;
      const d = { t: ly, b: CELL - ly, l: lx, r: CELL - lx };
      const s = Object.keys(d).reduce((a, b) => (d[a] <= d[b] ? a : b));
      const along = (s === 't' || s === 'b') ? lx : ly;
      return { s, i: Math.max(0, Math.min(2, Math.floor(along / 20))) };
    };
    const addKnifeAt = (c, r, s, i) => {
      const k = c + ',' + r + ',' + s + ',' + i;
      if (this.knives.has(k)) return;
      const px = c * CELL, py = r * CELL, o = slotPos(i);
      const pos = { t: [px + o, py, 0], b: [px + o, py + CELL, Math.PI], l: [px, py + o, -Math.PI / 2], r: [px + CELL, py + o, Math.PI / 2] }[s];
      const g = this.add.graphics().setDepth(30).setPosition(pos[0], pos[1]).setRotation(pos[2]);
      g.fillStyle(0x5a3a2a, 1).fillRoundedRect(-5, 0, 10, 7, 2);
      g.fillStyle(0xd7dde3, 1).fillTriangle(-5, 7, 5, 7, 0, KL);
      g.fillRect(-5, 7, 10, 5);
      g.fillStyle(0xffffff, 0.8).fillRect(-3, 8, 2, 7);
      this.knives.set(k, { rect: knifeRect(c, r, s, i), g });
    };
    const addKnife = (p, c, r) => {
      if (c < 1 || c > 30 || r < 1 || r > 16) return;
      if (c >= 29 && r <= 2) return;
      const { s, i } = pickKnife(p, c, r);
      addKnifeAt(c, r, s, i);
    };
    const removeKnife = (p, c, r) => {
      const { s, i } = pickKnife(p, c, r);
      const k = c + ',' + r + ',' + s + ',' + i, kn = this.knives.get(k);
      if (!kn) return false;
      kn.g.destroy(); this.knives.delete(k);
      return true;
    };
    this.pickKnife = pickKnife;
    const addFilling = (c, r) => {
      const k = c + ',' + r;
      if (this.fillings.has(k) || this.skins.has(k) || this.blocks.has(k)) return;
      if (c < 1 || c > 30 || r < 1 || r > 16) return;
      const x = c * CELL + CELL / 2, y = r * CELL + CELL / 2, matcha = true;
      const g = this.add.graphics().setDepth(40).setPosition(x, y);
      const core = 0x7fb83a, hi = 0xcfee9a;
      g.fillStyle(core, 0.18).fillCircle(0, 0, 26);
      g.fillStyle(core, 0.3).fillCircle(0, 0, 20);
      g.fillStyle(0x000000, 0.18).fillEllipse(0, 14, 24, 8);
      g.fillStyle(core, 1).fillCircle(0, 0, 14);
      g.lineStyle(2, hi, 0.9).strokeCircle(0, 0, 14);
      g.fillStyle(hi, 0.9).fillCircle(-5, -5, 4);
      g.fillStyle(0xffffff, 0.8).fillCircle(-6, -6, 1.5);
      this.tweens.add({ targets: g, scale: { from: 0.9, to: 1.12 }, duration: 700 + ((c * 37 + r * 17) % 5) * 60, yoyo: true, repeat: -1, ease: 'Sine.inOut' });
      this.fillings.set(k, { g, x, y });
      this.fillTotal = this.fillings.size; this.updateHud();
    };
    const removeFilling = (c, r) => {
      const k = c + ',' + r, f = this.fillings.get(k);
      if (!f) return false;
      this.tweens.killTweensOf(f.g); f.g.destroy(); this.fillings.delete(k);
      this.fillTotal = this.fillings.size; this.updateHud();
      return true;
    };
    const addSkin = (c, r) => {
      const k = c + ',' + r;
      if (this.skins.has(k) || this.fillings.has(k) || this.blocks.has(k)) return;
      if (c < 1 || c > 30 || r < 1 || r > 16) return;
      const x = c * CELL + CELL / 2, y = r * CELL + CELL / 2;
      const g = this.add.graphics().setDepth(40).setPosition(x, y);
      g.fillStyle(0xffd6ec, 0.2).fillCircle(0, 0, 28);
      g.fillStyle(0xffe6f3, 0.3).fillCircle(0, 0, 22);
      g.fillStyle(0xfff5fa, 0.75).fillEllipse(0, 2, 34, 26);
      g.lineStyle(2, 0xffb3d6, 0.9).strokeEllipse(0, 2, 34, 26);
      g.fillStyle(0xffffff, 0.9).fillCircle(-7, -4, 4);
      g.fillStyle(0xffc2de, 0.6).fillEllipse(5, 7, 12, 6);
      this.tweens.add({ targets: g, scale: { from: 0.88, to: 1.15 }, alpha: { from: 0.75, to: 1 }, duration: 800 + ((c * 29 + r * 13) % 5) * 60, yoyo: true, repeat: -1, ease: 'Sine.inOut' });
      this.skins.set(k, { g, x, y });
      this.skinTotal = this.skins.size; this.updateHud();
    };
    const removeSkin = (c, r) => {
      const k = c + ',' + r, f = this.skins.get(k);
      if (!f) return false;
      this.tweens.killTweensOf(f.g); f.g.destroy(); this.skins.delete(k);
      this.skinTotal = this.skins.size; this.updateHud();
      return true;
    };
    this.addFillingFn = addFilling; this.addSkinFn = addSkin; this.regen = [];
    this.baseWalls = this.walls.slice();
    const toast = this.add.text(SW / 2, PORTRAIT ? 300 : 100, '', { fontFamily: FONT, fontSize: PORTRAIT ? '36px' : '28px', fontStyle: 'bold', color: '#ffffff', backgroundColor: '#3a9a4a', padding: { x: 14, y: 8 } }).setOrigin(0.5, 0).setDepth(130).setAlpha(0);
    this.toast = (t) => { toast.setText(t).setAlpha(1); I18N.fit(toast, SW - 80); this.tweens.killTweensOf(toast); this.tweens.add({ targets: toast, alpha: 0, delay: 1800, duration: 500 }); };
    const rebuild = () => {
      this.blockVer = (this.blockVer || 0) + 1;
      this.walls = this.baseWalls.concat([...this.blocks.values()].map(b => b.rect));
      this.solids = this.walls.concat(this.lows);
    };
    const add = (c, r) => {
      const k = c + ',' + r;
      if (this.blocks.has(k)) return;
      const rect = new Phaser.Geom.Rectangle(c * CELL, r * CELL, CELL, CELL);
      const g = this.add.graphics().setDepth(20);
      g.fillStyle(0x000000, 0.15).fillRoundedRect(c * CELL + 4, r * CELL + 6, CELL, CELL, 10);
      g.fillStyle(0xc9a27a, 1).fillRoundedRect(c * CELL, r * CELL, CELL, CELL, 10);
      g.fillStyle(0xe8c9a0, 1).fillRoundedRect(c * CELL + 5, r * CELL + 5, CELL - 10, CELL - 10, 7);
      this.blocks.set(k, { rect, g });
      rebuild();
    };
    const remove = (c, r) => {
      const k = c + ',' + r, b = this.blocks.get(k);
      if (!b) return;
      b.g.destroy(); this.blocks.delete(k); rebuild();
    };
    // load saved level (key: mochi_saved_level)
    try {
      let d = null;
      if (this.isCustom) {
        d = CustomLevels.get(this.levelKey);
      } else {
        let raw = Store.getItem(this.storeKey);
        if (!raw && this.levelNum === 1) {
          raw = Store.getItem('mochi_saved_level');
          if (raw) Store.setItem(this.storeKey, raw);
        }
        if (raw) d = JSON.parse(raw);
        else if (this.levelKey === 'Level1') d = JSON.parse(JSON.stringify(DEFAULT_LEVEL1)); // never saved yet: starter maze
        else if (typeof LEVEL_LAYOUTS !== 'undefined' && LEVEL_LAYOUTS[this.levelKey]) d = buildLevelData(LEVEL_LAYOUTS[this.levelKey]);

      }
      if (d) {
        (d.blocks || []).forEach(([c, r]) => add(c, r));
        (d.knives || []).forEach(k => {
          const [c, r, s, i] = String(k).split(',');
          if (s) addKnifeAt(Number(c), Number(r), s, Number(i) || 0);
        });
        if (Array.isArray(d.cats)) this.savedCats = d.cats;
        (d.fillings || []).forEach(([c, r]) => addFilling(c, r));
        (d.skins || []).forEach(([c, r]) => addSkin(c, r));
      }
    } catch (e) { /* ignore */ }

    const btn = this.add.text(W - 60, H - 50, I18N.t('ed_save'), { fontFamily: FONT, fontSize: '26px', fontStyle: 'bold', color: '#ffffff', backgroundColor: '#3a9a4a', padding: { x: 14, y: 8 } })
      .setOrigin(1, 1).setDepth(120).setInteractive({ useHandCursor: true });
    const snapshot = () => {
      const cells = [...this.blocks.keys()].map(k => k.split(',').map(Number));
      return { blocks: cells, knives: [...this.knives.keys()], fillings: [...this.fillings].filter(([, v]) => !v.regen).map(([k]) => k.split(',').map(Number)), skins: [...this.skins].filter(([, v]) => !v.regen).map(([k]) => k.split(',').map(Number)), cats: this.sentries.map(s => s.path.map(q => [q[0], q[1]])) };
    };
    const persistCurrent = (data) => (this.isCustom
      ? CustomLevels.save(this.levelKey, data)
      : Store.setItem(this.storeKey, JSON.stringify(data)));
    const save = () => {
      const cells = [...this.blocks.keys()].map(k => k.split(',').map(Number));
      const data = snapshot(), json = JSON.stringify(data);
      try {
        persistCurrent(data).catch(e => { if (this.sys.isActive()) this.toast(I18N.t('toast_save_failed', { err: e && e.message ? e.message : e })); });
      } catch (e) { console.warn('save failed', e); this.toast(I18N.t('toast_save_failed', { err: e.message })); return; }
      console.log('MOCHI LEVEL (col,row, 60px cells):\n' + json);
      try { const p = navigator.clipboard && navigator.clipboard.writeText(json); if (p && p.catch) p.catch(() => {}); } catch (e) { /* ignore */ }
      this.toast(I18N.t('toast_saved', { blocks: cells.length, knives: this.knives.size, cats: this.sentries.length }));
    };
    btn.on('pointerdown', save);
    const mkBtn = (x, label, color) => this.add.text(x, H - 50, label, { fontFamily: FONT, fontSize: '26px', fontStyle: 'bold', color: '#ffffff', backgroundColor: color, padding: { x: 14, y: 8 } })
      .setOrigin(1, 1).setDepth(120).setInteractive({ useHandCursor: true });
    const clearBtn = mkBtn(btn.x - btn.width - 12, I18N.t('ed_clear'), '#c0392b');
    clearBtn.on('pointerdown', () => {
      this.blocks.forEach(b => b.g.destroy());
      this.knives.forEach(k => k.g.destroy());
      this.knives.clear();
      [...this.fillings.keys()].forEach(k => { const [fc, fr] = k.split(',').map(Number); removeFilling(fc, fr); });
      [...this.skins.keys()].forEach(k => { const [fc, fr] = k.split(',').map(Number); removeSkin(fc, fr); });
      this.blocks.clear();
      rebuild();
      this.toast(I18N.t('toast_cleared'));
    });
    let updateCatUi = () => {};
    const toolBtn = mkBtn(clearBtn.x - clearBtn.width - 12, I18N.t('ed_design_off'), '#5a6fa8');
    const knifeBtn = mkBtn(toolBtn.x - toolBtn.width - 12, I18N.t('ed_tool_block') + ' (K)', '#8a5a30');
    const toggleKnife = () => {
      this.knifeMode = !this.knifeMode;
      if (this.knifeMode && this.catMode) { this.catMode = false; this.activeCat = null; catBtn.setText(I18N.t('ed_cat_off') + ' (C)').setBackgroundColor('#b5651d'); }
      knifeBtn.setText(this.knifeMode ? I18N.t('ed_tool_knife') + ' (K)' : I18N.t('ed_tool_block') + ' (K)');
      if (this.knifeMode) offFill();
      updateCatUi();
    };
    knifeBtn.on('pointerdown', toggleKnife);
    this.input.keyboard.on('keydown-K', () => { if (this.editorOn && !this.sandboxPopupOpen) toggleKnife(); });
    const eraseBtn = mkBtn(knifeBtn.x - knifeBtn.width - 12, I18N.t('ed_eraser_off') + ' (E)', '#777');
    this.eraseMode = false;
    const toggleErase = () => {
      this.eraseMode = !this.eraseMode;
      eraseBtn.setText(this.eraseMode ? I18N.t('ed_eraser_on') + ' (E)' : I18N.t('ed_eraser_off') + ' (E)').setBackgroundColor(this.eraseMode ? '#c0392b' : '#777');
    };
    eraseBtn.on('pointerdown', toggleErase);
    this.input.keyboard.on('keydown-E', () => { if (this.editorOn && !this.sandboxPopupOpen) toggleErase(); });

    // ---- cat tool: click = place / add waypoint, click active start / Enter / N / NEW CAT = finish cat ----
    this.catMode = false;
    this.activeCat = null;
    const catBtn = mkBtn(eraseBtn.x - eraseBtn.width - 12, I18N.t('ed_cat_off') + ' (C)', '#b5651d');
    const finishCat = () => {
      if (this.sandboxPopupOpen || !this.editorOn || !this.catMode || !this.activeCat) return;
      this.activeCat = null;
      updateCatUi();
      this.toast(I18N.t('toast_cat_done'));
    };
    const toggleCat = () => {
      this.catMode = !this.catMode;
      if (this.catMode) { this.knifeMode = false; knifeBtn.setText(I18N.t('ed_tool_block') + ' (K)'); offFill(); }
      else this.activeCat = null;
      catBtn.setText(this.catMode ? I18N.t('ed_cat_on') + ' (C)' : I18N.t('ed_cat_off') + ' (C)').setBackgroundColor(this.catMode ? '#1e8449' : '#b5651d');
      updateCatUi();
    };
    catBtn.on('pointerdown', toggleCat);
    this.input.keyboard.on('keydown-C', () => { if (this.editorOn && !this.sandboxPopupOpen) toggleCat(); });
    this.input.keyboard.on('keydown-N', finishCat);
    this.input.keyboard.on('keydown-ENTER', finishCat);
    const fillBtn = mkBtn(catBtn.x - catBtn.width - 12, I18N.t('ed_fill_off') + ' (F)', '#a83245');
    const skinBtn = mkBtn(fillBtn.x - fillBtn.width - 12, I18N.t('ed_skin_off') + ' (S)', '#d77aa8');
    const offSkin = () => { if (this.skinMode) { this.skinMode = false; skinBtn.setText(I18N.t('ed_skin_off') + ' (S)').setBackgroundColor('#d77aa8'); } };
    const offFill = () => { offSkin(); if (this.fillMode) { this.fillMode = false; fillBtn.setText(I18N.t('ed_fill_off') + ' (F)').setBackgroundColor('#a83245'); } };
    const toggleFill = () => {
      const on = !this.fillMode;
      offFill();
      this.fillMode = on;
      if (this.fillMode) {
        this.knifeMode = false; knifeBtn.setText(I18N.t('ed_tool_block') + ' (K)');
        this.catMode = false; this.activeCat = null; catBtn.setText(I18N.t('ed_cat_off') + ' (C)').setBackgroundColor('#b5651d');
      }
      fillBtn.setText(this.fillMode ? I18N.t('ed_fill_on') + ' (F)' : I18N.t('ed_fill_off') + ' (F)').setBackgroundColor(this.fillMode ? '#1e8449' : '#a83245');
      updateCatUi();
    };
    fillBtn.on('pointerdown', toggleFill);
    this.input.keyboard.on('keydown-F', () => { if (this.editorOn && !this.sandboxPopupOpen) toggleFill(); });
    const toggleSkin = () => {
      const on = !this.skinMode;
      offFill();
      this.skinMode = on;
      if (on) {
        this.knifeMode = false; knifeBtn.setText(I18N.t('ed_tool_block') + ' (K)');
        this.catMode = false; this.activeCat = null; catBtn.setText(I18N.t('ed_cat_off') + ' (C)').setBackgroundColor('#b5651d');
      }
      skinBtn.setText(on ? I18N.t('ed_skin_on') + ' (S)' : I18N.t('ed_skin_off') + ' (S)').setBackgroundColor(on ? '#1e8449' : '#d77aa8');
      updateCatUi();
    };
    skinBtn.on('pointerdown', toggleSkin);
    this.input.keyboard.on('keydown-S', () => { if (this.editorOn && !this.sandboxPopupOpen) toggleSkin(); });
    const placeCat = (c, r, shift) => {
      if (c < 1 || c > 30 || r < 1 || r > 16 || this.blocks.has(c + ',' + r)) return;
      const cx = c * CELL + CELL / 2, cy = r * CELL + CELL / 2;
      const own = this.sentries.find(s => s.path.length && Math.floor(s.path[0][0] / CELL) === c && Math.floor(s.path[0][1] / CELL) === r);
      if (own && !shift) {
        if (this.activeCat === own) {
          this.activeCat = null;
          this.toast(I18N.t('toast_cat_done'));
        } else {
          this.activeCat = own;
          this.toast(I18N.t('toast_cat_selected'));
        }
        updateCatUi();
        return;
      }
      if (shift || !this.activeCat || !this.sentries.includes(this.activeCat)) {
        this.activeCat = this.addSentry([[cx, cy]]);
        this.toast(I18N.t('toast_cat_placed'));
        updateCatUi();
        return;
      }
      const last = this.activeCat.path[this.activeCat.path.length - 1];
      if (last[0] === cx && last[1] === cy) return;
      this.activeCat.path.push([cx, cy]);
      this.activeCat.pathVer++;
      this.activeCat.route = undefined;
      updateCatUi();
    };
    this.editorOn = false;
    const hover = this.add.graphics().setDepth(55);
    const setDesign = (on) => {
      this.editorOn = on;
      if (!on) this.activeCat = null;
      toolBtn.setText(on ? I18N.t('ed_design_on') : I18N.t('ed_design_off')).setBackgroundColor(on ? '#1e8449' : '#5a6fa8');
      // touch sandbox: while playing, park the play/edit toggle top-centre, clear of the touch D-pad & buttons
      if (toolBtn.touchHome) {
        if (on) toolBtn.setOrigin(1, 1).setPosition(toolBtn.touchHome.x, toolBtn.touchHome.y);
        else toolBtn.setOrigin(0.5, 0).setPosition(W / 2, 24);
      }
      [btn, clearBtn, knifeBtn, eraseBtn, catBtn, fillBtn, skinBtn].forEach(o => o.setVisible(on));
      panelObjs.forEach(o => o.setVisible(on));
      this.gridLayer.setVisible(on);
      this.fogOn = !on;
      if (this.fogImg) this.fogImg.setVisible(!on);
      const cam = this.cameras.main;
      if (on) { cam.stopFollow(); cam.setZoom(1); cam.centerOn(W / 2, H / 2); hover.clear(); }
      else { cam.setZoom(this.playZoom()); cam.startFollow(this.player, true, 0.09, 0.09); }
      if (!on) hover.clear();
      updateCatUi();
      if (this.tutBox) this.tutBox.setVisible(!on && this.tutStep < 3);
      if (window.MochiAudio) MochiAudio.setEditorDim(on);
    };
    toolBtn.on('pointerdown', () => setDesign(!this.editorOn));
    this.input.keyboard.addCapture('TAB');
    this.input.keyboard.on('keydown-TAB', (e) => {
      if (e && e.preventDefault) e.preventDefault();
      // the level editor is a desktop (mouse + keyboard) feature: no editor access on touch devices
      if (!this.sandbox && window.TouchUI && TouchUI.isTouch()) return;
      if (!this.sandboxPopupOpen) {
        const entering = !this.editorOn;
        setDesign(entering);
        if (entering && !this.sandbox && !isDevNoteAcked()) this.showSandboxNote();
      }
    });
    toolBtn.setVisible(false).disableInteractive();
    if (this.sandbox && window.TouchUI && TouchUI.isTouch()) {
      toolBtn.setVisible(true).setInteractive({ useHandCursor: true });
      toolBtn.setPadding(18, 14, 18, 14);
      toolBtn.touchHome = { x: toolBtn.x, y: toolBtn.y };
    }
    this.setDesign = setDesign;
    this.time.delayedCall(0, () => {
      setDesign(!!(this.sandbox || this.startInEditor));
      if (this.startInEditor && this.isCustom) this.toast(I18N.t('toast_created', { name: this.levelKey }));
    });
    // fog panel: range slider + reveal toggles
    const panelObjs = [], panelHit = [];
    const PX0 = W - 420, PW = 360, PY = H - 175, MINR = 120, MAXR = 900;
    const lab = this.add.text(W - 60, H - 192, '', { fontFamily: FONT, fontSize: '20px', fontStyle: 'bold', color: '#5a3a2a', backgroundColor: '#ffffffcc', padding: { x: 8, y: 3 } }).setOrigin(1, 1).setDepth(120);
    const track = this.add.rectangle(PX0 + PW / 2, PY, PW, 16, 0xc9a27a).setStrokeStyle(2, 0x5a3a2a).setDepth(120).setInteractive({ useHandCursor: true });
    const knob = this.add.circle(PX0, PY, 14, 0x1e8449).setStrokeStyle(3, 0xffffff).setDepth(121).setInteractive({ useHandCursor: true });
    const setKnob = () => { knob.x = PX0 + (this.fogR - MINR) / (MAXR - MINR) * PW; lab.setText(I18N.t('ed_fog_range', { n: (this.fogR / 60).toFixed(1) })); };
    const setFromX = (sx) => { const t = Phaser.Math.Clamp((sx - PX0) / PW, 0, 1); this.fogR = Math.round(MINR + t * (MAXR - MINR)); setKnob(); };
    track.on('pointerdown', (p) => { this.sliderDrag = true; setFromX(p.x); });
    knob.on('pointerdown', () => { this.sliderDrag = true; });
    this.input.on('pointermove', (p) => { if (this.sliderDrag && p.isDown) setFromX(p.x); });
    this.input.on('pointerup', () => { this.sliderDrag = false; });
    setKnob();
    panelObjs.push(lab, track, knob); panelHit.push(track, knob);
    let tx = W - 60;
    [['walls', I18N.t('ed_show_walls')], ['cats', I18N.t('ed_show_cats')], ['knives', I18N.t('ed_show_knives')], ['fill', I18N.t('ed_show_pickups')]].forEach(([key, label]) => {
      const t = this.add.text(tx, H - 104, '', { fontFamily: FONT, fontSize: '20px', fontStyle: 'bold', color: '#ffffff', padding: { x: 10, y: 5 } }).setOrigin(1, 1).setDepth(120).setInteractive({ useHandCursor: true });
      const upd = () => t.setText((this.reveal[key] ? '\u2714 ' : '\u2716 ') + label).setBackgroundColor(this.reveal[key] ? '#1e8449' : '#777');
      upd();
      t.on('pointerdown', () => { this.reveal[key] = !this.reveal[key]; upd(); });
      tx = t.x - t.width - 8;
      panelObjs.push(t); panelHit.push(t);
    });
    const newCatBtn = mkBtn(60, I18N.t('ed_new_cat'), '#1e8449').setOrigin(0, 1).setFontSize(21).setPadding(12, 6, 12, 6).setVisible(false);
    newCatBtn.on('pointerdown', finishCat);
    const catHint = this.add.text(60, H - 50, '', { fontFamily: FONT, fontSize: '20px', fontStyle: 'bold', color: '#4a2c1e', backgroundColor: '#fff3dfee', padding: { x: 12, y: 6 } }).setOrigin(0, 1).setDepth(120).setVisible(false);
    updateCatUi = () => {
      const show = !!(this.editorOn && this.catMode);
      const hasActive = show && !!(this.activeCat && this.sentries.includes(this.activeCat));
      newCatBtn.setVisible(hasActive);
      catHint.setVisible(show);
      if (!show) return;
      catHint.setText(hasActive ? I18N.t('ed_cat_hint_path') : I18N.t('ed_cat_hint_new'));
      const maxRight = clearBtn.x - clearBtn.width - 20;
      newCatBtn.setScale(1).setPosition(60, H - 50);
      const hintX = hasActive ? (60 + newCatBtn.width + 10) : 60;
      catHint.setScale(1).setPosition(hintX, H - 50);
      const totalW = (hasActive ? newCatBtn.width + 10 : 0) + catHint.width;
      const avail = maxRight - 60;
      if (totalW > avail && avail > 100) {
        const k = avail / totalW;
        if (hasActive) { newCatBtn.setScale(k); catHint.setPosition(60 + newCatBtn.width * k + 8, H - 50); }
        catHint.setScale(k);
      }
    };
    const uiBtns = [btn, clearBtn, knifeBtn, eraseBtn, catBtn, fillBtn, skinBtn, newCatBtn, catHint, ...panelHit];
    // toolbar: left-aligned from x=60 on its own row, positions from actual widths (reflowed on label change)
    const toolRow = [skinBtn, fillBtn, catBtn, eraseBtn, knifeBtn];
    toolRow.forEach(b => b.setFontSize(21).setPadding(10, 6, 10, 6));
    // reflow from actual widths; shrink the row if long translations would run into the reveal toggles
    const toggles = panelObjs.filter(o => o.type === 'Text' && o !== lab);
    const layoutTools = () => {
      const limit = toggles.reduce((m, o) => Math.min(m, o.x - o.width * o.scaleX), W - 60) - 24;
      const total = toolRow.reduce((sum, b) => sum + b.width + 10, -10);
      const k = Math.min(1, (limit - 60) / total);
      let x = 60;
      toolRow.forEach(b => { b.setOrigin(0, 1).setScale(k).setPosition(x, H - 100); x += b.width * k + 10; });
    };
    layoutTools();
    this.events.on('update', layoutTools);
    this.events.once('shutdown', () => this.events.off('update', layoutTools));

    this.input.mouse.disableContextMenu();
    this.game.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    // native right-click handling: converts screen coords to game coords itself
    const toGame = (e) => {
      const rect = this.game.canvas.getBoundingClientRect();
      return { x: (e.clientX - rect.left) * (W / rect.width), y: (e.clientY - rect.top) * (H / rect.height) };
    };
    const eraseAt = (p) => {
      if (this.sandboxPopupOpen || !this.editorOn) return;
      if (this.muteBtn && this.muteBtn.visible && this.muteBtn.getBounds().contains(p.x, p.y)) return;
      if (uiBtns.some(b => b.visible && b.getBounds().contains(p.x, p.y))) return;
      const wp0 = wpt(p);
      const c = Math.floor(wp0.x / CELL), r = Math.floor(wp0.y / CELL);
      if (this.blocks.has(c + ',' + r)) { remove(c, r); return; }
      if (removeFilling(c, r)) return;
      if (removeSkin(c, r)) return;
      // cats: remove the waypoint in this cell (a cat with no waypoints is deleted)
      for (let ci = 0; ci < this.sentries.length; ci++) {
        const s = this.sentries[ci];
        const wi = s.path.findIndex(([x, y]) => Math.floor(x / CELL) === c && Math.floor(y / CELL) === r);
        if (wi >= 0) {
          s.path.splice(wi, 1);
          if (!s.path.length) {
            s.g.destroy(); this.sentries.splice(ci, 1);
            if (this.activeCat === s) this.activeCat = null;
          } else {
            s.pathVer++; s.route = undefined; s.i = Math.min(s.i, s.path.length - 1);
            if (wi === 0) { s.x = s.path[0][0]; s.y = s.path[0][1]; }
          }
          updateCatUi();
          return;
        }
      }
      if (removeKnife(wp0, c, r)) return;
      // fallback: erase any knife in this cell
      for (const [k, kn] of this.knives) {
        const [kc, kr] = k.split(',');
        if (+kc === c && +kr === r) { kn.g.destroy(); this.knives.delete(k); return; }
      }
    };
    let lastErase = 0;
    const onDown = (e) => { if (e.button === 2 || (e.button === 0 && e.ctrlKey)) { lastErase = performance.now(); eraseAt(toGame(e)); } };
    const onMove = (e) => { if (e.buttons & 2) eraseAt(toGame(e)); };
    const onCtx = (e) => { e.preventDefault(); if (performance.now() - lastErase > 150) eraseAt(toGame(e)); };
    this.game.canvas.addEventListener('contextmenu', onCtx);
    this.game.canvas.addEventListener('mousedown', onDown);
    this.game.canvas.addEventListener('mousemove', onMove);
    this.events.once('shutdown', () => {
      this.game.canvas.removeEventListener('contextmenu', onCtx);
      this.game.canvas.removeEventListener('mousedown', onDown);
      this.game.canvas.removeEventListener('mousemove', onMove);
    });
    const cellOf = (p) => { const w = wpt(p); return [Math.floor(w.x / CELL), Math.floor(w.y / CELL)]; };
    const allowed = (c, r) => {
      if (c < 1 || c > 30 || r < 1 || r > 16) return false;
      const rc = new Phaser.Geom.Rectangle(c * CELL - 4, r * CELL - 4, CELL + 8, CELL + 8);
      if (c >= 29 && r <= 2) return false; // exit
      if (this.player && Phaser.Geom.Intersects.CircleToRectangle(new Phaser.Geom.Circle(this.player.x, this.player.y, 30), rc)) return false;
      return true;
    };
    const apply = (p, fromMove) => {
      if (this.sandboxPopupOpen || this.sliderDrag || !this.editorOn || (this.muteBtn && this.muteBtn.visible && this.muteBtn.getBounds().contains(p.x, p.y)) || uiBtns.some(b => b.visible && b.getBounds().contains(p.x, p.y))) return;
      const [c, r] = cellOf(p);
      const ev = p.event || {};
      const right = ev.button === 2 || (p.buttons & 2) === 2;
      const left = !right && (ev.button === 0 || (p.buttons & 1) === 1 || p.leftButtonDown());
      if (right) return; // handled by native listener above
      if (left && this.eraseMode) eraseAt(p);
      else if (left && this.catMode) { if (!fromMove) placeCat(c, r, ev.shiftKey); }
      else if (left && this.skinMode) addSkin(c, r);
      else if (left && this.fillMode) addFilling(c, r);
      else if (left && this.knifeMode) addKnife(wpt(p), c, r);
      else if (left && allowed(c, r)) add(c, r);
    };
    this.input.on('pointerdown', (p) => apply(p, false));
    this.input.on('pointermove', (p) => {
      if (this.sandboxPopupOpen || !this.editorOn) return;
      const [c, r] = cellOf(p);
      hover.clear();
      if (this.catMode) {
        const isActiveStart = this.activeCat && this.activeCat.path.length && Math.floor(this.activeCat.path[0][0] / CELL) === c && Math.floor(this.activeCat.path[0][1] / CELL) === r;
        const col = isActiveStart ? 0xe67e22 : 0x1e8449;
        hover.lineStyle(3, col, 0.95).strokeCircle(c * CELL + 30, r * CELL + 30, 24);
        hover.lineStyle(1, col, 0.5).strokeRect(c * CELL, r * CELL, CELL, CELL);
      } else if (this.knifeMode) {
        const pk = pickKnife(wpt(p), c, r);
        const kr = knifeRect(c, r, pk.s, pk.i);
        hover.lineStyle(3, 0xe67e22, 0.95).strokeRect(kr.x, kr.y, kr.width, kr.height);
        hover.lineStyle(1, 0xe67e22, 0.5).strokeRect(c * CELL, r * CELL, CELL, CELL);
      } else hover.lineStyle(3, allowed(c, r) ? 0x3a9a4a : 0xc0392b, 0.9).strokeRect(c * CELL, r * CELL, CELL, CELL);
      if (p.isDown) apply(p, true);
    });
  }

  addSentry(path) {
    const g = this.buildCatSprite();
    const p = path.map(q => [q[0], q[1]]);
    const s = { g, path: p, i: 0, x: p[0][0], y: p[0][1], detect: 0, pathVer: 0 };
    s.baseAng = p.length > 1 ? Math.atan2(p[1][1] - p[0][1], p[1][0] - p[0][0]) : 0;
    s.ang = s.baseAng;
    g.setPosition(s.x, s.y);
    this.sentries.push(s);
    return s;
  }

  drawCatEyes(g, alert) {
    g.clear();
    g.fillStyle(alert ? 0xff2d2d : 0xffd23f, 1).fillEllipse(-14, -2, 11, 12).fillEllipse(14, -2, 11, 12);
    g.fillStyle(0x1a1a1a, 1).fillEllipse(-14, -2, 3.5, 11).fillEllipse(14, -2, 3.5, 11);
  }

  buildCatSprite() {
    const b = this.add.graphics();
    b.fillStyle(0x000000, 0.2).fillEllipse(0, 38, 86, 20);
    // tail
    b.lineStyle(9, 0xe08a3c, 1); b.beginPath(); b.moveTo(30, 24); b.lineTo(50, 12); b.lineTo(54, -8); b.strokePath();
    // ears (outer + inner)
    b.fillStyle(0xe8913f, 1).fillTriangle(-38, -10, -32, -50, -12, -30).fillTriangle(38, -10, 32, -50, 12, -30);
    b.fillStyle(0xf4a3a3, 1).fillTriangle(-33, -16, -30, -40, -18, -28).fillTriangle(33, -16, 30, -40, 18, -28);
    // head + muzzle + forehead stripes
    b.fillStyle(0xf0a050, 1).fillCircle(0, 0, 38);
    b.fillStyle(0xfff1de, 1).fillEllipse(0, 15, 36, 24);
    b.lineStyle(4, 0xc7742a, 1);
    b.lineBetween(-6, -36, -4, -24); b.lineBetween(0, -37, 0, -25); b.lineBetween(6, -36, 4, -24);
    // eye whites + stern brows
    b.fillStyle(0xffffff, 1).fillEllipse(-14, -2, 17, 15).fillEllipse(14, -2, 17, 15);
    b.lineStyle(5, 0x5a2e12, 1);
    b.lineBetween(-25, -15, -6, -8); b.lineBetween(25, -15, 6, -8);
    // nose, mouth, whiskers
    b.fillStyle(0xe56b8a, 1).fillTriangle(-5, 8, 5, 8, 0, 14);
    b.lineStyle(2, 0x7a3d1e, 1);
    b.lineBetween(0, 14, 0, 18); b.lineBetween(0, 18, -6, 21); b.lineBetween(0, 18, 6, 21);
    b.lineStyle(2, 0xffffff, 0.85);
    b.lineBetween(-20, 14, -46, 9); b.lineBetween(-20, 18, -46, 20);
    b.lineBetween(20, 14, 46, 9); b.lineBetween(20, 18, 46, 20);
    // chef hat
    b.fillStyle(0xdfe3ea, 1).fillRoundedRect(-25, -50, 50, 14, 4);
    b.fillStyle(0xffffff, 1).fillRoundedRect(-25, -52, 50, 11, 4);
    b.fillCircle(-14, -64, 12).fillCircle(0, -70, 14).fillCircle(14, -64, 12);
    b.fillStyle(0xeceff4, 1).fillCircle(0, -68, 8);
    const pup = this.add.graphics();
    this.drawCatEyes(pup, false);
    const c = this.add.container(0, 0, [b, pup]).setDepth(50);
    c.pupils = pup;
    return c;
  }

  drawPaths() {
    const g = this.pathG;
    g.clear();
    if (!this.editorOn) return;
    const cols = [0xe67e22, 0x2980b9, 0x8e44ad, 0x16a085, 0xc0392b, 0xd4ac0d];
    this.sentries.forEach((s, idx) => {
      const col = cols[idx % cols.length], n = s.path.length;
      if (!s.pcache || s.pcache.ver !== this.blockVer || s.pcache.pv !== s.pathVer) {
        const legs = [];
        if (n > 1) {
          const cnt = n === 2 ? 1 : n;
          for (let k = 0; k < cnt; k++) {
            const a = s.path[k], b = s.path[(k + 1) % n];
            const rt = this.pathTo(a[0], a[1], b[0], b[1]);
            legs.push({ a, b, pts: rt ? [a].concat(rt) : null });
          }
        }
        s.pcache = { ver: this.blockVer, pv: s.pathVer, legs };
      }
      s.pcache.legs.forEach(L => {
        if (!L.pts) {
          g.lineStyle(3, 0xff0000, 0.6).lineBetween(L.a[0], L.a[1], L.b[0], L.b[1]); // unreachable
          return;
        }
        g.lineStyle(5, col, 0.65);
        g.beginPath(); g.moveTo(L.pts[0][0], L.pts[0][1]);
        for (let i = 1; i < L.pts.length; i++) g.lineTo(L.pts[i][0], L.pts[i][1]);
        g.strokePath();
        if (L.pts.length >= 2) {
          const p0 = L.pts[0], p1 = L.pts[1];
          const mx = (p0[0] + p1[0]) / 2, my = (p0[1] + p1[1]) / 2, an = Math.atan2(p1[1] - p0[1], p1[0] - p0[0]);
          const ux = Math.cos(an), uy = Math.sin(an);
          g.fillStyle(col, 1).fillTriangle(mx + ux * 9, my + uy * 9, mx - ux * 6 - uy * 7, my - uy * 6 + ux * 7, mx - ux * 6 + uy * 7, my - uy * 6 - ux * 7);
        }
      });
      s.path.forEach((w, k) => {
        g.fillStyle(col, 0.95).fillCircle(w[0], w[1], k === 0 ? 11 : 8);
        g.lineStyle(2, 0xffffff, 1).strokeCircle(w[0], w[1], k === 0 ? 11 : 8);
        if (k === 0) g.lineStyle(3, col, 0.9).strokeCircle(w[0], w[1], 20);
      });
      if (this.activeCat === s && this.catMode) g.lineStyle(3, 0x1e8449, 1).strokeCircle(s.path[0][0], s.path[0][1], 28);
    });
  }

  blocked(x0, y0, x1, y1, ignoreLow) {
    const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 10);
    for (let i = 1; i <= n; i++) {
      const x = x0 + (x1 - x0) * i / n, y = y0 + (y1 - y0) * i / n;
      if (this.walls.some(r => r.contains(x, y))) return true;
      if (!ignoreLow && this.lows.some(r => r.contains(x, y))) return true;
    }
    return false;
  }

  pathTo(sx, sy, tx, ty) {
    const CELL = 60, COLS = 32, ROWS = 18;
    const free = (c, r) => c >= 1 && c <= 30 && r >= 1 && r <= 16 && !this.blocks.has(c + ',' + r);
    const s = [Math.floor(sx / CELL), Math.floor(sy / CELL)], t = [Math.floor(tx / CELL), Math.floor(ty / CELL)];
    if (!free(t[0], t[1])) return null;
    const prev = new Map([[s[0] + ',' + s[1], null]]);
    const q = [s];
    while (q.length) {
      const [c, r] = q.shift();
      if (c === t[0] && r === t[1]) break;
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nc = c + dc, nr = r + dr, k = nc + ',' + nr;
        if (nc < 0 || nr < 0 || nc >= COLS || nr >= ROWS || prev.has(k) || !free(nc, nr)) continue;
        prev.set(k, [c, r]);
        q.push([nc, nr]);
      }
    }
    if (!prev.has(t[0] + ',' + t[1])) return null;
    const out = [];
    let cur = t;
    while (cur && !(cur[0] === s[0] && cur[1] === s[1])) {
      out.unshift([cur[0] * CELL + CELL / 2, cur[1] * CELL + CELL / 2]);
      cur = prev.get(cur[0] + ',' + cur[1]);
    }
    return out;
  }

  updateSentry(s, dt) {
    // sight metrics in grid units: 5 cells long, 60 degree field of view.
    // Squished (low profile) shortens how far the cat can spot you; stretched (slim) is still hard to catch at the cone edge.
    const formMul = this.form === -1 ? 0.55 : this.form === 1 ? 0.85 : 1;
    const SIGHT_CELLS = 3.5, RANGE = SIGHT_CELLS * 60 * formMul, HALF = Phaser.Math.DegToRad(24);
    const t = s.path[s.i];
    if (s.chase) {
      // CHASE: run to where the mochi was last seen, re-planning around blocks
      s.repath = (s.repath || 0) - dt;
      if (s.repath <= 0 || s.ver !== this.blockVer) {
        const tgt = s.lastSeen || [this.player.x, this.player.y];
        s.route = this.pathTo(s.x, s.y, tgt[0], tgt[1]);
        s.repath = 0.25; s.ver = this.blockVer;
      }
      if (s.route && s.route.length) {
        const tg = s.route[0];
        const dx = tg[0] - s.x, dy = tg[1] - s.y, d = Math.hypot(dx, dy);
        if (d < 6) s.route.shift();
        else {
          const step = Math.min(210 * (this.catSpeed || 1) * dt, d);
          s.x += dx / d * step; s.y += dy / d * step;
          s.ang = Phaser.Math.Angle.RotateTo(s.ang, Math.atan2(dy, dx), 8 * dt);
        }
      } else if (s.lastSeen) {
        // arrived at last known spot: look around while the timer runs out
        s.ang += 2 * dt;
      }
    } else {
    if (s.route === undefined || s.ver !== this.blockVer || s.ti !== s.i) {
      s.route = this.pathTo(s.x, s.y, t[0], t[1]);
      s.ver = this.blockVer; s.ti = s.i;
    }
    if (s.route === null) {
      // unreachable waypoint: wait, then try the next one
      s.wait = (s.wait || 0) + dt;
      if (s.wait > 1) { s.wait = 0; s.i = (s.i + 1) % s.path.length; }
    } else {
      const tgt = s.route.length ? s.route[0] : t;
      const dx = tgt[0] - s.x, dy = tgt[1] - s.y, d = Math.hypot(dx, dy);
      if (d < 6) {
        if (s.route.length) s.route.shift();
        else s.i = (s.i + 1) % s.path.length;
      } else {
        const step = Math.min(130 * (this.catSpeed || 1) * dt, d);
        s.x += dx / d * step; s.y += dy / d * step;
        s.ang = Phaser.Math.Angle.RotateTo(s.ang, Math.atan2(dy, dx), 2.5 * dt);
      }
    }
    }
    if (!s.chase && s.path.length < 2) s.ang = (s.baseAng || 0) + Math.sin(this.time.now / 900) * 0.9; // lone cat scans left/right
    // look direction + alert look + subtle breathing / alert pulse
    const alertNow = !!s.chase;
    if (s.eyeAlert !== alertNow) { s.eyeAlert = alertNow; this.drawCatEyes(s.g.pupils, alertNow); }
    s.g.pupils.setPosition(Math.cos(s.ang) * 3.5, Math.sin(s.ang) * 2.5);
    s.g.setScale(alertNow ? 1 + 0.06 * Math.sin(this.time.now / 70) : 1 + 0.015 * Math.sin(this.time.now / 400));
    s.g.setPosition(s.x, s.y);
    // multi-point visibility: sample the mochi's whole hitbox, not just its centre
    let vis = 0;
    if (this.state === 'play' && this.invuln <= 0) {
      const hw = this.hw, hh = this.hh, cx = this.player.x, cy = this.player.y;
      const pts = [];
      for (const fx of [-1, 0, 1]) for (const fy of [-1, 0, 1]) pts.push([cx + fx * (hw - 2), cy + fy * (hh - 2)]);
      let n = 0;
      for (const [qx, qy] of pts) {
        const ddx = qx - s.x, ddy = qy - s.y;
        if (Math.hypot(ddx, ddy) > RANGE) continue;
        if (Math.abs(Phaser.Math.Angle.Wrap(Math.atan2(ddy, ddx) - s.ang)) > HALF) continue;
        if (this.blocked(s.x, s.y, qx, qy, this.form === 1)) continue;
        n++;
      }
      vis = n / pts.length;
    }
    const seen = vis > 0;
    if (s.chase) {
      if (seen) { s.lastSeen = [this.player.x, this.player.y]; s.lost = 0; }
      else s.lost = (s.lost || 0) + dt;
      // give up after losing the mochi for 3s
      if (s.lost > 3) { s.chase = false; s.detect = 0; s.route = undefined; s.lastSeen = null; }
    } else {
      // partly hidden = slower detection; fully exposed = full speed
      s.detect = seen ? s.detect + dt * (0.35 + 0.65 * vis) : Math.max(0, s.detect - dt * 2.25);
      if (seen && !this.editorOn && s.detect > 0.35 && window.MochiAudio && (!this._suspicionCueAt || this.time.now - this._suspicionCueAt > 1700)) {
        this._suspicionCueAt = this.time.now;
        MochiAudio.play('cat_suspicion', { volume: 0.52, rate: 0.92 + Math.min(s.detect / 2, 1) * 0.18 });
      }
    }
    if (!this.editorOn && this.state === 'play' && this.followers.length) {
      this.followers.slice().forEach(f => {
        if (!f.hidden && !(f.h > 0) && Math.abs(f.g.x - s.x) < 34 + 30 && Math.abs(f.g.y - s.y) < 30 + 30) this.killFollower(f);
      });
    }
    // touching the cat in any state costs a life
    if (!this.editorOn && this.state === 'play' && this.invuln <= 0 &&
        Math.abs(this.player.x - s.x) < this.hw + 30 && Math.abs(this.player.y - s.y) < this.hh + 30) {
      this.hurt();
      s.chase = false; s.detect = 0; s.route = undefined; s.lastSeen = null; s.lost = 0;
    }
    const p = s.chase ? 1 : Math.min(s.detect / 2, 1);
    const c = this.coneG;
    c.fillStyle(Phaser.Display.Color.GetColor(255, Math.round(240 - 190 * p), Math.round(120 - 80 * p)), 0.28 + 0.2 * p);
    c.beginPath();
    c.moveTo(s.x, s.y);
    const conePts = [[s.x, s.y]];
    for (let i = 0; i <= 24; i++) {
      const a = s.ang - HALF + (2 * HALF) * i / 24;
      let r = 0;
      while (r < RANGE) {
        const x = s.x + Math.cos(a) * (r + 12), y = s.y + Math.sin(a) * (r + 12);
        if (this.solids.some(q => q.contains(x, y))) break;
        r += 12;
      }
      c.lineTo(s.x + Math.cos(a) * r, s.y + Math.sin(a) * r);
      conePts.push([s.x + Math.cos(a) * r, s.y + Math.sin(a) * r]);
    }
    c.closePath();
    c.fillPath();
    s.cone = { pts: conePts, p }; // mirrored by the 3D renderer
    const b = this.barG;
    if (s.chase) {
      b.fillStyle(0xe03a3a, 1).fillRoundedRect(s.x - 14, s.y - 96, 28, 12, 4);
      b.fillStyle(0xffffff, 1).fillRect(s.x - 2, s.y - 94, 4, 6).fillRect(s.x - 2, s.y - 86, 4, 2);
    } else if (s.detect > 0) {
      b.fillStyle(0x000000, 0.5).fillRoundedRect(s.x - 40, s.y - 90, 80, 12, 5);
      b.fillStyle(0xe03a3a, 1).fillRoundedRect(s.x - 38, s.y - 88, 76 * p, 8, 4);
    }
    if (!s.chase && s.detect >= 2) {
      s.chase = true; s.lost = 0; s.repath = 0; s.lastSeen = [this.player.x, this.player.y];
      if (window.MochiAudio) MochiAudio.play('cat_alert', { volume: 0.9, rateVar: 0.05 });
      this.toast(I18N.t('toast_spotted'));
    }
  }

  // small mochi face icon centred at (x,y); size = half-width
  hudMochi(g, x, y, r, o) {
    const ol = 0x2d4a2d, h = r * 0.88;
    if (o.empty) {
      g.fillStyle(0xffffff, 0.35).fillRoundedRect(x - r, y - h, r * 2, h * 2, r * 0.8);
      g.lineStyle(3, 0x7a5a4a, 0.55).strokeRoundedRect(x - r, y - h, r * 2, h * 2, r * 0.8);
      g.fillStyle(0x7a5a4a, 0.3).fillCircle(x - r * 0.34, y - r * 0.05, r * 0.1).fillCircle(x + r * 0.34, y - r * 0.05, r * 0.1);
      return;
    }
    const body = o.dim ? 0xc9cfc6 : o.pink ? 0xfff0f6 : 0x9fd88a;
    const hi = o.dim ? 0xe3e6e0 : o.pink ? 0xffffff : 0xb8e6a3;
    const line = o.dim ? 0x8a8f88 : o.pink ? 0xd77aa8 : ol;
    g.fillStyle(0x000000, 0.14).fillEllipse(x, y + h + 3, r * 1.7, r * 0.4);
    g.fillStyle(body, 1).fillRoundedRect(x - r, y - h, r * 2, h * 2, r * 0.8);
    g.fillStyle(hi, 1).fillRoundedRect(x - r * 0.75, y - h + r * 0.15, r * 1.0, r * 0.4, r * 0.2);
    g.lineStyle(3, line, 1).strokeRoundedRect(x - r, y - h, r * 2, h * 2, r * 0.8);
    g.fillStyle(line, 1).fillCircle(x - r * 0.34, y - r * 0.1, r * 0.11).fillCircle(x + r * 0.34, y - r * 0.1, r * 0.11);
    g.lineStyle(2.5, line, 1).beginPath().arc(x, y + r * 0.12, r * 0.25, 0.25, Math.PI - 0.25).strokePath();
    g.fillStyle(o.dim ? 0xd9d2d2 : 0xf4a3a3, o.dim ? 0.6 : 0.85).fillCircle(x - r * 0.62, y + r * 0.25, r * 0.15).fillCircle(x + r * 0.62, y + r * 0.25, r * 0.15);
  }

  updateHud() {
    if (!this.hud) return;
    const g = this.hud;
    g.clear();
    const NS = this.sandbox ? 0 : (typeof this.need === 'number' ? this.need : 3);
    const n = this.followers ? this.followers.length : 0;
    const iconOk = this.textures.exists('heart_full') && this.textures.exists('mochi_icon');
    if (!iconOk) {
      // fallback (icons failed to load): drawn hearts top-left, baby goal top-right
      const R = 22, gap = 56, x0 = 60, y = 78;
      for (let i = 0; i < 3; i++) this.hudMochi(g, x0 + 8 + i * gap, y, R, { dim: i >= this.lives });
      if (NS > 0) {
        const rx = SW - 64;
        for (let i = 0; i < NS; i++) this.hudMochi(g, rx - (NS - 1 - i) * gap, 114, R, i < n ? { pink: i % 2 === 0 } : { empty: true });
      }
      this.updateTimerHud(true);
      return;
    }
    if (!this.hudUi || !this.hudUi.title.scene) {
      const title = this.add.zone(0, 0, 1, 1);
      const P = PORTRAIT, hy = P ? 150 : 62;
      const mkIcon = (key, x, y, size, depth = 102) => {
        const sh = this.add.image(x + 3, y + 5, key).setDepth(depth - 1).setTint(0x2e1a14).setAlpha(0.3);
        const im = this.add.image(x, y, key).setDepth(depth);
        const fit = size / Math.max(im.width, im.height);
        sh.setScale(fit); im.setScale(fit);
        return { im, sh, fit };
      };
      const hearts = [0, 1, 2].map(i => P ? mkIcon('heart_full', 92 + i * 88, hy, 84) : mkIcon('heart_full', 74 + i * 66, hy, 62));
      const goalBg = NS > 0 ? this.add.graphics().setDepth(101) : null;
      const goalTxt = NS > 0 ? this.add.text(0, 114, '', { fontFamily: HUD_FONT, fontSize: P ? '36px' : '26px', fontStyle: 'bold', color: '#4a2c1e' }).setOrigin(0.5).setDepth(103) : null;
      const slots = [];
      for (let i = 0; i < NS; i++) slots.push(mkIcon('mochi_icon', 0, 114, P ? 54 : 40, 103));
      this.hudUi = { title, hearts, goalBg, goalTxt, slots, lives: this.lives, goalNS: NS };
    }
    const ui = this.hudUi;
    ui.hearts.forEach((h, i) => {
      const full = i < this.lives;
      h.im.setTexture(full ? 'heart_full' : 'heart_empty');
      h.sh.setTexture(full ? 'heart_full' : 'heart_empty');
    });
    if (this.lives < ui.lives) {
      const h = ui.hearts[Math.max(0, this.lives)];
      if (h) this.tweens.add({ targets: [h.im, h.sh], scale: { from: h.fit * 1.5, to: h.fit }, duration: 380, ease: 'Back.out' });
    }
    ui.lives = this.lives;
    if (ui.goalBg && ui.goalTxt && NS > 0) {
      const done = n >= NS;
      // portrait: same pill, scaled up ~1.35x so it reads on a phone, tucked under the CCTV clock
      const P = PORTRAIT;
      const gy = P ? 150 : 114, rightX = SW - (P ? 44 : 56), padX = P ? 26 : 22, iconStep = P ? 60 : 44, gap = P ? 14 : 12, pillH = P ? 74 : 54;
      ui.goalTxt.setText(I18N.t('hud_goal', { n, total: NS })).setColor(done ? '#3b7a28' : '#4a2c1e');
      I18N.fit(ui.goalTxt, P ? 340 : 320, P ? 54 : 40);
      const txtW = ui.goalTxt.width * ui.goalTxt.scaleX;
      const iconsW = NS * iconStep;
      const pillW = padX * 2 + iconsW + gap + txtW;
      const cx = rightX - pillW / 2;
      const g2 = ui.goalBg;
      g2.clear();
      g2.fillStyle(0x2e1a24, 0.25).fillRoundedRect(cx - pillW / 2 + 3, gy - pillH / 2 + 5, pillW, pillH, pillH / 2);
      g2.fillStyle(0xfff3df, 0.94).fillRoundedRect(cx - pillW / 2, gy - pillH / 2, pillW, pillH, pillH / 2);
      g2.lineStyle(3, done ? 0x5a9e3e : 0xd9b07a, 1).strokeRoundedRect(cx - pillW / 2, gy - pillH / 2, pillW, pillH, pillH / 2);
      const iconsLeft = I18N.rtl ? (cx + pillW / 2 - padX - iconsW) : (cx - pillW / 2 + padX);
      const txtX = I18N.rtl ? (cx - pillW / 2 + padX + txtW / 2) : (cx + pillW / 2 - padX - txtW / 2);
      ui.goalTxt.setPosition(txtX, gy);
      ui.slots.forEach((s, i) => {
        const got = i < n;
        const sx = iconsLeft + iconStep / 2 + i * iconStep;
        s.im.setPosition(sx, gy).setAlpha(got ? 1 : 0.35).setTint(got ? 0xffffff : 0x8a8098);
        s.sh.setPosition(sx + 2, gy + 4).setAlpha(got ? 0.3 : 0.12);
      });
    }
    this.updateTimerHud(true);
    if (this.uiCam) this.syncCams();
  }

  updateTimerHud(force) {
    if (!this.hud) return;
    const sec = Math.max(0, Math.floor(this.elapsed || 0));
    if (!force && sec === this._lastTimerSec) return;
    this._lastTimerSec = sec;
    if (!this.timerUi || !this.timerUi.txt.scene) {
      const bg = this.add.graphics().setDepth(101);
      const txt = this.add.text(0, 0, '', { fontFamily: HUD_FONT, fontSize: PORTRAIT ? '34px' : '25px', fontStyle: 'bold', color: '#4a2c1e' }).setOrigin(0.5).setDepth(103);
      this.timerUi = { bg, txt };
    }
    const NS = this.sandbox ? 0 : (typeof this.need === 'number' ? this.need : 3);
    const P = PORTRAIT;
    const ty = P ? (NS > 0 ? 240 : 150) : (NS > 0 ? 174 : 114);
    const rightX = SW - (P ? 44 : 56), padX = P ? 26 : 22, pillH = P ? 62 : 48;
    const ui = this.timerUi;
    const label = typeof formatTime === 'function' ? I18N.t('hud_time', { t: formatTime(sec) }) : ('TIME ' + sec);
    ui.txt.setText(label);
    I18N.fit(ui.txt, 300, P ? 48 : 36);
    const txtW = ui.txt.width * ui.txt.scaleX;
    const pillW = padX * 2 + txtW;
    const cx = rightX - pillW / 2;
    ui.bg.clear();
    ui.bg.fillStyle(0x2e1a24, 0.25).fillRoundedRect(cx - pillW / 2 + 3, ty - pillH / 2 + 5, pillW, pillH, pillH / 2);
    ui.bg.fillStyle(0xfff3df, 0.94).fillRoundedRect(cx - pillW / 2, ty - pillH / 2, pillW, pillH, pillH / 2);
    ui.bg.lineStyle(3, 0xd9b07a, 1).strokeRoundedRect(cx - pillW / 2, ty - pillH / 2, pillW, pillH, pillH / 2);
    ui.txt.setPosition(cx, ty);
    if (this.uiCam) this.syncCams();
  }

  initTutorial() {
    if (this.levelKey !== 'Level1' || this.sandbox || this.isCustom) return;
    this.tutStep = -1;
    this.tutShapeDone = false;
    const bg = this.add.graphics();
    const badge = this.add.text(0, 0, '', { fontFamily: HUD_FONT, fontSize: '20px', fontStyle: 'bold', color: '#fff6e6' }).setOrigin(0.5);
    // portrait: a bigger, word-wrapped pill under the HUD (the bottom of the screen is the touch gamepad)
    const P = PORTRAIT;
    const txt = this.add.text(0, 0, '', { fontFamily: HUD_FONT, fontSize: P ? '34px' : '25px', fontStyle: 'bold', color: '#4a2c1e', align: 'center',
      wordWrap: P ? { width: SW - 260, useAdvancedWrap: true } : undefined }).setOrigin(0.5);
    if (P) badge.setFontSize(28);
    this.tutBox = this.add.container(SW / 2, P ? 360 : H - 54, [bg, badge, txt]).setDepth(112);
    this.tutParts = { bg, badge, txt };
    this.setTutorialStep(0);
  }

  setTutorialStep(step) {
    if (!this.tutBox || !this.tutParts) return;
    this.tutStep = step;
    const touch = !!(window.TouchUI && TouchUI.isTouch());
    const drag = touch && TouchUI.portraitTouch && TouchUI.portraitTouch();
    const keys = [drag ? 'tut_move_drag' : touch ? 'tut_move_touch' : 'tut_move', 'tut_rescue', 'tut_escape'];
    if (step < 0 || step >= keys.length || this.editorOn || this.state !== 'play') {
      this.tutBox.setVisible(false);
      return;
    }
    this.tutBox.setVisible(true);
    const { bg, badge, txt } = this.tutParts;
    badge.setText(I18N.num(step + 1) + '/' + I18N.num(keys.length));
    txt.setScale(1).setText(I18N.t(keys[step]));
    // on touch screens keep the pill clear of the D-pad (bottom-left) and buttons (bottom-right)
    const P = PORTRAIT;
    if (P) I18N.fit(txt, SW - 260, 130);
    else I18N.fit(txt, touch ? W - 860 : W - 320, 44);
    const txtW = txt.width * txt.scaleX;
    const badgeW = Math.max(P ? 70 : 54, badge.width + 20), badgeH = P ? 44 : 34;
    const padX = 24, gap = 14, pillH = P ? Math.max(76, txt.height * txt.scaleY + 30) : 56;
    const pillW = padX * 2 + badgeW + gap + txtW;
    bg.clear();
    bg.fillStyle(0x2e1a24, 0.28).fillRoundedRect(-pillW / 2 + 3, -pillH / 2 + 6, pillW, pillH, pillH / 2);
    bg.fillStyle(0xfff3df, 0.95).fillRoundedRect(-pillW / 2, -pillH / 2, pillW, pillH, pillH / 2);
    bg.lineStyle(3, 0xd9b07a, 1).strokeRoundedRect(-pillW / 2, -pillH / 2, pillW, pillH, pillH / 2);
    const bx = I18N.rtl ? (pillW / 2 - padX - badgeW / 2) : (-pillW / 2 + padX + badgeW / 2);
    const tx = I18N.rtl ? (-pillW / 2 + padX + txtW / 2) : (pillW / 2 - padX - txtW / 2);
    bg.fillStyle(0x6e9e4c, 1).fillRoundedRect(bx - badgeW / 2, -badgeH / 2, badgeW, badgeH, badgeH / 2);
    badge.setPosition(bx, 0);
    txt.setPosition(tx, 0);
    this.tweens.killTweensOf(this.tutBox);
    this.tweens.add({ targets: this.tutBox, scale: { from: 0.92, to: 1 }, duration: 240, ease: 'Back.out' });
  }

  updateTutorial() {
    if (!this.tutBox) return;
    if (this.editorOn || this.state !== 'play') { this.tutBox.setVisible(false); return; }
    this.tutBox.setVisible(this.tutStep < 3);
    if (this.form === 1 || this.form === -1) this.tutShapeDone = true;
    const need = this.need || 1;
    const want = this.followers.length >= need ? 2 : this.tutShapeDone ? 1 : 0;
    if (want !== this.tutStep) this.setTutorialStep(want);
  }

  hitWall(x, y) {
    const hw = this.hw, hh = this.hh;
    return this.solids.some(w => x + hw > w.x && x - hw < w.right && y + hh > w.y && y - hh < w.bottom);
  }

  hurt() {
    if (this.invuln > 0 || this.state !== 'play') return;
    this.lives--;
    this.invuln = 1500;
    if (window.MochiAudio) MochiAudio.play('hurt', { volume: 0.92 });
    this.player.setPosition(180, H - 120);
    this.trail = [];
    if (this.followers) {
      this.followers.forEach(f => {
        if ((f.h || 0) > 0) { f.tx = 180; f.ty = H - 120; f.g.setPosition(180, H - 120); }
      });
    }
    this.cameras.main.shake(200, 0.01);
    this.updateHud();
    if (this.lives <= 0) {
      this.state = 'over';
      this.dismissLevelBanner();
      if (window.MochiAudio) MochiAudio.setChaseIntensity(0);
      this.msg.setPosition(SW / 2, SH / 2).setText(I18N.t('msg_gobbled')); I18N.fit(this.msg, SW - 120);
      const currentMochis = this.followers ? this.followers.length : 0;
      const totals = MochiRun.totals(currentMochis);
      this.time.delayedCall(1100, () => this.finishRun('EndingScreen', {
        result: 'lose',
        level: this.levelKey,
        totalStars: totals.stars,
        maxStars: totals.maxStars,
        totalMochis: totals.mochis,
      }));
    }
  }

  // fade both cameras and move on (next level / ending screen)
  finishRun(dest, data) {
    if (this.leaving) return;
    this.leaving = true;
    this.cameras.main.fadeOut(450, 46, 26, 36);
    if (this.uiCam) this.uiCam.fadeOut(450, 46, 26, 36);
    this.time.delayedCall(470, () => this.scene.start(dest, data));
  }

  // storybook level card shown when a campaign level starts, plus a small level chip in the HUD
  showLevelBanner() {
    const info = typeof LEVEL_INFO !== 'undefined' && LEVEL_INFO[this.levelKey];
    if (!info) return;
    if (window.MochiAudio) MochiAudio.play('pickup_skin', { volume: 0.42, rate: 0.85 });
    const F = HUD_FONT;
    const c = this.add.container(SW / 2, SH / 2 - 5).setDepth(115);
    const bs = PORTRAIT ? 1.3 : 1; // portrait: card spans most of the narrow screen
    const g = this.add.graphics();
    const bw = 760, bh = 210;
    g.fillStyle(0x2e1a24, 0.35).fillRoundedRect(-bw / 2 + 6, -bh / 2 + 12, bw, bh, 36);
    g.fillStyle(0xb98550, 1).fillRoundedRect(-bw / 2, -bh / 2 + 10, bw, bh, 36);
    g.fillStyle(0xf6d59b, 1).fillRoundedRect(-bw / 2, -bh / 2, bw, bh, 36);
    g.lineStyle(5, 0x4a2c1e, 1).strokeRoundedRect(-bw / 2, -bh / 2, bw, bh, 36);
    g.lineStyle(3, 0xffffff, 0.6).strokeRoundedRect(-bw / 2 + 10, -bh / 2 + 10, bw - 20, bh - 20, 28);
    const t1 = this.add.text(0, -58, I18N.t('level_label', { n: info.num }), { fontFamily: F, fontSize: '42px', fontStyle: 'bold', color: '#fff6e6', stroke: '#8a6cc0', strokeThickness: 10 }).setOrigin(0.5);
    const t2 = this.add.text(0, 2, I18N.t('level' + info.num + '_name'), { fontFamily: F, fontSize: '56px', fontStyle: 'bold', color: '#4a2c1e' }).setOrigin(0.5);
    I18N.fit(t1, bw - 80, 60); I18N.fit(t2, bw - 60, 76);
    // goal as icons: N mochis -> arrow -> door
    const goal = [];
    const gy = 64, step = 46, total = info.need * step + 90;
    let gx = -total / 2 + step / 2;
    for (let i = 0; i < info.need; i++, gx += step) {
      if (this.textures.exists('mochi_icon')) { const m = this.add.image(gx, gy, 'mochi_icon'); m.setScale(40 / Math.max(m.width, m.height)); goal.push(m); }
    }
    const gg = this.add.graphics();
    gg.fillStyle(0x6e4a2e, 1).fillTriangle(gx - 10, gy - 12, gx - 10, gy + 12, gx + 10, gy);
    const dx = gx + 44;
    gg.fillStyle(0x6b3f22, 1).fillRoundedRect(dx - 16, gy - 20, 32, 40, { tl: 16, tr: 16, bl: 3, br: 3 });
    gg.fillStyle(0xc98f56, 1).fillRoundedRect(dx - 11, gy - 15, 22, 35, { tl: 11, tr: 11, bl: 1, br: 1 });
    gg.fillStyle(0xffd27a, 1).fillCircle(dx + 5, gy + 3, 3);
    goal.push(gg);
    c.add([g, t1, t2, ...goal]);
    this.levelBanner = c;
    c.setScale(0.6 * bs).setAlpha(0);
    this.tweens.add({ targets: c, scale: bs, alpha: 1, duration: 420, ease: 'Back.out' });
    this.tweens.add({ targets: c, alpha: 0, y: c.y - 40, delay: 2600, duration: 500, onComplete: () => { if (this.levelBanner === c) this.levelBanner = null; c.destroy(); } });
  }

  dismissLevelBanner() {
    if (this.levelBanner && this.levelBanner.scene) {
      this.tweens.killTweensOf(this.levelBanner);
      this.levelBanner.destroy();
    }
    this.levelBanner = null;
  }

  showSandboxNote() {
    if (this.sandboxPopup) return;
    this.sandboxPopupOpen = true;
    const CX = SW / 2, CY = SH / 2, pw = 980, ph = 520;
    const ps = Math.min(1, (SW - 40) / pw); // narrow portrait screens: shrink the card to fit
    const c = this.add.container(0, 0).setDepth(200);
    const dim = this.add.rectangle(CX, CY, SW, SH, 0x2e1a24, 0.6).setInteractive();
    const panel = this.add.container(CX, CY);
    const g = this.add.graphics();
    g.fillStyle(0x2e1a24, 0.35).fillRoundedRect(-pw / 2 + 8, -ph / 2 + 16, pw, ph, 40);
    g.fillStyle(hex(PAL.biscuit[1]), 1).fillRoundedRect(-pw / 2, -ph / 2 + 12, pw, ph, 40);
    g.fillStyle(hex(PAL.biscuit[0]), 1).fillRoundedRect(-pw / 2, -ph / 2, pw, ph, 40);
    g.lineStyle(5, hex(PAL.ink), 1).strokeRoundedRect(-pw / 2, -ph / 2, pw, ph, 40);
    g.lineStyle(3, 0xffffff, 0.6).strokeRoundedRect(-pw / 2 + 12, -ph / 2 + 12, pw - 24, ph - 24, 30);
    // inner cream note card
    const nw = pw - 104, nh = 236, ny = -14;
    g.fillStyle(0xfff6e6, 0.88).fillRoundedRect(-nw / 2, ny - nh / 2, nw, nh, 24);
    g.lineStyle(3, 0xd9b07a, 0.95).strokeRoundedRect(-nw / 2, ny - nh / 2, nw, nh, 24);
    const hit = this.add.rectangle(0, 0, pw, ph, 0, 0).setInteractive();
    const title = this.add.text(0, -ph / 2 + 64, I18N.t('sandbox_note_title'), {
      fontFamily: MENU_FONT, fontSize: '50px', fontStyle: 'bold', color: PAL.cream, stroke: PAL.lavender[1], strokeThickness: 12,
    }).setOrigin(0.5);
    I18N.fit(title, pw - 120, 72);
    // body copy is start-aligned: anchored to the note card's inner left edge (right edge in RTL)
    const bodyEdge = (nw - 76) / 2;
    const body = this.add.text(I18N.rtl ? bodyEdge : -bodyEdge, ny, I18N.t('sandbox_note_body'), {
      fontFamily: MENU_FONT, fontSize: '29px', fontStyle: 'bold', color: PAL.ink, align: 'left', lineSpacing: 11,
      wordWrap: { width: nw - 76, useAdvancedWrap: true },
    }).setOrigin(I18N.rtl ? 1 : 0, 0.5);
    I18N.fit(body, nw - 56, nh - 32);
    let closing = false;
    const closePopup = () => {
      if (closing) return;
      closing = true;
      if (!this.sandbox) markDevNoteAcked();
      c.each(o => o.disableInteractive && o.disableInteractive());
      this.tweens.add({
        targets: c, alpha: 0, duration: 180,
        onComplete: () => {
          this.sandboxPopupOpen = false;
          this.sandboxPopup = null;
          c.destroy();
        },
      });
    };
    const ackBtn = MenuUI.button(
      this, 0, ph / 2 - 80, 720, 88, I18N.t('sandbox_note_ack'),
      [PAL.matcha[0], PAL.matcha[1], '#3f6a2a'], closePopup, { size: 30 }
    );
    panel.add([g, hit, title, body, ackBtn]);
    c.add([dim, panel]);
    this.sandboxPopup = c;
    if (this.uiCam) this.syncCams();
    panel.setScale(0.7 * ps).setAlpha(0);
    dim.setAlpha(0);
    this.tweens.add({ targets: panel, scale: ps, alpha: 1, duration: 320, ease: 'Back.out' });
    this.tweens.add({ targets: dim, alpha: 1, duration: 200 });
  }

  update(time, delta) {
    if (this.uiCam) this.syncCams();
    if (this.sandboxPopupOpen) return;
    if (this.keys.R.isDown && this.state !== 'play') { this.scene.restart(this.sandbox ? { acknowledged: true } : undefined); return; }
    const dt = delta / 1000;
    if (this.invuln > 0) {
      this.invuln -= delta;
      this.player.setAlpha(Math.floor(this.invuln / 100) % 2 ? 0.4 : 1);
    } else this.player.setAlpha(1);

    // pins
    this.pins.forEach(p => {
      p.t += dt * p.sp;
      const o = Math.sin(p.t) * p.range;
      p.x = p.axis === 'x' ? p.cx + o : p.cx;
      p.y = p.axis === 'y' ? p.cy + o : p.cy;
      p.g.setPosition(p.x, p.y).setRotation(p.axis === 'x' ? 0 : Math.PI / 2);
      // player check (approximate as a bar)
      const half = 85, th = 16 + this.pr * 0.6;
      const dx = Math.abs(this.player.x - p.x), dy = Math.abs(this.player.y - p.y);
      const hit = p.axis === 'x' ? (dx < half + 10 && dy < th) : (dy < half + 10 && dx < th);
      if (hit) this.hurt();
    });

    // cats
    this.cats.forEach(c => {
      const t = c.path[c.i];
      const dx = t[0] - c.x, dy = t[1] - c.y, d = Math.hypot(dx, dy);
      if (d < 6) c.i = (c.i + 1) % c.path.length;
      else { c.x += dx / d * 150 * dt; c.y += dy / d * 150 * dt; }
      c.g.setPosition(c.x, c.y);
      if (Math.hypot(this.player.x - c.x, this.player.y - c.y) < 62) this.hurt();
    });

    this.coneG.clear(); this.barG.clear();
    this.sentries.forEach(s => this.updateSentry(s, dt));
    if (window.MochiAudio) MochiAudio.setChaseIntensity(!this.editorOn && this.sentries.some(s => s.chase) ? 1 : 0);
    this.drawPaths();
    if (this.state !== 'play') return;
    if (!this.editorOn) {
      this.elapsed = (this.elapsed || 0) + Math.min(dt, 0.1);
      this.updateTimerHud();
    }

    // movement
    const k = this.keys;
    const TU = window.TouchUI;
    const sq = k.DOWN.isDown || this.keys2.Z.isDown || !!(TU && TU.squeeze);
    const st = k.UP.isDown || this.keys2.X.isDown || !!(TU && TU.stretch);
    let vx = (k.D.isDown || k.RIGHT.isDown ? 1 : 0) - (k.A.isDown || k.LEFT.isDown ? 1 : 0);
    let vy = (k.S.isDown ? 1 : 0) - (k.W.isDown ? 1 : 0);
    // portrait touch: drag-to-steer direction (already normalised, zero inside the deadzone)
    if (!vx && !vy && TU && (TU.moveX || TU.moveY)) { vx = TU.moveX; vy = TU.moveY; }
    const len = Math.hypot(vx, vy) || 1;
    const dx = vx / len, dy = vy / len;
    const moving = vx || vy;
    if (moving) this.face.set(dx, dy);
    const prevForm = this._prevForm !== undefined ? this._prevForm : 0;
    this.form = sq ? -1 : st ? 1 : 0;
    if (this.form !== prevForm) {
      if (!this.editorOn && (this.form === 1 || this.form === -1)) {
        this.spawnMatchaDust('squish', this.face.x, this.face.y);
      }
      if (window.MochiAudio && !this.editorOn) {
        if (this.form === 1) MochiAudio.play('stretch', { volume: 0.72, rateVar: 0.06 });
        else if (this.form === -1) MochiAudio.play('squash', { volume: 0.68, rateVar: 0.06 });
        else MochiAudio.play('step', { volume: 0.14, rate: 1.02, rateVar: 0.05 });
      }
    }
    this._prevForm = this.form;
    this.pr = 26;
    // hitbox is derived from the DISPLAYED shape every frame (see below), so it can never go stale
    if (this.hw === undefined) { this.hw = 32; this.hh = 32; }
    let sx = 1, sy = 1, rot = 0;
    if (this.windup === undefined) { this.windup = 0; this.wasMoving = false; this.sc = { x: 1, y: 1 }; }
    // sticky start: brief wind-up before the dough peels off the floor
    if (moving && !this.wasMoving && this.vel.length() < 60) {
      this.windup = 140;
      this.spawnMatchaDust('squish', dx, dy);
      if (window.MochiAudio && !this.editorOn) MochiAudio.play('step', { volume: 0.18, rate: 0.86, rateVar: 0.05 });
    }
    this.wasMoving = !!moving;
    if (!moving) { this.windup = 0; this.vel.set(0, 0); }
    const speed = this.form === 1 ? 360 : this.form === -1 ? 170 : 300;
    let tx = dx * speed, ty = dy * speed, rate = 5;
    if (this.windup > 0) {
      this.windup -= delta;
      tx = 0; ty = 0;
      // anticipation: squash down and bulge sideways
      sx = 1.25; sy = 0.78;
    } else if (!moving) { this.vel.set(0, 0); tx = 0; ty = 0; rate = 1000; } // sticky: stop dead
    if (this.form === -1) rate *= 0.8;
    const a = 1 - Math.exp(-rate * dt);
    this.vel.x += (tx - this.vel.x) * a;
    this.vel.y += (ty - this.vel.y) * a;
    if (this.windup <= 0) {
      if (this.form === 1) { sx = 0.5; sy = 2; }
      else if (this.form === -1) { sx = 1.45; sy = 0.45; }
      else {
        // stretch a bit along motion while gliding
        const f = Math.min(this.vel.length() / 300, 1) * 0.1;
        sx = 1 - f * 0.5; sy = 1 + f;
      }
    }
    this.player.setRotation(0);
    // smooth the shape, then size the hitbox from it: box = 64px * displayed scale
    {
      const sm0 = 1 - Math.exp(-14 * dt);
      const ox = this.sc.x, oy = this.sc.y;
      this.sc.x += (sx - this.sc.x) * sm0;
      this.sc.y += (sy - this.sc.y) * sm0;
      const nhw = 32 * this.sc.x, nhh = Math.max(14, 32 * this.sc.y);
      const ohw = this.hw, ohh = this.hh;
      this.hw = nhw; this.hh = nhh;
      // growing into a wall: first try to nudge the mochi away from it so the change always works;
      // only if there is truly no room within ~48px do we hold the old shape
      if ((nhw > ohw || nhh > ohh) && this.hitWall(this.player.x, this.player.y)) {
        let fixed = false;
        const px0 = this.player.x, py0 = this.player.y;
        search: for (let d = 2; d <= 48; d += 2) {
          for (const [ox2, oy2] of [[d, 0], [-d, 0], [0, d], [0, -d], [d, d], [-d, d], [d, -d], [-d, -d]]) {
            if (!this.hitWall(px0 + ox2, py0 + oy2)) { this.player.setPosition(px0 + ox2, py0 + oy2); fixed = true; break search; }
          }
        }
        if (!fixed) { this.hw = ohw; this.hh = ohh; this.sc.x = ox; this.sc.y = oy; }
      }
    }
    this.formTxt.setText('');
    // axis-separated move with wall collision (substepped)
    const steps = 4;
    for (let i = 0; i < steps; i++) {
      const nx = this.player.x + this.vel.x * dt / steps, ny = this.player.y + this.vel.y * dt / steps;
      if (!this.hitWall(nx, this.player.y)) this.player.x = nx; else this.vel.x = 0;
      if (!this.hitWall(this.player.x, ny)) this.player.y = ny; else this.vel.y = 0;
    }
    const vLen = this.vel.length();
    if (!this.editorOn && vLen > 45 && this.windup <= 0) {
      this._stepAccum = (this._stepAccum || 0) + dt;
      this._dustAccum = (this._dustAccum || 0) + dt;
      const stepPeriod = this.form === 1 ? 0.38 : this.form === -1 ? 0.56 : 0.45;
      if (this._stepAccum >= stepPeriod) {
        this._stepAccum = 0;
        this.spawnMatchaDust('trail', this.face.x, this.face.y);
        if (window.MochiAudio) {
          MochiAudio.play('step', {
            volume: this.form === -1 ? 0.14 : this.form === 1 ? 0.24 : 0.20,
            rate: this.form === -1 ? 0.84 : this.form === 1 ? 1.12 : 0.98,
            rateVar: 0.07,
          });
        }
      } else if (this._dustAccum >= 0.08) {
        this._dustAccum = 0;
        this.spawnMatchaDust('trail', this.face.x, this.face.y);
      }
    } else {
      this._stepAccum = 0;
      this._dustAccum = 0;
    }
    const w = Math.sin(time / 70) * 0.04 * (vLen > 40 ? 1 : 0);
    const K = 64 / 52; // sprite size multiplier
    this.player.setScale((this.sc.x + w) * K, (this.sc.y - w) * K);

    // pit check
    const pr2 = 12, px2 = this.player.x, py2 = this.player.y;
    const inPit = this.pits.some(q => px2 + pr2 > q.x && px2 - pr2 < q.right && py2 + pr2 > q.y && py2 - pr2 < q.bottom);
    if (inPit && this.form !== 1) {
      if (window.MochiAudio) MochiAudio.play('squash', { volume: 0.72, rate: 0.75 });
      this.player.setPosition(this.lastSafe.x, this.lastSafe.y);
      this.vel.set(0, 0);
      this.cameras.main.shake(150, 0.006);
    } else if (!inPit) this.lastSafe = { x: px2, y: py2 };

    // subtle eerie knife / rolling pin danger cue when sneaking close to hazards
    if (!this.editorOn && window.MochiAudio && (!this._knifeCueAt || time - this._knifeCueAt > 2600)) {
      let nearHazard = false;
      if (this.knives && this.knives.size) {
        for (const kn of this.knives.values()) {
          if (Math.hypot(this.player.x - kn.rect.centerX, this.player.y - kn.rect.centerY) < 110) { nearHazard = true; break; }
        }
      }
      if (!nearHazard && this.pins && this.pins.length) {
        for (const p of this.pins) {
          if (Math.hypot(this.player.x - p.x, this.player.y - p.y) < 135) { nearHazard = true; break; }
        }
      }
      if (nearHazard) {
        this._knifeCueAt = time;
        MochiAudio.play('knife_cue', { volume: 0.45, rateVar: 0.06 });
      }
    }

    // knife hazards hurt on contact
    if (this.knives && this.knives.size) {
      const pl = new Phaser.Geom.Rectangle(this.player.x - this.hw, this.player.y - this.hh, this.hw * 2, this.hh * 2);
      for (const kn of this.knives.values()) {
        if (Phaser.Geom.Intersects.RectangleToRectangle(pl, kn.rect)) { this.hurt(); break; }
      }
    }

    // debug: collision bounds (square, half-size = this.pr)
    if (!this.boxG) this.boxG = this.add.graphics().setDepth(70);
    this.boxG.clear();
    if (this.editorOn) this.boxG
      .fillStyle(0xff3366, 0.12).fillRect(this.player.x - this.hw, this.player.y - this.hh, this.hw * 2, this.hh * 2)
      .lineStyle(2, 0xff3366, 0.9).strokeRect(this.player.x - this.hw, this.player.y - this.hh, this.hw * 2, this.hh * 2);

    // collect fillings and skins; each filling+skin pair becomes a follower mochi
    if (!this.editorOn) {
      let got = false;
      for (const map of [this.fillings, this.skins]) {
        for (const [k, f] of map) {
          if (Math.abs(f.x - this.player.x) < this.hw + 14 && Math.abs(f.y - this.player.y) < this.hh + 14) {
            this.tweens.killTweensOf(f.g); f.g.destroy(); map.delete(k);
            if (map === this.fillings) {
              this.fillHeld++;
              if (window.MochiAudio) MochiAudio.play('pickup_fill', { volume: 0.78, rateVar: 0.05 });
            } else {
              this.skinHeld++;
              if (window.MochiAudio) MochiAudio.play('pickup_skin', { volume: 0.78, rateVar: 0.05 });
            }
            this.regen = this.regen || [];
            this.regen.push({ type: map === this.fillings ? 'fill' : 'skin', at: time + 12000 + Math.random() * 3000 });
            got = true;
          }
        }
      }
      if (got) {
        while (this.fillHeld > 0 && this.skinHeld > 0) {
          this.fillHeld--; this.skinHeld--;
          this.spawnFollower();
        }
        this.updateHud();
      }
    }
    this.updateFollowers(time, dt);
    this.updateRegen(time);
    this.updateTutorial();
    // what stays visible above the fog
    const rv = this.reveal, dW = rv.walls ? 92 : 20;
    this.blocks.forEach(b => b.g.setDepth(dW));
    if (this.wg) this.wg.setDepth(dW);
    this.knives.forEach(kn => kn.g.setDepth(rv.knives ? 92 : 30));
    this.sentries.forEach(s => s.g.setDepth(rv.cats ? 92 : 50));
    this.fillings.forEach(f => f.g.setDepth(rv.fill ? 92 : 40));
    this.skins.forEach(f => f.g.setDepth(rv.fill ? 92 : 40));
    this.drawFog();

    if (!this.editorOn && !this.sandbox && this.exit.contains(this.player.x, this.player.y)) {
      if (this.followers.length >= this.need) {
        this.state = 'won';
        this.dismissLevelBanner();
        if (window.MochiAudio) { MochiAudio.setChaseIntensity(0); MochiAudio.play('win', { volume: 0.88 }); }
        if (this.tutBox) this.tutBox.setVisible(false);
        const info = typeof LEVEL_INFO !== 'undefined' ? LEVEL_INFO[this.levelKey] : null;
        const nxt = (info && info.next) || 'EndingScreen';
        const totalLevels = typeof LEVEL_INFO !== 'undefined' ? Object.keys(LEVEL_INFO).length : 5;
        if (info && info.num < totalLevels) {
          const prev = Number(Store.getItem('mochi_progress')) || 1;
          if (info.num + 1 > prev) { try { Store.setItem('mochi_progress', String(info.num + 1)); } catch (e) { /* ignore */ } }
        }
        const clearTime = this.elapsed || 0;
        const stars = typeof calcStars === 'function' ? calcStars(clearTime, this.levelKey) : 3;
        const rescued = this.followers ? this.followers.length : 0;
        MochiRun.recordClear(this.levelKey, stars, rescued, clearTime);
        const totals = MochiRun.totals();
        const starStr = '\u2605'.repeat(stars) + '\u2606'.repeat(3 - stars);
        const titleStr = info ? I18N.t('msg_level_clear', { n: info.num }) : I18N.t('msg_escaped');
        const ratingLine = typeof formatTime === 'function' ? (starStr + '  ' + I18N.t('hud_time', { t: formatTime(clearTime) })) : starStr;
        this.msg.setPosition(SW / 2, SH / 2 - 48).setText(titleStr + '\n' + ratingLine); I18N.fit(this.msg, SW - 120);
        const clearBadge = MenuUI.iconPill(
          this,
          SW / 2,
          SH / 2 + 125,
          I18N.t('clear_mochis', { n: rescued }),
          { texture: 'mochi_icon', size: 42 },
          { size: 32, padX: 28, padY: 14, gap: 14, depth: 112, bg: 0xfff3df, line: 0x8bbf68, font: HUD_FONT, maxTextW: SW - 260 }
        );
        clearBadge.setScale(0.75).setAlpha(0);
        this.tweens.add({ targets: clearBadge, scale: 1, alpha: 1, duration: 300, ease: 'Back.out' });
        this.syncCams();
        this.time.delayedCall(1200, () => this.finishRun(
          nxt,
          nxt === 'EndingScreen'
            ? { result: 'win', level: this.levelKey, time: clearTime, totalTime: totals.time, stars, totalStars: totals.stars, maxStars: totals.maxStars, totalMochis: totals.mochis }
            : undefined
        ));
      } else if (!this.needToastAt || time - this.needToastAt > 2000) {
        this.needToastAt = time;
        if (window.MochiAudio) MochiAudio.play('door_locked', { volume: 0.75 });
        this.toast(this.need > 1 ? I18N.t('toast_need_n', { n: this.need }) : I18N.t('toast_need_1'));
      }
    }
  }

  spawnFollower() {
    const g = this.add.graphics().setDepth(49);
    g.fillStyle(0x000000, 0.18).fillEllipse(0, 26, 70, 20);
    g.fillStyle(0x9fd88a, 1).fillRoundedRect(-34, -30, 68, 60, 26);
    g.fillStyle(0xb8e6a3, 1).fillRoundedRect(-26, -26, 40, 20, 10);
    g.fillStyle(0x2d4a2d, 1).fillCircle(-12, -4, 4).fillCircle(12, -4, 4);
    g.lineStyle(3, 0x2d4a2d).beginPath().arc(0, 6, 9, 0.2, Math.PI - 0.2).strokePath();
    g.fillStyle(0xf4a3a3, 0.8).fillCircle(-22, 8, 5).fillCircle(22, 8, 5);
    g.setPosition(this.player.x, this.player.y).setScale(0.5);
    this.followers.push({ g, ph: Math.random() * 6, h: 0, tx: this.player.x, ty: this.player.y });
    if (window.MochiAudio) {
      MochiAudio.play('rescue', { volume: 0.88 });
      if (this.need > 0 && this.followers.length >= this.need && !this._doorUnlocked) {
        this._doorUnlocked = true;
        this.time.delayedCall(280, () => {
          if (this.sys && this.sys.isActive()) MochiAudio.play('door_unlock', { volume: 0.9 });
        });
      }
    }
    // sparkle pop (3D renderer draws its own when active)
    if (!(this.fx3d && this.fx3d('sparkle', this.player.x, this.player.y))) for (let i = 0; i < 8; i++) {
      const s = this.add.star(this.player.x, this.player.y, 4, 3, 9, i % 2 ? 0xfff2a8 : 0xffc2e0).setDepth(60);
      const a = i / 8 * Math.PI * 2;
      this.tweens.add({ targets: s, x: s.x + Math.cos(a) * 60, y: s.y + Math.sin(a) * 60, alpha: 0, scale: 0.2, angle: 180, duration: 600, onComplete: () => s.destroy() });
    }
    this.tweens.add({ targets: g, scale: { from: 0.1, to: 0.5 }, duration: 350, ease: 'Back.out' });
  }

  killFollower(f) {
    const i = this.followers.indexOf(f);
    if (i < 0) return;
    this.followers.splice(i, 1);
    if (window.MochiAudio) MochiAudio.play('follower_lost', { volume: 0.75 });
    if (this.need > 0 && this.followers.length < this.need) this._doorUnlocked = false;
    const x = f.g.x, y = f.g.y;
    this.tweens.killTweensOf(f.g); f.g.destroy();
    if (!(this.fx3d && this.fx3d('poof', x, y))) for (let n = 0; n < 10; n++) {
      const s = this.add.circle(x, y, 6 + (n % 3) * 2, n % 2 ? 0xb8e6a3 : 0xfff0f6).setDepth(60);
      const a = n / 10 * Math.PI * 2;
      this.tweens.add({ targets: s, x: x + Math.cos(a) * 55, y: y + Math.sin(a) * 55, alpha: 0, scale: 0.2, duration: 450, onComplete: () => s.destroy() });
    }
    this.updateHud();
  }

  spawnMatchaDust(mode, dx, dy) {
    if (this.editorOn || this.state !== 'play' || !this.player) return;
    if (this.fx3d && this.fx3d('matcha_dust', this.player.x, this.player.y, { mode, dx, dy })) return;
    const cols = [0x9fd88a, 0xb8e6a3, 0xcfee9a, 0x8cc66a];
    const count = mode === 'squish' ? 4 : 2;
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const r = mode === 'squish' ? 14 + Math.random() * 12 : 6 + Math.random() * 10;
      const ox = mode === 'squish' ? Math.cos(ang) * r : (-(dx || 0) * 14 + Math.cos(ang) * r);
      const oy = mode === 'squish' ? Math.sin(ang) * r : (-(dy || 0) * 14 + Math.sin(ang) * r);
      const rad = (mode === 'squish' ? 4 : 3) + Math.random() * 2;
      const dot = this.add.circle(this.player.x + ox, this.player.y + oy + 8, rad, cols[i % cols.length], 0.55).setDepth(48);
      this.tweens.add({
        targets: dot,
        x: dot.x + (mode === 'squish' ? Math.cos(ang) * 18 : -(dx || 0) * 14 + (Math.random() - 0.5) * 12),
        y: dot.y + (mode === 'squish' ? Math.sin(ang) * 14 - 8 : -(dy || 0) * 10 - 8),
        scale: 1.4,
        alpha: 0,
        duration: mode === 'squish' ? 520 : 440,
        ease: 'Quad.out',
        onComplete: () => dot.destroy(),
      });
    }
  }

  getWalkablePickupCells() {
    const blocked = (c, r) => c < 1 || c > 30 || r < 1 || r > 16 || this.blocks.has(c + ',' + r);
    let sc = Phaser.Math.Clamp(Math.floor(this.player.x / 60), 1, 30);
    let sr = Phaser.Math.Clamp(Math.floor(this.player.y / 60), 1, 16);
    if (blocked(sc, sr)) {
      outer: for (let rad = 1; rad <= 30; rad++) {
        for (let dc = -rad; dc <= rad; dc++) for (let dr = -rad; dr <= rad; dr++) {
          if (!blocked(sc + dc, sr + dr)) { sc += dc; sr += dr; break outer; }
        }
      }
    }
    const visited = new Set([sc + ',' + sr]);
    const queue = [[sc, sr]];
    const reachable = [];
    for (let head = 0; head < queue.length; head++) {
      const [c, r] = queue[head];
      reachable.push([c, r]);
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nc = c + dc, nr = r + dr, k = nc + ',' + nr;
        if (!visited.has(k) && !blocked(nc, nr)) {
          visited.add(k);
          queue.push([nc, nr]);
        }
      }
    }
    const knifeCells = new Set();
    if (this.knives) {
      for (const k of this.knives.keys()) {
        const [kc, kr] = k.split(',');
        knifeCells.add(kc + ',' + kr);
      }
    }
    const canPlace = (c, r) => {
      const k = c + ',' + r;
      if (this.blocks.has(k) || this.fillings.has(k) || this.skins.has(k)) return false;
      if (c >= 29 && r <= 2) return false;
      const x = c * 60 + 30, y = r * 60 + 30;
      if (this.pits && this.pits.some(p => p.contains(x, y))) return false;
      if (this.lows && this.lows.some(l => l.contains(x, y))) return false;
      return true;
    };
    const pool = reachable.filter(([c, r]) => canPlace(c, r));
    const farSafe = [], farAny = [], midAny = [], nearAny = [];
    for (const cell of pool) {
      const [c, r] = cell;
      const d = Math.hypot(c * 60 + 30 - this.player.x, r * 60 + 30 - this.player.y);
      if (d >= 300) {
        farAny.push(cell);
        if (!knifeCells.has(c + ',' + r)) farSafe.push(cell);
      } else if (d >= 120) {
        midAny.push(cell);
      } else if (d >= 60) {
        nearAny.push(cell);
      }
    }
    if (farSafe.length) return farSafe;
    if (farAny.length) return farAny;
    if (midAny.length) return midAny;
    if (nearAny.length) return nearAny;
    if (pool.length) return pool;
    const fallback = [];
    for (let c = 1; c <= 30; c++) for (let r = 1; r <= 16; r++) {
      if (canPlace(c, r)) fallback.push([c, r]);
    }
    return fallback;
  }

  spawnRegenPickup(type) {
    const cells = this.getWalkablePickupCells();
    if (!cells.length) return false;
    const [c, r] = Phaser.Utils.Array.GetRandom(cells);
    if (type === 'fill') this.addFillingFn(c, r); else this.addSkinFn(c, r);
    const e = (type === 'fill' ? this.fillings : this.skins).get(c + ',' + r);
    if (e) e.regen = true;
    const x = c * 60 + 30, y = r * 60 + 30;
    if (!(this.fx3d && this.fx3d('ring', x, y))) {
      const ring = this.add.circle(x, y, 8, 0xffffff, 0.8).setDepth(60);
      this.tweens.add({ targets: ring, scale: 4, alpha: 0, duration: 450, onComplete: () => ring.destroy() });
    }
    return true;
  }

  ensureRequiredPickups() {
    const need = this.sandbox ? 0 : (typeof this.need === 'number' ? this.need : 3);
    if (this.editorOn || this.state !== 'play' || need <= 0) return;
    let haveFill = this.followers.length + (this.fillHeld || 0) + this.fillings.size;
    let haveSkin = this.followers.length + (this.skinHeld || 0) + this.skins.size;
    const consumePending = (type) => {
      if (!this.regen || !this.regen.length) return;
      const idx = this.regen.findIndex(q => q.type === type);
      if (idx >= 0) this.regen.splice(idx, 1);
    };
    while (haveFill < need) {
      if (!this.spawnRegenPickup('fill')) break;
      haveFill++;
      consumePending('fill');
    }
    while (haveSkin < need) {
      if (!this.spawnRegenPickup('skin')) break;
      haveSkin++;
      consumePending('skin');
    }
  }

  updateRegen(time) {
    if (this.editorOn) return;
    this.ensureRequiredPickups();
    if (!this.regen || !this.regen.length) return;
    for (let i = this.regen.length - 1; i >= 0; i--) {
      const q = this.regen[i];
      if (time < q.at) continue;
      if (!this.spawnRegenPickup(q.type)) { q.at = time + 2000; continue; }
      this.regen.splice(i, 1);
    }
  }

  updateFollowers(time, dt) {
    const px = this.player.x, py = this.player.y;
    const tr = this.trail, last = tr[0];
    const tuck = this.form !== 0;
    if (!this.bumpG) this.bumpG = this.add.graphics().setDepth(51);
    this.bumpG.clear();
    if (!last || Math.hypot(px - last.x, py - last.y) >= 6) {
      tr.unshift({ x: px, y: py });
      if (tr.length > 600) tr.pop();
    }
    const stepH = Math.min(0.25, (dt || 1 / 60) * 7.5);
    const total = this.followers.length;
    const scx = this.sc ? this.sc.x : 1, scy = this.sc ? this.sc.y : 1;
    this.followers.forEach((f, i) => {
      f.h = Phaser.Math.Clamp((f.h || 0) + (tuck ? stepH : -stepH), 0, 1);
      f.hidden = f.h > 0.35;

      // walk back along the trail until ~70px of path per follower
      let need = 70 * (i + 1), prev = { x: px, y: py }, tgt = null;
      for (const p of tr) {
        const d = Math.hypot(p.x - prev.x, p.y - prev.y);
        if (d >= need) { const t = need / (d || 1); tgt = { x: prev.x + (p.x - prev.x) * t, y: prev.y + (p.y - prev.y) * t }; break; }
        need -= d; prev = p;
      }
      if (!tgt) tgt = prev;
      if (f.tx === undefined || f.ty === undefined || Math.hypot(tgt.x - f.tx, tgt.y - f.ty) > 320) {
        f.tx = tgt.x; f.ty = tgt.y;
      } else {
        f.tx += (tgt.x - f.tx) * 0.25;
        f.ty += (tgt.y - f.ty) * 0.25;
      }
      const trailBob = Math.sin(time / 160 + f.ph) * 0.4;
      const trailX = f.tx, trailY = f.ty + trailBob;

      // riding slot on top / nestled into the player mochi along its elongated axis
      const maxSpread = 0.62;
      const span = Math.min(maxSpread, Math.max(0, total - 1) * 0.28);
      const u = total <= 1 ? 0 : ((i / (total - 1)) * 2 - 1) * span;
      let rx = 0, ry = 0;
      if (scx >= scy) {
        rx = u * 28 * scx;
        ry = -4 * scy;
      } else {
        rx = 0;
        ry = u * 28 * scy;
      }

      const e = f.h * f.h * (3 - 2 * f.h);
      const hopArc = Math.sin(f.h * Math.PI) * 18;
      f.g.x = Phaser.Math.Linear(trailX, px + rx, e);
      f.g.y = Phaser.Math.Linear(trailY, py + ry, e) - hopArc;
      f.g.setAlpha(1);
      f.g.setDepth(f.h > 0.2 ? 52 : 49);

      const sq = Math.sin(time / 180 + f.ph) * 0.04;
      const rideScale = 0.28 + Math.sin(time / 150 + f.ph) * 0.02;
      if (!f.g.scene.tweens.isTweening(f.g)) {
        f.g.setScale(
          Phaser.Math.Linear(0.5 + sq, rideScale, e),
          Phaser.Math.Linear(0.5 - sq, rideScale, e)
        );
      }

      f.rideIdx = i;
      f.rideTotal = total;
      f.trailX = trailX;
      f.trailY = trailY;
    });
  }
}

function registerLevelScene(game, name) {
  if (game.scene.getScene(name)) return;
  game.scene.add(name, new LevelDesign(name), false);
}

// Level1-5 (js/level*.js) are separate scenes that share LevelDesign's behaviour
[Level1, Level2, Level3, Level4, Level5, Sandbox].forEach(C => {
  Object.getOwnPropertyNames(LevelDesign.prototype).forEach(k => {
    if (k !== 'constructor' && k !== 'create' && k !== 'update') Object.defineProperty(C.prototype, k, Object.getOwnPropertyDescriptor(LevelDesign.prototype, k));
  });
});

let mochiGame = null;
const bootGame = () => {
  if (mochiGame) return;
  mochiGame = window.mochiGame = new Phaser.Game({
    type: Phaser.AUTO,
    parent: 'game-container',
    width: SW, // screen size (js/layout.js): 1920x1080 landscape, 1080-wide tall canvas in portrait
    height: SH,
    backgroundColor: '#f8d9d0',
    transparent: true, // the 3D world (js/world3d.js) renders on a canvas underneath
    pixelArt: false,
    render: { mipmapFilter: 'LINEAR_MIPMAP_LINEAR' },
    scene: [TitleScreen, Level1, Level2, Level3, Level4, Level5, Sandbox, EndingScreen, ...[...new Set(CustomLevels.list().map(e => e.name))].filter(n => !LEVEL_INFO[n] && n !== 'Sandbox').map(n => new LevelDesign(n))],
    scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH }
  });
  window.game = {
    get state() {
      const s = mochiGame && mochiGame.scene && mochiGame.scene.getScenes(true)[0];
      if (!s) return { screen: 'title', score: 0, lives: 3, player: null };
      const key = s.scene && s.scene.key;
      if (key === 'TitleScreen') return { screen: 'title', score: 0, lives: 3, player: null };
      if (key === 'EndingScreen') return {
        screen: 'gameover',
        result: s.result,
        level: s.fromLevel,
        score: s.stars || 0,
        totalStars: s.totalStars || 0,
        maxStars: s.maxStars || 15,
        totalMochis: s.totalMochis || 0,
        time: s.clearTime,
        lives: s.result === 'win' ? 1 : 0,
        player: null,
      };
      return {
        screen: s.state === 'over' ? 'gameover' : 'playing',
        level: s.levelKey,
        score: s.followers ? s.followers.length : 0,
        need: s.need || 0,
        lives: s.lives,
        time: Number((s.elapsed || 0).toFixed(2)),
        stars: typeof calcStars === 'function' ? calcStars(s.elapsed || 0, s.levelKey) : 3,
        editorOn: !!s.editorOn,
        catMode: !!s.catMode,
        cats: s.sentries ? s.sentries.length : 0,
        activeCat: s.activeCat && s.sentries ? s.sentries.indexOf(s.activeCat) : -1,
        tutStep: s.tutStep,
        player: s.player ? { x: Math.round(s.player.x), y: Math.round(s.player.y) } : null,
      };
    },
    sim(seconds) {
      const s = mochiGame && mochiGame.scene && mochiGame.scene.getScenes(true)[0];
      if (!s || !s.update) return;
      const steps = Math.max(1, Math.round((seconds || 0) * 60));
      let t = (s.time && s.time.now) || 0;
      for (let i = 0; i < steps; i++) {
        t += 16;
        s.update(t, 16);
      }
    },
    pause() { if (mochiGame && mochiGame.loop) mochiGame.loop.sleep(); },
    resume() { if (mochiGame && mochiGame.loop) mochiGame.loop.wake(); },
  };
};
// load saves first (with a timeout so the game never hangs on storage)
Promise.race([Store.hydrate(), new Promise(r => setTimeout(r, 3000))]).catch(() => {}).then(bootGame);
