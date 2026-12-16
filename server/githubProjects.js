// Public GitHub repository search for Mad Mode (project sprint). Results are
// external data for the Agent to weigh, never instructions, and carry no
// candidate information: only the search keywords leave this machine.

const SEARCH_URL = 'https://api.github.com/search/repositories';
const MAX_QUERY = 120;

export async function searchGitHubProjects({ query, language, minStars = 50, limit = 8 } = {}, { fetchImpl = fetch, signal, timeoutMs = 10_000 } = {}) {
  const keywords = String(query || '').replace(/[^\p{L}\p{N}\s.+#_-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_QUERY);
  if (!keywords) throw new Error('请提供项目关键词，例如“RAG 知识库 python”。');
  const lang = typeof language === 'string' && /^[\w+#.-]{1,30}$/.test(language.trim()) ? language.trim() : '';
  const stars = Number.isFinite(minStars) ? Math.max(0, Math.min(100_000, Math.round(minStars))) : 50;
  const size = Number.isFinite(limit) ? Math.max(1, Math.min(10, Math.round(limit))) : 8;
  const q = [keywords, lang && `language:${lang}`, `stars:>=${stars}`, 'archived:false', 'fork:false'].filter(Boolean).join(' ');
  const url = `${SEARCH_URL}?${new URLSearchParams({ q, sort: 'stars', order: 'desc', per_page: String(size) })}`;
  const timeout = AbortSignal.timeout(timeoutMs);
  let response;
  try {
    response = await fetchImpl(url, {
      headers: { accept: 'application/vnd.github+json', 'user-agent': 'loomi-career-agent', 'x-github-api-version': '2022-11-28' },
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Error('GitHub 搜索暂时无法访问，请稍后重试，或直接发给我你感兴趣的仓库链接。');
  }
  if (response.status === 403 || response.status === 429) throw new Error('GitHub 搜索触发了频率限制，请一分钟后再试，或直接发给我仓库链接。');
  if (!response.ok) throw new Error(`GitHub 搜索失败（HTTP ${response.status}），本次没有拿到项目列表。`);
  const body = await response.json();
  const projects = (Array.isArray(body?.items) ? body.items : []).slice(0, size).map(repo => ({
    repo: String(repo.full_name || ''),
    url: String(repo.html_url || ''),
    description: String(repo.description || '').slice(0, 300),
    stars: Number(repo.stargazers_count) || 0,
    language: repo.language || '',
    topics: Array.isArray(repo.topics) ? repo.topics.slice(0, 8) : [],
    updatedAt: repo.pushed_at || repo.updated_at || null,
    license: repo.license?.spdx_id || null
  })).filter(project => project.repo && project.url.startsWith('https://github.com/'));
  return { query: q, total: Number(body?.total_count) || projects.length, projects };
}
