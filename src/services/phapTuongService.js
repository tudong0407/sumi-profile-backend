/**
 * src/services/phapTuongService.js
 * « Pháp Tướng Thức Tỉnh », « Linh Nguyên » & « Thái Sơ Pháp Tướng » (300% -> 400% MAX) — SuMi Ver 2.5/2.6:
 *  - 7 Linh Nguyên tiers with 5:1 (+1) / 25:1 (+2) cross-tier synthesis & STRICT Hồn Nguyên hard-lock (`HON_NGUYEN_SYNTHESIS_LOCKED`).
 *  - Permanent branch lock (`b1 | b2 | b3`) at 100% -> 10 upgrades to 200% -> Thái Sơ Ascension (all 3/3 branches) 300% -> 400% MAX.
 *  - ALL 4 Mandatory Anti-Exploit Guards (Guards 1, 2, 3 here; Guard 4 pre-cap routing in statsCompiler.js & haxEngine.js):
 *    1. Pet Wallet >= 10m Maturity Check (`0%`-Tax Loop Blocker)
 *    2. UTC+7 Daily Snapshot Anti-`23:59` Pet Swap
 *    3. Fodder Pet Safety Lock (Active / Loadout-Team-Tower-Party / Explorer / Shop Staff / Signature Relic Owner) + 100% `pet_wallet_lt` 0%-Tax Auto-Refund + Auto-Unequip
 *    4. 1-of-1 Server Protection (Unique/Chân Thần/Hồn Nguyên NEVER sacrifice 1-of-1 pets; require 2 Mythic !is_unique fodder + stones + large TT)
 *  - ZERO Unicode pictograph emojis; single-level `\u00A0\u00A0↳` sub-items only.
 */

import { supabase as _supabase } from '../config/supabase.js';
import {
  PET_BY_TYPE,
  V26_SIGNATURE_BY_ID,
  PHAP_TUONG_MAX_UPGRADE_LEVEL,
  THAI_SO_MAX_UPGRADE_LEVEL,
  PHAP_TUONG_BASE_POWER_PCT,
  PHAP_TUONG_MAX_BASE_POWER_PCT,
  THAI_SO_BASE_POWER_PCT,
  THAI_SO_MAX_POWER_PCT,
  PHAP_TUONG_STEP_POWER_PCT,
  LINH_NGUYEN_SYNTHESIS_RATIOS,
  LINH_NGUYEN_TIERS,
  LINH_NGUYEN_BY_ID,
  LINH_NGUYEN_BY_TIER_KEY,
  PHAP_TUONG_BRANCHES_BY_ELEMENT,
  normalizeElementSlug,
  resolvePetLinhNguyenTierKey,
  getPhapTuongIconMeta,
  getPhapTuongUpgradeCost,
  getThaiSoAscensionCost,
  computePhapTuongEffects,
} from '../data/catalog.js';
import { em, phapTuongEmoji, linhNguyenEmoji } from '../config/emojiHelper.js';
import { withGlobalUserLock, parsePositiveSafeInt } from '../utils/userMutex.js';
import {
  adjustUserLinhThachAtomic,
  adjustUserRedGoldCrystalsAtomic,
  adjustInventoryQtyAtomic,
} from '../utils/atomicLedger.js';
import { invalidateInventoryCache } from './inventoryService.js';

let supabase = _supabase;
let memStore = null;

export function __setSupabaseMockForPhapTuong(mockClient) {
  memStore = null;
  supabase = mockClient === undefined ? _supabase : mockClient;
}

export const WALLET_MATURITY_MIN_MINUTES = 10;
const VN_UTC_OFFSET_MS = 7 * 60 * 60 * 1000;

export function getVnDateKey(now = new Date()) {
  const d = now instanceof Date ? now : new Date(now);
  const ms = Number.isFinite(d.getTime()) ? d.getTime() : Date.now();
  return new Date(ms + VN_UTC_OFFSET_MS).toISOString().slice(0, 10);
}

/**
 * In-memory test store for deterministic unit & anti-exploit testing (no live DB mutation).
 */
export function __resetPhapTuongTestStore(seedUsers = null) {
  if (seedUsers === null) {
    supabase = _supabase;
    memStore = null;
    return;
  }
  supabase = null;
  memStore = new Map();
  for (const [uid, data] of Object.entries(seedUsers || {})) {
    const cleanUid = String(uid);
    const lt = Number(data.linh_thach ?? data.spirit_stones ?? 0);
    memStore.set(cleanUid, {
      user: {
        user_id: cleanUid,
        username: data.username || `User_${cleanUid}`,
        linh_thach: lt,
        spirit_stones: lt,
        red_gold_crystals: Number(data.red_gold_crystals || 0),
      },
      inventory: { ...(data.inventory || {}) },
      pets: (data.pets || []).map((p) => ({
        ...p,
        pet_id: Number(p.pet_id),
        wallet_lt: Number(p.pet_wallet_lt ?? p.wallet_lt ?? 0),
        pet_wallet_lt: Number(p.pet_wallet_lt ?? p.wallet_lt ?? 0),
        wallet_deposited_at: p.wallet_deposited_at || p.last_deposit_at || null,
        last_deposit_at: p.last_deposit_at || null,
        quantity: Number(p.quantity ?? 1),
        discontent: Number(p.discontent ?? 0),
      })),
      petItems: (data.petItems || []).map((it, idx) => ({
        id: it.id ?? (idx + 1),
        user_id: cleanUid,
        ...it,
      })),
      domains: (data.domains || []).map((d, idx) => ({
        id: d.id ?? (idx + 1),
        user_id: cleanUid,
        ...d,
      })),
      phapTuong: new Map(
        Object.entries(data.phapTuong || {}).map(([pid, row]) => [String(pid), { ...row, pet_id: Number(pid) }]),
      ),
      dailyLedger: new Map(
        Object.entries(data.dailyLedger || {}).map(([dateVn, row]) => [String(dateVn), { ...row }]),
      ),
      loadoutPetIds: new Set((data.loadoutPetIds || []).map((x) => String(x))),
      teamTowerPetIds: new Set((data.teamTowerPetIds || []).map((x) => String(x))),
      partyPetIds: new Set((data.partyPetIds || []).map((x) => String(x))),
      explorerPetIds: new Set((data.explorerPetIds || []).map((x) => String(x))),
      shopStaffPetIds: new Set((data.shopStaffPetIds || []).map((x) => String(x))),
    });
  }
}

export function __getPhapTuongTestState(userId) {
  if (!memStore) return null;
  const s = memStore.get(String(userId));
  if (!s) return null;
  return {
    user: { ...s.user },
    inventory: { ...s.inventory },
    pets: s.pets.map((p) => ({ ...p })),
    petItems: s.petItems.map((i) => ({ ...i })),
    domains: s.domains.map((d) => ({ ...d })),
    phapTuong: Object.fromEntries([...s.phapTuong.entries()].map(([k, v]) => [k, { ...v }])),
    dailyLedger: Object.fromEntries([...s.dailyLedger.entries()].map(([k, v]) => [k, { ...v }])),
  };
}

function normalizeLinhNguyenMeta(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return null;
  if (LINH_NGUYEN_BY_ID[s]) return LINH_NGUYEN_BY_ID[s];
  if (LINH_NGUYEN_BY_TIER_KEY[s]) return LINH_NGUYEN_BY_TIER_KEY[s];
  const alias = {
    pham: 'linh_nguyen_pham',
    linh: 'linh_nguyen_linh',
    tien: 'linh_nguyen_tien',
    than_thoai: 'linh_nguyen_than_thoai',
    doc_nhat: 'linh_nguyen_doc_nhat',
    chan_than: 'linh_nguyen_chan_than',
    hon_nguyen: 'linh_nguyen_hon_nguyen',
  };
  return alias[s] ? LINH_NGUYEN_BY_ID[alias[s]] : null;
}

/**
 * Pure guard evaluator for Guards 1 & 2 (Pet Wallet >= 10m maturity + UTC+7 Daily Snapshot).
 */
