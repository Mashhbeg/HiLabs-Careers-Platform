import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { DatabaseService } from '../database/database.service.js';

const EMPLOYMENT_TYPES = [
  'FULL_TIME',
  'PART_TIME',
  'CONTRACT',
  'INTERNSHIP',
  'APPRENTICESHIP',
  'FREELANCE',
  'SELF_EMPLOYED',
  'OTHER',
] as const;

type EmploymentType = (typeof EMPLOYMENT_TYPES)[number];
type ExperienceField =
  | 'companyName'
  | 'jobTitle'
  | 'employmentType'
  | 'location'
  | 'startDate'
  | 'endDate'
  | 'isCurrent'
  | 'description';
type ExperienceBody = Partial<Record<ExperienceField, unknown>>;
type ExperienceCursor = {
  studentId: string;
  startDate: string;
  createdAt: string;
  id: string;
};

const FIELD_TO_COLUMN: Record<ExperienceField, string> = {
  companyName: 'company_name',
  jobTitle: 'job_title',
  employmentType: 'employment_type',
  location: 'location',
  startDate: 'start_date',
  endDate: 'end_date',
  isCurrent: 'is_current',
  description: 'description',
};
const FIELDS = Object.keys(FIELD_TO_COLUMN) as ExperienceField[];
const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;

@Injectable()
export class ExperienceService {
  constructor(private readonly database: DatabaseService) {}

  async getExperiences(studentId: string, limitInput?: string, cursorInput?: string) {
    try {
      const limit = this.parseLimit(limitInput);
      const cursor = cursorInput
        ? this.decodeCursor(cursorInput, studentId)
        : undefined;
      const result = await this.database.withUserContext(
        studentId,
        'STUDENT',
        (client) => client.query(
        `SELECT id,
                company_name AS "companyName",
                job_title AS "jobTitle",
                employment_type AS "employmentType",
                location,
                start_date::text AS "startDate",
                end_date::text AS "endDate",
                is_current AS "isCurrent",
                description,
                created_at AS "createdAt",
                updated_at AS "updatedAt"
         FROM public.student_experiences
         WHERE student_id = $1
           AND ($2::date IS NULL OR
                (start_date, created_at, id) < ($2::date, $3::timestamptz, $4::uuid))
         ORDER BY start_date DESC, created_at DESC, id DESC
         LIMIT $5`,
        [
          studentId,
          cursor?.startDate ?? null,
          cursor?.createdAt ?? null,
          cursor?.id ?? null,
          limit + 1,
        ],
        ),
      );

      const hasMore = result.rows.length > limit;
      if (hasMore) result.rows.pop();
      const last = result.rows.at(-1);
      const nextCursor =
        hasMore && last
          ? this.encodeCursor({
              studentId,
              startDate: last.startDate,
              createdAt: new Date(last.createdAt).toISOString(),
              id: last.id,
            })
          : null;

      return { data: result.rows, meta: { nextCursor } };
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      console.error('Get student experiences error:', error);
      throw new InternalServerErrorException(
        'Unable to retrieve student experience records',
      );
    }
  }

  async addExperience(studentId: string, body: unknown) {
    const fields = this.validateBody(body, true);
    this.validateDateAndCurrentState(
      fields.startDate as string,
      (fields.endDate as string | null | undefined) ?? null,
      fields.isCurrent as boolean,
    );

    try {
      const result = await this.database.withUserContext(
        studentId,
        'STUDENT',
        (client) => client.query(
        `INSERT INTO public.student_experiences (
           student_id, company_name, job_title, employment_type, location,
           start_date, end_date, is_current, description
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING id,
                   company_name AS "companyName",
                   job_title AS "jobTitle",
                   employment_type AS "employmentType",
                   location,
                   start_date::text AS "startDate",
                   end_date::text AS "endDate",
                   is_current AS "isCurrent",
                   description,
                   created_at AS "createdAt",
                   updated_at AS "updatedAt"`,
        [
          studentId,
          fields.companyName,
          fields.jobTitle,
          fields.employmentType,
          fields.location ?? null,
          fields.startDate,
          fields.endDate ?? null,
          fields.isCurrent,
          fields.description ?? null,
        ],
        ),
      );
      return {
        message: 'Experience record created successfully',
        data: result.rows[0],
      };
    } catch (error) {
      console.error('Create student experience error:', error);
      throw new InternalServerErrorException(
        'Unable to create student experience record',
      );
    }
  }

