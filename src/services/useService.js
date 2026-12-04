import { supabase } from '../config/supabase.js';
import { SHOP_CONSUMABLE_BY_ID } from '../data/catalog.js';
import { buildV17SpecialConsumables } from '../data/v17ExpansionCatalog.js';
import { V19_CDN_BASE } from '../data/v19DungeonCatalog.js';
import { openMythicSelectorCard, openUniqueSelectorCard } from './specialShopService.js';
import { usePetBondCard } from './petBondService.js';
import { equipTarget } from './inventoryService.js';
import { em, uiEm } from '../config/emojiHelper.js';
import { parsePositiveSafeInt } from '../utils/userMutex.js';

const USABLE_ITEM_IDS = new Set([
  'unique_selector_card',
  'mythic_selector_card',
  'pet_bond_card',
  'farm_auto_card',
  'exp_pill_1',
  'exp_pill_2',
  'exp_pill_3',
  'potion_luck_minor',
  'potion_luck_major',
  'potion_luck_supreme',
  'potion_exp_minor',
  'potion_exp_major',
  'potion_exp_extreme',
  'potion_battle_atk',
  'potion_battle_def',
  'title_rename_card',
  'tower_reset_card',
]);

export async function getUseHub(userId) {
  const uid = String(userId);
  const { data: inv } = await supabase
    .from('user_inventory')
    .select('item_id, quantity')
    .eq('user_id', uid)
    .gt('quantity', 0);

  const specialById = Object.fromEntries(buildV17SpecialConsumables().map((c) => [c.item_id, c]));
  const usable = (inv || []).filter((r) => USABLE_ITEM_IDS.has(r.item_id) || r.item_id.startsWith('potion_') || r.item_id.startsWith('exp_pill_'));
  const lines = usable.map((r) => {
    const meta = SHOP_CONSUMABLE_BY_ID[r.item_id] || specialById[r.item_id] || {};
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
  const cleaned = String(raw || '').replace(/`/g, '').trim();
  const folded = foldUseText(cleaned);
  if (!folded) return '';
  if (folded === 'pet_bond_card' || folded.includes('the thien cam')) return 'pet_bond_card';
  if (folded === 'unique_selector_card' || folded.includes('the trieu hoi doc nhat')) return 'unique_selector_card';
  if (folded === 'mythic_selector_card' || folded.includes('the chon than thoai')) return 'mythic_selector_card';
  return cleaned.toLowerCase();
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

export async function useConsumableItem(userId, { itemId, category = 'pet', quantity = 1, extraText = '' } = {}) {
  const uid = String(userId);
  const cleanItem = normalizeUseItemId(itemId);
  const normCategory = normalizeUseCategory(category);
  const rawQtyStr = quantity === undefined || quantity === null ? '' : String(quantity).trim();
  let qty = 1;
  if (rawQtyStr !== '' && !/^\{.+\}$/.test(rawQtyStr)) {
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

  if (cleanItem === 'unique_selector_card') {
    return finalize(await openUniqueSelectorCard(uid, normCategory, qty));
  }
  if (cleanItem === 'mythic_selector_card') {
    return finalize(await openMythicSelectorCard(uid, normCategory, qty));
  }
  if (cleanItem === 'pet_bond_card') {
    return finalize(await usePetBondCard(uid, qty));
  }

  return finalize(await equipTarget(uid, {
    targetId: cleanItem,
    category: 'consumable',
    quantity: qty,
    extra_text: extraText,
  }));
}
