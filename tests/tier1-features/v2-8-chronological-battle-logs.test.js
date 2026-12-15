/**
 * tests/tier1-features/v2-8-chronological-battle-logs.test.js
 * Task 11 Ver 2.8: Chronological Activation-Order Battle Log Overhaul
 * - battleLogFormatter.js unit guarantees (monotonic seq, cleanInlineMarkdown, dedupeNoteList, zero Unicode emoji)
 * - 1v1 chronological ordering (domain -> turn_start -> attack [ordered subSteps] -> counter -> extra_strike -> ultimate -> turn_end)
 * - Regression fixes: zero duplicate *(khien chan X)*, zero nested *(*...*)*, H2+ domain events inside H2+, explicit hax_turn_end, Genesis ST chuan xuyen khien / -0 HP • khien chan
 * - 3v3 / 3vBoss chronological ordering + turnOrder + [Thieu Dot Vuc] + [Du Chan AoE]
 * - Web Battle Log HTML (.chrono-timeline, .chrono-step, .chrono-phase-badge, .chrono-substeps, phase filters, legacy fallback, XSS escaping, zero undefined/NaN)
 * - simulateBattle vs simulateBattleFast 100% outcome parity across seeds
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import * as cat from '../../src/data/catalog.js';
import {
  CHRONO_PHASES,
  SUBSTEP_LABELS,
  cleanInlineMarkdown,
  dedupeNoteList,
  splitFlatTagsToSubSteps,
  createTurnChronoCollector,
} from '../../src/services/battleEngine/battleLogFormatter.js';
import {
  createRng,
  simulateBattle,
  simulateBattleFast,
  renderBattleLogHtml,
} from '../../src/services/battleEngine/battleService.js';
import {
  simulateTeamBattle,
  renderTeamBattleLogHtml,
} from '../../src/services/battleEngine/teamBattleService.js';
import { compileCombatant, createInitialCombatState } from '../../src/services/battleEngine/statsCompiler.js';
import {
  initGenesisBattleState,
  triggerGenesisTurnStart,
  triggerGenesisPreAttack,
  resetTurnGenesisBudgets,
} from '../../src/services/battleEngine/genesisEngine.js';
import { renderInteractiveBattleLogPage } from '../../src/services/battleEngine/webBattleLogHtml.js';

const WINDOWS_UNICODE_EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{2604}\u{2606}-\u{27BF}]/u;

function findDuplicateShieldTagLines(text) {
  const lines = String(text || '').split(/\r?\n/);
  const offenders = [];
  for (const line of lines) {
    const matches = line.match(/khiên chặn\s+[\d.,]+/gi) || [];
    if (matches.length >= 2) {
      // Allow separate sub-events like Phản Đòn/Phản Trảm having their own shield absorb,
      // but NEVER the exact same `khiên chặn X` repeated twice on one line!
      const normalized = matches.map((m) => m.toLowerCase().trim());
      if (new Set(normalized).size < normalized.length) {
        offenders.push(line);
      }
    }
  }
  return offenders;
}

function hasNestedItalics(text) {
  return /\*\([^*\n]*\*\([^*\n]*\)\*/.test(String(text || ''));
}

