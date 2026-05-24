import 'dotenv/config'
import { serve } from '@hono/node-server'
import { app } from './app.js'
import { loadEnv } from './config/env.js'
import { createLogger } from './config/logger.js'
import { connectRedis, disconnectRedis } from './db/redis.js'
import { disconnectPrisma } from './db/prisma.js'

const env = loadEnv()
const log = createLogger('server')

async function start() {
  // Connect Redis opportunistically; the app can still serve if Redis is unavailable.
  void connectRedis()

  const server = serve({
    fetch: app.fetch,
    port: env.PORT,
    hostname: '0.0.0.0',
  })

  server.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE') {
      log.fatal({ port: env.PORT }, `Port ${env.PORT} is already in use. Kill the other process or change PORT in .env`)
    } else {
      log.fatal({ err: err.message, code: err.code }, 'Server error')
    }
    process.exit(1)
  })

  server.on('listening', () => {
    log.info({ port: env.PORT, env: env.NODE_ENV }, `Server running on http://localhost:${env.PORT}`)
  })

  let shuttingDown = false

  async function shutdown(signal: string) {
    if (shuttingDown) return
    shuttingDown = true
    log.info({ signal }, 'Graceful shutdown initiated')

    await new Promise<void>((resolve) => {
      const timeout = setTimeout(() => {
        log.warn('Shutdown timeout reached, forcing close')
        resolve()
      }, 10_000)

      server.close(() => {
        clearTimeout(timeout)
        log.info('HTTP server closed')
        resolve()
      })
    })

    await disconnectRedis()
    await disconnectPrisma()

    log.info('Shutdown complete')
    process.exit(0)
  }

  process.on('SIGTERM', () => void shutdown('SIGTERM'))
  process.on('SIGINT', () => void shutdown('SIGINT'))
}

start().catch((err) => {
  log.fatal({ err }, 'Failed to start server')
  process.exit(1)
})
