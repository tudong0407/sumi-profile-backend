/**
 * src/services/buildTestService.js
 * SuMi Family Ver 2.1 — /testbuild (Đấu Thử Bộ Trang Bị)
 * Cho phép so kèo giữa 2 bộ trang bị (Bộ 1 / Bộ 2 / Bộ 3) của cùng 1 người chơi:
 * - Chế độ 'single' (1 Trận): Mô phỏng 1 trận đầy đủ với Battle Card + Web Log.
 * - Chế độ 'series10' (10 Trận): Chạy 10 ván cân bằng lượt đi trước (5 ván A đi trước, 5 ván B đi trước)
 *   bằng simulateBattleFast + 1 trận mẫu có Battle Card & Web Log.
 * - Hoàn toàn KHÔNG cộng/trừ Linh Thạch, Quest, Clan War hay Elo.
 */

import { supabase } from '../config/supabase.js';
import { em } from '../config/emojiHelper.js';
import { sanitizeUserId, ensureUserInitialized, getProfileData } from './profileService.js';
import { computeMarriageBuffs } from './marryService.js';
import { syncActiveLoadoutFromCurrentGear } from './loadoutService.js';
import { simulateBattle, simulateBattleFast } from './battleEngine/battleService.js';
import { compileCombatant } from './battleEngine/statsCompiler.js';

const COOLDOWN_MS = 10_000;
const ENCHANT_RANK = { D: 1, C: 2, B: 3, A: 4, S: 5, SS: 6, SSS: 7 };
const buildTestCooldowns = new Map();

export function clearBuildTestCooldownForTest() {
  buildTestCooldowns.clear();
}

export function normalizeBuildTestMode(rawMode = 'single') {
  const s = String(rawMode || 'single').trim().toLowerCase();
  if (['series10', '10', 'bo10', '10_tran', 'series'].includes(s)) return 'series10';
  return 'single';
}

export function pickBestOwnedItem(items = [], itemId, slot) {
  if (!itemId) return null;
  const targetSlot = slot ? String(slot).toLowerCase().trim() : null;
  const matches = (items || []).filter((it) => {
    if (!it || it.item_id !== itemId) return false;
    if (Number(it.quantity ?? 1) <= 0) return false;
    if (targetSlot && it.slot && String(it.slot).toLowerCase().trim() !== targetSlot) return false;
    return true;
  });
  if (matches.length === 0) return null;
  matches.sort((a, b) => {
    const evoDiff = Number(Boolean(b.is_evolved || b.isEvolved)) - Number(Boolean(a.is_evolved || a.isEvolved));
    if (evoDiff !== 0) return evoDiff;
    const stageDiff = Number(b.signature_stage || 0) - Number(a.signature_stage || 0);
    if (stageDiff !== 0) return stageDiff;
    const refineDiff = Number(b.signature_refine || 0) - Number(a.signature_refine || 0);
    if (refineDiff !== 0) return refineDiff;
    return (ENCHANT_RANK[String(b.enchant_grade || 'D').toUpperCase()] || 1)
      - (ENCHANT_RANK[String(a.enchant_grade || 'D').toUpperCase()] || 1);
  });
  return { ...matches[0], slot: targetSlot || matches[0].slot || null };
}

export function pickOwnedDomainId(domains, targetId, entityKind, hasDomainInventory = true) {
  if (!targetId) return null;
  if (!hasDomainInventory || !Array.isArray(domains)) {
    return targetId;
  }
  const owned = domains.some((d) => (
    d
    && (d.entity_id === targetId || d.domain_id === targetId || d.sense_id === targetId || d.realm_id === targetId)
    && (!d.entity_kind || !entityKind || d.entity_kind === entityKind)
    && Number(d.quantity ?? 1) > 0
  ));
  return owned ? targetId : null;
}

