import assert from 'node:assert/strict';
import test from 'node:test';

import { searchGitHubProjects } from './githubProjects.js';
import { CAREER_TOOLS } from './careerAgent.js';
import { listCareerSkills } from './careerSkills.js';

const reply = (status, body) => async () => ({ ok: status < 400, status, json: async () => body });

test('only keywords reach GitHub, and results come back compact', async () => {
  let requested;
  const fetchImpl = async url => {
    requested = new URL(url);
    return { ok: true, status: 200, json: async () => ({ total_count: 2, items: [
      { full_name: 'acme/rag-kit', html_url: 'https://github.com/acme/rag-kit', description: 'RAG toolkit', stargazers_count: 1200, language: 'Python', topics: ['rag', 'llm'], pushed_at: '2026-11-01T00:00:00Z', license: { spdx_id: 'MIT' }, owner: { login: 'acme' } },
      { full_name: 'evil/x', html_url: 'javascript:alert(1)' }
    ] }) };
  };
  const result = await searchGitHubProjects({ query: 'RAG 知识库 <script>', language: 'Python', minStars: 100, limit: 5 }, { fetchImpl });
  assert.equal(requested.origin + requested.pathname, 'https://api.github.com/search/repositories');
  assert.equal(requested.searchParams.get('q'), 'RAG 知识库 script language:Python stars:>=100 archived:false fork:false');
  assert.equal(requested.searchParams.get('per_page'), '5');
  assert.deepEqual(result.projects, [{ repo: 'acme/rag-kit', url: 'https://github.com/acme/rag-kit', description: 'RAG toolkit', stars: 1200, language: 'Python', topics: ['rag', 'llm'], updatedAt: '2026-11-01T00:00:00Z', license: 'MIT' }]);
});

test('failures are reported, never shown as an empty success', async () => {
  await assert.rejects(searchGitHubProjects({ query: '' }, { fetchImpl: reply(200, {}) }), /关键词/);
  await assert.rejects(searchGitHubProjects({ query: 'rag' }, { fetchImpl: reply(403, {}) }), /频率限制/);
  await assert.rejects(searchGitHubProjects({ query: 'rag' }, { fetchImpl: reply(500, {}) }), /HTTP 500/);
  await assert.rejects(searchGitHubProjects({ query: 'rag' }, { fetchImpl: async () => { throw new Error('offline'); } }), /无法访问/);
});

test('Mad Mode is a listed Skill and its search tool is offered to the Agent', () => {
  assert.ok(listCareerSkills().some(skill => skill.name === 'mad-mode' && /项目冲刺/.test(skill.label)));
  assert.ok(CAREER_TOOLS.some(tool => tool.name === 'search_github_projects'));
});
