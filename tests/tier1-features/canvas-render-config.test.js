import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { loadImage } from '@napi-rs/canvas';
import {
  CANVAS_SAFETY_CAPS,
  resolveCanvasDimensions,
  createConfiguredCanvas,
  withCanvasRenderSlot,
  renderFramePreviewBuffer,
} from '../../src/canvas/drawUtils.js';
import { renderProfileCard } from '../../src/canvas/profileRenderer.js';
import { renderRankCard } from '../../src/canvas/rankRenderer.js';
import { renderBattleCard } from '../../src/canvas/battleRenderer.js';
import { renderTeamBattleCard } from '../../src/canvas/teamBattleRenderer.js';
import {
  renderElementalChart,
  renderWikiItemCard,
  renderWikiPetCard,
} from '../../src/canvas/wikiRenderer.js';
import {
  __setRuntimeConfigForTest,
  CANVAS_RENDER_DEFAULTS,
  sanitizeCanvasTarget,
} from '../../src/services/runtimeConfigService.js';
import {
  getStaticCacheVersion,
  getOrRenderDynamicCard,
  getPrerenderStatus,
  clearAllRenderCaches,
  evictRamCachesToBudget,
  RAM_CACHE_BYTE_BUDGET,
} from '../../src/services/staticAssetCacheService.js';
import { clearBetCardCache } from '../../src/services/betService.js';
import { clearDungeonPreviewCache } from '../../src/services/dungeonService.js';

function makeMinimalBattleResult() {
  return {
    battleId: 'test_canvas_cfg',
    turnCount: 3,
    winner: { id: '1', name: 'Tu Sĩ A', pet: 'Hóa Thạch Nham Nham Thú', side: 'attacker' },
    loser: { id: '2', name: 'Tu Sĩ B', pet: 'Hóa Thạch Nham Nham Thú', side: 'defender' },
    initialHp: { attacker: 2000, defender: 2000 },
    finalHp: { attacker: 900, defender: 0 },
    combatants: {
      attacker: {
        id: '1',
        name: 'Tu Sĩ A',
        userLevel: 10,
        petName: 'Hóa Thạch Nham Nham Thú',
        petType: 'hoa_thach_nham_nham',
        petRarity: 'Phàm Phẩm',
        element: 'Thổ',
        level: 10,
        atk: 200,
        def: 150,
        spd: 120,
        maxHp: 2000,
        finalHp: 900,
        equipment: {},
      },
      defender: {
        id: '2',
        name: 'Tu Sĩ B',
        userLevel: 10,
        petName: 'Hóa Thạch Nham Nham Thú',
        petType: 'hoa_thach_nham_nham',
        petRarity: 'Phàm Phẩm',
        element: 'Thổ',
        level: 10,
        atk: 180,
        def: 140,
        spd: 110,
        maxHp: 2000,
        finalHp: 0,
        equipment: {},
      },
    },
  };
}

function makeMinimalTeamBattleResult() {
  return {
    battleId: 'test_team_cfg',
    turnCount: 2,
    winnerSide: 'A',
    teamA: [
      {
        id: '1',
        name: 'Đội Trưởng A',
        petName: 'Hóa Thạch Nham Nham Thú',
        petType: 'hoa_thach_nham_nham',
        element: 'Thổ',
        level: 10,
        maxHp: 3000,
        currentHp: 2200,
        atk: 300,
        def: 200,
        spd: 150,
      },
    ],
    teamB: [
      {
        id: '2',
        name: 'Đội Trưởng B',
        petName: 'Hóa Thạch Nham Nham Thú',
        petType: 'hoa_thach_nham_nham',
        element: 'Thổ',
        level: 10,
        maxHp: 3000,
        currentHp: 0,
        atk: 250,
        def: 180,
        spd: 120,
      },
    ],
  };
}

