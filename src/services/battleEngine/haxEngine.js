/**
 * src/services/battleEngine/haxEngine.js
 * Engine kích hoạt toàn bộ HAX & Nội Tại cho 151 Linh Thú, 264 Pháp Bảo Loadout và cộng hưởng Linh Vực (v1.3–v1.7).
 *
 * Nguyên tắc cốt lõi (Ver 1.7 Full-Integrity Upgrade):
 * - Stack Độc / Thiêu Đốt / Debuff chỉ số theo từng nguồn độc lập (sourceId) với trần an toàn — không ghi đè mất tác dụng món thứ 2.
 * - Miễn nhiễm Khống Chế tách bạch khỏi Debuff chỉ số (`soul_mythic_5` chỉ chặn Choáng/Đóng Băng/Mị Hoặc; `ccImmuneAll` chặn mọi CC nhưng không chặn giảm hồi máu/giảm giáp).
 * - Bất Tử tách bạch `immortalHits` (Cửu Vĩ Hồng Hồ — 3 đòn đầu) và `isImmortalTurns` (bảo vệ trọn N hiệp trước đòn đánh, DoT, Vực, Phản Đòn, Nổ Khiên, Ultimate).
 * - Hỗ trợ `fastMode: true` chạy cùng logic toán học 100% nhưng bỏ cấp phát chuỗi log cho benchmark 30M–100M trận.
 */

import {
  getCombatantV13HaxList,
  V13_PET_HAX,
  DEF_PIERCE_TIER_CAPS,
  SHIELD_PIERCE_TIER_CAPS,
  REFLECT_TIER_CAPS,
  resolveV13EntryPierceTier,
  getV13EntryPierceCap,
  getV13EntryReflectCap,
} from './v13HaxRegistry.js';
import { V26_SIGNATURE_BY_ID, isSignatureRelicOffOwner } from '../../data/v26SignatureRelicsCatalog.js';
import { isVampirePetType, V30_VAMPIRE_MODE_SHOCK_MULT_BY_PET } from '../../data/v30VampireCatalog.js';
import { computePhapTuongEffects, resolvePetLinhNguyenTierKey } from '../../data/v26PhapTuongCatalog.js';

export {
  DEF_PIERCE_TIER_CAPS,
  SHIELD_PIERCE_TIER_CAPS,
  REFLECT_TIER_CAPS,
  resolveV13EntryPierceTier,
  getV13EntryPierceCap,
  getV13EntryReflectCap,
};

export function clampSubStrikeDefPierce(val, entry, actor = null) {
  const raw = Math.max(0, Number(val) || 0);
  if (raw <= 0) return 0;
  return Math.min(raw, getV13EntryPierceCap(entry, actor, 'def'));
}

export function clampSubStrikeShieldPierce(val, entry, actor = null) {
  const raw = Math.max(0, Number(val) || 0);
  if (raw <= 0) return 0;
  return Math.min(raw, getV13EntryPierceCap(entry, actor, 'shield'));
}
import {
  getTierRank,
  isLaw2Superior,
  getLaw2OffensiveSuppression,
  guardGenesisIncomingHpChange,
  applyGenesisCodexChannelCheck,
  triggerGenesisTurnStart,
  triggerGenesisPreAttack,
  triggerGenesisReceiveDamage,
  triggerGenesisPostDamage,
  triggerGenesisFatalCheck,
  onGenesisHealApplied,
  onGenesisShieldGained,
  onGenesisCleanseApplied,
  onGenesisDodgeSuccess,
  getGenesisDodgeBonus,
  getGenesisAntiPierceCut,
  checkGenesisCleanseTrap,
  checkGenesisSakuraSeal,
  isLaw2ImmortalitySuppressed,
} from './genesisEngine.js';

const MAX_STACKED_POISON_PCT = 0.22;
const MAX_STACKED_BURN_PCT = 0.24;

const DEBUFF_BUCKET_CFG = {
  atk: { pctKey: 'atkDebuffPct', turnsKey: 'atkDebuffTurns', cap: 0.65 },
  def: { pctKey: 'defDebuffPct', turnsKey: 'defDebuffTurns', cap: 0.75 },
  spd: { pctKey: 'spdDebuffPct', turnsKey: 'spdDebuffTurns', cap: 0.75 },
  healRed: { pctKey: 'healReductionPct', turnsKey: 'healReductionTurns', cap: 0.85 },
  enemyDmg: { pctKey: 'enemyDmgDebuffPct', turnsKey: 'enemyDmgDebuffTurns', cap: 0.50 },
  enemyAcc: { pctKey: 'enemyAccDebuffPct', turnsKey: 'enemyAccDebuffTurns', cap: 0.45 },
};

const BASIC_CC_KINDS = new Set(['cc', 'freeze', 'stun', 'sleep']);
const SOUL_MYTHIC_5_KINDS = new Set(['cc', 'freeze', 'stun', 'sleep', 'charm']);

const DEBUFF_BUCKETS = ['atk', 'def', 'spd', 'healRed', 'enemyDmg', 'enemyAcc'];

export function hasPet(combatant, petType) {
  if (!combatant || combatant.state?.haxLockedTurns > 0) return false;
  const pt = combatant.petType;
  if (!pt) return false;
  if (pt === petType) return true;
  return pt.toLowerCase() === String(petType).toLowerCase();
}

function isExclusiveFuyumiRelicBlocked(piece, petType) {
  if (!piece?.item_id) return false;
  const meta = V26_SIGNATURE_BY_ID[piece.item_id];
  if (!meta?.is_exclusive_fuyumi) return false;
  const pt = String(petType || '').trim();
  return Boolean(!pt || piece.signature_off_owner || piece.signature_dormant || isSignatureRelicOffOwner(piece.item_id, pt));
}

export function hasItem(combatant, itemId) {
  if (!combatant || combatant.state?.haxLockedTurns > 0) return false;
  const eq = combatant.equipment;
  if (!eq) return false;
  const pt = String(combatant.petType || combatant.pet?.pet_type || '').trim();
  const tgt = String(itemId).toLowerCase();
  const matchesActive = (piece) => {
    if (!piece?.item_id) return false;
    if (piece.item_id !== itemId && piece.item_id.toLowerCase() !== tgt) return false;
    if (isExclusiveFuyumiRelicBlocked(piece, pt)) return false;
    if (piece.signature_dormant === true) return false;
    return true;
  };
  return matchesActive(eq.weapon) || matchesActive(eq.gem) || matchesActive(eq.soul);
}

export function hasTruTienWeapon(combatant) {
  if (!combatant || combatant.state?.haxLockedTurns > 0) return false;
  if (hasItem(combatant, 'weapon_mythic_1')) return true;
  const pt = String(combatant.petType || combatant.pet?.pet_type || '').trim();
  if (pt !== 'cuu_vi_hong_ho') return false;
  const w = combatant.equipment?.weapon;
  return Boolean(w?.item_id === 'sig_weapon_cuu_vi_hong_ho' && !w.signature_off_owner && !w.signature_dormant);
}

export function hasFirstStrikePriority(combatant) {
  if (!combatant || combatant.state?.haxLockedTurns > 0) return false;
  if (hasPet(combatant, 'loi_dinh_kim_ho') || hasHax(combatant, 'lôi quang tốc') || hasHax(combatant, 'loi quang toc')) return true;
  const pt = String(combatant.petType || combatant.pet?.pet_type || '').trim();
  if (pt && V13_PET_HAX[pt]?.firstStrike) return true;
  const list = getActiveV13List(combatant);
  for (let i = 0; i < list.length; i += 1) {
    const e = list[i];
    if (!e?.firstStrike) continue;
    if (e._slot === 'pet' || !e._isOffOwner) return true;
  }
  return false;
}

export function getPhapTuongMods(combatant) {
  if (!combatant || combatant.state?.haxLockedTurns > 0) return {};
  if (combatant.phapTuongEffects && typeof combatant.phapTuongEffects === 'object') {
    return combatant.phapTuongEffects.mods || {};
  }
  const rawPt = combatant.phapTuong || combatant.phap_tuong || combatant.pet?.phap_tuong || null;
  if (!rawPt) return {};
  const computed = computePhapTuongEffects({
    ...rawPt,
    element: rawPt.element || combatant.element || combatant.pet?.element,
    tier_key: rawPt.tier_key || resolvePetLinhNguyenTierKey({
      ...(combatant.pet || {}),
      rarity_key: combatant.petRarityKey || combatant.pet?.rarity_key,
      is_evolved: combatant.isEvolved,
      is_hon_nguyen: combatant.isHonNguyen,
    }),
  });
  combatant.phapTuongEffects = computed;
  return computed.mods || {};
}

function getActiveV13List(combatant) {
  if (!combatant || combatant.state?.haxLockedTurns > 0) return [];
  return getCombatantV13HaxList(combatant);
}

function sumV13Prop(list, prop) {
  let sum = 0;
  for (let i = 0; i < list.length; i += 1) {
    const v = list[i][prop];
    if (typeof v === 'number') sum += v;
  }
  return sum;
}

function maxV13Prop(list, prop) {
  let best = 0;
  for (let i = 0; i < list.length; i += 1) {
    const v = list[i][prop];
    if (typeof v === 'number' && v > best) best = v;
  }
  return best;
}

function combineIndepProbV13(list, prop) {
  let missProd = 1;
  let any = false;
  for (let i = 0; i < list.length; i += 1) {
    const v = list[i][prop];
    if (typeof v === 'number' && v > 0) {
      any = true;
      missProd *= Math.max(0, 1 - v);
    }
  }
  return any ? (1 - missProd) : 0;
}

function getDomainOwnBuffs(combatant) {
  return combatant?.domainRuntime?.own?.buffs || {};
}

function getDomainIncomingDebuffs(combatant) {
  return combatant?.domainRuntime?.incomingDebuffs || {};
}

export function getHaxProcMultiplier(combatant) {
  const ownBoost = Number(getDomainOwnBuffs(combatant).haxProcBonusPct || 0)
    + Number(combatant?.state?.genesis?.haxProcBonus || 0);
  const enemyFail = Number(getDomainIncomingDebuffs(combatant).haxFailPct || 0)
    + Number(combatant?.state?.genesis?.haxProcPenalty || 0);
  return Math.max(0.25, (1 + ownBoost) * Math.max(0.25, 1 - enemyFail));
}

export function isCombatantImmortal(combatant) {
  const st = combatant?.state;
  if (!st) return false;
  if ((st.antiImmortalityTurns || 0) > 0) return false;
  return (st.isImmortalTurns || 0) > 0 || (st.immortalHits || 0) > 0;
}

export function tickEndOfTurnImmortality(combatant, turnNumber = 1) {
  const st = combatant?.state;
  if (!st || (st.isImmortalTurns || 0) <= 0) return;
  const grantedAt = st.immortalGrantedTurn ?? -1;
  if (turnNumber > grantedAt) {
    st.isImmortalTurns = Math.max(0, st.isImmortalTurns - 1);
  }
}

export function tickEndOfTurnAntiEffects(combatant) {
  const st = combatant?.state;
  if (!st) return;
  if ((st.antiImmortalityTurns || 0) > 0) {
    st.antiImmortalityTurns = Math.max(0, st.antiImmortalityTurns - 1);
  }
  if ((st.antiShieldTurns || 0) > 0) {
    st.antiShieldTurns = Math.max(0, st.antiShieldTurns - 1);
  }
}

export function combinePierceSources(sources = [], maxCap = DEF_PIERCE_TIER_CAPS.combined) {
  if (!Array.isArray(sources) || sources.length === 0) return 0;
  let remain = 1;
  let any = false;
  for (let i = 0; i < sources.length; i += 1) {
    const p = Math.min(1, Math.max(0, Number(sources[i]) || 0));
    if (p > 0) {
      any = true;
      remain *= (1 - p);
    }
  }
  if (!any) return 0;
  const combined = 1 - remain;
  return Math.min(Math.max(0, Number(maxCap) || 0), combined);
}

export function computeEffectiveDefPiercePct(actor, opts = {}) {
  const {
    elemData = null,
    genDefPiercePct = 0,
    forcedDefPiercePct = 0,
    isCrit = false,
    includeActorPassives = true,
    targetAntiPierceCut = 0,
    fastMode = false,
  } = opts || {};

  const factors = [];
  const notes = fastMode ? null : [];
  const actorDomOwn = getDomainOwnBuffs(actor);
  let hasV13DefPierce = false;

  if (includeActorPassives && actor) {
    const actorV13 = getActiveV13List(actor);
    for (let i = 0; i < actorV13.length; i += 1) {
      const entry = actorV13[i];
      const itemCap = getV13EntryPierceCap(entry, actor, 'def');
      const dp = Number(entry.defPiercePct || 0);
      if (dp > 0) {
        factors.push(Math.min(itemCap, dp));
        hasV13DefPierce = true;
      }
      if (isCrit && Number(entry.critDefPiercePct || 0) > 0) {
        factors.push(Math.min(itemCap, Number(entry.critDefPiercePct)));
        hasV13DefPierce = true;
      }
    }

    const petCap = getV13EntryPierceCap({ id: actor.petType, _slot: 'pet' }, actor, 'def');
    if (hasPet(actor, 'thai_duong_kim_o')) {
      const v = Math.min(petCap, 0.45);
      factors.push(v);
      if (notes) notes.push(`Xuyên ${Math.round(v * 100)}% DEF`);
    } else if (hasPet(actor, 'hoa_diem_ho')) {
      const v = Math.min(petCap, 0.45);
      factors.push(v);
      if (notes) notes.push(`Thiêu Hồn Xuyên ${Math.round(v * 100)}% DEF`);
    } else if (hasPet(actor, 'bach_kim_ho_tu')) {
      const v = Math.min(petCap, 0.35);
      factors.push(v);
      if (notes) notes.push(`Phá Giáp Trảm Xuyên ${Math.round(v * 100)}% DEF`);
    }

    const wCap = getV13EntryPierceCap({ id: actor?.equipment?.weapon?.item_id || '', _slot: 'weapon' }, actor, 'def');
    if (hasItem(actor, 'weapon_mythic_4')) {
      const v = Math.min(wCap, 0.45);
      factors.push(v);
      if (notes) notes.push(`Phần Thiên Xuyên ${Math.round(v * 100)}% DEF`);
    } else if (hasItem(actor, 'weapon_epic_4')) {
      const v = Math.min(wCap, 0.30);
      factors.push(v);
      if (notes) notes.push(`Trảm Tiên Xuyên ${Math.round(v * 100)}% DEF`);
    } else if (hasItem(actor, 'weapon_rare_6')) {
      const v = Math.min(wCap, 0.18);
      factors.push(v);
      if (notes) notes.push(`Trảm Mã Xuyên ${Math.round(v * 100)}% DEF`);
    } else if (hasItem(actor, 'weapon_common_4')) {
      factors.push(Math.min(wCap, 0.10));
    }

    if (isCrit && hasPet(actor, 'tu_kim_bach_trach')) {
      const v = Math.min(petCap, 0.45);
      factors.push(v);
      if (notes) notes.push(`Thiên Cơ Crit Xuyên ${Math.round(v * 100)}% DEF`);
    }

    const bossDefPierce = Number(actor.bossConfig?.defPiercePct || 0);
    if (bossDefPierce > 0) {
      const v = Math.min(DEF_PIERCE_TIER_CAPS.combined, bossDefPierce);
      factors.push(v);
      if (notes) notes.push(`Boss Xuyên ${Math.round(v * 100)}% DEF`);
    }

    const setDefPierce = Number(actor?.setBonus?.defPiercePct || 0) / 100;
    if (setDefPierce > 0) {
      factors.push(Math.min(DEF_PIERCE_TIER_CAPS.combined, setDefPierce));
    }

    const sigSetDefPierce = Number(actor?.signatureSetBonus?.defPiercePct || 0) / 100;
    if (sigSetDefPierce > 0) {
      factors.push(Math.min(DEF_PIERCE_TIER_CAPS.combined, sigSetDefPierce));
    }
  }

  const domDefPierce = Number(actorDomOwn.defPiercePct || 0);
  if (domDefPierce > 0) {
    const ownDom = actor?.domainRuntime?.own;
    const domDefCap = ownDom?.isExclusiveFuyumi
      ? 0.60
      : (ownDom?.isCuuCucDomain ? 0.55 : (ownDom?.isV30PlusDomain ? 0.52 : DEF_PIERCE_TIER_CAPS.standard));
    factors.push(Math.min(domDefCap, domDefPierce));
  }

  const forcedDp = Math.max(0, Number(forcedDefPiercePct || 0));
  if (forcedDp > 0) {
    factors.push(Math.min(1.0, forcedDp));
  }

  const elemDefPierce = Math.max(0, Number(elemData?.defPiercePct || 0));
  if (elemDefPierce > 0) {
    factors.push(Math.min(1.0, elemDefPierce));
  }

  // Guard 4 Pre-Cap Routing: Kim b1 (defPierceScalePct) & Hỗn Độn b1 (primordialPierceScalePct) scale existing DEF pierce BEFORE 72% cap!
  const actorPtMods = includeActorPassives ? getPhapTuongMods(actor) : {};
  const ptDefPierceAmp = Number(actorPtMods.defPierceScalePct || 0) + Number(actorPtMods.primordialPierceScalePct || 0);
  const scaledFactors = ptDefPierceAmp > 0
    ? factors.map((f) => Math.min(DEF_PIERCE_TIER_CAPS.combined, f * (1 + ptDefPierceAmp)))
    : factors;

  let effDefPierce = combinePierceSources(scaledFactors, DEF_PIERCE_TIER_CAPS.combined);
  if (elemDefPierce > 0) {
    effDefPierce = Math.max(effDefPierce, Math.min(DEF_PIERCE_TIER_CAPS.combined, elemDefPierce));
  }

  const genDp = Math.max(0, Number(genDefPiercePct || 0));
  if (genDp > 0) {
    effDefPierce = Math.max(effDefPierce, Math.min(1.0, genDp));
  }

  const antiCut = Math.max(0, Math.min(1, Number(targetAntiPierceCut || 0)));
  if (antiCut > 0) {
    effDefPierce = Math.max(0, effDefPierce * (1 - antiCut));
  }

  if (notes && hasV13DefPierce && effDefPierce > 0) {
    notes.unshift(`Xuyên ${Math.round(effDefPierce * 100)}% DEF`);
  }

  return { defPiercePct: effDefPierce, notes: notes || [] };
}

export function computeEffectiveShieldPiercePct(actor, target = null, opts = {}) {
  const {
    genShieldPiercePct = 0,
    forcedShieldPiercePct = 0,
    isCrit = false,
    includeActorPassives = true,
    targetAntiPierceCut = 0,
  } = opts || {};

  const factors = [];
  const actorDomOwn = getDomainOwnBuffs(actor);

  if (includeActorPassives && actor) {
    const actorV13 = getActiveV13List(actor);
    for (let i = 0; i < actorV13.length; i += 1) {
      const entry = actorV13[i];
      const perItemCap = getV13EntryPierceCap(entry, actor, 'shield');
      const sp = Number(entry.shieldPiercePct || 0);
      if (sp > 0) factors.push(Math.min(perItemCap, sp));
      if (isCrit && Number(entry.critShieldPiercePct || 0) > 0) {
        factors.push(Math.min(perItemCap, Number(entry.critShieldPiercePct)));
      }
    }
    if (Number(actor.bossConfig?.shieldPiercePct || 0) > 0) {
      factors.push(Math.min(SHIELD_PIERCE_TIER_CAPS.standard, Number(actor.bossConfig.shieldPiercePct)));
    }
    if (hasItem(actor, 'weapon_epic_5')) {
      factors.push(0.25);
    }
    if (actor.state?.vampModeShock === true && (!target || !isLaw2Superior(target, actor, opts))) {
      factors.push(0.22);
    }
  }

  if (Number(actorDomOwn.shieldPiercePct || 0) > 0) {
    const ownDom = actor?.domainRuntime?.own;
    const domShieldCap = ownDom?.isExclusiveFuyumi
      ? 0.60
      : (ownDom?.isCuuCucDomain ? 0.52 : (ownDom?.isV30PlusDomain ? 0.48 : SHIELD_PIERCE_TIER_CAPS.standard));
    factors.push(Math.min(domShieldCap, Number(actorDomOwn.shieldPiercePct)));
  }
  if (Number(forcedShieldPiercePct || 0) > 0) {
    factors.push(Math.min(SHIELD_PIERCE_TIER_CAPS.combined, Number(forcedShieldPiercePct)));
  }

  // Guard 4 Pre-Cap Routing: Hỏa b2 (shieldMeltScalePct) & Hỗn Độn b1 (primordialPierceScalePct) scale existing Shield Pierce BEFORE 65% cap (Tru Tiên 75%)!
  const actorPtMods = includeActorPassives ? getPhapTuongMods(actor) : {};
  const ptShieldPierceAmp = Number(actorPtMods.shieldMeltScalePct || 0) + Number(actorPtMods.primordialPierceScalePct || 0);
  const scaledFactors = ptShieldPierceAmp > 0
    ? factors.map((f) => Math.min(SHIELD_PIERCE_TIER_CAPS.combined, f * (1 + ptShieldPierceAmp)))
    : factors;

  let shieldPiercePct = combinePierceSources(scaledFactors, SHIELD_PIERCE_TIER_CAPS.combined);

  const genSp = Math.max(0, Number(genShieldPiercePct || 0));
  if (genSp > 0) {
    shieldPiercePct = Math.max(shieldPiercePct, Math.min(1.0, genSp));
  }

  const truTienActive = Boolean((target?.state?.antiShieldTurns || 0) > 0 && hasTruTienWeapon(actor));
  if (truTienActive) {
    shieldPiercePct = Math.max(shieldPiercePct, SHIELD_PIERCE_TIER_CAPS.truTienActive);
  }

  const antiCut = Math.max(0, Math.min(1, Number(targetAntiPierceCut || 0)));
  if (antiCut > 0) {
    shieldPiercePct = Math.max(0, shieldPiercePct * (1 - antiCut));
  }

  return { shieldPiercePct, truTienActive };
}

export function getTrueDamageResistPct(combatant, attacker = null, turnNumber = 1, opts = {}) {
  if (!combatant) return 0;
  if (combatant.state?.genesis?.antiTrueResistSuppressed) return 0;
  if (attacker && getLaw2OffensiveSuppression(attacker, combatant, turnNumber, opts).ignoreTrueDmgResist) {
    return 0;
  }
  const v13TrueRes = sumV13Prop(getActiveV13List(combatant), 'trueDmgResistPct');
  const domTrueRes = Number(getDomainOwnBuffs(combatant).trueDmgResistPct || 0);
  const bossTrueRes = Number(combatant.bossConfig?.trueDamageResistPct || 0);
  const ultTrueRes = combatant.state?.ultTrueDmgResistTurns > 0 ? Number(combatant.state.ultTrueDmgResistPct || 0) : 0;
  const genTrueRes = Number(combatant.state?.genesis?.trueDmgResistBonus || 0);
  // Ver 2.5/2.6 Guard 4 Pre-Cap Routing: Thổ b3 (maxHpTrueResScalePct) & Quang b1 (debuffWardScalePct) scale passive true-dmg resist BEFORE 0.75 hard cap!
  const targetPtMods = getPhapTuongMods(combatant);
  const ptTrueResAmp = Number(targetPtMods.maxHpTrueResScalePct || 0) + Number(targetPtMods.debuffWardScalePct || 0);
  const rawPassiveTrueRes = (v13TrueRes + domTrueRes + bossTrueRes) * (1 + ptTrueResAmp);
  const passiveTrueRes = Math.min(0.75, Number.isFinite(rawPassiveTrueRes) ? rawPassiveTrueRes : 0);
  const rank = getTierRank(combatant);
  if (rank >= 6 && genTrueRes > 0.75) {
    return Math.min(1.0, Math.max(passiveTrueRes, genTrueRes));
  }
  const cap = rank >= 5 ? 0.75 : 0.65;
  return Math.min(cap, passiveTrueRes + ultTrueRes + genTrueRes);
}

export function getEffectiveCombatSpd(combatant) {
  if (!combatant) return 0;
  const slow = Math.min(0.75, Math.max(0, Number(combatant.state?.spdDebuffPct || 0)));
  const boost = Math.max(0, Number(combatant.state?.earlySpdBonusPct || 0));
  let eff = Math.round(Number(combatant.spd || 0) * (1 - slow) * (1 + boost));
  if (hasItem(combatant, 'soul_rare_1')) eff = Math.round(eff * 1.15);
  return Math.max(1, eff);
}

function ensureDebuffBuckets(st) {
  if (!st.debuffSources) {
    st.debuffSources = { atk: {}, def: {}, spd: {}, healRed: {}, enemyDmg: {}, enemyAcc: {} };
  }
  return st.debuffSources;
}

function syncDebuffBucket(target, bucket) {
  const st = target?.state;
  const cfg = DEBUFF_BUCKET_CFG[bucket];
  if (!st || !cfg) return;
  const map = ensureDebuffBuckets(st)[bucket] || {};
  let totalPct = 0;
  let maxTurns = 0;
  for (const key of Object.keys(map)) {
    const entry = map[key];
    if (!entry || entry.turns <= 0 || entry.pct <= 0) {
      delete map[key];
      continue;
    }
    totalPct += entry.pct;
    if (entry.turns > maxTurns) maxTurns = entry.turns;
  }
  st[cfg.pctKey] = Math.min(cfg.cap, totalPct);
  st[cfg.turnsKey] = maxTurns;
  if (bucket === 'def') {
    st.defDebuffTotalPct = st[cfg.pctKey];
  }
}

export function applyDebuffSource(target, bucket, sourceId, pct, turns = 2, opts = {}) {
  const st = target?.state;
  const cfg = DEBUFF_BUCKET_CFG[bucket];
  if (!st || !cfg || pct <= 0 || turns <= 0) return false;
  const map = ensureDebuffBuckets(st)[bucket];
  const prev = map[sourceId];
  const nextPct = opts.additiveOnSame
    ? Math.min(opts.maxSame || cfg.cap, (prev?.pct || 0) + pct)
    : Math.max(prev?.pct || 0, pct);
  const nextTurns = Math.max(prev?.turns || 0, turns);
  map[sourceId] = { pct: nextPct, turns: nextTurns };
  syncDebuffBucket(target, bucket);
  return true;
}

