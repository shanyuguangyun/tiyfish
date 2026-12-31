// 现实逻辑验收自测：
// 一、村庄多刀砍竹 / 多铲挖蚯蚓（含离场保留进度）
// 二、真实链路：挖蚯蚓 → 河边自动挂上 → 换饵动作 → 抛竿 → 咬钩扣饵钩变空 → 商店买草饵 → 收竿换位
// 三、鱼桶活鱼 / 满桶「去卖鱼」/ 卖鱼结算 / 容量 6-12-20
// 四、商店 UI：10 项全列、鱼护/钓箱真实可买、钱不够拦下
// 五、旧存档迁移：旧 earthworm 并入饵料袋、坏数据不产生 NaN
globalThis.wx = {
  getStorageSync: () => '',
  setStorageSync: () => {},
  removeStorageSync: () => {},
};

const { state } = await import('../js/core/GameState.js');
const { VillageScene } = await import('../js/scenes/VillageScene.js');
const { PondScene } = await import('../js/scenes/PondScene.js');
const { FISH_TABLE } = await import('../js/data/Fish.js');

const W = 390, H = 844;
const game = { W, H, last: '', switched: '', showToast(m) { this.last = m; }, switchScene(n) { this.switched = n; } };
const step = (s, n) => { for (let i = 0; i < n; i++) s.update(); };
const tap = (s, x, y) => { s.onTouchStart(x, y); s.onTouchEnd(x, y); };
const center = (r) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
const tapR = (s, r) => { const c = center(r); tap(s, c.x, c.y); };
const waitCast = (p) => { for (let i = 0; i < 600 && p.phase === 'idle'; i++) p.update(); };
const mkFish = (name, weight, price, color) => ({ id: name, name, weight, pricePerJin: price, color: color || '#b8863a' });

let total = 0, fails = 0;
function check(name, cond, extra = '') {
  total += 1;
  if (!cond) fails += 1;
  console.log(`${cond ? '  ok  ' : '  FAIL'} ${name}${extra ? '  — ' + extra : ''}`);
}

function resetSave() {
  state.save.money = 30;
  state.save.stamina = 100;
  state.save.maxStamina = 100;
  // 注意：旧字段 inventory.earthworm 已经不存在了，蚯蚓统一记在 bait 里
  state.save.inventory = { bamboo: 0, line: 0, bait: {} };
  state.save.gear = { rod: null, line: null };
  state.save.equipped = {
    rod: { kind: 'rod', type: 'bamboo', name: '竹竿', pull: 3.9 },
    line: { name: '细线', pull: 2.6 },
    hook: null,
  };
  state.save.bucket = [];
  state.save.fishCaught = {};
  state.save.records = { totalCaught: 0, biggestFish: null };
  state.currentMap = 'village_river';
  state.weather = 'sunny';
  state.timeOfDay = 'day';
}

