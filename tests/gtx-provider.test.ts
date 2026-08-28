import { describe, expect, it, vi } from 'vitest'
import { GtxProviderClient, gtxProviderConfigured, type GtxProviderConfig } from '../src/server/gtx-provider.js'

const config: GtxProviderConfig = {
  serviceId: 876808,
  serviceName: 'Doomed Gaming',
  panelUrl: 'https://gamepanel.gtxgaming.co.uk/Service/Home/876808',
  username: 'panel-user',
  password: 'panel-password',
}

function urlOf(input: string | URL | Request): URL {
  return new URL(input instanceof Request ? input.url : input)
}

describe('GTX provider restart client', () => {
  it('authenticates, proves the exact service identity, then calls the official restart callback', async () => {
    const fetcher = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = urlOf(input)
      if (url.pathname === '/Login' && !init?.method) {
        expect(url.searchParams.get('ReturnUrl')).toBe('/Service/Home/876808')
        return new Response(`
          <form method="post" action="/Login?ReturnUrl=%2FService%2FHome%2F876808">
            <input name="__RequestVerificationToken" value="csrf-token">
            <input name="__encrypted_RequireToken" value="encrypted-token">
          </form>
        `, { status: 200, headers: { 'Set-Cookie': 'Antiforgery=one; Path=/; Secure; HttpOnly' } })
      }
      if (url.pathname === '/Login' && init?.method === 'POST') {
        const fields = new URLSearchParams(String(init.body))
        expect(fields.get('__RequestVerificationToken')).toBe('csrf-token')
        expect(fields.get('__encrypted_RequireToken')).toBe('encrypted-token')
        expect(fields.get('UserName')).toBe(config.username)
        expect(fields.get('Password')).toBe(config.password)
        expect(new Headers(init.headers).get('cookie')).toContain('Antiforgery=one')
        return new Response('', { status: 302, headers: { 'Set-Cookie': 'Auth=two; Path=/; Secure; HttpOnly' } })
      }
      if (url.pathname === '/Service/Home/876808') {
        const cookie = new Headers(init?.headers).get('cookie') ?? ''
        expect(cookie).toContain('Antiforgery=one')
        expect(cookie).toContain('Auth=two')
        return new Response('<main><h1>Doomed Gaming</h1><p>Service #876808</p></main>', { status: 200 })
      }
      if (url.pathname.endsWith('/ServiceManager.aspx/Restart')) {
        expect(init?.method).toBe('POST')
        expect(JSON.parse(String(init?.body))).toEqual({ serviceId: 876808 })
        expect(new Headers(init?.headers).get('referer')).toBe(config.panelUrl)
        return Response.json({ d: true })
      }
      throw new Error(`Unexpected test URL: ${url.pathname}`)
    })

    const result = await new GtxProviderClient(config, fetcher as typeof fetch).restart()
    expect(result).toMatchObject({
      serviceId: 876808,
      serviceName: 'Doomed Gaming',
      panelUrl: config.panelUrl,
      providerAcknowledgement: 'accepted',
    })
    expect(result.acceptedAt).toBeTruthy()
    expect(fetcher).toHaveBeenCalledTimes(4)
  })

  it('returns an indeterminate acknowledgement when only the restart callback times out', async () => {
    const fetcher = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = urlOf(input)
      if (url.pathname === '/Login' && !init?.method) {
        return new Response('<form action="/Login"><input name="__RequestVerificationToken" value="token"></form>')
      }
      if (url.pathname === '/Login') return new Response('', { status: 302, headers: { 'Set-Cookie': 'Auth=two; Path=/' } })
      if (url.pathname === '/Service/Home/876808') {
        return new Response('<h1>Doomed Gaming</h1><p>Service #876808</p>')
      }
      if (url.pathname.endsWith('/ServiceManager.aspx/Restart')) {
        throw new DOMException('The operation was aborted due to timeout', 'TimeoutError')
      }
      throw new Error(`Unexpected test URL: ${url.pathname}`)
    })

    const result = await new GtxProviderClient(config, fetcher as typeof fetch).restart()
    expect(result).toMatchObject({
      serviceId: 876808,
      serviceName: 'Doomed Gaming',
      providerAcknowledgement: 'timeout',
    })
    expect(result.acceptedAt).toBeUndefined()
    expect(result.requestedAt).toBeTruthy()
  })

  it('still fails on a non-timeout restart callback error', async () => {
    const fetcher = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = urlOf(input)
      if (url.pathname === '/Login' && !init?.method) {
        return new Response('<form action="/Login"><input name="__RequestVerificationToken" value="token"></form>')
      }
      if (url.pathname === '/Login') return new Response('', { status: 302, headers: { 'Set-Cookie': 'Auth=two; Path=/' } })
      if (url.pathname === '/Service/Home/876808') {
        return new Response('<h1>Doomed Gaming</h1><p>Service #876808</p>')
      }
      if (url.pathname.endsWith('/ServiceManager.aspx/Restart')) throw new TypeError('network unavailable')
      throw new Error(`Unexpected test URL: ${url.pathname}`)
    })

    await expect(new GtxProviderClient(config, fetcher as typeof fetch).restart())
      .rejects.toThrow('network unavailable')
  })

  it('refuses to call restart when the service identity does not match', async () => {
    const paths: string[] = []
    const fetcher = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = urlOf(input)
      paths.push(url.pathname)
      if (url.pathname === '/Login' && !init?.method) {
        return new Response('<form action="/Login"><input name="__RequestVerificationToken" value="token"></form>')
      }
      if (url.pathname === '/Login') return new Response('', { status: 302, headers: { 'Set-Cookie': 'Auth=two; Path=/' } })
      if (url.pathname === '/Service/Home/876808') {
        return new Response('<h1>Different Server</h1><p>Service #876808</p>')
      }
      throw new Error('The restart callback must not be reached')
    })

    await expect(new GtxProviderClient(config, fetcher as typeof fetch).restart())
      .rejects.toThrow('service identity did not match')
    expect(paths).not.toContain('/Aspx/Interface/Base/CallBacks/ServiceManager.aspx/Restart')
  })

  it('can verify the signed-in target without calling restart', async () => {
    const paths: string[] = []
    const fetcher = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = urlOf(input)
      paths.push(url.pathname)
      if (url.pathname === '/Login' && !init?.method) {
        return new Response('<form action="/Login"><input name="__RequestVerificationToken" value="token"></form>')
      }
      if (url.pathname === '/Login') return new Response('', { status: 302, headers: { 'Set-Cookie': 'Auth=two; Path=/' } })
      if (url.pathname === '/Service/Home/876808') {
        return new Response('<h1>Doomed Gaming</h1><p>Service #876808</p>')
      }
      throw new Error('The restart callback must not be reached')
    })

    const result = await new GtxProviderClient(config, fetcher as typeof fetch).verify()
    expect(result).toMatchObject({ serviceId: 876808, serviceName: 'Doomed Gaming', panelUrl: config.panelUrl })
    expect(paths).toHaveLength(3)
    expect(paths).not.toContain('/Aspx/Interface/Base/CallBacks/ServiceManager.aspx/Restart')
  })

  it('requires the pinned GTX origin and matching service path', () => {
    expect(gtxProviderConfigured(config)).toBe(true)
    expect(gtxProviderConfigured({ ...config, panelUrl: 'https://example.com/Service/Home/876808' })).toBe(false)
    expect(gtxProviderConfigured({ ...config, panelUrl: 'https://gamepanel.gtxgaming.co.uk/Service/Home/1' })).toBe(false)
  })
})