function tickDebuffBuckets(actor) {
  const st = actor?.state;
  if (!st) return;
  const buckets = st.debuffSources;
  for (let i = 0; i < DEBUFF_BUCKETS.length; i += 1) {
    const bucket = DEBUFF_BUCKETS[i];
    const cfg = DEBUFF_BUCKET_CFG[bucket];
    if ((st[cfg.turnsKey] || 0) <= 0) continue;
    const map = buckets?.[bucket];
    let hadKeys = false;
    if (map) {
      for (const k in map) {
        hadKeys = true;
        map[k].turns -= 1;
        if (map[k].turns <= 0) delete map[k];
      }
    }
    if (hadKeys) {
      syncDebuffBucket(actor, bucket);
    } else {
      st[cfg.turnsKey] -= 1;
      if (st[cfg.turnsKey] <= 0) {
        st[cfg.turnsKey] = 0;
        st[cfg.pctKey] = 0;
        if (bucket === 'def') st.defDebuffTotalPct = 0;
      }
    }
  }
}

export function syncPoisonState(target, turnNumber = 1) {
  const st = target?.state;
  if (!st) return;
  const map = st.poisonSources || {};
  const keys = Object.keys(map);
  if (keys.length === 0) return;

  let total = 0;
  let maxFiniteTurns = 0;
  let scalingRef = null;
  let anyIgnoreShield = false;
  for (const k of keys) {
    const src = map[k];
    if (!src) { delete map[k]; continue; }
    let effPct = Number(src.pct || 0);
    if (src.scaling) {
      scalingRef = src.scaling;
      effPct = Math.min(src.scaling.max, src.scaling.base + Math.max(0, turnNumber - 1) * src.scaling.step);
      src.pct = effPct;
    }
    total += effPct;
    if (src.ignoresShield !== false) anyIgnoreShield = true;
    if (Number.isFinite(src.turns) && src.turns > maxFiniteTurns) {
      maxFiniteTurns = src.turns;
    }
  }
  const capped = Math.min(MAX_STACKED_POISON_PCT, total);
  st.poisonActive = capped > 0;
  st.poisonPct = capped;
  st.poisonTurns = maxFiniteTurns;
  st.poisonScaling = scalingRef;
  st.poisonIgnoresShield = anyIgnoreShield;
}

export function applyPoisonSource(target, sourceId, { pct = 0, scaling = null, turns = null, ignoresShield = true, label = '' } = {}) {
  const st = target?.state;
  if (!st || getDotResistance(target) >= 1) return false;
  const basePct = scaling ? Number(scaling.base || 0) : Number(pct || 0);
  if (basePct <= 0) return false;
  if (!st.poisonSources) st.poisonSources = {};
  const prev = st.poisonSources[sourceId];
  const mergedTurns = (turns === null || turns === undefined || prev?.turns === null)
    ? null
    : Math.max(Number(prev?.turns || 0), Number(turns));
  const resolvedIgnores = prev ? Boolean(prev.ignoresShield || ignoresShield) : Boolean(ignoresShield);
  st.poisonSources[sourceId] = {
    pct: Math.max(Number(prev?.pct || 0), basePct),
    scaling: scaling || prev?.scaling || null,
    turns: mergedTurns,
    ignoresShield: resolvedIgnores,
    label: label || prev?.label || sourceId,
  };
  syncPoisonState(target, 1);
  return true;
}

export function syncBurnState(target) {
  const st = target?.state;
  if (!st) return;
  const map = st.burnSources || {};
  const keys = Object.keys(map);
  if (keys.length === 0) {
    st.burnTurns = 0;
    st.burnPct = 0;
    st.burnMode = null;
    st.burnIgnoresShield = false;
    return;
  }
  let totalPct = 0;
  let maxTurns = 0;
  let allCurrent = true;
  let anyIgnoreShield = false;
  for (const k of keys) {
    const src = map[k];
    if (!src || src.turns <= 0 || src.pct <= 0) {
      delete map[k];
      continue;
    }
    totalPct += src.pct;
    if (src.turns > maxTurns) maxTurns = src.turns;
    if (src.mode !== 'current') allCurrent = false;
    if (src.ignoresShield) anyIgnoreShield = true;
  }
  st.burnTurns = maxTurns;
  st.burnPct = Math.min(MAX_STACKED_BURN_PCT, totalPct);
  st.burnMode = maxTurns > 0 ? (allCurrent ? 'current' : 'max') : null;
  st.burnIgnoresShield = anyIgnoreShield;
}

export function applyBurnSource(target, sourceId, { pct = 0, turns = 2, mode = 'max', ignoresShield = false, label = '' } = {}) {
  const st = target?.state;
  if (!st || pct <= 0 || turns <= 0 || getDotResistance(target) >= 1) return false;
  if (!st.burnSources) st.burnSources = {};
  const prev = st.burnSources[sourceId];
  st.burnSources[sourceId] = {
    pct: Math.max(Number(prev?.pct || 0), Number(pct)),
    turns: Math.max(Number(prev?.turns || 0), Number(turns)),
    mode: mode || prev?.mode || 'max',
    ignoresShield: Boolean(ignoresShield || prev?.ignoresShield),
    label: label || prev?.label || sourceId,
  };
  syncBurnState(target);
  return true;
}

export function cleanseCombatantDebuffs(combatant, maxCount = 1, turnNumber = null) {
  const st = combatant?.state;
  if (!st || maxCount <= 0) return [];
  if (checkGenesisCleanseTrap(combatant)) return [];
  const cleansed = [];
  const tryClear = (cond, label, fn) => {
    if (cleansed.length >= maxCount || !cond) return;
    fn();
    cleansed.push(label);
  };
  const buckets = st.debuffSources;
  tryClear(Boolean(st.isStunned), 'Choáng', () => { st.isStunned = false; });
  tryClear((st.blindTurns || 0) > 0, 'Mù', () => { st.blindTurns = 0; });
  tryClear(
    Boolean(st.poisonActive && (st.poisonPct > 0 || st.poisonScaling || (st.poisonSources && Object.keys(st.poisonSources).length > 0))),
    'Trúng Độc',
    () => {
      st.poisonActive = false;
      st.poisonPct = 0;
      st.poisonScaling = null;
      st.poisonTurns = 0;
      st.poisonSources = {};
    },
  );
  tryClear(
    (st.burnTurns || 0) > 0 || (st.burnSources && Object.keys(st.burnSources).length > 0),
    'Thiêu Đốt',
    () => {
      st.burnTurns = 0;
      st.burnPct = 0;
      st.burnMode = null;
      st.burnIgnoresShield = false;
      st.burnSources = {};
    },
  );
  tryClear((st.healReductionTurns || 0) > 0, 'Giảm Hồi Máu', () => {
    st.healReductionTurns = 0;
    st.healReductionPct = 0;
    if (buckets) buckets.healRed = {};
  });
  tryClear((st.atkDebuffTurns || 0) > 0, 'Giảm ATK', () => {
    st.atkDebuffTurns = 0;
    st.atkDebuffPct = 0;
    if (buckets) buckets.atk = {};
  });
  tryClear((st.defDebuffTurns || 0) > 0, 'Phá Giáp', () => {
    st.defDebuffTurns = 0;
    st.defDebuffPct = 0;
    st.defDebuffTotalPct = 0;
    if (buckets) buckets.def = {};
  });
  tryClear((st.spdDebuffTurns || 0) > 0, 'Giảm SPD', () => {
    st.spdDebuffTurns = 0;
    st.spdDebuffPct = 0;
    if (buckets) buckets.spd = {};
  });
  tryClear((st.enemyDmgDebuffTurns || 0) > 0, 'Giảm ST', () => {
    st.enemyDmgDebuffTurns = 0;
    st.enemyDmgDebuffPct = 0;
    if (buckets) buckets.enemyDmg = {};
  });
  tryClear((st.enemyAccDebuffTurns || 0) > 0, 'Giảm Chính Xác', () => {
    st.enemyAccDebuffTurns = 0;
    st.enemyAccDebuffPct = 0;
    if (buckets) buckets.enemyAcc = {};
  });

  if (cleansed.length > 0 && st.ultimate?.active) {
    st.ultimate.cleanses = (st.ultimate.cleanses || 0) + cleansed.length;
  }
  if (cleansed.length > 0) {
    if (cleansed.some((c) => c.includes('Độc') || c.includes('Thiêu Đốt'))) {
      st.cleanseDotWardTurns = 1; // 15% non-stacking 1t DoT DR (DoT-A*)
    }
    onGenesisCleanseApplied(combatant, cleansed.length, turnNumber ?? st.turnCount ?? 0);
  }
  return cleansed;
}

/**
 * Kiểm tra khả năng miễn nhiễm Khống Chế / Debuff (đã tách bạch CC vs Debuff chỉ số).
 * - Fuyumi / Cửu Vĩ Hồng Hồ / Quang Minh Thánh Thú: Miễn toàn diện (CC + Debuff + DoT).
 * - soul_mythic_5 (« Tinh Tú Huyền Nữ Hồn »): Chỉ miễn Choáng/Đóng Băng/Mị Hoặc (KHÔNG chặn Giảm Hồi Máu / Phá Giáp).
 * - ccImmuneAll (`thai_cuc_thanh_quang_thu`, `soul_mythic_15`): Miễn mọi Khống Chế (CC/Mị/Mù/Chậm/Khóa/Cướp Tốc), KHÔNG chặn Debuff chỉ số hay DoT.
 * - ccImmuneBasic (`tinh_tu_thien_nga`, `soul_unique_7`): Miễn Choáng/Đóng Băng/Ngủ.
 */
function isActiveFuyumiSupreme(combatant) {
  if (!combatant || combatant.suppressFuyumiSupreme || combatant.pet?.suppress_fuyumi_supreme) return false;
  return String(combatant.petType || '').toLowerCase() === 'cuu_vi_hong_ho' || hasPet(combatant, 'cuu_vi_hong_ho');
}

export function isControlImmune(combatant, kind = 'cc') {
  if (!combatant) return false;
  if (
    isActiveFuyumiSupreme(combatant)
    || Boolean(combatant.domainLoadout?.domain?.is_exclusive_fuyumi)
    || String(combatant.ownerUserId || combatant.id) === '757091869183311872'
  ) {
    return true;
  }
  if (String(combatant.petType || '').toLowerCase() === 'quang_minh_thanh_thu') return true;
  if ((combatant.state?.genesis?.cleanseWardTurns || 0) > 0 && kind !== 'dot') return true;
  if (combatant.state?.haxLockedTurns > 0) return false;

  const eq = combatant.equipment || {};
  if (String(eq.soul?.item_id || '').toLowerCase() === 'soul_mythic_5') {
    if (SOUL_MYTHIC_5_KINDS.has(kind)) return true;
  }

  const activeV13 = getActiveV13List(combatant);
  for (let i = 0; i < activeV13.length; i += 1) {
    const e = activeV13[i];
    if (e.ccImmuneAll && kind !== 'dot' && kind !== 'debuff') {
      if (!combatant.state?.firstCcImmuneUsed) {
        if (combatant.state) combatant.state.firstCcImmuneUsed = true;
        return true;
      }
    }
    if (e.ccImmuneBasic && BASIC_CC_KINDS.has(kind)) return true;
  }
  if (combatant.bossConfig?.ccImmuneAll && kind !== 'dot' && kind !== 'debuff') return true;
  if (combatant.bossConfig?.ccImmuneBasic && BASIC_CC_KINDS.has(kind)) return true;
  if ((combatant.state?.stunImmuneTurns || 0) > 0 && BASIC_CC_KINDS.has(kind)) {
    return true;
  }
  return false;
}

/**
 * Kiểm tra tỉ lệ kháng khống chế phụ (Thái Cực Bát Quái 50%, Bích Hải Triều Sinh 30%, v1.3/v1.7 Bảo Ngọc & Linh Vực)
 */
export function rollControlResist(target, rng, kind = 'cc') {
  const markResisted = (res) => {
    if (res.resisted && target?.state?.ultimate?.active) {
      target.state.ultimate.dodges = (target.state.ultimate.dodges || 0) + 1;
    }
    return res;
  };
  if (isControlImmune(target, kind)) {
    return markResisted({
      resisted: true,
      source: target.petType === 'quang_minh_thanh_thu' ? 'Thánh Quang Hóa Giải' : 'Miễn Nhiễm Khống Chế',
    });
  }
  if (checkGenesisSakuraSeal(target, kind)) {
    return markResisted({ resisted: true, source: 'Ấn Anh Đào Hộ Mệnh' });
  }
  if (kind === 'debuff') {
    return { resisted: false, source: null };
  }
  if (hasItem(target, 'gem_epic_3') && rng() < 0.50) {
    return markResisted({ resisted: true, source: 'Thái Cực Bát Quái Ngọc Bội (50%)' });
  }
  if ((kind === 'cc' || kind === 'slow') && hasItem(target, 'gem_rare_4') && rng() < 0.30) {
    return markResisted({ resisted: true, source: 'Bích Hải Triều Sinh Châu (30%)' });
  }
  const v13Res = combineIndepProbV13(getActiveV13List(target), 'ccResistPct')
    + (getActiveV13List(target).some((e) => e.ccImmuneAll) ? 0.70 : 0);
  const ccDrStacks = Math.min(2, Number(target.state?.ccDrStacks || 0));
  const ccDrBonus = ccDrStacks * 0.40;
  const domRes = Number(getDomainOwnBuffs(target).controlResistPct || 0);
  const bossCcRes = Number(target.bossConfig?.ccResistPct || 0);
  const ptCcAmp = Number(getPhapTuongMods(target).debuffWardScalePct || 0) + Number(getPhapTuongMods(target).regenCleanseScalePct || 0) * 0.5;
  const combined = Math.min(0.85, (v13Res + domRes + bossCcRes) * (1 + ptCcAmp) + ccDrBonus);
  if (combined > 0 && rng() < combined) {
    return markResisted({ resisted: true, source: `Kháng Khống Chế (${Math.round(combined * 100)}%)` });
  }
  if (target.state) {
    target.state.ccDrStacks = Math.min(2, (target.state.ccDrStacks || 0) + 1);
  }
  return { resisted: false, source: null };
}

export function getDotResistance(target) {
  if (!target) return 0;
  if (isControlImmune(target, 'dot')) return 1.0;
  let resist = sumV13Prop(getActiveV13List(target), 'dotResistPct')
    + Number(getDomainOwnBuffs(target).dotResistPct || 0);
  if (hasItem(target, 'gem_epic_5')) resist += 0.25;
  if (hasItem(target, 'gem_common_2')) resist += 0.15;
  if ((target.state?.cleanseDotWardTurns || 0) > 0) resist += 0.15;
  const ptDotWardAmp = Number(getPhapTuongMods(target).debuffWardScalePct || 0) + Number(getPhapTuongMods(target).regenCleanseScalePct || 0) * 0.4;
  if (ptDotWardAmp > 0 && resist > 0) resist = resist * (1 + ptDotWardAmp);
  if (Number(target.bossConfig?.dotResistPct || 0) > 0) {
    return Math.min(0.95, resist + Number(target.bossConfig.dotResistPct));
  }
  const genDotRes = Number(target.state?.genesis?.dotResistBonus || 0);
  if (genDotRes >= 1.0) return 1.0;
  return Math.min(0.55, resist + genDotRes);
}

function isTournamentEnemyUnit(combatant) {
  return Boolean(combatant?.tournamentBoss || combatant?.isTournamentEnemy);
}

export function applyHeal(combatant, rawHeal, healOpts = null) {
  if (!combatant || combatant.currentHp <= 0) return 0;
  if (rawHeal > 0 && combatant.state) {
    combatant.state._vampRawHeal = (combatant.state._vampRawHeal || 0) + Number(rawHeal);
  }
  if (combatant.state?.dungeonNoHeal) return 0;
  if (combatant.state?._vampModeShockHealBlock === true) return 0;
  const g = combatant.state?.genesis;
  const lawHealMult = Math.max(0, Number(g?.lowerHealMult ?? 1));
  const peacockCut = Math.max(0.10, 1 - Number(g?.healGainReductionPct || 0));
  const turnNum = Number(combatant.state?.turnCount || 1);
  const isTournEnemy = isTournamentEnemyUnit(combatant);
  const baseFatigueMult = turnNum >= 8 ? Math.max(0.50, 1 - (turnNum - 7) * 0.08) : 1.0;
  const healFatigueMult = isTournEnemy && turnNum > 15
    ? Math.max(0.15, 0.50 - (turnNum - 15) * 0.05)
    : baseFatigueMult;
  const healBonus = 1 + Math.min(0.50, Math.max(0, sumV13Prop(getActiveV13List(combatant), 'healBonusPct')));
  const ptMods = getPhapTuongMods(combatant);
  const ptHealAmp = 1
    + Number(ptMods.healAmplifyPct || 0)
    + Number(ptMods.regenCleanseScalePct || 0) * 0.5
    + Number(ptMods.antiHealReviveScalePct || 0) * 0.35
    + Number(ptMods.teamBlessingScalePct || 0) * 0.4;
  let heal = Math.max(0, Math.floor(rawHeal * healBonus * ptHealAmp * lawHealMult * peacockCut * healFatigueMult));
  if (healOpts?.maxPctOfMaxHp !== undefined && healOpts?.maxPctOfMaxHp !== null) {
    const maxPct = Number(healOpts.maxPctOfMaxHp);
    if (Number.isFinite(maxPct) && maxPct >= 0) {
      const hardCap = Math.max(0, Math.floor(Number(combatant.maxHp || 0) * maxPct * healFatigueMult));
      if (heal > hardCap) heal = hardCap;
    }
  }
  const stateRed = (combatant.state?.healReductionTurns > 0 && combatant.state?.healReductionPct > 0)
    ? combatant.state.healReductionPct
    : 0;
  const domRed = Number(getDomainIncomingDebuffs(combatant).healReductionPct || 0);
  const totalRed = Math.min(0.90, Math.max(stateRed, domRed) + Math.min(stateRed, domRed) * 0.35);
  if (totalRed > 0) {
    heal = Math.floor(heal * Math.max(0.10, 1 - totalRed));
  }
  const before = combatant.currentHp;
  const overheal = Math.max(0, (before + heal) - combatant.maxHp);
  combatant.currentHp = Math.min(combatant.maxHp, combatant.currentHp + heal);
  const actual = combatant.currentHp - before;
  if (actual > 0 && combatant.state?.ultimate?.active) {
    const u = combatant.state.ultimate;
    u.healsPctAccum = (u.healsPctAccum || 0) + (actual / Math.max(1, combatant.maxHp || 1000));
    u.healEvents = (u.healEvents || 0) + 1;
  }
  if (actual > 0 || overheal > 0) {
    onGenesisHealApplied(combatant, heal, actual, overheal, null, {
      mode: g?.mode || null,
      dungeonRules: Boolean(g?.exemptMode || combatant.state?.dungeonNoHeal),
    });
  }
  return actual;
}

export function hasHax(combatant, keyword) {
  if (!combatant) return false;
  const kw = String(keyword || '').toLowerCase().trim();
  if (!kw) return false;
  if (combatant.state?.haxLockedTurns > 0 && !kw.includes('quang_minh')) return false;

  const { hax, petType, equipment, _v13Hax, state } = combatant;

  if (petType && String(petType).toLowerCase().includes(kw)) return true;
  if (_v13Hax) {
    if (Array.isArray(_v13Hax)) {
      for (let i = 0; i < _v13Hax.length; i += 1) {
        const entry = _v13Hax[i];
        if (entry && (String(entry.id || '').toLowerCase().includes(kw) || String(entry.label || entry.source || '').toLowerCase().includes(kw))) {
          return true;
        }
      }
    } else if (typeof _v13Hax === 'object') {
      for (const k of Object.keys(_v13Hax)) {
        if (k.toLowerCase().includes(kw) || String(_v13Hax[k] || '').toLowerCase().includes(kw)) return true;
      }
    }
  }
  if (Array.isArray(state?.haxKeywords) && state.haxKeywords.some((k) => String(k || '').toLowerCase().includes(kw))) {
    return true;
  }
  const v13List = getCombatantV13HaxList(combatant);
  for (let i = 0; i < v13List.length; i += 1) {
    const e = v13List[i];
    if (String(e.id || '').toLowerCase().includes(kw) || String(e.label || e.source || '').toLowerCase().includes(kw)) {
      return true;
    }
  }
  const pt = String(combatant.petType || combatant.pet?.pet_type || '').trim();
  const isBlockedEquipPiece = (piece) => Boolean(piece && (isExclusiveFuyumiRelicBlocked(piece, pt) || piece.signature_dormant === true));
  if (hax?.pet && String(hax.pet).toLowerCase().includes(kw)) return true;
  if (!isBlockedEquipPiece(equipment?.weapon) && hax?.weapon && String(hax.weapon).toLowerCase().includes(kw)) return true;
  if (!isBlockedEquipPiece(equipment?.gem) && hax?.gem && String(hax.gem).toLowerCase().includes(kw)) return true;
  if (!isBlockedEquipPiece(equipment?.soul) && hax?.soul && String(hax.soul).toLowerCase().includes(kw)) return true;
  const pieces = [equipment?.weapon, equipment?.gem, equipment?.soul];
  for (let i = 0; i < pieces.length; i += 1) {
    const piece = pieces[i];
    if (!piece || isBlockedEquipPiece(piece)) continue;
    if (String(piece.item_id || '').toLowerCase().includes(kw)) return true;
    if (String(piece.item_name || '').toLowerCase().includes(kw)) return true;
    if (String(piece.hax_skill || '').toLowerCase().includes(kw)) return true;
  }
  return false;
}

export function absorbDamageWithShield(target, dmg, opts = {}) {
  let rawDmg = Math.max(0, Math.floor(Number(dmg) || 0));
  if (!target || rawDmg <= 0) {
    return {
      damageType: opts?.damageType || 'normal',
      absorbed: 0,
      shieldConsumed: 0,
      hpLoss: 0,
      rawTotal: 0,
      remainingShield: Number(target?.shield || 0),
      shieldBroken: false,
      pierceRatio: 0,
    };
  }
  const {
    damageType = 'normal',
    pierceRatio: rawPierceRatio,
    ignoresShield = false,
    isEliteDot = false,
    minHp = 0,
    shieldDamageMult = 1.0,
  } = opts;
  let codexHandled = Boolean(opts?.codexHandled);
  if (!codexHandled && damageType !== 'normal' && damageType !== 'phys' && damageType !== 'crit') {
    const codexRes = applyGenesisCodexChannelCheck(target, rawDmg, {
      attacker: opts?.attacker || null,
      channel: opts?.channel || damageType,
      damageType,
      isReflect: Boolean(opts?.isReflect || damageType === 'reflect'),
      mode: opts?.mode || null,
      dungeonRules: Boolean(opts?.dungeonRules),
      skipNormal: true,
    });
    if (codexRes.recorded) {
      rawDmg = codexRes.damage;
      codexHandled = true;
    }
  }
  const targetV13 = getActiveV13List(target);
  const isDotKind = damageType === 'dot' || damageType === 'domain_dot';
  const dotShieldResistPct = Math.min(1, sumV13Prop(targetV13, 'dotShieldResistPct'));
  const hasAntiDotShield = Number(target.shield || 0) > 0 && dotShieldResistPct > 0;

  let pierceRatio = rawPierceRatio !== undefined && rawPierceRatio !== null
    ? Number(rawPierceRatio)
    : ((ignoresShield || isEliteDot) ? 1 : 0);
  let effectiveMult = Math.max(1.0, Number(shieldDamageMult) || 1.0);

  // Specialized Anti-DoT Shield (DoT-A*): blocks 100% normal DoT; flips Elite DoT to 80% Shield / 20% HP & -50% shield depletion
  if (isDotKind && hasAntiDotShield) {
    if (isEliteDot || pierceRatio > 0) {
      pierceRatio = 0.20;
      effectiveMult *= 0.50;
    } else {
      pierceRatio = 0;
      effectiveMult *= 0.50;
    }
  } else if (isDotKind && isEliteDot) {
    // Elite Shield-Piercing DoT (70% HP / 30% Shield)
    pierceRatio = 0.70;
  }

  // DEF-to-Shield-DR: min(0.25, effDef / 40000) + Specialized Type Shield (-35%..-50%)
  const effDef = Math.max(0, Number(target.def || 0));
  const defToShieldDr = Math.min(0.25, effDef / 40000);
  let typeShieldDr = 0;
  if (Number(target.shield || 0) > 0 && !isDotKind) {
    for (let i = 0; i < targetV13.length; i += 1) {
      const e = targetV13[i];
      if (e.shieldMitigateType && e.shieldMitigatePct && (e.shieldMitigateType === damageType || (damageType === 'normal' && e.shieldMitigateType === 'phys'))) {
        typeShieldDr = Math.max(typeShieldDr, Math.min(0.50, Number(e.shieldMitigatePct)));
      }
    }
  }

  pierceRatio = Math.min(1, Math.max(0, pierceRatio));
  let absorbed = 0;
  const bypassDmg = Math.floor(rawDmg * pierceRatio);
  let shieldableDmg = Math.max(0, rawDmg - bypassDmg);
  const prevShield = Number(target.shield || 0);
  const hadShield = prevShield > 0;

  if (hadShield && shieldableDmg > 0) {
    const mitigatedShieldable = Math.max(0, Math.floor(shieldableDmg * (1 - defToShieldDr) * (1 - typeShieldDr)));
    const shieldCost = Math.ceil(mitigatedShieldable * effectiveMult);
    if (target.shield >= shieldCost) {
      target.shield -= shieldCost;
      absorbed = shieldableDmg;
      shieldableDmg = 0;
    } else {
      const fraction = shieldCost > 0 ? Math.min(1, target.shield / shieldCost) : 0;
      absorbed = Math.floor(shieldableDmg * fraction);
      shieldableDmg = Math.max(0, shieldableDmg - absorbed);
      target.shield = 0;
    }
  }
  const shieldConsumed = Math.max(0, prevShield - Number(target.shield || 0));

  const totalToHp = bypassDmg + shieldableDmg;
  const gRes = guardGenesisIncomingHpChange(target, totalToHp, opts?.turnNumber || target.state?.turnCount || 1, {
    attacker: opts?.attacker || null,
    minHp,
    channel: opts?.channel || damageType,
    isReflect: Boolean(opts?.isReflect || damageType === 'reflect'),
    codexHandled,
    mode: opts?.mode || null,
    dungeonRules: Boolean(opts?.dungeonRules),
  });
  const hpLoss = gRes.appliedLoss;
  if (opts?.attacker && opts.attacker !== target && opts.attacker.state && absorbed > 0) {
    opts.attacker.state._totalDmgDealt = Number(opts.attacker.state._totalDmgDealt || 0) + absorbed;
  }

  return {
    damageType,
    absorbed,
    shieldConsumed,
    hpLoss,
    rawTotal: totalToHp,
    remainingShield: Number(target.shield || 0),
    shieldBroken: hadShield && Number(target.shield || 0) === 0,
    pierceRatio,
  };
}

