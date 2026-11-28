import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { DatabaseService } from '../database/database.service.js';

type EducationField =
  | 'institution'
  | 'degree'
  | 'fieldOfStudy'
  | 'startDate'
  | 'endDate'
  | 'grade';

type EducationBody = Partial<Record<EducationField, unknown>>;

const FIELD_TO_COLUMN: Record<EducationField, string> = {
  institution: 'institution',
  degree: 'degree',
  fieldOfStudy: 'field_of_study',
  startDate: 'start_date',
  endDate: 'end_date',
  grade: 'grade',
};

const ALLOWED_FIELDS = Object.keys(FIELD_TO_COLUMN) as EducationField[];
const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;

type EducationCursor = {
  studentId: string;
  startDate: string;
  createdAt: string;
  id: string;
};

@Injectable()
export class EducationService {
  constructor(private readonly database: DatabaseService) {}

  async getEducations(
    studentId: string,
    limitInput?: string,
    cursorInput?: string,
  ) {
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
                institution,
                degree,
                field_of_study AS "fieldOfStudy",
                start_date::text AS "startDate",
                end_date::text AS "endDate",
                grade,
                created_at AS "createdAt",
                updated_at AS "updatedAt"
         FROM public.student_educations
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
      console.error('Get student educations error:', error);
      throw new InternalServerErrorException(
        'Unable to retrieve student education records',
      );
    }
  }

  async addEducation(studentId: string, body: unknown) {
    const fields = this.validateBody(body, true);
    const startDate = fields.startDate as string;
    const endDate = (fields.endDate as string | null | undefined) ?? null;
    this.validateDateRange(startDate, endDate);

    try {
      const result = await this.database.withUserContext(
        studentId,
        'STUDENT',
        (client) => client.query(
        `INSERT INTO public.student_educations (
           student_id, institution, degree, field_of_study,
           start_date, end_date, grade
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id,
                   institution,
                   degree,
                   field_of_study AS "fieldOfStudy",
                   start_date::text AS "startDate",
                   end_date::text AS "endDate",
                   grade,
                   created_at AS "createdAt",
                   updated_at AS "updatedAt"`,
        [
          studentId,
          fields.institution,
          fields.degree ?? null,
          fields.fieldOfStudy ?? null,
          startDate,
          endDate,
          fields.grade ?? null,
        ],
        ),
      );

      return {
        message: 'Education record created successfully',
        data: result.rows[0],
      };
    } catch (error) {
      console.error('Create student education error:', error);
      throw new InternalServerErrorException(
        'Unable to create student education record',
      );
    }
  }

  async updateEducation(
    studentId: string,
    educationId: string,
    body: unknown,
  ) {
    const fields = this.validateBody(body, false);

    try {
      const existing = await this.database.withUserContext(
        studentId,
        'STUDENT',
        (client) => client.query(
        `SELECT start_date::text AS "startDate",
                end_date::text AS "endDate"
         FROM public.student_educations
         WHERE id = $1 AND student_id = $2`,
        [educationId, studentId],
        ),
      );

      if (existing.rows.length === 0) {
        throw new NotFoundException('Education record not found');
      }

      const startDate =
        (fields.startDate as string | undefined) ??
        existing.rows[0].startDate;
      const endDate =
        fields.endDate === undefined
          ? existing.rows[0].endDate
          : (fields.endDate as string | null);
      this.validateDateRange(startDate, endDate);

      const assignments: string[] = [];
      const values: unknown[] = [];
      for (const field of ALLOWED_FIELDS) {
        if (fields[field] !== undefined) {
          values.push(fields[field]);
          assignments.push(`${FIELD_TO_COLUMN[field]} = $${values.length}`);
        }
      }
      assignments.push('updated_at = NOW()');
      values.push(educationId, studentId);

      const result = await this.database.withUserContext(
        studentId,
        'STUDENT',
        (client) => client.query(
        `UPDATE public.student_educations
         SET ${assignments.join(', ')}
         WHERE id = $${values.length - 1}
           AND student_id = $${values.length}
         RETURNING id,
                   institution,
                   degree,
                   field_of_study AS "fieldOfStudy",
                   start_date::text AS "startDate",
                   end_date::text AS "endDate",
                   grade,
                   created_at AS "createdAt",
                   updated_at AS "updatedAt"`,
        values,
        ),
      );

      if (result.rows.length === 0) {
        throw new NotFoundException('Education record not found');
      }

      return {
        message: 'Education record updated successfully',
        data: result.rows[0],
      };
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      if (error instanceof UnprocessableEntityException) throw error;
      console.error('Update student education error:', error);
      throw new InternalServerErrorException(
        'Unable to update student education record',
      );
    }
  }

  async deleteEducation(studentId: string, educationId: string): Promise<void> {
    try {
      const result = await this.database.withUserContext(
        studentId,
        'STUDENT',
        (client) => client.query(
        `DELETE FROM public.student_educations
         WHERE id = $1 AND student_id = $2
         RETURNING id`,
        [educationId, studentId],
        ),
      );

      if (result.rows.length === 0) {
        throw new NotFoundException('Education record not found');
      }
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      console.error('Delete student education error:', error);
      throw new InternalServerErrorException(
        'Unable to delete student education record',
      );
    }
  }

  private validateBody(body: unknown, isCreate: boolean): EducationBody {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new UnprocessableEntityException('Request body must be an object');
    }

    const input = body as Record<string, unknown>;
    const unknownFields = Object.keys(input).filter(
      (field) => !ALLOWED_FIELDS.includes(field as EducationField),
    );
    if (unknownFields.length > 0) {
      throw new UnprocessableEntityException(
        `Unknown education field(s): ${unknownFields.join(', ')}`,
      );
    }
    if (Object.keys(input).length === 0) {
      throw new UnprocessableEntityException(
        'At least one education field is required',
      );
    }

    const fields: EducationBody = {};
    for (const field of ALLOWED_FIELDS) {
      const value = input[field];
      if (value === undefined) continue;

      if (value === null) {
        if (field === 'institution' || field === 'startDate') {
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

      if (typeof value !== 'string') {
        throw new UnprocessableEntityException(`${field} must be a string`);
      }
      const normalized = value.trim();
      if (field === 'institution' && normalized.length === 0) {
        throw new UnprocessableEntityException('institution is required');
      }
      fields[field] = normalized;
    }

    if (isCreate && (!fields.institution || !fields.startDate)) {
      throw new UnprocessableEntityException(
        'institution and startDate are required',
      );
    }

    return fields;
  }

  private validateDateRange(
    startDate: string,
    endDate: string | null | undefined,
  ) {
    if (endDate && endDate < startDate) {
      throw new UnprocessableEntityException(
        'endDate must be on or after startDate',
      );
    }
  }

  private isValidDate(value: string): boolean {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(`${value}T00:00:00.000Z`);
    return (
      !Number.isNaN(date.getTime()) &&
      date.toISOString().slice(0, 10) === value
    );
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

  private encodeCursor(cursor: EducationCursor): string {
    const payload = Buffer.from(JSON.stringify(cursor)).toString('base64url');
    return `${payload}.${this.signCursor(payload)}`;
  }

  private decodeCursor(value: string, studentId: string): EducationCursor {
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
      ) as EducationCursor;
      if (
        cursor.studentId !== studentId ||
        !this.isValidDate(cursor.startDate) ||
        Number.isNaN(Date.parse(cursor.createdAt)) ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
          cursor.id,
        )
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
      throw new InternalServerErrorException(
        'Cursor signing is not configured',
      );
    }
    return createHmac('sha256', secret).update(payload).digest('base64url');
  }
}
