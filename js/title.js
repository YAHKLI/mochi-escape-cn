// Title screen: live 3D storybook diorama (World3D showcase) with crisp 2D UI layered on top.
class TitleScreen extends Phaser.Scene {
  constructor() { super('TitleScreen'); }

  preload() {
    if (!this.textures.exists('mochi_icon')) this.load.image('mochi_icon', 'assets/ui/mochi_icon.png');
  }

  create() {
    // landscape keeps the classic 1920x1080 layout; portrait phones get a tall stacked layout
    const P = PORTRAIT, TW = SW, TH = SH, CX = TW / 2;
    const touch = !!(window.TouchUI && TouchUI.isTouch());
    this.starting = false;
    this.cameras.main.fadeIn(500, 46, 26, 36);
    MenuUI.ensureTextures(this);
    if (window.MochiAudio) {
      MochiAudio.setBgm('menu', { mood: 'title' });
      const mb = MochiAudio.attachMuteButton(this, P ? 92 : 74, P ? 92 : 62, 60);
      if (P && mb) mb.setScale(1.4);
    }

    // painted fallback backdrop + live 3D diorama (renders at depth -1000 once Three.js is ready)
    MenuUI.backdrop(this, 0xf3cdb5, 0xa996cc);
    if (window.World3D) World3D.attachShowcase(this, 'title');
    // 2D fallback hero if WebGL 3D is unavailable
    this.fallback = this.add.image(CX, P ? TH * 0.52 : 650, 'mochi_icon').setDepth(-900).setVisible(false);
    this.fbScale = 320 / Math.max(this.fallback.width, this.fallback.height, 1);
    this.fallback.setScale(this.fbScale);

    // legibility scrims: dusk at the top behind the title, soft at the bottom behind the buttons
    MenuUI.scrim(this, 0, P ? 720 : 470, 0x2e1a3a, 0.62, 0.0, 5);
    MenuUI.scrim(this, P ? TH - 640 : 800, TH, 0x2e1a3a, 0.0, 0.55, 5);

    // ---- title ----
    const rib = this.add.container(CX, P ? 230 : 92).setDepth(18);
    if (P) rib.setScale(1.25);
    const rg = this.add.graphics();
    const rw = 420, rh = 64;
    rg.fillStyle(0x2e1a24, 0.3).fillRoundedRect(-rw / 2 + 4, -rh / 2 + 7, rw, rh, 18);
    rg.fillStyle(hex(PAL.lavender[1]), 1).fillTriangle(-rw / 2 - 40, -rh / 2 + 10, -rw / 2 + 10, -rh / 2 + 10, -rw / 2 + 10, rh / 2 + 10)
      .fillTriangle(-rw / 2 - 40, rh / 2 + 10, -rw / 2 + 10, -rh / 2 + 10, -rw / 2 - 20, 6);
    rg.fillTriangle(rw / 2 + 40, -rh / 2 + 10, rw / 2 - 10, -rh / 2 + 10, rw / 2 - 10, rh / 2 + 10)
      .fillTriangle(rw / 2 + 40, rh / 2 + 10, rw / 2 - 10, -rh / 2 + 10, rw / 2 + 20, 6);
    rg.fillStyle(hex(PAL.lavender[0]), 1).fillRoundedRect(-rw / 2, -rh / 2, rw, rh, 18);
    rg.lineStyle(4, hex(PAL.ink), 1).strokeRoundedRect(-rw / 2, -rh / 2, rw, rh, 18);
    rg.lineStyle(2, 0xffffff, 0.6).strokeRoundedRect(-rw / 2 + 7, -rh / 2 + 7, rw - 14, rh - 14, 12);
    const rt = this.add.text(0, -2, t('title_top'), { fontFamily: MENU_FONT, fontSize: '44px', fontStyle: 'bold', color: PAL.cream, stroke: PAL.ink, strokeThickness: 9 }).setOrigin(0.5);
    I18N.fit(rt, rw - 40, rh - 6);
    rib.add([rg, rt]);
    const titlePals = [PAL.matcha, PAL.biscuit, PAL.strawberry, PAL.honey, PAL.lavender, null, PAL.biscuit, PAL.matcha, PAL.strawberry, PAL.honey, PAL.lavender, PAL.matcha].map(p => p || PAL.biscuit);
    const mainStr = t('title_main');
    const sp = mainStr.indexOf(' ');
    if (P && sp > 0 && mainStr.lastIndexOf(' ') === sp) {
      // portrait: stack the two title words so the letters stay big
      const a = mainStr.slice(0, sp), b = mainStr.slice(sp + 1);
      this.letters = [
        ...MenuUI.title(this, a, CX, 398, 164, titlePals, { arch: 18, tilt: 0.05, gap: 8, maxWidth: TW - 100 }),
        ...MenuUI.title(this, b, CX, 628, 164, titlePals.slice(a.length + 1), { arch: 18, tilt: 0.05, gap: 8, maxWidth: TW - 100 }),
      ];
    } else {
      this.letters = MenuUI.title(this, mainStr, CX, P ? 470 : 250, 168, titlePals,
        { arch: P ? 18 : 26, tilt: 0.05, gap: 0, maxWidth: P ? TW - 100 : undefined });
    }

    // twinkles near the title
    const sparks = P
      ? [[120, 330, 0.9], [960, 320, 0.8], [140, 700, 0.5], [950, 690, 0.6], [300, 140, 0.45], [800, 150, 0.5]]
      : [[300, 170, 0.9], [1620, 160, 0.8], [420, 330, 0.5], [1500, 340, 0.6], [760, 70, 0.45], [1180, 60, 0.5]];
    sparks.forEach(([x, y, s], i) => {
      const im = this.add.image(x, y, 'ui_spark').setDepth(19).setTint([0xfff4d0, 0xd8ffc0, 0xffd0e0, 0xe6d8ff][i % 4]).setScale(s);
      this.tweens.add({ targets: im, scale: s * 0.4, alpha: 0.35, duration: 700 + i * 110, yoyo: true, repeat: -1, delay: i * 140, ease: 'Sine.inOut' });
      this.tweens.add({ targets: im, angle: 30, duration: 2400 + i * 100, yoyo: true, repeat: -1, ease: 'Sine.inOut' });
    });

    // ---- START GAME (bottom center, clear of the mochi) ----
    // portrait: START stacked above the secondary buttons, all in the bottom band below the mochi
    const startY = P ? TH - 360 : 960;
    this.btn = P
      ? MenuUI.button(this, CX, startY, 660, 136, t('btn_start'), [PAL.matcha[0], PAL.matcha[1], '#3f6a2a'], () => this.begin(), { size: 62, depth: 40 })
      : MenuUI.button(this, CX, startY, 500, 112, t('btn_start'), [PAL.matcha[0], PAL.matcha[1], '#3f6a2a'], () => this.begin(), { size: 52, depth: 40 });
    this.tweens.add({ targets: this.btn, scale: { from: 1, to: 1.035 }, duration: 900, yoyo: true, repeat: -1, ease: 'Sine.inOut' });
    // secondary buttons flanking START GAME (well clear of the mochi in the middle)
    // the sandbox / level editor needs a mouse + keyboard, so it is desktop-only
    this.sandboxOk = !touch;
    const secY = P ? TH - 175 : 968;
    const sandX = P ? CX - 255 : CX - 520, helpX = P ? (this.sandboxOk ? CX + 255 : CX) : CX + 520;
    const secW = P ? (this.sandboxOk ? 470 : 560) : 380, secH = P ? 112 : 92, secSize = P ? 46 : 40;
    this.sandBtn = this.sandboxOk
      ? MenuUI.button(this, sandX, secY, secW, secH, t('btn_sandbox'), [PAL.honey[0], PAL.honey[1], '#7a4f12'], () => this.begin('Sandbox'), { size: secSize, depth: 40 })
      : null;
    this.helpBtn = MenuUI.button(this, helpX, secY, secW, secH, t('btn_help'), [PAL.lavender[0], PAL.lavender[1], '#4e3a7a'], () => this.showHelp(), { size: secSize, depth: 40 });
    this.help = null;
    // click/tap anywhere to start (ignored while the help panel is open)
    // (skip if the pointer was over an interactive object, e.g. the click that closes the help panel)
    this.input.on('pointerup', (p, over) => { if (!this.help && !(over && over.length)) this.begin(); });

    // floating pastel motes
    this.add.particles(0, 0, 'ui_spark', {
      emitZone: { type: 'random', source: (P ? new Phaser.Geom.Rectangle(40, 700, TW - 80, TH - 1000) : new Phaser.Geom.Rectangle(80, 380, 1760, 640)) },
      lifespan: 4200, frequency: 220, quantity: 1,
      speedY: { min: -50, max: -20 }, speedX: { min: -10, max: 10 },
      scale: { start: 0.32, end: 0 }, alpha: { start: 0.85, end: 0 }, rotate: { min: 0, max: 90 },
      tint: [0xfff4d0, 0xd8ffc0, 0xffd0e0, 0xe6d8ff], blendMode: 'ADD',
    }).setDepth(12);

    const key = () => { if (this.help) this.hideHelp(); else this.begin(); };
    this.input.keyboard.on('keydown-ENTER', key);
    this.input.keyboard.on('keydown-SPACE', key);
    this.input.keyboard.on('keydown-ESC', () => { if (this.help) this.hideHelp(); });
    this.input.keyboard.on('keydown-S', () => { if (!this.help && this.sandboxOk) this.begin('Sandbox'); });
    this.input.keyboard.on('keydown-H', () => { if (this.help) this.hideHelp(); else this.showHelp(); });
  }