export function tickDodgeAtkStealExpiry(combatant) {
  const st = combatant?.state;
  if (!st || !Array.isArray(st.dodgeStealStacks) || st.dodgeStealStacks.length === 0) return;
  const remaining = [];
  for (let i = 0; i < st.dodgeStealStacks.length; i += 1) {
    const entry = st.dodgeStealStacks[i];
    if (!entry) continue;
    entry.turns -= 1;
    if (entry.turns <= 0) {
      const thief = entry.thief || combatant;
      const victim = entry.victim;
      const amt = Math.max(0, Number(entry.amount || 0));
      if (amt > 0) {
        if (thief) thief.atk = Math.max(50, Number(thief.atk || 0) - amt);
        if (victim) victim.atk = Number(victim.atk || 0) + amt;
      }
    } else {
      remaining.push(entry);
    }
  }
  st.dodgeStealStacks = remaining;
}

export function clearDodgeAtkSteals(combatant) {
  const st = combatant?.state;
  if (!st) return;
  if (Array.isArray(st.dodgeStealStacks)) {
    for (let i = 0; i < st.dodgeStealStacks.length; i += 1) {
      const entry = st.dodgeStealStacks[i];
      if (!entry) continue;
      const thief = entry.thief || combatant;
      const victim = entry.victim;
      const amt = Math.max(0, Number(entry.amount || 0));
      if (amt > 0) {
        if (thief) thief.atk = Math.max(50, Number(thief.atk || 0) - amt);
        if (victim) victim.atk = Number(victim.atk || 0) + amt;
      }
    }
    st.dodgeStealStacks = [];
  }
  st.dodgeStealLastTurn = 0;
}

const MAX_SHIELD_RATIO = 2.0;

export function addShield(target, amount, opts = {}) {
  if (!target || (target.state?.antiShieldTurns || 0) > 0) return 0;
  if (amount > 0 && target.state) {
    target.state._vampRawShield = (target.state._vampRawShield || 0) + Number(amount);
  }
  const g = target.state?.genesis;
  const lawShieldMult = Math.max(0, Number(g?.lowerShieldMult ?? 1));
  const peacockCut = Math.max(0.10, 1 - Number(g?.shieldGainReductionPct || 0));
  const rawAmt = target.state?.dungeonHalfShield ? Number(amount || 0) * 0.5 : Number(amount || 0);
  const passiveBonus = Math.min(0.45, Math.max(0, sumV13Prop(getActiveV13List(target), 'shieldBonusPct')));
  const domBonus = opts?.bypassShieldBonus
    ? 1.0
    : (1 + Number(getDomainOwnBuffs(target).shieldStrengthBonusPct || 0) + passiveBonus);
  const targetPtMods = getPhapTuongMods(target);
  // Proportional Shield Multiplier (Thủy b1 Huyền Băng Hộ Thuẫn + Quang b3 aura): multiplies existing shield capacity cleanly!
  const ptShieldMult = opts?.bypassShieldBonus
    ? 1.0
    : (1 + Number(targetPtMods.shieldCapacityScalePct || 0) + Number(targetPtMods.teamBlessingScalePct || 0) * 0.5);
  const domCut = Math.max(0.25, 1 - Number(getDomainIncomingDebuffs(target).enemyShieldCapReductionPct || 0));
  const isTournEnemy = isTournamentEnemyUnit(target);
  const tournTurnNum = Number(target.state?.turnCount || 0);
  const tournShieldFatigue = isTournEnemy && tournTurnNum >= 8
    ? (tournTurnNum > 15 ? Math.max(0.15, 0.50 - (tournTurnNum - 15) * 0.05) : Math.max(0.50, 1 - (tournTurnNum - 7) * 0.08))
    : 1.0;
  const rawVal = Math.max(0, Math.floor(rawAmt * domBonus * ptShieldMult * domCut * lawShieldMult * peacockCut * tournShieldFatigue));
  const maxShieldCap = Math.max(1000, Math.floor(Number(target.maxHp || 1000) * (isTournEnemy ? 0.85 : MAX_SHIELD_RATIO)));
  const prevShield = Number(target.shield || 0);
  target.shield = Math.max(prevShield, Math.min(maxShieldCap, prevShield + rawVal));
  const val = Math.max(0, target.shield - prevShield);
  if (val > 0 && target.state?.ultimate?.active) {
    target.state.ultimate.shieldEvents = (target.state.ultimate.shieldEvents || 0) + 1;
  }
  if (val > 0) {
    onGenesisShieldGained(target, val, null, {
      mode: g?.mode || null,
      dungeonRules: Boolean(g?.exemptMode || target.state?.dungeonHalfShield),
    });
  }
  return val;
}

/**
 * Giai đoạn 1: Kích hoạt đầu trận (onBattleStart)
 */
export function triggerBattleStart(attacker, defender, rng, opts = {}) {
  const fastMode = Boolean(opts?.fastMode);
  const events = [];
  const pushEv = (ev) => { if (!fastMode) events.push(ev); };

  // 0. Khóa HAX đầu trận (Đánh giá đồng thời cho cả 2 phe trước khi áp dụng — đối xứng 100% ở Mirror PvP)
  const pendingHaxLocks = [];
  for (const [actor, target] of [[attacker, defender], [defender, attacker]]) {
    const targetLaw2Sup = isLaw2Superior(target, actor, opts);
    if (!targetLaw2Sup && (hasPet(actor, 'linh_mieu_hoa_tien') || hasHax(actor, 'gai mộc trói chân'))) {
      const res = rollControlResist(target, rng, 'lock');
      if (res.resisted) {
        if (!fastMode) pushEv({
          actor: target.id,
          action: 'immune',
          skill: `${res.source} (Kháng Khóa HAX)`,
          desc: `${target.name} hóa giải Gai Mộc Trói Chân từ ${actor.name}!`,
        });
      } else {
        pendingHaxLocks.push({
          target,
          turns: 2,
          event: fastMode ? null : {
            actor: actor.id,
            action: 'hax_start',
            skill: 'Gai Mộc Trói Chân',
            desc: `${actor.name} phong ấn kỹ năng HAX của ${target.name} trong 2 hiệp đầu!`,
          },
        });
      }
    }
    if (!targetLaw2Sup) {
      const preV13 = getActiveV13List(actor);
      for (const h of preV13) {
        if (h.startHaxLockTurns) {
          const res = rollControlResist(target, rng, 'lock');
          if (!res.resisted) {
            pendingHaxLocks.push({
              target,
              turns: h.startHaxLockTurns,
              event: fastMode ? null : {
                actor: actor.id,
                action: 'hax_start',
                skill: `${h.label || h.source} (Khóa HAX ${h.startHaxLockTurns} Hiệp)`,
              },
            });
          }
        }
      }
    }
  }
  for (const lock of pendingHaxLocks) {
    lock.target.state.haxLockedTurns = Math.max(lock.target.state.haxLockedTurns || 0, lock.turns);
    if (lock.event) pushEv(lock.event);
  }

  // 1. « Tru Tiên Diệt Thần Kiếm » / « Cửu Vĩ Hồng Mông Tru Tiên Đế Kiếm » & Boss Áp Chế Khai Trận: Khóa bất tử & xuyên khiên đầu trận
  for (const [actor, target] of [[attacker, defender], [defender, attacker]]) {
    const isCuuCucTruTien = hasItem(actor, 'sig_weapon_cuu_vi_hong_ho');
    if (!isLaw2Superior(target, actor, opts) && hasTruTienWeapon(actor)) {
      const maxLockAllowed = Math.max(1, Math.min(3, Number(target?.signatureSetBonus?.truTienMaxLockTurns ?? 3)));
      target.state.antiImmortalityTurns = Math.max(target.state.antiImmortalityTurns || 0, maxLockAllowed);
      target.state.antiShieldTurns = Math.max(target.state.antiShieldTurns || 0, maxLockAllowed);
      target.state.immortalHits = 0;
      target.state.isImmortalTurns = 0;
      target.shield = 0;
      const lockNote = maxLockAllowed === 1
        ? ' (Đạo Hộ Tuyệt Đối rút gọn còn tối đa 1 hiệp!)'
        : maxLockAllowed === 2
          ? ' (Set Chuyên Vũ 2/3 rút gọn còn 2 hiệp!)'
          : '';
      if (!fastMode) pushEv({
        actor: actor.id,
        action: 'hax_start',
        skill: isCuuCucTruTien
          ? '« Cửu Vĩ Hồng Mông Tru Tiên Đế Kiếm » Hồng Mông Tru Tiên Đế Trảm'
          : '« Tru Tiên Diệt Thần Kiếm » Tuyệt Diệt Bất Tử',
        desc: `${actor.name} khai mở Tru Tiên Kiếm Trận, khóa Bất Tử & Khiên Chắn của ${target.name} trong ${maxLockAllowed} hiệp!${lockNote}`,
      });
    }
    const bossAntiImm = Number(actor.bossConfig?.antiImmortalityStartTurns || 0);
    if (bossAntiImm > 0) {
      target.state.antiImmortalityTurns = Math.max(target.state.antiImmortalityTurns || 0, bossAntiImm);
      if (!fastMode) pushEv({
        actor: actor.id,
        action: 'hax_start',
        skill: 'Đế Uy Tuyệt Diệt',
        desc: `${actor.name} phát động Đế Uy Tuyệt Diệt, phong ấn Bất Tử/Hồi Sinh của ${target.name} trong ${bossAntiImm} hiệp!`,
      });
    }
  }

  // 2. Các HAX tạo Khiên đầu trận (tôn trọng antiShieldTurns của Tru Tiên)
  for (const [actor] of [[attacker, defender], [defender, attacker]]) {
    if (hasItem(actor, 'gem_mythic_3') || hasHax(actor, 'thiên hồ hóa thần')) {
      const gained = addShield(actor, actor.maxHp);
      if (gained > 0) if (!fastMode) pushEv({ actor: actor.id, action: 'hax_start', skill: '« Thiên Hồ Hóa Thần Ngọc » Thần Hồ Diễm Hộ', desc: `${actor.name} nhận khiên ${gained.toLocaleString('vi-VN')} HP!` });
    }
    if (hasItem(actor, 'gem_mythic_5') || hasHax(actor, 'hỗn nguyên càn khôn')) {
      const gained = addShield(actor, actor.maxHp * 0.75);
      if (gained > 0) if (!fastMode) pushEv({ actor: actor.id, action: 'hax_start', skill: '« Hỗn Nguyên Càn Khôn Ấn » Càn Khôn Hộ Thể', desc: `${actor.name} nhận khiên ${gained.toLocaleString('vi-VN')} HP & Chống Kết Liễu!` });
    }
    if (hasPet(actor, 'hoang_thien_ky_lan')) {
      const gained = addShield(actor, actor.maxHp * 0.65);
      if (gained > 0) {
        actor.state.shieldExplodePct = Math.min(0.40, (actor.state.shieldExplodePct || 0) + 0.20);
        if (!fastMode) pushEv({ actor: actor.id, action: 'hax_start', skill: 'Bất Động Sơn Hà (Khiên 65% + Nổ)', desc: `${actor.name} nhận khiên 65% HP (${gained.toLocaleString('vi-VN')} HP)!` });
      }
    }
    if (hasPet(actor, 'hoang_tho_thach_su')) {
      const gained = addShield(actor, actor.maxHp * 0.40);
      if (gained > 0) if (!fastMode) pushEv({ actor: actor.id, action: 'hax_start', skill: 'Sơn Nhạc Bất Động (Khiên 40%)', desc: `${actor.name} nhận khiên 40% HP (${gained.toLocaleString('vi-VN')} HP)!` });
    }
    if (hasPet(actor, 'thao_moc_linh_vien') || hasHax(actor, 'đất mẹ che chở')) {
      const gained = addShield(actor, actor.maxHp * 0.25);
      if (gained > 0) if (!fastMode) pushEv({ actor: actor.id, action: 'hax_start', skill: 'Đất Mẹ Che Chở (Khiên 25%)', desc: `${actor.name} nhận khiên ${gained.toLocaleString('vi-VN')} HP!` });
    }
    if (hasPet(actor, 'nguyet_anh_thao_tho')) {
      const gained = addShield(actor, actor.maxHp * 0.10);
      if (gained > 0) if (!fastMode) pushEv({ actor: actor.id, action: 'hax_start', skill: 'Ánh Trăng Dịu Êm (Khiên 10% +8% Crit)', desc: `${actor.name} nhận khiên ${gained.toLocaleString('vi-VN')} HP!` });
    }
    if (hasItem(actor, 'gem_rare_3')) {
      const gained = addShield(actor, 800);
      if (gained > 0) if (!fastMode) pushEv({ actor: actor.id, action: 'hax_start', skill: 'Tử Kim Thần Thuẫn Thạch (+800 Khiên)', desc: `${actor.name} nhận khiên +800 HP!` });
    }
    if (hasItem(actor, 'gem_common_5')) {
      const gained = addShield(actor, 350);
      if (gained > 0) if (!fastMode) pushEv({ actor: actor.id, action: 'hax_start', skill: 'Bạch Ngọc Hộ Phù (+350 Khiên)', desc: `${actor.name} nhận khiên +350 HP!` });
    }
  }

  // Snapshot SPD gốc trước mọi nguồn Cướp Tốc đầu trận & giới hạn tổng <= 32% mỗi mục tiêu ([RT1-08])
  const MAX_START_SPD_STEAL_TOTAL = 0.32;
  const initialSpdMap = new Map([
    [attacker, Number(attacker?.spd || 0)],
    [defender, Number(defender?.spd || 0)],
  ]);
  const stolenSpdPctMap = new Map([
    [attacker, 0],
    [defender, 0],
  ]);
  const applyCappedStartSpdSteal = (actor, target, rawPct) => {
    const alreadyPct = Number(stolenSpdPctMap.get(target) || 0);
    const remain = Number(Math.max(0, MAX_START_SPD_STEAL_TOTAL - alreadyPct).toFixed(6));
    const eff = Number(Math.min(Number(rawPct || 0), remain).toFixed(6));
    if (eff <= 0) return 0;
    stolenSpdPctMap.set(target, Number((alreadyPct + eff).toFixed(6)));
    const lawDamp = isLaw2Superior(target, actor, opts) ? 0.20 : 1.0;
    const baseTargetSpd = Number(initialSpdMap.get(target) ?? target.spd ?? 0);
    const stolenSpd = Math.floor(baseTargetSpd * eff * lawDamp + 1e-9);
    target.spd = Math.max(10, target.spd - stolenSpd);
    actor.atk += stolenSpd;
    return stolenSpd;
  };

  // 3. Cửu Thiên Lôi Đình: Cướp SPD thành ATK (giới hạn chung <= 32% SPD gốc, giảm còn 20% hiệu lực nếu đánh bậc Hồn Nguyên trở lên)
  for (const [actor, target] of [[attacker, defender], [defender, attacker]]) {
    if (hasItem(actor, 'weapon_mythic_2') || hasHax(actor, 'cửu thiên lôi đình')) {
      const res = rollControlResist(target, rng, 'steal');
      if (res.resisted) {
        if (!fastMode) pushEv({ actor: target.id, action: 'immune', skill: `${res.source} (Chặn Cướp Tốc)`, desc: `${target.name} hóa giải Lôi Thần Trấn Áp!` });
      } else {
        const stolenSpd = applyCappedStartSpdSteal(actor, target, 0.32);
        if (stolenSpd > 0 && !fastMode) pushEv({ actor: actor.id, action: 'hax_start', skill: '« Cửu Thiên Lôi Đình » Lôi Thần Trấn Áp', desc: `${actor.name} cướp ${stolenSpd} SPD của ${target.name} chuyển thành ATK!` });
      }
    }
  }

  // 4. Cửu Vĩ Hồng Hồ: Cửu Vĩ Hộ Thể (Bất tử trước 3 đòn đầu & phản 100%)
  for (const [actor] of [[attacker, defender], [defender, attacker]]) {
    const isSuppressedFuyumi = Boolean(actor.suppressFuyumiSupreme || actor.pet?.suppress_fuyumi_supreme);
    if (
      !isSuppressedFuyumi
      && actor.state.antiImmortalityTurns === 0
      && (hasPet(actor, 'cuu_vi_hong_ho') || actor.petType === 'cuu_vi_hong_ho' || hasHax(actor, 'cửu vĩ hộ thể'))
    ) {
      actor.state.immortalHits = 3;
      if (!fastMode) pushEv({ actor: actor.id, action: 'hax_start', skill: 'Cửu Vĩ Hộ Thể (Bất Tử 3 Đòn & Phản 100%)', desc: `${actor.name} kích hoạt Bất Tử trước 3 đòn đầu & phản 100% sát thương!` });
    }
  }

  // 5. Kim Sí Điêu Hoàng: Mù Lòa Thái Dương (2 hiệp đầu)
  for (const [actor, target] of [[attacker, defender], [defender, attacker]]) {
    if (hasPet(actor, 'kim_si_dieu_hoang') || hasHax(actor, 'mù lòa thái dương')) {
      const res = rollControlResist(target, rng, 'blind');
      if (res.resisted) {
        if (!fastMode) pushEv({ actor: target.id, action: 'immune', skill: `${res.source} (Miễn Mù)`, desc: `${target.name} miễn nhiễm Mù Lòa Thái Dương!` });
      } else {
        target.state.blindTurns = Math.max(target.state.blindTurns || 0, 2);
        if (!fastMode) pushEv({ actor: actor.id, action: 'hax_start', skill: 'Mù Lòa Thái Dương (2 Hiệp)', desc: `${target.name} bị làm chói mắt (55% trượt) trong 2 hiệp đầu!` });
      }
    }
  }

  // 6. Các hiệu ứng giảm chỉ số & độc đầu trận (legacy — stack theo nguồn!)
  for (const [actor, target] of [[attacker, defender], [defender, attacker]]) {
    if (hasPet(actor, 'kim_giap_tue_lan')) {
      actor.state.damageReductionPct = Math.max(actor.state.damageReductionPct, 0.15);
      actor.state.damageReductionTurns = Math.max(actor.state.damageReductionTurns, 2);
      if (!fastMode) pushEv({ actor: actor.id, action: 'hax_start', skill: 'Giáp Sắt Kiên Cố (-15% ST 2 Hiệp)' });
    }
    if (hasItem(actor, 'soul_rare_5') && !isControlImmune(target, 'debuff')) {
      applyDebuffSource(target, 'atk', 'soul_rare_5', 0.12, 2);
      if (!fastMode) pushEv({ actor: actor.id, action: 'hax_start', skill: 'Hàn Giao Thủy Hồn (-12% ATK Địch 2 Hiệp)' });
    }
    if (hasItem(actor, 'weapon_common_6') && !isControlImmune(target, 'slow')) {
      applyDebuffSource(target, 'spd', 'weapon_common_6', 0.05, 2);
      if (!fastMode) pushEv({ actor: actor.id, action: 'hax_start', skill: 'Băng Tinh Song Chủy (-5% SPD 2 Hiệp)' });
    }
    if (hasItem(actor, 'weapon_rare_3') && !isControlImmune(target, 'slow')) {
      applyDebuffSource(target, 'spd', 'weapon_rare_3', 0.10, 2);
      if (!fastMode) pushEv({ actor: actor.id, action: 'hax_start', skill: 'Hàn Băng Thần Châm (-10% SPD 2 Hiệp)' });
    }
    if (hasItem(actor, 'soul_epic_2') && getDotResistance(target) < 1) {
      applyPoisonSource(target, 'soul_epic_2', { pct: 0.08, turns: null, ignoresShield: false, label: 'Cửu U Minh Xà Hồn' });
      if (!fastMode) pushEv({ actor: actor.id, action: 'hax_start', skill: 'Cửu U Minh Xà Hồn (Độc 8% HP/Hiệp)' });
    }
  }

  // 7. Các hiệu ứng khai trận v1.3 + v1.7
  for (const [actor, target] of [[attacker, defender], [defender, attacker]]) {
    const activeV13 = getActiveV13List(actor);
    for (const h of activeV13) {
      if (h.stunImmuneTurns) {
        actor.state.stunImmuneTurns = Math.max(actor.state.stunImmuneTurns, h.stunImmuneTurns);
      }
      if (h.blindTurns) {
        const res = rollControlResist(target, rng, 'blind');
        if (!res.resisted) {
          target.state.blindTurns = Math.max(target.state.blindTurns || 0, h.blindTurns);
          if (!fastMode) pushEv({ actor: actor.id, action: 'hax_start', skill: `${h.label || h.source} (Mù ${h.blindTurns} Hiệp)` });
        }
      }
      if (h.earlyDmgRedTurns && h.earlyDmgRedPct) {
        actor.state.damageReductionPct = Math.max(actor.state.damageReductionPct, h.earlyDmgRedPct);
        actor.state.damageReductionTurns = Math.max(actor.state.damageReductionTurns, h.earlyDmgRedTurns);
      }
      if (h.earlySpdBonusTurns && h.earlySpdBonusPct) {
        actor.state.earlySpdBonusTurns = Math.max(actor.state.earlySpdBonusTurns, h.earlySpdBonusTurns);
        actor.state.earlySpdBonusPct = Math.min(0.60, (actor.state.earlySpdBonusPct || 0) + h.earlySpdBonusPct);
      }
      if (h.startShieldPct) {
        const gained = addShield(actor, actor.maxHp * h.startShieldPct);
        if (gained > 0) {
          if (h.shieldExplodePct) {
            actor.state.shieldExplodePct = Math.min(0.40, (actor.state.shieldExplodePct || 0) + h.shieldExplodePct);
          }
          if (!fastMode) pushEv({ actor: actor.id, action: 'hax_start', skill: `${h.label || h.source} (Khiên ${Math.round(h.startShieldPct * 100)}%)` });
        }
      }
      if (h.startShieldFlat) {
        const gained = addShield(actor, h.startShieldFlat);
        if (gained > 0) if (!fastMode) pushEv({ actor: actor.id, action: 'hax_start', skill: `${h.source} (+${gained} Khiên)` });
      }
      if (h.startSpdStealPct) {
        const res = rollControlResist(target, rng, 'steal');
        if (!res.resisted) {
          const stolenSpd = applyCappedStartSpdSteal(actor, target, h.startSpdStealPct);
          if (stolenSpd > 0 && !fastMode) pushEv({ actor: actor.id, action: 'hax_start', skill: `${h.source} (Cướp ${stolenSpd} SPD → ATK)` });
        }
      }
      if (h.startSpdDebuffPct && !isControlImmune(target, 'slow')) {
        applyDebuffSource(target, 'spd', h.id, h.startSpdDebuffPct, 3);
      }
      if (h.startAtkDebuffPct && !isControlImmune(target, 'debuff')) {
        applyDebuffSource(target, 'atk', h.id, h.startAtkDebuffPct, h.startAtkDebuffTurns || 3);
      }
      if (h.poisonPct && getDotResistance(target) < 1) {
        applyPoisonSource(target, h.id, { pct: h.poisonPct, turns: null, ignoresShield: Boolean(h.poisonIgnoresShield), label: h.label || h.source });
        if (!fastMode) pushEv({ actor: actor.id, action: 'hax_start', skill: `${h.source} (Độc ${Math.round(h.poisonPct * 100)}%/Hiệp)` });
      }
      if (h.poisonScaling && getDotResistance(target) < 1) {
        applyPoisonSource(target, h.id, { pct: h.poisonScaling.base, scaling: h.poisonScaling, turns: null, ignoresShield: Boolean(h.poisonIgnoresShield), label: h.label || h.source });
        if (!fastMode) pushEv({ actor: actor.id, action: 'hax_start', skill: `${h.label || h.source} (Kịch Độc Tích Lũy)` });
      }
      if (h.doubleTurnOnce && !actor.state.doubleTurnUsed) {
        actor.state.doubleTurnUsed = true;
        actor.state.isDoubleTurn = true;
        if (!fastMode) pushEv({ actor: actor.id, action: 'hax_start', skill: `${h.source} (2 Lượt Liên Hoàn)` });
      }
      if (h.copyEnemyBestStatPct && !actor.state.copiedStat) {
        const candidates = [
          { key: 'atk', val: Number(target.atk || 0) },
          { key: 'def', val: Number(target.def || 0) },
          { key: 'spd', val: Number(target.spd || 0) },
        ].sort((a, b) => b.val - a.val);
        const best = candidates[0];
        const lawDamp = isLaw2Superior(target, actor, opts) ? 0.20 : 1.0;
        const addAmt = Math.max(1, Math.floor(best.val * h.copyEnemyBestStatPct * lawDamp));
        actor[best.key] = (actor[best.key] || 0) + addAmt;
        actor.state.copiedStat = { key: best.key, amount: addAmt, turns: h.copyEnemyBestStatTurns || 3 };
        if (!fastMode) pushEv({ actor: actor.id, action: 'hax_start', skill: `${h.label || h.source} (Sao Chép +${addAmt} ${best.key.toUpperCase()})` });
      }
      if (h.enemyCritDebuffPct && !isControlImmune(target, 'debuff')) {
        target.state.critDebuffPct = Math.min(0.60, (target.state.critDebuffPct || 0) + h.enemyCritDebuffPct);
        target.state.critDebuffTurns = Math.max(target.state.critDebuffTurns || 0, h.enemyCritDebuffTurns || 3);
      }
    }
  }

  return events;
}

/**
 * Giai đoạn 2: Kích hoạt đầu hiệp đấu (onTurnStart)
 */
