import { GraphBuilder, validateGraph } from './ga_builder_lib.mjs';

export const QUANLI_COMMAND_SPEC = {
  name: 'quanli',
  description: 'Pho Thuong Nghiep & Quan Ly Linh Thu SuMi Ver 2.0',
  backendBase: process.env.BACKEND_BASE || 'https://api.thodong.com',
  wikiUrl: 'https://wiki.thodong.com/quanli',
  maxHops: 8,
  ephemeralLogsNoEditId: true,
};

export function buildQuanliGraph() {
  const gb = new GraphBuilder();
  const rootId = gb.rootSlash('quanli', QUANLI_COMMAND_SPEC.description, { ephemeral: false });
  const ackId = gb.act('msg_ack', 'advanced_message', {
    ephemeral: false,
    editId: 'ql_hub_msg',
    content: 'Dang mo Pho Thuong Nghiep /quanli...',
  }, { x: 0, y: 180 });
  gb.link(rootId, ackId);

  const hubId = gb.act('api_hub', 'api_action', {
    url: `${QUANLI_COMMAND_SPEC.backendBase}/api/quanli/hub`,
    method: 'POST',
    headers: { 'x-api-key': '{env_backend_api_key}', 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId: '{user_id}', action: 'hub' }),
    response_variable: 'ql_res',
  }, { x: 0, y: 360 });
  gb.link(ackId, hubId);

  const msgId = gb.act('msg_hub', 'advanced_message', {
    ephemeral: false,
    editId: 'ql_hub_msg',
    components_v2: true,
    content: '{ql_res.response.embed_text}',
    link_buttons: [
      { label: 'Mo Web Wiki /quanli', url: QUANLI_COMMAND_SPEC.wikiUrl },
    ],
  }, { x: 0, y: 540 });
  gb.link(hubId, msgId);
  return gb.toElements ? gb.toElements() : [...gb.nodes, ...gb.edges];
}

function main() {
  const validateOnly = process.argv.includes('--validate-only') || !process.argv.includes('--deploy');
  const els = buildQuanliGraph();
  const emojiRe = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
  for (const el of els) {
    const txt = JSON.stringify(el);
    if (emojiRe.test(txt)) throw new Error(`Forbidden Unicode emoji in ${el.id}`);
    if (el.data?.label && el.data.label.length > 80) throw new Error(`Label > 80 chars in ${el.id}`);
  }
  let errs = [];
  if (typeof validateGraph === 'function') {
    const v = validateGraph(els);
    errs = Array.isArray(v) ? v : (v?.errors || []);
  }
  if (errs.length > 0) throw new Error(`validateGraph failed: ${errs.join('; ')}`);
  console.log(JSON.stringify({ ok: true, mode: validateOnly ? 'validate-only' : 'ready', command: '/quanli', wikiUrl: QUANLI_COMMAND_SPEC.wikiUrl, elements: els.length, errors: 0 }));
}

main();
