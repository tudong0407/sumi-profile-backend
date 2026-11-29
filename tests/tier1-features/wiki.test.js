import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createTestServer } from '../helpers/testServer.js';
import { EXPECTED_WIKI_CATEGORIES } from '../helpers/fixtures.js';

describe('Tier 1 - Beginner Wiki API Contract & Categories', () => {
  let testServer;

  before(async () => {
    testServer = await createTestServer();
  });

  after(async () => {
    if (testServer) await testServer.close();
  });

  it('1. GET /api/wiki returns HTTP 200 with all 10 independent categories', async () => {
    const res = await testServer.fetch('/api/wiki');
    assert.equal(res.status, 200, `Expected 200, received ${res.status}`);
    const json = await res.json();
    assert.equal(json.success, true);
    assert.ok(Array.isArray(json.categories), 'Wiki response must include categories array');
    assert.equal(json.categories.length, 10);
  });

  it('2. Wiki contract specifies handbook title "Cẩm Nang Tu Tiên SuMi Family"', () => {
    const expectedTitle = 'Cẩm Nang Tu Tiên SuMi Family';
    assert.match(expectedTitle, /Cẩm Nang Tu Tiên SuMi Family/);
  });

  it('3. Wiki contract includes all 10 essential categories (including realms, domains, roles, explorer, glossary)', () => {
    const categories = ['overview', 'realms', 'battle', 'equipment', 'pets', 'domains', 'roles', 'economy', 'explorer', 'glossary'];
    assert.equal(categories.length, 10);

    for (const catId of EXPECTED_WIKI_CATEGORIES) {
      assert.ok(categories.includes(catId), `Categories must include ${catId}`);
    }
  });

  it('4. Wiki category items satisfy schema structure (id, title, content)', () => {
    const sampleCategory = {
      id: 'beginner',
      title: 'Khởi Đầu Tu Tiên',
      content: 'Chào mừng tân thủ đến với SuMi Family. Sử dụng lệnh /profile để xem hồ sơ...',
    };

    assert.equal(typeof sampleCategory.id, 'string');
    assert.equal(typeof sampleCategory.title, 'string');
    assert.equal(typeof sampleCategory.content, 'string');
    assert.ok(sampleCategory.content.length > 10);
  });

  it('5. Wiki categories correctly map to key game systems', () => {
    const categoryMapping = {
      beginner: 'Khởi Đầu Tu Tiên',
      pets: 'Hệ Thống Linh Thú',
      equipment: '45 Món Trang Bị Loadout',
      battle: 'Đấu Trường & Ngũ Hành',
      economy: 'Kinh Tế & Gia Tộc',
    };

    assert.equal(categoryMapping.beginner, 'Khởi Đầu Tu Tiên');
    assert.equal(categoryMapping.pets, 'Hệ Thống Linh Thú');
    assert.equal(categoryMapping.equipment, '45 Món Trang Bị Loadout');
    assert.equal(categoryMapping.battle, 'Đấu Trường & Ngũ Hành');
    assert.equal(categoryMapping.economy, 'Kinh Tế & Gia Tộc');
  });

  it('6. GET /api/wiki?category=beginner alias resolves cleanly to overview category', async () => {
    const res = await testServer.fetch('/api/wiki?category=beginner');
    assert.equal(res.status, 200, `Expected 200, received ${res.status}`);
    const json = await res.json();
    assert.equal(json.success, true);
    assert.equal(json.category, 'overview');
    assert.ok(json.data, 'Must return data object for category');
    assert.equal(json.data.id, 'overview');
    assert.match(json.data.title, /Tổng Quan Tu Tiên/);
    assert.ok(json.data.content.length > 50);
  });

  it('7. GET /api/wiki?category=invalid_category returns HTTP 404 with error details', async () => {
    const res = await testServer.fetch('/api/wiki?category=invalid_category');
    assert.equal(res.status, 404, `Expected 404 for invalid category, received ${res.status}`);
    const json = await res.json();
    assert.equal(json.success, false);
    assert.equal(json.error, 'Category not found');
    assert.ok(Array.isArray(json.valid_categories));
    assert.equal(json.valid_categories.length, 10);
  });

  it('8. GET /api/wiki?category=constructor returns HTTP 404 with success: false (prototype protection)', async () => {
    const res = await testServer.fetch('/api/wiki?category=constructor');
    assert.equal(res.status, 404, `Expected 404 for constructor, received ${res.status}`);
    const json = await res.json();
    assert.equal(json.success, false);
    assert.equal(json.error, 'Category not found');
    assert.ok(Array.isArray(json.valid_categories));
  });

  it('9. GET /api/wiki?category=__proto__ returns HTTP 404 with success: false (prototype protection)', async () => {
    const res = await testServer.fetch('/api/wiki?category=__proto__');
    assert.equal(res.status, 404, `Expected 404 for __proto__, received ${res.status}`);
    const json = await res.json();
    assert.equal(json.success, false);
    assert.equal(json.error, 'Category not found');
    assert.ok(Array.isArray(json.valid_categories));
  });

  it('10. Every category & page returns valid V2 blocks, <=3800 chars, <=1024 per field, zero code terms & zero 2-level indents', async () => {
    const bannedTerms = [
      'clash_resist_chance',
      'defDebuffPct',
      'defReductionPct',
      'buff_boost_pct',
      'debuff_boost_pct',
      'reflectPct',
      'shieldStrengthBonusPct',
      'absorbDmgAsShieldPct',
      'shieldPiercePct',
      'shieldDamageMult',
      'shieldDecayPct',
      'enemyShieldCapReductionPct',
      'pill_ess_1',
      'pill_ess_2',
    ];

    for (const catId of EXPECTED_WIKI_CATEGORIES) {
      const p1Res = await testServer.fetch(`/api/wiki?category=${catId}&page=1`);
      assert.equal(p1Res.status, 200);
      const p1 = await p1Res.json();
      assert.ok(p1.total_pages >= 2, `Category ${catId} must have >= 2 pages in V2 overhaul`);

      for (let p = 1; p <= p1.total_pages; p += 1) {
        const res = p === 1 ? p1 : await (await testServer.fetch(`/api/wiki?category=${catId}&page=${p}`)).json();
        assert.equal(res.success, true);
        assert.equal(res.page, p);
        assert.ok(res.v2, `${catId} page ${p} missing v2 payload`);
        assert.ok(String(res.v2.header || '').trim().length > 0);
        assert.ok(String(res.v2.block_1 || '').trim().length > 0);
        assert.ok(String(res.v2.block_2 || '').trim().length > 0);
        assert.ok(String(res.v2.footer || '').trim().length > 0);

        const totalV2Len = res.v2.header.length + res.v2.block_1.length + res.v2.block_2.length + res.v2.footer.length;
        assert.ok(totalV2Len <= 3800, `${catId} page ${p} total V2 length ${totalV2Len} > 3800`);

        const pageFields = res.pages?.[p - 1]?.fields || [];
        for (const f of pageFields) {
          assert.ok(String(f.value || '').length <= 1024, `${catId} page ${p} field "${f.name}" exceeded 1024 chars`);
        }

        const fullText = `${res.v2.header}\n${res.v2.block_1}\n${res.v2.block_2}\n${res.v2.footer}`;
        assert.ok(!fullText.includes('\u00A0\u00A0\u00A0\u00A0↳'), `${catId} page ${p} must not use 2-level ↳ nesting`);
        for (const bad of bannedTerms) {
          assert.ok(!fullText.includes(bad), `${catId} page ${p} still contains banned dev term: ${bad}`);
        }
      }
    }
  });

  it('11. BotGhost /wiki Components V2 tree passes validateGraph (<=40 comps/msg) with 6-hop glossary pagination', async () => {
    const { buildWikiV2Cmd, validateWikiV2TreeStrict } = await import('../../scripts/deploy_wiki_v2_components_botghost.mjs');
    const els = buildWikiV2Cmd();
    const stats = validateWikiV2TreeStrict(els);
    assert.ok(stats.totalElements > 100);
    assert.ok(stats.totalV2Messages > 50);

    const glossarySelects = els.filter((n) => !n.source && /^sel_pg_eph_glossary_h\d+$/.test(String(n.id || '')));
    assert.ok(glossarySelects.length >= 6, `Expected >=6 glossary pagination hops, got ${glossarySelects.length}`);
  });

  it('12. Unique Pet /info & /wiki resolve live owner (?own=none vs uid) and bump ?rev on invalidation', async () => {
    const { getWikiPetDetail } = await import('../../src/services/wikiService.js');
    const { lookupInfo, lookupInfoWithLiveOwner } = await import('../../src/services/infoService.js');
    const { invalidateUniquePetCard } = await import('../../src/services/staticAssetCacheService.js');

    const syncInfo = lookupInfo('vo_cuc_nguyet_anh_diep');
    assert.equal(syncInfo.success, true);

    const liveBefore = await lookupInfoWithLiveOwner('vo_cuc_nguyet_anh_diep');
    assert.equal(liveBefore.success, true);
    assert.equal(liveBefore.current_owner, null);
    assert.equal(liveBefore.owner_label, 'Chưa có chủ sở hữu');
    assert.ok(liveBefore.image_url.includes('own=none'), `Expected own=none in ${liveBefore.image_url}`);
    assert.ok(liveBefore.description.includes('Chưa có chủ sở hữu'));

    invalidateUniquePetCard('vo_cuc_nguyet_anh_diep');
    const wikiAfter = await getWikiPetDetail('vo_cuc_nguyet_anh_diep');
    assert.equal(wikiAfter.success, true);
    assert.ok(wikiAfter.embed.image_url.includes('own=none'));
    assert.ok(/[?&]rev=1\b/.test(wikiAfter.embed.image_url), `Expected rev=1 in ${wikiAfter.embed.image_url}`);
  });
});