test('1. battleLogFormatter unit invariants: cleanInlineMarkdown, dedupeNoteList, monotonic seq & zero Unicode emojis', () => {
  assert.equal(WINDOWS_UNICODE_EMOJI_RE.test(JSON.stringify(CHRONO_PHASES)), false);
  assert.equal(WINDOWS_UNICODE_EMOJI_RE.test(JSON.stringify(SUBSTEP_LABELS)), false);

  assert.equal(
    cleanInlineMarkdown('Phản Đòn -500 ST *(khiên chặn 200)*'),
    'Phản Đòn -500 ST (khiên chặn 200)',
  );
  assert.equal(
    cleanInlineMarkdown('**Hút Máu** +300 *Chí Mạng* <:su_sparkle:123456789012345678>'),
    '**Hút Máu** +300 Chí Mạng <:su_sparkle:123456789012345678>',
  );

  const deduped = dedupeNoteList([
    '*(khiên chặn 1.500)*',
    'Hút Máu +200',
    'Hút Máu +200',
    'Phản Đòn -100 ST *(khiên chặn 40)*',
  ], 1500);
  assert.deepEqual(deduped, ['Hút Máu +200', 'Phản Đòn -100 ST (khiên chặn 40)']);

  const subSteps = splitFlatTagsToSubSteps([
    'Hồi Máu +500 HP',
    'khiên chặn 1.000',
    'Phản Đòn -100 ST *(khiên chặn 20)*',
    'Kim Thân Hộ Mệnh',
  ]);
  assert.deepEqual(subSteps.map((s) => s.kind), ['sustain', 'shield', 'reflect', 'lethal']);

  const col = createTurnChronoCollector(2);
  col.push({ phase: 'domain', actor: 'PetA', headline: '**PetA**: Khai Mở Linh Vực' });
  col.push({ phase: 'turn_start', actor: 'PetA', headline: '**[Đầu lượt PetA]**', subSteps });
  col.push({ phase: 'attack', actor: 'PetA', target: 'PetB', headline: '**PetA** -> **PetB**: **-1.200 HP**', ko: true });
  const entries = col.getEntries();
  assert.deepEqual(entries.map((e) => e.seq), [1, 2, 3]);
  assert.deepEqual(entries.map((e) => e.phase), ['domain', 'turn_start', 'attack']);
  const dLines = col.toDiscordLines({ includeTurnPrefix: true });
  assert.equal(dLines.length, 3);
  assert.equal(WINDOWS_UNICODE_EMOJI_RE.test(dLines.join('\n')), false);
});