/* ================= 一、村庄：砍竹 4 刀一根 / 挖蚯蚓 3 铲一条 ================= */
console.log('\n[村庄] 多刀砍竹 / 多铲挖蚯蚓 / 离场保留进度');
resetSave();
{
  const s = new VillageScene(game);
  s.enter();
  const bambooPt = s._pt(0.15, 0.40);
  const fieldPt = s._pt(0.50, 0.56);

  // 走过去不会自动砍
  tap(s, bambooPt.x, bambooPt.y);
  step(s, 500);
  check('走到竹林不自动砍', state.save.inventory.bamboo === 0 && s.chopCount === 0);

  for (let i = 1; i <= 3; i++) { tap(s, bambooPt.x, bambooPt.y); step(s, 60); }
  check('砍 3 刀还没断（竹子=0，进度=3）', state.save.inventory.bamboo === 0 && s.chopCount === 3, `竹子=${state.save.inventory.bamboo} 进度=${s.chopCount}`);
  check('每刀耗 2 体力（3 刀后 94）', state.stamina === 94, `体力=${state.stamina}`);
  check('砍同一根竹子只掉叶，不产生倒竹', s.stalks.length === 0);

  // 离场再回来（模拟去河边又回村）：砍到一半的进度保留
  s.enter();
  check('离开村子再回来，砍竹进度保留（3/4）', s.chopCount === 3 && s.action === null);
  tap(s, bambooPt.x, bambooPt.y); step(s, 500);   // 走到竹林
  tap(s, bambooPt.x, bambooPt.y); step(s, 60);    // 补上第 4 刀
  check('第 4 刀竹子倒下，得 1 根', state.save.inventory.bamboo === 1 && s.chopCount === 0 && s.stalks.length === 1, `竹子=${state.save.inventory.bamboo} 倒竹=${s.stalks.length}`);
  check('第 4 刀后体力 92', state.stamina === 92, `体力=${state.stamina}`);

  tap(s, bambooPt.x, bambooPt.y); step(s, 60);
  check('再砍一刀是下一根竹子的第 1 刀', state.save.inventory.bamboo === 1 && s.chopCount === 1);

  // 体力不足不能砍
  state.stamina = 1;
  const c0 = s.chopCount;
  tap(s, bambooPt.x, bambooPt.y); step(s, 60);
  check('体力不足时砍不了（动作不启动、进度不变）', s.chopCount === c0 && s.action === null && /体力不足/.test(game.last));

  // 挖蚯蚓
  state.stamina = 100;
  const money0 = state.money;
  tap(s, fieldPt.x, fieldPt.y); step(s, 500);
  for (let i = 1; i <= 2; i++) { tap(s, fieldPt.x, fieldPt.y); step(s, 60); }
  check('挖 2 铲还挖不到蚯蚓', (state.save.inventory.bait.earthworm || 0) === 0 && s.digCount === 2, `蚯蚓=${state.save.inventory.bait.earthworm || 0} 进度=${s.digCount}`);
  check('松土堆只有一堆，且越挖越大', !!s.soil && s.soil.stage === 2 && s.soil.max > 0);
  check('前两铲不给钱（不是每铲都捡废品）', state.money === money0, `钱=${state.money}`);
  const rBefore = s.soil ? s.soil.max : 0;

  // 再离场回来：土坑和进度还在
  s.enter();
  check('离开村子再回来，挖土进度保留（2/3），土堆还在', s.digCount === 2 && !!s.soil && s.soil.stage === 2);
  tap(s, fieldPt.x, fieldPt.y); step(s, 500);
  step(s, 300);   // 原来的土堆淡出后应转为「没挖完的土坑」保留
  check('没挖出蚯蚓的土堆淡出后仍保留为半成品土坑', !!s.soil && s.soil.stage === 2 && s.digCount === 2);

  tap(s, fieldPt.x, fieldPt.y); step(s, 60);
  check('第 3 铲翻出一条蚯蚓（进饵料袋）', state.save.inventory.bait.earthworm === 1 && s.digCount === 0, `蚯蚓=${state.save.inventory.bait.earthworm}`);
  check('旧字段 inventory.earthworm 不再出现', !('earthworm' in state.save.inventory));
  check('第 3 铲松土堆翻到最大（stage=3），仍只有一堆', !!s.soil && s.soil.stage === 3 && s.soil.max > rBefore);
  check('每铲耗 2 体力（3 铲后 94）', state.stamina === 94, `体力=${state.stamina}`);
  check('挖到蚯蚓才可能有 0~1 元废品钱', state.money - money0 === 0 || state.money - money0 === 1, `钱+${state.money - money0}`);
  check('挖出蚯蚓时有可见的蚯蚓出现', !!s.worm);
}

