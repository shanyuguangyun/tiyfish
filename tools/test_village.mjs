// 村庄场景逻辑自测（Node 环境，桩掉 wx API）
globalThis.wx = {
  getStorageSync: () => '',
  setStorageSync: () => {},
  removeStorageSync: () => {},
};

const { state } = await import('../js/core/GameState.js');
const { VillageScene } = await import('../js/scenes/VillageScene.js');

const game = { W: 390, H: 844, last: '', showToast(m) { this.last = m; }, switchScene(n) { this.switched = n; } };
const s = new VillageScene(game);
s.enter();

const step = (n) => { for (let i = 0; i < n; i++) s.update(); };
const tap = (pt) => { s.onTouchStart(pt.x, pt.y); s.onTouchEnd(pt.x, pt.y); };
const bambooPt = s._pt(0.15, 0.40);
const fieldPt = s._pt(0.50, 0.56);

// 1. 点竹林 -> 猫走过去停下（不自动砍）-> 再点一次才砍；要砍 4 刀才掉一根竹子
tap(bambooPt);
step(500);
console.log('走到竹林 竹子:', state.save.inventory.bamboo, '拦下等待:', s.pendingSpot, '可动手:', s._readySpot());
for (let i = 1; i <= 3; i++) {
  tap(bambooPt);
  step(60);
  console.log(`第 ${i} 刀后 竹子:`, state.save.inventory.bamboo, '已砍:', s.chopCount, '体力:', state.stamina);
}
tap(bambooPt);
step(60);
console.log('第 4 刀后 竹子:', state.save.inventory.bamboo, '已砍:', s.chopCount, '体力:', state.stamina, '提示:', game.last);

// 2. 点田地 -> 走过去 -> 要翻 3 铲才出一条蚯蚓，不会每铲都给钱
tap(fieldPt);
step(500);
const moneyBefore = state.money;
for (let i = 1; i <= 2; i++) {
  tap(fieldPt);
  step(60);
  console.log(`第 ${i} 铲后 蚯蚓:`, state.save.inventory.bait.earthworm, '已挖:', s.digCount, '体力:', state.stamina, '松土堆:', s.soil ? s.soil.stage : '无');
}
tap(fieldPt);
step(60);
console.log('第 3 铲后 蚯蚓:', state.save.inventory.bait.earthworm, '已挖:', s.digCount, '体力:', state.stamina, '提示:', game.last,
  '钱变化(0或1):', state.money - moneyBefore);

// 3. 制作面板：买线 + 开始制作 + 按住拉线到最佳区间松手
s.view = 'craft';
const c = s._card(390, 844);
tap({ x: c.x + 20, y: c.y + 150 });   // 买线
console.log('买线后 线:', state.save.inventory.line, '钱:', state.money, '提示:', game.last);
tap({ x: c.x + 20, y: c.y + 210 });   // 开始制作
console.log('进入绑钩视图:', s.view, '状态:', s.hook && s.hook.state);
s.onTouchStart(200, 400);
step(72);                              // 按住约 72 帧，张力≈0.75
s.onTouchEnd(200, 400);
console.log('松开定型 状态:', s.hook.state, '品质:', s.hook.quality, '鱼竿:', state.save.equipped.rod && state.save.equipped.rod.name, '拉力:', state.save.equipped.rod && state.save.equipped.rod.pull);
step(30);
tap({ x: 200, y: 400 });               // 点一下继续
console.log('关闭面板 视图:', s.view, '鱼竿:', state.save.equipped.rod && state.save.equipped.rod.name, '提示:', game.last);

// 4. 去钓鱼按钮 -> 地图选图
const fishBtn = s._hud(390, 844).find((b) => b.key === 'fish');
tap({ x: fishBtn.x + 10, y: fishBtn.y + 10 });
console.log('去钓鱼 ->', game.switched);
