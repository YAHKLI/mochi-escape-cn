// Level 2: The Pantry Shelves (rescue 2 mochis; 5 cats, 12 wall knives, slightly faster cats)
// Layout lives in js/levels_data.js (LEVEL_LAYOUTS.Level2).
class Level2 extends Phaser.Scene {
  constructor() {
    super('Level2');
    this.levelKey = 'Level2'; this.levelNum = 2; this.isCustom = false; this.need = LEVEL_INFO.Level2.need;
    this.catSpeed = LEVEL_INFO.Level2.catSpeed; this.storeKey = 'mochi_lvl2_v1';
  }
  // create/update/helpers are mixed in from LevelDesign (see main.js)
  create() { LevelDesign.prototype.create.call(this); }
  update(time, delta) { LevelDesign.prototype.update.call(this, time, delta); }
}
