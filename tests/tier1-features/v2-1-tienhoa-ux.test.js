import test from 'node:test';
import assert from 'node:assert/strict';
import {
  __resetEvolutionTestStore,
  getEvolutionHub,
  craftChanThanBinhTinh,
  evolveWeapon,
} from '../../src/services/evolutionService.js';
import { buildTienHoaV21Command } from '../../scripts/deploy_v2_1_botghost.mjs';
import { validateGraph } from '../../scripts/ga_builder_lib.mjs';

const FORBIDDEN_UNICODE_EMOJI_RE = /[\u{1F300}-\u{1FAFF}]/u;

function seedFuyumiTestUser() {
  __resetEvolutionTestStore({
    '757091869183311872': {
      username: 'Fuyumi',
      level: 100,
      linh_thach: 250000,
      pets: [
        {
          pet_id: 1,
          pet_type: 'cuu_vi_hong_ho',
          pet_name: '« Hồng - Nguyên Sơ Thánh Nữ »',
          level: 100,
          star: 10,
          is_evolved: true,
          is_hon_nguyen: true,
          is_active: true,
          status: 'ready',
          affection_tier: 10,
          affection_points: 10000,
        },
      ],
      items: [
        {
          id: 101,
          item_id: 'weapon_mythic_1',
          enchant_grade: 'S',
          is_evolved: false,
          is_unique: true,
          quantity: 1,
          equipped_to_pet: true,
          slot: 'weapon',
        },
        {
          id: 102,
          item_id: 'weapon_mythic_4',
          enchant_grade: 'D',
          is_evolved: false,
          is_unique: false,
          quantity: 2,
          equipped_to_pet: false,
          slot: null,
        },
      ],
      domains: [],
      inventory: {
        evo_crystal: 43,
        chaos_essence_shard: 5,
        chan_than_binh_tinh: 4,
        chan_than_binh_manh: 6,
        hon_nguyen_dao_tinh: 2,
      },
    },
  });
}

test('getEvolutionHub supports all 5 tabs, shows cuu_vi_hong_ho, and fixes Binh Tinh typo', async () => {
  seedFuyumiTestUser();
  try {
    const tabs = ['overview', 'pet_evo', 'weapon_evo', 'hon_nguyen', 'craft'];
    const titles = new Set();
    for (const tab of tabs) {
      const hub = await getEvolutionHub('757091869183311872', { tab });
      assert.equal(hub.success, true);
      assert.equal(hub.tab, tab);
      assert.equal(hub.evo_crystal, 43);
      assert.equal(hub.chaos_essence_shard, 5);
      assert.equal(hub.chan_than_binh_tinh, 4);
      assert.equal(hub.chan_than_binh_manh, 6);
      assert.equal(hub.hon_nguyen_dao_tinh, 2);
      assert.equal(/Bình Tinh/.test(`${hub.title}\n${hub.description}`), false, `Found typo Bình Tinh on tab ${tab}`);
      assert.equal(FORBIDDEN_UNICODE_EMOJI_RE.test(`${hub.title}\n${hub.description}`), false, `Found Unicode emoji on tab ${tab}`);
      titles.add(hub.title);

      if (tab === 'overview' || tab === 'pet_evo' || tab === 'hon_nguyen') {
        assert.equal(hub.description.includes('Bạn chưa sở hữu Linh Thú Độc Nhất nào'), false);
        assert.match(hub.description, /cuu_vi_hong_ho|Nguyên Sơ Thánh Nữ/);
      }
      if (tab === 'weapon_evo') {
        assert.match(hub.description, /weapon_mythic_1/);
        assert.match(hub.description, /Chân Thần Binh Tinh/);
      }
      if (tab === 'craft') {
        assert.match(hub.description, /Hồng Mông Tiến Hóa Tinh/);
        assert.match(hub.description, /Chân Thần Binh Tinh/);
      }
    }
    assert.equal(titles.size, 5);
  } finally {
    __resetEvolutionTestStore(null);
  }
});

test('craftChanThanBinhTinh and evolveWeapon auto-select spare mythic weapon when sacrificeItemId is empty', async () => {
  seedFuyumiTestUser();
  try {
    const craftRes = await craftChanThanBinhTinh('757091869183311872', { sacrificeItemId: '' });
    assert.equal(craftRes.success, true);
    assert.equal(craftRes.chan_than_binh_tinh, 5);

    const wepRes = await evolveWeapon('757091869183311872', '', { sacrificeItemId: '   ' });
    assert.equal(wepRes.success, true);
    assert.equal(wepRes.evolved, true);
    assert.equal(wepRes.item_id, 'weapon_mythic_1');
  } finally {
    __resetEvolutionTestStore(null);
  }
});

test('buildTienHoaV21Command builds valid 4-tab BotGhost tree with unique api_action names and no typos', () => {
  const cmd = buildTienHoaV21Command();
  const els = cmd.elements || cmd;
  const errs = validateGraph(els);
  assert.deepEqual(errs, []);

  const serialized = JSON.stringify(els);
  assert.equal(/Bình Tinh/.test(serialized), false, 'Must not contain Bình Tinh typo');
  assert.equal(serialized.includes('"defaultValue":"chan_than_binh_tinh"'), false, 'Must not contain useless chan_than_binh_tinh modal default');
  assert.equal(serialized.includes('"placeholder":"chan_than_binh_tinh"'), false, 'Must not contain useless chan_than_binh_tinh modal placeholder');
  assert.equal(FORBIDDEN_UNICODE_EMOJI_RE.test(serialized), false);

  const apiNames = els
    .filter((e) => e.type === 'action' && e.data?.data?.type === 'api_action')
    .map((e) => e.data.data.name);
  assert.equal(new Set(apiNames).size, apiNames.length, 'Every api_action block must have a unique name');
});
