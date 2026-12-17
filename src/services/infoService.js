/**
 * src/services/infoService.js
 * Hệ thống tra cứu trực tiếp theo UID hoặc tên (/info <ma_id>) cho Linh Thú, Pháp Bảo, Linh Vực, Thần Thức, Thần Cảnh, Hạt Giống, Role, Vật Phẩm, Nhẫn, Background & Khung.
 * Bảo mật: Vật phẩm/Linh Thú/Linh Vực độc quyền Fuyumi chỉ hiển thị khi requesterId === FUYUMI_USER_ID.
 */

import {
  PET_CATALOG,
  PET_BY_TYPE,
  EQUIPMENT_CATALOG,
  EQUIPMENT_BY_ID,
  DOMAIN_CATALOG,
  DIVINE_SENSE_CATALOG,
  DIVINE_REALM_CATALOG,
  FARM_SEEDS,
  EXCHANGE_ITEMS,
  GACHA_ROLE_CATALOG,
  LEVEL_ROLE_MILESTONES,
  LEVEL_ROLE_BUFF_CONFIG,
  LEVEL_ROLE_DISCORD_PERMS,
  formatRoleBuffText,
  formatRoleBuffDetailedText,
  SHOP_CONSUMABLES,
  ALL_CONSUMABLES,
  MARRY_RINGS,
  BACKGROUND_CATALOG,
  AVATAR_FRAMES,
  SHOP_PET_PRICES,
  SHOP_EQUIPMENT_PRICES,
  PUBLIC_BASE_URL,
  publicAssetUrl,
  FUYUMI_USER_ID,
  getCosmeticBuffByRarity,
  ALL_PET_EVOLUTIONS,
  FUYUMI_SUPREME_EVOLUTION,
  ALL_V20_HON_NGUYEN_BY_PET,
  ALL_EQUIP_EVOLUTIONS,
  SIGNATURE_STAGE_CONFIG,
  SIGNATURE_OFF_OWNER_LABEL,
  normalizeSignatureStage,
  getSignatureRelicAssetPath,
  getSignatureRelicStageStats,
  getSignatureRelicUltimateForStage,
  getSignatureRelicGenesisForStage,
} from '../data/catalog.js';
import {
  resolveMythicPetOwner,
  resolveMythicItemOwner,
  resolveMythicDomainOwner,
  appendUniqueCacheParams,
  getWikiItemDetail,
  getWikiPetDetail,
} from './wikiService.js';
import {
  getCachedUniqueItemCard,
  getCachedUniquePetCard,
} from './staticAssetCacheService.js';
import { getGenesisSkillMeta } from './battleEngine/genesisEngine.js';
import { STONE_SPECIES, STONE_TIER_BY_KEY, FORTUNE_TIERS } from '../data/v16ExpansionCatalog.js';
import { ALCHEMY_RECIPES, FURNACE_TIERS } from '../data/v161AlchemyCatalog.js';
import {
  FISHING_GROUND_BY_ID,
  FISHING_RODS,
  FISHING_BAITS,
  FISH_CATALOG,
  SEA_BOSSES,
  TIEN_TRU_DISH_BY_ID,
  FISHING_TENSION_ACTIONS,
} from '../data/v22FishingCatalog.js';
import { V20_SEASON_BY_ID, SPECIES_LABELS_VI } from '../data/v20ShopCatalog.js';
import {
  DONG_PHU_CHAMBERS,
  DONG_PHU_BY_ID,
  DONG_PHU_POTION_BY_ID,
  DONG_PHU_CONSTANTS,
  AU_LINH_CODEX_SPECIES,
  AU_LINH_BY_ID,
} from '../data/v26DongPhuCatalog.js';
import { GACHA_DISMANTLE_VALUES, normalizeEmojiAwareQuery } from './inventoryService.js';
import { LATEST_VERSION } from '../data/changelogs.js';
import { resolvePublicAssetPath } from '../canvas/drawUtils.js';
import {
  em,
  tierEmoji,
  roleTierEmoji,
  roleIconEmoji,
  roleIconEmojiKey,
  elementEmoji,
  petEmoji,
  itemEmoji,
  ringEmoji,
  domainEmoji,
  domainElementEmoji,
  senseEmoji,
  realmEmojiById,
  farmEmoji,
} from '../config/emojiHelper.js';

