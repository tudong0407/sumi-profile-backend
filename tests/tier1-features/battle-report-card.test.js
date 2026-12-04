import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createTestServer } from '../helpers/testServer.js';
import { assertPngValid } from '../helpers/pngValidator.js';
import { FIXTURE_USERS } from '../helpers/fixtures.js';
import { markUserAckedInCache, clearUpdateGateCache } from '../../src/services/updateGateService.js';
import { getCachedBattleFrame } from '../../src/services/battleService.js';

describe('Tier 1 - Pillar 3 Battle Report Image (1250x625 / 1800x900)', () => {
  let testServer;

  before(async () => {
    markUserAckedInCache(FIXTURE_USERS.fuyumi.userId);
    markUserAckedInCache(FIXTURE_USERS.hanabiraMei.userId);
    testServer = await createTestServer();
  });

  after(async () => {
    clearUpdateGateCache(FIXTURE_USERS.fuyumi.userId);
    clearUpdateGateCache(FIXTURE_USERS.hanabiraMei.userId);
    if (testServer) await testServer.close();
  });

  it('1. POST /api/battle/simulate returns battleId, concise headline, reportImagePath, and GET report PNG renders 1250x625', async () => {
    const simRes = await testServer.fetch('/api/battle/simulate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        attackerId: FIXTURE_USERS.fuyumi.userId,
        defenderId: FIXTURE_USERS.hanabiraMei.userId,
        options: { maxTurns: 20, seed: 42 },
      }),
    });

    assert.equal(simRes.status, 200);
    const json = await simRes.json();
    assert.equal(json.success, true);
    assert.ok(json.battleId && json.battleId.length >= 8, 'Must include battleId');
    assert.ok(json.headline && !json.headline.includes('\n'), 'Headline must be a single concise line');
    assert.ok(json.reportImageUrl?.includes(`/api/battle/report/${json.battleId}.png`));
    assert.ok(json.combatants?.attacker && json.combatants?.defender);
    assert.ok(Array.isArray(json.highlights) && json.highlights.length > 0);

    // Fetch cached PNG report (1.25x = 1250x625)
    const imgRes = await testServer.fetch(`/api/battle/report/${json.battleId}.png`);
    assert.equal(imgRes.status, 200);
    assert.ok(imgRes.headers.get('content-type')?.includes('image/png'));
    const buffer = Buffer.from(await imgRes.arrayBuffer());
    assertPngValid(buffer, 1250, 625);
  });

  it('2. GET /api/battle/report.png stateless endpoint renders 1800x900 PNG for two beginners', async () => {
    const imgRes = await testServer.fetch(
      `/api/battle/report.png?attacker=${FIXTURE_USERS.hanabiraMei.userId}&defender=${FIXTURE_USERS.defaultUser.userId}&seed=7`
    );
    assert.equal(imgRes.status, 200);
    assert.ok(imgRes.headers.get('content-type')?.includes('image/png'));
    const buffer = Buffer.from(await imgRes.arrayBuffer());
    assertPngValid(buffer, 1800, 900);
  });

  it('3. GET /api/battle/report/:unknown.png returns 404 cleanly', async () => {
    const res = await testServer.fetch('/api/battle/report/doesnotexist999.png');
    assert.equal(res.status, 404);
    const json = await res.json();
    assert.equal(json.success, false);
  });

  it('4. Mirror battle (attackerId === defenderId) reports winnerRole and renders 1250x625 PNG cleanly', async () => {
    const simRes = await testServer.fetch('/api/battle/simulate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        attackerId: FIXTURE_USERS.hanabiraMei.userId,
        defenderId: FIXTURE_USERS.hanabiraMei.userId,
        options: { maxTurns: 20, seed: 11 },
      }),
    });
    assert.equal(simRes.status, 200);
    const json = await simRes.json();
    assert.ok(['attacker', 'defender'].includes(json.winnerRole), 'Must expose winnerRole for mirror matches');
    const imgRes = await testServer.fetch(`/api/battle/report/${json.battleId}.png`);
    assert.equal(imgRes.status, 200);
    assertPngValid(Buffer.from(await imgRes.arrayBuffer()), 1250, 625);
  });

  it('5. Wave 1 Audit A-I3: GET /api/battle/report/:battleId.webp populates RAM cache under finalMeta index when preRender is false', async () => {
    const simRes = await testServer.fetch('/api/battle/simulate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        attackerId: FIXTURE_USERS.fuyumi.userId,
        defenderId: FIXTURE_USERS.hanabiraMei.userId,
        options: { maxTurns: 10, seed: 77, preRender: false, enforceCooldown: false },
      }),
    });
    assert.equal(simRes.status, 200);
    const json = await simRes.json();
    assert.equal(json.success, true);
    const lastIdx = json.framesMeta[json.framesMeta.length - 1].index;
    assert.equal(getCachedBattleFrame(json.battleId, lastIdx), null);

    const webpRes = await testServer.fetch(`/api/battle/report/${json.battleId}.webp`);
    assert.equal(webpRes.status, 200);
    assert.ok(webpRes.headers.get('content-type')?.includes('image/webp'));
    const bytes = Buffer.from(await webpRes.arrayBuffer());
    assert.ok(bytes.length > 16);

    const cachedAfter = getCachedBattleFrame(json.battleId, lastIdx);
    assert.ok(cachedAfter && Buffer.isBuffer(cachedAfter), 'Final WebP must be cached in RAM under finalMeta index');
    assert.equal(cachedAfter.length, bytes.length);
  });
});
