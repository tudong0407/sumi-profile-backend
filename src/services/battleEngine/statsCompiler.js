import { getProfileData } from '../profileService.js';
import { getUserBusyExplorationAssets } from '../explorerService.js';
import {
  PET_BY_TYPE,
  EQUIPMENT_BY_ID,
  DOMAIN_BY_ID,
  DIVINE_SENSE_BY_ID,
  DIVINE_REALM_BY_ID,
  ALL_PET_EVOLUTIONS,
  V17_PET_EVOLUTIONS,
  FUYUMI_SUPREME_EVOLUTION,
  ALL_EQUIP_EVOLUTIONS,
  ALL_V20_HON_NGUYEN_BY_PET,
  upgradeHonNguyenUltimateDef,
  NHIEM_NHIEM_BOT_ID,
  resolveEntityDisplayRarityKey,
  normalizeEnchantGrade,
  getEnchantMultiplier,
  SIGNATURE_OFF_OWNER_LABEL,
  normalizeSignatureStage,
  normalizeSignatureRefine,
  isSignatureRelicItem,
  isSignatureRelicOffOwner,
  getSignatureRelicAssetPath,
  getSignatureRelicStageStats,
  isVampirePetType,
  V30_VAMPIRE_SIG_DOMAIN_BY_ID,
  isVampireSignatureDomainItem,
  isVampireSignatureDomainOffOwner,
  computePhapTuongEffects,
  resolvePetLinhNguyenTierKey,
  scaleProportionalStat,
} from '../../data/catalog.js';
import { VAMPIRE_PHAP_BAO_DAMP_LABEL } from '../../data/signatureRelicBuilder.js';
import { em, petEmoji } from '../../config/emojiHelper.js';
import { V13_PET_HAX, V13_EQUIP_HAX, getEquipV13HaxEntry } from './v13HaxRegistry.js';
import { evaluateSetBonus, evaluateSignatureSetBonus } from './setBonusEngine.js';
import { createUltimateState } from './ultimateEngine.js';
import { getGenesisSkillMeta, getTierRank } from './genesisEngine.js';
import { computeBondTierState, computeBondBuffsForTier } from '../../data/v18PetBondCatalog.js';
import {
  getActivePetDiscontentState,
  computeDiscontentPenaltyPct,
  resolveEffectiveDiscontent,
  __isQuanliTestMode,
} from '../quanliService.js';

function resolveDomainLoadout(profile) {
  const raw = profile?.domain_loadout || profile?.domainLoadout || {};
  const d = typeof raw.domain === 'string'
    ? DOMAIN_BY_ID[raw.domain]
    : (raw.domain || (raw.domain_id ? DOMAIN_BY_ID[raw.domain_id] : null));
  const s = typeof raw.sense === 'string'
    ? DIVINE_SENSE_BY_ID[raw.sense]
    : (raw.sense || (raw.sense_id ? DIVINE_SENSE_BY_ID[raw.sense_id] : null));
  const r = typeof raw.realm === 'string'
    ? DIVINE_REALM_BY_ID[raw.realm]
    : (raw.realm || (raw.realm_id ? DIVINE_REALM_BY_ID[raw.realm_id] : null));
  return {
    domain: d || null,
    sense: s || null,
    realm: r || null,
  };
}

function enrichDomainPiece(rawPiece, kind, petType = '') {
  if (!rawPiece) return null;
  const catByKind = kind === 'domain' ? DOMAIN_BY_ID : (kind === 'sense' ? DIVINE_SENSE_BY_ID : DIVINE_REALM_BY_ID);
  const id = typeof rawPiece === 'string'
    ? rawPiece.trim()
    : String(rawPiece.domain_id || rawPiece.sense_id || rawPiece.realm_id || rawPiece.entity_id || rawPiece.item_id || rawPiece.id || '').trim();
  const cat = id ? (catByKind[id] || V30_VAMPIRE_SIG_DOMAIN_BY_ID[id] || null) : null;
  const baseObj = typeof rawPiece === 'string' ? (cat || null) : (cat ? { ...cat, ...rawPiece } : { ...rawPiece });
  if (!baseObj) return null;
  if (!isVampireSignatureDomainItem(cat || baseObj)) {
    return baseObj;
  }

  const rawStage = normalizeSignatureStage(baseObj.signature_stage ?? 1);
  const effRefine = normalizeSignatureRefine(baseObj.signature_refine ?? 1);
  const grade = normalizeEnchantGrade(baseObj.enchant_grade || 'D');
  const enchantMult = getEnchantMultiplier(grade);
  const cleanPetType = String(petType || '').trim();
  const isOffOwner = isVampireSignatureDomainOffOwner(id || cat || baseObj, cleanPetType);
  const effStage = isOffOwner ? 1 : rawStage;
  const stageStats = getSignatureRelicStageStats(cat || baseObj, rawStage, isOffOwner, effRefine, cleanPetType);
  const stageAsset = getSignatureRelicAssetPath(id, rawStage) || cat?.file || baseObj.file || null;

  return {
    ...baseObj,
    entity_kind: kind,
    is_signature: true,
    is_signature_domain: true,
    isCuuCucDomain: true,
    rarity: 'Cứu Cực',
    rarity_key: 'cuu_cuc',
    display_rarity_key: 'cuu_cuc',
    signature_pet_type: cat?.signature_pet_type || baseObj.signature_pet_type || null,
    signature_stage: rawStage,
    signature_effective_stage: effStage,
    signature_refine: effRefine,
    signature_off_owner: isOffOwner,
    enchant_grade: grade,
    enchant_applied: true,
    file: stageAsset,
    bonus_atk: stageStats ? Math.round(stageStats.bonus_atk * enchantMult) : 0,
    bonus_def: stageStats ? Math.round(stageStats.bonus_def * enchantMult) : 0,
    bonus_spd: stageStats ? Math.round(stageStats.bonus_spd * enchantMult) : 0,
    bonus_hp: stageStats ? Math.round(stageStats.bonus_hp * enchantMult) : 0,
    bonus_crit: stageStats ? Number(stageStats.bonus_crit || 0) : 0,
  };
}

