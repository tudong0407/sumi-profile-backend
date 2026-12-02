export const R2_LIMITS = {
  CLASS_B_MAX: 8_000_000, // 80% of 10M Free
  CLASS_A_MAX: 800_000,   // 80% of 1M Free
  STORAGE_BYTES_MAX: Math.floor(8.5 * 1024 * 1024 * 1024), // 8.5 GB
};

export async function queryR2Metrics(env, now = new Date()) {
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
  const accountId = env.CF_ACCOUNT_ID || '39f85db850afe3235c904178afe7ca4e';
  const bucket = env.R2_BUCKET || 'sumi-static-assets';
  const query = `query($acc: String!, $since: Time!, $bucket: String!) {
    viewer {
      accounts(filter: { accountTag: $acc }) {
        r2OperationsAdaptiveGroups(limit: 100, filter: { datetime_geq: $since, bucketName: $bucket }) {
          sum { requests }
          dimensions { actionType }
        }
        r2StorageAdaptiveGroups(limit: 5, orderBy: [datetime_DESC], filter: { bucketName: $bucket }) {
          max { payloadSize metadataSize }
        }
      }
    }
  }`;
  const res = await fetch('https://api.cloudflare.com/client/v4/graphql', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${env.CF_API_TOKEN || ''}`,
    },
    body: JSON.stringify({ query, variables: { acc: accountId, since: monthStart, bucket } }),
  });
  if (!res.ok) throw new Error(`GraphQL HTTP ${res.status}`);
  const json = await res.json();
  const acc = json?.data?.viewer?.accounts?.[0] || {};
  let classA = 0;
  let classB = 0;
  for (const g of acc.r2OperationsAdaptiveGroups || []) {
    const act = String(g.dimensions?.actionType || '');
    const reqs = Number(g.sum?.requests || 0);
    if (/^(Put|Post|Create|Delete|List|Copy|Upload)/i.test(act)) classA += reqs;
    else classB += reqs;
  }
  const st = acc.r2StorageAdaptiveGroups?.[0]?.max || {};
  const storageBytes = Number(st.payloadSize || 0) + Number(st.metadataSize || 0);
  return { classA, classB, storageBytes };
}

export async function checkAndTripBreaker(env, metrics) {
  const tripped = metrics.classB >= R2_LIMITS.CLASS_B_MAX
    || metrics.classA >= R2_LIMITS.CLASS_A_MAX
    || metrics.storageBytes >= R2_LIMITS.STORAGE_BYTES_MAX;
  if (!tripped) return { tripped: false, metrics };

  const accountId = env.CF_ACCOUNT_ID || '39f85db850afe3235c904178afe7ca4e';
  const bucket = env.R2_BUCKET || 'sumi-static-assets';
  const domain = env.R2_CUSTOM_DOMAIN || 'cdn.thodong.com';
  const disableRes = await fetch(`https://api.cloudflare.com/client/v4/accounts/${accountId}/r2/buckets/${bucket}/domains/custom/${domain}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${env.CF_API_TOKEN || ''}`,
    },
    body: JSON.stringify({ enabled: false }),
  });
  const disableOk = Boolean(disableRes?.ok);
  if (env.DISCORD_ALERT_WEBHOOK) {
    const alertMsg = disableOk
      ? `[R2 GUARD BREAKER] Disabled ${domain}! ClassB=${metrics.classB}, ClassA=${metrics.classA}, StorageBytes=${metrics.storageBytes}`
      : `[R2 GUARD BREAKER] FAILED (HTTP ${disableRes?.status || 0}) to disable ${domain}! ClassB=${metrics.classB}, ClassA=${metrics.classA}, StorageBytes=${metrics.storageBytes}`;
    await fetch(env.DISCORD_ALERT_WEBHOOK, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: alertMsg }),
    }).catch(() => {});
  }
  return { tripped: true, disableOk, disableStatus: disableRes?.status || 0, domain, metrics };
}

export default {
  async scheduled(_event, env) {
    if (!env.CF_API_TOKEN) return;
    const metrics = await queryR2Metrics(env);
    await checkAndTripBreaker(env, metrics);
  },
  async fetch(_req, env) {
    return new Response(JSON.stringify({ ok: true, service: 'sumi-r2-guard', domain: env.R2_CUSTOM_DOMAIN || 'cdn.thodong.com', limits: R2_LIMITS }), {
      headers: { 'Content-Type': 'application/json' },
    });
  },
};
