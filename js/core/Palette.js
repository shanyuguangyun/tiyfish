/**
 * 美术规范 - 星露谷物语式像素田园风统一调色板
 * 所有场景绘制统一从这里取色，保证画面和谐
 */

// 主调色板（暖土色系，星露谷风）
export const PALETTE = {
  // 天空
  skyTop: '#8ec8e8',
  skyBottom: '#cfe8d8',
  // 大地
  grassLight: '#8fd06a',
  grassDark: '#6fb84a',
  grassShadow: '#5a9a3a',
  dirt: '#b8915a',
  dirtDark: '#9a7040',
  // 水面
  waterLight: '#6ab8d8',
  waterDark: '#3a8ab0',
  waterDeep: '#2a6a88',
  // 建筑
  woodLight: '#c9a35c',
  woodDark: '#a8823a',
  roofRed: '#c04838',
  roofShadow: '#983028',
  wall: '#e8d8b0',
  wallShadow: '#c0b088',
  // 植物
  bambooLight: '#4a9a4a',
  bambooDark: '#2f7a3a',
  leafLight: '#6fc060',
  // 人物
  skin: '#f2c9a0',
  shirt: '#d96b4a',
  pants: '#3a4a5a',
  hat: '#d8b060',
  // 鱼（保留鱼种自带 color）
  // UI
  uiText: '#2a1a08',
  uiTextLight: '#fff8e8',
};

// 阴影色（通用半透明黑，营造立体感）
export const SHADOW = 'rgba(40,30,10,0.25)';
