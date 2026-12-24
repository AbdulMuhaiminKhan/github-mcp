// The six tools of src/github_mcp/server.py, asking GitHub's public API straight from the browser.
// There is no token here, so they see public projects only and read one page of up to 100 results.
const API = 'https://api.github.com';
const cache = new Map();

export class ToolError extends Error {}

const clock = (seconds) => new Date(seconds * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

async function request(path, params = {}) {
  const query = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== ''));
  const url = `${API}${path}${query.size ? `?${query}` : ''}`;
  if (cache.has(url)) return cache.get(url);
  let response;
  try {
    response = await fetch(url, { headers: { Accept: 'application/vnd.github+json' } });
  } catch {
    throw new ToolError('Could not reach GitHub. Check your connection and run it again.');
  }
  if (!response.ok) {
    const { status, headers } = response;
    const detail = (await response.json().catch(() => ({}))).message ?? '';
    if (status === 429 || (status === 403 && (headers.get('x-ratelimit-remaining') === '0' || /rate limit/i.test(detail)))) {
      const reset = Number(headers.get('x-ratelimit-reset'));
      throw new ToolError(`GitHub allows a limited number of requests an hour without an account, and they are used up.${reset ? ` It works again at ${clock(reset)}.` : ' Try again later.'}`);
    }
    if (status === 404) throw new ToolError('GitHub has no public project or person with that name. Check the spelling.');
    if (status === 409) throw new ToolError('This project is empty, so it has no commits yet.');
    if (status === 422) throw new ToolError('GitHub could not search that. The project may not exist, or it may be private.');
    throw new ToolError(`GitHub answered with an error (${status}). ${detail}`);
  }
  const answer = { data: await response.json(), more: /rel="next"/.test(response.headers.get('link') ?? '') };
  cache.set(url, answer);
  return answer;
}

export function repoPath(text) {
  const repo = text.trim().replace(/^(?:https?:\/\/)?(?:www\.)?github\.com\//i, '').replace(/\/+$/, '').replace(/\.git$/, '');
  if (/^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/.test(repo)) return repo;
  throw new ToolError('Write the project as owner/name, for example modelcontextprotocol/servers.');
}
function userName(text) {
  const user = text.trim().replace(/^(?:https?:\/\/)?(?:www\.)?github\.com\//i, '').replace(/^@|\/+$/g, '');
  if (/^[A-Za-z0-9-]{1,39}$/.test(user)) return user;
  throw new ToolError('Write a GitHub name, for example modelcontextprotocol.');
}
const trim = (text, n) => (text && text.length > n ? `${text.slice(0, n - 1)}…` : text ?? null);

export const tools = {
  async list_repositories({ user, sort = 'updated', limit = 10 }) {
    const { data, more } = await request(`/users/${userName(user)}/repos`, { sort, per_page: 100 });
    return {
      total: data.length, total_is_exact: !more, returned: Math.min(limit, data.length),
      repositories: data.slice(0, limit).map((r) => ({
        full_name: r.full_name, description: trim(r.description, 160), language: r.language, private: r.private,
        stars: r.stargazers_count, pushed_at: r.pushed_at,
      })),
    };
  },
  async get_repository({ repo }) {
    const { data: r } = await request(`/repos/${repoPath(repo)}`);
    return {
      full_name: r.full_name, description: r.description, language: r.language, stars: r.stargazers_count, forks: r.forks_count,
      watchers: r.subscribers_count, default_branch: r.default_branch, license: r.license?.spdx_id ?? null, topics: r.topics ?? [],
      private: r.private, created_at: r.created_at, pushed_at: r.pushed_at, open_issues_and_prs: r.open_issues_count,
    };
  },
  async list_open_issues({ repo, label, limit = 10 }) {
    const path = repoPath(repo);
    const { data, more } = await request(`/repos/${path}/issues`, { state: 'open', labels: label, sort: 'created', direction: 'desc', per_page: 100 });
    const issues = data.filter((i) => !i.pull_request); // GitHub mixes pull requests in
    return {
      repo: path, label: label || null, total_open: issues.length, total_is_exact: !more, returned: Math.min(limit, issues.length),
      issues: issues.slice(0, limit).map((i) => ({
        number: i.number, title: i.title, labels: i.labels.map((l) => l.name), author: i.user?.login ?? null, comments: i.comments,
        created_at: i.created_at, url: i.html_url,
      })),
    };
  },
  async search_issues({ repo, query = '', state = 'all', limit = 10 }) {
    const q = `${query.trim()} repo:${repoPath(repo)} is:issue${state === 'all' ? '' : ` state:${state}`}`.trim();
    const { data } = await request('/search/issues', { q, per_page: limit });
    return {
      query: q, total_count: data.total_count, returned: data.items.length,
      issues: data.items.map((i) => ({
        repo: i.repository_url.split('/repos/')[1], number: i.number, title: i.title, state: i.state, labels: i.labels.map((l) => l.name),
        comments: i.comments, closed_at: i.closed_at, url: i.html_url,
      })),
    };
  },
  async list_pull_requests({ repo, state = 'open', limit = 10 }) {
    const path = repoPath(repo);
    const { data, more } = await request(`/repos/${path}/pulls`, { state, sort: 'created', direction: 'desc', per_page: 100 });
    return {
      repo: path, state, total: data.length, total_is_exact: !more, returned: Math.min(limit, data.length),
      pull_requests: data.slice(0, limit).map((p) => ({
        number: p.number, title: p.title, state: p.state, draft: p.draft ?? false, merged: Boolean(p.merged_at), author: p.user?.login ?? null,
        head: p.head?.ref, base: p.base?.ref, created_at: p.created_at, url: p.html_url,
      })),
    };
  },
  async get_recent_commits({ repo, since_days: days, author, limit = 10 }) {
    const path = repoPath(repo);
    // Whole minutes, so running it twice in a row can use the saved answer.
    const since = days ? new Date(Math.floor(Date.now() / 6e4) * 6e4 - days * 864e5).toISOString() : undefined;
    const { data, more } = await request(`/repos/${path}/commits`, { since, author, per_page: limit });
    return {
      repo: path, returned: data.length, has_more: more,
      commits: data.map((c) => ({
        sha: c.sha.slice(0, 7), author: c.author?.login ?? c.commit.author.name, date: c.commit.author.date, message: trim(c.commit.message.split('\n')[0], 160),
      })),
    };
  },
};
