// Sandbox: free play with the full editor; no mochi requirement (storage key stays 'mochi_level_2')
class Sandbox extends Phaser.Scene {
  constructor() {
    super('Sandbox');
    this.levelKey = 'Sandbox'; this.levelNum = 0; this.isCustom = false; this.need = 0; this.sandbox = true; this.storeKey = 'mochi_level_2';
  }
  // create/update/helpers are mixed in from LevelDesign (see main.js)
  create() { LevelDesign.prototype.create.call(this); }
  update(time, delta) { LevelDesign.prototype.update.call(this, time, delta); }
}
