import { tools, repoPath, ToolError } from './tools.js';

const $ = (id) => document.getElementById(id);
const el = (tag, className, ...children) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children);
  return node;
};
const BUSY = 'modelcontextprotocol/servers'; // plenty of issues and pull requests to look at
const repo = (value) => ({ name: 'repo', label: 'Project, as owner/name', value, wide: true });
const LIMIT = { name: 'limit', label: 'How many, 50 at most', type: 'number', value: 5, min: 1, max: 50 };
const STATE = (value) => ({ name: 'state', label: 'Which ones', value, options: { open: 'Open', closed: 'Closed', all: 'All' } });
const TOOLS = {
  list_repositories: { name: 'List projects', about: 'Everything one person or organisation has published.',
    fields: [{ name: 'user', label: 'Person or organisation', value: 'AbdulMuhaiminKhan', wide: true },
      { name: 'sort', label: 'Order', value: 'updated', options: { updated: 'Last changed', created: 'Newest', full_name: 'Name' } }, LIMIT] },
  get_repository: { name: 'Look up one project', about: 'Stars, language, license and dates.', fields: [repo(BUSY)] },
  list_open_issues: { name: 'List open issues', about: 'What is still open, without the pull requests.', fields: [repo(BUSY), { name: 'label', label: 'Only this label', placeholder: 'any' }, LIMIT] },
  search_issues: { name: 'Search issues', about: 'Find a word, in open or closed issues.', fields: [repo(BUSY), { name: 'query', label: 'Words to find', value: 'windows' }, STATE('closed'), LIMIT] },
  list_pull_requests: { name: 'List pull requests', about: 'Who wants to change what.', fields: [repo(BUSY), STATE('open'), LIMIT] },
  get_recent_commits: { name: 'Recent changes', about: 'The latest commits, and who made them.',
    fields: [repo('AbdulMuhaiminKhan/github-mcp'), { name: 'since_days', label: 'Only the last … days', type: 'number', placeholder: 'any', min: 1, max: 365 }, { name: 'author', label: 'Only this person', placeholder: 'anyone' }, LIMIT] },
};
let picked = 'get_recent_commits';
const kept = {}; // what was typed, carried from tool to tool

const number = (n) => n.toLocaleString('en');
const day = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const count = (n, one, exact = true) => `${exact ? '' : 'At least '}${number(n)} ${one}${n === 1 ? '' : 's'}`;
const link = (text, url) => Object.assign(el('a', '', text), { href: url });
const github = (path) => `https://github.com/${path}`;
const rows = (list) => el('ol', 'rows', ...list.map(([title, url, note]) => el('li', '', link(title, url), el('span', '', note))));
const by = (author) => (author ? `by ${author}, ` : '');
const talk = (n) => (n ? `, ${count(n, 'comment')}` : '');

