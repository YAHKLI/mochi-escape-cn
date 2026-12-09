// Level 5: The Grand Patisserie (rescue 3 mochis; 10 cats, 24 wall knives)
// Layout lives in js/levels_data.js (LEVEL_LAYOUTS.Level5).
class Level5 extends Phaser.Scene {
  constructor() {
    super('Level5');
    this.levelKey = 'Level5'; this.levelNum = 5; this.isCustom = false; this.need = LEVEL_INFO.Level5.need;
    this.catSpeed = LEVEL_INFO.Level5.catSpeed; this.storeKey = 'mochi_lvl5_v1';
  }
  // create/update/helpers are mixed in from LevelDesign (see main.js)
  create() { LevelDesign.prototype.create.call(this); }
  update(time, delta) { LevelDesign.prototype.update.call(this, time, delta); }
}
