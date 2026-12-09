// Ending screen: victory (all 3 levels cleared) or game over (out of lives).
// data: { result: 'win' | 'lose', level: scene key the run ended on }
class EndingScreen extends Phaser.Scene {
  constructor() { super('EndingScreen'); }

  preload() {
    if (!this.textures.exists('mochi_icon')) this.load.image('mochi_icon', 'assets/ui/mochi_icon.png');
  }

  init(data) {
    this.result = data && data.result === 'lose' ? 'lose' : 'win';
    this.fromLevel = (data && data.level) || 'Level1';
    this.clearTime = (data && typeof data.time === 'number') ? data.time : null;
    this.stars = (data && typeof data.stars === 'number') ? data.stars : 3;
    const runTotals = (window.MochiRun && typeof window.MochiRun.totals === 'function')
      ? window.MochiRun.totals()
      : { stars: 0, maxStars: 15, mochis: 0, cleared: 0 };
    const win = this.result === 'win';
    this.totalStars = (data && typeof data.totalStars === 'number')
      ? data.totalStars
      : (runTotals.cleared > 0 ? runTotals.stars : (win ? this.stars : 0));
    this.maxStars = (data && typeof data.maxStars === 'number') ? data.maxStars : runTotals.maxStars;
    this.totalMochis = (data && typeof data.totalMochis === 'number') ? data.totalMochis : runTotals.mochis;
    this.leaving = false;
  }

