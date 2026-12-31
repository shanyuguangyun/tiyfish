/**
 * 游戏全局状态 - 单例，持有存档数据与当前场景状态
 */
import { loadSave, persistSave } from './Save.js';
import { FISH_TABLE } from '../data/Fish.js';

class GameState {
  constructor() {
    this.save = loadSave();
    this.migrate();
    this.currentScene = 'village'; // village | pond
    this.weather = 'sunny';        // sunny | rain | wind
    this.timeOfDay = 'day';        // day | dusk | night
    this.rngSeed = Date.now();
  }

  /** 旧存档兼容：蚯蚓并入饵料；鱼桶/背包数据容错，避免 NaN 污染钱数 */
  migrate() {
    const s = this.save;
    if (!s.inventory || typeof s.inventory !== 'object') s.inventory = {};
    const inv = s.inventory;
    if (!inv.bait || typeof inv.bait !== 'object') inv.bait = {};
    if (Number(inv.earthworm) > 0) {
      inv.bait.earthworm = (Number(inv.bait.earthworm) || 0) + Math.floor(Number(inv.earthworm));
    }
    delete inv.earthworm;
    for (const k of Object.keys(inv.bait)) {
      const n = Number(inv.bait[k]);
      inv.bait[k] = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
    }
    const list = Array.isArray(s.bucket) ? s.bucket : [];
    s.bucket = list.filter((f) => f && typeof f === 'object').map((f) => {
      const tpl = FISH_TABLE.find((t) => t.id === f.id);
      const w = Math.max(0, Number(f.weight) || 0);
      const p = Number(f.pricePerJin);
      return {
        id: f.id || 'unknown',
        name: f.name || (tpl ? tpl.name : '鱼'),
        weight: Math.round(w * 100) / 100,
        pricePerJin: Number.isFinite(p) && p > 0 ? p : (tpl ? tpl.pricePerJin : 10),
        color: f.color || (tpl ? tpl.color : '#b8863a'),
      };
    }).slice(0, 50);
    if (!Number.isFinite(Number(s.money))) s.money = 0;
    s.money = Math.round(Number(s.money) * 10) / 10;
    if (!Number.isFinite(Number(s.stamina))) s.stamina = 100;
    if (!Number.isFinite(Number(s.maxStamina)) || Number(s.maxStamina) <= 0) s.maxStamina = 100;
  }

  get money() { return this.save.money; }
  set money(v) { this.save.money = Math.round(v * 10) / 10; this.dirty(); }

  get stamina() { return this.save.stamina; }
  set stamina(v) {
    this.save.stamina = Math.max(0, Math.min(this.save.maxStamina, Math.round(v)));
    this.dirty();
  }
  get maxStamina() { return this.save.maxStamina || 100; }

  get currentMap() { return this.save.currentMap || 'village_river'; }
  set currentMap(v) { this.save.currentMap = v; this.dirty(); }

  addMoney(v) { this.money = this.money + v; }
  costMoney(v) { this.money = this.money - v; }

  addStamina(v) { this.stamina = this.stamina + v; }
  costStamina(v) { this.stamina = this.stamina - v; }

  addItem(key, n = 1) {
    this.save.inventory[key] = (this.save.inventory[key] || 0) + n;
    this.dirty();
  }
  hasItem(key, n = 1) { return (this.save.inventory[key] || 0) >= n; }
  removeItem(key, n = 1) {
    this.save.inventory[key] = Math.max(0, (this.save.inventory[key] || 0) - n);
    this.dirty();
  }

  addBait(type, n = 1) {
    this.save.inventory.bait[type] = (this.save.inventory.bait[type] || 0) + n;
    this.dirty();
  }
  hasBait(type) { return (this.save.inventory.bait[type] || 0) > 0; }
  useBait(type) {
    if (!this.hasBait(type)) return false;
    this.save.inventory.bait[type] -= 1;
    this.dirty();
    return true;
  }

  /* ---------- 鱼桶 / 鱼护 ---------- */
  // 容量：随身小水桶 6 条，买了鱼护 12 条，钓箱 20 条
  bucketCapacity() {
    const inv = this.save.inventory;
    if (inv.box) return 20;
    if (inv.bucket) return 12;
    return 6;
  }
  bucketCount() { return (this.save.bucket || []).length; }
  fishValue(f) {
    const w = Number(f && f.weight) || 0;
    const p = Number(f && f.pricePerJin) || 0;
    return Math.round(w * p * 10) / 10;
  }
  bucketTotalWeight() {
    const sum = (this.save.bucket || []).reduce((s, f) => s + (Number(f.weight) || 0), 0);
    return Math.round(sum * 100) / 100;
  }

  // 鱼先放进桶里活着，卖不卖、什么时候卖由玩家决定
  addToBucket(fish) {
    if (!Array.isArray(this.save.bucket)) this.save.bucket = [];
    if (this.save.bucket.length >= this.bucketCapacity()) return false;
    this.save.bucket.push({
      id: fish.id, name: fish.name, weight: fish.weight,
      pricePerJin: fish.pricePerJin, color: fish.color,
    });
    this.dirty();
    return true;
  }
  bucketTotal() {
    const list = this.save.bucket || [];
    const sum = list.reduce((s, f) => s + this.fishValue(f), 0);
    return Math.round(sum * 10) / 10;
  }
  sellBucket() {
    const count = this.bucketCount();
    const total = this.bucketTotal();
    this.save.bucket = [];
    this.money = this.money + total;
    return { count, total };
  }

  // 图鉴记录
  recordFish(fish) {
    const rec = this.save.fishCaught[fish.id] || { count: 0, maxWeight: 0 };
    rec.count += 1;
    rec.maxWeight = Math.max(rec.maxWeight, fish.weight);
    this.save.fishCaught[fish.id] = rec;
    this.save.records.totalCaught += 1;
    const big = this.save.records.biggestFish;
    if (!big || fish.weight > big.weight) {
      this.save.records.biggestFish = { name: fish.name, weight: fish.weight };
    }
    this.dirty();
  }

  dirty() { this._dirty = true; }
  persist() { if (this._dirty) { persistSave(this.save); this._dirty = false; } }
}

export const state = new GameState();
