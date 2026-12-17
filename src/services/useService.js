import { supabase as _supabase } from '../config/supabase.js';
let supabase = _supabase;
export function __setSupabaseMockForUse(mockClient) {
  supabase = mockClient === undefined ? _supabase : mockClient;
}
import {
  SHOP_CONSUMABLE_BY_ID,
  ALL_CONSUMABLE_BY_ID,
  CHITON_ROLES,
  MAX_ROLE_ACCUMULATED_DAYS,
  computeRoleDurationWithCap,
} from '../data/catalog.js';
import { buildV17SpecialConsumables } from '../data/v17ExpansionCatalog.js';
import { V19_CDN_BASE } from '../data/v19DungeonCatalog.js';
import { openMythicSelectorCard, openUniqueSelectorCard } from './specialShopService.js';
import { usePetBondCard } from './petBondService.js';
import { equipTarget, invalidateInventoryCache } from './inventoryService.js';
import { sanitizeUserId, ROLE_PERKS_MAP, sanitizeRolePerkForDb } from './profileService.js';
import { resetTowerAttempts } from './questService.js';
import { resetTeamTowerAttempts } from './teamTowerService.js';
import { useDungeonResetCard } from './dungeonService.js';
import { useTournamentResetCard } from './tournamentService.js';
import { useUniqueForgeResetCard } from './uniqueForgeService.js';
import { activateQuanliSeaSupplyBox, settleActivePetShoppingAndDiscontent } from './quanliService.js';
import { reduceUserVeinFatiguePct } from './spiritVeinService.js';
import { DONG_PHU_POTION_BY_ID } from '../data/v26DongPhuCatalog.js';
import { useDongPhuPotion } from './dongPhuService.js';
import { makeWishOffering } from './wishTreeService.js';
import { getVnDateKey } from './luckAndFortuneService.js';
import { em, uiEm, roleIconEmoji, roleTierEmoji, LEGACY_TO_UID_ALIAS } from '../config/emojiHelper.js';
import { withGlobalUserLock, parsePositiveSafeInt } from '../utils/userMutex.js';
import { adjustInventoryQtyAtomic, adjustUserLinhThachAtomic } from '../utils/atomicLedger.js';

export const USABLE_ITEM_IDS = new Set([
  'unique_selector_card',
  'mythic_selector_card',
  'unique_forge_reset_card',
  'pet_bond_card',
  'farm_auto_card',
  'farm_growth_med',
  'farm_yield_starch',
  'abs_enchant_charm',
  'potion_luck_minor',
  'potion_luck_major',
  'potion_luck_supreme',
  'potion_dp_calm_minor',
  'potion_dp_calm_major',
  'potion_dp_nirvana',
  'potion_dp_slow_aura',
  'potion_dp_meridian_shield',
  'potion_dp_overdrive',
  'title_rename_card',
  'tower_reset_card',
  'team_tower_reset_card',
  'dungeon_reset_card',
  'tournament_reset_card',
  'dish_tien_ngu_supply_box',
  'dish_linh_ngu_sashimi',
  'dish_tuyet_lien_hai_sam',
  'item_ngu_linh_chau',
  'supreme_role_box_30d',
  'wish_silk_ribbon',
]);

const BATCH_USABLE_ITEM_IDS = new Set([
  'unique_selector_card',
  'mythic_selector_card',
  'pet_bond_card',
]);

export async function getUseHub(userId) {
  const uid = sanitizeUserId(userId);
  if (!uid) {
    return {
      success: false,
      status: 400,
      error: 'INVALID_USER_ID',
      message: 'ID người dùng không hợp lệ.',
      image_url: '',
      has_image: 'false',
    };
  }
  if (!supabase) {
    return {
      success: false,
      status: 503,
      error: 'DB_UNAVAILABLE',
      message: 'Supabase chưa sẵn sàng.',
      image_url: '',
      has_image: 'false',
    };
  }
  const { data: inv, error: invErr } = await supabase
    .from('user_inventory')
    .select('item_id, quantity')
    .eq('user_id', uid)
    .gt('quantity', 0);
  if (invErr) {
    console.error('[UseService] user_inventory query failed:', invErr);
    return {
      success: false,
      status: 500,
      error: 'INVENTORY_FETCH_FAILED',
      message: 'Không thể tải túi vật phẩm tiêu hao lúc này, vui lòng thử lại sau ít giây.',
      image_url: '',
      has_image: 'false',
    };
  }

  const specialById = Object.fromEntries(buildV17SpecialConsumables().map((c) => [c.item_id, c]));
  const usable = (inv || []).filter((r) => USABLE_ITEM_IDS.has(r.item_id) || r.item_id.startsWith('potion_luck_'));
  const lines = usable.map((r) => {
    const meta = ALL_CONSUMABLE_BY_ID[r.item_id] || SHOP_CONSUMABLE_BY_ID[r.item_id] || specialById[r.item_id] || {};
    return `• ${meta.icon || em(r.item_id)} **${meta.name || r.item_id}** (\`${r.item_id}\`) — \`x${r.quantity}\``;
  });

  return {
    success: true,
    items: usable,
    title: `${em('unique_selector_card', em('su_chest'))} Túi Vật Phẩm Tiêu Hao (/use)`,
    description:
      (lines.length > 0
        ? `**Vật phẩm có thể sử dụng ngay:**\n${lines.join('\n')}`
        : `${uiEm('ui_info')} Bạn chưa có vật phẩm tiêu hao nào khả dụng trong túi.`) +
      `\n\n• **Cách dùng:** \`/use vat_pham:<item_id> [so_luong] [nhom]\`\n• *Lưu ý:* \`/equip\` vẫn hoạt động bình thường cho đan dược & thẻ cũ.`,
    image_url: `${V19_CDN_BASE}/banner_use_vault.webp`,
  };
}

