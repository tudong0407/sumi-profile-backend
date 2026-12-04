import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createTestServer } from '../helpers/testServer.js';
import { assertPngValid } from '../helpers/pngValidator.js';
import { FIXTURE_USERS } from '../helpers/fixtures.js';
import { renderProfileCard } from '../../src/canvas/profileRenderer.js';
import { getFuyumiProfileMock } from '../../src/services/profileService.js';
import { EQUIPMENT_BY_ID } from '../../src/data/catalog.js';
import { getBetEpochInfo, BET_LOCK_SECONDS } from '../../src/services/betService.js';
import { getRuntimeConfig } from '../../src/services/runtimeConfigService.js';
import { markUserAckedInCache, clearUpdateGateCache } from '../../src/services/updateGateService.js';

describe('Tier 1 - Profile Card Rendering (PNG & JSON)', () => {
  let testServer;

  before(async () => {
    testServer = await createTestServer();
  });

  after(async () => {
    if (testServer) await testServer.close();
  });

  it('1. GET /api/profile/:userId renders 1500x750 PNG card for Fuyumi', async () => {
    const res = await testServer.fetch(`/api/profile/${FIXTURE_USERS.fuyumi.userId}`);
    assert.equal(res.status, 200, `Expected 200, received ${res.status}`);

    const contentType = res.headers.get('content-type');
    assert.ok(contentType?.includes('image/png'), `Expected image/png, received ${contentType}`);
    assert.match(res.headers.get('vary') || '', /Accept/i);

    const buffer = Buffer.from(await res.arrayBuffer());
    assertPngValid(buffer, 1500, 750);
  });

  it('2. GET /api/profile/:userId.png extension resolves cleanly to 1500x750 PNG', async () => {
    const res = await testServer.fetch(`/api/profile/${FIXTURE_USERS.fuyumi.userId}.png`);
    assert.equal(res.status, 200, `Expected 200, received ${res.status}`);

    const contentType = res.headers.get('content-type');
    assert.ok(contentType?.includes('image/png'), `Expected image/png, received ${contentType}`);

    const buffer = Buffer.from(await res.arrayBuffer());
    assertPngValid(buffer, 1500, 750);
  });

  it('3. GET /api/profile/:userId?format=json returns full user profile structure for Fuyumi', async () => {
    const res = await testServer.fetch(`/api/profile/${FIXTURE_USERS.fuyumi.userId}?format=json`);
    assert.equal(res.status, 200, `Expected 200, received ${res.status}`);

    const json = await res.json();
    assert.equal(json.success, true);
    assert.ok(json.data, 'Must return data object');
    assert.equal(json.data.user_id, FIXTURE_USERS.fuyumi.userId);
    assert.match(json.data.username, /Fuyumi/);
    assert.equal(json.data.level, FIXTURE_USERS.fuyumi.level);
    assert.ok(json.data.pet, 'Fuyumi profile must include active pet');
    assert.match(json.data.pet.name, /Cửu Vĩ Hồng Hồ|Hồng Mông Đế Nữ/);
    assert.match(json.data.realm, /Cửu Vĩ Tiên Chủ|Hỗn Độn Chúa Tể/);
  });

  it('4. GET /api/profile/:userId.json extension route returns JSON payload', async () => {
    const res = await testServer.fetch(`/api/profile/${FIXTURE_USERS.fuyumi.userId}.json`);
    assert.equal(res.status, 200, `Expected 200, received ${res.status}`);

    const json = await res.json();
    assert.equal(json.success, true);
    assert.equal(json.data.user_id, FIXTURE_USERS.fuyumi.userId);
    assert.equal(typeof json.data.exp, 'number');
    assert.equal(typeof json.data.next_level_exp, 'number');
  });

  it('5. GET /api/profile/:userId?format=json returns clean Lv.1 beginner schema + starter pet for new user', async () => {
    const res = await testServer.fetch(`/api/profile/${FIXTURE_USERS.defaultUser.userId}?format=json`);
    assert.equal(res.status, 200, `Expected 200, received ${res.status}`);

    const json = await res.json();
    assert.equal(json.success, true);
    assert.equal(json.data.user_id, FIXTURE_USERS.defaultUser.userId);
    assert.ok(json.data.username.startsWith('Tu Sĩ #'));
    assert.equal(json.data.level, 1);
    assert.equal(json.data.exp, 0);
    assert.equal(json.data.linh_thach, 0);
    assert.equal(json.data.realm, 'I. Luyện Khí Sơ Kỳ');
    assert.ok(json.data.pet, 'Beginner user must receive default Phàm Phẩm starter pet');
    assert.equal(json.data.pet.name, 'Hóa Thạch Nham Nham Thú');
    assert.equal(json.data.pet.rarity, 'Phàm Phẩm');
    assert.equal(json.data.pet.atk, 120);
    assert.equal(json.data.pet.def, 180);
    assert.equal(json.data.pet.spd, 100);
    assert.ok(Array.isArray(json.data.equipped_roles), 'equipped_roles should be an array');
    assert.equal(json.data.equipped_roles.length, 0);
  });

  it('6. renderProfileCard renders longest weapon (weapon_mythic_2) + AI background bg_15_fuyumi_paradise.png at 1500x750', async () => {
    const mock = getFuyumiProfileMock();
    mock.background_url = 'backgrounds/bg_15_fuyumi_paradise.png';
    mock.pet.equipment = {
      weapon: EQUIPMENT_BY_ID.weapon_mythic_2,
      gem: EQUIPMENT_BY_ID.gem_epic_3,
      soul: EQUIPMENT_BY_ID.soul_mythic_2,
    };
    const buf = await renderProfileCard(mock);
    assertPngValid(buf, 1500, 750);
  });

  it('7. Wave 1 Audit A-M1/A-C1/A-C4: .webp ignores Accept: application/json, /api/bet/card enforces phase cache headers, and /api/roll/autoroll validates numeric params', async () => {
    const profWebp = await testServer.fetch(`/api/profile/${FIXTURE_USERS.fuyumi.userId}.webp`, {
      headers: { Accept: 'application/json' },
    });
    assert.equal(profWebp.status, 200);
    assert.ok(profWebp.headers.get('content-type')?.includes('image/webp'));

    const rankWebp = await testServer.fetch(`/api/rank/${FIXTURE_USERS.fuyumi.userId}.webp`, {
      headers: { Accept: 'application/json' },
    });
    assert.equal(rankWebp.status, 200);
    assert.ok(rankWebp.headers.get('content-type')?.includes('image/webp'));

    const rankExtLess = await testServer.fetch(`/api/rank/${FIXTURE_USERS.fuyumi.userId}`);
    assert.equal(rankExtLess.status, 200);
    assert.match(rankExtLess.headers.get('vary') || '', /Accept/i);

    // /api/bet/card phase cache headers
    const { epoch: curEp, remainingSec } = getBetEpochInfo();
    const lockSec = Number(getRuntimeConfig('bet')?.cooldownSeconds ?? BET_LOCK_SECONDS);
    if (remainingSec > lockSec + 2) {
      const fightAttempt = await testServer.fetch(`/api/bet/card/${curEp}.webp?p=fighting`);
      assert.equal(fightAttempt.status, 403);
      assert.equal(fightAttempt.headers.get('cache-control'), 'no-store');
      const fightJson = await fightAttempt.json();
      assert.equal(fightJson.locked, true);

      const betPreview = await testServer.fetch(`/api/bet/card/${curEp}.webp?p=betting`);
      assert.equal(betPreview.status, 200);
      assert.match(betPreview.headers.get('cache-control') || '', /^public, max-age=\d+$/);

      const omittedPhase = await testServer.fetch(`/api/bet/card/${curEp}.webp`);
      assert.equal(omittedPhase.status, 200);
      assert.equal(omittedPhase.headers.get('cache-control'), 'no-store');
    }
    const pastEp = Math.max(1, curEp - 1);
    const pastCard = await testServer.fetch(`/api/bet/card/${pastEp}.webp`);
    assert.equal(pastCard.status, 200);
    assert.equal(pastCard.headers.get('cache-control'), 'public, max-age=300');

    // /api/roll/autoroll numeric/boolean/placeholder validation
    const uid = '100000000000000088';
    markUserAckedInCache(uid);
    const headers = { 'Content-Type': 'application/json' };
    if (process.env.BACKEND_API_KEY) headers['x-api-key'] = process.env.BACKEND_API_KEY;
    try {
      const badReserve = await testServer.fetch('/api/roll/autoroll', {
        method: 'POST',
        headers,
        body: JSON.stringify({ userId: uid, reserveLt: -50, maxRolls: 100 }),
      });
      assert.equal(badReserve.status, 400);

      const badMax = await testServer.fetch('/api/roll/autoroll', {
        method: 'POST',
        headers,
        body: JSON.stringify({ userId: uid, reserveLt: 0, maxRolls: 'Infinity' }),
      });
      assert.equal(badMax.status, 400);

      const validTypes = await testServer.fetch('/api/roll/autoroll', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          userId: uid,
          pool: 'equipment',
          target: 'mythic',
          maxRolls: 100,
          reserveLt: 1000,
          useTicket: true,
        }),
      });
      assert.equal(validTypes.status, 200);
      const validJson = await validTypes.json();
      assert.equal(typeof validJson, 'object');
    } finally {
      clearUpdateGateCache(uid);
    }
  });
});