export function evaluateLinhNguyenAccrualGuards({ pet, now = new Date(), existingDailySnapshot = null }) {
  if (!pet) {
    return { ok: false, error: 'PET_NOT_FOUND', message: 'Không tìm thấy Linh Thú hợp lệ.' };
  }

  const nowMs = (now instanceof Date ? now : new Date(now)).getTime();
  const dateVn = getVnDateKey(new Date(nowMs));
  const discontent = Number(pet.discontent ?? 0);
  if (discontent > 0) {
    return {
      ok: false,
      error: 'DISCONTENT_REQUIRED_ZERO',
      date_vn: dateVn,
      discontent,
      message: `Linh Thú đang có Độ Khó Chịu **${discontent}%** (yêu cầu **0% Khó Chịu** để tích lũy Linh Nguyên).`,
    };
  }

  const walletLt = Number(pet.pet_wallet_lt ?? pet.wallet_lt ?? 0);
  if (walletLt <= 0) {
    return {
      ok: false,
      error: 'PET_WALLET_EMPTY',
      date_vn: dateVn,
      message: 'Ví tiêu vặt của Linh Thú đang trống — cần có số dư trong ví để tích lũy Linh Nguyên.',
    };
  }

  // Guard 1: Pet Wallet >= 10m Maturity Check (0%-Tax Loop Blocker)
  // Always use the LATEST valid deposit timestamp across BOTH wallet_deposited_at and last_deposit_at
  const depCandidates = [pet.wallet_deposited_at, pet.last_deposit_at]
    .map((raw) => (raw ? new Date(raw).getTime() : NaN))
    .filter((ms) => Number.isFinite(ms));
  const depositedMs = depCandidates.length > 0 ? Math.max(...depCandidates) : NaN;
  const heldMinutes = Number.isFinite(depositedMs) ? (nowMs - depositedMs) / 60000 : -1;
  if (!Number.isFinite(depositedMs) || heldMinutes < WALLET_MATURITY_MIN_MINUTES) {
    return {
      ok: false,
      error: 'WALLET_MATURITY_LOCKED',
      date_vn: dateVn,
      held_minutes: Math.max(0, Number.isFinite(heldMinutes) ? Number(heldMinutes.toFixed(2)) : 0),
      required_minutes: WALLET_MATURITY_MIN_MINUTES,
      message: `Số dư nạp vào Ví Pet cần giữ tối thiểu **${WALLET_MATURITY_MIN_MINUTES} phút** (chống vòng lặp nạp-rút 0% thuế) trước khi tích lũy Linh Nguyên!`,
    };
  }

  // Guard 2: UTC+7 Daily Snapshot Anti-23:59 Pet Swap
  if (existingDailySnapshot && String(existingDailySnapshot.date_vn || '') === dateVn) {
    const snapPetId = String(existingDailySnapshot.snapshot_pet_id ?? existingDailySnapshot.pet_id ?? '');
    if (snapPetId && snapPetId !== String(pet.pet_id)) {
      return {
        ok: false,
        error: 'DAILY_SNAPSHOT_PET_MISMATCH',
        date_vn: dateVn,
        snapshot_pet_id: snapPetId,
        requested_pet_id: String(pet.pet_id),
        message: `Chốt sổ Linh Nguyên ngày **${dateVn}** (UTC+7) đã khóa vào Linh Thú \`#${snapPetId}\` — không thể đổi Pet sát giờ 23:59 để chuyển hướng tích lũy!`,
      };
    }
    if (existingDailySnapshot.claimed !== false) {
      return {
        ok: false,
        error: 'DAILY_LINH_NGUYEN_ALREADY_CLAIMED',
        date_vn: dateVn,
        snapshot_pet_id: snapPetId || String(pet.pet_id),
        message: `Bạn đã nhận tích lũy Linh Nguyên hôm nay (**${dateVn}**, UTC+7) rồi!`,
      };
    }
  }

  return {
    ok: true,
    date_vn: dateVn,
    held_minutes: Number(heldMinutes.toFixed(2)),
    tier_key: resolvePetLinhNguyenTierKey(pet),
  };
}

/**
 * Pure Guard 3 validator: checks whether a candidate fodder pet is protected by ANY of the 5 safety locks.
 */
export function evaluateFodderPetSafetyLock(fodderPet, context = {}) {
  if (!fodderPet) {
    return { locked: true, error: 'FODDER_PET_NOT_FOUND', message: 'Không tìm thấy Linh Thú phôi.' };
  }
  const pidStr = String(fodderPet.pet_id);
  const targetPidStr = String(context.targetPetId ?? '');

  // (a) Active / equipped or same as target
  if (fodderPet.is_active || pidStr === targetPidStr) {
    return {
      locked: true,
      error: 'FODDER_PET_ACTIVE_OR_EQUIPPED',
      pet_id: fodderPet.pet_id,
      message: `Không thể hiến tế **${fodderPet.pet_name || fodderPet.pet_type}** vì đang được trang bị làm Linh Thú xuất chiến!`,
    };
  }

  // (b) In any Tower / Team / Party / Loadout slot
  const inLoadout = Boolean(
    context.loadoutPetIds?.has(pidStr)
    || context.teamTowerPetIds?.has(pidStr)
    || context.partyPetIds?.has(pidStr)
    || fodderPet.in_loadout
    || fodderPet.in_team_tower
    || fodderPet.in_party,
  );
  if (inLoadout) {
    return {
      locked: true,
      error: 'FODDER_PET_IN_LOADOUT_OR_TEAM',
      pet_id: fodderPet.pet_id,
      message: `Không thể hiến tế **${fodderPet.pet_name || fodderPet.pet_type}** vì đang nằm trong Bộ Trang Bị / Tam Thú Thần Tháp / Tổ Đội!`,
    };
  }

  // (c) Busy on /explorer
  if (String(fodderPet.status || '').toLowerCase() === 'exploring' || context.explorerPetIds?.has(pidStr)) {
    return {
      locked: true,
      error: 'FODDER_PET_BUSY_EXPLORING',
      pet_id: fodderPet.pet_id,
      message: `Không thể hiến tế **${fodderPet.pet_name || fodderPet.pet_type}** vì đang bận đi Thám Hiểm (\`/explorer\`)!`,
    };
  }

  // (d) Assigned as /quanli shop staff
  if (context.shopStaffPetIds?.has(pidStr) || fodderPet.is_shop_staff) {
    return {
      locked: true,
      error: 'FODDER_PET_SHOP_STAFF',
      pet_id: fodderPet.pet_id,
      message: `Không thể hiến tế **${fodderPet.pet_name || fodderPet.pet_type}** vì đang làm Nhân Viên tại Phố Thương Mại (\`/quanli\`)!`,
    };
  }

  // (e) Owns ANY Cứu Cực Signature Relic (`user_pet_items` with `signature_pet_type === pet.pet_type`)
  const userPetItems = Array.isArray(context.userPetItems) ? context.userPetItems : [];
  const ownedSigRelic = userPetItems.find((it) => {
    const sigMeta = V26_SIGNATURE_BY_ID[it.item_id];
    return sigMeta && sigMeta.signature_pet_type === fodderPet.pet_type && Number(it.quantity ?? 1) > 0;
  });
  if (ownedSigRelic) {
    return {
      locked: true,
      error: 'FODDER_PET_OWNS_SIGNATURE_RELIC',
      pet_id: fodderPet.pet_id,
      signature_item_id: ownedSigRelic.item_id,
      message: `Không thể hiến tế **${fodderPet.pet_name || fodderPet.pet_type}** vì đang sở hữu Cứu Cực Trấn Bảo (\`${ownedSigRelic.item_id}\`)!`,
    };
  }

  return { locked: false };
}

/**
 * Helper to lock a daily UTC+7 snapshot pet before claim (used by daily rollover / tests).
 */
export async function lockDailyLinhNguyenSnapshot(userId, petId, now = new Date()) {
  const cleanId = String(userId || '').trim();
  const pid = Number(petId);
  if (!cleanId || !Number.isFinite(pid)) {
    return { success: false, status: 400, error: 'INVALID_PARAMS', message: 'Thiếu userId hoặc petId hợp lệ.' };
  }
  const dateVn = getVnDateKey(now);
  if (memStore) {
    const st = memStore.get(cleanId);
    if (!st) return { success: false, status: 404, error: 'USER_NOT_FOUND', message: 'Không tìm thấy hồ sơ.' };
    if (!st.dailyLedger.has(dateVn)) {
      st.dailyLedger.set(dateVn, { date_vn: dateVn, snapshot_pet_id: pid, pet_id: pid, claimed: false });
    }
    return { success: true, date_vn: dateVn, snapshot: { ...st.dailyLedger.get(dateVn) } };
  }
  if (!supabase) return { success: false, status: 503, error: 'DB_UNAVAILABLE', message: 'Cơ sở dữ liệu chưa sẵn sàng.' };
  const { data: existing } = await supabase
    .from('user_linh_nguyen_ledger')
    .select('*')
    .eq('user_id', cleanId)
    .eq('date_vn', dateVn)
    .maybeSingle();
  if (existing) return { success: true, date_vn: dateVn, snapshot: existing };
  const { data: inserted, error } = await supabase
    .from('user_linh_nguyen_ledger')
    .insert({ user_id: cleanId, date_vn: dateVn, snapshot_pet_id: pid, pet_id: pid, amount: 0, source: 'snapshot_lock' })
    .select('*')
    .single();
  if (error) return { success: false, status: 500, error: 'SNAPSHOT_LOCK_FAILED', message: error.message };
  return { success: true, date_vn: dateVn, snapshot: inserted };
}

