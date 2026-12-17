/**
 * src/services/loadoutService.js
 * Hệ thống 3 Loadout Tự Động Lưu (/inv Bộ 1 / Bộ 2 / Bộ 3) cho SuMi Family v1.6.3:
 * - Mỗi thao tác /equip, /unequip, /pet, /linhvuc tự động đồng bộ vào active_loadout_slot hiện tại.
 * - Lần đầu chuyển sang Bộ 2 hoặc Bộ 3 chưa khởi tạo: giữ nguyên Linh Thú xuất trận, tháo sạch Pháp Bảo & Lãnh Địa để tự phối bộ mới.
 */

import { supabase as _supabase } from '../config/supabase.js';
import { withGlobalUserLock } from '../utils/userMutex.js';
import { EQUIPMENT_BY_ID } from '../data/catalog.js';
import { uiEm } from '../config/emojiHelper.js';
import { sanitizeUserId, ensureUserInitializedWithClient } from './profileService.js';
import { getUserBusyExplorationAssets } from './explorerService.js';
import { getInventory, invalidateInventoryCache } from './inventoryService.js';
import { onActivePetOrPowerChanged } from './quanliService.js';

let supabase = _supabase;
let activePetChangedHook = onActivePetOrPowerChanged;

export function __setSupabaseMockForLoadout(mockClient) {
  supabase = mockClient === undefined ? _supabase : mockClient;
}

export function __setQuanliHookForLoadoutTest(fn) {
  activePetChangedHook = typeof fn === 'function' ? fn : onActivePetOrPowerChanged;
}

export async function withLoadoutLock(userId, fn) {
  return withGlobalUserLock(userId || 'global', fn);
}

export function evaluateLoadoutExplorerLock({ slotIndex = 1, pet = null, busyExp = null } = {}) {
  const slotNum = [1, 2, 3].includes(Number(slotIndex)) ? Number(slotIndex) : 1;
  if (!busyExp?.isExploring) {
    return { locked: false, activeSlot: slotNum };
  }

  const petLocked = Boolean(
    pet && (
      pet.status === 'exploring'
      || (busyExp.busyPetId && pet.pet_id && String(pet.pet_id) === String(busyExp.busyPetId))
    ),
  );

  if (!petLocked) {
    return { locked: false, activeSlot: slotNum };
  }

  const otherSlots = [1, 2, 3].filter((s) => s !== slotNum).map((s) => `**Bộ ${s}**`).join(' hoặc ');
  return {
    locked: true,
    activeSlot: slotNum,
    error: 'LOADOUT_LOCKED_BY_EXPLORER',
    status: 400,
    message: `${uiEm('ui_compass_dir')} Linh Thú của **Bộ ${slotNum}** đang đi **Khám Phá Bản Đồ** (\`/explorer\`) nên tạm khóa thay trang bị lên Linh Thú này!\n• Hãy dùng \`/linhthu\` chuyển sang một **Linh Thú khác đang rảnh** hoặc bấm ${otherSlots} trong \`/inv\`.`,
  };
}

export async function checkActiveLoadoutExplorerLock(userId) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId || !supabase) return { locked: false, activeSlot: 1 };

  const busyExp = await getUserBusyExplorationAssets(cleanId).catch(() => null);
  if (!busyExp?.isExploring) return { locked: false, activeSlot: 1 };

  const [{ data: user }, { data: activePet }] = await Promise.all([
    supabase.from('users').select('active_loadout_slot').eq('user_id', cleanId).maybeSingle(),
    supabase.from('user_pets').select('pet_id, pet_type, status').eq('user_id', cleanId).eq('is_active', true).limit(1).maybeSingle(),
  ]);

  const activeSlot = [1, 2, 3].includes(Number(user?.active_loadout_slot)) ? Number(user.active_loadout_slot) : 1;

  return evaluateLoadoutExplorerLock({
    slotIndex: activeSlot,
    pet: activePet,
    busyExp,
  });
}

