// Portable user data only. Credentials, policies, repository paths and CLI execution state stay local.
const format = 'dawn-community/1'
function valid(ok) {
  if (!ok) throw Error('无效的社区版备份')
}
function str(value, max = 2000) {
  valid(typeof value === 'string' && value.trim() && value.length <= max)
  return value
}
function choice(value, options) {
  valid(options.includes(value))
  return value
}
function time(value) {
  valid(Number.isSafeInteger(value) && value >= 0 && value < 8640000000000000)
  return value
}
function rows(list, convert) {
  valid(Array.isArray(list))
  const ids = new Set()
  return list.map((row) => {
    const id = row?.id
    valid(typeof id === 'string' && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id) && !ids.has(id))
    ids.add(id)
    return { id, ...convert(row) }
  })
}
export function backup(s) {
  const {
    threads,
    messages,
    todos,
    memory,
    timers,
    language = 'zh',
    theme = 'system',
    systemPrompt = '',
  } = s
  return {
    format,
    threads: threads.map(({ id, title, systemPrompt: sp }) => ({
      id,
      title,
      ...(sp ? { systemPrompt: sp } : {}),
    })),
    messages,
    todos,
    memory,
    timers,
    language,
    theme,
    ...(systemPrompt ? { systemPrompt } : {}),
  }
}
export function restore(b, s) {
  valid(b?.format === format && Array.isArray(b.threads) && b.threads[0]?.id === 'main')
  const threads = [
    {
      id: 'main',
      title: '主会话',
      ...(b.threads[0]?.systemPrompt ? { systemPrompt: str(b.threads[0].systemPrompt, 4000) } : {}),
    },
    ...rows(b.threads.slice(1), (r) => ({
      title: str(r.title, 60),
      ...(r.systemPrompt ? { systemPrompt: str(r.systemPrompt, 4000) } : {}),
    })),
  ]
  const threadIds = new Set(threads.map((t) => t.id))
  const messages = rows(b.messages, (r) => {
    valid(threadIds.has(r.thread))
    return {
      thread: r.thread,
      at: time(r.at),
      role: choice(r.role, ['event', 'assistant', 'user']),
      content: str(r.content, 9000000),
      ...(r.model ? { model: str(r.model, 300) } : {}),
      ...(r.attachments ? { attachments: r.attachments.map((name) => str(name, 1024)) } : {}),
      ...(r.job && s.jobs.some((j) => j.id === r.job) ? { job: r.job } : {}),
    }
  })
  const todos = rows(b.todos, (r) => ({
    text: str(r.text),
    at: time(r.at),
    due: time(r.due ?? 0),
    priority: choice(r.priority ?? 'normal', ['high', 'normal', 'low']),
    done: r.done === true,
    enabled: true,
  }))
  const memory = rows(b.memory, (r) => ({
    text: str(r.text),
    at: time(r.at),
    pinned: r.pinned === true,
    enabled: r.enabled === true,
  }))
  const timers = rows(b.timers, (r) => ({
    text: str(r.text),
    next: time(r.next),
    last: time(r.last ?? 0),
    repeat: choice(r.repeat, ['once', 'daily', 'weekdays', 'weekly', 'monthly']),
    ai: r.ai === true,
    enabled: false,
    status: r.next ? '已暂停' : '已结束',
  }))
  return {
    threads,
    messages,
    todos,
    memory,
    timers,
    language: choice(b.language, ['zh', 'en']),
    theme: choice(b.theme, ['system', 'dark', 'light']),
    ...(b.systemPrompt ? { systemPrompt: str(b.systemPrompt, 4000) } : { systemPrompt: '' }),
    onboarded: true,
  }
}
