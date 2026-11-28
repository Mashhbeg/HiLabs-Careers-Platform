import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { DatabaseService } from '../database/database.service.js';

type CertificationField =
  | 'name'
  | 'issuingOrganization'
  | 'issueDate'
  | 'expirationDate'
  | 'credentialId'
  | 'credentialUrl';
type CertificationBody = Partial<Record<CertificationField, unknown>>;
type CertificationCursor = {
  studentId: string;
  issueDate: string;
  createdAt: string;
  id: string;
};

const FIELD_TO_COLUMN: Record<CertificationField, string> = {
  name: 'name',
  issuingOrganization: 'issuing_organization',
  issueDate: 'issue_date',
  expirationDate: 'expiration_date',
  credentialId: 'credential_id',
  credentialUrl: 'credential_url',
};
const FIELDS = Object.keys(FIELD_TO_COLUMN) as CertificationField[];
const REQUIRED_FIELDS: CertificationField[] = [
  'name',
  'issuingOrganization',
  'issueDate',
];
const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;

@Injectable()
export class CertificationService {
  constructor(private readonly database: DatabaseService) {}

  async getCertifications(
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
                name,
                issuing_organization AS "issuingOrganization",
                issue_date::text AS "issueDate",
                expiration_date::text AS "expirationDate",
                credential_id AS "credentialId",
                credential_url AS "credentialUrl",
                created_at AS "createdAt",
                updated_at AS "updatedAt"
         FROM public.student_certifications
         WHERE student_id = $1
           AND ($2::date IS NULL OR
                (issue_date, created_at, id) < ($2::date, $3::timestamptz, $4::uuid))
         ORDER BY issue_date DESC, created_at DESC, id DESC
         LIMIT $5`,
        [
          studentId,
          cursor?.issueDate ?? null,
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
              issueDate: last.issueDate,
              createdAt: new Date(last.createdAt).toISOString(),
              id: last.id,
            })
          : null;

      return { data: result.rows, meta: { nextCursor } };
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      console.error('Get student certifications error:', error);
      throw new InternalServerErrorException(
        'Unable to retrieve student certification records',
      );
    }
  }

  async addCertification(studentId: string, body: unknown) {
    const fields = this.validateBody(body, true);
    this.validateDateRange(
      fields.issueDate as string,
      (fields.expirationDate as string | null | undefined) ?? null,
    );

    try {
      const result = await this.database.withUserContext(
        studentId,
        'STUDENT',
        (client) => client.query(
        `INSERT INTO public.student_certifications (
           student_id, name, issuing_organization, issue_date, expiration_date,
           credential_id, credential_url
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id,
                   name,
                   issuing_organization AS "issuingOrganization",
                   issue_date::text AS "issueDate",
                   expiration_date::text AS "expirationDate",
                   credential_id AS "credentialId",
                   credential_url AS "credentialUrl",
                   created_at AS "createdAt",
                   updated_at AS "updatedAt"`,
        [
          studentId,
          fields.name,
          fields.issuingOrganization,
          fields.issueDate,
          fields.expirationDate ?? null,
          fields.credentialId ?? null,
          fields.credentialUrl ?? null,
        ],
        ),
      );
      return {
        message: 'Certification created successfully',
        data: result.rows[0],
      };
    } catch (error) {
      console.error('Create student certification error:', error);
      throw new InternalServerErrorException(
        'Unable to create student certification record',
      );
    }
  }

  async updateCertification(
    studentId: string,
    certificationId: string,
    body: unknown,
  ) {
    const fields = this.validateBody(body, false);
    if (!this.isUuid(certificationId)) {
      throw new NotFoundException('Certification record not found');
    }

    try {
      const existing = await this.database.withUserContext(
        studentId,
        'STUDENT',
        (client) => client.query(
        `SELECT issue_date::text AS "issueDate",
                expiration_date::text AS "expirationDate"
         FROM public.student_certifications
         WHERE id = $1 AND student_id = $2`,
        [certificationId, studentId],
        ),
      );
      if (existing.rows.length === 0) {
        throw new NotFoundException('Certification record not found');
      }

      const issueDate =
        (fields.issueDate as string | undefined) ?? existing.rows[0].issueDate;
      const expirationDate =
        fields.expirationDate === undefined
          ? existing.rows[0].expirationDate
          : (fields.expirationDate as string | null);
      this.validateDateRange(issueDate, expirationDate);

      const assignments: string[] = [];
      const values: unknown[] = [];
      for (const field of FIELDS) {
        if (fields[field] !== undefined) {
          values.push(fields[field]);
          assignments.push(`${FIELD_TO_COLUMN[field]} = $${values.length}`);
        }
      }
      assignments.push('updated_at = NOW()');
      values.push(certificationId, studentId);

      const result = await this.database.withUserContext(
        studentId,
        'STUDENT',
        (client) => client.query(
        `UPDATE public.student_certifications
         SET ${assignments.join(', ')}
         WHERE id = $${values.length - 1}
           AND student_id = $${values.length}
         RETURNING id,
                   name,
                   issuing_organization AS "issuingOrganization",
                   issue_date::text AS "issueDate",
                   expiration_date::text AS "expirationDate",
                   credential_id AS "credentialId",
                   credential_url AS "credentialUrl",
                   created_at AS "createdAt",
                   updated_at AS "updatedAt"`,
        values,
        ),
      );
      if (result.rows.length === 0) {
        throw new NotFoundException('Certification record not found');
      }
      return {
        message: 'Certification updated successfully',
        data: result.rows[0],
      };
    } catch (error) {
      if (
        error instanceof NotFoundException ||
        error instanceof UnprocessableEntityException
      ) {
        throw error;
      }
      console.error('Update student certification error:', error);
      throw new InternalServerErrorException(
        'Unable to update student certification record',
      );
    }
  }

  async deleteCertification(
    studentId: string,
    certificationId: string,
  ): Promise<void> {
    if (!this.isUuid(certificationId)) {
      throw new NotFoundException('Certification record not found');
    }
    try {
      const result = await this.database.withUserContext(
        studentId,
        'STUDENT',
        (client) => client.query(
        `DELETE FROM public.student_certifications
         WHERE id = $1 AND student_id = $2
         RETURNING id`,
        [certificationId, studentId],
        ),
      );
      if (result.rows.length === 0) {
        throw new NotFoundException('Certification record not found');
      }
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      console.error('Delete student certification error:', error);
      throw new InternalServerErrorException(
        'Unable to delete student certification record',
      );
    }
  }

  private validateBody(body: unknown, isCreate: boolean): CertificationBody {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new UnprocessableEntityException('Request body must be an object');
    }
    const input = body as Record<string, unknown>;
    const unknownFields = Object.keys(input).filter(
      (field) => !FIELDS.includes(field as CertificationField),
    );
    if (unknownFields.length > 0) {
      throw new UnprocessableEntityException(
        `Unknown certification field(s): ${unknownFields.join(', ')}`,
      );
    }
    if (Object.keys(input).length === 0) {
      throw new UnprocessableEntityException(
        'At least one certification field is required',
      );
    }

    const fields: CertificationBody = {};
    for (const field of FIELDS) {
      const value = input[field];
      if (value === undefined) continue;
      if (value === null) {
        if (REQUIRED_FIELDS.includes(field)) {
          throw new UnprocessableEntityException(`${field} cannot be null`);
        }
        fields[field] = null;
        continue;
      }
      if (field === 'issueDate' || field === 'expirationDate') {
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
      if ((field === 'name' || field === 'issuingOrganization') && !normalized) {
        throw new UnprocessableEntityException(`${field} is required`);
      }
      if (
        (field === 'name' || field === 'issuingOrganization') &&
        normalized.length > 200
      ) {
        throw new UnprocessableEntityException(
          `${field} must be 200 characters or fewer`,
        );
      }
      if (field === 'credentialUrl' && normalized) {
        if (normalized.length > 2048) {
          throw new UnprocessableEntityException(
            'credentialUrl must be 2048 characters or fewer',
          );
        }
        let url: URL;
        try {
          url = new URL(normalized);
        } catch {
          throw new UnprocessableEntityException(
            'credentialUrl must be a valid HTTP or HTTPS URL',
          );
        }
        if (url.protocol !== 'http:' && url.protocol !== 'https:') {
          throw new UnprocessableEntityException(
            'credentialUrl must be a valid HTTP or HTTPS URL',
          );
        }
      }
      fields[field] = normalized || (field === 'credentialId' || field === 'credentialUrl' ? null : normalized);
    }

    if (
      isCreate &&
      REQUIRED_FIELDS.some((field) => fields[field] === undefined)
    ) {
      throw new UnprocessableEntityException(
        'name, issuingOrganization, and issueDate are required',
      );
    }
    return fields;
  }

  private validateDateRange(issueDate: string, expirationDate: string | null) {
    if (expirationDate && expirationDate < issueDate) {
      throw new UnprocessableEntityException(
        'expirationDate must be on or after issueDate',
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

  private encodeCursor(cursor: CertificationCursor): string {
    const payload = Buffer.from(JSON.stringify(cursor)).toString('base64url');
    return `${payload}.${this.signCursor(payload)}`;
  }

  private decodeCursor(value: string, studentId: string): CertificationCursor {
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
      ) as CertificationCursor;
      if (
        cursor.studentId !== studentId ||
        !this.isValidDate(cursor.issueDate) ||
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
