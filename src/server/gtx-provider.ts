const GTX_PANEL_ORIGIN = 'https://gamepanel.gtxgaming.co.uk'
const REQUEST_TIMEOUT_MS = 15_000

type FetchLike = typeof fetch

export interface GtxProviderConfig {
  serviceId: number
  serviceName: string
  panelUrl: string
  username: string
  password: string
}

export interface GtxRestartResult {
  serviceId: number
  serviceName: string
  panelUrl: string
  providerAcknowledgement: 'accepted' | 'timeout'
  requestedAt: string
  acceptedAt?: string
}

export interface GtxVerificationResult {
  serviceId: number
  serviceName: string
  panelUrl: string
  verifiedAt: string
}

function decodeHtml(value: string): string {
  return value.replace(/&(#x?[0-9a-f]+|amp|quot|apos|lt|gt);/gi, (match, entity: string) => {
    const named: Record<string, string> = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>' }
    const normalized = entity.toLowerCase()
    if (named[normalized]) return named[normalized]
    const radix = normalized.startsWith('#x') ? 16 : 10
    const digits = normalized.replace(/^#x?/, '')
    const codePoint = Number.parseInt(digits, radix)
    return Number.isFinite(codePoint) ? String.fromCodePoint(codePoint) : match
  })
}

function attributes(tag: string): Record<string, string> {
  const result: Record<string, string> = {}
  for (const match of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)) {
    result[match[1].toLowerCase()] = decodeHtml(match[2] ?? match[3] ?? match[4] ?? '')
  }
  return result
}

function loginFields(html: string): URLSearchParams {
  const fields = new URLSearchParams()
  for (const match of html.matchAll(/<input\b[^>]*>/gi)) {
    const input = attributes(match[0])
    if (input.name) fields.set(input.name, input.value ?? '')
  }
  if (!fields.has('__RequestVerificationToken')) {
    throw new Error('GTX login verification token was not found')
  }
  return fields
}

function loginAction(html: string, fallback: URL): URL {
  for (const match of html.matchAll(/<form\b[^>]*>/gi)) {
    const form = attributes(match[0])
    if (!form.action) continue
    const candidate = new URL(form.action, fallback)
    if (candidate.origin === GTX_PANEL_ORIGIN && candidate.pathname.toLowerCase() === '/login') return candidate
  }
  return fallback
}

