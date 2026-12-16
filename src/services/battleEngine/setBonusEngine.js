/**
 * src/services/battleEngine/setBonusEngine.js
 * Hệ Thống Buff SET Ver 1.5 (2 Tầng Không Cộng Dồn — Tự Chọn Mức Mạnh Hơn):
 * - Tầng A (Full Hệ Thường):
 *   + 4/4 (Pet + 3 Pháp Bảo cùng hệ): +8% toàn chỉ số (ATK / DEF / SPD / HP)
 *   + 5/5 (+ Linh Vực khớp hệ): +12% toàn chỉ số
 * - Tầng B (Set Thần Thoại Cùng Hệ / Chủ Đề):
 *   + 2 món Thần Thoại/Tối Thượng cùng hệ: +6% toàn chỉ số
 *   + 3 món: +12% toàn chỉ số
 *   + 4 món: +18% toàn chỉ số
 *   + 5/5 món: +25% toàn chỉ số + 10% Xuyên Giáp (Def Pierce) + 1 Linh Mạch khởi đầu trận
 */

import {
  V26_SIGNATURE_BY_ID,
} from '../../data/v26SignatureRelicsCatalog.js';
import {
  isVampirePetType,
  V30_VAMPIRE_SIG_DOMAIN_BY_ID,
  isVampireSignatureDomainOffOwner,
} from '../../data/v30VampireCatalog.js';

export const DOMAIN_TO_PET_ELEMENTS = {
  'Kiếm Vực': ['Kim', 'Lôi'],
  'Huyễn Vực': ['Thủy', 'Mộc', 'Hư Không'],
  'Trận Vực': ['Thổ', 'Hỏa'],
  'Minh Vực': ['Ám'],
  'Thánh Vực': ['Quang'],
  'Hỗn Độn Vực': ['Hỗn Độn'],
};

const MYTHIC_SET_PCT_BY_COUNT = {
  2: 6,
  3: 12,
  4: 18,
  5: 25,
};

function isMythicOrSupreme(rarityKey) {
  const rk = String(rarityKey || '').toLowerCase();
  return rk === 'mythic' || rk === 'unique_supreme' || rk === 'evolved_supreme' || rk === 'supreme' || rk === 'hon_nguyen' || rk === 'cuu_cuc';
}

export function doesDomainMatchElement(domain, petElement) {
  if (!domain || !petElement) return false;
  const domElem = String(domain.element || '').trim();
  const mapped = DOMAIN_TO_PET_ELEMENTS[domElem];
  if (!Array.isArray(mapped)) return false;
  return mapped.includes(String(petElement).trim());
}

/**
 * Đánh giá Set Bonus từ Pet, 3 Pháp Bảo (weapon, gem, soul) và Linh Vực (domainLoadout.domain).
 */