/* ================= 二、真实链路：挖 → 挂 → 抛 → 咬钩吃饵 ================= */
console.log('\n[真实链路] 挖蚯蚓 → 河边挂上 → 换饵动作 → 抛竿 → 咬钩扣饵 → 商店买草饵 → 收竿换位');
resetSave();
{
  // 1) 村里真实挖 3 铲得到 1 条蚯蚓
  const vs = new VillageScene(game);
  vs.enter();
  const fp = vs._pt(0.50, 0.56);
  tap(vs, fp.x, fp.y); step(vs, 500);
  for (let i = 0; i < 3; i++) { tap(vs, fp.x, fp.y); step(vs, 60); }
  check('挖 3 铲得到 1 条蚯蚓（记在饵料袋）', state.save.inventory.bait.earthworm === 1, JSON.stringify(state.save.inventory.bait));

  // 2) 进河边：自动挂上刚挖的蚯蚓
  const p = new PondScene(game);
  p.enter();
  check('河边默认挂上刚挖的蚯蚓', p.bait === 'earthworm');
  const actR = () => p._actionRect(W, H);
  const rowOf = (key) => p._baitLayout(W, H).items.find((i) => i.key === key);

  // 3) 没库存的草饵选不了
  tapR(p, actR());
  check('点换饵按钮打开选饵面板', p.baitOpen === true);
  tapR(p, rowOf('grass'));
  check('没库存的饵选不了，只提示用完', p.rebait === null && /用完了/.test(game.last) && p.bait === 'earthworm');

  // 4) 摘空钩：也要蹲下做动作，做完才生效
  tapR(p, actR());
  tapR(p, rowOf('none'));
  check('摘饵进入换饵动作，还没生效', !!p.rebait && p.rebait.target === 'none' && p.bait === 'earthworm');
  check('摘饵动作画的是「摘钩」不是蚯蚓', p.char.pose === 'bait' && p.char.poseArg === 'none');
  step(p, 20);
  check('摘饵动作中途还是蚯蚓', p.bait === 'earthworm');
  tap(p, W / 2, H / 2);   // 动作期间乱点
  check('换饵动作期间点击有回话（正在换饵）', /正在换饵/.test(game.last), game.last);
  step(p, 20);
  check('摘饵做完 → 空钩，猫转回身面向水面', p.bait === 'none' && p.rebait === null && p.char.pose === 'idle' && p.char.dir === 'up');

  // 5) 从空钩换回蚯蚓：换饵不扣饵
  tapR(p, actR());
  tapR(p, rowOf('earthworm'));
  check('挂蚯蚓动作画的是蚯蚓', p.char.poseArg === 'earthworm');
  step(p, 60);
  check('挂上蚯蚓，库存仍是 1（挂饵不扣饵）', p.bait === 'earthworm' && state.save.inventory.bait.earthworm === 1, `bait=${p.bait} 库存=${state.save.inventory.bait.earthworm}`);

  // 6) 抛竿：不扣饵
  const water = p._pt(0.55, 0.55);
  tap(p, water.x, water.y);
  check('点水面 → 记下抛竿点并走过去', !!p.pendingCast && p.phase === 'idle');
  waitCast(p);
  check('到岸边自动抛竿，进入 casting', p.phase === 'casting' && !!p.castPoint, `phase=${p.phase}`);
  check('抛竿不扣饵：饵还在袋里（挂在钩上）', state.save.inventory.bait.earthworm === 1);
  step(p, 40);
  check('抛竿动画结束 → 等鱼（waiting）', p.phase === 'waiting', `phase=${p.phase}`);

  // 7) 等鱼时点别的水面：不能直接换位置
  const castX0 = p.castPoint.x;
  const water2 = p._pt(0.30, 0.50);
  tap(p, water2.x, water2.y);
  check('等鱼时点水面不换位置，只提示先收竿', p.castPoint.x === castX0 && /收竿/.test(game.last));

  // 8) 鱼咬钩：吃掉钩上的最后一条蚯蚓，钩变空
  p.biteTimer = 1;
  p.update();
  check('鱼咬钩进入 bite', p.phase === 'bite', `phase=${p.phase}`);
  check('咬钩才扣饵：最后一条蚯蚓被吃掉（库存 0）', state.save.inventory.bait.earthworm === 0);
  check('饵被吃了，钩随之变空', p.bait === 'none');
  check('记下「最后一条蚯蚓被鱼吃了」', /最后一条蚯蚓被鱼吃了/.test(p.baitNote || ''), p.baitNote);

  // 9) 没提竿鱼跑了 → 回到 idle，过一小会儿提示钩空了、也没饵了
  step(p, 70);
  check('没提竿鱼跑了，回到 idle，钩是空的', p.phase === 'idle' && p.bait === 'none', `phase=${p.phase} bait=${p.bait}`);
  step(p, 45);
  check('随后提示「没饵了」（没有偷偷替玩家换饵）', /没饵了/.test(game.last), game.last);

  // 10) 回村商店真实买草饵（10 份 ¥10）
  const vs2 = new VillageScene(game);
  vs2.enter();
  tapR(vs2, vs2._hud(W, H).find((b) => b.key === 'shop'));
  check('点「商店」打开商店页', vs2.view === 'shop');
  const SL = vs2._shopLayout(W, H);
  const rowY = (i) => SL.y + 62 + i * (SL.rowH + SL.gap) + SL.rowH / 2;
  const moneyBefore = state.money;
  tap(vs2, SL.x + SL.w / 2, rowY(SL.items.findIndex((it) => it.id === 'bait_grass')));
  check('商店能买到草饵(10份)，扣 ¥10', state.save.inventory.bait.grass === 10 && state.money === moneyBefore - 10, `草饵=${state.save.inventory.bait.grass} 钱=${state.money}`);

  // 11) 回河边：钩还是空的，得自己挂草饵
  p.enter();
  check('再进河边，钩上仍然是空的（不会自动挂饵）', p.bait === 'none');
  tapR(p, actR());
  tapR(p, rowOf('grass'));
  check('选草饵进入挂饵动作，画的是草饵', p.char.poseArg === 'grass');
  step(p, 60);
  check('挂上草饵（库存不变 10）', p.bait === 'grass' && state.save.inventory.bait.grass === 10, `bait=${p.bait} 库存=${state.save.inventory.bait.grass}`);

  // 12) 挂草饵抛竿 → 咬钩吃草饵：不是最后一条，库存 10 → 9，提示草饵被吃
  const water3 = p._pt(0.45, 0.60);
  tap(p, water3.x, water3.y);
  waitCast(p);
  step(p, 40);
  check('挂草饵抛竿后进入 waiting', p.phase === 'waiting');
  p.biteTimer = 1;
  p.update();
  check('咬钩吃掉草饵：库存 10 → 9，钩变空', p.phase === 'bite' && state.save.inventory.bait.grass === 9 && p.bait === 'none', `草饵=${state.save.inventory.bait.grass} bait=${p.bait}`);
  check('还有草饵时提示「草饵被鱼吃了」（不是最后一条）', p.baitNote === '草饵被鱼吃了', p.baitNote);
  step(p, 70);   // 鱼跑掉
  step(p, 45);
  check('还有饵时提示「钩空了，点右下换饵」', /钩空了/.test(game.last), game.last);

  // 13) 重新挂草饵 → 抛竿 → 没咬钩就收竿：饵还在钩上、库存不扣
  tapR(p, actR());
  tapR(p, rowOf('grass'));
  step(p, 60);
  check('再挂草饵', p.bait === 'grass' && state.save.inventory.bait.grass === 9);
  const water4 = p._pt(0.50, 0.52);
  tap(p, water4.x, water4.y);
  waitCast(p);
  step(p, 40);
  check('新位置进入 waiting', p.phase === 'waiting');
  tapR(p, p._actionRect(W, H));
  check('点「收竿」进入收竿动画', p.phase === 'reel');
  step(p, 30);
  check('收竿完成回到 idle，竿已收回', p.phase === 'idle' && p.castPoint === null, `phase=${p.phase}`);
  check('没咬钩就收竿：草饵还在钩上，库存仍是 9', p.bait === 'grass' && state.save.inventory.bait.grass === 9, `bait=${p.bait} 库存=${state.save.inventory.bait.grass}`);
  check('收竿提示可以换位置或换饵', /收竿了/.test(game.last) && /换位置/.test(game.last), game.last);

  // 14) 收竿后点另一处水面：换位置重新抛竿
  const water5 = p._pt(0.32, 0.58);
  tap(p, water5.x, water5.y);
  waitCast(p);
  check('收竿后能重新点水面换位置抛竿', p.phase === 'casting' && Math.abs(p.castPoint.x - water5.x) < 1.5, `castX=${p.castPoint.x.toFixed(1)} 期望=${water5.x.toFixed(1)}`);
  step(p, 40);
  check('换位置后进入 waiting', p.phase === 'waiting');

  // 15) 等鱼时打开鱼桶会暂停咬钩倒计时
  p.biteTimer = 800;
  tapR(p, p._bucketHit(W, H));
  check('等鱼时也能点开岸边鱼桶', p.bucketOpen === true);
  step(p, 120);
  check('鱼桶面板打开时，咬钩倒计时暂停', p.biteTimer === 800, `biteTimer=${p.biteTimer}`);
  tapR(p, p._bucketLayout(W, H).close);
  check('点「继续钓」关闭鱼桶，回到等鱼', p.bucketOpen === false && p.phase === 'waiting');

  // 16) 等鱼时点「回村」不让走，要先收竿
  tap(p, 40, H - 62);
  check('等鱼时点「回村」被拦下，提示先收竿', p.phase === 'waiting' && /收竿/.test(game.last) && game.switched === '', game.last);

  // 17) 空钩等口更久、几乎只上小鱼
  p.phase = 'idle'; p.castPoint = null; p.bait = 'none'; p.char.clearPose();
  const water6 = p._pt(0.45, 0.60);
  tap(p, water6.x, water6.y);
  waitCast(p);
  check('空钩也能抛出去', p.phase === 'casting');
  step(p, 40);
  check('空钩等口时间明显更长（≥ 2400ms）', p.phase === 'waiting' && p.biteTimer >= 2400, `biteTimer=${Math.round(p.biteTimer)}`);
  let bigOnNone = 0;
  for (let i = 0; i < 300; i++) {
    const f = p._rollFish();
    if (f.weight[0] >= 2) bigOnNone += 1;
  }
  check('空钩几乎钓不到大鱼（300 次抽样里大个体 ≤ 2 次）', bigOnNone <= 2, `大个体=${bigOnNone}/300`);
}

