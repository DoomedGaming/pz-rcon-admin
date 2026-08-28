import { describe, expect, it, vi } from 'vitest'
import type { Writable } from 'node:stream'
import { StartupLogMonitor, inspectStartupLog, type StartupLogConfig } from '../src/server/startup-log.js'

const config: StartupLogConfig = {
  transport: 'sftp',
  host: 'sftp.example.test',
  port: 22,
  user: 'operator',
  password: 'private-password',
  secure: false,
  hostKeySha256: 'SHA256:H2X+5KSiOa1EfIdan/T3vxWRGGoJ6e8kJedtn0XlHhE=',
  directory: 'server/World/Logs',
  expectedWorld: 'servertest',
  expectedRconPort: 17000,
}

describe('Project Zomboid startup-log monitor', () => {
  it('requires the restored world, server-ready marker, and exact RCON port', () => {
    const status = inspectStartupLog([
      'Loading WorldDictionary:D:\\TCAFiles\\World\\Saves\\Multiplayer\\servertest\\WorldDictionary.bin',
      '*** SERVER STARTED ****',
      'RCON: listening on port 17000',
    ].join('\n'), 'servertest', 17000)

    expect(status).toMatchObject({
      state: 'ready',
      worldLoaded: true,
      serverStarted: true,
      rconListening: true,
      rconPort: 17000,
    })
  })

  it('does not reuse the previous process log', async () => {
    const list = vi.fn().mockResolvedValue([{
      name: '2026-08-27_22-50_DebugLog-server.txt',
      type: 'file',
      size: 2_000_000,
      modifiedAtMs: Date.parse('2026-08-28T02:46:00Z'),
    }])
    const downloadTo = vi.fn()
    const monitor = new StartupLogMonitor(config, () => ({
      access: vi.fn().mockResolvedValue(undefined),
      list,
      downloadTo,
      close: vi.fn().mockResolvedValue(undefined),
    }))

    const status = await monitor.inspect({
      fileName: '2026-08-27_22-50_DebugLog-server.txt',
      size: 2_000_000,
      modifiedAtMs: Date.parse('2026-08-28T02:46:00Z'),
    }, '2026-08-28T02:46:30Z')

    expect(status).toMatchObject({ state: 'waiting', freshLog: false })
    expect(downloadTo).not.toHaveBeenCalled()
  })

  it('reads a new process log and reports its startup progress', async () => {
    const client = {
      access: vi.fn().mockResolvedValue(undefined),
      list: vi.fn().mockResolvedValue([{
        name: '2026-08-27_22-52_DebugLog-server.txt',
        type: 'file',
        size: 2_100_000,
        modifiedAtMs: Date.parse('2026-08-28T02:53:00Z'),
      }]),
      downloadTo: vi.fn(async (destination: Writable | string, _remotePath: string) => {
        if (typeof destination === 'string') throw new Error('Expected a writable destination')
        destination.write([
          'Loading WorldDictionary:D:\\TCAFiles\\World\\Saves\\Multiplayer\\servertest\\WorldDictionary.bin',
          '*** SERVER STARTED ****',
          'RCON: listening on port 17000',
        ].join('\n'))
        destination.end()
      }),
      close: vi.fn().mockResolvedValue(undefined),
    }
    const monitor = new StartupLogMonitor(config, () => client)

    const status = await monitor.inspect({
      fileName: '2026-08-27_22-50_DebugLog-server.txt',
      size: 2_000_000,
    }, '2026-08-28T02:52:00Z')

    expect(status).toMatchObject({
      state: 'ready',
      freshLog: true,
      logFile: '2026-08-27_22-52_DebugLog-server.txt',
      rconPort: 17000,
    })
  })
})
