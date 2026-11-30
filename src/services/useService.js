import { supabase } from '../config/supabase.js';
import { SHOP_CONSUMABLE_BY_ID } from '../data/catalog.js';
import { buildV17SpecialConsumables } from '../data/v17ExpansionCatalog.js';
import { V19_CDN_BASE } from '../data/v19DungeonCatalog.js';
import { openMythicSelectorCard, openUniqueSelectorCard } from './specialShopService.js';
import { usePetBondCard } from './petBondService.js';
import { equipTarget } from './inventoryService.js';
import { em, uiEm } from '../config/emojiHelper.js';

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
  'potion_luck_extreme',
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

export async function useConsumableItem(userId, { itemId, category = 'pet', quantity = 1, extraText = '' } = {}) {
  const uid = String(userId);
  const cleanItem = String(itemId || '').trim();
  const qty = Math.max(1, Math.floor(Number(quantity || 1)));

  if (!cleanItem) {
    return getUseHub(uid);
  }

  if (cleanItem === 'unique_selector_card') {
    return openUniqueSelectorCard(uid, category || 'pet', qty);
  }
  if (cleanItem === 'mythic_selector_card') {
    return openMythicSelectorCard(uid, category || 'pet', qty);
  }
  if (cleanItem === 'pet_bond_card') {
    return usePetBondCard(uid, qty);
  }

  return equipTarget(uid, {
    target_id: cleanItem,
    category: 'consumable',
    quantity: qty,
    extra_text: extraText,
  });
}