function enrichEquipItem(rawItem, slot, petType = '') {
  if (!rawItem) return null;
  const cat = rawItem.item_id ? EQUIPMENT_BY_ID[rawItem.item_id] : null;
  const grade = normalizeEnchantGrade(rawItem.enchant_grade || 'D');
  const alreadyApplied = Boolean(rawItem.enchant_applied);
  const mult = alreadyApplied ? 1.0 : getEnchantMultiplier(grade);

  const isSignature = Boolean(rawItem.is_signature || cat?.is_signature || isSignatureRelicItem(rawItem.item_id));
  if (isSignature) {
    const rawStage = normalizeSignatureStage(rawItem.signature_stage ?? 1);
    const effRefine = normalizeSignatureRefine(rawItem.signature_refine ?? 1);
    const ownerPet = String(cat?.signature_pet_type || rawItem.signature_pet_type || '').trim();
    const cleanPetType = String(petType || '').trim();
    const isVampireWearer = isVampirePetType(cleanPetType);
    const isOffOwner = isVampireWearer
      ? true
      : (rawItem.signature_dormant === true
        ? true
        : ((cleanPetType && ownerPet)
          ? isSignatureRelicOffOwner(rawItem.item_id || cat || rawItem, cleanPetType)
          : Boolean(rawItem.signature_off_owner)));
    const effStage = isOffOwner ? 1 : rawStage;
    const isExclSealed = isOffOwner && Boolean(cat?.is_exclusive_fuyumi || rawItem.is_exclusive_fuyumi);
    const sigStatsAlreadyApplied = Boolean(rawItem.signature_stats_applied);
    const stageStats = getSignatureRelicStageStats(cat || rawItem, rawStage, isOffOwner, effRefine, cleanPetType);
    const enchantMult = getEnchantMultiplier(grade);
    const stageAsset = getSignatureRelicAssetPath(rawItem.item_id, rawStage) || cat?.file || rawItem.file || null;
    const baseName = cat?.item_name || rawItem.item_name || rawItem.item_id;
    const baseHaxDesc = cat?.hax_description ?? rawItem.hax_description ?? null;
    const isAngelUniversal = !isVampireWearer && Boolean(cat?.is_angel_universal_relic || rawItem.is_angel_universal_relic) && !Boolean(cat?.is_exclusive_fuyumi || rawItem.is_exclusive_fuyumi);
    const offOwnerNote = isVampireWearer
      ? `${VAMPIRE_PHAP_BAO_DAMP_LABEL} Huyết Tộc đeo Pháp Bảo Cứu Cực hưởng đúng 70% chỉ số & HAX Bậc 1 (0% Set Pháp Bảo; Huyết Vực Cứu Cực giữ 100%).`
      : (isAngelUniversal
        ? `${SIGNATURE_OFF_OWNER_LABEL} [Thiên Thần Vạn Tương] Hưởng 1.14× chỉ số (×Tinh Luyện) & giữ 100% HAX Bậc 1 (2–3 món kích hoạt Set +8% SPD & +6% Toàn Chỉ Số); Bậc 2/3, Tuyệt Kỹ & Thần Kỹ mở khóa cho Thiên Thần chủ nhân.`
        : `${SIGNATURE_OFF_OWNER_LABEL} Giữ 100% chỉ số & HAX Bậc 1; Bậc 2/3, Tuyệt Kỹ, Thần Kỹ Sáng Thế & Set Chuyên Vũ chỉ kích hoạt cho Linh Thú chủ nhân.`);
    const exclSealedDesc = `${SIGNATURE_OFF_OWNER_LABEL} Trang bị độc quyền Fuyumi — toàn bộ HAX, Tuyệt Kỹ, Thần Kỹ Sáng Thế & Set Chuyên Vũ bị phong ấn khi mang khác chủ.`;
    const merged = {
      ...(cat || {}),
      ...rawItem,
      slot: rawItem.slot || cat?.item_type || slot,
      rarity: 'Cứu Cực',
      rarity_key: 'cuu_cuc',
      display_rarity_key: 'cuu_cuc',
      is_signature: true,
      is_angel_universal_relic: Boolean(cat?.is_angel_universal_relic || rawItem.is_angel_universal_relic),
      signature_pet_type: ownerPet || null,
      signature_stage: rawStage,
      signature_effective_stage: effStage,
      signature_refine: effRefine,
      signature_off_owner: isOffOwner,
      signature_vampire_damped: isVampireWearer,
      signature_dormant: false,
      signature_seal_label: isVampireWearer ? VAMPIRE_PHAP_BAO_DAMP_LABEL : (isOffOwner ? SIGNATURE_OFF_OWNER_LABEL : null),
      signature_stats_applied: true,
      enchant_grade: grade,
      enchant_applied: true,
      item_name: isVampireWearer
        ? `${baseName} ${VAMPIRE_PHAP_BAO_DAMP_LABEL}`
        : (isOffOwner ? `${baseName} ${SIGNATURE_OFF_OWNER_LABEL}` : baseName),
      file: stageAsset,
      hax_skill: isExclSealed ? null : (cat?.hax_skill ?? rawItem.hax_skill ?? null),
      hax_description: isExclSealed
        ? exclSealedDesc
        : (isOffOwner ? (baseHaxDesc ? `${baseHaxDesc} — ${offOwnerNote}` : offOwnerNote) : baseHaxDesc),
    };
    // [RT1-04] Idempotent recompute from immutable catalog base: zero Stage-3 1.42x leak & zero double-multiply!
    if (cat && stageStats) {
      merged.bonus_atk = Math.round(stageStats.bonus_atk * enchantMult);
      merged.bonus_def = Math.round(stageStats.bonus_def * enchantMult);
      merged.bonus_spd = Math.round(stageStats.bonus_spd * enchantMult);
      merged.bonus_hp = Math.round(stageStats.bonus_hp * enchantMult);
      merged.bonus_crit = isExclSealed ? 0 : stageStats.bonus_crit;
    } else if (!sigStatsAlreadyApplied && stageStats) {
      merged.bonus_atk = Math.round(stageStats.bonus_atk * mult);
      merged.bonus_def = Math.round(stageStats.bonus_def * mult);
      merged.bonus_spd = Math.round(stageStats.bonus_spd * mult);
      merged.bonus_hp = Math.round(stageStats.bonus_hp * mult);
      merged.bonus_crit = isExclSealed ? 0 : stageStats.bonus_crit;
    } else {
      merged.bonus_atk = Math.round((Number(merged.bonus_atk) || 0) * mult);
      merged.bonus_def = Math.round((Number(merged.bonus_def) || 0) * mult);
      merged.bonus_spd = Math.round((Number(merged.bonus_spd) || 0) * mult);
      merged.bonus_hp = Math.round((Number(merged.bonus_hp) || 0) * mult);
      if (isExclSealed) merged.bonus_crit = 0;
    }
    return merged;
  }

  const isEquipEvolved = Boolean(rawItem.is_evolved || rawItem.isEvolved);
  const equipEvoEntry = isEquipEvolved && rawItem.item_id ? (ALL_EQUIP_EVOLUTIONS[rawItem.item_id] || null) : null;
  const evoAlreadyApplied = Boolean(rawItem.evo_stats_applied);
  const wAtkMult = equipEvoEntry && !evoAlreadyApplied ? Number(equipEvoEntry.stat_mult?.atk || 1) : 1;
  const wDefMult = equipEvoEntry && !evoAlreadyApplied ? Number(equipEvoEntry.stat_mult?.def || 1) : 1;
  const wSpdMult = equipEvoEntry && !evoAlreadyApplied ? Number(equipEvoEntry.stat_mult?.spd || 1) : 1;
  const wHpMult = equipEvoEntry && !evoAlreadyApplied ? Number(equipEvoEntry.stat_mult?.hp || 1) : 1;

  const merged = {
    ...(cat || {}),
    ...rawItem,
    slot: rawItem.slot || cat?.item_type || slot,
    rarity_key: rawItem.rarity_key || cat?.rarity_key || 'common',
    enchant_grade: grade,
    enchant_applied: true,
    is_evolved: isEquipEvolved,
    evo_stats_applied: Boolean(equipEvoEntry || evoAlreadyApplied),
    item_name: equipEvoEntry ? equipEvoEntry.evolved_name : (rawItem.item_name || cat?.item_name),
    file: equipEvoEntry?.evo_image_file || rawItem.file || cat?.file || null,
    hax_skill: cat?.hax_skill ?? rawItem.hax_skill ?? null,
    hax_description: cat?.hax_description ?? rawItem.hax_description ?? null,
    evo_hax_skill: equipEvoEntry?.hax_skill ?? rawItem.evo_hax_skill ?? null,
    evo_hax_description: equipEvoEntry?.hax_description ?? rawItem.evo_hax_description ?? null,
    ...(equipEvoEntry ? { display_rarity_key: 'evolved_supreme' } : {}),
  };
  merged.bonus_atk = Math.round((Number(merged.bonus_atk) || 0) * wAtkMult * mult);
  merged.bonus_def = Math.round((Number(merged.bonus_def) || 0) * wDefMult * mult);
  merged.bonus_spd = Math.round((Number(merged.bonus_spd) || 0) * wSpdMult * mult);
  merged.bonus_hp = Math.round((Number(merged.bonus_hp) || 0) * wHpMult * mult);
  return merged;
}