function foldUseText(raw) {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .trim();
}

export function normalizeUseItemId(raw) {
  if (raw === null || raw === undefined || (typeof raw !== 'string' && typeof raw !== 'number')) return '';
  let cleaned = String(raw).replace(/`/g, '').trim();
  if (!cleaned || /^\{[^{}"]+\}$/.test(cleaned)) return '';
  const emojiTagMatch = cleaned.match(/^<a?:([a-zA-Z0-9_]+):\d+>$/);
  if (emojiTagMatch) {
    const rawEmojiKey = emojiTagMatch[1].toLowerCase();
    cleaned = LEGACY_TO_UID_ALIAS[rawEmojiKey] || rawEmojiKey;
  }
  const folded = foldUseText(cleaned);
  if (!folded) return '';
  if (folded === 'pet_bond_card' || folded.includes('the thien cam')) return 'pet_bond_card';
  if (folded === 'unique_selector_card' || folded.includes('the trieu hoi doc nhat')) return 'unique_selector_card';
  if (folded === 'mythic_selector_card' || folded.includes('the chon than thoai')) return 'mythic_selector_card';
  if (folded === 'unique_forge_reset_card' || folded.includes('the tay tran dung luyen') || folded.includes('tay tran dung luyen')) return 'unique_forge_reset_card';
  if (
    folded === 'team_tower_reset_card'
    || folded.includes('the tay tuy tam thu')
    || folded.includes('tay tuy tam thu')
    || folded.includes('the reset thap 3v3')
    || folded.includes('reset thap 3v3')
    || folded.includes('reset team tower')
  ) return 'team_tower_reset_card';
  if (
    folded === 'dungeon_reset_card'
    || folded.includes('the khai mo bi canh')
    || folded.includes('khai mo bi canh')
    || folded.includes('the reset dungeon')
    || folded.includes('reset dungeon')
    || folded.includes('reset bi canh')
  ) return 'dungeon_reset_card';
  if (
    folded === 'tournament_reset_card'
    || folded.includes('the chieu chien van gioi')
    || folded.includes('chieu chien van gioi')
    || folded.includes('the khieu chien van gioi')
    || folded.includes('khieu chien van gioi')
    || folded.includes('the reset tournament')
    || folded.includes('reset tournament')
    || folded.includes('reset dau truong')
  ) return 'tournament_reset_card';
  if (folded === 'dish_tien_ngu_supply_box' || folded.includes('hop tiep te tien ngu')) return 'dish_tien_ngu_supply_box';
  if (folded === 'dish_linh_ngu_sashimi' || folded.includes('sashimi linh ngu')) return 'dish_linh_ngu_sashimi';
  if (folded === 'dish_hoang_kim_ca_nuong' || folded.includes('ca nuong hoang kim')) return 'dish_hoang_kim_ca_nuong';
  if (folded === 'dish_tuyet_lien_hai_sam' || folded.includes('canh hai sam') || folded.includes('tuyet lien hai sam')) return 'dish_tuyet_lien_hai_sam';
  if (folded === 'item_ngu_linh_chau' || folded.includes('ngu linh chau')) return 'item_ngu_linh_chau';
  if (folded === 'supreme_role_box_30d' || folded.includes('hop role chi ton')) return 'supreme_role_box_30d';
  if (folded === 'wish_silk_ribbon' || folded.includes('dai lua cau phuc')) return 'wish_silk_ribbon';
  if (folded === 'potion_dp_calm_minor' || folded.includes('thanh tam tan')) return 'potion_dp_calm_minor';
  if (folded === 'potion_dp_calm_major' || folded.includes('tinh the ngoc lo')) return 'potion_dp_calm_major';
  if (folded === 'potion_dp_nirvana' || folded.includes('cuu chuyen dinh than dan')) return 'potion_dp_nirvana';
  if (folded === 'potion_dp_slow_aura' || folded.includes('quy nguyen bao dich')) return 'potion_dp_slow_aura';
  if (folded === 'potion_dp_meridian_shield' || folded.includes('ho mach linh dich')) return 'potion_dp_meridian_shield';
  if (folded === 'potion_dp_overdrive' || folded.includes('tu linh bao khi dan')) return 'potion_dp_overdrive';
  return cleaned.toLowerCase();
}

async function useLinhNguSashimi(uid, opts = {}) {
  if (!supabase) {
    return {
      success: false,
      status: 503,
      error: 'DB_UNAVAILABLE',
      message: 'Supabase chưa sẵn sàng.',
    };
  }
  const now = opts.now instanceof Date ? opts.now : new Date();
  const todayKey = getVnDateKey(now);
  const nowIso = now.toISOString();

  return withGlobalUserLock(uid, async () => {
    if (supabase === _supabase) {
      try {
        await settleActivePetShoppingAndDiscontent(uid, { now, skipLock: true });
      } catch {}
    }

    const [{ data: fp }, { data: activePet }] = await Promise.all([
      supabase.from('user_fishing_profiles').select('user_id, sashimi_used_date').eq('user_id', uid).maybeSingle(),
      supabase
        .from('user_pets')
        .select('pet_id, pet_name, pet_type, discontent')
        .eq('user_id', uid)
        .eq('is_active', true)
        .order('pet_id', { ascending: true })
        .limit(1)
        .maybeSingle(),
    ]);

    if (fp?.sashimi_used_date === todayKey) {
      return {
        success: false,
        status: 200,
        error: 'SASHIMI_DAILY_LIMIT',
        sashimi_used_date: todayKey,
        message: `${em('dish_linh_ngu_sashimi')} Hôm nay bạn đã cho Linh Thú thưởng thức **Đĩa Sashimi Linh Ngư** rồi *(giới hạn 1 đĩa/ngày, đặt lại lúc \`00:00 UTC+7\`)*!`,
      };
    }

    if (!activePet) {
      return {
        success: false,
        status: 200,
        error: 'NO_ACTIVE_PET',
        message: 'Bạn chưa chọn Linh Thú Chính xuất trận để thưởng thức Sashimi!',
      };
    }

    const curDiscontent = Math.min(100, Math.max(0, Number(activePet.discontent || 0)));
    if (curDiscontent <= 0) {
      return {
        success: false,
        status: 200,
        error: 'PET_ALREADY_HAPPY',
        discontent: 0,
        message: `${em('dish_linh_ngu_sashimi')} Linh Thú chính **${activePet.pet_name}** hiện đang rất vui vẻ (\`0%\` Độ Khó Chịu), chưa cần dùng Sashimi Linh Ngư!`,
      };
    }

    const invRes = await adjustInventoryQtyAtomic(uid, 'dish_linh_ngu_sashimi', 'consumable', -1, null, { client: supabase });
    if (!invRes.ok) {
      return {
        success: false,
        status: 200,
        error: 'NO_SASHIMI_IN_INVENTORY',
        message: `Bạn chưa có ${em('dish_linh_ngu_sashimi')} **Đĩa Sashimi Linh Ngư** trong túi! Hãy chế biến tại Tiên Trù \`/cauca\`.`,
      };
    }

    const nextDiscontent = Math.max(0, curDiscontent - 20);
    const reduced = curDiscontent - nextDiscontent;

    const { error: petErr } = await supabase
      .from('user_pets')
      .update({ discontent: nextDiscontent })
      .eq('pet_id', activePet.pet_id);
    if (petErr) {
      await adjustInventoryQtyAtomic(uid, 'dish_linh_ngu_sashimi', 'consumable', 1, null, { client: supabase }).catch(() => {});
      return {
        success: false,
        status: 500,
        error: 'PET_UPDATE_FAILED',
        message: 'Không thể cập nhật Độ Khó Chịu của Linh Thú lúc này.',
      };
    }

    const { error: fpErr } = fp?.user_id
      ? await supabase
          .from('user_fishing_profiles')
          .update({ sashimi_used_date: todayKey, updated_at: nowIso })
          .eq('user_id', uid)
      : await supabase
          .from('user_fishing_profiles')
          .upsert(
            {
              user_id: uid,
              rod_tier: 1,
              selected_ground_id: 'ground_1',
              selected_bait_id: 'bait_linh_thao',
              ngu_phu: 0,
              sea_boss_scales: 0,
              fish_bag_json: {},
              active_traps_json: [],
              aquarium_slots_json: [],
              sashimi_used_date: todayKey,
              updated_at: nowIso,
            },
            { onConflict: 'user_id' },
          );
    if (fpErr) {
      try {
        await supabase.from('user_pets').update({ discontent: curDiscontent }).eq('pet_id', activePet.pet_id);
      } catch {}
      await adjustInventoryQtyAtomic(uid, 'dish_linh_ngu_sashimi', 'consumable', 1, null, { client: supabase }).catch(() => {});
      return {
        success: false,
        status: 500,
        error: 'FISHING_PROFILE_UPDATE_FAILED',
        message: 'Không thể ghi nhận lượt dùng Sashimi hôm nay.',
      };
    }

    invalidateInventoryCache(uid);
    const msg = [
      `${em('dish_linh_ngu_sashimi', em('su_sparkle'))} **THƯỞNG THỨC ĐĨA SASHIMI LINH NGƯ!**`,
      `• **Linh Thú Chính:** **${activePet.pet_name}** vô cùng thích thú trước lát cá tươi mát lành!`,
      `• **Độ Khó Chịu:** \`${curDiscontent}%\` -> **\`${nextDiscontent}%\`** *(Giảm **-${reduced}%** • Đã dùng \`1/1\` lượt hôm nay)*`,
    ].join('\n');

    return {
      success: true,
      status: 200,
      item_id: 'dish_linh_ngu_sashimi',
      pet_id: activePet.pet_id,
      prev_discontent: curDiscontent,
      new_discontent: nextDiscontent,
      reduced_discontent: reduced,
      sashimi_used_date: todayKey,
      title: `${em('dish_linh_ngu_sashimi', em('su_sparkle'))} MỸ THỰC TIÊN TRÙ — SASHIMI LINH NGƯ`,
      description: msg,
      message: msg,
    };
  });
}