function visibleText(html: string): string {
  return decodeHtml(html.replace(/<script\b[\s\S]*?<\/script>/gi, ' ').replace(/<style\b[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim()
}

function hasExactHeading(html: string, expected: string): boolean {
  for (const match of html.matchAll(/<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]>/gi)) {
    if (visibleText(match[1]) === expected) return true
  }
  return false
}

function explicitCallbackFailure(payload: unknown): boolean {
  const value = payload && typeof payload === 'object' && 'd' in payload
    ? (payload as { d?: unknown }).d
    : payload
  if (value === false) return true
  if (!value || typeof value !== 'object') return false
  const record = value as Record<string, unknown>
  return record.success === false || record.Success === false || record.ok === false
}

function isRequestTimeout(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const { name, message } = error as { name?: unknown; message?: unknown }
  if (name === 'TimeoutError') return true
  return name === 'AbortError' && typeof message === 'string' && /abort|timeout/i.test(message)
}

class CookieJar {
  private readonly cookies = new Map<string, string>()

  capture(headers: Headers) {
    const setCookies = (headers as Headers & { getSetCookie?: () => string[] }).getSetCookie?.()
      ?? (headers.get('set-cookie') ? [headers.get('set-cookie') as string] : [])
    for (const setCookie of setCookies) {
      const firstPart = setCookie.split(';', 1)[0]
      const separator = firstPart.indexOf('=')
      if (separator < 1) continue
      const name = firstPart.slice(0, separator).trim()
      const value = firstPart.slice(separator + 1).trim()
      if (value) this.cookies.set(name, value)
      else this.cookies.delete(name)
    }
  }

  header(): string {
    return [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ')
  }
}

function assertConfig(config: GtxProviderConfig): URL {
  if (!Number.isInteger(config.serviceId) || config.serviceId <= 0) throw new Error('GTX service ID is not configured')
  if (!config.serviceName.trim()) throw new Error('GTX service name is not configured')
  if (!config.username || !config.password) throw new Error('GTX panel credentials are not configured')
  const serviceUrl = new URL(config.panelUrl)
  if (serviceUrl.origin !== GTX_PANEL_ORIGIN || serviceUrl.pathname !== `/Service/Home/${config.serviceId}`) {
    throw new Error('GTX panel URL does not match the configured service ID')
  }
  return serviceUrl
}

export function gtxProviderConfigured(config: GtxProviderConfig): boolean {
  try {
    assertConfig(config)
    return true
  } catch {
    return false
  }
}

export class GtxProviderClient {
  private readonly serviceUrl: URL
  private readonly cookies = new CookieJar()

  constructor(
    private readonly config: GtxProviderConfig,
    private readonly fetcher: FetchLike = fetch,
  ) {
    this.serviceUrl = assertConfig(config)
  }

  private async request(url: URL, init: RequestInit = {}): Promise<Response> {
    if (url.origin !== GTX_PANEL_ORIGIN) throw new Error('Refusing a GTX request outside the pinned panel origin')
    const headers = new Headers(init.headers)
    const cookie = this.cookies.header()
    if (cookie) headers.set('Cookie', cookie)
    const response = await this.fetcher(url, {
      ...init,
      headers,
      redirect: 'manual',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
    this.cookies.capture(response.headers)
    return response
  }

  private async login() {
    const loginUrl = new URL('/Login', GTX_PANEL_ORIGIN)
    loginUrl.searchParams.set('ReturnUrl', this.serviceUrl.pathname)
    const loginPage = await this.request(loginUrl, { headers: { Accept: 'text/html' } })
    if (!loginPage.ok) throw new Error('GTX login page was unavailable')

    const html = await loginPage.text()
    const fields = loginFields(html)
    fields.set('UserName', this.config.username)
    fields.set('Password', this.config.password)
    fields.set('RememberMe', 'false')

    const action = loginAction(html, loginUrl)
    const response = await this.request(action, {
      method: 'POST',
      headers: {
        Accept: 'text/html,application/xhtml+xml',
        'Content-Type': 'application/x-www-form-urlencoded',
        Origin: GTX_PANEL_ORIGIN,
        Referer: loginUrl.href,
      },
      body: fields.toString(),
    })
    if (response.status >= 400) throw new Error('GTX panel authentication failed')
    await response.arrayBuffer()
  }

  private async verifyTarget() {
    const response = await this.request(this.serviceUrl, { headers: { Accept: 'text/html' } })
    if (!response.ok) throw new Error('GTX service page was unavailable after authentication')
    const html = await response.text()
    const text = visibleText(html)
    if (/name\s*=\s*["'](?:UserName|Password)["']/i.test(html)) {
      throw new Error('GTX panel authentication did not establish a service session')
    }
    const decodedHtml = decodeHtml(html)
    const hasServiceName = hasExactHeading(html, this.config.serviceName) || decodedHtml.includes(this.config.serviceName)
    const hasServiceId = text.includes(`Service #${this.config.serviceId}`)
      || new RegExp(`(?:serviceId|serviceid|Service/Home)[^0-9]{0,8}${this.config.serviceId}(?:[^0-9]|$)`).test(decodedHtml)
    if (!hasServiceName || !hasServiceId) {
      throw new Error('GTX service identity did not match the configured restart target')
    }
  }

  async verify(): Promise<GtxVerificationResult> {
    await this.login()
    await this.verifyTarget()
    return {
      serviceId: this.config.serviceId,
      serviceName: this.config.serviceName,
      panelUrl: this.serviceUrl.href,
      verifiedAt: new Date().toISOString(),
    }
  }

  async restart(): Promise<GtxRestartResult> {
    const verified = await this.verify()

    const callbackUrl = new URL('/Aspx/Interface/Base/CallBacks/ServiceManager.aspx/Restart', GTX_PANEL_ORIGIN)
    const requestedAt = new Date().toISOString()
    let response: Response
    try {
      response = await this.request(callbackUrl, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json; charset=utf-8',
          Origin: GTX_PANEL_ORIGIN,
          Referer: this.serviceUrl.href,
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({ serviceId: this.config.serviceId }),
      })
    } catch (error) {
      if (!isRequestTimeout(error)) throw error
      return {
        serviceId: verified.serviceId,
        serviceName: verified.serviceName,
        panelUrl: verified.panelUrl,
        providerAcknowledgement: 'timeout',
        requestedAt,
      }
    }
    if (!response.ok) throw new Error('GTX rejected the restart request')

    const contentType = response.headers.get('content-type') ?? ''
    const body = await response.text()
    if (/text\/html/i.test(contentType) || /^\s*</.test(body)) {
      throw new Error('GTX restart request returned an unexpected sign-in page')
    }
    if (body.trim()) {
      try {
        if (explicitCallbackFailure(JSON.parse(body))) throw new Error('GTX rejected the restart request')
      } catch (error) {
        if (error instanceof SyntaxError) throw new Error('GTX restart response was not valid JSON')
        throw error
      }
    }

    return {
      serviceId: verified.serviceId,
      serviceName: verified.serviceName,
      panelUrl: verified.panelUrl,
      providerAcknowledgement: 'accepted',
      requestedAt,
      acceptedAt: new Date().toISOString(),
    }
  }
}