export function pickOwnedDomainRow(domains, targetId, entityKind, hasDomainInventory = true) {
  if (!targetId || !hasDomainInventory || !Array.isArray(domains)) return null;
  const matches = domains.filter((d) => (
    d
    && (d.entity_id === targetId || d.domain_id === targetId || d.sense_id === targetId || d.realm_id === targetId)
    && (!d.entity_kind || !entityKind || d.entity_kind === entityKind)
    && Number(d.quantity ?? 1) > 0
  ));
  if (matches.length === 0) return null;
  matches.sort((a, b) => {
    const stageDiff = Number(b.signature_stage || 0) - Number(a.signature_stage || 0);
    if (stageDiff !== 0) return stageDiff;
    const refineDiff = Number(b.signature_refine || 0) - Number(a.signature_refine || 0);
    if (refineDiff !== 0) return refineDiff;
    return (ENCHANT_RANK[String(b.enchant_grade || 'D').toUpperCase()] || 1)
      - (ENCHANT_RANK[String(a.enchant_grade || 'D').toUpperCase()] || 1);
  });
  const best = matches[0];
  const resolvedId = String(best.entity_id || best.domain_id || best.sense_id || best.realm_id || targetId);
  const { id: _dbRowId, ...rest } = best;
  return {
    ...rest,
    id: resolvedId,
    entity_id: resolvedId,
    entity_kind: entityKind || best.entity_kind || null,
  };
}

function resolvePetForLoadout(loadout, pets = []) {
  if (!loadout) return null;
  const alivePets = (pets || []).filter((p) => p && Number(p.quantity ?? 1) > 0);
  const byId = loadout.pet_id != null
    ? alivePets.find((p) => String(p.pet_id) === String(loadout.pet_id))
    : null;
  if (byId) return { ...byId, status: 'ready' };
  const byType = loadout.pet_type
    ? alivePets.find((p) => p.pet_type === loadout.pet_type)
    : null;
  if (byType) return { ...byType, status: 'ready' };
  return null;
}

function attachPhapTuongToPets(pets = [], phapTuongRows = []) {
  if (!Array.isArray(pets) || pets.length === 0) return [];
  const ptByPetId = new Map(
    (Array.isArray(phapTuongRows) ? phapTuongRows : [])
      .filter((r) => r && r.pet_id !== undefined && r.pet_id !== null)
      .map((r) => [String(r.pet_id), r]),
  );
  if (ptByPetId.size === 0) return pets;
  return pets.map((p) => {
    if (!p || p.phap_tuong || p.phapTuong) return p;
    const ptRow = p.pet_id != null ? ptByPetId.get(String(p.pet_id)) : null;
    return ptRow ? { ...p, phap_tuong: ptRow } : p;
  });
}

