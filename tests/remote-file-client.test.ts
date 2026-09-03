import { PassThrough, Readable } from 'node:stream'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const sftp = vi.hoisted(() => ({
  connect: vi.fn().mockResolvedValue(undefined),
  get: vi.fn().mockResolvedValue(Buffer.alloc(0)),
  put: vi.fn().mockResolvedValue('ok'),
  stat: vi.fn().mockResolvedValue({ size: 1234 }),
  list: vi.fn().mockResolvedValue([{ name: 'server.log', type: '-', size: 42, modifyTime: 123456789 }]),
  end: vi.fn().mockResolvedValue(true),
  destroy: vi.fn(),
}))

vi.mock('ssh2-sftp-client', () => ({
  default: class MockSftpClient {
    connect = sftp.connect
    get = sftp.get
    put = sftp.put
    stat = sftp.stat
    list = sftp.list
    end = sftp.end
    client = { destroy: sftp.destroy }
  },
}))

import { createRemoteFileClient, normalizeRemoteFileTransport } from '../src/server/remote-file-client.js'

describe('remote server-file client', () => {
  beforeEach(() => vi.clearAllMocks())
  afterEach(() => vi.useRealTimers())

  it('keeps FTP as the backward-compatible default', () => {
    expect(normalizeRemoteFileTransport(undefined)).toBe('ftp')
    expect(normalizeRemoteFileTransport('ftps')).toBe('ftp')
    expect(normalizeRemoteFileTransport('sftp')).toBe('sftp')
  })

  it('uses password-authenticated SFTP with a pinned host key', async () => {
    const client = createRemoteFileClient('sftp')
    const fingerprint = 'SHA256:H2X+5KSiOa1EfIdan/T3vxWRGGoJ6e8kJedtn0XlHhE='

    await client.access({
      host: 'sftp.example.test',
      port: 8822,
      user: 'operator',
      password: 'private-password',
      secure: false,
      hostKeySha256: fingerprint,
    })

    const connectOptions = sftp.connect.mock.calls[0][0]
    expect(connectOptions).toMatchObject({
      host: 'sftp.example.test',
      port: 8822,
      username: 'operator',
      password: 'private-password',
      hostHash: 'sha256',
    })
    const fingerprintHex = Buffer.from(fingerprint.slice('SHA256:'.length), 'base64').toString('hex')
    expect(connectOptions.hostVerifier(fingerprintHex)).toBe(true)
    expect(connectOptions.hostVerifier('00'.repeat(32))).toBe(false)

    const destination = new PassThrough()
    await client.downloadTo(destination, 'World/Server/servertest.ini')
    await client.uploadFrom(Readable.from('request'), 'World/Lua/PZRconAdminTelemetry/control.txt')
    await expect(client.size('World/db/servertest.db')).resolves.toBe(1234)
    await expect(client.list('World/Logs')).resolves.toEqual([{
      name: 'server.log', type: 'file', size: 42, modifiedAtMs: 123456789,
    }])
    await client.close()

    expect(sftp.get).toHaveBeenCalledWith('World/Server/servertest.ini', destination)
    expect(sftp.put).toHaveBeenCalledWith(expect.any(Readable), 'World/Lua/PZRconAdminTelemetry/control.txt')
    expect(sftp.end).toHaveBeenCalledOnce()
  })

  it('refuses SFTP when the host key is missing or malformed', async () => {
    const missing = createRemoteFileClient('sftp')
    expect(() => missing.access({
      host: 'sftp.example.test', port: 22, user: 'operator', password: 'private-password', secure: false,
    })).toThrow('fingerprint is required')

    const malformed = createRemoteFileClient('sftp')
    expect(() => malformed.access({
      host: 'sftp.example.test', port: 22, user: 'operator', password: 'private-password', secure: false,
      hostKeySha256: 'SHA256:not-valid',
    })).toThrow('fingerprint is invalid')

    expect(sftp.connect).not.toHaveBeenCalled()
  })

  it('aborts an SFTP operation that never settles', async () => {
    vi.useFakeTimers()
    sftp.get.mockImplementationOnce(() => new Promise(() => {}))
    const client = createRemoteFileClient('sftp')
    const result = expect(client.downloadTo(new PassThrough(), 'World/Lua/PZRconAdminTelemetry/players.txt'))
      .rejects.toThrow('SFTP download timed out after 30 seconds')

    await vi.advanceTimersByTimeAsync(30_000)
    await result
    expect(sftp.destroy).toHaveBeenCalledOnce()
  })

  it('force-closes an SFTP connection when graceful shutdown stalls', async () => {
    vi.useFakeTimers()
    sftp.end.mockImplementationOnce(() => new Promise(() => {}))
    const client = createRemoteFileClient('sftp')
    const closing = client.close()

    await vi.advanceTimersByTimeAsync(5_000)
    await expect(closing).resolves.toBeUndefined()
    expect(sftp.destroy).toHaveBeenCalledOnce()
  })
})
