/**
 * Runs the avatar service on Node 22.18 or newer:
 *
 *   node --env-file=server/.env server/src/node.ts
 */

import { createServer } from 'node:http';
import { createHandler, type Env } from './handler.ts';

const MAX_BODY_BYTES = 9_000_000;
const port = Number(process.env.PORT) || 8787;
const handler = createHandler(process.env as Env);

createServer(async (incoming, outgoing) => {
  try {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of incoming) {
      size += (chunk as Buffer).length;
      if (size > MAX_BODY_BYTES) {
        outgoing.writeHead(413, { 'content-type': 'application/json' }).end('{"error":"The photos are too large."}');
        return;
      }
      chunks.push(chunk as Buffer);
    }
    const headers = new Headers();
    for (const [name, value] of Object.entries(incoming.headers)) {
      if (typeof value === 'string') headers.set(name, value);
      else if (Array.isArray(value)) headers.set(name, value.join(', '));
    }
    const method = incoming.method ?? 'GET';
    const request = new Request(`http://${incoming.headers.host ?? 'localhost'}${incoming.url ?? '/'}`, {
      method,
      headers,
      body: method === 'GET' || method === 'HEAD' ? undefined : Buffer.concat(chunks),
    });
    const response = await handler(request);
    outgoing.writeHead(response.status, Object.fromEntries(response.headers));
    if (response.body) {
      for await (const chunk of response.body) outgoing.write(chunk);
    }
    outgoing.end();
  } catch (error) {
    console.error(error);
    if (!outgoing.headersSent) outgoing.writeHead(500);
    outgoing.end();
  }
}).listen(port, () => {
  console.log(`Avatar service listening on http://localhost:${port}`);
});
