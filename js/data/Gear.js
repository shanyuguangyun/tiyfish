/**
 * 渔具配置表
 * 核心设计：装备有「拉力值」物理上限，鱼挣扎力 > 拉力 → 断竿断线
 * 自制渔具品质由绑钩小操作决定；商店渔具品质随机
 */

// 钓竿类型：品质档位决定拉力上限与耐久
export const ROD_TYPES = {
  bamboo: { name: '竹竿', desc: '砍竹烧直自制，最基础', basePull: 3, qualityRange: [0.6, 1.0] },
  joint: { name: '溪流竿', desc: '商店售卖，可收缩', basePull: 8, qualityRange: [0.8, 1.3] },
  carbon: { name: '碳素竿', desc: '高档竿，拉力强劲', basePull: 15, qualityRange: [1.0, 1.6] },
};

// 鱼线类型
export const LINE_TYPES = {
  thin: { name: '细线', basePull: 2, qualityRange: [0.6, 1.0] },
  normal: { name: '尼龙线', basePull: 6, qualityRange: [0.8, 1.3] },
  strong: { name: '大力马线', basePull: 12, qualityRange: [1.0, 1.5] },
};

// 钩子：品质由「绑钩小操作」决定
export const HOOK_QUALITY = {
  rough: { name: '粗糙', mult: 0.6, desc: '绑得松，易脱钩' },
  normal: { name: '普通', mult: 0.85, desc: '中规中矩' },
  fine: { name: '精良', mult: 1.1, desc: '绑得结实' },
  perfect: { name: '完美', mult: 1.3, desc: '大师级绑钩' },
};

/**
 * 生成一根竿（自制或购买）
 * @param {string} type 竿类型 key
 * @param {number} quality 品质系数（自制看操作，购买随机）
 */
export function makeRod(type, quality) {
  const t = ROD_TYPES[type];
  const pull = Math.round(t.basePull * quality * 10) / 10;
  return { kind: 'rod', type, name: t.name, pull, quality };
}

/** 随机品质（购买渔具时用） */
export function rollQuality(range) {
  const [lo, hi] = range;
  return Math.round((lo + Math.random() * (hi - lo)) * 100) / 100;
}

/** 判断是否断竿/断线：鱼拉力 vs 装备拉力，加随机缓冲 */
export function willBreak(fishPull, gearPull) {
  if (fishPull <= gearPull) return false;
  // 超出拉力，90% 断，留 10% 靠技巧
  return Math.random() < 0.9;
}

// 商店商品表
export const SHOP_ITEMS = [
  { id: 'rod_joint', name: '溪流竿', price: 30, type: 'rod', rodType: 'joint' },
  { id: 'rod_carbon', name: '碳素竿', price: 150, type: 'rod', rodType: 'carbon' },
  { id: 'line_normal', name: '尼龙线', price: 12, type: 'line', lineType: 'normal' },
  { id: 'line_strong', name: '大力马线', price: 60, type: 'line', lineType: 'strong' },
  { id: 'bait_earthworm', name: '蚯蚓(10条)', price: 8, type: 'bait', baitType: 'earthworm', count: 10 },
  { id: 'bait_grass', name: '草饵(10份)', price: 10, type: 'bait', baitType: 'grass', count: 10 },
  { id: 'bucket', name: '鱼护', price: 20, type: 'bucket' },
  { id: 'box', name: '钓箱', price: 100, type: 'box' },
  { id: 'net', name: '抄网', price: 45, type: 'net' },
  { id: 'holder', name: '支架', price: 25, type: 'holder' },
];
