// Responsive screen layout.
// Landscape (desktop / phones held sideways): the classic fixed 1920x1080 design, unchanged.
// Portrait (phones held upright): a 1080-wide canvas whose height follows the screen's aspect,
// so menus, HUD and the 3D camera are laid out for a tall screen instead of letterboxing.
// The level *world* is always 1920x1080 (W/H in main.js); SW/SH are the *screen* (game canvas) size.
var SW = 1920, SH = 1080, PORTRAIT = false;
const Layout = (() => {
  const calc = () => {
    const w = window.innerWidth || 1920, h = window.innerHeight || 1080;
    if (h <= w) return { portrait: false, w: 1920, h: 1080 };
    const ratio = Math.min(2.4, Math.max(1.25, h / w));
    return { portrait: true, w: 1080, h: Math.round(1080 * ratio / 2) * 2 };
  };
  const apply = (c) => { PORTRAIT = c.portrait; SW = c.w; SH = c.h; };
  apply(calc());

  // flip between portrait/landscape layouts when the device rotates (or the window is reshaped)
  let timer = 0;
  function onResize() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const c = calc();
      const g = window.mochiGame;
      if (c.portrait === PORTRAIT && (!c.portrait || Math.abs(c.h - SH) / SH < 0.12)) return;
      apply(c);
      if (!g || !g.scale) return;
      g.scale.setGameSize(SW, SH);
      // rebuild the active scene so every UI element is laid out for the new shape
      const s = g.scene.getScenes(true)[0];
      if (s && s.scene) s.scene.restart(s.sys.settings.data);
    }, 300);
  }
  window.addEventListener('resize', onResize);
  window.addEventListener('orientationchange', onResize);

  return {
    get portrait() { return PORTRAIT; },
    // value picker: Layout.pick(desktopValue, portraitValue)
    pick(land, port) { return PORTRAIT ? port : land; },
  };
})();
window.Layout = Layout;
