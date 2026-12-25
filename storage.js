import { credentials } from './credentials.js'
import { DatabaseSync } from 'node:sqlite'
import { chmodSync, existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { join } from 'node:path'

function transaction(db, fn) {
  db.exec('BEGIN IMMEDIATE')
  try {
    fn()
    db.exec('COMMIT')
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
}
export function openStorage(home, defaults, vault) {
  const secrets = credentials(vault)
  const file = join(home, 'community.sqlite')
  const db = new DatabaseSync(file)
  chmodSync(file, 0o600)
  db.exec('PRAGMA busy_timeout=3000; PRAGMA secure_delete=ON')
  const version = db.prepare('PRAGMA user_version').get().user_version
  const legacy = join(home, 'community.json')
  const logs = new Map()
  let state
  const pending = []
  function persist(fn = () => {}) {
    secrets.commit(state, (ref) =>
      transaction(db, () => {
        fn()
        write(ref)
      }),
    )
  }
  function write(vaultRef) {
    const { jobs, messages, models, token, ...sections } = state
    sections.models = models.map(({ key, ...meta }) => meta)
    sections.vaultRef = vaultRef
    db.exec("DELETE FROM sections WHERE name='token'")
    const put = db.prepare(
      'INSERT INTO sections VALUES(?,?) ON CONFLICT(name) DO UPDATE SET data=excluded.data WHERE data!=excluded.data',
    )
    for (const [name, value] of Object.entries(sections)) put.run(name, JSON.stringify(value))
    const task = db.prepare(
      'INSERT INTO jobs VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,position=excluded.position',
    )
    const jobSig = (j) => j.status + '|' + (j.importedBranch || '') + '|' + (j.cleaned || '')
    jobs.forEach((j, index) => {
      const pos = jobs.length - index
      if (j.status === 'running' || j.status === 'queued' || logs.get(j.id) !== jobSig(j))
        task.run(j.id, pos, JSON.stringify(j))
    })
    const add = db.prepare('INSERT INTO messages(id,thread,role,at,body,data) VALUES(?,?,?,?,?,?)')
    for (const op of pending) {
      if (op.clear) db.prepare('DELETE FROM messages WHERE thread=?').run(op.clear)
      else if (op.remove) db.prepare('DELETE FROM messages WHERE id=?').run(op.remove)
      else if (op.reset) db.exec('DELETE FROM messages')
      else {
        const { id, thread = 'main', role, at, content, ...extra } = op.row
        add.run(id, thread, role, at, content, JSON.stringify(extra))
      }
    }
  }
  function committed() {
    pending.length = 0
    for (const j of state.jobs)
      logs.set(j.id, j.status + '|' + (j.importedBranch || '') + '|' + (j.cleaned || ''))
  }
  try {
    if (version > 3) throw Error('请使用新版 Dawn Community')
    if (!version) {
      const old = existsSync(legacy) ? JSON.parse(readFileSync(legacy, 'utf8')) : defaults
      for (const k of ['messages', 'jobs', 'models', 'todos', 'timers', 'memory', 'repos', 'reviews']) {
        if (!Array.isArray(old[k])) throw Error('Invalid community.json: ' + k)
      }
      const { messages, ...rest } = old
      state = rest
      state.threads ??= [{ id: 'main', title: '主会话' }]
      for (const row of messages) pending.push({ row })
      persist(() => {
        db.exec(`CREATE TABLE sections(name TEXT PRIMARY KEY,data TEXT NOT NULL);
 CREATE TABLE jobs(id TEXT PRIMARY KEY,position INTEGER NOT NULL,data TEXT NOT NULL);
 CREATE TABLE messages(seq INTEGER PRIMARY KEY AUTOINCREMENT,id TEXT UNIQUE NOT NULL,thread TEXT NOT NULL,role TEXT NOT NULL,at INTEGER NOT NULL,body TEXT NOT NULL,data TEXT NOT NULL);
 CREATE INDEX thread_order ON messages(thread,seq);
 PRAGMA user_version=1;`)
      })
    } else {
      state = Object.fromEntries(
        db
          .prepare('SELECT * FROM sections')
          .all()
          .map((r) => [r.name, JSON.parse(r.data)]),
      )
      state.jobs = db
        .prepare('SELECT data FROM jobs ORDER BY position DESC')
        .all()
        .map((r) => JSON.parse(r.data))
    }
    if (version) {
      secrets.load(state)
      if (state.token || state.models.some((m) => m.key)) persist()
    }
    if (version < 2)
      transaction(db, () =>
        db.exec(`
 CREATE VIRTUAL TABLE search USING fts5(body,content='messages',content_rowid='seq',tokenize='trigram');
 INSERT INTO search(search) VALUES('rebuild');
 CREATE TRIGGER insert_search AFTER INSERT ON messages BEGIN INSERT INTO search(rowid,body) VALUES(new.seq,new.body);END;
 CREATE TRIGGER delete_search AFTER DELETE ON messages BEGIN INSERT INTO search(search,rowid,body) VALUES('delete',old.seq,old.body);END;
 PRAGMA user_version=2;`),
      )
    if (version < 3 && existsSync(legacy)) {
      const old = JSON.parse(readFileSync(legacy, 'utf8'))
      if (old.token || old.models.some((m) => m.key)) {
        old.token = ''
        for (const m of old.models) delete m.key
        writeFileSync(legacy + '.sanitized', JSON.stringify(old), { mode: 0o600 })
        renameSync(legacy + '.sanitized', legacy)
      }
    }
    if (version < 3) db.exec('PRAGMA user_version=3')
    committed()
  } catch (e) {
    db.close()
    throw e
  }
  const unpack = ({ id, thread, at, role, body, data }) => ({
    id,
    thread,
    at,
    role,
    content: body,
    ...JSON.parse(data),
  })
  return {
    state,
    db,
    unpack,
    page(thread, before, anchor) {
      const hit = anchor && db.prepare('SELECT seq FROM messages WHERE id=? AND thread=?').get(anchor, thread)
      if (anchor && !hit) throw Error('记录已变更，请刷新')
      const bound = hit ? hit.seq + 1 : before || Number.MAX_SAFE_INTEGER
      const rows = db
        .prepare('SELECT * FROM messages WHERE thread=? AND seq<? ORDER BY seq DESC LIMIT 51')
        .all(thread, bound)
      return {
        older: rows.length > 50 ? rows[49].seq : null,
        messages: rows.slice(0, 50).reverse().map(unpack),
      }
    },
    search(term) {
      const indexed = Array.from(term).length >= 3
      const query = indexed
        ? 'SELECT m.id,m.thread,m.body FROM search JOIN messages m ON m.seq=search.rowid WHERE search MATCH ? ORDER BY search.rowid DESC LIMIT 80'
        : 'SELECT id,thread,body FROM messages WHERE instr(lower(body),lower(?)) ORDER BY seq DESC LIMIT 80'
      return db
        .prepare(query)
        .all(indexed ? '"' + term.replaceAll('"', '""') + '"' : term)
        .map(({ id, thread, body }) => {
          const pos = body.toLowerCase().indexOf(term.toLowerCase())
          return { id, thread, snippet: body.slice(Math.max(0, pos - 25), pos + 60) }
        })
    },
    all: () => db.prepare('SELECT * FROM messages ORDER BY seq').all().map(unpack),
    threadMessages: (thread) =>
      db.prepare('SELECT * FROM messages WHERE thread=? ORDER BY seq').all(thread).map(unpack),
    context: (thread) =>
      db
        .prepare(
          "SELECT role,body AS content FROM messages WHERE thread=? AND role IN ('user','assistant') ORDER BY seq DESC LIMIT 16",
        )
        .all(thread)
        .reverse(),
    add: (row) => pending.push({ row }),
    removeMessage: (id) => pending.push({ remove: id }),
    clear: (thread) => pending.push({ clear: thread }),
    replace(rows) {
      pending.push({ reset: true })
      for (const row of rows) pending.push({ row })
    },
    save() {
      try {
        persist()
        committed()
      } finally {
        pending.length = 0
      }
    },
  }
}
