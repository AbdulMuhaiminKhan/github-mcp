const { configs, questions, descriptions } = window.BENCH;
const MODEL = 'qwen2.5:7b';
const run = Object.fromEntries(configs
  .filter((c) => c.model === MODEL && c.mode === 'select' && c.split === 'questions')
  .map((c) => [c.toolset, c.cells]));
const NAMES = {
  list_repositories: 'List my projects', get_repository: 'Look up one project', list_open_issues: 'List open issues',
  search_issues: 'Search issues', list_pull_requests: 'List pull requests', get_recent_commits: 'Recent changes',
};
const state = { q: 'q08', set: 'v1' };

const $ = (id) => document.getElementById(id);
const el = (tag, className, ...children) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children);
  return node;
};
const short = (text) => text.replaceAll('AbdulMuhaiminKhan/', '').replace(/^commits by AbdulMuhaiminKhan/, 'my commits');
const label = (text) => short(text.split(/(?<=\.) /)[0]);

// Say in plain words why the server turned a call down.
function reason({ detail, args }) {
  if (detail.includes('Invalid repo')) return `It picked the right tool but wrote only “${args.repo}”. The server wanted the owner’s name in front as well.`;
  if (args.sort === 'stars') return 'It picked the right tool but asked to sort by stars. The tool can’t do that.';
  if (args.state === 'merged') return 'It picked the right tool but asked for merged pull requests only. The tool can’t filter by that.';
  if (args.limit > 50) return `It picked the right tool but asked for ${args.limit} results. The limit is 50, and the old label never said so.`;
  return 'The server refused the call.';
}

function verdict(question, cell) {
  if (cell.outcome === 'correct') return ['Right', `It chose “${NAMES[cell.tool]}” and filled it in correctly.`];
  if (cell.outcome === 'failed') return ['Right tool, but the call failed', reason(cell)];
  return ['Wrong tool', `It chose “${NAMES[cell.tool]}”. The answer needs “${NAMES[question.expected_tool]}”.`];
}

function draw() {
  const question = questions.questions.find((q) => q.id === state.q);
  const cells = run[state.set];
  const cell = cells[state.q];
  const good = cell.outcome === 'correct';
  document.querySelector('.bench').classList.toggle('after', state.set === 'v2');

  $('question').value = state.q;
  document.querySelectorAll('.switch button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.set === state.set)));

  $('board').replaceChildren(...Object.keys(NAMES).map((tool) => {
    const picked = tool === cell.tool;
    const mark = picked ? (good ? ' right' : ' wrong') : tool === question.expected_tool ? ' wanted' : '';
    return el('li', `tag${mark}`, el('b', '', NAMES[tool]), el('p', '', label(descriptions[state.set].tools[tool])));
  }));

  const [title, text] = verdict(question, cell);
  const args = Object.entries(cell.args).filter(([, v]) => v !== null).map(([k, v]) => `${k}: ${v}`).join(', ');
  $('outcome').replaceChildren(el('strong', '', title), el('p', '', text), el('p', '', 'What it sent: ', el('code', '', `${cell.tool}(${args})`)));

  const right = Object.values(cells).filter((c) => c.outcome === 'correct').length;
  $('score').textContent = `${right} of 60 right ${state.set === 'v1' ? 'before' : 'after'}`;
  [...$('squares').children].forEach((b) => {
    const ok = cells[b.dataset.q].outcome === 'correct';
    b.className = ok ? '' : 'bad';
    b.setAttribute('aria-pressed', String(b.dataset.q === state.q));
    b.setAttribute('aria-label', `${b.title} ${ok ? 'Right' : 'Wrong'}`);
  });
}

questions.questions.forEach((q) => {
  const text = short(q.question);
  $('question').append(new Option(text, q.id));
  const square = el('button');
  square.type = 'button';
  square.dataset.q = q.id;
  square.title = text;
  square.addEventListener('click', () => { state.q = q.id; draw(); });
  $('squares').append(square);
});
$('question').addEventListener('change', (e) => { state.q = e.target.value; draw(); });
document.querySelectorAll('.switch button').forEach((b) => b.addEventListener('click', () => { state.set = b.dataset.set; draw(); }));
draw();