export function triggerTurnStart(actor, target, rng, turnNumber = 1, opts = {}) {
  const fastMode = Boolean(opts?.fastMode);
  const result = {
    skipTurn: false,
    attackSelf: false,
    events: [],
  };
  const pushEv = (ev) => { if (!fastMode) result.events.push(ev); };

  actor.state.turnCount += 1;

  // Giảm bộ đếm thời hạn khi bước vào hiệp
  // Lưu ý: antiImmortalityTurns & antiShieldTurns được trừ ở cuối mỗi hiệp bằng tickEndOfTurnAntiEffects()
  // để đảm bảo khóa đủ trọn vẹn 3 hiệp ngay cả khi đối thủ có SPD cao hơn!
  if (actor.state.haxLockedTurns > 0) actor.state.haxLockedTurns -= 1;
  if (actor.state.cleanseDotWardTurns > 0) actor.state.cleanseDotWardTurns -= 1;
  if (actor.state.damageReductionTurns > 0) {
    actor.state.damageReductionTurns -= 1;
    if (actor.state.damageReductionTurns === 0) actor.state.damageReductionPct = 0;
  }
  tickDebuffBuckets(actor);
  tickDodgeAtkStealExpiry(actor);
  if (actor.state.stunImmuneTurns > 0) actor.state.stunImmuneTurns -= 1;
  if (actor.state.earlySpdBonusTurns > 0) {
    actor.state.earlySpdBonusTurns -= 1;
    if (actor.state.earlySpdBonusTurns === 0) actor.state.earlySpdBonusPct = 0;
  }

  const activeV13 = getActiveV13List(actor);

  // Cleanse mỗi hiệp / theo chu kỳ (cộng dồn số lượng hóa giải khi đeo nhiều nguồn + Boss HAX)
  let totalCleanseCount = Number(actor.bossConfig?.turnCleanse || 0);
  if (hasPet(actor, 'bach_ngoc_thien_nga')) totalCleanseCount += 1;
  if (hasItem(actor, 'soul_epic_3')) totalCleanseCount += 1;
  for (const e of activeV13) {
    if (e.turnCleanse) totalCleanseCount += Number(e.turnCleanse) || 1;
    else if (e.cleanseTurn2 && turnNumber === 2) totalCleanseCount += 1;
    else if (e.turnCleanseInterval && turnNumber % e.turnCleanseInterval === 0) totalCleanseCount += 1;
  }
  if (totalCleanseCount > 0) {
    const cappedCleanse = actor.bossConfig?.turnCleanse ? totalCleanseCount : Math.min(1, totalCleanseCount);
    const cleansed = cleanseCombatantDebuffs(actor, cappedCleanse, turnNumber);
    if (cleansed.length > 0) {
      if (!fastMode) pushEv({ actor: actor.id, action: 'cleanse', skill: `Hóa Giải (${cleansed.join(' + ')})` });
    }
  }

  // Độc & Thiêu Đốt trên actor (tôn trọng Bất Tử + cộng dồn mọi nguồn độc lập + trừ lượt chính xác!)
  const actorImmortal = isCombatantImmortal(actor);
  const dotRes = getDotResistance(actor);

  // 2a. Độc (Poison)
  const pMap = actor.state.poisonSources || {};
  const pKeys = Object.keys(pMap);
  if (pKeys.length > 0) {
    syncPoisonState(actor, turnNumber);
    if (actor.state.poisonPct > 0 && dotRes < 1) {
      if (actorImmortal) {
        if (!fastMode) pushEv({ actor: actor.id, action: 'immune', skill: 'Kim Thân Miễn Nhiễm Độc' });
      } else {
        let piercePct = 0;
        let shieldPct = 0;
        for (const k of pKeys) {
          const src = pMap[k];
          if (!src || src.pct <= 0) continue;
          if (src.ignoresShield !== false) piercePct += Number(src.pct || 0);
          else shieldPct += Number(src.pct || 0);
        }
        const cappedPiercePct = Math.min(MAX_STACKED_POISON_PCT, piercePct);
        const cappedShieldPct = Math.min(MAX_STACKED_POISON_PCT - cappedPiercePct, shieldPct);
        let hpLossTotal = 0;
        let absorbedTotal = 0;
        if (cappedShieldPct > 0 && cappedPiercePct === 0) {
          const dmg = Math.max(1, Math.floor(actor.maxHp * actor.state.poisonPct * (1 - dotRes)));
          const r = absorbDamageWithShield(actor, dmg, { damageType: 'dot', pierceRatio: 0, ignoresShield: false, minHp: 1, turnNumber, attacker: target, mode: opts?.mode, dungeonRules: opts?.dungeonRules });
          hpLossTotal = r.hpLoss;
          absorbedTotal = r.absorbed;
        } else if (cappedPiercePct > 0 && cappedShieldPct === 0) {
          const dmg = Math.max(1, Math.floor(actor.maxHp * actor.state.poisonPct * (1 - dotRes)));
          const r = absorbDamageWithShield(actor, dmg, { damageType: 'dot', pierceRatio: 1, ignoresShield: true, isEliteDot: true, minHp: 1, turnNumber, attacker: target, mode: opts?.mode, dungeonRules: opts?.dungeonRules });
          hpLossTotal = r.hpLoss;
          absorbedTotal = r.absorbed;
        } else {
          if (cappedShieldPct > 0) {
            const sDmg = Math.max(1, Math.floor(actor.maxHp * cappedShieldPct * (1 - dotRes)));
            const rS = absorbDamageWithShield(actor, sDmg, { damageType: 'dot', pierceRatio: 0, ignoresShield: false, minHp: 1, turnNumber, attacker: target, mode: opts?.mode, dungeonRules: opts?.dungeonRules });
            hpLossTotal += rS.hpLoss;
            absorbedTotal += rS.absorbed;
          }
          if (cappedPiercePct > 0) {
            const pDmg = Math.max(1, Math.floor(actor.maxHp * cappedPiercePct * (1 - dotRes)));
            const rP = absorbDamageWithShield(actor, pDmg, { damageType: 'dot', pierceRatio: 1, ignoresShield: true, isEliteDot: true, minHp: 1, turnNumber, attacker: target, mode: opts?.mode, dungeonRules: opts?.dungeonRules });
            hpLossTotal += rP.hpLoss;
            absorbedTotal += rP.absorbed;
          }
        }
        const totalDealt = hpLossTotal + absorbedTotal;
        if (actor.state.ultimate?.active) actor.state.ultimate.dmgTaken += totalDealt;
        if (target?.state?.ultimate?.active) {
          target.state.ultimate.dmgDealt += totalDealt;
          target.state.ultimate.poisonTicksApplied = (target.state.ultimate.poisonTicksApplied || 0) + 1;
        }
        const pctDisp = Math.round(actor.state.poisonPct * 100);
        const stackTag = pKeys.length > 1 ? ` ${pKeys.length} nguồn=${pctDisp}%` : '';
        if (!fastMode) {
          let detailTag;
          if (absorbedTotal > 0 && hpLossTotal === 0) {
            detailTag = `khiên chặn ${absorbedTotal.toLocaleString('vi-VN')}`;
          } else if (absorbedTotal > 0) {
            detailTag = `-${hpLossTotal.toLocaleString('vi-VN')} HP, khiên chặn ${absorbedTotal.toLocaleString('vi-VN')}`;
          } else if (cappedPiercePct > 0) {
            detailTag = `-${hpLossTotal.toLocaleString('vi-VN')} HP, bỏ qua khiên`;
          } else {
            detailTag = `-${hpLossTotal.toLocaleString('vi-VN')} HP`;
          }
          pushEv({ actor: actor.id, action: 'dot', skill: `Trúng Độc${stackTag} (${detailTag})` });
        }
        // Chuyển hóa % ST Độc gây ra thành Khiên cho target (caster của độc)
        if (target && target.currentHp > 0 && totalDealt > 0) {
          const p2s = Math.min(0.60, sumV13Prop(getActiveV13List(target), 'poisonToShieldPct'));
          if (p2s > 0) {
            const gainedSh = addShield(target, totalDealt * p2s);
            if (gainedSh > 0 && !fastMode) {
              pushEv({ actor: target.id, action: 'shield_absorb', skill: `Chuyển Độc Thành Khiên +${gainedSh.toLocaleString('vi-VN')}` });
            }
          }
        }
      }
    }
    // Giảm lượt các nguồn Độc có thời hạn (ví dụ Ultimate Độc 2 hiệp)
    let anyExpired = false;
    for (const k of pKeys) {
      if (pMap[k] && Number.isFinite(pMap[k].turns)) {
        pMap[k].turns -= 1;
        if (pMap[k].turns <= 0) {
          delete pMap[k];
          anyExpired = true;
        }
      }
    }
    if (anyExpired) {
      if (Object.keys(pMap).length === 0) {
        actor.state.poisonActive = false;
        actor.state.poisonPct = 0;
        actor.state.poisonTurns = 0;
        actor.state.poisonScaling = null;
        actor.state.poisonIgnoresShield = true;
      } else {
        syncPoisonState(actor, turnNumber);
      }
    }
  } else if (actor.state.poisonActive && (actor.state.poisonPct > 0 || actor.state.poisonScaling)) {
    // Fallback tương thích ngược cho test gán tay state.poisonPct
    if (dotRes < 1) {
      if (actorImmortal) {
        if (!fastMode) pushEv({ actor: actor.id, action: 'immune', skill: 'Kim Thân Miễn Nhiễm Độc' });
      } else {
        if (actor.state.poisonScaling) {
          const sc = actor.state.poisonScaling;
          actor.state.poisonPct = Math.min(sc.max, sc.base + (turnNumber - 1) * sc.step);
        }
        const dmg = Math.floor(actor.maxHp * actor.state.poisonPct * (1 - dotRes));
        const pIgnores = actor.state.poisonIgnoresShield === true;
        const pRes = absorbDamageWithShield(actor, dmg, {
          damageType: 'dot',
          pierceRatio: pIgnores ? 1 : 0,
          ignoresShield: pIgnores,
          isEliteDot: pIgnores,
          minHp: 1,
          turnNumber,
          attacker: target,
          mode: opts?.mode,
          dungeonRules: opts?.dungeonRules,
        });
        if (!fastMode) {
          const detailTag = pRes.absorbed > 0 && pRes.hpLoss === 0
            ? `khiên chặn ${pRes.absorbed.toLocaleString('vi-VN')}`
            : pRes.absorbed > 0
              ? `-${pRes.hpLoss.toLocaleString('vi-VN')} HP, khiên chặn ${pRes.absorbed.toLocaleString('vi-VN')}`
              : pIgnores
                ? `-${pRes.hpLoss.toLocaleString('vi-VN')} HP, bỏ qua khiên`
                : `-${pRes.hpLoss.toLocaleString('vi-VN')} HP`;
          pushEv({ actor: actor.id, action: 'dot', skill: `Trúng Độc (${detailTag})` });
        }
      }
    }
  }

  // 2b. Thiêu Đốt (Burn)
  const bMap = actor.state.burnSources || {};
  const bKeys = Object.keys(bMap);
  if (bKeys.length > 0) {
    if (dotRes < 1) {
      if (actorImmortal) {
        if (!fastMode) pushEv({ actor: actor.id, action: 'immune', skill: 'Kim Thân Miễn Nhiễm Thiêu Đốt' });
      } else {
        let pierceBurnDmg = 0;
        let shieldBurnDmg = 0;
        for (const k of bKeys) {
          const src = bMap[k];
          if (!src || src.turns <= 0 || src.pct <= 0) continue;
          const baseHp = src.mode === 'current' ? actor.currentHp : actor.maxHp;
          const part = Math.floor(baseHp * src.pct * (1 - dotRes));
          if (src.ignoresShield) pierceBurnDmg += part;
          else shieldBurnDmg += part;
        }
        const maxBurnCapDmg = Math.max(1, Math.floor(actor.maxHp * MAX_STACKED_BURN_PCT * (1 - dotRes)));
        let hpLossTotal = 0;
        let absorbedTotal = 0;
        const cappedPierce = pierceBurnDmg > 0 ? Math.max(1, Math.min(maxBurnCapDmg, pierceBurnDmg)) : 0;
        const remainCap = Math.max(0, maxBurnCapDmg - cappedPierce);
        const cappedShield = shieldBurnDmg > 0 && remainCap > 0
          ? Math.max(1, Math.min(remainCap, shieldBurnDmg))
          : 0;
        if (cappedShield > 0) {
          const rS = absorbDamageWithShield(actor, cappedShield, {
            damageType: 'dot',
            pierceRatio: 0,
            ignoresShield: false,
            minHp: 1,
            turnNumber,
            attacker: target,
            mode: opts?.mode,
            dungeonRules: opts?.dungeonRules,
          });
          hpLossTotal += rS.hpLoss;
          absorbedTotal += rS.absorbed;
        }
        if (cappedPierce > 0) {
          const rP = absorbDamageWithShield(actor, cappedPierce, {
            damageType: 'dot',
            pierceRatio: 1,
            ignoresShield: true,
            isEliteDot: true,
            minHp: 1,
            turnNumber,
            attacker: target,
            mode: opts?.mode,
            dungeonRules: opts?.dungeonRules,
          });
          hpLossTotal += rP.hpLoss;
          absorbedTotal += rP.absorbed;
        }
        const totalBurnDealt = hpLossTotal + absorbedTotal;
        if (actor.state.ultimate?.active) actor.state.ultimate.dmgTaken += totalBurnDealt;
        if (target?.state?.ultimate?.active) {
          target.state.ultimate.dmgDealt += totalBurnDealt;
          target.state.ultimate.burnTicksApplied = (target.state.ultimate.burnTicksApplied || 0) + 1;
        }
        const stackTag = bKeys.length > 1 ? ` ${bKeys.length} nguồn` : '';
        if (!fastMode) {
          let detailTag;
          if (absorbedTotal > 0 && hpLossTotal === 0) {
            detailTag = `khiên chặn ${absorbedTotal.toLocaleString('vi-VN')}`;
          } else if (absorbedTotal > 0) {
            detailTag = `-${hpLossTotal.toLocaleString('vi-VN')} HP, khiên chặn ${absorbedTotal.toLocaleString('vi-VN')}`;
          } else if (cappedPierce > 0) {
            detailTag = `-${hpLossTotal.toLocaleString('vi-VN')} HP, bỏ qua khiên`;
          } else {
            detailTag = `-${hpLossTotal.toLocaleString('vi-VN')} HP`;
          }
          pushEv({ actor: actor.id, action: 'dot', skill: `Thiêu Đốt${stackTag} (${detailTag})` });
        }
      }
    }
    for (const k of bKeys) {
      if (bMap[k]) {
        bMap[k].turns -= 1;
        if (bMap[k].turns <= 0) delete bMap[k];
      }
    }
    syncBurnState(actor);
  } else if (actor.state.burnTurns > 0 && actor.state.burnPct > 0) {
    // Fallback tương thích ngược
    const bIgnores = Boolean(actor.state.burnIgnoresShield);
    actor.state.burnTurns -= 1;
    if (dotRes < 1) {
      if (actorImmortal) {
        if (!fastMode) pushEv({ actor: actor.id, action: 'immune', skill: 'Kim Thân Miễn Nhiễm Thiêu Đốt' });
      } else {
        const burnBaseHp = actor.state.burnMode === 'current' ? actor.currentHp : actor.maxHp;
        const dmg = Math.max(1, Math.floor(burnBaseHp * actor.state.burnPct * (1 - dotRes)));
        const bRes = absorbDamageWithShield(actor, dmg, {
          damageType: 'dot',
          pierceRatio: bIgnores ? 1 : 0,
          ignoresShield: bIgnores,
          isEliteDot: bIgnores,
          minHp: 1,
          turnNumber,
          attacker: target,
          mode: opts?.mode,
          dungeonRules: opts?.dungeonRules,
        });
        if (target?.state?.ultimate?.active) {
          target.state.ultimate.burnTicksApplied = (target.state.ultimate.burnTicksApplied || 0) + 1;
        }
        if (!fastMode) {
          const detailTag = bRes.absorbed > 0 && bRes.hpLoss === 0
            ? `khiên chặn ${bRes.absorbed.toLocaleString('vi-VN')}`
            : bRes.absorbed > 0
              ? `-${bRes.hpLoss.toLocaleString('vi-VN')} HP, khiên chặn ${bRes.absorbed.toLocaleString('vi-VN')}`
              : bIgnores
                ? `-${bRes.hpLoss.toLocaleString('vi-VN')} HP, bỏ qua khiên`
                : `-${bRes.hpLoss.toLocaleString('vi-VN')} HP`;
          pushEv({ actor: actor.id, action: 'dot', skill: `Thiêu Đốt (${detailTag})` });
        }
      }
    }
    if (actor.state.burnTurns <= 0) {
      actor.state.burnPct = 0;
      actor.state.burnMode = null;
      actor.state.burnIgnoresShield = false;
    }
  }

  // Kiểm tra khống chế (Choáng / Đóng Băng / Hóa Đá)
  if (actor.state.isStunned) {
    const actorLawSup = isLaw2Superior(actor, target, opts);
    const ccBlockedByLaw2 = actorLawSup && (turnNumber >= 6 || (actor.state?.genesis?.ccTurnsTakenFromLower || 0) >= 1);
    if (isControlImmune(actor, 'cc') || ccBlockedByLaw2) {
      actor.state.isStunned = false;
      if (!fastMode) pushEv({ actor: actor.id, action: 'immune', skill: ccBlockedByLaw2 ? 'Đạo Uy Kháng Khống Chế' : 'Miễn Khống Chế' });
    } else {
      if (actorLawSup && actor.state?.genesis) {
        actor.state.genesis.ccTurnsTakenFromLower = (actor.state.genesis.ccTurnsTakenFromLower || 0) + 1;
      }
      actor.state.isStunned = false;
      result.skipTurn = true;
      if (!fastMode) pushEv({ actor: actor.id, action: 'turn_skip', skill: 'Bị Khống Chế (Mất Lượt)' });
      const genStunTs = triggerGenesisTurnStart(actor, target, rng, turnNumber, { ...opts, onlyPassiveTicks: true });
      if (genStunTs.events?.length && !fastMode) {
        result.events.push(...genStunTs.events);
      }
      return result;
    }
  }

  const targetNameTag = fastMode ? '' : ` → ${target.petName || target.name}`;

  // Hải Dương Tiên Ngư: Thanh Tẩy Linh Triều ở hiệp 1 và mỗi 3 hiệp (xóa 30% Khiên Ver 2.0)
  if (hasPet(actor, 'hai_duong_tien_ngu') && (turnNumber === 1 || (turnNumber - 1) % 3 === 0)) {
    const cleared = [];
    if (target.shield > 0) {
      const cut = Math.max(1, Math.floor(target.shield * 0.30));
      target.shield = Math.max(0, target.shield - cut);
      cleared.push(`30% Khiên (-${cut.toLocaleString('vi-VN')})`);
    }
    if (target.state.atkStacks > 0) {
      target.state.atkStacks -= 1;
      const step = Math.round((target.baseAtk || target.atk) * 0.06);
      target.atk = Math.max(50, target.atk - step);
      target.state.atkBonusApplied = Math.max(0, (target.state.atkBonusApplied || 0) - step);
      cleared.push('1 Buff ATK');
    } else if (target.state.defStacks > 0) {
      target.state.defStacks -= 1;
      const step = Math.round((target.baseDef || target.def) * 0.05);
      target.def = Math.max(50, target.def - step);
      target.state.defBonusApplied = Math.max(0, (target.state.defBonusApplied || 0) - step);
      cleared.push('1 Buff DEF');
    } else if (target.state.damageReductionTurns > 0) {
      target.state.damageReductionTurns = 0;
      target.state.damageReductionPct = 0;
      cleared.push('Buff Giảm ST');
    }
    if (cleared.length > 0) {
      if (!fastMode) pushEv({ actor: actor.id, action: 'cleanse', skill: `Thanh Tẩy Linh Triều${targetNameTag} (Xóa ${cleared.join(' + ')})` });
    }
  }

  // 1c. Giảm thời hạn các buff/debuff tạm của Hướng A & Ultimate
  if (actor.state.copiedStat) {
    actor.state.copiedStat.turns -= 1;
    if (actor.state.copiedStat.turns <= 0) {
      const { key, amount } = actor.state.copiedStat;
      actor[key] = Math.max(10, (actor[key] || 0) - amount);
      actor.state.copiedStat = null;
    }
  }
  if ((actor.state.critDebuffTurns || 0) > 0) actor.state.critDebuffTurns -= 1;
  if ((actor.state.ultDodgeBuffTurns || 0) > 0) actor.state.ultDodgeBuffTurns -= 1;
  if ((actor.state.ultTrueDmgResistTurns || 0) > 0) actor.state.ultTrueDmgResistTurns -= 1;
  if ((actor.state.ultShieldReflectTurns || 0) > 0) actor.state.ultShieldReflectTurns -= 1;
  if (actor.state.ultAtkBuff && actor.state.ultAtkBuff.turns > 0) {
    actor.state.ultAtkBuff.turns -= 1;
    if (actor.state.ultAtkBuff.turns <= 0) {
      actor.atk = Math.max(50, actor.atk - actor.state.ultAtkBuff.amount);
      actor.state.ultAtkBuff = null;
    }
  }
  if (actor.state.ultDefBuff && actor.state.ultDefBuff.turns > 0) {
    actor.state.ultDefBuff.turns -= 1;
    if (actor.state.ultDefBuff.turns <= 0) {
      actor.def = Math.max(50, actor.def - actor.state.ultDefBuff.amount);
      actor.state.ultDefBuff = null;
    }
  }
  if (actor.state.ultSpdBuff && actor.state.ultSpdBuff.turns > 0) {
    actor.state.ultSpdBuff.turns -= 1;
    if (actor.state.ultSpdBuff.turns <= 0) {
      actor.spd = Math.max(10, actor.spd - actor.state.ultSpdBuff.amount);
      actor.state.ultSpdBuff = null;
    }
  }

  // Strip Buff / Siphon HP / Steal Shield / Periodic Shield định kỳ v1.3–v1.7
  const targetImmortal = isCombatantImmortal(target);
  const isTournEnemyActor = isTournamentEnemyUnit(actor);
  let tournTurnStartHealed = 0;
  for (const h of activeV13) {
    if (h.turnShieldInterval && h.turnShieldPct && (turnNumber % h.turnShieldInterval === 0)) {
      const effTurnShieldPct = isTournamentEnemyUnit(actor) ? Math.min(0.06, h.turnShieldPct) : h.turnShieldPct;
      const gained = addShield(actor, actor.maxHp * effTurnShieldPct);
      if (gained > 0) {
        if (!fastMode) pushEv({ actor: actor.id, action: 'shield', skill: `${h.label || h.source} (+${gained.toLocaleString('vi-VN')} Khiên)` });
      }
    }
    if (h.spdToTurnShieldPct > 0 && (!h.turnShieldInterval || turnNumber % h.turnShieldInterval === 0)) {
      const maxCap = Math.floor((actor.maxHp || 1000) * (isTournamentEnemyUnit(actor) ? 0.06 : 0.25));
      const rawSpdShield = Math.floor(getEffectiveCombatSpd(actor) * h.spdToTurnShieldPct);
      const gained = addShield(actor, Math.min(maxCap, rawSpdShield));
      if (gained > 0 && !fastMode) {
        pushEv({ actor: actor.id, action: 'shield', skill: `${h.label || h.source} (+${gained.toLocaleString('vi-VN')} Khiên Tốc)` });
      }
    }
    if (h.turnDefBuffInterval && h.turnDefBuffPct && (turnNumber % h.turnDefBuffInterval === 0)) {
      actor.def += Math.floor(actor.def * h.turnDefBuffPct);
      if (!fastMode) pushEv({ actor: actor.id, action: 'buff', skill: `${h.label || h.source} (+${Math.round(h.turnDefBuffPct * 100)}% DEF)` });
    }
    if (h.stripEnemyBuffInterval && (turnNumber % h.stripEnemyBuffInterval === 0)) {
      if (target.state.atkStacks > 0) {
        target.state.atkStacks -= 1;
        const step = Math.round((target.baseAtk || target.atk) * 0.06);
        target.atk = Math.max(50, target.atk - step);
        target.state.atkBonusApplied = Math.max(0, (target.state.atkBonusApplied || 0) - step);
        if (!fastMode) pushEv({ actor: actor.id, action: 'cleanse', skill: `${h.source}${targetNameTag} (Xóa Buff ATK)` });
      } else if (target.state.defStacks > 0) {
        target.state.defStacks -= 1;
        const step = Math.round((target.baseDef || target.def) * 0.05);
        target.def = Math.max(50, target.def - step);
        target.state.defBonusApplied = Math.max(0, (target.state.defBonusApplied || 0) - step);
        if (!fastMode) pushEv({ actor: actor.id, action: 'cleanse', skill: `${h.source}${targetNameTag} (Xóa Buff DEF)` });
      } else if (target.state.damageReductionTurns > 0) {
        target.state.damageReductionTurns = 0;
        target.state.damageReductionPct = 0;
        if (!fastMode) pushEv({ actor: actor.id, action: 'cleanse', skill: `${h.source}${targetNameTag} (Xóa Giảm ST)` });
      } else if (target.state.earlySpdBonusTurns > 0) {
        target.state.earlySpdBonusTurns = 0;
        target.state.earlySpdBonusPct = 0;
        if (!fastMode) pushEv({ actor: actor.id, action: 'cleanse', skill: `${h.source}${targetNameTag} (Xóa Buff SPD)` });
      }
    }
    if (h.siphonEvery3TurnsPct && (turnNumber === 1 || (turnNumber - 1) % 3 === 0)) {
      if (!targetImmortal) {
        const drained = Math.max(1, Math.floor(target.currentHp * h.siphonEvery3TurnsPct));
        const drainedRes = guardGenesisIncomingHpChange(target, drained, turnNumber, {
          attacker: actor,
          minHp: 1,
          channel: 'siphon',
          mode: opts?.mode,
          dungeonRules: opts?.dungeonRules,
        });
        const remainPct = isTournEnemyActor
          ? Math.max(0, 0.08 - (tournTurnStartHealed / Math.max(1, actor.maxHp || 1)))
          : null;
        const healed = drainedRes.appliedLoss > 0 && (!isTournEnemyActor || remainPct > 0)
          ? applyHeal(
              actor,
              drainedRes.appliedLoss,
              isTournEnemyActor ? { maxPctOfMaxHp: remainPct } : null,
            )
          : 0;
        if (isTournEnemyActor && healed > 0) tournTurnStartHealed += healed;
        if (h.atkDebuffPct && !isControlImmune(target, 'debuff')) {
          applyDebuffSource(target, 'atk', h.id, h.atkDebuffPct, h.atkDebuffTurns || 2);
        }
        if (!fastMode && (healed > 0 || drainedRes.appliedLoss > 0)) {
          pushEv({ actor: actor.id, action: 'siphon', skill: `${h.label || h.source}${targetNameTag} (Hút +${healed.toLocaleString('vi-VN')} HP thẳng máu, bỏ qua khiên)` });
        }
      }
    }
    if (h.stealShieldEvery2TurnsPct && (turnNumber % 2 === 0) && target.shield > 0) {
      const stolen = Math.floor(target.shield * h.stealShieldEvery2TurnsPct);
      if (stolen > 0) {
        target.shield = Math.max(0, target.shield - stolen);
        addShield(actor, stolen);
        if (!fastMode) pushEv({ actor: actor.id, action: 'shield_steal', skill: `${h.label || h.source}${targetNameTag} (Cướp ${stolen.toLocaleString('vi-VN')} Khiên)` });
      }
    }
  }

  if (Number(actor.bossConfig?.turnShieldInterval || 0) > 0 && Number(actor.bossConfig?.turnShieldPct || 0) > 0 && (turnNumber % Number(actor.bossConfig.turnShieldInterval) === 0)) {
    const gained = addShield(actor, actor.maxHp * Number(actor.bossConfig.turnShieldPct));
    if (gained > 0 && !fastMode) {
      pushEv({ actor: actor.id, action: 'shield', skill: `Hộ Thuẫn Linh Mạch (+${gained.toLocaleString('vi-VN')} Khiên)` });
    }
  }

  // Hồi phục HP mỗi hiệp (Pet + Gem + Soul + Boss HAX — cộng dồn mọi nguồn)
  let totalHealPct = 0;
  const healSources = fastMode ? null : [];
  if (Number(actor.bossConfig?.turnHealPct || 0) > 0) {
    const bp = Number(actor.bossConfig.turnHealPct);
    totalHealPct += bp;
    if (healSources) healSources.push(`Linh Mạch ${Math.round(bp * 100)}%`);
  }
  for (const h of activeV13) {
    if (typeof h.turnHealPct === 'number' && h.turnHealPct > 0 && (!h.turnHealInterval || turnNumber % h.turnHealInterval === 0)) {
      totalHealPct += h.turnHealPct;
      if (healSources) healSources.push(`${h.label || h.source} ${Math.round(h.turnHealPct * 100)}%`);
    }
  }
  if (hasPet(actor, 'thanh_truc_tien_loc')) { totalHealPct += 0.08; if (healSources) healSources.push('Linh Mộc 8%'); }
  if (hasPet(actor, 'thanh_long_au_xa')) {
    totalHealPct += 0.10;
    if (healSources) healSources.push('Trường Thanh 10%');
    if (actor.state.defStacks < 4) {
      actor.state.defStacks += 1;
      const deltaDef = Math.round((actor.baseDef || actor.def) * 0.05);
      actor.def += deltaDef;
      actor.state.defBonusApplied = (actor.state.defBonusApplied || 0) + deltaDef;
    }
  }
  if (hasPet(actor, 'bach_ngoc_thien_nga')) { totalHealPct += 0.06; if (healSources) healSources.push('Thiên Nga 6%'); }
  if (hasPet(actor, 'thanh_de_moc_long')) {
    if (!actor.state.atkStacksBySource) actor.state.atkStacksBySource = {};
    const curS = actor.state.atkStacksBySource.thanh_de_moc_long || 0;
    if (curS < 5) {
      actor.state.atkStacksBySource.thanh_de_moc_long = curS + 1;
      actor.state.atkStacks += 1;
      const deltaAtk = Math.round((actor.baseAtk || actor.atk) * 0.08);
      actor.atk += deltaAtk;
      actor.state.atkBonusApplied = (actor.state.atkBonusApplied || 0) + deltaAtk;
    }
  }
  if (hasItem(actor, 'gem_epic_5')) { totalHealPct += 0.09; if (healSources) healSources.push('Trường Sinh 9%'); }
  else if (hasItem(actor, 'gem_rare_2')) { totalHealPct += 0.05; if (healSources) healSources.push('Phù Dung 5%'); }
  else if (hasItem(actor, 'gem_common_1')) { totalHealPct += 0.03; if (healSources) healSources.push('Thanh Linh 3%'); }
  else if (hasItem(actor, 'gem_common_4')) { totalHealPct += 0.02; if (healSources) healSources.push('Lam Thủy 2%'); }
  if (hasItem(actor, 'soul_mythic_5')) { totalHealPct += 0.10; if (healSources) healSources.push('Tinh Quang 10%'); }

  const spdHealFactor = Math.min(0.65, sumV13Prop(activeV13, 'spdToHealBonusPct'));
  const spdHealBoost = spdHealFactor > 0
    ? Math.min(0.65, (getEffectiveCombatSpd(actor) / 1000) * spdHealFactor)
    : 0;
  if (totalHealPct > 0) {
    if (spdHealBoost > 0) {
      totalHealPct *= (1 + spdHealBoost);
      if (healSources) healSources.push(`+${Math.round(spdHealBoost * 100)}% Tốc Dược`);
    }
    const tournRemainPct = isTournEnemyActor
      ? Math.max(0, 0.08 - (tournTurnStartHealed / Math.max(1, actor.maxHp || 1)))
      : 0.08;
    const baseCap = isTournEnemyActor ? tournRemainPct : (actor.bossConfig?.turnHealPct ? 0.35 : 0.22);
    const healCap = isTournEnemyActor ? tournRemainPct : (spdHealBoost > 0 ? Math.max(baseCap, 0.30) : baseCap);
    const healed = healCap > 0
      ? applyHeal(
          actor,
          actor.maxHp * Math.min(healCap, totalHealPct),
          isTournEnemyActor ? { maxPctOfMaxHp: tournRemainPct } : null,
        )
      : 0;
    if (healed > 0 && !fastMode) {
      result.events.push({ actor: actor.id, action: 'heal', skill: `Hồi +${healed.toLocaleString('vi-VN')} HP (${healSources.join(' + ')})` });
    }
  }

  // Cộng dồn ATK theo từng nguồn độc lập (không tranh chấp biến atkStacks giữa Pet và Chiến Hồn!)
  if (!actor.state.atkStacksBySource) actor.state.atkStacksBySource = {};
  if (hasItem(actor, 'soul_epic_1')) {
    const cur = actor.state.atkStacksBySource.soul_epic_1 || 0;
    if (cur < 5) {
      actor.state.atkStacksBySource.soul_epic_1 = cur + 1;
      actor.state.atkStacks += 1;
      const delta = Math.round((actor.baseAtk || actor.atk) * 0.05);
      actor.atk += delta;
      actor.state.atkBonusApplied = (actor.state.atkBonusApplied || 0) + delta;
      if (!fastMode) pushEv({ actor: actor.id, action: 'buff', skill: `Tích Lũy +5% ATK (${cur + 1}/5)` });
    }
  }
  for (const h of activeV13) {
    const maxSt = h.atkStackMax || 5;
    if (h.atkStackPct) {
      const cur = actor.state.atkStacksBySource[h.id] || 0;
      if (cur < maxSt) {
        actor.state.atkStacksBySource[h.id] = cur + 1;
        actor.state.atkStacks += 1;
        const delta = Math.round((actor.baseAtk || actor.atk) * h.atkStackPct);
        actor.atk += delta;
        actor.state.atkBonusApplied = (actor.state.atkBonusApplied || 0) + delta;
        if (!fastMode) pushEv({ actor: actor.id, action: 'buff', skill: `Tích Lũy +${Math.round(h.atkStackPct * 100)}% ATK (${cur + 1}/${maxSt})` });
      }
    }
  }

  // DoT từ Pet kích hoạt thẳng lên target (Xích Xà Hỏa Long 7%, Thái Dương Kim Ô 10% — DoT-A* đi qua Khiên)
  if (!targetImmortal) {
    const targetDotRes = getDotResistance(target);
    if (targetDotRes < 1) {
      if (hasPet(actor, 'xich_xa_hoa_long')) {
        const rawDmg = Math.max(1, Math.floor(target.maxHp * 0.07 * (1 - targetDotRes)));
        const dRes = absorbDamageWithShield(target, rawDmg, { damageType: 'dot', pierceRatio: 0, ignoresShield: false, isEliteDot: false, minHp: 1, turnNumber, attacker: actor, mode: opts?.mode, dungeonRules: opts?.dungeonRules });
        if (!fastMode) pushEv({ actor: actor.id, action: 'dot', skill: `Hỏa Độc Huyết${targetNameTag} (-${dRes.hpLoss.toLocaleString('vi-VN')} HP${dRes.absorbed > 0 ? `, khiên chặn ${dRes.absorbed.toLocaleString('vi-VN')}` : ''})` });
      }
      if (hasPet(actor, 'thai_duong_kim_o')) {
        const rawDmg = Math.max(1, Math.floor(target.maxHp * 0.10 * (1 - targetDotRes)));
        const dRes = absorbDamageWithShield(target, rawDmg, { damageType: 'dot', pierceRatio: 0, ignoresShield: false, isEliteDot: false, minHp: 1, turnNumber, attacker: actor, mode: opts?.mode, dungeonRules: opts?.dungeonRules });
        if (!fastMode) pushEv({ actor: actor.id, action: 'dot', skill: `Chân Hỏa Phần Thiên${targetNameTag} (-${dRes.hpLoss.toLocaleString('vi-VN')} HP${dRes.absorbed > 0 ? `, khiên chặn ${dRes.absorbed.toLocaleString('vi-VN')}` : ''})` });
      }
    }
  }

  const finalizeGenesisTurnStart = () => {
    const genTs = triggerGenesisTurnStart(actor, target, rng, turnNumber, opts);
    if (genTs.events?.length && !fastMode) {
      result.events.push(...genTs.events);
    }
    return result;
  };

  // Mị Hoặc / Hỗn Loạn (soul_mythic_1 40%, tinh_khong_da_thao 35% & cộng gộp độc lập v1.3/v1.7 charmPct)
  // Định Luật 2: Chặn Mị Hoặc cấp thấp lên bậc Hồn Nguyên trở lên
  const targetHaxProc = getHaxProcMultiplier(target);
  const blockLowerCharm = isLaw2Superior(actor, target, opts);
  if (!blockLowerCharm && hasItem(target, 'soul_mythic_1')) {
    const charmChance = Math.min(0.60, 0.40 * targetHaxProc);
    if (rng() < charmChance) {
      const res = rollControlResist(actor, rng, 'charm');
      if (!res.resisted) {
        result.attackSelf = true;
        if (!fastMode) pushEv({ actor: actor.id, action: 'charm', skill: 'Mị Hoặc Chúng Sinh (Tự Đánh Bản Thân)' });
        return finalizeGenesisTurnStart();
      }
      if (!actorImmortal) {
        const backlashDmg = Math.max(1, Math.floor(actor.maxHp * 0.10));
        const bkRes = guardGenesisIncomingHpChange(actor, backlashDmg, turnNumber, {
          attacker: target,
          minHp: 1,
          channel: 'charm_backlash',
          mode: opts?.mode,
          dungeonRules: opts?.dungeonRules,
        });
        if (!isControlImmune(actor, 'debuff')) {
          applyDebuffSource(actor, 'atk', 'soul_mythic_1_backlash', 0.20, 2);
        }
        if (!fastMode && bkRes.appliedLoss > 0) pushEv({
          actor: actor.id,
          action: 'charm_backlash',
          skill: `Mị Hoặc Phản Phệ (Kháng Mị → -${bkRes.appliedLoss.toLocaleString('vi-VN')} HP thẳng máu, bỏ qua khiên & -20% ATK 2 hiệp)`,
        });
      }
    }
  }

  if (!blockLowerCharm && hasPet(target, 'tinh_khong_da_thao')) {
    const res = rollControlResist(actor, rng, 'charm');
    if (!res.resisted && rng() < Math.min(0.55, 0.35 * targetHaxProc)) {
      result.attackSelf = true;
      if (!fastMode) pushEv({ actor: actor.id, action: 'confusion', skill: 'Hư Không Hỗn Loạn (Tự Đánh Bản Thân)' });
      return finalizeGenesisTurnStart();
    }
  }

  const targetV13 = getActiveV13List(target);
  const v13Charm = blockLowerCharm ? 0 : combineIndepProbV13(targetV13, 'charmPct');
  if (v13Charm > 0) {
    const res = rollControlResist(actor, rng, 'charm');
    if (!res.resisted && rng() < Math.min(0.60, v13Charm * targetHaxProc)) {
      result.attackSelf = true;
      if (!fastMode) pushEv({ actor: actor.id, action: 'charm', skill: 'Mị Ảnh Huyễn Hoặc (Tự Đánh Bản Thân)' });
      return finalizeGenesisTurnStart();
    }
  }

  // « Thái Sơ Thời Không Ma Thần Hồn » (soul_mythic_2): Thời Không Đình Chỉ (đi 2 lượt 1 lần/trận)
  if (!actor.state.doubleTurnUsed && hasItem(actor, 'soul_mythic_2')) {
    actor.state.doubleTurnUsed = true;
    actor.state.isDoubleTurn = true;
    if (!fastMode) pushEv({ actor: actor.id, action: 'double_turn', skill: 'Thời Không Đình Chỉ (2 Lượt Liên Hoàn)' });
  }

  return finalizeGenesisTurnStart();
}

