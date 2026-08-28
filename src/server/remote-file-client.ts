import type { Readable, Writable } from 'node:stream'
import { timingSafeEqual } from 'node:crypto'
import { Client as FtpClient, type AccessOptions } from 'basic-ftp'
import SftpClient from 'ssh2-sftp-client'

export type RemoteFileTransport = 'ftp' | 'sftp'

export interface RemoteFileAccessOptions {
  host: string
  port: number
  user: string
  password: string
  secure: AccessOptions['secure']
  hostKeySha256?: string
}

export interface RemoteFileEntry {
  name: string
  type: 'file' | 'directory' | 'other'
  size: number
  modifiedAtMs?: number
}

export interface RemoteFileClient {
  access(options: RemoteFileAccessOptions): Promise<unknown>
  downloadTo(destination: Writable | string, remotePath: string): Promise<unknown>
  uploadFrom(source: Readable, remotePath: string): Promise<unknown>
  size(remotePath: string): Promise<number>
  list(remotePath: string): Promise<RemoteFileEntry[]>
  close(): Promise<void> | void
}

class FtpRemoteFileClient implements RemoteFileClient {
  private readonly client = new FtpClient()

  async access(options: RemoteFileAccessOptions) {
    this.client.ftp.verbose = false
    return this.client.access(options)
  }

  downloadTo(destination: Writable | string, remotePath: string) {
    return this.client.downloadTo(destination, remotePath)
  }

  uploadFrom(source: Readable, remotePath: string) {
    return this.client.uploadFrom(source, remotePath)
  }

  size(remotePath: string) {
    return this.client.size(remotePath)
  }

  async list(remotePath: string): Promise<RemoteFileEntry[]> {
    return (await this.client.list(remotePath)).map((entry) => ({
      name: entry.name,
      type: entry.isFile ? 'file' : entry.isDirectory ? 'directory' : 'other',
      size: entry.size,
      modifiedAtMs: entry.modifiedAt?.getTime(),
    }))
  }

  close() {
    this.client.close()
  }
}

class SftpRemoteFileClient implements RemoteFileClient {
  private readonly client = new SftpClient('pz-rcon-admin')

  access(options: RemoteFileAccessOptions) {
    const expectedHostKey = options.hostKeySha256?.trim().replace(/^SHA256:/, '')
    if (!expectedHostKey) throw new Error('SFTP host-key fingerprint is required')
    const expected = Buffer.from(expectedHostKey, 'base64')
    if (expected.length !== 32) throw new Error('SFTP host-key fingerprint is invalid')
    return this.client.connect({
      host: options.host,
      port: options.port,
      username: options.user,
      password: options.password,
      readyTimeout: 15_000,
      hostHash: 'sha256',
      hostVerifier: (hostKeyHex: string) => {
        const observed = Buffer.from(String(hostKeyHex), 'hex')
        return observed.length === expected.length && timingSafeEqual(observed, expected)
      },
    })
  }

  downloadTo(destination: Writable | string, remotePath: string) {
    return this.client.get(remotePath, destination)
  }

  uploadFrom(source: Readable, remotePath: string) {
    return this.client.put(source, remotePath)
  }

  async size(remotePath: string) {
    return (await this.client.stat(remotePath)).size
  }

  async list(remotePath: string): Promise<RemoteFileEntry[]> {
    return (await this.client.list(remotePath)).map((entry) => ({
      name: entry.name,
      type: entry.type === '-' ? 'file' : entry.type === 'd' ? 'directory' : 'other',
      size: entry.size,
      modifiedAtMs: entry.modifyTime,
    }))
  }

  async close() {
    await this.client.end()
  }
}

export function normalizeRemoteFileTransport(value: string | undefined): RemoteFileTransport {
  return value === 'sftp' ? 'sftp' : 'ftp'
}

export function createRemoteFileClient(transport: RemoteFileTransport): RemoteFileClient {
  return transport === 'sftp' ? new SftpRemoteFileClient() : new FtpRemoteFileClient()
}
