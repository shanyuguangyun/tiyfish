/**
 * 鱼类配置表
 * 核心设计：纯随机 + 概率加权 + 装备拉力物理上限
 *
 * 关键字段：
 * - weight: 常见重量范围 [min, max]（斤）
 * - pull: 鱼挣扎时的拉力（斤力），决定需要多强的竿/线
 * - pricePerJin: 每斤价格（元）
 * - rarity: 出现权重，数字越大越常见（配合天气/饵料加权）
 * - conditions: 提高出现概率的条件 { weather: ['rain'], bait: ['earthworm'], time: ['night'] }
 */
export const FISH_TABLE = [
  // ---- 小鱼（高频常驻）----
  { id: 'crucian', name: '鲫鱼', weight: [0.2, 1.0], pull: 1, pricePerJin: 8, rarity: 100, color: '#c8b27a' },
  { id: 'minnow', name: '白条', weight: [0.05, 0.2], pull: 0.4, pricePerJin: 3, rarity: 80, color: '#dfe6e9' },
  { id: 'gudgeon', name: '趴地虎', weight: [0.05, 0.15], pull: 0.3, pricePerJin: 6, rarity: 70, color: '#b8a88a' },
  { id: 'loach', name: '泥鳅', weight: [0.05, 0.15], pull: 0.5, pricePerJin: 12, rarity: 45, color: '#8a7a5a' },
  { id: 'small_carp', name: '小鲤鱼', weight: [0.5, 2.0], pull: 2, pricePerJin: 7, rarity: 35, color: '#c9a35c' },

  // ---- 中鱼（中等概率，天气/饵料加权）----
  { id: 'carp', name: '鲤鱼', weight: [2.0, 8.0], pull: 5, pricePerJin: 7, rarity: 20, color: '#b8863a' },
  { id: 'grass_carp', name: '草鱼', weight: [2.0, 10.0], pull: 6, pricePerJin: 8, rarity: 15, color: '#8f9a6a', conditions: { bait: ['grass'] } },
  { id: 'bream', name: '鳊鱼', weight: [0.5, 2.0], pull: 1.5, pricePerJin: 10, rarity: 18, color: '#aab0a5' },
  { id: 'yellowhead', name: '黄辣丁', weight: [0.1, 0.4], pull: 0.8, pricePerJin: 15, rarity: 16, color: '#d8b048', conditions: { time: ['night'] } },

  // ---- 大鱼 / 稀有（低概率，强力挣扎）----
  { id: 'catfish', name: '鲶鱼', weight: [3.0, 15.0], pull: 9, pricePerJin: 18, rarity: 8, color: '#5a5f5a', conditions: { weather: ['rain'], time: ['night'], bait: ['earthworm'] } },
  { id: 'big_carp', name: '大鲤鱼', weight: [5.0, 20.0], pull: 10, pricePerJin: 7, rarity: 6, color: '#c0602a' },
  { id: 'black_fish', name: '黑鱼', weight: [1.0, 6.0], pull: 7, pricePerJin: 22, rarity: 5, color: '#3a4a3a', conditions: { weather: ['rain'] } },
  { id: 'mandarin', name: '鳜鱼', weight: [0.5, 3.0], pull: 4, pricePerJin: 30, rarity: 4, color: '#7a6a4a' },
  { id: 'grass_god', name: '巨草', weight: [8.0, 25.0], pull: 12, pricePerJin: 8, rarity: 2, color: '#6f7a52' },
];

/**
 * 根据权重 + 条件加权，随机抽一条鱼
 * @param {object} ctx { weather, bait, time }
 * @param {string[]} pool 可选，限定鱼种 id 列表（地图鱼池）
 */
export function rollFish(ctx = {}, pool = null) {
  let candidates = FISH_TABLE;
  if (pool && pool.length) {
    candidates = FISH_TABLE.filter((f) => pool.includes(f.id));
    if (candidates.length === 0) candidates = FISH_TABLE;
  }
  const weighted = candidates.map((f) => {
    let w = f.rarity;
    if (f.conditions) {
      const c = f.conditions;
      if (c.weather && c.weather.includes(ctx.weather)) w *= 3;
      if (c.bait && c.bait.includes(ctx.bait)) w *= 2.5;
      if (c.time && c.time.includes(ctx.time)) w *= 2.5;
    }
    return { fish: f, w };
  });
  const total = weighted.reduce((s, x) => s + x.w, 0);
  let r = Math.random() * total;
  for (const x of weighted) {
    r -= x.w;
    if (r <= 0) return x.fish;
  }
  return weighted[weighted.length - 1].fish;
}

/** 在鱼种重量范围内随机生成一条具体鱼 */
export function spawnFish(fish) {
  const [min, max] = fish.weight;
  const weight = Math.round((min + Math.random() * (max - min)) * 10) / 10;
  return {
    id: fish.id,
    name: fish.name,
    weight,
    pull: fish.pull * (0.8 + (weight / (max || 1)) * 0.6),
    pricePerJin: fish.pricePerJin,
    color: fish.color,
    get value() { return Math.round(this.weight * this.pricePerJin * 10) / 10; },
  };
}