/**
 * Tính toán Né Tránh (kèm Xuyên Né chủ động / Bạo / extraStrike.dodgeIgnore / Linh Vực) & hiệu ứng khi Né.
 */
export function evaluateTargetDodgePhase(actor, target, rng, opts = {}) {
  const fastMode = Boolean(opts?.fastMode);
  const checkGuaranteed = opts?.checkGuaranteedDodge !== false;
  const actorV13 = getActiveV13List(actor);
  const targetV13 = getActiveV13List(target);
  const actorDomOwn = getDomainOwnBuffs(actor);
  const targetDomOwn = getDomainOwnBuffs(target);

  if (checkGuaranteed && !opts?.forcedDodgeIgnore && (target.state?.guaranteedDodgeHits || 0) > 0) {
    target.state.guaranteedDodgeHits -= 1;
    onGenesisDodgeSuccess(target);
    return {
      damage: 0, isCrit: false, isMiss: true, isDodged: true,
      shieldPiercePct: 0, lifestealPct: 0, onHitMaxHpHealPct: 0,
      applyOnHitEffects: null, instantExecute: false,
      haxTriggered: fastMode ? null : 'Thân Pháp Tuyệt Đối (Né 100%)',
    };
  }

  const effActorSpd = getEffectiveCombatSpd(actor);
  const effTargetSpd = getEffectiveCombatSpd(target);
  const spdLeadDodgeMax = Math.min(0.35, sumV13Prop(targetV13, 'spdLeadDodgeMaxPct'));
  let spdLeadDodgeBonus = 0;
  if (spdLeadDodgeMax > 0) {
    const leadRatio = Math.max(0, (effTargetSpd - effActorSpd) / Math.max(1, effActorSpd));
    const spdDodgeFactor = Math.min(1.0, 0.35 + (leadRatio / 0.50) * 0.65);
    spdLeadDodgeBonus = spdLeadDodgeMax * spdDodgeFactor;
  }

  let rawDodge = sumV13Prop(targetV13, 'dodgePct')
    + spdLeadDodgeBonus
    + Number(targetDomOwn.dodgeBonusPct || 0)
    + (target.state?.ultDodgeBuffTurns > 0 ? Number(target.state.ultDodgeBuffPct || 0) : 0)
    + getGenesisDodgeBonus(target, actor, opts);
  if (hasPet(target, 'thai_am_ngoc_tho')) rawDodge += 0.30;
  if (hasPet(target, 'phong_vu_tieu_tuoc')) rawDodge += 0.12;
  if (hasItem(target, 'soul_epic_5')) rawDodge += 0.25;
  if (hasItem(target, 'weapon_rare_4')) rawDodge += 0.10;
  if (hasItem(target, 'soul_common_2')) rawDodge += 0.05;

  // Guard 4 Pre-Cap Routing: Lôi b2 (evasionScalePct) & Hư Không b3 (phaseTempoScalePct) amplify existing Evasion BEFORE 55% hard cap!
  const targetPtMods = getPhapTuongMods(target);
  const ptEvadeAmp = Number(targetPtMods.evasionScalePct || 0) + Number(targetPtMods.phaseTempoScalePct || 0);
  if (ptEvadeAmp > 0 && rawDodge > 0) {
    rawDodge = rawDodge * (1 + ptEvadeAmp);
  }

  // SPD Advantage Accuracy: +4% per 10% SPD lead (max +20%) reduces enemy dodge
  const actorPtPhaseAmp = Number(getPhapTuongMods(actor).phaseTempoScalePct || 0);
  const spdLeadAcc = effActorSpd > effTargetSpd
    ? Math.min(0.25, Math.floor(((effActorSpd - effTargetSpd) / Math.max(1, effTargetSpd)) / 0.10) * 0.04 * (1 + actorPtPhaseAmp))
    : 0;
  rawDodge = Math.max(0, rawDodge - spdLeadAcc);

  const anyDodgeIgnore = maxV13Prop(actorV13, 'dodgeIgnorePct');
  const critDodgeIgnore = opts?.isCrit ? maxV13Prop(actorV13, 'critDodgeIgnorePct') : 0;
  const strikeDodgeIgnore = Math.min(1, Math.max(0, Number(opts?.extraDodgeIgnorePct || 0)));
  const domDodgeIgnore = Number(actorDomOwn.dodgeIgnorePct || 0);
  const totalDodgeIgnore = Math.min(0.90, Math.max(anyDodgeIgnore, critDodgeIgnore, strikeDodgeIgnore) + domDodgeIgnore);
  if (totalDodgeIgnore > 0) rawDodge *= Math.max(0.10, 1 - totalDodgeIgnore);
  rawDodge *= Math.max(0, Number(opts?.dodgeMult ?? 1));
  if (opts?.forcedDodgeIgnore) rawDodge = 0;

  // Guard 4 Hard Cap: Evasion strictly <= 55% (0.55) even at 400% MAX Thái Sơ! Overflow -> Graze (<= 0.20, 50% DMG).
  const evadeCap = Math.min(0.55, 0.45 + sumV13Prop(targetV13, 'dodgeCapBonus'));
  const dodgeChance = Math.min(evadeCap, Number.isFinite(rawDodge) ? rawDodge : 0);
  const overflow = Math.max(0, rawDodge - evadeCap);
  const grazeChance = Math.min(0.20, overflow * 0.50);

  if (dodgeChance <= 0 && grazeChance <= 0) return null;
  const roll = rng();
  if (roll >= dodgeChance + grazeChance) return null;

  if (roll >= dodgeChance) {
    return {
      isGraze: true,
      grazeMult: 0.50,
      damage: 0,
      isCrit: false,
      isMiss: false,
      isDodged: false,
      haxTriggered: fastMode ? null : 'Sượt Đòn (Graze -50% ST)',
    };
  }

  onGenesisDodgeSuccess(target);

  const currentTurn = Number(opts?.turnNumber || target.state?.turnCount || actor.state?.turnCount || 1);
  const dodgeStealBlocked = isLaw2Superior(actor, target, opts);
  for (const e of targetV13) {
    if (e.onDodgeStealAtkPct) {
      if (dodgeStealBlocked && currentTurn >= 3) continue;
      if (!Array.isArray(target.state.dodgeStealStacks)) target.state.dodgeStealStacks = [];
      const maxStacks = Number(e.onDodgeStealMaxStacks || 3);
      const duration = Number(e.onDodgeStealTurns || 3);
      const alreadyTriggeredThisTurn = target.state.dodgeStealLastTurn === currentTurn;
      if (!alreadyTriggeredThisTurn && target.state.dodgeStealStacks.length < maxStacks) {
        const damp = dodgeStealBlocked ? 0.20 : 1.0;
        const rawStolen = Math.floor(actor.atk * e.onDodgeStealAtkPct * damp);
        const prevVictimAtk = actor.atk;
        actor.atk = Math.max(50, actor.atk - rawStolen);
        const actualStolen = Math.max(0, prevVictimAtk - actor.atk);
        if (actualStolen > 0) {
          target.atk += actualStolen;
          target.state.dodgeStealLastTurn = currentTurn;
          target.state.dodgeStealStacks.push({
            sourceId: e.id || 'dodge_steal',
            amount: actualStolen,
            turns: duration,
            victim: actor,
            thief: target,
          });
        }
      }
    }
    if (e.onDodgeHealPct) {
      const dodgeHealTurn = Number(opts?.turnNumber ?? opts?.turn ?? target.state?._currentTurn ?? target.state?.turnCount ?? actor.state?.turnCount ?? 1);
      if (target.state._dodgeHealTurn !== dodgeHealTurn) {
        target.state._dodgeHealTurn = dodgeHealTurn;
        target.state._dodgeHealPctUsed = 0;
      }
      const usedPct = Number(target.state._dodgeHealPctUsed || 0);
      const remainPct = Math.max(0, 0.16 - usedPct);
      const grantPct = Number(Math.min(Number(e.onDodgeHealPct), remainPct).toFixed(6));
      if (grantPct > 0) {
        target.state._dodgeHealPctUsed = Number((usedPct + grantPct).toFixed(6));
        applyHeal(target, target.maxHp * grantPct);
      }
    }
    if (e.onDodgeAtkBuffPct) {
      const rawCap = Number(e.onDodgeAtkBuffMax || 0.36);
      const normalizedCap = rawCap > 1 ? rawCap * Number(e.onDodgeAtkBuffPct) : rawCap;
      const cap = Math.min(0.60, Math.max(0, normalizedCap));
      target.state._dodgeAtkSum = Number(target.state._dodgeAtkSum || 0);
      if (target.state._dodgeAtkSum < cap) {
        const addRate = Number(Math.min(Number(e.onDodgeAtkBuffPct), cap - target.state._dodgeAtkSum).toFixed(6));
        target.state._dodgeAtkSum = Number((target.state._dodgeAtkSum + addRate).toFixed(6));
        const refBaseAtk = Math.max(1, Number(target.baseAtk || target.atk || 0));
        const addAtk = Math.floor(refBaseAtk * addRate + 1e-9);
        target.atk += addAtk;
        target.state._dodgeAtkAdded = Number(target.state._dodgeAtkAdded || 0) + addAtk;
      }
    }
  }

  let bestCounter = null;
  if (hasPet(target, 'thai_am_ngoc_tho')) {
    bestCounter = { ratio: 0.80, pierce: 0, label: 'Nguyệt Hoa Phản Công (80% ATK)' };
  }
  for (const e of targetV13) {
    if (e.dodgeCounterAtkRatio > 0) {
      const cappedPierce = clampSubStrikeDefPierce(e.dodgeCounterDefPierce || 0, e, target);
      const better = !bestCounter
        || e.dodgeCounterAtkRatio > bestCounter.ratio
        || (e.dodgeCounterAtkRatio === bestCounter.ratio && cappedPierce > bestCounter.pierce);
      if (better) {
        bestCounter = {
          ratio: e.dodgeCounterAtkRatio,
          pierce: cappedPierce,
          label: e.dodgeCounterLabel || e.label || e.source,
        };
      }
    }
  }
  if (hasItem(target, 'soul_epic_5')) target.state.nextHitBonusPct += 15;
  const triggerCounter = Boolean(bestCounter);
  return {
    damage: 0,
    isCrit: false,
    isMiss: true,
    isDodged: true,
    triggerCounter,
    counterAtkRatio: bestCounter?.ratio || 0,
    counterDefPierce: bestCounter?.pierce || 0,
    counterLabel: bestCounter?.label || null,
    shieldPiercePct: 0,
    lifestealPct: 0,
    onHitMaxHpHealPct: 0,
    applyOnHitEffects: null,
    instantExecute: false,
    haxTriggered: fastMode
      ? null
      : (bestCounter ? `${bestCounter.label} (Né & Phản Công)` : 'Thân Pháp Né Đòn'),
  };
}

/**
 * Tính tổng ATK chuyển hóa từ DEF (defToAtkPct <= 0.65) và SPD thực chiến (spdToAtkPct <= 0.65).
 */
export function getConvertedBonusAtk(actor) {
  if (!actor) return 0;
  const actorV13 = getActiveV13List(actor);
  const actorDomOwn = getDomainOwnBuffs(actor);
  const defToAtkPct = Math.min(0.65, sumV13Prop(actorV13, 'defToAtkPct') + Number(actorDomOwn.defToAtkPct || 0));
  const spdToAtkPct = Math.min(0.65, sumV13Prop(actorV13, 'spdToAtkPct') + Number(actorDomOwn.spdToAtkPct || 0));
  const defToAtk = defToAtkPct > 0 ? Math.floor((actor.def || 0) * defToAtkPct) : 0;
  const spdToAtk = spdToAtkPct > 0 ? Math.floor(getEffectiveCombatSpd(actor) * spdToAtkPct) : 0;
  return defToAtk + spdToAtk;
}

/**
 * Tính tổng DEF chuyển hóa từ SPD thực chiến (spdToDefPct <= 0.65).
 * Nếu statsCompiler đã cộng khi compile chỉ số nền, chỉ cộng phần SPD thực chiến vượt thêm trong trận.
 */
export function getConvertedBonusDef(target) {
  if (!target) return 0;
  const targetV13 = getActiveV13List(target);
  const spdToDefPct = Math.min(0.65, sumV13Prop(targetV13, 'spdToDefPct'));
  if (spdToDefPct <= 0) return 0;
  const effSpd = getEffectiveCombatSpd(target);
  if (target.state?._compiledSpdToDefApplied) {
    const baseCompiledSpd = Number(target.baseSpd ?? target.spd ?? 0);
    const excessSpd = Math.max(0, effSpd - baseCompiledSpd);
    return excessSpd > 0 ? Math.floor(excessSpd * spdToDefPct) : 0;
  }
  return Math.floor(effSpd * spdToDefPct);
}

/**
 * Kiểm tra điều kiện kích hoạt đòn đánh bổ sung (extraStrike):
 * hỗ trợ always, spdLeadThreshold (SPD hơn địch >= X% -> tất định 2 đòn/hiệp), everyNTurns, và chance.
 */
export function shouldTriggerExtraStrike(es, actor, target, turnNumber, rng, haxMult = 1) {
  if (!es) return false;
  if (es.always === true) return true;
  if (typeof es.spdLeadThreshold === 'number' && es.spdLeadThreshold > 0) {
    const mySpd = getEffectiveCombatSpd(actor);
    const foeSpd = Math.max(1, getEffectiveCombatSpd(target));
    if (mySpd >= foeSpd * (1 + es.spdLeadThreshold)) return true;
    return (es.chance || 0) > 0 ? (rng() < Math.min(0.60, Number(es.chance) * haxMult)) : false;
  }
  if (es.everyNTurns > 0) return turnNumber % es.everyNTurns === 0;
  return rng() < Math.min(0.60, (es.chance || 0) * haxMult);
}

/**
 * Giai đoạn 3: Tính toán ra đòn (onAttack)
 */