/* ================= 三、鱼桶：上鱼入桶 / 满桶去卖鱼 / 卖鱼 / 容量 ================= */
console.log('\n[河边] 鱼桶（活鱼）/ 满桶去卖鱼 / 卖鱼 / 容量 6-12-20');
resetSave();
state.save.inventory.bait = { earthworm: 2, grass: 0 };
{
  const p = new PondScene(game);
  p.enter();
  p.phase = 'waiting';
  p.castPoint = { x: 220, y: 470 };

  const fish1 = mkFish('鲤鱼', 4.2, 7, '#b8863a');

  // 上鱼：不直接给钱
  const moneyBefore = state.money;
  p.fish = fish1; p.fishPull = 4; p.gearPull = 2.6; p.char.setPose('fight', 0);
  p._onCaught();
  check('上鱼时不给钱（钱不变）', state.money === moneyBefore, `钱=${state.money}`);
  check('上鱼后进入 caught 结算卡片', p.phase === 'caught' && p.caughtFish === fish1);
  check('图鉴已记录', state.save.fishCaught[fish1.id] && state.save.fishCaught[fish1.id].count === 1);

  // 起鱼动画没播完点按钮无效
  p.landT = 10;
  let B = p._caughtBtns(W, H);
  tapR(p, B.keep);
  check('起鱼动画没播完时点「收进鱼桶」不生效', state.bucketCount() === 0 && p.phase === 'caught');

  p.landT = 45;
  B = p._caughtBtns(W, H);
  tapR(p, B.keep);
  check('点「收进鱼桶」后桶里多 1 条，钱仍然不变', state.bucketCount() === 1 && state.money === moneyBefore, `桶=${state.bucketCount()} 钱=${state.money}`);
  check('收鱼后回到 idle 可以继续钓', p.phase === 'idle' && p.castPoint === null && p.bucketSplash > 0);
  check('桶里的鱼是可序列化的纯数据', JSON.stringify(state.save.bucket[0]) === JSON.stringify({ id: '鲤鱼', name: '鲤鱼', weight: 4.2, pricePerJin: 7, color: '#b8863a' }));

  // 鱼桶容量：默认 6
  check('默认鱼桶容量 6 条', state.bucketCapacity() === 6);
  for (let i = 0; i < 4; i++) state.addToBucket(mkFish('鲫鱼' + i, 0.5, 8, '#c8b27a'));
  check('再塞 4 条后桶里 5/6', state.bucketCount() === 5);

  // 第 6 条：还能收
  p.phase = 'waiting'; p.castPoint = { x: 220, y: 470 }; p.char.setPose('fight', 0);
  p.fish = mkFish('草鱼', 3.1, 8, '#8f9a6a'); p._onCaught(); p.landT = 45;
  B = p._caughtBtns(W, H);
  check('桶没满时结算卡片有「收进鱼桶」按钮', B.room === true && !!B.keep);
  tapR(p, B.keep);
  check('第 6 条收进桶，桶满 6/6', state.bucketCount() === 6);

  // 第 7 条：桶满，卡片给「去卖鱼」+「放生」
  p.phase = 'waiting'; p.castPoint = { x: 220, y: 470 }; p.char.setPose('fight', 0);
  p.fish = mkFish('鲶鱼', 6.5, 18, '#5a5f5a'); p._onCaught(); p.landT = 45;
  B = p._caughtBtns(W, H);
  check('桶满时结算卡片没有入桶按钮', B.room === false && B.keep === null);
  check('满桶时结算卡片有「去卖鱼」和「放生」两个按钮', !!B.sell && !!B.release);
  check('满桶时尝试直接入桶会被拒绝', state.addToBucket(mkFish('x', 1, 1)) === false);
  tapR(p, B.release);
  check('点「放生」后桶仍是 6 条，鱼没入桶', state.bucketCount() === 6 && p.phase === 'idle');
  check('放生有提示', /放回河里/.test(game.last), game.last);

  // 第 8 条：桶满 → 点「去卖鱼」→ 打开鱼桶卖掉 → 回来结算卡还在 → 收进桶
  p.phase = 'waiting'; p.castPoint = { x: 220, y: 470 }; p.char.setPose('fight', 0);
  const bigCat = mkFish('鲶鱼王', 6.5, 18, '#5a5f5a');
  p.fish = bigCat; p._onCaught(); p.landT = 45;
  B = p._caughtBtns(W, H);
  tapR(p, B.sell);
  check('满桶点「去卖鱼」打开鱼桶面板，结算卡还挂着（phase 仍是 caught）', p.bucketOpen === true && p.phase === 'caught');
  const sum = state.bucketTotal();
  const moneyPreSell = state.money;
  tapR(p, p._bucketLayout(W, H).sell);
  check('在鱼桶面板点「全部卖掉」：钱到账、桶清空、面板关闭', state.bucketCount() === 0 && Math.abs(state.money - (moneyPreSell + sum)) < 0.011 && p.bucketOpen === false, `钱=${state.money} 之前=${moneyPreSell} 卖=${sum}`);
  check('卖完回来结算卡还在，而且现在能收进桶了', p.phase === 'caught' && p._caughtBtns(W, H).room === true && p.caughtFish === bigCat);
  B = p._caughtBtns(W, H);
  tapR(p, B.keep);
  check('把这第 8 条收进桶：桶里 1 条，回到 idle', state.bucketCount() === 1 && state.save.bucket[0].name === '鲶鱼王' && p.phase === 'idle');

  // 整桶估价 + 总重
  state.save.bucket = [fish1, ...Array.from({ length: 4 }, (_, i) => mkFish('鲫鱼' + i, 0.5, 8, '#c8b27a')), mkFish('草鱼', 3.1, 8, '#8f9a6a')];
  const sum2 = state.bucketTotal();
  const expect = Math.round((4.2 * 7 + 4 * 0.5 * 8 + 3.1 * 8) * 10) / 10;
  check('整桶估价 = 各条重量×单价之和', Math.abs(sum2 - expect) < 0.05, `估价=${sum2} 期望=${expect}`);
  check('整桶总重 = 各条重量之和（4.2+2+3.1=9.3 斤）', Math.abs(state.bucketTotalWeight() - 9.3) < 0.001, `总重=${state.bucketTotalWeight()}`);

  // 查看鱼桶 + 卖鱼
  tapR(p, p._bucketHit(W, H));
  check('点岸边鱼桶打开鱼护/鱼桶面板', p.bucketOpen === true);
  const BL = p._bucketLayout(W, H);
  const moneyPreSell2 = state.money;
  tapR(p, BL.sell);
  check('点「全部卖掉」后钱到账、桶清空', state.bucketCount() === 0 && Math.abs(state.money - (moneyPreSell2 + sum2)) < 0.011, `钱=${state.money} 之前=${moneyPreSell2} 卖=${sum2}`);
  check('卖完自动关面板，提示卖出条数和金额', p.bucketOpen === false && /卖掉 6 条鱼/.test(game.last), game.last);

  // 空桶卖鱼
  tapR(p, p._bucketHit(W, H));
  tapR(p, p._bucketLayout(W, H).sell);
  check('空桶点卖鱼只提示，不关面板', p.bucketOpen === true && /桶里还没鱼/.test(game.last));
  tapR(p, p._bucketLayout(W, H).close);
  check('点「继续钓」关闭面板', p.bucketOpen === false);

  // 鱼护 / 钓箱扩容 + 装满
  state.save.inventory.bucket = 1;
  check('买了鱼护后容量 12 条', state.bucketCapacity() === 12);
  state.save.inventory.box = 1;
  check('买了钓箱后容量 20 条', state.bucketCapacity() === 20);
  for (let i = 0; i < 20; i++) state.addToBucket(mkFish('鱼' + i, 0.3 + i * 0.1, 8, '#b8863a'));
  check('钓箱能装满 20 条', state.bucketCount() === 20);
  check('第 21 条被拒绝', state.addToBucket(mkFish('多出来', 1, 8)) === false && state.bucketCount() === 20);
  const w20 = state.bucketTotalWeight();
  const wExp = Math.round(Array.from({ length: 20 }, (_, i) => 0.3 + i * 0.1).reduce((a, b) => a + b, 0) * 100) / 100;
  check('20 条总重统计正确', Math.abs(w20 - wExp) < 0.011, `总重=${w20} 期望=${wExp}`);
}

