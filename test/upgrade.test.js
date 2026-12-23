import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { engine } from '../engine.js'
function temp(t) {
  const dir = mkdtempSync(join(tmpdir(), 'dc-upgrade-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}
function legacy(messages) {
  return {
    messages,
    jobs: [],
    models: [],
    timers: [],
    todos: [],
    memory: [],
    repos: [],
    reviews: [],
    token: '',
    policies: { timer: 'ask' },
  }
}
test('failed migration rolls back and corrected legacy input imports exactly once', (t) => {
  const home = temp(t),
    path = join(home, 'community.json')
  const m = { id: crypto.randomUUID(), role: 'user', content: 'old', at: 1 }
  const invalid = JSON.stringify(legacy([m, m]))
  writeFileSync(path, invalid)
  assert.throws(() => engine(home), /UNIQUE/)
  assert.equal(readFileSync(path, 'utf8'), invalid)
  const db = new DatabaseSync(join(home, 'community.sqlite'))
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, 0)
  db.close()
  writeFileSync(path, JSON.stringify(legacy([m])))
  for (let n = 0; n < 2; n++) assert.deepEqual(engine(home).state().messages, [{ ...m, thread: 'main' }])
})
test('indexed search, short queries, equal-time pagination and thread clear', async (t) => {
  const home = temp(t)
  const messages = Array.from({ length: 5000 }, (_, i) => ({
    id: crypto.randomUUID(),
    at: 1,
    role: 'user',
    content: '样例文本'.repeat(100) + (i ? '' : 'needle 会议'),
  }))
  writeFileSync(join(home, 'community.json'), JSON.stringify(legacy(messages)))
  const app = engine(home),
    page = app.state('main')
  assert.equal(page.messages.length, 50)
  const size = Buffer.byteLength(JSON.stringify(page))
  console.log('5000 messages, first page bytes', size)
  assert.ok(size < 100000)
  const prev = await app.action({ op: 'history', thread: 'main', before: page.older })
  assert.equal(prev.messages.at(-1).id, messages[4949].id)
  for (const term of ['NEEDLE', '会议'])
    assert.equal((await app.action({ op: 'search', term }))[0].id, messages[0].id)
  assert.equal(
    (await app.action({ op: 'history', thread: 'main', anchor: messages[0].id })).messages.length,
    1,
  )
  await app.action({ op: 'clear' })
  assert.deepEqual(await app.action({ op: 'search', term: 'needle' }), [])
})
import { redact } from '../credentials.js'
test('denied Keychain migration keeps original; successful migration removes credentials from disk', async (t) => {
  const home = temp(t),
    p = join(home, 'community.json')
  const input = {
    ...legacy([]),
    token: 'private-token-124',
    models: [{ id: crypto.randomUUID(), key: 'private-key-421' }],
  }
  writeFileSync(p, JSON.stringify(input))
  const values = new Map()
  let deny = true
  const vault = (op, id, value) => {
    if (deny && op === 'write') throw Error('denied')
    if (op === 'write') values.set(id, value)
    if (op === 'delete') values.delete(id)
    return values.get(id)
  }
  assert.throws(() => engine(home, { vault }), /denied/)
  assert.equal(JSON.parse(readFileSync(p)).token, input.token)
  deny = false
  engine(home, { vault })
  const app = engine(home, { vault })
  assert.ok(app.state().models[0].hasKey && app.state().hasToken)
  for (const file of [p, join(home, 'community.sqlite')])
    assert.doesNotMatch(readFileSync(file, 'utf8'), /private-token|private-key/)
  deny = true
  await assert.rejects(app.action({ op: 'githubToken', token: '' }), /denied/)
  assert.ok(app.state().hasToken)
  assert.doesNotMatch(redact('Authorization: Bearer private-key-421 password=123'), /private|123/)
})
import { priority, plan } from '../web/planner.js'
test('invalid clock values and missing reminder text are rejected', () => {
  const now = +new Date(2026, 0, 1, 8, 0, 1)
  for (const input of ['明天上午9点60分 例会', '每天9点半', '明天下午2点30分', '明天 12:01'])
    assert.equal(plan(input, now), undefined, input)
  assert.equal(plan('10分钟后 喝水', now).next, now + 600000)
  assert.equal(priority('不紧急，稍后再看'), 'low')
})
test('interrupted local run recovers once; ambiguous AI run waits for explicit retry', async (t) => {
  const home = temp(t)
  const data = legacy([])
  for (const ai of [false, true])
    data.timers.push({
      id: crypto.randomUUID(),
      text: 'r',
      ai,
      status: '运行中',
      last: 10,
      next: 0,
      enabled: false,
      repeat: 'once',
    })
  writeFileSync(join(home, 'community.json'), JSON.stringify(data))
  const app = engine(home)
  await Promise.all([app.tick(), app.tick()])
  const other = engine(home)
  await other.tick()
  const s = other.state()
  assert.equal(s.messages.length, 2)
  assert.equal(s.timers[0].history[0].status, 'done')
  const timer = s.timers[1]
  assert.equal(timer.history[0].retryable, true)
  const request = { op: 'retryTimer', id: timer.id, run: timer.history[0].id }
  await assert.rejects(other.action(request), (e) => !!e.ticket)
  await other.action({ op: 'policy', name: 'timer', mode: 'allow' })
  await other.action(request)
  await assert.rejects(other.action(request))
  assert.equal(timer.history[0].status, 'failed')
})
test('daily rotation, cleanup safety copy, preview and local undo after restart', async (t) => {
  const home = temp(t)
  let time = Date.now()
  const rows = [time - 180 * 86400000, time].map((at) => ({
    id: crypto.randomUUID(),
    role: 'user',
    content: 'history',
    at,
  }))
  writeFileSync(join(home, 'community.json'), JSON.stringify(legacy(rows)))
  const app = engine(home, { now: () => time })
  await app.action({ op: 'autoBackup', enabled: true })
  for (let i = 0; i < 9; i++) {
    time += 86400000
    await app.tick()
  }
  const info = await app.action({ op: 'storage' })
  assert.equal(info.copies.length, 7)
  assert.ok(info.backups > 0 && info.dbBytes > 0)
  const preview = await app.action({ op: 'cleanupPreview', days: 30 })
  assert.equal(preview.count, 1)
  await app.action({ op: 'cleanup', days: 30, ...preview, version: app.state().version })
  assert.equal(app.state().messages.length, 1)
  const reopened = engine(home)
  const name = 'before-cleanup.json'
  assert.equal((await reopened.action({ op: 'preview', name })).messages, 2)
  assert.equal(reopened.state().messages.length, 1)
  await reopened.action({ op: 'restore', name })
  assert.equal(reopened.state().messages.length, 2)
  await assert.rejects(reopened.action({ op: 'removeBackup', name: 'community.sqlite' }))
  await reopened.action({ op: 'removeBackup', name })
  assert.ok(!reopened.state().messages.some((m) => m.content.includes('secret')))
  assert.equal(
    (await reopened.action({ op: 'storage' })).copies.some((f) => f.name === name),
    false,
  )
})