/**
 * Trình biên dịch chỉ số chiến đấu (Stats Compiler)
 * Hợp nhất chỉ số gốc của Pet và 3 món trang bị loadout (Vũ khí, Bảo ngọc, Linh hồn)
 */
export async function compileCombatant(userOrId, role = 'attacker', opts = {}) {
  if (userOrId?.currentHp !== undefined && userOrId?.maxHp !== undefined && userOrId?.petName !== undefined) {
    const suppressFuyumiSupreme = Boolean(userOrId.suppressFuyumiSupreme || userOrId.pet?.suppress_fuyumi_supreme);
    const isEv = Boolean(userOrId.isEvolved || userOrId.pet?.is_evolved);
    const isHn = Boolean(userOrId.isHonNguyen || userOrId.pet?.is_hon_nguyen || userOrId.pet?.isHonNguyen);
    const isFuyumiFox = (userOrId.petType === 'cuu_vi_hong_ho' || userOrId.pet?.pet_type === 'cuu_vi_hong_ho') && !suppressFuyumiSupreme;
    const evoMeta = isFuyumiFox
      ? FUYUMI_SUPREME_EVOLUTION
      : (isEv && userOrId.petType ? ALL_PET_EVOLUTIONS[userOrId.petType] : null);
    const rawUltDef = userOrId.ultimateDef || evoMeta?.ultimate || null;
    const ultDef = isHn && rawUltDef && !userOrId.ultimateDef ? upgradeHonNguyenUltimateDef(rawUltDef) : rawUltDef;
    const ultActive = Boolean(ultDef && (isEv || isFuyumiFox || userOrId.ultimateActive));
    userOrId.isEvolved = isEv;
    userOrId.isHonNguyen = isHn;
    userOrId.suppressFuyumiSupreme = suppressFuyumiSupreme;
    userOrId.tierRank = getTierRank(userOrId);
    userOrId.genesisSkill = userOrId.genesisSkill || getGenesisSkillMeta(userOrId);
    userOrId.ultimateDef = ultDef;
    if (!userOrId.signatureSetBonus) {
      userOrId.signatureSetBonus = evaluateSignatureSetBonus({
        pet: {
          pet_type: userOrId.petType || userOrId.pet?.pet_type,
          rarity_key: userOrId.petRarityKey || userOrId.pet?.rarity_key,
          is_evolved: isEv,
          is_hon_nguyen: isHn,
        },
        equipment: userOrId.equipment || {},
        domainLoadout: userOrId.domainLoadout || {},
      });
    }
    if (!userOrId.phapTuongEffects) {
      const rawPt = userOrId.phapTuong || userOrId.phap_tuong || userOrId.pet?.phap_tuong || null;
      userOrId.phapTuong = rawPt;
      userOrId.phapTuongEffects = rawPt
        ? computePhapTuongEffects({
            ...rawPt,
            element: rawPt.element || userOrId.element || userOrId.pet?.element,
            tier_key: rawPt.tier_key || resolvePetLinhNguyenTierKey({
              ...(userOrId.pet || {}),
              rarity_key: userOrId.petRarityKey || userOrId.pet?.rarity_key,
              is_evolved: isEv,
              is_hon_nguyen: isHn,
            }),
          })
        : computePhapTuongEffects(null);
    }
    userOrId.critRate = Math.min(0.95, Math.max(0.05, Number(userOrId.critRate || 0.05)));
    userOrId.state = {
      ...createInitialCombatState(ultDef, ultActive),
      ...(userOrId.state || {}),
      ultimate: userOrId.state?.ultimate || createUltimateState(ultDef, ultActive),
    };
    if (userOrId.baseAtk === undefined) userOrId.baseAtk = userOrId.atk;
    if (userOrId.baseDef === undefined) userOrId.baseDef = userOrId.def;
    if (userOrId.baseSpd === undefined) userOrId.baseSpd = userOrId.spd;
    return userOrId;
  }
  let profile = null;

  if (typeof userOrId === 'string') {
    profile = await getProfileData(userOrId);
  } else if (typeof userOrId === 'object' && userOrId !== null) {
    if (userOrId.pet && (userOrId.username || userOrId.name || userOrId.userId || userOrId.user_id)) {
      profile = userOrId;
    } else {
      const uId = userOrId.userId || userOrId.user_id || 'unknown';
      profile = await getProfileData(uId);
    }
  }

  const id = String(profile?.user_id || profile?.userId || (role === 'attacker' ? 'attacker_1' : 'defender_2'));
  const name = String(profile?.username || profile?.name || (role === 'attacker' ? 'Đấu Sĩ 1' : 'Đấu Sĩ 2'));
  const avatarUrl = profile?.avatar_url || profile?.avatarUrl || null;
  const userLevel = Math.max(1, Number(profile?.level) || 1);
  const avatarFrame = profile?.avatar_frame || 'default';
  const pet = profile?.pet || {};

  const petType = pet.type || pet.pet_type || 'hoa_thach_nham_nham';
  const catalogPet = PET_BY_TYPE[petType] || null;
  const suppressFuyumiSupreme = Boolean(pet.suppress_fuyumi_supreme);
  const isFuyumiFox = petType === 'cuu_vi_hong_ho' && !suppressFuyumiSupreme;
  const isEvolved = Boolean(pet.is_evolved || pet.isEvolved);
  const isHonNguyen = Boolean(pet.is_hon_nguyen || pet.isHonNguyen);
  const honNguyenAt = pet.hon_nguyen_at || null;
  const evoEntry = isEvolved
    ? (isFuyumiFox ? FUYUMI_SUPREME_EVOLUTION : (ALL_PET_EVOLUTIONS[petType] || null))
    : null;
  const hnEntry = isHonNguyen ? (ALL_V20_HON_NGUYEN_BY_PET[petType] || null) : null;
  const rawUltDef = (isEvolved && pet.custom_ultimate_def)
    || evoEntry?.ultimate
    || (isFuyumiFox ? FUYUMI_SUPREME_EVOLUTION.ultimate : null)
    || (id === NHIEM_NHIEM_BOT_ID ? ALL_PET_EVOLUTIONS.thoi_khong_than_tinh_ho?.ultimate : null)
    || null;
  const effectiveUltDef = isHonNguyen && rawUltDef ? upgradeHonNguyenUltimateDef(rawUltDef) : rawUltDef;
  const ultActive = Boolean(effectiveUltDef && (isEvolved || isFuyumiFox || id === NHIEM_NHIEM_BOT_ID));
  const petName = isHonNguyen && hnEntry
    ? hnEntry.hon_nguyen_name
    : (isEvolved && evoEntry ? evoEntry.evolved_name : (pet.name || pet.pet_name || catalogPet?.pet_name || 'Hóa Thạch Nham Nham Thú'));
  const petRarity = suppressFuyumiSupreme
    ? (pet.rarity || (isEvolved ? 'Tối Thượng Chân Thần (Phong Ấn)' : 'Tối Thượng Độc Nhất'))
    : (isHonNguyen
      ? 'Tối Thượng Hồn Nguyên'
      : (isEvolved && evoEntry && !isFuyumiFox ? 'Tối Thượng Chân Thần' : (pet.rarity || pet.pet_rarity || catalogPet?.rarity || 'Phàm Phẩm')));
  const petRarityKey = suppressFuyumiSupreme
    ? (isEvolved ? 'evolved_supreme' : 'mythic')
    : resolveEntityDisplayRarityKey(catalogPet || pet, isEvolved, isHonNguyen);
  const petIcon = pet.icon || petEmoji(petType, em('su_pet_paw'), isEvolved, isHonNguyen);
  const element = pet.element || catalogPet?.element || 'Thổ';
  const level = Math.max(1, Number(pet.level) || 1);
  const star = Math.max(1, Number(pet.star) || 1);
  const enchantGrade = normalizeEnchantGrade(pet.enchant_grade || 'D');
  const petMult = pet.enchant_applied ? 1.0 : getEnchantMultiplier(enchantGrade);

  const equip = pet.equipment || profile?.equipment || {};
  let weapon = enrichEquipItem(equip.weapon, 'weapon', petType);
  let gem = enrichEquipItem(equip.gem, 'gem', petType);
  let soul = enrichEquipItem(equip.soul, 'soul', petType);

  // Khóa tài sản đang đi khám phá (/explorer): loại trừ trang bị & Linh Vực đang xuất hành để không bị dùng song song!
  let busyExp = null;
  let strippedBusyEquip = false;
  if (!opts?.skipExplorerCheck && /^[0-9]{15,22}$/.test(id)) {
    busyExp = opts?.preloadedBusyExp !== undefined
      ? opts.preloadedBusyExp
      : await getUserBusyExplorationAssets(id);
    if (busyExp?.isExploring) {
      if (weapon && busyExp.busyEquipIds.has(weapon.item_id) && Number(weapon.quantity || 1) <= 1) {
        weapon = null;
        strippedBusyEquip = true;
      }
      if (gem && busyExp.busyEquipIds.has(gem.item_id) && Number(gem.quantity || 1) <= 1) {
        gem = null;
        strippedBusyEquip = true;
      }
      if (soul && busyExp.busyEquipIds.has(soul.item_id) && Number(soul.quantity || 1) <= 1) {
        soul = null;
        strippedBusyEquip = true;
      }
    }
  }

  const rawDomainLoadout = resolveDomainLoadout(profile);
  const domIdKey = (d) => String(d?.domain_id || d?.sense_id || d?.realm_id || d?.id || '');
  const isBusyDomainStripped = (d) => {
    if (!busyExp?.isExploring || !d) return false;
    const did = domIdKey(d);
    if (!did || !busyExp.busyDomainIds.has(did)) return false;
    let qty = d.quantity;
    if (qty === undefined && Array.isArray(profile?.user_domains)) {
      const matchedRow = profile.user_domains.find((r) => String(r?.entity_id || '') === did);
      if (matchedRow?.quantity !== undefined) qty = matchedRow.quantity;
    }
    return Number(qty ?? 1) <= 1;
  };
  const filteredDomainLoadout = busyExp?.isExploring
    ? {
        domain: isBusyDomainStripped(rawDomainLoadout.domain) ? null : rawDomainLoadout.domain,
        sense: isBusyDomainStripped(rawDomainLoadout.sense) ? null : rawDomainLoadout.sense,
        realm: isBusyDomainStripped(rawDomainLoadout.realm) ? null : rawDomainLoadout.realm,
      }
    : rawDomainLoadout;
  const domainLoadout = {
    domain: enrichDomainPiece(filteredDomainLoadout.domain, 'domain', petType),
    sense: enrichDomainPiece(filteredDomainLoadout.sense, 'sense', petType),
    realm: enrichDomainPiece(filteredDomainLoadout.realm, 'realm', petType),
  };

  let bonusAtk = 0;
  let bonusDef = 0;
  let bonusSpd = 0;
  let bonusHp = 0;
  let bonusCrit = 0;

  for (const piece of [weapon, gem, soul]) {
    if (!piece) continue;
    bonusAtk += Number(piece.bonus_atk) || 0;
    bonusDef += Number(piece.bonus_def) || 0;
    bonusSpd += Number(piece.bonus_spd) || 0;
    bonusHp += Number(piece.bonus_hp) || 0;
    bonusCrit += Number(piece.bonus_crit) || 0;
  }
  for (const domPiece of [domainLoadout.domain, domainLoadout.sense, domainLoadout.realm]) {
    if (!domPiece || !domPiece.is_signature_domain) continue;
    bonusAtk += Number(domPiece.bonus_atk) || 0;
    bonusDef += Number(domPiece.bonus_def) || 0;
    bonusSpd += Number(domPiece.bonus_spd) || 0;
    bonusHp += Number(domPiece.bonus_hp) || 0;
    bonusCrit += Number(domPiece.bonus_crit) || 0;
  }

  const needEvoScale = Boolean(isEvolved && evoEntry && !pet.evolved_at && !pet.evo_stats_applied && (pet.base_atk !== undefined || pet.atk === undefined));
  const hnStatMult = pet.hn_stat_mult || hnEntry?.stat_mult || evoEntry?.hon_nguyen_stat_mult || null;
  const needHnScale = Boolean(isHonNguyen && hnStatMult && !honNguyenAt && !pet.hn_stats_applied);
  const evoAtkMult = (needEvoScale ? Number(evoEntry.stat_mult?.atk || 1) : 1) * (needHnScale ? Number(hnStatMult.atk || 1) : 1);
  const evoDefMult = (needEvoScale ? Number(evoEntry.stat_mult?.def || 1) : 1) * (needHnScale ? Number(hnStatMult.def || 1) : 1);
  const evoSpdMult = (needEvoScale ? Number(evoEntry.stat_mult?.spd || 1) : 1) * (needHnScale ? Number(hnStatMult.spd || 1) : 1);

  const rawBaseAtk = Math.round((pet.base_atk !== undefined ? Number(pet.base_atk) : (Number(pet.atk) || (catalogPet ? catalogPet.base_atk : 200))) * evoAtkMult);
  const rawBaseDef = Math.round((pet.base_def !== undefined ? Number(pet.base_def) : (Number(pet.def) || (catalogPet ? catalogPet.base_def : 100))) * evoDefMult);
  const rawBaseSpd = Math.round((pet.base_spd !== undefined ? Number(pet.base_spd) : (Number(pet.spd) || (catalogPet ? catalogPet.base_spd : 150))) * evoSpdMult);

  let finalAtk = Math.round(rawBaseAtk * petMult) + bonusAtk;
  let finalDef = Math.round(rawBaseDef * petMult) + bonusDef;
  let finalSpd = Math.round(rawBaseSpd * petMult) + bonusSpd;

  const couplePowerPct = Number(profile?.married?.power_bonus_pct) || 0;
  const rolePetPowerPct = Number(profile?.role_pet_power_bonus_pct) || 0;
  const bondPetPowerPct = Number(
    profile?.pet_bond_power_bonus_pct
    ?? pet.bond_power_bonus_pct
    ?? (pet.affection_points !== undefined || pet.affection_tier !== undefined
      ? computeBondBuffsForTier(computeBondTierState(pet).tier, pet).petPowerPct
      : 0),
  ) || 0;
  const combinedPetPowerPct = couplePowerPct + rolePetPowerPct + bondPetPowerPct;
  if (combinedPetPowerPct > 0) {
    const mult = 1 + (combinedPetPowerPct / 100);
    finalAtk = Math.round(finalAtk * mult);
    finalDef = Math.round(finalDef * mult);
    finalSpd = Math.round(finalSpd * mult);
  }

  const petV13 = V13_PET_HAX[petType] || {};
  const equipV13List = [weapon, gem, soul].map((p) => getEquipV13HaxEntry(p, petType)).filter(Boolean);
  const permDefBonus = Math.min(0.35, Number(petV13.permanentDefBonusPct || 0) + equipV13List.reduce((s, c) => s + Number(c.permanentDefBonusPct || 0), 0));
  const permSpdBonus = Math.min(0.30, Number(petV13.permanentSpdBonusPct || 0) + equipV13List.reduce((s, c) => s + Number(c.permanentSpdBonusPct || 0), 0));
  if (permDefBonus > 0) finalDef = Math.round(finalDef * (1 + permDefBonus));
  if (permSpdBonus > 0) finalSpd = Math.round(finalSpd * (1 + permSpdBonus));

  const compiledSpdToDefPct = Math.min(
    0.65,
    Number(petV13.spdToDefPct || 0) + equipV13List.reduce((s, c) => s + Number(c.spdToDefPct || 0), 0),
  );
  if (compiledSpdToDefPct > 0) {
    finalDef += Math.round(finalSpd * compiledSpdToDefPct);
  }

  const combatHpMult = Number(pet.combat_hp_mult ?? catalogPet?.combat_hp_mult ?? 1) || 1;
  const hnHpMult = Number(pet.hn_hp_mult ?? (isHonNguyen ? (hnEntry?.hp_mult ?? evoEntry?.hn_hp_mult ?? evoEntry?.hon_nguyen_stat_mult?.hp ?? 1) : 1)) || 1;
  const rawMaxHp = Math.max(500, (level * 1000) + (finalDef * 7) + bonusHp);
  const maxHp = Math.max(500, Math.round(rawMaxHp * hnHpMult * combatHpMult));
  const normCritPct = (v) => {
    const n = Number(v) || 0;
    return n > 1 ? n / 100 : n;
  };
  const legacyPetCrit = petType === 'loi_dinh_kim_ho' ? 0.15 : petType === 'nguyet_anh_thao_tho' ? 0.08 : petType === 'tu_kim_bach_trach' ? 0.20 : 0;
  const v13PetCrit = normCritPct(petV13?.flatCritPct);
  const petCritBonus = legacyPetCrit + v13PetCrit;
  const v13EquipCrit = [weapon, gem, soul].reduce(
    (sum, p) => sum + normCritPct(getEquipV13HaxEntry(p, petType)?.flatCritPct),
    0,
  );
  const itemCritBonus = (bonusCrit / 100) + v13EquipCrit + (soul?.item_id === 'soul_common_3' ? 0.04 : soul?.item_id === 'soul_common_5' ? 0.05 : 0);

  // Pháp Tướng Thức Tỉnh & Thái Sơ Pháp Tướng (Guard 4: Pre-Cap Proportional Scaling!)
  const rawPhapTuong = pet.phap_tuong || pet.phapTuong || profile?.phap_tuong || profile?.phapTuong || null;
  const ptTierKey = resolvePetLinhNguyenTierKey({
    ...pet,
    rarity_key: petRarityKey,
    is_evolved: isEvolved,
    is_hon_nguyen: isHonNguyen,
  });
  const phapTuongEffects = rawPhapTuong
    ? computePhapTuongEffects({
        ...rawPhapTuong,
        element: rawPhapTuong.element || element,
        tier_key: rawPhapTuong.tier_key || ptTierKey,
      })
    : computePhapTuongEffects(null);
  const ptMods = phapTuongEffects.mods || {};

  const rawCritBeforeCap = 0.05 + itemCritBonus + petCritBonus;
  const ptCritScalePct = Number(ptMods.critRateScalePct || 0);
  const scaledCritRate = scaleProportionalStat(rawCritBeforeCap, ptCritScalePct);
  const ptCritRatePreScaled = Boolean(phapTuongEffects.active && ptCritScalePct > 0);
  // Guard 4 Hard Cap: critRate strictly <= 95% even at 400% MAX Thái Sơ!
  const critRate = Math.min(0.95, Math.max(0.05, Number.isFinite(scaledCritRate) ? scaledCritRate : 0.05));

  const suppressedFallbackHaxName = suppressFuyumiSupreme
    ? (isEvolved ? 'Hồng Hồ Phong Ấn (Chân Thần Ảo)' : 'Hồng Hồ Phong Ấn (Tới Ải 25)')
    : null;
  const suppressedFallbackHaxDesc = suppressFuyumiSupreme
    ? 'Phong ấn Chí Tôn tạm thời trong Giải Đấu: +22% Xuyên DEF, +16% Xuyên Khiên, +12% Hút Máu, +10% Giảm ST, +4% Đốt (tắt Định Luật 2 & Bất Tử 3 đòn cho tới Ải 25).'
    : null;
  const rawPetHaxName = pet.hax_skill && (!suppressFuyumiSupreme || pet.hax_skill !== catalogPet?.hax_skill)
    ? pet.hax_skill
    : null;
  const rawPetHaxDescCandidate = pet.hax_description || pet.hax_desc || null;
  const rawPetHaxDesc = rawPetHaxDescCandidate && (!suppressFuyumiSupreme || rawPetHaxDescCandidate !== catalogPet?.hax_description)
    ? rawPetHaxDescCandidate
    : null;
  const petHaxName = suppressFuyumiSupreme
    ? (rawPetHaxName || suppressedFallbackHaxName)
    : (rawPetHaxName || catalogPet?.hax_skill || null);
  const petHaxDesc = suppressFuyumiSupreme
    ? (rawPetHaxDesc || suppressedFallbackHaxDesc)
    : (catalogPet?.hax_description || rawPetHaxDesc || null);

  const setBonus = evaluateSetBonus({
    pet: { pet_type: petType, element, rarity_key: petRarityKey },
    equipment: { weapon, gem, soul },
    domainLoadout,
  });

  // Tách biệt hoàn toàn Set Chuyên Vũ Cứu Cực (1/3 • 2/3 • 3/3) khỏi Set 5 ô Linh Vực!
  const signatureSetBonus = evaluateSignatureSetBonus({
    pet: {
      pet_type: petType,
      rarity_key: petRarityKey,
      is_evolved: isEvolved,
      is_hon_nguyen: isHonNguyen,
    },
    equipment: { weapon, gem, soul },
    domainLoadout,
  });

  let finalMaxHp = maxHp;
  if (setBonus.statBonusPct > 0) {
    const setMult = 1 + (setBonus.statBonusPct / 100);
    finalAtk = Math.round(finalAtk * setMult);
    finalDef = Math.round(finalDef * setMult);
    finalSpd = Math.round(finalSpd * setMult);
    finalMaxHp = Math.round(finalMaxHp * setMult);
  }
  if (signatureSetBonus.statBonusPct > 0 || signatureSetBonus.spdBonusPct > 0) {
    const sigMult = 1 + ((signatureSetBonus.statBonusPct || 0) / 100);
    const sigSpdMult = 1 + (((signatureSetBonus.statBonusPct || 0) + (signatureSetBonus.spdBonusPct || 0)) / 100);
    finalAtk = Math.round(finalAtk * sigMult);
    finalDef = Math.round(finalDef * sigMult);
    finalSpd = Math.round(finalSpd * sigSpdMult);
    finalMaxHp = Math.round(finalMaxHp * sigMult);
  }
  // Cộng Hưởng Cảnh Giới Trấn Bảo (+10% Tối Thượng / +15% Chân Thần / +20% Hồn Nguyên) khi sở hữu >= 1/3 Trấn Bảo khớp chủ nhân
  if (signatureSetBonus.bondResonancePct > 0) {
    const bondResMult = 1 + (signatureSetBonus.bondResonancePct / 100);
    finalAtk = Math.round(finalAtk * bondResMult);
    finalDef = Math.round(finalDef * bondResMult);
    finalSpd = Math.round(finalSpd * bondResMult);
    finalMaxHp = Math.round(finalMaxHp * bondResMult);
  }
  // Pháp Tướng & Thái Sơ Stat-Level Proportional Scaling (Kim b3 ATK, Thổ b1 DEF, Thổ b3 MaxHP, Lôi b1 SPD, Hỗn Độn b2 All-Stat)
  if (phapTuongEffects.active) {
    const allStatAmp = Number(ptMods.allStatHarmonyScalePct || 0);
    const atkAmp = Number(ptMods.atkScalePct || 0) + allStatAmp;
    const defAmp = Number(ptMods.defDmgRedScalePct || 0) + allStatAmp;
    const spdAmp = Number(ptMods.spdScalePct || 0) + allStatAmp;
    const hpAmp = Number(ptMods.maxHpTrueResScalePct || 0) + allStatAmp;
    if (atkAmp > 0) finalAtk = Math.max(1, Math.round(scaleProportionalStat(finalAtk, atkAmp)));
    if (defAmp > 0) finalDef = Math.max(1, Math.round(scaleProportionalStat(finalDef, defAmp)));
    if (spdAmp > 0) finalSpd = Math.max(1, Math.round(scaleProportionalStat(finalSpd, spdAmp)));
    if (hpAmp > 0) finalMaxHp = Math.max(500, Math.round(scaleProportionalStat(finalMaxHp, hpAmp)));
  }

  // Bảo vệ chống cày win lên Bot Nhiễm Nhiễm (/battle @Nhiễm Nhiễm): áp ngưỡng Hộ Pháp Thần Giới
  if (id === NHIEM_NHIEM_BOT_ID) {
    finalAtk = Math.max(finalAtk, 14500);
    finalDef = Math.max(finalDef, 12500);
    finalSpd = Math.max(finalSpd, 13000);
    finalMaxHp = Math.max(finalMaxHp, 120000);
  }

  // Hệ thống /quanli Độ Khó Chịu (Active-Pet-Only, miễn trừ NPC/Boss/Bet/Shadow/Cameo/Non-snowflake ID)
  const isSnowflakeId = /^[0-9]{15,22}$/.test(id);
  const shouldApplyDiscontent = (
    !opts?.ignoreDiscontent
    && isSnowflakeId
    && id !== NHIEM_NHIEM_BOT_ID
    && !profile?.isNpc
    && !profile?.isBoss
    && !profile?.pet?.ignoreDiscontent
  );

  let effectiveDiscontent = 0;
  let discontentPenaltyPct = 0;
  if (shouldApplyDiscontent) {
    let rawD = pet.discontent;
    const petStatus = String(pet?.status || 'ready').toLowerCase();
    // Match teamTowerService.js:360-368: only exploring/injured freezes combat discontent penalty;
    // vacation_mode pauses NEW accrual in /quanli and must NOT zero out active Discontent or 100% Strike in combat.
    let frozen = petStatus === 'exploring' || petStatus === 'injured';
    let qState = null;
    if (opts?.preloadedDiscontentState !== undefined) {
      qState = opts.preloadedDiscontentState;
    } else if (rawD === undefined || profile?.quanli_profile === undefined || __isQuanliTestMode()) {
      qState = await getActivePetDiscontentState(id).catch(() => null);
    }
    if (qState?.hasPet) {
      if (qState.rawDiscontent !== undefined || qState.discontent !== undefined) {
        if (opts?.preloadedDiscontentState !== undefined || rawD === undefined) {
          rawD = qState.rawDiscontent ?? qState.discontent;
        }
      }
      const qStatus = String(qState.pet?.status || petStatus || 'ready').toLowerCase();
      if (qStatus === 'exploring' || qStatus === 'injured') {
        frozen = true;
      } else if (qState.isFrozen === true && !qState.vacationMode) {
        frozen = true;
      }
    }
    const resolvedD = resolveEffectiveDiscontent(rawD ?? 0, { rarity_key: petRarityKey }, userLevel);
    effectiveDiscontent = resolvedD.effectiveDiscontent;
    discontentPenaltyPct = computeDiscontentPenaltyPct(rawD ?? 0, { rarity_key: petRarityKey }, userLevel, frozen);
  }

  const baseComputedPower = finalAtk * 3 + finalDef * 2 + finalSpd * 2 + level * 50;
  const rawReportedPower = Number(
    pet.set_bonus_applied && pet.power_before_set_bonus !== undefined
      ? pet.power_before_set_bonus
      : (pet.base_power || pet.power || pet.power_score || 0),
  );
  const rawEffectiveReportedPower = strippedBusyEquip
    ? baseComputedPower
    : (pet.set_bonus_applied && Number(pet.power || pet.base_power || 0) > 0
        ? Number(pet.power || pet.base_power)
        : (rawReportedPower > 0
            ? Math.round(rawReportedPower * (1 + (setBonus.statBonusPct || 0) / 100))
            : baseComputedPower));
  const basePower = Math.max(100, Math.max(baseComputedPower, rawEffectiveReportedPower));

  const discontentScale = Math.max(0, 1 - discontentPenaltyPct / 100);
  if (discontentPenaltyPct > 0) {
    finalAtk = Math.max(1, Math.round(finalAtk * discontentScale));
    finalDef = Math.max(1, Math.round(finalDef * discontentScale));
    finalSpd = Math.max(1, Math.round(finalSpd * discontentScale));
    finalMaxHp = Math.max(1, Math.round(finalMaxHp * discontentScale));
  }

  const computedPower = finalAtk * 3 + finalDef * 2 + finalSpd * 2 + level * 50;
  const penalizedReportedPower = Math.round(rawEffectiveReportedPower * discontentScale);
  const powerScore = Math.max(100, Math.max(computedPower, penalizedReportedPower));

  return {
    id,
    ownerUserId: profile?.ownerUserId || profile?.user_id || profile?.userId || null,
    name,
    avatarUrl,
    userLevel,
    avatarFrame,
    petName,
    petType,
    isEvolved,
    isHonNguyen,
    suppressFuyumiSupreme,
    petRarity,
    petRarityKey,
    tierRank: getTierRank({ petType, petRarityKey, isEvolved, isHonNguyen, pet, suppressFuyumiSupreme }),
    genesisSkill: isHonNguyen ? getGenesisSkillMeta({ petType, petRarityKey, isHonNguyen, pet }) : null,
    ultimateDef: effectiveUltDef,
    petIcon,
    petHaxName,
    petHaxDesc,
    element,
    level,
    star,
    enchantGrade,
    enchant_grade: enchantGrade,
    powerScore,
    base_power: basePower,
    discontent: effectiveDiscontent,
    discontent_penalty_pct: discontentPenaltyPct,
    pet: {
      pet_type: petType,
      pet_name: petName,
      is_evolved: isEvolved,
      evolved_at: pet.evolved_at || null,
      is_hon_nguyen: isHonNguyen,
      hon_nguyen_at: honNguyenAt,
      suppress_fuyumi_supreme: suppressFuyumiSupreme,
      element,
      rarity: petRarity,
      rarity_key: petRarityKey,
      level,
      star,
      enchant_grade: enchantGrade,
      combat_hp_mult: combatHpMult,
      is_elf: Boolean(pet.is_elf ?? catalogPet?.is_elf),
      is_kemonomimi: Boolean(pet.is_kemonomimi ?? catalogPet?.is_kemonomimi),
      is_angel: Boolean(pet.is_angel ?? catalogPet?.is_angel),
      is_vampire: Boolean(pet.is_vampire ?? catalogPet?.is_vampire),
      species_tag: pet.species_tag || catalogPet?.species_tag || null,
      species_label: pet.species_label || catalogPet?.species_label || null,
      gender: pet.gender || catalogPet?.gender || null,
      hax_skill: petHaxName,
      hax_description: petHaxDesc,
    },
    baseAtk: finalAtk,
    baseDef: finalDef,
    baseSpd: finalSpd,
    atk: finalAtk,
    def: finalDef,
    spd: finalSpd,
    critRate,
    ptCritRatePreScaled,
    bonusCrit,
    maxHp: finalMaxHp,
    currentHp: finalMaxHp,
    shield: 0,
    setBonus,
    signatureSetBonus,
    phapTuong: rawPhapTuong,
    phapTuongEffects,
    equipment: { weapon, gem, soul },
    domainLoadout,
    domainRuntime: { own: null, incomingDebuffs: {} },
    hax: {
      pet: petHaxName || petHaxDesc || null,
      petDesc: petHaxDesc,
      weapon: weapon?.hax_skill || weapon?.hax_description || null,
      gem: gem?.hax_skill || gem?.hax_description || null,
      soul: soul?.hax_skill || soul?.hax_description || null,
    },
    state: {
      ...createInitialCombatState(effectiveUltDef, ultActive),
      _ptCritRatePreScaled: ptCritRatePreScaled,
      _compiledSpdToDefApplied: compiledSpdToDefPct > 0,
      _compiledSpdToDefPct: compiledSpdToDefPct,
    },
  };
}

