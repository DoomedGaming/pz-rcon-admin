import { LimitedTextSink } from './limited-text-sink.js'
import { createRemoteFileClient, type RemoteFileClient, type RemoteFileTransport } from './remote-file-client.js'

const MAX_STARTUP_LOG_BYTES = 8 * 1024 * 1024
const DEBUG_LOG_NAME = /^\d{4}-\d{2}-\d{2}_\d{2}-\d{2}(?:_[^/]*)?_DebugLog-server\.txt$/i

export interface StartupLogConfig {
  transport?: RemoteFileTransport
  host: string
  port: number
  user: string
  password: string
  secure: boolean | 'implicit'
  hostKeySha256?: string
  directory: string
  expectedWorld: string
  expectedRconPort: number
}

export interface StartupLogBaseline {
  fileName?: string
  size?: number
  modifiedAtMs?: number
}

export interface StartupLogInspection {
  state: 'waiting' | 'ready'
  detail: string
  logFile?: string
  freshLog: boolean
  worldLoaded: boolean
  serverStarted: boolean
  rconListening: boolean
  rconPort?: number
}

function newestLog(entries: Awaited<ReturnType<RemoteFileClient['list']>>) {
  return entries
    .filter((entry) => entry.type === 'file' && DEBUG_LOG_NAME.test(entry.name))
    .sort((left, right) => (right.modifiedAtMs ?? 0) - (left.modifiedAtMs ?? 0) || right.name.localeCompare(left.name))[0]
}

function remotePath(directory: string, fileName: string): string {
  return `${directory.replace(/\/+$/, '')}/${fileName}`
}

function normalizedWorldPattern(world: string): RegExp {
  const escaped = world.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`Loading WorldDictionary:.*[\\\\/]${escaped}[\\\\/]WorldDictionary\\.bin`, 'i')
}

export function inspectStartupLog(text: string, expectedWorld: string, expectedRconPort: number): Omit<StartupLogInspection, 'logFile' | 'freshLog'> {
  const worldLoaded = normalizedWorldPattern(expectedWorld).test(text)
  const serverStarted = /\*{3}\s*SERVER STARTED\s*\*{4}/i.test(text)
  const rconMatch = text.match(/RCON:\s*listening on port\s+(\d+)/i)
  const rconPort = rconMatch ? Number.parseInt(rconMatch[1], 10) : undefined
  const rconListening = rconPort === expectedRconPort
  const ready = worldLoaded && serverStarted && rconListening

  let detail = 'Project Zomboid is writing a new startup log'
  if (worldLoaded) detail = 'Restored world loaded; waiting for the server-ready marker'
  if (serverStarted) detail = 'Project Zomboid reported SERVER STARTED; waiting for RCON'
  if (ready) detail = `Startup log confirmed SERVER STARTED and RCON on port ${expectedRconPort}`

  return {
    state: ready ? 'ready' : 'waiting',
    detail,
    worldLoaded,
    serverStarted,
    rconListening,
    rconPort,
  }
}

export function startupLogConfigured(config: StartupLogConfig): boolean {
  return Boolean(
    config.host
    && config.user
    && config.password
    && config.directory
    && config.expectedWorld
    && Number.isInteger(config.expectedRconPort)
    && config.expectedRconPort > 0,
  )
}

export class StartupLogMonitor {
  constructor(
    private readonly config: StartupLogConfig,
    private readonly clientFactory: () => Pick<RemoteFileClient, 'access' | 'downloadTo' | 'list' | 'close'> = () => createRemoteFileClient(config.transport ?? 'ftp'),
  ) {
    if (!startupLogConfigured(config)) throw new Error('Project Zomboid startup-log monitoring is not configured')
  }

  private async withClient<T>(operation: (client: Pick<RemoteFileClient, 'downloadTo' | 'list'>) => Promise<T>): Promise<T> {
    const client = this.clientFactory()
    try {
      await client.access({
        host: this.config.host,
        port: this.config.port,
        user: this.config.user,
        password: this.config.password,
        secure: this.config.secure,
        hostKeySha256: this.config.hostKeySha256,
      })
      return await operation(client)
    } finally {
      await client.close()
    }
  }

  async captureBaseline(): Promise<StartupLogBaseline> {
    return this.withClient(async (client) => {
      const current = newestLog(await client.list(this.config.directory))
      return current
        ? { fileName: current.name, size: current.size, modifiedAtMs: current.modifiedAtMs }
        : {}
    })
  }

  async inspect(baseline: StartupLogBaseline, requestedAt: string): Promise<StartupLogInspection> {
    const requestedAtMs = Date.parse(requestedAt)
    if (!Number.isFinite(requestedAtMs)) throw new Error('Restart request time is invalid')

    return this.withClient(async (client) => {
      const current = newestLog(await client.list(this.config.directory))
      const modifiedAfterRequest = current?.modifiedAtMs === undefined || current.modifiedAtMs >= requestedAtMs - 5_000
      const changedFromBaseline = Boolean(current) && (
        !baseline.fileName
        || current.name !== baseline.fileName
        || current.size < (baseline.size ?? 0)
      )

      if (!current || !modifiedAfterRequest || !changedFromBaseline) {
        return {
          state: 'waiting',
          detail: 'Waiting for a new Project Zomboid startup log',
          freshLog: false,
          worldLoaded: false,
          serverStarted: false,
          rconListening: false,
        }
      }

      const sink = new LimitedTextSink(MAX_STARTUP_LOG_BYTES, 'Project Zomboid startup log exceeds 8 MiB')
      await client.downloadTo(sink, remotePath(this.config.directory, current.name))
      return {
        ...inspectStartupLog(sink.text(), this.config.expectedWorld, this.config.expectedRconPort),
        logFile: current.name,
        freshLog: true,
      }
    })
  }
}
