/**
 * src/utils/uniquePetRollHelper.js
 * Phân tầng xác suất khi nổ Linh Thú Độc Nhất (Tối Thượng):
 * - Ưu tiên nhóm Tối Thượng thường trước (`!isHonNguyenEligiblePet`), nhóm có thể đột phá Hồn Nguyên
 *   (Thú Nhân / Elf / Angel trong `ALL_V20_HON_NGUYEN_BY_PET`) chỉ chiếm tỉ trọng thấp (~15% mặc định)
 *   thay vì chia đều theo đầu con (~40%).
 * - Khi 1 trong 2 nhóm đã có chủ toàn bộ trên server, tự động dồn về nhóm còn lại.
 */

import { ALL_V20_HON_NGUYEN_BY_PET } from '../data/v20ExpansionCatalog.js';
import { getRuntimeConfig } from '../services/runtimeConfigService.js';

export const DEFAULT_UNIQUE_PET_HN_ELIGIBLE_CHANCE = 0.15;

export function isHonNguyenEligiblePet(petOrEntry) {
  if (!petOrEntry) return false;
  const petType = typeof petOrEntry === 'string'
    ? petOrEntry
    : (petOrEntry.pet_type || petOrEntry.meta?.pet_type || petOrEntry.id || '');
  return Boolean(petType && ALL_V20_HON_NGUYEN_BY_PET[String(petType)]);
}

export function pickWeightedUniquePet(availablePool, rng = Math.random, opts = {}) {
  if (!Array.isArray(availablePool) || availablePool.length === 0) return null;

  const hnEligible = [];
  const regularUnique = [];
  for (const item of availablePool) {
    if (isHonNguyenEligiblePet(item)) hnEligible.push(item);
    else regularUnique.push(item);
  }

  if (regularUnique.length > 0 && hnEligible.length > 0) {
    const rawCfg = opts.hnChance !== undefined
      ? opts.hnChance
      : getRuntimeConfig('gacha')?.uniquePetHnEligibleChance;
    const parsed = Number(rawCfg);
    const hnChance = Math.max(
      0,
      Math.min(1, Number.isFinite(parsed) ? parsed : DEFAULT_UNIQUE_PET_HN_ELIGIBLE_CHANCE),
    );
    const chosenSubPool = rng() < hnChance ? hnEligible : regularUnique;
    return chosenSubPool[Math.floor(rng() * chosenSubPool.length) % chosenSubPool.length];
  }

  return availablePool[Math.floor(rng() * availablePool.length) % availablePool.length];
}
