/**
 * src/services/domainService.js
 * Quản lý Kho & Trang Bị Linh Vực • Thần Thức • Thần Cảnh (/linhvuc) cho SuMi Family v1.3.
 */

import { supabase as _supabase } from '../config/supabase.js';
let supabase = _supabase;
export function __setSupabaseMockForDomain(mockClient) {
  supabase = mockClient === undefined ? _supabase : mockClient;
}
import { withGlobalUserLock } from '../utils/userMutex.js';
import { adjustUserLinhThachAtomic } from '../utils/atomicLedger.js';
import { getUserBusyExplorationAssets } from './explorerService.js';
import {
  DOMAIN_CATALOG,
  DOMAIN_BY_ID,
  DOMAIN_ELEMENTS,
  DIVINE_SENSE_CATALOG,
  DIVINE_SENSE_BY_ID,
  DIVINE_REALM_CATALOG,
  DIVINE_REALM_BY_ID,
  FUYUMI_USER_ID,
  RARITY_TIERS,
} from '../data/catalog.js';
import {
  em,
  uiEm,
  tierEmoji,
  domainEmoji,
  domainElementEmoji,
  senseEmoji,
  realmEmojiById,
} from '../config/emojiHelper.js';
import { ensureUserInitialized } from './profileService.js';
import { normalizeEmojiAwareQuery, paginateFormattedLines, invalidateInventoryCache, clearStaleLoadoutReferences } from './inventoryService.js';
import {
  syncActiveLoadoutFromCurrentGear,
  checkActiveLoadoutExplorerLock,
  withLoadoutLock,
  buildUserLoadoutUsageMap,
  formatLoadoutUsageBadge,
} from './loadoutService.js';
import { computeEffectiveDomainEnergy } from './battleEngine/domainEngine.js';
import { evaluateSetBonus } from './battleEngine/setBonusEngine.js';
import { trackQuestActivity } from './questService.js';

export const DOMAIN_DISMANTLE_VALUES = {
  common: 6,
  rare: 15,
  epic: 36,
  mythic: 85,
};

const RARITY_RANK = { cuu_cuc: 6, supreme: 5, mythic: 4, epic: 3, rare: 2, common: 1 };

function sanitizeUserId(id) {
  if (!id) return null;
  const s = String(id).trim();
  return /^[0-9]{15,22}$/.test(s) ? s : null;
}

async function withDomainLock(userId, fn) {
  return withGlobalUserLock(userId || 'global', fn);
}

export function getDomainEntityMeta(kind, entityId) {
  if (!entityId) return null;
  if (kind === 'domain') return DOMAIN_BY_ID[entityId] || null;
  if (kind === 'sense') return DIVINE_SENSE_BY_ID[entityId] || null;
  if (kind === 'realm') return DIVINE_REALM_BY_ID[entityId] || null;
  return DOMAIN_BY_ID[entityId] || DIVINE_SENSE_BY_ID[entityId] || DIVINE_REALM_BY_ID[entityId] || null;
}

export function getDomainEntityIcon(kind, entityId) {
  if (kind === 'domain') return domainEmoji(entityId, em('su_realm_star'));
  if (kind === 'sense') return senseEmoji(entityId, em('su_sparkle'));
  if (kind === 'realm') return realmEmojiById(entityId, em('su_arena'));
  return em('su_realm_star');
}

