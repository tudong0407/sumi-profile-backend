/**
 * src/data/signatureRelicBuilder.js
 * Bộ dựng chuẩn cho Hệ Thống Chuyên Vũ Cứu Cực (Ver 2.6 & Ver 2.7):
 * - Tách riêng để v26SignatureRelicsCatalog.js và v27SignatureRelicsCatalog.js dùng chung 100%, không trùng lặp logic.
 * - Hỗ trợ đầy đủ Angel Universal Relics (is_angel_universal_relic: true, off-owner 1.14x).
 */

export const SIGNATURE_STAGE_CONFIG = Object.freeze({
  1: Object.freeze({ stage: 1, label: 'Dạng 1 — Nguyên Bản Cứu Cực', shortLabel: 'Dạng 1', statMult: 1.0, awakeningCostTT: 0, awakeningCostLT: 0, requiresPetEvo: false, requiresPetHn: false }),
  2: Object.freeze({ stage: 2, label: 'Dạng 2 — Thức Tỉnh Chân Thần', shortLabel: 'Dạng 2', statMult: 1.2, awakeningCostTT: 80, awakeningCostLT: 80000, requiresPetEvo: true, requiresPetHn: false }),
  3: Object.freeze({ stage: 3, label: 'Dạng 3 — Đỉnh Cao Hồn Nguyên', shortLabel: 'Dạng 3', statMult: 1.42, awakeningCostTT: 160, awakeningCostLT: 180000, requiresPetEvo: true, requiresPetHn: true }),
});

export const SIGNATURE_REFINEMENT_CONFIG = Object.freeze({
  1: Object.freeze({ refine: 1, label: 'R1', statMult: 1.00, critBonus: 0 }),
  2: Object.freeze({ refine: 2, label: 'R2', statMult: 1.06, critBonus: 1 }),
  3: Object.freeze({ refine: 3, label: 'R3', statMult: 1.12, critBonus: 2 }),
  4: Object.freeze({ refine: 4, label: 'R4', statMult: 1.18, critBonus: 3 }),
  5: Object.freeze({ refine: 5, label: 'R5 MAX', statMult: 1.25, critBonus: 4 }),
});

export const SIGNATURE_MAX_REFINE = 5;
export const SIGNATURE_OFF_OWNER_STAT_MULT = 1.0;
export const SIGNATURE_ANGEL_OFF_OWNER_STAT_MULT = 1.14;
export const VAMPIRE_PHAP_BAO_SIG_MULT = 0.70;
export const SIGNATURE_WRONG_PET_STAT_MULT = SIGNATURE_OFF_OWNER_STAT_MULT;
export const SIGNATURE_OFF_OWNER_LABEL = '(Khác Chủ — Bậc 1)';
export const SIGNATURE_WRONG_PET_LABEL = SIGNATURE_OFF_OWNER_LABEL;
export const VAMPIRE_PHAP_BAO_DAMP_LABEL = '(Huyết Tộc — 70% Pháp Bảo Cứu Cực)';

/**
 * Damps every numeric HAX field of a Cứu Cực Pháp Bảo by exact `VAMPIRE_PHAP_BAO_SIG_MULT` (0.70×)
 * when equipped on a Vampire pet, returning a fresh cloned object (NEVER mutating catalog entries!).
 */
export function scaleVampireSignatureHax70(hax) {
  if (!hax || typeof hax !== 'object') return hax;
  const mult = VAMPIRE_PHAP_BAO_SIG_MULT;
  const out = {};
  for (const [k, v] of Object.entries(hax)) {
    if (typeof v === 'number') {
      if (
        k.endsWith('Turns')
        || k.endsWith('Interval')
        || (k.endsWith('Max') && k !== 'onDodgeAtkBuffMax')
        || k.endsWith('Stacks')
        || k === 'maxStacks'
        || k === 'maxTriggers'
        || k === 'turnCleanse'
        || k.endsWith('Threshold')
        || k === 'dodgeCapBonus'
      ) {
        out[k] = v;
      } else if (k === 'shieldDamageMult') {
        out[k] = Number((1 + (v - 1) * mult).toFixed(4));
      } else {
        out[k] = Number((v * mult).toFixed(4));
      }
    } else if (v && typeof v === 'object') {
      const sub = { ...v };
      for (const sk of ['chance', 'atkRatio', 'defPierce', 'shieldPierce', 'base', 'step', 'max', 'healPct']) {
        if (typeof sub[sk] === 'number') {
          sub[sk] = Number((sub[sk] * mult).toFixed(4));
        }
      }
      out[k] = sub;
    } else {
      out[k] = v;
    }
  }
  return out;
}