/* ================= 四、商店 UI：10 项全列 / 鱼护钓箱真实可买 ================= */
console.log('\n[商店] 10 项全列 / 鱼护·钓箱真实可买 / 钱不够拦下');
resetSave();
{
  const s = new VillageScene(game);
  s.enter();
  tapR(s, s._hud(W, H).find((b) => b.key === 'shop'));
  const L = s._shopLayout(W, H);
  check('商店列出全部 10 项商品', L.items.length === 10, `共 ${L.items.length} 项`);
  check('鱼护 / 钓箱都在商店列表里', L.items.some((i) => i.id === 'bucket') && L.items.some((i) => i.id === 'box'));
  check('10 项商品一屏放得下不溢出', L.y >= 60 && L.y + L.h <= H - 60, `y=${L.y} 底=${L.y + L.h} 屏高=${H}`);
  check('最后一项（支架）整行都在屏幕内', (() => {
    const i = L.items.length - 1;
    const iy = L.y + 62 + i * (L.rowH + L.gap);
    return iy + L.rowH <= H - 60;
  })());

  const rowY = (id) => L.y + 62 + L.items.findIndex((it) => it.id === id) * (L.rowH + L.gap) + L.rowH / 2;
  const tapItem = (id) => tap(s, L.x + L.w / 2, rowY(id));

  // 钱不够买钓箱
  state.save.money = 5;
  tapItem('box');
  check('钱不够时买不了钓箱，只提示钱不够', !state.save.inventory.box && /钱不够/.test(game.last), game.last);

  // 买鱼护 ¥20 → 容量 12
  state.save.money = 100;
  tapItem('bucket');
  check('点商店里的「鱼护」能买到（-¥20），容量变 12', state.save.inventory.bucket === 1 && state.money === 80 && state.bucketCapacity() === 12, `库存=${state.save.inventory.bucket} 钱=${state.money} 容量=${state.bucketCapacity()}`);

  // 买钓箱 ¥100 → 容量 20
  state.save.money = 150;
  tapItem('box');
  check('点商店里的「钓箱」能买到（-¥100），容量变 20', state.save.inventory.box === 1 && state.money === 50 && state.bucketCapacity() === 20, `库存=${state.save.inventory.box} 钱=${state.money} 容量=${state.bucketCapacity()}`);

  // 买蚯蚓（10 条 ¥8）→ 饵料袋 +10
  tapItem('bait_earthworm');
  check('点商店里的「蚯蚓(10条)」能买到，饵料袋 +10', state.save.inventory.bait.earthworm === 10 && state.money === 42, `蚯蚓=${state.save.inventory.bait.earthworm} 钱=${state.money}`);

  // 返回
  tapR(s, s._panelBtns(W, H).back);
  check('点「返回」回到村口主界面', s.view === 'main');
}

