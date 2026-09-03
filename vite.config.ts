import { fileURLToPath, URL } from 'node:url'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'

function localSurvivorPreview() {
  return {
    name: 'local-survivor-preview',
    apply: 'serve' as const,
    configureServer(server: { middlewares: { use: (handler: (request: import('node:http').IncomingMessage, response: import('node:http').ServerResponse, next: () => void) => void) => void } }) {
      server.middlewares.use((request, response, next) => {
        const requestUrl = new URL(request.url ?? '/', 'http://local')
        if (request.method === 'GET' && request.headers.accept?.includes('text/html')) {
          const previewRequested = requestUrl.searchParams.get('preview') === 'survivor'
          response.setHeader('Set-Cookie', previewRequested
            ? 'pz-local-preview=survivor; Path=/; SameSite=Strict'
            : 'pz-local-preview=; Path=/; Max-Age=0; SameSite=Strict')
          return next()
        }

        const cookies = request.headers.cookie?.split(';').map((cookie) => cookie.trim()) ?? []
        const previewRequested = cookies.includes('pz-local-preview=survivor')
        if (!previewRequested) return next()
        const previewTheme = cookies.find((cookie) => cookie.startsWith('pz-local-preview-theme='))?.split('=')[1]
        const theme = ['green', 'amber', 'blue', 'violet', 'rose'].includes(previewTheme ?? '') ? previewTheme : 'green'
        const sendJson = (body: unknown) => {
          response.statusCode = 200
          response.setHeader('Content-Type', 'application/json; charset=utf-8')
          response.setHeader('Cache-Control', 'no-store')
          response.end(JSON.stringify(body))
        }

        if (request.method === 'POST' && requestUrl.pathname === '/api/player/logout') {
          response.setHeader('Set-Cookie', [
            'pz-local-preview=; Path=/; Max-Age=0; SameSite=Strict',
            'pz-local-preview-theme=; Path=/; Max-Age=0; SameSite=Strict',
          ])
          sendJson({ ok: true })
          return
        }

        if (request.method === 'PATCH' && requestUrl.pathname === '/api/player/settings') {
          let rawBody = ''
          request.on('data', (chunk) => {
            if (rawBody.length < 4_096) rawBody += String(chunk)
          })
          request.on('end', () => {
            let requestedTheme: unknown
            try {
              requestedTheme = JSON.parse(rawBody || '{}')?.theme
            } catch {
              requestedTheme = undefined
            }
            const nextTheme = typeof requestedTheme === 'string' && ['green', 'amber', 'blue', 'violet', 'rose'].includes(requestedTheme)
              ? requestedTheme
              : theme
            response.setHeader('Set-Cookie', `pz-local-preview-theme=${nextTheme}; Path=/; SameSite=Strict`)
            sendJson({ theme: nextTheme })
          })
          return
        }

        if (request.method !== 'GET') return next()

        const now = Date.now()
        const isoBefore = (milliseconds: number) => new Date(now - milliseconds).toISOString()
        const serverSummary = {
          name: 'Doomed Gaming',
          connected: true,
          onlinePlayers: 4,
          maxPlayers: 32,
          map: 'Muldraugh, KY',
          pvp: false,
          public: false,
          lastPollAt: isoBefore(8_000),
        }
        const community = {
          name: 'Doomed Gaming',
          initials: 'DG',
          tagline: 'Local survivor preview',
          portalTitle: 'Find your way back.',
          portalDescription: 'Your private record for the next run.',
          restartSchedule: 'Every day at 5:00 AM',
        }
        const player = {
          username: 'MuldraughMedic',
          online: true,
          firstSeenAt: isoBefore(22 * 86_400_000),
          lastSeenAt: isoBefore(8_000),
          currentSessionStartedAt: isoBefore(88 * 60_000),
          totalOnlineSeconds: 482_040,
          sessionCount: 37,
          accessLevel: 'Player',
          telemetry: {
            updatedAt: isoBefore(12_000),
            health: 87.4,
            zombieKills: 684,
            hoursSurvived: 231.8,
            profession: 'Mechanic',
            position: { x: 11_654, y: 6_778, z: 0 },
            traits: ['Fast Learner', 'Dextrous', 'Smoker', 'Organized'],
            perks: { Mechanics: 7, Electricity: 4, MetalWelding: 5, Aiming: 3, Reloading: 2, Fitness: 6, Strength: 7, Woodwork: 4 },
            inventoryWeight: 11.72,
          },
        }

        let body: unknown
        if (requestUrl.pathname === '/api/player/session') {
          body = {
            authenticated: true,
            available: true,
            username: player.username,
            role: 'user',
            canAccessAdmin: false,
            landing: { server: serverSummary, community },
          }
        } else if (requestUrl.pathname === '/api/player/me') {
          body = {
            username: player.username,
            role: 'user',
            canAccessAdmin: false,
            settings: { theme },
            player,
            mapPlayers: [{ username: player.username, online: true, telemetry: player.telemetry }],
            server: serverSummary,
            community,
            telemetry: {
              available: true,
              connected: true,
              lastSyncAt: isoBefore(12_000),
              lastSnapshotAt: isoBefore(12_000),
            },
          }
        } else if (requestUrl.pathname === '/api/player/requests') {
          body = []
        } else {
          return next()
        }

        sendJson(body)
      })
    },
  }
}

export default defineConfig({
  plugins: [localSurvivorPreview(), vue()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src/client', import.meta.url)),
      '@shared': fileURLToPath(new URL('./src/shared', import.meta.url)),
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    proxy: {
      '/api': 'http://127.0.0.1:8787',
      '/map-tiles': 'http://127.0.0.1:8787',
    },
  },
  build: {
    outDir: 'dist/client',
    emptyOutDir: true,
  },
})
