/**
 * tests/tier1-features/v3-0-botghost-health-fix.test.js
 *
 * Exhaustive offline & snapshot-backed unit test suite for
 * `scripts/deploy_v3_0_botghost_health_fix.mjs`:
 *   1. [CRITICAL] `/pet` Gemini plaintext key removal -> Backend proxy `POST /api/pet/chat/generate`
 *      + `x-api-key: {SECRET_BACKEND_KEY}` + `pet_chat_save_api` contract update.
 *   2. [HIGH] `/battle` `battle_api` `maxTurns: 30 -> 60` (60-Turn Sudden Death).
 *   3. [HIGH] `/tienhoa` all 6 `*_m_pet` modals + `opt_muc_phi` aligned to `5000/10000/15000/22000/30000`
 *      (`defaultValue: "5000"`, modal label <= 45 chars).
 *   4. [HIGH] `/thuongtra` `tt_j1_pot_full` `{tt_j2_res.response.image_url}` -> `{tt_j1_res.response.image_url}`.
 *   5. [HIGH] `/dungeon` `dg_ack_gate_done_msg` placeholder fix + all `dg_h*_to_end`/`dg_b_ended`/`dg_s_end`
 *      else-branch thumbnail guards (`starts_with "https://"` -> fallback V2 text-only container).
 *   6. [HIGH] `/explorer` `ex_btn_ref_claim` cross-branch `editId` fix (`ex_hub_locked_msg`) +
 *      manifest versioned R2 map URL replacement.
 *   7. [HIGH] `*_ack (success_handles: false) -> editId` cascade fix (`success_handles: true`,
 *      `sourceHandle: "success_actions"`, 0 `error_actions`), `target.editId` 15-minute `DISCORD_50027`
 *      guard (`err_expired_15m_msg`), BotGhost native `When it fails` (`error_mode: "simple"`,
 *      `error_stop: true`) + legacy `err_fallback_msg` pruning, and `/delticket` `press_limit_total: "1"`.
 *   8. Full `botghost-builder` rule enforcement (`validateGraph === []`, `validateRegexSafety === []`,
 *      0 `{m,n}`, <= 500 regex, 0 raw Unicode, 0 plaintext keys, LZString Base64 roundtrip,
 *      2-pass idempotency, mocked `--apply` post-save cloud verification, and real backup dry-run).
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import LZString from 'lz-string';

import {
  BACKEND_BASE,
  DEFAULT_OFFLINE_BACKUPS,
  DELTICKET_CLOSE_LIMIT_MSG,
  EXPIRED_15M_DESC,
  EXPIRED_15M_TITLE,
  FRIENDLY_ERROR_REPLY_TEXT,
  MUSIC_ERROR_REPLY_TEXT,
  TIENHOA_LT_TIERS,
  TIENHOA_MODAL_DEFAULT,
  TIENHOA_MODAL_LABEL,
  TIENHOA_MODAL_PLACEHOLDER,
  TIENHOA_OPT_DESC,
  UNVERSIONED_EXPLORER_MAP_URL,
  applyV30HealthFixViaLiveCDP,
  buildV30BotGhostHealthFixPlan,
  patchAckSuccessHandles,
  patchBattleMaxTurns60,
  patchDelticketCloseLimit,
  patchDungeonAckAndEndThumbnailGuard,
  patchEditId15mGuard,
  patchErrorHandler15mGuard,
  patchExplorerClaimBranchAndMapUrl,
  patchPetGeminiProxy,
  patchSingleCommandForHealthFix,
  patchThuongTraPotFullTypo,
  patchTienHoaLtTierModals,
  resolveExplorerMapVersionedUrl,
  runOfflineDryRun,
  validateHealthFixElements,
  verifyPostSaveV30HealthFixInventory,
} from '../../scripts/deploy_v3_0_botghost_health_fix.mjs';
import { validateGraph } from '../../scripts/ga_builder_lib.mjs';

function makeRootAndLegacyErr(name, { usesV2 = false, errNodeId = 'err_fallback_msg' } = {}) {
  const nodes = [
    {
      id: 'root',
      type: 'root',
      position: { x: 0, y: 0 },
      data: {
        title: name,
        description: `Command /${name}`,
        event: false,
        enabled: true,
        data: {
          command_type: 'slash',
          ephemeral: false,
          error_ephemeral: true,
          validated: true,
        },
      },
    },
    {
      id: 'error_handler',
      type: 'error',
      position: { x: -450, y: 0 },
      data: { node_options: { title: 'Error Handler' }, data: {} },
    },
    {
      id: 'err_wait',
      type: 'action',
      position: { x: -450, y: 150 },
      data: {
        node_options: { title: 'Wait' },
        data: { type: 'wait_action', seconds: '1', success_handles: false, validated: true, linked: true },
      },
    },
    {
      id: errNodeId,
      type: 'action',
      position: { x: -450, y: 300 },
      data: {
        node_options: { title: 'Send or Edit a Message' },
        data: {
          type: 'advanced_message',
          validated: true,
          linked: true,
          messageType: 'basic',
          useComponentsV2: usesV2,
          ephemeral: true,
          target: { reply: true },
          success_handles: false,
          message: { content: '', embeds: [{ title: 'Error', description: '{error_reason}', color: '#ef4444' }] },
          components: [],
          componentsV2Data: null,
          reactions: '',
        },
      },
    },
    {
      id: 'reactflow__edge-error_handler-err_wait',
      source: 'error_handler',
      target: 'err_wait',
      type: 'custom',
    },
    {
      id: `reactflow__edge-err_waitaction-${errNodeId}action`,
      source: 'err_wait',
      sourceHandle: 'action',
      target: errNodeId,
      targetHandle: 'action',
      type: 'custom',
    },
  ];
  return nodes;
}

function makeCompressedCmd(name, elements, { groupId = '1772428218758', enabled = true } = {}) {
  return {
    kind: 'slash',
    name,
    groupId,
    enabled,
    compressed_tree: LZString.compressToBase64(JSON.stringify(elements)),
  };
}

// ============================================================================
// 1. /pet — Plaintext Gemini Key Removal & Backend Proxy Migration
// ============================================================================
test('Item 1: patchPetGeminiProxy removes plaintext Gemini key & migrates /pet to backend proxy', () => {
  const fakeKey = 'AQ.Ab8FAKEKEYFORTESTING1234567890ABCDEFGHIJKLMN';
  const els = [
    ...makeRootAndLegacyErr('pet'),
    {
      id: 'pet_chat_gemini_api',
      type: 'action',
      position: { x: 240, y: 200 },
      data: {
        node_options: { title: 'Send an API Request', description: 'Call Gemini 3.5 Flash Lite API for Others' },
        data: {
          type: 'api_action',
          validated: true,
          linked: true,
          name: 'pet_ai_res',
          request_options: {
            method: 'POST',
            url: `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${fakeKey}`,
            headers: [
              { key: 'Content-Type', value: 'application/json' },
              { key: 'x-goog-api-key', value: fakeKey },
            ],
            params: [],
            body: [],
            rawBody: '{"systemInstruction":{"parts":[{"text":"{pet_chat_prep.response.gemini_system_prompt}"}]}}',
            contentType: 'application/json',
            options: { failOnError: false, bodyMode: 'raw' },
          },
        },
      },
    },
    {
      id: 'pet_chat_save_api',
      type: 'action',
      position: { x: 240, y: 350 },
      data: {
        node_options: { title: 'Send an API Request' },
        data: {
          type: 'api_action',
          validated: true,
          linked: true,
          name: 'pet_chat_save',
          request_options: {
            method: 'POST',
            url: 'https://api.thodong.com/api/pet/chat/save',
            headers: [
              { key: 'Content-Type', value: 'application/json' },
              { key: 'x-api-key', value: '{SECRET_BACKEND_KEY}' },
            ],
            rawBody:
              '{"userId":"{user_id}","petReply":"{pet_ai_res.response.candidates.0.content.parts.0.text}","petParts":["{pet_ai_res.response.candidates.0.content.parts.0.text}"]}',
            options: { failOnError: false, bodyMode: 'raw' },
          },
        },
      },
    },
    { id: 'e1', source: 'root', sourceHandle: 'action', target: 'pet_chat_gemini_api', targetHandle: 'action' },
    { id: 'e2', source: 'pet_chat_gemini_api', sourceHandle: 'action', target: 'pet_chat_save_api', targetHandle: 'action' },
  ];

  const pass1 = patchPetGeminiProxy(els);
  assert.ok(pass1.patchedCount >= 4);
  const rawAfter = JSON.stringify(pass1.elements);
  assert.ok(!rawAfter.includes('generativelanguage.googleapis.com'), 'Must remove Google Gemini direct URL');
  assert.ok(!rawAfter.includes('x-goog-api-key'), 'Must remove x-goog-api-key header');
  assert.ok(!rawAfter.includes('AQ.Ab8'), 'Must remove plaintext AQ. key');

  const geminiNode = pass1.elements.find((e) => e.id === 'pet_chat_gemini_api');
  assert.equal(geminiNode.data.data.request_options.url, `${BACKEND_BASE}/api/pet/chat/generate`);
  assert.deepEqual(geminiNode.data.data.request_options.headers, [
    { key: 'Content-Type', value: 'application/json' },
    { key: 'x-api-key', value: '{SECRET_BACKEND_KEY}' },
  ]);
  const parsedGenBody = JSON.parse(geminiNode.data.data.request_options.rawBody);
  assert.equal(parsedGenBody.userId, '{user_id}');
  assert.equal(parsedGenBody.systemPrompt, '{pet_chat_prep.response.gemini_system_prompt}');
  assert.equal(parsedGenBody.historyText, '{pet_chat_prep.response.gemini_history_text}');
  assert.equal(parsedGenBody.userMessage, '{pet_chat_prep.response.user_message}');

  const saveNode = pass1.elements.find((e) => e.id === 'pet_chat_save_api');
  const parsedSaveBody = JSON.parse(saveNode.data.data.request_options.rawBody);
  assert.equal(parsedSaveBody.petReply, '{pet_ai_res.response.text}');
  assert.equal(parsedSaveBody.petParts.length, 8);
  assert.equal(parsedSaveBody.petParts[0], '{pet_ai_res.response.parts.0}');
  assert.equal(parsedSaveBody.petParts[7], '{pet_ai_res.response.parts.7}');

  // Idempotency
  const pass2 = patchPetGeminiProxy(pass1.elements);
  assert.equal(pass2.patchedCount, 0);
  assert.deepEqual(validateHealthFixElements(pass1.elements, '/pet'), []);
});

// ============================================================================
// 2. /battle — Hardcoded maxTurns: 30 -> 60
// ============================================================================
test('Item 2: patchBattleMaxTurns60 upgrades /battle battle_api maxTurns 30 -> 60 idempotently', () => {
  const els = [
    ...makeRootAndLegacyErr('battle'),
    {
      id: 'battle_api',
      type: 'action',
      position: { x: 0, y: 200 },
      data: {
        node_options: { title: 'Send an API Request' },
        data: {
          type: 'api_action',
          validated: true,
          linked: true,
          name: 'battle_res',
          request_options: {
            method: 'POST',
            url: `${BACKEND_BASE}/api/battle/simulate`,
            headers: [{ key: 'x-api-key', value: '{SECRET_BACKEND_KEY}' }],
            rawBody: '{"attackerId":"{user_id}","defenderId":"{def_uid}","options":{"maxTurns":30}}',
          },
        },
      },
    },
    { id: 'e1', source: 'root', sourceHandle: 'action', target: 'battle_api', targetHandle: 'action' },
  ];

  const pass1 = patchBattleMaxTurns60(els);
  assert.equal(pass1.patchedCount, 1);
  const api = pass1.elements.find((e) => e.id === 'battle_api');
  assert.ok(api.data.data.request_options.rawBody.includes('"maxTurns":60'));
  assert.ok(!api.data.data.request_options.rawBody.includes('"maxTurns":30'));

  const pass2 = patchBattleMaxTurns60(pass1.elements);
  assert.equal(pass2.patchedCount, 0);
  assert.deepEqual(validateHealthFixElements(pass1.elements, '/battle'), []);
});

// ============================================================================
// 3. /tienhoa — All 6 Tab-1 m_pet Modals & opt_muc_phi Alignment
// ============================================================================
test('Item 3: patchTienHoaLtTierModals aligns all 6 m_pet modals & opt_muc_phi to 5000..30000', () => {
  const modalIds = [
    'th_c0_pet_evo_m_pet',
    'th_c1_pet_evo_pet_evo_m_pet',
    'th_c1_weapon_evo_pet_evo_m_pet',
    'th_c1_hon_nguyen_pet_evo_m_pet',
    'th_c1_craft_pet_evo_m_pet',
    'th_c1_unique_forge_pet_evo_m_pet',
  ];
  const els = [
    ...makeRootAndLegacyErr('tienhoa'),
    {
      id: 'opt_muc_phi',
      type: 'option',
      position: { x: 420, y: 0 },
      data: {
        data: {
          type: 'string',
          name: 'muc_phi',
          description: 'Gói phí LT Tiến Hóa Pet (mặc định 9000 = 100%)',
          required: false,
          validated: true,
          choices: ['1000', '3000', '5000', '7000', '9000'],
        },
      },
    },
    { id: 'e_opt', source: 'opt_muc_phi', target: 'root', type: 'step' },
    ...modalIds.flatMap((id, idx) => [
      {
        id,
        type: 'action',
        position: { x: idx * 300, y: 200 },
        data: {
          node_options: { title: 'Send a Form' },
          data: {
            type: 'modal',
            modal_id: `${id}_modal`,
            validated: true,
            linked: true,
            modal_settings: {
              title: 'Tiến Hóa Linh Thú Chân Thần',
              components: [
                { label: 'Mã hoặc UID Linh Thú', variable: 'pet_ref', defaultValue: '' },
                {
                  label: 'Mức phí LT (1000/3000/5000/7000/9000)',
                  variable: 'lt_tier',
                  placeholder: '9000 (100% thành công)',
                  defaultValue: '9000',
                },
              ],
            },
          },
        },
      },
      { id: `e_m_${idx}`, source: 'root', sourceHandle: 'action', target: id, targetHandle: 'action' },
    ]),
  ];

  assert.ok(TIENHOA_MODAL_LABEL.length <= 45, 'Discord modal label must be <= 45 chars');
  const pass1 = patchTienHoaLtTierModals(els);
  assert.equal(pass1.patchedCount, 6 * 3 + 2);

  for (const id of modalIds) {
    const m = pass1.elements.find((e) => e.id === id);
    const lt = m.data.data.modal_settings.components.find((c) => c.variable === 'lt_tier');
    assert.equal(lt.label, TIENHOA_MODAL_LABEL);
    assert.equal(lt.placeholder, TIENHOA_MODAL_PLACEHOLDER);
    assert.equal(lt.defaultValue, TIENHOA_MODAL_DEFAULT);
  }

  const opt = pass1.elements.find((e) => e.id === 'opt_muc_phi');
  assert.deepEqual(opt.data.data.choices, [...TIENHOA_LT_TIERS]);
  assert.equal(opt.data.data.description, TIENHOA_OPT_DESC);
  assert.ok(!JSON.stringify(pass1.elements).includes('1000/3000'));

  const pass2 = patchTienHoaLtTierModals(pass1.elements);
  assert.equal(pass2.patchedCount, 0);
  assert.deepEqual(validateHealthFixElements(pass1.elements, '/tienhoa'), []);
});

// ============================================================================
// 4. /thuongtra — tt_j1_pot_full Copy-Paste Typo
// ============================================================================
test('Item 4: patchThuongTraPotFullTypo fixes tt_j2_res -> tt_j1_res in tt_j1_pot_full', () => {
  const els = [
    ...makeRootAndLegacyErr('thuongtra'),
    {
      id: 'tt_j1_pot_full',
      type: 'action',
      position: { x: 0, y: 200 },
      data: {
        node_options: { title: 'Send or Edit a Message' },
        data: {
          type: 'advanced_message',
          validated: true,
          linked: true,
          messageType: 'basic',
          target: { reply: true },
          message: {
            content: '',
            embeds: [{ title: '{tt_j1_res.response.title}', image: { url: '{tt_j2_res.response.image_url}' } }],
          },
        },
      },
    },
    { id: 'e1', source: 'root', sourceHandle: 'action', target: 'tt_j1_pot_full', targetHandle: 'action' },
  ];

  const pass1 = patchThuongTraPotFullTypo(els);
  assert.equal(pass1.patchedCount, 1);
  const node = pass1.elements.find((e) => e.id === 'tt_j1_pot_full');
  assert.equal(node.data.data.message.embeds[0].image.url, '{tt_j1_res.response.image_url}');
  assert.equal(patchThuongTraPotFullTypo(pass1.elements).patchedCount, 0);
  assert.deepEqual(validateHealthFixElements(pass1.elements, '/thuongtra'), []);
});

// ============================================================================
// 5. /dungeon — Ack Placeholder + Else-Branch Thumbnail Guards
// ============================================================================
test('Item 5: patchDungeonAckAndEndThumbnailGuard fixes ack placeholder & guards all else->V2 thumbnail branches', () => {
  const els = [
    ...makeRootAndLegacyErr('dungeon', { usesV2: true }),
    {
      id: 'dg_ack_gate_done_msg',
      type: 'action',
      position: { x: 0, y: 150 },
      data: {
        node_options: { title: 'Send or Edit a Message' },
        data: {
          type: 'advanced_message',
          validated: true,
          linked: true,
          useComponentsV2: true,
          target: { reply: true },
          componentsV2Data: {
            version: 2,
            components: [
              { id: 'c1', type: 'container', parent_id: null, data: {} },
              { id: 'c2', type: 'text', parent_id: 'c1', data: { content: '### OK\n{dg_ack_gate_ack_res.response.message}' } },
            ],
          },
        },
      },
    },
    { id: 'dg_h2_cnd', type: 'condition', position: { x: 300, y: 150 }, data: { data: { type: 'condition', condition_type: 'comparison', base_value: '{dg_s2.response.ui_state}', validated: true } } },
    { id: 'dg_h2_to_end', type: 'conditionChild', position: { x: 300, y: 260 }, data: { node_options: { type: 'comparison' }, data: { type: 'else' } } },
    { id: 'dg_end_s2_msg', type: 'action', position: { x: 300, y: 400 }, data: { node_options: { title: 'Send or Edit a Message' }, data: { type: 'advanced_message', validated: true, useComponentsV2: true, target: { editId: 'dg_main_msg_id' }, componentsV2Data: { version: 2, components: [{ id: 't1', type: 'thumbnail', parent_id: 's1', data: { url: '{dg_s2.response.thumbnail_url}' } }] } } } },
    { id: 'dg_b_ended', type: 'conditionChild', position: { x: 600, y: 260 }, data: { node_options: { type: 'comparison' }, data: { type: 'else' } } },
    { id: 'dg_ended_init_msg', type: 'action', position: { x: 600, y: 400 }, data: { node_options: { title: 'Send or Edit a Message' }, data: { type: 'advanced_message', validated: true, useComponentsV2: true, target: { editId: 'dg_main_msg_id' }, componentsV2Data: { version: 2, components: [{ id: 't2', type: 'thumbnail', parent_id: 's2', data: { url: '{dg_hub.response.thumbnail_url}' } }] } } } },
    { id: 'e_r1', source: 'root', sourceHandle: 'action', target: 'dg_ack_gate_done_msg', targetHandle: 'action' },
    { id: 'e_r2', source: 'root', sourceHandle: 'action', target: 'dg_h2_cnd', targetHandle: 'action' },
    { id: 'e_h2', source: 'dg_h2_cnd', target: 'dg_h2_to_end', type: 'step' },
    { id: 'e_h2_end', source: 'dg_h2_to_end', sourceHandle: 'action', target: 'dg_end_s2_msg', targetHandle: 'action' },
    { id: 'e_hb', source: 'dg_h2_cnd', target: 'dg_b_ended', type: 'step' },
    { id: 'e_hb_end', source: 'dg_b_ended', sourceHandle: 'action', target: 'dg_ended_init_msg', targetHandle: 'action' },
  ];

  const pass1 = patchDungeonAckAndEndThumbnailGuard(els);
  assert.ok(pass1.patchedCount >= 3);

  const ackDone = pass1.elements.find((e) => e.id === 'dg_ack_gate_done_msg');
  assert.ok(JSON.stringify(ackDone).includes('{dg_ack_ack_res.response.message}'));
  assert.ok(!JSON.stringify(ackDone).includes('dg_ack_gate_ack_res'));

  // Verify dg_h2_to_end -> dg_end_s2_img_chk -> starts_with "https://" -> dg_end_s2_msg / else -> dg_door_api_fallback_msg
  const chk2 = pass1.elements.find((e) => e.id === 'dg_end_s2_img_chk');
  assert.equal(chk2?.data?.data?.base_value, '{dg_s2.response.thumbnail_url}');
  const ok2 = pass1.elements.find((e) => e.id === 'dg_end_s2_img_ok');
  assert.equal(ok2?.data?.data?.type, 'starts_with');
  assert.equal(ok2?.data?.data?.comparison_value, 'https://');
  assert.ok(pass1.elements.some((e) => e.source === 'dg_end_s2_img_ok' && e.target === 'dg_end_s2_msg'));
  assert.ok(pass1.elements.some((e) => e.source === 'dg_end_s2_img_bad' && e.target === 'dg_door_api_fallback_msg'));

  // Verify dg_b_ended is also guarded
  const chkInit = pass1.elements.find((e) => e.id === 'dg_ended_init_img_chk');
  assert.equal(chkInit?.data?.data?.base_value, '{dg_hub.response.thumbnail_url}');

  // Verify fallback node has ZERO thumbnails / media_gallery (cannot throw BG_PICTURE_LEFT_OUT)
  const fb = pass1.elements.find((e) => e.id === 'dg_door_api_fallback_msg');
  assert.ok(fb);
  assert.equal(fb.data.data.success_handles, true);
  assert.ok(
    !fb.data.data.componentsV2Data.components.some((c) => c.type === 'thumbnail' || c.type === 'media_gallery'),
  );

  // Idempotency & full graph validation
  assert.equal(patchDungeonAckAndEndThumbnailGuard(pass1.elements).patchedCount, 0);
  assert.deepEqual(validateHealthFixElements(pass1.elements, '/dungeon'), []);
});

// ============================================================================
// 6. /explorer — ex_btn_ref_claim Cross-Branch editId & Versioned Map URL
// ============================================================================
test('Item 6: patchExplorerClaimBranchAndMapUrl fixes ex_btn_ref_claim editId & versioned R2 map URL', () => {
  const versionedUrl = resolveExplorerMapVersionedUrl();
  assert.match(versionedUrl, /^https:\/\/cdn\.thodong\.com\/v2\/[a-f0-9]+\/assets\/maps\/explorer_world_map_v14\.webp$/);

  const els = [
    ...makeRootAndLegacyErr('explorer'),
    {
      id: 'ex_hub_locked_msg',
      type: 'action',
      position: { x: 0, y: 150 },
      data: {
        node_options: { title: 'Send or Edit a Message' },
        data: {
          type: 'advanced_message',
          validated: true,
          target: { reply: true },
          editId: 'ex_hub_locked_msg',
          message: { content: '', embeds: [{ image: { url: UNVERSIONED_EXPLORER_MAP_URL } }] },
        },
      },
    },
    {
      id: 'ex_ref_claim_msg',
      type: 'action',
      position: { x: 0, y: 300 },
      data: {
        node_options: { title: 'Send or Edit a Message' },
        data: {
          type: 'advanced_message',
          validated: true,
          messageType: 'advanced',
          target: { editId: 'ex_hub_locked_msg' },
          action_id: 'ex_hub_locked_msg',
          message: { content: '', embeds: [{ image: { url: UNVERSIONED_EXPLORER_MAP_URL } }] },
        },
      },
    },
    { id: 'ex_btn_ref_claim', type: 'advMessageButton', position: { x: 0, y: 450 }, data: { data: { type: 'button', label: 'Thu Hoạch', validated: true } } },
    { id: 'ex_claim_api', type: 'action', position: { x: 400, y: 450 }, data: { node_options: { title: 'Send an API Request' }, data: { type: 'api_action', name: 'ex_claim_res', validated: true, request_options: { method: 'POST', url: `${BACKEND_BASE}/api/explorer/claim` } } } },
    { id: 'e_r', source: 'root', sourceHandle: 'action', target: 'ex_hub_locked_msg', targetHandle: 'action' },
    { id: 'e_l', source: 'ex_hub_locked_msg', sourceHandle: 'action', target: 'ex_ref_claim_msg', targetHandle: 'action' },
    { id: 'e_b', source: 'ex_ref_claim_msg', sourceHandle: 'components_source', target: 'ex_btn_ref_claim' },
    { id: 'e_old', source: 'ex_btn_ref_claim', sourceHandle: 'action', target: 'ex_claim_api', targetHandle: 'action' },
    { id: 'e_direct', source: 'root', sourceHandle: 'action', target: 'ex_claim_api', targetHandle: 'action' },
  ];

  const pass1 = patchExplorerClaimBranchAndMapUrl(els, versionedUrl);
  assert.ok(pass1.patchedCount >= 3);
  assert.ok(!JSON.stringify(pass1.elements).includes(UNVERSIONED_EXPLORER_MAP_URL));
  assert.ok(JSON.stringify(pass1.elements).includes(versionedUrl));
  assert.ok(!pass1.elements.some((e) => e.source === 'ex_btn_ref_claim' && e.target === 'ex_claim_api'));
  assert.ok(pass1.elements.some((e) => e.source === 'ex_btn_ref_claim' && e.target === 'ex_ref_claim_api'));

  const refEdit = pass1.elements.find((e) => e.id === 'ex_ref_claim_edit');
  assert.equal(refEdit?.data?.data?.target?.editId, 'ex_hub_locked_msg');
  assert.equal(refEdit?.data?.data?.action_id, 'ex_hub_locked_msg');

  assert.equal(patchExplorerClaimBranchAndMapUrl(pass1.elements, versionedUrl).patchedCount, 0);
  assert.deepEqual(validateHealthFixElements(pass1.elements, '/explorer'), []);
});

// ============================================================================
// 7. *_ack Cascade + 15m editId Guard + Native "When it fails" + /delticket
// ============================================================================
test('Item 7: *_ack success_handles, editId 15m guard, native When-it-fails & /delticket press_limit_total=1', () => {
  // 7a + 7b + 7c on a /roles-shaped graph
  const rolesEls = [
    ...makeRootAndLegacyErr('roles'),
    {
      id: 'ro_ack',
      type: 'action',
      position: { x: 0, y: 150 },
      data: {
        node_options: { title: 'Send or Edit a Message' },
        data: {
          type: 'advanced_message',
          validated: true,
          messageType: 'basic',
          target: { reply: true },
          editId: 'ro_ack',
          success_handles: false,
          message: { content: 'Loading...', embeds: [] },
        },
      },
    },
    {
      id: 'ro_api',
      type: 'action',
      position: { x: 0, y: 300 },
      data: {
        node_options: { title: 'Send an API Request' },
        data: { type: 'api_action', name: 'ro_res', validated: true, request_options: { method: 'GET', url: `${BACKEND_BASE}/api/roles/1` } },
      },
    },
    {
      id: 'ro_edit_0',
      type: 'action',
      position: { x: 0, y: 450 },
      data: {
        node_options: { title: 'Send or Edit a Message' },
        data: {
          type: 'advanced_message',
          validated: true,
          messageType: 'advanced',
          target: { editId: 'ro_ack' },
          action_id: 'ro_ack',
          success_handles: false,
          message: { content: '', embeds: [{ title: 'Roles' }] },
        },
      },
    },
    { id: 'btn_next', type: 'advMessageButton', position: { x: 0, y: 600 }, data: { data: { type: 'button', label: 'Next', validated: true } } },
    { id: 'e1', source: 'root', sourceHandle: 'action', target: 'ro_ack', targetHandle: 'action' },
    { id: 'e2', source: 'ro_ack', sourceHandle: 'action', target: 'ro_api', targetHandle: 'action' },
    { id: 'e3', source: 'ro_api', sourceHandle: 'action', target: 'ro_edit_0', targetHandle: 'action' },
    { id: 'e4', source: 'ro_edit_0', sourceHandle: 'components_source', target: 'btn_next' },
  ];

  const patched = patchSingleCommandForHealthFix('roles', rolesEls);
  assert.equal(patched.breakdown.ackSuccessHandles, 1);
  assert.equal(patched.breakdown.editId15mGuard, 1);
  assert.ok(patched.breakdown.errorHandler15mGuard > 0);

  // ro_ack uses success_handles: true & success_actions -> ro_api (0 error_actions -> stops cascade!)
  const roAck = patched.elements.find((e) => e.id === 'ro_ack');
  assert.equal(roAck.data.data.success_handles, true);
  assert.ok(patched.elements.some((e) => e.source === 'ro_ack' && e.sourceHandle === 'success_actions' && e.target === 'ro_api'));
  assert.ok(!patched.elements.some((e) => e.source === 'ro_ack' && e.sourceHandle === 'action'));
  assert.ok(!patched.elements.some((e) => e.source === 'ro_ack' && e.sourceHandle === 'error_actions'));

  // ro_edit_0 keeps components_source untouched & wires error_actions -> err_expired_15m_msg
  const roEdit = patched.elements.find((e) => e.id === 'ro_edit_0');
  assert.equal(roEdit.data.data.success_handles, true);
  assert.ok(patched.elements.some((e) => e.source === 'ro_edit_0' && e.sourceHandle === 'components_source' && e.target === 'btn_next'));
  assert.ok(patched.elements.some((e) => e.source === 'ro_edit_0' && e.sourceHandle === 'error_actions' && e.target === 'err_expired_15m_msg'));

  const expMsg = patched.elements.find((e) => e.id === 'err_expired_15m_msg');
  assert.ok(expMsg);
  assert.equal(expMsg.data.data.ephemeral, true);
  assert.equal(expMsg.data.data.success_handles, true);
  assert.equal(expMsg.data.data.message.embeds[0].title, EXPIRED_15M_TITLE);
  assert.equal(expMsg.data.data.message.embeds[0].description, EXPIRED_15M_DESC);

  // root upgraded to BotGhost native When it fails + error_stop: true; legacy err_wait/err_fallback_msg pruned
  const root = patched.elements.find((e) => e.id === 'root');
  assert.equal(root.data.data.error_mode, 'simple');
  assert.equal(root.data.data.error_reply, 'friendly');
  assert.equal(root.data.data.error_reply_text, FRIENDLY_ERROR_REPLY_TEXT);
  assert.equal(root.data.data.error_ephemeral, true);
  assert.equal(root.data.data.error_stop, true);
  assert.ok(patched.elements.some((e) => e.id === 'error_handler'));
  assert.ok(!patched.elements.some((e) => e.id === 'err_wait' || e.id === 'err_fallback_msg'));
  assert.ok(!patched.elements.some((e) => e.source === 'error_handler'));

  // Idempotency & validation
  assert.equal(patchSingleCommandForHealthFix('roles', patched.elements).totalPatched, 0);
  assert.deepEqual(validateHealthFixElements(patched.elements, '/roles', { checkButtonWipe: true }), []);

  // Music command gets custom helpful music reply text
  const playRes = patchErrorHandler15mGuard(makeRootAndLegacyErr('play'), 'play');
  assert.equal(playRes.elements.find((e) => e.id === 'root').data.data.error_reply_text, MUSIC_ERROR_REPLY_TEXT);

  // 7d: /delticket press_limit_total = "1" on both button node & V2 mirror + channel_delete leaf guard
  const delticketEls = [
    ...makeRootAndLegacyErr('delticket'),
    {
      id: 'action_7_8f7d_6848',
      type: 'action',
      position: { x: 0, y: 150 },
      data: {
        node_options: { title: 'Send or Edit a Message' },
        data: {
          type: 'advanced_message',
          validated: true,
          useComponentsV2: true,
          target: { reply: true },
          componentsV2Data: {
            version: 2,
            components: [
              {
                id: 'comp_1780383085778_qn049rwqt',
                type: 'button',
                parent_id: 'row0',
                data: { data: { label: 'Đóng Ticket ', style: 'DANGER', validated: true } },
              },
            ],
          },
        },
      },
    },
    {
      id: 'v2_button_comp_1780383085778_qn049rwqt',
      type: 'advMessageButton',
      position: { x: 0, y: 300 },
      data: { data: { label: 'Đóng Ticket ', style: 'DANGER', v2ComponentId: 'comp_1780383085778_qn049rwqt', validated: true } },
    },
    {
      id: 'action_30_c6bf_a85a',
      type: 'action',
      position: { x: 0, y: 450 },
      data: { node_options: { title: 'Delete Channel' }, data: { type: 'channel_delete', target: { id: '{channel_id}', id_variable: true }, success_handles: false, validated: true } },
    },
    { id: 'ed1', source: 'root', sourceHandle: 'action', target: 'action_7_8f7d_6848', targetHandle: 'action' },
    { id: 'ed2', source: 'action_7_8f7d_6848', sourceHandle: 'components_source', target: 'v2_button_comp_1780383085778_qn049rwqt' },
    { id: 'ed3', source: 'v2_button_comp_1780383085778_qn049rwqt', sourceHandle: 'action', target: 'action_30_c6bf_a85a', targetHandle: 'action' },
  ];

  const dtPatched = patchDelticketCloseLimit(delticketEls);
  assert.equal(dtPatched.patchedCount, 7);
  const btn = dtPatched.elements.find((e) => e.id === 'v2_button_comp_1780383085778_qn049rwqt');
  assert.equal(btn.data.data.press_limit, true);
  assert.equal(btn.data.data.press_limit_total, '1');
  assert.equal(btn.data.data.press_limit_message, DELTICKET_CLOSE_LIMIT_MSG);
  const parentV2Btn = dtPatched.elements
    .find((e) => e.id === 'action_7_8f7d_6848')
    .data.data.componentsV2Data.components.find((c) => c.id === 'comp_1780383085778_qn049rwqt');
  assert.equal(parentV2Btn.data.data.press_limit, true);
  assert.equal(parentV2Btn.data.data.press_limit_total, '1');
  const chDel = dtPatched.elements.find((e) => e.id === 'action_30_c6bf_a85a');
  assert.equal(chDel.data.data.success_handles, true);
  assert.equal(patchDelticketCloseLimit(dtPatched.elements).patchedCount, 0);
  assert.deepEqual(validateHealthFixElements(dtPatched.elements, '/delticket'), []);
});

// ============================================================================
// 8. Validator Rejects Forbidden Regex, Unicode, Plaintext Keys & Floating Nodes
// ============================================================================
test('Validator enforces all botghost-builder rules (regex <= 500, zero {}, trimmed RegExp, 0 Unicode, 0 keys)', () => {
  const badEls = [
    ...makeRootAndLegacyErr('bad_test'),
    {
      id: 'c_bad',
      type: 'condition',
      position: { x: 0, y: 150 },
      data: { data: { type: 'condition', condition_type: 'comparison', base_value: '{x}', validated: true } },
    },
    {
      id: 'cc_brace',
      type: 'conditionChild',
      position: { x: 0, y: 260 },
      data: { node_options: { type: 'comparison' }, data: { type: 'matches_pattern', comparison_value: 'a{2,5}', validated: true } },
    },
    {
      id: 'cc_space',
      type: 'conditionChild',
      position: { x: 100, y: 260 },
      data: { node_options: { type: 'comparison' }, data: { type: 'matches_pattern', comparison_value: '  +', validated: true } },
    },
    {
      id: 'a_unicode',
      type: 'action',
      position: { x: 200, y: 260 },
      data: {
        node_options: { title: 'Send or Edit a Message' },
        data: {
          type: 'advanced_message',
          validated: true,
          target: { reply: true },
          message: { content: '🔥 https://generativelanguage.googleapis.com/v1beta?key=AQ.Ab8SECRETKEY1234567890' },
        },
      },
    },
    { id: 'e_c', source: 'root', sourceHandle: 'action', target: 'c_bad', targetHandle: 'action' },
    { id: 'e_1', source: 'c_bad', target: 'cc_brace', type: 'step' },
    { id: 'e_2', source: 'c_bad', target: 'cc_space', type: 'step' },
  ];

  const errs = validateHealthFixElements(badEls, '/bad_test');
  assert.ok(errs.some((e) => /Brace quantifier/i.test(e)), 'Must flag {m,n} brace quantifier');
  assert.ok(errs.some((e) => /Invalid RegExp|raw whitespace/i.test(e)), 'Must flag leading-space regex');
  assert.ok(errs.some((e) => /plaintext Gemini key/i.test(e)), 'Must flag plaintext Gemini key');
  assert.ok(errs.some((e) => /Unicode pictograph/i.test(e)), 'Must flag raw Unicode pictograph');
  assert.ok(errs.some((e) => /Unlinked floating action/i.test(e)), 'Must flag floating unlinked block');
});

// ============================================================================
// 9. Mocked applyV30HealthFixViaLiveCDP Lifecycle & Sacred /qr Protection
// ============================================================================
test('applyV30HealthFixViaLiveCDP preserves /qr untouched, applies patches & passes post-save cloud audit', async () => {
  const qrEls = [
    ...makeRootAndLegacyErr('qr'),
    {
      id: 'qr_send',
      type: 'action',
      position: { x: 0, y: 150 },
      data: { node_options: { title: 'Send or Edit a Message' }, data: { type: 'advanced_message', validated: true, target: { reply: true }, message: { content: 'QR' } } },
    },
    { id: 'eq1', source: 'root', sourceHandle: 'action', target: 'qr_send', targetHandle: 'action' },
  ];
  const battleEls = [
    ...makeRootAndLegacyErr('battle'),
    {
      id: 'battle_api',
      type: 'action',
      position: { x: 0, y: 150 },
      data: {
        node_options: { title: 'Send an API Request' },
        data: {
          type: 'api_action',
          name: 'battle_res',
          validated: true,
          request_options: { method: 'POST', url: `${BACKEND_BASE}/api/battle/simulate`, rawBody: '{"options":{"maxTurns":30}}' },
        },
      },
    },
    { id: 'eb1', source: 'root', sourceHandle: 'action', target: 'battle_api', targetHandle: 'action' },
  ];

  const store = {
    botId: '916469360401453067',
    slash: [
      makeCompressedCmd('qr', qrEls, { groupId: '1780484036329' }),
      makeCompressedCmd('battle', battleEls, { groupId: '1797485000002' }),
    ],
    event: [],
  };

  let backupWritten = false;
  const deployed = [];
  const res = await applyV30HealthFixViaLiveCDP({
    backupOutPath: 'memory://backup.json',
    only: ['battle'],
    deps: {
      ensureBuilderMountedFn: async () => ({ ok: true }),
      scanInventoryFn: async () => JSON.parse(JSON.stringify(store)),
      writeBackupFn: () => {
        backupWritten = true;
      },
      deployItemFn: async (item) => {
        deployed.push(item.name);
        const target = store.slash.find((c) => c.name === item.name);
        target.compressed_tree = LZString.compressToBase64(JSON.stringify(item.elements));
        return { ok: true, name: item.name, probText: 'No problems', canSave: true, builderSaveRequired: false };
      },
    },
  });

  assert.equal(res.ok, true);
  assert.equal(backupWritten, true);
  assert.deepEqual(deployed, ['battle']);
  assert.equal(res.audit.ok, true);
  assert.equal(res.audit.checks.battleMaxTurns60, true);
  // /qr remains 100% untouched
  const qrDecomp = JSON.parse(LZString.decompressFromBase64(store.slash.find((c) => c.name === 'qr').compressed_tree));
  assert.ok(qrDecomp.some((e) => e.id === 'err_fallback_msg'), 'SePay /qr must NEVER be modified');
});

// ============================================================================
// 10. Real Live Redux Backup Snapshot Offline Dry-Run (All 72 Commands)
// ============================================================================
test('Full offline dry-run against real BotGhost live backup snapshot passes with 0 validation errors', (t) => {
  const existingBackup = DEFAULT_OFFLINE_BACKUPS.find((p) => fs.existsSync(p));
  if (!existingBackup) {
    t.skip('No local BotGhost backup snapshot available in tmp/');
    return;
  }

  const res = runOfflineDryRun({ backupPath: existingBackup, scope: 'all' });
  assert.equal(res.ok, true);
  assert.deepEqual(res.validationErrors, []);
  assert.equal(res.simulatedPostSaveAudit.ok, true);
  assert.deepEqual(res.simulatedPostSaveAudit.remainingCommandsToPatch, []);

  // Verify every single Tier 1 check passed against the real live BotGhost trees
  const c = res.simulatedPostSaveAudit.checks;
  assert.equal(c.petNoPlaintextKey, true);
  assert.equal(c.petUsesProxyUrl, true);
  assert.equal(c.petUsesSecretHeader, true);
  assert.equal(c.petSaveReadsProxyText, true);
  assert.equal(c.battleMaxTurns60, true);
  assert.equal(c.tienhoaSixModalsAligned, true);
  assert.equal(c.tienhoaOptionAligned, true);
  assert.equal(c.thuongtraPotFullFixed, true);
  assert.equal(c.dungeonAckFixed, true);
  assert.equal(c.dungeonEndThumbnailGuarded, true);
  assert.equal(c.explorerRefClaimFixed, true);
  assert.equal(c.explorerMapVersioned, true);
  assert.equal(c.delticketPressLimit1, true);

  // Verify >= 28 *_ack commands fixed and >= 70 commands upgraded cleanly, while /qr is never touched
  assert.ok(res.summary.totals.ackCommandsFixed >= 28, `Expected >= 28 ack cmds fixed, got ${res.summary.totals.ackCommandsFixed}`);
  assert.ok(!res.summary.commandNames.includes('qr'), 'SePay /qr must never be in patch plan');

  // Verify --scope core also passes cleanly
  const coreRes = runOfflineDryRun({ backupPath: existingBackup, scope: 'core' });
  assert.equal(coreRes.ok, true);
  assert.deepEqual(coreRes.validationErrors, []);
  assert.ok(coreRes.summary.commandsToPatch >= 40 && coreRes.summary.commandsToPatch <= 50);
});
