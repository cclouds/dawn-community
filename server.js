import { maxBackup } from './data-center.js'
import { localError } from './errors.js'
import http from 'node:http'
import { randomBytes } from 'node:crypto'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { homedir } from 'node:os'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { engine } from './engine.js'

const root = dirname(fileURLToPath(import.meta.url))
process.umask(0o077)
const desktop = process.argv.includes('--desktop')
const tools =
  desktop && existsSync(join(root, 'tool-path'))
    ? readFileSync(join(root, 'tool-path'), 'utf8').trim()
    : join(root, '.tools/node_modules/.bin')
if (tools && existsSync(tools)) process.env.PATH = tools + ':' + process.env.PATH
const home = process.env.COMMUNITY_HOME || join(homedir(), 'Library/Application Support/Dawn Community')
// Hold the OS-backed lock until exit. Two servers must never fire the same schedule.
mkdirSync(home, { mode: 0o700, recursive: true })
const guard = new DatabaseSync(join(home, 'instance.sqlite'))
try {
  guard.exec('BEGIN EXCLUSIVE')
} catch {
  console.error('此社区版数据目录已被占用')
  process.exit(1)
}
process.on('exit', () => guard.close())
const app = engine(home, {
  notify: (code) => {
    if (desktop) process.stdout.write(code)
  },
})
const secret = randomBytes(32).toString('hex')
const files = new Map([
  ['/dawn.svg', ['dawn.svg', 'image/svg+xml']],
  ['/', ['index.html', 'text/html']],
  ['/rich.js', ['../build/rich.js', 'text/javascript']],
  ['/planner.js', ['planner.js', 'text/javascript']],
  ['/app.js', ['app.js', 'text/javascript']],
  ['/style.css', ['style.css', 'text/css']],
])
const server = http.createServer(async (req, res) => {
  const host = '127.0.0.1:' + server.address().port
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  )
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Referrer-Policy', 'no-referrer')
  if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== 'http://' + host))
    return res.writeHead(403).end()
  if (files.has(req.url)) {
    const [name, type] = files.get(req.url)
    const bytes = readFileSync(join(root, 'web', name))
    return res
      .writeHead(200, { 'Content-Type': type + '; charset=utf-8' })
      .end(
        name === 'index.html' && app.language() === 'en'
          ? bytes.toString().replace('lang="zh-CN"', 'lang="en"')
          : bytes,
      )
  }
  if (req.headers.authorization !== 'Bearer ' + secret) return res.writeHead(403).end()
  res.setHeader('Content-Type', 'application/json')
  try {
    if (req.url === '/state' && req.method === 'GET') {
      const delta = app.update(
        req.headers['if-none-match'],
        Number(req.headers['x-offset']) || 0,
        req.headers['x-job'],
      )
      if (delta === false) return res.writeHead(304).end()
      if (delta) return res.end(JSON.stringify(delta))
      const state = app.state(req.headers['x-thread'] || 'main')
      const tag = '"' + state.version + '"'
      res.setHeader('ETag', tag)
      return res.end(JSON.stringify(state))
    }
    const upload = ['/restore', '/preview'].includes(req.url)
    if ((!upload && req.url !== '/action') || req.method !== 'POST') return res.writeHead(404).end()
    let body = '',
      bytes = 0
    req.setEncoding('utf8')
    for await (const d of req) {
      body += d
      bytes += Buffer.byteLength(d)
      if (upload ? bytes > maxBackup : body.length > 9000000) throw Error('请求过大')
    }
    const parsed = JSON.parse(body)
    const result = await app.action(upload ? { op: req.url.slice(1), backup: parsed } : parsed)
    res.end(JSON.stringify(result || {}))
  } catch (e) {
    res.writeHead(400).end(JSON.stringify({ error: localError(app.language(), e.message), ticket: e.ticket }))
  }
})
server.listen(0, '127.0.0.1', () => {
  console.log('http://127.0.0.1:' + server.address().port + '/#' + secret)
  setInterval(() => app.tick().catch((e) => console.error(e.message)), 3000)
  void app.tick().catch((e) => console.error(e.message))
})
function stop() {
  app.stop()
  server.close()
  setTimeout(() => process.exit(), 3500).unref()
}
process.on('SIGTERM', stop)
process.on('SIGINT', stop)
if (desktop) {
  process.stdin.setEncoding('utf8')
  process.stdin.on('data', (chunk) => {
    if (chunk.includes('wake')) void app.tick().catch((e) => console.error(e.message))
  })
  process.stdin.on('end', stop)
  process.stdin.resume()
}
