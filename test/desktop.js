import { DatabaseSync } from 'node:sqlite'
import { chromium } from 'playwright'
import { createServer } from 'node:http'
import { writeFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import assert from 'node:assert/strict'
const home = mkdtempSync(join(tmpdir(), 'dawn-ui-'))
const screenshots = mkdtempSync(join(tmpdir(), 'dawn-proof-'))
console.log(screenshots)
const model = createServer(async (req, res) => {
  let raw = ''
  for await (const chunk of req) raw += chunk
  const answer = raw.includes('markdown-check')
    ? '## 结果\n\n**通过**\n\n```js\nconst answer = 42\n```\n<script>window.bad=1</script>'
    : JSON.parse(raw).messages[0].content.includes('jasmine')
      ? 'tea-ready'
      : 'OK'
  res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: answer } }] }) + '\n\n')
  setTimeout(() => res.end('data: [DONE]\n\n'), raw.includes('keyboard-stream') ? 3500 : 400)
})
model.listen(0, '127.0.0.1')
await once(model, 'listening')
const browser = await chromium.launch()
const context = await browser.newContext({ viewport: { width: 1120, height: 760 } })
const page = await context.newPage()
page.setDefaultTimeout(6500)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
const button = (name) => page.getByRole('button', { name, exact: true }).first().click()
const fill = (name, value) => page.locator('dialog [name="' + name + '"]').fill(value)
const wait = (txt) => page.getByText(txt, { exact: true }).first().waitFor()
const state = () => {
  const db = new DatabaseSync(join(home, 'community.sqlite'), { readOnly: true })
  db.exec('PRAGMA busy_timeout=3000')
  try {
    return {
      ...Object.fromEntries(
        db
          .prepare('SELECT * FROM sections')
          .all()
          .map((r) => [r.name, JSON.parse(r.data)]),
      ),
      jobs: db
        .prepare('SELECT data FROM jobs ORDER BY position DESC')
        .all()
        .map((r) => JSON.parse(r.data)),
      messages: db.prepare('SELECT body FROM messages').all(),
    }
  } finally {
    db.close()
  }
}
const repo = join(home, 'sample')
mkdirSync(repo)
execFileSync('git', ['init', '-q', repo])
writeFileSync(join(repo, 'demo'), 'before')
execFileSync('git', ['add', 'demo'], { cwd: repo })
execFileSync(
  'git',
  ['-c', 'user.name=Sample', '-c', 'user.email=sample@example.invalid', 'commit', '-qm', 'example'],
  { cwd: repo },
)
writeFileSync(join(home, 'codex'), '#!/bin/sh\necho after >demo\necho fixture-result\n', { mode: 0o700 })
let server
async function launch() {
  server = spawn(process.execPath, ['server.js'], {
    env: { ...process.env, PATH: home + ':' + process.env.PATH, COMMUNITY_HOME: home },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  const url = String((await once(server.stdout, 'data'))[0]).trim()
  assert.equal((await fetch(new URL('/state', url))).status, 403)
  await page.goto(url)
  await wait('主会话')
}
await context.tracing.start({ screenshots: true, snapshots: true })
try {
  await launch()
  const brand = page.locator('.brand img')
  await brand.evaluate((image) => image.decode())
  assert.equal(await brand.getAttribute('src'), '/dawn.svg')
  await page.screenshot({ path: join(screenshots, 'home.png') })
  await button('跳过')
  await button('＋ 连接模型')
  await page.selectOption('[name=preset]', 'local')
  await fill('url', 'http://127.0.0.1:' + model.address().port)
  await button('保存并使用')
  await button('长期记忆')
  await button('＋ 新建')
  await fill('text', 'jasmine')
  await button('保存')
  await wait('jasmine')
  await button('置顶')
  await wait('取消置顶')
  await page.fill('#filterMemory', 'unmatched')
  assert.equal(await page.getByText('jasmine', { exact: true }).isVisible(), false)
  await page.fill('#filterMemory', 'jas')
  await wait('jasmine')
  await button('主会话')
  await page.locator('#prompt').fill('tea?')
  await button('发送')
  await wait('tea-ready')
  await page.locator('.msg.assistant').getByText('转为待办', { exact: true }).last().click()
  await button('保存')
  await page.locator('nav button[data-id=todos]').click()
  await wait('tea-ready')
  await button('派发任务')
  await fill('repo', repo)
  await button('取消')
  await page.locator('[data-toggle]').check()
  await page.locator('.done').waitFor()
  assert.ok(state().todos[0].done)
  await page.locator('[data-toggle]').uncheck()
  await button('派发任务')
  await fill('repo', repo)
  await button('开始执行')
  await button('取消')
  assert.equal(state().jobs.length, 0)
  await button('派发任务')
  await fill('repo', repo)
  await button('开始执行')
  await button('确认')
  await wait('待验收')
  assert.equal(readFileSync(join(repo, 'demo'), 'utf8'), 'before')
  assert.match(state().jobs[0].diff, /after/)
  await button('执行日志与变更')
  await page.locator('.changes').waitFor()
  await button('继续修改')
  await fill('text', 'revise')
  await button('继续执行')
  await button('确认')
  await page.getByText('第 2 轮', { exact: true }).waitFor()
  await wait('待验收')
  assert.equal(state().jobs[0].rounds.length, 1)
  await button('验收完成')
  await wait('已验收')
  assert.ok(state().todos[0].done)
  await button('主会话')
  await button('查看任务')
  await wait('已验收')
  await button('定时任务')
  await button('＋ 新建')
  await fill('text', 'monthly')
  await button('保存')
  await button('确认')
  await wait('monthly')
  assert.equal(state().timers.length, 1)
  await button('设置')
  await page.selectOption('[data-policy=comment]', 'deny')
  await button('测试连接')
  await wait('连接成功 · OK')
  await button('智能体任务')
  await wait('＋ 派发任务')
  if (process.env.LIVE_GITHUB) {
    await button('GitHub')
    await button('＋ 添加仓库')
    await fill('repo', 'nodejs/node')
    await button('同步')
    await page.locator('article .card').first().waitFor({ timeout: 35000 })
    assert.ok(state().repos[0].items.some((i) => i.kind === 'PR'))
    await button('Issue')
    await page.locator('article .card').first().waitFor()
    await page.screenshot({ path: join(screenshots, 'issues.png') })
  }
  server.kill()
  await once(server, 'exit')
  await launch()
  await wait('tea-ready')
  assert.equal(state().policies.comment, 'deny')
  assert.ok(state().todos[0].done)
  assert.equal(state().jobs.length, 1)
  assert.equal(state().jobs[0].status, 'done')
  await button('设置')
  await page.selectOption('#theme', 'dark')
  await page.waitForSelector('html[data-theme=dark]')
  await button('＋ 新会话')
  await fill('title', '图文测试')
  await button('保存')
  await page
    .locator('#files')
    .setInputFiles({ name: 'notes.md', mimeType: 'text/markdown', buffer: Buffer.from('markdown-check') })
  await wait('notes.md ×')
  await page.locator('#prompt').fill('在这里搜索')
  await button('发送')
  await page.waitForSelector('.assistant .hljs-keyword')
  assert.equal(await page.locator('.assistant h2').innerText(), '结果')
  assert.equal(await page.locator('.assistant script').count(), 0)
  assert.ok(!JSON.stringify(state()).includes('markdown-check'))
  await page.screenshot({ path: join(screenshots, 'thread.png') })
  await button('主会话')
  await button('搜索')
  await fill('query', '在这里搜索')
  await page.locator('#hits button').first().click()
  await page.waitForSelector('.found')
  await button('改名')
  await fill('title', '已修改')
  await button('保存')
  await page.locator('header [data-act=deleteThread]').click()
  await button('确认')
  await wait('tea-ready')
  await page.evaluate(() => window.desktopAction('quick'))
  await fill('text', 'quick-todo')
  await button('确认')
  await wait('quick-todo')
  await page.evaluate(() => window.desktopAction('main'))
  await page.locator('#prompt').fill('keyboard-stream')
  await page.locator('#prompt').press('Enter')
  await page.waitForSelector('#stream')
  await button('停止')
  await wait('已停止生成')
  await button('定时任务')
  await button('自然语言')
  await fill('text', '每天上午9点 test-plan')
  await button('预览计划')
  assert.equal(await page.locator('dialog [name=repeat]').inputValue(), 'daily')
  await button('保存')
  await button('确认')
  await wait('test-plan')
  await button('设置')
  await page.selectOption('#language', 'en')
  await wait('Main chat')
  await button('Memory')
  await button('＋ New')
  await fill('text', 'jasmine')
  await button('Save')
  await wait('This memory already exists')
  await button('Cancel')
  await button('Settings')
  await button('Data management')
  await button('Enable daily backup')
  await wait('Disable daily backup')
  await button('Back up now')
  await wait('Manual')
  await button('Done')
  const download = page.waitForEvent('download')
  await button('Export backup')
  const path = await (await download).path()
  const raw = readFileSync(path, 'utf8')
  assert.equal(JSON.parse(raw).language, 'en')
  await page.selectOption('#language', 'zh')
  await wait('主会话')
  await button('设置')
  await page.locator('#restoreFile').setInputFiles(path)
  await button('确认')
  await wait('Main chat')
  assert.equal(state().timers.find((t) => t.text === 'test-plan').enabled, false)
  await button('Schedules')
  await wait('test-plan')
  await page.screenshot({ path: join(screenshots, 'english.png') })
  const archive = JSON.parse(raw)
  const large = {
    ...archive,
    messages: Array.from({ length: 10 }, () => ({
      id: crypto.randomUUID(),
      thread: 'main',
      at: 1,
      role: 'assistant',
      content: 'x'.repeat(910000),
    })),
  }
  const result = await page.evaluate(async (payload) => {
    const res = await fetch('/preview', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + sessionStorage.getItem('session') },
      body: JSON.stringify(payload),
    })
    return res.json()
  }, large)
  assert.equal(result.messages, 10)
  archive.messages = Array.from({ length: 105 }, (_, i) => ({
    id: crypto.randomUUID(),
    thread: 'main',
    at: Date.now() - (i < 5 ? 100 : 0) * 86400000,
    role: 'user',
    content: 'history-sample-' + i,
  }))
  await button('Settings')
  await page.locator('#restoreFile').setInputFiles({
    name: 'archive.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(archive)),
  })
  await button('Confirm')
  await wait('history-sample-104')
  assert.equal(await page.locator('.msg').count(), 50)
  await button('Older messages')
  await wait('history-sample-5')
  await button('Search')
  await fill('query', 'history-sample-0')
  await page.locator('#hits button').first().click()
  await page.locator('.found').waitFor()
  await wait('history-sample-0')
  await button('Latest')
  await wait('history-sample-104')
  await button('Settings')
  await button('Data management')
  await button('30 days ago')
  await button('Confirm')
  await wait('Before cleanup')
  assert.equal(state().messages.length, 100)
  await page.screenshot({ path: join(screenshots, 'data.png') })
  assert.deepEqual(errors, [])
  console.log('UI OK')
} catch (e) {
  await page.screenshot({ path: join(screenshots, 'error.png') })
  console.log(errors, page.url().split('#')[0], (await page.locator('body').innerText()).slice(-480))
  throw e
} finally {
  await context.tracing.stop({ path: join(screenshots, 'trace.zip') })
  await browser.close()
  server?.kill()
  model.close()
  rmSync(home, { recursive: true, force: true })
}