async function loadUserPhapTuongBundle(cleanId) {
  if (memStore) {
    const s = memStore.get(cleanId);
    if (!s) return null;
    return {
      isMem: true,
      mem: s,
      user: s.user,
      inventory: s.inventory,
      pets: s.pets,
      petItems: s.petItems,
      domains: s.domains,
      phapTuongMap: s.phapTuong,
      dailyLedgerMap: s.dailyLedger,
      locks: {
        loadoutPetIds: s.loadoutPetIds,
        teamTowerPetIds: s.teamTowerPetIds,
        partyPetIds: s.partyPetIds,
        explorerPetIds: s.explorerPetIds,
        shopStaffPetIds: s.shopStaffPetIds,
      },
    };
  }
  if (!supabase) return { dbUnavailable: true };

  const [userRes, invRes, petsRes, itemsRes, ptRes, loadoutsRes, teamTowerRes, expRes] = await Promise.all([
    supabase.from('users').select('user_id, username, linh_thach, red_gold_crystals').eq('user_id', cleanId).maybeSingle(),
    supabase.from('user_inventory').select('item_id, quantity').eq('user_id', cleanId),
    supabase.from('user_pets').select('*').eq('user_id', cleanId),
    supabase.from('user_pet_items').select('id, item_id, quantity, equipped_to_pet, slot').eq('user_id', cleanId),
    supabase.from('user_pet_phap_tuong').select('*').eq('user_id', cleanId),
    supabase.from('user_loadouts').select('pet_id').eq('user_id', cleanId),
    supabase.from('user_team_tower').select('slot1_pet_id, slot2_pet_id, slot3_pet_id').eq('user_id', cleanId).maybeSingle(),
    supabase.from('explorer_expeditions').select('pet_id, status').eq('user_id', cleanId),
  ]);

  // Fail-closed: NEVER treat any DB/lock query error as unlocked!
  const queryChecks = [
    ['users', userRes],
    ['user_inventory', invRes],
    ['user_pets', petsRes],
    ['user_pet_items', itemsRes],
    ['user_pet_phap_tuong', ptRes],
    ['user_loadouts', loadoutsRes],
    ['user_team_tower', teamTowerRes],
    ['explorer_expeditions', expRes],
  ];
  for (const [tbl, res] of queryChecks) {
    if (res?.error) {
      throw new Error(`Fail-closed DB query error on ${tbl}: ${res.error.message || String(res.error)}`);
    }
  }

  if (!userRes?.data) return null;

  const pets = petsRes?.data || [];
  const petIds = pets.map((p) => p.pet_id).filter((id) => id !== undefined && id !== null);
  let shopStaffPetIds = new Set();
  if (petIds.length > 0) {
    const staffRes = await supabase
      .from('user_shop_staff')
      .select('pet_id')
      .in('pet_id', petIds);
    if (staffRes?.error) {
      throw new Error(`Fail-closed DB query error on user_shop_staff: ${staffRes.error.message || String(staffRes.error)}`);
    }
    shopStaffPetIds = new Set((staffRes?.data || []).map((st) => String(st.pet_id)));
  }

  const inventory = {};
  for (const row of (invRes?.data || [])) {
    inventory[row.item_id] = Number(row.quantity || 0);
  }
  const phapTuongMap = new Map();
  for (const row of (ptRes?.data || [])) {
    phapTuongMap.set(String(row.pet_id), row);
  }

  const loadoutPetIds = new Set();
  for (const l of (loadoutsRes?.data || [])) {
    if (l.pet_id != null) loadoutPetIds.add(String(l.pet_id));
  }
  const teamTowerPetIds = new Set();
  if (teamTowerRes?.data) {
    for (const k of ['slot1_pet_id', 'slot2_pet_id', 'slot3_pet_id']) {
      if (teamTowerRes.data[k] != null) teamTowerPetIds.add(String(teamTowerRes.data[k]));
    }
  }
  const explorerPetIds = new Set();
  for (const e of (expRes?.data || [])) {
    const st = String(e.status || '').toLowerCase();
    const isFinished = st === 'completed' || st === 'claimed' || st === 'cancelled';
    const isInFlight = st === 'active' || (!isFinished && st !== '');
    if (isInFlight && e.pet_id != null) {
      explorerPetIds.add(String(e.pet_id));
    }
  }

  return {
    isMem: false,
    user: userRes.data,
    inventory,
    pets,
    petItems: itemsRes?.data || [],
    domains: [],
    phapTuongMap,
    dailyLedgerMap: null,
    locks: {
      loadoutPetIds,
      teamTowerPetIds,
      partyPetIds: new Set(),
      explorerPetIds,
      shopStaffPetIds,
    },
  };
}

export async function getPhapTuongHub(userId) {
  const cleanId = String(userId || '').trim();
  if (!cleanId) return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'Thiếu userId hợp lệ.' };

  const bundle = await loadUserPhapTuongBundle(cleanId);
  if (bundle?.dbUnavailable) return { success: false, status: 503, error: 'DB_UNAVAILABLE', message: 'Cơ sở dữ liệu chưa sẵn sàng.' };
  if (!bundle) return { success: false, status: 404, error: 'USER_NOT_FOUND', message: 'Không tìm thấy hồ sơ người chơi.' };

  const balances = LINH_NGUYEN_TIERS.map((t) => ({
    id: t.id,
    tier_key: t.tier_key,
    name_vi: t.name_vi,
    rank: t.rank,
    canCraftFromLower: t.canCraftFromLower,
    quantity: Number(bundle.inventory[t.id] || 0),
    emoji: linhNguyenEmoji(t.id),
  }));

  const petSummaries = bundle.pets.map((p) => {
    const pt = bundle.phapTuongMap.get(String(p.pet_id)) || null;
    const tierKey = resolvePetLinhNguyenTierKey(p);
    const catPet = PET_BY_TYPE[p.pet_type];
    const element = p.element || catPet?.element || 'Hỗn Độn';
    const effects = pt ? computePhapTuongEffects({ ...pt, element, tier_key: tierKey }) : null;
    const iconMeta = pt
      ? getPhapTuongIconMeta({ element, tierKey, branchKey: pt.branch_key, isThaiSo: pt.is_thai_so })
      : null;
    return {
      pet_id: p.pet_id,
      pet_type: p.pet_type,
      pet_name: p.pet_name || catPet?.pet_name || p.pet_type,
      element,
      tier_key: tierKey,
      awakened: Boolean(pt),
      branch_key: pt?.branch_key || null,
      branch_locked: Boolean(pt?.branch_locked),
      power_pct: pt ? Number(pt.power_pct || 100) : 0,
      upgrade_level: pt ? Number(pt.upgrade_level || 0) : 0,
      is_thai_so: Boolean(pt?.is_thai_so),
      thai_so_level: pt ? Number(pt.thai_so_level || 0) : 0,
      icon_meta: iconMeta,
      effects,
    };
  });

  const lines = [
    `${em('su_realm_star')} **PHÁP TƯỚNG THỨC TỈNH & THÁI SƠ PHÁP TƯỚNG**`,
    `• **Kho Linh Nguyên (7 Bậc):**`,
    ...balances.map((b) => `\u00A0\u00A0↳ ${b.emoji} **${b.name_vi}:** \`${b.quantity}\`${b.tier_key === 'hon_nguyen' ? ' *(Khóa cứng — không ghép từ bậc thấp)*' : ''}`),
    `• **Linh Thú đã thức tỉnh:** **${petSummaries.filter((x) => x.awakened).length}/${petSummaries.length}**`,
  ];

  return {
    success: true,
    user_id: cleanId,
    linh_thach: Number(bundle.user.linh_thach || 0),
    red_gold_crystals: Number(bundle.user.red_gold_crystals || 0),
    linh_nguyen_balances: balances,
    pets: petSummaries,
    message: lines.join('\n'),
  };
}

