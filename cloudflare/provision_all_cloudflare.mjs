/**
 * Cloudflare Infrastructure Reference Provisioner (thodong.com primary, 12946533.xyz backup-only).
 * Live provisioning is executed via Cloudflare MCP (`cloudflare_cloudflare:execute`).
 */
export const CF_INFRA_CONFIG = {
  accountId: '39f85db850afe3235c904178afe7ca4e',
  primary: {
    domain: 'thodong.com',
    zoneId: 'd3c463033fb0670af5ef90f91c675514',
    cdnHost: 'cdn.thodong.com',
    wikiHost: 'wiki.thodong.com',
    apiHost: 'api.thodong.com',
    tufHost: 'tuf.thodong.com',
    legacyHost: 'legacy.thodong.com',
  },
  backup: {
    domain: '12946533.xyz',
    zoneId: 'f0f5f74a944a832148ceea0f2fd75816',
  },
  r2Bucket: 'sumi-static-assets',
  kvTitle: 'SUMI_ROUTER_KV',
  pagesProject: 'sumi-wiki',
};

if (import.meta.url === `file://${process.argv[1]}`) {
  console.log(JSON.stringify(CF_INFRA_CONFIG, null, 2));
}