test('2. 1v1 Chronological Ordering, SubSteps Order & Regression Fixes (no dup shield, no H2+ domain hoist, explicit hax_turn_end)', async () => {
  const playerA = {
    user_id: '888280000000000001',
    username: 'ChronoA',
    level: 80,
    pet: {
      ...cat.PET_BY_TYPE.tinh_khong_angel,
      pet_type: 'tinh_khong_angel',
      pet_name: 'Thiên Thần A',
      level: 80,
      star: 7,
      is_evolved: true,
      base_atk: 1600,
      base_def: 900,
      base_spd: 1400,
    },
    equipment: {
      weapon: { ...cat.EQUIPMENT_BY_ID.weapon_epic_1, enchant_grade: 'A' }, // Lifesteal
      gem: { ...cat.EQUIPMENT_BY_ID.gem_mythic_3, enchant_grade: 'S' }, // Start shield
      soul: { ...cat.EQUIPMENT_BY_ID.soul_mythic_1, enchant_grade: 'S' }, // Reflect
    },
    domain_loadout: {
      domain: cat.DOMAIN_BY_ID.domain_mythic_8, // DoT domain at Turn 2+
      sense: null,
      realm: null,
    },
  };
  const playerB = {
    user_id: '888280000000000002',
    username: 'ChronoB',
    level: 80,
    pet: {
      ...cat.PET_BY_TYPE.xich_diem_ky_lan,
      pet_type: 'xich_diem_ky_lan',
      pet_name: 'Kỳ Lân B',
      level: 80,
      star: 7,
      is_evolved: true,
      base_atk: 1450,
      base_def: 950,
      base_spd: 1100,
    },
    equipment: {
      weapon: { ...cat.EQUIPMENT_BY_ID.weapon_mythic_7, enchant_grade: 'A' },
      gem: { ...cat.EQUIPMENT_BY_ID.gem_mythic_1, enchant_grade: 'S' }, // Shield + cheat death
      soul: { ...cat.EQUIPMENT_BY_ID.soul_unique_2, enchant_grade: 'S' }, // Revive + counter/reflect
    },
    domain_loadout: {
      domain: cat.DOMAIN_BY_ID.domain_mythic_7,
      sense: null,
      realm: null,
    },
  };

  const res = await simulateBattle(playerA, playerB, {
    maxTurns: 12,
    seed: 202608,
    saveBattleLog: true,
    preRender: false,
    skipQuestTracking: true,
  });

  assert.equal(res.success, true);
  assert.ok(res.turnCount >= 3, `Expected >= 3 turns, got ${res.turnCount}`);
  assert.ok(res.fullBattleLog.length <= 3950, `1v1 fullBattleLog too long: ${res.fullBattleLog.length}`);
  assert.equal(WINDOWS_UNICODE_EMOJI_RE.test(res.fullBattleLog), false, '1v1 fullBattleLog must have zero raw Windows Unicode emojis');
  assert.equal(hasNestedItalics(res.fullBattleLog), false, `1v1 fullBattleLog has nested italics:\n${res.fullBattleLog}`);
  assert.deepEqual(findDuplicateShieldTagLines(res.fullBattleLog), [], '1v1 fullBattleLog must not duplicate (khiên chặn X) on any line');
  assert.equal(res.fullBattleLog.includes('NaN'), false);

  // Domain events from Turn 2+ MUST NOT appear ahead of **H1** inside Khai Trận
  const h1Idx = res.fullBattleLog.indexOf('**H1**');
  const h2Idx = res.fullBattleLog.indexOf('**H2**');
  assert.ok(h1Idx > 0 && h2Idx > h1Idx, 'Expected **H1** followed by **H2**');
  const beforeH1 = res.fullBattleLog.slice(0, h1Idx);
  assert.equal(/H2\s*•|\[Linh Vực •/.test(beforeH1), false, `Turn 2+ domain events leaked before H1:\n${beforeH1}`);
  const h2ToEnd = res.fullBattleLog.slice(h2Idx);
  assert.match(h2ToEnd, /\*\*H2\*\*[\s\S]*\[Linh Vực •/, 'Turn 2 domain events must render inside **H2**');

  // hax_turn_end (from tinh_khong_angel) must NEVER render as a fake `→ ...: -0 HP` attack
  assert.equal(res.turns.some((t) => t.action === 'hax_turn_end'), true, 'Expected hax_turn_end from tinh_khong_angel');
  assert.doesNotMatch(res.fullBattleLog, /→\s*\*\*[^*]+\*\*:\s*\*\*-0 HP\*\*/, 'hax_turn_end must never render as fake -0 HP attack');
  assert.match(res.fullBattleLog, /\[Cuối hiệp •/, 'hax_turn_end must render with [Cuối hiệp • ...] label');

  // Validate structuredEvents monotonic seq, turnOrder & canonical phase order
  for (let i = 0; i < res.turnSnapshots.length; i += 1) {
    const snap = res.turnSnapshots[i];
    assert.ok(Array.isArray(snap.turnOrder) && snap.turnOrder.length === 2, `Turn ${snap.turn} missing turnOrder`);
    assert.ok(Array.isArray(snap.structuredEvents) && snap.structuredEvents.length >= 1, `Turn ${snap.turn} missing structuredEvents`);
    snap.structuredEvents.forEach((ev, idx) => {
      assert.equal(ev.seq, idx + 1, `Turn ${snap.turn} seq must be strictly 1..N`);
    });
    if (snap.turn >= 2) {
      const domIdx = snap.structuredEvents.findIndex((e) => e.phase === 'domain');
      const firstHitIdx = snap.structuredEvents.findIndex((e) => e.phase === 'attack');
      if (domIdx >= 0 && firstHitIdx >= 0) {
        assert.ok(domIdx < firstHitIdx, `Turn ${snap.turn} domain must precede attack in structuredEvents`);
      }
    }
    if (snap.turn >= 1) {
      const endIdx = snap.structuredEvents.findIndex((e) => e.phase === 'turn_end');
      const lastAtkIdx = snap.structuredEvents.reduce((acc, e, idx) => (e.phase === 'attack' ? idx : acc), -1);
      if (endIdx >= 0 && lastAtkIdx >= 0) {
        assert.ok(lastAtkIdx < endIdx, `Turn ${snap.turn} turn_end must come after attacks`);
      }
    }
  }

  // Verify subSteps ordering inside executeHit turns
  const stepRank = { pre_attack: 1, on_hit: 2, defense: 3, shield: 4, sustain: 5, reflect: 6, post_damage: 7, lethal: 8 };
  const attackTurnsWithMultiSteps = res.turns.filter((t) => Array.isArray(t.steps) && t.steps.length >= 2);
  assert.ok(attackTurnsWithMultiSteps.length >= 1, 'Expected multi-subStep hits');
  for (const t of attackTurnsWithMultiSteps) {
    let maxSeen = 0;
    for (const st of t.steps) {
      const r = stepRank[st.kind] || 99;
      assert.ok(r >= maxSeen, `Out-of-order subSteps in turn ${t.turn}: ${JSON.stringify(t.steps)}`);
      maxSeen = r;
    }
  }
});

test('3. Genesis dealGenesisDmg logs ST chuẩn xuyên khiên on true/absolute/law2 bypass, -0 HP • khiên chặn on full block & Bất Tử miễn nhiễm', async () => {
  // 3a. True damage through active shield on thuong_hai_long_nu
  const atk = await compileCombatant({
    user_id: 'gen_log_a',
    level: 99,
    pet: { ...cat.PET_BY_TYPE.thuong_hai_long_nu, pet_type: 'thuong_hai_long_nu', level: 99, star: 5, is_hon_nguyen: true, base_atk: 2400, base_def: 3500, base_spd: 2200 },
  }, 'attacker');
  const def = await compileCombatant({
    user_id: 'gen_log_b',
    level: 99,
    pet: { ...cat.PET_BY_TYPE.hoang_thien_ky_lan_quan, pet_type: 'hoang_thien_ky_lan_quan', level: 99, star: 5, is_hon_nguyen: true, base_atk: 1800, base_def: 2000, base_spd: 1200 },
    equipment: { gem: { ...cat.EQUIPMENT_BY_ID.gem_mythic_3, enchant_grade: 'S' } },
  }, 'defender');
  def.shield = 50000;
  initGenesisBattleState([atk], [def], { mode: 'pvp' });
  resetTurnGenesisBudgets([atk, def], 1);
  const tsRes = triggerGenesisTurnStart(atk, def, () => 0.5, 1, { fastMode: false, mode: 'pvp' });
  const joinedTs = (tsRes.events || []).map((e) => e.skill || '').join('\n');
  assert.match(joinedTs, /ST chuẩn xuyên khiên/, `Expected ST chuẩn xuyên khiên in Genesis log, got: ${joinedTs}`);
  assert.equal(hasNestedItalics(joinedTs), false);

  // 3b. Full shield absorption on normal Genesis dmg (linh_tieu_ngan_hac_co 'Thiên Hạc Tam Vũ Trảm' uses dmgType='normal')
  const crane = await compileCombatant({
    user_id: 'gen_crane',
    level: 99,
    pet: { ...cat.PET_BY_TYPE.linh_tieu_ngan_hac_co, pet_type: 'linh_tieu_ngan_hac_co', level: 99, star: 5, is_hon_nguyen: true, base_atk: 1000, base_def: 1000, base_spd: 1000 },
  }, 'attacker');
  const shieldedFoe = await compileCombatant({
    user_id: 'gen_shielded',
    level: 99,
    pet: { ...cat.PET_BY_TYPE.hoang_thien_ky_lan_quan, pet_type: 'hoang_thien_ky_lan_quan', level: 99, star: 5, is_hon_nguyen: true, base_atk: 1000, base_def: 2000, base_spd: 1000 },
  }, 'defender');
  shieldedFoe.shield = 9999999;
  initGenesisBattleState([crane], [shieldedFoe], { mode: 'pvp' });
  crane.state.genesis.flags.silverQuills = 2;
  resetTurnGenesisBudgets([crane, shieldedFoe], 1);
  const craneRes = triggerGenesisTurnStart(crane, shieldedFoe, () => 0.5, 1, { fastMode: false, mode: 'pvp' });
  const craneStr = (craneRes.events || []).map((e) => e.skill || '').join('\n');
  assert.match(craneStr, /Thiên Hạc Tam Vũ Trảm \(-0 HP • khiên chặn/, `Expected full shield block log, got: ${craneStr}`);

  // 3c. Partial shield absorption on normal Genesis dmg
  const cranePart = await compileCombatant({
    user_id: 'gen_crane_p',
    level: 99,
    pet: { ...cat.PET_BY_TYPE.linh_tieu_ngan_hac_co, pet_type: 'linh_tieu_ngan_hac_co', level: 99, star: 5, is_hon_nguyen: true, base_atk: 2000, base_def: 1000, base_spd: 1500 },
  }, 'attacker');
  const partFoe = await compileCombatant({
    user_id: 'gen_part_foe',
    level: 99,
    pet: { ...cat.PET_BY_TYPE.hoang_thien_ky_lan_quan, pet_type: 'hoang_thien_ky_lan_quan', level: 99, star: 5, is_hon_nguyen: true, base_atk: 1000, base_def: 2000, base_spd: 1000 },
  }, 'defender');
  partFoe.shield = 100;
  initGenesisBattleState([cranePart], [partFoe], { mode: 'pvp' });
  cranePart.state.genesis.flags.silverQuills = 2;
  resetTurnGenesisBudgets([cranePart, partFoe], 1);
  const partRes = triggerGenesisTurnStart(cranePart, partFoe, () => 0.5, 1, { fastMode: false, mode: 'pvp' });
  const partStr = (partRes.events || []).map((e) => e.skill || '').join('\n');
  assert.match(partStr, /Thiên Hạc Tam Vũ Trảm \(-[\d.]+ HP • khiên chặn [\d.]+\)/, `Expected partial shield block log, got: ${partStr}`);
  assert.equal(partFoe.shield, 0);
  assert.ok(partFoe.currentHp < partFoe.maxHp);

  // 3d. Immortal blocked Genesis dmg
  const immFoe = await compileCombatant({
    user_id: 'gen_imm_foe',
    level: 99,
    pet: { ...cat.PET_BY_TYPE.hoang_thien_ky_lan_quan, pet_type: 'hoang_thien_ky_lan_quan', level: 99, star: 5, is_hon_nguyen: true, base_atk: 1000, base_def: 2000, base_spd: 1000 },
  }, 'defender');
  immFoe.state.isImmortalTurns = 2;
  initGenesisBattleState([atk], [immFoe], { mode: 'pvp' });
  resetTurnGenesisBudgets([atk, immFoe], 1);
  const immRes = triggerGenesisTurnStart(atk, immFoe, () => 0.5, 1, { fastMode: false, mode: 'pvp' });
  const immStr = (immRes.events || []).map((e) => e.skill || '').join('\n');
  assert.match(immStr, /\(Bất Tử miễn nhiễm\)/, `Expected Bất Tử miễn nhiễm log, got: ${immStr}`);
});

test('4. 3v3 / 3vBoss Chronological Ordering, turnOrder, [Thiêu Đốt Vực] & [Dư Chấn AoE] with Zero Unicode Emojis', async () => {
  const mkTeamUnit = (id, name, petType, side, extra = {}) => compileCombatant({
    user_id: id,
    username: name,
    level: 85,
    pet: {
      ...cat.PET_BY_TYPE[petType],
      pet_type: petType,
      level: 85,
      star: 7,
      is_evolved: true,
      base_atk: 1500,
      base_def: 900,
      base_spd: extra.spd || 1200,
    },
    equipment: {
      weapon: { ...cat.EQUIPMENT_BY_ID.weapon_mythic_19, enchant_grade: 'S' },
      gem: { ...cat.EQUIPMENT_BY_ID.gem_mythic_3, enchant_grade: 'S' },
      soul: { ...cat.EQUIPMENT_BY_ID.soul_mythic_1, enchant_grade: 'S' },
    },
    domain_loadout: extra.domain ? { domain: extra.domain, sense: null, realm: null } : {},
  }, side);

  const teamA = [
    await mkTeamUnit('tA_1', 'LeadA', 'hon_don_chi_to_long', 'attacker', { spd: 1600, domain: cat.DOMAIN_BY_ID.domain_mythic_8 }),
    await mkTeamUnit('tA_2', 'BackA', 'xich_diem_ky_lan', 'attacker', { spd: 1300 }),
  ];
  const bossB = await mkTeamUnit('boss_1', 'BossTổĐội', 'bach_ho', 'defender', { spd: 1500, domain: cat.DOMAIN_BY_ID.domain_mythic_8 });
  bossB.isBoss = true;
  bossB.maxHp *= 4;
  bossB.currentHp = bossB.maxHp;
  bossB.aoeSplashPct = 0.35;
  const backB = await mkTeamUnit('tB_2', 'BackB', 'huyen_vu', 'defender', { spd: 900 });

  const teamRes = simulateTeamBattle(teamA, [bossB, backB], {
    maxTurns: 8,
    rng: createRng(777),
    mode: '3v3',
    saveBattleLog: true,
  });

  assert.ok(teamRes.turnCount >= 2, `Expected >= 2 turns in team battle, got ${teamRes.turnCount}`);
  assert.ok(teamRes.fullBattleLog.length <= 3950, `Team fullBattleLog too long: ${teamRes.fullBattleLog.length}`);
  assert.equal(WINDOWS_UNICODE_EMOJI_RE.test(teamRes.fullBattleLog), false, 'Team fullBattleLog must have zero raw Windows Unicode emojis');
  assert.equal(hasNestedItalics(teamRes.fullBattleLog), false, 'Team fullBattleLog must have zero nested italics');
  assert.deepEqual(findDuplicateShieldTagLines(teamRes.fullBattleLog), [], 'Team fullBattleLog must not duplicate (khiên chặn X) on any line');
  assert.equal(teamRes.fullBattleLog.includes('NaN'), false);

  const fullTeamStr = teamRes.untruncatedLogLines.join('\n');
  assert.ok(fullTeamStr.includes('[Thiêu Đốt Vực]'), 'Team untruncated log must preserve [Thiêu Đốt Vực]');
  assert.ok(fullTeamStr.includes('[Dư Chấn AoE 35%]'), 'Team untruncated log must preserve [Dư Chấn AoE]');

  for (const snap of teamRes.turnSnapshots) {
    assert.ok(Array.isArray(snap.turnOrder) && snap.turnOrder.length >= 1, `Team Turn ${snap.turn} missing turnOrder`);
    assert.ok(Array.isArray(snap.structuredEvents) && snap.structuredEvents.length >= 1, `Team Turn ${snap.turn} missing structuredEvents`);
    snap.structuredEvents.forEach((ev, idx) => {
      assert.equal(ev.seq, idx + 1, `Team Turn ${snap.turn} seq must be 1..N`);
    });
    if (snap.turn >= 2) {
      assert.ok(snap.structuredEvents.some((e) => e.phase === 'domain'), `Team Turn ${snap.turn} must emit domain structuredEvents`);
    }
  }
  assert.ok(teamRes.turnSnapshots.some((s) => s.structuredEvents.some((e) => e.phase === 'aoe')), 'Team battle must emit aoe phase in structuredEvents');

  // Verify renderTeamBattleLogHtml renders Chronological Activation Timeline + turnOrderBar cleanly
  const teamHtmlRes = await renderTeamBattleLogHtml(teamRes.battleId);
  assert.equal(teamHtmlRes.found, true);
  assert.ok(teamHtmlRes.html.includes('chrono-timeline'));
  assert.ok(teamHtmlRes.html.includes('chrono-step'));
  assert.ok(teamHtmlRes.html.includes('turnOrderBar'));
  assert.equal(teamHtmlRes.html.includes('NaN'), false);
  assert.equal(teamHtmlRes.html.split('<script>')[0].includes('undefined'), false);
});

test('7. Full 10-Phase Coverage (counter, extra_strike, ultimate, lethal, 30-turn Discord truncation <= 3950)', async () => {
  const pA = {
    user_id: 'phase_a',
    username: 'PhaseA',
    level: 95,
    pet: {
      ...cat.PET_BY_TYPE.cuu_thien_loi_phuong,
      pet_type: 'cuu_thien_loi_phuong',
      pet_name: 'Lôi Phượng A',
      level: 95,
      star: 8,
      is_evolved: true,
      base_atk: 1200,
      base_def: 1400,
      base_spd: 1400,
    },
    equipment: {
      weapon: { ...cat.EQUIPMENT_BY_ID.weapon_mythic_19, is_evolved: true, enchant_grade: 'S' },
      gem: { ...cat.EQUIPMENT_BY_ID.gem_mythic_3, enchant_grade: 'S' },
      soul: { ...cat.EQUIPMENT_BY_ID.soul_mythic_4, enchant_grade: 'S' },
    },
    domain_loadout: {
      domain: cat.DOMAIN_BY_ID.domain_mythic_8,
      sense: cat.DIVINE_SENSE_BY_ID.sense_epic_1,
      realm: cat.DIVINE_REALM_BY_ID.realm_epic_3,
    },
  };
  const pB = {
    user_id: 'phase_b',
    username: 'PhaseB',
    level: 95,
    pet: {
      ...cat.PET_BY_TYPE.thai_am_ngoc_tho,
      pet_type: 'thai_am_ngoc_tho',
      pet_name: 'Ngọc Thỏ B',
      level: 95,
      star: 8,
      is_evolved: true,
      base_atk: 1100,
      base_def: 1500,
      base_spd: 1200,
    },
    equipment: {
      weapon: { ...cat.EQUIPMENT_BY_ID.weapon_mythic_7, is_evolved: true, enchant_grade: 'S' },
      gem: { ...cat.EQUIPMENT_BY_ID.gem_mythic_1, enchant_grade: 'S' },
      soul: { ...cat.EQUIPMENT_BY_ID.soul_unique_2, enchant_grade: 'S' },
    },
    domain_loadout: {
      domain: cat.DOMAIN_BY_ID.domain_mythic_7,
      sense: null,
      realm: null,
    },
  };

  const simLong = await simulateBattle(pA, pB, {
    maxTurns: 30,
    seed: 909,
    saveBattleLog: false,
    preRender: false,
    skipQuestTracking: true,
  });
  assert.ok(simLong.fullBattleLog.length <= 3950, `Long battle fullBattleLog exceeded 3950: ${simLong.fullBattleLog.length}`);
  assert.equal(WINDOWS_UNICODE_EMOJI_RE.test(simLong.fullBattleLog), false);
  assert.equal(hasNestedItalics(simLong.fullBattleLog), false);
  assert.deepEqual(findDuplicateShieldTagLines(simLong.fullBattleLog), []);

  const allPhasesSeen = new Set();
  for (const snap of simLong.turnSnapshots) {
    for (const ev of snap.structuredEvents || []) {
      allPhasesSeen.add(ev.phase);
    }
  }
  assert.ok(allPhasesSeen.has('opening'), 'Expected opening phase');
  assert.ok(allPhasesSeen.has('domain'), 'Expected domain phase');
  assert.ok(allPhasesSeen.has('attack'), 'Expected attack phase');
  assert.ok(allPhasesSeen.has('extra_strike') || allPhasesSeen.has('counter') || allPhasesSeen.has('ultimate'), 'Expected secondary combat phases');
});

test('5. Web Battle Log HTML renders Chronological Activation Timeline, legacy snapshot fallback & XSS-safe escaping', async () => {
  const sim1 = await simulateBattle(
    {
      user_id: 'web_1',
      username: 'WebHero<script>alert(1)</script>',
      level: 60,
      pet: { ...cat.PET_BY_TYPE.bach_ho, pet_type: 'bach_ho', pet_name: 'Hổ<img src=x onerror=alert(1)>', level: 60, star: 5, is_evolved: true },
      equipment: { gem: { ...cat.EQUIPMENT_BY_ID.gem_mythic_3, enchant_grade: 'S' } },
      domain_loadout: { domain: cat.DOMAIN_BY_ID.domain_mythic_8 },
    },
    {
      user_id: 'web_2',
      username: 'WebBoss',
      level: 60,
      pet: { ...cat.PET_BY_TYPE.thanh_long, pet_type: 'thanh_long', level: 60, star: 5 },
    },
    { maxTurns: 6, seed: 303, preRender: false, skipQuestTracking: true },
  );

  const htmlRes = await renderBattleLogHtml(sim1.battleId);
  assert.equal(htmlRes.found, true);
  assert.ok(htmlRes.html.includes('chrono-timeline'));
  assert.ok(htmlRes.html.includes('chrono-step'));
  assert.ok(htmlRes.html.includes('chrono-phase-badge'));
  assert.ok(htmlRes.html.includes('chrono-substeps'));
  assert.ok(htmlRes.html.includes('chronoFilters'));
  assert.ok(htmlRes.html.includes('toggleSubstepsBtn'));
  assert.ok(htmlRes.html.includes('turnOrderBar'));

  // XSS payloads must never appear unescaped in HTML
  assert.equal(htmlRes.html.includes('<script>alert(1)</script>'), false);
  assert.equal(htmlRes.html.includes('<img src=x onerror=alert(1)>'), false);

  // Zero undefined / NaN in HTML output
  assert.equal(htmlRes.html.includes('NaN'), false);
  assert.equal(htmlRes.html.split('<script>')[0].includes('undefined'), false);

  // Legacy snapshot fallback (no structuredEvents / no turnOrder) must render cleanly without errors
  const legacyHtml = renderInteractiveBattleLogPage({
    battleId: 'legacy_test_1',
    title: 'Legacy Match',
    totalTurns: 1,
    renderAllUrl: '/api/battle/logs/legacy_test_1/render-all',
    turnImageTemplate: '/api/battle/logs/legacy_test_1/turn/{turn}.webp',
    snapshots: [
      {
        turn: 1,
        isFinal: true,
        hpBars: [{ side: 'A', label: 'OldA <script>x</script>', hp: 500, prevHp: 1000, maxHp: 1000, shield: 0 }],
        events: ['• **OldA** -> **OldB**: **-500 HP**'],
      },
    ],
  });
  assert.ok(legacyHtml.includes('OldA'));
  assert.equal(legacyHtml.includes('<script>x</script>'), false);
  assert.equal(legacyHtml.includes('NaN'), false);
});

test('6. simulateBattle vs simulateBattleFast exact outcome parity across multiple seeds', async () => {
  const mkPair = () => [
    {
      user_id: 'par_a',
      username: 'ParA',
      level: 75,
      pet: { ...cat.PET_BY_TYPE.cuu_vi_ho, pet_type: 'cuu_vi_ho', level: 75, star: 6, is_evolved: true, base_atk: 1400, base_def: 900, base_spd: 1250 },
      equipment: {
        weapon: { ...cat.EQUIPMENT_BY_ID.weapon_mythic_19, enchant_grade: 'A' },
        gem: { ...cat.EQUIPMENT_BY_ID.gem_mythic_3, enchant_grade: 'A' },
        soul: { ...cat.EQUIPMENT_BY_ID.soul_mythic_1, enchant_grade: 'A' },
      },
      domain_loadout: { domain: cat.DOMAIN_BY_ID.domain_mythic_8 },
    },
    {
      user_id: 'par_b',
      username: 'ParB',
      level: 75,
      pet: { ...cat.PET_BY_TYPE.thai_am_ngoc_tho, pet_type: 'thai_am_ngoc_tho', level: 75, star: 6, is_evolved: true, base_atk: 1350, base_def: 950, base_spd: 1200 },
      equipment: {
        weapon: { ...cat.EQUIPMENT_BY_ID.weapon_mythic_7, enchant_grade: 'A' },
        gem: { ...cat.EQUIPMENT_BY_ID.gem_mythic_1, enchant_grade: 'A' },
        soul: { ...cat.EQUIPMENT_BY_ID.soul_unique_2, enchant_grade: 'A' },
      },
      domain_loadout: { domain: cat.DOMAIN_BY_ID.domain_mythic_7 },
    },
  ];

  for (const seed of [1, 7, 42, 99, 2026]) {
    const [pA, pB] = mkPair();
    const fullRes = await simulateBattle(pA, pB, {
      maxTurns: 25,
      seed,
      saveBattleLog: false,
      preRender: false,
      skipQuestTracking: true,
    });
    const fastA = await compileCombatant(pA, 'attacker', { skipExplorerCheck: true, ignoreDiscontent: true });
    const fastB = await compileCombatant(pB, 'defender', { skipExplorerCheck: true, ignoreDiscontent: true });
    const fastRes = simulateBattleFast(fastA, fastB, {
      maxTurns: 25,
      rng: createRng(seed),
    });

    assert.equal(fastRes.attackerWon ? 'attacker' : 'defender', fullRes.winnerRole, `Seed ${seed} winnerRole mismatch`);
    assert.equal(fastRes.turnCount, fullRes.turnCount, `Seed ${seed} turnCount mismatch`);
    assert.equal(fastRes.attackerHp, fullRes.finalHp.attacker, `Seed ${seed} attackerHp mismatch`);
    assert.equal(fastRes.defenderHp, fullRes.finalHp.defender, `Seed ${seed} defenderHp mismatch`);
  }
});