function resolveDomainEntityQuery(rawQuery) {
  let rawStr = String(rawQuery || '').trim();
  if (!rawStr) return null;
  const inlineEmoji = rawStr.match(/<a?:([a-zA-Z0-9_]+):\d+>/);
  const normalized = inlineEmoji ? normalizeEmojiAwareQuery(inlineEmoji[0]) : normalizeEmojiAwareQuery(rawStr);
  const needle = String(normalized || '').trim().replace(/^#/, '').trim().toLowerCase();
  if (!needle) return null;

  if (DOMAIN_BY_ID[needle]) return { kind: 'domain', meta: DOMAIN_BY_ID[needle] };
  if (DIVINE_SENSE_BY_ID[needle]) return { kind: 'sense', meta: DIVINE_SENSE_BY_ID[needle] };
  if (DIVINE_REALM_BY_ID[needle]) return { kind: 'realm', meta: DIVINE_REALM_BY_ID[needle] };

  const clean = (s) => String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[«»`"'[\]()]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const cNeedle = clean(inlineEmoji ? normalized : rawStr);
  if (!cNeedle) return null;

  for (const d of DOMAIN_CATALOG) {
    if (clean(d.name) === cNeedle) return { kind: 'domain', meta: d };
  }
  for (const s of DIVINE_SENSE_CATALOG) {
    if (clean(s.name) === cNeedle) return { kind: 'sense', meta: s };
  }
  for (const r of DIVINE_REALM_CATALOG) {
    if (clean(r.name) === cNeedle) return { kind: 'realm', meta: r };
  }
  for (const d of DOMAIN_CATALOG) {
    if (clean(d.name).includes(cNeedle)) return { kind: 'domain', meta: d };
  }
  for (const s of DIVINE_SENSE_CATALOG) {
    if (clean(s.name).includes(cNeedle)) return { kind: 'sense', meta: s };
  }
  for (const r of DIVINE_REALM_CATALOG) {
    if (clean(r.name).includes(cNeedle)) return { kind: 'realm', meta: r };
  }
  return null;
}

function finalizeDomainActionResult(res, action = 'equip') {
  if (!res || typeof res !== 'object') return res;
  const errTitles = {
    equip: `${uiEm('ui_warn')} KHÔNG THỂ TRANG BỊ LÃNH ĐỊA`,
    unequip: `${uiEm('ui_warn')} KHÔNG THỂ THU HỒI LÃNH ĐỊA`,
    dismantle: `${uiEm('ui_warn')} KHÔNG THỂ PHÂN GIẢI LÃNH ĐỊA`,
  };
  const okTitles = {
    equip: `${em('su_realm_star')} TRANG BỊ LÃNH ĐỊA THÀNH CÔNG`,
    unequip: `${em('su_realm_star')} ĐÃ THU HỒI LÃNH ĐỊA`,
    dismantle: `${em('su_realm_star')} PHÂN GIẢI LÃNH ĐỊA THÀNH CÔNG`,
  };
  if (!res.success) {
    return {
      ...res,
      title: res.title || errTitles[action] || errTitles.equip,
      color: res.color || '#ef4444',
      description: res.description || res.message || '',
    };
  }
  return {
    ...res,
    title: res.title || okTitles[action] || okTitles.equip,
    color: res.color || '#10b981',
    description: res.description || res.message || '',
  };
}

function toSupCount(n) {
  const num = Number(n) || 1;
  if (num <= 1) return '';
  const map = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹' };
  const s = String(num).padStart(3, '0').split('').map((c) => map[c] || c).join('');
  return ` ${s}`;
}

export async function getDomainInventory(userId, options = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'ID tu sĩ không hợp lệ.' };
  if (!supabase) return { success: false, status: 503, error: 'DB_UNAVAILABLE', message: 'Cơ sở dữ liệu chưa sẵn sàng.' };

  const { user } = await ensureUserInitialized(cleanId, {
    username: options.username,
    fallbackUsername: options.fallbackUsername,
    avatarUrl: options.avatarUrl,
  });
  if (!user) return { success: false, status: 500, error: 'USER_INIT_FAILED', message: 'Không thể khởi tạo hồ sơ tu sĩ.' };

  const [{ data: rows, error }, { data: eqRows }, loadoutUsage] = await Promise.all([
    supabase
      .from('user_domains')
      .select('*')
      .eq('user_id', cleanId),
    supabase
      .from('v_user_equipped_items')
      .select('item_id, item_type, rarity')
      .eq('user_id', cleanId),
    buildUserLoadoutUsageMap(cleanId, { client: supabase }).catch(() => null),
  ]);
  if (error) throw new Error(`Failed loading domains: ${error.message}`);

  const equippedGear = eqRows || [];
  const setBonus = evaluateSetBonus(equippedGear);
  const activeSlotFallback = loadoutUsage?.activeSlot || 1;
  const hasActiveLoadoutRow = Boolean(loadoutUsage?.bySlot?.has(activeSlotFallback));

  const list = (rows || []).map((row) => {
    const meta = getDomainEntityMeta(row.entity_kind, row.entity_id);
    if (!meta) return null;
    const mappedSlots = loadoutUsage?.getDomainSlots(row.entity_id) || [];
    const loadoutSlots = mappedSlots.length > 0
      ? mappedSlots
      : (row.is_equipped && !hasActiveLoadoutRow ? [activeSlotFallback] : []);
    return {
      ...row,
      ...meta,
      entity_kind: row.entity_kind,
      entity_id: row.entity_id,
      loadout_slots: loadoutSlots,
      loadout_label: loadoutSlots.map((s) => `Bộ ${s}`).join(' • '),
      icon: getDomainEntityIcon(row.entity_kind, row.entity_id),
      tier_icon: tierEmoji(meta.rarity_key),
    };
  }).filter(Boolean).sort((a, b) => (b.is_equipped ? 1 : 0) - (a.is_equipped ? 1 : 0) || (RARITY_RANK[b.rarity_key] || 1) - (RARITY_RANK[a.rarity_key] || 1));

  const eqDomain = list.find((x) => x.entity_kind === 'domain' && x.is_equipped) || null;
  const eqSense = list.find((x) => x.entity_kind === 'sense' && x.is_equipped) || null;
  const eqRealm = list.find((x) => x.entity_kind === 'realm' && x.is_equipped) || null;

  const energyInfo = computeEffectiveDomainEnergy({
    domain: eqDomain,
    sense: eqSense,
    equipment: equippedGear,
    setBonus,
  });
  let totalLinhMach = energyInfo.label;
  if (energyInfo.hasDomain && !energyInfo.isInfinite && (energyInfo.extraFromEquip > 0 || energyInfo.extraFromSet > 0 || energyInfo.capped)) {
    const parts = [`Gốc ${energyInfo.baseEnergy}`];
    if (energyInfo.senseBonus > 0) parts.push(`Thức +${energyInfo.senseBonus}`);
    if (energyInfo.extraFromEquip > 0) parts.push(`Pháp Bảo +${energyInfo.extraFromEquip}`);
    if (energyInfo.extraFromSet > 0) parts.push(`Bộ +${energyInfo.extraFromSet}`);
    const capSuffix = energyInfo.capped ? ' • Trần 20' : '';
    totalLinhMach = `${energyInfo.totalEnergy} Linh Mạch (${parts.join(' + ')}${capSuffix})`;
  }

  const domains = list.filter((x) => x.entity_kind === 'domain');
  const senses = list.filter((x) => x.entity_kind === 'sense');
  const realms = list.filter((x) => x.entity_kind === 'realm');

  const formatDomainItemLine = (item) => {
    const eqTag = formatLoadoutUsageBadge(item.loadout_slots, { isCurrentlyActive: item.is_equipped });
    const qtyTag = toSupCount(item.quantity);
    let statNote = '';
    if (item.entity_kind === 'domain') {
      const lm = item.base_energy >= 999 ? '∞' : item.base_energy;
      const extras = [];
      if (item.enemy_active_debuff_pierce > 0) extras.push(`Xuyên Vực ${Math.round(item.enemy_active_debuff_pierce * 100)}%`);
      if (item.enemy_buff_suppression > 0) extras.push(`Áp Chế ${Math.round(item.enemy_buff_suppression * 100)}%`);
      if (item.dao_ap) extras.push('Có Đạo Áp');
      statNote = `${domainElementEmoji(item.element)} ${item.element} • ${lm} LM${extras.length ? ` • ${extras.join(' • ')}` : ''}`;
    } else if (item.entity_kind === 'sense') {
      const lm = item.bonus_energy >= 999 ? '∞' : item.bonus_energy;
      const parts = [`+${lm} LM`, `+${Math.round((item.buff_boost_pct || 0) * 100)}% Buff Vực`];
      if (item.clash_resist_chance > 0) parts.push(`${Math.round(item.clash_resist_chance * 100)}% Kháng Mạch`);
      statNote = parts.join(' • ');
    } else {
      statNote = item.desc || `+${Math.round((item.debuff_boost_pct || 0) * 100)}% Debuff`;
    }
    const sigSuffix = item.is_signature_domain
      ? ` • Dạng ${Math.max(1, Number(item.signature_stage || 1))} • R${Math.max(1, Number(item.signature_refine || 1))} • Bậc ${String(item.enchant_grade || 'D').toUpperCase()}`
      : '';
    return `• ${item.icon} **${item.name}**${qtyTag} (\`${item.entity_id}\`) • ${item.tier_icon} ${item.rarity}${sigSuffix} — *${statNote}*${eqTag}`;
  };

  const viewParts = String(options.view || 'overview').toLowerCase().split(':');
  const viewRaw = viewParts[0] || 'overview';
  const view = ['overview', 'domain', 'sense', 'realm'].includes(viewRaw) ? viewRaw : 'overview';
  const requestedPage = options.page !== undefined && options.page !== '' && options.page !== null
    ? options.page
    : (viewParts[1] || 1);

  let paged;
  const bodySections = [];

  if (view === 'domain' || view === 'sense' || view === 'realm') {
    const bucket = view === 'domain' ? domains : view === 'sense' ? senses : realms;
    const kindLabel = view === 'domain' ? 'Linh Vực' : view === 'sense' ? 'Thần Thức' : 'Thần Cảnh';
    paged = paginateFormattedLines(bucket, formatDomainItemLine, { page: requestedPage, pageSize: 15, maxChars: 3050 });
    bodySections.push(
      `**Danh Sách ${kindLabel} (${bucket.length})**`,
      bucket.length === 0
        ? `• *Chưa sở hữu ${kindLabel} nào. Dùng \`/roll loai:domain\` để triệu hồi!*`
        : paged.lines.join('\n'),
    );
  } else {
    const combined = [...domains, ...senses, ...realms];
    paged = paginateFormattedLines(combined, formatDomainItemLine, { page: requestedPage, pageSize: 15, maxChars: 2950 });
    if (combined.length === 0) {
      bodySections.push(
        `**1. Linh Vực (0)**`,
        `• *Chưa sở hữu Linh Vực nào. Dùng \`/roll loai:domain\` để triệu hồi!*`,
        '',
        `**2. Thần Thức (0)**`,
        `• *Chưa sở hữu Thần Thức nào. Dùng \`/roll loai:domain\` để triệu hồi!*`,
        '',
        `**3. Thần Cảnh (0)**`,
        `• *Chưa sở hữu Thần Cảnh nào. Dùng \`/roll loai:domain\` để triệu hồi!*`,
      );
    } else {
      const domLines = [];
      const senseLines = [];
      const realmLines = [];
      for (let i = 0; i < paged.pageItems.length; i += 1) {
        const item = paged.pageItems[i];
        const line = paged.lines[i];
        if (item.entity_kind === 'domain') domLines.push(line);
        else if (item.entity_kind === 'sense') senseLines.push(line);
        else realmLines.push(line);
      }
      if (domLines.length > 0) bodySections.push(`**1. Linh Vực (${domains.length})**`, ...domLines, '');
      if (senseLines.length > 0) bodySections.push(`**2. Thần Thức (${senses.length})**`, ...senseLines, '');
      if (realmLines.length > 0) bodySections.push(`**3. Thần Cảnh (${realms.length})**`, ...realmLines, '');
      if (bodySections[bodySections.length - 1] === '') bodySections.pop();
    }
  }

  const prevPage = paged.page > 1 ? paged.page - 1 : paged.totalPages;
  const nextPage = paged.page < paged.totalPages ? paged.page + 1 : 1;

  const sections = [
    `${em('su_realm_star')} **BỘ LINH VỰC ĐANG TRANG BỊ (HIỆP 2)**`,
    `• **Linh Vực:** ${eqDomain ? `${eqDomain.icon} **${eqDomain.name}**` : '*Trống*'}`,
    `\u00A0\u00A0↳ **Thần Thức:** ${eqSense ? `${eqSense.icon} **${eqSense.name}**` : '*Trống*'}`,
    `\u00A0\u00A0↳ **Thần Cảnh:** ${eqRealm ? `${eqRealm.icon} **${eqRealm.name}**` : '*Trống*'}`,
    `• **Tổng Linh Mạch:** \`${totalLinhMach}\`${paged.totalPages > 1 ? ` • **Trang:** \`${paged.page}/${paged.totalPages}\`` : ''}`,
    '',
    ...bodySections,
  ];
  if (paged.totalPages > 1) {
    sections.push('', `• *Trang ${paged.page}/${paged.totalPages} — Bấm nút **Trang Trước / Trang Sau** bên dưới hoặc gõ \`/linhvuc tab:${view} trang:${nextPage}\` để xem tiếp!*`);
  }

  return {
    success: true,
    user_id: cleanId,
    username: user.username,
    active_loadout_slot: activeSlotFallback,
    view,
    page: paged.page,
    total_pages: paged.totalPages,
    prev_page: prevPage,
    next_page: nextPage,
    total_linh_mach: totalLinhMach,
    equipped: { domain: eqDomain, sense: eqSense, realm: eqRealm },
    domains,
    senses,
    realms,
    counts: { domains: domains.length, senses: senses.length, realms: realms.length },
    title: `${em('su_realm_star')} LINH VỰC TIÊN GIỚI — ${user.username}${paged.totalPages > 1 ? ` (Trang ${paged.page}/${paged.totalPages})` : ''}`,
    description: sections.join('\n').slice(0, 4000),
    footer: '',
  };
}

