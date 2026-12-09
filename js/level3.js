// Level 3: The Chef's Kitchen (rescue 3 mochis; 8 cats, 17 wall knives, fastest cats)
// Layout lives in js/levels_data.js (LEVEL_LAYOUTS.Level3).
class Level3 extends Phaser.Scene {
  constructor() {
    super('Level3');
    this.levelKey = 'Level3'; this.levelNum = 3; this.isCustom = false; this.need = LEVEL_INFO.Level3.need;
    this.catSpeed = LEVEL_INFO.Level3.catSpeed; this.storeKey = 'mochi_lvl3_v1';
  }
  // create/update/helpers are mixed in from LevelDesign (see main.js)
  create() { LevelDesign.prototype.create.call(this); }
  update(time, delta) { LevelDesign.prototype.update.call(this, time, delta); }
}
