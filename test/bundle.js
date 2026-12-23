import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { existsSync, readFileSync, mkdtempSync, rmSync } from 'node:fs'
import assert from 'node:assert/strict'
const root = 'build/Dawn Community.app/Contents/Resources/'
const home = mkdtempSync(join(tmpdir(), 'dawn-community-bundle-'))
const runtime = existsSync(root + 'node') ? root + 'node' : readFileSync(root + 'runtime', 'utf8').trim()
const child = spawn(runtime, [root + 'server.js', '--desktop'], {
  env: { ...process.env, COMMUNITY_HOME: home },
  stdio: ['pipe', 'pipe', 'inherit'],
})
const exited = once(child, 'exit')
const timer = setTimeout(() => child.kill('SIGKILL'), 12000)
async function next() {
  const [data] = await Promise.race([once(child.stdout, 'data'), exited])
  assert.ok(Buffer.isBuffer(data), 'Desktop backend exited unexpectedly')
  return String(data).trim()
}
try {
  const url = new URL(await next())
  async function call(body) {
    const res = await fetch(url.origin + (body ? '/action' : '/state'), {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: 'Bearer ' + url.hash.slice(1) },
      body: body ? JSON.stringify(body) : undefined,
    })
    assert.equal(res.status, 200)
    return res.json()
  }
  assert.equal((await call()).threads[0].id, 'main')
  assert.equal((await fetch(url.origin + '/rich.js')).status, 200)
  await call({ op: 'policy', name: 'timer', mode: 'allow' })
  const notice = next()
  await call({ op: 'schedule', next: Date.now() + 500, repeat: 'once', text: 'private content' })
  child.stdin.write('wake\n')
  assert.equal(await notice, 'T')
  assert.equal((await call()).messages.length, 1)
  console.log('Desktop backend, local renderer and private notification channel OK')
} finally {
  child.stdin.end()
  await exited
  clearTimeout(timer)
  rmSync(home, { recursive: true, force: true })
}
