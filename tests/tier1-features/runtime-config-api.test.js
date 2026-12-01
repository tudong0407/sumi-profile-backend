import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import app, { appendRenderRevisionToUrl } from '../../src/server.js';
import {
  RUNTIME_CONFIG_SCHEMA,
  CANVAS_RENDER_DEFAULTS,
  getRuntimeConfigRevision,
} from '../../src/services/runtimeConfigService.js';
import { cacheBattleReport, getBattleCacheStats } from '../../src/services/battleService.js';

describe('Task 4 - Admin Runtime-Config API Routes & Cache-Busting', () => {
  let server;
  let baseUrl;
  let prevApiKey;
  const TEST_API_KEY = 'task4-test-backend-api-key';

  before(async () => {
    prevApiKey = process.env.BACKEND_API_KEY;
    process.env.BACKEND_API_KEY = TEST_API_KEY;
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    if (prevApiKey === undefined) {
      delete process.env.BACKEND_API_KEY;
    } else {
      process.env.BACKEND_API_KEY = prevApiKey;
    }
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('1. Rejects unauthenticated or wrong x-api-key on admin runtime-config endpoints with 401/403', async () => {
    const resNoKey = await fetch(`${baseUrl}/api/admin/runtime-config`);
    assert.ok([401, 403].includes(resNoKey.status), `Expected 401/403 without key, got ${resNoKey.status}`);

    const resWrongKey = await fetch(`${baseUrl}/api/admin/runtime-config/minigames`, {
      method: 'PUT',
      headers: {
        'content-type': 'application/json',
        'x-api-key': 'wrong-key',
      },
      body: JSON.stringify({ patch: { coinflipWinRate: 0.48 } }),
    });
    assert.ok([401, 403].includes(resWrongKey.status), `Expected 401/403 with wrong key, got ${resWrongKey.status}`);

    const resAuditNoKey = await fetch(`${baseUrl}/api/admin/runtime-config/audit`);
    assert.ok([401, 403].includes(resAuditNoKey.status), `Expected 401/403 on audit without key, got ${resAuditNoKey.status}`);

    const resRollbackNoKey = await fetch(`${baseUrl}/api/admin/runtime-config/minigames/rollback`, {
      method: 'POST',
    });
    assert.ok([401, 403].includes(resRollbackNoKey.status), `Expected 401/403 on rollback without key, got ${resRollbackNoKey.status}`);
  });

  it('2. GET /api/admin/runtime-config with valid x-api-key returns all 13 modules, presets, 10 renderDefaults, and rtp', async () => {
    const res = await fetch(`${baseUrl}/api/admin/runtime-config`, {
      headers: { 'x-api-key': TEST_API_KEY },
    });
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.equal(json.ok, true);
    assert.ok(json.schema && typeof json.schema === 'object');
    assert.ok(json.presets && typeof json.presets === 'object');
    assert.ok(json.renderDefaults && typeof json.renderDefaults === 'object');
    assert.ok(json.configs && typeof json.configs === 'object');
    assert.ok(json.revisions && typeof json.revisions === 'object');
    assert.ok(json.rtp && typeof json.rtp === 'object');

    const schemaKeys = Object.keys(RUNTIME_CONFIG_SCHEMA);
    assert.equal(schemaKeys.length, 13);
    for (const k of schemaKeys) {
      assert.ok(k in json.configs, `Missing configs.${k}`);
      assert.ok(k in json.revisions, `Missing revisions.${k}`);
    }
    assert.equal(Object.keys(json.renderDefaults).length, Object.keys(CANVAS_RENDER_DEFAULTS).length);
    assert.equal(Object.keys(json.renderDefaults).length, 10);
    assert.equal(typeof json.rtp.coinflipRtpPct, 'number');
  });

  it('3. PUT /api/admin/runtime-config/minigames with invalid crashStepReachProb returns 400 and ok: false', async () => {
    const res = await fetch(`${baseUrl}/api/admin/runtime-config/minigames`, {
      method: 'PUT',
      headers: {
        'content-type': 'application/json',
        'x-api-key': TEST_API_KEY,
      },
      body: JSON.stringify({ patch: { crashStepReachProb: [1, 0.2, 0.9] } }),
    });
    assert.equal(res.status, 400);
    const json = await res.json();
    assert.equal(json.ok, false);
    assert.ok(json.error);
    assert.ok(Array.isArray(json.errors) && json.errors.length > 0);
    assert.ok(typeof json.message === 'string' && json.message.length > 0);

    const resUnknown = await fetch(`${baseUrl}/api/admin/runtime-config/nonexistent_module_xyz`, {
      method: 'PUT',
      headers: {
        'content-type': 'application/json',
        'x-api-key': TEST_API_KEY,
      },
      body: JSON.stringify({ patch: {} }),
    });
    assert.equal(resUnknown.status, 404);
  });

  it('4. GET /api/admin/runtime-config/audit returns 200 and audit array', async () => {
    const res = await fetch(`${baseUrl}/api/admin/runtime-config/audit?limit=10`, {
      headers: { 'x-api-key': TEST_API_KEY },
    });
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.equal(json.ok, true);
    assert.ok(Array.isArray(json.audit));
  });

  it('5. POST /api/admin/invalidate-cache clears runtime config and render caches and reports revision', async () => {
    const res = await fetch(`${baseUrl}/api/admin/invalidate-cache`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': TEST_API_KEY,
      },
      body: JSON.stringify({
        clearRuntimeConfig: true,
        clearRenderCaches: true,
      }),
    });
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.equal(json.success, true);
    assert.equal(json.cleared_runtime_config, true);
    assert.equal(json.cleared_render_caches, true);
    assert.equal(typeof json.render_revision, 'number');
  });

  it('6. appendRenderRevisionToUrl appends/replaces rc=<rev>, keeps {turn} placeholders, and ignores non-canvas URLs', () => {
    assert.equal(
      appendRenderRevisionToUrl('/api/wiki/pet/fox.webp?v=1.7-s8', 4),
      '/api/wiki/pet/fox.webp?v=1.7-s8&rc=4'
    );
    assert.equal(
      appendRenderRevisionToUrl('/api/bet/card/123.webp', 7),
      '/api/bet/card/123.webp?rc=7'
    );
    assert.equal(
      appendRenderRevisionToUrl('/api/vein/battle/abc/turn/{turn}.webp', 9),
      '/api/vein/battle/abc/turn/{turn}.webp?rc=9'
    );
    assert.equal(
      appendRenderRevisionToUrl('https://cdn.example.com/api/wiki/pet/fox.webp?rc=2&v=1.7-s8', 12),
      'https://cdn.example.com/api/wiki/pet/fox.webp?v=1.7-s8&rc=12'
    );
    assert.equal(
      appendRenderRevisionToUrl('/api/dungeon/boss-preview/run1.webp?rc=1', 3),
      '/api/dungeon/boss-preview/run1.webp?rc=3'
    );
    assert.equal(
      appendRenderRevisionToUrl('https://cdn.discordapp.com/emojis/123456.webp', 5),
      'https://cdn.discordapp.com/emojis/123456.webp'
    );
    assert.equal(
      appendRenderRevisionToUrl('/assets/domains/hoa.webp?v=1.5', 5),
      '/assets/domains/hoa.webp?v=1.5'
    );

    const fallbackRev = getRuntimeConfigRevision('canvas_render');
    assert.ok(fallbackRev >= 1);
    assert.equal(
      appendRenderRevisionToUrl('/api/bet/card/123.webp', null),
      `/api/bet/card/123.webp?rc=${fallbackRev}`
    );
    assert.equal(
      appendRenderRevisionToUrl('/api/wiki/pet/fox.webp?v=1.7-s8', ''),
      `/api/wiki/pet/fox.webp?v=1.7-s8&rc=${fallbackRev}`
    );
    assert.equal(
      appendRenderRevisionToUrl('/api/bet/card/123.webp', '   '),
      `/api/bet/card/123.webp?rc=${fallbackRev}`
    );
    assert.equal(
      appendRenderRevisionToUrl('/api/bet/card/123.webp', 0),
      '/api/bet/card/123.webp?rc=0'
    );
  });

  it('7. Non-admin JSON responses auto-attach &rc=<rev> to canvas image URL fields cleanly', async () => {
    const rev = getRuntimeConfigRevision('canvas_render');
    const res = await fetch(`${baseUrl}/api/wiki/pet/hoa_thach_nham_nham?format=json`);
    assert.equal(res.status, 200);
    const json = await res.json();
    const imgUrl = json.image_url || json.data?.image_url || '';
    assert.ok(imgUrl.includes('/api/wiki/pet/'), `Expected /api/wiki/pet/ URL, got ${imgUrl}`);
    assert.ok(imgUrl.includes(`rc=${rev}`), `Expected rc=${rev} in ${imgUrl}`);
  });

  it('8. Rollback validates unknown module (404) and invalidate-cache clears battleReportCache', async () => {
    const resUnknown = await fetch(`${baseUrl}/api/admin/runtime-config/unknown_module_abc/rollback`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': TEST_API_KEY,
      },
      body: JSON.stringify({}),
    });
    assert.equal(resUnknown.status, 404);

    cacheBattleReport('task4_tmp_battle', { battleId: 'task4_tmp_battle', summary: 'ok' });
    assert.ok(getBattleCacheStats().reports >= 1);

    const resInv = await fetch(`${baseUrl}/api/admin/invalidate-cache`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': TEST_API_KEY,
      },
      body: JSON.stringify({ clearRenderCaches: true }),
    });
    assert.equal(resInv.status, 200);
    const invJson = await resInv.json();
    assert.equal(invJson.cleared_render_caches, true);
    assert.equal(getBattleCacheStats().reports, 0);

    cacheBattleReport('task4_canvas_key_battle', { battleId: 'task4_canvas_key_battle', summary: 'ok' });
    assert.ok(getBattleCacheStats().reports >= 1);
    const resCanvasKey = await fetch(`${baseUrl}/api/admin/invalidate-cache`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': TEST_API_KEY,
      },
      body: JSON.stringify({ configKeys: ['canvas_render'] }),
    });
    assert.equal(resCanvasKey.status, 200);
    const canvasKeyJson = await resCanvasKey.json();
    assert.equal(canvasKeyJson.success, true);
    assert.equal(canvasKeyJson.cleared_runtime_config, true);
    assert.equal(canvasKeyJson.cleared_render_caches, true);
    assert.equal(getBattleCacheStats().reports, 0);
  });

  it('9. Frame preview endpoint honors runtime config by default and explicit ?scale= override', async () => {
    const resDefault = await fetch(`${baseUrl}/api/shop/frame-preview/default.png`);
    assert.equal(resDefault.status, 200);
    assert.equal(resDefault.headers.get('content-type'), 'image/png');

    const resScaled = await fetch(`${baseUrl}/api/shop/frame-preview/default.png?scale=0.5`);
    assert.equal(resScaled.status, 200);
    assert.equal(resScaled.headers.get('content-type'), 'image/png');
  });
});