export function buildSyntheticProfile(
  cleanId,
  displayName,
  baseProfile,
  slotIndex,
  loadout,
  pets = [],
  items = [],
  domains = null,
  hasDomainInventory = Array.isArray(domains),
  phapTuongRows = null,
) {
  const enrichedPets = Array.isArray(phapTuongRows) && phapTuongRows.length > 0
    ? attachPhapTuongToPets(pets, phapTuongRows)
    : pets;
  const pet = resolvePetForLoadout(loadout, enrichedPets);
  if (!pet) return null;

  if (!pet.phap_tuong && !pet.phapTuong) {
    const basePet = baseProfile?.pet || null;
    if (
      basePet?.phap_tuong
      && pet.pet_id != null
      && basePet.pet_id != null
      && String(basePet.pet_id) === String(pet.pet_id)
    ) {
      pet.phap_tuong = basePet.phap_tuong;
    }
  }

  const weapon = pickBestOwnedItem(items, loadout.weapon_id, 'weapon');
  const gem = pickBestOwnedItem(items, loadout.gem_id, 'gem');
  const soul = pickBestOwnedItem(items, loadout.soul_id, 'soul');
  pet.equipment = { weapon, gem, soul };

  const marryUserId = baseProfile?.marry_user_id ?? baseProfile?.married?.user_id ?? null;
  const marryRingId = baseProfile?.marry_ring_id ?? baseProfile?.married?.ring_id ?? null;
  const marryDate = baseProfile?.marry_date ?? baseProfile?.married?.date ?? null;
  let married = baseProfile?.married && typeof baseProfile.married === 'object'
    ? { ...baseProfile.married }
    : null;
  if (!married && marryUserId) {
    const mBuffs = computeMarriageBuffs(marryRingId || 'ring_common', marryDate);
    married = {
      user_id: marryUserId,
      date: marryDate,
      ring_id: mBuffs.ring_id,
      ring_name: mBuffs.ring_name,
      ring_rarity: mBuffs.ring_rarity,
      power_bonus_pct: mBuffs.total_power_bonus_pct,
      exp_bonus_pct: mBuffs.total_exp_bonus_pct,
    };
  }
  const rolePetPowerBonusPct = Number(
    baseProfile?.role_pet_power_bonus_pct
    ?? baseProfile?.role_buffs?.petPowerBonusPct
    ?? 0,
  ) || 0;

  const domainId = pickOwnedDomainId(domains, loadout.domain_id, 'domain', hasDomainInventory);
  const senseId = pickOwnedDomainId(domains, loadout.sense_id, 'sense', hasDomainInventory);
  const realmId = pickOwnedDomainId(domains, loadout.realm_id, 'realm', hasDomainInventory);
  const domainRow = domainId ? pickOwnedDomainRow(domains, domainId, 'domain', hasDomainInventory) : null;
  const senseRow = senseId ? pickOwnedDomainRow(domains, senseId, 'sense', hasDomainInventory) : null;
  const realmRow = realmId ? pickOwnedDomainRow(domains, realmId, 'realm', hasDomainInventory) : null;

  return {
    user_id: `${cleanId}_bo${slotIndex}`,
    ownerUserId: cleanId,
    username: `${displayName} [Bộ ${slotIndex}]`,
    level: Number(baseProfile?.level || 1),
    avatar_url: baseProfile?.avatar_url || null,
    avatar_frame: baseProfile?.avatar_frame || 'default',
    married,
    marry_user_id: marryUserId,
    marry_ring_id: marryRingId,
    marry_date: marryDate,
    role_pet_power_bonus_pct: rolePetPowerBonusPct,
    role_buffs: baseProfile?.role_buffs || null,
    clan_buffs: baseProfile?.clan_buffs || null,
    clan: baseProfile?.clan || null,
    equipped_roles: Array.isArray(baseProfile?.equipped_roles) ? baseProfile.equipped_roles : [],
    pet,
    domain_loadout: {
      domain_id: domainId,
      sense_id: senseId,
      realm_id: realmId,
      domain: domainRow,
      sense: senseRow,
      realm: realmRow,
    },
  };
}