  async updateExperience(
    studentId: string,
    experienceId: string,
    body: unknown,
  ) {
    const fields = this.validateBody(body, false);
    if (!this.isUuid(experienceId)) {
      throw new NotFoundException('Experience record not found');
    }

    try {
      const existing = await this.database.withUserContext(
        studentId,
        'STUDENT',
        (client) => client.query(
        `SELECT start_date::text AS "startDate",
                end_date::text AS "endDate",
                is_current AS "isCurrent"
         FROM public.student_experiences
         WHERE id = $1 AND student_id = $2`,
        [experienceId, studentId],
        ),
      );
      if (existing.rows.length === 0) {
        throw new NotFoundException('Experience record not found');
      }

      const startDate =
        (fields.startDate as string | undefined) ?? existing.rows[0].startDate;
      const endDate =
        fields.endDate === undefined
          ? existing.rows[0].endDate
          : (fields.endDate as string | null);
      const isCurrent =
        (fields.isCurrent as boolean | undefined) ?? existing.rows[0].isCurrent;
      this.validateDateAndCurrentState(startDate, endDate, isCurrent);

      const assignments: string[] = [];
      const values: unknown[] = [];
      for (const field of FIELDS) {
        if (fields[field] !== undefined) {
          values.push(fields[field]);
          assignments.push(`${FIELD_TO_COLUMN[field]} = $${values.length}`);
        }
      }
      assignments.push('updated_at = NOW()');
      values.push(experienceId, studentId);

      const result = await this.database.withUserContext(
        studentId,
        'STUDENT',
        (client) => client.query(
        `UPDATE public.student_experiences
         SET ${assignments.join(', ')}
         WHERE id = $${values.length - 1}
           AND student_id = $${values.length}
         RETURNING id,
                   company_name AS "companyName",
                   job_title AS "jobTitle",
                   employment_type AS "employmentType",
                   location,
                   start_date::text AS "startDate",
                   end_date::text AS "endDate",
                   is_current AS "isCurrent",
                   description,
                   created_at AS "createdAt",
                   updated_at AS "updatedAt"`,
        values,
        ),
      );
      if (result.rows.length === 0) {
        throw new NotFoundException('Experience record not found');
      }
      return {
        message: 'Experience record updated successfully',
        data: result.rows[0],
      };
    } catch (error) {
      if (
        error instanceof NotFoundException ||
        error instanceof UnprocessableEntityException
      ) {
        throw error;
      }
      console.error('Update student experience error:', error);
      throw new InternalServerErrorException(
        'Unable to update student experience record',
      );
    }
  }

  async deleteExperience(studentId: string, experienceId: string): Promise<void> {
    if (!this.isUuid(experienceId)) {
      throw new NotFoundException('Experience record not found');
    }
    try {
      const result = await this.database.withUserContext(
        studentId,
        'STUDENT',
        (client) => client.query(
        `DELETE FROM public.student_experiences
         WHERE id = $1 AND student_id = $2
         RETURNING id`,
        [experienceId, studentId],
        ),
      );
      if (result.rows.length === 0) {
        throw new NotFoundException('Experience record not found');
      }
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      console.error('Delete student experience error:', error);
      throw new InternalServerErrorException(
        'Unable to delete student experience record',
      );
    }
  }

