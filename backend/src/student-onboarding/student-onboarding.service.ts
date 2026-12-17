import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import * as bcrypt from 'bcrypt';
import { DatabaseService } from '../database/database.service.js';
import { AuthService } from '../auth/auth.service.js';
import { FilesService } from '../files/files.service.js';
import { DevMailboxService } from './dev-mailbox.service.js';
import { EmailOutboxService } from '../email/email-outbox.service.js';

const PUBLIC_CONTEXT_ID = '00000000-0000-0000-0000-000000000000';
const REGISTRATION_TTL_HOURS = 24;
const MAX_IMPORT_ROWS = 50_000;

type StaffActor = { id: string; role: 'PORTAL_HR' | 'MASTER_ADMIN' };
type AllowlistDefaults = {
  fileId: string;
  programCode?: string;
  cohort?: string;
  learnerType?: 'ENROLLED' | 'PLACEMENT_SUPPORT';
  batchYear?: number;
};
type CsvRow = Record<string, string>;

@Injectable()
export class StudentOnboardingService {
  constructor(
    private readonly database: DatabaseService,
    private readonly auth: AuthService,
    private readonly files: FilesService,
    private readonly devMailbox: DevMailboxService,
    private readonly emailOutbox: EmailOutboxService,
  ) {}

  async requestRegistration(emailValue: unknown) {
    const email = this.normalizeEmail(emailValue);
    let registration: { token: string; firstName: string | null } | undefined;

    await this.database.withUserContext(PUBLIC_CONTEXT_ID, 'PUBLIC', async (client) => {
      const found = await client.query<{
        id: string;
        status: string;
        firstName: string | null;
      }>(
        `SELECT id, status, first_name AS "firstName"
         FROM public.student_allowlist_entries
         WHERE email = $1
         LIMIT 1 FOR UPDATE`,
        [email],
      );
      const entry = found.rows[0];
      if (entry?.status === 'AVAILABLE') {
        const token = randomBytes(32).toString('base64url');
        const tokenHash = this.hashToken(token);
        const expiresAt = new Date(Date.now() + REGISTRATION_TTL_HOURS * 60 * 60 * 1000);
        await client.query(
          `UPDATE public.student_registration_tokens
           SET used_at = now()
           WHERE allowlist_entry_id = $1 AND used_at IS NULL`,
          [entry.id],
        );
        await client.query(
          `INSERT INTO public.student_registration_tokens
             (allowlist_entry_id, token_hash, expires_at)
           VALUES ($1, $2, $3)`,
          [entry.id, tokenHash, expiresAt],
        );
        registration = { token, firstName: entry.firstName };
      }
    });

    if (registration) {
      const frontendUrl = (process.env.FRONTEND_BASE_URL || 'http://localhost:5176').replace(/\/$/, '');
      const link = `${frontendUrl}/?registrationToken=${encodeURIComponent(registration.token)}`;
      this.devMailbox.recordRegistration(email, registration.token, link);
      await this.sendEmailSafely(
        email,
        'Complete your HiLabs Careers registration',
        `Your single-use registration link is valid for ${REGISTRATION_TTL_HOURS} hours: ${link}`,
        `Your single-use HiLabs Careers registration link is valid for ${REGISTRATION_TTL_HOURS} hours: ${link}`,
        'SECURITY',
      );
    } else {
      // Do not disclose allowlist state through the API response.
      const existing = await this.database.withUserContext(
        PUBLIC_CONTEXT_ID,
        'PUBLIC',
        async (client) => {
          const result = await client.query<{ status: string }>(
            `SELECT status FROM public.student_allowlist_entries WHERE email = $1 LIMIT 1`,
            [email],
          );
          return result.rows[0]?.status;
        },
      );
      if (existing === 'CLAIMED') {
        await this.sendEmailSafely(
          email,
          'Your HiLabs Careers account',
          'An account already exists for this address. Use the password recovery option on the sign-in page.',
          'An account already exists for this address. Use the password recovery option on the sign-in page.',
          'SECURITY',
        );
      }
    }

    return {
      message: 'If this email is eligible, we have sent a link to continue.',
    };
  }