function buildLoadoutSnapshotPayload({
  cleanId,
  slotIndex,
  activePet = null,
  equippedItems = [],
  equippedDomains = [],
  busyExp = null,
  existingRow = null,
  nowIso = new Date().toISOString(),
}) {
  let weaponId = null;
  let gemId = null;
  let soulId = null;
  for (const row of equippedItems || []) {
    const slot = String(row.slot || EQUIPMENT_BY_ID[row.item_id]?.item_type || '').toLowerCase();
    if (!row.equipped_to_pet && !row.slot) continue;
    if (slot === 'weapon' && !weaponId) weaponId = row.item_id;
    else if (slot === 'gem' && !gemId) gemId = row.item_id;
    else if (slot === 'soul' && !soulId) soulId = row.item_id;
  }

  let domainId = null;
  let senseId = null;
  let realmId = null;
  for (const d of equippedDomains || []) {
    if (d.is_equipped === false) continue;
    if (d.entity_kind === 'domain' && !domainId) domainId = d.entity_id;
    else if (d.entity_kind === 'sense' && !senseId) senseId = d.entity_id;
    else if (d.entity_kind === 'realm' && !realmId) realmId = d.entity_id;
  }

  // Không ghi đè snapshot của Bộ đang có Linh Thú đi /explorer nếu người chơi tạm đổi pet bằng /linhthu
  if (
    busyExp?.isExploring
    && existingRow?.pet_id
    && String(existingRow.pet_id) === String(busyExp.busyPetId)
    && activePet?.pet_id
    && String(activePet.pet_id) !== String(busyExp.busyPetId)
  ) {
    return { skipped: true, row: existingRow };
  }

  // Bảo toàn snapshot nếu món cũ trong Bộ này tạm trống chỉ vì đang bận /explorer
  if (busyExp?.isExploring && existingRow) {
    if (!weaponId && existingRow.weapon_id && busyExp.busyEquipIds?.has(existingRow.weapon_id)) weaponId = existingRow.weapon_id;
    if (!gemId && existingRow.gem_id && busyExp.busyEquipIds?.has(existingRow.gem_id)) gemId = existingRow.gem_id;
    if (!soulId && existingRow.soul_id && busyExp.busyEquipIds?.has(existingRow.soul_id)) soulId = existingRow.soul_id;
    if (!domainId && existingRow.domain_id && busyExp.busyDomainIds?.has(existingRow.domain_id)) domainId = existingRow.domain_id;
    if (!senseId && existingRow.sense_id && busyExp.busyDomainIds?.has(existingRow.sense_id)) senseId = existingRow.sense_id;
    if (!realmId && existingRow.realm_id && busyExp.busyDomainIds?.has(existingRow.realm_id)) realmId = existingRow.realm_id;
  }

  return {
    skipped: false,
    row: {
      user_id: cleanId,
      slot_index: slotIndex,
      pet_id: activePet?.pet_id ? String(activePet.pet_id) : (existingRow?.pet_id || null),
      pet_type: activePet?.pet_type || (existingRow?.pet_type || null),
      weapon_id: weaponId,
      gem_id: gemId,
      soul_id: soulId,
      domain_id: domainId,
      sense_id: senseId,
      realm_id: realmId,
      is_initialized: true,
      updated_at: nowIso,
    },
  };
}

export async function syncActiveLoadoutFromCurrentGear(userId, explicitSlotIndex = null) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId || !supabase) return null;

  const [{ data: user }, { data: activePet }, { data: equippedItems }, { data: equippedDomains }, busyExp] = await Promise.all([
    supabase.from('users').select('active_loadout_slot').eq('user_id', cleanId).maybeSingle(),
    supabase.from('user_pets').select('pet_id, pet_type, status').eq('user_id', cleanId).eq('is_active', true).limit(1).maybeSingle(),
    supabase.from('user_pet_items').select('item_id, slot, equipped_to_pet, quantity').eq('user_id', cleanId),
    supabase.from('user_domains').select('entity_kind, entity_id, quantity').eq('user_id', cleanId).eq('is_equipped', true),
    getUserBusyExplorationAssets(cleanId).catch(() => null),
  ]);

  const parsedExplicit = Number(explicitSlotIndex);
  const slotIndex = [1, 2, 3].includes(parsedExplicit)
    ? parsedExplicit
    : [1, 2, 3].includes(Number(user?.active_loadout_slot))
      ? Number(user.active_loadout_slot)
      : 1;

  const { data: existingRow } = await supabase
    .from('user_loadouts')
    .select('*')
    .eq('user_id', cleanId)
    .eq('slot_index', slotIndex)
    .maybeSingle();

  const snap = buildLoadoutSnapshotPayload({
    cleanId,
    slotIndex,
    activePet,
    equippedItems,
    equippedDomains,
    busyExp,
    existingRow,
  });
  if (snap.skipped) {
    return snap.row;
  }
  await supabase.from('user_loadouts').upsert(snap.row, { onConflict: 'user_id,slot_index' });
  return snap.row;
}