/* ================= 五、旧存档迁移 ================= */
console.log('\n[存档] 旧存档迁移');
resetSave();
{
  const t = FISH_TABLE[0];
  state.save = {
    money: 'abc',
    stamina: 'oops',
    maxStamina: 0,
    inventory: { earthworm: 4.8, bait: { earthworm: 1, grass: '2.7', magic: -5 } },
    bucket: [{ id: t.id, weight: '2.5' }, null, 'junk'],
  };
  state.migrate();
  const s2 = state.save;
  check('旧存档：蚯蚓并入饵料袋并删掉旧字段', s2.inventory.earthworm === undefined && s2.inventory.bait.earthworm === 5 && s2.inventory.bait.grass === 2 && s2.inventory.bait.magic === 0, JSON.stringify(s2.inventory));
  check('旧存档：坏钱数/体力被修正，不会变成 NaN', s2.money === 0 && s2.stamina === 100 && s2.maxStamina === 100, `money=${s2.money} stamina=${s2.stamina}`);
  check('旧存档：鱼桶坏条目被清掉、缺的字段用鱼表补齐', s2.bucket.length === 1 && s2.bucket[0].name === t.name && s2.bucket[0].weight === 2.5 && s2.bucket[0].pricePerJin === t.pricePerJin && s2.bucket[0].color === t.color, JSON.stringify(s2.bucket));
  state.save.money = 12.34;
  state.migrate();
  check('旧存档：正常钱数保留并取一位小数', state.save.money === 12.3, `money=${state.save.money}`);
  // 迁移后钓鱼逻辑能直接用
  const p = new PondScene(game);
  p.enter();
  check('迁移后的旧存档能正常进河边，默认挂上合并后的蚯蚓', p.bait === 'earthworm' && state.save.inventory.bait.earthworm === 5);
}

console.log(`\n合计 ${total} 项，失败 ${fails} 项`);
if (fails) process.exit(1);
