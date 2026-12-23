import { plan, priority, ranked } from './planner.js'
import { markdown } from './rich.js'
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
    ? new Date(at).toLocaleString('zh-CN', {
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '—'
const local = (at) =>
  at ? new Date(at - new Date(at).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : ''
const names = {
  chat: '主会话',
  todos: '待我处理',
  memory: '长期记忆',
  timers: '定时任务',
  jobs: '智能体任务',
  github: 'GitHub',
  settings: '设置',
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
  const res = await fetch(body ? '/action' : '/state', {
    method: body ? 'POST' : 'GET',
    headers: {
      ...(cache && stamp ? { 'If-None-Match': '"' + stamp + '"' } : {}),
      Authorization: 'Bearer ' + secret,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  if (res.status === 304) return null
  if (res.status === 403) throw Error('会话失效，请重新打开社区版')
  const data = await res.json()
  if (data.ticket) {
    if (!(await confirmIt(data.error))) throw Error('已取消')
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
function modal(title, html, submit, label = '保存') {
  form.innerHTML = `<h2>${esc(title)}</h2>${html}<div class="error"></div><div class="actions"><button type="button" id="close">取消</button><button class="primary" type="submit">${label}</button></div>`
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
    modal('确认操作', `<div class="pre">${esc(msg)}</div>`, () => resolve(true), '确认')
    dialog.addEventListener('close', () => resolve(false), { once: true })
  })
}
const landscape = `<svg class="land" viewBox="0 0 710 154" role="img" aria-label="晨光中的群山">
<defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="#dedffb"/><stop offset=".66" stop-color="#ffe4cc"/><stop offset="1" stop-color="#ffcc9f"/></linearGradient><linearGradient id="hill"><stop stop-color="#726fa7"/><stop offset="1" stop-color="#9d92cc"/></linearGradient></defs>
<path fill="url(#sky)" d="M0 0h710v154H0z"/><circle cx="433" cy="88" r="49" fill="#ffedc5" opacity=".48"/><circle cx="433" cy="88" r="35" fill="#fff9dd"/>
<path fill="#f3beac" d="M0 90Q118 12 228 91T458 99T710 43V154H0Z"/>
<path fill="#c5accc" d="M0 54Q78 72 155 96T340 99T507 114Q611 60 710 70V154H0Z"/>
<path fill="#9993c6" d="M0 96Q99 49 242 123T516 131Q650 82 710 87V154H0Z"/>
<path fill="url(#hill)" d="M0 77q75 9 162 54t261 16Q606 148 710 85v70H0Z"/>
<path fill="#565a90" d="M0 121q160-15 285 34H0M710 112q-60 4-170 43h170"/>
<path d="M270 47q8-2 12 4 3-7 11-8m10-12q5 0 8 4 3-5 8-5m-70 31q5-1 8 3 2-4 7-5" stroke="#767294" stroke-width="1.6" fill="none" stroke-linecap="round"/></svg>`
let thread = 'main',
  files = []
const drafts = new Map()
function switchThread(id) {
  drafts.set(thread, { draft, files })
  thread = id
  draft = drafts.get(id)?.draft || ''
  files = drafts.get(id)?.files || []
  nav('chat')
}
function search() {
  modal(
    '搜索会话和消息',
    input('关键词', 'query', '', 'search', 'required') + '<div id="hits"></div>',
    () => {},
    '关闭',
  )
  const q = $('#form [name=query]')
  q.oninput = () => {
    const term = q.value.trim().toLowerCase()
    const results = []
    if (term) {
      for (const t of s.threads)
        if (t.title.toLowerCase().includes(term)) results.push(btn('openThread', esc(t.title), t.id))
      for (let i = s.messages.length - 1; i >= 0 && results.length < 80; i--) {
        const m = s.messages[i],
          pos = m.content.toLowerCase().indexOf(term)
        if (pos >= 0)
          results.push(
            btn(
              'hit',
              esc(s.threads.find((t) => t.id === m.thread)?.title) +
                ' · ' +
                esc(m.content.slice(Math.max(0, pos - 25), pos + 60)),
              m.id,
            ),
          )
      }
    }
    $('#hits').innerHTML = results.join('') || (term ? '未找到消息' : '')
  }
  q.focus()
}
function chat() {
  const rows = s.messages.filter((m) => m.thread === thread)
  if (!rows.length)
    return `<div class="welcome">${landscape}<h1>今天想从哪里开始？</h1><p>${s.active ? '和 D 对话，或把一件事交给智能体。' : '先连接一个模型，或直接使用本地待办和提醒。'}</p><div class="grid">${[
      [
        s.active ? 'memory' : 'settings',
        s.active ? '查看记忆' : '连接模型',
        s.active ? '管理 D 记住的内容' : '选择服务商与代理',
      ],
      ['jobs', '派发任务', '使用本地代码仓库'],
      ['github', '查看 GitHub', '同步 Issue 与 PR'],
    ]
      .map(([k, title, desc]) => btn('nav', icon(k) + title + '<small>' + desc + '</small>', k))
      .join('')}</div></div>`
  return (
    '<div class="chat">' +
    rows
      .map(
        (m) =>
          `<div id="msg-${m.id}" class="msg ${m.role}"><div class="row">${m.role === 'user' ? '<div class="spacer"></div>' : ''}<strong>${{ user: '我', assistant: 'D', event: '动态' }[m.role]}</strong><small>${esc(m.model)} ${when(m.at)}</small></div><div class="body">${m.role === 'assistant' ? markdown(m.content) : esc(m.content)}</div>${(m.attachments || []).map((n) => tag(n)).join(' ')}<div>${btn('remember', '存入记忆', m.id, 'flat')}${btn('todoFrom', '转为待办', m.id, 'flat')}${m.job ? btn('goJob', '查看任务', m.job, 'flat') : ''}</div></div>`,
      )
      .join('') +
    (s.busyThread === thread
      ? `<div class="msg"><strong>D</strong><div class="body" id="stream">${esc(s.partial) || '正在生成…'}</div></div>`
      : '') +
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
    `<div class="bar"><p>${{ todos: '验收关联任务后，待办会一起完成。', memory: '按置顶、相关性和时间选取最多 30 条启用的记忆，最多 6000 字符。', timers: '应用运行时检查计划，重开时补执行一次错过的计划。' }[page]}</p>${page === 'timers' ? btn('parse', '自然语言') : page === 'memory' ? '<input id="filterMemory" placeholder="搜索记忆">' : ''}${btn('add', '＋ 新建', '', 'primary')}</div>` +
    rows
      .map((r) => {
        const todo = page === 'todos',
          timer = page === 'timers'
        return `<div class="card"><div class="line">${todo ? `<input aria-label="完成" type="checkbox" data-toggle="${r.id}" ${r.done ? 'checked' : ''}>` : ''}<div class="pre ${r.done ? 'done' : ''}">${esc(r.text)}</div></div>
    <div class="actions">${todo ? tag({ high: '优先', normal: '普通', low: '稍后' }[r.priority || 'normal'], r.priority === 'high' ? 'warn' : '') + (r.due ? tag(when(r.due), !r.done && r.due < Date.now() ? 'warn' : '') : '') + (!r.done ? btn('delegate', '派发任务', r.id) : '') : timer ? tag({ once: '单次', daily: '每天', weekly: '每周' }[r.repeat]) + tag(r.ai ? '模型指令' : '提醒') + '<small>' + esc(r.status) + (r.next ? ' · 下次 ' + when(r.next) : '') + (r.last ? ' · 最近 ' + when(r.last) : '') + '</small>' : btn('pin', r.pinned ? '取消置顶' : '置顶', r.id) + tag(r.enabled ? '已启用' : '已停用')}
    <div class="spacer"></div>${!todo && (!timer || r.next) ? btn('toggle', r.enabled ? '停用' : '启用', r.id) : ''}${!timer ? btn('edit', '编辑', r.id) : ''}${btn('remove', '删除', r.id, 'flat danger')}</div></div>`
      })
      .join('') +
    (rows.length ? '' : empty('暂无' + names[page]))
  )
}
function changes(j) {
  if (!j.diff) return j.status === 'review' ? '<small>本轮没有文件变更</small>' : ''
  const files = j.diff.split(/(?=^diff --git )/m)
  return (
    '<details class="changes"><summary>查看变更 · ' +
    esc(j.summary) +
    '</summary>' +
    (j.truncated ? '<p>差异过长，仅显示末尾部分，请到副本查看完整修改。</p>' : '') +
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
function jobs() {
  return (
    `<div class="bar"><div class="row">${Object.entries(s.tools)
      .map(([name, path]) => tag(name + (path ? ' · 已找到' : ' · 未安装'), path ? 'green' : 'warn'))
      .join('')}</div>${btn('newJob', '＋ 派发任务', '', 'primary')}</div>` +
    s.jobs
      .map(
        (
          j,
        ) => `<div class="card" id="job-${j.id}"><div class="row"><strong>${j.agent}</strong>${tag({ running: '执行中', review: '待验收', done: '已验收', failed: '失败', cancelled: '已取消', interrupted: '中断' }[j.status], j.status === 'failed' ? 'warn' : '')}<small>${when(j.at)}</small></div><p class="pre">${esc(j.text)}</p><p>仓库 · ${esc(j.repo)}<br>副本 · ${esc(j.dir)}</p>
  ${j.rounds?.length ? '<details><summary>历史轮次 · ' + j.rounds.length + '</summary>' + j.rounds.map((r) => '<p>' + when(r.at) + ' · ' + esc(r.status) + ' · ' + esc(r.summary) + '</p><pre>' + esc([r.feedback, r.result].filter(Boolean).join('\n')) + '</pre>').join('') + '</details>' : ''}
  ${j.feedback ? '<p class="pre">修改意见 · ' + esc(j.feedback) + '</p>' : ''}
  ${j.base ? tag(j.base.slice(0, 8)) + ' ' + tag('第 ' + (1 + (j.rounds?.length || 0)) + ' 轮') : ''}
  ${j.result ? '<pre>' + esc(j.result) + '</pre>' : ''}
  <details ${j.status === 'running' ? 'open' : ''}><summary>执行日志</summary><pre id="log-${j.id}">${esc(j.log)}</pre></details>
  ${changes(j)}
  <div class="actions">${j.status === 'running' ? btn('cancel', '取消执行', j.id) : btn('again', '重新派发', j.id)}${j.base && !['running', 'done'].includes(j.status) ? btn('revise', '继续修改', j.id) : ''}${j.status === 'review' ? btn('accept', '验收完成', j.id, 'primary') : ''}</div></div>`,
      )
      .join('') +
    (s.jobs.length ? '' : empty('选择本地 Git 仓库，交给 Codex、Claude Code 或 Gemini CLI 处理。'))
  )
}
function github() {
  const current = s.repos.find((r) => r.repo === repo) || s.repos[0]
  repo = current?.repo || ''
  const items =
    current?.items.filter((i) => (tab === 'watched' ? i.watched : i.kind === tab && i.state !== 'closed')) ||
    []
  return (
    `<div class="bar"><select class="pick" id="repos">${s.repos.map((r) => opt(r.repo, r.repo, repo)).join('') || '<option>未添加仓库</option>'}</select><div class="actions">${repo ? btn('sync', '同步') + btn('syncAll', '全部同步') + btn('removeRepo', '移除') : ''}${btn('addRepo', '＋ 添加仓库', '', 'primary')}</div></div>
  <div class="bar"><div class="row">${['PR', 'Issue', 'watched'].map((t) => btn('tab', t === 'watched' ? '关注' : t, t, t === tab ? 'on' : '')).join('')}</div><small>${current ? '同步于 ' + when(current.at) + ' · 各接口最近 50 条开放记录' : '公开仓库无需 Token'}</small></div>` +
    items
      .map((i) => {
        const r = s.reviews.find((r) => r.repo === repo && r.number === i.number && r.sha === i.sha)
        return `<div class="card"><div class="line">${tag('#' + i.number)}<strong><a target="_blank" rel="noreferrer" href="https://github.com/${repo}/${i.sha ? 'pull' : 'issues'}/${i.number}">${esc(i.title)} ↗</a></strong><small>${esc(i.author)}</small>${i.sha ? '' : tag(i.state === 'closed' ? '已关闭' : '开放') + tag((i.comments || 0) + ' 条评论') + btn('watch', i.watched ? '取消关注' : '关注 Issue', i.number)}</div>
    ${i.body ? '<details><summary>描述</summary><p class="pre">' + esc(i.body) + '</p></details>' : ''}
    <div class="actions">${btn('issueTodo', '转为待办', i.number)}${btn('issueJob', '派发任务', i.number)}${i.sha ? btn('review', 'D 评审 PR', i.number) : ''}</div>
    ${r ? `<p>${r.published ? '已发布' : '本地草稿'} · ${r.files} 个文件，跳过 ${r.skipped} 个 · 最多获取前 100 个文件</p><textarea rows="7" id="review-${i.number}" ${r.published ? 'readonly' : ''}>${esc(edits.get(repo + ':' + i.number + ':' + i.sha) ?? r.content)}</textarea>${r.published ? '' : btn('publish', '发布评论', i.number)}` : ''}</div>`
      })
      .join('') +
    (items.length ? '' : empty(repo ? '暂无开放的 ' + tab : '输入 owner/repo 同步仓库'))
  )
}
const policyNames = {
  run: '执行智能体任务',
  review: '将 PR 差异交给模型',
  comment: '发布 GitHub 评论',
  timer: '创建定时任务',
}
function metrics(m) {
  const stats = s.usage[m.id],
    backup = s.models.find((x) => x.id === m.fallback)
  const info = backup ? '<p>故障切换 → ' + esc(backup.name) + ' · ' + esc(backup.model) + '</p>' : ''
  if (!stats?.last) return info
  const last = stats.last
  return (
    info +
    `<p>累计 ${stats.calls} 次 · 成功 ${stats.success} 次 · ${stats.reported ? stats.tokens.toLocaleString() + ' tokens（' + stats.reported + ' 次上报）' : '未上报用量'}</p>
 <div class="row health">${tag(last.ok ? '连接成功' : last.http ? 'HTTP ' + last.http : '未完成', last.ok ? 'green' : 'warn')}<small>${when(last.at)} · ${last.first != null ? '首字 ' + last.first + ' ms · ' : ''}总计 ${last.elapsed} ms　${esc(last.hint)}</small></div>`
  )
}
function settings() {
  return (
    `<div class="settings"><h2>外观</h2><div class="card row">主题<div class="spacer"></div><select id="theme" aria-label="主题">${[
      ['system', '跟随系统'],
      ['light', '浅色'],
      ['dark', '深色'],
    ]
      .map(([v, l]) => opt(v, l, s.theme || 'system'))
      .join(
        '',
      )}</select></div><div class="bar"><h2>模型服务</h2>${btn('addModel', '＋ 添加模型', '', 'primary')}</div>` +
    (s.models
      .map(
        (m) =>
          `<div class="card"><div class="row"><strong>${esc(m.name)}</strong>${tag(m.model)}${s.active === m.id ? tag('默认', 'green') : ''}</div><p>${esc(m.url)} · ${esc(m.proxy)} · ${m.hasKey ? '已设置 Key' : '无 Key'}</p>${metrics(m)}<div class="actions">${btn('probe', '测试连接', m.id)}${s.active !== m.id ? btn('activate', '设为默认', m.id) : ''}${btn('editModel', '编辑', m.id)}${btn('removeModel', '删除', m.id, 'flat danger')}</div></div>`,
      )
      .join('') || '<div class="card">支持 OpenAI、Gemini、百炼和本地兼容接口。</div>') +
    `<h2>权限管理</h2><div class="card">${Object.entries(s.policies)
      .map(
        ([k, v]) =>
          `<div class="row">${policyNames[k]}<div class="spacer"></div><select aria-label="${policyNames[k]}" data-policy="${k}">${[
            ['ask', '每次询问'],
            ['allow', '自动允许'],
            ['deny', '禁止'],
          ]
            .map(([a, b]) => opt(a, b, v))
            .join('')}</select></div>`,
      )
      .join('')}</div>
    <h2>GitHub</h2><div class="card"><div class="row">${s.hasToken ? 'Token 已设置' : '未设置 Token'}<div class="spacer"></div>${btn('token', '设置 Token')}${s.hasToken ? btn('clearToken', '清除 Token') : ''}</div></div>
    <h2>智能体 CLI</h2><div class="card">${Object.entries(s.tools)
      .map(([name, path]) => `<div class="row">${name}<small>${esc(path) || '未安装'}</small></div>`)
      .join(
        '',
      )}<p>请在终端完成对应 CLI 的登录。检测到命令只表示文件存在。</p></div><p>Dawn Community · v0.8.0　凭据随数据保存在当前用户专属文件中，未加密。</p></div>`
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
    '<small>开发</small>' +
    nav('jobs') +
    nav('github') +
    '<div class="row sessions"><small>对话</small><div class="spacer"></div>' +
    btn('search', '搜索', '', 'flat') +
    btn('newThread', '＋ 新会话', '', 'flat') +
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
  $('footer').innerHTML = nav('settings') + '<div class="status"><i class="dot"></i>本地服务已连接</div>'
  $('header').innerHTML =
    '<strong>' +
    (page === 'chat' ? esc(s.threads.find((t) => t.id === thread).title) : names[page]) +
    '</strong><div class="spacer"></div>' +
    (page === 'chat'
      ? (thread === 'main'
          ? ''
          : btn('renameThread', '改名') + btn('deleteThread', '删除', '', 'flat danger')) +
        (s.models.length
          ? `<select id="models" aria-label="默认模型">${s.models.map((m) => opt(m.id, m.name + ' · ' + m.model, s.active)).join('')}</select>`
          : btn('addModel', '＋ 连接模型')) +
        (s.messages.some((m) => m.thread === thread) ? btn('clear', '清空', '', 'flat') : '')
      : '')
  $('article').innerHTML =
    '<div class="wrap">' + ({ chat, settings, github, jobs }[page] || list)() + '</div>'
  $('#bottom').innerHTML =
    page === 'chat'
      ? `<div class="compose"><input hidden type="file" multiple id="files"><div id="chips">${files.map((f, i) => btn('dropFile', esc(f.name) + ' ×', i, 'flat')).join('')}</div><textarea id="prompt" placeholder="给 D 发消息…"></textarea><div class="row">${btn('attach', '附件', '', 'flat')}${btn('fromPrompt', '＋ 新建待办', '', 'flat')}<div class="spacer"></div><small>Enter 发送 · Shift ↵ 换行</small>${s.busy ? btn('stop', '停止') : btn('send', icon('up') + '发送', '', 'primary')}</div></div>`
      : ''
  if ($('#prompt')) $('#prompt').value = draft
  $('article').scrollTop = scroll ? (page === 'chat' ? $('article').scrollHeight : 0) : old
}
function nav(k) {
  page = k
  render(true)
}
async function refresh(force = false) {
  const seq = ++lastFetch,
    next = await api(null, !force)
  if (!next || seq !== lastFetch) return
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
      $('#stream').textContent = s.partial || '正在生成…'
      if (near) a.scrollTop = a.scrollHeight
    }
    for (const j of s.jobs) if ($('#log-' + j.id)) $('#log-' + j.id).textContent = j.log
  }
}
function edit(list, r = {}) {
  if (list === 'timers')
    return modal(
      '新建定时任务',
      area('提醒内容或模型指令', r.text) +
        input('首次执行时间', 'at', local(r.next || Date.now() + 600000), 'datetime-local', 'required') +
        select('重复', 'repeat', { once: '只执行一次', daily: '每天', weekly: '每周' }, r.repeat) +
        '<label><input type="checkbox" name="ai"> 到点交给默认模型执行</label><small>结果发送到主会话。请保持社区版运行。</small>',
      (p) => act('schedule', { ...p, next: +new Date(p.at), ai: !!p.ai }),
    )
  modal(
    (r.id ? '编辑' : '新建') + (list === 'memory' ? '记忆' : '待办'),
    area('内容', r.text) +
      (list === 'todos'
        ? select(
            '优先级',
            'priority',
            { auto: '自动推荐', high: '优先', normal: '普通', low: '稍后' },
            r.priority || 'auto',
          ) + input('截止时间（可选）', 'at', local(r.due), 'datetime-local')
        : ''),
    async (p) => {
      await act(list, {
        id: r.id,
        text: p.text,
        priority: p.priority === 'auto' ? priority(p.text) : p.priority,
        due: +new Date(p.at) || 0,
      })
      toast('已保存')
    },
  )
}
const templates = {
  openai: ['OpenAI', 'responses', 'https://api.openai.com/v1', 'gpt-4.1-mini'],
  gemini: ['Gemini', 'gemini', 'https://generativelanguage.googleapis.com/v1beta', 'gemini-2.5-flash'],
  bailian: ['百炼', 'chat', 'https://dashscope.aliyuncs.com/compatible-mode/v1', 'qwen-plus'],
  deepseek: ['DeepSeek', 'chat', 'https://api.deepseek.com/v1', 'deepseek-chat'],
  studio: ['LM Studio', 'chat', 'http://127.0.0.1:1234/v1', ''],
  local: ['本地模型', 'chat', 'http://127.0.0.1:11434/v1', 'qwen3:8b'],
}
function model(m = {}) {
  modal(
    m.id ? '编辑模型' : '添加模型',
    (!m.id
      ? select('快速填入', 'preset', Object.fromEntries(Object.entries(templates).map(([k, v]) => [k, v[0]])))
      : '') +
      '<div class="row">' +
      input('服务名', 'name', m.name) +
      select(
        '协议',
        'type',
        { responses: 'OpenAI Responses', chat: 'Chat Completions', gemini: 'Gemini' },
        m.type,
      ) +
      '</div>' +
      input('API 地址', 'url', m.url, 'url', 'required') +
      input('模型 ID', 'model', m.model, 'text', 'required') +
      input(
        m.hasKey ? 'API Key · 同地址留空保留' : 'API Key（本地可留空）',
        'key',
        '',
        'password',
        'autocomplete="off"',
      ) +
      (m.hasKey ? '<label><input name="clear" type="checkbox"> 清除保存的 Key</label>' : '') +
      select(
        '网络',
        'mode',
        { direct: '直连', system: '跟随 macOS 系统代理', custom: '指定代理地址' },
        !m.proxy ? 'direct' : ['direct', 'system'].includes(m.proxy) ? m.proxy : 'custom',
      ) +
      input(
        '代理地址',
        'proxy',
        m.proxy?.includes('://') ? m.proxy : '',
        'text',
        'placeholder="http://127.0.0.1:7890"',
      ) +
      select(
        '对话与 AI 定时任务的备用模型',
        'fallback',
        {
          '': '关闭',
          ...Object.fromEntries(
            s.models
              .filter((x) => x.id !== m.id)
              .map((x) => [x.id, x.name + ' · ' + x.model + ' · ' + x.url]),
          ),
        },
        m.fallback,
      ) +
      '<small>启用后，首字前网络故障、超时、限流或服务异常时，会将本次完整请求（含记忆和附件）发送给备用模型一次。评审和连接检测不切换。</small>' +
      '<label id="usageOption"><input type="checkbox" name="usage" ' +
      (m.usage ? 'checked' : '') +
      '> 请求流式用量统计（需接口支持）</label>' +
      '<small>凭据存于本地用户专属文件，未加密。保存后设为默认模型。</small>',
    (p) => act('model', { ...p, id: m.id, proxy: p.mode === 'custom' ? p.proxy : p.mode }),
    '保存并使用',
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
    '派发智能体任务',
    select('智能体', 'agent', { codex: 'Codex', claude: 'Claude Code', gemini: 'Gemini CLI' }, j.agent) +
      input('本地 Git 仓库', 'repo', j.repo, 'text', 'required placeholder="/绝对路径/仓库"') +
      area('任务要求', j.text) +
      select(
        '关联待办',
        'todo',
        {
          '': '不关联',
          ...Object.fromEntries(s.todos.filter((t) => !t.done).map((t) => [t.id, t.text.slice(0, 42)])),
        },
        j.todo,
      ) +
      '<small>复制已提交版本执行。请仅选择可信仓库，副本不限制 CLI 在系统上的访问权限。验收只更新任务和待办状态。</small>',
    async (p) => {
      await act('run', p)
      nav('jobs')
    },
    '开始执行',
  )
}
let sending = false
async function send() {
  if (sending || s.busy || (!draft.trim() && !files.length)) return
  if (!s.active) return model()
  sending = true
  const text = draft.trim() ? draft : '请分析附件'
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
    case 'newThread':
    case 'renameThread':
      return modal(
        a === 'newThread' ? '新会话' : '修改标题',
        input(
          '标题',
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
      if (await confirmIt('删除这个会话和全部消息？')) {
        const id = thread
        await act(a, { id })
        drafts.delete(id)
        switchThread('main')
      }
      return
    case 'search':
      return search()
    case 'hit':
    case 'openThread':
      dialog.close()
      switchThread(msg?.thread || k)
      if (msg) {
        const node = $('#msg-' + msg.id)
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
    case 'send':
      return send()
    case 'stop':
      return act('stop')
    case 'clear':
      if (await confirmIt('清空当前会话的所有消息？待办和记忆保留。')) return act('clear', { thread })
      return
    case 'addModel':
      return model()
    case 'editModel':
      return model(s.models.find((m) => m.id === k))
    case 'removeModel':
      if (await confirmIt('删除模型及其凭据？')) return act(a, { id: k })
      return
    case 'activate':
    case 'accept':
    case 'cancel':
      return act(a, { id: k })
    case 'probe':
      try {
        return toast('连接成功 · ' + (await act('probe', { id: k })).answer.slice(0, 100))
      } catch (error) {
        await refresh(true)
        throw error
      }
    case 'pin':
      return act(a, { id: k })
    case 'parse':
      return modal(
        '自然语言定时任务',
        area('例如，每天上午9点 读书、每周一 14:30 周会、10分钟后 休息'),
        (p) => {
          const draft = plan(p.text)
          if (!draft) throw Error('请检查时间和提醒内容')
          edit('timers', draft)
        },
        '预览计划',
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
    case 'toggle':
      return act('toggle', { list: page, id: k })
    case 'remove':
      if (await confirmIt('确认删除这条记录？')) return act('delete', { list: page, id: k })
      return
    case 'newJob':
      return job()
    case 'revise':
      return modal(
        '继续修改',
        area('修改意见') + '<small>沿用原副本，变更相对于最初的提交展示。原仓库不变。</small>',
        async (p) => {
          await api({ op: a, id: k, ...p })
          await refresh(true)
        },
        '继续执行',
      )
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
        input('个人访问令牌', 'token', '', 'password', 'required') +
          '<small>使用细粒度令牌，按仓库授予读取或评审所需权限。</small>',
        (p) => act('githubToken', p),
      )
    case 'clearToken':
      return act('githubToken', { token: '' })
    case 'addRepo':
      return modal(
        '添加 GitHub 仓库',
        input('owner/repo', 'repo', '', 'text', 'required placeholder="owner/repo"'),
        async (p) => {
          await act('sync', p)
          repo = s.repos.find((r) => r.repo.toLowerCase() === p.repo.trim().toLowerCase())?.repo
          render(true)
        },
        '同步',
      )
    case 'watch':
      return act(a, ref)
    case 'removeRepo': {
      const target = repo
      if (await confirmIt('移除本地仓库记录、关注与评审草稿？GitHub 上的仓库保留。 ' + target))
        return act(a, { repo: target })
      return
    }
    case 'syncAll': {
      const { failed } = await api({ op: a })
      await refresh(true)
      return toast(failed.length ? '同步失败 · ' + failed.join(', ') : '全部同步完成')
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
      return toast('评审草稿已生成')
    case 'publish':
      await act('comment', {
        ...ref,
        reviewAt: s.reviews.find((r) => r.repo === repo && r.number === item.number && r.sha === item.sha)
          ?.at,
        text: $('#review-' + k).value,
      })
      return toast('已发布')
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
    if (el.id === 'files') {
      const picked = [...el.files],
        target = thread
      el.value = ''
      if (!picked.length) return
      if (picked.length + files.length > 4 || [...files, ...picked].reduce((n, f) => n + f.size, 0) > 6291456)
        throw Error('最多 4 个附件，合计 6 MB')
      const decoded = await Promise.all(
        picked.map(
          (f) =>
            new Promise((resolve, reject) => {
              const r = new FileReader()
              r.onload = () => resolve({ name: f.name, size: f.size, data: r.result.split(',')[1] })
              r.onerror = () => reject(Error('文件读取失败'))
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
    if (el.dataset.policy) await act('policy', { name: el.dataset.policy, mode: el.value })
    if (el.dataset.toggle) await act('toggle', { list: page, id: el.dataset.toggle })
    if (el.id === 'models') await act('activate', { id: el.value })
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
  if (dialog.open) return toast('请先完成当前操作')
  if (action === 'todos') return nav('todos')
  if (action === 'main') return switchThread('main')
  if (action === 'quick') {
    modal(
      '快速输入',
      area('内容') + select('保存到', 'target', { todos: '待我处理', chat: 'D 主会话' }, 'todos'),
      async (p) => {
        if (p.target === 'todos') {
          await act('todos', { text: p.text })
          nav('todos')
          toast('待办已保存')
        } else {
          if (!s.active) throw Error('请先连接模型')
          if (s.busy || sending) throw Error('正在生成，请稍后再试')
          switchThread('main')
          if (draft || files.length) throw Error('主会话已有未发送草稿，请先处理')
          draft = p.text
          dialog.close()
          await send()
        }
      },
      '确认',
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
  setTimeout(poll, s?.busy ? 180 : s?.jobs.some((j) => j.status === 'running') ? 650 : 2000)
}
poll()
