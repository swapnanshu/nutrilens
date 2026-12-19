import { handleRelayRequest } from '../../../../workers/relay/src/index.js';
import type { RelayEnv } from '../../../../workers/relay/src/env.js';

interface PagesFunctionContext {
  request: Request;
  env: RelayEnv;
}

export async function onRequest(context: PagesFunctionContext): Promise<Response> {
  return handleRelayRequest(context.request, context.env);
}
