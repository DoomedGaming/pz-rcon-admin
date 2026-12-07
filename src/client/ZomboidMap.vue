<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, watch, ref } from 'vue'
import OpenSeadragon from 'openseadragon'
import type { PlayerMapRecord } from '@shared/types'
import {
  isValidWorldMapTile,
  isWorldPositionMapped,
  worldMapForServerVersion,
  worldMapPositionUrl,
  worldMapTilePath,
  type WorldMapDefinition,
  type WorldPosition,
} from '@shared/world-map'
import { relativeTime as sharedRelativeTime } from './helpers'

const props = withDefaults(defineProps<{
  players: PlayerMapRecord[]
  audience: 'player' | 'admin'
  followUsername?: string
  serverVersion?: string
}>(), {
  players: () => [],
  followUsername: '',
  serverVersion: '',
})

interface PlayerMarker {
  username: string
  online: boolean
  position: WorldPosition
  updatedAt?: string
  health?: number
}

const mapElement = ref<HTMLDivElement | null>(null)
const mapReady = ref(false)
const mapError = ref('')
const selectedUsername = ref('')
let viewer: OpenSeadragon.Viewer | undefined
let loadTimer: number | undefined

const positionedPlayers = computed(() => props.players.filter((player) => player.telemetry?.position))
const activeWorldMap = computed(() => worldMapForServerVersion(props.serverVersion))
const markers = computed<PlayerMarker[]>(() => positionedPlayers.value.flatMap((player) => {
  const worldMap = activeWorldMap.value
  const position = player.telemetry?.position
  if (!worldMap || !position || !isWorldPositionMapped(worldMap, position)) return []
  return [{
    username: player.username,
    online: player.online,
    position,
    updatedAt: player.telemetry?.updatedAt,
    health: player.telemetry?.health,
  }]
}))
const outsideCoverage = computed(() => positionedPlayers.value.filter((player) => {
  const worldMap = activeWorldMap.value
  const position = player.telemetry?.position
  return Boolean(worldMap && position && !isWorldPositionMapped(worldMap, position))
}))
const selectedMarker = computed(() => markers.value.find((marker) => marker.username === selectedUsername.value) ?? markers.value[0])
const heading = computed(() => props.audience === 'admin' ? 'Survivor locations' : 'Online survivor locations')
const subtitle = computed(() => props.audience === 'admin'
  ? 'All survivors with a reported position. Offline markers show their last known location.'
  : 'Your latest location plus currently online survivors with a reported position.')
const followedUsername = computed(() => props.audience === 'player'
  ? props.followUsername.trim()
  : '')

function relativeTime(value?: string): string {
  return sharedRelativeTime(value, 'Unknown time')
}

function coordinates(position: WorldPosition): string {
  return `${position.x.toFixed(1)}, ${position.y.toFixed(1)}, z${position.z.toFixed(0)}`
}

const selectedPositionUrl = computed(() => {
  const worldMap = activeWorldMap.value
  const marker = selectedMarker.value
  return worldMap && marker ? worldMapPositionUrl(worldMap, marker.position) : undefined
})

function clearLoadTimer() {
  window.clearTimeout(loadTimer)
  loadTimer = undefined
}

function destroyViewer() {
  clearLoadTimer()
  viewer?.destroy()
  viewer = undefined
  mapReady.value = false
}

function tileSource(worldMap: WorldMapDefinition): OpenSeadragon.TileSource {
  const source = new OpenSeadragon.TileSource({
    width: worldMap.width,
    height: worldMap.height,
    tileSize: worldMap.tileSize,
    tileOverlap: 0,
    minLevel: worldMap.minLevel,
    maxLevel: worldMap.maxLevel,
    ready: true,
  })
  source.getTileUrl = (level, x, y) => worldMapTilePath(worldMap, level, x, y)
  source.tileExists = (level, x, y) => isValidWorldMapTile(worldMap, level, x, y)
  return source
}

function initializeMap() {
  const worldMap = activeWorldMap.value
  if (viewer || !worldMap || !mapElement.value) return
  mapError.value = ''
  mapReady.value = false
  viewer = OpenSeadragon({
    element: mapElement.value,
    tileSources: [tileSource(worldMap)],
    showNavigationControl: false,
    animationTime: 0.55,
    blendTime: 0.12,
    constrainDuringPan: true,
    visibilityRatio: 0.25,
    minZoomImageRatio: 0.75,
    maxZoomPixelRatio: 2.5,
    drawer: ['canvas', 'html'],
    gestureSettingsMouse: { clickToZoom: false, scrollToZoom: true },
    gestureSettingsTouch: { pinchToZoom: true, flickEnabled: true },
  })

  viewer.addHandler('open', () => {
    syncOverlays()
    fitMarkers(true)
    loadTimer = window.setTimeout(() => {
      if (!mapReady.value) mapError.value = 'Map imagery is temporarily unavailable.'
    }, 10_000)
  })
  viewer.addHandler('tile-loaded', () => {
    mapReady.value = true
    mapError.value = ''
    clearLoadTimer()
  })
  viewer.addHandler('open-failed', () => {
    mapError.value = 'Map imagery could not be opened.'
    clearLoadTimer()
  })
}