async function useTuyetLienHaiSam(uid, opts = {}) {
  if (!supabase) {
    return {
      success: false,
      status: 503,
      error: 'DB_UNAVAILABLE',
      message: 'Supabase chưa sẵn sàng.',
    };
  }
  return withGlobalUserLock(uid, async () => {
    const invRes = await adjustInventoryQtyAtomic(uid, 'dish_tuyet_lien_hai_sam', 'consumable', -1, null, { client: supabase });
    if (!invRes.ok) {
      return {
        success: false,
        status: 200,
        error: 'NO_SOUP_IN_INVENTORY',
        message: `Bạn chưa có ${em('dish_tuyet_lien_hai_sam')} **Canh Hải Sâm Tuyết Liên** trong túi! Hãy chế biến tại Tiên Trù \`/cauca\`.`,
      };
    }

    const veinRes = await reduceUserVeinFatiguePct(uid, 20, { ...opts, skipLock: true });
    if (!veinRes?.success) {
      await adjustInventoryQtyAtomic(uid, 'dish_tuyet_lien_hai_sam', 'consumable', 1, null, { client: supabase }).catch(() => {});
      return veinRes || {
        success: false,
        status: 200,
        error: 'FATIGUE_REDUCE_FAILED',
        message: 'Không thể dùng Canh Hải Sâm Tuyết Liên lúc này.',
      };
    }

    invalidateInventoryCache(uid);
    return {
      ...veinRes,
      item_id: 'dish_tuyet_lien_hai_sam',
    };
  });
}