  showHelp() {
    if (this.help || this.starting) return;
    const touch = !!(window.TouchUI && TouchUI.isTouch());
    const P = PORTRAIT;
    const nRows = touch ? 3 : 5;
    // portrait: a full-width, taller card with bigger type (readable on a phone held upright)
    const CX = SW / 2, CY = SH / 2, pw = P ? SW - 60 : 1060, ph = P ? 520 + nRows * 130 : 720;
    const c = this.add.container(0, 0).setDepth(200);
    const dim = this.add.rectangle(CX, CY, SW, SH, 0x2e1a24, 0.6).setInteractive();
    dim.on('pointerup', (p, lx, ly, e) => this.hideHelp());
    const panel = this.add.container(CX, CY);
    const g = this.add.graphics();
    g.fillStyle(0x2e1a24, 0.35).fillRoundedRect(-pw / 2 + 8, -ph / 2 + 16, pw, ph, 40);
    g.fillStyle(hex(PAL.biscuit[1]), 1).fillRoundedRect(-pw / 2, -ph / 2 + 12, pw, ph, 40);
    g.fillStyle(hex(PAL.biscuit[0]), 1).fillRoundedRect(-pw / 2, -ph / 2, pw, ph, 40);
    g.lineStyle(5, hex(PAL.ink), 1).strokeRoundedRect(-pw / 2, -ph / 2, pw, ph, 40);
    g.lineStyle(3, 0xffffff, 0.6).strokeRoundedRect(-pw / 2 + 12, -ph / 2 + 12, pw - 24, ph - 24, 30);
    // swallow clicks on the panel so they don't close it
    const hit = this.add.rectangle(0, 0, pw, ph, 0, 0).setInteractive();
    const title = this.add.text(0, -ph / 2 + (P ? 80 : 70), t('help_title'), { fontFamily: MENU_FONT, fontSize: P ? '66px' : '58px', fontStyle: 'bold', color: PAL.cream, stroke: PAL.lavender[1], strokeThickness: 12 }).setOrigin(0.5);
    const goal = this.add.text(0, -ph / 2 + (P ? 160 : 150), t('help_goal'), { fontFamily: MENU_FONT, fontSize: P ? '38px' : '28px', fontStyle: 'bold', color: PAL.ink, align: 'center', lineSpacing: 8, wordWrap: { width: pw - (P ? 80 : 120), useAdvancedWrap: true } }).setOrigin(0.5, 0);
    I18N.fit(title, pw - 100, P ? 90 : 80);
    I18N.fit(goal, pw - (P ? 60 : 100), P ? 240 : 120);
    panel.add([g, hit, title, goal]);
    const rows = touch ? [
      ['\u25C0 \u25B2 \u25BC \u25B6', t('help_move')],
      [t('touch_stretch'), t('help_stretch')],
      [t('touch_squeeze'), t('help_squash')],
    ] : [
      ['W A S D', t('help_move')],
      ['X  /  \u2191', t('help_stretch')],
      ['Z  /  \u2193', t('help_squash')],
      ['R', t('help_restart')],
      ['TAB', t('help_design')],
    ];
    rows.forEach(([k, d], i) => {
      const y = P ? -ph / 2 + 470 + i * 122 : (touch ? -ph / 2 + 310 + i * 96 : -ph / 2 + 290 + i * 66);
      const dir = I18N.rtl ? -1 : 1; // mirror the key/description columns for RTL
      const chipX = P ? -pw / 2 + 210 : -170, txtX = P ? -pw / 2 + 390 : -50;
      const chip = MenuUI.pill(this, chipX * dir, y, k, { size: P ? 36 : 28, bg: 0xfff6e6, line: hex(PAL.ink), padX: 36, padY: 12 });
      chip.setDepth(0);
      if (P && chip.w > 340) chip.setScale(340 / chip.w);
      const txt = this.add.text(txtX * dir, y, d, { fontFamily: MENU_FONT, fontSize: P ? '38px' : '30px', fontStyle: 'bold', color: PAL.ink }).setOrigin(I18N.rtl ? 1 : 0, 0.5);
      I18N.fit(txt, P ? pw / 2 - txtX - 50 : pw / 2 + 50 - 60, P ? 100 : 60);
      panel.add([chip, txt]);
    });
    const close = P
      ? MenuUI.button(this, 0, ph / 2 - 100, 440, 110, t('btn_got_it'), [PAL.matcha[0], PAL.matcha[1], '#3f6a2a'], () => this.hideHelp(), { size: 48 })
      : MenuUI.button(this, 0, ph / 2 - 80, 300, 84, t('btn_got_it'), [PAL.matcha[0], PAL.matcha[1], '#3f6a2a'], () => this.hideHelp(), { size: 38 });
    panel.add(close);
    c.add([dim, panel]);
    panel.setScale(0.7).setAlpha(0);
    dim.setAlpha(0);
    this.tweens.add({ targets: panel, scale: 1, alpha: 1, duration: 320, ease: 'Back.out' });
    this.tweens.add({ targets: dim, alpha: 1, duration: 200 });
    this.help = c;
  }

