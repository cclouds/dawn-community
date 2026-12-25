import { plan, priority, ranked } from './planner.js'
import { markdown } from './rich.js'
const english = document.documentElement.lang === 'en'
const L = (zh, en) => (english ? en : zh)
window.webkit?.messageHandlers?.language?.postMessage(english ? 'en' : 'zh')
const $ = (s) => document.querySelector(s)
const secret = location.hash.slice(1) || sessionStorage.getItem('session')
sessionStorage.setItem('session', secret)
history.replaceState(null, '', '/')
const esc = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )
const when = (at) =>
  at
    ? new Date(at).toLocaleString(document.documentElement.lang, {
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '—'
const local = (at) =>
  at ? new Date(at - new Date(at).getTimezoneOffset() * 60000).toISOString().slice(0, 19) : ''
const names = {
  chat: L('主会话', 'Main chat'),
  todos: L('待我处理', 'To-do'),
  memory: L('长期记忆', 'Memory'),
  timers: L('定时任务', 'Schedules'),
  jobs: L('智能体任务', 'Agent tasks'),
  github: 'GitHub',
  settings: L('设置', 'Settings'),
}
const paths = {
  chat: 'M20 11a8 8 0 1 0-14 5l-2 5 6-2a8 8 0 0 0 10-8z M8 11h8 M8 14h4',
  todos: 'M9 5h11M9 12h11M9 19h11M3 5l1 1 2-3M3 12l1 1 2-3M3 19l1 1 2-3',
  memory: 'M12 6Q8 3 2 5v14q6-2 10 1 4-3 10-1V5Q16 3 12 6v14',
  timers: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 7v5l4 2',
  jobs: 'M3 4h18v16H3zM7 9l3 3-3 3m6 0h4',
  github:
    'M7 7a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5v10m0 0a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5m10-9a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5q0 6-10 6',
  settings:
    'M3 7h4m5 0h9M3 17h10m5 0h3M7 7a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0M13 17a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0',
  up: 'M12 20V4M5 11l7-7 7 7',
}
const icon = (k) =>
  `<svg aria-hidden="true" width="19" height="19" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[k]}"/></svg>`
const btn = (act, label, key = '', cls = '') =>
  `<button type="button" data-act="${act}" data-id="${esc(key)}" class="${cls}">${label}</button>`
const opt = (value, title, current) =>
  `<option value="${esc(value)}" ${value === current ? 'selected' : ''}>${esc(title)}</option>`
const tag = (s, c = '') => `<span class="tag ${c}">${esc(s)}</span>`
const empty = (s) => `<div class="empty">${s}</div>`
const input = (label, name, value = '', type = 'text', more = '') =>
  `<label>${label}<input name="${name}" type="${type}" value="${esc(value)}" ${more}></label>`
const area = (label, value = '', name = 'text') =>
  `<label>${label}<textarea required name="${name}">${esc(value)}</textarea></label>`
const select = (label, name, options, value) =>
  `<label>${label}<select name="${name}">${Object.entries(options)
    .map(([k, t]) => opt(k, t, value))
    .join('')}</select></label>`
const edits = new Map()
let s,
  page = 'chat',
  toastId,
  repo = '',
  tab = 'PR',
  stamp = '',
  draft = '',
  lastFetch = 0
const dialog = $('dialog'),
  form = $('form')
function toast(msg) {
  clearTimeout(toastId)
  $('#toast').textContent = msg
  $('#toast').hidden = false
  toastId = setTimeout(() => ($('#toast').hidden = true), 4200)
}
async function api(body, cache = false) {
  const upload = body && Object.hasOwn(body, 'backup') && ['restore', 'preview'].includes(body.op)
  const res = await fetch(upload ? '/' + body.op : body ? '/action' : '/state', {
    method: body ? 'POST' : 'GET',
    headers: {
      ...(cache && stamp ? { 'If-None-Match': '"' + stamp + '"' } : {}),
      'X-Thread': thread,
      'X-Offset': String(s?.partial?.length || 0),
      'X-Job': page === 'jobs' ? openedJob?.id || '' : '',
      Authorization: 'Bearer ' + secret,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(upload ? body.backup : body) : undefined,
  })
  if (res.status === 304) return null
  if (res.status === 403)
    throw Error(L('会话失效，请重新打开社区版', 'Session expired. Reopen Dawn Community.'))
  const data = await res.json()
  if (data.ticket) {
    if (!(await confirmIt(data.error))) throw Error(L('已取消', 'Cancelled'))
    return api({ ...body, ticket: data.ticket })
  }
  if (!res.ok) throw Error(data.error)
  return data
}
async function act(op, fields = {}) {
  const result = await api({ op, ...fields })
  await refresh(true)
  return result
}
function modal(title, html, submit, label = L('保存', 'Save')) {
  form.innerHTML = `<h2>${esc(title)}</h2>${html}<div class="error"></div><div class="actions"><button type="button" id="close">${L('取消', 'Cancel')}</button><button class="primary" type="submit">${label}</button></div>`
  $('#close').onclick = () => dialog.close()
  form.onsubmit = async (e) => {
    e.preventDefault()
    const fields = Object.fromEntries(new FormData(form))
    const button = e.submitter || form.querySelector('.primary')
    button.disabled = true
    try {
      await submit(fields)
      if (button.isConnected) dialog.close()
    } catch (err) {
      if (dialog.open && button.isConnected) form.querySelector('.error').textContent = err.message
      else toast(err.message)
    } finally {
      button.disabled = false
    }
  }
  if (!dialog.open) dialog.showModal()
}
function confirmIt(msg) {
  return new Promise((resolve) => {
    modal(
      L('确认操作', 'Confirm action'),
      `<div class="pre">${esc(msg)}</div>`,
      () => resolve(true),
      L('确认', 'Confirm'),
    )
    dialog.addEventListener('close', () => resolve(false), { once: true })
  })
}
const landscape = `<svg class="land" viewBox="0 0 710 154" role="img" aria-label="${L('晨光中的群山', 'Mountains at dawn')}">
<defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="#dedffb"/><stop offset=".66" stop-color="#ffe4cc"/><stop offset="1" stop-color="#ffcc9f"/></linearGradient><linearGradient id="hill"><stop stop-color="#726fa7"/><stop offset="1" stop-color="#9d92cc"/></linearGradient></defs>
<path fill="url(#sky)" d="M0 0h710v154H0z"/><circle cx="433" cy="88" r="49" fill="#ffedc5" opacity=".48"/><circle cx="433" cy="88" r="35" fill="#fff9dd"/>
<path fill="#f3beac" d="M0 90Q118 12 228 91T458 99T710 43V154H0Z"/>
<path fill="#c5accc" d="M0 54Q78 72 155 96T340 99T507 114Q611 60 710 70V154H0Z"/>
<path fill="#9993c6" d="M0 96Q99 49 242 123T516 131Q650 82 710 87V154H0Z"/>
<path fill="url(#hill)" d="M0 77q75 9 162 54t261 16Q606 148 710 85v70H0Z"/>
<path fill="#565a90" d="M0 121q160-15 285 34H0M710 112q-60 4-170 43h170"/>
<path d="M270 47q8-2 12 4 3-7 11-8m10-12q5 0 8 4 3-5 8-5m-70 31q5-1 8 3 2-4 7-5" stroke="#767294" stroke-width="1.6" fill="none" stroke-linecap="round"/></svg>`
let openedJob,
  historyMode = false
const searchThreads = new Map()
let thread = 'main',
  files = []
const drafts = new Map()
async function switchThread(id, anchor) {
  drafts.set(thread, { draft, files })
  thread = id
  draft = drafts.get(id)?.draft || ''
  files = drafts.get(id)?.files || []
  page = 'chat'
  historyMode = false
  await refresh(true)
  if (thread === id && anchor) await historyPage({ anchor })
}
async function historyPage(options) {
  const current = thread
  const data = await api({ op: 'history', thread, ...options })
  if (current !== thread || page !== 'chat') return
  historyMode = true
  Object.assign(s, data)
  render(false)
  $('article').scrollTop = 0
}
function search() {
  modal(
    L('搜索会话和消息', 'Search chats and messages'),
    input(L('关键词', 'Keywords'), 'query', '', 'search', 'required') + '<div id="hits"></div>',
    () => {},
    L('关闭', 'Close'),
  )
  const q = $('#form [name=query]')
  searchThreads.clear()
  q.oninput = async () => {
    try {
      const term = q.value.trim().toLowerCase()
      const results = []
      if (term) {
        for (const t of s.threads)
          if (t.title.toLowerCase().includes(term)) results.push(btn('openThread', esc(t.title), t.id))
        const hits = await api({ op: 'search', term })
        if (q.value.trim().toLowerCase() !== term || !q.isConnected) return
        for (const m of hits) {
          searchThreads.set(m.id, m.thread)
          results.push(
            btn('hit', esc(s.threads.find((t) => t.id === m.thread)?.title) + ' · ' + esc(m.snippet), m.id),
          )
        }
      }
      $('#hits').innerHTML = results.join('') || (term ? L('未找到消息', 'No messages found') : '')
    } catch (e) {
      toast(e.message)
    }
  }
  q.focus()
}
function chat() {
  const rows = s.messages.filter((m) => m.thread === thread)
  if (!rows.length)
    return `<div class="welcome">${landscape}<h1>${L('今天想从哪里开始？', 'Where would you like to start?')}</h1><p>${s.active ? L('和 D 对话，或把一件事交给智能体。', 'Chat with D or delegate a task to an agent.') : L('先连接一个模型，或直接使用本地待办和提醒。', 'Connect a model or start with local tasks and reminders.')}</p><div class="grid">${[
      [
        s.active ? 'memory' : 'settings',
        s.active ? L('查看记忆', 'View memory') : L('连接模型', 'Connect a model'),
        s.active
          ? L('管理 D 记住的内容', 'Manage what D remembers')
          : L('选择服务商与代理', 'Provider and proxy'),
      ],
      ['jobs', L('派发任务', 'Assign task'), L('使用本地代码仓库', 'Use a local repository')],
      ['github', L('查看 GitHub', 'Explore GitHub'), L('同步 Issue 与 PR', 'Sync Issue and PR')],
    ]
      .map(([k, title, desc]) => btn('nav', icon(k) + title + '<small>' + desc + '</small>', k))
      .join('')}</div></div>`
  const lastAssistantId = [...rows].reverse().find((m) => m.role === 'assistant')?.id
  const hints = (s.suggestions || []).filter((x) => x.thread === thread)
  return (
    '<div class="chat">' +
    (s.older ? btn('older', L('更早消息', 'Older messages')) : '') +
    (historyMode ? btn('latest', L('回到最新', 'Latest')) : '') +
    rows
      .map(
        (m) =>
          `<div id="msg-${m.id}" class="msg ${m.role}"><div class="row">${m.role === 'user' ? '<div class="spacer"></div>' : ''}<strong>${{ user: L('我', 'You'), assistant: 'D', event: L('动态', 'Activity') }[m.role]}</strong><small>${esc(m.model)} ${when(m.at)}</small></div><div class="body">${m.role === 'assistant' ? markdown(m.content) : esc(m.content)}</div>${(m.attachments || []).map((n) => tag(n)).join(' ')}<div>${btn('remember', L('存入记忆', 'Remember'), m.id, 'flat')}${btn('todoFrom', L('转为待办', 'Create to-do'), m.id, 'flat')}${!s.busy && m.id === lastAssistantId ? btn('regenerate', L('重新生成', 'Regenerate'), m.id, 'flat') : ''}${m.job ? btn('goJob', L('查看任务', 'View task'), m.job, 'flat') : ''}</div></div>`,
      )
      .join('') +
    (s.busyThread === thread
      ? `<div class="msg"><strong>D</strong><div class="body" id="stream">${esc(s.partial) || L('正在生成…', 'Generating…')}</div></div>`
      : '') +
    hints
      .map(
        (h) =>
          `<div class="card"><div class="row">${tag(L('建议记住', 'Suggested memory'), 'green')}<span>${esc(h.text)}</span><div class="spacer"></div>${btn('acceptSuggestion', L('存入记忆', 'Save'), h.id, 'primary')}${btn('dismissSuggestion', L('忽略', 'Dismiss'), h.id, 'flat')}</div></div>`,
      )
      .join('') +
    '</div>'
  )
}
function list() {
  const rows =
    page === 'todos'
      ? ranked(s.todos)
      : page === 'memory'
        ? [...s.memory].sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned))
        : s[page]
  return (
    `<div class="bar"><p>${{ todos: L('验收关联任务后，待办会一起完成。', 'Accept a linked task to complete its to-do.'), memory: L('按置顶、相关性和时间选取最多 30 条启用的记忆，最多 6000 字符。', 'Up to 30 enabled memories (6,000 characters), sorted by pin, relevance and recency.'), timers: L('应用运行时检查计划，重开时补执行一次错过的计划。', 'Keep the app running. Missed schedules run once on restart.') }[page]}</p>${page === 'timers' ? btn('parse', L('自然语言', 'Natural language')) : page === 'memory' ? L('<input id="filterMemory" placeholder="搜索记忆">', '<input id="filterMemory" placeholder="Search memory">') : ''}${btn('add', L('＋ 新建', '＋ New'), '', 'primary')}</div>` +
    rows
      .map((r) => {
        const todo = page === 'todos',
          timer = page === 'timers'
        return `<div class="card"><div class="line">${todo ? `<input aria-label="${L('完成', 'Complete')}" type="checkbox" data-toggle="${r.id}" ${r.done ? 'checked' : ''}>` : ''}<div class="pre ${r.done ? 'done' : ''}">${esc(r.text)}</div></div>
    <div class="actions">${todo ? tag({ high: L('优先', 'High'), normal: L('普通', 'Normal'), low: L('稍后', 'Later') }[r.priority || 'normal'], r.priority === 'high' ? 'warn' : '') + (r.due ? tag(when(r.due), !r.done && r.due < Date.now() ? 'warn' : '') : '') + (!r.done ? btn('delegate', L('派发任务', 'Assign task'), r.id) : '') : timer ? tag({ once: L('单次', 'Once'), daily: L('每天', 'Daily'), weekdays: L('工作日', 'Weekdays'), weekly: L('每周', 'Weekly'), monthly: L('每月', 'Monthly') }[r.repeat]) + tag(r.ai ? L('模型指令', 'Model prompt') : L('提醒', 'Reminder')) + '<small>' + esc(english ? { 已结束: 'Ended', 已暂停: 'Paused', 运行中: 'Running', 待执行: 'Scheduled', 已执行: 'Completed', 上次运行中断: 'Interrupted', 待重试: 'Retry pending' }[r.status] || r.status.replace(/^失败/, 'Failed') : r.status) + (r.retryAt ? ' · ' + when(r.retryAt) : '') + (r.next ? L(' · 下次 ', ' · Next ') + when(r.next) : '') + (r.last ? L(' · 最近 ', ' · Last ') + when(r.last) : '') + '</small>' : btn('pin', r.pinned ? L('取消置顶', 'Unpin') : L('置顶', 'Pin'), r.id) + tag(r.enabled ? L('已启用', 'Enabled') : L('已停用', 'Disabled'))}
    <div class="spacer"></div>${timer && r.history?.[0]?.retryable ? btn('retryTimer', L('重试', 'Retry'), r.id) : ''}${!todo && (!timer || r.next || r.retryAt) ? btn('toggle', r.retryAt ? L('停止重试', 'Cancel retry') : r.enabled ? L('停用', 'Disable') : L('启用', 'Enable'), r.id) : ''}${!timer ? btn('edit', L('编辑', 'Edit'), r.id) : ''}${btn('remove', L('删除', 'Delete'), r.id, 'flat danger')}</div>
     ${timer && r.history?.length ? `<details><summary>${L('执行历史', 'Run history')} · ${r.history.length}</summary>${r.history.map((h) => '<p>' + when(h.at) + ' · ' + esc(h.status) + ' · ' + esc(h.note || '') + '</p>').join('')}</details>` : ''}</div>`
      })
      .join('') +
    (rows.length ? '' : empty(L('暂无', 'No ') + names[page]))
  )
}
function changes(j) {
  if (!j.diff)
    return j.status === 'review' ? L('<small>本轮没有文件变更</small>', '<small>No file changes</small>') : ''
  const files = j.diff.split(/(?=^diff --git )/m)
  return (
    L('<details class="changes"><summary>查看变更 · ', '<details class="changes"><summary>View changes · ') +
    esc(j.summary) +
    '</summary>' +
    (j.truncated
      ? L(
          '<p>差异过长，仅显示末尾部分，请到副本查看完整修改。</p>',
          '<p>Only the end of the diff is visible. Open the working copy for the full diff.</p>',
        )
      : '') +
    files
      .map((f, i) => {
        const [file, ...lines] = f.split('\n')
        return (
          '<details ' +
          (i === 0 ? 'open' : '') +
          '><summary>' +
          esc(file.replace(/^diff --git /, '')) +
          '</summary><pre>' +
          lines
            .map(
              (l) =>
                '<span class="' +
                (l.startsWith('+')
                  ? 'added'
                  : l.startsWith('-')
                    ? 'removed'
                    : l.startsWith('@@')
                      ? 'hunk'
                      : '') +
                '">' +
                esc(l) +
                '</span>',
            )
            .join('\n') +
          '</pre></details>'
        )
      })
      .join('') +
    '</details>'
  )
}
function jobDetail(j) {
  return `  ${j.rounds?.length ? L('<details><summary>历史轮次 · ', '<details><summary>Previous rounds · ') + j.rounds.length + '</summary>' + j.rounds.map((r) => '<p>' + when(r.at) + ' · ' + esc(r.status) + ' · ' + esc(r.summary) + '</p><pre>' + esc([r.feedback, r.result].filter(Boolean).join('\n')) + '</pre>').join('') + '</details>' : ''}
  ${j.feedback ? L('<p class="pre">修改意见 · ', '<p class="pre">Feedback · ') + esc(j.feedback) + '</p>' : ''}
  ${j.base ? tag(j.base.slice(0, 8)) + ' ' + tag(L('第 ', 'Round ') + (1 + (j.rounds?.length || 0)) + L(' 轮', '  ')) : ''}
  ${j.result ? '<pre>' + esc(j.result) + '</pre>' : ''}
  <details ${j.status === 'running' ? 'open' : ''}><summary>${L('执行日志', 'Run log')}</summary><pre id="log-${j.id}">${esc(j.log)}</pre></details>
  ${changes(j)}
`
}
function agentLabel(id) {
  const builtIn = { codex: 'Codex', claude: 'Claude Code', gemini: 'Gemini CLI' }
  return builtIn[id] || (s.customAgents || []).find((a) => a.id === id)?.name || id
}
function jobs() {
  return (
    `<div class="bar"><div class="row">${Object.entries(s.tools)
      .map(([name, path]) =>
        tag(
          esc(agentLabel(name)) + (path ? L(' · 已找到', ' · Available') : L(' · 未安装', ' · Not installed')),
          path ? 'green' : 'warn',
        ),
      )
      .join('')}</div>${btn('newJob', L('＋ 派发任务', '＋ Assign task'), '', 'primary')}</div>` +
    s.jobs
      .map(
        (
          j,
        ) => `<div class="card" id="job-${j.id}"><div class="row"><strong>${esc(agentLabel(j.agent))}</strong>${tag({ queued: L('排队中', 'Queued'), running: L('执行中', 'Running'), review: L('待验收', 'Awaiting review'), done: L('已验收', 'Accepted'), failed: L('失败', 'Failed'), cancelled: L('已取消', 'Cancelled'), interrupted: L('中断', 'Interrupted') }[j.status], j.status === 'failed' ? 'warn' : '')}${j.branch ? tag(j.branch) : ''}${j.importedBranch ? tag(L('已导入 · ', 'Imported · ') + j.importedBranch, 'green') : ''}${j.cleaned ? tag(L('副本已清理', 'Copy cleaned')) : ''}<small>${when(j.at)}</small></div><p class="pre">${esc(j.text)}</p><p>${L('仓库', 'Repository')} · ${esc(j.repo)}<br>${L('副本', 'Working copy')} · ${esc(j.dir)}</p>
  ${btn('jobDetail', L('执行日志与变更', 'Run log and changes'), j.id)}
  <div id="detail-${j.id}">${openedJob?.id === j.id ? jobDetail(openedJob) : ''}</div>
  <div class="actions">${['running', 'queued'].includes(j.status) ? btn('cancel', L('取消执行', 'Cancel run'), j.id) : btn('again', L('重新派发', 'Start over'), j.id)}${j.base && !j.cleaned && !['running', 'queued', 'done'].includes(j.status) ? btn('revise', L('继续修改', 'Request changes'), j.id) : ''}${j.base && !j.cleaned && ['review', 'done'].includes(j.status) ? btn('exportPatch', L('导出补丁', 'Export patch'), j.id) + btn('importBranch', L('导入新分支', 'Import to branch'), j.id) : ''}${j.status === 'review' ? btn('accept', L('验收完成', 'Accept'), j.id, 'primary') : ''}</div></div>`,
      )
      .join('') +
    (s.jobs.length
      ? ''
      : empty(
          L(
            '选择本地 Git 仓库，交给 Codex、Claude Code 或 Gemini CLI 处理。',
            'Choose a local Git repository for Codex、Claude Code or Gemini CLI to work on.',
          ),
        ))
  )
}
function github() {
  const current = s.repos.find((r) => r.repo === repo) || s.repos[0]
  repo = current?.repo || ''
  const items =
    current?.items.filter((i) => (tab === 'watched' ? i.watched : i.kind === tab && i.state !== 'closed')) ||
    []
  return (
    `<div class="bar"><select class="pick" id="repos">${s.repos.map((r) => opt(r.repo, r.repo, repo)).join('') || L('<option>未添加仓库</option>', '<option>No repositories</option>')}</select><div class="actions">${repo ? btn('sync', L('同步', 'Sync')) + btn('syncAll', L('全部同步', 'Sync all')) + btn('removeRepo', L('移除', 'Remove')) : ''}${btn('addRepo', L('＋ 添加仓库', '＋ Add repository'), '', 'primary')}</div></div>
  <div class="bar"><div class="row">${['PR', 'Issue', 'watched'].map((t) => btn('tab', t === 'watched' ? L('关注', 'Watching') : t, t, t === tab ? 'on' : '')).join('')}</div><small>${current ? L('同步于 ', 'Last sync ') + when(current.at) + L(' · 各接口最近 50 条开放记录', ' · First 50 open results per endpoint') : L('公开仓库无需 Token', 'Public access requires no Token')}</small></div>` +
    items
      .map((i) => {
        const r = s.reviews.find((r) => r.repo === repo && r.number === i.number && r.sha === i.sha)
        return `<div class="card"><div class="line">${tag('#' + i.number)}<strong><a target="_blank" rel="noreferrer" href="https://github.com/${repo}/${i.sha ? 'pull' : 'issues'}/${i.number}">${esc(i.title)} ↗</a></strong><small>${esc(i.author)}</small>${i.sha ? '' : tag(i.state === 'closed' ? L('已关闭', 'Closed') : L('开放', 'Open')) + tag((i.comments || 0) + L(' 条评论', ' comments')) + btn('watch', i.watched ? L('取消关注', 'Unwatch') : L('关注 Issue', 'Watching Issue'), i.number)}</div>
    ${i.body ? L('<details><summary>描述</summary><p class="pre">', '<details><summary>Description</summary><p class="pre">') + esc(i.body) + '</p></details>' : ''}
    <div class="actions">${btn('issueTodo', L('转为待办', 'Create to-do'), i.number)}${btn('issueJob', L('派发任务', 'Assign task'), i.number)}${i.sha ? btn('review', L('D 评审 PR', 'Review PR'), i.number) : ''}</div>
    ${r ? `<p>${r.published ? L('已发布', 'Published') : L('本地草稿', 'Local draft')} · ${r.files} ${L('个文件，跳过', 'files, skipped')} ${r.skipped} ${L('个 · 最多获取前 100 个文件', '· first 100 files only')}</p><textarea rows="7" id="review-${i.number}" ${r.published ? 'readonly' : ''}>${esc(edits.get(repo + ':' + i.number + ':' + i.sha) ?? r.content)}</textarea>${r.published ? '' : btn('publish', L('发布评论', 'Post comment'), i.number)}` : ''}</div>`
      })
      .join('') +
    (items.length
      ? ''
      : empty(
          repo
            ? L('暂无开放的 ', 'No open  ') + tab
            : L('输入 owner/repo 同步仓库', 'Enter owner/repo to sync'),
        ))
  )
}
const policyNames = {
  run: L('执行智能体任务', 'Run agent tasks'),
  review: L('将 PR 差异交给模型', 'Send PR changes to the model'),
  comment: L('发布 GitHub 评论', 'Post GitHub comments'),
  timer: L('创建定时任务', 'Create schedule'),
}
function metrics(m) {
  const stats = s.usage[m.id],
    backup = s.models.find((x) => x.id === m.fallback)
  const info = backup
    ? L('<p>故障切换 → ', '<p>Fallback → ') + esc(backup.name) + ' · ' + esc(backup.model) + '</p>'
    : ''
  if (!stats?.last) return info
  const last = stats.last
  return (
    info +
    `<p>${L('累计', 'Total')} ${stats.calls} ${L('次 · 成功', 'calls · successful')} ${stats.success} ${L('次', 'calls')} · ${stats.reported ? stats.tokens.toLocaleString() + ' tokens（' + stats.reported + L(' 次上报）', ' reports)') : L('未上报用量', 'No usage reported')}</p>
 <div class="row health">${tag(last.ok ? L('连接成功', 'Connected') : last.http ? 'HTTP ' + last.http : L('未完成', 'Incomplete'), last.ok ? 'green' : 'warn')}<small>${when(last.at)} · ${last.first != null ? L('首字 ', 'First token ') + last.first + ' ms · ' : ''}${L('总计', 'Elapsed')} ${last.elapsed} ms　${esc(last.hint)}</small></div>`
  )
}
function languagePicker() {
  return (
    '<select id="language" aria-label="Language">' +
    opt('zh', '简体中文', s.language || 'zh') +
    opt('en', 'English', s.language) +
    '</select>'
  )
}
function welcome() {
  if (s.onboarded !== false || page !== 'chat' || thread !== 'main') return ''
  return `<div class="card"><div class="bar"><strong>${L('欢迎使用', 'Welcome to')} Dawn Community</strong>${languagePicker()}</div>
 <p>${L('先试试本地待办。连接模型后可对话，启用的记忆会随问题发给模型。执行代码任务前请检查权限。', 'Start with local to-dos. Chat sends enabled memories to your model. Review permissions before running code tasks.')}</p>
 <div class="actions">${btn('startHere', L('创建首条待办', 'Create first to-do'), 'todos', 'primary')}${btn('startHere', L('设置模型', 'Set up model'), 'settings')}${btn('startHere', L('跳过', 'Skip'))}</div></div>`
}
async function previewBackup(source) {
  const item = await api({ op: 'preview', ...source })
  const line = [
    item.threads + L(' 个会话', ' chats'),
    item.messages + L(' 条消息', ' messages'),
    item.todos + L(' 条待办', ' tasks'),
    item.memory + L(' 条记忆', ' memories'),
    item.timers + L(' 个计划', ' schedules'),
    item.language,
    item.theme,
  ].join(' · ')
  if (
    await confirmIt(
      L('恢复预览', 'Restore preview') +
        '\n' +
        line +
        '\n' +
        L(
          '仅恢复可信备份。现有数据和未发送草稿将被替换，恢复的计划全部暂停。继续？',
          'Only restore trusted backups. Replace current data and unsent drafts? Restored schedules will be paused.',
        ),
    )
  ) {
    await api({ op: 'restore', ...source })
    location.reload()
  }
}
async function storagePanel() {
  const info = await api({ op: 'storage' })
  const size = (n) =>
    n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(2) + ' MB'
  const copyName = (name) =>
    ({
      'manual.json': L('手动备份', 'Manual'),
      'before-restore.json': L('恢复前', 'Before restore'),
      'before-cleanup.json': L('清理前', 'Before cleanup'),
    })[name] || name.slice(6, -5)
  modal(
    L('数据管理', 'Data management'),
    `
 <p>${info.messages} ${L('条消息', 'messages')} · SQLite ${size(info.dbBytes)} · ${L('备份', 'Backups')} ${size(info.backups)} · ${L('迁移源文件', 'Legacy file')} ${size(info.legacyBytes)}</p>
 <p>${L('任务副本', 'Job copies')} ${info.jobsTotal || 0} ${L('份', '')} · ${size(info.jobsBytes || 0)}${info.jobsCleanableCount ? ' · ' + L('可清理 ', 'Cleanable ') + info.jobsCleanableCount + L(' 份（', ' (') + size(info.jobsCleanableBytes || 0) + L('）', ')') : ''}</p>
 <small>${L('备份以明文保存在本机，运行期间每天备份一次，保留最近 7 份每日备份。手动备份只保留最新一份。清理副本仅删除已结束任务的工作目录，保留日志摘要和差异记录。', 'Plaintext backups are stored locally. Keep seven daily copies while running and one manual copy. Cleaning job copies only removes finished working directories while keeping summaries and diffs.')}</small>
 <div class="actions">${btn('autoBackup', s.autoBackup ? L('关闭每日备份', 'Disable daily backup') : L('开启每日备份', 'Enable daily backup'))}${btn('localBackup', L('立即备份', 'Back up now'))}${info.jobsCleanableCount ? btn('cleanJobs', L('清理已结束副本', 'Clean finished copies'), '', 'danger') : ''}</div>
 ${s.backupFailed ? L('上次自动备份失败', 'Last automatic backup failed') : ''}
 ${info.copies.map((c) => `<div class="row"><strong>${copyName(c.name)}</strong><small>${when(c.at)} · ${size(c.bytes)}</small><div class="spacer"></div>${btn('restoreCopy', L('恢复', 'Restore'), c.name)}${btn('removeBackup', L('删除', 'Delete'), c.name, 'danger')}</div>`).join('')}
 <hr><small>${L('清理所有会话的历史消息，执行前自动备份。', 'Clean older messages across all chats. A backup is created first.')}</small>
 <div class="actions">${[30, 90, 365].map((days) => btn('cleanup', days + L(' 天前', ' days ago'), days)).join('')}</div>`,
    () => {},
    L('完成', 'Done'),
  )
  $('#close').hidden = true
}

function settings() {
  return (
    `<div class="settings"><div class="bar"><h2>${L('外观', 'Appearance')}</h2>${languagePicker()}</div><div class="card row">${L('主题', 'Theme')}<div class="spacer"></div><select id="theme" aria-label="${L('主题', 'Theme')}">${[
      ['system', L('跟随系统', 'System')],
      ['light', L('浅色', 'Light')],
      ['dark', L('深色', 'Dark')],
    ]
      .map(([v, l]) => opt(v, l, s.theme || 'system'))
      .join(
        '',
      )}</select></div><div class="bar"><h2>${L('模型服务', 'Models')}</h2>${btn('addModel', L('＋ 添加模型', '＋ Add model'), '', 'primary')}</div>` +
    (s.models
      .map(
        (m) =>
          `<div class="card"><div class="row"><strong>${esc(m.name)}</strong>${tag(m.model)}${s.active === m.id ? tag(L('默认', 'Default'), 'green') : ''}</div><p>${esc(m.url)} · ${esc(m.proxy)} · ${m.hasKey ? L('已设置 Key', 'configured Key') : L('无 Key', 'No Key')}</p>${metrics(m)}<div class="actions">${btn('probe', L('测试连接', 'Test connection'), m.id)}${s.active !== m.id ? btn('activate', L('设为默认', 'Set default'), m.id) : ''}${btn('editModel', L('编辑', 'Edit'), m.id)}${btn('removeModel', L('删除', 'Delete'), m.id, 'flat danger')}</div></div>`,
      )
      .join('') ||
      L(
        '<div class="card">支持 OpenAI、Gemini、百炼和本地兼容接口。</div>',
        '<div class="card">Supports OpenAI、Gemini、Bailian and compatible local APIs.</div>',
      )) +
    `<h2>${L('权限管理', 'Permissions')}</h2><div class="card">${Object.entries(s.policies)
      .map(
        ([k, v]) =>
          `<div class="row">${policyNames[k]}<div class="spacer"></div><select aria-label="${policyNames[k]}" data-policy="${k}">${[
            ['ask', L('每次询问', 'Always ask')],
            ['allow', L('自动允许', 'Always allow')],
            ['deny', L('禁止', 'Deny')],
          ]
            .map(([a, b]) => opt(a, b, v))
            .join('')}</select></div>`,
      )
      .join('')}</div>
    <h2>${L('默认系统提示词', 'Default system prompt')}</h2><div class="card"><p class="pre">${esc(s.systemPrompt) || L('未设置。可在各会话顶部单独覆盖。', 'Not set. Can also be overridden per chat.')}</p><div class="actions">${btn('globalPrompt', L('编辑系统提示词', 'Edit system prompt'))}</div></div>
    <h2>GitHub</h2><div class="card"><div class="row">${s.hasToken ? L('Token 已设置', 'Token configured') : L('未设置 Token', 'Token not configured')}<div class="spacer"></div>${btn('token', L('设置 Token', 'Settings Token'))}${s.hasToken ? btn('clearToken', L('清除 Token', 'Clear Token')) : ''}</div><div class="row">${L('后台自动同步', 'Background auto-sync')}<div class="spacer"></div><select id="githubAutoSync" aria-label="${L('后台自动同步', 'Background auto-sync')}">${[
      [0, L('关闭（手动同步）', 'Off (manual)')],
      [15, L('每 15 分钟', 'Every 15 min')],
      [30, L('每 30 分钟', 'Every 30 min')],
      [60, L('每 60 分钟', 'Every 60 min')],
    ]
      .map(([v, l]) => opt(String(v), l, String(s.githubAutoSync || 0)))
      .join('')}</select></div></div>
    <h2>${L('备份与恢复', 'Backup and restore')}</h2><div class="card"><p>${L('明文文件含会话、记忆、待办、定时任务、语言与主题。密钥、仓库、模型和执行记录仅留本机。请妥善保存。', 'Plaintext includes conversations, memories, to-dos, schedules, language and theme. Keys, repositories, models and run history stay on this device. Store securely.')}</p><div class="actions">${btn('storage', L('数据管理', 'Data management'))}${btn('backup', L('导出备份', 'Export backup'))}${btn('restore', L('恢复备份', 'Restore backup'))}<input id="restoreFile" hidden type="file" accept=".json"></div></div>
    <div class="bar"><h2>${L('智能体', 'Agent')} CLI</h2>${btn('addAgent', L('＋ 自定义 CLI', '＋ Custom CLI'))}</div><div class="card">${['codex', 'claude', 'gemini']
      .map(
        (name) =>
          `<div class="row">${name}<small>${esc(s.tools[name]) || L('未安装', 'Not installed')}</small></div>`,
      )
      .join('')}${(s.customAgents || [])
      .map(
        (a) =>
          `<div class="row"><strong>${esc(a.name)}</strong><small>${esc(a.command)} · ${esc(s.tools[a.id]) || L('未安装', 'Not installed')}</small><div class="spacer"></div>${btn('editAgent', L('编辑', 'Edit'), a.id)}${btn('removeAgent', L('删除', 'Delete'), a.id, 'flat danger')}</div>`,
      )
      .join('')}<p>${L('请在终端完成对应', 'Sign in to each')} CLI ${L('的登录。检测到命令只表示文件存在。', 'in Terminal. Detection only checks for the executable.')}</p></div>
    <h2>${L('关于与更新', 'About & Updates')}</h2><div class="card"><div class="row"><strong>Dawn Community · v${esc(s.versionName || '0.17.0')}</strong><div class="spacer"></div>${btn('checkUpdate', L('检查更新', 'Check for updates'))}</div>${
      s.updateInfo
        ? s.updateInfo.available
          ? `<p>${tag(L('发现新版本 · ', 'Update available · ') + esc(s.updateInfo.latest), 'green')} <a target="_blank" rel="noreferrer" href="${esc(s.updateInfo.url)}">${L('前往下载 ↗', 'Download release ↗')}</a></p><small>Homebrew: <code>brew upgrade --cask dawn-community</code></small>`
          : `<small>${L('已是最新版本 · 检查于 ', 'Up to date · Checked ')}${when(s.updateInfo.checkedAt)}</small>`
        : `<small>${L('凭据保存在 macOS 钥匙串中。', 'Credentials are stored in macOS Keychain.')}</small>`
    }</div></div>`
  )
}
function render(scroll = false) {
  document.documentElement.dataset.theme = s.theme || 'system'
  if (!s.threads.some((t) => t.id === thread)) {
    thread = 'main'
    draft = ''
    files = []
  }
  const old = $('article').scrollTop
  const nav = (k) =>
    btn(
      'nav',
      icon(k) + names[k] + (k === 'todos' ? '<b>' + s.todos.filter((x) => !x.done).length + '</b>' : ''),
      k,
      k === page && (k !== 'chat' || thread === 'main') ? 'on' : '',
    )
  $('nav').innerHTML =
    ['chat', 'todos', 'memory', 'timers'].map(nav).join('') +
    L('<small>开发</small>', '<small>Developer</small>') +
    nav('jobs') +
    nav('github') +
    L(
      '<div class="row sessions"><small>对话</small><div class="spacer"></div>',
      '<div class="row sessions"><small>Chats</small><div class="spacer"></div>',
    ) +
    btn('search', L('搜索', 'Search'), '', 'flat') +
    btn('newThread', L('＋ 新会话', '＋ New chat'), '', 'flat') +
    '</div>' +
    s.threads
      .slice(1)
      .reverse()
      .map((t) =>
        btn(
          'openThread',
          '<span>' + esc(t.title) + '</span>',
          t.id,
          page === 'chat' && t.id === thread ? 'on' : '',
        ),
      )
      .join('')
  $('footer').innerHTML =
    nav('settings') +
    L(
      '<div class="status"><i class="dot"></i>本地服务已连接</div>',
      '<div class="status"><i class="dot"></i>Local service connected</div>',
    )
  const curThread = s.threads.find((t) => t.id === thread) || s.threads[0]
  const activeModelId =
    (curThread?.model && s.models.some((m) => m.id === curThread.model) ? curThread.model : s.active) || ''
  $('header').innerHTML =
    '<strong>' +
    (page === 'chat'
      ? thread === 'main'
        ? names.chat
        : esc(curThread.title)
      : names[page]) +
    '</strong><div class="spacer"></div>' +
    (page === 'chat'
      ? btn('threadPrompt', L('提示词', 'Prompt'), '', curThread?.systemPrompt ? 'on' : '') +
        btn('exportThread', L('导出', 'Export')) +
        (thread === 'main'
          ? ''
          : btn('renameThread', L('改名', 'Rename')) +
            btn('deleteThread', L('删除', 'Delete'), '', 'flat danger')) +
        (s.models.length
          ? `<select id="models" aria-label="${L('默认模型', 'Default model')}">${s.models.map((m) => opt(m.id, m.name + ' · ' + m.model, activeModelId)).join('')}</select>`
          : btn('addModel', L('＋ 连接模型', '＋ Connect a model'))) +
        (s.messages.some((m) => m.thread === thread) ? btn('clear', L('清空', 'Clear'), '', 'flat') : '')
      : '')
  $('article').innerHTML =
    '<div class="wrap">' + welcome() + ({ chat, settings, github, jobs }[page] || list)() + '</div>'
  $('#bottom').innerHTML =
    page === 'chat'
      ? `<div class="compose"><input hidden type="file" multiple id="files"><div id="chips">${files.map((f, i) => btn('dropFile', esc(f.name) + ' ×', i, 'flat')).join('')}</div><textarea id="prompt" placeholder="${L('给', 'Message')} D ${L('发消息…', '…')}"></textarea><div class="row">${btn('attach', L('附件', 'Attach'), '', 'flat')}${btn('fromPrompt', L('＋ 新建待办', '＋ New to-do'), '', 'flat')}<div class="spacer"></div><small>Enter ${L('发送', 'Send')} · Shift ↵ ${L('换行', 'newline')}</small>${s.busy ? btn('stop', L('停止', 'Stop')) : btn('send', icon('up') + L('发送', 'Send'), '', 'primary')}</div></div>`
      : ''
  if ($('#prompt')) $('#prompt').value = draft
  $('article').scrollTop = scroll ? (page === 'chat' ? $('article').scrollHeight : 0) : old
}
function nav(k) {
  page = k
  render(true)
}
let refreshing = 0
async function refresh(force = false) {
  if (!force && refreshing) return
  refreshing++
  try {
    return await fetchState(force)
  } finally {
    refreshing--
  }
}
async function fetchState(force = false) {
  const seq = ++lastFetch,
    next = await api(null, !force)
  if (!next || seq !== lastFetch) return
  if (next.delta) {
    if (s.partial.length === next.offset) s.partial += next.append
    if ($('#stream')) {
      const a = $('article'),
        near = a.scrollHeight - a.scrollTop - a.clientHeight < 80
      $('#stream').textContent = s.partial
      if (near) a.scrollTop = a.scrollHeight
    }
    if (next.log != null && openedJob?.id === next.jobId) {
      openedJob.log = next.log
      const log = $('#log-' + next.jobId)
      if (log) log.textContent = next.log
    }
    return
  }
  if (historyMode && !force) {
    next.messages = s.messages
    next.older = s.older
  } else historyMode = false
  const summary = next.jobs.find((j) => j.id === openedJob?.id)
  if (summary && (summary.status !== openedJob.status || summary.started !== openedJob.started)) {
    const detail = await api({ op: 'jobDetail', id: summary.id })
    if (seq !== lastFetch) return
    if (openedJob?.id === summary.id) openedJob = detail
  }
  const changed = String(next.version) !== stamp
  const typing = document.activeElement.id === 'prompt'
  const streaming = page === 'chat' && next.busy !== s?.busy
  s = next
  if (
    force ||
    !stamp ||
    streaming ||
    (changed && !dialog.open && !document.activeElement.matches('input,textarea,select'))
  ) {
    stamp = String(s.version)
    render(page === 'chat')
    if (typing && !dialog.open) $('#prompt')?.focus()
  } else {
    if ($('#stream')) {
      const a = $('article'),
        near = a.scrollHeight - a.scrollTop - a.clientHeight < 80
      $('#stream').textContent = s.partial || L('正在生成…', 'Generating…')
      if (near) a.scrollTop = a.scrollHeight
    }
  }
}
function edit(list, r = {}) {
  if (list === 'timers')
    return modal(
      L('新建定时任务', 'New schedule'),
      area(L('提醒内容或模型指令', 'Reminder or model prompt'), r.text) +
        input(
          L('首次执行时间', 'First run'),
          'at',
          local(r.next || Date.now() + 600000),
          'datetime-local',
          'required step="1"',
        ) +
        select(
          L('重复', 'Repeat'),
          'repeat',
          {
            once: L('只执行一次', 'Once'),
            daily: L('每天', 'Daily'),
            weekdays: L('工作日（周一至周五）', 'Weekdays (Mon–Fri)'),
            weekly: L('每周', 'Weekly'),
            monthly: L('每月', 'Monthly'),
          },
          r.repeat,
        ) +
        L(
          '<label><input type="checkbox" name="ai"> 到点交给默认模型执行</label><small>结果发送到主会话。请保持社区版运行。</small>',
          '<label><input type="checkbox" name="ai"> Run with the default model</label><small>Results appear in Main chat. Keep the app running.</small>',
        ),
      (p) => act('schedule', { ...p, next: +new Date(p.at), ai: !!p.ai }),
    )
  modal(
    (r.id ? L('编辑', 'Edit ') : L('新建', 'New ')) +
      (list === 'memory' ? L('记忆', 'memory') : L('待办', 'to-do')),
    area(L('内容', 'Content'), r.text) +
      (list === 'todos'
        ? select(
            L('优先级', 'Priority'),
            'priority',
            {
              auto: L('自动推荐', 'Suggest automatically'),
              high: L('优先', 'High'),
              normal: L('普通', 'Normal'),
              low: L('稍后', 'Later'),
            },
            r.priority || 'auto',
          ) +
          input(
            L('截止时间（可选）', 'Due date (optional)'),
            'at',
            local(r.due),
            'datetime-local',
            'step="1"',
          )
        : ''),
    async (p) => {
      await act(list, {
        id: r.id,
        text: p.text,
        priority: p.priority === 'auto' ? priority(p.text) : p.priority,
        due: +new Date(p.at) || 0,
      })
      toast(L('已保存', 'Saved'))
    },
  )
}
const templates = {
  openai: ['OpenAI', 'responses', 'https://api.openai.com/v1', 'gpt-4.1-mini'],
  gemini: ['Gemini', 'gemini', 'https://generativelanguage.googleapis.com/v1beta', 'gemini-2.5-flash'],
  bailian: [L('百炼', 'Bailian'), 'chat', 'https://dashscope.aliyuncs.com/compatible-mode/v1', 'qwen-plus'],
  deepseek: ['DeepSeek', 'chat', 'https://api.deepseek.com/v1', 'deepseek-chat'],
  studio: ['LM Studio', 'chat', 'http://127.0.0.1:1234/v1', ''],
  local: [L('本地模型', 'Local model'), 'chat', 'http://127.0.0.1:11434/v1', 'qwen3:8b'],
}
function model(m = {}) {
  modal(
    m.id ? L('编辑模型', 'Edit model') : L('添加模型', 'Add model'),
    (!m.id
      ? select(
          L('快速填入', 'Preset'),
          'preset',
          Object.fromEntries(Object.entries(templates).map(([k, v]) => [k, v[0]])),
        )
      : '') +
      '<div class="row">' +
      input(L('服务名', 'Provider'), 'name', m.name) +
      select(
        L('协议', 'Protocol'),
        'type',
        { responses: 'OpenAI Responses', chat: 'Chat Completions', gemini: 'Gemini' },
        m.type,
      ) +
      '</div>' +
      input(L('API 地址', 'API URL'), 'url', m.url, 'url', 'required') +
      input(L('模型 ID', 'Model ID'), 'model', m.model, 'text', 'required') +
      input(
        m.hasKey
          ? L('API Key · 同地址留空保留', 'API Key · Leave blank to keep the current key at the same URL')
          : L('API Key（本地可留空）', 'API Key（optional locally)'),
        'key',
        '',
        'password',
        'autocomplete="off"',
      ) +
      (m.hasKey
        ? L(
            '<label><input name="clear" type="checkbox"> 清除保存的 Key</label>',
            '<label><input name="clear" type="checkbox"> Clear stored Key</label>',
          )
        : '') +
      select(
        L('网络', 'Network'),
        'mode',
        {
          direct: L('直连', 'Direct'),
          system: L('跟随 macOS 系统代理', 'Use macOS system proxy'),
          custom: L('指定代理地址', 'Custom proxy'),
        },
        !m.proxy ? 'direct' : ['direct', 'system'].includes(m.proxy) ? m.proxy : 'custom',
      ) +
      input(
        L('代理地址', 'Proxy URL'),
        'proxy',
        m.proxy?.includes('://') ? m.proxy : '',
        'text',
        'placeholder="http://127.0.0.1:7890"',
      ) +
      select(
        L('对话与 AI 定时任务的备用模型', 'Fallback for chat and AI schedules'),
        'fallback',
        {
          '': L('关闭', 'Off'),
          ...Object.fromEntries(
            s.models
              .filter((x) => x.id !== m.id)
              .map((x) => [x.id, x.name + ' · ' + x.model + ' · ' + x.url]),
          ),
        },
        m.fallback,
      ) +
      L(
        '<small>启用后，首字前网络故障、超时、限流或服务异常时，会将本次完整请求（含记忆和附件）发送给备用模型一次。评审和连接检测不切换。</small>',
        '<small>After a network error, timeout, rate limit or service failure before the first token, the full request including memories and attachments is sent once to the fallback. Reviews and connection tests never switch.</small>',
      ) +
      '<label id="usageOption"><input type="checkbox" name="usage" ' +
      (m.usage ? 'checked' : '') +
      L(
        '> 请求流式用量统计（需接口支持）</label>',
        '> Request streaming usage statistics (if supported)</label>',
      ) +
      L(
        '<small>凭据保存在 macOS 钥匙串中。保存后设为默认模型。</small>',
        '<small>Credentials are stored in macOS Keychain. Saving makes this model the default.</small>',
      ),
    (p) => act('model', { ...p, id: m.id, proxy: p.mode === 'custom' ? p.proxy : p.mode }),
    L('保存并使用', 'Save and use'),
  )
  const f = form.elements
  f.type.onchange = () => ($('#usageOption').hidden = f.type.value !== 'chat')
  f.type.onchange()
  f.mode.onchange = () => (f.proxy.parentElement.hidden = f.mode.value !== 'custom')
  f.mode.onchange()
  if (!m.id) {
    f.preset.onchange = () => {
      const [n, t, u, a] = templates[f.preset.value]
      f.namedItem('name').value = n
      f.type.value = t
      f.type.onchange()
      f.usage.checked = ['bailian', 'deepseek'].includes(f.preset.value)
      f.url.value = u
      f.model.value = a
      f.key.value = ''
    }
    f.preset.onchange()
  }
}
function job(j = {}) {
  modal(
    L('派发智能体任务', 'Assign agent task'),
    select(
      L('智能体', 'Agent'),
      'agent',
      {
        codex: 'Codex',
        claude: 'Claude Code',
        gemini: 'Gemini CLI',
        ...Object.fromEntries((s.customAgents || []).map((a) => [a.id, a.name])),
      },
      j.agent,
    ) +
      input(
        L('本地 Git 仓库', 'Local Git repository'),
        'repo',
        j.repo,
        'text',
        L('required placeholder="/绝对路径/仓库"', 'required placeholder="/absolute-path/Repository"'),
      ) +
      input(
        L('源分支（可选，默认当前 HEAD）', 'Source branch (optional, defaults to HEAD)'),
        'branch',
        j.branch,
        'text',
        L('placeholder="例如 main 或 feature/demo"', 'placeholder="e.g. main or feature/demo"'),
      ) +
      area(L('任务要求', 'Requirements'), j.text) +
      select(
        L('关联待办', 'Linked to-do'),
        'todo',
        {
          '': L('不关联', 'None'),
          ...Object.fromEntries(s.todos.filter((t) => !t.done).map((t) => [t.id, t.text.slice(0, 42)])),
        },
        j.todo,
      ) +
      L(
        '<small>复制已提交版本执行。请仅选择可信仓库，副本不限制 CLI 在系统上的访问权限。验收只更新任务和待办状态。</small>',
        '<small>Only committed code is copied. Choose trusted repositories. The copy does not restrict CLI access to your system. Acceptance updates task and to-do status only.</small>',
      ),
    async (p) => {
      await act('run', p)
      nav('jobs')
    },
    L('开始执行', 'Run'),
  )
}
let sending = false
async function send() {
  if (sending || s.busy || (!draft.trim() && !files.length)) return
  if (!s.active) return model()
  sending = true
  const text = draft.trim() ? draft : L('请分析附件', 'Analyze the attachments')
  const sent = files,
    target = thread
  files = []
  $('#chips').replaceChildren()
  draft = ''
  $('#prompt').value = ''
  setTimeout(() => {
    if (sending) refresh().catch((e) => toast(e.message))
  }, 100)
  try {
    await act('chat', { text, files: sent, thread: target })
  } catch (e) {
    if (thread === target) {
      draft = text + draft
      files = [...sent, ...files]
    } else drafts.set(target, { draft: text, files: sent })
    render()
    throw e
  } finally {
    sending = false
  }
}
async function click(a, k) {
  const msg = s.messages.find((m) => m.id === k)
  const item = s.repos.find((x) => x.repo === repo)?.items.find((i) => String(i.number) === k)
  const ref = item ? { repo, number: item.number, sha: item.sha } : {}
  const issue = item ? repo + ' #' + k + ' ' + item.title : ''
  switch (a) {
    case 'startHere':
      await act('welcome')
      if (k) nav(k)
      if (k === 'todos') edit(k)
      return
    case 'storage':
      return storagePanel()
    case 'autoBackup':
      await act(a, { enabled: !s.autoBackup })
      return storagePanel()
    case 'localBackup':
      await api({ op: a })
      return storagePanel()
    case 'removeBackup':
      if (await confirmIt(L('永久删除这份本地备份？', 'Permanently delete this local copy?')))
        await api({ op: a, name: k })
      return storagePanel()
    case 'restoreCopy':
      return previewBackup({ name: k })
    case 'cleanJobs': {
      const info = await api({ op: 'storage' })
      if (!info.jobsCleanableCount) return toast(L('没有可清理的任务副本', 'No finished job copies to clean'))
      const size = (n) =>
        n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(2) + ' MB'
      if (
        await confirmIt(
          L('清理 ', 'Clean ') +
            info.jobsCleanableCount +
            L(' 份已结束的任务副本，释放约 ', ' finished job copies and free about ') +
            size(info.jobsCleanableBytes) +
            L('？任务记录、摘要和差异会保留，执行中与待验收副本不受影响。', '? Task records, summaries, and diffs are kept. Running, queued, and awaiting-review copies are untouched.'),
        )
      ) {
        await act('cleanJobs')
        toast(L('已清理任务副本', 'Cleaned finished job copies'))
      }
      return storagePanel()
    }
    case 'cleanup': {
      const days = Number(k)
      const version = s.version
      const preview = await api({ op: 'cleanupPreview', days })
      if (!preview.count) return toast(L('没有符合条件的消息', 'No matching messages'))
      if (
        await confirmIt(
          L('将清理历史消息，数量为 ', 'Delete older messages across all chats, total ') +
            preview.count +
            L(
              '。清理前会保存一份本地备份，覆盖上次清理前的备份。',
              ' . A local copy will replace the previous cleanup backup.',
            ),
        )
      ) {
        await act(a, { ...preview, days, version })
      }
      return storagePanel()
    }
    case 'backup': {
      const raw = JSON.stringify(await api({ op: a }))
      if (new Blob([raw]).size > 128 * 1024 * 1024)
        throw Error(L('备份超过大小上限', 'Backup exceeds size limit'))
      const native = window.webkit?.messageHandlers?.backup
      if (native) return native.postMessage(raw)
      const link = document.createElement('a')
      link.download = 'Dawn-Community.json'
      link.href = URL.createObjectURL(new Blob([raw], { type: 'application/json' }))
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 30000)
      return
    }
    case 'restore':
      return $('#restoreFile').click()
    case 'newThread':
    case 'renameThread':
      return modal(
        a === 'newThread' ? L('新会话', 'New chat') : L('修改标题', 'Rename chat'),
        input(
          L('标题', 'Title'),
          'title',
          a === 'newThread' ? '' : s.threads.find((t) => t.id === thread).title,
          'text',
          'required maxlength=60',
        ),
        async (p) => {
          const result = await act(a, { ...p, id: thread })
          if (a === 'newThread') switchThread(result.id)
        },
      )
    case 'deleteThread':
      if (await confirmIt(L('删除这个会话和全部消息？', 'Delete this conversation and its messages?'))) {
        const id = thread
        await act(a, { id })
        drafts.delete(id)
        switchThread('main')
      }
      return
    case 'older':
      return historyPage({ before: s.older })
    case 'latest':
      return refresh(true)
    case 'jobDetail': {
      if (openedJob) $('#detail-' + openedJob.id)?.replaceChildren()
      if (openedJob?.id === k) {
        openedJob = null
        return
      }
      openedJob = await api({ op: a, id: k })
      const box = $('#detail-' + k)
      if (box) box.innerHTML = jobDetail(openedJob)
      return
    }
    case 'search':
      return search()
    case 'hit':
    case 'openThread':
      dialog.close()
      await switchThread(a === 'hit' ? searchThreads.get(k) : k, a === 'hit' ? k : null)
      if (a === 'hit') {
        const node = $('#msg-' + k)
        if (!node) return
        node.scrollIntoView({ block: 'center' })
        node.classList.add('found')
      }
      return
    case 'attach':
      return $('#files').click()
    case 'dropFile':
      files.splice(+k, 1)
      return render()
    case 'nav':
      if (k === 'chat') return switchThread('main')
      return nav(k)
    case 'globalPrompt':
    case 'threadPrompt': {
      const isGlobal = a === 'globalPrompt'
      const cur = isGlobal ? s.systemPrompt || '' : s.threads.find((t) => t.id === thread)?.systemPrompt || ''
      return modal(
        isGlobal ? L('默认系统提示词', 'Default system prompt') : L('会话系统提示词', 'Chat system prompt'),
        `<label>${L('系统提示词（留空则清除）', 'System prompt (leave blank to clear)')}<textarea name="text" maxlength="4000">${esc(cur)}</textarea></label>` +
          (isGlobal
            ? L(
                '<small>所有未单独设置提示词的会话都会附带此系统提示词。</small>',
                '<small>Applied to all chats unless overridden per chat.</small>',
              )
            : L(
                '<small>仅对当前会话生效，留空则沿用「设置」中的默认系统提示词。</small>',
                '<small>Applies to this chat only. Leave blank to inherit the global default.</small>',
              )),
        async (p) => {
          if (isGlobal) await act('systemPrompt', { text: p.text })
          else await act('threadConfig', { id: thread, systemPrompt: p.text })
          toast(L('已保存', 'Saved'))
        },
      )
    }
    case 'exportThread': {
      const res = await api({ op: 'exportThread', thread })
      const native = window.webkit?.messageHandlers?.backup
      if (native) return native.postMessage({ name: res.file, content: res.content })
      const link = document.createElement('a')
      link.download = res.file
      link.href = URL.createObjectURL(new Blob([res.content], { type: 'text/markdown;charset=utf-8' }))
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 30000)
      return
    }
    case 'regenerate': {
      if (s.busy) return
      api({ op: 'regenerate', thread, id: k })
        .catch((e) => toast(e.message))
        .finally(() => refresh(true))
      return
    }
    case 'send':
      return send()
    case 'stop':
      return act('stop')
    case 'clear':
      if (
        await confirmIt(
          L('清空当前会话的所有消息？待办和记忆保留。', 'Clear this chat? Memories and to-dos will remain.'),
        )
      )
        return act('clear', { thread })
      return
    case 'addModel':
      return model()
    case 'editModel':
      return model(s.models.find((m) => m.id === k))
    case 'removeModel':
      if (await confirmIt(L('删除模型及其凭据？', 'Delete this model and its credentials?')))
        return act(a, { id: k })
      return
    case 'activate':
    case 'accept':
    case 'cancel':
      return act(a, { id: k })
    case 'probe':
      try {
        return toast(L('连接成功 · ', 'Connected · ') + (await act('probe', { id: k })).answer.slice(0, 100))
      } catch (error) {
        await refresh(true)
        throw error
      }
    case 'pin':
      return act(a, { id: k })
    case 'parse':
      return modal(
        L('自然语言定时任务', 'Schedule in natural language'),
        area(
          L(
            '例如，每天上午9点 读书、工作日 09:00 站会、每月15日 10:00 报销、每周一 14:30 周会、10分钟后 休息',
            'Examples: daily 09:00 read, weekdays 09:00 standup, monthly 15 10:00 report, every Monday 14:30 meeting, in 10 minutes rest',
          ),
        ),
        (p) => {
          const draft = plan(p.text)
          if (!draft) throw Error(L('请检查时间和提醒内容', 'Check the time and reminder text'))
          edit('timers', draft)
        },
        L('预览计划', 'Preview schedule'),
      )
    case 'add':
      return edit(page)
    case 'edit':
      return edit(
        page,
        s[page].find((r) => r.id === k),
      )
    case 'fromPrompt':
      return edit('todos', { text: draft })
    case 'remember':
    case 'todoFrom':
      return edit(a === 'remember' ? 'memory' : 'todos', { text: msg.content.slice(0, 2000) })
    case 'retryTimer':
      return act(a, { id: k, run: s.timers.find((t) => t.id === k).history[0].id })
    case 'toggle':
      return act('toggle', { list: page, id: k })
    case 'remove':
      if (await confirmIt(L('确认删除这条记录？', 'Delete this item?')))
        return act('delete', { list: page, id: k })
      return
    case 'addAgent':
    case 'editAgent': {
      const cur = a === 'editAgent' ? (s.customAgents || []).find((x) => x.id === k) || {} : {}
      return modal(
        cur.id ? L('编辑自定义 CLI', 'Edit custom CLI') : L('添加自定义 CLI', 'Add custom CLI'),
        input(L('名称', 'Name'), 'name', cur.name, 'text', 'required maxlength=40 placeholder="OpenCode / Aider"') +
          input(
            L('命令名或绝对路径', 'Command or absolute path'),
            'command',
            cur.command,
            'text',
            'required maxlength=240 placeholder="opencode"',
          ) +
          `<label>${L('参数模板（每行一个参数，用 {prompt} 表示任务提示词）', 'Arguments (one per line, use {prompt} for task prompt)')}<textarea name="args" placeholder="run&#10;{prompt}">${esc((cur.args || []).join('\n'))}</textarea></label>` +
          L(
            '<small>不使用 Shell 执行，防止命令注入。若未写 {prompt}，任务提示词会作为最后一个参数传入。</small>',
            '<small>Executed directly without a shell. If {prompt} is omitted, the prompt is appended as the final argument.</small>',
          ),
        async (p) => {
          await act('saveAgent', { id: cur.id, name: p.name, command: p.command, args: p.args })
          toast(L('已保存', 'Saved'))
        },
      )
    }
    case 'removeAgent':
      if (await confirmIt(L('删除此自定义 CLI 配置？', 'Delete this custom CLI configuration?')))
        return act('removeAgent', { id: k })
      return
    case 'acceptSuggestion':
      await act('acceptSuggestion', { id: k })
      return toast(L('已存入记忆', 'Saved to memory'))
    case 'dismissSuggestion':
      return act('dismissSuggestion', { id: k })
    case 'checkUpdate': {
      const info = await act('checkUpdate')
      return toast(
        info.available
          ? L('发现新版本 · ', 'Update available · ') + info.latest
          : L('当前已是最新版本', 'Already up to date'),
      )
    }
    case 'newJob':
      return job()
    case 'revise':
      return modal(
        L('继续修改', 'Request changes'),
        area(L('修改意见', 'Feedback')) +
          L(
            '<small>沿用原副本，变更相对于最初的提交展示。原仓库不变。</small>',
            '<small>Continue in the same copy. Diffs use the original commit. The source repository stays unchanged.</small>',
          ),
        async (p) => {
          await api({ op: a, id: k, ...p })
          await refresh(true)
        },
        L('继续执行', 'Continue'),
      )
    case 'exportPatch': {
      const res = await api({ op: 'exportPatch', id: k })
      return modal(
        L('导出补丁', 'Export patch'),
        `<p>${esc(res.summary || res.file)}</p>` +
          `<small>${L('可在原仓库运行以下命令应用补丁：', 'Apply this patch in the source repository with:')}</small>` +
          `<pre>${esc(res.command)}</pre>` +
          `<details><summary>${L('补丁预览', 'Patch preview')}</summary><pre>${esc(res.patch.slice(0, 20000))}${res.patch.length > 20000 ? '\n…' : ''}</pre></details>`,
        () => {
          const native = window.webkit?.messageHandlers?.backup
          if (native) return native.postMessage({ name: res.file, content: res.patch })
          const link = document.createElement('a')
          link.download = res.file
          link.href = URL.createObjectURL(new Blob([res.patch], { type: 'text/plain;charset=utf-8' }))
          link.click()
          setTimeout(() => URL.revokeObjectURL(link.href), 30000)
        },
        L('保存 .patch', 'Save .patch'),
      )
    }
    case 'importBranch': {
      return modal(
        L('导入为原仓库新分支', 'Import into new branch'),
        input(
          L('目标分支名', 'Target branch name'),
          'branch',
          'dawn/job-' + k.slice(0, 8),
          'text',
          'required maxlength=120',
        ) +
          L(
            '<small>将副本变更提交并拉取为原仓库的新本地分支，不修改原仓库当前分支和工作区。</small>',
            '<small>Commits the copy changes and fetches them as a new local branch in the source repository without touching your current branch or working tree.</small>',
          ),
        async (p) => {
          const imported = await act('importBranch', { id: k, branch: p.branch })
          toast(L('已导入分支 · ', 'Imported branch · ') + imported.branch)
        },
        L('确认导入', 'Import branch'),
      )
    }
    case 'again':
      return job(s.jobs.find((j) => j.id === k))
    case 'goJob':
      nav('jobs')
      $('#job-' + k)?.scrollIntoView()
      return
    case 'delegate':
      return job({ todo: k, text: s.todos.find((t) => t.id === k).text })
    case 'token':
      return modal(
        'GitHub Token',
        input(L('个人访问令牌', 'Personal access token'), 'token', '', 'password', 'required') +
          L(
            '<small>使用细粒度令牌，按仓库授予读取或评审所需权限。</small>',
            '<small>Use a fine-grained token with the necessary repository read or review permissions.</small>',
          ),
        (p) => act('githubToken', p),
      )
    case 'clearToken':
      return act('githubToken', { token: '' })
    case 'addRepo':
      return modal(
        L('添加 GitHub 仓库', 'Add GitHub Repository'),
        input('owner/repo', 'repo', '', 'text', 'required placeholder="owner/repo"'),
        async (p) => {
          await act('sync', p)
          repo = s.repos.find((r) => r.repo.toLowerCase() === p.repo.trim().toLowerCase())?.repo
          render(true)
        },
        L('同步', 'Sync'),
      )
    case 'watch':
      return act(a, ref)
    case 'removeRepo': {
      const target = repo
      if (
        await confirmIt(
          L(
            '移除本地仓库记录、关注与评审草稿？GitHub 上的仓库保留。 ',
            'Remove local data, watches and review drafts? GitHub will retain the repository. ',
          ) + target,
        )
      )
        return act(a, { repo: target })
      return
    }
    case 'syncAll': {
      const { failed } = await api({ op: a })
      await refresh(true)
      return toast(
        failed.length
          ? L('同步失败 · ', 'Sync failed · ') + failed.join(', ')
          : L('全部同步完成', 'All repositories synced'),
      )
    }
    case 'sync':
      return act(a, { repo })
    case 'tab':
      tab = k
      return render(true)
    case 'issueTodo':
      return edit('todos', { text: issue })
    case 'issueJob':
      return job({ text: issue + '\n' + item.body })
    case 'review':
      await act(a, { ...ref, modelId: s.active })
      edits.delete(ref.repo + ':' + k + ':' + ref.sha)
      render()
      return toast(L('评审草稿已生成', 'Review draft ready'))
    case 'publish':
      await act('comment', {
        ...ref,
        reviewAt: s.reviews.find((r) => r.repo === repo && r.number === item.number && r.sha === item.sha)
          ?.at,
        text: $('#review-' + k).value,
      })
      return toast(L('已发布', 'Published'))
  }
}
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-act]')
  if (!b) return
  b.disabled = true
  try {
    await click(b.dataset.act, b.dataset.id)
  } catch (err) {
    toast(err.message)
  } finally {
    b.disabled = false
  }
})
document.onchange = async (e) => {
  const el = e.target
  try {
    if (el.id === 'language') {
      if (
        (draft ||
          files.length ||
          edits.size ||
          [...drafts.values()].some((d) => d.draft || d.files.length)) &&
        !(await confirmIt(
          L('切换语言会清除未发送的草稿，继续？', 'Changing language clears unsent drafts. Continue?'),
        ))
      ) {
        el.value = s.language || 'zh'
        return
      }
      await api({ op: 'language', value: el.value })
      return location.reload()
    }
    if (el.id === 'restoreFile') {
      const file = el.files[0]
      el.value = ''
      if (!file) return
      if (file.size > 128 * 1024 * 1024) throw Error(L('备份超过 128 MB', 'Backup exceeds 128 MB'))
      return await previewBackup({ backup: JSON.parse(await file.text()) })
    }
    if (el.id === 'files') {
      const picked = [...el.files],
        target = thread
      el.value = ''
      if (!picked.length) return
      if (picked.length + files.length > 4 || [...files, ...picked].reduce((n, f) => n + f.size, 0) > 6291456)
        throw Error(L('最多 4 个附件，合计 6 MB', 'Up to 4 files, total 6 MB'))
      const decoded = await Promise.all(
        picked.map(
          (f) =>
            new Promise((resolve, reject) => {
              const r = new FileReader()
              r.onload = () => resolve({ name: f.name, size: f.size, data: r.result.split(',')[1] })
              r.onerror = () => reject(Error(L('文件读取失败', 'File read failed')))
              r.readAsDataURL(f)
            }),
        ),
      )
      if (target === thread) {
        files.push(...decoded)
        render()
        $('#prompt')?.focus()
      }
      return
    }
    if (el.id === 'theme') await act('theme', { value: el.value })
    if (el.id === 'githubAutoSync') await act('githubAutoSync', { minutes: Number(el.value) })
    if (el.dataset.policy) await act('policy', { name: el.dataset.policy, mode: el.value })
    if (el.dataset.toggle) await act('toggle', { list: page, id: el.dataset.toggle })
    if (el.id === 'models') {
      if (thread === 'main') await act('activate', { id: el.value })
      else await act('threadConfig', { id: thread, model: el.value })
    }
    if (el.id === 'repos') {
      repo = el.value
      render(true)
    }
  } catch (err) {
    toast(err.message)
    render()
  }
}
document.oninput = (e) => {
  if (e.target.id === 'filterMemory')
    for (const row of document.querySelectorAll('article .card'))
      row.hidden = !row.querySelector('.pre').textContent.toLowerCase().includes(e.target.value.toLowerCase())
  if (e.target.id === 'prompt') draft = e.target.value
  if (e.target.id.startsWith('review-')) {
    const n = Number(e.target.id.slice(7))
    const item = s.repos.find((r) => r.repo === repo)?.items.find((i) => i.number === n)
    if (item) edits.set(repo + ':' + n + ':' + item.sha, e.target.value)
  }
}
document.onkeydown = (e) => {
  if (e.target.id === 'prompt' && e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
    e.preventDefault()
    send().catch((err) => toast(err.message))
  }
}
let queuedAction
window.desktopAction = (action) => {
  if (!s) {
    queuedAction = action
    return
  }
  if (dialog.open) return toast(L('请先完成当前操作', 'Finish the current operation first'))
  if (action === 'todos') return nav('todos')
  if (action === 'main') return switchThread('main')
  if (action === 'quick') {
    modal(
      L('快速输入', 'Quick input'),
      area(L('内容', 'Content')) +
        select(
          L('保存到', 'Save to'),
          'target',
          { todos: L('待我处理', 'To-do'), chat: L('D 主会话', 'D Main chat') },
          'todos',
        ),
      async (p) => {
        if (p.target === 'todos') {
          await act('todos', { text: p.text })
          nav('todos')
          toast(L('待办已保存', 'To-do saved'))
        } else {
          if (!s.active) throw Error(L('请先连接模型', 'Connect a model first'))
          if (s.busy || sending) throw Error(L('正在生成，请稍后再试', 'Generating. Try again later.'))
          await switchThread('main')
          if (draft || files.length)
            throw Error(
              L('主会话已有未发送草稿，请先处理', 'Please resolve the unsent draft in Main chat first.'),
            )
          draft = p.text
          dialog.close()
          await send()
        }
      },
      L('确认', 'Confirm'),
    )
    form.elements.text.focus()
  }
}
async function poll() {
  try {
    await refresh()
    if (queuedAction) {
      window.desktopAction(queuedAction)
      queuedAction = null
    }
  } catch (e) {
    toast(e.message)
  }
  setTimeout(poll, s?.busy ? 180 : s?.jobs.some((j) => j.status === 'running' || j.status === 'queued') ? 650 : 2000)
}
poll()
