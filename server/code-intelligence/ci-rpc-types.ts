/**
 * RPC protocol for CI Worker Thread communication.
 * Main thread sends RPCRequest, worker responds with RPCResponse.
 */

export interface RPCRequest {
  id: string;
  type: 'init' | 'method';
  method?: string; // e.g. 'ensureProject', 'query.getOutline', 'getStats'
  args?: unknown[];
}

export interface RPCResponse {
  id: string;
  result?: unknown;
  error?: { message: string; stack?: string };
}

/** Init payload sent with type:'init' */
export interface RPCInitArgs {
  dbPath: string;
  watcherOptions?: { maxWatchFiles?: number };
}
