import assert from 'node:assert/strict';
import test from 'node:test';

import { __testing, magpieGatewayUrl, probeMagpie, resolveMagpieModel } from './magpie.js';

const json = body => ({ ok: true, json: async () => body });
const gateway = ({ models, quotas }) => async url => {
  if (url.endsWith('/v1/models')) return json({ data: models });
  if (url.endsWith('/v1/magpie/quotas')) return json({ data: quotas });
  throw new Error(`unexpected ${url}`);
};

test('Magpie is only offered to a server bound to this machine', () => {
  assert.equal(magpieGatewayUrl({}), 'http://127.0.0.1:3425');
  assert.equal(magpieGatewayUrl({ RESUME_PROTOCOL_HOST: '0.0.0.0' }), null);
  assert.equal(magpieGatewayUrl({ RESUME_PROTOCOL_HOST: 'example.com' }), null);
  assert.equal(magpieGatewayUrl({ RESUME_PROTOCOL_MAGPIE: 'off' }), null);
  assert.equal(magpieGatewayUrl({ MAGPIE_GATEWAY_URL: 'http://localhost:4000/' }), 'http://localhost:4000');
  assert.equal(magpieGatewayUrl({ MAGPIE_GATEWAY_URL: 'http://10.0.0.2:3425' }), null, 'a LAN gateway is never used');
  assert.equal(magpieGatewayUrl({ MAGPIE_GATEWAY_URL: 'not a url' }), null);
});

test('probe keeps tool-capable models and drops the account e-mail from quotas', async () => {
  __testing.reset();
  const status = await probeMagpie({ env: {}, fresh: true, fetchImpl: gateway({
    models: [
      { id: 'codex/gpt-x', owned_by: 'codex', supported_parameters: ['tools'] },
      { id: 'doubao-work/chat', owned_by: 'doubao-work', supported_parameters: [] }
    ],
    quotas: [{ provider: 'codex', name: 'Codex', plan: 'plus', account: 'someone@example.com', windows: [
      { name: '5h', remaining: 83, resetsAt: '2026-12-16T05:00:00Z' }, { name: 'week', remaining: 40 }
    ] }]
  }) });
  assert.equal(status.running, true);
  assert.deepEqual(status.models.map(model => model.id), ['codex/gpt-x']);
  assert.deepEqual(status.quotas, [{ provider: 'codex', name: 'Codex', plan: 'plus', remaining: 40, window: 'week', resetsAt: null }]);
  assert.doesNotMatch(JSON.stringify(status), /someone@example\.com/);
});

test('a stopped gateway reads as not running, and model choice fails loudly', async () => {
  __testing.reset();
  const down = async () => { throw new Error('ECONNREFUSED'); };
  assert.deepEqual(await probeMagpie({ env: {}, fresh: true, fetchImpl: down }), { running: false, allowed: true });
  await assert.rejects(resolveMagpieModel('codex/gpt-x', { env: {}, fresh: true, fetchImpl: down }), error => error.publicAgentError && /未连接到本机 Magpie/.test(error.message));

  const up = gateway({ models: [{ id: 'codex/gpt-x', supported_parameters: ['tools'] }], quotas: [] });
  assert.equal(await resolveMagpieModel('', { env: {}, fresh: true, fetchImpl: up }), 'codex/gpt-x');
  assert.equal(await resolveMagpieModel('codex/gpt-x', { env: {}, fresh: true, fetchImpl: up }), 'codex/gpt-x');
  await assert.rejects(resolveMagpieModel('agy-cli/gone', { env: {}, fresh: true, fetchImpl: up }), /找不到模型 agy-cli\/gone/);
});
