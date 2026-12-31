/**
 * 地图配置 - 5 张可选的钓鱼地图
 * 叙事：儿时暑假，从村里一路钓到县城，地图代表"越走越远"
 */
export const MAPS = [
  {
    id: 'bamboo',
    name: '竹林',
    desc: '村后的竹林旁，有小水沟',
    color: '#6fb84a',
    icon: '🎋',
    unlock: 0,
    fishPool: ['crucian', 'minnow', 'gudgeon', 'loach', 'small_carp'],
    bonus: 'small',
    weather: ['sunny', 'wind'],
  },
  {
    id: 'village_river',
    name: '村口河边',
    desc: '村里人洗菜钓鱼的河',
    color: '#4a9dc0',
    icon: '🌊',
    unlock: 0,
    fishPool: ['crucian', 'minnow', 'carp', 'grass_carp', 'bream', 'catfish'],
    bonus: 'normal',
    weather: ['sunny', 'rain', 'wind'],
  },
  {
    id: 'reservoir',
    name: '村镇水库',
    desc: '水很深，藏着大鱼',
    color: '#3a8ab0',
    icon: '🏞️',
    unlock: 1,  // 需要一定条件解锁
    fishPool: ['carp', 'grass_carp', 'big_carp', 'black_fish', 'catfish', 'bream'],
    bonus: 'big',
    weather: ['sunny', 'rain', 'wind'],
  },
  {
    id: 'lake',
    name: '县城大湖',
    desc: '湖面开阔，鱼种丰富',
    color: '#2a9a9a',
    icon: '🌅',
    unlock: 2,
    fishPool: ['carp', 'grass_carp', 'big_carp', 'black_fish', 'catfish', 'mandarin', 'grass_god'],
    bonus: 'big',
    weather: ['sunny', 'rain', 'wind'],
  },
  {
    id: 'river_bank',
    name: '县城江边',
    desc: '大江奔流，巨物出没',
    color: '#1a7a9a',
    icon: '🌉',
    unlock: 3,
    fishPool: ['big_carp', 'grass_god', 'black_fish', 'catfish', 'mandarin', 'grass_carp'],
    bonus: 'giant',
    weather: ['sunny', 'rain', 'wind'],
  },
];

/** 根据地图 id 获取地图 */
export function getMap(id) {
  return MAPS.find((m) => m.id === id) || MAPS[0];
}

/**
 * 判断地图是否解锁
 * 解锁条件：钓到一定数量的鱼 / 拥有一定钱（后续细化）
 */
export function isUnlocked(map, state) {
  if (map.unlock === 0) return true;
  // 简化：按累计钓鱼数解锁
  const total = state.save.records.totalCaught || 0;
  return total >= map.unlock * 3;
}

/** 解锁条件文案 */
export function unlockHint(map) {
  if (map.unlock === 0) return '免费开放';
  return `累计钓到 ${map.unlock * 3} 条鱼解锁`;
}