async function loadBuildTestSourceData(cleanId, opts = {}) {
  if (opts.testData) {
    const td = opts.testData;
    const baseUser = td.user || { user_id: cleanId, username: opts.username || 'TuSi', level: 1, active_loadout_slot: 1 };
    const hasDomains = Array.isArray(td.domains);
    const phapTuong = Array.isArray(td.phapTuong)
      ? td.phapTuong
      : (Array.isArray(td.phap_tuong) ? td.phap_tuong : []);
    return {
      user: baseUser,
      baseProfile: baseUser,
      pets: attachPhapTuongToPets(td.pets || [], phapTuong),
      items: td.items || [],
      domains: hasDomains ? td.domains : null,
      hasDomainInventory: hasDomains,
      loadouts: td.loadouts || [],
      phapTuong,
    };
  }

  if (!supabase) {
    throw new Error('Supabase chưa sẵn sàng.');
  }

  const { user } = await ensureUserInitialized(cleanId, {
    username: opts.username,
    fallbackUsername: opts.fallbackUsername,
    avatarUrl: opts.avatarUrl,
  });

  const activeSlot = [1, 2, 3].includes(Number(user?.active_loadout_slot)) ? Number(user.active_loadout_slot) : 1;
  await syncActiveLoadoutFromCurrentGear(cleanId, activeSlot).catch(() => {});

  const [profileData, loadoutsRes, petsRes, itemsRes, domainsRes, phapTuongRes] = await Promise.all([
    getProfileData(cleanId).catch(() => user),
    supabase.from('user_loadouts').select('*').eq('user_id', cleanId),
    supabase.from('user_pets').select('*').eq('user_id', cleanId),
    supabase.from('user_pet_items').select('*').eq('user_id', cleanId),
    supabase.from('user_domains').select('*').eq('user_id', cleanId),
    Promise.resolve(supabase.from('user_pet_phap_tuong').select('*').eq('user_id', cleanId)).catch(() => ({ data: [], error: null })),
  ]);

  const phapTuongRows = (!phapTuongRes?.error && Array.isArray(phapTuongRes?.data)) ? phapTuongRes.data : [];
  const mergedBaseProfile = {
    ...(user || {}),
    ...(profileData || {}),
    marry_user_id: user?.marry_user_id ?? profileData?.married?.user_id ?? null,
    marry_ring_id: profileData?.marry_ring_id ?? user?.marry_ring_id ?? null,
    marry_date: user?.marry_date ?? profileData?.married?.date ?? null,
  };

  return {
    user,
    baseProfile: mergedBaseProfile,
    pets: attachPhapTuongToPets(petsRes.data || [], phapTuongRows),
    items: itemsRes.data || [],
    domains: domainsRes?.data || [],
    hasDomainInventory: !domainsRes?.error,
    loadouts: loadoutsRes.data || [],
    phapTuong: phapTuongRows,
  };
}