export const STAGE_HAX_FIELD_CAPS = Object.freeze({
  reflectPct: 0.65,
  dotResistPct: 0.55,
  ccResistPct: 0.85,
  startSpdStealPct: 0.32,
  absorbDmgAsShieldPct: 0.40,
  dmgDealtToShieldPct: 0.40,
  shieldExplodePct: 0.40,
  shieldBonusPct: 0.45,
  shieldMitigatePct: 0.50,
  burnOnHitPct: 0.14,
  poisonPct: 0.22,
  poisonToShieldPct: 0.60,
  turnHealPct: 0.22,
  healBonusPct: 0.50,
  lifestealPct: 0.65,
  charmPct: 0.60,
  debuffReflectChance: 0.60,
  executeChance: 0.65,
  ignoreEnemyDmgRedPct: 0.65,
  dmgRedPct: 0.65,
  trueDmgResistPct: 0.65,
  dodgePct: 0.55,
  spdLeadDodgeMaxPct: 0.55,
  dotShieldResistPct: 0.65,
  spdToHealBonusPct: 0.35,
  spdToTurnShieldPct: 1.20,
  spdAdvShockTrueDmgPct: 0.85,
  spdToCounterTrueDmgPct: 0.72,
  spdToDefPct: 0.55,
  spdToDmgRedPct: 0.24,
  spdEndTurnBurstPct: 0.72,
});

export function buildRelicBaseStats(slot, idx, isExcl) {
  const jitter = (idx % 5) * 4;
  const sov = isExcl ? 1.05 : 1.0;
  if (slot === 'weapon') {
    return {
      bonus_atk: Math.round((1120 + jitter) * sov),
      bonus_def: Math.round((310 + (idx % 4) * 10) * sov),
      bonus_spd: Math.round((400 + (idx % 3) * 12) * sov),
      bonus_hp: 0,
      bonus_crit: isExcl ? 24.0 : 20.0,
    };
  }
  if (slot === 'gem') {
    return {
      bonus_atk: Math.round((220 + (idx % 3) * 10) * sov),
      bonus_def: Math.round((1105 + jitter) * sov),
      bonus_spd: Math.round((290 + (idx % 4) * 8) * sov),
      bonus_hp: Math.round((7400 + (idx % 5) * 60) * sov),
      bonus_crit: 0.0,
    };
  }
  return {
    bonus_atk: Math.round((630 + jitter) * sov),
    bonus_def: Math.round((565 + (idx % 4) * 10) * sov),
    bonus_spd: Math.round((640 + (idx % 3) * 12) * sov),
    bonus_hp: Math.round((5800 + (idx % 5) * 60) * sov),
    bonus_crit: isExcl ? 12.0 : 10.0,
  };
}

