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
  const answer = JSON.parse(raw).messages[0].content.includes('jasmine') ? 'tea-ready' : 'OK'
  res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: answer } }] }) + '\n\n')
  setTimeout(() => res.end('data: [DONE]\n\n'), 400)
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
const state = () => JSON.parse(readFileSync(join(home, 'community.json'), 'utf8'))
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
  await button('＋ 连接模型')
  await page.selectOption('[name=preset]', 'local')
  await fill('url', 'http://127.0.0.1:' + model.address().port)
  await button('保存并使用')
  await button('长期记忆')
  await button('＋ 新建')
  await fill('text', 'jasmine')
  await button('保存')
  await wait('jasmine')
  await button('主会话')
  await page.locator('#prompt').fill('tea?')
  await button('发送')
  await wait('tea-ready')
  await page.getByText('转为待办', { exact: true }).last().click()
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
