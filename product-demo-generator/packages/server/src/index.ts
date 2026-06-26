/**
 * @pdg/server - Fastify API server
 */

import Fastify from 'fastify';
import cors from '@fastify/cors';
import websocket from '@fastify/websocket';
import multipart from '@fastify/multipart';
import { registerRoutes } from './routes/index.js';
import { registerChatRoutes } from './routes/chat.js';
import { registerWebSocket } from './ws/index.js';

export async function createServer(options: { port?: number; host?: string } = {}) {
  const port = options.port || Number(process.env.PDG_PORT) || 3210;
  const host = options.host || '0.0.0.0';

  const server = Fastify({ logger: true });

  // Plugins
  await server.register(cors, { origin: true });
  await server.register(websocket);
  await server.register(multipart, {
    limits: { fileSize: 100 * 1024 * 1024, files: 20 }, // 100MB / 单次最多20文件
  });

  // Routes
  registerRoutes(server);
  registerChatRoutes(server);
  registerWebSocket(server);

  // Health check
  server.get('/api/health', async () => ({ status: 'ok', version: '0.1.0' }));

  return { server, port, host };
}

export async function startServer() {
  const { server, port, host } = await createServer();

  try {
    await server.listen({ port, host });
    console.log(`PDG Server running at http://localhost:${port}`);
    return server;
  } catch (err) {
    server.log.error(err);
    process.exit(1);
  }
}

// Direct execution
const isMain = import.meta.url === `file://${process.argv[1]}`;
if (isMain) {
  startServer();
}