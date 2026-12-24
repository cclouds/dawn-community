import {
  existsSync,
  readFileSync,
  readdirSync,
  lstatSync,
  writeFileSync,
  renameSync,
  unlinkSync,
  rmSync,
} from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { restore } from './backup.js'

export const maxBackup = 128 * 1024 * 1024
const daily = /^daily-\d{4}-\d\d-\d\d\.json$/
const known = (name) =>
  daily.test(name) || ['before-restore.json', 'before-cleanup.json', 'manual.json'].includes(name)
const size = (p) => (existsSync(p) ? lstatSync(p).size : 0)
function dirSize(dir) {
  if (!existsSync(dir)) return 0
  let total = 0
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isSymbolicLink()) continue
    if (entry.isDirectory()) total += dirSize(full)
    else if (entry.isFile()) total += lstatSync(full).size
  }
  return total
}
function day(at) {
  const d = new Date(at)
  return new Date(at - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}
export function dataCenter(home, store, snapshot, now) {
  const { state: s, db } = store
  const jobsRoot = join(home, 'jobs')
  function files() {
    return readdirSync(home)
      .filter((name) => known(name) && lstatSync(join(home, name)).isFile())
      .map((name) => {
        const stat = lstatSync(join(home, name))
        return { name, bytes: stat.size, at: stat.mtimeMs }
      })
      .sort((a, b) => b.at - a.at)
  }
  function scanJobs() {
    if (!existsSync(jobsRoot)) return { total: 0, bytes: 0, cleanable: [] }
    const active = new Set(
      (s.jobs || []).filter((j) => ['running', 'queued', 'review'].includes(j.status)).map((j) => j.id),
    )
    let total = 0,
      bytes = 0
    const cleanable = []
    for (const entry of readdirSync(jobsRoot, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.isSymbolicLink()) continue
      const full = join(jobsRoot, entry.name)
      const b = dirSize(full)
      total++
      bytes += b
      if (!active.has(entry.name)) cleanable.push({ name: entry.name, path: full, bytes: b })
    }
    return { total, bytes, cleanable }
  }
  function write(name) {
    const path = join(home, name),
      tmp = path + '.' + randomUUID()
    const data = snapshot()
    restore(data, s)
    writeFileSync(tmp, JSON.stringify(data), { mode: 0o600, flag: 'wx' })
    renameSync(tmp, path)
  }
  function read(name) {
    if (!files().some((f) => f.name === name)) throw Error('记录已变更，请刷新')
    return JSON.parse(readFileSync(join(home, name), 'utf8'))
  }
  function remove(name) {
    if (!files().some((f) => f.name === name)) throw Error('记录已变更，请刷新')
    unlinkSync(join(home, name))
  }
  let checkAfter = 0
  function dailyBackup(force = false) {
    if (!s.autoBackup || (!force && now() < checkAfter)) return
    checkAfter = now() + 60000
    const name = 'daily-' + day(now()) + '.json'
    if (!existsSync(join(home, name))) write(name)
    const old = files()
      .filter((f) => daily.test(f.name))
      .sort((a, b) => b.name.localeCompare(a.name))
      .slice(7)
    for (const f of old) remove(f.name)
  }
  function info() {
    const copies = files()
    const jobs = scanJobs()
    return {
      copies,
      dbBytes: size(join(home, 'community.sqlite')),
      legacyBytes: size(join(home, 'community.json')),
      messages: db.prepare('SELECT count(*) AS n FROM messages').get().n,
      backups: copies.reduce((sum, c) => sum + c.bytes, 0),
      jobsTotal: jobs.total,
      jobsBytes: jobs.bytes,
      jobsCleanableCount: jobs.cleanable.length,
      jobsCleanableBytes: jobs.cleanable.reduce((sum, c) => sum + c.bytes, 0),
    }
  }
  function cleanJobs() {
    const { cleanable } = scanJobs()
    let bytes = 0
    const cleanedIds = new Set()
    for (const item of cleanable) {
      rmSync(item.path, { recursive: true, force: true })
      bytes += item.bytes
      cleanedIds.add(item.name)
    }
    const at = now()
    for (const j of s.jobs || []) {
      if (cleanedIds.has(j.id)) j.cleaned = at
    }
    return { count: cleanable.length, bytes }
  }
  function count(cutoff) {
    return db.prepare('SELECT count(*) AS n FROM messages WHERE at<?').get(cutoff).n
  }
  function cleanup(cutoff) {
    write('before-cleanup.json')
    db.prepare('DELETE FROM messages WHERE at<?').run(cutoff)
    db.exec('VACUUM')
  }
  return { info, read, write, remove, dailyBackup, count, cleanup, cleanJobs }
}