export function evaluateSetBonus({ pet = null, equipment = {}, domainLoadout = {} } = {}) {
  const petElem = String(pet?.element || '').trim();
  const petType = String(pet?.pet_type || pet?.type || '').trim();
  const weapon = equipment?.weapon || null;
  const gem = equipment?.gem || null;
  const soul = equipment?.soul || null;
  const domain = domainLoadout?.domain || null;

  const isVampire = isVampirePetType(pet || petType);

  // Ver 2.5B + Ver 3.0 Task 9 (6-Cứu-Cực Rule):
  // - Non-Vampire: Trang bị Cứu Cực khác chủ vẫn tính vào Set 5 ô Nguyên Tố / Thần Thoại (trừ đồ độc quyền Fuyumi khác chủ).
  // - Vampire: Pháp Bảo Cứu Cực (is_signature) KHÔNG được tính vào Set 5/5 Nguyên Tố/Thần Thoại (0% Pháp Bảo Set; chỉ đồ thường tính 100%).
  const isExcludedGearForSet = (g) => {
    if (!g?.item_id) return false;
    const meta = V26_SIGNATURE_BY_ID[g.item_id] || (g.is_signature ? g : null);
    if (!meta) return false;
    if (isVampire) return true;
    if (!meta.is_exclusive_fuyumi) return false;
    const ownerPet = String(meta.signature_pet_type || meta.owner_pet_id || '').trim();
    return Boolean(!petType || g.signature_off_owner || g.signature_dormant || (ownerPet && ownerPet !== petType));
  };
  const gearSlots = [weapon, gem, soul].map((g) => (isExcludedGearForSet(g) ? null : g));
  const doesDomainMatchForPet = (dom, el) => {
    if (!dom || !el) return false;
    if (dom.is_signature_domain && petType && dom.signature_pet_type === petType && el === petElem) {
      return true;
    }
    return doesDomainMatchElement(dom, el);
  };

  // --- Tầng A: Full Hệ Thường (Pet + 3 Gear cùng hệ; +1 nếu có Domain khớp hệ) ---
  let tierA = {
    active: false,
    tier: null,
    label: '',
    element: petElem || null,
    count: 0,
    maxCount: 5,
    statBonusPct: 0,
    defPiercePct: 0,
    bonusStartingLinhMach: 0,
  };

  if (petElem) {
    const all3GearMatch = gearSlots.every((g) => g && String(g.element || '').trim() === petElem);
    if (all3GearMatch) {
      const domMatch = doesDomainMatchForPet(domain, petElem);
      const count = domMatch ? 5 : 4;
      const pct = domMatch ? 12 : 8;
      tierA = {
        active: true,
        tier: domMatch ? 'element_5' : 'element_4',
        label: `Full Hệ ${petElem} (${count}/5)`,
        element: petElem,
        count,
        maxCount: 5,
        statBonusPct: pct,
        defPiercePct: 0,
        bonusStartingLinhMach: 0,
      };
    }
  }

  // --- Tầng B: Set Thần Thoại (2/3/4/5 món Thần Thoại/Tối Thượng cùng hệ) ---
  const mythicPieces = [
    ...(pet && isMythicOrSupreme(pet.rarity_key) && petElem ? [{ kind: 'pet', element: petElem }] : []),
    ...gearSlots
      .filter((g) => g && isMythicOrSupreme(g.rarity_key) && g.element)
      .map((g) => ({ kind: 'gear', element: String(g.element).trim() })),
  ];
  const mythicDomain = domain && (isMythicOrSupreme(domain.rarity_key) || domain.is_exclusive_fuyumi) ? domain : null;

  const candidateElements = new Set(mythicPieces.map((p) => p.element));
  if (mythicDomain && DOMAIN_TO_PET_ELEMENTS[mythicDomain.element]) {
    for (const el of DOMAIN_TO_PET_ELEMENTS[mythicDomain.element]) {
      candidateElements.add(el);
    }
  }

  let bestMythic = null;
  for (const el of candidateElements) {
    let count = mythicPieces.filter((p) => p.element === el).length;
    if (mythicDomain && doesDomainMatchForPet(mythicDomain, el)) {
      count += 1;
    }
    const cappedCount = Math.min(5, count);
    const pct = MYTHIC_SET_PCT_BY_COUNT[cappedCount] || 0;
    if (pct > 0 && (!bestMythic || pct > bestMythic.statBonusPct)) {
      bestMythic = {
        active: true,
        tier: `mythic_${cappedCount}`,
        label: `Set Thần Thoại ${el} (${cappedCount}/5)`,
        element: el,
        count: cappedCount,
        maxCount: 5,
        statBonusPct: pct,
        defPiercePct: cappedCount >= 5 ? 10 : 0,
        bonusStartingLinhMach: cappedCount >= 5 ? 1 : 0,
      };
    }
  }

  // Không cộng dồn: chọn tầng có % chỉ số cao hơn (hòa ưu tiên Set Thần Thoại vì có perk phụ)
  const chosen = bestMythic && bestMythic.statBonusPct >= tierA.statBonusPct
    ? bestMythic
    : (tierA.active ? tierA : null);

  if (!chosen) {
    return {
      active: false,
      tier: null,
      label: 'Chưa kích hoạt Set',
      element: petElem || null,
      count: 0,
      maxCount: 5,
      statBonusPct: 0,
      defPiercePct: 0,
      bonusStartingLinhMach: 0,
      badgeText: '',
    };
  }

  const extras = [];
  if (chosen.defPiercePct > 0) extras.push(`+${chosen.defPiercePct}% Xuyên DEF`);
  if (chosen.bonusStartingLinhMach > 0) extras.push(`+${chosen.bonusStartingLinhMach} Linh Mạch`);
  const extraStr = extras.length ? ` • ${extras.join(' • ')}` : '';

  return {
    ...chosen,
    badgeText: `${chosen.label}: +${chosen.statBonusPct}% Chỉ Số${extraStr}`,
  };
}

