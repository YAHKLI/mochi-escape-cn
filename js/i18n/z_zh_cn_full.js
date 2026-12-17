// Simplified Chinese completeness patch.
// z_extras.js fills any missing zh-CN keys with English defaults; this file loads last
// (see index.html) and overrides those with proper Chinese, including in-level HUD text.
(function () {
  I18N.register({
    'zh-CN': {
      level4_name: '糕点烘焙坊',
      level5_name: '豪华甜品店',
      clear_mochis: '已救出麻薯宝宝：{n}',
      end_total_stars: '总星星：{n}/{total}',
      end_total_mochis: '已救出麻薯宝宝：{n}',
      toast_cat_done: '猫咪设置完成！点击任意格子放置新猫咪。',
      ed_new_cat: '新建猫咪',
      ed_cat_hint_new: '点击任意格子放置新猫咪',
      ed_cat_hint_path: '点击格子设置巡逻路线 · 点击起点 / 回车 / N 新建猫咪',
      hud_time: '时间 {t}',
      hud_goal: '救援 {n}/{total}',
      tut_move: 'WASD 或方向键移动 · Z/↓ 潜行 · X/↑ 冲刺',
      tut_move_drag: '拖动屏幕移动 · 按住压扁潜行 · 按住拉长冲刺',
      tut_rescue: '收集绿色馅料 + 粉色外皮，救出麻薯宝宝！',
      tut_escape: '躲开猫咪大厨，溜到出口门！',
      sandbox_note_title: '开发者留言',
      sandbox_note_body: '来自做这个游戏的人：这个沙盒场景是我自己做着玩、试试一些想法用的。它很粗糙，不算正经的关卡编辑器，不过我不介意分享给你。希望你玩得开心！',
      sandbox_note_ack: '我知道它可能不太好上手',
    },
  });
})();
