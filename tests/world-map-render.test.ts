import { createSSRApp, h, type Component } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { describe, expect, it, vi } from 'vitest'
import type { PlayerMapRecord } from '../src/shared/types.js'

vi.mock('openseadragon', () => ({ default: {} }))
const { default: ZomboidMap } = await vi.importActual<{ default: Component }>('../src/client/ZomboidMap.vue')

function renderMap(players: PlayerMapRecord[], serverVersion = '42.22') {
  return renderToString(createSSRApp({
    render: () => h(ZomboidMap, { players, serverVersion, audience: 'player' }),
  }))
}

const outside: PlayerMapRecord = {
  username: 'Survivor',
  online: true,
  telemetry: { position: { x: 22000, y: 12000, z: 1 }, updatedAt: '2026-01-01T00:00:00Z' },
}

describe('survivor map rendering', () => {
  it('opens the base map without any player positions', async () => {
    const html = await renderMap([])
    expect(html).toContain('class="world-map-viewer"')
    expect(html).toContain('No position reported yet')
    expect(html).toContain('Show whole map')
    expect(html).not.toContain('class="world-map-selection"')
  })

  it('opens the base map and shows out-of-bounds coordinates separately', async () => {
    const html = await renderMap([outside])
    expect(html).toContain('class="world-map-viewer"')
    expect(html).toContain('Outside mapped bounds')
    expect(html).toContain('22000.0, 12000.0, z1')
    expect(html).not.toContain('class="world-map-roster"')
  })

  it('waits for a matching build even when the roster is empty', async () => {
    expect(await renderMap([], '')).toContain('Waiting for server build')
    expect(await renderMap([], '42.23')).not.toContain('class="world-map-viewer"')
  })
})