export function createInitialCombatState(ultimateDef = null, isEvolved = false) {
  return {
    ultimate: createUltimateState(ultimateDef, isEvolved),
    turnCount: 0,
    isImmortalTurns: 0,
    immortalHits: 0,
    immortalGrantedTurn: -1,
    antiImmortalityTurns: 0,
    antiShieldTurns: 0,
    haxLockedTurns: 0,
    blindTurns: 0,
    missChanceTurns: 0,
    stunImmuneTurns: 0,
    enemyAccDebuffTurns: 0,
    enemyAccDebuffPct: 0,
    earlySpdBonusTurns: 0,
    earlySpdBonusPct: 0,
    isStunned: false,
    isCharmed: false,
    isDoubleTurn: false,
    reviveUsed: false,
    reviveShieldPct: 0,
    cheatDeathUsed: false,
    lethalSavesUsed: 0,
    _pendingLethalCheck: false,
    _lethalKiller: null,
    _lethalSource: null,
    _lethalTurn: 0,
    hpSwapUsed: false,
    doubleTurnUsed: false,
    phaseShiftUsed: false,
    executeBlockUsed: false,
    phoenixGemHealUsed: false,
    emergencyHealUsed: false,
    emergencyHealUsedBySource: {},
    firstStrikeDone: false,
    pierceDefNext: false,
    enrageActive: false,
    defStacks: 0,
    defBonusApplied: 0,
    atkStacks: 0,
    atkStacksBySource: {},
    atkBonusApplied: 0,
    atkDebuffTurns: 0,
    atkDebuffPct: 0,
    defDebuffTurns: 0,
    defDebuffPct: 0,
    defDebuffTotalPct: 0,
    atkStealStacks: 0,
    atkStealStacksBySource: {},
    dodgeStealStacks: [],
    dodgeStealLastTurn: 0,
    spdDebuffTurns: 0,
    spdDebuffPct: 0,
    healReductionTurns: 0,
    healReductionPct: 0,
    debuffSources: {
      atk: {},
      def: {},
      spd: {},
      healRed: {},
      enemyDmg: {},
      enemyAcc: {},
    },
    burnTurns: 0,
    burnPct: 0,
    burnMode: null,
    burnIgnoresShield: false,
    burnSources: {},
    poisonActive: false,
    poisonPct: 0,
    poisonTurns: 0,
    poisonIgnoresShield: true,
    poisonSources: {},
    nextHitBonusPct: 0,
    damageReductionTurns: 0,
    damageReductionPct: 0,
    enemyDmgDebuffTurns: 0,
    enemyDmgDebuffPct: 0,
    shieldExplodePct: 0,
    shieldActiveAtkBonusApplied: false,
    genesis: null,
    genesisTurnHpLoss: null,
  };
}