  async getRegistration(tokenValue: string) {
    const tokenHash = this.hashToken(this.requireToken(tokenValue));
    const result = await this.database.withUserContext(
      PUBLIC_CONTEXT_ID,
      'PUBLIC',
      (client) => client.query<{
        email: string;
        firstName: string | null;
        lastName: string | null;
        status: string;
        expiresAt: Date;
      }>(
        `SELECT e.email,
                e.first_name AS "firstName",
                e.last_name AS "lastName",
                e.status,
                t.expires_at AS "expiresAt"
         FROM public.student_registration_tokens t
         JOIN public.student_allowlist_entries e ON e.id = t.allowlist_entry_id
         WHERE t.token_hash = $1 AND t.used_at IS NULL
         LIMIT 1`,
        [tokenHash],
      ),
    );
    const row = result.rows[0];
    if (!row || new Date(row.expiresAt).getTime() <= Date.now()) {
      throw new GoneException({
        statusCode: 410,
        error: 'Gone',
        code: 'LINK_EXPIRED',
        message: 'This registration link has expired or was already used',
      });
    }
    if (row.status !== 'AVAILABLE') this.throwUnavailableAllowlist();
    return {
      data: {
        email: row.email,
        firstName: row.firstName,
        lastName: row.lastName,
        expiresAt: new Date(row.expiresAt).toISOString(),
      },
    };
  }

