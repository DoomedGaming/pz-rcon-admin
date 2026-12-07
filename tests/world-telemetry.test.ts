import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Writable } from 'node:stream'
import { describe, expect, it, vi } from 'vitest'
import { buildPlayerMapRoster } from '../src/server/player-portal.js'
import { DashboardStore } from '../src/server/store.js'
import { parseWorldStartedAt, playerTelemetryObservedAt, TelemetryFtpBridge } from '../src/server/telemetry.js'

const cutoff = Date.parse('2026-05-01T12:00:00Z')
const before = new Date(cutoff - 1)
const atCutoff = new Date(cutoff)

describe('character telemetry after a world wipe', () => {
  it('accepts only valid UTC dates and leaves the cutoff optional', () => {
    expect(parseWorldStartedAt('')).toBeUndefined()
    expect(parseWorldStartedAt(undefined)).toBeUndefined()
    expect(parseWorldStartedAt('2026-05-01T12:00:00Z')).toBe(cutoff)
    expect(parseWorldStartedAt(atCutoff.toISOString())).toBe(cutoff)
    for (const invalid of ['2026-02-30T12:00:00Z', '2026-05-01', '2026-05-01T12:00:00-05:00', 'bad']) {
      expect(() => parseWorldStartedAt(invalid)).toThrow('PZ_WORLD_STARTED_AT')
    }
  })

  it('requires the observation time from custom HTTP senders when the cutoff is enabled', () => {
    expect(playerTelemetryObservedAt(undefined)).toBeInstanceOf(Date)
    expect(() => playerTelemetryObservedAt(undefined, cutoff)).toThrow('generatedAt')
    expect(() => playerTelemetryObservedAt(before.getTime(), cutoff)).toThrow('predates')
    expect(() => playerTelemetryObservedAt(Date.now() + 10 * 60_000, cutoff)).toThrow('in the future')
    expect(playerTelemetryObservedAt(cutoff / 1000, cutoff)).toEqual(atCutoff)
    expect(playerTelemetryObservedAt(cutoff + 1, cutoff)).toEqual(new Date(cutoff + 1))
  })

  it('hides persisted old-world data in player and staff reads and keeps account and request history', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'pz-world-start-'))
    const path = join(directory, 'dashboard.json')
    const old = { position: { x: 10, y: 12, z: 0 }, zombieKills: 15 }
    const current = { position: { x: 30, y: 9, z: 0 }, zombieKills: 0 }
    try {
      const initial = new DashboardStore(path)
      initial.markPlayersOnline(['Returning'], before)
      initial.updateTelemetry('Returning', old, before)
      initial.recordDashboardLogin('Returning', before)
      initial.setDashboardRole('Returning', 'moderator', 'Test staff', before)
      const savedSettings = initial.getPlayerSettings('Returning')
      const ticket = initial.createSupportRequest({
        category: 'help', createdBy: 'Returning', subject: 'Old request', detail: 'Before the wipe',
        location: { ...old.position, observedAt: before.toISOString() },
      }, before)
      const previousBytes = await readFile(path)
      const store = new DashboardStore(path, cutoff)
      expect(store.getPlayer('Returning')).toMatchObject({ username: 'Returning', sessionCount: 1 })
      expect(store.getPlayer('Returning')?.telemetry).toBeUndefined()
      expect(store.getPlayers()[0].telemetry).toBeUndefined()
      expect(buildPlayerMapRoster(store.getPlayers(), 'Returning')).toEqual([])
      expect(store.getDashboardRole('Returning')).toBe('moderator')
      expect(store.getPlayerSettings('Returning')).toEqual(savedSettings)
      expect(store.getSupportRequest(ticket.id)).toEqual(ticket)
      store.updateTelemetry('Returning', old, before)
      expect(await readFile(path)).toEqual(previousBytes)
      expect(new DashboardStore(path).getPlayer('Returning')?.telemetry).toMatchObject(old)
      store.updateTelemetry('Returning', current, atCutoff)
      store.updateTelemetry('Returning', old, before)
      expect(new DashboardStore(path, cutoff).getPlayer('Returning')?.telemetry).toEqual({
        ...current, updatedAt: atCutoff.toISOString(),
      })
      const newest = { ...current, zombieKills: 5 }
      store.updateTelemetry('Returning', newest, new Date(cutoff + 2000))
      store.updateTelemetry('Returning', current, new Date(cutoff + 1000))
      expect(new DashboardStore(path, cutoff).getPlayer('Returning')?.telemetry).toMatchObject(newest)
      expect(store.getSupportRequest(ticket.id)).toEqual(ticket)
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })

  it('does not publish the build or import characters from a delayed pre-wipe file', async () => {
    const imported = vi.fn()
    let snapshot = { schemaVersion: 1, generatedAt: before.getTime(), serverVersion: '42.20', players: [] }
    const client = {
      access: async () => {},
      close: async () => {},
      downloadTo: async (destination: Writable) => {
        destination.end(JSON.stringify(snapshot))
      },
    }
    const bridge = new TelemetryFtpBridge({
      host: 'test', port: 21, user: 'test', password: 'test', secure: false,
      remotePath: 'players.txt', pollSeconds: 5, worldStartedAt: cutoff,
    }, imported, () => client)
    expect(await bridge.poll()).toBe(true)
    expect(imported).not.toHaveBeenCalled()
    expect(bridge.getState().serverVersion).toBeUndefined()
    snapshot = { ...snapshot, serverVersion: '42.22', generatedAt: cutoff }
    await bridge.poll()
    snapshot = { ...snapshot, serverVersion: '42.20', generatedAt: before.getTime() }
    await bridge.poll()
    expect(imported).toHaveBeenCalledTimes(1)
    expect(bridge.getState()).toMatchObject({ serverVersion: '42.22', lastSnapshotAt: atCutoff.toISOString() })
    snapshot = { ...snapshot, serverVersion: '42.22.2', generatedAt: cutoff + 2000 }
    await bridge.poll()
    snapshot = { ...snapshot, serverVersion: '42.22.1', generatedAt: cutoff + 1000 }
    await bridge.poll()
    expect(imported).toHaveBeenCalledTimes(2)
    expect(bridge.getState()).toMatchObject({ serverVersion: '42.22.2', lastSnapshotAt: new Date(cutoff + 2000).toISOString() })
  })
})