export function triggerAttackPhase(actor, target, baseDamage, rng, elemData = { multiplier: 1, isTrueDamage: false }, opts = {}) {
  const fastMode = Boolean(opts?.fastMode);
  const haxNotes = fastMode ? null : [];
  const pushNote = (s) => { if (haxNotes) haxNotes.push(s); };
  const turnNumber = Number(opts?.turnNumber || actor.state?.turnCount || 1);
  const lawSup = getLaw2OffensiveSuppression(actor, target, turnNumber, opts);
  const genHitCtx = triggerGenesisPreAttack(actor, target, {
    critRateAdd: 0,
    critDmgBonusPct: 0,
    defPiercePct: 0,
    shieldPiercePct: 0,
    ignoreEnemyDmgRedPct: 0,
    dodgeIgnorePct: 0,
    forcedDodgeIgnore: Boolean(opts?.forcedDodgeIgnore),
    bypassGuaranteedDodge: false,
    shieldDamageMult: 1.0,
    lifestealPct: 0,
    dmgMult: 1.0,
    minElemMultiplier: 0,
    bonusTrueDmg: 0,
  }, rng, { ...opts, turnNumber });
  if (haxNotes && Array.isArray(genHitCtx.notes) && genHitCtx.notes.length > 0) {
    haxNotes.push(...genHitCtx.notes);
  }
  const effElemMult = Math.max(Number(elemData.multiplier || 1), Number(genHitCtx.minElemMultiplier || 0));

  const actorV13 = getActiveV13List(actor);
  const targetV13 = getActiveV13List(target);
  const actorDomOwn = getDomainOwnBuffs(actor);
  const actorDomInDeb = getDomainIncomingDebuffs(actor);
  const targetDomOwn = getDomainOwnBuffs(target);
  const targetDomInDeb = getDomainIncomingDebuffs(target);
  const actorHaxProc = getHaxProcMultiplier(actor) * (1 + Number(getPhapTuongMods(actor).veinDisruptCooldownScalePct || 0) * 0.5);
  const domHaxDmgBonus = Number(actorDomOwn.haxDamageBonusPct || 0) + Number(getPhapTuongMods(actor).skillPurityScalePct || 0);

  // 1. Kiểm tra Mù Lòa Thái Dương & Giảm Chính Xác
  if (actor.state.blindTurns > 0) {
    actor.state.blindTurns -= 1;
    if (!genHitCtx.forcedDodgeIgnore && !lawSup.ignoreDodge && !isControlImmune(actor, 'blind') && rng() < 0.55) {
      return {
        damage: 0,
        isCrit: false,
        isMiss: true,
        isDodged: false,
        shieldPiercePct: 0,
        lifestealPct: 0,
        onHitMaxHpHealPct: 0,
        applyOnHitEffects: null,
        instantExecute: false,
        haxTriggered: fastMode ? null : 'Mù Lòa Thái Dương (Đánh Trượt)',
      };
    }
  }

  const actorAccPierce = Math.min(0.90,
    maxV13Prop(actorV13, 'dodgeIgnorePct')
    + Number(actorDomOwn.dodgeIgnorePct || 0)
    + sumV13Prop(actorV13, 'flatAccuracyBonus'));
  const accPenaltyRaw = (actor.state.enemyAccDebuffPct || 0)
    + Number(actorDomInDeb.accuracyDownPct || 0)
    - sumV13Prop(actorV13, 'flatAccuracyBonus');
  const accPenalty = Math.max(0, accPenaltyRaw * Math.max(0.10, 1 - maxV13Prop(actorV13, 'dodgeIgnorePct')));
  if (!genHitCtx.forcedDodgeIgnore && !lawSup.ignoreDodge && accPenalty > 0 && !isControlImmune(actor, 'blind') && rng() < Math.min(0.45, accPenalty)) {
    return {
      damage: 0,
      isCrit: false,
      isMiss: true,
      isDodged: false,
      shieldPiercePct: 0,
      lifestealPct: 0,
      onHitMaxHpHealPct: 0,
      applyOnHitEffects: null,
      instantExecute: false,
      haxTriggered: fastMode ? null : 'Nhiễu Loạn Chính Xác (Đánh Trượt)',
    };
  }

  // 1b. Né tuyệt đối (từ Ultimate) & Mù nội tại (passiveBlindChance — xuyên bởi dodgeIgnorePct/flatAccuracyBonus)
  if (!genHitCtx.forcedDodgeIgnore && !genHitCtx.bypassGuaranteedDodge && !lawSup.bypassGuaranteedDodge && (target.state?.guaranteedDodgeHits || 0) > 0) {
    target.state.guaranteedDodgeHits -= 1;
    onGenesisDodgeSuccess(target);
    return {
      damage: 0, isCrit: false, isMiss: true, isDodged: true,
      shieldPiercePct: 0, lifestealPct: 0, onHitMaxHpHealPct: 0,
      applyOnHitEffects: null, instantExecute: false,
      haxTriggered: fastMode ? null : 'Thân Pháp Tuyệt Đối (Né 100%)',
    };
  }
  const targetPassiveBlind = maxV13Prop(targetV13, 'passiveBlindChance')
    * (lawSup.passiveBlindMult ?? 1)
    * Math.max(0.10, 1 - actorAccPierce);
  if (!genHitCtx.forcedDodgeIgnore && !lawSup.ignoreDodge && targetPassiveBlind > 0 && !isControlImmune(actor, 'blind') && rng() < targetPassiveBlind) {
    return {
      damage: 0, isCrit: false, isMiss: true, isDodged: false,
      shieldPiercePct: 0, lifestealPct: 0, onHitMaxHpHealPct: 0,
      applyOnHitEffects: null, instantExecute: false,
      haxTriggered: fastMode ? null : 'Ảo Ảnh Đánh Hụt',
    };
  }

  const actorPtMods = getPhapTuongMods(actor);
  const ptCritScale = 1 + Number(actorPtMods.critRateScalePct || 0);
  const alreadyPreScaled = Boolean(actor.ptCritRatePreScaled || actor.state?._ptCritRatePreScaled);
  const baseCritPart = alreadyPreScaled ? (actor.critRate || 0.05) : (actor.critRate || 0.05) * ptCritScale;
  const genCritPart = Number(genHitCtx.critRateAdd || 0) * ptCritScale;
  const rawEffCrit = baseCritPart + genCritPart - (actor.state?.critDebuffTurns > 0 ? (actor.state.critDebuffPct || 0) : 0);
  // Guard 4 Hard Cap: effective critRate strictly <= 95% (0.95) even at 400% MAX Thái Sơ! (Applied ONCE, never squared!)
  const effCritRate = Math.max(0.01, Math.min(0.95, Number.isFinite(rawEffCrit) ? rawEffCrit : 0.05));
  let isCrit = rng() < effCritRate;

  // 2. Tính tổng Né Tránh & Graze của target
  const dodgeRes = evaluateTargetDodgePhase(actor, target, rng, {
    isCrit,
    extraDodgeIgnorePct: Math.max(opts?.extraDodgeIgnorePct || 0, genHitCtx.dodgeIgnorePct || 0),
    forcedDodgeIgnore: Boolean(opts?.forcedDodgeIgnore || genHitCtx.forcedDodgeIgnore),
    dodgeMult: lawSup.dodgeMult ?? 1,
    turnNumber,
    mode: opts?.mode,
    dungeonRules: opts?.dungeonRules,
    fastMode,
    checkGuaranteedDodge: false,
  });
  if (dodgeRes && !dodgeRes.isGraze) return dodgeRes;
  const isGraze = Boolean(dodgeRes?.isGraze);
  if (isGraze) {
    isCrit = false;
    if (dodgeRes.haxTriggered) pushNote(dodgeRes.haxTriggered);
  }

  // 3. Áp dụng debuff ATK/DEF & Xuyên Giáp (Hyperbolic DEF M=2.00, K=10000)
  const convertedBonusAtk = getConvertedBonusAtk(actor);
  const effectiveAtk = Math.max(50, Math.round((actor.atk + convertedBonusAtk) * (1 - Math.min(0.65, actor.state.atkDebuffPct || 0))));
  const totalDefRed = Math.min(0.75, (target.state.defDebuffPct || 0) + Number(targetDomInDeb.defReductionPct || 0));
  const convertedBonusDef = elemData.isTrueDamage ? 0 : getConvertedBonusDef(target);
  const baseDefTarget = elemData.isTrueDamage ? 0 : Math.max(0, Math.round((target.def + convertedBonusDef) * (1 - totalDefRed)));

  const targetAntiPierceCut = getGenesisAntiPierceCut(target, actor, turnNumber, opts);
  const defPierceRes = computeEffectiveDefPiercePct(actor, {
    elemData,
    genDefPiercePct: Number(genHitCtx.defPiercePct || 0),
    isCrit,
    includeActorPassives: true,
    targetAntiPierceCut,
    fastMode,
  });
  const defPiercePct = defPierceRes.defPiercePct;
  if (!fastMode && defPierceRes.notes.length > 0) {
    for (let i = 0; i < defPierceRes.notes.length; i += 1) {
      pushNote(defPierceRes.notes[i]);
    }
  }

  const effectiveTargetDef = Math.floor(baseDefTarget * (1 - defPiercePct));
  const defMit = effectiveTargetDef / (effectiveTargetDef + 10000);
  let damage = Math.max(50, Math.floor(effectiveAtk * 2.00 * (1 - defMit) * effElemMult));
  if (isGraze) {
    damage = Math.max(25, Math.floor(damage * (dodgeRes?.grazeMult || 0.50)));
  }

  // 4. Buff sát thương có điều kiện (cũ + v1.3 + v1.7)
  if (!actor.state.firstStrikeDone && hasItem(actor, 'weapon_common_5')) {
    damage = Math.floor(damage * 1.15);
    if (!fastMode) pushNote('Đòn Đầu +15% ST');
  }
  if (!actor.state.firstStrikeDone && hasItem(actor, 'soul_rare_1')) {
    damage = Math.floor(damage * 1.15);
    if (!fastMode) pushNote('Tấn Lôi Tiên Phát +15% ST');
  }
  actor.state.firstStrikeDone = true;

  const effActorSpd = getEffectiveCombatSpd(actor);
  const effTargetSpd = getEffectiveCombatSpd(target);
  if (hasItem(actor, 'weapon_common_2') && effActorSpd > effTargetSpd) damage = Math.floor(damage * 1.08);
  if (hasItem(actor, 'soul_common_1') && effActorSpd >= effTargetSpd) damage = Math.floor(damage * 1.06);
  if (hasItem(actor, 'weapon_common_3') && rng() < 0.15) {
    damage += Math.floor(effectiveAtk * 0.25);
    if (!fastMode) pushNote('Song Đao Liên Kích');
  }
  if (actor.state.nextHitBonusPct > 0) {
    damage = Math.floor(damage * (1 + actor.state.nextHitBonusPct / 100));
    if (!fastMode) pushNote(`Phản Kích +${actor.state.nextHitBonusPct}% ST`);
    actor.state.nextHitBonusPct = 0;
  }

  const targetTrueRes = getTrueDamageResistPct(target, actor, turnNumber, opts);
  for (const h of actorV13) {
    if (h.shieldActiveAtkBonusPct && actor.shield > 0) {
      damage = Math.floor(damage * (1 + h.shieldActiveAtkBonusPct));
    }
    if (h.domainActiveDmgBonusPct && actor.domainRuntime?.own?.active) {
      damage = Math.floor(damage * (1 + h.domainActiveDmgBonusPct));
    }
    if (h.antiShieldDmgBonusPct && target.shield > 0) {
      damage = Math.floor(damage * (1 + h.antiShieldDmgBonusPct));
      if (!fastMode) pushNote(`Phá Khiên +${Math.round(h.antiShieldDmgBonusPct * 100)}% ST`);
    }
    if (h.highHpThreshold && h.highHpBonusDmgPct && target.currentHp > target.maxHp * h.highHpThreshold) {
      damage = Math.floor(damage * (1 + h.highHpBonusDmgPct));
    }
    if (h.lowHpThreshold && h.lowHpBonusDmgPct && actor.currentHp < actor.maxHp * h.lowHpThreshold) {
      damage = Math.floor(damage * (1 + h.lowHpBonusDmgPct));
    }
    if (h.lowEnemyHpThreshold && h.lowEnemyHpBonusDmgPct && target.currentHp < target.maxHp * h.lowEnemyHpThreshold) {
      damage = Math.floor(damage * (1 + h.lowEnemyHpBonusDmgPct));
    }
    if (h.vsElements && h.vsElementBonusDmgPct && h.vsElements.includes(target.element)) {
      damage = Math.floor(damage * (1 + h.vsElementBonusDmgPct));
    }
    if (h.bonusTrueAtkPct) {
      damage += Math.floor(effectiveAtk * h.bonusTrueAtkPct * (1 + domHaxDmgBonus) * (1 - targetTrueRes));
    }
    if (h.spdAdvShockTrueDmgPct > 0) {
      const spdLead = Math.max(0, effActorSpd - effTargetSpd);
      if (spdLead > 0) {
        const rawShock = Math.min(Math.floor(effectiveAtk * 0.95), Math.floor(spdLead * h.spdAdvShockTrueDmgPct));
        const shockDmg = Math.max(0, Math.floor(rawShock * (1 + domHaxDmgBonus) * (1 - targetTrueRes)));
        if (shockDmg > 0) {
          damage += shockDmg;
          if (!fastMode) pushNote(`Lôi Tốc Chênh +${shockDmg.toLocaleString('vi-VN')}`);
        }
      }
    }
    if (h.bonusMaxHpDmgPct) {
      const turnNum = Number(opts?.turnNumber || 1);
      const intOk = !h.bonusMaxHpInterval || (turnNum % h.bonusMaxHpInterval === 0);
      if (intOk) {
        damage += Math.floor(target.maxHp * h.bonusMaxHpDmgPct * (1 + domHaxDmgBonus) * (1 - targetTrueRes));
      }
    }
  }

  if (hasPet(actor, 'viem_nguc_khuyen') && actor.currentHp < actor.maxHp * 0.35) {
    damage = Math.floor(damage * 1.75);
    if (!fastMode) pushNote('Cuồng Nộ ×1.75');
  }
  if (hasPet(actor, 'huyet_nguyet_linh_dieu') && target.currentHp < target.maxHp * 0.50) {
    damage = Math.floor(damage * 1.30);
    if (!fastMode) pushNote('Huyết Ấn +30% ST');
  }
  if (hasItem(actor, 'soul_rare_3') && actor.currentHp < actor.maxHp * 0.50) {
    damage = Math.floor(damage * 1.20);
    if (!fastMode) pushNote('Cuồng Bạo +20% ST');
  }
  if (hasPet(actor, 'man_da_la_linh_thu') && !isLaw2Superior(target, actor, opts)) {
    const drain = Math.floor(target.currentHp * 0.15);
    damage += drain;
    const healed = applyHeal(actor, drain);
    if (!fastMode) pushNote(`Ký Sinh (+${healed.toLocaleString('vi-VN')} HP)`);
  }

  if (actor.state.enemyDmgDebuffTurns > 0 && actor.state.enemyDmgDebuffPct > 0) {
    damage = Math.floor(damage * (1 - actor.state.enemyDmgDebuffPct));
  }
  if (actor.state?.vampModeShock === true && isVampirePetType(actor.petType) && !isLaw2Superior(target, actor, opts)) {
    const shockMult = Number(V30_VAMPIRE_MODE_SHOCK_MULT_BY_PET[actor.petType] || 0.28);
    damage = Math.floor(damage * (1 + shockMult));
    if (!fastMode) pushNote(`Mode Shock +${Math.round(shockMult * 100)}% ST`);
  }
  if (genHitCtx.dmgMult && genHitCtx.dmgMult !== 1) {
    damage = Math.max(50, Math.floor(damage * genHitCtx.dmgMult));
  }
  const genBonusTrue = Number(genHitCtx.bonusTrueDmg || 0) + Number(genHitCtx.bonusTrueDamage || 0);
  if (genBonusTrue > 0) {
    const ptGenScale = 1 + Number(actorPtMods.ultimateGenesisScalePct || 0);
    damage += Math.floor(genBonusTrue * ptGenScale * Math.max(0, 1 - targetTrueRes));
  }
  // Hư Không b2 (entropyStripScalePct) & Ám b3 (executeLowHpScalePct) proportional combat damage amplifiers
  if (Number(actorPtMods.entropyStripScalePct || 0) > 0 && target.shield > 0) {
    damage = Math.floor(damage * (1 + Math.min(0.45, Number(actorPtMods.entropyStripScalePct) * 0.4)));
  }
  if (Number(actorPtMods.executeLowHpScalePct || 0) > 0 && target.currentHp < target.maxHp * 0.40) {
    damage = Math.floor(damage * (1 + Math.min(0.50, Number(actorPtMods.executeLowHpScalePct) * 0.45)));
  }

  let critLifestealBonus = 0;
  if (isCrit) {
    const baseCritMult = (hasItem(actor, 'weapon_epic_2') ? 2.2 : 1.75)
      + sumV13Prop(actorV13, 'critDmgBonusPct')
      + Number(genHitCtx.critDmgBonusPct || 0);
    const critDmgAmp = Number(actorPtMods.critDmgScalePct || 0);
    const critMultiplier = 1 + (baseCritMult - 1) * (1 + critDmgAmp);
    const targetCritRed = (hasPet(target, 'han_bang_ky_lan') ? 0.45 : 0)
      + (hasItem(target, 'gem_rare_1') ? 0.10 : 0)
      + sumV13Prop(targetV13, 'critDmgRedPct')
      + sumV13Prop(targetV13, 'critResistPct')
      + Number(targetDomOwn.critResistPct || 0)
      + Number(target.state?.genesis?.critResistBonus || 0);
    const critVuln = Number(targetDomInDeb.critTakenBonusPct || 0);
    const extraCritMult = Math.max(0.10, (critMultiplier - 1) * Math.max(0.45, 1 - Math.min(0.55, targetCritRed)) + critVuln);
    damage = Math.floor(damage * (1 + extraCritMult));

    const critTrueAtk = sumV13Prop(actorV13, 'critBonusTrueAtkPct');
    if (critTrueAtk > 0) {
      damage += Math.floor(effectiveAtk * critTrueAtk * (1 + domHaxDmgBonus) * (1 - targetTrueRes));
    }
    critLifestealBonus = sumV13Prop(actorV13, 'critLifestealPct');
  }

  // 5. Xuyên khiên & Phá khiên (Ver 2.5 Inverse-Product <= 0.65; per-item caps 0.40/0.46/0.52; Tru Tiên 3t = 0.75)
  const shieldPierceRes = computeEffectiveShieldPiercePct(actor, target, {
    genShieldPiercePct: Number(genHitCtx.shieldPiercePct || 0),
    isCrit,
    includeActorPassives: true,
    targetAntiPierceCut,
  });
  const shieldPiercePct = shieldPierceRes.shieldPiercePct;
  const truTienActive = shieldPierceRes.truTienActive;
  if (truTienActive && !fastMode) {
    pushNote('Tru Tiên Xuyên 75% Khiên');
  }
  const rawShieldDmgMult = Math.max(1.0, maxV13Prop(actorV13, 'shieldDamageMult') || 1.0, Number(genHitCtx.shieldDamageMult || 1.0));
  const shieldMeltAmp = Number(actorPtMods.shieldMeltScalePct || 0);
  const shieldDamageMult = rawShieldDmgMult > 1.0 && shieldMeltAmp > 0
    ? Number((1 + (rawShieldDmgMult - 1) * (1 + shieldMeltAmp)).toFixed(2))
    : rawShieldDmgMult;
  if (target.shield > 0) {
    if (shieldDamageMult > 1.0) if (!fastMode) pushNote(`Phá Khiên ×${shieldDamageMult}`);
    if (shieldPiercePct > 0 && !truTienActive) {
      if (!fastMode) pushNote(`Xuyên ${Math.round(shieldPiercePct * 100)}% Khiên`);
    }
  }

  // 6. Hiệu ứng On-Hit lên mục tiêu (chỉ áp dụng nếu đòn không bị chặn bởi Bất Tử / Nghịch Đảo)
  const applyOnHitEffects = () => {
    const appliedNotes = fastMode ? null : [];
    const pushOnHit = (s) => { if (appliedNotes) appliedNotes.push(s); };
    let appliedBurnThisHit = false;
    let appliedStunThisHit = false;

    if (hasPet(actor, 'dia_long_nham_vuong')) {
      if (target.shield > 0) {
        target.shield = Math.floor(target.shield * 0.50);
        if (!fastMode) pushOnHit('Địa Chấn Phá 50% Khiên');
      }
      if (!isControlImmune(target, 'debuff')) {
        applyDebuffSource(target, 'def', 'dia_long_nham_vuong', 0.20, 2);
      }
    }

    if (hasPet(actor, 'bang_tuyet_ho') || hasItem(actor, 'weapon_epic_3')) {
      if (rng() < Math.min(0.45, 0.25 * actorHaxProc)) {
        const res = rollControlResist(target, rng, 'freeze');
        if (!res.resisted) { target.state.isStunned = true; appliedStunThisHit = true; if (!fastMode) pushOnHit('Đóng Băng'); }
      }
    }
    if (hasPet(actor, 'tu_dien_linh_ung') || hasItem(actor, 'weapon_epic_5')) {
      if (rng() < Math.min(0.45, 0.25 * actorHaxProc)) {
        const res = rollControlResist(target, rng, 'stun');
        if (!res.resisted) { target.state.isStunned = true; appliedStunThisHit = true; if (!fastMode) pushOnHit('Choáng'); }
      }
    }
    if (hasItem(actor, 'weapon_rare_1') && rng() < 0.15 * actorHaxProc) {
      const res = rollControlResist(target, rng, 'stun');
      if (!res.resisted) { target.state.isStunned = true; appliedStunThisHit = true; if (!fastMode) pushOnHit('Tê Liệt 15%'); }
    }
    if (hasItem(actor, 'soul_rare_4') && rng() < 0.15 * actorHaxProc) {
      const res = rollControlResist(target, rng, 'sleep');
      if (!res.resisted) { target.state.isStunned = true; appliedStunThisHit = true; if (!fastMode) pushOnHit('Ru Ngủ 15%'); }
    }
    if (hasPet(actor, 'hoa_linh_tieu_ho')) {
      if (applyBurnSource(target, 'hoa_linh_tieu_ho', { pct: 0.04, turns: 2, mode: 'max', label: 'Đốm Lửa' })) {
        appliedBurnThisHit = true;
        if (!fastMode) pushOnHit('Đốm Lửa Đốt 4%');
      }
    }
    if (hasItem(actor, 'weapon_rare_2')) {
      if (applyBurnSource(target, 'weapon_rare_2', { pct: 0.05, turns: 2, mode: 'max', label: 'Hỏa Kiếm' })) {
        appliedBurnThisHit = true;
      }
    }
    if (hasItem(actor, 'weapon_mythic_4')) {
      if (applyBurnSource(target, 'weapon_mythic_4', { pct: 0.08, turns: 2, mode: 'max', label: 'Phần Thiên' })) {
        appliedBurnThisHit = true;
        if (!fastMode) pushOnHit('Phần Thiên Đốt 8%');
      }
    }
    if (hasPet(actor, 'minh_gioi_u_ho') && !isControlImmune(target, 'debuff')) {
      applyDebuffSource(target, 'healRed', 'minh_gioi_u_ho', 0.40, 3);
    }
    if (hasItem(actor, 'weapon_epic_6') && !isControlImmune(target, 'debuff')) {
      applyDebuffSource(target, 'enemyDmg', 'weapon_epic_6', 0.18, 2);
    }

    for (const h of actorV13) {
      if (h.ccProc) {
        const ccKind = h.ccProc.kind || 'cc';
        const ptCcAmp = ccKind === 'freeze' || ccKind === 'slow'
          ? Number(actorPtMods.slowControlScalePct || 0)
          : Number(actorPtMods.shockStunScalePct || 0);
        const effectiveChance = Math.min(0.55, h.ccProc.chance * actorHaxProc * (1 + ptCcAmp));
        if (rng() < effectiveChance) {
          const res = rollControlResist(target, rng, ccKind);
          if (!res.resisted) {
            target.state.isStunned = true;
            appliedStunThisHit = true;
            if (!fastMode) pushOnHit(h.ccProc.skill);
          }
        }
      }
      if (h.burnOnHitPct) {
        const bChance = h.burnChance ?? 1.0;
        if (rng() < bChance) {
          const ptBurnAmp = 1 + Number(actorPtMods.burnDotScalePct || 0);
          const burnVal = Math.min(0.14, h.burnOnHitPct * (1 + domHaxDmgBonus) * ptBurnAmp);
          if (applyBurnSource(target, h.id, {
            pct: burnVal,
            turns: 2,
            mode: h.burnMode || 'max',
            ignoresShield: Boolean(h.burnIgnoresShield),
            label: h.label || h.source,
          })) {
            appliedBurnThisHit = true;
          }
        }
      }
      const ptDrainAmp = 1 + Number(actorPtMods.statDrainDebuffScalePct || 0);
      const flatDefDebuffPct = Number(h.defDebuffPct || h.defDebuffOnHitPct || 0);
      if (flatDefDebuffPct > 0 && !isControlImmune(target, 'debuff')) {
        applyDebuffSource(target, 'def', h.id, flatDefDebuffPct * ptDrainAmp, h.defDebuffTurns || 2);
      }
      if (h.defDebuffPerHitPct && !isControlImmune(target, 'debuff')) {
        applyDebuffSource(target, 'def', `${h.id}_stack`, h.defDebuffPerHitPct * ptDrainAmp, 3, {
          additiveOnSame: true,
          maxSame: h.defDebuffMaxTotal || 0.48,
        });
      }
      if (h.stealAtkPerHitPct) {
        if (!actor.state.atkStealStacksBySource) actor.state.atkStealStacksBySource = {};
        const curSt = actor.state.atkStealStacksBySource[h.id] || 0;
        if (curSt < (h.stealAtkMaxStacks || 3)) {
          actor.state.atkStealStacksBySource[h.id] = curSt + 1;
          actor.state.atkStealStacks = (actor.state.atkStealStacks || 0) + 1;
          const stolen = Math.floor(target.atk * h.stealAtkPerHitPct * ptDrainAmp);
          target.atk = Math.max(50, target.atk - stolen);
          actor.atk += stolen;
          if (!fastMode) pushOnHit(`Đoạt +${stolen} ATK`);
        }
      }
      if (h.hitEnemyDmgDebuffPct && !isControlImmune(target, 'debuff')) {
        applyDebuffSource(target, 'enemyDmg', h.id, h.hitEnemyDmgDebuffPct * ptDrainAmp, h.hitEnemyDmgDebuffTurns || 2);
      }
      if (h.enemyAccDebuffPct && !isControlImmune(target, 'blind')) {
        applyDebuffSource(target, 'enemyAcc', h.id, h.enemyAccDebuffPct, h.enemyAccDebuffTurns || 2);
      }
      if (h.spdDebuffOnHitPct && !isControlImmune(target, 'slow')) {
        const ptSlowAmp = 1 + Number(actorPtMods.slowControlScalePct || 0);
        applyDebuffSource(target, 'spd', `${h.id}_spd`, h.spdDebuffOnHitPct * ptSlowAmp, Number(h.spdDebuffTurns) || 2, {
          additiveOnSame: true,
          maxSame: h.spdDebuffMaxTotal || 0.30,
        });
      }
      const hr = Number(h.enemyHealRedPct || h.healRedOnHitPct) || 0;
      if (hr > 0 && !isControlImmune(target, 'debuff')) {
        const ptAntiHealAmp = 1 + Number(actorPtMods.antiHealReviveScalePct || 0);
        applyDebuffSource(target, 'healRed', h.id, hr * ptAntiHealAmp, Number(h.healReductionTurns) || 3);
      }
      if (h.poisonPct && h.poisonPct > 0) {
        const ptPoisonAmp = 1 + Number(actorPtMods.poisonDotScalePct || 0);
        if (ptPoisonAmp > 1) {
          applyPoisonSource(target, `${h.id}_pt`, {
            pct: Math.min(0.10, h.poisonPct * (ptPoisonAmp - 1)),
            turns: 2,
            ignoresShield: Boolean(h.poisonIgnoresShield ?? true),
            label: `${h.label || h.source} (Pháp Tướng Độc)`,
          });
        }
      }
    }
    if (appliedStunThisHit) {
      const ccRefPct = (lawSup.stage >= 3 || isLaw2Superior(actor, target, opts))
        ? 0
        : sumV13Prop(getActiveV13List(target), 'ccReflectTruePct');
      if (ccRefPct > 0 && actor.currentHp > 0) {
        const ccRefDmg = Math.max(50, Math.floor(actor.maxHp * ccRefPct * (1 - getTrueDamageResistPct(actor, target, turnNumber, opts))));
        const ccRes = guardGenesisIncomingHpChange(actor, ccRefDmg, turnNumber, {
          attacker: target,
          minHp: 1,
          channel: 'cc_reflect',
          mode: opts?.mode,
          dungeonRules: opts?.dungeonRules,
        });
        if (!fastMode && ccRes.appliedLoss > 0) pushOnHit(`Phản Chấn Khống Chế -${ccRes.appliedLoss.toLocaleString('vi-VN')} HP`);
      }
    }

    if (actor.bossConfig) {
      const bc = actor.bossConfig;
      if (Number(bc.stunChance || 0) > 0 && rng() < Number(bc.stunChance) * actorHaxProc) {
        const res = rollControlResist(target, rng, 'stun');
        if (!res.resisted) {
          target.state.isStunned = true;
          appliedStunThisHit = true;
          if (!fastMode) pushOnHit('Uy Áp Linh Mạch (Choáng)');
        }
      }
      if (Number(bc.healRedOnHitPct || 0) > 0 && !isControlImmune(target, 'debuff')) {
        applyDebuffSource(target, 'healRed', 'boss_hax', Number(bc.healRedOnHitPct), 3);
        if (!fastMode) pushOnHit(`Khóa Hồi ${Math.round(Number(bc.healRedOnHitPct) * 100)}%`);
      }
      if (Number(bc.defDebuffOnHitPct || 0) > 0 && !isControlImmune(target, 'debuff')) {
        applyDebuffSource(target, 'def', 'boss_hax', Number(bc.defDebuffOnHitPct), 2);
      }
      if (Number(bc.burnOnHitPct || 0) > 0) {
        if (applyBurnSource(target, 'boss_hax', {
          pct: Number(bc.burnOnHitPct),
          turns: 2,
          mode: 'max',
          ignoresShield: true,
          label: 'Đạo Hỏa Linh Mạch',
        })) {
          appliedBurnThisHit = true;
          if (!fastMode) pushOnHit(`Đạo Hỏa ${Math.round(Number(bc.burnOnHitPct) * 100)}%`);
        }
      }
    }

    if (appliedBurnThisHit && actor.state?.ultimate?.active) {
      actor.state.ultimate.burnTicksApplied = (actor.state.ultimate.burnTicksApplied || 0) + 1;
      actor.state.ultimate.debuffsApplied = (actor.state.ultimate.debuffsApplied || 0) + 1;
    }
    if (appliedStunThisHit && actor.state?.ultimate?.active) {
      actor.state.ultimate.stunsApplied = (actor.state.ultimate.stunsApplied || 0) + 1;
      actor.state.ultimate.debuffsApplied = (actor.state.ultimate.debuffsApplied || 0) + 1;
    }
    if (actor.state?.ultimate?.active) {
      for (const h of actorV13) {
        if (h.poisonPct > 0) {
          actor.state.ultimate.poisonTicksApplied = (actor.state.ultimate.poisonTicksApplied || 0) + 1;
          actor.state.ultimate.debuffsApplied = (actor.state.ultimate.debuffsApplied || 0) + 1;
        }
        if (h.spdDebuffOnHitPct > 0 || h.defDebuffOnHitPct > 0 || h.defDebuffPerHitPct > 0 || h.healRedOnHitPct > 0 || h.enemyHealRedPct > 0) {
          actor.state.ultimate.debuffsApplied = (actor.state.ultimate.debuffsApplied || 0) + 1;
        }
      }
    }

    return appliedNotes || [];
  };

  if (!opts.deferOnHitEffects && !isCombatantImmortal(target)) {
    const immediateNotes = applyOnHitEffects();
    if (haxNotes && immediateNotes.length > 0) haxNotes.push(...immediateNotes);
  }

  // 7. Lifesteal % & Hồi HP theo đòn đánh
  let lifestealPct = sumV13Prop(actorV13, 'lifestealPct')
    + critLifestealBonus
    + Number(actorDomOwn.lifestealPct || 0)
    + Number(actor.bossConfig?.lifestealPct || 0)
    + Number(genHitCtx.lifestealPct || 0);
  if (hasPet(actor, 'u_linh_tieu_mieu') || hasPet(actor, 'u_minh_tieu_mieu')) lifestealPct += 0.12;
  if (hasPet(actor, 'minh_gioi_u_ho')) lifestealPct += 0.22;
  if (hasItem(actor, 'weapon_epic_1')) lifestealPct += 0.15;
  if (hasItem(actor, 'weapon_mythic_5')) lifestealPct += 0.25;
  if (hasItem(actor, 'soul_rare_2')) lifestealPct += 0.10;
  if (hasItem(actor, 'soul_epic_4')) lifestealPct += 0.25;
  // Ám b1 (lifestealScalePct) amplifies existing Lifesteal BEFORE 65% cap!
  if (lifestealPct > 0 && Number(actorPtMods.lifestealScalePct || 0) > 0) {
    lifestealPct = lifestealPct * (1 + Number(actorPtMods.lifestealScalePct));
  }

  const onHitMaxHpHealPct = (hasItem(actor, 'weapon_rare_5') ? 0.05 : 0) + sumV13Prop(actorV13, 'onHitMaxHpHealPct');

  // 8. Kết Liễu Tức Thì (Execute — roll ĐỘC LẬP từng nguồn, không nuốt món thứ 2 bằng else-if!)
  // Định Luật 2: Chặn Kết Liễu Tức Thì từ cấp thấp lên bậc Hồn Nguyên trở lên
  let instantExecute = false;
  if (!isLaw2Superior(target, actor, opts)) {
    if (hasPet(actor, 'u_minh_lang_vuong') && target.currentHp < target.maxHp * 0.25 && rng() < 0.45 * actorHaxProc) {
      instantExecute = true;
    }
    if (!instantExecute && hasItem(actor, 'weapon_mythic_5') && target.currentHp < target.maxHp * 0.20 && rng() < 0.40 * actorHaxProc) {
      instantExecute = true;
    }
    if (!instantExecute) {
      for (const h of actorV13) {
        if (h.executeHpPct && h.executeChance && target.currentHp < target.maxHp * h.executeHpPct && rng() < Math.min(0.65, h.executeChance * actorHaxProc)) {
          instantExecute = true;
          break;
        }
      }
    }
  }

  if (instantExecute) {
    const hasV13Block = targetV13.some((e) => e.executeBlock);
    if (!target.state.executeBlockUsed && (hasItem(target, 'gem_mythic_5') || hasItem(target, 'soul_epic_6') || hasV13Block)) {
      target.state.executeBlockUsed = true;
      instantExecute = false;
      if (!fastMode) pushNote('Bị Chặn Kết Liễu Tức Thì');
    } else {
      damage = target.currentHp + (target.shield || 0);
      if (!fastMode) pushNote('Kết Liễu Tức Thì');
    }
  }

  return {
    damage: Math.max(50, Math.floor(damage)),
    isCrit,
    effectiveCritRate: effCritRate,
    isMiss: false,
    isDodged: false,
    defPiercePct,
    shieldPiercePct,
    shieldDamageMult,
    bonusTrueOnShieldBreakPct: sumV13Prop(actorV13, 'bonusTrueOnShieldBreakPct'),
    ignoreEnemyDmgRedPct: Math.min(1.0, sumV13Prop(actorV13, 'ignoreEnemyDmgRedPct') + Number(genHitCtx.ignoreEnemyDmgRedPct || 0)),
    isTrueDamage: Boolean(elemData.isTrueDamage),
    lifestealPct: Math.min(0.65, lifestealPct),
    lifestealPiercesShield: Boolean(isVampirePetType(actor.petType) || actorV13.some((e) => e.lifestealPiercesShield)),
    onHitMaxHpHealPct,
    applyOnHitEffects: opts.deferOnHitEffects ? applyOnHitEffects : null,
    instantExecute,
    haxTriggered: haxNotes && haxNotes.length > 0 ? haxNotes.join(' + ') : null,
  };
}

