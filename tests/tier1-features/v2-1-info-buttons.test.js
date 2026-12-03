import test from 'node:test';
import assert from 'node:assert/strict';
import { lookupInfo } from '../../src/services/infoService.js';
import { buildInfoCommandTree } from '../../scripts/deploy_info_toggle_botghost.mjs';
import { validateGraph } from '../../scripts/ga_builder_lib.mjs';

const FORBIDDEN_UNICODE_EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;

test('lookupInfo exposes has_evo and has_hon_nguyen accurately for weapons and pets', () => {
  const wBase = lookupInfo('weapon_mythic_1', {});
  assert.equal(wBase.success, true);
  assert.equal(wBase.entity_id, 'weapon_mythic_1');
  assert.equal(wBase.has_evo, 'true');
  assert.equal(wBase.has_hon_nguyen, 'false');

  const wEvo = lookupInfo('weapon_mythic_1', { form: 'evo' });
  assert.equal(wEvo.success, true);
  assert.equal(wEvo.has_evo, 'true');
  assert.equal(wEvo.has_hon_nguyen, 'false');
  assert.notEqual(wEvo.title, wBase.title);
  assert.match(wEvo.image_url, /form=evo/);

  const pBase = lookupInfo('hong_mong_cuu_vy_tien', {});
  const pEvo = lookupInfo('hong_mong_cuu_vy_tien', { form: 'evo' });
  const pHn = lookupInfo('hong_mong_cuu_vy_tien', { form: 'hn' });
  assert.equal(pBase.has_evo, 'true');
  assert.equal(pBase.has_hon_nguyen, 'true');
  assert.equal(new Set([pBase.title, pEvo.title, pHn.title]).size, 3);
  assert.equal(new Set([pBase.image_url, pEvo.image_url, pHn.image_url]).size, 3);

  const fuyumi = lookupInfo('cuu_vi_hong_ho', { requesterId: '757091869183311872' });
  assert.equal(fuyumi.success, true);
  assert.equal(fuyumi.has_evo, 'true');
  assert.equal(fuyumi.has_hon_nguyen, 'true');

  const evoOnly = lookupInfo('hon_don_chi_to_long', {});
  assert.equal(evoOnly.success, true);
  assert.equal(evoOnly.has_evo, 'true');
  assert.equal(evoOnly.has_hon_nguyen, 'false');

  const cPet = lookupInfo('hoa_thach_nham_nham', {});
  const cWep = lookupInfo('weapon_common_1', {});
  assert.equal(cPet.has_evo, 'false');
  assert.equal(cPet.has_hon_nguyen, 'false');
  assert.equal(cWep.has_evo, 'false');
  assert.equal(cWep.has_hon_nguyen, 'false');
});

test('buildInfoCommandTree(3) builds compact converging multi-button lanes cleanly', () => {
  const els = buildInfoCommandTree(3);
  const errs = validateGraph(els);
  assert.deepEqual(errs, []);
  assert.ok(els.length < 140, `Expected < 140 elements, got ${els.length}`);

  const serialized = JSON.stringify(els);
  assert.equal(FORBIDDEN_UNICODE_EMOJI_RE.test(serialized), false);
  assert.ok(serialized.includes('"Bản Gốc"'));
  assert.ok(serialized.includes('"Chân Thần"'));
  assert.ok(serialized.includes('"Hồn Nguyên"'));

  const apiNames = els
    .filter((e) => e.type === 'action' && e.data?.data?.type === 'api_action')
    .map((e) => e.data.data.name);
  assert.equal(new Set(apiNames).size, apiNames.length, 'Every api_action block must have a unique name');
});
