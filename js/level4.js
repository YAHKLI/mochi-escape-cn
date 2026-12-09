// Level 4: The Pastry Bakery (rescue 3 mochis; 9 cats, 20 wall knives)
// Layout lives in js/levels_data.js (LEVEL_LAYOUTS.Level4).
class Level4 extends Phaser.Scene {
  constructor() {
    super('Level4');
    this.levelKey = 'Level4'; this.levelNum = 4; this.isCustom = false; this.need = LEVEL_INFO.Level4.need;
    this.catSpeed = LEVEL_INFO.Level4.catSpeed; this.storeKey = 'mochi_lvl4_v1';
  }
  // create/update/helpers are mixed in from LevelDesign (see main.js)
  create() { LevelDesign.prototype.create.call(this); }
  update(time, delta) { LevelDesign.prototype.update.call(this, time, delta); }
}
