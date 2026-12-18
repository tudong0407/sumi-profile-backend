import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  LATEST_VERSION,
  CURRENT_UPDATE_VERSION,
  CHANGELOGS,
  getChangelogPayload,
} from '../../src/data/changelogs.js';
import {
  AI_KNOWLEDGE_SLICES,
  selectRelevantKnowledgeSlices,
} from '../../src/data/aiKnowledgeBase.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../..');
const EMOJI_PICTOGRAPH_RE = /\p{Extended_Pictographic}/u;

test('changelogs.js latest version is 3.1 with /santhu, PA B2, 33 HN BGs, C1 Silky Velvet, and all 7 merged shortcuts', () => {
  assert.equal(LATEST_VERSION, '3.1');
  assert.equal(CURRENT_UPDATE_VERSION, '3.1');
  assert.equal(CHANGELOGS[0]?.version, '3.1');

  const p1 = getChangelogPayload('3.1', 1);
  assert.equal(p1.success, true);
  assert.equal(p1.version, '3.1');
  assert.ok(p1.total_pages >= 2);

  let combined = '';
  for (let p = 1; p <= p1.total_pages; p += 1) {
    const pl = getChangelogPayload('3.1', p);
    assert.equal(pl.success, true);
    assert.equal(EMOJI_PICTOGRAPH_RE.test(`${pl.title}\n${pl.description}`), false, `Unicode pictograph found on Ver 3.1 page ${p}`);
    assert.equal(/\u00A0{4}↳/u.test(pl.description), false, `2-level nesting found on Ver 3.1 page ${p}`);
    combined += `\n${pl.title}\n${pl.description}`;
  }

  for (const kw of [
    '/santhu',
    'Đồ Giám Ma Thú',
    'Alpha Đột Kích',
    'Lò Hồn Tinh',
    'PA B2',
    '225',
    '2.000 LT',
    '3.375 LT',
    '15 Vé/ngày',
    '33',
    '74/74',
    'C1 Silky Velvet',
    'Phương án A',
    '/giveaway',
    '/music',
    '/sticky',
    '/farm',
    '/roll',
    '/profile',
    '/exchange',
    '71/100',
  ]) {
    assert.ok(combined.includes(kw), `V31_CHANGELOG missing required keyword: ${kw}`);
  }
});

test('aiKnowledgeBase.js removes stale 116 LT / 1.800 LT quaytran pricing and documents Ver 3.1 /santhu, PA B2, and Tier-1 merges', () => {
  const allKbText = Object.values(AI_KNOWLEDGE_SLICES).join('\n');
  assert.equal(/116 LT|1\.044 LT|1\.800 LT|200 LT\/Vé/i.test(allKbText), false, 'Stale /quaytran pricing found in aiKnowledgeBase.js');

  assert.match(AI_KNOWLEDGE_SLICES.signature_phap_tuong, /225 LT/);
  assert.match(AI_KNOWLEDGE_SLICES.signature_phap_tuong, /2\.000 LT/);
  assert.match(AI_KNOWLEDGE_SLICES.signature_phap_tuong, /3\.375 LT/);
  assert.match(AI_KNOWLEDGE_SLICES.signature_phap_tuong, /15 Vé\/ngày/);

  assert.ok(AI_KNOWLEDGE_SLICES.v31_santhu_pab2, 'Missing v31_santhu_pab2 slice');
  assert.match(AI_KNOWLEDGE_SLICES.v31_santhu_pab2, /\/santhu/);
  assert.match(AI_KNOWLEDGE_SLICES.v31_santhu_pab2, /100\/130\/150/);
  assert.match(AI_KNOWLEDGE_SLICES.v31_santhu_pab2, /C1 Silky Velvet/);

  const ragRes = selectRelevantKnowledgeSlices('huong dan /santhu va gia /quaytran pa b2 ver 3.1');
  assert.ok(ragRes.keys.includes('v31_santhu_pab2'), `Expected v31_santhu_pab2 in RAG keys: ${JSON.stringify(ragRes.keys)}`);

  // Preserve <= 1800 pairwise RAG budget invariant
  const entries = Object.entries(AI_KNOWLEDGE_SLICES);
  for (let i = 0; i < entries.length; i += 1) {
    for (let j = i + 1; j < entries.length; j += 1) {
      const pairLen = entries[i][1].length + 2 + entries[j][1].length;
      assert.ok(pairLen <= 1800, `Pair ${entries[i][0]}+${entries[j][0]} exceeded 1800 chars: ${pairLen}`);
    }
  }
});