/**
 * Giai đoạn 4: Kích hoạt khi nhận sát thương (onDamageReceived)
 */
export function triggerDamageReceived(target, incomingDamage, attacker, rng, dmgOpts = {}) {
  const fastMode = Boolean(dmgOpts?.fastMode);
  let finalDamage = incomingDamage;
  let reflectedDamage = 0;
  let counterStrikeDamage = 0;
  let counterStrikeShieldPierce = 0;
  const events = [];
  const pushEv = (ev) => { if (!fastMode) events.push(ev); };
  const isSelfHit = Boolean(attacker?.id && target?.id && String(attacker.id) === String(target.id));
  const turnNumber = Number(dmgOpts?.turnNumber || target.state?.turnCount || attacker?.state?.turnCount || 1);
  const atkIsSup = !isSelfHit && isLaw2Superior(attacker, target, dmgOpts);
  const lawSup = (!isSelfHit && attacker)
    ? getLaw2OffensiveSuppression(attacker, target, turnNumber, dmgOpts)
    : { stage: 0, lawPen: 0, ignoreDmgRed: false, suppressImmortal: false };

  const targetV13 = getActiveV13List(target);
  const attackerDomOwn = getDomainOwnBuffs(attacker);

  // 1. « Hồng Mông Hỗn Độn Trượng »: 24% (R1) đổi dmg thành hồi máu + phản 50%
  if (!isSelfHit && !(atkIsSup && turnNumber >= 3) && hasItem(target, 'weapon_mythic_3') && !isActiveFuyumiSupreme(attacker) && rng() < 0.24) {
    const healed = applyHeal(target, finalDamage);
    const baseRef = Math.floor(finalDamage * 0.50 * Math.max(0.45, 1 - Math.min(0.55, Number(attackerDomOwn.reflectResistPct || 0))));
    reflectedDamage = atkIsSup ? Math.min(baseRef, Math.floor((attacker?.maxHp || 0) * 0.05)) : baseRef;
    if (!fastMode) pushEv({ actor: target.id, action: 'absorb_reflect', skill: `Hỗn Độn Nghịch Đảo (+${healed.toLocaleString('vi-VN')} HP & Phản ${atkIsSup ? 'Tối Đa 5%' : '50%'})` });
    return { finalDamage: 0, reflectedDamage, reflectMeta: { rawReflectPct: 0, isMythic3: true }, counterStrikeDamage: 0, counterStrikeShieldPierce: 0, events, nullified: true };
  }

  // 2a. Cửu Vĩ Hộ Thể: Bất tử theo SỐ ĐÒN (3 đòn đầu) & phản 100%
  if (!lawSup.suppressImmortal && (target.state.antiImmortalityTurns || 0) <= 0 && (target.state.immortalHits || 0) > 0) {
    target.state.immortalHits -= 1;
    if (isActiveFuyumiSupreme(target) && !isSelfHit) {
      reflectedDamage += finalDamage;
      if (!fastMode) pushEv({ actor: target.id, action: 'reflect', skill: 'Cửu Vĩ Hộ Thể (Bất Tử & Phản 100%)' });
    } else {
      if (!fastMode) pushEv({ actor: target.id, action: 'immune', skill: 'Kim Thân Miễn Nhiễm ST' });
    }
    return { finalDamage: 0, reflectedDamage, counterStrikeDamage: 0, counterStrikeShieldPierce: 0, events, nullified: true };
  }

  // 2b. Kim Thân Bất Tử THEO HIỆP (tinh_van_cuu_loc 1h, gem_mythic_1 2h, gem_mythic_21 1h, gem_unique_8 2h)
  //     KHÔNG giảm theo từng hit — duy trì xuyên suốt hết hiệp (giảm cuối hiệp bằng tickEndOfTurnImmortality)!
  if (!lawSup.suppressImmortal && (target.state.antiImmortalityTurns || 0) <= 0 && (target.state.isImmortalTurns || 0) > 0) {
    if (isActiveFuyumiSupreme(target) && !isSelfHit) {
      reflectedDamage += finalDamage;
      if (!fastMode) pushEv({ actor: target.id, action: 'reflect', skill: 'Cửu Vĩ Hộ Thể (Bất Tử & Phản 100%)' });
    } else {
      if (!fastMode) pushEv({ actor: target.id, action: 'immune', skill: 'Kim Thân Miễn Nhiễm ST' });
    }
    return { finalDamage: 0, reflectedDamage, counterStrikeDamage: 0, counterStrikeShieldPierce: 0, events, nullified: true };
  }

  // 3. Giảm sát thương nhận vào (P1: isCrit tự cộng +0.25 ignoreEnemyDmgRedPct)
  const critRedIgnore = dmgOpts.isCrit ? 0.25 : 0;
  const ignoreDmgRed = lawSup.ignoreDmgRed ? 1.0 : Math.min(0.65, Number(dmgOpts.ignoreEnemyDmgRedPct || 0) + critRedIgnore);
  let totalReduction = 0;
  const applyRed = (pct) => {
    const eff = Math.max(0, pct * (1 - ignoreDmgRed));
    totalReduction = 1 - (1 - totalReduction) * (1 - eff);
  };

  if (target.shield > 0 && hasItem(target, 'gem_mythic_3')) applyRed(0.50);
  if (target.shield > 0 && hasPet(target, 'hoang_tho_thach_su')) applyRed(0.20);
  if (target.shield > 0) {
    for (const h of targetV13) {
      if (h.shieldActiveDmgRedPct) applyRed(h.shieldActiveDmgRedPct);
    }
  }
  if (target.state.damageReductionTurns > 0 && target.state.damageReductionPct > 0) applyRed(target.state.damageReductionPct);
  if (hasItem(target, 'gem_mythic_4')) applyRed(0.30);
  else if (hasItem(target, 'gem_epic_1')) applyRed(0.25);
  else if (hasItem(target, 'gem_common_3')) applyRed(0.06);
  if (hasPet(target, 'huyen_vu_linh_quy')) applyRed(0.25);
  if (hasPet(target, 'han_bang_ky_lan')) applyRed(0.15);
  if (hasItem(target, 'soul_common_4')) applyRed(0.05);
  for (const h of targetV13) {
    if (h.dmgRedPct) applyRed(h.dmgRedPct);
  }
  const spdDmgRedFactor = sumV13Prop(targetV13, 'spdToDmgRedPct');
  if (spdDmgRedFactor > 0) {
    applyRed(Math.min(0.30, (getEffectiveCombatSpd(target) / 1000) * spdDmgRedFactor));
  }
  if (target.element && (target.element.includes('Hỗn Độn') || target.element.includes('Hư Không'))) applyRed(0.15);
  if (dmgOpts.isTrueDamage) {
    const trueRes = getTrueDamageResistPct(target, attacker, turnNumber, dmgOpts);
    if (trueRes > 0) applyRed(trueRes);
  }
  if (lawSup.lawPen > 0) {
    totalReduction = totalReduction * Math.max(0, 1 - lawSup.lawPen);
  }
  // Thổ b1 (defDmgRedScalePct) proportionally amplifies existing Damage Reduction BEFORE floor!
  const targetPtMods = getPhapTuongMods(target);
  if (totalReduction > 0 && Number(targetPtMods.defDmgRedScalePct || 0) > 0) {
    totalReduction = Math.min(0.85, totalReduction * (1 + Number(targetPtMods.defDmgRedScalePct) * 0.5));
  }

  finalDamage = Math.max(0, Math.floor(finalDamage * Math.max(0.15, 1 - totalReduction)));

  if (isSelfHit) {
    return { finalDamage, reflectedDamage: 0, counterStrikeDamage: 0, counterStrikeShieldPierce: 0, events, nullified: false };
  }

  const suppressLowerReactions = lawSup.stage >= 3;

  // 4. Phản đòn (cộng dồn đồng nhất & chặn trần tổng 85%; bị Đạo Uy áp chế từ hiệp 6)
  if (!suppressLowerReactions) {
    let reflectPctTotal = 0;
    const reflectLabels = fastMode ? null : [];
    if (target.state?.ultShieldReflectTurns > 0 && target.state?.ultShieldReflectPct > 0) {
      reflectPctTotal += target.state.ultShieldReflectPct;
      if (reflectLabels) reflectLabels.push(`Khiên Hoa ${Math.round(target.state.ultShieldReflectPct * 100)}%`);
    }
    if (hasItem(target, 'gem_mythic_2')) { reflectPctTotal += 0.56; if (reflectLabels) reflectLabels.push('Kính Hoa 56%'); }
    if (hasItem(target, 'gem_epic_2')) { reflectPctTotal += 0.30; if (reflectLabels) reflectLabels.push('Hàn Băng 30%'); }
    if (hasPet(target, 'huyen_vu_linh_quy')) { reflectPctTotal += 0.35; if (reflectLabels) reflectLabels.push('Huyền Vũ 35%'); }
    else if (hasPet(target, 'thiet_giap_xich_giac')) { reflectPctTotal += 0.30; if (reflectLabels) reflectLabels.push('Phản Chấn 30%'); }
    else if (hasPet(target, 'thuy_tinh_huyen_ngao')) { reflectPctTotal += 0.25; if (reflectLabels) reflectLabels.push('Nghịch Lưu 25%'); }
    let v13Reflect = 0;
    for (const h of targetV13) {
      const rawRef = Number(h.reflectPct || 0);
      if (rawRef > 0) {
        v13Reflect += Math.min(rawRef, getV13EntryReflectCap(h, target));
      }
    }
    if (v13Reflect > 0) {
      reflectPctTotal += v13Reflect;
      if (reflectLabels) reflectLabels.push(`${Math.round(v13Reflect * 100)}%`);
    }
    if (Number(target.bossConfig?.reflectPct || 0) > 0) {
      const bossRef = Number(target.bossConfig.reflectPct);
      reflectPctTotal += bossRef;
      if (reflectLabels) reflectLabels.push(`Hộ Thể ${Math.round(bossRef * 100)}%`);
    }
    let cappedReflectPct = 0;
    if (reflectPctTotal > 0) {
      // Thủy b3 (waterReflectScalePct) proportionally amplifies existing Reflect BEFORE 65% hard cap!
      const ptReflectAmp = Number(targetPtMods.waterReflectScalePct || 0);
      if (ptReflectAmp > 0) reflectPctTotal = reflectPctTotal * (1 + ptReflectAmp);
      cappedReflectPct = Math.min(REFLECT_TIER_CAPS.combined, reflectPctTotal);
      const rawReflect = Math.floor(finalDamage * cappedReflectPct);
      const atkReflectRes = Math.min(0.55, Number(attackerDomOwn.reflectResistPct || 0) + Number(attacker?.state?.genesis?.reflectResistBonus || 0));
      reflectedDamage = Math.floor(rawReflect * Math.max(0.45, 1 - atkReflectRes));
      if (atkIsSup) {
        const capPct = turnNumber <= 2 ? 0.05 : 0.02;
        reflectedDamage = Math.min(reflectedDamage, Math.floor((attacker?.maxHp || 0) * capPct));
      }
      if (!fastMode && reflectedDamage > 0) {
        events.push({ actor: target.id, action: 'reflect', skill: `Phản Đòn (${reflectLabels.join(' + ')})` });
      }
    }
    target._lastReflectMeta = {
      cappedReflectPct,
      atkIsSup,
      turnNumber,
      atkReflectRes: Math.min(0.55, Number(attackerDomOwn.reflectResistPct || 0) + Number(attacker?.state?.genesis?.reflectResistBonus || 0)),
    };
    for (const h of targetV13) {
      if (h.counterOnHitAtkRatio > 0 && target.currentHp > 0) {
        const effCounterAtk = (target.atk || 0) + getConvertedBonusAtk(target);
        const totalAttackerDefRed = Math.min(0.75, (attacker?.state?.defDebuffPct || 0) + Number(getDomainIncomingDebuffs(attacker).defReductionPct || 0));
        const baseAttackerDef = Math.max(0, Math.round((attacker?.def || 0) * (1 - totalAttackerDefRed)));
        const effAtkDef = Math.floor(baseAttackerDef * (1 - Math.min(0.90, h.counterOnHitDefPierce || 0)));
        const ctrDefMit = effAtkDef / (effAtkDef + 10000);
        const rawCtr = Math.max(80, Math.floor((effCounterAtk * h.counterOnHitAtkRatio) * 2.00 * (1 - ctrDefMit)));
        const ptCounterAmp = Number(targetPtMods.counterStrikeScalePct || 0);
        counterStrikeDamage += Math.floor(rawCtr * (1 + ptCounterAmp));
        counterStrikeShieldPierce = Math.max(counterStrikeShieldPierce, Number(h.counterOnHitShieldPierce ?? 0.25));
        if (!fastMode) {
          events.push({ actor: target.id, action: 'counter_strike', skill: `${h.label || h.source} (Phản Trảm)` });
        }
      }
      if (h.spdToCounterTrueDmgPct > 0 && target.currentHp > 0) {
        const ptCounterAmp = Number(targetPtMods.counterStrikeScalePct || 0);
        const rawSpdCtr = Math.min(
          Math.floor((target.atk || 500) * 1.15),
          Math.max(80, Math.floor(getEffectiveCombatSpd(target) * h.spdToCounterTrueDmgPct)),
        );
        counterStrikeDamage += Math.floor(rawSpdCtr * (1 + ptCounterAmp));
        counterStrikeShieldPierce = Math.max(counterStrikeShieldPierce, Number(h.counterOnHitShieldPierce ?? 0.46));
        if (!fastMode) {
          events.push({ actor: target.id, action: 'counter_strike', skill: `${h.label || h.source} (Huyết Phản Tốc)` });
        }
      }
    }

    if ((reflectedDamage > 0 || counterStrikeDamage > 0) && target.state?.ultimate?.active) {
      target.state.ultimate.countersTriggered = (target.state.ultimate.countersTriggered || 0) + 1;
    }

    // 5. Hiệu ứng khống chế / đốt / giảm ATK khi bị tấn công
    if (hasPet(target, 'hoa_thach_nham_nham') && rng() < 0.20) {
      const res = rollControlResist(attacker, rng, 'cc');
      if (!res.resisted) {
        attacker.state.isStunned = true;
        if (!fastMode) pushEv({ actor: target.id, action: 'petrify', skill: 'Hóa Đá (20%)' });
      }
    }
    if (hasItem(target, 'gem_mythic_4') && rng() < 0.25) {
      const res = rollControlResist(attacker, rng, 'freeze');
      if (!res.resisted) {
        attacker.state.isStunned = true;
        if (!fastMode) pushEv({ actor: target.id, action: 'freeze', skill: 'Hàn Băng Tuyệt Vực (Đóng Băng 25%)' });
      }
    }
    if (hasItem(target, 'gem_rare_5') && rng() < 0.15) {
      const res = rollControlResist(attacker, rng, 'slow');
      if (!res.resisted) {
        applyDebuffSource(attacker, 'spd', 'gem_rare_5', 0.15, 2);
        if (!fastMode) pushEv({ actor: target.id, action: 'slow', skill: 'Lôi Linh Phản Giật (-15% SPD)' });
      }
    }

    for (const h of targetV13) {
      if (h.reflectBurnPct && getDotResistance(attacker) < 1) {
        applyBurnSource(attacker, `${h.id}_reflect`, { pct: h.reflectBurnPct, turns: 2, mode: 'max', ignoresShield: Boolean(h.burnIgnoresShield), label: h.label || h.source });
      }
      if (h.reflectAtkDebuffPct && !isControlImmune(attacker, 'debuff')) {
        applyDebuffSource(attacker, 'atk', `${h.id}_reflect`, h.reflectAtkDebuffPct, 2);
      }
      if (h.reflectStunChance && rng() < h.reflectStunChance) {
        const res = rollControlResist(attacker, rng, 'stun');
        if (!res.resisted) {
          attacker.state.isStunned = true;
          if (!fastMode) pushEv({ actor: target.id, action: 'stun', skill: 'Phản Giật Choáng' });
        }
      }
      if (h.reflectFreezeChance && rng() < h.reflectFreezeChance) {
        const res = rollControlResist(attacker, rng, 'freeze');
        if (!res.resisted) {
          attacker.state.isStunned = true;
          if (!fastMode) pushEv({ actor: target.id, action: 'freeze', skill: 'Phản Đóng Băng' });
        }
      }
    }
  }

  const genRecvCtx = {
    incomingDamage: finalDamage,
    reflectDamage: reflectedDamage,
    isCrit: Boolean(dmgOpts?.isCrit),
    isReflect: Boolean(dmgOpts?.isReflect || dmgOpts?.damageType === 'reflect'),
    isDot: Boolean(dmgOpts?.isDot || dmgOpts?.damageType === 'dot' || dmgOpts?.damageType === 'domain_dot'),
    isUltimate: Boolean(dmgOpts?.isUltimate || dmgOpts?.damageType === 'ultimate' || String(dmgOpts?.channel || '').startsWith('ultimate')),
    isHax: Boolean(dmgOpts?.isHax || dmgOpts?.isSkill || dmgOpts?.isExtraStrike || dmgOpts?.isTrueDamage || dmgOpts?.damageType === 'skill' || dmgOpts?.damageType === 'true'),
    isSkill: Boolean(dmgOpts?.isSkill || dmgOpts?.damageType === 'skill'),
    channel: dmgOpts?.channel || dmgOpts?.damageType || 'normal',
    events: [],
    nullified: false,
  };
  triggerGenesisReceiveDamage(target, attacker, genRecvCtx, rng, { ...dmgOpts, turnNumber });
  finalDamage = Math.max(0, Math.floor(genRecvCtx.incomingDamage));
  reflectedDamage = Math.max(0, Math.floor(genRecvCtx.reflectDamage || 0));
  if (!fastMode && Array.isArray(genRecvCtx.events) && genRecvCtx.events.length > 0) {
    events.push(...genRecvCtx.events);
  }

  return {
    finalDamage,
    reflectedDamage,
    counterStrikeDamage,
    counterStrikeShieldPierce,
    events,
    nullified: Boolean(genRecvCtx.nullified),
  };
}