/**
 * Hệ Thống Set Bonus Chuyên Vũ Cứu Cực (3 Ô: Weapon + Gem + Soul khớp pet_type) — SuMi Ver 2.6.
 * TÁCH BIỆT HOÀN TOÀN với Set Bonus 5 ô Linh Vực (`evaluateSetBonus`).
 * - 1/3: +15% toàn chỉ số + mở khóa toàn bộ kỹ năng trấn + Cộng Hưởng Cảnh Giới (+10% / +15% / +20% theo Tối Thượng / Chân Thần / Hồn Nguyên).
 * - 2/3: +28% toàn chỉ số + 12% Xuyên DEF (qua trần inverse-product <= 72%) + 1 Linh Mạch khởi đầu + giảm khóa Tru Tiên địch 3h -> 2h.
 * - 3/3: +45% toàn chỉ số + 20% Xuyên DEF + 2 Linh Mạch khởi đầu + 15% Skill Power + Đạo Hộ Tuyệt Đối (khóa Tru Tiên địch tối đa 1h) + đồng kích cả 3 trấn bảo.
 */
export const SIGNATURE_SET_TIERS = Object.freeze({
  1: Object.freeze({
    count: 1,
    statBonusPct: 15,
    defPiercePct: 0,
    bonusStartingLinhMach: 0,
    skillPowerBonusPct: 0,
    truTienMaxLockTurns: 3,
    daoHoTuyetDoi: false,
    synchronizedAll3: false,
  }),
  2: Object.freeze({
    count: 2,
    statBonusPct: 28,
    defPiercePct: 12,
    bonusStartingLinhMach: 1,
    skillPowerBonusPct: 0,
    truTienMaxLockTurns: 2,
    daoHoTuyetDoi: false,
    synchronizedAll3: false,
  }),
  3: Object.freeze({
    count: 3,
    statBonusPct: 45,
    defPiercePct: 20,
    bonusStartingLinhMach: 2,
    skillPowerBonusPct: 15,
    truTienMaxLockTurns: 1,
    daoHoTuyetDoi: true,
    synchronizedAll3: true,
  }),
});

export function resolveSignatureBondResonancePct(pet = null) {
  if (!pet) return 10;
  const pt = String(pet.pet_type || pet.type || pet.petType || '').trim();
  const rk = String(pet.rarity_key || pet.petRarityKey || '').toLowerCase();
  const isFuyumiSup = pt === 'cuu_vi_hong_ho' && !pet.suppress_fuyumi_supreme;
  if (pet.is_hon_nguyen || pet.isHonNguyen || isFuyumiSup || rk === 'hon_nguyen' || rk === 'supreme') {
    return 20;
  }
  if (pet.is_evolved || pet.isEvolved || rk === 'evolved_supreme') {
    return 15;
  }
  return 10;
}

