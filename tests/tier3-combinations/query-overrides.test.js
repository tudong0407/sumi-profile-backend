import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createTestServer } from '../helpers/testServer.js';
import { assertPngValid } from '../helpers/pngValidator.js';
import { FIXTURE_USERS } from '../helpers/fixtures.js';
import { isValidLiveRemoteAvatarUrl } from '../../src/services/profileService.js';

describe('Tier 3 - Query Parameter Precedence & Overrides', () => {
  let testServer;

  before(async () => {
    testServer = await createTestServer();
  });

  after(async () => {
    if (testServer) await testServer.close();
  });

  it('1. ?username query parameter overrides database username in JSON response', async () => {
    const overrideName = 'TuSĩGhost_GhiĐè';
    const res = await testServer.fetch(
      `/api/profile/${FIXTURE_USERS.defaultUser.userId}?format=json&username=${encodeURIComponent(overrideName)}`
    );
    assert.equal(res.status, 200);

    const json = await res.json();
    assert.equal(json.data.username, overrideName);
  });

  it('2. ?title query parameter overrides default title in JSON response', async () => {
    const overrideTitle = 'Đệ Nhất Kiếm Thần';
    const res = await testServer.fetch(
      `/api/profile/${FIXTURE_USERS.defaultUser.userId}?format=json&title=${encodeURIComponent(overrideTitle)}`
    );
    assert.equal(res.status, 200);

    const json = await res.json();
    assert.equal(json.data.custom_title, overrideTitle);
  });

  it('3. ?avatar query parameter override accepts external/local avatar URL for rendering', async () => {
    const res = await testServer.fetch(
      `/api/profile/${FIXTURE_USERS.defaultUser.userId}?avatar=assets/fuyumi_avatar.png`
    );
    assert.equal(res.status, 200);

    const buffer = Buffer.from(await res.arrayBuffer());
    assertPngValid(buffer, 2000, 1000);
  });

  it('4. Combined overrides (username + title + bg) take precedence simultaneously', async () => {
    const overrideName = 'Bách Chiến Tiên Vương 🦊';
    const overrideTitle = 'Chủ Tọa Hội Đồng';
    const overrideBg = 'assets/celestial_palace_pink.png';

    const url = `/api/profile/${FIXTURE_USERS.defaultUser.userId}?format=json&username=${encodeURIComponent(overrideName)}&title=${encodeURIComponent(overrideTitle)}&bg=${encodeURIComponent(overrideBg)}`;
    const res = await testServer.fetch(url);
    assert.equal(res.status, 200);

    const json = await res.json();
    assert.equal(json.data.username, overrideName);
    assert.equal(json.data.custom_title, overrideTitle);
    assert.equal(json.data.background_url, overrideBg);

    // Also verify PNG rendering with combined overrides
    const pngUrl = `/api/profile/${FIXTURE_USERS.defaultUser.userId}?username=${encodeURIComponent(overrideName)}&title=${encodeURIComponent(overrideTitle)}&bg=${encodeURIComponent(overrideBg)}`;
    const resPng = await testServer.fetch(pngUrl);
    assert.equal(resPng.status, 200);
    const buffer = Buffer.from(await resPng.arrayBuffer());
    assertPngValid(buffer, 2000, 1000);
  });

  it('5. ?fallback_avatar overrides stored avatar_url when user invokes /profile with live Discord icon', async () => {
    const uid = FIXTURE_USERS.defaultUser.userId;
    const oldAvatar = `https://cdn.discordapp.com/avatars/${uid}/old_avatar_hash_v1.png`;
    const newAvatar = `https://cdn.discordapp.com/avatars/${uid}/new_avatar_hash_v2.webp`;

    const res1 = await testServer.fetch(
      `/api/profile/${uid}?format=json&fallback_id=${uid}&fallback_avatar=${encodeURIComponent(oldAvatar)}`
    );
    assert.equal(res1.status, 200);
    const json1 = await res1.json();
    assert.equal(json1.data.avatar_url, oldAvatar);

    const res2 = await testServer.fetch(
      `/api/profile/${uid}?format=json&fallback_id=${uid}&fallback_avatar=${encodeURIComponent(newAvatar)}`
    );
    assert.equal(res2.status, 200);
    const json2 = await res2.json();
    assert.equal(json2.data.avatar_url, newAvatar);
  });

  it('6. isValidLiveRemoteAvatarUrl rejects mismatched user IDs, default avatar, and BotGhost placeholders', () => {
    assert.equal(
      isValidLiveRemoteAvatarUrl('https://cdn.discordapp.com/avatars/111111111111111111/abc.png', '757091869183311872'),
      null
    );
    assert.equal(
      isValidLiveRemoteAvatarUrl('https://example.com/assets/default_avatar.png', '757091869183311872'),
      null
    );
    assert.equal(
      isValidLiveRemoteAvatarUrl('{user_icon}', '757091869183311872'),
      null
    );
    assert.equal(
      isValidLiveRemoteAvatarUrl('https://cdn.discordapp.com/avatars/757091869183311872/ok_hash.webp', '757091869183311872'),
      'https://cdn.discordapp.com/avatars/757091869183311872/ok_hash.webp'
    );
  });
});