async function useNguLinhChau(uid) {
  if (!supabase) {
    return {
      success: false,
      status: 503,
      error: 'DB_UNAVAILABLE',
      message: 'Supabase chưa sẵn sàng.',
    };
  }
  return withGlobalUserLock(uid, async () => {
    const { data: uRow, error: uErr } = await supabase
      .from('users')
      .select('user_id, alchemy_fish_pearl_active')
      .eq('user_id', uid)
      .maybeSingle();
    if (uErr || !uRow) {
      return {
        success: false,
        status: 200,
        error: 'USER_NOT_FOUND',
        message: 'Không tìm thấy hồ sơ tu sĩ.',
      };
    }

    if (uRow.alchemy_fish_pearl_active === true) {
      return {
        success: false,
        status: 200,
        error: 'FISH_PEARL_ALREADY_ACTIVE',
        alchemy_fish_pearl_active: true,
        message: `${em('item_ngu_linh_chau')} Bạn đã kích hoạt sẵn **Ngư Linh Châu** cho mẻ thu đan \`/luyendan\` tiếp theo rồi! Hãy thu hoạch mẻ đan đó trước khi nạp viên mới.`,
      };
    }

    const invRes = await adjustInventoryQtyAtomic(uid, 'item_ngu_linh_chau', 'consumable', -1, null, { client: supabase });
    if (!invRes.ok) {
      return {
        success: false,
        status: 200,
        error: 'NO_FISH_PEARL_IN_INVENTORY',
        message: `Bạn chưa có ${em('item_ngu_linh_chau')} **Ngư Linh Châu** trong túi! Hãy chế biến từ cá Thần Thoại / Vương Giả tại Tiên Trù \`/cauca\`.`,
      };
    }

    const { error: updErr } = await supabase
      .from('users')
      .update({ alchemy_fish_pearl_active: true, updated_at: new Date().toISOString() })
      .eq('user_id', uid);
    if (updErr) {
      await adjustInventoryQtyAtomic(uid, 'item_ngu_linh_chau', 'consumable', 1, null, { client: supabase }).catch(() => {});
      return {
        success: false,
        status: 500,
        error: 'FISH_PEARL_ACTIVATE_FAILED',
        message: 'Không thể kích hoạt Ngư Linh Châu lúc này.',
      };
    }

    invalidateInventoryCache(uid);
    const msg = [
      `${em('item_ngu_linh_chau', em('su_sparkle'))} **ĐÃ KÍCH HOẠT XÚC TÁC NGƯ LINH CHÂU!**`,
      `• **Hiệu ứng:** Cộng **+15% tỉ lệ Đan Vân / Thượng Phẩm** cho mẻ đan thu hoạch kế tiếp tại \`/luyendan\`!`,
      `• *Hạt châu sẽ tự động tiêu hao sau khi bạn bấm **Thu Đan** thành công 1 mẻ đan chín.*`,
    ].join('\n');

    return {
      success: true,
      status: 200,
      item_id: 'item_ngu_linh_chau',
      alchemy_fish_pearl_active: true,
      title: `${em('item_ngu_linh_chau', em('su_sparkle'))} ĐAN ĐẠO XÚC TÁC — NGƯ LINH CHÂU`,
      description: msg,
      message: msg,
    };
  });
}

