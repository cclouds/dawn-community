import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'

export function keychain(op, id, input) {
  const helper = fileURLToPath(new URL('./build/keychain', import.meta.url))
  const ret = spawnSync(helper, [op, id], { input, encoding: 'utf8', timeout: 60000 })
  if (ret.status !== 0) throw Error('无法访问 macOS 钥匙串，请解锁后重试')
  return ret.stdout
}
export function redact(value, secrets = []) {
  let text = String(value)
  for (const key of secrets) if (key) text = text.replaceAll(key, '[redacted]')
  return text
    .replace(
      /(bearer\s+|(?:api[_-]?key|access_token|password|authorization)["']?\s*[:=]\s*["']?)(?:bearer\s+)?[^\s"'&,]+/gi,
      '$1[redacted]',
    )
    .replace(/\b(?:sk-|gh[pousr]_|github_pat_)[\w-]{12,}/g, '[redacted]')
}
export function credentials(vault = keychain) {
  let ref = '',
    previous = ''
  function remove(id) {
    if (!id) return
    try {
      vault('delete', id)
    } catch {
      console.error('Keychain cleanup failed')
    }
  }
  return {
    load(s) {
      ref = s.vaultRef || ''
      delete s.vaultRef
      if (!ref) return
      previous = vault('read', ref)
      const { keys, token } = JSON.parse(previous)
      s.token = token
      for (const m of s.models) m.key = keys[m.id] || ''
    },
    commit(s, write) {
      const keys = Object.fromEntries(s.models.filter((m) => m.key).map((m) => [m.id, m.key]))
      const raw = s.token || Object.keys(keys).length ? JSON.stringify({ token: s.token || '', keys }) : ''
      if (raw === previous) return write(ref)
      const next = raw ? randomUUID() : ''
      try {
        if (next) {
          vault('write', next, raw)
          if (vault('read', next) !== raw) throw Error('Keychain verification failed')
        }
        write(next)
      } catch (e) {
        remove(next)
        throw e
      }
      remove(ref)
      ref = next
      previous = raw
    },
  }
}