export function evaluateSignatureSetBonus({ pet = null, equipment = {}, domainLoadout = {} } = {}) {
  const petType = String(pet?.pet_type || pet?.type || pet?.petType || '').trim();
  const isVampire = isVampirePetType(pet || petType);

  if (isVampire) {
    // Luật 6-Cứu-Cực cho Vampire:
    // - 0% Set Bonus từ Pháp Bảo Cứu Cực (tắt Set 1/3..3/3 Pháp Bảo & tắt Set 2/3 Thiên Sứ Vạn Tương).
    // - 100% Set Bonus từ 3 Ô Huyết Vực Cứu Cực (Linh Vực / Thần Thức / Thần Cảnh) khớp chủ nhân Vampire!
    const matchedSlots = [];
    const dormantSlots = [];
    for (const key of ['weapon', 'gem', 'soul']) {
      const item = equipment?.[key] || null;
      if (!item?.item_id) continue;
      const meta = V26_SIGNATURE_BY_ID[item.item_id] || (item.is_signature ? item : null);
      if (!meta) continue;
      dormantSlots.push({
        slot: key,
        item_id: item.item_id,
        owner_pet_id: String(meta.signature_pet_type || meta.owner_pet_id || '').trim(),
        is_angel_universal_relic: false,
        vampire_damped: true,
      });
    }

    const domSlots = [
      { key: 'domain', item: domainLoadout?.domain || null },
      { key: 'sense', item: domainLoadout?.sense || null },
      { key: 'realm', item: domainLoadout?.realm || null },
    ];
    for (const { key, item } of domSlots) {
      if (!item) continue;
      const did = String(item.domain_id || item.sense_id || item.realm_id || item.entity_id || item.item_id || item.id || '').trim();
      if (!did) continue;
      const meta = V30_VAMPIRE_SIG_DOMAIN_BY_ID[did] || (item.is_signature_domain ? item : null);
      if (!meta) continue;
      const ownerPet = String(meta.signature_pet_type || meta.owner_pet_id || '').trim();
      const isOffOwner = isVampireSignatureDomainOffOwner(did, petType);
      if (isOffOwner || !ownerPet || ownerPet !== petType) {
        dormantSlots.push({
          slot: key,
          item_id: did,
          owner_pet_id: ownerPet,
          is_signature_domain: true,
        });
        continue;
      }
      matchedSlots.push({
        slot: key,
        item_id: did,
        stage: Math.max(1, Math.min(3, Math.floor(Number(item.signature_stage || 1)))),
      });
    }

    const count = matchedSlots.length;
    const tierCfg = SIGNATURE_SET_TIERS[count] || null;
    if (!tierCfg) {
      return {
        active: false,
        tier: null,
        label: 'Chưa kích hoạt Set Huyết Vực Cứu Cực',
        petType: petType || null,
        isVampireDomainSet: true,
        count: 0,
        maxCount: 3,
        matchedSlots: [],
        dormantSlots,
        angelUniversalSetActive: false,
        angelUniversalCount: 0,
        angelStatBonusPct: 0,
        angelSpdBonusPct: 0,
        statBonusPct: 0,
        spdBonusPct: 0,
        unlockFullRelicSkills: false,
        bondResonancePct: 0,
        defPiercePct: 0,
        bonusStartingLinhMach: 0,
        skillPowerBonusPct: 0,
        truTienMaxLockTurns: 3,
        daoHoTuyetDoi: false,
        synchronizedAll3: false,
        badgeText: '',
      };
    }

    const bondResonancePct = resolveSignatureBondResonancePct(pet);
    const realmTag = bondResonancePct === 20 ? 'Hồn Nguyên' : (bondResonancePct === 15 ? 'Chân Thần' : 'Tối Thượng');
    const extras = [`Cộng Hưởng ${realmTag} +${bondResonancePct}%`];
    if (tierCfg.defPiercePct > 0) extras.push(`+${tierCfg.defPiercePct}% Xuyên DEF`);
    if (tierCfg.bonusStartingLinhMach > 0) extras.push(`+${tierCfg.bonusStartingLinhMach} Linh Mạch`);
    if (tierCfg.skillPowerBonusPct > 0) extras.push(`+${tierCfg.skillPowerBonusPct}% Skill Power`);
    if (tierCfg.daoHoTuyetDoi) extras.push('Đạo Hộ Tuyệt Đối (Khóa Tru Tiên tối đa 1h)');
    else if (tierCfg.truTienMaxLockTurns < 3) extras.push(`Giảm khóa Tru Tiên còn ${tierCfg.truTienMaxLockTurns}h`);

    const label = `Set Huyết Vực Cứu Cực (${count}/3)`;
    return {
      active: true,
      tier: `signature_domain_${count}`,
      label,
      petType,
      isVampireDomainSet: true,
      count,
      maxCount: 3,
      matchedSlots,
      dormantSlots,
      angelUniversalSetActive: false,
      angelUniversalCount: 0,
      angelStatBonusPct: 0,
      angelSpdBonusPct: 0,
      statBonusPct: tierCfg.statBonusPct,
      spdBonusPct: 0,
      unlockFullRelicSkills: true,
      bondResonancePct,
      defPiercePct: tierCfg.defPiercePct,
      bonusStartingLinhMach: tierCfg.bonusStartingLinhMach,
      skillPowerBonusPct: tierCfg.skillPowerBonusPct,
      truTienMaxLockTurns: tierCfg.truTienMaxLockTurns,
      daoHoTuyetDoi: tierCfg.daoHoTuyetDoi,
      synchronizedAll3: tierCfg.synchronizedAll3,
      badgeText: `${label}: +${tierCfg.statBonusPct}% Chỉ Số • ${extras.join(' • ')}`,
    };
  }

  const slots = [
    { key: 'weapon', item: equipment?.weapon || null },
    { key: 'gem', item: equipment?.gem || null },
    { key: 'soul', item: equipment?.soul || null },
  ];

  const matchedSlots = [];
  const dormantSlots = [];
  let angelOffOwnerCount = 0;
  for (const { key, item } of slots) {
    if (!item || !item.item_id) continue;
    const meta = V26_SIGNATURE_BY_ID[item.item_id] || (item.is_signature ? item : null);
    if (!meta) continue;
    const ownerPet = String(meta.signature_pet_type || meta.owner_pet_id || '').trim();
    const isOffOwner = Boolean(!petType || item.signature_off_owner || item.signature_dormant || (ownerPet && ownerPet !== petType));
    const isAngelUniversal = Boolean(meta.is_angel_universal_relic || item.is_angel_universal_relic) && !Boolean(meta.is_exclusive_fuyumi || item.is_exclusive_fuyumi);
    if (isOffOwner) {
      if (isAngelUniversal) angelOffOwnerCount += 1;
      dormantSlots.push({
        slot: key,
        item_id: item.item_id,
        owner_pet_id: ownerPet,
        is_angel_universal_relic: isAngelUniversal,
      });
      continue;
    }
    if (petType && ownerPet === petType) {
      matchedSlots.push({
        slot: key,
        item_id: item.item_id,
        stage: Math.max(1, Math.min(3, Math.floor(Number(item.signature_stage || 1)))),
      });
    }
  }

  const angelUniversalSetActive = angelOffOwnerCount >= 2;
  const angelStatBonusPct = angelUniversalSetActive ? 6 : 0;
  const angelSpdBonusPct = angelUniversalSetActive ? 8 : 0;

  const count = matchedSlots.length;
  const tierCfg = SIGNATURE_SET_TIERS[count] || null;
  if (!tierCfg && !angelUniversalSetActive) {
    return {
      active: false,
      tier: null,
      label: 'Chưa kích hoạt Set Chuyên Vũ',
      petType: petType || null,
      count: 0,
      maxCount: 3,
      matchedSlots: [],
      dormantSlots,
      angelUniversalSetActive: false,
      angelUniversalCount: angelOffOwnerCount,
      angelStatBonusPct: 0,
      angelSpdBonusPct: 0,
      statBonusPct: 0,
      spdBonusPct: 0,
      unlockFullRelicSkills: false,
      bondResonancePct: 0,
      defPiercePct: 0,
      bonusStartingLinhMach: 0,
      skillPowerBonusPct: 0,
      truTienMaxLockTurns: 3,
      daoHoTuyetDoi: false,
      synchronizedAll3: false,
      badgeText: '',
    };
  }

  if (!tierCfg && angelUniversalSetActive) {
    const angelLabel = `Cộng Hưởng Thiên Sứ Vạn Tương (${angelOffOwnerCount}/3)`;
    return {
      active: true,
      tier: `angel_universal_${angelOffOwnerCount}`,
      label: angelLabel,
      petType: petType || null,
      count: 0,
      maxCount: 3,
      matchedSlots: [],
      dormantSlots,
      angelUniversalSetActive: true,
      angelUniversalCount: angelOffOwnerCount,
      angelStatBonusPct,
      angelSpdBonusPct,
      statBonusPct: angelStatBonusPct,
      spdBonusPct: angelSpdBonusPct,
      unlockFullRelicSkills: false,
      bondResonancePct: 0,
      defPiercePct: 0,
      bonusStartingLinhMach: 0,
      skillPowerBonusPct: 0,
      truTienMaxLockTurns: 3,
      daoHoTuyetDoi: false,
      synchronizedAll3: false,
      badgeText: `${angelLabel}: +8% SPD & +6% Toàn Chỉ Số (Khác Chủ)`,
    };
  }

  const bondResonancePct = resolveSignatureBondResonancePct(pet);
  const realmTag = bondResonancePct === 20 ? 'Hồn Nguyên' : (bondResonancePct === 15 ? 'Chân Thần' : 'Tối Thượng');
  const extras = [`Cộng Hưởng ${realmTag} +${bondResonancePct}%`];
  if (tierCfg.defPiercePct > 0) extras.push(`+${tierCfg.defPiercePct}% Xuyên DEF`);
  if (tierCfg.bonusStartingLinhMach > 0) extras.push(`+${tierCfg.bonusStartingLinhMach} Linh Mạch`);
  if (tierCfg.skillPowerBonusPct > 0) extras.push(`+${tierCfg.skillPowerBonusPct}% Skill Power`);
  if (tierCfg.daoHoTuyetDoi) extras.push('Đạo Hộ Tuyệt Đối (Khóa Tru Tiên tối đa 1h)');
  else if (tierCfg.truTienMaxLockTurns < 3) extras.push(`Giảm khóa Tru Tiên còn ${tierCfg.truTienMaxLockTurns}h`);
  if (angelUniversalSetActive) extras.push(`Thiên Sứ Vạn Tương (${angelOffOwnerCount}/3) +8% SPD & +6% Toàn Chỉ Số`);

  const totalStatBonusPct = tierCfg.statBonusPct + angelStatBonusPct;
  const label = `Set Chuyên Vũ Cứu Cực (${count}/3)`;
  return {
    active: true,
    tier: `signature_${count}`,
    label,
    petType,
    count,
    maxCount: 3,
    matchedSlots,
    dormantSlots,
    angelUniversalSetActive,
    angelUniversalCount: angelOffOwnerCount,
    angelStatBonusPct,
    angelSpdBonusPct,
    statBonusPct: totalStatBonusPct,
    spdBonusPct: angelSpdBonusPct,
    unlockFullRelicSkills: true,
    bondResonancePct,
    defPiercePct: tierCfg.defPiercePct,
    bonusStartingLinhMach: tierCfg.bonusStartingLinhMach,
    skillPowerBonusPct: tierCfg.skillPowerBonusPct,
    truTienMaxLockTurns: tierCfg.truTienMaxLockTurns,
    daoHoTuyetDoi: tierCfg.daoHoTuyetDoi,
    synchronizedAll3: tierCfg.synchronizedAll3,
    badgeText: `${label}: +${totalStatBonusPct}% Chỉ Số • ${extras.join(' • ')}`,
  };
}