/**
 * R1 Post-Shield Reflect helper:
 *   reflectBase = actualHpLost + 0.50 * absorbedByShield
 *   splits 70% Shield / 30% HP via absorbDamageWithShield(..., { damageType: 'reflect', pierceRatio: 0.30 })
 */
export function applyPostShieldReflect(target, attacker, damageRecv, actualHpLost, absorbedByShield, opts = {}) {
  if (!attacker || attacker.currentHp <= 0 || !damageRecv) return { hpLoss: 0, absorbed: 0 };
  const turnNumber = Number(opts?.turnNumber || target?.state?.turnCount || 1);

  let rawReflect = 0;
  if (damageRecv.nullified) {
    rawReflect = Math.max(0, Number(damageRecv.reflectedDamage || 0));
  } else if (target?._lastReflectMeta?.cappedReflectPct > 0) {
    const meta = target._lastReflectMeta;
    const reflectBase = Math.max(0, Number(actualHpLost || 0)) + Math.floor(Math.max(0, Number(absorbedByShield || 0)) * 0.50);
    rawReflect = Math.floor(reflectBase * meta.cappedReflectPct * Math.max(0.45, 1 - meta.atkReflectRes));
    if (meta.atkIsSup) {
      const capPct = turnNumber <= 2 ? 0.05 : 0.02;
      rawReflect = Math.min(rawReflect, Math.floor((attacker.maxHp || 0) * capPct));
    }
  } else {
    rawReflect = Math.max(0, Number(damageRecv.reflectedDamage || 0));
  }
  if (target) target._lastReflectMeta = null;
  if (rawReflect <= 0) return { hpLoss: 0, absorbed: 0 };

  const res = absorbDamageWithShield(attacker, rawReflect, {
    damageType: 'reflect',
    pierceRatio: damageRecv.reflectMeta?.isMythic3 ? 0.50 : 0.30,
    minHp: 0,
    turnNumber,
    attacker: target,
    mode: opts?.mode || null,
    dungeonRules: Boolean(opts?.dungeonRules),
  });
  return { hpLoss: res.hpLoss, absorbed: res.absorbed };
}

/**
 * Giai đoạn 4b: Kích hoạt NGAY SAU KHI nhận sát thương khi vẫn còn sống
 */
export function triggerPostDamage(target, attacker, opts = {}) {
  const fastMode = Boolean(opts?.fastMode);
  const events = [];
  const pushEv = (ev) => { if (!fastMode) events.push(ev); };
  if (!target || target.currentHp <= 0) return events;

  const hpRatio = target.currentHp / target.maxHp;
  const noDungeonHpSwap = Boolean(target.state?.dungeonNoHeal || attacker?.state?.dungeonNoHeal);
  const blockLowerHpSwap = isLaw2Superior(attacker, target, opts);

  // « Luân Hồi Bất Diệt Chiến Hồn » (soul_mythic_3): chỉ đổi máu khi đối thủ có % HP cao hơn & không bị khóa hồi máu Bí Cảnh & không phải bậc Hồn Nguyên+!
  if (!noDungeonHpSwap && !blockLowerHpSwap && !target.state.hpSwapUsed && hpRatio < 0.20 && hasItem(target, 'soul_mythic_3')) {
    const targetPct = target.currentHp / target.maxHp;
    const attackerPct = attacker.currentHp / Math.max(1, attacker.maxHp);
    if (attackerPct > targetPct) {
      target.state.hpSwapUsed = true;
      target.currentHp = Math.max(1, Math.floor(target.maxHp * attackerPct));
      attacker.currentHp = Math.max(1, Math.floor(attacker.maxHp * targetPct));
      if (!fastMode) pushEv({
        actor: target.id,
        action: 'hp_swap',
        skill: `Sinh Mệnh Nghịch Chuyển (Đổi ${Math.round(targetPct * 100)}% <-> ${Math.round(attackerPct * 100)}% HP)`,
      });
    }
  }

  // Nguyệt Thần Bạch Vĩ Hồ
  if (!target.state.phaseShiftUsed && (target.currentHp / target.maxHp) < 0.35 && hasPet(target, 'nguyet_than_cuu_vy_bach')) {
    target.state.phaseShiftUsed = true;
    cleanseCombatantDebuffs(target, 99);
    const healed = applyHeal(target, target.maxHp * 0.30);
    target.state.isDoubleTurn = true;
    if (!fastMode) pushEv({
      actor: target.id,
      action: 'phase_shift',
      skill: `Thời Không Hoán Ảnh (Giải + Hồi ${healed.toLocaleString('vi-VN')} HP + 1 Lượt)`,
    });
  }

  // Phượng Hoàng Huyết Tinh (gem_epic_4)
  if (!target.state.phoenixGemHealUsed && (target.currentHp / target.maxHp) < 0.30 && hasItem(target, 'gem_epic_4')) {
    target.state.phoenixGemHealUsed = true;
    const healed = applyHeal(target, target.maxHp * 0.35);
    if (!fastMode) pushEv({
      actor: target.id,
      action: 'heal',
      skill: `Phượng Hoàng Huyết Tinh (+${healed.toLocaleString('vi-VN')} HP)`,
    });
  }

  // U Minh Hắc Diệu Thạch (gem_epic_6)
  if (!target.state.enrageActive && ((target.currentHp + (target.shield || 0)) < target.maxHp * 0.50) && hasItem(target, 'gem_epic_6')) {
    target.state.enrageActive = true;
    target.atk = Math.round(target.atk * 1.20);
    if (!fastMode) pushEv({
      actor: target.id,
      action: 'buff',
      skill: 'U Minh Hắc Diệu (+20% ATK Hết Trận)',
    });
  }

  const targetV13 = getActiveV13List(target);
  const incomingDamage = Math.max(0, Number(opts?.incomingDamage || 0));
  const reactiveBase = (opts?.damageDealt !== undefined || opts?.shieldConsumed !== undefined)
    ? (Math.max(0, Number(opts?.damageDealt || 0)) + Math.max(0, Number(opts?.shieldConsumed || 0)))
    : incomingDamage;
  if (reactiveBase > 0) {
    const absorbShieldPct = Math.min(0.40, sumV13Prop(targetV13, 'absorbDmgAsShieldPct'));
    if (absorbShieldPct > 0 && target.currentHp > 0) {
      const gainedShield = addShield(target, reactiveBase * absorbShieldPct, { bypassShieldBonus: true });
      if (gainedShield > 0 && !fastMode) {
        pushEv({ actor: target.id, action: 'shield_absorb', skill: `Hấp Thụ Khiên +${gainedShield.toLocaleString('vi-VN')}` });
      }
    }
    if (attacker && attacker.currentHp > 0) {
      const dealtShieldPct = Math.min(0.40, sumV13Prop(getActiveV13List(attacker), 'dmgDealtToShieldPct'));
      if (dealtShieldPct > 0) {
        const gainedAtkSh = addShield(attacker, reactiveBase * dealtShieldPct, { bypassShieldBonus: true });
        if (gainedAtkSh > 0 && !fastMode) {
          pushEv({ actor: attacker.id, action: 'shield_absorb', skill: `Chuyển ST Thành Khiên +${gainedAtkSh.toLocaleString('vi-VN')}` });
        }
      }
    }
  }
  const refDebuffCh = Math.min(0.60, sumV13Prop(targetV13, 'debuffReflectChance'));
  const postRng = typeof opts?.rng === 'function' ? opts.rng : Math.random;
  if (refDebuffCh > 0 && attacker && attacker.currentHp > 0 && target.currentHp > 0 && postRng() < refDebuffCh && !isControlImmune(attacker, 'debuff')) {
    const tState = target.state || {};
    let reflectedName = null;
    const debuffMaps = [
      { key: 'burnSources', sync: () => syncBurnState(target, 0), label: 'Thiêu Đốt' },
      { key: 'poisonSources', sync: () => syncPoisonState(target, 0), label: 'Trúng Độc' },
    ];
    for (const dm of debuffMaps) {
      const m = tState[dm.key];
      if (m && Object.keys(m).length > 0) {
        const k = Object.keys(m)[0];
        const entry = m[k];
        delete m[k];
        dm.sync();
        if (dm.key === 'burnSources') applyBurnSource(attacker, 'reflect', { pct: entry.pct || 0.04, turns: entry.turns || 2 });
        else applyPoisonSource(attacker, 'reflect', { pct: entry.pct || 0.04, turns: entry.turns || 2 });
        reflectedName = dm.label;
        break;
      }
    }
    if (!reflectedName && tState.debuffSources) {
      for (const kind of ['def', 'atk', 'spd', 'healRed', 'enemyDmg']) {
        const m = tState.debuffSources[kind];
        if (m && Object.keys(m).length > 0) {
          const k = Object.keys(m)[0];
          const entry = m[k];
          delete m[k];
          syncDebuffBucket(target, kind);
          applyDebuffSource(attacker, kind, 'reflect', entry.pct || 0.15, entry.turns || 2);
          reflectedName = kind.toUpperCase();
          break;
        }
      }
    }
    if (reflectedName && !fastMode) {
      pushEv({ actor: target.id, action: 'reflect', skill: `Phản Ngược Debuff (${reflectedName})` });
    }
  }
  if (!target.state.emergencyHealUsedBySource) target.state.emergencyHealUsedBySource = {};
  for (const h of targetV13) {
    if (!noDungeonHpSwap && !blockLowerHpSwap && !target.state.hpSwapUsed && h.hpSwapThreshold && (target.currentHp / target.maxHp) < h.hpSwapThreshold) {
      const targetPct = target.currentHp / target.maxHp;
      const attackerPct = attacker.currentHp / Math.max(1, attacker.maxHp);
      if (attackerPct > targetPct) {
        target.state.hpSwapUsed = true;
        target.currentHp = Math.max(1, Math.floor(target.maxHp * attackerPct));
        attacker.currentHp = Math.max(1, Math.floor(attacker.maxHp * targetPct));
        if (!fastMode) pushEv({
          actor: target.id,
          action: 'hp_swap',
          skill: `Thái Ất Đảo Nghịch (Đổi ${Math.round(targetPct * 100)}% <-> ${Math.round(attackerPct * 100)}% HP)`,
        });
      }
    }
    if (!target.state.phaseShiftUsed && h.phaseShift && (target.currentHp / target.maxHp) < h.phaseShift.hpRatio) {
      target.state.phaseShiftUsed = true;
      cleanseCombatantDebuffs(target, 99);
      const healed = applyHeal(target, target.maxHp * h.phaseShift.healPct);
      if (h.phaseShift.doubleTurn) target.state.isDoubleTurn = true;
      if (!fastMode) pushEv({
        actor: target.id,
        action: 'phase_shift',
        skill: `${h.phaseShift.label} (Hồi ${healed.toLocaleString('vi-VN')} HP + 1 Lượt)`,
      });
    }
    if ((h.emergencyHealPct || h.emergencyCleanseCount) && !target.state.emergencyHealUsedBySource[h.id] && (target.currentHp / target.maxHp) < (h.emergencyThreshold || 0.40)) {
      target.state.emergencyHealUsedBySource[h.id] = true;
      target.state.emergencyHealUsed = true;
      const parts = [];
      if (h.emergencyCleanseCount) {
        const cl = cleanseCombatantDebuffs(target, h.emergencyCleanseCount);
        if (cl.length > 0) parts.push(`Thanh Tẩy ${cl.length} Debuff`);
      }
      if (h.emergencyHealPct) {
        const healed = applyHeal(target, target.maxHp * h.emergencyHealPct);
        parts.push(`+${healed.toLocaleString('vi-VN')} HP`);
      }
      if (h.emergencyDefBonusPct) {
        target.def = Math.round(target.def * (1 + h.emergencyDefBonusPct));
        parts.push(`+${Math.round(h.emergencyDefBonusPct * 100)}% DEF`);
      }
      if (!fastMode && parts.length > 0) pushEv({
        actor: target.id,
        action: 'heal',
        skill: `${h.label || h.source} (${parts.join(' & ')})`,
      });
    }
  }

  if (!opts?.nullified) {
    const genPostEvs = triggerGenesisPostDamage(
      target,
      attacker,
      {
        incomingDamage: Number(opts?.incomingDamage || 0),
        damageDealt: Number(opts?.damageDealt ?? opts?.incomingDamage ?? 0),
        absorbedByShield: Number(opts?.absorbedByShield || 0),
        isCrit: Boolean(opts?.isCrit),
        isExtraStrike: Boolean(opts?.isExtraStrike),
        nullified: Boolean(opts?.nullified),
      },
      postRng,
      opts,
    );
    if (!fastMode && genPostEvs.length > 0) events.push(...genPostEvs);
  }

  return events;
}

/**
 * Giai đoạn 5: Kích hoạt khi chịu đòn chí mạng (onLethalDamage, currentHp <= 0)
 */
export function triggerLethalInterception(target, attacker, rng, turnNumber = 1, opts = {}) {
  if (target?.state) target.state._pendingLethalCheck = false;
  if ((target?.maxHp || 0) <= 0) return { survived: false, skill: null, desc: null };
  if (target?.state?.dungeonNoRevive) return { survived: false, skill: null };
  if (isLaw2ImmortalitySuppressed(target, attacker, turnNumber, opts)) {
    return { survived: false, skill: null, desc: null };
  }
  const isBoss = Boolean(target?.isBoss);
  const MAX_LETHAL_SAVES = 2;
  const lethalSavesUsed = Number(target?.state?.lethalSavesUsed || 0);
  if (!isBoss && lethalSavesUsed >= MAX_LETHAL_SAVES) {
    return { survived: false, skill: null, desc: null };
  }
  const isSecondSave = !isBoss && lethalSavesUsed >= 1;
  const recordLethalSave = () => {
    if (target?.state) {
      target.state.lethalSavesUsed = Number(target.state.lethalSavesUsed || 0) + 1;
    }
  };

  const genFatal = triggerGenesisFatalCheck(target, attacker, rng, turnNumber, opts);
  if (genFatal?.survived) {
    recordLethalSave();
    return genFatal;
  }
  const markReviveMetric = () => {
    if (target?.state?.ultimate?.active) {
      target.state.ultimate.reviveTriggered = true;
    }
  };

  // 1. « Bất Hủ Thần Hoàng Ngọc »: Kim Thân Hộ Mệnh (Giữ 1 HP & miễn nhiễm 2 hiệp; lần cứu thứ 2 giảm còn 1 hiệp)
  if (!target.state.cheatDeathUsed && target.state.antiImmortalityTurns === 0 && hasItem(target, 'gem_mythic_1')) {
    const immTurns = isSecondSave ? Math.min(1, 2) : 2;
    target.state.cheatDeathUsed = true;
    target.currentHp = 1;
    target.state.isImmortalTurns = Math.max(target.state.isImmortalTurns || 0, immTurns);
    target.state.immortalGrantedTurn = turnNumber;
    recordLethalSave();
    markReviveMetric();
    return {
      survived: true,
      skill: '« Bất Hủ Thần Hoàng Ngọc » Kim Thân Hộ Mệnh',
      desc: `${target.name} kích hoạt Kim Thân Hộ Mệnh giữ 1 HP & Bất Tử ${immTurns} hiệp!`,
    };
  }

  // 2. Bất Tử Chu Tước Hồn (soul_epic_6): Chặn đòn chí tử 1 lần/trận giữ 20% HP (lần cứu thứ 2 giảm 50%)
  if (!target.state.cheatDeathUsed && target.state.antiImmortalityTurns === 0 && hasItem(target, 'soul_epic_6')) {
    const hpPct = isSecondSave ? 0.20 * 0.50 : 0.20;
    target.state.cheatDeathUsed = true;
    target.currentHp = Math.max(1, Math.floor(target.maxHp * hpPct));
    recordLethalSave();
    markReviveMetric();
    return {
      survived: true,
      skill: `Bất Tử Chu Tước Hồn (Giữ ${Math.round(hpPct * 100)}% HP)`,
      desc: `${target.name} chặn đòn chí tử giữ lại ${target.currentHp.toLocaleString('vi-VN')} HP!`,
    };
  }

  // 3. v1.3 / v1.7 Cheat-Death (Miễn Tử / Bất Tử Lôi Thạch / Huyền Vũ Ấn)
  const targetV13 = getActiveV13List(target);
  if (!target.state.cheatDeathUsed && target.state.antiImmortalityTurns === 0) {
    for (const h of targetV13) {
      if (h.cheatDeathMinHp1ImmortalTurns) {
        const immTurns = isSecondSave
          ? Math.min(1, Number(h.cheatDeathMinHp1ImmortalTurns || 0))
          : Number(h.cheatDeathMinHp1ImmortalTurns || 0);
        target.state.cheatDeathUsed = true;
        target.currentHp = 1;
        target.state.isImmortalTurns = Math.max(target.state.isImmortalTurns || 0, immTurns);
        target.state.immortalGrantedTurn = turnNumber;
        recordLethalSave();
        markReviveMetric();
        return {
          survived: true,
          skill: `${h.source} (Giữ 1 HP & Miễn ST ${immTurns} Hiệp)`,
          desc: `${target.name} chặn đòn chí tử giữ 1 HP!`,
        };
      }
      if (h.cheatDeathHpPct) {
        const hpPct = isSecondSave ? Number(h.cheatDeathHpPct) * 0.50 : Number(h.cheatDeathHpPct);
        const immTurns = h.cheatDeathImmortalTurns
          ? (isSecondSave ? Math.min(1, Number(h.cheatDeathImmortalTurns)) : Number(h.cheatDeathImmortalTurns))
          : 0;
        target.state.cheatDeathUsed = true;
        target.currentHp = Math.max(1, Math.floor(target.maxHp * hpPct));
        if (immTurns > 0) {
          target.state.isImmortalTurns = Math.max(target.state.isImmortalTurns || 0, immTurns);
          target.state.immortalGrantedTurn = turnNumber;
        }
        recordLethalSave();
        markReviveMetric();
        return {
          survived: true,
          skill: `${h.label || h.source} (Giữ ${Math.round(hpPct * 100)}% HP${immTurns ? ` & Bất Tử ${immTurns} Hiệp` : ''})`,
          desc: `${target.name} chặn đòn chí tử giữ lại ${target.currentHp.toLocaleString('vi-VN')} HP!`,
        };
      }
    }
  }

  // 4. Chu Tước Ấu Điểu & v1.3/v1.7 Phượng Hoàng / Chu Tước Tái Sinh
  if (!target.state.reviveUsed && target.state.antiImmortalityTurns === 0 && hasPet(target, 'chu_tuoc_au_dieu')) {
    const revPct = isSecondSave ? Math.min(0.30, 0.55 * 0.50) : 0.55;
    target.state.reviveUsed = true;
    target.currentHp = Math.max(1, Math.floor(target.maxHp * revPct));
    recordLethalSave();
    markReviveMetric();
    return {
      survived: true,
      skill: `Niết Bàn Tái Sinh (Hồi Sinh ${Math.round(revPct * 100)}% HP)`,
      desc: `${target.name} bốc cháy ngọn lửa Chu Tước, hồi sinh ${Math.round(revPct * 100)}% HP (${target.currentHp.toLocaleString('vi-VN')} HP)!`,
    };
  }
  if (!target.state.reviveUsed && target.state.antiImmortalityTurns === 0) {
    for (const h of targetV13) {
      if (h.reviveHpPct) {
        const revHpPct = isSecondSave ? Math.min(0.30, Number(h.reviveHpPct) * 0.50) : Number(h.reviveHpPct);
        const revShPct = h.reviveShieldPct
          ? (isSecondSave ? Math.min(0.22, Number(h.reviveShieldPct) * 0.50) : Number(h.reviveShieldPct))
          : 0;
        target.state.reviveUsed = true;
        target.currentHp = Math.max(1, Math.floor(target.maxHp * revHpPct));
        if (revShPct > 0) addShield(target, target.maxHp * revShPct);
        recordLethalSave();
        markReviveMetric();
        return {
          survived: true,
          skill: `${h.label || h.source} (Hồi Sinh ${Math.round(revHpPct * 100)}% HP)`,
          desc: `${target.name} tái sinh với ${target.currentHp.toLocaleString('vi-VN')} HP!`,
        };
      }
    }
  }

  if (!target.state.reviveUsed && target.state.antiImmortalityTurns === 0 && Number(target.bossConfig?.reviveHpPct || 0) > 0) {
    target.state.reviveUsed = true;
    const revPct = Number(target.bossConfig.reviveHpPct);
    target.currentHp = Math.max(1, Math.floor(target.maxHp * revPct));
    if (Number(target.bossConfig.reviveShieldPct || 0) > 0) {
      addShield(target, target.maxHp * Number(target.bossConfig.reviveShieldPct));
    }
    recordLethalSave();
    markReviveMetric();
    return {
      survived: true,
      skill: `Niết Bàn Linh Mạch (Hồi Sinh ${Math.round(revPct * 100)}% HP)`,
      desc: `${target.name} kích hoạt Niết Bàn Linh Mạch, tái sinh với ${target.currentHp.toLocaleString('vi-VN')} HP!`,
    };
  }

  return { survived: false, skill: null, desc: null };
}

/**
 * Cổng kiểm tra Bất Tử / Hồi Sinh hợp nhất cho mọi pha chiến đấu.
 * Chỉ tiêu thụ các đơn vị vừa tụt về <= 0 HP qua choke point sát thương (`_pendingLethalCheck === true`),
 * đảm bảo không bao giờ bỏ sót revive/cheat-death ở Đầu Lượt, Linh Vực, Phản Đòn, Ultimate hay Cuối Hiệp.
 */
export function resolveLethalForUnits(units = [], fallbackKillerResolver = null, rng = Math.random, turnNumber = 1, opts = {}) {
  const list = Array.isArray(units) ? units : [units];
  const seen = new Set();
  const survivors = [];
  for (let i = 0; i < list.length; i += 1) {
    const unit = list[i];
    if (!unit || seen.has(unit)) continue;
    seen.add(unit);
    if (unit.currentHp > 0) {
      if (unit.state?._pendingLethalCheck) unit.state._pendingLethalCheck = false;
      continue;
    }
    if (unit.state?._pendingLethalCheck !== true) continue;
    const fallbackKiller = typeof fallbackKillerResolver === 'function'
      ? fallbackKillerResolver(unit)
      : fallbackKillerResolver;
    const killer = unit.state._lethalKiller || fallbackKiller || null;
    const res = triggerLethalInterception(unit, killer, rng, turnNumber, opts);
    if (res?.survived) {
      survivors.push({ unit, killer, ...res });
    }
  }
  return survivors;
}

/**
 * Giai đoạn cuối hiệp HAX (v2.7 Angel & Thời Không Burst):
 * Kích hoạt spdEndTurnBurstPct & spdEndTurnExecuteThreshold đồng nhất cho 1v1 và 3v3.
 */
export function triggerHaxTurnEnd(sideA = [], sideB = [], rng = Math.random, turnNumber = 1, opts = {}) {
  const unitsA = Array.isArray(sideA) ? sideA : [sideA];
  const unitsB = Array.isArray(sideB) ? sideB : [sideB];
  const fastMode = Boolean(opts?.fastMode);
  const events = [];

  for (const [allies, enemies] of [[unitsA, unitsB], [unitsB, unitsA]]) {
    for (const actor of allies) {
      if (!actor || actor.currentHp <= 0) continue;
      const target = enemies.find((e) => e && e.currentHp > 0) || null;
      if (!target) continue;
      const activeV13 = getActiveV13List(actor);
      const burstPct = sumV13Prop(activeV13, 'spdEndTurnBurstPct');
      if (burstPct <= 0) continue;
      if (isCombatantImmortal(target)) continue;

      const execThresh = activeV13.reduce((m, e) => Math.max(m, Number(e.spdEndTurnExecuteThreshold || 0)), 0);
      const effSpd = getEffectiveCombatSpd(actor);
      const cappedBurstPct = Math.min(1.65, burstPct);
      const trueRes = getTrueDamageResistPct(target, actor, turnNumber, opts);
      const targetHpRatio = target.maxHp > 0 ? target.currentHp / target.maxHp : 1;
      const execMult = (execThresh > 0 && targetHpRatio <= execThresh) ? 1.65 : 1.0;
      const rawBurst = Math.min(
        Math.floor((actor.atk || 500) * 1.45 * execMult),
        Math.max(80, Math.floor(effSpd * cappedBurstPct * execMult)),
      );
      const burstDmg = Math.max(1, Math.floor(rawBurst * (1 - trueRes)));
      const res = absorbDamageWithShield(target, burstDmg, {
        damageType: 'true',
        ignoresShield: false,
        attacker: actor,
        turnNumber,
        channel: 'hax_turn_end',
        mode: opts?.mode,
        dungeonRules: opts?.dungeonRules,
      });

      const totalBurstOut = (res.hpLoss || 0) + (res.absorbed || 0);
      if (totalBurstOut > 0) {
        if (actor.state?.ultimate?.active) {
          actor.state.ultimate.dmgDealt = (actor.state.ultimate.dmgDealt || 0) + totalBurstOut;
        }
        if (target.state?.ultimate?.active) {
          target.state.ultimate.dmgTaken = (target.state.ultimate.dmgTaken || 0) + totalBurstOut;
        }
      }

      let lethalSaveDesc = null;
      const lethalList = resolveLethalForUnits([target], actor, rng, turnNumber, opts);
      if (lethalList[0]) {
        lethalSaveDesc = lethalList[0].desc || lethalList[0].skill || null;
      }

      if (!fastMode && (res.hpLoss > 0 || res.absorbed > 0)) {
        const shieldNote = res.absorbed > 0 ? `, khiên chặn ${res.absorbed.toLocaleString('vi-VN')}` : '';
        const execNote = execMult > 1 ? ` (×1.65 Ngưỡng ${Math.round(execThresh * 100)}% HP)` : '';
        const saveNote = lethalSaveDesc ? ` • ${lethalSaveDesc}` : '';
        events.push({
          actor: actor.id,
          target: target.id,
          action: 'hax_turn_end',
          damage: res.hpLoss,
          absorbedByShield: res.absorbed,
          skill: `Thời Tốc Dư Chấn Cuối Hiệp${execNote}: -${res.hpLoss.toLocaleString('vi-VN')} HP${shieldNote}${saveNote}`,
        });
      }
    }
  }

  return events;
}