function syncOverlays() {
  if (!viewer?.isOpen()) return
  viewer.clearOverlays()
  const image = viewer.world.getItemAt(0)
  if (!image) return

  for (const marker of markers.value) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = [
      'world-map-marker',
      marker.online ? 'online' : 'offline',
      marker.username === selectedMarker.value?.username ? 'selected' : '',
    ].filter(Boolean).join(' ')
    button.setAttribute('aria-label', `${marker.username}, ${marker.online ? 'online' : 'offline last known location'}, ${coordinates(marker.position)}`)

    const pin = document.createElement('span')
    pin.className = 'world-map-marker-pin'
    pin.textContent = marker.online ? '●' : '○'
    const label = document.createElement('span')
    label.className = 'world-map-marker-label'
    label.textContent = marker.username
    button.append(pin, label)
    button.addEventListener('click', (event) => {
      event.stopPropagation()
      focusMarker(marker.username)
    })

    viewer.addOverlay({
      element: button,
      location: image.imageToViewportCoordinates(marker.position.x, marker.position.y),
      placement: OpenSeadragon.Placement.BOTTOM,
      checkResize: false,
    })
  }
}

function fitMarkers(immediately = false) {
  if (!viewer?.isOpen()) return
  if (!markers.value.length) {
    viewer.viewport.goHome(immediately)
    return
  }
  const image = viewer.world.getItemAt(0)
  if (!image) return

  if (markers.value.length === 1) {
    const point = image.imageToViewportCoordinates(markers.value[0].position.x, markers.value[0].position.y)
    const targetZoom = Math.min(viewer.viewport.getMaxZoom(), Math.max(9, viewer.viewport.getHomeZoom() * 8))
    viewer.viewport.panTo(point, immediately)
    viewer.viewport.zoomTo(targetZoom, point, immediately)
    viewer.viewport.applyConstraints(immediately)
    return
  }

  const xs = markers.value.map((marker) => marker.position.x)
  const ys = markers.value.map((marker) => marker.position.y)
  const minX = Math.min(...xs)
  const maxX = Math.max(...xs)
  const minY = Math.min(...ys)
  const maxY = Math.max(...ys)
  const span = Math.max(maxX - minX, maxY - minY, 1_600)
  const padding = span * 0.22
  const centerX = (minX + maxX) / 2
  const centerY = (minY + maxY) / 2
  const bounds = image.imageToViewportRectangle(
    centerX - span / 2 - padding,
    centerY - span / 2 - padding,
    span + padding * 2,
    span + padding * 2,
  )
  viewer.viewport.fitBoundsWithConstraints(bounds, immediately)
}

function focusMarker(username: string) {
  const marker = markers.value.find((item) => item.username === username)
  if (!marker || !viewer?.isOpen()) return
  selectedUsername.value = username
  syncOverlays()
  const image = viewer.world.getItemAt(0)
  if (!image) return
  const point = image.imageToViewportCoordinates(marker.position.x, marker.position.y)
  const targetZoom = Math.min(viewer.viewport.getMaxZoom(), Math.max(viewer.viewport.getZoom(), 10))
  viewer.viewport.panTo(point)
  viewer.viewport.zoomTo(targetZoom, point)
  viewer.viewport.applyConstraints()
}

function markerMoved(nextMarker: PlayerMarker | undefined, previousMarker: PlayerMarker | undefined): boolean {
  if (!nextMarker || !previousMarker) return false
  return nextMarker.position.x !== previousMarker.position.x
    || nextMarker.position.y !== previousMarker.position.y
}

function zoom(factor: number) {
  if (!viewer?.isOpen()) return
  viewer.viewport.zoomBy(factor)
  viewer.viewport.applyConstraints()
}

watch(() => activeWorldMap.value?.id, async (nextMapId, previousMapId) => {
  if (nextMapId === previousMapId) return
  destroyViewer()
  await nextTick()
  initializeMap()
})

watch(markers, async (nextMarkers, previousMarkers) => {
  if (!nextMarkers.some((marker) => marker.username === selectedUsername.value)) {
    selectedUsername.value = nextMarkers[0]?.username ?? ''
  }
  await nextTick()
  if (!viewer) initializeMap()
  else syncOverlays()

  if (Boolean(previousMarkers?.length) !== Boolean(nextMarkers.length)) {
    fitMarkers(true)
    return
  }

  // Follow the signed-in survivor on their player page without interrupting an
  // administrator who is reviewing or panning across several locations.
  if (followedUsername.value) {
    const nextFollowed = nextMarkers.find((marker) => marker.username === followedUsername.value)
    const previousFollowed = previousMarkers?.find((marker) => marker.username === followedUsername.value)
    if (nextFollowed && markerMoved(nextFollowed, previousFollowed)) focusMarker(nextFollowed.username)
  }
  // markers is a computed that always builds fresh arrays, so a reference
  // watch is sufficient; deep traversal added cost without extra triggers.
}, { immediate: true })

onBeforeUnmount(destroyViewer)
</script>

