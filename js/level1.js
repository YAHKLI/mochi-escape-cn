// Level 1: The Biscuit Cellar (rescue 1 mochi)
class Level1 extends Phaser.Scene {
  constructor() {
    super('Level1');
    this.levelKey = 'Level1'; this.levelNum = 1; this.isCustom = false; this.need = 1; this.storeKey = 'mochi_level_1';
  }
  // create/update/helpers are mixed in from LevelDesign (see main.js)
  create() { LevelDesign.prototype.create.call(this); }
  update(time, delta) { LevelDesign.prototype.update.call(this, time, delta); }
}
