import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createServer } from 'node:http'
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'
import { engine as openEngine, nextTime } from '../engine.js'
const store = new Map()
function vault(op, id, input) {
  if (op === 'write') store.set(id, input)
  if (op === 'delete') store.delete(id)
  return store.get(id)
}
const engine = (home, options) => openEngine(home, { ...options, vault })
import { proxy, endpoint, generate } from '../network.js'
function temp(t) {
  const dir = mkdtempSync(join(tmpdir(), 'community-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}
async function serve(t, handle) {
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const part of req) body += part
    handle(req, res, body && JSON.parse(body))
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  t.after(() => server.close())
  return 'http://127.0.0.1:' + server.address().port
}
async function approved(app, p) {
  let ticket
  await assert.rejects(app.action(p), (e) => !!(ticket = e.ticket))
  await assert.rejects(app.action({ ...p, text: 'tamper', ticket }), (e) => !!e.ticket)
  await assert.rejects(app.action(p), (e) => !!(ticket = e.ticket))
  return app.action({ ...p, ticket })
}
const model = { op: 'model', type: 'chat', name: 'test', model: 'tiny', proxy: 'direct', key: 'fake-secret' }
test('streaming protocols, errors and proxy modes', async (t) => {
  const url = await serve(t, (req, res, body) => {
    if (req.url.startsWith('/bad')) {
      res.writeHead(403).end('denied')
      return
    }
    const token = req.url.startsWith('/models/')
      ? { candidates: [{ content: { parts: [{ text: '成' }] } }] }
      : req.url === '/responses'
        ? { type: 'response.output_text.delta', delta: '成' }
        : { choices: [{ delta: { content: '成' } }] }
    res.write('data: ' + JSON.stringify(token) + '\n\n')
    res.end('data: ' + JSON.stringify(token) + '\n\n')
  })
  for (const type of ['gemini', 'responses', 'chat']) {
    const chunks = []
    assert.equal(
      await generate({ ...model, url, type }, 'abc', [{ role: 'user', content: 'Hi' }], (c) =>
        chunks.push(c),
      ),
      '成成',
    )
    assert.equal(chunks.length, 2)
  }
  if (existsSync('build/transport')) {
    assert.equal(await generate({ ...model, url, proxy: 'system' }, '', []), '成成')
    const p = await serve(t, (req, res) => {
      assert.equal(req.url, 'http://example.invalid/chat/completions')
      res.end('data: {"choices":[{"delta":{"content":"proxy"}}]}\n\n')
    })
    assert.equal(await generate({ ...model, url: 'http://example.invalid', proxy: p }, '', []), 'proxy')
  }
  await assert.rejects(generate({ ...model, url: url + '/bad' }, '', []), /403/)
  assert.throws(() => proxy('http://host:99999'))
  assert.throws(() => endpoint('http://not-local.dev'))
})
test('memory and credentials, model switch and restore, missed repeat fires once', async (t) => {
  const home = temp(t)
  let time = Date.now(),
    seen
  const url = await serve(t, (req, res, b) => {
    seen = b.messages
    res.end('data: {"choices":[{"delta":{"content":"received"}}]}\n\n')
  })
  const app = engine(home, { now: () => time })
  await app.action({ ...model, url })
  await app.action({ op: 'memory', text: 'remember this' })
  await app.action({ op: 'chat', text: 'question' })
  assert.match(seen[0].content, /remember this/)
  assert.ok(!JSON.stringify(app.state()).includes('fake-secret'))
  await app.action({ op: 'toggle', list: 'memory', id: app.state().memory[0].id })
  await approved(app, { op: 'schedule', next: time + 100, repeat: 'daily', text: 'reminder', ai: true })
  time += 4 * 86400000
  const reopened = engine(home, { now: () => time })
  await reopened.tick()
  await reopened.tick()
  assert.equal(reopened.state().messages.length, 3)
  assert.ok(reopened.state().timers[0].next > time)
  assert.equal(seen.length, 1)
  const key = app.state().active
  await reopened.action({ ...model, url, model: 'other' })
  await reopened.action({ op: 'activate', id: key })
  assert.equal(engine(home).state().active, key)
  await reopened.action({ ...model, id: key, url: url + '/other', key: '' })
  assert.equal(reopened.state().models[0].hasKey, false)
})
test('GitHub head check prevents stale write, published comment does not approve', async (t) => {
  let sha = 'one',
    writes = 0
  const url = await serve(t, (req, res, body) => {
    const item = { number: 123, title: 'change', head: { sha }, state: 'open' }
    if (req.method === 'POST' && req.url.endsWith('reviews')) {
      assert.equal(body.event, 'COMMENT')
      writes++
      return res.end('{}')
    }
    if (req.url.includes('completions'))
      return res.end('data: {"choices":[{"delta":{"content":"draft"}}]}\n\n')
    res.end(
      JSON.stringify(
        req.url.includes('?')
          ? req.url.includes('issues')
            ? []
            : req.url.includes('files')
              ? [{ filename: 'file', patch: '+line' }]
              : [item]
          : item,
      ),
    )
  })
  const app = engine(temp(t), { ghBase: url })
  await app.action({ ...model, url })
  await app.action({ op: 'githubToken', token: 'test' })
  const pr = { repo: 'a/b', number: 123, sha }
  await app.action({ ...pr, op: 'sync' })
  await approved(app, { ...pr, op: 'review', modelId: app.state().active })
  assert.equal(app.state().reviews[0].content, 'draft')
  const comment = { ...pr, op: 'comment', reviewAt: app.state().reviews[0].at, text: 'feedback' }
  sha = 'two'
  await assert.rejects(approved(app, comment), /更新/)
  assert.equal(writes, 0)
  sha = 'one'
  await approved(app, comment)
  await assert.rejects(approved(app, comment), /草稿已变化/)
  assert.equal(writes, 1)
})
test('CLI dispatch, isolated diff, acceptance, cancellation and policy denial', async (t) => {
  const home = temp(t),
    repo = temp(t)
  const git = (...args) => execFileSync('git', args, { cwd: repo })
  git('init', '-q')
  writeFileSync(join(repo, 'example'), 'original')
  git('add', 'example')
  git('-c', 'user.name=test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'seed')
  const prev = process.env.PATH
  process.env.PATH = home + ':' + prev
  t.after(() => (process.env.PATH = prev))
  const app = engine(home)
  await app.action({ op: 'todos', text: 'work' })
  const todo = app.state().todos[0].id
  for (const agent of ['codex', 'gemini', 'claude']) {
    writeFileSync(join(home, agent), '#!/bin/sh\necho changed >example\necho finished\n', { mode: 0o700 })
    await approved(app, { op: 'run', repo, agent, text: 'test', todo })
    for (let i = 0; i < 100 && app.state().jobs[0].status === 'running'; i++) await sleep(40)
    const job = app.state().jobs[0]
    assert.equal(job.status, 'review', job.log)
    assert.match(job.diff, /\+changed/)
    assert.equal(readFileSync(join(repo, 'example'), 'utf8'), 'original')
    const copy = job.dir
    writeFileSync(join(home, agent), '#!/bin/sh\necho again >>example\necho updated\n', { mode: 0o700 })
    await approved(app, { op: 'revise', id: job.id, text: 'add one' })
    for (let i = 0; i < 100 && job.status === 'running'; i++) await sleep(40)
    assert.equal(job.dir, copy)
    assert.equal(job.rounds[0].result, 'finished')
    assert.match(job.diff, /\+changed\n\+again/)
    assert.equal(readFileSync(join(repo, 'example'), 'utf8'), 'original')
    await app.action({ op: 'accept', id: job.id })
    assert.ok(app.state().todos[0].done)
  }
  const p = { op: 'run', repo, agent: 'codex', text: 'work' }
  await app.action({ op: 'policy', name: 'run', mode: 'deny' })
  await assert.rejects(app.action(p), /禁止/)
  await app.action({ op: 'policy', name: 'run', mode: 'allow' })
  const { id } = await app.action(p)
  await app.action({ op: 'cancel', id })
  for (let i = 0; i < 100 && app.state().jobs[0].status === 'running'; i++) await sleep(40)
  assert.equal(app.state().jobs[0].status, 'cancelled')
})

test('thread boundaries, transient documents and multimodal provider formats', async (t) => {
  const home = temp(t)
  let request
  const url = await serve(t, (req, res, body) => {
    request = body
    res.end('data: {"choices":[{"delta":{"content":"ack"}}]}\n\n')
  })
  const app = engine(home)
  await app.action({ ...model, url })
  await app.action({ op: 'chat', text: 'main only' })
  const image = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='
  const files = [
    { name: 'pixel.png', data: image },
    { name: 'note.md', data: Buffer.from('transient-data').toString('base64') },
  ]
  for (const type of ['chat', 'responses', 'gemini']) {
    await app.action({ ...model, url, type })
    const { id: thread } = await app.action({ op: 'newThread', title: type })
    await app.action({ op: 'chat', thread, text: 'local', files })
    const raw = JSON.stringify(request)
    assert.ok(raw.includes('transient-data') && raw.includes(image) && !raw.includes('main only'))
    assert.ok(raw.includes({ chat: 'image_url', responses: 'input_image', gemini: 'inlineData' }[type]))
    await app.action({ op: 'chat', thread, text: 'next' })
    assert.ok(!JSON.stringify(request).includes(image))
    await app.action({ op: 'clear', thread })
    await app.action({ op: 'deleteThread', id: thread })
  }
  await assert.rejects(
    app.action({ op: 'chat', text: 'x', files: [{ name: 'junk.exe', data: 'aGk=' }] }),
    /UTF-8/,
  )
  const state = engine(home).state()
  assert.equal(state.messages.length, 2)
  assert.equal(state.threads.length, 1)
})

test('fallback only before output, separate diagnostics and reported usage', async (t) => {
  const home = temp(t),
    app = engine(home)
  let status = 503,
    count = 0
  const url = await serve(t, (req, res, b) => {
    if (b.model === 'primary') {
      if (status === 200)
        return res.end('data: {"choices":[{"delta":{"content":"partial"}}]}\n\ndata: {"error":true}\n\n')
      return res.writeHead(status).end('{"error":{"message":"fake-secret"}}')
    }
    count++
    assert.equal(b.stream_options.include_usage, true)
    res.end(
      'data: {"choices":[{"delta":{"content":"recovered"}}]}\n\ndata: {"usage":{"total_tokens":32}}\n\n',
    )
  })
  await app.action({ ...model, url, usage: true })
  const backup = app.state().active
  await app.action({ ...model, url, model: 'primary', fallback: backup })
  const primary = app.state().active
  for (status of [503, 429, 401, 200]) await app.action({ op: 'chat', text: 'test' })
  assert.equal(count, 2)
  assert.equal(app.state().active, primary)
  assert.match(app.state().messages[1].model, /备用/)
  await assert.rejects(app.action({ op: 'probe', id: primary }))
  status = 503
  await assert.rejects(app.action({ op: 'probe', id: primary }), /503/)
  assert.equal(count, 2)
  assert.ok(!JSON.stringify(app.state()).includes('fake-secret'))
  const stats = engine(home).state().usage
  assert.equal(stats[primary].last.http, 503)
  assert.equal(stats[backup].tokens, 64)
  await app.action({ op: 'removeModel', id: backup })
  assert.equal(app.state().models[0].fallback, '')
})

test('desktop alerts use status codes and do not repeat after restart', async (t) => {
  const home = temp(t),
    alerts = []
  let time = Date.now()
  const open = () => engine(home, { now: () => time, notify: (code) => alerts.push(code) })
  const app = open()
  await app.action({ op: 'policy', name: 'timer', mode: 'allow' })
  await app.action({ op: 'schedule', text: 'private reminder', next: time + 100, repeat: 'once' })
  time += 200
  await app.tick()
  await open().tick()
  assert.deepEqual(alerts, ['T'])
  assert.equal(open().state().messages[0].thread, 'main')
})
test('watched issues survive paging, closure and partial sync failure', async (t) => {
  let closed = false
  const ghBase = await serve(t, (req, res) => {
    if (closed && req.url.includes('/a/b/')) {
      res.writeHead(503)
      return res.end('{}')
    }
    const issue = { number: 9, title: 'Test', state: closed ? 'closed' : 'open' }
    res.end(
      JSON.stringify(req.url.endsWith('/9') ? issue : !closed && req.url.includes('issues') ? [issue] : []),
    )
  })
  const app = engine(temp(t), { ghBase })
  const repo = 'test/issues'
  for (const name of [repo, 'a/b']) await app.action({ op: 'sync', repo: name })
  await app.action({ op: 'watch', repo, number: 9 })
  closed = true
  const n = app.state().messages.length
  for (let i = 0; i < 2; i++) assert.deepEqual((await app.action({ op: 'syncAll' })).failed, ['a/b'])
  assert.equal(app.state().messages.length, n + 1)
  assert.equal(app.state().repos[1].items[0].state, 'closed')
  await app.action({ op: 'removeRepo', repo })
  assert.equal(app.state().repos.length, 1)
})
import { plan, ranked, recall } from '../web/planner.js'
test('recall, deduplication, priority and local calendar previews', async (t) => {
  const app = engine(temp(t))
  await app.action({ op: 'memory', text: 'Coffee 北京' })
  await assert.rejects(app.action({ op: 'memory', text: 'coffee  北京' }))
  await app.action({ op: 'memory', text: 'other' })
  const memory = app.state().memory
  assert.equal(recall(memory, '北京天气'), 'Coffee 北京\nother')
  await app.action({ op: 'pin', id: memory[0].id })
  assert.equal(recall(memory, '北京天气'), 'other\nCoffee 北京')
  for (const text of ['尽快处理', 'normal']) await app.action({ op: 'todos', text })
  assert.equal(ranked(app.state().todos)[0].priority, 'high')
  const d = new Date(2026, 5, 1, 10)
  assert.equal(plan('每周一上午9点半 开会', +d).next, +new Date(2026, 5, 8, 9, 30))
  assert.equal(plan('daily 15:30 walk', +d).repeat, 'daily')
  assert.equal(plan('明天下午2点 提醒', +d).next, +new Date(2026, 5, 2, 14))
  assert.equal(plan('今天 24:00 无效', +d), undefined)
  assert.equal(plan('10分钟后 喝水', +d).next, +d + 600000)
})
test('portable restore validates before writing, keeps credentials and pauses timers', async (t) => {
  const home = temp(t),
    app = engine(home)
  await app.action({ op: 'githubToken', token: 'secret-token' })
  await app.action({ ...model, url: 'http://127.0.0.1:1234/v1' })
  await app.action({ op: 'memory', text: 'saved' })
  await approved(app, { op: 'schedule', text: 'test', repeat: 'daily', next: Date.now() + 30000 })
  const b = JSON.parse(JSON.stringify(await app.action({ op: 'backup' })))
  assert.doesNotMatch(JSON.stringify(b), /secret|token|localhost|127.0.0.1/)
  await app.action({ op: 'memory', text: 'later' })
  await assert.rejects(app.action({ op: 'restore', backup: { ...b, memory: [{ id: '<bad>' }] } }))
  assert.equal(app.state().memory.length, 2)
  await app.action({
    op: 'restore',
    backup: { ...b, token: 'bad', models: [], policies: { timer: 'allow' } },
  })
  const reopened = engine(home),
    s = reopened.state()
  assert.equal(s.memory.length, 1)
  assert.equal(s.models[0].hasKey, true)
  assert.equal(s.timers[0].enabled, false)
  assert.ok(s.hasToken)
  assert.equal(JSON.parse(readFileSync(join(home, 'before-restore.json'))).memory.length, 2)
  await assert.rejects(
    reopened.action({ op: 'toggle', list: 'timers', id: s.timers[0].id }),
    (e) => !!e.ticket,
  )
})
test('timer retries transient failures once after a minute across restart', async (t) => {
  const home = temp(t)
  let at = 100,
    requests = 0
  const url = await serve(t, (req, res) => {
    if (++requests === 1) {
      res.writeHead(503)
      return res.end('{}')
    }
    res.end('data: {"choices":[{"delta":{"content":"complete"}}]}\n\n')
  })
  const app = engine(home, { now: () => at })
  await app.action({ ...model, url })
  await approved(app, { op: 'schedule', next: 101, repeat: 'once', ai: true, text: 'test' })
  at = 101
  await app.tick()
  assert.equal(app.state().timers[0].retryAt, 60101)
  const other = engine(home, { now: () => at })
  await other.tick()
  assert.equal(requests, 1)
  at = 60101
  await Promise.all([other.tick(), other.tick()])
  assert.equal(requests, 2)
  assert.deepEqual(
    other.state().timers[0].history.map((h) => h.status),
    ['done', 'failed'],
  )
  assert.equal(other.state().messages.length, 1)
})
test('job branch selection, queue limit, patch export, safe branch import and disk cleanup', async (t) => {
  const home = temp(t),
    repo = join(home, 'repo')
  mkdirSync(repo)
  const git = (...args) =>
    execFileSync('git', args, {
      cwd: repo,
      encoding: 'utf8',
      env: { ...process.env, GIT_AUTHOR_NAME: 'T', GIT_AUTHOR_EMAIL: 't@local', GIT_COMMITTER_NAME: 'T', GIT_COMMITTER_EMAIL: 't@local' },
    })
  git('init', '-q')
  writeFileSync(join(repo, 'a.txt'), 'main-v1\n')
  git('add', '.')
  git('commit', '-qm', 'init')
  const mainBranch = git('rev-parse', '--abbrev-ref', 'HEAD').trim()
  git('checkout', '-qb', 'feat-demo')
  writeFileSync(join(repo, 'a.txt'), 'feat-v1\n')
  git('add', '.')
  git('commit', '-qm', 'feat')
  git('checkout', '-q', mainBranch)
  const bin = join(home, 'bin')
  mkdirSync(bin)
  writeFileSync(
    join(bin, 'codex'),
    '#!/bin/sh\nsleep 0.3\necho patched >> a.txt\necho new-file > extra.txt\necho ok\n',
    { mode: 0o700 },
  )
  const oldPath = process.env.PATH
  process.env.PATH = bin + ':' + oldPath
  t.after(() => {
    process.env.PATH = oldPath
  })
  const app = engine(home, { maxJobs: 1 })
  await assert.rejects(
    approved(app, { op: 'run', agent: 'codex', repo, branch: 'missing-branch', text: 'check' }),
    /原仓库中不存在指定分支/,
  )
  const first = await approved(app, { op: 'run', agent: 'codex', repo, branch: 'feat-demo', text: 'update feat' })
  const second = await approved(app, { op: 'run', agent: 'codex', repo, text: 'queued job' })
  assert.equal(second.queued, true)
  const third = await approved(app, { op: 'run', agent: 'codex', repo, text: 'cancel queued' })
  assert.equal(third.queued, true)
  await app.action({ op: 'cancel', id: third.id })
  assert.equal(app.state().jobs.find((j) => j.id === third.id).status, 'cancelled')
  const deadline = Date.now() + 8000
  while (Date.now() < deadline) {
    const j1 = app.state().jobs.find((j) => j.id === first.id)
    const j2 = app.state().jobs.find((j) => j.id === second.id)
    if (j1.status === 'review' && j2.status === 'review') break
    await new Promise((r) => setTimeout(r, 100))
  }
  const j1 = app.state().jobs.find((j) => j.id === first.id)
  assert.equal(j1.status, 'review')
  assert.equal(j1.branch, 'feat-demo')
  const patch = await app.action({ op: 'exportPatch', id: first.id })
  assert.match(patch.patch, /feat-v1/)
  assert.match(patch.patch, /extra\.txt/)
  assert.match(patch.command, /git -C .* apply/)
  await assert.rejects(app.action({ op: 'importBranch', id: first.id, branch: 'dawn/demo' }), (e) => !!e.ticket)
  const imported = await approved(app, { op: 'importBranch', id: first.id, branch: 'dawn/demo' })
  assert.equal(imported.branch, 'dawn/demo')
  assert.equal(git('rev-parse', '--abbrev-ref', 'HEAD').trim(), mainBranch)
  assert.equal(readFileSync(join(repo, 'a.txt'), 'utf8'), 'main-v1\n')
  assert.match(git('show', 'dawn/demo:a.txt'), /feat-v1\npatched/)
  assert.equal(git('show', 'dawn/demo:extra.txt').trim(), 'new-file')
  await assert.rejects(
    approved(app, { op: 'importBranch', id: first.id, branch: 'dawn/demo' }),
    /目标分支已存在/,
  )
  await app.action({ op: 'accept', id: first.id })
  const beforeClean = await app.action({ op: 'storage' })
  assert.equal(beforeClean.jobsTotal, 2)
  assert.equal(beforeClean.jobsCleanableCount, 1)
  assert.ok(beforeClean.jobsCleanableBytes > 0)
  const cleaned = await app.action({ op: 'cleanJobs' })
  assert.equal(cleaned.count, 1)
  const afterClean = await app.action({ op: 'storage' })
  assert.equal(afterClean.jobsTotal, 1)
  assert.equal(afterClean.jobsCleanableCount, 0)
  const reopened = engine(home)
  const savedJ1 = reopened.state().jobs.find((j) => j.id === first.id)
  assert.equal(savedJ1.importedBranch, 'dawn/demo')
  assert.ok(savedJ1.cleaned)
  assert.ok(savedJ1.diff)
  await assert.rejects(reopened.action({ op: 'exportPatch', id: first.id }), /副本已清理/)
})
test('system prompts, thread model memory, regenerate and markdown export', async (t) => {
  const home = temp(t)
  const seen = []
  let replyCount = 0
  const url = await serve(t, (req, res, body) => {
    seen.push(body)
    replyCount++
    res.end(
      'data: ' +
        JSON.stringify({ choices: [{ delta: { content: 'reply-' + replyCount } }] }) +
        '\n\ndata: [DONE]\n\n',
    )
  })
  const app = engine(home)
  await app.action({ ...model, name: 'M1', model: 'm1', url })
  const m1 = app.state().models[0].id
  await app.action({ ...model, name: 'M2', model: 'm2', url })
  const m2 = app.state().models[1].id
  await app.action({ op: 'activate', id: m1 })
  await app.action({ op: 'systemPrompt', text: 'Global rule' })
  await app.action({ op: 'chat', thread: 'main', text: 'hello' })
  assert.equal(seen[0].model, 'm1')
  assert.equal(seen[0].messages[0].role, 'system')
  assert.equal(seen[0].messages[0].content, 'Global rule')
  const sub = await app.action({ op: 'newThread', title: 'Code Review' })
  await app.action({ op: 'threadConfig', id: sub.id, systemPrompt: 'Sub rule', model: m2 })
  await app.action({ op: 'chat', thread: sub.id, text: 'check this' })
  assert.equal(seen[1].model, 'm2')
  assert.equal(seen[1].messages[0].content, 'Sub rule')
  const firstReply = app.state(sub.id).messages.find((m) => m.role === 'assistant')
  assert.equal(firstReply.content, 'reply-2')
  await app.action({ op: 'regenerate', thread: sub.id, id: firstReply.id })
  const afterRegen = app.state(sub.id).messages
  assert.equal(afterRegen.length, 2)
  assert.equal(afterRegen[1].content, 'reply-3')
  const md = await app.action({ op: 'exportThread', thread: sub.id })
  assert.equal(md.file, 'Code-Review.md')
  assert.match(md.content, /# Code Review/)
  assert.match(md.content, /reply-3/)
  const snap = await app.action({ op: 'backup' })
  assert.equal(snap.systemPrompt, 'Global rule')
  assert.equal(snap.threads.find((x) => x.id === sub.id).systemPrompt, 'Sub rule')
})
test('weekday/monthly schedules and GitHub background auto-sync', async (t) => {
  const fri = new Date(2026, 0, 2, 9, 0, 0, 0)
  const mon = new Date(nextTime(+fri, 'weekdays', +fri))
  assert.equal(mon.getDay(), 1)
  assert.equal(mon.getDate(), 5)
  const jan31 = new Date(2026, 0, 31, 10, 0, 0, 0)
  const feb28 = new Date(nextTime(+jan31, 'monthly', +jan31))
  assert.equal(feb28.getMonth(), 1)
  assert.equal(feb28.getDate(), 28)
  const mar31 = new Date(nextTime(+jan31, 'monthly', +feb28))
  assert.equal(mar31.getMonth(), 2)
  assert.equal(mar31.getDate(), 31)
  const p1 = plan('工作日 09:00 站会', +new Date(2026, 0, 2, 10, 0, 0, 0))
  assert.equal(p1.repeat, 'weekdays')
  assert.equal(new Date(p1.next).getDay(), 1)
  const p2 = plan('monthly 15 10:00 report', +new Date(2026, 0, 20, 9, 0, 0, 0))
  assert.equal(p2.repeat, 'monthly')
  assert.equal(new Date(p2.next).getMonth(), 1)
  assert.equal(new Date(p2.next).getDate(), 15)
  const home = temp(t)
  let at = 1_700_000_000_000,
    issueUpdated = '2026-01-01T00:00:00Z',
    notices = ''
  const ghBase = await serve(t, (req, res) => {
    res.setHeader('Content-Type', 'application/json')
    if (req.url.includes('/pulls')) return res.end('[]')
    if (req.url.includes('/issues'))
      return res.end(
        JSON.stringify([
          { number: 7, title: 'Track bug', state: 'open', comments: 1, updated_at: issueUpdated, user: { login: 'u' } },
        ]),
      )
    res.writeHead(404).end('{}')
  })
  const app = engine(home, { ghBase, now: () => at, notify: (c) => (notices += c) })
  await app.action({ op: 'sync', repo: 'acme/app' })
  await app.action({ op: 'watch', repo: 'acme/app', number: 7 })
  await app.action({ op: 'githubAutoSync', minutes: 15 })
  issueUpdated = '2026-01-02T00:00:00Z'
  await app.tick()
  assert.equal(app.state().messages.length, 0)
  at += 15 * 60000
  await app.tick()
  assert.equal(app.state().messages.length, 1)
  assert.match(app.state().messages[0].content, /acme\/app #7/)
  assert.equal(notices, 'T')
})
test('custom CLI agents, memory suggestions and in-app update check', async (t) => {
  const home = temp(t),
    repo = join(home, 'repo'),
    bin = join(home, 'bin')
  mkdirSync(repo)
  mkdirSync(bin)
  const git = (...args) =>
    execFileSync('git', args, {
      cwd: repo,
      encoding: 'utf8',
      env: { ...process.env, GIT_AUTHOR_NAME: 'T', GIT_AUTHOR_EMAIL: 't@local', GIT_COMMITTER_NAME: 'T', GIT_COMMITTER_EMAIL: 't@local' },
    })
  git('init', '-q')
  writeFileSync(join(repo, 'demo.txt'), 'before\n')
  git('add', '.')
  git('commit', '-qm', 'init')
  const customBin = join(bin, 'my-agent')
  writeFileSync(customBin, '#!/bin/sh\necho "$1" > arg1.txt\necho "custom-ok"\n', { mode: 0o700 })
  const ghBase = await serve(t, (req, res) => {
    res.setHeader('Content-Type', 'application/json')
    if (req.url === '/repos/cclouds/dawn-community/releases/latest') {
      return res.end(
        JSON.stringify({
          tag_name: 'v9.9.9',
          html_url: 'https://github.com/cclouds/dawn-community/releases/tag/v9.9.9',
          body: 'Big release',
        }),
      )
    }
    res.end('data: {"choices":[{"delta":{"content":"noted"}}]}\n\ndata: [DONE]\n\n')
  })
  const app = engine(home, { ghBase })
  await app.action({ op: 'saveAgent', name: 'MyAgent', command: customBin, args: ['--prompt={prompt}'] })
  const agentId = app.state().customAgents[0].id
  assert.equal(app.state().tools[agentId], customBin)
  const run = await approved(app, { op: 'run', agent: agentId, repo, text: 'custom task' })
  const deadline = Date.now() + 8000
  while (Date.now() < deadline) {
    if (app.state().jobs.find((j) => j.id === run.id).status === 'review') break
    await new Promise((r) => setTimeout(r, 100))
  }
  const job = app.state().jobs.find((j) => j.id === run.id)
  assert.equal(job.status, 'review')
  assert.match(job.result, /custom-ok/)
  assert.match(job.diff, /--prompt=/)
  await app.action({ op: 'removeAgent', id: agentId })
  assert.equal(app.state().customAgents.length, 0)

  await app.action({ ...model, url: ghBase })
  await app.action({ op: 'chat', thread: 'main', text: '请记住：我们项目默认使用 TypeScript 和 pnpm' })
  assert.equal(app.state().suggestions.length, 1)
  assert.equal(app.state().suggestions[0].text, '我们项目默认使用 TypeScript 和 pnpm')
  await app.action({ op: 'acceptSuggestion', id: app.state().suggestions[0].id })
  assert.equal(app.state().suggestions.length, 0)
  assert.equal(app.state().memory.length, 1)
  await app.action({ op: 'chat', thread: 'main', text: 'I prefer concise bullet points' })
  assert.equal(app.state().suggestions.length, 1)
  await app.action({ op: 'dismissSuggestion', id: app.state().suggestions[0].id })
  assert.equal(app.state().suggestions.length, 0)
  assert.equal(app.state().memory.length, 1)

  const upd = await app.action({ op: 'checkUpdate' })
  assert.equal(upd.available, true)
  assert.equal(upd.latest, 'v9.9.9')
  assert.equal(app.state().versionName, '0.17.0')
})
