/**
 * WebSocket - Real-time progress push
 */

import type { FastifyInstance } from 'fastify';

const clients = new Set<any>();

export function registerWebSocket(server: FastifyInstance): void {
  server.get('/ws', { websocket: true }, (socket: any, req: any) => {
    clients.add(socket);

    socket.on('message', (data: Buffer) => {
      // Handle incoming messages (e.g., subscribe to task)
      const msg = JSON.parse(data.toString());
      if (msg.type === 'ping') {
        socket.send(JSON.stringify({ type: 'pong' }));
      }
    });

    socket.on('close', () => {
      clients.delete(socket);
    });
  });
}

export function broadcastProgress(data: Record<string, unknown>): void {
  const message = JSON.stringify({ type: 'progress', ...data });
  for (const client of clients) {
    if (client.readyState === 1) { // WebSocket.OPEN
      client.send(message);
    }
  }
}