export async function equipDomainEntity(userId, rawTarget, options = {}) {
  const res = await equipDomainEntityCore(userId, rawTarget, options);
  return finalizeDomainActionResult(res, 'equip');
}

async function equipDomainEntityCore(userId, rawTarget, options = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'ID tu sĩ không hợp lệ.' };
  if (!supabase) return { success: false, status: 503, error: 'DB_UNAVAILABLE', message: 'Cơ sở dữ liệu chưa sẵn sàng.' };

  const resolved = resolveDomainEntityQuery(rawTarget);
  if (!resolved) {
    return {
      success: false,
      status: 404,
      error: 'DOMAIN_ENTITY_NOT_FOUND',
      message: `Không tìm thấy Linh Vực, Thần Thức hay Thần Cảnh nào khớp \`${rawTarget}\`.`,
    };
  }

  return withLoadoutLock(cleanId, () => withDomainLock(cleanId, async () => {
    await ensureUserInitialized(cleanId, { username: options.username });
    const loadoutLock = await checkActiveLoadoutExplorerLock(cleanId);
    if (loadoutLock.locked) {
      return { success: false, status: 400, error: loadoutLock.error, message: loadoutLock.message };
    }
    const { data: owned } = await supabase
      .from('user_domains')
      .select('*')
      .eq('user_id', cleanId)
      .eq('entity_kind', resolved.kind)
      .eq('entity_id', resolved.meta.id)
      .maybeSingle();

    if (!owned) {
      return {
        success: false,
        status: 404,
        error: 'NOT_OWNED',
        message: `Bạn chưa sở hữu **${resolved.meta.name}**! Hãy triệu hồi qua \`/roll loai:domain\`.`,
      };
    }

    const busyExp = await getUserBusyExplorationAssets(cleanId);
    if (busyExp?.isExploring && busyExp.busyDomainIds.has(resolved.meta.id) && Number(owned.quantity || 1) <= 1) {
      return {
        success: false,
        status: 400,
        error: 'DOMAIN_BUSY_EXPLORING',
        message: `${uiEm('ui_compass_dir')} **${resolved.meta.name}** hiện đang theo Linh Thú đi **Khám Phá Bản Đồ** (\`/explorer\`) nên tạm khóa! Hãy trang bị món khác đang rảnh hoặc chờ chuyến khám phá hoàn tất.`,
      };
    }

    if (owned.is_equipped) {
      return {
        success: true,
        already_equipped: true,
        entity_kind: resolved.kind,
        entity_id: resolved.meta.id,
        message: `${getDomainEntityIcon(resolved.kind, resolved.meta.id)} **${resolved.meta.name}** hiện đang được trang bị sẵn.`,
      };
    }

    const nowIso = new Date().toISOString();
    const { data: prevEqDomRows } = await supabase
      .from('user_domains')
      .select('id')
      .eq('user_id', cleanId)
      .eq('entity_kind', resolved.kind)
      .eq('is_equipped', true);
    const prevEqDomIds = (prevEqDomRows || []).map((r) => r?.id).filter((id) => id !== undefined && id !== null);

    const { error: unequipPrevDomErr } = await supabase
      .from('user_domains')
      .update({ is_equipped: false, updated_at: nowIso })
      .eq('user_id', cleanId)
      .eq('entity_kind', resolved.kind)
      .eq('is_equipped', true);
    if (unequipPrevDomErr) {
      return { success: false, status: 500, error: 'EQUIP_DOMAIN_FAILED', message: 'Không thể thay đổi Lãnh Địa đang đeo lúc này. Vui lòng thử lại!' };
    }

    const { error: equipNewDomErr } = await supabase
      .from('user_domains')
      .update({ is_equipped: true, updated_at: nowIso })
      .eq('id', owned.id);
    if (equipNewDomErr) {
      if (prevEqDomIds.length > 0) {
        try {
          await supabase
            .from('user_domains')
            .update({ is_equipped: true, updated_at: nowIso })
            .in('id', prevEqDomIds);
        } catch {
          // best-effort rollback
        }
      }
      return { success: false, status: 500, error: 'EQUIP_DOMAIN_FAILED', message: 'Không thể trang bị Lãnh Địa lúc này. Đã giữ nguyên trạng thái cũ!' };
    }

    const syncedRow = await syncActiveLoadoutFromCurrentGear(cleanId).catch(() => null);
    invalidateInventoryCache(cleanId);
    let activeSlot = [1, 2, 3].includes(Number(syncedRow?.slot_index)) ? Number(syncedRow.slot_index) : null;
    if (activeSlot === null) {
      try {
        const { data: uSlotRow } = await supabase.from('users').select('active_loadout_slot').eq('user_id', cleanId).maybeSingle();
        if ([1, 2, 3].includes(Number(uSlotRow?.active_loadout_slot))) {
          activeSlot = Number(uSlotRow.active_loadout_slot);
        }
      } catch {
        // ignore minimal mock error
      }
      if (activeSlot === null) activeSlot = 1;
    }

    const icon = getDomainEntityIcon(resolved.kind, resolved.meta.id);
    const descDetail = resolved.meta.buff_desc
      ? `• **Buff:** ${resolved.meta.buff_desc}\n• **Debuff:** ${resolved.meta.debuff_desc}`
      : `• **Hiệu ứng:** ${resolved.meta.desc}`;

    return {
      success: true,
      entity_kind: resolved.kind,
      entity_id: resolved.meta.id,
      entity_name: resolved.meta.name,
      active_loadout_slot: activeSlot,
      message: `${icon} Đã trang bị vào **Bộ ${activeSlot}**: **${resolved.meta.name}** (${resolved.meta.rarity})!\n${descDetail}`,
    };
  }));
}

