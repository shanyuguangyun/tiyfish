/**
 * 存档系统 - 用微信本地缓存持久化游戏进度
 */
const SAVE_KEY = 'fishing_save_v1';

const DEFAULT_SAVE = {
  money: 2,           // 零花钱/卖鱼所得（元），开局家里给 2 元启动资金
  stamina: 100,       // 体力 0-100
  maxStamina: 100,
  inventory: {        // 背包
    bamboo: 0,        // 竹子
    line: 0,          // 鱼线（自制线）
    bait: {},         // 饵料 { earthworm: n, grass: n }（挖到的蚯蚓也记在这里）
  },
  gear: {             // 装备
    rod: null,        // { kind,type,name,pull,quality }
    line: null,
    hook: null,       // { quality, mult }
  },
  equipped: {         // 当前使用
    rod: null,
    line: null,
    hook: null,
  },
  fishCaught: {},     // 图鉴 { fishId: { count, maxWeight } }
  bucket: [],         // 鱼桶/鱼护里装着的鱼 [{ id, name, weight, pricePerJin, color }]
  records: {          // 记录
    biggestFish: null,
    totalCaught: 0,
  },
  seenIntro: false,   // 是否看过开场
  currentMap: 'village_river', // 当前选择的地图
};

export function loadSave() {
  try {
    const raw = wx.getStorageSync(SAVE_KEY);
    if (raw) return deepMerge(DEFAULT_SAVE, raw);
  } catch (e) { /* ignore */ }
  return JSON.parse(JSON.stringify(DEFAULT_SAVE));
}

export function persistSave(save) {
  try {
    wx.setStorageSync(SAVE_KEY, save);
  } catch (e) {
    console.error('存档失败', e);
  }
}

export function resetSave() {
  try { wx.removeStorageSync(SAVE_KEY); } catch (e) { /* ignore */ }
  return loadSave();
}

function deepMerge(base, override) {
  const out = JSON.parse(JSON.stringify(base));
  for (const k in override) {
    if (override[k] && typeof override[k] === 'object' && !Array.isArray(override[k])) {
      out[k] = deepMerge(base[k] || {}, override[k]);
    } else {
      out[k] = override[k];
    }
  }
  return out;
}