  private validateBody(body: unknown, isCreate: boolean): ExperienceBody {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new UnprocessableEntityException('Request body must be an object');
    }
    const input = body as Record<string, unknown>;
    const unknownFields = Object.keys(input).filter(
      (field) => !FIELDS.includes(field as ExperienceField),
    );
    if (unknownFields.length > 0) {
      throw new UnprocessableEntityException(
        `Unknown experience field(s): ${unknownFields.join(', ')}`,
      );
    }
    if (Object.keys(input).length === 0) {
      throw new UnprocessableEntityException(
        'At least one experience field is required',
      );
    }

    const fields: ExperienceBody = {};
    for (const field of FIELDS) {
      const value = input[field];
      if (value === undefined) continue;
      if (value === null) {
        if (
          field === 'companyName' ||
          field === 'jobTitle' ||
          field === 'employmentType' ||
          field === 'startDate' ||
          field === 'isCurrent'
        ) {
          throw new UnprocessableEntityException(`${field} cannot be null`);
        }
        fields[field] = null;
        continue;
      }
      if (field === 'startDate' || field === 'endDate') {
        if (typeof value !== 'string' || !this.isValidDate(value)) {
          throw new UnprocessableEntityException(
            `${field} must be a valid YYYY-MM-DD date`,
          );
        }
        fields[field] = value;
        continue;
      }
      if (field === 'isCurrent') {
        if (typeof value !== 'boolean') {
          throw new UnprocessableEntityException('isCurrent must be a boolean');
        }
        fields[field] = value;
        continue;
      }
      if (field === 'employmentType') {
        if (
          typeof value !== 'string' ||
          !EMPLOYMENT_TYPES.includes(value as EmploymentType)
        ) {
          throw new UnprocessableEntityException(
            `employmentType must be one of: ${EMPLOYMENT_TYPES.join(', ')}`,
          );
        }
        fields[field] = value;
        continue;
      }
      if (typeof value !== 'string') {
        throw new UnprocessableEntityException(`${field} must be a string`);
      }
      const normalized = value.trim();
      if ((field === 'companyName' || field === 'jobTitle') && !normalized) {
        throw new UnprocessableEntityException(`${field} is required`);
      }
      if (field === 'description' && normalized.length > 5000) {
        throw new UnprocessableEntityException(
          'description must be 5000 characters or fewer',
        );
      }
      if (field === 'location' && normalized.length > 200) {
        throw new UnprocessableEntityException(
          'location must be 200 characters or fewer',
        );
      }
      fields[field] = normalized;
    }

    const requiredFields: ExperienceField[] = [
      'companyName',
      'jobTitle',
      'employmentType',
      'startDate',
      'isCurrent',
    ];
    if (
      isCreate &&
      requiredFields.some((field) => fields[field] === undefined)
    ) {
      throw new UnprocessableEntityException(
        'companyName, jobTitle, employmentType, startDate, and isCurrent are required',
      );
    }
    return fields;
  }

  private validateDateAndCurrentState(
    startDate: string,
    endDate: string | null,
    isCurrent: boolean,
  ) {
    const today = new Date().toISOString().slice(0, 10);
    if (startDate > today) {
      throw new UnprocessableEntityException('startDate cannot be in the future');
    }
    if (isCurrent && endDate !== null) {
      throw new UnprocessableEntityException(
        'A current experience must not have an endDate',
      );
    }
    if (!isCurrent && endDate === null) {
      throw new UnprocessableEntityException(
        'endDate is required when isCurrent is false',
      );
    }
    if (endDate && endDate < startDate) {
      throw new UnprocessableEntityException(
        'endDate must be on or after startDate',
      );
    }
    if (endDate && endDate > today) {
      throw new UnprocessableEntityException('endDate cannot be in the future');
    }
  }

  private isValidDate(value: string): boolean {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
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

  private encodeCursor(cursor: ExperienceCursor): string {
    const payload = Buffer.from(JSON.stringify(cursor)).toString('base64url');
    return `${payload}.${this.signCursor(payload)}`;
  }

  private decodeCursor(value: string, studentId: string): ExperienceCursor {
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
      ) as ExperienceCursor;
      if (
        cursor.studentId !== studentId ||
        !this.isValidDate(cursor.startDate) ||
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