export function scaleHaxEntryForStage(baseHax, stage, isTruTien = false, isOffOwner = false) {
  if (!baseHax || typeof baseHax !== 'object') return {};
  const mult = isOffOwner ? 1.0 : (stage >= 3 ? 1.18 : stage === 2 ? 1.09 : 1.0);
  const maxDefPierce = isOffOwner ? 0.52 : 0.58;
  const maxShieldPierce = isTruTien ? 0.75 : (isOffOwner ? 0.46 : 0.52);
  const maxReflect = isOffOwner ? 0.58 : STAGE_HAX_FIELD_CAPS.reflectPct;
  const out = {};
  for (const [k, v] of Object.entries(baseHax)) {
    if (typeof v === 'number') {
      if (
        k.endsWith('Turns')
        || k.endsWith('Interval')
        || k.endsWith('Max')
        || k.endsWith('Stacks')
        || k === 'turnCleanse'
        || k === 'lowEnemyHpThreshold'
        || k === 'emergencyThreshold'
        || k === 'dodgeCapBonus'
        || k === 'spdEndTurnExecuteThreshold'
      ) {
        out[k] = v;
      } else if (k === 'spdToAtkPct' || k === 'defToAtkPct') {
        out[k] = mult === 1.0 ? Math.min(0.65, v) : Math.min(0.65, Number((v * mult).toFixed(4)));
      } else if (k === 'defPiercePct' || k === 'critDefPiercePct' || k === 'dodgeCounterDefPierce') {
        out[k] = Math.min(maxDefPierce, Number((v * mult).toFixed(4)));
      } else if (k === 'shieldPiercePct' || k === 'critShieldPiercePct') {
        out[k] = Math.min(maxShieldPierce, Number((v * mult).toFixed(4)));
      } else if (k === 'reflectPct') {
        out[k] = Math.min(maxReflect, Number((v * mult).toFixed(4)));
      } else if (STAGE_HAX_FIELD_CAPS[k] !== undefined) {
        out[k] = Math.min(STAGE_HAX_FIELD_CAPS[k], Number((v * mult).toFixed(4)));
      } else {
        out[k] = mult === 1.0 ? v : Number((v * mult).toFixed(4));
      }
    } else if (v && typeof v === 'object') {
      out[k] = { ...v };
      if (typeof out[k].atkRatio === 'number' && mult !== 1.0) {
        out[k].atkRatio = Number((out[k].atkRatio * mult).toFixed(3));
      }
      if (typeof out[k].chance === 'number') {
        const chanceCap = k === 'ccProc' ? 0.55 : 0.60;
        out[k].chance = Math.min(chanceCap, Number((out[k].chance * mult).toFixed(3)));
      }
      if (typeof out[k].defPierce === 'number') {
        out[k].defPierce = Math.min(maxDefPierce, Number((out[k].defPierce * mult).toFixed(4)));
      }
      if (typeof out[k].shieldPierce === 'number') {
        out[k].shieldPierce = Math.min(maxShieldPierce, Number((out[k].shieldPierce * mult).toFixed(4)));
      }
    } else {
      out[k] = v;
    }
  }
  return out;
}

function fmtUltPct(val) {
  const p = Number((Number(val || 0) * 100).toFixed(1));
  return Number.isInteger(p) ? String(p) : p.toFixed(1);
}

const AURA_SCALABLE_SUBKEYS = new Set([
  'siphonDotPct',
  'healPerTurnPct',
  'shieldErodePct',
  'spdSlowPct',
  'shockDotPct',
  'judgmentDotPct',
  'defShieldPerTurnMult',
  'mistDotPct',
]);