export async function accrueLinhNguyenFromPetWallet(userId, payload = {}) {
  const cleanId = String(userId || '').trim();
  if (!cleanId) return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'Thiếu userId hợp lệ.' };

  return withGlobalUserLock(cleanId, async () => {
    const bundle = await loadUserPhapTuongBundle(cleanId);
    if (bundle?.dbUnavailable) return { success: false, status: 503, error: 'DB_UNAVAILABLE', message: 'Cơ sở dữ liệu chưa sẵn sàng.' };
    if (!bundle) return { success: false, status: 404, error: 'USER_NOT_FOUND', message: 'Không tìm thấy hồ sơ người chơi.' };

    const now = payload.now instanceof Date ? payload.now : (payload.now ? new Date(payload.now) : new Date());
    const dateVn = getVnDateKey(now);
    const reqPetId = payload.petId ?? payload.pet_id;
    const pet = reqPetId !== undefined && reqPetId !== null
      ? bundle.pets.find((p) => String(p.pet_id) === String(reqPetId))
      : (bundle.pets.find((p) => p.is_active) || bundle.pets[0]);

    let existingSnap = null;
    if (bundle.isMem) {
      existingSnap = bundle.dailyLedgerMap.get(dateVn) || null;
    } else {
      const { data } = await supabase
        .from('user_linh_nguyen_ledger')
        .select('*')
        .eq('user_id', cleanId)
        .eq('date_vn', dateVn)
        .maybeSingle();
      existingSnap = data ? { ...data, claimed: Number(data.amount || 0) > 0 } : null;
    }

    const guard = evaluateLinhNguyenAccrualGuards({ pet, now, existingDailySnapshot: existingSnap });
    if (!guard.ok) {
      return {
        success: false,
        status: 400,
        error: guard.error,
        date_vn: guard.date_vn,
        held_minutes: guard.held_minutes,
        required_minutes: guard.required_minutes,
        snapshot_pet_id: guard.snapshot_pet_id,
        message: guard.message,
      };
    }

    const lnMeta = LINH_NGUYEN_BY_TIER_KEY[guard.tier_key] || LINH_NGUYEN_BY_TIER_KEY.common;
    const grantQty = Math.max(1, Math.min(5, Math.floor(Number(payload.amount || 1))));

    if (bundle.isMem) {
      bundle.mem.inventory[lnMeta.id] = Number(bundle.mem.inventory[lnMeta.id] || 0) + grantQty;
      bundle.mem.dailyLedger.set(dateVn, {
        date_vn: dateVn,
        snapshot_pet_id: Number(pet.pet_id),
        pet_id: Number(pet.pet_id),
        tier_key: guard.tier_key,
        linh_nguyen_item_id: lnMeta.id,
        amount: grantQty,
        claimed: true,
      });
      return {
        success: true,
        date_vn: dateVn,
        pet_id: pet.pet_id,
        tier_key: guard.tier_key,
        linh_nguyen_id: lnMeta.id,
        granted_qty: grantQty,
        new_qty: bundle.mem.inventory[lnMeta.id],
        held_minutes: guard.held_minutes,
        message: `${linhNguyenEmoji(lnMeta.id)} Đã tích lũy **+${grantQty}× ${lnMeta.name_vi}** từ Ví Pet ngày **${dateVn}** (UTC+7)!`,
      };
    }

    const ledgerRow = {
      user_id: cleanId,
      date_vn: dateVn,
      snapshot_pet_id: Number(pet.pet_id),
      pet_id: Number(pet.pet_id),
      tier_key: guard.tier_key,
      linh_nguyen_item_id: lnMeta.id,
      amount: grantQty,
      source: 'pet_wallet_daily',
    };
    if (existingSnap && existingSnap.id) {
      const { error: uErr } = await supabase
        .from('user_linh_nguyen_ledger')
        .update({ amount: grantQty, tier_key: guard.tier_key, linh_nguyen_item_id: lnMeta.id, source: 'pet_wallet_daily' })
        .eq('id', existingSnap.id);
      if (uErr) throw new Error(`Ledger update failed: ${uErr.message}`);
    } else {
      const { error: iErr } = await supabase.from('user_linh_nguyen_ledger').insert(ledgerRow);
      if (iErr) {
        return {
          success: false,
          status: 400,
          error: 'DAILY_LINH_NGUYEN_ALREADY_CLAIMED',
          date_vn: dateVn,
          message: `Bạn đã tích lũy Linh Nguyên ngày **${dateVn}** (UTC+7) rồi!`,
        };
      }
    }

    const invRes = await adjustInventoryQtyAtomic(cleanId, lnMeta.id, 'consumable', grantQty, lnMeta.max_stack, { client: supabase });
    if (!invRes.ok) throw new Error(`Grant Linh Nguyên failed: ${invRes.error}`);
    invalidateInventoryCache(cleanId);

    return {
      success: true,
      date_vn: dateVn,
      pet_id: pet.pet_id,
      tier_key: guard.tier_key,
      linh_nguyen_id: lnMeta.id,
      granted_qty: grantQty,
      new_qty: invRes.newQty,
      held_minutes: guard.held_minutes,
      message: `${linhNguyenEmoji(lnMeta.id)} Đã tích lũy **+${grantQty}× ${lnMeta.name_vi}** từ Ví Pet ngày **${dateVn}** (UTC+7)!`,
    };
  });
}

export async function synthesizeLinhNguyen(userId, payload = {}) {
  const cleanId = String(userId || '').trim();
  if (!cleanId) return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'Thiếu userId hợp lệ.' };

  const sourceMeta = normalizeLinhNguyenMeta(payload.sourceItemId || payload.sourceTier || payload.from);
  const targetMeta = normalizeLinhNguyenMeta(payload.targetItemId || payload.targetTier || payload.to);
  if (!sourceMeta || !targetMeta) {
    return { success: false, status: 400, error: 'INVALID_LINH_NGUYEN_TIER', message: 'Bậc Linh Nguyên nguồn hoặc đích không hợp lệ.' };
  }

  // STRICT HARD LOCK: lower tiers can NEVER synthesize Hồn Nguyên Linh Nguyên!
  if (targetMeta.tier_key === 'hon_nguyen' || !targetMeta.canCraftFromLower) {
    return {
      success: false,
      status: 400,
      error: 'HON_NGUYEN_SYNTHESIS_LOCKED',
      message: `${linhNguyenEmoji('linh_nguyen_hon_nguyen')} **Linh Nguyên • Hồn Nguyên** bị **KHÓA CỨNG** — TUYỆT ĐỐI không thể ghép từ các bậc thấp hơn!`,
    };
  }

  const step = targetMeta.rank - sourceMeta.rank;
  const ratio = LINH_NGUYEN_SYNTHESIS_RATIOS[step];
  if (!ratio) {
    return {
      success: false,
      status: 400,
      error: 'INVALID_SYNTHESIS_STEP',
      message: 'Chỉ hỗ trợ tinh luyện vượt **+1 bậc (5 : 1)** hoặc **+2 bậc (25 : 1)**!',
    };
  }

  const outQty = parsePositiveSafeInt(payload.quantity ?? 1);
  if (outQty === null || outQty > 500) {
    return { success: false, status: 400, error: 'INVALID_QUANTITY', message: 'Số lượng ghép phải là số nguyên từ 1 đến 500.' };
  }

  const totalCost = ratio * outQty;

  return withGlobalUserLock(cleanId, async () => {
    const bundle = await loadUserPhapTuongBundle(cleanId);
    if (bundle?.dbUnavailable) return { success: false, status: 503, error: 'DB_UNAVAILABLE', message: 'Cơ sở dữ liệu chưa sẵn sàng.' };
    if (!bundle) return { success: false, status: 404, error: 'USER_NOT_FOUND', message: 'Không tìm thấy hồ sơ người chơi.' };

    const curSrc = Number(bundle.inventory[sourceMeta.id] || 0);
    if (curSrc < totalCost) {
      return {
        success: false,
        status: 400,
        error: 'INSUFFICIENT_LINH_NGUYEN',
        required: totalCost,
        available: curSrc,
        message: `Không đủ **${sourceMeta.name_vi}** (cần **${totalCost}**, hiện có **${curSrc}**).`,
      };
    }

    if (bundle.isMem) {
      bundle.mem.inventory[sourceMeta.id] = curSrc - totalCost;
      bundle.mem.inventory[targetMeta.id] = Number(bundle.mem.inventory[targetMeta.id] || 0) + outQty;
      return {
        success: true,
        source_id: sourceMeta.id,
        target_id: targetMeta.id,
        step,
        ratio,
        consumed_qty: totalCost,
        crafted_qty: outQty,
        remaining_source_qty: bundle.mem.inventory[sourceMeta.id],
        new_target_qty: bundle.mem.inventory[targetMeta.id],
        message: `${linhNguyenEmoji(targetMeta.id)} Đã tinh luyện **${totalCost}× ${sourceMeta.name_vi}** -> **+${outQty}× ${targetMeta.name_vi}** *(tỉ lệ ${ratio}:1)*!`,
      };
    }

    const decRes = await adjustInventoryQtyAtomic(cleanId, sourceMeta.id, 'consumable', -totalCost, null, { client: supabase });
    if (!decRes.ok) {
      return { success: false, status: 400, error: 'INSUFFICIENT_LINH_NGUYEN', message: 'Không đủ Linh Nguyên để tinh luyện.' };
    }
    const incRes = await adjustInventoryQtyAtomic(cleanId, targetMeta.id, 'consumable', outQty, targetMeta.max_stack, { client: supabase });
    if (!incRes.ok) {
      await adjustInventoryQtyAtomic(cleanId, sourceMeta.id, 'consumable', totalCost, null, { client: supabase }).catch(() => {});
      throw new Error(`Craft Linh Nguyên failed: ${incRes.error}`);
    }
    invalidateInventoryCache(cleanId);

    return {
      success: true,
      source_id: sourceMeta.id,
      target_id: targetMeta.id,
      step,
      ratio,
      consumed_qty: totalCost,
      crafted_qty: outQty,
      remaining_source_qty: decRes.newQty,
      new_target_qty: incRes.newQty,
      message: `${linhNguyenEmoji(targetMeta.id)} Đã tinh luyện **${totalCost}× ${sourceMeta.name_vi}** -> **+${outQty}× ${targetMeta.name_vi}** *(tỉ lệ ${ratio}:1)*!`,
    };
  });
}