async function useSupremeRoleBox30d(uid, opts = {}) {
  const db = opts?.supabase !== undefined ? opts.supabase : supabase;
  if (!db) {
    return {
      success: false,
      status: 503,
      error: 'DB_UNAVAILABLE',
      message: 'Supabase chưa sẵn sàng.',
    };
  }
  const now = opts?.now instanceof Date ? opts.now : new Date();
  const rng = typeof opts?.rng === 'function' ? opts.rng : Math.random;
  const GRANT_DAYS = 30;
  const GRANT_MS = GRANT_DAYS * 86400000;
  const boxIcon = em('supreme_role_box_30d', em('su_tier_supreme'));

  return withGlobalUserLock(uid, async () => {
    const supremeIds = CHITON_ROLES.map((r) => String(r.role_id));
    const { data: ownedRows, error: roleReadErr } = await db
      .from('user_roles')
      .select('*')
      .eq('user_id', uid)
      .in('role_id', supremeIds);
    if (roleReadErr) {
      return {
        success: false,
        status: 500,
        error: 'ROLE_READ_FAILED',
        message: 'Không thể kiểm tra kho Role Chí Tôn lúc này, hộp chưa bị tiêu hao.',
      };
    }

    const byRoleId = new Map((ownedRows || []).map((r) => [String(r.role_id), r]));
    const nonPermanentRoles = CHITON_ROLES.filter((r) => {
      const own = byRoleId.get(String(r.role_id));
      return !own?.is_permanent;
    });
    if (nonPermanentRoles.length === 0) {
      return {
        success: false,
        status: 400,
        error: 'ALL_SUPREME_ROLES_PERMANENT',
        message: `${boxIcon} Đạo hữu đã sở hữu **Vĩnh Viễn cả ${CHITON_ROLES.length}/${CHITON_ROLES.length} Role Chí Tôn** rồi! Hộp **chưa bị tiêu hao**.`,
      };
    }

    const unownedRoles = nonPermanentRoles.filter((r) => {
      const own = byRoleId.get(String(r.role_id));
      if (!own) return true;
      if (own.expires_at && new Date(own.expires_at).getTime() <= now.getTime()) return true;
      return false;
    });
    const pool = unownedRoles.length > 0 ? unownedRoles : nonPermanentRoles;
    const picked = pool[Math.floor(rng() * pool.length)];
    const existing = byRoleId.get(String(picked.role_id)) || null;
    const wasActiveTimed = Boolean(
      existing
      && !existing.is_permanent
      && (!existing.expires_at || new Date(existing.expires_at).getTime() > now.getTime()),
    );

    const invRes = await adjustInventoryQtyAtomic(uid, 'supreme_role_box_30d', 'consumable', -1, null, { client: db });
    if (!invRes.ok) {
      return {
        success: false,
        status: 400,
        error: 'NO_SUPREME_ROLE_BOX_IN_INVENTORY',
        message: `Bạn chưa có ${boxIcon} **« Hộp Role Chí Tôn (30 Ngày) »** trong túi! Có thể mua tại \`/shop_dacbiet\` (**120 TT**, 1 hộp/tuần).`,
      };
    }

    const capRes = computeRoleDurationWithCap({
      existingExpiresAt: existing?.expires_at ?? null,
      addedDays: GRANT_DAYS,
      rarityKey: 'supreme',
      nowMs: now.getTime(),
    });
    const expiresAt = capRes.expiresAt;
    const overflowDays = capRes.overflowDays;
    const overflowLt = capRes.overflowLt;
    const perk = ROLE_PERKS_MAP[picked.role_id] || picked.perk || `${em('su_sparkle')} Quyền Năng Chí Tôn`;
    const dbPerk = sanitizeRolePerkForDb(perk);

    let writeErr = null;
    if (existing) {
      const nextEquipped = wasActiveTimed ? Boolean(existing.is_equipped) : false;
      const nextSlot = nextEquipped ? (existing.equipped_slot ?? null) : null;
      const { error } = await db
        .from('user_roles')
        .update({
          role_name: picked.name,
          role_perk: dbPerk,
          is_permanent: false,
          expires_at: expiresAt,
          is_equipped: nextEquipped,
          equipped_slot: nextSlot,
        })
        .eq('id', existing.id);
      writeErr = error;
    } else {
      const { error } = await db
        .from('user_roles')
        .insert({
          user_id: uid,
          role_id: picked.role_id,
          role_name: picked.name,
          role_perk: dbPerk,
          is_permanent: false,
          expires_at: expiresAt,
          is_equipped: false,
          equipped_slot: null,
          source: 'special_shop_box',
          paid_price: 0,
        });
      writeErr = error;
    }

    if (writeErr) {
      await adjustInventoryQtyAtomic(uid, 'supreme_role_box_30d', 'consumable', 1, null, { client: db }).catch(() => {});
      return {
        success: false,
        status: 500,
        error: 'SUPREME_ROLE_GRANT_FAILED',
        message: 'Không thể lưu Role Chí Tôn vào kho lúc này — đã hoàn lại nguyên vẹn hộp vào túi!',
      };
    }

    if (overflowLt > 0) {
      try {
        const ltRes = await adjustUserLinhThachAtomic(uid, overflowLt, { client: db });
        if (!ltRes?.ok) {
          console.warn('[useService] supreme_role_box_30d overflow LT credit failed:', ltRes?.error || 'UNKNOWN');
        }
      } catch (ltErr) {
        console.warn('[useService] supreme_role_box_30d overflow LT credit threw:', ltErr?.message || ltErr);
      }
    }

    invalidateInventoryCache(uid);
    const rIcon = roleIconEmoji(picked.role_id, roleTierEmoji('supreme'));
    const finalEquipped = existing && wasActiveTimed ? Boolean(existing.is_equipped) : false;
    const actionLabel = wasActiveTimed
      ? (overflowLt > 0
          ? `${capRes.preservedOverCap ? `Giữ nguyên hạn vượt trần **${MAX_ROLE_ACCUMULATED_DAYS} Ngày**` : `Gia hạn tới trần **${MAX_ROLE_ACCUMULATED_DAYS} Ngày**`} • Quy đổi dư **${Math.round(overflowDays)} ngày** thành **+${overflowLt.toLocaleString('vi-VN')}** ${em('su_linhthach')}`
          : 'Gia hạn cộng dồn **+30 Ngày**')
      : 'Nhận mới **+30 Ngày**';
    const remDaysTotal = Math.max(1, Math.ceil((new Date(expiresAt).getTime() - now.getTime()) / 86400000));
    const equipHint = finalEquipped
      ? '• Role này hiện vẫn đang trang bị trên hồ sơ Discord của bạn.'
      : '• **Lưu ý trang bị:** Role đã được cất vào kho (`/roles`) ở trạng thái **chưa đeo** — hãy mở **`/roles`** để bấm **Đeo Role** lên hồ sơ Discord và kích hoạt toàn bộ buff!';
    const msg = [
      `${boxIcon} **MỞ « HỘP ROLE CHÍ TÔN (30 NGÀY) » THÀNH CÔNG!**`,
      `• **Role nhận được:** ${rIcon} **${picked.name}** (${roleTierEmoji('supreme')} Chí Tôn)`,
      `• **Hiệu lực:** ${actionLabel} *(Tổng còn lại: **${remDaysTotal} ngày**)*`,
      equipHint,
    ].join('\n');

    return {
      success: true,
      status: 200,
      item_id: 'supreme_role_box_30d',
      role_id: picked.role_id,
      role_name: picked.name,
      rarity_key: 'supreme',
      was_unowned: !wasActiveTimed,
      added_days: GRANT_DAYS,
      overflow_days: Number(overflowDays.toFixed(2)),
      overflow_lt: overflowLt,
      expires_at: expiresAt,
      is_equipped: finalEquipped,
      remaining_boxes: Number(invRes.newQty ?? 0),
      title: `${boxIcon} KHAI MỞ HỘP ROLE CHÍ TÔN`,
      description: msg,
      message: msg,
    };
  });
}

