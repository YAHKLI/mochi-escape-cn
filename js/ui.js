// Shared cozy-storybook UI pieces for the menu scenes (title / ending).
// Palette: biscuit stone, lavender dusk, matcha, strawberry milk, cream ink.
const MENU_FONT = "'Arial Rounded MT Bold', 'Trebuchet MS', system-ui, sans-serif";
const PAL = {
  cream: '#fff6e6', ink: '#4a2c1e', inkDeep: '#2e1a24',
  biscuit: ['#f6d59b', '#b98550'], matcha: ['#b6e08f', '#6e9e4c'], lavender: ['#d3bdf5', '#8a6cc0'],
  strawberry: ['#ffbccb', '#cf6f88'], honey: ['#ffd66b', '#c98a1e'],
};
const hex = (s) => parseInt(s.slice(1), 16);

const MenuUI = {
  // soft painted backdrop (shows while the live 3D diorama loads, or if WebGL 3D is unavailable)
  backdrop(scene, top, bottom) {
    const g = scene.add.graphics().setDepth(-2000);
    const a = Phaser.Display.Color.ValueToColor(top), b = Phaser.Display.Color.ValueToColor(bottom);
    for (let i = 0; i < 36; i++) {
      const c = Phaser.Display.Color.Interpolate.ColorWithColor(a, b, 35, i);
      const rh = SH / 36;
      g.fillStyle(Phaser.Display.Color.GetColor(c.r, c.g, c.b), 1).fillRect(0, i * rh, 1920, rh + 1);
    }
    // faint biscuit-block silhouettes so the fallback still reads as the maze
    g.fillStyle(0xffffff, 0.08);
    for (let c = 0; c < 32; c++) for (let r = 10; r < 18; r++) {
      const v = Math.abs(Math.sin(c * 12.9898 + r * 78.233) * 43758.5453) % 1;
      if (v < 0.22) g.fillRoundedRect(c * 60 + 4, r * 60 + 4 + (SH - 1080), 52, 52, 12);
    }
    return g;
  },

  // vertical scrim band for text legibility over the 3D scene
  scrim(scene, y0, y1, color, aTop, aBottom, depth) {
    const g = scene.add.graphics().setDepth(depth || 5);
    const n = 24, h = (y1 - y0) / n;
    for (let i = 0; i < n; i++) g.fillStyle(color, aTop + (aBottom - aTop) * (i / (n - 1))).fillRect(0, y0 + i * h, 1920, h + 1);
    return g;
  },

  // chunky extruded storybook letters; returns letter containers (with baseY / ph for bobbing)
  title(scene, str, cx, y, size, palettes, opts = {}) {
    const gap = opts.gap ?? -2, depth = opts.depth ?? 20, ext = opts.extrude ?? 12, arch = opts.arch ?? 0;
    const letters = I18N.titleUnits(str).map((ch, i) => {
      const [fill, edge] = palettes[i % palettes.length];
      const c = scene.add.container(0, 0).setDepth(depth);
      if (ch === ' ') { c.w = size * 0.32; return c; }
      const st = (color, stroke, th) => ({ fontFamily: MENU_FONT, fontSize: size + 'px', fontStyle: 'bold', color, stroke, strokeThickness: th });
      const parts = [];
      parts.push(scene.add.text(0, ext + 10, ch, st(PAL.inkDeep, PAL.inkDeep, 26)).setOrigin(0.5).setAlpha(0.35));
      for (let k = ext; k > 0; k -= 2) parts.push(scene.add.text(0, k, ch, st(edge, PAL.ink, 16)).setOrigin(0.5));
      parts.push(scene.add.text(0, 0, ch, st(fill, PAL.ink, 16)).setOrigin(0.5));
      parts.push(scene.add.text(0, 0, ch, st(fill, PAL.cream, 6)).setOrigin(0.5));
      parts.push(scene.add.text(0, -size * 0.04, ch, st('#ffffff', '#ffffff', 0)).setOrigin(0.5).setAlpha(0.22).setScale(0.9, 0.82));
      c.add(parts);
      c.w = parts[parts.length - 3].width - 10;
      return c;
    });
    // long translations: shrink the whole logo uniformly to fit the screen
    let total = letters.reduce((s, c) => s + c.w, 0) + gap * (letters.length - 1);
    const maxW = opts.maxWidth ?? 1760;
    if (total > maxW) {
      const k = maxW / total;
      letters.forEach(c => { c.setScale(k); c.w *= k; });
      total = letters.reduce((s, c) => s + c.w, 0) + gap * (letters.length - 1);
    }
    let x = cx - total / 2;
    letters.forEach((c, i) => {
      const lx = x + c.w / 2, k = (lx - cx) / (total / 2 || 1);
      c.x = lx; c.baseY = y + k * k * arch; c.y = c.baseY; c.rot = k * (opts.tilt ?? 0.05); c.ph = i * 0.55;
      c.setRotation(c.rot);
      x += c.w + gap;
    });
    return letters;
  },

  bob(letters, t, amp) {
    letters.forEach(l => { if (l.baseY === undefined) return; l.y = l.baseY + Math.sin(t * 2 + l.ph) * (amp || 6); l.setRotation(l.rot + Math.sin(t * 1.6 + l.ph) * 0.02); });
  },

  // rounded pill label with backing (crisp, readable over any 3D background)
  pill(scene, x, y, text, opts = {}) {
    const size = opts.size || 30;
    const t = scene.add.text(0, 0, text, { fontFamily: opts.font || MENU_FONT, fontSize: size + 'px', fontStyle: 'bold', color: opts.color || PAL.ink, align: 'center' }).setOrigin(0.5);
    const w = t.width + (opts.padX ?? 44), h = t.height + (opts.padY ?? 20);
    const g = scene.add.graphics();
    g.fillStyle(0x2e1a24, 0.25).fillRoundedRect(-w / 2 + 3, -h / 2 + 6, w, h, h / 2);
    g.fillStyle(opts.bg ?? 0xfff3df, opts.alpha ?? 0.94).fillRoundedRect(-w / 2, -h / 2, w, h, h / 2);
    g.lineStyle(3, opts.line ?? 0xd9b07a, 1).strokeRoundedRect(-w / 2, -h / 2, w, h, h / 2);
    const c = scene.add.container(x, y, [g, t]).setDepth(opts.depth ?? 30);
    c.label = t; c.w = w; c.h = h;
    return c;
  },

  // rounded pill with an icon (texture or glyph) beside the localized label, RTL-aware
  iconPill(scene, x, y, text, icon, opts = {}) {
    const size = opts.size || 28;
    const padX = opts.padX ?? 24, padY = opts.padY ?? 12, gap = opts.gap ?? 10;
    const t = scene.add.text(0, 0, text, {
      fontFamily: opts.font || MENU_FONT, fontSize: size + 'px', fontStyle: 'bold', color: opts.color || PAL.ink, align: 'center',
    }).setOrigin(0.5);
    if (opts.maxTextW) I18N.fit(t, opts.maxTextW, opts.maxTextH);
    const tw = t.width * t.scaleX, th = t.height * t.scaleY;
    const iconObjs = [];
    let iw = 0, ih = 0;
    if (icon && icon.texture && scene.textures.exists(icon.texture)) {
      const iSize = icon.size || 38;
      const sh = scene.add.image(0, 0, icon.texture).setTint(0x2e1a14).setAlpha(0.28);
      const im = scene.add.image(0, 0, icon.texture);
      const fit = iSize / Math.max(im.width, im.height, 1);
      sh.setScale(fit); im.setScale(fit);
      iconObjs.push(sh, im);
      iw = im.width * fit; ih = im.height * fit;
    } else if (icon && icon.glyph) {
      const iSize = icon.size || Math.round(size * 1.2);
      const gt = scene.add.text(0, 0, icon.glyph, {
        fontFamily: opts.font || MENU_FONT, fontSize: iSize + 'px', fontStyle: 'bold',
        color: icon.color || '#ffd66b', stroke: icon.stroke || PAL.ink, strokeThickness: icon.strokeThickness ?? 5,
      }).setOrigin(0.5);
      iconObjs.push(gt);
      iw = gt.width; ih = gt.height;
    }
    const w = padX * 2 + (iw ? iw + gap : 0) + tw;
    const h = Math.max(th, ih) + padY * 2;
    const g = scene.add.graphics();
    g.fillStyle(0x2e1a24, 0.25).fillRoundedRect(-w / 2 + 3, -h / 2 + 6, w, h, h / 2);
    g.fillStyle(opts.bg ?? 0xfff3df, opts.alpha ?? 0.94).fillRoundedRect(-w / 2, -h / 2, w, h, h / 2);
    g.lineStyle(3, opts.line ?? 0xd9b07a, 1).strokeRoundedRect(-w / 2, -h / 2, w, h, h / 2);
    const rtl = typeof I18N !== 'undefined' && I18N.rtl;
    const ix = rtl ? (w / 2 - padX - iw / 2) : (-w / 2 + padX + iw / 2);
    const tx = iw ? (rtl ? (-w / 2 + padX + tw / 2) : (w / 2 - padX - tw / 2)) : 0;
    t.setPosition(tx, 0);
    if (iconObjs.length === 2) { iconObjs[0].setPosition(ix + 2, 3); iconObjs[1].setPosition(ix, 0); }
    else if (iconObjs.length === 1) iconObjs[0].setPosition(ix, -1);
    const c = scene.add.container(x, y, [g, ...iconObjs, t]).setDepth(opts.depth ?? 30);
    c.label = t; c.w = w; c.h = h;
    return c;
  },

  // pressable 3D button: face sits on a darker slab, lifts on hover, sinks on press
  button(scene, x, y, w, h, label, colors, onClick, opts = {}) {
    const [face, edge, ink] = colors;
    const depthPx = opts.slab ?? 14, r = Math.min(h / 2, opts.radius ?? h / 2);
    const c = scene.add.container(x, y).setDepth(opts.depth ?? 40);
    const base = scene.add.graphics();
    base.fillStyle(0x2e1a24, 0.3).fillRoundedRect(-w / 2 + 4, -h / 2 + depthPx + 8, w, h, r);
    base.fillStyle(hex(edge), 1).fillRoundedRect(-w / 2, -h / 2 + depthPx, w, h, r);
    base.lineStyle(4, hex(PAL.ink), 1).strokeRoundedRect(-w / 2, -h / 2 + depthPx, w, h, r);
    const top = scene.add.container(0, 0);
    const fg = scene.add.graphics();
    fg.fillStyle(hex(face), 1).fillRoundedRect(-w / 2, -h / 2, w, h, r);
    fg.fillStyle(0xffffff, 0.35).fillRoundedRect(-w / 2 + r * 0.6, -h / 2 + 8, w - r * 1.2, h * 0.22, h * 0.11);
    fg.lineStyle(4, hex(PAL.ink), 1).strokeRoundedRect(-w / 2, -h / 2, w, h, r);
    fg.lineStyle(3, 0xffffff, 0.55).strokeRoundedRect(-w / 2 + 6, -h / 2 + 6, w - 12, h - 12, r - 6);
    const size = opts.size || Math.round(h * 0.42);
    const txt = scene.add.text(0, -2, label, { fontFamily: MENU_FONT, fontSize: size + 'px', fontStyle: 'bold', color: PAL.cream, stroke: ink, strokeThickness: Math.max(6, Math.round(size / 6)) }).setOrigin(0.5);
    I18N.fit(txt, w - 44, h - 14);
    top.add([fg, txt]);
    c.add([base, top]);
    c.setSize(w, h + depthPx);
    // touch screens: pad the tap target so scaled-down buttons stay easy to hit with a thumb
    const pad = (window.TouchUI && TouchUI.isTouch()) ? (opts.touchPad ?? 22) : 0;
    if (pad) c.setInteractive({ hitArea: new Phaser.Geom.Rectangle(-pad, -pad, w + pad * 2, h + depthPx + pad * 2), hitAreaCallback: Phaser.Geom.Rectangle.Contains, useHandCursor: true });
    else c.setInteractive({ useHandCursor: true });
    c.top = top; c.label = txt;
    const lift = (v, d) => scene.tweens.add({ targets: top, y: v, duration: d || 120, ease: 'Sine.out' });
    c.on('pointerover', () => { lift(-5); scene.tweens.add({ targets: c, scale: 1.04, duration: 140, ease: 'Back.out' }); if (window.MochiAudio) MochiAudio.play('ui_hover', { volume: 0.45 }); });
    c.on('pointerout', () => { lift(0); scene.tweens.add({ targets: c, scale: 1, duration: 140 }); });
    c.on('pointerdown', () => { lift(depthPx - 2, 60); });
    c.on('pointerup', () => { lift(0, 100); if (window.MochiAudio) MochiAudio.play('ui_click', { volume: 0.72 }); if (onClick) onClick(); });
    return c;
  },

  // floating pastel sparkle texture (shared)
  ensureTextures(scene) {
    if (scene.textures.exists('ui_spark')) return;
    const g = scene.make.graphics({ x: 0, y: 0, add: false });
    g.fillStyle(0xffffff, 1);
    g.fillTriangle(32, 2, 38, 32, 26, 32).fillTriangle(32, 62, 38, 32, 26, 32).fillTriangle(2, 32, 32, 26, 32, 38).fillTriangle(62, 32, 32, 26, 32, 38);
    g.generateTexture('ui_spark', 64, 64);
    g.clear();
    for (let i = 8; i > 0; i--) g.fillStyle(0xffffff, 0.12).fillCircle(16, 16, i * 2);
    g.fillStyle(0xffffff, 1).fillCircle(16, 16, 4);
    g.generateTexture('ui_dot', 32, 32);
    g.destroy();
  },
};
