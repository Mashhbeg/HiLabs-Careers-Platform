import { describe, expect, it, vi } from 'vitest';
import type { PoolClient } from 'pg';
import type { DatabaseService } from '../database/database.service.js';
import { JobsService } from './jobs.service.js';

describe('JobsService discovery', () => {
  it('matches numeric batch years and only binds a student identity for student listings', async () => {
    const query = vi.fn().mockResolvedValue({ rows: [] });
    const database = {
      withUserContext: (_id: string, _role: string, work: (client: PoolClient) => unknown) =>
        work({ query } as unknown as PoolClient),
    };
    const jobs = new JobsService(database as unknown as DatabaseService);

    await jobs.listJobs({ id: 'student-id', role: 'STUDENT' }, { location: 'Pune' });
    expect(query).toHaveBeenLastCalledWith(
      expect.stringContaining('sp.user_id=$2::uuid'),
      ['%Pune%', 'student-id', 21],
    );
    expect(query.mock.calls[0][0]).toContain("'batchYears') @> jsonb_build_array(sp.batch_year)");

    await jobs.listJobs({ id: 'company-user-id', role: 'COMPANY_USER' }, {});
    expect(query).toHaveBeenLastCalledWith(expect.stringContaining('LIMIT $1'), [21]);
  });
});