export function buildRelicUltimateDef(itemId, slot, ownerSpec, rawUlt, stage) {
  const isS3 = stage >= 3;
  const amp = isS3 ? 1.25 : 1.0;
  const effect = {};
  for (const [k, v] of Object.entries(rawUlt || {})) {
    if (k === 'name') continue;
    if (typeof v === 'number') {
      if (k.endsWith('Turns') || k === 'addLinhMach' || k === 'stripBuffCount' || k === 'blindTurns') {
        effect[k] = isS3 && k === 'addLinhMach' ? v + 1 : v;
      } else if (k.endsWith('Chance') || k === 'defPierce' || k === 'shieldPierce') {
        effect[k] = Math.min(0.85, Number((v * (isS3 ? 1.12 : 1.0)).toFixed(3)));
      } else {
        effect[k] = Number((v * amp).toFixed(3));
      }
    } else if (v && typeof v === 'object') {
      const cloned = { ...v };
      if (isS3 && k === 'sustainedAura') {
        for (const [ak, av] of Object.entries(cloned)) {
          if (typeof av === 'number' && AURA_SCALABLE_SUBKEYS.has(ak)) {
            cloned[ak] = Number((av * amp).toFixed(4));
          }
        }
      }
      effect[k] = cloned;
    } else {
      effect[k] = v;
    }
  }
  const cd = isS3 ? 2 : 3;
  const descParts = [];
  if (effect.atkRatio) descParts.push(`Gây ${fmtUltPct(effect.atkRatio)}% ATK`);
  if (effect.trueAtkRatio) descParts.push(`+${fmtUltPct(effect.trueAtkRatio)}% ATK ST chuẩn`);
  if (effect.defPierce) descParts.push(`Xuyên ${fmtUltPct(effect.defPierce)}% DEF`);
  if (effect.shieldPierce) descParts.push(`Xuyên ${fmtUltPct(effect.shieldPierce)}% Khiên`);
  if (effect.lifestealUltPct) descParts.push(`Hút máu ${fmtUltPct(effect.lifestealUltPct)}% ST`);
  if (effect.bleedPct) descParts.push(`Xuất huyết ${fmtUltPct(effect.bleedPct)}% HP`);
  if (effect.burnPct) descParts.push(`Thiêu đốt ${fmtUltPct(effect.burnPct)}% HP`);
  if (effect.poisonPct) descParts.push(`Trúng độc ${fmtUltPct(effect.poisonPct)}% HP`);
  if (effect.freezeChance) descParts.push(`${fmtUltPct(effect.freezeChance)}% Đóng Băng`);
  if (effect.stunChance) descParts.push(`${fmtUltPct(effect.stunChance)}% Gây Choáng`);
  if (effect.blindTurns) descParts.push(`Gây Mù (${effect.blindTurns}h)`);
  if (effect.spdDebuffPct) descParts.push(`Giảm ${fmtUltPct(effect.spdDebuffPct)}% SPD địch`);
  if (effect.spdStealPct) descParts.push(`Cướp ${fmtUltPct(effect.spdStealPct)}% SPD địch`);
  if (effect.enemyDmgDebuffPct) descParts.push(`Giảm ${fmtUltPct(effect.enemyDmgDebuffPct)}% ST địch (${effect.enemyDmgDebuffTurns || 2}h)`);
  if (effect.stealAtkDefPct) descParts.push(`Đoạt ${fmtUltPct(effect.stealAtkDefPct)}% ATK & DEF địch`);
  if (effect.shieldPct) descParts.push(`Tạo khiên ${fmtUltPct(effect.shieldPct)}% HP`);
  if (effect.healPct) descParts.push(`Hồi ${fmtUltPct(effect.healPct)}% HP`);
  if (effect.dmgRedPct) descParts.push(`Giảm ${fmtUltPct(effect.dmgRedPct)}% ST nhận vào (${effect.dmgRedTurns || 2}h)`);
  if (effect.atkBuffPct) descParts.push(`+${fmtUltPct(effect.atkBuffPct)}% ATK (${effect.atkBuffTurns || 2}h)`);
  if (effect.defBuffPct) descParts.push(`+${fmtUltPct(effect.defBuffPct)}% DEF (${effect.defBuffTurns || 2}h)`);
  if (effect.spdBuffPct) descParts.push(`+${fmtUltPct(effect.spdBuffPct)}% SPD (${effect.spdBuffTurns || 2}h)`);
  if (effect.dodgeBuffPct) descParts.push(`+${fmtUltPct(effect.dodgeBuffPct)}% Né tránh (${effect.dodgeBuffTurns || 2}h)`);
  if (effect.guaranteeDodgeNextHit) descParts.push('Né 100% đòn kế tiếp');
  if (effect.trueDmgResistBuffPct) descParts.push(`+${fmtUltPct(effect.trueDmgResistBuffPct)}% Kháng ST chuẩn (${effect.trueDmgResistBuffTurns || 2}h)`);
  if (effect.shieldReflectPct) descParts.push(`Khiên phản ${fmtUltPct(effect.shieldReflectPct)}% ST (${effect.shieldReflectTurns || 2}h)`);
  if (effect.addLinhMach) descParts.push(`+${effect.addLinhMach} Linh Mạch`);
  if (effect.reflectAllDebuffs) descParts.push('Phản ngược & xóa toàn bộ debuff');
  else if (effect.cleanseAll) descParts.push('Thanh tẩy toàn bộ debuff');
  if (effect.stripBuffCount) descParts.push(`Xóa ${effect.stripBuffCount} Buff địch`);
  if (effect.sustainedAura?.label) {
    const a = effect.sustainedAura;
    const auraSub = [];
    if (a.siphonDotPct) auraSub.push(`hút ${fmtUltPct(a.siphonDotPct)}% MaxHP/h`);
    if (a.healPerTurnPct) auraSub.push(`hồi ${fmtUltPct(a.healPerTurnPct)}% HP/h`);
    if (a.defShieldPerTurnMult) auraSub.push(`khiên ${fmtUltPct(a.defShieldPerTurnMult)}% DEF/h`);
    if (a.shieldErodePct) auraSub.push(`bào ${fmtUltPct(a.shieldErodePct)}% khiên/h`);
    if (a.stripBuffPerTurn) auraSub.push(`xóa ${a.stripBuffPerTurn} buff/h`);
    if (a.spdSlowPct) auraSub.push(`-${fmtUltPct(a.spdSlowPct)}% SPD/h`);
    if (a.shockDotPct) auraSub.push(`lôi sát ${fmtUltPct(a.shockDotPct)}% HP/h`);
    if (a.judgmentDotPct) auraSub.push(`thẩm phán ${fmtUltPct(a.judgmentDotPct)}% HP/h`);
    if (a.mistDotPct) auraSub.push(`sương độc ${fmtUltPct(a.mistDotPct)}% HP/h`);
    if (a.linhMachPerTurn) auraSub.push(`+${a.linhMachPerTurn} Linh Mạch/h`);
    descParts.push(`Duy trì ${a.label} (${a.durationTurns || 3}h${auraSub.length ? `: ${auraSub.join(', ')}` : ''})`);
  }
  const summary = `${descParts.join(' • ')} (Hồi chiêu ${cd} hiệp).`;

  return {
    id: `relic_ult_${itemId}_s${isS3 ? 3 : 2}`,
    itemId,
    slot,
    ownerPetId: ownerSpec.pet,
    stage: isS3 ? 3 : 2,
    name: `${rawUlt.name}${isS3 ? ' (Hồn Nguyên)' : ''}`,
    cooldownTurns: cd,
    desc: summary,
    description: summary,
    effect,
  };
}

