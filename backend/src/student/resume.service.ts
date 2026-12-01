import {
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { DatabaseService } from '../database/database.service.js';

type ResumeCursor = {
  studentId: string;
  createdAt: string;
  id: string;
};

type ResumeFile = {
  id: string;
  filename: string;
  sizeBytes: string | number;
  status: string;
  virusScanStatus: string;
};

const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;

@Injectable()
export class ResumeService {
  constructor(private readonly database: DatabaseService) {}

  async getParsedResume(studentId: string, resumeId: string) {
    if (!this.isUuid(resumeId)) throw new NotFoundException('Resume not found');
    return this.database.withUserContext(studentId, 'STUDENT', async client => {
      const r = await client.query(`SELECT r.id AS "resumeId",r.parse_status AS "parseStatus",r.parsed_data AS "parsedData",r.parsed_at AS "parsedAt",f.filename
        FROM public.student_resumes r JOIN public.files f ON f.id=r.file_id
        WHERE r.id=$1 AND r.student_id=$2 AND f.owner_user_id=$2 AND f.purpose='RESUME'`, [resumeId,studentId]);
      if (!r.rowCount) throw new NotFoundException('Resume not found');
      return { data:r.rows[0] };
    }, {readOnly:true});
  }

  async getResumes(studentId: string, limitInput?: string, cursorInput?: string) {
    try {
      const limit = this.parseLimit(limitInput);
      const cursor = cursorInput
        ? this.decodeCursor(cursorInput, studentId)
        : undefined;
      const result = await this.database.withUserContext(
        studentId,
        'STUDENT',
        (client) => client.query(
        `SELECT resume.id,
                resume.file_id AS "fileId",
                file.filename,
                file.content_type AS "contentType",
                file.size_bytes AS "sizeBytes",
                file.status AS "fileStatus",
                file.virus_scan_status AS "virusScanStatus",
                resume.is_current AS "isCurrent",
                resume.created_at AS "createdAt",
                resume.updated_at AS "updatedAt"
         FROM public.student_resumes AS resume
         JOIN public.files AS file
           ON file.id = resume.file_id
          AND file.owner_user_id = resume.student_id
          AND file.purpose = 'RESUME'
         WHERE resume.student_id = $1
           AND ($2::timestamptz IS NULL OR
                (resume.created_at, resume.id) < ($2::timestamptz, $3::uuid))
         ORDER BY resume.created_at DESC, resume.id DESC
         LIMIT $4`,
        [studentId, cursor?.createdAt ?? null, cursor?.id ?? null, limit + 1],
        ),
      );

      const hasMore = result.rows.length > limit;
      if (hasMore) result.rows.pop();
      const last = result.rows.at(-1);
      const nextCursor =
        hasMore && last
          ? this.encodeCursor({
              studentId,
              createdAt: new Date(last.createdAt).toISOString(),
              id: last.id,
            })
          : null;
      return { data: result.rows, meta: { nextCursor } };
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      console.error('Get student resumes error:', error);
      throw new InternalServerErrorException('Unable to retrieve student resumes');
    }
  }

  async addResume(studentId: string, body: unknown, idempotencyKey?: string) {
    const fileId = this.validateAddResumeBody(body);
    if (
      typeof idempotencyKey !== 'string' ||
      idempotencyKey.length < 8 ||
      idempotencyKey.length > 128
    ) {
      throw new BadRequestException({
        statusCode: 400,
        error: 'Bad Request',
        code: 'IDEMPOTENCY_KEY_REQUIRED',
        message: 'Idempotency-Key must contain 8 to 128 characters',
      });
    }
    const requestHash = createHash('sha256')
      .update(JSON.stringify({ fileId }))
      .digest('hex');
    try {
      return await this.database.withUserContext(
        studentId,
        'STUDENT',
        async (client) => {
          await client.query(
            'SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))',
            [studentId, idempotencyKey],
          );
          const priorResult = await client.query<{
            id: string;
            fileId: string;
            filename: string;
            sizeBytes: string | number;
            isCurrent: boolean;
            createdAt: Date | string;
            requestHash: string | null;
          }>(
            `SELECT resume.id,
                    resume.file_id AS "fileId",
                    file.filename,
                    file.size_bytes AS "sizeBytes",
                    resume.is_current AS "isCurrent",
                    resume.created_at AS "createdAt",
                    resume.request_hash AS "requestHash"
             FROM public.student_resumes AS resume
             JOIN public.files AS file ON file.id = resume.file_id
             WHERE resume.student_id = $1 AND resume.idempotency_key = $2
             FOR UPDATE OF resume`,
            [studentId, idempotencyKey],
          );
          let prior:
            | (typeof priorResult.rows)[number]
            | undefined = priorResult.rows[0];
          if (
            prior &&
            Date.now() - new Date(prior.createdAt).getTime() >=
              24 * 60 * 60 * 1000
          ) {
            await client.query(
              `UPDATE public.student_resumes
               SET idempotency_key = NULL, request_hash = NULL
               WHERE id = $1`,
              [prior.id],
            );
            prior = undefined;
          }
          if (prior) {
            if (prior.requestHash !== requestHash) {
              throw new UnprocessableEntityException({
                statusCode: 422,
                error: 'Unprocessable Entity',
                code: 'IDEMPOTENCY_KEY_REUSED',
                message:
                  'This Idempotency-Key was already used with a different request',
              });
            }
            return {
              replayed: true,
              response: {
                message: 'Resume added successfully',
                data: {
                  id: prior.id,
                  fileId: prior.fileId,
                  isCurrent: prior.isCurrent,
                  createdAt: prior.createdAt,
                  filename: prior.filename,
                  sizeBytes: Number(prior.sizeBytes),
                },
              },
            };
          }

          const fileResult = await client.query<ResumeFile>(
            `SELECT id,
                    filename,
                    size_bytes AS "sizeBytes",
                    status,
                    virus_scan_status AS "virusScanStatus"
             FROM public.files
             WHERE id = $1
               AND owner_user_id = $2
               AND purpose = 'RESUME'`,
            [fileId, studentId],
          );
          if (!fileResult.rows[0]) {
            throw new NotFoundException('Uploaded resume file not found');
          }
          this.assertFileReady(fileResult.rows[0]);

          const result = await client.query(
            `INSERT INTO public.student_resumes (
               student_id, file_id, idempotency_key, request_hash
             )
             VALUES ($1, $2, $3, $4)
             RETURNING id, file_id AS "fileId", is_current AS "isCurrent",
                       created_at AS "createdAt", updated_at AS "updatedAt"`,
            [studentId, fileId, idempotencyKey, requestHash],
          );
          return {
            replayed: false,
            response: {
              message: 'Resume added successfully',
              data: {
                ...result.rows[0],
                filename: fileResult.rows[0].filename,
                sizeBytes: Number(fileResult.rows[0].sizeBytes),
              },
            },
          };
        },
      );
    } catch (error) {
      if (
        error instanceof NotFoundException ||
        error instanceof ConflictException ||
        error instanceof UnprocessableEntityException ||
        error instanceof BadRequestException
      ) {
        throw error;
      }
      if ((error as { code?: string })?.code === '23505') {
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          code: 'RESUME_ALREADY_EXISTS',
          message: 'This file is already registered as a resume',
        });
      }
      console.error('Add student resume error:', error);
      throw new InternalServerErrorException('Unable to add student resume');
    }
  }

  async setCurrentResume(studentId: string, resumeId: string) {
    if (!this.isUuid(resumeId)) {
      throw new NotFoundException('Resume not found');
    }
    try {
      return await this.database.withUserContext(
        studentId,
        'STUDENT',
        async (client) => {
      const resumeResult = await client.query<ResumeFile & { resumeId: string }>(
        `SELECT resume.id AS "resumeId",
                file.id,
                file.filename,
                file.size_bytes AS "sizeBytes",
                file.status,
                file.virus_scan_status AS "virusScanStatus"
         FROM public.student_resumes AS resume
         JOIN public.files AS file
           ON file.id = resume.file_id
          AND file.owner_user_id = resume.student_id
          AND file.purpose = 'RESUME'
         WHERE resume.id = $1 AND resume.student_id = $2
         FOR UPDATE OF resume, file`,
        [resumeId, studentId],
      );
      const resume = resumeResult.rows[0];
      if (!resume) throw new NotFoundException('Resume not found');
      this.assertFileReady(resume);

      await client.query(
        `UPDATE public.student_resumes
         SET is_current = false, updated_at = now()
         WHERE student_id = $1 AND is_current`,
        [studentId],
      );
      const updated = await client.query(
        `UPDATE public.student_resumes
         SET is_current = true, updated_at = now()
         WHERE id = $1 AND student_id = $2
         RETURNING id, file_id AS "fileId", is_current AS "isCurrent",
                   created_at AS "createdAt", updated_at AS "updatedAt"`,
        [resumeId, studentId],
      );
      return {
        message: 'Current resume updated successfully',
        data: {
          ...updated.rows[0],
          filename: resume.filename,
          sizeBytes: Number(resume.sizeBytes),
        },
      };
        },
      );
    } catch (error) {
      if (
        error instanceof NotFoundException ||
        error instanceof ConflictException ||
        error instanceof UnprocessableEntityException
      ) {
        throw error;
      }
      console.error('Set current student resume error:', error);
      throw new InternalServerErrorException('Unable to set current resume');
    }
  }

  async deleteResume(studentId: string, resumeId: string): Promise<void> {
    if (!this.isUuid(resumeId)) {
      throw new NotFoundException('Resume not found');
    }
    try {
      await this.database.withUserContext(
        studentId,
        'STUDENT',
        async (client) => {
      const result = await client.query(
        `DELETE FROM public.student_resumes
         WHERE id = $1 AND student_id = $2 AND is_current = false
         RETURNING id`,
        [resumeId, studentId],
      );
      if (result.rows.length > 0) return;

      const existing = await client.query(
        `SELECT id, is_current AS "isCurrent"
         FROM public.student_resumes
         WHERE id = $1 AND student_id = $2`,
        [resumeId, studentId],
      );
      if (existing.rows.length === 0) {
        throw new NotFoundException('Resume not found');
      }
      if (existing.rows[0].isCurrent) {
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          code: 'RESUME_IN_USE',
          message: 'Set another resume as current before deleting this resume',
        });
      }
        },
      );
    } catch (error) {
      if (error instanceof NotFoundException || error instanceof ConflictException) {
        throw error;
      }
      console.error('Delete student resume error:', error);
      throw new InternalServerErrorException('Unable to delete student resume');
    }
  }

  private validateAddResumeBody(body: unknown): string {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new UnprocessableEntityException('Request body must be an object');
    }
    const input = body as Record<string, unknown>;
    const unknownFields = Object.keys(input).filter((field) => field !== 'fileId');
    if (unknownFields.length > 0) {
      throw new UnprocessableEntityException(
        `Unknown resume field(s): ${unknownFields.join(', ')}`,
      );
    }
    if (typeof input.fileId !== 'string' || !this.isUuid(input.fileId)) {
      throw new UnprocessableEntityException('fileId must be a UUID');
    }
    return input.fileId;
  }

  private assertFileReady(file: ResumeFile) {
    if (file.status === 'PENDING' && file.virusScanStatus === 'PENDING') {
      throw new ConflictException({
        statusCode: 409,
        error: 'Conflict',
        code: 'FILE_SCAN_PENDING',
        message: 'Resume file is still uploading or being scanned',
      });
    }
    if (file.status !== 'READY' || file.virusScanStatus !== 'CLEAN') {
      throw new UnprocessableEntityException({
        statusCode: 422,
        error: 'Unprocessable Entity',
        code: 'FILE_REJECTED',
        message: 'Resume file is rejected or did not pass its virus scan',
      });
    }
  }

  private parseLimit(value?: string): number {
    if (value === undefined) return DEFAULT_PAGE_SIZE;
    if (!/^\d+$/.test(value)) {
      throw new BadRequestException('limit must be an integer from 1 to 100');
    }
    const limit = Number(value);
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE_SIZE) {
      throw new BadRequestException('limit must be an integer from 1 to 100');
    }
    return limit;
  }

  private encodeCursor(cursor: ResumeCursor): string {
    const payload = Buffer.from(JSON.stringify(cursor)).toString('base64url');
    return `${payload}.${this.signCursor(payload)}`;
  }

  private decodeCursor(value: string, studentId: string): ResumeCursor {
    const [payload, signature, extra] = value.split('.');
    if (!payload || !signature || extra !== undefined) {
      throw new BadRequestException('Invalid cursor');
    }
    const expected = Buffer.from(this.signCursor(payload));
    const actual = Buffer.from(signature);
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
      throw new BadRequestException('Invalid cursor');
    }
    try {
      const cursor = JSON.parse(
        Buffer.from(payload, 'base64url').toString('utf8'),
      ) as ResumeCursor;
      if (
        cursor.studentId !== studentId ||
        Number.isNaN(Date.parse(cursor.createdAt)) ||
        !this.isUuid(cursor.id)
      ) {
        throw new Error('Invalid cursor payload');
      }
      return cursor;
    } catch {
      throw new BadRequestException('Invalid cursor');
    }
  }

  private signCursor(payload: string): string {
    const secret = process.env.JWT_SECRET;
    if (!secret) {
      throw new InternalServerErrorException('Cursor signing is not configured');
    }
    return createHmac('sha256', secret).update(payload).digest('base64url');
  }

  private isUuid(value: string): boolean {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      value,
    );
  }
}
