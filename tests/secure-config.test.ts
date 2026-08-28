import { mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { applySecureConfig, buildInitialSecureConfig, loadSecureConfig, saveSecureConfig } from '../src/server/secure-config.js'

describe('encrypted secure configuration', () => {
  it('encrypts values at rest and restricts directory and file permissions', () => {
    const directory = mkdtempSync(join(tmpdir(), 'pz-rcon-secure-'))
    const secret = 'a-secret-that-must-not-appear-in-the-file'
    saveSecureConfig({ DASHBOARD_PASSWORD: secret, PZ_RCON_PORT: '27015', UNKNOWN: 'ignored' }, directory)

    expect(loadSecureConfig(directory)).toEqual({ DASHBOARD_PASSWORD: secret, PZ_RCON_PORT: '27015' })
    expect(readFileSync(join(directory, 'config.enc.json'), 'utf8')).not.toContain(secret)
    expect(statSync(directory).mode & 0o777).toBe(0o700)
    expect(statSync(join(directory, 'master.key')).mode & 0o777).toBe(0o600)
    expect(statSync(join(directory, 'config.enc.json')).mode & 0o777).toBe(0o600)
  })

  it('fills missing process values without overriding explicit deployment settings', () => {
    const directory = mkdtempSync(join(tmpdir(), 'pz-rcon-secure-'))
    saveSecureConfig({ DASHBOARD_PASSWORD: 'stored-password', PZ_RCON_PORT: '27015' }, directory)
    const environment = { PZ_SECURE_CONFIG_DIR: directory, DASHBOARD_PASSWORD: 'environment-password' } as NodeJS.ProcessEnv

    const state = applySecureConfig(environment)

    expect(state.configured).toBe(true)
    expect(environment.DASHBOARD_PASSWORD).toBe('environment-password')
    expect(environment.PZ_RCON_PORT).toBe('27015')
  })

  it('fails closed when ciphertext is modified', () => {
    const directory = mkdtempSync(join(tmpdir(), 'pz-rcon-secure-'))
    saveSecureConfig({ DASHBOARD_PASSWORD: 'stored-password' }, directory)
    const path = join(directory, 'config.enc.json')
    const payload = JSON.parse(readFileSync(path, 'utf8'))
    payload.ciphertext = `${payload.ciphertext.slice(0, -2)}AA`
    writeFileSync(path, JSON.stringify(payload), { mode: 0o600 })

    expect(() => loadSecureConfig(directory)).toThrow()
  })

  it('accepts browser number fields and generates independent session secrets', () => {
    const config = buildInitialSecureConfig({
      DASHBOARD_PASSWORD: 'a-long-dashboard-password',
      DASHBOARD_SESSION_SECRET: '',
      PZ_RCON_HOST: '127.0.0.1',
      PZ_RCON_PORT: 27015,
      PZ_RCON_PASSWORD: 'a-rcon-password',
      PZ_RCON_POLL_SECONDS: 5,
      PZ_PLAYER_AUTH_ENABLED: true,
      PZ_PLAYER_SESSION_SECRET: '',
    })

    expect(config.PZ_RCON_PORT).toBe('27015')
    expect(config.PZ_RCON_POLL_SECONDS).toBe('5')
    expect(config.PZ_PLAYER_AUTH_ENABLED).toBe('true')
    expect(config.DASHBOARD_SESSION_SECRET).toHaveLength(43)
    expect(config.PZ_PLAYER_SESSION_SECRET).toHaveLength(43)
    expect(config.PZ_PLAYER_SESSION_SECRET).not.toBe(config.DASHBOARD_SESSION_SECRET)
  })

  it('adds default remote server configuration paths when FTP is configured', () => {
    const config = buildInitialSecureConfig({
      DASHBOARD_PASSWORD: 'a-long-dashboard-password',
      PZ_RCON_HOST: '127.0.0.1',
      PZ_RCON_PORT: 27015,
      PZ_RCON_PASSWORD: 'a-rcon-password',
      PZ_TELEMETRY_FTP_HOST: 'ftp.example.test',
      PZ_TELEMETRY_FTP_USER: 'operator',
      PZ_TELEMETRY_FTP_PASSWORD: 'secret',
    })

    expect(config.PZ_CONFIG_FTP_PATH).toBe('Server/servertest.ini')
    expect(config.PZ_SANDBOX_FTP_PATH).toBe('Server/servertest_SandboxVars.lua')
    expect(config.PZ_TELEMETRY_FTP_PATH).toBe('Lua/PZRconAdminTelemetry/players.txt')
    expect(config.PZ_TELEMETRY_FTP_POLL_SECONDS).toBe('5')
  })

  it('uses the SFTP default port and requires a pinned host key', () => {
    const base = {
      DASHBOARD_PASSWORD: 'a-long-dashboard-password',
      PZ_RCON_HOST: '127.0.0.1',
      PZ_RCON_PORT: 27015,
      PZ_RCON_PASSWORD: 'a-rcon-password',
      PZ_TELEMETRY_FILE_TRANSPORT: 'sftp',
      PZ_TELEMETRY_FTP_HOST: 'sftp.example.test',
    }

    expect(() => buildInitialSecureConfig(base)).toThrow('host-key fingerprint')
    const config = buildInitialSecureConfig({
      ...base,
      PZ_TELEMETRY_SFTP_HOST_KEY_SHA256: 'SHA256:H2X+5KSiOa1EfIdan/T3vxWRGGoJ6e8kJedtn0XlHhE=',
    })
    expect(config.PZ_TELEMETRY_FILE_TRANSPORT).toBe('sftp')
    expect(config.PZ_TELEMETRY_FTP_PORT).toBe('22')
  })

  it('migrates the unsupported legacy telemetry filename and preserves custom paths', () => {
    const base = {
      DASHBOARD_PASSWORD: 'a-long-dashboard-password',
      PZ_RCON_HOST: '127.0.0.1',
      PZ_RCON_PORT: 27015,
      PZ_RCON_PASSWORD: 'a-rcon-password',
      PZ_TELEMETRY_FTP_HOST: 'ftp.example.test',
    }
    expect(buildInitialSecureConfig({
      ...base,
      PZ_TELEMETRY_FTP_PATH: 'Lua/PZRconAdminTelemetry/players.json',
    }).PZ_TELEMETRY_FTP_PATH).toBe('Lua/PZRconAdminTelemetry/players.txt')
    expect(buildInitialSecureConfig({
      ...base,
      PZ_TELEMETRY_FTP_PATH: 'custom/snapshot.txt',
    }).PZ_TELEMETRY_FTP_PATH).toBe('custom/snapshot.txt')
  })

  it('rejects an RCON poll interval below the supported five-second minimum', () => {
    expect(() => buildInitialSecureConfig({
      DASHBOARD_PASSWORD: 'a-long-dashboard-password',
      PZ_RCON_HOST: '127.0.0.1',
      PZ_RCON_PORT: 27015,
      PZ_RCON_PASSWORD: 'a-rcon-password',
      PZ_RCON_POLL_SECONDS: 4,
    })).toThrow('RCON poll interval must be at least 5 seconds')
  })

  it('rejects a Discord channel URL where a secret webhook URL is required', () => {
    expect(() => buildInitialSecureConfig({
      DASHBOARD_PASSWORD: 'a-long-dashboard-password',
      PZ_RCON_HOST: '127.0.0.1',
      PZ_RCON_PORT: 27015,
      PZ_RCON_PASSWORD: 'a-rcon-password',
      PZ_DISCORD_MOD_WEBHOOK_URL: 'https://discord.com/channels/1069116248417386536/1531752683621584946',
    })).toThrow('channel webhook URL')
  })

  it('requires and normalizes a public Admin URL with the Discord webhook', () => {
    const base = {
      DASHBOARD_PASSWORD: 'a-long-dashboard-password',
      PZ_RCON_HOST: '127.0.0.1',
      PZ_RCON_PORT: 27015,
      PZ_RCON_PASSWORD: 'a-rcon-password',
      PZ_DISCORD_MOD_WEBHOOK_URL: 'https://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz_123456',
    }
    expect(() => buildInitialSecureConfig(base)).toThrow('Public Admin URL is required')
    expect(buildInitialSecureConfig({ ...base, PZ_ADMIN_PUBLIC_URL: 'https://pz.example.test/old/path?query=true' }).PZ_ADMIN_PUBLIC_URL)
      .toBe('https://pz.example.test/')
  })
})