export async function awakenPhapTuong(userId, payload = {}) {
  const cleanId = String(userId || '').trim();
  if (!cleanId) return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'Thiếu userId hợp lệ.' };

  const branchKey = String(payload.branchKey || payload.branch_key || '').trim().toLowerCase();
  if (!['b1', 'b2', 'b3'].includes(branchKey)) {
    return { success: false, status: 400, error: 'INVALID_BRANCH_KEY', message: 'Nhánh Pháp Tướng phải là `b1`, `b2` hoặc `b3`.' };
  }

  return withGlobalUserLock(cleanId, async () => {
    const bundle = await loadUserPhapTuongBundle(cleanId);
    if (bundle?.dbUnavailable) return { success: false, status: 503, error: 'DB_UNAVAILABLE', message: 'Cơ sở dữ liệu chưa sẵn sàng.' };
    if (!bundle) return { success: false, status: 404, error: 'USER_NOT_FOUND', message: 'Không tìm thấy hồ sơ người chơi.' };

    const petId = payload.petId ?? payload.pet_id;
    const pet = bundle.pets.find((p) => String(p.pet_id) === String(petId));
    if (!pet) return { success: false, status: 404, error: 'PET_NOT_FOUND', message: 'Không tìm thấy Linh Thú này.' };

    // PERMANENT BRANCH LOCK: cannot change or respec once awakened!
    const existing = bundle.phapTuongMap.get(String(pet.pet_id));
    if (existing) {
      return {
        success: false,
        status: 400,
        error: 'PHAP_TUONG_BRANCH_PERMANENTLY_LOCKED',
        locked_branch_key: existing.branch_key,
        message: `Linh Thú **${pet.pet_name || pet.pet_type}** đã thức tỉnh & khóa vĩnh viễn nhánh **${existing.branch_key.toUpperCase()}** — không thể thay đổi hay tẩy lại nhánh!`,
      };
    }

    const tierKey = resolvePetLinhNguyenTierKey(pet);
    const lnMeta = LINH_NGUYEN_BY_TIER_KEY[tierKey] || LINH_NGUYEN_BY_TIER_KEY.common;
    const curLn = Number(bundle.inventory[lnMeta.id] || 0);
    if (curLn < 1) {
      return {
        success: false,
        status: 400,
        error: 'INSUFFICIENT_LINH_NGUYEN',
        required_item_id: lnMeta.id,
        required_qty: 1,
        available_qty: curLn,
        message: `Cần **1× ${lnMeta.name_vi}** đúng phẩm cấp Linh Thú để Thức Tỉnh Pháp Tướng (hiện có **${curLn}**).`,
      };
    }

    const catPet = PET_BY_TYPE[pet.pet_type];
    const element = pet.element || catPet?.element || 'Hỗn Độn';
    const elSlug = normalizeElementSlug(element);
    const branchMeta = (PHAP_TUONG_BRANCHES_BY_ELEMENT[elSlug] || []).find((b) => b.branch_key === branchKey);
    const iconMeta = getPhapTuongIconMeta({ element, tierKey, branchKey, isThaiSo: false });
    const nowIso = new Date().toISOString();

    const nextRow = {
      user_id: cleanId,
      pet_id: Number(pet.pet_id),
      pet_type: pet.pet_type,
      element,
      tier_key: tierKey,
      branch_key: branchKey,
      branch_locked: true,
      power_pct: PHAP_TUONG_BASE_POWER_PCT,
      upgrade_level: 0,
      is_thai_so: false,
      thai_so_level: 0,
      awakened_at: nowIso,
      ascended_thai_so_at: null,
      updated_at: nowIso,
    };

    if (bundle.isMem) {
      bundle.mem.inventory[lnMeta.id] = curLn - 1;
      bundle.mem.phapTuong.set(String(pet.pet_id), nextRow);
    } else {
      const decRes = await adjustInventoryQtyAtomic(cleanId, lnMeta.id, 'consumable', -1, null, { client: supabase });
      if (!decRes.ok) {
        return { success: false, status: 400, error: 'INSUFFICIENT_LINH_NGUYEN', message: 'Không đủ Linh Nguyên để thức tỉnh.' };
      }
      const { error: insErr } = await supabase.from('user_pet_phap_tuong').insert(nextRow);
      if (insErr) {
        await adjustInventoryQtyAtomic(cleanId, lnMeta.id, 'consumable', 1, null, { client: supabase }).catch(() => {});
        throw new Error(`Awaken Pháp Tướng failed: ${insErr.message}`);
      }
      invalidateInventoryCache(cleanId);
    }

    const effects = computePhapTuongEffects(nextRow);
    return {
      success: true,
      phap_tuong: nextRow,
      branch: branchMeta,
      icon_meta: iconMeta,
      effects,
      consumed: { linh_nguyen_id: lnMeta.id, qty: 1 },
      message: `${phapTuongEmoji(iconMeta?.emoji_key, element)} **${pet.pet_name || pet.pet_type}** đã Thức Tỉnh Pháp Tướng **${branchMeta?.name_vi || branchKey}** (**100%** • **Khóa Vĩnh Viễn**)!`,
    };
  });
}

