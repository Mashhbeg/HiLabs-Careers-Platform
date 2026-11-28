import {
  Injectable,
  OnModuleDestroy,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { type Pool, type PoolClient, type QueryResult, type QueryResultRow } from 'pg';
import { createDatabasePool } from './pg-pool.js';

export type DatabaseTransactionOptions = {
  isolationLevel?: 'READ COMMITTED' | 'REPEATABLE READ' | 'SERIALIZABLE';
  readOnly?: boolean;
};

/**
 * Shared PostgreSQL access for backend modules.
 *
 * Existing services will be migrated to this provider in a separate step.
 * Keep DATABASE_URL unchanged until those services and RLS policies are ready.
 */
@Injectable()
export class DatabaseService implements OnModuleDestroy {
  private readonly pool: Pool;

  constructor(config: ConfigService) {
    const connectionString = config.get<string>('DATABASE_URL');
    if (!connectionString) {
      throw new ServiceUnavailableException(
        'DATABASE_URL is missing from the backend environment',
      );
    }

    this.pool = createDatabasePool({
      connectionString,
      ssl: { rejectUnauthorized: false },
    }, 'DatabaseService');
  }
  
  query<Row extends QueryResultRow = QueryResultRow>(
    text: string,
    values?: unknown[],
  ): Promise<QueryResult<Row>> {
    return this.pool.query<Row>(text, values);
  }

  connect(): Promise<PoolClient> {
    return this.pool.connect();
  }

  async withTransaction<T>(
    work: (client: PoolClient) => Promise<T>,
    options: DatabaseTransactionOptions = {},
  ): Promise<T> {
    const client = await this.pool.connect();
    try {
      const isolationLevel = options.isolationLevel ?? 'READ COMMITTED';
      const readOnly = options.readOnly ? ' READ ONLY' : '';
      await client.query(`BEGIN ISOLATION LEVEL ${isolationLevel}${readOnly}`);
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  /** Set transaction-local identity for RLS-protected work on this connection. */
  withUserContext<T>(
    userId: string,
    role: string,
    work: (client: PoolClient) => Promise<T>,
    options: DatabaseTransactionOptions = {},
  ): Promise<T> {
    if (!userId || !role) {
      throw new Error('A user ID and role are required for database context');
    }

    return this.withTransaction(async (client) => {
      await client.query(
        `SELECT set_config('app.user_id', $1, true),
                set_config('app.role', $2, true)`,
        [userId, role],
      );
      return work(client);
    }, options);
  }

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }
}
