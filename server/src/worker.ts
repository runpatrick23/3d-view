/**
 * Entry point for Cloudflare Workers. Settings come from the Worker's
 * variables and secrets, with the same names as in .env.example.
 */

import { createHandler, type Env } from './handler.ts';

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    return createHandler(env)(request);
  },
};
