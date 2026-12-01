import { Pool, type PoolConfig } from 'pg';

/** Create a PostgreSQL pool that survives transient connection resets. */
export function createDatabasePool(config: PoolConfig, name: string): Pool {
  const pool = new Pool({
    ...config,
    // Recycle pooled sockets periodically so long-lived backend processes do
    // not keep reusing connections that an upstream proxy may have closed.
    idleTimeoutMillis: 30_000,
    maxLifetimeSeconds: 300,
    connectionTimeoutMillis: 10_000,
    keepAlive: true,
    keepAliveInitialDelayMillis: 10_000,
  });

  // pg removes its idle-client error listener while a client is checked out.
  // Keep a listener attached so a socket reset rejects the active query rather
  // than becoming an unhandled EventEmitter error that exits the process.
  pool.on('connect', (client) => {
    client.on('error', (error: NodeJS.ErrnoException) => {
      console.error(`[${name}] PostgreSQL connection error (${error.code ?? 'UNKNOWN'})`);
    });
  });

  // pg emits pool-level errors for idle clients; an error listener is required
  // so an idle Supabase connection reset cannot crash Node either.
  pool.on('error', (error: NodeJS.ErrnoException) => {
    console.error(`[${name}] PostgreSQL idle connection error (${error.code ?? 'UNKNOWN'})`);
  });

  return pool;
}