export function buildSignatureCatalogFromSpecs(specs = [], idxOffset = 0) {
  const relics = [];
  const equipHax = {};
  const stageHax = {};
  const offOwnerHax = {};
  const ultimates = {};
  const genesis = {};
  const byPet = {};

  specs.forEach((spec, localIdx) => {
    const idx = idxOffset + localIdx;
    const isExcl = Boolean(spec.excl);
    const isAngelUniversal = Boolean(spec.isAngel || spec.is_angel_universal_relic);
    const isV30Gen2 = Boolean(spec.isV30Gen2 || spec.generation === 2);
    const relicSlug = String(spec.relicSlug || spec.pet).trim();
    const triplet = [
      {
        slot: 'weapon',
        item_id: spec.weaponId || `sig_weapon_${relicSlug}`,
        item_name: spec.weaponName,
        hax_skill: spec.wSkill,
        hax_description: spec.wDesc,
        hax: spec.wHax,
        ult: spec.wUlt,
        gen: spec.wGen,
        axis: 'offensive',
      },
      {
        slot: 'gem',
        item_id: spec.gemId || `sig_gem_${relicSlug}`,
        item_name: spec.gemName,
        hax_skill: spec.gSkill,
        hax_description: spec.gDesc,
        hax: spec.gHax,
        ult: spec.gUlt,
        gen: spec.gGen,
        axis: 'sanctuary',
      },
      {
        slot: 'soul',
        item_id: spec.soulId || `sig_soul_${relicSlug}`,
        item_name: spec.soulName,
        hax_skill: spec.sSkill,
        hax_description: spec.sDesc,
        hax: spec.sHax,
        ult: spec.sUlt,
        gen: spec.sGen,
        axis: 'cadence',
      },
    ];

    byPet[spec.pet] = {};

    for (const r of triplet) {
      const baseStats = buildRelicBaseStats(r.slot, idx, isExcl);
      const stageAssets = Object.freeze({
        1: `assets/items/signatures/${r.item_id}_s1.webp`,
        2: `assets/items/signatures/${r.item_id}_s2.webp`,
        3: `assets/items/signatures/${r.item_id}_s3.webp`,
      });
      const ultS2 = buildRelicUltimateDef(r.item_id, r.slot, spec, r.ult, 2);
      const ultS3 = buildRelicUltimateDef(r.item_id, r.slot, spec, r.ult, 3);
      const genesisMeta = Object.freeze({
        id: `sig_gen_${r.item_id}`,
        item_id: r.item_id,
        slot: r.slot,
        axis: r.axis,
        owner_pet_id: spec.pet,
        owner_pet_name: spec.petName,
        element: spec.element,
        name: r.gen.name,
        desc: r.gen.desc,
        kind: r.gen.kind,
        params: Object.freeze({ ...r.gen }),
      });

      const itemObj = {
        item_id: r.item_id,
        item_name: r.item_name,
        item_type: r.slot,
        rarity: 'Cứu Cực',
        rarity_key: 'cuu_cuc',
        display_rarity_key: 'cuu_cuc',
        element: spec.element,
        ...baseStats,
        hax_skill: r.hax_skill,
        hax_description: r.hax_description,
        drop_rate: 0,
        is_unique: false,
        is_signature: true,
        is_angel_universal_relic: isAngelUniversal,
        ...(isV30Gen2 ? { is_v30_gen2: true, generation: 2 } : {}),
        signature_pet_type: spec.pet,
        owner_pet_id: spec.pet,
        owner_pet_name: spec.petName,
        is_exclusive_fuyumi: isExcl,
        stage_assets: stageAssets,
        file: stageAssets[1],
        signature_ult_s2: ultS2,
        signature_ult_s3: ultS3,
        signature_genesis: genesisMeta,
      };

      relics.push(itemObj);
      byPet[spec.pet][r.slot] = itemObj;
      const isTruTienSig = r.item_id === 'sig_weapon_cuu_vi_hong_ho';
      equipHax[r.item_id] = scaleHaxEntryForStage(r.hax, 1, isTruTienSig, false);
      offOwnerHax[r.item_id] = isExcl ? null : scaleHaxEntryForStage(r.hax, 1, isTruTienSig, true);
      stageHax[r.item_id] = {
        1: scaleHaxEntryForStage(r.hax, 1, isTruTienSig, false),
        2: scaleHaxEntryForStage(r.hax, 2, isTruTienSig, false),
        3: scaleHaxEntryForStage(r.hax, 3, isTruTienSig, false),
      };
      ultimates[r.item_id] = { 2: ultS2, 3: ultS3 };
      genesis[r.item_id] = genesisMeta;
    }
  });

  return { relics, equipHax, stageHax, offOwnerHax, ultimates, genesis, byPet };
}

