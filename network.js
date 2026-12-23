import { withFiles } from './attachments.js'
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createInterface } from 'node:readline'
import { Readable } from 'node:stream'

const helper = fileURLToPath(new URL('./build/transport', import.meta.url))
export function endpoint(value) {
  const u = new URL(value)
  if (
    u.username ||
    u.password ||
    u.search ||
    u.hash ||
    !(
      u.protocol === 'https:' ||
      (u.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname))
    )
  )
    throw Error('服务地址须为 HTTPS 或本机 HTTP')
  return u.href.replace(/\/+$/, '')
}
export function proxy(value) {
  if (['direct', 'system'].includes(value)) return value
  if (
    !/^(http|socks5):\/\/(?:\[[0-9a-f:]+\]|[\w.-]+):\d{1,5}$/i.test(value) ||
    Number(value.split(':').at(-1)) < 1
  )
    throw Error('请填写 http://主机:端口 或 socks5://主机:端口')
  new URL(value)
  return value
}
async function* bytes(url, headers, body, mode, signal) {
  let status, stream, proc, done
  if (mode === 'direct') {
    const response = await fetch(url, {
      method: body ? 'POST' : 'GET',
      body,
      headers,
      signal,
      redirect: 'error',
    })
    status = response.status
    stream = response.body
  } else {
    if (!existsSync(helper)) throw Error('请先构建 macOS 代理组件，或选择直连')
    proc = spawn(helper, [], { signal })
    let error = ''
    proc.stderr.on('data', (d) => (error += d))
    done = new Promise((resolve) => {
      proc.on('error', (e) => resolve(e.message))
      proc.on('close', (c) => resolve(c === 0 ? '' : error || '代理连接失败'))
    })
    proc.stdin.on('error', () => {})
    proc.stdin.end(JSON.stringify({ url, headers, body, proxy: mode }))
    stream = proc.stdout
  }
  let head = '',
    size = 0,
    failure = ''
  try {
    for await (let chunk of stream) {
      if (status === undefined) {
        const i = chunk.indexOf(10)
        if (i < 0) {
          head += chunk.toString()
          if (head.length > 16) throw Error('代理响应异常')
          continue
        }
        status = Number(head + chunk.subarray(0, i).toString())
        chunk = chunk.subarray(i + 1)
      }
      size += chunk.length
      if (size > 16 * 1024 * 1024) throw Error('响应超过 16 MB，请缩小请求范围')
      if (status >= 200 && status < 300) yield chunk
      else if (failure.length < 2048) failure += Buffer.from(chunk).toString()
    }
    const error = await done
    if (error) throw Object.assign(Error(error), { transport: true })
    if (!(status >= 200 && status < 300)) {
      let reason
      try {
        const data = JSON.parse(failure)
        reason = data.error?.message || data.message
      } catch {}
      throw Object.assign(
        Error('HTTP ' + status + ' ' + String(reason || '请求失败，请检查地址、权限及网络').slice(0, 240)),
        { status },
      )
    }
  } finally {
    if (proc && proc.exitCode === null) proc.kill()
  }
}
export async function generate(
  model,
  key,
  messages,
  onText,
  signal = AbortSignal.timeout(1800000),
  tokens = {},
) {
  messages = withFiles(model.type, messages, messages.at(-1)?.files)
  let url = model.url,
    headers = { 'Content-Type': 'application/json' },
    payload
  if (key) headers.Authorization = 'Bearer ' + key
  if (model.type === 'gemini') {
    delete headers.Authorization
    headers['x-goog-api-key'] = key
    url += '/models/' + encodeURIComponent(model.model) + ':streamGenerateContent?alt=sse'
    payload = {
      contents: messages
        .filter((m) => m.role !== 'system')
        .map((m) => ({
          role: m.role === 'assistant' ? 'model' : 'user',
          parts: Array.isArray(m.content) ? m.content : [{ text: m.content }],
        })),
    }
    if (messages[0].role === 'system') payload.systemInstruction = { parts: [{ text: messages[0].content }] }
  } else if (model.type === 'responses') {
    url += '/responses'
    payload = { model: model.model, input: messages, store: false, stream: true }
  } else {
    url += '/chat/completions'
    payload = {
      model: model.model,
      messages,
      stream: true,
      ...(model.usage ? { stream_options: { include_usage: true } } : {}),
    }
  }
  const source = Readable.from(bytes(url, headers, JSON.stringify(payload), model.proxy, signal), {
    objectMode: false,
  })
  const lines = createInterface({ input: source, crlfDelay: Infinity })
  let answer = ''
  try {
    for await (const line of lines) {
      if (!line.startsWith('data:')) continue
      const value = line.slice(5).trim()
      if (!value || value === '[DONE]') continue
      const data = JSON.parse(value)
      if (data.error || data.type === 'response.failed' || data.type === 'response.incomplete')
        throw Error('模型未完成输出，请检查模型和配额')
      const usage = data.usage ?? data.response?.usage ?? data.usageMetadata
      const total = usage?.total_tokens ?? usage?.totalTokenCount
      if (Number.isSafeInteger(total) && total >= 0) tokens.total = total
      const text =
        data.choices?.[0]?.delta?.content ??
        data.candidates?.[0]?.content?.parts
          ?.filter((p) => !p.thought)
          .map((p) => p.text)
          .join('') ??
        (data.type === 'response.output_text.delta' ? data.delta : '')
      if (text) {
        answer += text
        onText?.(text)
      }
    }
    if (!answer.trim()) throw Error('没有收到文本，请确认协议及模型支持流式输出')
    return answer
  } finally {
    source.destroy()
  }
}
export async function github(path, token, post, base = 'https://api.github.com') {
  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'Dawn-Community',
    'Content-Type': 'application/json',
  }
  if (token) headers.Authorization = 'Bearer ' + token
  const data = []
  for await (const d of bytes(
    base + path,
    headers,
    post && JSON.stringify(post),
    'direct',
    AbortSignal.timeout(30000),
  ))
    data.push(d)
  return JSON.parse(Buffer.concat(data).toString())
}