<template>
  <article class="world-map-card">
    <header class="world-map-heading">
      <div>
        <p class="eyebrow">Latest deep telemetry</p>
        <h2>{{ heading }}</h2>
        <p>{{ subtitle }}</p>
      </div>
      <div v-if="markers.length" class="world-map-summary">
        <strong>{{ markers.length }}</strong>
        <span>{{ markers.length === 1 ? 'mapped survivor' : 'mapped survivors' }}</span>
      </div>
    </header>

    <div v-if="!activeWorldMap" class="world-map-empty">
      <span>?</span>
      <div v-if="serverVersion"><strong>No matching base map</strong><p>The dashboard has no base map for server build {{ serverVersion }}.</p></div>
      <div v-else><strong>Waiting for server build</strong><p>The map will appear when telemetry reports a supported server build.</p></div>
    </div>

    <template v-else>
      <div class="world-map-toolbar" aria-label="Map controls">
        <div v-if="markers.length" class="world-map-legend"><span class="live"></span> Online <span class="last-known"></span> Offline</div>
        <span v-else class="world-map-legend">{{ positionedPlayers.length ? 'Reported locations are outside this map' : 'No position reported yet' }}</span>
        <div class="world-map-buttons">
          <button type="button" aria-label="Zoom out" title="Zoom out" @click="zoom(0.7)">−</button>
          <button type="button" aria-label="Zoom in" title="Zoom in" @click="zoom(1.4)">+</button>
          <button type="button" @click="fitMarkers()">{{ markers.length === 0 ? 'Show whole map' : markers.length === 1 ? 'Fit survivor' : 'Fit all' }}</button>
        </div>
      </div>

      <div class="world-map-frame">
        <div ref="mapElement" class="world-map-viewer" role="application" :aria-label="`${heading}. Pan with a pointer and zoom with the wheel or map controls.`"></div>
        <div v-if="!mapReady && !mapError" class="world-map-loading" aria-live="polite"><span></span>Loading map imagery…</div>
        <div v-if="mapError" class="world-map-warning" role="status">{{ mapError }}</div>
        <span class="world-map-floor">TOP VIEW · Z shown per survivor</span>
      </div>

      <div v-if="markers.length" class="world-map-roster" aria-label="Mapped survivors">
        <button
          v-for="marker in markers"
          :key="marker.username"
          type="button"
          :class="[{ active: selectedMarker?.username === marker.username, online: marker.online }]"
          @click="focusMarker(marker.username)"
        >
          <span></span>
          <strong>{{ marker.username }}</strong>
          <small>{{ marker.online ? 'Online now' : `Last known ${relativeTime(marker.updatedAt)}` }}</small>
        </button>
      </div>

      <section v-if="selectedMarker" class="world-map-selection" aria-live="polite">
        <div>
          <small>Selected survivor</small>
          <strong>{{ selectedMarker.username }}</strong>
          <span>{{ selectedMarker.online ? 'Online' : 'Offline' }} · last reported position</span>
        </div>
        <dl>
          <div><dt>Coordinates</dt><dd>{{ coordinates(selectedMarker.position) }}</dd></div>
          <div><dt>Health</dt><dd>{{ selectedMarker.health !== undefined ? `${selectedMarker.health.toFixed(1)}%` : '—' }}</dd></div>
          <div><dt>Snapshot</dt><dd>{{ relativeTime(selectedMarker.updatedAt) }}</dd></div>
        </dl>
        <a v-if="selectedPositionUrl" :href="selectedPositionUrl" target="_blank" rel="noreferrer">Open on {{ activeWorldMap.positionMapName }} ↗</a>
      </section>
    </template>

    <div v-if="outsideCoverage.length" class="world-map-outside">
      <strong>Outside mapped bounds</strong>
      <span v-for="player in outsideCoverage" :key="player.username">{{ player.username }} · {{ coordinates(player.telemetry!.position!) }} · {{ relativeTime(player.telemetry!.updatedAt) }}</span>
    </div>

    <footer class="world-map-attribution">
      <span v-if="activeWorldMap">{{ activeWorldMap.buildLabel }} base game terrain. Workshop maps may differ.</span>
      <span v-else>Base map unavailable until a supported server build is reported.</span>
      <span class="world-map-credits">
        <span v-if="activeWorldMap">Map source: <a :href="activeWorldMap.mapSourceUrl" target="_blank" rel="noreferrer">{{ activeWorldMap.mapSourceName }}</a><template v-if="activeWorldMap.positionMapUrl"> · Community viewer: <a :href="activeWorldMap.positionMapUrl" target="_blank" rel="noreferrer">{{ activeWorldMap.positionMapName }}</a></template>.</span>
        <span>Thanks to The Indie Stone for creating <a href="https://projectzomboid.com/" target="_blank" rel="noreferrer">Project Zomboid</a>, which made this possible. This is an unofficial fan production for non-commercial purposes made under the <a href="https://projectzomboid.com/blog/support/terms-conditions/" target="_blank" rel="noreferrer">Indie Stone Terms</a>.</span>
      </span>
    </footer>
  </article>
</template>