export async function upgradePhapTuong(userId, payload = {}) {
  const cleanId = String(userId || '').trim();
  if (!cleanId) return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'Thiếu userId hợp lệ.' };

  return withGlobalUserLock(cleanId, async () => {
    const bundle = await loadUserPhapTuongBundle(cleanId);
    if (bundle?.dbUnavailable) return { success: false, status: 503, error: 'DB_UNAVAILABLE', message: 'Cơ sở dữ liệu chưa sẵn sàng.' };
    if (!bundle) return { success: false, status: 404, error: 'USER_NOT_FOUND', message: 'Không tìm thấy hồ sơ người chơi.' };

    const petId = payload.petId ?? payload.pet_id;
    const pet = bundle.pets.find((p) => String(p.pet_id) === String(petId));
    if (!pet) return { success: false, status: 404, error: 'PET_NOT_FOUND', message: 'Không tìm thấy Linh Thú này.' };

    const existing = bundle.phapTuongMap.get(String(pet.pet_id));
    if (!existing) {
      return { success: false, status: 400, error: 'PHAP_TUONG_NOT_AWAKENED', message: 'Linh Thú chưa thức tỉnh Pháp Tướng!' };
    }

    const isThaiSo = Boolean(existing.is_thai_so);
    const curStep = isThaiSo ? Number(existing.thai_so_level || 0) : Number(existing.upgrade_level || 0);
    const maxStep = isThaiSo ? THAI_SO_MAX_UPGRADE_LEVEL : PHAP_TUONG_MAX_UPGRADE_LEVEL;

    if (curStep >= maxStep) {
      return {
        success: false,
        status: 400,
        error: isThaiSo ? 'THAI_SO_MAX_LEVEL' : 'PHAP_TUONG_READY_FOR_THAI_SO',
        message: isThaiSo
          ? `**Thái Sơ Pháp Tướng** đã đạt đỉnh tuyệt đối **${THAI_SO_MAX_POWER_PCT}% MAX** (Lv.10)!`
          : `Pháp Tướng đã đạt tối đa **${PHAP_TUONG_MAX_BASE_POWER_PCT}%** (Lv.10) — hãy tiến hành **Thăng Hoa Thái Sơ Pháp Tướng** để mở khóa cả 3/3 nhánh (**300% -> 400%**)!`,
      };
    }

    const tierKey = resolvePetLinhNguyenTierKey(pet);
    const nextStep = curStep + 1;
    const cost = getPhapTuongUpgradeCost(tierKey, nextStep, isThaiSo);

    const curLn = Number(bundle.inventory[cost.linh_nguyen_id] || 0);
    const curLt = Number(bundle.user.linh_thach || 0);
    const curTt = Number(bundle.user.red_gold_crystals || 0);

    if (curLn < cost.linh_nguyen_qty) {
      return { success: false, status: 400, error: 'INSUFFICIENT_LINH_NGUYEN', cost, message: `Cần **${cost.linh_nguyen_qty}×** Linh Nguyên cùng bậc (hiện có **${curLn}**).` };
    }
    if (curLt < cost.lt_cost) {
      return { success: false, status: 400, error: 'INSUFFICIENT_LINH_THACH', cost, message: `Cần **${cost.lt_cost.toLocaleString('vi-VN')} LT** (hiện có **${curLt.toLocaleString('vi-VN')} LT**).` };
    }
    if (cost.tt_cost > 0 && curTt < cost.tt_cost) {
      return { success: false, status: 400, error: 'INSUFFICIENT_CRYSTALS', cost, message: `Cần **${cost.tt_cost} TT** (hiện có **${curTt} TT**).` };
    }

    const nextPowerPct = isThaiSo
      ? Math.min(THAI_SO_MAX_POWER_PCT, THAI_SO_BASE_POWER_PCT + nextStep * PHAP_TUONG_STEP_POWER_PCT)
      : Math.min(PHAP_TUONG_MAX_BASE_POWER_PCT, PHAP_TUONG_BASE_POWER_PCT + nextStep * PHAP_TUONG_STEP_POWER_PCT);

    const updated = {
      ...existing,
      tier_key: tierKey,
      upgrade_level: isThaiSo ? existing.upgrade_level : nextStep,
      thai_so_level: isThaiSo ? nextStep : existing.thai_so_level,
      power_pct: nextPowerPct,
      updated_at: new Date().toISOString(),
    };

    if (bundle.isMem) {
      bundle.mem.inventory[cost.linh_nguyen_id] = curLn - cost.linh_nguyen_qty;
      bundle.mem.user.linh_thach = curLt - cost.lt_cost;
      bundle.mem.user.spirit_stones = bundle.mem.user.linh_thach;
      bundle.mem.user.red_gold_crystals = curTt - cost.tt_cost;
      bundle.mem.phapTuong.set(String(pet.pet_id), updated);
    } else {
      const lnRes = await adjustInventoryQtyAtomic(cleanId, cost.linh_nguyen_id, 'consumable', -cost.linh_nguyen_qty, null, { client: supabase });
      if (!lnRes.ok) return { success: false, status: 400, error: 'INSUFFICIENT_LINH_NGUYEN', message: 'Không đủ Linh Nguyên.' };

      const ltRes = await adjustUserLinhThachAtomic(cleanId, -cost.lt_cost, { client: supabase });
      if (!ltRes.ok) {
        await adjustInventoryQtyAtomic(cleanId, cost.linh_nguyen_id, 'consumable', cost.linh_nguyen_qty, null, { client: supabase }).catch(() => {});
        return { success: false, status: 400, error: 'INSUFFICIENT_LINH_THACH', message: 'Không đủ Linh Thạch.' };
      }

      if (cost.tt_cost > 0) {
        const ttRes = await adjustUserRedGoldCrystalsAtomic(cleanId, -cost.tt_cost, { client: supabase });
        if (!ttRes.ok) {
          await adjustUserLinhThachAtomic(cleanId, cost.lt_cost, { client: supabase }).catch(() => {});
          await adjustInventoryQtyAtomic(cleanId, cost.linh_nguyen_id, 'consumable', cost.linh_nguyen_qty, null, { client: supabase }).catch(() => {});
          return { success: false, status: 400, error: 'INSUFFICIENT_CRYSTALS', message: 'Không đủ Tinh Thạch Hồng Kim.' };
        }
      }

      const { error: uErr } = await supabase
        .from('user_pet_phap_tuong')
        .update({
          upgrade_level: updated.upgrade_level,
          thai_so_level: updated.thai_so_level,
          power_pct: updated.power_pct,
          updated_at: updated.updated_at,
        })
        .eq('user_id', cleanId)
        .eq('pet_id', Number(pet.pet_id));
      if (uErr) throw new Error(`Upgrade Pháp Tướng failed: ${uErr.message}`);
      invalidateInventoryCache(cleanId);
    }

    const effects = computePhapTuongEffects(updated);
    return {
      success: true,
      phap_tuong: updated,
      cost,
      effects,
      message: `${em('su_realm_star')} Đã cường hóa ${isThaiSo ? '**Thái Sơ Pháp Tướng**' : '**Pháp Tướng**'} của **${pet.pet_name || pet.pet_type}** lên **Lv.${nextStep}/10** (**${nextPowerPct}%**)!`,
    };
  });
}

