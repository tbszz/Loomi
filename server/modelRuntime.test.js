import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDefaultModel, createCustomModel, createCustomAgentModel, toSdkBaseUrl } from './modelClient.js';
import { createClaudeAgentModel } from './claudeAgent.js';

await test('BigModel retains SDK runtime and confines credentials to official endpoint', async () => {
  const previous = process.env.RESUME_PROTOCOL_AGENT_RUNTIME;
  try {
    process.env.RESUME_PROTOCOL_AGENT_RUNTIME = 'bigmodel';
    assert.equal(createDefaultModel().provider, 'bigmodel');
    assert.equal(createDefaultModel().runtime, 'claude-agent-sdk');
  } finally {
    if (previous === undefined) delete process.env.RESUME_PROTOCOL_AGENT_RUNTIME; else process.env.RESUME_PROTOCOL_AGENT_RUNTIME = previous;
  }
  const model = createClaudeAgentModel({provider:'bigmodel',apiKey:'fixture',baseUrl:'https://open.bigmodel.cn/api/anthropic',model:'glm-5.3'}, {sdk:{query:({options})=>(async function*(){
    assert.equal(options.env.ANTHROPIC_BASE_URL,'https://open.bigmodel.cn/api/anthropic');
    assert.equal(options.env.ANTHROPIC_AUTH_TOKEN,'fixture');
    assert.equal(options.model,'glm-5.3');
    yield {type:'result',subtype:'success',result:'ok'};
  })()}});
  assert.equal((await model({messages:[]})).content[0].text,'ok');
  await assert.rejects(createClaudeAgentModel({provider:'bigmodel',apiKey:'fixture',baseUrl:'https://untrusted.example'})({messages:[]}),/官方/);
});

await test('auto routes MiniMax credentials through Claude Agent SDK, not an application tool loop', () => {
  const previous = Object.fromEntries(['RESUME_PROTOCOL_AGENT_RUNTIME', 'ANTHROPIC_API_KEY', 'MINIMAX_API_KEY', 'RESUME_PROTOCOL_HOST', 'ANTHROPIC_AUTH_TOKEN'].map(key => [key, process.env[key]]));
  try {
    process.env.RESUME_PROTOCOL_AGENT_RUNTIME = 'auto';
    delete process.env.ANTHROPIC_API_KEY;
    process.env.MINIMAX_API_KEY = 'test';
    const model = createDefaultModel();
    assert.equal(model.runtime, 'claude-agent-sdk');
    assert.equal(model.provider, 'minimax');
    assert.equal(typeof model.runTools, 'function');
    delete process.env.MINIMAX_API_KEY;
    assert.equal(createDefaultModel().runtime, 'claude-agent-sdk', 'missing credentials must fail honestly at execution');
    delete process.env.ANTHROPIC_AUTH_TOKEN;
    process.env.RESUME_PROTOCOL_HOST = '127.0.0.1';
    assert.equal(createDefaultModel().provider, 'magpie', 'a keyless local install runs on the local Magpie gateway');
    process.env.RESUME_PROTOCOL_HOST = '0.0.0.0';
    assert.notEqual(createDefaultModel().provider, 'magpie', 'a server reachable from the network never uses a loopback gateway');
  } finally {
    for (const [key, value] of Object.entries(previous)) if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
});

await test('custom Anthropic-compatible settings drive the primary Agent through the SDK', async () => {
  const model = createCustomAgentModel({ protocol: 'anthropic', baseUrl: 'https://api.deepseek.com/anthropic/v1', model: 'deepseek-chat', apiKey: 'fixture' });
  assert.equal(model.runtime, 'claude-agent-sdk');
  assert.equal(model.provider, 'custom');
  assert.equal(typeof model.runTools, 'function');
  assert.equal(toSdkBaseUrl('https://relay.example/v1/messages/'), 'https://relay.example');
  const sdkModel = createClaudeAgentModel({ provider: 'custom', apiKey: 'fixture', baseUrl: 'https://api.deepseek.com/anthropic', model: 'deepseek-chat' }, { sdk: { query: ({ options }) => (async function* () {
    assert.equal(options.env.ANTHROPIC_BASE_URL, 'https://api.deepseek.com/anthropic');
    assert.equal(options.env.ANTHROPIC_AUTH_TOKEN, 'fixture');
    assert.equal(options.env.ANTHROPIC_DEFAULT_HAIKU_MODEL, 'deepseek-chat');
    assert.equal(options.model, 'deepseek-chat');
    yield { type: 'result', subtype: 'success', result: 'ok' };
  })() } });
  assert.equal((await sdkModel({ messages: [] })).content[0].text, 'ok');
  await assert.rejects(createClaudeAgentModel({ provider: 'custom', apiKey: 'fixture', baseUrl: 'http://plain.example', model: 'm' })({ messages: [] }), /HTTPS/);
  assert.equal(createCustomAgentModel({ protocol: 'openai', baseUrl: 'https://api.example.com', model: 'test', apiKey: 'test' }).runtime, 'compatible-helper');
});

await test('ANTHROPIC_BASE_URL routes the default runtime to a compatible gateway', () => {
  const previous = Object.fromEntries(['RESUME_PROTOCOL_AGENT_RUNTIME', 'ANTHROPIC_BASE_URL', 'ANTHROPIC_AUTH_TOKEN'].map(key => [key, process.env[key]]));
  try {
    process.env.RESUME_PROTOCOL_AGENT_RUNTIME = 'claude';
    process.env.ANTHROPIC_BASE_URL = 'https://api.deepseek.com/anthropic';
    process.env.ANTHROPIC_AUTH_TOKEN = 'fixture';
    assert.equal(createDefaultModel().provider, 'custom');
  } finally {
    for (const [key, value] of Object.entries(previous)) if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
});

await test('compatible models retain helper calls but refuse a second primary runtime', async () => {
  const model = createCustomModel({ protocol: 'openai', baseUrl: 'https://api.example.com', model: 'test', apiKey: 'test' });
  assert.equal(model.runtime, 'compatible-helper');
  await assert.rejects(model.runTools({ tools: [] }), /SDK|辅助/);
});