export async function unequipDomainEntity(userId, rawSlot = 'all') {
  const res = await unequipDomainEntityCore(userId, rawSlot);
  return finalizeDomainActionResult(res, 'unequip');
}

function normalizeUnequipDomainSlotAlias(rawSlot) {
  const trimmed = String(rawSlot ?? '').trim();
  if (!trimmed) return 'all';
  const folded = trimmed
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[\s-]+/g, '_');
  if (folded === 'all' || folded === 'tat_ca' || folded === 'tatca') return 'all';
  if (folded === 'domain' || folded === 'linh_vuc' || folded === 'linhvuc') return 'domain';
  if (folded === 'sense' || folded === 'than_thuc' || folded === 'thanthuc') return 'sense';
  if (folded === 'realm' || folded === 'than_canh' || folded === 'thancanh') return 'realm';
  return null;
}

async function unequipDomainEntityCore(userId, rawSlot = 'all') {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'ID tu sĩ không hợp lệ.' };

  const slotAlias = normalizeUnequipDomainSlotAlias(rawSlot);
  const rawInputTrimmed = String(rawSlot ?? '').trim();
  const cleanNumericCheck = rawInputTrimmed.replace(/^#/, '').trim();
  if (!slotAlias && !/^\d+$/.test(cleanNumericCheck) && !resolveDomainEntityQuery(rawInputTrimmed)) {
    return {
      success: false,
      status: 400,
      error: 'INVALID_UNEQUIP_TARGET',
      title: `${uiEm('ui_warn')} KHÔNG TÌM THẤY LÃNH ĐỊA ĐANG ĐEO`,
      color: '#ef4444',
      message: `Không tìm thấy Linh Vực, Thần Thức hay Thần Cảnh đang trang bị nào khớp \`${rawInputTrimmed}\` *(hãy nhập \`all\`, \`linh_vuc\`, \`than_thuc\`, \`than_canh\` hoặc đúng tên/mã ID món đang đeo)*!`,
    };
  }
  if (!supabase) return { success: false, status: 503, error: 'DB_UNAVAILABLE', message: 'Cơ sở dữ liệu chưa sẵn sàng.' };

  return withLoadoutLock(cleanId, () => withDomainLock(cleanId, async () => {
    const loadoutLock = await checkActiveLoadoutExplorerLock(cleanId);
    if (loadoutLock.locked) {
      return { success: false, status: 400, error: loadoutLock.error, message: loadoutLock.message };
    }
    const busyExp = await getUserBusyExplorationAssets(cleanId).catch(() => null);
    const nowIso = new Date().toISOString();
    const labelMap = { domain: 'Linh Vực', sense: 'Thần Thức', realm: 'Thần Cảnh', all: 'toàn bộ Linh Vực • Thần Thức • Thần Cảnh' };

    if (slotAlias) {
      if (busyExp?.isExploring && busyExp.busyDomainIds?.size > 0) {
        let checkQ = supabase
          .from('user_domains')
          .select('id, entity_kind, entity_id, quantity')
          .eq('user_id', cleanId)
          .eq('is_equipped', true);
        if (['domain', 'sense', 'realm'].includes(slotAlias)) {
          checkQ = checkQ.eq('entity_kind', slotAlias);
        }
        const { data: eqCheckRows } = await checkQ;
        const busyRow = (eqCheckRows || []).find((r) => (
          r && busyExp.busyDomainIds.has(r.entity_id) && Number(r.quantity ?? 1) <= 1
        ));
        if (busyRow) {
          const busyMeta = getDomainEntityMeta(busyRow.entity_kind, busyRow.entity_id);
          return {
            success: false,
            status: 400,
            error: 'DOMAIN_BUSY_EXPLORING',
            message: `${uiEm('ui_compass_dir')} **${busyMeta?.name || busyRow.entity_id}** hiện đang theo Linh Thú đi **Khám Phá Bản Đồ** (\`/explorer\`) nên tạm khóa không thể tháo!`,
          };
        }
      }
      let q = supabase
        .from('user_domains')
        .update({ is_equipped: false, updated_at: nowIso })
        .eq('user_id', cleanId)
        .eq('is_equipped', true);
      if (['domain', 'sense', 'realm'].includes(slotAlias)) {
        q = q.eq('entity_kind', slotAlias);
      }
      const { error } = await q;
      if (error) throw new Error(`Unequip domain failed: ${error.message}`);
      await syncActiveLoadoutFromCurrentGear(cleanId).catch(() => {});
      invalidateInventoryCache(cleanId);
      return {
        success: true,
        slot: slotAlias,
        message: `${em('su_realm_star')} Đã thu hồi **${labelMap[slotAlias] || labelMap.all}** về kho dự trữ.`,
      };
    }

    const { data: eqRows, error: eqReadErr } = await supabase
      .from('user_domains')
      .select('*')
      .eq('user_id', cleanId)
      .eq('is_equipped', true);
    if (eqReadErr) throw new Error(`Read equipped domains failed: ${eqReadErr.message}`);

    const equippedList = eqRows || [];
    const cleanNumeric = rawInputTrimmed.replace(/^#/, '').trim();
    const resolved = resolveDomainEntityQuery(rawInputTrimmed);
    const matchedRow = equippedList.find((r) => {
      if (/^\d+$/.test(cleanNumeric) && r.id !== undefined && r.id !== null && String(r.id) === cleanNumeric) return true;
      if (resolved && r.entity_kind === resolved.kind && r.entity_id === resolved.meta.id) return true;
      if (resolved && r.entity_id === resolved.meta.id) return true;
      if (String(r.entity_id || '').toLowerCase() === cleanNumeric.toLowerCase()) return true;
      return false;
    }) || null;

    if (!matchedRow) {
      return {
        success: false,
        status: 400,
        error: 'INVALID_UNEQUIP_TARGET',
        title: `${uiEm('ui_warn')} KHÔNG TÌM THẤY LÃNH ĐỊA ĐANG ĐEO`,
        color: '#ef4444',
        message: `Không tìm thấy Linh Vực, Thần Thức hay Thần Cảnh đang trang bị nào khớp \`${rawInputTrimmed}\` *(hãy nhập \`all\`, \`linh_vuc\`, \`than_thuc\`, \`than_canh\` hoặc đúng tên/mã ID món đang đeo)*!`,
      };
    }

    if (busyExp?.isExploring && busyExp.busyDomainIds?.has(matchedRow.entity_id) && Number(matchedRow.quantity ?? 1) <= 1) {
      const busyMeta = getDomainEntityMeta(matchedRow.entity_kind, matchedRow.entity_id);
      return {
        success: false,
        status: 400,
        error: 'DOMAIN_BUSY_EXPLORING',
        message: `${uiEm('ui_compass_dir')} **${busyMeta?.name || matchedRow.entity_id}** hiện đang theo Linh Thú đi **Khám Phá Bản Đồ** (\`/explorer\`) nên tạm khóa không thể tháo!`,
      };
    }

    let updQ = supabase
      .from('user_domains')
      .update({ is_equipped: false, updated_at: nowIso })
      .eq('user_id', cleanId);
    if (matchedRow.id !== undefined && matchedRow.id !== null) {
      updQ = updQ.eq('id', matchedRow.id);
    } else {
      updQ = updQ.eq('entity_kind', matchedRow.entity_kind).eq('entity_id', matchedRow.entity_id);
    }
    const { error: singleErr } = await updQ;
    if (singleErr) throw new Error(`Unequip domain entity failed: ${singleErr.message}`);

    await syncActiveLoadoutFromCurrentGear(cleanId).catch(() => {});
    invalidateInventoryCache(cleanId);
    const meta = getDomainEntityMeta(matchedRow.entity_kind, matchedRow.entity_id);
    const icon = getDomainEntityIcon(matchedRow.entity_kind, matchedRow.entity_id);
    return {
      success: true,
      slot: matchedRow.entity_kind,
      entity_kind: matchedRow.entity_kind,
      entity_id: matchedRow.entity_id,
      entity_name: meta?.name || matchedRow.entity_id,
      message: `${icon} Đã thu hồi **${meta?.name || matchedRow.entity_id}** về kho dự trữ.`,
    };
  }));
}

async function getUserTowerDomainIds(cleanId) {
  try {
    const tbl = supabase.from('user_team_tower');
    if (!tbl) return new Set();
    const { data, error } = await tbl
      .select('domain_id, sense_id, realm_id')
      .eq('user_id', cleanId)
      .maybeSingle();
    if (error) {
      const code = String(error.code || '').trim().toUpperCase();
      const msg = String(error.message || '');
      if (code === '42P01' || code === 'PGRST205' || /relation .* does not exist|could not find the table/i.test(msg)) {
        return new Set();
      }
      throw new Error(`Tower lock query failed: ${error.message}`);
    }
    const set = new Set();
    if (data?.domain_id) set.add(String(data.domain_id));
    if (data?.sense_id) set.add(String(data.sense_id));
    if (data?.realm_id) set.add(String(data.realm_id));
    return set;
  } catch (err) {
    const code = String(err?.code || '').trim().toUpperCase();
    const msg = String(err?.message || '');
    if (code === '42P01' || code === 'PGRST205' || /relation .* does not exist|could not find the table|missing .* table|unknown .* table/i.test(msg)) {
      return new Set();
    }
    throw err;
  }
}

export async function dismantleDomainEntity(userId, rawTarget) {
  const res = await dismantleDomainEntityCore(userId, rawTarget);
  return finalizeDomainActionResult(res, 'dismantle');
}

async function dismantleDomainEntityCore(userId, rawTarget) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'ID tu sĩ không hợp lệ.' };
  if (!supabase) return { success: false, status: 503, error: 'DB_UNAVAILABLE', message: 'Cơ sở dữ liệu chưa sẵn sàng.' };

  const qRaw = String(rawTarget || '').trim();
  const qLower = qRaw.toLowerCase();
  const BATCH_MODES = new Set(['all_dup', 'all_common', 'all_rare', 'all_epic']);
  const isBatchKeyword = BATCH_MODES.has(qLower);
  const commaTokens = !isBatchKeyword && qRaw.includes(',')
    ? qRaw.split(',').map((t) => t.trim()).filter(Boolean)
    : null;

  if (isBatchKeyword || (commaTokens && commaTokens.length > 0)) {
    return withDomainLock(cleanId, async () => {
      const { user } = await ensureUserInitialized(cleanId);
      const [{ data: rows }, busyExp, towerDomainIds] = await Promise.all([
        supabase.from('user_domains').select('*').eq('user_id', cleanId),
        getUserBusyExplorationAssets(cleanId),
        getUserTowerDomainIds(cleanId),
      ]);

      const getMeta = (row) => (row.entity_kind === 'domain'
        ? DOMAIN_BY_ID[row.entity_id]
        : row.entity_kind === 'sense'
          ? DIVINE_SENSE_BY_ID[row.entity_id]
          : DIVINE_REALM_BY_ID[row.entity_id]);

      const isProtected = (row, meta) => {
        if (!meta) return true;
        if (meta.is_exclusive_fuyumi || meta.is_unique || meta.is_signature_domain || row?.is_signature_domain) return true;
        if (meta.rarity_key === 'mythic' || meta.rarity_key === 'supreme' || meta.rarity_key === 'cuu_cuc') return true;
        return false;
      };

      const targetRarity = qLower === 'all_common' ? 'common' : qLower === 'all_rare' ? 'rare' : qLower === 'all_epic' ? 'epic' : null;
      const wantedKeys = commaTokens
        ? new Set(commaTokens.map((t) => resolveDomainEntityQuery(t)?.meta?.id).filter(Boolean))
        : null;

      let totalUnits = 0;
      let totalRefund = 0;
      const opSpecs = [];
      const nowIso = new Date().toISOString();
      const labels = [];
      const deletedDomainIds = [];
      const deletedSenseIds = [];
      const deletedRealmIds = [];

      for (const row of rows || []) {
        const meta = getMeta(row);
        if (isProtected(row, meta)) continue;
        const qty = Math.max(1, Number(row.quantity || 1));
        const isBusy = Boolean(busyExp?.isExploring && busyExp.busyDomainIds.has(row.entity_id));
        const isTowerDomain = towerDomainIds.has(String(row.entity_id));
        const keepOnePatch = {
          quantity: 1,
          ...(Number(row.non_gacha_qty || 0) > 1 ? { non_gacha_qty: 1 } : {}),
          updated_at: nowIso,
        };

        if (qLower === 'all_dup') {
          if (qty <= 1) continue;
          const count = qty - 1;
          const lt = count * (DOMAIN_DISMANTLE_VALUES[meta.rarity_key] || 6);
          totalUnits += count;
          totalRefund += lt;
          labels.push(`${count}× ${meta.name}`);
          opSpecs.push({ kind: 'update', row, patch: keepOnePatch });
          continue;
        }

        if (targetRarity && meta.rarity_key !== targetRarity) continue;
        if (wantedKeys && !wantedKeys.has(row.entity_id)) continue;

        const keepOne = Boolean(row.is_equipped || isBusy || isTowerDomain);
        const count = keepOne ? (qty - 1) : qty;
        if (count <= 0) continue;

        const lt = count * (DOMAIN_DISMANTLE_VALUES[meta.rarity_key] || 6);
        totalUnits += count;
        totalRefund += lt;
        labels.push(`${count}× ${meta.name}`);
        if (keepOne) {
          opSpecs.push({ kind: 'update', row, patch: keepOnePatch });
        } else {
          opSpecs.push({ kind: 'delete', row });
          if (row.entity_kind === 'domain') deletedDomainIds.push(row.entity_id);
          else if (row.entity_kind === 'sense') deletedSenseIds.push(row.entity_id);
          else if (row.entity_kind === 'realm') deletedRealmIds.push(row.entity_id);
        }
      }

      if (totalUnits === 0) {
        return {
          success: false,
          status: 400,
          error: 'NOTHING_TO_DISMANTLE',
          message: `${uiEm('ui_warn')} Không có Linh Vực / Thần Thức / Thần Cảnh hợp lệ để phân giải *(đã khóa bảo vệ món đang dùng, khóa Tam Thú Thần Tháp, đang khám phá, và Thần Thoại / Độc Nhất)*.`,
        };
      }

      const restoreBatchDomainSpecs = async (specsToRestore) => {
        for (const spec of specsToRestore) {
          try {
            if (spec.kind === 'update') {
              const restorePatch = {
                quantity: spec.row.quantity,
                ...(spec.row.non_gacha_qty !== undefined ? { non_gacha_qty: Number(spec.row.non_gacha_qty) } : {}),
                updated_at: nowIso,
              };
              await supabase.from('user_domains').update(restorePatch).eq('id', spec.row.id);
            } else {
              const { id: _omitId, ...restoreRow } = spec.row;
              await supabase.from('user_domains').insert(restoreRow);
            }
          } catch {
            // best-effort rollback
          }
        }
      };

      const domainResults = await Promise.all(
        opSpecs.map((spec) => (
          spec.kind === 'update'
            ? supabase.from('user_domains').update(spec.patch).eq('id', spec.row.id)
            : supabase.from('user_domains').delete().eq('id', spec.row.id)
        )),
      );
      const domErr = domainResults.find((r) => r?.error)?.error;
      if (domErr) {
        const succeededSpecs = opSpecs.filter((_, idx) => !domainResults[idx]?.error);
        if (succeededSpecs.length > 0) {
          await restoreBatchDomainSpecs(succeededSpecs);
        }
        return {
          success: false,
          status: 500,
          error: 'DISMANTLE_DOMAIN_FAILED',
          message: 'Lỗi cập nhật kho Linh Vực khi phân giải, đã hoàn tác các mục đã xử lý.',
        };
      }
      const ltRes = totalRefund > 0
        ? await adjustUserLinhThachAtomic(cleanId, totalRefund, { client: supabase })
        : { ok: true, newBalance: Number(user?.linh_thach || 0) };
      if (!ltRes.ok) {
        await restoreBatchDomainSpecs(opSpecs);
        return {
          success: false,
          status: 500,
          error: ltRes.error || 'DISMANTLE_LT_FAILED',
          message: 'Lỗi cộng Linh Thạch khi phân giải Linh Vực, đã hoàn tác kho Lãnh Địa.',
        };
      }
      const nextBal = ltRes.newBalance !== null ? Number(ltRes.newBalance) : (Number(user?.linh_thach || 0) + totalRefund);
      const postOps = [trackQuestActivity(cleanId, { craftDelta: totalUnits })];
      if (deletedDomainIds.length > 0 || deletedSenseIds.length > 0 || deletedRealmIds.length > 0) {
        postOps.push(clearStaleLoadoutReferences(cleanId, {
          domainIds: deletedDomainIds,
          senseIds: deletedSenseIds,
          realmIds: deletedRealmIds,
          nowIso,
        }));
      }
      await Promise.all(postOps);
      await invalidateInventoryCache(cleanId);

      return {
        success: true,
        mode: isBatchKeyword ? qLower : 'batch_list',
        dismantled_count: totalUnits,
        refund_linh_thach: totalRefund,
        linh_thach: nextBal,
        message: `${em('su_realm_star')} Đã phân giải nhanh **${totalUnits}** Linh Vực/Thần Thức/Thần Cảnh (${labels.slice(0, 6).join(', ')}${labels.length > 6 ? `, +${labels.length - 6} loại khác` : ''}) → Thu hồi **+${totalRefund.toLocaleString('vi-VN')}** ${em('su_linhthach')} *(Số dư: **${nextBal.toLocaleString('vi-VN')} LT**)*.`,
      };
    });
  }

  const resolved = resolveDomainEntityQuery(rawTarget);
  if (!resolved) {
    return { success: false, status: 404, error: 'NOT_FOUND', message: `Không tìm thấy mục tiêu '${rawTarget}'.` };
  }
  if (resolved.meta.is_exclusive_fuyumi || resolved.meta.is_signature_domain || resolved.meta.rarity_key === 'cuu_cuc') {
    return { success: false, status: 403, error: 'EXCLUSIVE_PROTECTED', message: 'Không thể phân giải bảo vật Độc Tôn hoặc Huyết Vực Cứu Cực!' };
  }

  return withDomainLock(cleanId, async () => {
    const { user } = await ensureUserInitialized(cleanId);
    const { data: row } = await supabase
      .from('user_domains')
      .select('*')
      .eq('user_id', cleanId)
      .eq('entity_kind', resolved.kind)
      .eq('entity_id', resolved.meta.id)
      .maybeSingle();

    if (!row) {
      return { success: false, status: 404, error: 'NOT_OWNED', message: `Bạn chưa sở hữu **${resolved.meta.name}**.` };
    }
    const qty = Math.max(1, Number(row.quantity || 1));
    const [busyExp, towerDomainIds] = await Promise.all([
      getUserBusyExplorationAssets(cleanId),
      getUserTowerDomainIds(cleanId),
    ]);
    const isBusy = Boolean(busyExp?.isExploring && busyExp.busyDomainIds.has(resolved.meta.id));
    const isTowerDomain = towerDomainIds.has(String(resolved.meta.id));
    if (isBusy && qty <= 1) {
      return { success: false, status: 400, error: 'DOMAIN_BUSY_EXPLORING', message: `${uiEm('ui_compass_dir')} **${resolved.meta.name}** đang được trang bị trong chuyến Khám Phá (\`/explorer\`) — không thể phân giải lúc này!` };
    }
    if (isTowerDomain && qty <= 1) {
      return { success: false, status: 400, error: 'DOMAIN_LOCKED_TEAM_TOWER', message: `${uiEm('ui_lock')} **${resolved.meta.name}** đang khóa trong đội hình **Tam Thú Thần Tháp** (\`/nhiemvu\`) — không thể phân giải lúc này! Hãy tháo khỏi đội hình Tháp trước.` };
    }
    if (row.is_equipped && qty <= 1) {
      return { success: false, status: 400, error: 'EQUIPPED_PROTECTED', message: `Vui lòng tháo **${resolved.meta.name}** ra trước khi phân giải bản cuối cùng.` };
    }

    const keepOne = Boolean(row.is_equipped || isBusy || isTowerDomain);
    const dismantleCount = keepOne ? (qty - 1) : qty;
    if (dismantleCount <= 0) {
      return {
        success: false,
        status: 400,
        error: isBusy ? 'DOMAIN_BUSY_EXPLORING' : isTowerDomain ? 'DOMAIN_LOCKED_TEAM_TOWER' : 'EQUIPPED_PROTECTED',
        message: `Không thể phân giải bản cuối cùng của **${resolved.meta.name}**.`,
      };
    }
    const perUnitLt = DOMAIN_DISMANTLE_VALUES[resolved.meta.rarity_key] || 6;
    const refundLt = dismantleCount * perUnitLt;
    const nowIso = new Date().toISOString();
    const keepOnePatch = {
      quantity: 1,
      ...(Number(row.non_gacha_qty || 0) > 1 ? { non_gacha_qty: 1 } : {}),
      updated_at: nowIso,
    };

    const domWriteRes = await (keepOne
      ? supabase.from('user_domains').update(keepOnePatch).eq('id', row.id)
      : supabase.from('user_domains').delete().eq('id', row.id));
    if (domWriteRes?.error) {
      return { success: false, status: 500, error: 'DISMANTLE_DOMAIN_FAILED', message: 'Lỗi cập nhật kho Linh Vực khi phân giải.' };
    }

    const ltRes = refundLt > 0
      ? await adjustUserLinhThachAtomic(cleanId, refundLt, { client: supabase })
      : { ok: true, newBalance: Number(user?.linh_thach || 0) };
    if (!ltRes.ok) {
      try {
        if (keepOne) {
          const restorePatch = {
            quantity: row.quantity,
            ...(Number(row.non_gacha_qty || 0) > 1 ? { non_gacha_qty: Number(row.non_gacha_qty) } : {}),
            updated_at: nowIso,
          };
          await supabase.from('user_domains').update(restorePatch).eq('id', row.id);
        } else {
          const { id, ...restoreRow } = row;
          await supabase.from('user_domains').insert(restoreRow);
        }
      } catch {
        // best-effort rollback
      }
      return { success: false, status: 500, error: ltRes.error || 'DISMANTLE_LT_FAILED', message: 'Lỗi cộng Linh Thạch khi phân giải Linh Vực.' };
    }
    const nextBal = ltRes.newBalance !== null ? Number(ltRes.newBalance) : (Number(user?.linh_thach || 0) + refundLt);

    const postOps = [trackQuestActivity(cleanId, { craftDelta: 1 })];
    if (!keepOne) {
      const slotCol = resolved.kind === 'domain' ? 'domain_id' : resolved.kind === 'sense' ? 'sense_id' : 'realm_id';
      postOps.push(
        supabase
          .from('user_loadouts')
          .update({ [slotCol]: null, updated_at: nowIso })
          .eq('user_id', cleanId)
          .eq(slotCol, resolved.meta.id),
      );
    }
    await Promise.all(postOps);
    await invalidateInventoryCache(cleanId);

    return {
      success: true,
      entity_id: resolved.meta.id,
      entity_name: resolved.meta.name,
      dismantled_count: dismantleCount,
      refund_linh_thach: refundLt,
      linh_thach: nextBal,
      message: `${getDomainEntityIcon(resolved.kind, resolved.meta.id)} Đã phân giải **${dismantleCount}× ${resolved.meta.name}**, thu hồi **+${refundLt.toLocaleString('vi-VN')}** ${em('su_linhthach')} (Số dư: **${nextBal.toLocaleString('vi-VN')} LT**).`,
    };
  });
}
