import { generate } from './network.js'

function diagnosis(error) {
  const code = error.status
  if (code === 401) return '认证失败，请核对 API Key'
  if (code === 403) return '访问受限，请核对模型权限和地区'
  if (code === 404) return '检查 API 地址、协议和模型 ID'
  if (code === 429) return '请求受限，请检查额度或稍后重试'
  if (code >= 500) return '服务或网关异常'
  if (code) return '请求未被接受，请检查参数'
  if (error.name === 'TimeoutError') return '等待超时，请检查网络和代理'
  const reason = error.cause?.code || error.code || error.message
  if (/ENOTFOUND|EAI_AGAIN|DNS|hostname|主机名/i.test(reason)) return '域名解析失败，请检查 DNS'
  if (/CERT|TLS|SSL|证书/i.test(reason)) return 'TLS 连接失败，请检查证书或系统时间'
  if (/ECONNREFUSED|connect to|连接到/i.test(reason)) return '连接被拒绝，请检查端口和代理'
  if (error.name === 'AbortError') return '已停止'
  return '请检查网络、代理和流式协议'
}

export async function requestModel(model, messages, stats, output, signal = AbortSignal.timeout(1800000)) {
  const start = Date.now()
  const result = { at: start, ok: false }
  const first = new AbortController()
  const timeout = setTimeout(() => first.abort(new DOMException('首字超时', 'TimeoutError')), 45000)
  const combined = AbortSignal.any([signal, first.signal])
  const tokens = {}
  try {
    const value = await generate(
      model,
      model.key,
      messages,
      (chunk) => {
        clearTimeout(timeout)
        result.first ??= Date.now() - start
        output?.(chunk)
      },
      combined,
      tokens,
    )
    combined.throwIfAborted()
    result.ok = true
    return value
  } catch (e) {
    const cause = combined.aborted ? combined.reason : e
    result.hint = diagnosis(cause)
    result.http = cause.status
    const transient =
      cause.status === 429 ||
      cause.status === 408 ||
      cause.status >= 500 ||
      first.signal.aborted ||
      (cause.name === 'TypeError' && cause.message === 'fetch failed') ||
      cause.transport
    throw Object.assign(Error((result.http ? 'HTTP ' + result.http + ' · ' : '') + result.hint), {
      retry: !!transient && !signal.aborted && result.first === undefined,
    })
  } finally {
    clearTimeout(timeout)
    stats.last = { ...result, elapsed: Date.now() - start }
    stats.calls++
    if (result.ok) stats.success++
    if (tokens.total !== undefined) {
      stats.tokens += tokens.total
      stats.reported++
    }
  }
}
