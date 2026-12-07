export type WorldMapId = '42.19' | '42.20' | '42.22'
export type WorldMapTileFormat = 'webp' | 'jpg' | 'png'

export interface WorldMapDefinition {
  id: WorldMapId
  buildLabel: string
  width: number
  height: number
  tileSize: number
  minLevel: number
  maxLevel: number
  tileRoute: string
  upstream?: {
    tileRoute: string
    tileFormat: WorldMapTileFormat
    contentType: 'image/webp' | 'image/jpeg' | 'image/png'
  }
  tileFormat: WorldMapTileFormat
  contentType: 'image/webp' | 'image/jpeg' | 'image/png'
  localTileDirectory?: string
  mapSourceName: string
  mapSourceUrl: string
  positionMapUrl?: string
  positionMapName?: string
  positionVersion?: string
}

const shared = {
  width: 19_968,
  height: 16_128,
  tileSize: 256,
  minLevel: 8,
  maxLevel: 15,
  tileRoute: '/map-tiles',
} as const

export const WORLD_MAPS: Readonly<Record<WorldMapId, Readonly<WorldMapDefinition>>> = Object.freeze({
  '42.19': Object.freeze({
    ...shared,
    id: '42.19',
    buildLabel: 'Build 42.19',
    upstream: {
      tileRoute: 'https://map.projectzomboid.com/maps/42.19.0/base_top/layer0_files',
      tileFormat: 'webp',
      contentType: 'image/webp',
    } as const,
    tileFormat: 'webp',
    contentType: 'image/webp',
    mapSourceName: 'Project Zomboid Map Project',
    mapSourceUrl: 'https://map.projectzomboid.com/',
    positionMapUrl: 'https://map.projectzomboid.com/',
    positionMapName: 'Project Zomboid Map Project',
    positionVersion: 'Build 42.19',
  }),
  '42.20': Object.freeze({
    ...shared,
    id: '42.20',
    buildLabel: 'Build 42.20',
    upstream: {
      tileRoute: 'https://map.projectzomboid.com/maps/42.20.0/base_top/layer0_files',
      tileFormat: 'jpg',
      contentType: 'image/jpeg',
    } as const,
    tileFormat: 'png',
    contentType: 'image/png',
    localTileDirectory: '42.20',
    mapSourceName: 'Build 42.20 game map',
    mapSourceUrl: 'https://projectzomboid.com/',
    positionMapUrl: 'https://fanmap42.com/',
    positionMapName: 'FanMap42',
  }),
  '42.22': Object.freeze({
    ...shared,
    id: '42.22',
    buildLabel: 'Build 42.22',
    tileFormat: 'png',
    contentType: 'image/png',
    localTileDirectory: '42.22',
    mapSourceName: 'Project Zomboid Build 42.22 base game map',
    mapSourceUrl: 'https://projectzomboid.com/',
  }),
})

export interface WorldPosition {
  x: number
  y: number
  z: number
}

export function worldMapById(value: string): Readonly<WorldMapDefinition> | undefined {
  return WORLD_MAPS[value as WorldMapId]
}

export function worldMapForServerVersion(serverVersion?: string): Readonly<WorldMapDefinition> | undefined {
  const match = /^(\d+)\.(\d+)(?:\.|$)/.exec(serverVersion?.trim() ?? '')
  if (!match) return undefined
  return worldMapById(`${match[1]}.${match[2]}`)
}

export function isWorldPositionMapped(map: WorldMapDefinition, position: WorldPosition): boolean {
  return Number.isFinite(position.x)
    && Number.isFinite(position.y)
    && Number.isFinite(position.z)
    && position.x >= 0
    && position.x < map.width
    && position.y >= 0
    && position.y < map.height
}

export function worldMapTileGrid(map: WorldMapDefinition, level: number): { columns: number; rows: number } | undefined {
  if (!Number.isInteger(level) || level < map.minLevel || level > map.maxLevel) return undefined
  const scale = 2 ** (map.maxLevel - level)
  const levelWidth = Math.ceil(map.width / scale)
  const levelHeight = Math.ceil(map.height / scale)
  return {
    columns: Math.ceil(levelWidth / map.tileSize),
    rows: Math.ceil(levelHeight / map.tileSize),
  }
}

export function isValidWorldMapTile(map: WorldMapDefinition, level: number, x: number, y: number): boolean {
  const grid = worldMapTileGrid(map, level)
  return Boolean(grid)
    && Number.isInteger(x)
    && Number.isInteger(y)
    && x >= 0
    && y >= 0
    && x < grid!.columns
    && y < grid!.rows
}

export function worldMapTilePath(map: WorldMapDefinition, level: number, x: number, y: number): string {
  return `${map.tileRoute}/${map.id}/${level}/${x}_${y}.${map.tileFormat}`
}

export function worldMapUpstreamTile(map: WorldMapDefinition, level: number, x: number, y: number) {
  if (!map.upstream) return undefined
  return {
    url: `${map.upstream.tileRoute}/${level}/${x}_${y}.${map.upstream.tileFormat}`,
    contentType: map.upstream.contentType,
  }
}

export function worldMapPositionUrl(map: WorldMapDefinition, position: WorldPosition, zoom = 12): string | undefined {
  if (!map.positionMapUrl) return undefined
  const coordinates = `${Math.round(position.x)}x${Math.round(position.y)}x${Math.round(zoom)}`
  if (!map.positionVersion) return `${map.positionMapUrl}?${coordinates}`
  const query = new URLSearchParams({ version: map.positionVersion })
  return `${map.positionMapUrl}?${query.toString()}&${coordinates}`
}