/**
 * Bộ dựng chuẩn cho 15 Huyết Vực Cứu Cực của Tộc Vampire (5 Vampire × 3 Ô: domain / sense / realm × 3 Dạng).
 * Trả về các mảng tách riêng cho DOMAIN_CATALOG, DIVINE_SENSE_CATALOG, DIVINE_REALM_CATALOG
 * đồng thời trả về danh sách hợp nhất cho `/quaytran` (storage_table: 'user_domains').
 */
export function buildVampireSignatureDomainsFromSpecs(specs = []) {
  const domains = [];
  const senses = [];
  const realms = [];
  const allItems = [];
  const byId = {};
  const byPet = {};
  const ultimates = {};
  const genesis = {};

  for (const spec of specs || []) {
    const slug = String(spec.slug || '').trim();
    const domainId = spec.domainId || `sig_domain_${slug}`;
    const senseId = spec.senseId || `sig_sense_${slug}`;
    const realmId = spec.realmId || `sig_realm_${slug}`;

    const mkStageAssets = (id) => Object.freeze({
      1: `assets/domains/${id}_s1.webp`,
      2: `assets/domains/${id}_s2.webp`,
      3: `assets/domains/${id}_s3.webp`,
    });

    const triplet = [
      {
        kind: 'domain',
        id: domainId,
        idKey: 'domain_id',
        name: spec.domainName,
        axis: 'offensive',
        stats: spec.stage1Stats.domain,
        ult: spec.dUlt,
        gen: spec.dGen,
        extra: {
          base_energy: spec.domainConfig.base_energy,
          enemy_active_debuff_pierce: spec.domainConfig.enemy_active_debuff_pierce,
          enemy_buff_suppression: spec.domainConfig.enemy_buff_suppression,
          buffs: spec.domainConfig.buffs,
          debuffs: spec.domainConfig.debuffs,
          dao_ap: spec.domainConfig.dao_ap,
          buff_desc: spec.domainConfig.buff_desc,
          debuff_desc: spec.domainConfig.debuff_desc,
          hax_skill: spec.domainConfig.hax_skill || spec.dGen?.name || spec.domainName,
          hax_description: spec.domainConfig.hax_description || `${spec.domainConfig.buff_desc} | ${spec.domainConfig.debuff_desc}`,
        },
      },
      {
        kind: 'sense',
        id: senseId,
        idKey: 'sense_id',
        name: spec.senseName,
        axis: 'cadence',
        stats: spec.stage1Stats.sense,
        ult: spec.sUlt,
        gen: spec.sGen,
        extra: {
          bonus_energy: spec.senseConfig.bonus_energy,
          buff_boost_pct: spec.senseConfig.buff_boost_pct,
          clash_resist_chance: spec.senseConfig.clash_resist_chance,
          extra_buffs: spec.senseConfig.extra_buffs,
          desc: spec.senseConfig.desc,
          hax_skill: spec.senseConfig.hax_skill || spec.sGen?.name || spec.senseName,
          hax_description: spec.senseConfig.hax_description || spec.senseConfig.desc,
        },
      },
      {
        kind: 'realm',
        id: realmId,
        idKey: 'realm_id',
        name: spec.realmName,
        axis: 'sanctuary',
        stats: spec.stage1Stats.realm,
        ult: spec.rUlt,
        gen: spec.rGen,
        extra: {
          debuff_boost_pct: spec.realmConfig.debuff_boost_pct,
          extra_debuffs: spec.realmConfig.extra_debuffs,
          desc: spec.realmConfig.desc,
          hax_skill: spec.realmConfig.hax_skill || spec.rGen?.name || spec.realmName,
          hax_description: spec.realmConfig.hax_description || spec.realmConfig.desc,
        },
      },
    ];

    byPet[spec.pet] = {};

    for (const entry of triplet) {
      const stageAssets = mkStageAssets(entry.id);
      const ultS2 = buildRelicUltimateDef(entry.id, entry.kind, spec, entry.ult, 2);
      const ultS3 = buildRelicUltimateDef(entry.id, entry.kind, spec, entry.ult, 3);
      const genesisMeta = Object.freeze({
        id: `sig_gen_${entry.id}`,
        item_id: entry.id,
        entity_id: entry.id,
        entity_kind: entry.kind,
        slot: entry.kind,
        axis: entry.axis,
        owner_pet_id: spec.pet,
        owner_pet_name: spec.petName,
        element: spec.domainElement,
        is_signature_domain: true,
        name: entry.gen.name,
        desc: entry.gen.desc,
        kind: entry.gen.kind,
        params: Object.freeze({ ...entry.gen }),
      });

      const obj = {
        [entry.idKey]: entry.id,
        id: entry.id,
        item_id: entry.id,
        entity_id: entry.id,
        entity_kind: entry.kind,
        item_type: entry.kind,
        name: entry.name,
        item_name: entry.name,
        element: spec.domainElement,
        pet_element: spec.petElement,
        rarity: 'Cứu Cực',
        rarity_key: 'cuu_cuc',
        display_rarity_key: 'cuu_cuc',
        drop_rate: 0,
        is_unique: false,
        is_exclusive_fuyumi: false,
        is_signature: true,
        is_signature_domain: true,
        is_cuu_cuc_domain: true,
        is_vampire_domain: true,
        storage_table: 'user_domains',
        signature_pet_type: spec.pet,
        owner_pet_id: spec.pet,
        owner_pet_name: spec.petName,
        bonus_atk: Number(entry.stats.bonus_atk || 0),
        bonus_def: Number(entry.stats.bonus_def || 0),
        bonus_spd: Number(entry.stats.bonus_spd || 0),
        bonus_hp: Number(entry.stats.bonus_hp || 0),
        bonus_crit: Number(entry.stats.bonus_crit || 0),
        stage_assets: stageAssets,
        file: stageAssets[1],
        signature_ult_s2: ultS2,
        signature_ult_s3: ultS3,
        signature_genesis: genesisMeta,
        ...entry.extra,
      };

      if (entry.kind === 'domain') domains.push(obj);
      else if (entry.kind === 'sense') senses.push(obj);
      else realms.push(obj);

      allItems.push(obj);
      byId[entry.id] = obj;
      byPet[spec.pet][entry.kind] = obj;
      ultimates[entry.id] = { 2: ultS2, 3: ultS3 };
      genesis[entry.id] = genesisMeta;
    }
  }

  return { domains, senses, realms, allItems, byId, byPet, ultimates, genesis };
}