export async function ascendThaiSoPhapTuong(userId, payload = {}) {
  const cleanId = String(userId || '').trim();
  if (!cleanId) return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'Thiếu userId hợp lệ.' };

  return withGlobalUserLock(cleanId, async () => {
    const bundle = await loadUserPhapTuongBundle(cleanId);
    if (bundle?.dbUnavailable) return { success: false, status: 503, error: 'DB_UNAVAILABLE', message: 'Cơ sở dữ liệu chưa sẵn sàng.' };
    if (!bundle) return { success: false, status: 404, error: 'USER_NOT_FOUND', message: 'Không tìm thấy hồ sơ người chơi.' };

    const petId = payload.petId ?? payload.pet_id;
    const targetPet = bundle.pets.find((p) => String(p.pet_id) === String(petId));
    if (!targetPet) return { success: false, status: 404, error: 'PET_NOT_FOUND', message: 'Không tìm thấy Linh Thú mục tiêu.' };

    const existing = bundle.phapTuongMap.get(String(targetPet.pet_id));
    if (!existing) {
      return { success: false, status: 400, error: 'PHAP_TUONG_NOT_AWAKENED', message: 'Linh Thú chưa thức tỉnh Pháp Tướng!' };
    }
    if (existing.is_thai_so) {
      return { success: false, status: 400, error: 'ALREADY_THAI_SO', message: 'Linh Thú đã Thăng Hoa **Thái Sơ Pháp Tướng** rồi!' };
    }
    if (Number(existing.upgrade_level || 0) < PHAP_TUONG_MAX_UPGRADE_LEVEL || Number(existing.power_pct || 0) < PHAP_TUONG_MAX_BASE_POWER_PCT) {
      return {
        success: false,
        status: 400,
        error: 'THAI_SO_REQUIRES_200_PCT',
        current_power_pct: Number(existing.power_pct || 100),
        current_upgrade_level: Number(existing.upgrade_level || 0),
        message: 'Pháp Tướng phải đạt **200% (Lv.10/10)** trước khi Thăng Hoa **Thái Sơ Pháp Tướng**!',
      };
    }

    const tierKey = resolvePetLinhNguyenTierKey(targetPet);
    const cost = getThaiSoAscensionCost(tierKey);

    const rawFodderIds = Array.isArray(payload.fodderPetIds) ? payload.fodderPetIds : (Array.isArray(payload.fodder_pet_ids) ? payload.fodder_pet_ids : []);
    if (rawFodderIds.length !== cost.fodder_count) {
      return {
        success: false,
        status: 400,
        error: 'INVALID_FODDER_COUNT',
        required_fodder_count: cost.fodder_count,
        message: `Cần chọn đúng **${cost.fodder_count}** Linh Thú phôi để Thăng Hoa Thái Sơ!`,
      };
    }

    const consumeCountByPetId = new Map();
    for (const rawFid of rawFodderIds) {
      const fid = String(rawFid);
      consumeCountByPetId.set(fid, (consumeCountByPetId.get(fid) || 0) + 1);
    }

    const fodderEntries = [];
    for (const [fid, consumeCount] of consumeCountByPetId.entries()) {
      const fp = bundle.pets.find((p) => String(p.pet_id) === fid);
      if (!fp) {
        return { success: false, status: 404, error: 'FODDER_PET_NOT_FOUND', pet_id: fid, message: `Không tìm thấy Linh Thú phôi \`#${fid}\`.` };
      }

      const availableQty = Math.max(0, Math.floor(Number(fp.quantity ?? 1)));
      if (availableQty < consumeCount) {
        return {
          success: false,
          status: 400,
          error: 'INVALID_FODDER_COUNT',
          pet_id: fp.pet_id,
          available_quantity: availableQty,
          requested_quantity: consumeCount,
          message: `Linh Thú phôi **${fp.pet_name || fp.pet_type}** chỉ có \`${availableQty}\` bản (không đủ \`${consumeCount}\`)!`,
        };
      }

      // Guard 3: 5-point Fodder Safety Lock
      const safety = evaluateFodderPetSafetyLock(fp, {
        targetPetId: targetPet.pet_id,
        ...bundle.locks,
        userPetItems: bundle.petItems,
      });
      if (safety.locked) {
        return { success: false, status: 400, error: safety.error, pet_id: fp.pet_id, message: safety.message };
      }

      // 1-of-1 Server Protection Rule: NEVER allow sacrificing a Unique / Chân Thần / Hồn Nguyên pet!
      const fodderTier = resolvePetLinhNguyenTierKey(fp);
      const catFodder = PET_BY_TYPE[fp.pet_type];
      const isUniqueOrHigher = Boolean(
        fp.is_unique || catFodder?.is_unique || fp.is_exclusive_fuyumi || fp.is_evolved || fp.is_hon_nguyen
        || ['unique_supreme', 'evolved_supreme', 'hon_nguyen', 'supreme'].includes(fodderTier),
      );
      if (isUniqueOrHigher) {
        return {
          success: false,
          status: 400,
          error: 'FODDER_UNIQUE_PROTECTION_LOCKED',
          pet_id: fp.pet_id,
          message: `Quy tắc bảo vệ Độc Bản 1-of-1: TUYỆT ĐỐI không được hiến tế Linh Thú Độc Nhất / Chân Thần / Hồn Nguyên (**${fp.pet_name || fp.pet_type}**)!`,
        };
      }
      if (fodderTier !== cost.fodder_required_tier_key) {
        return {
          success: false,
          status: 400,
          error: 'FODDER_TIER_MISMATCH',
          pet_id: fp.pet_id,
          expected_tier: cost.fodder_required_tier_key,
          actual_tier: fodderTier,
          message: `Linh Thú phôi **${fp.pet_name || fp.pet_type}** không đúng bậc yêu cầu (\`${cost.fodder_required_tier_key}\`).`,
        };
      }

      const remainingQty = availableQty - consumeCount;
      fodderEntries.push({
        pet: fp,
        consumeCount,
        availableQty,
        remainingQty,
        isLastCopyDeleted: remainingQty <= 0,
      });
    }

    // Resource checks: 5 same-tier Linh Nguyên + ascension stones + TT
    const curLn = Number(bundle.inventory[cost.linh_nguyen_id] || 0);
    if (curLn < cost.linh_nguyen_qty) {
      return { success: false, status: 400, error: 'INSUFFICIENT_LINH_NGUYEN', cost, message: `Cần **${cost.linh_nguyen_qty}×** Linh Nguyên cùng bậc (hiện có **${curLn}**).` };
    }
    for (const st of cost.stones) {
      const curSt = Number(bundle.inventory[st.item_id] || 0);
      if (curSt < st.qty) {
        return { success: false, status: 400, error: 'INSUFFICIENT_ASCENSION_STONES', missing_item_id: st.item_id, required: st.qty, available: curSt, message: `Cần **${st.qty}× ${st.label}** (hiện có **${curSt}**).` };
      }
    }
    const curTt = Number(bundle.user.red_gold_crystals || 0);
    if (curTt < cost.tt_cost) {
      return { success: false, status: 400, error: 'INSUFFICIENT_CRYSTALS', cost, message: `Cần **${cost.tt_cost} TT** (hiện có **${curTt} TT**).` };
    }

    // Guard 3 Auto-Refund & Auto-Unequip apply ONLY to fodder rows whose LAST copy is deleted!
    let refundedWalletLt = 0;
    const unequippedItemIds = [];
    const unequippedDomainIds = [];
    const deletedEntries = fodderEntries.filter((e) => e.isLastCopyDeleted);
    const decrementedEntries = fodderEntries.filter((e) => !e.isLastCopyDeleted);
    const deletedIdSet = new Set(deletedEntries.map((e) => String(e.pet.pet_id)));
    const deletedTypeSet = new Set(deletedEntries.map((e) => String(e.pet.pet_type)));
    // Only match equipped_to_pet by species pet_type when NO surviving pet shares that species
    const survivingSpeciesSet = new Set(
      bundle.pets
        .filter((p) => !deletedIdSet.has(String(p.pet_id)))
        .map((p) => String(p.pet_type)),
    );
    const unequipTypeSet = new Set([...deletedTypeSet].filter((t) => !survivingSpeciesSet.has(t)));

    for (const e of deletedEntries) {
      refundedWalletLt += Math.max(0, Math.floor(Number(e.pet.pet_wallet_lt ?? e.pet.wallet_lt ?? 0)));
    }

    const nowIso = new Date().toISOString();
    const updatedRow = {
      ...existing,
      tier_key: tierKey,
      is_thai_so: true,
      power_pct: THAI_SO_BASE_POWER_PCT,
      thai_so_level: 0,
      ascended_thai_so_at: nowIso,
      updated_at: nowIso,
    };

    if (bundle.isMem) {
      // 1) Deduct Linh Nguyên + stones + TT
      bundle.mem.inventory[cost.linh_nguyen_id] = curLn - cost.linh_nguyen_qty;
      for (const st of cost.stones) {
        bundle.mem.inventory[st.item_id] = Number(bundle.mem.inventory[st.item_id] || 0) - st.qty;
      }
      bundle.mem.user.red_gold_crystals = curTt - cost.tt_cost;

      // 2) Consume fodder pets: decrement stacked rows (quantity > 1), delete last-copy rows & unequip their gear
      for (const dec of decrementedEntries) {
        dec.pet.quantity = dec.remainingQty;
      }
      if (deletedIdSet.size > 0) {
        for (const it of bundle.mem.petItems) {
          const eq = it.equipped_to_pet != null ? String(it.equipped_to_pet) : '';
          if (eq && (deletedIdSet.has(eq) || unequipTypeSet.has(eq))) {
            it.equipped_to_pet = null;
            it.slot = null;
            unequippedItemIds.push(it.item_id);
          }
        }
        for (const dm of bundle.mem.domains) {
          const eq = dm.equipped_to_pet != null ? String(dm.equipped_to_pet) : '';
          if (eq && (deletedIdSet.has(eq) || unequipTypeSet.has(eq))) {
            dm.equipped_to_pet = null;
            dm.is_equipped = false;
            unequippedDomainIds.push(dm.entity_id || dm.domain_id || String(dm.id));
          }
        }
        bundle.mem.pets = bundle.mem.pets.filter((p) => !deletedIdSet.has(String(p.pet_id)));
        for (const fid of deletedIdSet) bundle.mem.phapTuong.delete(fid);
      }

      // 3) Activate Thái Sơ (3/3 branches, 300%)
      bundle.mem.phapTuong.set(String(targetPet.pet_id), updatedRow);

      // 4) Credit 100% pet_wallet_lt refund (0% tax) ONLY AFTER fodder & ascension succeed!
      if (refundedWalletLt > 0) {
        bundle.mem.user.linh_thach = Number(bundle.mem.user.linh_thach || 0) + refundedWalletLt;
        bundle.mem.user.spirit_stones = bundle.mem.user.linh_thach;
      }
    } else {
      // Production DB strict safe order with compensating rollback on ANY error:
      //  (1) Deduct linh_nguyen, stones, TT
      //  (2) Consume fodder pets (decrement stacked rows; unequip & delete only last-copy rows)
      //  (3) Update user_pet_phap_tuong -> is_thai_so: true
      //  (4) ONLY AFTER (1)-(3) succeed, credit refundedWalletLt!
      const rollbacks = [];
      try {
        const lnRes = await adjustInventoryQtyAtomic(cleanId, cost.linh_nguyen_id, 'consumable', -cost.linh_nguyen_qty, null, { client: supabase });
        if (!lnRes.ok) throw new Error(`Deduct Linh Nguyên failed: ${lnRes.error}`);
        rollbacks.push(async () => {
          await adjustInventoryQtyAtomic(cleanId, cost.linh_nguyen_id, 'consumable', cost.linh_nguyen_qty, null, { client: supabase });
        });

        for (const st of cost.stones) {
          const sRes = await adjustInventoryQtyAtomic(cleanId, st.item_id, 'consumable', -st.qty, null, { client: supabase });
          if (!sRes.ok) throw new Error(`Deduct stone ${st.item_id} failed: ${sRes.error}`);
          rollbacks.push(async () => {
            await adjustInventoryQtyAtomic(cleanId, st.item_id, 'consumable', st.qty, null, { client: supabase });
          });
        }

        if (cost.tt_cost > 0) {
          const ttRes = await adjustUserRedGoldCrystalsAtomic(cleanId, -cost.tt_cost, { client: supabase });
          if (!ttRes.ok) throw new Error(`Deduct TT failed: ${ttRes.error}`);
          rollbacks.push(async () => {
            await adjustUserRedGoldCrystalsAtomic(cleanId, cost.tt_cost, { client: supabase });
          });
        }

        // Step 2a: Decrement stacked fodder rows (quantity > 1 -> remainingQty)
        for (const dec of decrementedEntries) {
          const { error: decErr } = await supabase
            .from('user_pets')
            .update({ quantity: dec.remainingQty })
            .eq('user_id', cleanId)
            .eq('pet_id', Number(dec.pet.pet_id));
          if (decErr) throw new Error(`Decrement stacked fodder pet #${dec.pet.pet_id} failed: ${decErr.message}`);
          rollbacks.push(async () => {
            await supabase
              .from('user_pets')
              .update({ quantity: dec.availableQty })
              .eq('user_id', cleanId)
              .eq('pet_id', Number(dec.pet.pet_id));
          });
        }

        // Step 2b: Delete last-copy fodder rows & auto-unequip their items (with full snapshots & rollbacks!)
        if (deletedEntries.length > 0) {
          const itemSnapshotsToRestore = [];
          for (const del of deletedEntries) {
            const fp = del.pet;
            const canMatchByType = !survivingSpeciesSet.has(String(fp.pet_type));
            // Snapshot currently equipped rows for this fodder pet prior to unequipping
            for (const it of (bundle.petItems || [])) {
              const eq = it.equipped_to_pet != null ? String(it.equipped_to_pet) : '';
              if (eq && (eq === String(fp.pet_id) || (canMatchByType && eq === String(fp.pet_type)))) {
                itemSnapshotsToRestore.push({ id: it.id, equipped_to_pet: it.equipped_to_pet, slot: it.slot });
              }
            }
            let eqQuery = supabase
              .from('user_pet_items')
              .update({ equipped_to_pet: null, slot: null })
              .eq('user_id', cleanId);
            eqQuery = canMatchByType
              ? eqQuery.or(`equipped_to_pet.eq.${fp.pet_type},equipped_to_pet.eq.${fp.pet_id}`)
              : eqQuery.eq('equipped_to_pet', String(fp.pet_id));
            const { data: eqItems, error: eqErr } = await eqQuery.select('item_id');
            if (eqErr) throw new Error(`Unequip fodder items failed: ${eqErr.message}`);
            for (const r of (eqItems || [])) unequippedItemIds.push(r.item_id);
          }
          if (itemSnapshotsToRestore.length > 0) {
            rollbacks.push(async () => {
              for (const snap of itemSnapshotsToRestore) {
                if (snap.id == null) continue;
                await supabase
                  .from('user_pet_items')
                  .update({ equipped_to_pet: snap.equipped_to_pet, slot: snap.slot })
                  .eq('user_id', cleanId)
                  .eq('id', snap.id);
              }
            });
          }

          const deletedNumericIds = deletedEntries.map((e) => Number(e.pet.pet_id));
          const deletedPtSnapshots = deletedEntries
            .map((e) => bundle.phapTuongMap.get(String(e.pet.pet_id)))
            .filter(Boolean)
            .map((r) => ({ ...r }));

          const { error: ptDelErr } = await supabase
            .from('user_pet_phap_tuong')
            .delete()
            .eq('user_id', cleanId)
            .in('pet_id', deletedNumericIds);
          if (ptDelErr) throw new Error(`Delete fodder phap_tuong failed: ${ptDelErr.message}`);
          if (deletedPtSnapshots.length > 0) {
            rollbacks.push(async () => {
              await supabase.from('user_pet_phap_tuong').insert(deletedPtSnapshots);
            });
          }

          const deletedPetSnapshots = deletedEntries.map((e) => ({ ...e.pet }));
          const { error: delErr } = await supabase
            .from('user_pets')
            .delete()
            .eq('user_id', cleanId)
            .in('pet_id', deletedNumericIds);
          if (delErr) throw new Error(`Delete fodder pets failed: ${delErr.message}`);
          if (deletedPetSnapshots.length > 0) {
            rollbacks.push(async () => {
              await supabase.from('user_pets').insert(deletedPetSnapshots);
            });
          }
        }

        // Step 3: Activate Thái Sơ on target pet
        const { error: uErr } = await supabase
          .from('user_pet_phap_tuong')
          .update({
            is_thai_so: true,
            power_pct: THAI_SO_BASE_POWER_PCT,
            thai_so_level: 0,
            ascended_thai_so_at: nowIso,
            updated_at: nowIso,
          })
          .eq('user_id', cleanId)
          .eq('pet_id', Number(targetPet.pet_id));
        if (uErr) throw new Error(`Ascend Thái Sơ failed: ${uErr.message}`);
      } catch (err) {
        // Compensating rollback in reverse order; refundedWalletLt was NEVER credited!
        for (let i = rollbacks.length - 1; i >= 0; i -= 1) {
          await rollbacks[i]().catch(() => {});
        }
        throw err;
      }

      // Step 4: ONLY AFTER fodder pets & ascension succeed, credit 100% pet_wallet_lt refund (0% tax)!
      if (refundedWalletLt > 0) {
        const refRes = await adjustUserLinhThachAtomic(cleanId, refundedWalletLt, { client: supabase });
        if (!refRes.ok) {
          console.error(`[PhapTuongService] Post-ascension wallet refund warning for ${cleanId}: ${refRes.error}`);
        }
      }
      invalidateInventoryCache(cleanId);
    }

    const effects = computePhapTuongEffects(updatedRow);
    const iconMeta = getPhapTuongIconMeta({ element: updatedRow.element, tierKey, isThaiSo: true });

    return {
      success: true,
      phap_tuong: updatedRow,
      icon_meta: iconMeta,
      effects,
      cost,
      consumed_fodder_pet_ids: rawFodderIds.map((id) => Number(id)),
      decremented_fodder_pets: decrementedEntries.map((d) => ({ pet_id: d.pet.pet_id, remaining_quantity: d.remainingQty })),
      deleted_fodder_pet_ids: deletedEntries.map((d) => d.pet.pet_id),
      refunded_wallet_lt: refundedWalletLt,
      unequipped_item_ids: unequippedItemIds,
      unequipped_domain_ids: unequippedDomainIds,
      message: `${phapTuongEmoji(iconMeta?.emoji_key, updatedRow.element)} **${targetPet.pet_name || targetPet.pet_type}** đã Thăng Hoa **THÁI SƠ PHÁP TƯỚNG (Hợp Nhất 3/3 Nhánh • 300% -> 400% MAX)**!${refundedWalletLt > 0 ? `\n\u00A0\u00A0↳ Tự động hoàn **+${refundedWalletLt.toLocaleString('vi-VN')} LT** (0% thuế) từ Ví Pet phôi về ví chính.` : ''}`,
    };
  });
}
