import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const DASHBOARD_PASSWORD = 'route-test-dashboard-password'
const RESTART_BRIDGE_TOKEN = 'route-test-restart-token-0123456789'
const nativeFetch = globalThis.fetch.bind(globalThis)
const providerRestart = vi.fn()

let server: Server
let baseUrl = ''
let scratch = ''
const localTileBytes = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

function request(path: string, options?: RequestInit) {
  return fetch(`${baseUrl}${path}`, { redirect: 'manual', ...options })
}

function jsonRequest(path: string, body: unknown, headers: Record<string, string> = {}) {
  return request(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  })
}

async function dashboardSessionCookie(): Promise<string> {
  const login = await jsonRequest('/api/login', { password: DASHBOARD_PASSWORD })
  expect(login.status).toBe(200)
  const cookie = login.headers.get('set-cookie') ?? ''
  expect(cookie).toContain('pz_admin_session=')
  expect(cookie).toContain('HttpOnly')
  return cookie.split(';')[0]
}

beforeAll(async () => {
  scratch = mkdtempSync(join(tmpdir(), 'pz-rcon-routes-'))
  process.env.DASHBOARD_ENV_FILE = join(scratch, 'no-env-file')
  process.env.PZ_SECURE_CONFIG_DIR = join(scratch, 'secure-config')
  process.env.DATA_PATH = join(scratch, 'dashboard.json')
  process.env.DASHBOARD_PASSWORD = DASHBOARD_PASSWORD
  process.env.DASHBOARD_SESSION_SECRET = 'route-test-session-secret-0123456789'
  process.env.PZ_RCON_HOST = '127.0.0.1'
  process.env.PZ_RCON_PORT = '27015'
  process.env.PZ_RCON_PASSWORD = 'route-test-rcon-password'
  process.env.PZ_DEMO = 'true'
  process.env.PZ_TELEMETRY_FTP_HOST = 'sftp.example.test'
  process.env.PZ_TELEMETRY_FTP_PORT = '22'
  process.env.PZ_TELEMETRY_FTP_USER = 'route-test-sftp-user'
  process.env.PZ_TELEMETRY_FTP_PASSWORD = 'route-test-sftp-password'
  process.env.PZ_TELEMETRY_FILE_TRANSPORT = 'sftp'
  process.env.PZ_TELEMETRY_SFTP_HOST_KEY_SHA256 = 'SHA256:H2X+5KSiOa1EfIdan/T3vxWRGGoJ6e8kJedtn0XlHhE='
  process.env.PZ_CONFIG_FTP_PATH = 'service/World/Server/servertest.ini'
  const restartTokenFile = join(scratch, 'restart-bridge-token')
  writeFileSync(restartTokenFile, RESTART_BRIDGE_TOKEN)
  process.env.PZ_RESTART_BRIDGE_TOKEN_FILE = restartTokenFile
  process.env.GTX_SERVICE_ID = '876808'
  process.env.GTX_SERVICE_NAME = 'Doomed Gaming'
  process.env.GTX_PANEL_URL = 'https://gamepanel.gtxgaming.co.uk/Service/Home/876808'
  process.env.GTX_PANEL_USER = 'route-test-panel-user'
  process.env.GTX_PANEL_PASSWORD = 'route-test-panel-password'
  const mapTileRoot = join(scratch, 'map-tiles')
  process.env.DASHBOARD_MAP_TILE_ROOT = mapTileRoot
  const localTileDirectory = join(mapTileRoot, '42.20', '15')
  mkdirSync(localTileDirectory, { recursive: true })
  writeFileSync(join(localTileDirectory, '46_26.png'), localTileBytes)
  writeFileSync(join(localTileDirectory, '47_26.png'), Buffer.alloc(1_048_577))

  const local422Directory = join(mapTileRoot, '42.22', '15')
  mkdirSync(local422Directory, { recursive: true })
  writeFileSync(join(local422Directory, '44_26.png'), localTileBytes)

  // The env above must be set before the config module first loads.
  const { createDashboardServer } = await import('../src/server/app.js')
  const { app, setupRequired } = createDashboardServer({
    requestRestart: () => {},
    gtxProviderFactory: () => ({ restart: providerRestart }),
  })
  expect(setupRequired).toBe(false)
  server = app.listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterAll(async () => {
  await new Promise((resolve) => server?.close(resolve))
  rmSync(scratch, { recursive: true, force: true })
})

describe('dashboard HTTP surface', () => {
  it('serves the health endpoint without authentication', async () => {
    const response = await request('/api/health')
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ok: true })
  })

  it('protects the internal GTX restart endpoint with its own bearer token', async () => {
    const response = await request('/api/internal/gtx/restart', { method: 'POST' })
    expect(response.status).toBe(401)
    expect(providerRestart).not.toHaveBeenCalled()
  })

  it('reports the authoritative RCON player count to the protected restart bridge', async () => {
    const response = await request('/api/internal/gtx/restart/status', {
      headers: { Authorization: `Bearer ${RESTART_BRIDGE_TOKEN}` },
    })
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      configured: true,
      target: { serviceId: 876808, serviceName: 'Doomed Gaming' },
      rcon: { connected: true, hostConfigured: true, players: 2 },
    })
  })

  it('refuses an authenticated GTX restart while players are connected', async () => {
    const response = await request('/api/internal/gtx/restart', {
      method: 'POST',
      headers: { Authorization: `Bearer ${RESTART_BRIDGE_TOKEN}` },
    })
    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({ players: 2 })
    expect(providerRestart).not.toHaveBeenCalled()
  })

  it('reports that setup is complete for an env-configured instance', async () => {
    const response = await request('/api/setup/status')
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ required: false, restartRequired: false })
  })

  it('describes an unauthenticated session without leaking configuration', async () => {
    const response = await request('/api/session')
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ authenticated: false, required: true, role: 'user' })
  })

  it('rejects staff endpoints and map tiles without a session', async () => {
    const overview = await request('/api/overview')
    expect(overview.status).toBe(401)
    const tile = await request('/map-tiles/42.22/15/44_26.png')
    expect(tile.status).toBe(401)
  })

  it('rejects player sign-in while the player portal is not configured', async () => {
    const response = await jsonRequest('/api/player/login', { username: 'somebody', password: 'irrelevant' })
    expect(response.status).toBe(503)
  })

  it('signs in with the bootstrap password and opens the staff surface', async () => {
    const sessionCookie = await dashboardSessionCookie()
    const overview = await request('/api/overview', { headers: { cookie: sessionCookie } })
    expect(overview.status).toBe(200)
    const body = await overview.json()
    expect(body.connection.mode).toBe('demo')
  })

  it.each(['42.20/15/46_26.png', '42.22/15/44_26.png'])('serves authenticated local tile %s with private browser caching', async (tilePath) => {
    const sessionCookie = await dashboardSessionCookie()
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('local tiles must not contact the fallback'))

    try {
      const response = await nativeFetch(`${baseUrl}/map-tiles/${tilePath}`, {
        headers: { cookie: sessionCookie },
      })
      expect(response.status).toBe(200)
      expect(response.headers.get('content-type')).toBe('image/png')
      expect(response.headers.get('cache-control')).toBe('private, max-age=86400, stale-while-revalidate=604800')
      expect(response.headers.get('cross-origin-resource-policy')).toBe('same-origin')
      expect(new Uint8Array(await response.arrayBuffer())).toEqual(localTileBytes)
      expect(fetchSpy).not.toHaveBeenCalled()
    } finally {
      fetchSpy.mockRestore()
    }
  })

  it('returns 404 for a missing Build 42.22 tile even when another build has that tile', async () => {
    const sessionCookie = await dashboardSessionCookie()
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('no upstream for Build 42.22'))
    try {
      const response = await nativeFetch(`${baseUrl}/map-tiles/42.22/15/46_26.png`, {
        headers: { cookie: sessionCookie },
      })
      expect(response.status).toBe(404)
      expect(fetchSpy).not.toHaveBeenCalled()
    } finally {
      fetchSpy.mockRestore()
    }
  })

  it('falls back to the allowlisted upstream when a local tile is absent', async () => {
    const sessionCookie = await dashboardSessionCookie()
    const tileBytes = Uint8Array.from([0xff, 0xd8, 0xff, 0xd9])
    const upstreamUrl = 'https://map.projectzomboid.com/maps/42.20.0/base_top/layer0_files/15/45_26.jpg'
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      expect(url).toBe(upstreamUrl)
      expect(init?.redirect).toBe('error')
      expect(new Headers(init?.headers).get('user-agent')).toBe('PZ-RCON-Admin/0.1 map tile gateway')
      return new Response(tileBytes, {
        status: 200,
        headers: { 'Content-Type': 'image/jpeg', 'Content-Length': String(tileBytes.byteLength) },
      })
    })

    try {
      const response = await nativeFetch(`${baseUrl}/map-tiles/42.20/15/45_26.png`, {
        headers: { cookie: sessionCookie },
      })
      expect(response.status).toBe(200)
      expect(response.headers.get('content-type')).toBe('image/jpeg')
      expect(new Uint8Array(await response.arrayBuffer())).toEqual(tileBytes)
      expect(fetchSpy).toHaveBeenCalledOnce()
    } finally {
      fetchSpy.mockRestore()
    }
  })

  it('rejects an oversized local tile without contacting the fallback', async () => {
    const sessionCookie = await dashboardSessionCookie()
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('invalid local tiles must not contact the fallback'))

    try {
      const response = await nativeFetch(`${baseUrl}/map-tiles/42.20/15/47_26.png`, {
        headers: { cookie: sessionCookie },
      })
      expect(response.status).toBe(502)
      expect(fetchSpy).not.toHaveBeenCalled()
    } finally {
      fetchSpy.mockRestore()
    }
  })

  it('rejects invalid or unavailable upstream tile responses', async () => {
    const sessionCookie = await dashboardSessionCookie()
    const upstreamResponses = [
      new Response(Uint8Array.from([1]), { status: 200, headers: { 'Content-Type': 'image/png' } }),
      new Response(Uint8Array.from([1]), { status: 200, headers: { 'Content-Type': 'image/jpeg', 'Content-Length': '1048577' } }),
      new Response(null, { status: 404 }),
    ]
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => upstreamResponses.shift()!)

    try {
      for (const expectedStatus of [502, 502, 404]) {
        const response = await nativeFetch(`${baseUrl}/map-tiles/42.20/15/45_27.png`, {
          headers: { cookie: sessionCookie },
        })
        expect(response.status).toBe(expectedStatus)
      }
      expect(fetchSpy).toHaveBeenCalledTimes(3)
    } finally {
      fetchSpy.mockRestore()
    }
  })

  it('locks the login endpoint after eight failures, even for the correct password', async () => {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const response = await jsonRequest('/api/login', { password: 'wrong-password' })
      expect(response.status).toBe(401)
    }
    const lockedOut = await jsonRequest('/api/login', { password: DASHBOARD_PASSWORD })
    expect(lockedOut.status).toBe(429)
  })
})
