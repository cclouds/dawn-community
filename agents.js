import { spawn } from 'node:child_process'
import { accessSync, constants, realpathSync, statSync } from 'node:fs'
import { join, delimiter, isAbsolute } from 'node:path'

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
  for (const dir of process.env.PATH.split(delimiter).filter(isAbsolute)) {
    const p = join(dir, name)
    try {
      accessSync(p, constants.X_OK)
      if (statSync(p).isFile()) return p
    } catch {}
  }
}
export function repository(value) {
  if (!isAbsolute(value)) throw Error('请使用本地仓库绝对路径')
  const path = realpathSync(value)
  statSync(join(path, '.git'))
  return path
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
export async function execute(job, signal, save, mask) {
  const tool = executable(job.agent)
  if (!tool) throw Error('未安装 ' + job.agent)
  const git = (cwd, ...args) => run('git', args, cwd, signal)
  if (!job.base) {
    job.log = '正在复制本地仓库 HEAD…\n'
    await git(job.repo, 'clone', '--no-hardlinks', '--quiet', '--', job.repo, job.dir)
    await git(job.dir, 'remote', 'remove', 'origin')
    job.base = await git(job.dir, 'rev-parse', 'HEAD')
  }
  const base = job.base
  job.log += job.agent + ' · ' + base.slice(0, 8) + '\n'
  save()
  const prompt =
    '在当前独立副本内完成任务，不推送、不访问副本外文件。结束时说明结果、修改和测试。\n' +
    job.text +
    (job.feedback ? '\n请在现有变更上继续。修改意见：' + job.feedback : '')
  let raw = job.log
  const output = await run(tool, commands[job.agent](prompt), job.dir, signal, (d) => {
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