export async function switchLoadout(userId, rawSlot, opts = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) {
    return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'ID người dùng không hợp lệ.' };
  }
  if (!supabase) {
    return { success: false, status: 503, error: 'DB_UNAVAILABLE', message: 'Supabase chưa sẵn sàng.' };
  }

  const targetSlot = Number(rawSlot);
  if (![1, 2, 3].includes(targetSlot)) {
    return { success: false, status: 400, error: 'INVALID_LOADOUT_SLOT', message: 'Chỉ hỗ trợ Bộ 1, Bộ 2 và Bộ 3.' };
  }

  return withLoadoutLock(cleanId, async () => {
    const { user } = await ensureUserInitializedWithClient(supabase, cleanId, {
      username: opts.username,
      fallbackUsername: opts.fallbackUsername,
      avatarUrl: opts.avatarUrl,
    });
    if (!user) {
      return { success: false, status: 500, error: 'USER_INIT_FAILED', message: 'Không thể khởi tạo hồ sơ.' };
    }

    const currentSlot = [1, 2, 3].includes(Number(user.active_loadout_slot))
      ? Number(user.active_loadout_slot)
      : 1;

    if (currentSlot === targetSlot) {
      const sameBanner = `Đang dùng sẵn **Bộ ${targetSlot}**.`;
      if (opts.skipInventoryView) {
        return {
          success: true,
          status: 200,
          active_loadout_slot: targetSlot,
          bannerText: sameBanner,
        };
      }
      return getInventory(cleanId, {
        ...opts,
        bannerText: sameBanner,
      });
    }

    const [busyExp, loadoutsRes, petsRes, itemsRes, domainsRes] = await Promise.all([
      getUserBusyExplorationAssets(cleanId).catch(() => null),
      supabase.from('user_loadouts').select('*').eq('user_id', cleanId),
      supabase.from('user_pets').select('*').eq('user_id', cleanId),
      supabase.from('user_pet_items').select('*').eq('user_id', cleanId),
      supabase.from('user_domains').select('*').eq('user_id', cleanId),
    ]);

    const loadoutRows = Array.isArray(loadoutsRes?.data)
      ? loadoutsRes.data
      : (loadoutsRes?.data ? [loadoutsRes.data] : []);
    const currentRow = loadoutRows.find((r) => Number(r.slot_index) === currentSlot) || null;
    const targetRow = loadoutRows.find((r) => Number(r.slot_index) === targetSlot) || null;
    const pets = petsRes?.data || [];
    const ownedItems = itemsRes?.data || [];
    const ownedDomains = domainsRes?.data || [];

    const nowIso = new Date().toISOString();
    const validPets = pets.filter((p) => Number(p?.quantity ?? 1) > 0);
    const curActivePet = validPets.find((p) => p.is_active) || null;
    const isPetBusy = (p) => Boolean(
      p && (
        p.status === 'exploring'
        || p.status === 'injured'
        || (busyExp?.busyPetId && String(p.pet_id) === String(busyExp.busyPetId))
      ),
    );
    const GRADE_ORDER = { S: 5, A: 4, B: 3, C: 2, D: 1 };
    const gradeScore = (g) => GRADE_ORDER[String(g || 'D').toUpperCase()] || 1;
    const pickStrongestFreePet = () => validPets
      .filter((p) => !isPetBusy(p))
      .sort((a, b) => (Number(b.power_score || 0) - Number(a.power_score || 0)) || (Number(b.level || 0) - Number(a.level || 0)))[0] || null;
    const pickBestOwnedItem = (itemId) => ownedItems
      .filter((it) => it && it.item_id === itemId && Number(it.quantity ?? 1) > 0)
      .sort((a, b) => (
        (Number(Boolean(b.is_evolved)) - Number(Boolean(a.is_evolved)))
        || (Number(b.signature_stage || 0) - Number(a.signature_stage || 0))
        || (Number(b.signature_refine || 0) - Number(a.signature_refine || 0))
        || (gradeScore(b.enchant_grade) - gradeScore(a.enchant_grade))
        || (Number(b.quantity || 1) - Number(a.quantity || 1))
        || (Number(Boolean(b.equipped_to_pet || b.slot)) - Number(Boolean(a.equipped_to_pet || a.slot)))
      ))[0] || null;
    const pickBestOwnedDomain = (kind, entId) => ownedDomains
      .filter((d) => d && d.entity_kind === kind && d.entity_id === entId && Number(d.quantity ?? 1) > 0)
      .sort((a, b) => (
        (Number(b.signature_stage || 0) - Number(a.signature_stage || 0))
        || (Number(b.signature_refine || 0) - Number(a.signature_refine || 0))
        || (gradeScore(b.enchant_grade) - gradeScore(a.enchant_grade))
        || (Number(b.quantity || 1) - Number(a.quantity || 1))
        || (Number(Boolean(b.is_equipped)) - Number(Boolean(a.is_equipped)))
      ))[0] || null;

    // 1. Tính snapshot bộ cũ từ state hiện có (không cần query lại 6 bảng)
    const currentSnap = buildLoadoutSnapshotPayload({
      cleanId,
      slotIndex: currentSlot,
      activePet: curActivePet,
      equippedItems: ownedItems,
      equippedDomains: ownedDomains.filter((d) => d.is_equipped),
      busyExp,
      existingRow: currentRow,
      nowIso,
    });

    let bannerText = '';
    let shouldUpdateGear = false;
    let shouldChangePet = false;
    let nextActivePet = curActivePet;
    let activePetType = curActivePet?.pet_type || null;
    const equipItemEntries = [];
    const equipDomainRows = [];
    let targetSnap = null;

    if (targetSlot > 1 && !targetRow?.is_initialized) {
      shouldUpdateGear = true;
      let petNote = 'giữ nguyên Linh Thú hiện tại';
      if (curActivePet && isPetBusy(curActivePet)) {
        shouldChangePet = true;
        const freePet = pickStrongestFreePet();
        nextActivePet = freePet || null;
        if (freePet) {
          activePetType = freePet.pet_type;
          petNote = `tự chọn Linh Thú rảnh **${freePet.pet_name}**`;
        } else {
          activePetType = null;
          petNote = 'tạm trống Linh Thú (Pet đang đi `/explorer`)';
        }
      }
      targetSnap = buildLoadoutSnapshotPayload({
        cleanId,
        slotIndex: targetSlot,
        activePet: nextActivePet,
        equippedItems: [],
        equippedDomains: [],
        busyExp,
        existingRow: targetRow,
        nowIso,
      });
      bannerText = `Đã mở mới **Bộ ${targetSlot}** — ${petNote}, tháo Pháp Bảo & Lãnh Địa để bạn tự phối bộ!`;
    } else if (targetRow) {
      shouldUpdateGear = true;
      const notes = [];
      let matchedValidPet = null;

      if (targetRow.pet_id || targetRow.pet_type) {
        const matchedById = targetRow.pet_id
          ? validPets.find((p) => String(p.pet_id) === String(targetRow.pet_id))
          : null;
        const matchedPet = matchedById || (
          targetRow.pet_type
            ? validPets
              .filter((p) => p.pet_type === targetRow.pet_type)
              .sort((a, b) => (
                (Number(!isPetBusy(b)) - Number(!isPetBusy(a)))
                || (Number(b.power_score || 0) - Number(a.power_score || 0))
                || (Number(b.level || 0) - Number(a.level || 0))
              ))[0] || null
            : null
        );
        if (matchedPet && !isPetBusy(matchedPet)) {
          matchedValidPet = matchedPet;
          nextActivePet = matchedPet;
          activePetType = matchedPet.pet_type;
          if (!curActivePet || String(curActivePet.pet_id) !== String(matchedPet.pet_id)) {
            shouldChangePet = true;
          }
        } else if (targetRow.pet_id || targetRow.pet_type) {
          notes.push('Linh Thú cũ đang bận/không còn');
        }
      }

      if (!matchedValidPet && curActivePet && isPetBusy(curActivePet)) {
        shouldChangePet = true;
        const freePet = pickStrongestFreePet();
        nextActivePet = freePet || null;
        activePetType = freePet ? freePet.pet_type : null;
      }

      for (const [slotName, itemId] of [
        ['weapon', targetRow.weapon_id],
        ['gem', targetRow.gem_id],
        ['soul', targetRow.soul_id],
      ]) {
        if (!itemId) continue;
        const own = pickBestOwnedItem(itemId);
        const busy = busyExp?.isExploring && busyExp.busyEquipIds?.has(itemId) && Number(own?.quantity || 1) <= 1;
        if (own && !busy) {
          equipItemEntries.push({ slotName, own });
        } else {
          notes.push(`thiếu/bận ${itemId}`);
        }
      }

      for (const [kind, entId] of [
        ['domain', targetRow.domain_id],
        ['sense', targetRow.sense_id],
        ['realm', targetRow.realm_id],
      ]) {
        if (!entId) continue;
        const own = pickBestOwnedDomain(kind, entId);
        const busy = busyExp?.isExploring && busyExp.busyDomainIds?.has(entId) && Number(own?.quantity || 1) <= 1;
        if (own && !busy) {
          equipDomainRows.push(own);
        } else {
          notes.push(`thiếu/bận ${entId}`);
        }
      }

      if (notes.length === 0) {
        targetSnap = buildLoadoutSnapshotPayload({
          cleanId,
          slotIndex: targetSlot,
          activePet: nextActivePet,
          equippedItems: equipItemEntries.map(({ slotName, own }) => ({
            ...own,
            equipped_to_pet: activePetType,
            slot: slotName,
          })),
          equippedDomains: equipDomainRows.map((d) => ({ ...d, is_equipped: true })),
          busyExp,
          existingRow: targetRow,
          nowIso,
        });
      }

      bannerText = notes.length > 0
        ? `Đã chuyển sang **Bộ ${targetSlot}** *(bỏ qua món đang bận/đã phân rã: ${notes.slice(0, 3).join(', ')})*.`
        : `Đã chuyển sang **Bộ ${targetSlot}** và tự động trang bị đầy đủ!`;
    }

    if (!nextActivePet && pets.some((p) => p && p.is_active)) {
      shouldChangePet = true;
    }

    // 2. Chốt doanh thu quán & trạng thái dạo phố đúng 1 lần trước khi đổi is_active
    if (shouldChangePet && (curActivePet || nextActivePet)) {
      if (nextActivePet) {
        await activePetChangedHook(cleanId, {
          previousActivePetId: curActivePet?.pet_id || null,
          newActivePetId: nextActivePet.pet_id,
          skipOutgoingSettle: !curActivePet,
        });
      } else if (curActivePet) {
        await activePetChangedHook(cleanId, {
          previousActivePetId: curActivePet.pet_id,
        });
      }
    }

    // 3. Đợt ghi 1 (song song): cập nhật active_loadout_slot, upsert user_loadouts, và tháo món/pet cũ theo lô (.in)
    const wave1Ops = [
      supabase.from('users').update({ active_loadout_slot: targetSlot, updated_at: nowIso }).eq('user_id', cleanId),
    ];

    const loadoutsToUpsert = [
      !currentSnap.skipped ? currentSnap.row : null,
      targetSnap && !targetSnap.skipped ? targetSnap.row : null,
    ].filter(Boolean);
    if (loadoutsToUpsert.length > 0) {
      wave1Ops.push(
        Promise.resolve(
          supabase
            .from('user_loadouts')
            .upsert(loadoutsToUpsert.length === 1 ? loadoutsToUpsert[0] : loadoutsToUpsert, { onConflict: 'user_id,slot_index' }),
        ).catch((err) => ({ error: err || new Error('LOADOUT_UPSERT_FAILED') })),
      );
    }

    if (shouldChangePet) {
      const deactivatePets = pets.filter(
        (p) => p.is_active && (!nextActivePet || String(p.pet_id) !== String(nextActivePet.pet_id)),
      );
      if (deactivatePets.length > 0) {
        const petIds = deactivatePets.map((p) => p.pet_id).filter((id) => id !== undefined && id !== null);
        if (petIds.length === deactivatePets.length) {
          wave1Ops.push(
            supabase.from('user_pets').update({ is_active: false }).eq('user_id', cleanId).in('pet_id', petIds),
          );
        } else {
          wave1Ops.push(
            supabase.from('user_pets').update({ is_active: false }).eq('user_id', cleanId),
          );
        }
      }
    }

    if (shouldUpdateGear) {
      const equipItemIdSet = new Set(
        equipItemEntries.map((e) => e.own.id).filter((id) => id !== undefined && id !== null),
      );
      const unequipItems = ownedItems.filter(
        (it) => (it.equipped_to_pet || it.slot) && (it.id === undefined || it.id === null || !equipItemIdSet.has(it.id)),
      );
      if (unequipItems.length > 0) {
        const itemRowIds = unequipItems.map((it) => it.id).filter((id) => id !== undefined && id !== null);
        if (itemRowIds.length === unequipItems.length) {
          wave1Ops.push(
            supabase.from('user_pet_items').update({ equipped_to_pet: null, slot: null }).eq('user_id', cleanId).in('id', itemRowIds),
          );
        } else {
          wave1Ops.push(
            supabase.from('user_pet_items').update({ equipped_to_pet: null, slot: null }).eq('user_id', cleanId),
          );
        }
      }

      const equipDomainIdSet = new Set(
        equipDomainRows.map((d) => d.id).filter((id) => id !== undefined && id !== null),
      );
      const unequipDomains = ownedDomains.filter(
        (d) => d.is_equipped && (d.id === undefined || d.id === null || !equipDomainIdSet.has(d.id)),
      );
      if (unequipDomains.length > 0) {
        const domRowIds = unequipDomains.map((d) => d.id).filter((id) => id !== undefined && id !== null);
        if (domRowIds.length === unequipDomains.length) {
          wave1Ops.push(
            supabase.from('user_domains').update({ is_equipped: false, updated_at: nowIso }).eq('user_id', cleanId).in('id', domRowIds),
          );
        } else {
          wave1Ops.push(
            supabase.from('user_domains').update({ is_equipped: false, updated_at: nowIso }).eq('user_id', cleanId).eq('is_equipped', true),
          );
        }
      }
    }

    const wave1Results = await Promise.all(wave1Ops);
    const wave1Err = wave1Results.find((r) => r && typeof r === 'object' && r.error)?.error || null;
    if (wave1Err) {
      invalidateInventoryCache(cleanId);
      const errMsg = typeof wave1Err === 'string' ? wave1Err : (wave1Err.message || 'DB_ERROR');
      return {
        success: false,
        status: 500,
        error: 'LOADOUT_SWITCH_FAILED',
        message: `Không thể chuyển sang **Bộ ${targetSlot}** lúc này (${errMsg}). Vui lòng thử lại!`,
      };
    }

    // 4. Đợt ghi 2 (song song sau khi đã tháo sạch để tránh xung đột unique index user_domains): lắp Pet & trang bị mới
    const wave2Ops = [];
    if (shouldChangePet && nextActivePet && !nextActivePet.is_active) {
      wave2Ops.push(
        supabase.from('user_pets').update({ is_active: true }).eq('user_id', cleanId).eq('pet_id', nextActivePet.pet_id),
      );
    }

    if (shouldUpdateGear) {
      for (const { slotName, own } of equipItemEntries) {
        if (own.equipped_to_pet === activePetType && own.slot === slotName) continue;
        wave2Ops.push(
          supabase
            .from('user_pet_items')
            .update({ equipped_to_pet: activePetType, slot: slotName })
            .eq('user_id', cleanId)
            .eq('id', own.id),
        );
      }

      const domainsToEquip = equipDomainRows.filter((d) => !d.is_equipped);
      if (domainsToEquip.length > 0) {
        const domIds = domainsToEquip.map((d) => d.id).filter((id) => id !== undefined && id !== null);
        if (domIds.length === domainsToEquip.length) {
          wave2Ops.push(
            supabase.from('user_domains').update({ is_equipped: true, updated_at: nowIso }).eq('user_id', cleanId).in('id', domIds),
          );
        } else {
          for (const d of domainsToEquip) {
            wave2Ops.push(
              supabase
                .from('user_domains')
                .update({ is_equipped: true, updated_at: nowIso })
                .eq('user_id', cleanId)
                .eq('entity_kind', d.entity_kind)
                .eq('entity_id', d.entity_id),
            );
          }
        }
      }
    }

    if (wave2Ops.length > 0) {
      const wave2Results = await Promise.all(wave2Ops);
      const wave2Err = wave2Results.find((r) => r && typeof r === 'object' && r.error)?.error || null;
      if (wave2Err) {
        invalidateInventoryCache(cleanId);
        const errMsg = typeof wave2Err === 'string' ? wave2Err : (wave2Err.message || 'DB_ERROR');
        return {
          success: false,
          status: 500,
          error: 'LOADOUT_SWITCH_FAILED',
          message: `Chuyển sang **Bộ ${targetSlot}** chưa hoàn tất (${errMsg}). Vui lòng thử lại để đồng bộ!`,
        };
      }
    }

    if (!bannerText) {
      bannerText = `Đã chuyển sang **Bộ ${targetSlot}**!`;
    }
    invalidateInventoryCache(cleanId);
    if (opts.skipInventoryView) {
      return {
        success: true,
        status: 200,
        active_loadout_slot: targetSlot,
        bannerText,
      };
    }
    return getInventory(cleanId, { ...opts, bannerText });
  });
}

