import { spawn, execFileSync } from 'node:child_process'
import { accessSync, constants, copyFileSync, existsSync, realpathSync, rmSync, statSync } from 'node:fs'
import { join, delimiter, isAbsolute } from 'node:path'
import { tmpdir } from 'node:os'
import { randomUUID } from 'node:crypto'

export const commands = {
  codex: (input) => ['exec', '--sandbox', 'workspace-write', '--skip-git-repo-check', input],
  claude: (input) => [
    '-p',
    '--permission-mode',
    'acceptEdits',
    '--tools',
    'Read,Edit,Write,Glob,Grep',
    '--output-format',
    'text',
    input,
  ],
  gemini: (input) => ['--approval-mode', 'auto_edit', '-o', 'text', '-p', input],
}
export function executable(name) {
  if (!name || typeof name !== 'string') return
  if (isAbsolute(name)) {
    try {
      accessSync(name, constants.X_OK)
      if (statSync(name).isFile()) return name
    } catch {}
    return
  }
  for (const dir of process.env.PATH.split(delimiter).filter(isAbsolute)) {
    const p = join(dir, name)
    try {
      accessSync(p, constants.X_OK)
      if (statSync(p).isFile()) return p
    } catch {}
  }
}
export function normalizeCustomAgent(data) {
  const name = String(data?.name || '').trim()
  if (!name || name.length > 40) throw Error('智能体名称无效')
  const command = String(data?.command || '').trim()
  if (!command || command.length > 240 || /[\x00-\x20\x7f]/.test(command)) throw Error('CLI 命令无效')
  const rawArgs = Array.isArray(data?.args)
    ? data.args
    : String(data?.args || '')
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
  if (rawArgs.length > 24 || rawArgs.some((a) => typeof a !== 'string' || a.length > 200))
    throw Error('CLI 参数无效')
  return { name, command, args: rawArgs }
}
export function resolveAgent(agentId, customAgents = []) {
  if (Object.hasOwn(commands, agentId)) {
    return { id: agentId, name: agentId, command: agentId, buildArgs: commands[agentId] }
  }
  const custom = customAgents.find((a) => a.id === agentId)
  if (!custom) return null
  return {
    id: custom.id,
    name: custom.name,
    command: custom.command,
    buildArgs: (input) => {
      const hasPlaceholder = custom.args.some((a) => a.includes('{prompt}'))
      const built = custom.args.map((a) => a.replaceAll('{prompt}', input))
      if (!hasPlaceholder) built.push(input)
      return built
    },
  }
}
export function repository(value) {
  if (!isAbsolute(value)) throw Error('请使用本地仓库绝对路径')
  const path = realpathSync(value)
  statSync(join(path, '.git'))
  return path
}
export function branchName(value, { required = false } = {}) {
  const raw = String(value || '').trim()
  if (!raw) {
    if (required) throw Error('分支名称无效')
    return ''
  }
  if (
    raw.length > 120 ||
    raw.startsWith('-') ||
    raw.startsWith('/') ||
    raw.endsWith('/') ||
    raw.endsWith('.') ||
    raw.endsWith('.lock') ||
    raw.includes('..') ||
    raw.includes('@{') ||
    raw.includes('//') ||
    /[\x00-\x20\x7f~^:?*[\]\\]/.test(raw)
  )
    throw Error('分支名称无效')
  return raw
}
function gitSync(cwd, args, extraEnv = {}) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: 24 * 1024 * 1024,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', ...extraEnv },
  })
}
export function verifySourceBranch(repo, branch) {
  const clean = branchName(branch)
  if (!clean) return ''
  try {
    gitSync(repo, ['rev-parse', '--verify', '--quiet', clean + '^{commit}'])
  } catch {
    throw Error('原仓库中不存在指定分支')
  }
  return clean
}
function run(program, args, cwd, signal, output) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(Error('已取消'))
    const child = spawn(program, args, {
      cwd,
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
    })
    let log = '',
      timer
    function cancel() {
      if (!child.pid) return
      try {
        process.kill(-child.pid, 'SIGTERM')
      } catch {}
      timer = setTimeout(() => {
        try {
          process.kill(-child.pid, 'SIGKILL')
        } catch {}
      }, 3000)
    }
    signal.addEventListener('abort', cancel, { once: true })
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding('utf8')
      stream.on('data', (s) => {
        log = (log + s).slice(-120000)
        output?.(s)
      })
    }
    child.on('error', reject)
    child.on('close', (code) => {
      clearTimeout(timer)
      signal.removeEventListener('abort', cancel)
      if (signal.aborted) reject(Error('任务已取消或超时'))
      else if (code !== 0) reject(Error('退出码 ' + code + ' ' + log.slice(-350)))
      else resolve(log.trim())
    })
  })
}
export async function execute(job, signal, save, mask, customAgents = []) {
  const spec = resolveAgent(job.agent, customAgents)
  const tool = spec && executable(spec.command)
  if (!tool) throw Error('未安装 ' + (spec?.name || job.agent))
  const git = (cwd, ...args) => run('git', args, cwd, signal)
  if (!job.base) {
    job.log = job.branch
      ? '正在复制本地仓库分支 ' + job.branch + '…\n'
      : '正在复制本地仓库 HEAD…\n'
    let clonedBranch = false
    if (job.branch) {
      try {
        gitSync(job.repo, ['show-ref', '--verify', '--quiet', 'refs/heads/' + job.branch])
        await git(
          job.repo,
          'clone',
          '--no-hardlinks',
          '--quiet',
          '--branch',
          job.branch,
          '--',
          job.repo,
          job.dir,
        )
        clonedBranch = true
      } catch {}
    }
    if (!clonedBranch) {
      await git(job.repo, 'clone', '--no-hardlinks', '--quiet', '--', job.repo, job.dir)
      if (job.branch) await git(job.dir, 'checkout', '--quiet', '--detach', job.branch)
    }
    await git(job.dir, 'remote', 'remove', 'origin')
    job.base = await git(job.dir, 'rev-parse', 'HEAD')
  }
  const base = job.base
  job.log += job.agent + (job.branch ? ' · ' + job.branch : '') + ' · ' + base.slice(0, 8) + '\n'
  save()
  const prompt =
    '在当前独立副本内完成任务，不推送、不访问副本外文件。结束时说明结果、修改和测试。\n' +
    job.text +
    (job.feedback ? '\n请在现有变更上继续。修改意见：' + job.feedback : '')
  let raw = job.log
  const output = await run(tool, spec.buildArgs(prompt), job.dir, signal, (d) => {
    raw = (raw + d).slice(-60000)
    job.log = mask(raw)
  })
  if (!output) throw Error('未收到智能体输出，请检查 CLI 和登录状态')
  await git(job.dir, 'add', '-N', '--', '.')
  job.summary = await git(job.dir, 'diff', '--shortstat', base, '--')
  const diff = await git(job.dir, 'diff', '--no-ext-diff', '--no-color', base, '--')
  job.truncated = diff.length >= 119990 || (diff.length > 0 && !diff.startsWith('diff --git'))
  job.diff = diff
  job.result = mask(output).slice(-16000)
}
export function exportPatch(job) {
  if (!job.base || !existsSync(job.dir)) throw Error('副本已清理，请重新派发')
  repository(job.dir)
  gitSync(job.dir, ['add', '-N', '--', '.'])
  const summary = gitSync(job.dir, ['diff', '--shortstat', job.base, '--']).trim()
  const patch = gitSync(job.dir, ['diff', '--no-ext-diff', '--no-color', '--binary', job.base, '--'])
  if (!patch.trim()) throw Error('当前副本没有可导出的变更')
  const file = 'dawn-job-' + job.id.slice(0, 8) + '.patch'
  return { file, summary, patch }
}
export function importBranch(job, requestedBranch) {
  if (!job.base || !existsSync(job.dir)) throw Error('副本已清理，请重新派发')
  const copy = repository(job.dir)
  const source = repository(job.repo)
  const target = branchName(requestedBranch || 'dawn/job-' + job.id.slice(0, 8), { required: true })
  try {
    gitSync(source, ['show-ref', '--verify', '--quiet', 'refs/heads/' + target])
    throw Error('目标分支已存在，请换一个分支名')
  } catch (e) {
    if (e.message === '目标分支已存在，请换一个分支名') throw e
  }
  const tmpIndex = join(tmpdir(), 'dawn-index-' + randomUUID())
  try {
    const origIndex = join(copy, '.git', 'index')
    if (existsSync(origIndex)) copyFileSync(origIndex, tmpIndex)
    const indexEnv = { GIT_INDEX_FILE: tmpIndex }
    gitSync(copy, ['add', '-A'], indexEnv)
    const tree = gitSync(copy, ['write-tree'], indexEnv).trim()
    const baseTree = gitSync(copy, ['rev-parse', job.base + '^{tree}']).trim()
    if (tree === baseTree) throw Error('当前副本没有可导入的变更')
    const subject = 'Dawn Community: ' + job.text.replace(/\s+/g, ' ').slice(0, 72)
    const commit = gitSync(copy, ['commit-tree', tree, '-p', job.base, '-m', subject], {
      GIT_AUTHOR_NAME: 'Dawn Community',
      GIT_AUTHOR_EMAIL: 'dawn@local',
      GIT_COMMITTER_NAME: 'Dawn Community',
      GIT_COMMITTER_EMAIL: 'dawn@local',
    }).trim()
    gitSync(source, ['fetch', '--no-tags', copy, commit + ':refs/heads/' + target])
    return { branch: target, commit }
  } finally {
    rmSync(tmpIndex, { force: true })
  }
}
