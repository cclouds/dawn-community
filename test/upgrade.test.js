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
