export const canonical = (s) => s.normalize('NFKC').trim().toLowerCase().replace(/\s+/gu, ' ')
function tokens(s) {
  const out = new Set()
  for (const word of canonical(s).match(/[\p{Script=Han}]+|[\p{L}\d]+/gu) || []) {
    if (!/\p{Script=Han}/u.test(word) || word.length < 2) out.add(word)
    else for (let i = 1; i < word.length; i++) out.add(word.slice(i - 1, i + 1))
  }
  return out
}
export function recall(memory, input) {
  const query = tokens(input)
  return memory
    .filter((m) => m.enabled)
    .map((m) => {
      let score = 0
      for (const t of tokens(m.text)) if (query.has(t)) score++
      return { m, score }
    })
    .sort((a, b) => Number(!!b.m.pinned) - Number(!!a.m.pinned) || b.score - a.score || b.m.at - a.m.at)
    .slice(0, 30)
    .map(({ m }) => m.text)
    .join('\n')
    .slice(0, 6000)
}
export function priority(text) {
  if (/不紧急|不优先|不着急|\bnot urgent\b/i.test(text)) return 'low'
  return /紧急|优先|尽快|\b(urgent|asap)\b/i.test(text)
    ? 'high'
    : /不急|有空|\blater\b/i.test(text)
      ? 'low'
      : 'normal'
}
export function ranked(rows, now = Date.now()) {
  const end = new Date(now).setHours(24, 0, 0, 0)
  const rank = (r) =>
    r.done
      ? 9
      : r.due && r.due < now
        ? 0
        : r.due && r.due < end
          ? 1
          : r.priority === 'high'
            ? 2
            : r.priority === 'low'
              ? 4
              : 3
  return [...rows].sort((a, b) => rank(a) - rank(b) || (a.due || Infinity) - (b.due || Infinity))
}
export function plan(value, now = Date.now()) {
  const s = value.trim()
  const relative = s.match(/^(?:in\s+)?(\d+)\s*(分钟后|小时后|minutes?\b|hours?\b)\s*(.+)$/i)
  if (relative && +relative[1] > 0 && +relative[1] <= 10000) {
    const at = now + Number(relative[1]) * 60000 * (/小时|hour/i.test(relative[2]) ? 60 : 1)
    return { next: at, repeat: 'once', text: relative[3].trim() }
  }
  const m = s.match(
    /^(今天|明天|后天|每天|每个?工作日|工作日|每月\s*\d{1,2}\s*[日号]|每周[一二三四五六日天]|today|tomorrow|daily|every\s+weekday|weekdays?|monthly\s+\d{1,2}|every (?:mon|tues|wednes|thurs|fri|satur|sun)day)\s*(?:at\s*)?(上午|下午|早上|晚上|中午)?\s*(\d{1,2})(?:[:：](\d{2})|点(?:(半)|(\d{1,2})分?)?)(?![半分\d])\s*[,，]?\s*([^，,\s].*)$/i,
  )
  if (!m || !m[7].trim()) return
  const day = m[1].toLowerCase()
  let hour = Number(m[3])
  const minute = Number(m[4] || (m[5] ? 30 : m[6] || 0))
  if (hour > 23 || minute > 59 || (m[2] && (!hour || hour > 12))) return
  if (m[2]) hour = (hour % 12) + (/下午|晚上|中午/.test(m[2]) ? 12 : 0)
  const d = new Date(now)
  const isMonthly = /^(每月|monthly)/.test(day)
  const isWeekdays = /^(每个?工作日|工作日|every\s+weekday|weekdays?$)/.test(day)
  const weekly = /^(每周|every (?:mon|tues|wednes|thurs|fri|satur|sun)day)/.test(day)
  const repeat = isMonthly
    ? 'monthly'
    : isWeekdays
      ? 'weekdays'
      : weekly
        ? 'weekly'
        : /每天|daily/.test(day)
          ? 'daily'
          : 'once'
  if (isMonthly) {
    const dom = Number(day.match(/\d{1,2}/)[0])
    if (dom < 1 || dom > 31) return
    const y = d.getFullYear(),
      mo = d.getMonth()
    const maxDay = new Date(y, mo + 1, 0).getDate()
    d.setFullYear(y, mo, Math.min(dom, maxDay))
    d.setHours(hour, minute, 0, 0)
    if (+d <= now) {
      const nextMax = new Date(y, mo + 2, 0).getDate()
      d.setFullYear(y, mo + 1, Math.min(dom, nextMax))
      d.setHours(hour, minute, 0, 0)
    }
  } else {
    const weekday = day.startsWith('每周')
      ? '日一二三四五六天'.indexOf(day[2]) % 7
      : ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].indexOf(day.slice(6, 9))
    d.setDate(
      d.getDate() +
        (weekly ? (weekday - d.getDay() + 7) % 7 : day === '后天' ? 2 : /明天|tomorrow/.test(day) ? 1 : 0),
    )
    d.setHours(hour, minute, 0, 0)
    if (isWeekdays) {
      while (+d <= now || d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1)
    } else if (+d <= now && repeat !== 'once') {
      d.setDate(d.getDate() + (weekly ? 7 : 1))
    }
  }
  if (d.getHours() !== hour || +d <= now) return
  return { repeat, next: +d, text: m[7].trim() }
}
export function suggestMemory(input) {
  const text = String(input || '').trim()
  if (text.length < 4 || text.length > 400 || text.includes('\n')) return ''
  const zh = text.match(
    /^(?:请记住|记住|备忘|以后|今后|默认|我(?:偏好|习惯|喜欢|常用|主要用|是做|负责|的名字是)|我们(?:项目|团队)(?:使用|采用|约定))\s*[：:,，]?\s*(.+)$/,
  )
  if (zh) {
    const body = /^(?:请记住|记住|备忘)\s*[：:,，]?\s*/.test(text) ? zh[1].trim() : text
    return body.length >= 4 && body.length <= 240 ? body : ''
  }
  const en = text.match(
    /^(?:please\s+remember(?:\s+that)?|remember(?:\s+that)?|from\s+now\s+on,?|always\s+use|i\s+prefer|our\s+(?:project|team)\s+uses|my\s+name\s+is)\s*[:,-]?\s*(.+)$/i,
  )
  if (en) {
    const body = /^(?:please\s+)?remember(?:\s+that)?\s*[:,-]?\s*/i.test(text) ? en[1].trim() : text
    return body.length >= 4 && body.length <= 240 ? body : ''
  }
  return ''
}