export function normalizeUseCategory(raw) {
  const folded = foldUseText(raw);
  if (!folded) return 'pet';
  if (folded === 'pet' || folded.includes('linh thu')) return 'pet';
  if (folded === 'weapon' || folded.includes('vu khi')) return 'weapon';
  if (folded === 'gem' || folded.includes('ngoc')) return 'gem';
  if (folded === 'soul' || folded.includes('linh hon')) return 'soul';
  if (folded === 'domain' || folded.includes('linh vuc')) return 'domain';
  if (folded === 'sense' || folded.includes('than thuc')) return 'sense';
  if (folded === 'realm' || folded.includes('than canh')) return 'realm';
  return folded;
}

export async function useConsumableItem(userId, { itemId, category = 'pet', quantity = 1, extraText = '' } = {}, opts = {}) {
  const uid = sanitizeUserId(userId);
  if (!uid) {
    return {
      success: false,
      status: 400,
      error: 'INVALID_USER_ID',
      message: 'ID người dùng không hợp lệ.',
      image_url: '',
      has_image: 'false',
    };
  }
  const cleanItem = normalizeUseItemId(itemId);
  const normCategory = normalizeUseCategory(category);
  let qty = 1;
  if (quantity !== undefined) {
    const isBlankOrPlaceholder = typeof quantity === 'string'
      && (quantity.trim() === '' || /^\{[^{}"]+\}$/.test(quantity.trim()));
    if (!isBlankOrPlaceholder) {
      const parsedQty = parsePositiveSafeInt(quantity);
      if (parsedQty === null) {
        return {
          success: false,
          status: 400,
          error: 'INVALID_QUANTITY',
          message: 'Số lượng vật phẩm sử dụng phải là số nguyên dương hợp lệ.',
          image_url: '',
          has_image: 'false',
        };
      }
      qty = parsedQty;
    }
  }

  const finalize = (res) => {
    const payload = res && typeof res === 'object' ? res : { success: false, message: 'Không thể sử dụng vật phẩm.' };
    const imageUrl = typeof payload.image_url === 'string' ? payload.image_url.trim() : '';
    return {
      ...payload,
      image_url: imageUrl,
      has_image: imageUrl ? 'true' : 'false',
    };
  };

  if (!cleanItem) {
    return finalize(await getUseHub(uid));
  }

  if (qty > 1 && !BATCH_USABLE_ITEM_IDS.has(cleanItem)) {
    return finalize({
      success: false,
      status: 400,
      error: 'SINGLE_USE_ONLY',
      message: `Vật phẩm \`${cleanItem}\` chỉ hỗ trợ dùng từng cái một (\`so_luong: 1\`).`,
    });
  }

  const effectiveOpts = opts && opts.supabase !== undefined
    ? opts
    : (supabase !== _supabase ? { ...(opts || {}), supabase } : (opts || {}));

  if (cleanItem === 'unique_selector_card') {
    return finalize(await openUniqueSelectorCard(uid, normCategory, qty));
  }
  if (cleanItem === 'mythic_selector_card') {
    return finalize(await openMythicSelectorCard(uid, normCategory, qty));
  }
  if (cleanItem === 'pet_bond_card') {
    return finalize(await usePetBondCard(uid, qty));
  }
  if (cleanItem === 'unique_forge_reset_card') {
    return finalize(await useUniqueForgeResetCard(uid, effectiveOpts));
  }
  if (cleanItem === 'team_tower_reset_card') {
    return finalize(await resetTeamTowerAttempts(uid, effectiveOpts));
  }
  if (cleanItem === 'dungeon_reset_card') {
    return finalize(await useDungeonResetCard(uid, effectiveOpts));
  }
  if (cleanItem === 'tournament_reset_card') {
    return finalize(await useTournamentResetCard(uid, effectiveOpts));
  }
  if (cleanItem === 'dish_tien_ngu_supply_box') {
    return finalize(await activateQuanliSeaSupplyBox(uid, opts));
  }
  if (cleanItem === 'dish_linh_ngu_sashimi') {
    return finalize(await useLinhNguSashimi(uid, opts));
  }
  if (cleanItem === 'dish_tuyet_lien_hai_sam') {
    return finalize(await useTuyetLienHaiSam(uid, opts));
  }
  if (cleanItem === 'item_ngu_linh_chau') {
    return finalize(await useNguLinhChau(uid));
  }
  if (cleanItem === 'supreme_role_box_30d') {
    return finalize(await useSupremeRoleBox30d(uid, effectiveOpts));
  }
  if (cleanItem === 'wish_silk_ribbon') {
    return finalize(await makeWishOffering(uid, 'silk_ribbon', { ...effectiveOpts, payWith: 'voucher' }));
  }
  if (DONG_PHU_POTION_BY_ID[cleanItem]) {
    return finalize(await useDongPhuPotion(uid, cleanItem, effectiveOpts));
  }
  if (cleanItem === 'dish_hoang_kim_ca_nuong') {
    return finalize({
      success: false,
      status: 200,
      error: 'USE_IN_EXPLORER',
      message: `${em('dish_hoang_kim_ca_nuong')} **Cá Nướng Hoàng Kim** là lương thảo thám hiểm (+6% Sống Sót & +12% Linh Thạch) — hãy mở \`/explorer\` và chọn món này ở bước chọn Thức Ăn trước khi xuất phát nhé!`,
    });
  }
  if (cleanItem === 'fish_feed_basic' || cleanItem === 'fish_feed_spirit' || cleanItem === 'fish_feed_mythic') {
    return finalize({
      success: false,
      status: 200,
      error: 'USE_IN_FISHING_POND',
      message: `${em(cleanItem, em('su_sparkle'))} Thức ăn cá được dùng trực tiếp trong **Linh Ngư Trì (8 Ô)** tại \`/cauca\` — hãy mở \`/cauca\` và bấm nút **Cho Ăn Hồ Cá** để rải thức ăn nhé!`,
    });
  }
  if (cleanItem === 'farm_protect_card') {
    return finalize({
      success: false,
      status: 200,
      error: 'USE_IN_FARM',
      message: `${em('farm_protect_card', em('su_sparkle'))} **Bùa Bảo Hộ Nông Trại** tự động kích hoạt khi ô canh tác sắp héo trong \`/farm\` *(không tiêu thụ qua \`/use\`)* — hãy mở \`/farm\` để theo dõi trạng thái các ô canh tác nhé!`,
    });
  }
  if (cleanItem === 'alchemy_protect_card') {
    return finalize({
      success: false,
      status: 200,
      error: 'USE_IN_ALCHEMY',
      message: `${em('alchemy_protect_card', em('su_sparkle'))} **Bùa Bảo Hộ Lò Luyện Đan** tự động kích hoạt khi lò đan sắp cháy trong \`/luyendan\` *(không tiêu thụ qua \`/use\`)* — hãy mở \`/luyendan\` để quản lý các lò đang luyện nhé!`,
    });
  }
  if (cleanItem === 'explorer_revive_elixir') {
    return finalize({
      success: false,
      status: 200,
      error: 'USE_IN_EXPLORER',
      message: `${em('explorer_revive_elixir', em('su_sparkle'))} **Cửu Chuyển Hoàn Hồn Lộ** được dùng trực tiếp để hồi sinh Linh Thú trọng thương trong \`/explorer\` *(không tiêu thụ qua \`/use\`)* — hãy mở \`/explorer\` và bấm nút **Hồi Sinh** khi có Linh Thú bị trọng thương nhé!`,
    });
  }
  if (cleanItem === 'tower_reset_card') {
    return finalize(await resetTowerAttempts(uid, opts));
  }
  if (cleanItem === 'title_rename_card') {
    const cleanTitle = typeof extraText === 'string' ? extraText.trim() : '';
    if (!cleanTitle || /^\{[^{}"]+\}$/.test(cleanTitle)) {
      return finalize({
        success: false,
        status: 400,
        error: 'TITLE_TEXT_REQUIRED',
        message: 'Vui lòng nhập nội dung danh hiệu mới vào tham số `noi_dung` (ví dụ: `/use vat_pham:title_rename_card noi_dung:Kiếm Tiên`).',
      });
    }
    return finalize(await equipTarget(uid, {
      targetId: cleanTitle,
      category: 'title',
    }));
  }

  return finalize(await equipTarget(uid, {
    targetId: cleanItem,
    category: 'consumable',
    quantity: qty,
    extra_text: extraText,
  }));
}

export const useInventoryItem = useConsumableItem;
