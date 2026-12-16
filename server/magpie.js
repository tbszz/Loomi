// Local Magpie gateway (https://github.com/yetone/magpie) as the default model
// on a personal install. Magpie signs in to the user's own subscriptions and
// serves them on a loopback Anthropic-compatible endpoint; Loomi never sees or
// stores those sign-ins. Only a server bound to this machine may use it.

const DEFAULT_GATEWAY_URL = 'http://127.0.0.1:3425';
const GATEWAY_KEY = 'magpie';
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);
const CACHE_MS = 15_000;

let cached = null;

export function magpieGatewayUrl(env = process.env) {
  const host = String(env.RESUME_PROTOCOL_HOST || '127.0.0.1').trim().toLowerCase();
  if (!LOOPBACK_HOSTS.has(host) || env.RESUME_PROTOCOL_MAGPIE === 'off') return null;
  let parsed;
  try { parsed = new URL(env.MAGPIE_GATEWAY_URL || DEFAULT_GATEWAY_URL); } catch { return null; }
  if (!['http:', 'https:'].includes(parsed.protocol) || !LOOPBACK_HOSTS.has(parsed.hostname)) return null;
  return parsed.origin;
}

export const MAGPIE_GATEWAY_KEY = GATEWAY_KEY;

// { running: false } or { running: true, models, quotas }. Models are the ones
// that accept tool calls, since the career Agent cannot work without them.
// Quotas keep the plan and what is left, never the account's e-mail.
export async function probeMagpie({ env = process.env, fetchImpl = fetch, timeoutMs = 1500, fresh = false } = {}) {
  const baseUrl = magpieGatewayUrl(env);
  if (!baseUrl) return { running: false, allowed: false };
  if (!fresh && cached && cached.baseUrl === baseUrl && Date.now() - cached.at < CACHE_MS) return cached.value;
  const value = await readGateway(baseUrl, fetchImpl, timeoutMs);
  cached = { baseUrl, at: Date.now(), value };
  return value;
}

export async function resolveMagpieModel(preferred, options) {
  const status = await probeMagpie(options);
  if (!status.running) throw publicError('未连接到本机 Magpie。请先打开 Magpie，或在「模型设置」中选择「自定义」并填写 API Key。');
  if (!status.models.length) throw publicError('Magpie 已运行，但还没有可调用工具的模型。请在 Magpie 中登录订阅或添加服务商。');
  if (!preferred) return status.models[0].id;
  if (status.models.some(model => model.id === preferred)) return preferred;
  throw publicError(`Magpie 中找不到模型 ${preferred}，可能已退出登录。请在「模型设置」中重新选择模型。`);
}

async function readGateway(baseUrl, fetchImpl, timeoutMs) {
  const headers = { authorization: `Bearer ${GATEWAY_KEY}` };
  try {
    const response = await fetchImpl(`${baseUrl}/v1/models`, { headers, signal: AbortSignal.timeout(timeoutMs) });
    if (!response.ok) return { running: false, allowed: true };
    const models = ((await response.json())?.data || [])
      .filter(model => typeof model?.id === 'string' && model.supported_parameters?.includes('tools'))
      .map(model => ({ id: model.id, name: model.display_name || model.id, provider: model.owned_by || model.id.split('/')[0] }));
    return { running: true, allowed: true, baseUrl, models, quotas: await readQuotas(baseUrl, headers, fetchImpl, timeoutMs) };
  } catch {
    return { running: false, allowed: true };
  }
}

async function readQuotas(baseUrl, headers, fetchImpl, timeoutMs) {
  try {
    const response = await fetchImpl(`${baseUrl}/v1/magpie/quotas`, { headers, signal: AbortSignal.timeout(timeoutMs) });
    if (!response.ok) return [];
    return ((await response.json())?.data || []).map(item => {
      const windows = Array.isArray(item?.windows) ? item.windows.filter(window => Number.isFinite(window?.remaining)) : [];
      const tightest = windows.reduce((low, window) => (!low || window.remaining < low.remaining ? window : low), null);
      return {
        provider: String(item?.provider || ''),
        name: String(item?.name || item?.provider || ''),
        plan: typeof item?.plan === 'string' ? item.plan : '',
        remaining: tightest ? tightest.remaining : null,
        window: tightest?.name || '',
        resetsAt: tightest?.resetsAt || null
      };
    }).filter(item => item.provider);
  } catch {
    return [];
  }
}

function publicError(message) {
  const error = new Error(message);
  error.statusCode = 400;
  error.publicAgentError = true;
  return error;
}

export const __testing = { reset: () => { cached = null; } };