test('sumi-wiki local data JSONs include Ver 3.1 changelog, /santhu guide + Tier-1 migration map, and PA B2 /quaytran pricing', () => {
  const changelogsJson = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'sumi-wiki/data/changelogs.json'), 'utf8'));
  const guidesJson = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'sumi-wiki/data/guides.json'), 'utf8'));
  const commandsJson = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'sumi-wiki/data/commands.json'), 'utf8'));

  assert.equal(changelogsJson.latest_version, '3.1');
  assert.equal(guidesJson.version, '3.1');

  const santhuGuide = (guidesJson.categories || []).find((c) => c.id === 'santhu-v31');
  assert.ok(santhuGuide, 'Missing santhu-v31 guide category in sumi-wiki/data/guides.json');
  const santhuGuideText = JSON.stringify(santhuGuide);
  assert.match(santhuGuideText, /\/santhu/);
  assert.match(santhuGuideText, /\/giveaway/);
  assert.match(santhuGuideText, /\/exchange/);

  const equipGuide = (guidesJson.categories || []).find((c) => c.id === 'equipment');
  const equipGuideText = JSON.stringify(equipGuide || {});
  assert.doesNotMatch(equipGuideText, /200 LT\/Vé|1\.800 LT\/10x|3\.000 LT\/15 Vé/);
  assert.match(equipGuideText, /225 LT/);
  assert.match(equipGuideText, /2\.000 LT/);

  const santhuCmd = (commandsJson.commands || []).find((c) => c.id === 'santhu');
  assert.ok(santhuCmd, 'Missing /santhu entry in sumi-wiki/data/commands.json');
  assert.equal(santhuCmd.name, '/santhu');

  const qtCmd = (commandsJson.commands || []).find((c) => c.id === 'quaytran');
  assert.ok(qtCmd);
  const qtText = JSON.stringify(qtCmd);
  assert.doesNotMatch(qtText, /(?<![.\d])200 LT|1\.800 LT|3\.000 LT|116 LT/);
  assert.match(qtText, /225 LT/);
  assert.match(qtText, /2\.000 LT/);
  assert.match(qtText, /3\.375 LT/);
  assert.match(qtText, /15 Vé\/ngày/);

  // I4 regression: scan ALL of sumi-wiki/data/guides.json (FAQs, items_guide, categories) for zero stale /quaytran copy
  const guidesAllText = JSON.stringify(guidesJson);
  assert.doesNotMatch(
    guidesAllText,
    /200 LT\/Vé|1\.800 LT|3\.000 LT|159 Trấn|53 Pet/i,
    'Stale /quaytran pricing or 159 Trấn / 53 Pet copy found in sumi-wiki/data/guides.json',
  );

  const qtFaq = (guidesJson.faqs || []).find((f) => f.id === 'faq_quaytran_open_pool');
  assert.ok(qtFaq, 'Missing faq_quaytran_open_pool in guides.json');
  assert.match(qtFaq.answer, /219 Trấn/);
  assert.match(qtFaq.answer, /73 Pet/);
  assert.match(qtFaq.answer, /225 LT\/Vé/);
  assert.match(qtFaq.answer, /2\.000 LT/);
  assert.match(qtFaq.answer, /3\.375 LT/);
  assert.match(qtFaq.answer, /15 Vé\/ngày/);
  assert.match(qtFaq.answer, /3 TT = 15 Vé/);

  const veItem = (guidesJson.items_guide || []).find((it) => it.id === 've_cau_tran');
  assert.ok(veItem, 'Missing ve_cau_tran in guides.json items_guide');
  const veText = JSON.stringify(veItem);
  assert.doesNotMatch(veText, /200 LT\/Vé|1\.800 LT|3\.000 LT|53 Pet/i);
  assert.match(veText, /219 Trấn/);
  assert.match(veText, /73 Pet/);
  assert.match(veText, /225 LT\/Vé/);
  assert.match(veText, /2\.000 LT/);
  assert.match(veText, /3\.375 LT/);
  assert.match(veText, /15 Vé\/ngày/);
});