  hideHelp() {
    const c = this.help;
    if (!c) return;
    this.help = null;
    c.each(o => o.disableInteractive && o.disableInteractive());
    this.tweens.add({ targets: c, alpha: 0, duration: 180, onComplete: () => c.destroy() });
  }

  begin(target) {
    if (this.starting || this.help) return;
    if (target === 'Sandbox' && !this.sandboxOk) return;
    this.starting = true;
    if (window.MochiAudio) MochiAudio.play('rescue', { volume: 0.65, rate: 1.1 });
    const dest = typeof target === 'string' ? target : 'Level1';
    if (dest !== 'Sandbox' && window.MochiRun) MochiRun.reset();
    if (dest !== 'Sandbox' && window.resetDevNoteAck) window.resetDevNoteAck();
    const src = dest === 'Sandbox' ? this.sandBtn : this.btn;
    const burst = this.add.particles(src.x, src.y, 'ui_spark', {
      speed: { min: 220, max: 560 }, lifespan: 700, scale: { start: 0.5, end: 0 }, alpha: { start: 1, end: 0 },
      tint: [0xfff4d0, 0xd8ffc0, 0xffd0e0], blendMode: 'ADD', emitting: false,
    }).setDepth(60);
    burst.explode(40);
    this.cameras.main.fadeOut(550, 46, 26, 36);
    this.cameras.main.once('camerafadeoutcomplete', () => this.scene.start(dest));
  }

  update(time) {
    const t = time / 1000;
    MenuUI.bob(this.letters, t, 6);
    // show the 2D hero only if the 3D renderer could not start
    const failed = !window.World3D || (World3D.isFailed && World3D.isFailed());
    if (this.fallback.visible !== failed) this.fallback.setVisible(failed);
    if (failed) this.fallback.setScale(this.fbScale * (1 + Math.sin(t * 5) * 0.03), this.fbScale * (1 - Math.sin(t * 5) * 0.03));
  }
}