function normText(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[«»"'`<>@&]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function lookupInfo(rawQuery, { requesterId, form } = {}) {
  const raw = String(rawQuery || '').trim();
  if (!raw) {
    return {
      success: false,
      status: 400,
      error: 'MISSING_QUERY',
      title: `${em('su_wiki_scroll')} THIẾU MÃ TRA CỨU`,
      description: 'Vui lòng nhập Mã UID hoặc Tên Linh Thú / Pháp Bảo / Role / Vật Phẩm cần tra cứu (ví dụ: `weapon_epic_4`, `bach_kim_ho_tu`, `tower_reset_card`, `1573577808867762186`).',
      color: '#f43f5e',
      image_url: '',
      footer: '',
    };
  }

  const cleanMention = normalizeEmojiAwareQuery(raw).replace(/^<@&(\d+)>$/, '$1').trim();
  const qLower = cleanMention.toLowerCase();
  const qNorm = normText(cleanMention);
  const isFuyumi = String(requesterId || '').trim() === FUYUMI_USER_ID;

  // 1. Exact ID matches first
  const visiblePets = PET_CATALOG.filter((p) => !p.is_exclusive_fuyumi || isFuyumi);
  const visibleItems = EQUIPMENT_CATALOG.filter((i) => !i.is_exclusive_fuyumi || isFuyumi);
  const visibleDomains = DOMAIN_CATALOG.filter((d) => !d.is_exclusive_fuyumi || isFuyumi);
  const visibleSenses = DIVINE_SENSE_CATALOG.filter((s) => !s.is_exclusive_fuyumi || isFuyumi);
  const visibleRealms = DIVINE_REALM_CATALOG.filter((r) => !r.is_exclusive_fuyumi || isFuyumi);

  let matchedPet = visiblePets.find((p) => p.pet_type.toLowerCase() === qLower);
  let matchedItem = visibleItems.find((i) => i.item_id.toLowerCase() === qLower);
  let matchedDomain = visibleDomains.find((d) => d.domain_id.toLowerCase() === qLower);
  let matchedSense = visibleSenses.find((s) => s.sense_id.toLowerCase() === qLower);
  let matchedRealm = visibleRealms.find((r) => r.realm_id.toLowerCase() === qLower);
  let matchedSeed = FARM_SEEDS.find((s) => s.seed_id.toLowerCase() === qLower);
  let matchedExchange = EXCHANGE_ITEMS.find((ex) => ex.exchange_id.toLowerCase() === qLower);
  let matchedRole = GACHA_ROLE_CATALOG.find((r) => r.role_id === cleanMention);
  let matchedLvlRole = LEVEL_ROLE_MILESTONES.find((m) => m.roleId === cleanMention);
  let matchedCons = ALL_CONSUMABLES.find(
    (c) => c.item_id.toLowerCase() === qLower && !FISHING_BAITS.some((b) => b.bait_id === c.item_id),
  );
  let matchedRing = MARRY_RINGS.find((r) => r.item_id.toLowerCase() === qLower);
  const visibleBgs = BACKGROUND_CATALOG.filter(
    (b) => (b.pet_type !== 'cuu_vi_hong_ho' && !b.is_exclusive_fuyumi && !String(b.bg_id || '').includes('cuu_vi_hong_ho')) || isFuyumi,
  );
  let matchedBg = visibleBgs.find((b) => b.bg_id.toLowerCase() === qLower);
  const visibleFrames = AVATAR_FRAMES.filter((f) => (!f.is_exclusive_fuyumi && f.pet_type !== 'cuu_vi_hong_ho') || isFuyumi);
  let matchedFrame = visibleFrames.find((f) => f.frame_id.toLowerCase() === qLower || `frame_${f.frame_id}`.toLowerCase() === qLower);
  let matchedStone = STONE_SPECIES.find((s) => s.stone_id.toLowerCase() === qLower);
  let matchedRecipe = ALCHEMY_RECIPES.find((r) => r.id.toLowerCase() === qLower);
  let matchedFurnace = FURNACE_TIERS.find((f) => `furnace_lv${f.level}` === qLower || `lo_${f.level}` === qLower);
  let matchedFortune = FORTUNE_TIERS.find((f) => f.tier_key.toLowerCase() === qLower);
  let matchedFish = FISH_CATALOG.find((f) => f.fish_id.toLowerCase() === qLower);
  let matchedRod = FISHING_RODS.find((r) => r.rod_id.toLowerCase() === qLower || `rod_t${r.tier}` === qLower);
  let matchedBait = FISHING_BAITS.find((b) => b.bait_id.toLowerCase() === qLower);
  let matchedSeaBoss = SEA_BOSSES.find((sb) => sb.boss_id.toLowerCase() === qLower || `sea_boss_${sb.order}` === qLower);
  let matchedDongPhu = DONG_PHU_BY_ID[qLower] || null;
  let matchedAuLinh = AU_LINH_BY_ID[qLower] || null;

  const hasExactMatch = () => Boolean(
    matchedPet || matchedItem || matchedDomain || matchedSense || matchedRealm
    || matchedSeed || matchedExchange || matchedRole || matchedLvlRole
    || matchedCons || matchedRing || matchedBg || matchedFrame
    || matchedStone || matchedRecipe || matchedFurnace || matchedFortune
    || matchedFish || matchedRod || matchedBait || matchedSeaBoss
    || matchedDongPhu || matchedAuLinh,
  );

  // 2. Partial name fallback (kể cả tên dạng Tiến Hóa Chân Thần & Tối Thượng Hồn Nguyên)
  let matchedByEvolvedName = false;
  let matchedByHonNguyenName = false;
  if (!hasExactMatch()) {
    matchedPet = visiblePets.find((p) => normText(p.pet_name) === qNorm)
      || visiblePets.find((p) => normText(p.pet_name).includes(qNorm) || p.pet_type.toLowerCase().includes(qLower));
    if (!matchedPet) {
      const hnEntries = Object.entries(ALL_V20_HON_NGUYEN_BY_PET).filter(([pt]) => pt !== 'cuu_vi_hong_ho' || isFuyumi);
      const hitHn = hnEntries.find(([, hn]) => normText(hn.hon_nguyen_name) === qNorm)
        || hnEntries.find(([, hn]) => normText(hn.hon_nguyen_name).includes(qNorm));
      if (hitHn) {
        matchedPet = visiblePets.find((p) => p.pet_type === hitHn[0]) || null;
        if (matchedPet) matchedByHonNguyenName = true;
      }
    }
    if (!matchedPet) {
      const evoEntries = [
        ...(isFuyumi ? [[FUYUMI_SUPREME_EVOLUTION.base_pet_type, FUYUMI_SUPREME_EVOLUTION]] : []),
        ...Object.entries(ALL_PET_EVOLUTIONS),
      ];
      const hitEvo = evoEntries.find(([, ev]) => normText(ev.evolved_name) === qNorm)
        || evoEntries.find(([, ev]) => normText(ev.evolved_name).includes(qNorm));
      if (hitEvo) {
        matchedPet = visiblePets.find((p) => p.pet_type === hitEvo[0]) || null;
        if (matchedPet) matchedByEvolvedName = true;
      }
    }
  }
  let matchedByEvolvedItemName = false;
  if (!hasExactMatch()) {
    if (qLower.endsWith('_evo')) {
      const baseItemId = qLower.slice(0, -4);
      const baseItem = EQUIPMENT_BY_ID[baseItemId];
      if (ALL_EQUIP_EVOLUTIONS[baseItemId] && baseItem && (!baseItem.is_exclusive_fuyumi || isFuyumi)) {
        matchedItem = baseItem;
        matchedByEvolvedItemName = true;
      }
    }
    if (!matchedItem) {
      matchedItem = visibleItems.find((i) => normText(i.item_name) === qNorm)
        || visibleItems.find((i) => normText(i.item_name).includes(qNorm) || i.item_id.toLowerCase().includes(qLower));
    }
    if (!matchedItem) {
      const hitItemEvo = Object.entries(ALL_EQUIP_EVOLUTIONS).find(([, ev]) => normText(ev.evolved_name) === qNorm)
        || Object.entries(ALL_EQUIP_EVOLUTIONS).find(([, ev]) => normText(ev.evolved_name).includes(qNorm));
      if (hitItemEvo) {
        const candItem = EQUIPMENT_BY_ID[hitItemEvo[0]] || null;
        matchedItem = (candItem && (!candItem.is_exclusive_fuyumi || isFuyumi)) ? candItem : null;
        if (matchedItem) matchedByEvolvedItemName = true;
      }
    }
  }
  if (!hasExactMatch()) {
    matchedDomain = visibleDomains.find((d) => normText(d.name) === qNorm)
      || visibleDomains.find((d) => normText(d.name).includes(qNorm) || d.domain_id.toLowerCase().includes(qLower));
  }
  if (!hasExactMatch()) {
    matchedSense = visibleSenses.find((s) => normText(s.name) === qNorm)
      || visibleSenses.find((s) => normText(s.name).includes(qNorm) || s.sense_id.toLowerCase().includes(qLower));
  }
  if (!hasExactMatch()) {
    matchedRealm = visibleRealms.find((r) => normText(r.name) === qNorm)
      || visibleRealms.find((r) => normText(r.name).includes(qNorm) || r.realm_id.toLowerCase().includes(qLower));
  }
  if (!hasExactMatch()) {
    matchedSeed = FARM_SEEDS.find((s) => normText(s.name).includes(qNorm) || s.seed_id.toLowerCase().includes(qLower));
  }
  if (!hasExactMatch()) {
    matchedCons = ALL_CONSUMABLES.find(
      (c) => !FISHING_BAITS.some((b) => b.bait_id === c.item_id)
        && (normText(c.name).includes(qNorm) || c.item_id.toLowerCase().includes(qLower)),
    );
  }
  if (!hasExactMatch()) {
    matchedExchange = EXCHANGE_ITEMS.find((ex) => normText(ex.name).includes(qNorm) || ex.exchange_id.toLowerCase().includes(qLower));
  }
  if (!hasExactMatch()) {
    matchedRole = GACHA_ROLE_CATALOG.find((r) => normText(r.name).includes(qNorm));
  }
  if (!hasExactMatch()) {
    matchedLvlRole = LEVEL_ROLE_MILESTONES.find((m) => normText(m.name).includes(qNorm));
  }
  if (!hasExactMatch()) {
    matchedRing = MARRY_RINGS.find((r) => normText(r.name).includes(qNorm));
  }
  if (!hasExactMatch()) {
    matchedBg = visibleBgs.find((b) => normText(b.name).includes(qNorm) || b.bg_id.toLowerCase().includes(qLower));
  }
  if (!hasExactMatch()) {
    matchedFrame = visibleFrames.find((f) => normText(f.name).includes(qNorm));
  }
  if (!hasExactMatch()) {
    matchedStone = STONE_SPECIES.find((s) => normText(s.name).includes(qNorm) || s.stone_id.toLowerCase().includes(qLower));
  }
  if (!hasExactMatch()) {
    matchedRecipe = ALCHEMY_RECIPES.find((r) => normText(r.name).includes(qNorm) || r.id.toLowerCase().includes(qLower));
  }
  if (!hasExactMatch()) {
    matchedFurnace = FURNACE_TIERS.find((f) => normText(f.name).includes(qNorm));
  }
  if (!hasExactMatch()) {
    matchedFortune = FORTUNE_TIERS.find((f) => normText(f.label).includes(qNorm) || f.tier_key.toLowerCase().includes(qLower));
  }
  if (!hasExactMatch()) {
    matchedFish = FISH_CATALOG.find((f) => normText(f.name) === qNorm)
      || FISH_CATALOG.find((f) => normText(f.name).includes(qNorm) || f.fish_id.toLowerCase().includes(qLower));
  }
  if (!hasExactMatch()) {
    matchedRod = FISHING_RODS.find((r) => normText(r.name) === qNorm)
      || FISHING_RODS.find((r) => normText(r.name).includes(qNorm) || r.rod_id.toLowerCase().includes(qLower));
  }
  if (!hasExactMatch()) {
    matchedBait = FISHING_BAITS.find((b) => normText(b.name) === qNorm)
      || FISHING_BAITS.find((b) => normText(b.name).includes(qNorm) || b.bait_id.toLowerCase().includes(qLower));
  }
  if (!hasExactMatch()) {
    matchedSeaBoss = SEA_BOSSES.find((sb) => normText(sb.name) === qNorm)
      || SEA_BOSSES.find((sb) => normText(sb.name).includes(qNorm) || sb.boss_id.toLowerCase().includes(qLower));
  }
  if (!hasExactMatch()) {
    matchedDongPhu = DONG_PHU_CHAMBERS.find((c) => normText(c.name) === qNorm)
      || DONG_PHU_CHAMBERS.find((c) => normText(c.name).includes(qNorm) || c.chamber_id.toLowerCase().includes(qLower));
  }
  if (!hasExactMatch()) {
    matchedAuLinh = AU_LINH_CODEX_SPECIES.find((sp) => normText(sp.name) === qNorm)
      || AU_LINH_CODEX_SPECIES.find((sp) => normText(sp.name).includes(qNorm) || sp.species_id.toLowerCase().includes(qLower));
  }

  const lt = em('su_linhthach');

  if (matchedPet) {
    const p = matchedPet;
    const evoMeta = p.pet_type === 'cuu_vi_hong_ho'
      ? FUYUMI_SUPREME_EVOLUTION
      : (ALL_PET_EVOLUTIONS?.[p.pet_type] || null);
    const hnMeta = ALL_V20_HON_NGUYEN_BY_PET?.[p.pet_type] || null;
    const canToggleForm = Boolean(evoMeta);
    const reqForm = String(form || '').trim().toLowerCase();
    const activeForm = hnMeta && (reqForm === 'hn' || (!reqForm && matchedByHonNguyenName))
      ? 'hn'
      : (canToggleForm && (reqForm === 'evo' || (!reqForm && matchedByEvolvedName)) ? 'evo' : 'base');

    const isShopSold = !p.is_exclusive_fuyumi && (p.rarity_key === 'common' || p.rarity_key === 'rare');
    const shopPrice = isShopSold ? (SHOP_PET_PRICES[p.rarity_key] || 300) : null;
    const shopDismantle = shopPrice ? Math.floor(shopPrice * 0.25) : null;
    const gachaDismantle = GACHA_DISMANTLE_VALUES.pet[p.rarity_key] || 5;
    const sourceText = p.is_exclusive_fuyumi
      ? 'Tối Thượng Thần Thoại • **ĐỘC NHẤT TOÀN SERVER (1 bản)**'
      : isShopSold
        ? `Cửa Hàng \`/shop\` (**${shopPrice.toLocaleString('vi-VN')} LT**) & Gacha \`/roll loai:pet\` (**${p.drop_rate}%** bậc ${p.rarity})`
        : `Độc quyền Gacha \`/roll loai:pet\` (**${p.drop_rate}%** bậc ${p.rarity})`;

    const evoBoostSummary = evoMeta
      ? `+${Math.round((Number(evoMeta.stat_mult?.atk || 1) - 1) * 100)}% ATK • +${Math.round((Number(evoMeta.stat_mult?.def || 1) - 1) * 100)}% DEF • +${Math.round((Number(evoMeta.stat_mult?.spd || 1) - 1) * 100)}% SPD • +${Math.round((Number(evoMeta.stat_mult?.hp || 1) - 1) * 100)}% HP`
      : '';
    const hnBoostSummary = hnMeta
      ? `x${Number(hnMeta.stat_mult?.atk || 1)} ATK • x${Number(hnMeta.stat_mult?.def || 1)} DEF • x${Number(hnMeta.stat_mult?.spd || 1)} SPD • +28% Trần MaxHP`
      : '';
    const genesisMeta = hnMeta
      ? getGenesisSkillMeta({ petType: p.pet_type, isHonNguyen: true, isEvolved: true })
      : null;

    const buildPetFormPayload = (targetForm) => {
      const isHnForm = targetForm === 'hn' && Boolean(hnMeta);
      const isEvoForm = targetForm === 'evo' && Boolean(evoMeta);
      const dispName = isHnForm ? hnMeta.hon_nguyen_name : (isEvoForm ? evoMeta.evolved_name : p.pet_name);
      const formLabel = isHnForm
        ? `${tierEmoji('hon_nguyen')} **Tối Thượng Hồn Nguyên**`
        : (isEvoForm ? `${tierEmoji('evolved_supreme')} **Tiến Hóa Chân Thần**` : '**Bản Gốc**');
      const nextToggleForm = targetForm === 'base' ? 'evo' : (targetForm === 'evo' && hnMeta ? 'hn' : 'base');
      const nextToggleLabel = nextToggleForm === 'evo'
        ? 'Xem Dạng Chân Thần'
        : (nextToggleForm === 'hn' ? 'Xem Dạng Hồn Nguyên' : 'Xem Bản Thường');
      const lines = [
        `• **Mã UID:** \`${p.pet_type}\`${p.species_label ? ` • **Chủng Tộc:** **${p.species_label}**` : ''}${canToggleForm ? ` • **Dạng:** ${formLabel}` : ''}`,
        ...(isHnForm && hnBoostSummary
          ? [
              `• ${tierEmoji('hon_nguyen')} **Bổ Trợ Hồn Nguyên:** *(${hnBoostSummary})*`,
              ...(genesisMeta ? [`• ${tierEmoji('hon_nguyen')} **Thần Kỹ Sáng Thế:** **${genesisMeta.name}** — *${genesisMeta.desc}*`] : []),
            ]
          : canToggleForm && !isEvoForm
            ? [`• ${tierEmoji('evolved_supreme')} **Tiến Hóa (\`/tienhoa\`):** **${evoMeta.evolved_name}** *(${evoBoostSummary} — bấm nút dưới để xem Ultimate & Splash)*`]
            : isEvoForm && evoBoostSummary
              ? [
                  `• ${tierEmoji('evolved_supreme')} **Bổ Trợ Chân Thần:** *(${evoBoostSummary})*`,
                  ...(hnMeta ? [`• ${tierEmoji('hon_nguyen')} **Đột Phá Hồn Nguyên (\`/tienhoa\`):** **${hnMeta.hon_nguyen_name}** *(${hnBoostSummary})*`] : []),
                ]
              : []),
        `• **Nguồn sở hữu:** ${sourceText}`,
        p.is_exclusive_fuyumi
          ? '• **Phân rã (`/dismantle`):** Không thể phân rã'
          : '• **Giá thu hồi (`/dismantle`):** ' + (shopDismantle ? `Mua Shop: **${shopDismantle.toLocaleString('vi-VN')}** ${lt} (25%) • ` : '') + `Quay Gacha: **${gachaDismantle.toLocaleString('vi-VN')}** ${lt}`,
        `• *Lệnh nhanh: \`/linhthu hanh_dong:active linh_thu:${p.pet_type}\` • \`/enchant loai:pet muc_tieu:${p.pet_type}\`*`,
      ];
      const imgEndpoint = p.is_exclusive_fuyumi
        ? `${PUBLIC_BASE_URL}/api/info/pet/${p.pet_type}.webp?v=${LATEST_VERSION}-s8&form=${targetForm}`
        : `${PUBLIC_BASE_URL}/api/wiki/pet/${p.pet_type}.webp?v=${LATEST_VERSION}-s8&form=${targetForm}`;
      return {
        name: dispName,
        current_form: targetForm,
        toggle_target_form: nextToggleForm,
        toggle_button_label: nextToggleLabel,
        title: `${petEmoji(p.pet_type, em('su_pet_paw'), isEvoForm || isHnForm, isHnForm)} ${isHnForm ? `${tierEmoji('hon_nguyen')} TỐI THƯỢNG HỒN NGUYÊN` : isEvoForm ? `${tierEmoji('evolved_supreme')} TIẾN HÓA CHÂN THẦN` : 'LINH THÚ'}: ${dispName}`,
        description: lines.join('\n'),
        color: isHnForm || p.rarity_key === 'supreme' ? '#ec4899' : p.rarity_key === 'mythic' ? '#f59e0b' : p.rarity_key === 'epic' ? '#a855f7' : p.rarity_key === 'rare' ? '#3b82f6' : '#94a3b8',
        image_url: imgEndpoint,
        footer: '',
        genesis: isHnForm ? genesisMeta : null,
      };
    };

    const formMap = {};
    const baseView = buildPetFormPayload('base');
    formMap.base = { title: baseView.title, description: baseView.description, footer: baseView.footer, image_url: baseView.image_url, genesis: null };
    let evoView = null;
    if (evoMeta) {
      evoView = buildPetFormPayload('evo');
      formMap.evo = { title: evoView.title, description: evoView.description, footer: evoView.footer, image_url: evoView.image_url, genesis: null };
    }
    let hnView = null;
    if (hnMeta) {
      hnView = buildPetFormPayload('hn');
      formMap.hn = { title: hnView.title, description: hnView.description, footer: hnView.footer, image_url: hnView.image_url, genesis: hnView.genesis };
    }
    const activeView = activeForm === 'hn' && hnView ? hnView : (activeForm === 'evo' && evoView ? evoView : baseView);

    return {
      success: true,
      category: 'pet',
      id: p.pet_type,
      entity_id: p.pet_type,
      name: activeView.name,
      current_form: activeView.current_form,
      has_evo: canToggleForm ? 'true' : 'false',
      has_hon_nguyen: hnMeta ? 'true' : 'false',
      can_toggle_form: canToggleForm ? 'true' : 'false',
      toggle_target_form: activeView.toggle_target_form,
      toggle_button_label: activeView.toggle_button_label,
      title: activeView.title,
      description: activeView.description,
      color: activeView.color,
      image_url: activeView.image_url,
      footer: activeView.footer,
      genesis: activeView.genesis || null,
      forms: formMap,
    };
  }

  if (matchedItem) {
    const it = matchedItem;
    const isSigItem = Boolean(it.is_signature);
    if (isSigItem) {
      const reqItemForm = String(form || '').trim().toLowerCase();
      const activeStage = normalizeSignatureStage(
        reqItemForm === 's3' || reqItemForm === 'hn' ? 3 : (reqItemForm === 's2' || reqItemForm === 'evo' ? 2 : 1),
      );
      const slotLabel = it.item_type === 'weapon' ? 'Vũ Khí' : it.item_type === 'gem' ? 'Bảo Ngọc' : 'Chiến Hồn';
      const sourceText = it.is_exclusive_fuyumi
        ? '**ĐỘC QUYỀN FUYUMI** (Không thể quay tại `/roll` hay Đài Quay Trấn)'
        : 'Độc quyền **Đài Quay Trấn — Bể Mở Toàn Server** (`0.0065%` cố định — miễn nhiễm Luck • Chọn **Pet Tâm Nguyện** • Bảo hiểm cứng `9.580` & cận Pity `8.500+` • Ấn Định Mệnh bảo lưu • Trọng số ưu tiên món mới `4:1:0`)';

      const buildSigFormPayload = (stageNum) => {
        const stCfg = SIGNATURE_STAGE_CONFIG[stageNum] || SIGNATURE_STAGE_CONFIG[1];
        const stStats = getSignatureRelicStageStats(it, stageNum, false);
        const stUlt = stageNum >= 2 ? getSignatureRelicUltimateForStage(it.item_id, stageNum, false) : null;
        const stGen = stageNum >= 3 ? getSignatureRelicGenesisForStage(it.item_id, stageNum, false) : null;
        const statParts = [
          stStats.bonus_atk ? `ATK+${stStats.bonus_atk}` : '',
          stStats.bonus_def ? `DEF+${stStats.bonus_def}` : '',
          stStats.bonus_spd ? `SPD${stStats.bonus_spd > 0 ? '+' : ''}${stStats.bonus_spd}` : '',
          stStats.bonus_hp ? `HP+${stStats.bonus_hp.toLocaleString('vi-VN')}` : '',
          stStats.bonus_crit ? `CRIT+${stStats.bonus_crit}%` : '',
        ].filter(Boolean).join(' • ');
        const lines = [
          `• **Mã UID:** \`${it.item_id}\` • **Ô trang bị:** **${slotLabel}** • **Dạng:** ${tierEmoji('cuu_cuc')} **${stCfg.label}**`,
          `• **Chủ Nhân Chuyên Vũ:** **${it.owner_pet_name || it.signature_pet_type}** (\`${it.signature_pet_type}\`)`,
          it.is_angel_universal_relic && !it.is_exclusive_fuyumi
            ? `\u00A0\u00A0↳ *Đeo khác chủ (**${SIGNATURE_OFF_OWNER_LABEL} — Thiên Thần Vạn Tương**): hưởng **1.14× Chỉ Số (×Tinh Luyện)** & giữ **100% HAX Dạng 1**; mặc **2–3 món** kích hoạt Set **+8% SPD & +6% Toàn Chỉ Số** (Dạng 2/3, Tuyệt Kỹ & Thần Kỹ mở khóa cho Thiên Thần chủ nhân).*`
            : `\u00A0\u00A0↳ *Đeo khác chủ (**${SIGNATURE_OFF_OWNER_LABEL}**): giữ nguyên **100% Chỉ Số & 100% Nội Tại HAX Dạng 1** (khóa Dạng 2/3, Tuyệt Kỹ Trấn, Thần Kỹ Sáng Thế & Set Chuyên Vũ cho đúng chủ nhân).*`,
          `• **Chỉ Số (${stCfg.shortLabel}):** ${statParts}`,
          `• **Nội Tại Dạng 1 (HAX):** **${it.hax_skill}** — *${it.hax_description}*`,
          ...(stUlt ? [`• ${tierEmoji('evolved_supreme')} **Tuyệt Kỹ Trấn Bảo (Dạng ${stageNum}):** **${stUlt.name}** — *${stUlt.description}*`] : []),
          ...(stGen ? [`• ${tierEmoji('hon_nguyen')} **Thần Kỹ Sáng Thế (Dạng 3):** **${stGen.name}** — *${stGen.desc}*`] : []),
          `• **Thức Tỉnh 3 Dạng:** Dạng 1 (\`0 LT / 0 TT\`) → Dạng 2 (\`80 TT + 80.000 LT\`, Chân Thần+) → Dạng 3 (\`160 TT + 180.000 LT\`, Hồn Nguyên)`,
          '• **Tinh Luyện (`R1 → R5`):** Bản trùng tự động hợp nhất nâng chỉ số trang bị (**+0% / +6% / +12% / +18% / +25%**) & Crit (**+0% → +4%** cho Vũ Khí/Chiến Hồn), giữ phẩm cao nhất (`D → S`), khóa rơi `0%` khi đạt **R5 MAX**.',
          `• **Nguồn sở hữu:** ${sourceText}`,
          '• **Khóa Bảo Vệ:** Không thể `/dismantle` Trấn Bảo Cứu Cực hoặc Linh Thú chủ nhân tương ứng; tử trận tại `/explorer` tự quay về túi (giống Pháp Bảo Độc Nhất, tuyệt đối không rơi).',
        ];
        const nextStage = stageNum === 1 ? 2 : (stageNum === 2 ? 3 : 1);
        return {
          name: it.item_name,
          current_form: `s${stageNum}`,
          toggle_target_form: `s${nextStage}`,
          toggle_button_label: `Xem Dạng ${nextStage}`,
          title: `${itemEmoji(it.item_id, tierEmoji('cuu_cuc'), false, stageNum)} ${tierEmoji('cuu_cuc')} CỨU CỰC TRẤN BẢO (DẠNG ${stageNum}): ${it.item_name}`,
          description: lines.join('\n'),
          color: '#f97316',
          image_url: `${PUBLIC_BASE_URL}/api/wiki/item/${it.item_id}.webp?v=${LATEST_VERSION}-s8&form=s${stageNum}`,
          footer: '',
          genesis: stGen ? { name: stGen.name, desc: stGen.desc, axis: stGen.axis, id: stGen.id } : null,
        };
      };

      const formMap = {};
      for (const st of [1, 2, 3]) {
        const v = buildSigFormPayload(st);
        formMap[`s${st}`] = { title: v.title, description: v.description, footer: v.footer, image_url: v.image_url, genesis: v.genesis };
      }
      const activeView = buildSigFormPayload(activeStage);
      return {
        success: true,
        category: 'equipment',
        id: it.item_id,
        name: activeView.name,
        has_evo_toggle: true,
        current_form: activeView.current_form,
        toggle_target_form: activeView.toggle_target_form,
        toggle_button_label: activeView.toggle_button_label,
        title: activeView.title,
        description: activeView.description,
        color: activeView.color,
        image_url: activeView.image_url,
        footer: activeView.footer,
        genesis: activeView.genesis,
        forms: formMap,
      };
    }

    const itemEvoMeta = ALL_EQUIP_EVOLUTIONS[it.item_id] || null;
    const reqItemForm = String(form || '').trim().toLowerCase();
    const canToggleItem = Boolean(itemEvoMeta);
    const activeItemForm = canToggleItem && (reqItemForm === 'evo' || (!reqItemForm && matchedByEvolvedItemName)) ? 'evo' : 'base';

    const isShopSold = it.rarity_key === 'common' || it.rarity_key === 'rare';
    const shopPrice = isShopSold ? (SHOP_EQUIPMENT_PRICES[it.rarity_key] || 250) : null;
    const shopDismantle = shopPrice ? Math.floor(shopPrice * 0.20) : null;
    const gachaDismantle = GACHA_DISMANTLE_VALUES.item[it.rarity_key] || 3;
    const slotLabel = it.item_type === 'weapon' ? 'Vũ Khí' : it.item_type === 'gem' ? 'Bảo Ngọc' : 'Chiến Hồn';

    const sourceText = isShopSold
      ? `Cửa Hàng \`/shop\` (**${shopPrice.toLocaleString('vi-VN')} LT**) & Gacha \`/roll loai:equipment\` (**${it.drop_rate}%** bậc ${it.rarity})`
      : `Độc quyền Gacha \`/roll loai:equipment\` (**${it.drop_rate}%** bậc ${it.rarity})${it.is_unique ? ' • **ĐỘC NHẤT TOÀN SERVER (1 bản)**' : ' • *(Không khóa Unique)*'}`;

    const buildItemFormPayload = (targetForm) => {
      const isItemEvo = targetForm === 'evo' && Boolean(itemEvoMeta);
      const dispItemName = isItemEvo ? itemEvoMeta.evolved_name : it.item_name;
      const dispAtk = isItemEvo ? Math.round(Number(it.bonus_atk || 0) * Number(itemEvoMeta.stat_mult?.atk || 1)) : Number(it.bonus_atk || 0);
      const dispDef = isItemEvo ? Math.round(Number(it.bonus_def || 0) * Number(itemEvoMeta.stat_mult?.def || 1)) : Number(it.bonus_def || 0);
      const dispSpd = isItemEvo ? Math.round(Number(it.bonus_spd || 0) * Number(itemEvoMeta.stat_mult?.spd || 1)) : Number(it.bonus_spd || 0);
      const dispHp = isItemEvo ? Math.round(Number(it.bonus_hp || 0) * Number(itemEvoMeta.stat_mult?.hp || 1)) : Number(it.bonus_hp || 0);
      const statParts = [
        dispAtk ? `ATK+${dispAtk}` : '',
        dispDef ? `DEF+${dispDef}` : '',
        dispSpd ? `SPD${dispSpd > 0 ? '+' : ''}${dispSpd}` : '',
        dispHp ? `HP+${dispHp.toLocaleString('vi-VN')}` : '',
        it.bonus_crit ? `CRIT+${it.bonus_crit}%` : '',
      ].filter(Boolean).join(' • ');

      const lines = [
        `• **Mã UID:** \`${it.item_id}\` • **Ô trang bị:** **${slotLabel}**${canToggleItem ? ` • **Dạng:** ${isItemEvo ? `${tierEmoji('evolved_supreme')} **Chân Thần**` : '**Bản Gốc**'}` : ''}`,
        ...(canToggleItem && !isItemEvo
          ? [`• ${tierEmoji('evolved_supreme')} **Chân Thần (\`/tienhoa\`):** **${itemEvoMeta.evolved_name}** *(${itemEvoMeta.hax_skill} — bấm nút dưới để đổi dạng)*`]
          : isItemEvo
            ? [
                `• ${tierEmoji('evolved_supreme')} **Chỉ Số Chân Thần:** ${statParts}`,
                ...(it.hax_skill || it.hax_description
                  ? [`• **Nội Tại Gốc (HAX):** **${it.hax_skill || 'Nội Tại Gốc'}** — *${it.hax_description || ''}*`]
                  : []),
                `• ${tierEmoji('evolved_supreme')} **Ultimate Chân Thần:** **${itemEvoMeta.hax_skill}** — *${itemEvoMeta.hax_description}*`,
              ]
            : []),
        `• **Nguồn sở hữu:** ${sourceText}`,
        '• **Giá thu hồi (`/dismantle`):** ' + (shopDismantle ? `Mua Shop: **${shopDismantle.toLocaleString('vi-VN')}** ${lt} (20%) • ` : '') + `Quay Gacha: **${gachaDismantle.toLocaleString('vi-VN')}** ${lt}`,
        `• *Lệnh nhanh: \`/equip loai:item ma_id:${it.item_id}\` • \`/enchant loai:item muc_tieu:${it.item_id}\`*`,
      ];

      return {
        name: dispItemName,
        current_form: targetForm,
        toggle_target_form: isItemEvo ? 'base' : 'evo',
        toggle_button_label: isItemEvo ? 'Xem Bản Gốc' : 'Xem Dạng Chân Thần',
        title: `${itemEmoji(it.item_id, em('su_crossed_swords'), isItemEvo)} ${isItemEvo ? `${tierEmoji('evolved_supreme')} PHÁP BẢO CHÂN THẦN` : 'PHÁP BẢO'}: ${dispItemName}`,
        description: lines.join('\n'),
        color: isItemEvo ? '#ec4899' : (it.rarity_key === 'mythic' ? '#f59e0b' : it.rarity_key === 'epic' ? '#a855f7' : it.rarity_key === 'rare' ? '#3b82f6' : '#94a3b8'),
        image_url: `${PUBLIC_BASE_URL}/api/wiki/item/${it.item_id}.webp?v=${LATEST_VERSION}-s8${isItemEvo ? '&form=evo' : ''}`,
        footer: '',
      };
    };

    const formMap = {};
    const baseView = buildItemFormPayload('base');
    formMap.base = { title: baseView.title, description: baseView.description, footer: baseView.footer, image_url: baseView.image_url };
    let evoView = null;
    if (itemEvoMeta) {
      evoView = buildItemFormPayload('evo');
      formMap.evo = { title: evoView.title, description: evoView.description, footer: evoView.footer, image_url: evoView.image_url };
    }
    const activeView = activeItemForm === 'evo' && evoView ? evoView : baseView;

    return {
      success: true,
      category: 'equipment',
      id: it.item_id,
      entity_id: it.item_id,
      name: activeView.name,
      current_form: activeView.current_form,
      has_evo: canToggleItem ? 'true' : 'false',
      has_hon_nguyen: 'false',
      can_toggle_form: canToggleItem ? 'true' : 'false',
      toggle_target_form: activeView.toggle_target_form,
      toggle_button_label: activeView.toggle_button_label,
      title: activeView.title,
      description: activeView.description,
      color: activeView.color,
      image_url: activeView.image_url,
      footer: activeView.footer,
      forms: formMap,
    };
  }

  if (matchedRole) {
    const r = matchedRole;
    const isShopRole = r.rarity_key === 'common';
    const isSupremeRole = r.rarity_key === 'supreme';
    const gPerm = GACHA_DISMANTLE_VALUES.role.permanent[r.rarity_key] || (isSupremeRole ? 600 : 10);
    const gLong = GACHA_DISMANTLE_VALUES.role.timed_60d?.[r.rarity_key] || (isSupremeRole ? 320 : 6);
    const g30 = GACHA_DISMANTLE_VALUES.role.timed_30d[r.rarity_key] || (isSupremeRole ? 180 : 5);
    const g7 = GACHA_DISMANTLE_VALUES.role.timed_7d[r.rarity_key] || (isSupremeRole ? 90 : 3);
    const roleGachaRate = isSupremeRole
      ? '0.03%'
      : r.rarity_key === 'mythic'
        ? '0.57%'
        : r.rarity_key === 'epic'
          ? '14%'
          : r.rarity_key === 'rare'
            ? '25%'
            : '60.4%';
    const roleColor = r.color_palette?.primary
      || (isSupremeRole ? '#ff1744' : r.rarity_key === 'mythic' ? '#f59e0b' : r.rarity_key === 'epic' ? '#a855f7' : r.rarity_key === 'rare' ? '#3b82f6' : '#94a3b8');

    const lines = [
      `• **Mã Role ID:** \`${r.role_id}\``,
      `• **Bậc Role:** ${roleTierEmoji(r.rarity_key)} **${r.rarity}**`,
      `• **Quyền Discord:** ${r.discord_perms || 'Theo cấu hình Role server'}`,
      `• **Buff Tu Tiên:** ${formatRoleBuffDetailedText(r.role_id)}`,
      `• **Hiển thị trên /profile:** ${r.perk}`,
      isShopRole
        ? `• **Nguồn sở hữu:** Mua tại \`/shop\` (**7d:** \`${r.prices['7d']}\` | **30d:** \`${r.prices['30d']}\` | **Vĩnh Viễn:** \`${r.prices.permanent.toLocaleString('vi-VN')}\` ${lt}) hoặc quay \`/roll loai:role\` (**60.4%**)`
        : isSupremeRole
          ? `• **Nguồn sở hữu:** Độc quyền Gacha \`/roll loai:role\` (**0.03%** cố định • *30d 45% / 60d 30% / 90d 20% / Vĩnh Viễn 5%*) hoặc mở **« Hộp Role Chí Tôn (30 Ngày) »** tại \`/shop_dacbiet\``
          : `• **Nguồn sở hữu:** Độc quyền Gacha \`/roll loai:role\` (**${roleGachaRate}**) *(thời hạn 7d/30d/60d/90d/2% Vĩnh Viễn)*`,
      isShopRole
        ? '• **Giá thu hồi (`/dismantle`):** ' + `Mua Shop hoàn **25%** giá thực trả *(7d: ${Math.floor(r.prices['7d'] * 0.25)} / Vĩnh viễn: ${Math.floor(r.prices.permanent * 0.25).toLocaleString('vi-VN')} LT)* • Quay Gacha: **${g7}/${g30}/${gLong}/${gPerm}** ${lt}`
        : '• **Giá thu hồi (`/dismantle` từ Gacha):** ' + `7d: **${g7}** ${lt} • 30d: **${g30}** ${lt} • 60–90d: **${gLong}** ${lt} • Vĩnh viễn: **${gPerm}** ${lt}`,
    ];

    const roleSlug = roleIconEmojiKey(r.role_id);
    const roleImageUrl = roleSlug && roleSlug.startsWith('role_icon_')
      ? publicAssetUrl(`assets/roles/${roleSlug}.webp`)
      : '';
    return {
      success: true,
      category: 'role',
      id: r.role_id,
      name: r.name,
      title: `${roleIconEmoji(r.role_id, roleTierEmoji(r.rarity_key))} ROLE QUYỀN NĂNG: ${r.name}`,
      description: lines.join('\n'),
      color: roleColor,
      image_url: roleImageUrl,
      footer: '',
    };
  }

  if (matchedLvlRole) {
    const m = matchedLvlRole;
    const lvlBuff = LEVEL_ROLE_BUFF_CONFIG.find((c) => c.level === m.level);
    const buffParts = [];
    if (lvlBuff?.expPct) buffParts.push(`+${lvlBuff.expPct}% EXP (Chat, Voice & /job)`);
    if (lvlBuff?.dailyLtPct) buffParts.push(`+${lvlBuff.dailyLtPct}% Daily LT (+${lvlBuff.dailyLtPct}% /daily & +${Math.round(lvlBuff.dailyLtPct * 0.25)}% /job)`);
    if (lvlBuff?.petPowerPct) buffParts.push(`+${lvlBuff.petPowerPct}% Chiến Lực Pet (ATK/DEF/SPD)`);
    return {
      success: true,
      category: 'level_role',
      id: m.roleId,
      name: m.name,
      title: `${em('su_level_up')} ROLE CẤP ĐỘ: ${m.name}`,
      description: [
        `• **Mã Role ID:** \`${m.roleId}\``,
        `• **Yêu cầu mở khóa:** Tự động cấp khi đạt **Cấp ${m.level}** (Chat/Voice EXP).`,
        `• **Quyền Discord mở khóa:** ${LEVEL_ROLE_DISCORD_PERMS[m.level] || 'Quyền cơ bản'}`,
        `• **Buff Tu Tiên tự động:** ${buffParts.length ? buffParts.join(' • ') : 'Không có'}`,
        `• **Ghi chú:** Role Cấp Độ không bán ở Shop và không dùng \`/dismantle\` (chỉ tụt cấp qua \`/doiqua\`).`,
      ].join('\n'),
      color: '#fbbf24',
      image_url: '',
      footer: '',
    };
  }

  if (matchedCons) {
    const c = matchedCons;
    const tienTru = TIEN_TRU_DISH_BY_ID[c.item_id] || null;
    const dpPotion = DONG_PHU_POTION_BY_ID[c.item_id] || null;
    const isTowerCard = c.item_id === 'tower_reset_card';
    const isEnchantStone = c.item_id === 'enchant_stone';
    const limitParts = [];
    if (Number(c.weekly_limit || 0) > 0) limitParts.push(`Mua tối đa **${c.weekly_limit}/tuần**`);
    if (Number(c.daily_limit || 0) > 0) limitParts.push(`Mua tối đa **${c.daily_limit}/ngày**`);
    if (Number(c.max_stack || 0) > 0) limitParts.push(`Tích trữ tối đa **${c.max_stack}** trong túi`);
    const CONSUMABLE_ASSET_OVERRIDES = {
      pill_ess_1: 'assets/alchemy/pill_ess_1.webp',
      pill_ess_2: 'assets/alchemy/pill_ess_2.webp',
      gacha_ticket_domain: 'assets/shop/gacha_ticket_equip.webp',
      unique_selector_card: 'assets/shop/mythic_selector_card.webp',
      pet_bond_card: 'assets/badges/bond_tier_max.png',
    };
    const consImageUrl = c.file
      ? publicAssetUrl(c.file)
      : CONSUMABLE_ASSET_OVERRIDES[c.item_id]
        ? publicAssetUrl(CONSUMABLE_ASSET_OVERRIDES[c.item_id])
        : c.image_file
          ? `${PUBLIC_BASE_URL}/assets/${resolvePublicAssetPath(c.image_file)}`
          : `${PUBLIC_BASE_URL}/assets/${resolvePublicAssetPath(`shop/${c.item_id}.png`)}`;

    if (dpPotion) {
      return {
        success: true,
        category: 'consumable',
        subcategory: 'dong_phu_potion',
        id: dpPotion.item_id,
        entity_id: dpPotion.item_id,
        name: dpPotion.name,
        title: `${em(dpPotion.item_id)} LINH DƯỢC ĐỘNG PHỦ: ${dpPotion.name}`,
        description: [
          `• **Mã UID:** \`${dpPotion.item_id}\` • ${tierEmoji(dpPotion.rarity_key)} **${dpPotion.rarity}**`,
          `• **Giá bán (\`/shop\` Quầy 8 — Linh Dược):** **${dpPotion.price.toLocaleString('vi-VN')}** ${lt}`,
          `• **Hiệu ứng:** ${dpPotion.effect_desc}`,
          limitParts.length > 0 ? `• **Giới hạn:** ${limitParts.join(' • ')}` : null,
          `• **Cách dùng:** \`/use vat_pham:${dpPotion.item_id}\` hoặc dùng trực tiếp trong bảng \`/dongphu\`.`,
        ].filter(Boolean).join('\n'),
        color: dpPotion.rarity_key === 'mythic' ? '#f59e0b' : dpPotion.rarity_key === 'epic' ? '#a855f7' : '#38bdf8',
        image_url: consImageUrl,
        footer: '',
      };
    }

    if (tienTru) {
      return {
        success: true,
        category: 'tien_tru_dish',
        id: c.item_id,
        name: c.name,
        title: `${c.icon || em(c.item_id)} MỸ THỰC TIÊN TRÙ: ${c.name}`,
        description: [
          `• **Mã UID:** \`${c.item_id}\` • ${tierEmoji(tienTru.rarity_key === 'sovereign' ? 'unique_supreme' : tienTru.rarity_key)} **${tienTru.rarity}**`,
          `• **Nguồn chế biến:** Bếp Tiên Trù tại \`/cauca\` *(không bán bằng Linh Thạch)*`,
          `• **Công thức nguyên liệu:** **${tienTru.recipe.label}**`,
          `• **Công dụng liên thông:** ${tienTru.desc}`,
          limitParts.length > 0 ? `• **Giới hạn:** ${limitParts.join(' • ')}` : null,
          c.item_id === 'dish_hoang_kim_ca_nuong'
            ? `• **Cách dùng:** Chọn trực tiếp ở bước Thức Ăn trong \`/explorer\`.`
            : `• **Cách dùng:** \`/use vat_pham:${c.item_id}\`${c.item_id === 'dish_tien_ngu_supply_box' ? ' hoặc nộp tại `/quanli`' : ''}.`,
        ].filter(Boolean).join('\n'),
        color: tienTru.rarity_key === 'mythic' ? '#f59e0b' : '#38bdf8',
        image_url: consImageUrl,
        footer: '',
      };
    }

    const isCrossModeResetCard = ['team_tower_reset_card', 'dungeon_reset_card', 'tournament_reset_card'].includes(c.item_id);
    const isWishVoucher = Boolean(c.is_wish_voucher);
    return {
      success: true,
      category: 'consumable',
      id: c.item_id,
      name: c.name,
      title: `${c.icon} VẬT PHẨM: ${c.name}`,
      description: [
        `• **Mã UID:** \`${c.item_id}\``,
        c.price_tt > 0
          ? `• **Giá bán (\`/shop_dacbiet\`):** **${c.price_tt} TT** ${em('red_gold_crystal')}`
          : isWishVoucher
            ? '• **Nguồn kiếm:** Quà gói cập nhật `/updates` Ver 2.7 hoặc sự kiện (`/uocnguyen` • Không bán tại `/shop`)'
            : isCrossModeResetCard
              ? '• **Nguồn kiếm:** Rơi chéo chế độ từ hoạt động *(Không bán tại `/shop` hay `/exchange`)*'
              : `• **Giá bán (\`/shop\`):** **${c.price.toLocaleString('vi-VN')}** ${lt}`,
        `• **Công dụng:** ${c.description}`,
        isTowerCard
          ? `• **Giới hạn:** Mua tối đa **5 thẻ/ngày** • Tích trữ tối đa **15 thẻ** trong túi • Dùng tối đa **15 thẻ/ngày** qua \`/nhiemvu hanh_dong:reset\`.`
          : isEnchantStone
            ? `• **Giới hạn & Nguồn:** Mua tối đa **5 viên/ngày** tại \`/shop\` (túi tối đa **99 viên**), rơi thêm tại **Boss Tháp mỗi 5 tầng** & **Hợp Đồng Tuần**. Dùng qua \`/enchant\`.`
            : isWishVoucher
              ? [
                  limitParts.length > 0 ? `• **Giới hạn:** ${limitParts.join(' • ')}` : null,
                  `• **Cách dùng:** \`/use vat_pham:${c.item_id}\` hoặc chọn tại \`/uocnguyen\``,
                ].filter(Boolean).join('\n')
              : isCrossModeResetCard
                ? [
                    limitParts.length > 0 ? `• **Giới hạn:** ${limitParts.join(' • ')}` : null,
                    `• **Cách dùng:** \`/use vat_pham:${c.item_id}\``,
                  ].filter(Boolean).join('\n')
                : [
                    limitParts.length > 0 ? `• **Giới hạn:** ${limitParts.join(' • ')}` : null,
                    c.price_tt > 0
                      ? '• **Nguồn kiếm:** Mua tại `/shop_dacbiet` bằng Tinh Thạch (TT).'
                      : '• **Nguồn kiếm:** Mua tại `/shop` (hoặc thưởng `/nhiemvu` / Tháp Thí Luyện).',
                    c.usable ? `• **Cách dùng:** \`/use vat_pham:${c.item_id}\`` : null,
                  ].filter(Boolean).join('\n'),
      ].join('\n'),
      color: '#38bdf8',
      image_url: consImageUrl,
      footer: '',
    };
  }

  if (matchedRing) {
    const r = matchedRing;
    return {
      success: true,
      category: 'ring',
      id: r.item_id,
      name: r.name,
      title: `${ringEmoji(r.item_id)} NHẪN TIÊN LỮ: ${r.name}`,
      description: [
        `• **Mã UID:** \`${r.item_id}\` • ${tierEmoji(r.rarity_key)} **${r.rarity}**`,
        `• **Giá bán (\`/shop\`):** **${r.price.toLocaleString('vi-VN')}** ${lt}`,
        `• **Buff Đôi:** **+${r.exp_bonus_pct}% EXP** • **+${r.power_bonus_pct}% Chiến Lực**`,
        `• **Mô tả:** ${r.description}`,
      ].join('\n'),
      color: '#fb7185',
      image_url: `${PUBLIC_BASE_URL}/assets/${resolvePublicAssetPath(`rings/${r.item_id}.png`)}`,
      footer: '',
    };
  }

  if (matchedDomain) {
    const d = matchedDomain;
    const isInf = d.is_exclusive_fuyumi || d.base_energy >= 999;
    const isSigDom = Boolean(d.is_signature_domain || d.rarity_key === 'cuu_cuc');
    const reqFormLower = String(form || '').trim().toLowerCase();
    const sigStage = isSigDom
      ? normalizeSignatureStage(reqFormLower === 's3' || reqFormLower === 'hn' ? 3 : reqFormLower === 's2' || reqFormLower === 'evo' ? 2 : 1)
      : 0;
    const dismantleVal = { common: 6, rare: 15, epic: 36, mythic: 85 }[d.rarity_key] || 6;
    const ownerPetMeta = isSigDom && d.signature_pet_type ? PET_BY_TYPE[d.signature_pet_type] : null;
    const sourceText = d.is_exclusive_fuyumi
      ? 'Tối Thượng Thần Thoại • **ĐỘC NHẤT TOÀN SERVER (1 bản)**'
      : isSigDom
        ? `Đài Quay Trấn \`/quaytran\` (**0.0065%** bậc Cứu Cực • Chuyên Dụng Huyết Tộc **${d.owner_pet_name || ownerPetMeta?.pet_name || d.signature_pet_type}**)`
        : `Gacha \`/roll loai:domain\` (**${d.drop_rate}%** bậc ${d.rarity})${d.is_unique ? ' • **ĐỘC NHẤT TOÀN SERVER**' : ''}`;
    const sigStageStats = isSigDom ? getSignatureRelicStageStats(d, sigStage, false) : null;
    const sigStatParts = sigStageStats
      ? [
          sigStageStats.bonus_atk ? `ATK +${sigStageStats.bonus_atk}` : null,
          sigStageStats.bonus_def ? `DEF +${sigStageStats.bonus_def}` : null,
          sigStageStats.bonus_spd ? `SPD +${sigStageStats.bonus_spd}` : null,
          sigStageStats.bonus_hp ? `HP +${sigStageStats.bonus_hp}` : null,
          sigStageStats.bonus_crit ? `Crit +${sigStageStats.bonus_crit}%` : null,
        ].filter(Boolean)
      : [];
    const lines = [
      `• **Mã UID:** \`${d.domain_id}\` • **Hệ Vực:** ${domainElementEmoji(d.element)} **${d.element}**`,
      `• **Phẩm chất:** ${tierEmoji(d.rarity_key)} **${d.rarity}**${isSigDom ? ` *(Dạng ${sigStage}/3 • Tinh Luyện R1–R5 • Khắc Ấn D–S)*` : ''} • **Linh Mạch Gốc:** \`${isInf ? '∞' : d.base_energy}\` (Kích hoạt từ Hiệp 2)`,
      sigStatParts.length > 0 ? `• **Chỉ Số Cộng Thêm (Dạng ${sigStage}):** ${sigStatParts.join(' • ')}` : null,
      `• ${em('su_sparkle')} **Buff phe mình:** ${d.buff_desc}`,
      `• ${em('su_thunder_hax')} **Debuff phe địch:** ${d.debuff_desc}`,
      d.enemy_active_debuff_pierce > 0 ? `• **Xuyên Kháng Vực:** Gây \`${Math.round(d.enemy_active_debuff_pierce * 100)}%\` Debuff xuyên qua Lãnh Vực địch` : null,
      d.enemy_buff_suppression > 0 ? `• **Áp Chế Buff Vực Địch:** Giảm \`${Math.round(d.enemy_buff_suppression * 100)}%\` Buff của Lãnh Vực đối phương` : null,
      d.dao_ap ? `• ${em('dao_ap_crest')} **Debuff Cấp 2 « Đạo Áp » (${d.dao_ap.durationTurns} hiệp):** Kích hoạt ở hiệp kế tiếp sau khi đánh vỡ Linh Vực địch — ${d.dao_ap.label}` : null,
      isSigDom && d.signature_genesis?.name ? `• ${tierEmoji('cuu_cuc')} **Thần Kỹ Sáng Thế (Dạng 3):** **${d.signature_genesis.name}** — *${d.signature_genesis.desc}*` : null,
      `• **Nguồn sở hữu:** ${sourceText}`,
      d.is_exclusive_fuyumi
        ? null
        : isSigDom
          ? '• **Bảo vệ:** Không thể phân giải *(khóa bảo vệ 2 chiều Cứu Cực • nâng cấp Dạng 1→3 tại `/quaytran` & Khắc Ấn tại `/enchant loai:domain`)*'
          : `• **Thu hồi (\`/linhvuc hanh_dong:dismantle\`):** **${dismantleVal}** ${lt}`,
      `• *Dùng \`/linhvuc hanh_dong:equip ma_id:${d.domain_id}\` để kích hoạt.*`,
    ].filter(Boolean);

    const domImageUrl = isSigDom
      ? publicAssetUrl(getSignatureRelicAssetPath(d.domain_id, sigStage) || d.file || `assets/domains/${d.domain_id}_s1.webp`)
      : `${PUBLIC_BASE_URL}/assets/${resolvePublicAssetPath(`domains/${d.domain_id}.png`)}`;

    return {
      success: true,
      category: 'domain',
      id: d.domain_id,
      name: d.name,
      title: `${domainEmoji(d.domain_id, em('su_arena'))} LINH VỰC: ${d.name}`,
      description: lines.join('\n'),
      color: isSigDom ? '#f43f5e' : d.rarity_key === 'supreme' ? '#ec4899' : d.rarity_key === 'mythic' ? '#f59e0b' : d.rarity_key === 'epic' ? '#a855f7' : d.rarity_key === 'rare' ? '#3b82f6' : '#94a3b8',
      image_url: domImageUrl,
      footer: '',
    };
  }

  if (matchedSense) {
    const s = matchedSense;
    const isInf = s.is_exclusive_fuyumi || s.bonus_energy >= 999;
    const isSigDom = Boolean(s.is_signature_domain || s.rarity_key === 'cuu_cuc');
    const reqFormLower = String(form || '').trim().toLowerCase();
    const sigStage = isSigDom
      ? normalizeSignatureStage(reqFormLower === 's3' || reqFormLower === 'hn' ? 3 : reqFormLower === 's2' || reqFormLower === 'evo' ? 2 : 1)
      : 0;
    const dismantleVal = { common: 6, rare: 15, epic: 36, mythic: 85 }[s.rarity_key] || 6;
    const ownerPetMeta = isSigDom && s.signature_pet_type ? PET_BY_TYPE[s.signature_pet_type] : null;
    const sourceText = s.is_exclusive_fuyumi
      ? 'Tối Thượng Thần Thoại • **ĐỘC NHẤT TOÀN SERVER (1 bản)**'
      : isSigDom
        ? `Đài Quay Trấn \`/quaytran\` (**0.0065%** bậc Cứu Cực • Chuyên Dụng Huyết Tộc **${s.owner_pet_name || ownerPetMeta?.pet_name || s.signature_pet_type}**)`
        : `Gacha \`/roll loai:domain\` (**${s.drop_rate}%** bậc ${s.rarity})${s.is_unique ? ' • **ĐỘC NHẤT TOÀN SERVER**' : ''}`;
    const sigStageStats = isSigDom ? getSignatureRelicStageStats(s, sigStage, false) : null;
    const sigStatParts = sigStageStats
      ? [
          sigStageStats.bonus_atk ? `ATK +${sigStageStats.bonus_atk}` : null,
          sigStageStats.bonus_def ? `DEF +${sigStageStats.bonus_def}` : null,
          sigStageStats.bonus_spd ? `SPD +${sigStageStats.bonus_spd}` : null,
          sigStageStats.bonus_hp ? `HP +${sigStageStats.bonus_hp}` : null,
          sigStageStats.bonus_crit ? `Crit +${sigStageStats.bonus_crit}%` : null,
        ].filter(Boolean)
      : [];
    const senseImageUrl = isSigDom
      ? publicAssetUrl(getSignatureRelicAssetPath(s.sense_id, sigStage) || s.file || `assets/domains/${s.sense_id}_s1.webp`)
      : `${PUBLIC_BASE_URL}/assets/${resolvePublicAssetPath(`domains/${s.sense_id}.png`)}`;
    return {
      success: true,
      category: 'sense',
      id: s.sense_id,
      name: s.name,
      title: `${senseEmoji(s.sense_id, em('su_sparkle'))} THẦN THỨC: ${s.name}`,
      description: [
        `• **Mã UID:** \`${s.sense_id}\` • ${tierEmoji(s.rarity_key)} **${s.rarity}**${isSigDom ? ` *(Dạng ${sigStage}/3 • Tinh Luyện R1–R5 • Khắc Ấn D–S)*` : ''}`,
        sigStatParts.length > 0 ? `• **Chỉ Số Cộng Thêm (Dạng ${sigStage}):** ${sigStatParts.join(' • ')}` : null,
        `• **Gia tăng Linh Mạch:** \`+${isInf ? '∞' : s.bonus_energy}\` • **Cường Hóa Buff Vực:** \`+${Math.round((s.buff_boost_pct || 0) * 100)}%\``,
        s.clash_resist_chance > 0 ? `• **Kháng Trừ Linh Mạch Khắc Vực:** \`${Math.round(s.clash_resist_chance * 100)}%\`` : null,
        `• **Hiệu ứng:** ${s.desc}`,
        isSigDom && s.signature_genesis?.name ? `• ${tierEmoji('cuu_cuc')} **Thần Kỹ Sáng Thế (Dạng 3):** **${s.signature_genesis.name}** — *${s.signature_genesis.desc}*` : null,
        `• **Nguồn sở hữu:** ${sourceText}`,
        s.is_exclusive_fuyumi
          ? null
          : isSigDom
            ? '• **Bảo vệ:** Không thể phân giải *(khóa bảo vệ 2 chiều Cứu Cực • nâng cấp Dạng 1→3 tại `/quaytran` & Khắc Ấn tại `/enchant loai:domain`)*'
            : `• **Thu hồi (\`/linhvuc hanh_dong:dismantle\`):** **${dismantleVal}** ${lt}`,
        `• *Dùng \`/linhvuc hanh_dong:equip ma_id:${s.sense_id}\` để gắn vào Linh Vực.*`,
      ].filter(Boolean).join('\n'),
      color: isSigDom ? '#f43f5e' : s.rarity_key === 'supreme' ? '#ec4899' : '#38bdf8',
      image_url: senseImageUrl,
      footer: '',
    };
  }

  if (matchedRealm) {
    const r = matchedRealm;
    const isSigDom = Boolean(r.is_signature_domain || r.rarity_key === 'cuu_cuc');
    const reqFormLower = String(form || '').trim().toLowerCase();
    const sigStage = isSigDom
      ? normalizeSignatureStage(reqFormLower === 's3' || reqFormLower === 'hn' ? 3 : reqFormLower === 's2' || reqFormLower === 'evo' ? 2 : 1)
      : 0;
    const dismantleVal = { common: 6, rare: 15, epic: 36, mythic: 85 }[r.rarity_key] || 6;
    const ownerPetMeta = isSigDom && r.signature_pet_type ? PET_BY_TYPE[r.signature_pet_type] : null;
    const sourceText = r.is_exclusive_fuyumi
      ? 'Tối Thượng Thần Thoại • **ĐỘC NHẤT TOÀN SERVER (1 bản)**'
      : isSigDom
        ? `Đài Quay Trấn \`/quaytran\` (**0.0065%** bậc Cứu Cực • Chuyên Dụng Huyết Tộc **${r.owner_pet_name || ownerPetMeta?.pet_name || r.signature_pet_type}**)`
        : `Gacha \`/roll loai:domain\` (**${r.drop_rate}%** bậc ${r.rarity})${r.is_unique ? ' • **ĐỘC NHẤT TOÀN SERVER**' : ''}`;
    const sigStageStats = isSigDom ? getSignatureRelicStageStats(r, sigStage, false) : null;
    const sigStatParts = sigStageStats
      ? [
          sigStageStats.bonus_atk ? `ATK +${sigStageStats.bonus_atk}` : null,
          sigStageStats.bonus_def ? `DEF +${sigStageStats.bonus_def}` : null,
          sigStageStats.bonus_spd ? `SPD +${sigStageStats.bonus_spd}` : null,
          sigStageStats.bonus_hp ? `HP +${sigStageStats.bonus_hp}` : null,
          sigStageStats.bonus_crit ? `Crit +${sigStageStats.bonus_crit}%` : null,
        ].filter(Boolean)
      : [];
    const realmImageUrl = isSigDom
      ? publicAssetUrl(getSignatureRelicAssetPath(r.realm_id, sigStage) || r.file || `assets/domains/${r.realm_id}_s1.webp`)
      : `${PUBLIC_BASE_URL}/assets/${resolvePublicAssetPath(`domains/${r.realm_id}.png`)}`;
    return {
      success: true,
      category: 'realm',
      id: r.realm_id,
      name: r.name,
      title: `${realmEmojiById(r.realm_id, em('su_arena'))} THẦN CẢNH: ${r.name}`,
      description: [
        `• **Mã UID:** \`${r.realm_id}\` • ${tierEmoji(r.rarity_key)} **${r.rarity}**${isSigDom ? ` *(Dạng ${sigStage}/3 • Tinh Luyện R1–R5 • Khắc Ấn D–S)*` : ''}`,
        sigStatParts.length > 0 ? `• **Chỉ Số Cộng Thêm (Dạng ${sigStage}):** ${sigStatParts.join(' • ')}` : null,
        `• **Cường Hóa Debuff Vực:** \`+${Math.round((r.debuff_boost_pct || 0) * 100)}%\``,
        `• **Hiệu ứng:** ${r.desc}`,
        isSigDom && r.signature_genesis?.name ? `• ${tierEmoji('cuu_cuc')} **Thần Kỹ Sáng Thế (Dạng 3):** **${r.signature_genesis.name}** — *${r.signature_genesis.desc}*` : null,
        `• **Nguồn sở hữu:** ${sourceText}`,
        r.is_exclusive_fuyumi
          ? null
          : isSigDom
            ? '• **Bảo vệ:** Không thể phân giải *(khóa bảo vệ 2 chiều Cứu Cực • nâng cấp Dạng 1→3 tại `/quaytran` & Khắc Ấn tại `/enchant loai:domain`)*'
            : `• **Thu hồi (\`/linhvuc hanh_dong:dismantle\`):** **${dismantleVal}** ${lt}`,
        `• *Dùng \`/linhvuc hanh_dong:equip ma_id:${r.realm_id}\` để gắn vào Linh Vực.*`,
      ].filter(Boolean).join('\n'),
      color: isSigDom ? '#f43f5e' : r.rarity_key === 'supreme' ? '#ec4899' : '#f43f5e',
      image_url: realmImageUrl,
      footer: '',
    };
  }

  if (matchedSeed) {
    const s = matchedSeed;
    return {
      success: true,
      category: 'farm_seed',
      id: s.seed_id,
      name: s.name,
      title: `${farmEmoji(s.seed_id)} NÔNG TRẠI: ${s.name}`,
      description: [
        `• **Mã UID:** \`${s.seed_id}\` • **Khu vực:** **${s.plot_label}**`,
        `• **Chi phí gieo/ấp:** **${s.cost_lt.toLocaleString('vi-VN')}** ${lt} • **Chu kỳ:** **${s.growth_hours} giờ**`,
        `• **Chăm sóc:** ${s.care_window}`,
        `• **Thu hoạch dự kiến:** ${s.reward_summary}`,
        `• *Dùng \`/farm hanh_dong:plant hat_giong:${s.seed_id}\` để bắt đầu.*`,
      ].join('\n'),
      color: '#22c55e',
      image_url: `${PUBLIC_BASE_URL}/assets/${resolvePublicAssetPath(`farm/${s.seed_id}.png`)}`,
      footer: '',
    };
  }

  if (matchedExchange || qLower === 'farm_essence') {
    const ex = matchedExchange || EXCHANGE_ITEMS[0];
    const isRawEssence = qLower === 'farm_essence';
    return {
      success: true,
      category: 'exchange',
      id: isRawEssence ? 'farm_essence' : ex.exchange_id,
      name: isRawEssence ? 'Linh Quả Tiên Giới' : ex.name,
      title: `${farmEmoji('farm_essence')} ${isRawEssence ? 'VẬT PHẨM NÔNG TRẠI: Linh Quả Tiên Giới' : `ĐỔI QUÀ NÔNG TRẠI: ${ex.name}`}`,
      description: isRawEssence
        ? [
            `• **Mã UID:** \`farm_essence\``,
            `• **Nguồn kiếm:** Thu hoạch từ nông trại thời gian thực \`/farm\`.`,
            `• **Công dụng:** Đổi lấy Linh Thạch, Đá Khắc Ấn, Tinh Thạch, Vé Gacha, Thẻ Tẩy Tủy Tháp, mở ô canh tác thứ 5–8 tại \`/exchange\` hoặc luyện Tinh Hoa Đan tại \`/luyendan\`.`,
          ].join('\n')
        : [
            `• **Mã UID:** \`${ex.exchange_id}\``,
            `• **Chi phí quy đổi:** **${ex.cost_essence.toLocaleString('vi-VN')}** ${farmEmoji('farm_essence')} **Linh Quả Tiên Giới**`,
            `• **Chi tiết:** ${ex.description}`,
            `• *Dùng \`/exchange ma_qua:${ex.exchange_id}\` để quy đổi.*`,
          ].join('\n'),
      color: '#f59e0b',
      image_url: `${PUBLIC_BASE_URL}/assets/${resolvePublicAssetPath('farm/farm_essence.png')}`,
      footer: '',
    };
  }

  if (matchedBg) {
    const b = matchedBg;
    const isHnBg = Boolean(b.is_hon_nguyen_exclusive);
    const bgBuff = getCosmeticBuffByRarity(b.rarity_key, b.price > 0 || isHnBg || b.source === 'uocnguyen_shop');
    return {
      success: true,
      category: 'background',
      id: b.bg_id,
      name: b.name,
      title: `${em('frame_unlock_token')} ẢNH NỀN: ${b.name}`,
      description: [
        `• **Mã UID:** \`${b.bg_id}\` • ${tierEmoji(b.rarity_key)} **${b.rarity}**`,
        (b.price > 0 || isHnBg || b.source === 'uocnguyen_shop')
          ? `• **Buff khi trang bị:** **+${bgBuff.expPct}% EXP & +${bgBuff.ltPct}% Linh Thạch** *(Áp dụng cho /daily, /job, /explorer & Tháp; cộng dồn với Viền Avatar)*`
          : '• **Buff khi trang bị:** Không có (Mặc định)',
        b.price > 0
          ? `• **Giá bán (\`/shop\`):** **${b.price.toLocaleString('vi-VN')}** ${lt}`
          : `• **Nguồn:** ${b.unlock_desc || 'Mở khóa mặc định.'}`,
        `• **Cách dùng:** \`/equip loai:background ma_id:${b.bg_id}\``,
      ].join('\n'),
      color: '#ec4899',
      image_url: b.available === false ? '' : `${PUBLIC_BASE_URL}/assets/${resolvePublicAssetPath(b.file)}`,
      footer: '',
    };
  }

  if (matchedFrame) {
    const f = matchedFrame;
    const isHn = Boolean(f.is_hon_nguyen_exclusive);
    const isBond = Boolean(f.is_bond_exclusive);
    const isMerchant = Boolean(f.is_merchant_exclusive);
    const customExpPct = Number(f.exp_bonus_pct || 0);
    const customLtPct = Number(f.lt_bonus_pct || 0);
    const hasCustomBonus = customExpPct > 0 || customLtPct > 0;
    const isPaidFrame = Number(f.price || 0) > 0 || Number(f.price_tt || 0) > 0 || f.source === 'special_shop' || f.source === 'uocnguyen_shop';
    const frBuff = getCosmeticBuffByRarity(f.rarity_key, isPaidFrame || isMerchant);
    const tierIconKey = (isHn || f.rarity_key === 'hon_nguyen') ? 'hon_nguyen' : isBond ? 'supreme' : f.rarity_key;
    return {
      success: true,
      category: 'frame',
      id: f.frame_id,
      name: f.name,
      title: `${em('frame_unlock_token')} KHUNG VIỀN: ${f.name}`,
      description: [
        `• **Mã UID:** \`${f.frame_id}\` • ${tierEmoji(tierIconKey)} **${f.rarity}**`,
        (isHn || isBond)
          ? `• **Buff khi trang bị:** **${f.buff_desc || '+50% LT (Điểm danh & Nghề) • +50% EXP (Chat & Voice)'}**`
          : hasCustomBonus
            ? `• **Buff khi trang bị:** **+${customExpPct}% EXP Chat/Voice & +${customLtPct}% LT /daily + /job**`
            : (isPaidFrame || isMerchant)
              ? `• **Buff khi trang bị:** **+${frBuff.expPct}% EXP & +${frBuff.ltPct}% Linh Thạch** *(Áp dụng cho /daily, /job, /explorer & Tháp; cộng dồn với Ảnh Nền)*`
              : '• **Buff khi trang bị:** Không có (Mặc định)',
        (isHn || isBond || isMerchant)
          ? `• **Điều kiện mở khóa:** ${f.unlock_desc || 'Tiến hóa Chân Thần & đạt Thiện Cảm Bậc 10/10 ở `/pet`.'}`
          : hasCustomBonus
            ? `• **Điều kiện mở khóa:** ${f.unlock_desc || (f.frame_id === 'frame_van_thu_chi_ton' ? 'Chinh phục Tầng 300 Tam Thú Thần Tháp' : 'Mở khóa thành tựu đặc biệt.')}`
            : (Number(f.price_tt || 0) > 0 || f.source === 'special_shop')
              ? `• **Giá bán (\`/shop_dacbiet\`):** **${Number(f.price_tt || 0)} TT** ${em('red_gold_crystal')}`
              : (Number(f.price || 0) > 0 ? `• **Giá bán (\`/shop\`):** **${f.price.toLocaleString('vi-VN')}** ${lt}` : '• **Nguồn:** Mở khóa mặc định.'),
        `• **Mô tả:** ${f.description}`,
        `• **Cách dùng:** \`/equip loai:frame ma_id:${f.frame_id}\``,
      ].join('\n'),
      color: (isHn || f.rarity_key === 'hon_nguyen') ? '#ec4899' : isBond ? '#f43f5e' : isMerchant ? '#f59e0b' : '#a855f7',
      image_url: isMerchant
        ? `${PUBLIC_BASE_URL}/assets/${resolvePublicAssetPath(f.image_path || `quanli/frames/${f.frame_id}.png`)}`
        : (isHn || isBond || isPaidFrame || hasCustomBonus) ? `${PUBLIC_BASE_URL}/api/shop/frame-preview/${f.frame_id}.png?v=1.8c` : '',
      footer: '',
    };
  }

  if (matchedStone) {
    const st = matchedStone;
    const tier = STONE_TIER_BY_KEY[st.tier_key];
    return {
      success: true,
      category: 'stone',
      id: st.stone_id,
      name: st.name,
      title: `${tierEmoji(st.tier_key === 'supreme' ? 'mythic' : st.tier_key)} NGUYÊN THẠCH: ${st.name}`,
      description: [
        `• **Mã UID:** \`${st.stone_id}\` • **Phân khúc:** ${tier?.name || st.tier_key}`,
        `• **Giá cắt (tính năng cũ đã ngừng hoạt động):** **${(tier?.price || 0).toLocaleString('vi-VN')}** ${lt} • **Phí đổi sạp:** **${(tier?.reroll_cost || 0).toLocaleString('vi-VN')}** ${lt}`,
        `• **Tỉ lệ nổ Cực Phẩm:** \`${((tier?.supreme_rate || 0) * 100).toFixed(2)}%\``,
        `• **Bí văn mô tả:** *${st.lore}*`,
      ].join('\n'),
      color: tier?.color || '#38bdf8',
      image_url: '',
      footer: '',
    };
  }

  if (matchedRecipe) {
    const rec = matchedRecipe;
    const reqText = [
      rec.costLt ? `**${rec.costLt.toLocaleString('vi-VN')}** ${lt}` : null,
      rec.costEssence ? `**${rec.costEssence}** ${farmEmoji('farm_essence')} Linh Quả` : null,
    ].filter(Boolean).join(' + ');
    const unlockText = rec.altFurnaceLevel
      ? `Lv.${rec.minLevel} hoặc Lò Lv.${rec.altFurnaceLevel}`
      : `Lv.${rec.minLevel}`;
    return {
      success: true,
      category: 'alchemy_recipe',
      id: rec.id,
      name: rec.name,
      title: `${em(rec.iconKey || 'su_sparkle')} ĐAN PHƯƠNG (${rec.tierLabel}): ${rec.name}`,
      description: [
        `• **Mã UID:** \`${rec.id}\` • **Mở khóa:** \`${unlockText}\``,
        `• **Nguyên liệu:** ${reqText} • **Thời gian ủ:** **${rec.durationMin} phút**`,
        `• **Thu hoạch gốc:** **${rec.minLt.toLocaleString('vi-VN')}–${rec.maxLt.toLocaleString('vi-VN')}** ${lt} • **EXP Tu Tiên:** **+${rec.exp}**`,
        `• *Dùng \`/luyendan\` để chọn đan phương và khai lò!*`,
      ].join('\n'),
      color: '#a855f7',
      image_url: `${PUBLIC_BASE_URL}/assets/${resolvePublicAssetPath(`alchemy/${rec.image}`)}`,
      footer: '',
    };
  }

  if (matchedFurnace) {
    const fn = matchedFurnace;
    return {
      success: true,
      category: 'furnace',
      id: `furnace_lv${fn.level}`,
      name: fn.name,
      title: `${em(fn.emojiKey || 'su_sparkle')} LÒ LUYỆN ĐAN LV.${fn.level}: ${fn.name}`,
      description: [
        `• **Điều kiện nâng cấp:** ${fn.upgradeCostLt > 0 ? `**${fn.upgradeCostLt.toLocaleString('vi-VN')}** ${lt} & tối thiểu **${fn.minBatches} mẻ** thành công` : 'Mặc định khi khai mở `/luyendan`'}`,
        `• **Buff Lò:** **+${fn.ltBonusPct}% LT** • **Giảm ${fn.timeReducePct}% thời gian ủ** • **Ân hạn cháy:** \`+${fn.graceMin} phút\``,
        `• **Tỉ lệ Đan Phẩm Cao:** Superior **${fn.superiorPct}%** • Đan Vân **${fn.cloudPct}%**`,
      ].join('\n'),
      color: '#f59e0b',
      image_url: `${PUBLIC_BASE_URL}/assets/${resolvePublicAssetPath(`alchemy/${fn.image}`)}`,
      footer: '',
    };
  }

  if (matchedFortune) {
    const ft = matchedFortune;
    return {
      success: true,
      category: 'fortune',
      id: ft.tier_key,
      name: ft.label,
      title: `${em('su_sparkle')} QUẺ KHÍ VẬN: ${ft.label}`,
      description: [
        `• **Mã Quẻ:** \`${ft.tier_key}\` • **Tỉ lệ rút (\`/gieoque\`):** **${ft.weight}%**`,
        `• **Hiệu ứng:** **${ft.exp_pct >= 0 ? `+${ft.exp_pct}%` : `${ft.exp_pct}%`} EXP** • **${ft.lt_pct >= 0 ? `+${ft.lt_pct}%` : `${ft.lt_pct}%`} LT** • **${ft.luck_pct >= 0 ? `+${ft.luck_pct}%` : `${ft.luck_pct}%`} Luck** *(áp dụng cho \`/roll\` trong ngày, cộng dồn với Luck Potion)*`,
      ].join('\n'),
      color: ft.color || '#38bdf8',
      image_url: '',
      footer: '',
    };
  }

  if (matchedFish) {
    const f = matchedFish;
    const groundMeta = f.ground_id ? FISHING_GROUND_BY_ID[f.ground_id] : null;
    const seasonMeta = f.season_id ? V20_SEASON_BY_ID[f.season_id] : null;
    const habitatText = groundMeta
      ? `**${groundMeta.name}** *(Hồ #${groundMeta.order} • Lv.${groundMeta.min_level}+ • Cần Bậc ${groundMeta.min_rod_tier}+)*`
      : `Đặc sản **${seasonMeta?.name || f.season_id}** *(đồng bộ mùa \`/quanli\`, câu tại mọi Ngư Trường mở khóa)*`;
    const tensionMeta = FISHING_TENSION_ACTIONS[f.preferred_tension] || FISHING_TENSION_ACTIONS.steady_reel;
    const tasteNames = (Array.isArray(f.taste_tags) ? f.taste_tags : [])
      .map((t) => SPECIES_LABELS_VI[t] || t)
      .join(', ');
    const tierKeyForIcon = f.rarity_key === 'sovereign' ? 'unique_supreme' : f.rarity_key;

    return {
      success: true,
      category: 'fish',
      id: f.fish_id,
      entity_id: f.fish_id,
      name: f.name,
      title: `${em(f.emoji_key, em('su_sparkle'))} LINH NGƯ (/cauca): ${f.name}`,
      description: [
        `• **Mã UID:** \`${f.fish_id}\` • ${tierEmoji(tierKeyForIcon)} **${f.rarity}**`,
        `• **Vùng xuất hiện:** ${habitatText}`,
        `• **Khung cân nặng:** \`${f.min_kg} – ${f.max_kg} kg\` • **Thế kéo ưa thích:** **${tensionMeta.label}**`,
        `• **Giá trị gốc:** **${f.base_lt}** ${lt} *(trần Chợ Cá 800 LT/ngày; vượt trần tự quy đổi theo mốc **${f.base_ngu_phu}** ${em('fish_token_ngu_phu', em('su_sparkle'))} **Ngư Phù**)*`,
        tasteNames ? `• **Khẩu vị Linh Thú ưa thích (\`/pet\`):** ${tasteNames}` : null,
        `• **Bể Thủy Cung:** Thả vào bể cộng **+1% EXP Chat/Voice • +1% Luck • +1% Quán Hải Sản** *(tối đa 6 ô = +6%, 0% PvP)*`,
        `• **Mô tả:** ${f.desc}`,
      ].filter(Boolean).join('\n'),
      color: f.rarity_key === 'sovereign' ? '#ec4899' : f.rarity_key === 'mythic' ? '#f59e0b' : f.rarity_key === 'epic' ? '#a855f7' : f.rarity_key === 'rare' ? '#38bdf8' : '#94a3b8',
      image_url: publicAssetUrl(f.file),
      footer: '',
    };
  }

  if (matchedRod) {
    const r = matchedRod;
    const costText = r.tier === 1
      ? 'Mặc định miễn phí khi mở `/cauca`'
      : [
          `**${r.cost_ngu_phu.toLocaleString('vi-VN')}** ${em('fish_token_ngu_phu', em('su_sparkle'))} **Ngư Phù**`,
          r.cost_boss_scales > 0 ? `**${r.cost_boss_scales} Vảy Hải Vương** *(hạ Thủy Quái Boss)*` : null,
        ].filter(Boolean).join(' + ');
    const tierKeyForIcon = r.rarity_key === 'sovereign' ? 'unique_supreme' : r.rarity_key;
    return {
      success: true,
      category: 'fishing_rod',
      id: r.rod_id,
      entity_id: r.rod_id,
      name: r.name,
      title: `${em(r.emoji_key, em('su_sparkle'))} CẦN CÂU BẬC ${r.tier}: ${r.name}`,
      description: [
        `• **Mã UID:** \`${r.rod_id}\` • **Cấp Bậc:** Bậc \`${r.tier}/6\` (${tierEmoji(tierKeyForIcon)} **${r.rarity}**)`,
        `• **Chi phí rèn nâng cấp:** ${costText}`,
        `• **Chỉ số đạo câu:** **+${r.weight_bonus_pct}% Cân Nặng** • **+${r.rare_bonus_pct}% Tỉ Lệ Cá Hiếm** • **+${r.boss_power_bonus_pct}% Trợ Lực Đấu Thủy Quái**`,
        `• **Mô tả:** ${r.desc}`,
      ].join('\n'),
      color: r.tier >= 6 ? '#ec4899' : r.tier >= 5 ? '#f59e0b' : r.tier >= 3 ? '#a855f7' : '#38bdf8',
      image_url: publicAssetUrl(r.file),
      footer: '',
    };
  }

  if (matchedBait) {
    const b = matchedBait;
    const costParts = [];
    if (b.is_free) {
      costParts.push(`Miễn phí **${b.daily_free_casts} lượt/ngày**`);
    } else {
      if (b.cost_ngu_phu > 0) costParts.push(`**${b.cost_ngu_phu}** ${em('fish_token_ngu_phu', em('su_sparkle'))} **Ngư Phù**`);
      if (b.cost_farm_essence > 0) costParts.push(`hoặc **${b.cost_farm_essence}** ${farmEmoji('farm_essence')} **Linh Quả**`);
    }
    return {
      success: true,
      category: 'fishing_bait',
      id: b.bait_id,
      entity_id: b.bait_id,
      name: b.name,
      title: `${em(b.emoji_key, em('su_sparkle'))} MỒI CÂU (/cauca): ${b.name}`,
      description: [
        `• **Mã UID:** \`${b.bait_id}\` • ${tierEmoji(b.rarity_key)} **${b.rarity}**`,
        `• **Chi phí đổi (\`/cauca\`):** ${costParts.join(' ')}${b.daily_buy_limit > 0 ? ` *(tối đa **${b.daily_buy_limit}/ngày**)*` : ''}`,
        `• **Hiệu ứng câu:** **+${b.rare_bonus_pct}% Cá Hiếm** • **+${b.weight_bonus_pct}% Cân Nặng**${b.boss_chance_max > 0 ? ` • **Gọi Thủy Quái ${Math.round(b.boss_chance_min * 100)}–${Math.round(b.boss_chance_max * 100)}%**` : ''}`,
        `• **Mô tả:** ${b.desc}`,
      ].join('\n'),
      color: b.rarity_key === 'mythic' ? '#ef4444' : b.rarity_key === 'epic' ? '#a855f7' : '#22c55e',
      image_url: publicAssetUrl(b.file),
      footer: '',
    };
  }

  if (matchedSeaBoss) {
    const sb = matchedSeaBoss;
    const groundMeta = FISHING_GROUND_BY_ID[sb.ground_id];
    const goldenFish = FISH_CATALOG.find((f) => f.fish_id === sb.golden_fish_id);
    return {
      success: true,
      category: 'sea_boss',
      id: sb.boss_id,
      entity_id: sb.boss_id,
      name: sb.name,
      title: `${em('su_crossed_swords', em('su_sparkle'))} THỦY QUÁI HẢI VƯƠNG #${sb.order}: ${sb.name}`,
      description: [
        `• **Mã UID:** \`${sb.boss_id}\` • **Hệ:** ${elementEmoji(sb.element)} **${sb.element}**`,
        `• **Ngư Trường xuất hiện:** **${groundMeta?.name || sb.ground_id}** *(Lv.${groundMeta?.min_level || 20}+ • Cần Bậc ${groundMeta?.min_rod_tier || 1}+)*`,
        `• **Lực Chiến Ước Tính:** **~${sb.power_score.toLocaleString('vi-VN')}** *(Tuyệt kỹ HAX: **${sb.hax_skill}** — thua không bao giờ chết hay trọng thương Pet!)*`,
        `• **Chiến lợi phẩm thuần phục:** **+${sb.scale_drop} Vảy Hải Vương** *(rèn Cần Bậc 6)* + Cá Hoàng Kim **${goldenFish?.name || sb.golden_fish_id}** + **+${sb.ngu_phu_bonus} Ngư Phù**`,
        `• **Rớt Cực Hiếm:** **${(sb.reset_card_chance * 100).toFixed(1)}%** ${em('unique_forge_reset_card')} **Thẻ Tẩy Trần Dung Luyện** • **${(sb.frame_chance * 100).toFixed(1)}%** Khung Avatar **Khung Hải Vương Thùy Điếu** *(+12% EXP & +12% LT)*`,
        `• **Mô tả:** ${sb.desc}`,
      ].join('\n'),
      color: '#ec4899',
      image_url: publicAssetUrl(sb.file),
      footer: '',
    };
  }

  if (matchedDongPhu) {
    const ch = matchedDongPhu;
    const elemText = ch.elements.map((el) => `${elementEmoji(el)} **${el}**`).join(' • ');
    return {
      success: true,
      category: 'dong_phu_chamber',
      id: ch.chamber_id,
      entity_id: ch.chamber_id,
      name: ch.name,
      title: `${em(ch.emoji_key)} ĐỘNG PHỦ TIÊN KHÍ #${ch.order}: ${ch.name}`,
      description: [
        `• **Mã UID:** \`${ch.chamber_id}\` • **Phân nhóm:** **${ch.groupLabel}**`,
        `• **Nguyên tố cộng hưởng:** ${elemText} *(Thuận Hệ: **+10% LT** & **-15% tốc độ Trọc Khí**)*`,
        `• **Sản lượng Linh Thạch gốc:** **${ch.rateFirst8h} LT/giờ** *(0–8h đầu)* → **${ch.rateAfter8h} LT/giờ** *(sau 8h bế quan)*`,
        `• **Đặc sản rơi mỗi 2h (80p khi Kỳ Ngộ Linh Triều):** ${ch.specialtySummary}`,
        `• **Chi phí thuê (\`/dongphu\`):** **${DONG_PHU_CONSTANTS.RENT_PRICE_LT.toLocaleString('vi-VN')}** ${lt} / 7 ngày *(cộng dồn tối đa ${DONG_PHU_CONSTANTS.MAX_RENT_ACCUMULATED_DAYS} ngày • Đổi phòng **${DONG_PHU_CONSTANTS.SWITCH_FEE_LT.toLocaleString('vi-VN')}** ${lt})*`,
        `• **Mô tả:** ${ch.description}`,
      ].join('\n'),
      color: ch.group === 'long' ? '#a855f7' : '#10b981',
      image_url: publicAssetUrl(ch.file),
      footer: '',
    };
  }

  if (matchedAuLinh) {
    const sp = matchedAuLinh;
    return {
      success: true,
      category: 'au_linh_codex',
      id: sp.species_id,
      entity_id: sp.species_id,
      name: sp.name,
      title: `${em(sp.emoji_key)} ẤU LINH ĐỒ GIÁM #${sp.order}: ${sp.name}`,
      description: [
        `• **Mã UID:** \`${sp.species_id}\` • **Nguyên tố:** ${elementEmoji(sp.element)} **${sp.element}**`,
        `• **Cộng hưởng vĩnh viễn (\`/dongphu\`):** **+0.5% tốc độ Linh Thạch Động Phủ** *(tối đa +5.0% khi sưu tầm đủ 10+ loài)*`,
        `• **Nguồn sưu tầm:** Ấp nở Trứng Ấu Linh (5/5 tiến độ thắng) tại \`/thutrieu\`.`,
        `• **Mô tả:** ${sp.description}`,
      ].join('\n'),
      color: '#38bdf8',
      image_url: publicAssetUrl(sp.file),
      footer: '',
    };
  }

  return {
    success: false,
    status: 404,
    error: 'INFO_NOT_FOUND',
    title: `${em('su_wiki_scroll')} Không tìm thấy dữ liệu`,
    description: `Không tìm thấy Linh Thú, Pháp Bảo, Linh Vực, Role hay Vật Phẩm nào khớp \`${raw}\`.\n• Hãy thử nhập đúng UID trong \`/inv\`, \`/phapbao\`, \`/linhthu\`, \`/linhvuc\` hoặc một phần tên (VD: \`Thái Cổ\`, \`weapon_epic_4\`, \`domain_epic_1\`, \`tower_reset_card\`).`,
    color: '#f43f5e',
    image_url: '',
    footer: '',
  };
}

/**
 * Tra cứu `/info` kèm kiểm tra chủ sở hữu Độc Nhất live từ Supabase
 * để tự động bust cache ảnh Discord CDN (&own=none hoặc &own=<userId>) ngay khi xóa/chuyển chủ trên Admin Tool.
 */
export async function lookupInfoWithLiveOwner(rawQuery, options = {}) {
  const res = lookupInfo(rawQuery, options);
  if (!res?.success) return res;

  if (res.category === 'pet') {
    const pet = PET_BY_TYPE[res.id];
    if (pet?.is_unique || pet?.is_exclusive_fuyumi) {
      const owner = await resolveMythicPetOwner(pet.pet_type);
      const ownerText = owner
        ? `• ${tierEmoji(owner.is_hon_nguyen ? 'hon_nguyen' : 'unique_supreme')} **Chủ sở hữu (Độc Nhất):** **${owner.username}** (<@${owner.user_id}>)${owner.is_hon_nguyen ? ' • *Đã Đột Phá Hồn Nguyên*' : owner.is_evolved ? ' • *Đã Tiến Hóa Chân Thần*' : ''}`
        : `• ${tierEmoji('unique_supreme')} **Chủ sở hữu (Độc Nhất):** Chưa có chủ sở hữu *(vô chủ)*`;
      const updatedForms = {};
      for (const [fk, fv] of Object.entries(res.forms || {})) {
        updatedForms[fk] = {
          ...fv,
          image_url: appendUniqueCacheParams(fv.image_url, { owner, kind: 'pet', id: pet.pet_type }),
          description: pet.is_exclusive_fuyumi ? fv.description : `${fv.description}\n${ownerText}`,
        };
      }
      const nextUrl = appendUniqueCacheParams(res.image_url, { owner, kind: 'pet', id: pet.pet_type });
      if (options.prewarm !== false && !pet.is_exclusive_fuyumi) {
        const formKeys = Object.keys(updatedForms);
        for (const fk of formKeys) {
          void getWikiPetDetail(pet.pet_type, { form: fk, preloadedOwner: owner })
            .then((d) => (d?.success && d.data ? getCachedUniquePetCard(d.data, 'webp') : null))
            .catch(() => {});
        }
      }
      return {
        ...res,
        current_owner: owner,
        owner_label: owner ? owner.username : 'Chưa có chủ sở hữu',
        image_url: nextUrl,
        description: pet.is_exclusive_fuyumi ? res.description : `${res.description}\n${ownerText}`,
        forms: updatedForms,
      };
    }
    return res;
  }

  if (res.category === 'equipment') {
    const item = EQUIPMENT_BY_ID[res.id];
    if (item?.is_unique) {
      const owner = await resolveMythicItemOwner(item.item_id);
      const ownerText = owner
        ? `• ${tierEmoji('supreme')} **Chủ sở hữu (Độc Nhất):** **${owner.username}** (<@${owner.user_id}>)${owner.is_evolved ? ' • *Đã Tiến Hóa Chân Thần*' : ''}`
        : `• ${tierEmoji('supreme')} **Chủ sở hữu (Độc Nhất):** Chưa có chủ sở hữu *(vô chủ)*`;
      const updatedForms = {};
      for (const [fk, fv] of Object.entries(res.forms || {})) {
        updatedForms[fk] = {
          ...fv,
          image_url: appendUniqueCacheParams(fv.image_url, { owner, kind: 'item', id: item.item_id }),
          description: `${fv.description}\n${ownerText}`,
        };
      }
      const nextUrl = appendUniqueCacheParams(res.image_url, { owner, kind: 'item', id: item.item_id });
      if (options.prewarm !== false) {
        const formKeys = Object.keys(updatedForms);
        for (const fk of formKeys) {
          void getWikiItemDetail(item.item_id, { form: fk, preloadedOwner: owner })
            .then((d) => (d?.success && d.data ? getCachedUniqueItemCard(d.data, 'webp') : null))
            .catch(() => {});
        }
      }
      return {
        ...res,
        current_owner: owner,
        owner_label: owner ? owner.username : 'Chưa có chủ sở hữu',
        image_url: nextUrl,
        description: `${res.description}\n${ownerText}`,
        forms: updatedForms,
      };
    }
    return res;
  }

  if (res.category === 'domain' || res.category === 'sense' || res.category === 'realm') {
    const pool = res.category === 'domain'
      ? DOMAIN_CATALOG
      : res.category === 'sense'
        ? DIVINE_SENSE_CATALOG
        : DIVINE_REALM_CATALOG;
    const entity = pool.find((x) => (x.domain_id || x.sense_id || x.realm_id) === res.id);
    if (entity?.is_unique && !entity?.is_exclusive_fuyumi) {
      const owner = await resolveMythicDomainOwner(res.category, res.id);
      const ownerText = owner
        ? `• ${tierEmoji('supreme')} **Chủ sở hữu (Độc Nhất):** **${owner.username}** (<@${owner.user_id}>)`
        : `• ${tierEmoji('supreme')} **Chủ sở hữu (Độc Nhất):** Chưa có chủ sở hữu *(vô chủ)*`;
      return {
        ...res,
        current_owner: owner,
        owner_label: owner ? owner.username : 'Chưa có chủ sở hữu',
        description: `${res.description}\n${ownerText}`,
      };
    }
  }

  return res;
}