function isIgnorableLoadoutQueryError(err) {
  if (!err) return false;
  const code = String(err.code || '').trim().toUpperCase();
  const msg = String(err.message || err || '');
  return (
    code === '42P01'
    || code === 'PGRST205'
    || /relation .* does not exist|could not find the table|missing .* table|unknown .* table/i.test(msg)
  );
}

function addSlotToMap(map, key, slotNum) {
  if (!key && key !== 0) return;
  const k = String(key);
  let set = map.get(k);
  if (!set) {
    set = new Set();
    map.set(k, set);
  }
  set.add(slotNum);
}

function finalizeSlotMap(map) {
  const out = new Map();
  for (const [k, set] of map.entries()) {
    out.set(k, [...set].sort((a, b) => a - b));
  }
  return out;
}

export function formatLoadoutUsageBadge(slots = [], opts = {}) {
  const arr = Array.isArray(slots)
    ? [...new Set(slots.map(Number).filter((s) => [1, 2, 3].includes(s)))].sort((a, b) => a - b)
    : [];
  if (arr.length > 0) {
    const slotText = arr.map((s) => `Bộ ${s}`).join(' • ');
    return opts.label ? ` **(${opts.label}: ${slotText})**` : ` **(${slotText})**`;
  }
  if (opts.isCurrentlyActive) {
    const fallbackLabel = opts.label || 'Đang trang bị';
    return ` **(${fallbackLabel})**`;
  }
  return '';
}