/* Each answer as a person would want to read it. The raw version is one click away. */
const VIEW = {
  list_repositories: (r) => [count(r.total, 'public project', r.total_is_exact), rows(r.repositories.map((p) => [p.full_name.split('/')[1], github(p.full_name),
    [p.description, `${p.language ? `${p.language}, ` : ''}${count(p.stars, 'star')}, last changed ${day(p.pushed_at)}`].filter(Boolean).join('\n')]))],
  get_repository: (r) => [r.full_name, el('p', '', r.description ?? 'No description.'), el('dl', 'facts', ...Object.entries({
    Stars: number(r.stars), Forks: number(r.forks), 'Written mostly in': r.language ?? 'Not given', License: r.license && r.license !== 'NOASSERTION' ? r.license : 'No standard license found',
    'Open issues and pull requests': number(r.open_issues_and_prs), Created: day(r.created_at), 'Last changed': day(r.pushed_at),
  }).map(([k, v]) => el('div', '', el('dt', '', k), el('dd', '', v))))],
  list_open_issues: (r) => [r.total_open ? count(r.total_open, 'open issue', r.total_is_exact) : 'No open issues', rows(r.issues.map((i) => [i.title, i.url, `Number ${i.number}, ${by(i.author)}${day(i.created_at)}${talk(i.comments)}`]))],
  search_issues: (r) => [r.total_count ? `${count(r.total_count, 'issue')} found` : 'Nothing found', rows(r.issues.map((i) => [i.title, i.url, `Number ${i.number}, ${i.state === 'open' ? 'still open' : `closed ${day(i.closed_at)}`}${talk(i.comments)}`]))],
  list_pull_requests: (r) => [r.total ? count(r.total, `${r.state === 'all' ? '' : `${r.state} `}pull request`, r.total_is_exact) : 'No pull requests here',
    rows(r.pull_requests.map((p) => [p.title, p.url, `Number ${p.number}, ${by(p.author)}${day(p.created_at)}${p.merged ? ', merged' : p.draft ? ', still a draft' : p.state === 'closed' ? ', turned down' : ''}`]))],
  get_recent_commits: (r) => [r.returned ? `${r.has_more ? 'The latest ' : ''}${count(r.returned, 'change')}` : 'No changes in that time',
    rows(r.commits.map((c) => [c.message || c.sha, github(`${r.repo}/commit/${c.sha}`), `${c.author}, ${day(c.date)}`]))],
};

function field({ name, label, options, wide, ...rest }) {
  const input = document.createElement(options ? 'select' : 'input');
  if (options) for (const [value, text] of Object.entries(options)) input.append(new Option(text, value));
  else input.autocomplete = 'off';
  if (rest.type === 'number') input.inputMode = 'numeric';
  Object.assign(input, rest, { name });
  if (kept[name] !== undefined && name !== 'state') input.value = kept[name];
  if (name === 'repo' || name === 'user') Object.assign(input, { required: true, spellcheck: false });
  return el('label', wide ? 'wide' : '', el('span', '', label), input);
}

function pick(tool) {
  picked = tool;
  document.querySelectorAll('#tools button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tool === tool)));
  $('fields').replaceChildren(...TOOLS[tool].fields.map(field));
}

let latest = 0;
async function run() {
  const turn = ++latest;
  const args = Object.fromEntries([...new FormData($('call'))].filter(([, v]) => v !== '').map(([k, v]) => [k, ['limit', 'since_days'].includes(k) ? Number(v) : v]));
  const tool = picked;
  $('answer').classList.add('old');
  $('said').textContent = 'Asking GitHub…';
  try {
    const result = await tools[tool](args);
    if (turn !== latest) return;
    const [title, ...body] = VIEW[tool](result);
    $('said').textContent = title;
    $('view').replaceChildren(...body);
    $('raw').textContent = `${tool}(${Object.entries(args).map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(', ')})\n\n${JSON.stringify(result, null, 2)}`;
    $('rawbox').hidden = false;
  } catch (error) {
    if (turn !== latest) return;
    if (!(error instanceof ToolError)) console.error(error);
    $('said').textContent = 'That didn’t work';
    $('view').replaceChildren(el('p', '', error instanceof ToolError ? error.message : 'Something in this page went wrong. Reload it and try again.'));
    $('rawbox').hidden = true;
  }
  $('answer').classList.remove('old');
}

for (const [tool, { name, about }] of Object.entries(TOOLS)) {
  const button = el('button', 'tag', el('b', '', name), el('span', '', about));
  button.type = 'button';
  button.dataset.tool = tool;
  button.addEventListener('click', () => { pick(tool); run(); });
  $('tools').append(el('li', '', button));
}
$('call').addEventListener('submit', (event) => { event.preventDefault(); run(); });
$('call').addEventListener('change', ({ target }) => {
  kept[target.name] = target.value;
  // The owner of the project is a good guess for the list of projects, and saves typing it again.
  if (target.name === 'repo') try { [kept.user] = repoPath(target.value).split('/'); } catch { /* not a project name yet */ }
});
pick(picked);
run();