  async completeRegistration(body: unknown, response: unknown) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new UnprocessableEntityException('Request body must be an object');
    }
    const input = body as Record<string, unknown>;
    const allowed = ['token', 'password', 'firstName', 'lastName'];
    const unknown = Object.keys(input).filter((key) => !allowed.includes(key));
    if (unknown.length) {
      throw new UnprocessableEntityException({
        statusCode: 422,
        error: 'Unprocessable Entity',
        code: 'VALIDATION_ERROR',
        message: `Unknown field(s): ${unknown.join(', ')}`,
      });
    }
    const token = this.requireToken(input.token);
    const password = input.password;
    if (typeof password !== 'string' || Buffer.byteLength(password, 'utf8') < 12 || Buffer.byteLength(password, 'utf8') > 128) {
      throw new UnprocessableEntityException({
        statusCode: 422,
        error: 'Unprocessable Entity',
        code: 'VALIDATION_ERROR',
        message: 'Password must contain 12 to 128 characters',
      });
    }
    const firstName = this.requireName(input.firstName, 'firstName');
    const lastName = this.requireName(input.lastName, 'lastName');
    const tokenHash = this.hashToken(token);
    const passwordHash = await bcrypt.hash(password, 12);
    const userId = randomUUID();
    let email = '';

    try {
      await this.database.withUserContext(PUBLIC_CONTEXT_ID, 'PUBLIC', async (client) => {
      const selected = await client.query<{
        entryId: string;
        email: string;
        status: string;
        expiresAt: Date;
        learnerType: string;
        programId: string | null;
        cohort: string | null;
        batchYear: number | null;
      }>(
        `SELECT e.id AS "entryId", e.email, e.status,
                t.expires_at AS "expiresAt", e.learner_type AS "learnerType",
                e.program_id AS "programId", e.cohort, e.batch_year AS "batchYear"
         FROM public.student_registration_tokens t
         JOIN public.student_allowlist_entries e ON e.id = t.allowlist_entry_id
         WHERE t.token_hash = $1 AND t.used_at IS NULL
         FOR UPDATE OF t, e`,
        [tokenHash],
      );
      const row = selected.rows[0];
      if (!row || new Date(row.expiresAt).getTime() <= Date.now()) {
        throw new GoneException({ statusCode: 410, error: 'Gone', code: 'LINK_EXPIRED', message: 'This registration link has expired or was already used' });
      }
      if (row.status !== 'AVAILABLE') this.throwUnavailableAllowlist();
      email = row.email;
      await client.query(
        `INSERT INTO public.users
           (id, email, password_hash, role, email_verified_at, created_at, updated_at)
         VALUES ($1, $2, $3, 'STUDENT', now(), now(), now())`,
        [userId, row.email, passwordHash],
      );
      await client.query(
        `INSERT INTO public.student_profiles
           (user_id, full_name, first_name, last_name, profile_data, discoverable,
            learner_type, program_id, cohort, batch_year)
         VALUES ($1, $2, $3, $4, '{}'::jsonb, true, $5, $6, $7, $8)`,
        [userId, `${firstName} ${lastName}`, firstName, lastName, row.learnerType, row.programId, row.cohort, row.batchYear],
      );
      const claimed = await client.query(
        `UPDATE public.student_allowlist_entries
         SET status = 'CLAIMED', claimed_user_id = $2, updated_at = now()
         WHERE id = $1 AND status = 'AVAILABLE'`,
        [row.entryId, userId],
      );
      if (claimed.rowCount !== 1) this.throwUnavailableAllowlist();
      const consumed = await client.query(
        `UPDATE public.student_registration_tokens
         SET used_at = now()
         WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()`,
        [tokenHash],
      );
      if (consumed.rowCount !== 1) {
        throw new GoneException({ statusCode: 410, error: 'Gone', code: 'LINK_EXPIRED', message: 'This registration link has expired or was already used' });
      }
      });
    } catch (error) {
      if ((error as { code?: string })?.code === '23505') {
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          code: 'ACCOUNT_OR_REGISTRATION_ALREADY_EXISTS',
          message: 'An account may already exist for this email, or this registration link was already used. Sign in or request a fresh link.',
        });
      }
      throw error;
    }

    const session = await this.auth.login(email, password, response);
    return {
      data: {
        accessToken: session.accessToken,
        expiresIn: 600,
        user: { id: userId, email, role: 'STUDENT', emailVerified: true },
      },
    };
  }

  async getPrograms() {
    const result = await this.database.query(
      `SELECT id, code, name, status, created_at AS "createdAt", updated_at AS "updatedAt"
       FROM public.programs ORDER BY code`,
    );
    return { data: result.rows };
  }

  async createProgram(actor: StaffActor, body: unknown) {
    const input = this.asObject(body);
    const unknown = Object.keys(input).filter((key) => !['code', 'name'].includes(key));
    if (unknown.length) throw this.validation(`Unknown field(s): ${unknown.join(', ')}`);
    const code = typeof input.code === 'string' ? input.code.trim().toUpperCase() : '';
    const name = typeof input.name === 'string' ? input.name.trim() : '';
    if (!/^[A-Z0-9_-]{2,40}$/.test(code) || name.length < 1 || name.length > 160) {
      throw this.validation('code must be 2-40 letters/numbers and name must be 1-160 characters');
    }
    try {
      const result = await this.database.withUserContext(actor.id, actor.role, (client) =>
        client.query(
          `INSERT INTO public.programs (code, name)
           VALUES ($1, $2)
           RETURNING id, code, name, status, created_at AS "createdAt", updated_at AS "updatedAt"`,
          [code, name],
        ),
      );
      return { data: result.rows[0] };
    } catch (error) {
      if ((error as { code?: string }).code === '23505') {
        throw new ConflictException({ statusCode: 409, error: 'Conflict', code: 'PROGRAM_ALREADY_EXISTS', message: 'A program with this code already exists' });
      }
      throw error;
    }
  }

  async startAllowlistImport(actor: StaffActor, body: unknown, idempotencyKey: string | undefined) {
    const input = this.asObject(body);
    const allowed = ['fileId', 'programCode', 'cohort', 'learnerType', 'batchYear'];
    const unknown = Object.keys(input).filter((key) => !allowed.includes(key));
    if (unknown.length) throw this.validation(`Unknown field(s): ${unknown.join(', ')}`);
    if (!this.isUuid(input.fileId)) throw this.validation('fileId must be a UUID');
    const defaults = this.validateImportDefaults(input);
    this.validateIdempotencyKey(idempotencyKey);
    const requestHash = createHash('sha256').update(JSON.stringify(defaults)).digest('hex');
    const importRequest = await this.database.withUserContext(actor.id, actor.role, async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))', [actor.id, idempotencyKey]);
      const prior = await client.query<{ id: string; requestHash: string | null; status: string }>(
        `SELECT id, request_hash AS "requestHash", status
         FROM public.student_email_imports
         WHERE imported_by = $1 AND idempotency_key = $2 FOR UPDATE`,
        [actor.id, idempotencyKey],
      );
      if (prior.rows[0]) {
        if (prior.rows[0].requestHash !== requestHash) {
          throw new UnprocessableEntityException({ statusCode: 422, error: 'Unprocessable Entity', code: 'IDEMPOTENCY_KEY_REUSED', message: 'This Idempotency-Key was already used with a different request' });
        }
        return { id: prior.rows[0].id, status: prior.rows[0].status, created: false };
      }
      const result = await client.query<{ id: string }>(
        `INSERT INTO public.student_email_imports
           (file_id, imported_by, idempotency_key, request_hash)
         VALUES ($1, $2, $3, $4) RETURNING id`,
        [defaults.fileId, actor.id, idempotencyKey, requestHash],
      );
      return { id: result.rows[0].id, status: 'PROCESSING', created: true };
    });
    if (importRequest.created) {
      setImmediate(() => void this.processAllowlistImport(actor, importRequest.id, defaults));
    }
    return { data: { importId: importRequest.id, status: importRequest.status } };
  }

  async getAllowlistImport(actor: StaffActor, importId: string) {
    if (!this.isUuid(importId)) throw new NotFoundException('Import not found');
    const result = await this.database.withUserContext(actor.id, actor.role, (client) =>
      client.query(
        `SELECT id AS "importId", status, total_rows AS "totalRows", added,
                duplicates, invalid, errors, error_message AS "errorMessage",
                created_at AS "createdAt", updated_at AS "updatedAt"
         FROM public.student_email_imports
         WHERE id = $1 AND ($3 = 'MASTER_ADMIN' OR imported_by = $2)
         LIMIT 1`,
        [importId, actor.id, actor.role],
      ),
    );
    if (!result.rows[0]) throw new NotFoundException('Import not found');
    return { data: result.rows[0] };
  }

  async listAllowlist(actor: StaffActor, query: Record<string, unknown>) {
    const limit = query.limit === undefined ? 20 : Number(query.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new BadRequestException('limit must be between 1 and 100');
    const filters = this.asObject(query);
    const allowed = ['limit', 'cursor', 'status', 'learnerType', 'programId', 'cohort', 'batchYear', 'query'];
    const unknown = Object.keys(filters).filter((key) => !allowed.includes(key));
    if (unknown.length) throw this.validation(`Unknown query field(s): ${unknown.join(', ')}`);
    const values: unknown[] = [];
    const clauses: string[] = [];
    const add = (value: unknown) => { values.push(value); return `$${values.length}`; };
    if (filters.status !== undefined) {
      if (!['AVAILABLE', 'CLAIMED', 'REVOKED'].includes(String(filters.status))) throw this.validation('status is invalid');
      clauses.push(`e.status = ${add(filters.status)}`);
    }
    if (filters.learnerType !== undefined) {
      if (!['ENROLLED', 'PLACEMENT_SUPPORT'].includes(String(filters.learnerType))) throw this.validation('learnerType is invalid');
      clauses.push(`e.learner_type = ${add(filters.learnerType)}`);
    }
    if (filters.programId !== undefined) {
      if (!this.isUuid(filters.programId)) throw this.validation('programId must be a UUID');
      clauses.push(`e.program_id = ${add(filters.programId)}`);
    }
    if (filters.cohort !== undefined) clauses.push(`e.cohort = ${add(String(filters.cohort))}`);
    if (filters.batchYear !== undefined) {
      const year = Number(filters.batchYear);
      if (!Number.isInteger(year) || year < 2000 || year > 2200) throw this.validation('batchYear must be between 2000 and 2200');
      clauses.push(`e.batch_year = ${add(year)}`);
    }
    if (filters.query !== undefined) clauses.push(`(e.email ILIKE ${add(`%${String(filters.query)}%`)} OR coalesce(e.first_name, '') ILIKE $${values.length} OR coalesce(e.last_name, '') ILIKE $${values.length})`);
    const decodedCursor = filters.cursor === undefined ? undefined : this.decodeCursor(String(filters.cursor));
    if (decodedCursor) {
      values.push(decodedCursor.createdAt, decodedCursor.id);
      clauses.push(`(e.created_at, e.id) < ($${values.length - 1}::timestamptz, $${values.length}::uuid)`);
    }
    values.push(limit + 1);
    const result = await this.database.withUserContext(actor.id, actor.role, (client) =>
      client.query(
        `SELECT e.id, e.email, e.first_name AS "firstName", e.last_name AS "lastName",
                e.college, e.batch_year AS "batchYear", e.roll_number AS "rollNumber",
                e.learner_type AS "learnerType", e.program_id AS "programId",
                p.code AS "programCode", e.cohort, e.status,
                e.claimed_user_id AS "claimedUserId", e.created_at AS "createdAt"
         FROM public.student_allowlist_entries e
         LEFT JOIN public.programs p ON p.id = e.program_id
         ${clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''}
         ORDER BY e.created_at DESC, e.id DESC LIMIT $${values.length}`,
        values,
      ),
    );
    const rows = result.rows as Array<Record<string, unknown>>;
    const hasMore = rows.length > limit;
    if (hasMore) rows.pop();
    const next = hasMore && rows.length ? this.encodeCursor(String(rows.at(-1)!.createdAt), String(rows.at(-1)!.id)) : null;
    return { data: rows, meta: { nextCursor: next } };
  }

  async revokeAllowlistEntry(actor: StaffActor, entryId: string, body: unknown) {
    if (!this.isUuid(entryId)) throw new NotFoundException('Allowlist entry not found');
    const input = this.asObject(body ?? {});
    const unknown = Object.keys(input).filter((key) => key !== 'reason');
    if (unknown.length) throw this.validation(`Unknown field(s): ${unknown.join(', ')}`);
    const reason = typeof input.reason === 'string' ? input.reason.trim() : null;
    const result = await this.database.withUserContext(actor.id, actor.role, (client) =>
      client.query(
        `UPDATE public.student_allowlist_entries
         SET status = 'REVOKED', revoked_at = now(), revoked_by = $2,
             revocation_reason = $3, updated_at = now()
         WHERE id = $1 AND status = 'AVAILABLE'
         RETURNING id, email, status, revoked_at AS "revokedAt"`,
        [entryId, actor.id, reason],
      ),
    );
    if (!result.rows[0]) {
      const existing = await this.database.withUserContext(actor.id, actor.role, (client) =>
        client.query<{ status: string }>('SELECT status FROM public.student_allowlist_entries WHERE id = $1', [entryId]),
      );
      if (!existing.rows[0]) throw new NotFoundException('Allowlist entry not found');
      throw new ConflictException({ statusCode: 409, error: 'Conflict', code: 'ALLOWLIST_UNAVAILABLE', message: 'Only an AVAILABLE entry can be revoked' });
    }
    return { data: result.rows[0] };
  }

  private async processAllowlistImport(actor: StaffActor, importId: string, defaults: AllowlistDefaults) {
    try {
      const csv = await this.files.getCleanFileBytes(actor.id, defaults.fileId, 'ALLOWLIST_CSV');
      const records = this.parseCsv(csv.toString('utf8'));
      if (records.length > MAX_IMPORT_ROWS) throw new UnprocessableEntityException(`CSV contains more than ${MAX_IMPORT_ROWS} data rows`);
      const summary = await this.database.withUserContext(actor.id, actor.role, async (client) => {
        const programsResult = await client.query<{ id: string; code: string }>('SELECT id, code FROM public.programs');
        const programs = new Map(programsResult.rows.map((program) => [program.code.toUpperCase(), program.id]));
        const errors: Array<{ row: number; email?: string; code: string }> = [];
        const seen = new Set<string>();
        let added = 0;
        let duplicates = 0;
        let invalid = 0;
        for (let index = 0; index < records.length; index += 1) {
          const csvRow = records[index];
          const rowNo = index + 2;
          const email = (csvRow.email ?? '').trim().toLowerCase();
          const bad = (code: string) => { invalid += 1; errors.push({ row: rowNo, ...(email ? { email } : {}), code }); };
          if (!this.isEmail(email)) { bad('INVALID_EMAIL'); continue; }
          if (seen.has(email)) { duplicates += 1; errors.push({ row: rowNo, email, code: 'DUPLICATE_IN_FILE' }); continue; }
          seen.add(email);
          const learnerType = (csvRow.learnerType || defaults.learnerType || 'ENROLLED').trim().toUpperCase();
          if (learnerType !== 'ENROLLED' && learnerType !== 'PLACEMENT_SUPPORT') { bad('INVALID_LEARNER_TYPE'); continue; }
          const programCode = (csvRow.programCode || defaults.programCode || '').trim().toUpperCase();
          let programId: string | null = null;
          if (learnerType === 'ENROLLED') {
            if (!programCode) { bad('PROGRAM_REQUIRED'); continue; }
            programId = programs.get(programCode) ?? null;
            if (!programId) { bad('UNKNOWN_PROGRAM'); continue; }
          } else if (programCode) { bad('PROGRAM_NOT_ALLOWED'); continue; }
          const cohort = (csvRow.cohort || defaults.cohort || '').trim() || null;
          const batchRaw = (csvRow.batchYear || (defaults.batchYear ? String(defaults.batchYear) : '')).trim();
          const batchYear = batchRaw ? Number(batchRaw) : null;
          if (batchYear !== null && (!Number.isInteger(batchYear) || batchYear < 2000 || batchYear > 2200)) { bad('INVALID_BATCH_YEAR'); continue; }
          const result = await client.query(
            `INSERT INTO public.student_allowlist_entries
               (email, first_name, last_name, college, batch_year, roll_number,
                learner_type, program_id, cohort, created_by)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
             ON CONFLICT (email) DO NOTHING RETURNING id`,
            [email, csvRow.firstName?.trim() || null, csvRow.lastName?.trim() || null,
             csvRow.college?.trim() || null, batchYear, csvRow.rollNumber?.trim() || null,
             learnerType, programId, cohort, actor.id],
          );
          if (result.rowCount) added += 1;
          else { duplicates += 1; errors.push({ row: rowNo, email, code: 'DUPLICATE_EMAIL' }); }
        }
          await client.query(
            `UPDATE public.student_email_imports
             SET status = 'COMPLETED', total_rows = $2, added = $3,
                 duplicates = $4, invalid = $5, errors = $6::jsonb, updated_at = now()
             WHERE id = $1`,
            [importId, records.length, added, duplicates, invalid, JSON.stringify(errors)],
          );
          return { totalRows: records.length, added, duplicates, invalid, errors };
      });
      void summary;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Allowlist import failed';
      await this.database.withUserContext(actor.id, actor.role, (client) =>
        client.query(
          `UPDATE public.student_email_imports
           SET status = 'FAILED', error_message = $2, updated_at = now()
           WHERE id = $1 AND status = 'PROCESSING'`,
          [importId, message.slice(0, 500)],
        ),
      ).catch((updateError) => console.error('Unable to save allowlist import failure:', updateError));
      console.error('Allowlist import failed:', error);
    }
  }

  private validateImportDefaults(input: Record<string, unknown>): AllowlistDefaults {
    const learnerType = input.learnerType === undefined ? undefined : String(input.learnerType).toUpperCase();
    if (learnerType && learnerType !== 'ENROLLED' && learnerType !== 'PLACEMENT_SUPPORT') throw this.validation('learnerType must be ENROLLED or PLACEMENT_SUPPORT');
    const batchYear = input.batchYear === undefined ? undefined : Number(input.batchYear);
    if (batchYear !== undefined && (!Number.isInteger(batchYear) || batchYear < 2000 || batchYear > 2200)) throw this.validation('batchYear must be between 2000 and 2200');
    const programCode = input.programCode === undefined ? undefined : String(input.programCode).trim().toUpperCase();
    const cohort = input.cohort === undefined ? undefined : String(input.cohort).trim();
    return {
      fileId: String(input.fileId),
      ...(programCode ? { programCode } : {}),
      ...(cohort ? { cohort } : {}),
      ...(learnerType ? { learnerType: learnerType as AllowlistDefaults['learnerType'] } : {}),
      ...(batchYear !== undefined ? { batchYear } : {}),
    };
  }

  private parseCsv(source: string): CsvRow[] {
    if (source.includes('\0')) throw this.validation('CSV contains invalid binary data');
    const rows: string[][] = [];
    let row: string[] = [];
    let cell = '';
    let quoted = false;
    for (let i = 0; i < source.length; i += 1) {
      const char = source[i];
      if (quoted) {
        if (char === '"' && source[i + 1] === '"') { cell += '"'; i += 1; }
        else if (char === '"') quoted = false;
        else cell += char;
      } else if (char === '"' && cell.length === 0) quoted = true;
      else if (char === ',') { row.push(cell); cell = ''; }
      else if (char === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = ''; }
      else cell += char;
    }
    if (quoted) throw this.validation('CSV contains an unterminated quoted field');
    if (cell.length || row.length) { row.push(cell.replace(/\r$/, '')); rows.push(row); }
    while (rows.length && rows.at(-1)!.every((item) => !item.trim())) rows.pop();
    if (rows.length < 1) throw this.validation('CSV must include a header row');
    const headers = rows.shift()!.map((item) => item.trim().replace(/^\uFEFF/, ''));
    const normalizedHeaders = headers.map((item) => item.toLowerCase());
    if (!normalizedHeaders.includes('email')) throw this.validation('CSV must contain an email header');
    if (new Set(normalizedHeaders).size !== normalizedHeaders.length) throw this.validation('CSV header names must be unique');
    const validHeaders = new Set(['email', 'firstname', 'lastname', 'college', 'batchyear', 'rollnumber', 'learntype', 'learnertype', 'programcode', 'cohort']);
    const unsupported = normalizedHeaders.filter((header) => !validHeaders.has(header));
    if (unsupported.length) throw this.validation(`Unsupported CSV column(s): ${unsupported.join(', ')}`);
    return rows.filter((record) => record.some((item) => item.trim())).map((record) => {
      const mapped: CsvRow = {};
      normalizedHeaders.forEach((header, index) => {
        const key = header === 'firstname' ? 'firstName'
          : header === 'lastname' ? 'lastName'
          : header === 'batchyear' ? 'batchYear'
          : header === 'rollnumber' ? 'rollNumber'
          : header === 'programcode' ? 'programCode'
          : header === 'learnertype' || header === 'learntype' ? 'learnerType'
          : header;
        mapped[key] = record[index]?.trim() ?? '';
      });
      return mapped;
    });
  }

  private async sendEmailSafely(to: string, subject: string, text: string, html: string, category: 'SECURITY' | 'NOTIFICATION') {
    await this.emailOutbox.enqueue({ to, subject, text, html, category });
  }

  private normalizeEmail(value: unknown): string {
    if (typeof value !== 'string') throw this.validation('email is required');
    const email = value.trim().toLowerCase();
    if (!this.isEmail(email)) throw this.validation('email must be a valid email address');
    return email;
  }
  private isEmail(value: string): boolean { return value.length <= 320 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value); }
  private requireToken(value: unknown): string {
    if (typeof value !== 'string' || value.length < 32 || value.length > 256) throw new GoneException({ statusCode: 410, error: 'Gone', code: 'LINK_EXPIRED', message: 'This registration link is invalid or expired' });
    return value;
  }
  private requireName(value: unknown, field: string): string {
    if (typeof value !== 'string' || value.trim().length < 1 || value.trim().length > 80) throw this.validation(`${field} must be 1-80 characters`);
    return value.trim();
  }
  private hashToken(token: string): string { return createHash('sha256').update(token).digest('hex'); }
  private asObject(value: unknown): Record<string, unknown> {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw this.validation('Request data must be an object');
    return value as Record<string, unknown>;
  }
  private validateIdempotencyKey(value: string | undefined): asserts value is string {
    if (!value || value.length < 8 || value.length > 128) throw new BadRequestException({ statusCode: 400, error: 'Bad Request', code: 'IDEMPOTENCY_KEY_REQUIRED', message: 'Idempotency-Key must contain 8 to 128 characters' });
  }
  private validation(message: string) {
    return new UnprocessableEntityException({ statusCode: 422, error: 'Unprocessable Entity', code: 'VALIDATION_ERROR', message });
  }
  private throwUnavailableAllowlist(): never {
    throw new ConflictException({ statusCode: 409, error: 'Conflict', code: 'ALLOWLIST_UNAVAILABLE', message: 'This allowlist entry is no longer available' });
  }
  private isUuid(value: unknown): value is string {
    return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
  }
  private cursorSecret(): string {
    const secret = process.env.JWT_SECRET;
    if (!secret) throw new ServiceUnavailableException('Cursor signing secret is unavailable');
    return secret;
  }
  private encodeCursor(createdAt: string, id: string): string {
    const payload = Buffer.from(JSON.stringify({ createdAt, id })).toString('base64url');
    const signature = createHmac('sha256', this.cursorSecret()).update(payload).digest('base64url');
    return `${payload}.${signature}`;
  }
  private decodeCursor(cursor: string): { createdAt: string; id: string } {
    const [payload, signature] = cursor.split('.');
    if (!payload || !signature) throw new BadRequestException({ statusCode: 400, error: 'Bad Request', code: 'INVALID_CURSOR', message: 'Cursor is invalid' });
    const expected = createHmac('sha256', this.cursorSecret()).update(payload).digest();
    let actual: Buffer;
    try { actual = Buffer.from(signature, 'base64url'); } catch { throw new BadRequestException({ statusCode: 400, error: 'Bad Request', code: 'INVALID_CURSOR', message: 'Cursor is invalid' }); }
    if (actual.length !== expected.length || !actual.equals(expected)) throw new BadRequestException({ statusCode: 400, error: 'Bad Request', code: 'INVALID_CURSOR', message: 'Cursor is invalid' });
    try {
      const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { createdAt: string; id: string };
      if (!this.isUuid(decoded.id) || Number.isNaN(Date.parse(decoded.createdAt))) throw new Error('Invalid cursor values');
      return decoded;
    } catch { throw new BadRequestException({ statusCode: 400, error: 'Bad Request', code: 'INVALID_CURSOR', message: 'Cursor is invalid' }); }
  }
}