  create() {
    // landscape keeps the classic 1920x1080 layout; portrait phones get a tall stacked layout
    const P = PORTRAIT, EW = SW, EH = SH, CX = EW / 2, win = this.result === 'win';
    this.cameras.main.fadeIn(500, 46, 26, 36);
    MenuUI.ensureTextures(this);
    if (window.MochiAudio) {
      MochiAudio.play(win ? 'win' : 'gameover', { volume: 0.92 });
      MochiAudio.setBgm('menu', { mood: win ? 'win' : 'lose' });
      const mb = MochiAudio.attachMuteButton(this, P ? 92 : 74, P ? 92 : 62, 60);
      if (P && mb) mb.setScale(1.4);
    }
    MenuUI.backdrop(this, win ? 0xf7d8b8 : 0x8a78a8, win ? 0xb8a2d8 : 0x3e2f52);
    if (window.World3D) World3D.attachShowcase(this, win ? 'win' : 'lose');

    // mood tint over the 3D scene + legibility scrims
    if (!win) this.add.rectangle(CX, EH / 2, EW, EH, 0x3a2050, 0.28).setDepth(4);
    MenuUI.scrim(this, 0, P ? 820 : 500, 0x2e1a3a, win ? 0.55 : 0.7, 0.0, 5);
    MenuUI.scrim(this, P ? EH - 900 : 780, EH, 0x2e1a3a, 0.0, 0.6, 5);

    // title
    const pals = win
      ? [PAL.honey, PAL.biscuit, PAL.matcha, PAL.strawberry, PAL.lavender, PAL.honey, PAL.biscuit, PAL.matcha, PAL.strawberry, PAL.lavender, PAL.honey, PAL.biscuit]
      : [PAL.strawberry, PAL.lavender, PAL.strawberry, PAL.lavender, PAL.strawberry, PAL.lavender, PAL.strawberry, PAL.lavender, PAL.strawberry, PAL.lavender, PAL.strawberry];
    const endStr = win ? t('end_win') : t('end_lose');
    const sp = endStr.indexOf(' ');
    if (P && sp > 0 && endStr.lastIndexOf(' ') === sp) {
      // portrait: stack the two words so the letters stay big
      const a = endStr.slice(0, sp), b = endStr.slice(sp + 1);
      this.letters = [
        ...MenuUI.title(this, a, CX, 320, 156, pals, { arch: 16, gap: 8, maxWidth: EW - 100 }),
        ...MenuUI.title(this, b, CX, 550, 156, pals.slice(a.length + 1), { arch: 16, gap: 8, maxWidth: EW - 100 }),
      ];
    } else {
      this.letters = MenuUI.title(this, endStr, CX, P ? 400 : 180, 150, pals, { arch: 22, gap: 0, maxWidth: P ? EW - 100 : undefined });
    }

    // total stars earned + total baby mochis rescued across the run
    const statsRow = this.add.container(CX, P ? 770 : 348).setDepth(30);
    const pillTxt = P ? 38 : 28;
    const starsPill = MenuUI.iconPill(
      this, 0, 0,
      t('end_total_stars', { n: this.totalStars, total: this.maxStars }),
      { glyph: '\u2605', size: P ? 46 : 34, color: '#ffd66b', stroke: PAL.ink, strokeThickness: 5 },
      { size: pillTxt, padX: 24, padY: 11, gap: 10, depth: 30, bg: win ? 0xfff3df : 0xf1e6ff, line: win ? 0xd9b07a : 0xa98ad8 }
    );
    const mochisPill = MenuUI.iconPill(
      this, 0, 0,
      t('end_total_mochis', { n: this.totalMochis }),
      { texture: 'mochi_icon', size: P ? 50 : 38 },
      { size: pillTxt, padX: 24, padY: 11, gap: 10, depth: 30, bg: win ? 0xfff3df : 0xf1e6ff, line: win ? 0x8bbf68 : 0xa98ad8 }
    );
    const pillGap = 22;
    const totalW = starsPill.w + pillGap + mochisPill.w;
    const first = I18N.rtl ? mochisPill : starsPill;
    const second = I18N.rtl ? starsPill : mochisPill;
    statsRow.add([starsPill, mochisPill]);
    if (P) {
      // portrait: stack the two pills
      starsPill.setPosition(0, -50);
      mochisPill.setPosition(0, 50);
      const maxW = Math.max(starsPill.w, mochisPill.w);
      if (maxW > EW - 100) statsRow.setScale((EW - 100) / maxW);
    } else {
      first.setPosition(-totalW / 2 + first.w / 2, 0);
      second.setPosition(totalW / 2 - second.w / 2, 0);
      if (totalW > EW - 120) statsRow.setScale((EW - 120) / totalW);
    }

    if (win) {
      const nStars = Math.max(1, Math.min(3, this.stars || 3));
      const starRow = this.add.container(CX, P ? 150 : 54).setDepth(30);
      if (P) starRow.setScale(1.3);
      for (let i = 0; i < 3; i++) {
        const earned = i < nStars;
        const st = this.add.text((i - 1) * 72, 0, '\u2605', {
          fontFamily: MENU_FONT, fontSize: '54px', fontStyle: 'bold',
          color: earned ? '#ffd66b' : '#7b687c', stroke: PAL.ink, strokeThickness: 10,
        }).setOrigin(0.5).setAlpha(earned ? 1 : 0.55);
        starRow.add(st);
      }
      this.tweens.add({ targets: starRow, scale: { from: 0.94, to: 1.06 }, duration: 700, yoyo: true, repeat: -1, ease: 'Sine.inOut' });
    }

    // button
    const primary = win
      ? { label: t('btn_play_again'), go: 'Level1', col: [PAL.matcha[0], PAL.matcha[1], '#3f6a2a'] }
      : { label: t('btn_retry'), go: this.fromLevel, col: [PAL.honey[0], PAL.honey[1], '#7a4a12'] };
    this.btnMain = P
      ? MenuUI.button(this, CX, EH - 200, 600, 132, primary.label, primary.col, () => this.leave(primary.go), { size: 56 })
      : MenuUI.button(this, CX, 930, 400, 104, primary.label, primary.col, () => this.leave(primary.go), { size: 44 });
    this.primaryGo = primary.go;

    // finishing the demo → a small thank-you Dev Note card in the free bottom corner
    if (win) this.showDevNote(EW, EH);

    // pastel confetti (win) / drifting dusk motes (lose)
    this.confetti = [];
    if (win) {
      const cols = [0xffbccb, 0xffd66b, 0xb6e08f, 0xd3bdf5, 0xf6d59b, 0xfff6e6];
      for (let i = 0; i < 80; i++) {
        const r = this.add.rectangle(Phaser.Math.Between(0, EW), Phaser.Math.Between(-EH, EH), Phaser.Math.Between(12, 22), Phaser.Math.Between(8, 13), cols[i % cols.length])
          .setDepth(i % 3 ? 25 : 45).setStrokeStyle(2, 0x4a2c1e, 0.5);
        r.vy = Phaser.Math.Between(80, 200); r.vx = Phaser.Math.Between(-30, 30); r.spin = Phaser.Math.FloatBetween(-4, 4); r.ph = Math.random() * 6;
        this.confetti.push(r);
      }
    } else {
      this.add.particles(0, 0, 'ui_dot', {
        emitZone: { type: 'random', source: new Phaser.Geom.Rectangle(0, P ? 800 : 400, EW, P ? EH - 800 : 680) },
        lifespan: 5000, frequency: 160, speedY: { min: -30, max: -10 }, speedX: { min: -8, max: 8 },
        scale: { start: 0.5, end: 0.1 }, alpha: { start: 0.5, end: 0 }, tint: [0xd8c0ff, 0xffb0a0], blendMode: 'ADD',
      }).setDepth(12);
    }

    this.input.keyboard.on('keydown-ENTER', () => this.leave(this.primaryGo));
    this.input.keyboard.on('keydown-SPACE', () => this.leave(this.primaryGo));
    this.input.keyboard.on('keydown-ESC', () => this.leave('TitleScreen'));
    this.input.keyboard.addCapture('SPACE');
    this.events.once('shutdown', () => { this.input.keyboard.removeCapture('SPACE'); });
  }