describe('Tier 1 - Unified Canvas Render Config & 10-Target Wiring', () => {
  afterEach(() => {
    __setRuntimeConfigForTest(null);
    clearAllRenderCaches();
  });

  it('0. Exposes exact CANVAS_SAFETY_CAPS constants', () => {
    assert.deepEqual(CANVAS_SAFETY_CAPS, {
      MIN_DIM: 200,
      MAX_W: 2560,
      MAX_H: 1600,
      MAX_PIXELS: 3_200_000,
      SHARPEN_MAX_PIXELS: 2_500_000,
      SHARPEN_MIN_SCALE: 0.85,
      MAX_CONCURRENT: 2,
    });
  });

  it('1. resolveCanvasDimensions(1000, 500, { mode: scale, scale: 0.8, webpQuality: 75 }) -> [800, 400, clamped=false, shouldSharpen=false]', () => {
    const dims = resolveCanvasDimensions(1000, 500, { mode: 'scale', scale: 0.8, webpQuality: 75 });
    assert.equal(dims.outW, 800);
    assert.equal(dims.outH, 400);
    assert.equal(dims.clamped, false);
    assert.equal(dims.shouldSharpen, false);
    assert.equal(dims.webpQuality, 75);
  });

  it('2. resolveCanvasDimensions(1000, 500, { mode: custom, width: 2000, height: 500, lockAspect: true }) -> [2000, 1000, shouldSharpen=true]', () => {
    const dims = resolveCanvasDimensions(1000, 500, {
      mode: 'custom',
      width: 2000,
      height: 500,
      lockAspect: true,
    });
    assert.equal(dims.outW, 2000);
    assert.equal(dims.outH, 1000);
    assert.equal(dims.shouldSharpen, true);
  });

  it('3. resolveCanvasDimensions(2000, 1150, { mode: scale, scale: 2.0 }) -> clamped=true, <= 3.2MP, shouldSharpen=false', () => {
    const dims = resolveCanvasDimensions(2000, 1150, { mode: 'scale', scale: 2.0 });
    assert.equal(dims.clamped, true);
    assert.ok(dims.outW * dims.outH <= 3_200_000, `Pixels ${dims.outW * dims.outH} exceeded 3.2M`);
    assert.ok(dims.outW <= 2560);
    assert.ok(dims.outH <= 1600);
    assert.equal(dims.shouldSharpen, false);
  });

  it('4. resolveCanvasDimensions(1000, 500, { mode: custom, width: 1200, height: 1200, lockAspect: false, fitMode: contain }) -> 1200x1200 contain', () => {
    const dims = resolveCanvasDimensions(1000, 500, {
      mode: 'custom',
      width: 1200,
      height: 1200,
      lockAspect: false,
      fitMode: 'contain',
    });
    assert.equal(dims.outW, 1200);
    assert.equal(dims.outH, 1200);
    assert.equal(dims.fitMode, 'contain');
  });

  it('5. createConfiguredCanvas(1000, 500, bet_card) reacts live to __setRuntimeConfigForTest', () => {
    __setRuntimeConfigForTest('canvas_render', {
      targets: {
        bet_card: { mode: 'scale', scale: 1.25, webpQuality: 84 },
      },
    });
    const { canvas, dims } = createConfiguredCanvas(1000, 500, 'bet_card');
    assert.equal(canvas.width, 1250);
    assert.equal(canvas.height, 625);
    assert.equal(dims.webpQuality, 84);
  });

  it('6. profileRenderer respects scale: 0.5 (500x250 canvas, no Math.max(1, ...) clamping)', async () => {
    __setRuntimeConfigForTest('canvas_render', {
      targets: {
        profile: { mode: 'scale', scale: 0.5, webpQuality: 70 },
      },
    });
    const bufFromCfg = await renderProfileCard({ user_id: '1', username: 'Test' }, { format: 'png' });
    const imgCfg = await loadImage(bufFromCfg);
    assert.equal(imgCfg.width, 500);
    assert.equal(imgCfg.height, 250);

    const bufExplicit = await renderProfileCard(
      { user_id: '1', username: 'Test' },
      { format: 'png', dpiScale: 0.6 },
    );
    const imgExplicit = await loadImage(bufExplicit);
    assert.equal(imgExplicit.width, 600);
    assert.equal(imgExplicit.height, 300);
  });

  it('7. Remaining render targets react live to runtime canvas_render overrides', async () => {
    __setRuntimeConfigForTest('canvas_render', {
      targets: {
        rank: { mode: 'scale', scale: 1.0 },
        battle_final: { mode: 'scale', scale: 0.8 },
        battle_mid: { mode: 'scale', scale: 0.5 },
        bet_card: { mode: 'scale', scale: 0.6 },
        dungeon_card: { mode: 'scale', scale: 0.55 },
        team_battle: { mode: 'scale', scale: 0.5 },
        team_battle_turn: { mode: 'scale', scale: 0.65 },
        wiki_cards: { mode: 'scale', scale: 0.7 },
        frame_preview: { mode: 'scale', scale: 0.75 },
      },
    });

    const rankImg = await loadImage(await renderRankCard({ user_id: '1', username: 'Rank' }, { format: 'png' }));
    assert.equal(rankImg.width, 1000);
    assert.equal(rankImg.height, 205);

    const bat = makeMinimalBattleResult();
    const batFinalImg = await loadImage(await renderBattleCard(bat, { format: 'png', renderTarget: 'battle_final' }));
    assert.equal(batFinalImg.width, 800);
    assert.equal(batFinalImg.height, 400);

    const batMidImg = await loadImage(await renderBattleCard(bat, { format: 'png', renderTarget: 'battle_mid' }));
    assert.equal(batMidImg.width, 500);
    assert.equal(batMidImg.height, 250);

    const betImg = await loadImage(await renderBattleCard(bat, { format: 'png', renderTarget: 'bet_card' }));
    assert.equal(betImg.width, 600);
    assert.equal(betImg.height, 300);

    const dgnImg = await loadImage(await renderBattleCard(bat, { format: 'png', renderTarget: 'dungeon_card' }));
    assert.equal(dgnImg.width, 550);
    assert.equal(dgnImg.height, 275);

    const teamBat = makeMinimalTeamBattleResult();
    const teamImg = await loadImage(await renderTeamBattleCard(teamBat, { format: 'png', renderTarget: 'team_battle' }));
    assert.equal(teamImg.width, 1000);
    assert.equal(teamImg.height, 575);

    const teamTurnImg = await loadImage(
      await renderTeamBattleCard(teamBat, { format: 'png', renderTarget: 'team_battle_turn' }),
    );
    assert.equal(teamTurnImg.width, 1300);
    assert.equal(teamTurnImg.height, 748);

    const chartImg = await loadImage(await renderElementalChart({ format: 'png' }));
    assert.equal(chartImg.width, 700);
    assert.equal(chartImg.height, 350);

    const itemImg = await loadImage(
      await renderWikiItemCard({ item_id: 'weapon_common_1', item_name: 'Kiếm', rarity_key: 'common', element: 'Kim' }, { format: 'png' }),
    );
    assert.equal(itemImg.width, 700);
    assert.equal(itemImg.height, 350);

    const petImg = await loadImage(
      await renderWikiPetCard({ pet_type: 'hoa_thach_nham_nham', pet_name: 'Nham', rarity_key: 'common', element: 'Thổ' }, { format: 'png' }),
    );
    assert.equal(petImg.width, 700);
    assert.equal(petImg.height, 350);

    const frameImg = await loadImage(await renderFramePreviewBuffer('default', { format: 'png' }));
    assert.equal(frameImg.width, 240);
    assert.equal(frameImg.height, 240);
  });

  it('8. withCanvasRenderSlot enforces MAX_CONCURRENT = 2 globally under contention & nested re-entrancy', async () => {
    let active = 0;
    let peakConcurrent = 0;
    const tasks = Array.from({ length: 6 }, (_, idx) =>
      Promise.resolve().then(() =>
        withCanvasRenderSlot(`slot-test-${idx}`, async () => {
          active += 1;
          peakConcurrent = Math.max(peakConcurrent, active);
          await Promise.resolve();
          const nested = await withCanvasRenderSlot(`slot-test-${idx}`, async () => idx * 10);
          await new Promise((r) => setTimeout(r, 15));
          active -= 1;
          return nested;
        }),
      ),
    );
    const out = await Promise.all(tasks);
    assert.deepEqual(out, [0, 10, 20, 30, 40, 50]);
    assert.ok(peakConcurrent <= 2, `Expected peakConcurrent <= 2, got ${peakConcurrent}`);
    assert.equal(peakConcurrent, 2);
  });

  it('9. Byte-budgeted 40MB cache, version revision suffix, and clear hooks work cleanly', async () => {
    assert.equal(RAM_CACHE_BYTE_BUDGET, 40 * 1024 * 1024);
    assert.match(getStaticCacheVersion(), /-rc\d+$/);

    await getOrRenderDynamicCard('dyn:1', 'h1', async () => Buffer.alloc(1024, 1));
    await getOrRenderDynamicCard('dyn:2', 'h2', async () => Buffer.alloc(2048, 2));
    assert.equal(getPrerenderStatus().dynamicRamEntries, 2);

    evictRamCachesToBudget(1500);
    assert.equal(getPrerenderStatus().dynamicRamEntries, 0);

    await getOrRenderDynamicCard('dyn:3', 'h3', async () => Buffer.alloc(512, 3));
    clearAllRenderCaches();
    assert.equal(getPrerenderStatus().dynamicRamEntries, 0);
    assert.equal(getPrerenderStatus().ready, 0);

    assert.equal(typeof clearBetCardCache, 'function');
    assert.equal(typeof clearDungeonPreviewCache, 'function');
    clearBetCardCache();
    clearDungeonPreviewCache();
  });

  it('10. resolveCanvasDimensions sharpens at exact boundary effScale === 0.85', () => {
    const dims = resolveCanvasDimensions(1000, 500, { mode: 'scale', scale: 0.85 });
    assert.equal(dims.outW, 850);
    assert.equal(dims.outH, 425);
    assert.equal(dims.effScaleX, 0.85);
    assert.equal(dims.effScaleY, 0.85);
    assert.equal(dims.shouldSharpen, true);
  });

  it('11. fitMode cover is preserved without downgrade and crops/centers cleanly to outW x outH', () => {
    const dims = resolveCanvasDimensions(1000, 500, {
      mode: 'custom',
      width: 1200,
      height: 1200,
      lockAspect: false,
      fitMode: 'cover',
    });
    assert.equal(dims.outW, 1200);
    assert.equal(dims.outH, 1200);
    assert.equal(dims.fitMode, 'cover');

    const { canvas, ctx, dims: cDims } = createConfiguredCanvas(1000, 500, {
      mode: 'custom',
      width: 1200,
      height: 1200,
      lockAspect: false,
      fitMode: 'cover',
    });
    assert.equal(cDims.fitMode, 'cover');
    const m = ctx.getTransform();
    assert.ok(Math.abs(m.a - 2.4) < 1e-6, `Expected scaleX 2.4, got ${m.a}`);
    assert.ok(Math.abs(m.d - 2.4) < 1e-6, `Expected scaleY 2.4, got ${m.d}`);
    assert.ok(Math.abs(m.e - (-600)) < 1e-6, `Expected translateX -600, got ${m.e}`);
    assert.ok(Math.abs(m.f - 0) < 1e-6, `Expected translateY 0, got ${m.f}`);

    // Draw outer red regions (x: 0..250 & 750..1000) and center green region (x: 250..750)
    ctx.fillStyle = '#ff0000';
    ctx.fillRect(0, 0, 250, 500);
    ctx.fillRect(750, 0, 250, 500);
    ctx.fillStyle = '#00ff00';
    ctx.fillRect(250, 0, 500, 500);

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const leftEdge = ctx.getImageData(0, 600, 1, 1).data;
    const rightEdge = ctx.getImageData(1199, 600, 1, 1).data;
    ctx.restore();
    assert.equal(canvas.width, 1200);
    assert.equal(canvas.height, 1200);
    assert.ok(leftEdge[1] > 200 && leftEdge[0] < 20, `Expected green at left edge, got [${leftEdge}]`);
    assert.ok(rightEdge[1] > 200 && rightEdge[0] < 20, `Expected green at right edge, got [${rightEdge}]`);

    // Wide target (1000x500 -> 1200x300) centers vertically and clips top/bottom cleanly
    const wide = createConfiguredCanvas(1000, 500, {
      mode: 'custom',
      width: 1200,
      height: 300,
      lockAspect: false,
      fitMode: 'cover',
    });
    const wm = wide.ctx.getTransform();
    assert.ok(Math.abs(wm.a - 1.2) < 1e-6, `Expected wide scaleX 1.2, got ${wm.a}`);
    assert.ok(Math.abs(wm.d - 1.2) < 1e-6, `Expected wide scaleY 1.2, got ${wm.d}`);
    assert.ok(Math.abs(wm.e - 0) < 1e-6, `Expected wide translateX 0, got ${wm.e}`);
    assert.ok(Math.abs(wm.f - (-150)) < 1e-6, `Expected wide translateY -150, got ${wm.f}`);
  });

  it('12. sanitizeCanvasTarget guards width/height <= 0 by falling back to defTarget before upFactor', () => {
    const bothZero = sanitizeCanvasTarget(
      'profile',
      { mode: 'custom', width: 0, height: 0, lockAspect: true },
      CANVAS_RENDER_DEFAULTS.profile
    );
    assert.equal(bothZero.width, CANVAS_RENDER_DEFAULTS.profile.width);
    assert.equal(bothZero.height, CANVAS_RENDER_DEFAULTS.profile.height);

    const zeroWidth = sanitizeCanvasTarget(
      'profile',
      { mode: 'custom', width: 0, height: 500, lockAspect: true },
      CANVAS_RENDER_DEFAULTS.profile
    );
    assert.equal(zeroWidth.width, CANVAS_RENDER_DEFAULTS.profile.width);
    assert.equal(zeroWidth.height, 500);

    const zeroHeight = sanitizeCanvasTarget(
      'profile',
      { mode: 'custom', width: 500, height: 0, lockAspect: true },
      CANVAS_RENDER_DEFAULTS.profile
    );
    assert.equal(zeroHeight.width, 500);
    assert.equal(zeroHeight.height, CANVAS_RENDER_DEFAULTS.profile.height);

    const tinyDerivedZero = sanitizeCanvasTarget(
      'rank',
      { mode: 'custom', width: 1, lockAspect: true },
      CANVAS_RENDER_DEFAULTS.rank,
      { mode: 'custom', width: 1, lockAspect: true }
    );
    assert.ok(tinyDerivedZero.width >= 200 && tinyDerivedZero.height >= 200);
  });
});