/**
 * Doc bang user_loadouts (slot 1..3) va tong hop map danh sach Bo dang dung cho tung Pet, Phap Bao, Lanh Dia.
 * Ho tro fallback an toan cho unit test mock khi khong co bang user_loadouts.
 */
export async function buildUserLoadoutUsageMap(userId, opts = {}) {
  const cleanId = sanitizeUserId(userId);
  const db = opts.client !== undefined ? opts.client : supabase;
  let activeSlot = [1, 2, 3].includes(Number(opts.activeSlot)) ? Number(opts.activeSlot) : null;

  const petSets = new Map();
  const petTypeSets = new Map();
  const itemSets = new Map();
  const domainSets = new Map();
  const bySlot = new Map();

  if (cleanId && db && typeof db.from === 'function') {
    let rows = [];
    try {
      const loadoutTbl = db.from('user_loadouts');
      if (loadoutTbl && typeof loadoutTbl.select === 'function') {
        const res = await loadoutTbl
          .select('slot_index, pet_id, pet_type, weapon_id, gem_id, soul_id, domain_id, sense_id, realm_id, is_initialized')
          .eq('user_id', cleanId);
        if (res?.error && !isIgnorableLoadoutQueryError(res.error)) {
          throw new Error(`Loadout usage query failed: ${res.error.message || 'DB_ERROR'}`);
        }
        rows = Array.isArray(res?.data) ? res.data : (res?.data ? [res.data] : []);
      }
    } catch (err) {
      if (!isIgnorableLoadoutQueryError(err) && !(err instanceof TypeError)) {
        throw err;
      }
    }

    if (activeSlot === null) {
      try {
        const uTbl = db.from('users');
        if (uTbl && typeof uTbl.select === 'function') {
          const uRes = await uTbl.select('active_loadout_slot').eq('user_id', cleanId).maybeSingle();
          if ([1, 2, 3].includes(Number(uRes?.data?.active_loadout_slot))) {
            activeSlot = Number(uRes.data.active_loadout_slot);
          }
        }
      } catch {
        // ignore minimal mock error
      }
    }

    for (const r of rows) {
      if (!r) continue;
      const slotNum = Number(r.slot_index);
      if (![1, 2, 3].includes(slotNum)) continue;
      if (r.is_initialized === false) continue;

      bySlot.set(slotNum, r);
      if (r.pet_id !== null && r.pet_id !== undefined) addSlotToMap(petSets, r.pet_id, slotNum);
      if (r.pet_type) addSlotToMap(petTypeSets, r.pet_type, slotNum);
      if (r.weapon_id) addSlotToMap(itemSets, r.weapon_id, slotNum);
      if (r.gem_id) addSlotToMap(itemSets, r.gem_id, slotNum);
      if (r.soul_id) addSlotToMap(itemSets, r.soul_id, slotNum);
      if (r.domain_id) addSlotToMap(domainSets, r.domain_id, slotNum);
      if (r.sense_id) addSlotToMap(domainSets, r.sense_id, slotNum);
      if (r.realm_id) addSlotToMap(domainSets, r.realm_id, slotNum);
    }
  }

  const resolvedActiveSlot = [1, 2, 3].includes(activeSlot) ? activeSlot : 1;

  // Khi user_loadouts chua co dong cho activeSlot (tai khoan moi hoac mock toi gian), map do dang mac vao activeSlot
  if (!bySlot.has(resolvedActiveSlot)) {
    const activePet = opts.activePet || null;
    if (activePet && activePet.is_active !== false) {
      if (activePet.pet_id !== null && activePet.pet_id !== undefined) {
        addSlotToMap(petSets, activePet.pet_id, resolvedActiveSlot);
      }
      if (activePet.pet_type) {
        addSlotToMap(petTypeSets, activePet.pet_type, resolvedActiveSlot);
      }
    }
    for (const it of (Array.isArray(opts.equippedItems) ? opts.equippedItems : [])) {
      if (!it || (!it.equipped_to_pet && !it.slot && !it.is_equipped)) continue;
      if (it.item_id) addSlotToMap(itemSets, it.item_id, resolvedActiveSlot);
    }
    for (const d of (Array.isArray(opts.equippedDomains) ? opts.equippedDomains : [])) {
      if (!d || !d.is_equipped) continue;
      if (d.entity_id) addSlotToMap(domainSets, d.entity_id, resolvedActiveSlot);
    }
  }

  const pets = finalizeSlotMap(petSets);
  const petTypes = finalizeSlotMap(petTypeSets);
  const items = finalizeSlotMap(itemSets);
  const domains = finalizeSlotMap(domainSets);

  return {
    activeSlot: resolvedActiveSlot,
    bySlot,
    pets,
    petTypes,
    items,
    domains,
    getPetSlots(petRow) {
      if (!petRow) return [];
      const byId = petRow.pet_id !== null && petRow.pet_id !== undefined
        ? (pets.get(String(petRow.pet_id)) || [])
        : [];
      if (byId.length > 0) return byId;
      // Chi fallback theo pet_type neu user_loadouts luu row khong co pet_id
      const hasAnyPetIdInLoadouts = [...bySlot.values()].some((r) => r && r.pet_id !== null && r.pet_id !== undefined);
      if (!hasAnyPetIdInLoadouts && petRow.pet_type) {
        return petTypes.get(String(petRow.pet_type)) || [];
      }
      return [];
    },
    getItemSlots(itemId) {
      return itemId ? (items.get(String(itemId)) || []) : [];
    },
    getDomainSlots(entityId) {
      return entityId ? (domains.get(String(entityId)) || []) : [];
    },
  };
}