  // Compact "Dev Note" card matching the in-level Dev Note pop-up (biscuit panel, cream note,
  // lavender-stroked title). Sits in the bottom corner, clear of the stats row and main button.
  showDevNote(EW, EH) {
    const P = PORTRAIT;
    // portrait: full-width card centred between the stats and the main button, with bigger type
    const pw = P ? EW - 90 : 600, ph = P ? 400 : 286, margin = 72;
    const rtl = I18N.rtl;
    const x = P ? EW / 2 : (rtl ? margin + pw / 2 : EW - margin - pw / 2);
    const y = P ? EH - 330 - ph / 2 - 50 : EH - margin - ph / 2;
    const c = this.add.container(x, y).setDepth(60);
    const g = this.add.graphics();
    g.fillStyle(0x2e1a24, 0.35).fillRoundedRect(-pw / 2 + 6, -ph / 2 + 12, pw, ph, 30);
    g.fillStyle(hex(PAL.biscuit[1]), 1).fillRoundedRect(-pw / 2, -ph / 2 + 9, pw, ph, 30);
    g.fillStyle(hex(PAL.biscuit[0]), 1).fillRoundedRect(-pw / 2, -ph / 2, pw, ph, 30);
    g.lineStyle(4, hex(PAL.ink), 1).strokeRoundedRect(-pw / 2, -ph / 2, pw, ph, 30);
    g.lineStyle(3, 0xffffff, 0.6).strokeRoundedRect(-pw / 2 + 9, -ph / 2 + 9, pw - 18, ph - 18, 22);
    // inner cream note card
    const nw = pw - 56, nh = P ? 270 : 182, ny = P ? 40 : 30;
    g.fillStyle(0xfff6e6, 0.9).fillRoundedRect(-nw / 2, ny - nh / 2, nw, nh, 18);
    g.lineStyle(3, 0xd9b07a, 0.95).strokeRoundedRect(-nw / 2, ny - nh / 2, nw, nh, 18);
    // swallow clicks on the card so they never fall through to the scene
    const hit = this.add.rectangle(0, 0, pw, ph, 0, 0).setInteractive();
    const title = this.add.text(0, -ph / 2 + (P ? 48 : 40), t('end_note_title'), {
      fontFamily: MENU_FONT, fontSize: P ? '46px' : '36px', fontStyle: 'bold', color: PAL.cream, stroke: PAL.lavender[1], strokeThickness: 10,
    }).setOrigin(0.5);
    I18N.fit(title, pw - 160, P ? 66 : 54);
    // body copy is start-aligned: anchored to the note card's inner left edge (right edge in RTL)
    const bodyEdge = (nw - 44) / 2;
    const body = this.add.text(rtl ? bodyEdge : -bodyEdge, ny, t('end_note_body'), {
      fontFamily: MENU_FONT, fontSize: P ? '34px' : '25px', fontStyle: 'bold', color: PAL.ink, align: 'left', lineSpacing: 8,
      wordWrap: { width: nw - 44, useAdvancedWrap: true },
    }).setOrigin(rtl ? 1 : 0, 0.5);
    I18N.fit(body, nw - 28, nh - 20);
    // tiny strawberry "×" tab to dismiss
    const cx = rtl ? -pw / 2 + 34 : pw / 2 - 34, cy = -ph / 2 + 34;
    const close = this.add.container(cx, cy);
    if (P) close.setPosition(rtl ? -pw / 2 + 44 : pw / 2 - 44, -ph / 2 + 44);
    const cg = this.add.graphics();
    cg.fillStyle(hex(PAL.strawberry[1]), 1).fillCircle(0, 3, 21);
    cg.fillStyle(hex(PAL.strawberry[0]), 1).fillCircle(0, 0, 21);
    cg.lineStyle(3, hex(PAL.ink), 1).strokeCircle(0, 0, 21);
    const cx1 = this.add.text(0, -2, '\u00d7', {
      fontFamily: MENU_FONT, fontSize: '32px', fontStyle: 'bold', color: PAL.cream, stroke: PAL.ink, strokeThickness: 5,
    }).setOrigin(0.5);
    close.add([cg, cx1]);
    if (P) { cg.setScale(1.4); cx1.setScale(1.4); }
    close.setSize(P ? 90 : 48, P ? 90 : 48).setInteractive({ useHandCursor: true });
    close.on('pointerover', () => this.tweens.add({ targets: close, scale: 1.15, duration: 120, ease: 'Back.out' }));
    close.on('pointerout', () => this.tweens.add({ targets: close, scale: 1, duration: 120 }));
    close.on('pointerup', () => {
      if (!this.devNote) return;
      if (window.MochiAudio) MochiAudio.play('ui_click', { volume: 0.6 });
      this.devNote = null;
      hit.disableInteractive(); close.disableInteractive();
      this.tweens.killTweensOf(c);
      this.tweens.add({ targets: c, alpha: 0, scale: 0.8, y: y + 30, duration: 200, ease: 'Sine.in', onComplete: () => c.destroy() });
    });
    c.add([g, hit, title, body, close]);
    this.devNote = c;
    // pop in after the title lands, then a gentle storybook bob
    c.setScale(0.6).setAlpha(0);
    this.tweens.add({
      targets: c, scale: 1, alpha: 1, delay: 900, duration: 420, ease: 'Back.out',
      onComplete: () => { if (this.devNote === c) this.tweens.add({ targets: c, y: y - 5, duration: 1600, yoyo: true, repeat: -1, ease: 'Sine.inOut' }); },
    });
  }

  leave(dest) {
    if (this.leaving) return;
    if (!this.scene.manager.getScene(dest)) dest = 'TitleScreen';
    if (dest === 'Level1' && window.MochiRun) MochiRun.reset();
    // PLAY AGAIN / RETRY start a new playthrough → Dev Note shows again on first Tab
    if (dest !== 'TitleScreen' && dest !== 'Sandbox' && window.resetDevNoteAck) window.resetDevNoteAck();
    this.leaving = true;
    this.cameras.main.fadeOut(450, 46, 26, 36);
    this.cameras.main.once('camerafadeoutcomplete', () => this.scene.start(dest));
  }

  update(time, delta) {
    const dt = delta / 1000;
    MenuUI.bob(this.letters, time / 1000, 7);
    for (const r of this.confetti) {
      r.y += r.vy * dt;
      r.x += (r.vx + Math.sin(time / 500 + r.ph) * 40) * dt;
      r.rotation += r.spin * dt;
      r.scaleY = Math.cos(time / 200 + r.ph);
      if (r.y > SH + 40) { r.y = -20; r.x = Phaser.Math.Between(0, SW); }
    }
  }
}