export async function runBuildTest(userId, opts = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) {
    return { success: false, status: 400, message: 'ID người dùng không hợp lệ.' };
  }

  const slotA = Number(opts.slotA ?? opts.slot_a ?? 1);
  const slotB = Number(opts.slotB ?? opts.slot_b ?? 2);
  const mode = normalizeBuildTestMode(opts.mode);

  if (![1, 2, 3].includes(slotA) || ![1, 2, 3].includes(slotB)) {
    return { success: false, status: 400, message: 'Chỉ hỗ trợ chọn giữa Bộ 1, Bộ 2 và Bộ 3.' };
  }
  if (slotA === slotB) {
    return { success: false, status: 400, message: 'Hai bộ trang bị cần so kèo phải khác nhau (ví dụ: Bộ 1 vs Bộ 2).' };
  }

  const nowMs = opts.now ? new Date(opts.now).getTime() : Date.now();
  if (!opts.skipCooldown) {
    const lastMs = buildTestCooldowns.get(cleanId) || 0;
    const remMs = COOLDOWN_MS - (nowMs - lastMs);
    if (remMs > 0) {
      const remSec = Math.ceil(remMs / 1000);
      return {
        success: false,
        status: 429,
        message: `Đang hồi chiêu đấu thử — vui lòng chờ **${remSec}s** nữa.`,
      };
    }
  }

  const data = await loadBuildTestSourceData(cleanId, opts);
  const displayName = String(data.baseProfile?.username || data.user?.username || `TuSi_${cleanId.slice(-4)}`);
  const loadoutA = (data.loadouts || []).find((l) => Number(l.slot_index) === slotA && l.is_initialized !== false);
  const loadoutB = (data.loadouts || []).find((l) => Number(l.slot_index) === slotB && l.is_initialized !== false);

  if (!loadoutA) {
    return {
      success: false,
      status: 400,
      message: `**Bộ ${slotA}** chưa được khởi tạo. Hãy chuyển sang Bộ ${slotA} trong \`/inv\` để thiết lập Linh Thú & Pháp Bảo trước.`,
    };
  }
  if (!loadoutB) {
    return {
      success: false,
      status: 400,
      message: `**Bộ ${slotB}** chưa được khởi tạo. Hãy chuyển sang Bộ ${slotB} trong \`/inv\` để thiết lập Linh Thú & Pháp Bảo trước.`,
    };
  }

  const profileA = buildSyntheticProfile(
    cleanId,
    displayName,
    data.baseProfile,
    slotA,
    loadoutA,
    data.pets,
    data.items,
    data.domains,
    data.hasDomainInventory,
    data.phapTuong,
  );
  const profileB = buildSyntheticProfile(
    cleanId,
    displayName,
    data.baseProfile,
    slotB,
    loadoutB,
    data.pets,
    data.items,
    data.domains,
    data.hasDomainInventory,
    data.phapTuong,
  );

  if (!profileA) {
    return { success: false, status: 400, message: `**Bộ ${slotA}** chưa có Linh Thú hợp lệ để xuất trận.` };
  }
  if (!profileB) {
    return { success: false, status: 400, message: `**Bộ ${slotB}** chưa có Linh Thú hợp lệ để xuất trận.` };
  }

  if (!opts.skipCooldown) {
    for (const [uid, ts] of buildTestCooldowns.entries()) {
      if (nowMs - ts > 60_000) buildTestCooldowns.delete(uid);
    }
    buildTestCooldowns.set(cleanId, nowMs);
  }

  const simOptions = {
    mode: 'build_test',
    applyRewards: false,
    enforceCooldown: false,
    skipClanWar: true,
    skipQuestTracking: true,
    preRenderMode: 'final_only',
    battleKind: 'build_test',
    channelId: opts.channelId || null,
  };

  if (mode === 'single') {
    const sim = await simulateBattle(profileA, profileB, simOptions);
    const winnerSlot = sim.winnerRole === 'attacker' ? slotA : slotB;
    const loserSlot = winnerSlot === slotA ? slotB : slotA;
    const imageUrl = sim.finalImageWebpUrl || sim.frame1Url || sim.reportImageUrl || '';
    const webLogUrl = sim.webLogUrl || '';
    const title = `${em('su_crossed_swords')} ĐẤU THỬ BỘ TRANG BỊ — Bộ ${slotA} vs Bộ ${slotB}`;
    const descLines = [
      `• **Kết quả (1 Trận):** **Bộ ${winnerSlot}** chiến thắng **Bộ ${loserSlot}** sau **${sim.turnCount} lượt**!`,
      `• **Bộ ${slotA}:** ${sim.combatants?.attacker?.petName || profileA.pet.pet_name || profileA.pet.pet_type} (HP cuối: ${Number(sim.finalHp?.attacker || 0).toLocaleString('vi-VN')})`,
      `• **Bộ ${slotB}:** ${sim.combatants?.defender?.petName || profileB.pet.pet_name || profileB.pet.pet_type} (HP cuối: ${Number(sim.finalHp?.defender || 0).toLocaleString('vi-VN')})`,
      webLogUrl ? `• **Nhật ký chi tiết:** [Mở Web Log](${webLogUrl})` : null,
      '• *Lưu ý: Đấu thử không tốn thể lực và không ảnh hưởng Linh Thạch, Nhiệm Vụ hay Gia Tộc.*',
    ].filter(Boolean);

    return {
      success: true,
      status: 200,
      mode: 'single',
      slot_a: slotA,
      slot_b: slotB,
      winner_slot: winnerSlot,
      turn_count: sim.turnCount,
      image_url: imageUrl,
      web_log_url: webLogUrl,
      has_image: imageUrl ? 'true' : 'false',
      title,
      description: descLines.join('\n'),
      message: descLines.join('\n'),
    };
  }

  // series10: 5 ván Bộ A đi trước + 5 ván Bộ B đi trước, cộng 1 trận mẫu có Battle Card & Web Log
  let winsA = 0;
  let winsB = 0;
  let totalTurns = 0;
  let totalDmgA = 0;
  let totalDmgB = 0;

  for (let i = 0; i < 10; i += 1) {
    const aFirst = i < 5;
    const atk = await compileCombatant(aFirst ? profileA : profileB, 'attacker');
    const def = await compileCombatant(aFirst ? profileB : profileA, 'defender');
    const fastRes = simulateBattleFast(atk, def, { maxTurns: 60, mode: 'build_test' });
    totalTurns += Number(fastRes.turnCount || 0);
    const dmgToDef = Number(
      fastRes.attackerDmgDealt
      ?? Math.max(0, Number(def.maxHp || 0) - Math.max(0, Number(def.currentHp || 0))),
    );
    const dmgToAtk = Number(
      fastRes.defenderDmgDealt
      ?? Math.max(0, Number(atk.maxHp || 0) - Math.max(0, Number(atk.currentHp || 0))),
    );
    if (aFirst) {
      totalDmgA += dmgToDef;
      totalDmgB += dmgToAtk;
      if (fastRes.attackerWon) winsA += 1;
      else winsB += 1;
    } else {
      totalDmgB += dmgToDef;
      totalDmgA += dmgToAtk;
      if (fastRes.attackerWon) winsB += 1;
      else winsA += 1;
    }
  }

  const sampleSim = await simulateBattle(profileA, profileB, simOptions);
  const winRateA = Math.round((winsA / 10) * 100);
  const winRateB = 100 - winRateA;
  const winnerSlot = winsA >= winsB ? slotA : slotB;
  const avgTurns = Number((totalTurns / 10).toFixed(1));
  const avgDmgA = Math.round(totalDmgA / 10);
  const avgDmgB = Math.round(totalDmgB / 10);
  const imageUrl = sampleSim.finalImageWebpUrl || sampleSim.frame1Url || sampleSim.reportImageUrl || '';
  const webLogUrl = sampleSim.webLogUrl || '';

  const title = `${em('su_crossed_swords')} ĐẤU THỬ 10 TRẬN — Bộ ${slotA} vs Bộ ${slotB}`;
  const descLines = [
    `• **Tỷ số 10 Ván (5 lượt đi trước mỗi bên):** **Bộ ${slotA}** \`${winsA} - ${winsB}\` **Bộ ${slotB}**`,
    `• **Tỷ lệ thắng:** Bộ ${slotA} **${winRateA}%** vs Bộ ${slotB} **${winRateB}%** • **Trung bình:** ${avgTurns} lượt/ván`,
    `• **Sát thương TB gây ra:** Bộ ${slotA} \`${avgDmgA.toLocaleString('vi-VN')}\` vs Bộ ${slotB} \`${avgDmgB.toLocaleString('vi-VN')}\``,
    webLogUrl ? `• **Trận mẫu chi tiết:** [Mở Web Log](${webLogUrl})` : null,
    '• *Lưu ý: Đấu thử không tốn thể lực và không ảnh hưởng Linh Thạch, Nhiệm Vụ hay Gia Tộc.*',
  ].filter(Boolean);

  return {
    success: true,
    status: 200,
    mode: 'series10',
    slot_a: slotA,
    slot_b: slotB,
    winner_slot: winnerSlot,
    wins_a: winsA,
    wins_b: winsB,
    win_rate_a_pct: winRateA,
    win_rate_b_pct: winRateB,
    avg_turns: avgTurns,
    avg_dmg_a: avgDmgA,
    avg_dmg_b: avgDmgB,
    image_url: imageUrl,
    web_log_url: webLogUrl,
    has_image: imageUrl ? 'true' : 'false',
    title,
    description: descLines.join('\n'),
    message: descLines.join('\n'),
  };
}
