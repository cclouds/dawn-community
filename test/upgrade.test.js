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
