import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { DatabaseService } from '../database/database.service.js';

type ProjectField = 'title' | 'description' | 'projectUrl' | 'repositoryUrl' | 'startDate' | 'endDate';
type ProjectBody = Partial<Record<ProjectField, unknown>>;
type ProjectCursor = { studentId: string; createdAt: string; id: string };
const FIELD_TO_COLUMN: Record<ProjectField, string> = {
  title: 'title', description: 'description', projectUrl: 'project_url',
  repositoryUrl: 'repository_url', startDate: 'start_date', endDate: 'end_date',
};
const FIELDS = Object.keys(FIELD_TO_COLUMN) as ProjectField[];

@Injectable()
export class ProjectService {
  constructor(private readonly database: DatabaseService) {}

  async getProjects(studentId: string, limitInput?: string, cursorInput?: string) {
    try {
      const limit = this.parseLimit(limitInput);
      const cursor = cursorInput ? this.decodeCursor(cursorInput, studentId) : undefined;
      const result = await this.database.withUserContext(studentId, 'STUDENT', (client) => client.query(
        `SELECT id, title, description, project_url AS "projectUrl",
                repository_url AS "repositoryUrl", start_date::text AS "startDate",
                end_date::text AS "endDate", created_at AS "createdAt", updated_at AS "updatedAt"
         FROM public.student_projects
         WHERE student_id = $1 AND ($2::timestamptz IS NULL OR (created_at, id) < ($2, $3::uuid))
         ORDER BY created_at DESC, id DESC LIMIT $4`,
        [studentId, cursor?.createdAt ?? null, cursor?.id ?? null, limit + 1],
      ));
      const hasMore = result.rows.length > limit;
      if (hasMore) result.rows.pop();
      const last = result.rows.at(-1);
      const nextCursor = hasMore && last
        ? this.encodeCursor({ studentId, createdAt: new Date(last.createdAt).toISOString(), id: last.id })
        : null;
      return { data: result.rows, meta: { nextCursor } };
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      console.error('Get student projects error:', error);
      throw new InternalServerErrorException('Unable to retrieve student project records');
    }
  }

  async addProject(studentId: string, body: unknown) {
    const fields = this.validateBody(body, true);
    this.validateDateRange(fields.startDate as string | null | undefined, fields.endDate as string | null | undefined);
    try {
      const result = await this.database.withUserContext(studentId, 'STUDENT', (client) => client.query(
        `INSERT INTO public.student_projects (student_id, title, description, project_url, repository_url, start_date, end_date)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id, title, description, project_url AS "projectUrl", repository_url AS "repositoryUrl",
                   start_date::text AS "startDate", end_date::text AS "endDate", created_at AS "createdAt", updated_at AS "updatedAt"`,
        [studentId, fields.title, fields.description, fields.projectUrl ?? null, fields.repositoryUrl ?? null, fields.startDate ?? null, fields.endDate ?? null],
      ));
      return { message: 'Project created successfully', data: result.rows[0] };
    } catch (error) {
      console.error('Create student project error:', error);
      throw new InternalServerErrorException('Unable to create student project');
    }
  }

  async updateProject(studentId: string, projectId: string, body: unknown) {
    const fields = this.validateBody(body, false);
    if (!this.isUuid(projectId)) throw new NotFoundException('Project not found');
    try {
      const existing = await this.database.withUserContext(studentId, 'STUDENT', (client) => client.query(
        'SELECT start_date::text AS "startDate", end_date::text AS "endDate" FROM public.student_projects WHERE id = $1 AND student_id = $2',
        [projectId, studentId],
      ));
      if (!existing.rows.length) throw new NotFoundException('Project not found');
      const startDate = fields.startDate === undefined ? existing.rows[0].startDate : fields.startDate as string | null;
      const endDate = fields.endDate === undefined ? existing.rows[0].endDate : fields.endDate as string | null;
      this.validateDateRange(startDate, endDate);
      const values: unknown[] = [];
      const assignments: string[] = [];
      for (const field of FIELDS) {
        if (fields[field] !== undefined) {
          values.push(fields[field]);
          assignments.push(`${FIELD_TO_COLUMN[field]} = $${values.length}`);
        }
      }
      assignments.push('updated_at = NOW()');
      values.push(projectId, studentId);
      const result = await this.database.withUserContext(studentId, 'STUDENT', (client) => client.query(
        `UPDATE public.student_projects SET ${assignments.join(', ')}
         WHERE id = $${values.length - 1} AND student_id = $${values.length}
         RETURNING id, title, description, project_url AS "projectUrl", repository_url AS "repositoryUrl",
                   start_date::text AS "startDate", end_date::text AS "endDate", created_at AS "createdAt", updated_at AS "updatedAt"`,
        values,
      ));
      return { message: 'Project updated successfully', data: result.rows[0] };
    } catch (error) {
      if (error instanceof NotFoundException || error instanceof UnprocessableEntityException) throw error;
      console.error('Update student project error:', error);
      throw new InternalServerErrorException('Unable to update student project');
    }
  }

  async deleteProject(studentId: string, projectId: string): Promise<void> {
    if (!this.isUuid(projectId)) throw new NotFoundException('Project not found');
    try {
      const result = await this.database.withUserContext(studentId, 'STUDENT', (client) => client.query(
        'DELETE FROM public.student_projects WHERE id = $1 AND student_id = $2 RETURNING id',
        [projectId, studentId],
      ));
      if (!result.rows.length) throw new NotFoundException('Project not found');
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      console.error('Delete student project error:', error);
      throw new InternalServerErrorException('Unable to delete student project');
    }
  }

  private validateBody(body: unknown, create: boolean): ProjectBody {
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new UnprocessableEntityException('Request body must be an object');
    const input = body as Record<string, unknown>;
    const unknown = Object.keys(input).filter((key) => !FIELDS.includes(key as ProjectField));
    if (unknown.length) throw new UnprocessableEntityException(`Unknown project field(s): ${unknown.join(', ')}`);
    if (!Object.keys(input).length) throw new UnprocessableEntityException('At least one project field is required');
    const fields: ProjectBody = {};
    for (const field of FIELDS) {
      const value = input[field];
      if (value === undefined) continue;
      if (value === null) {
        if (field === 'title' || field === 'description') throw new UnprocessableEntityException(`${field} cannot be null`);
        fields[field] = null;
        continue;
      }
      if (field === 'startDate' || field === 'endDate') {
        if (typeof value !== 'string' || !this.isValidDate(value)) throw new UnprocessableEntityException(`${field} must be a valid YYYY-MM-DD date`);
        fields[field] = value;
        continue;
      }
      if (typeof value !== 'string') throw new UnprocessableEntityException(`${field} must be a string`);
      const normalized = value.trim();
      if ((field === 'title' || field === 'description') && !normalized) throw new UnprocessableEntityException(`${field} is required`);
      if (field === 'title' && normalized.length > 200) throw new UnprocessableEntityException('title must be 200 characters or fewer');
      if (field === 'description' && normalized.length > 5000) throw new UnprocessableEntityException('description must be 5000 characters or fewer');
      if (field === 'projectUrl' || field === 'repositoryUrl') {
        if (normalized.length > 2048) throw new UnprocessableEntityException(`${field} must be 2048 characters or fewer`);
        try {
          const url = new URL(normalized);
          if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error();
        } catch { throw new UnprocessableEntityException(`${field} must be a valid HTTP or HTTPS URL`); }
      }
      fields[field] = normalized;
    }
    if (create && (fields.title === undefined || fields.description === undefined)) throw new UnprocessableEntityException('title and description are required');
    return fields;
  }

  private validateDateRange(start?: string | null, end?: string | null) {
    if (start && end && end < start) throw new UnprocessableEntityException('endDate must be on or after startDate');
  }
  private isValidDate(value: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }
  private parseLimit(value?: string) {
    if (value === undefined) return 20;
    if (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > 100) throw new BadRequestException('limit must be an integer from 1 to 100');
    return Number(value);
  }
  private encodeCursor(cursor: ProjectCursor) {
    const payload = Buffer.from(JSON.stringify(cursor)).toString('base64url');
    return `${payload}.${this.signCursor(payload)}`;
  }
  private decodeCursor(value: string, studentId: string): ProjectCursor {
    const [payload, signature, extra] = value.split('.');
    if (!payload || !signature || extra !== undefined) throw new BadRequestException('Invalid cursor');
    const expected = Buffer.from(this.signCursor(payload));
    const actual = Buffer.from(signature);
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) throw new BadRequestException('Invalid cursor');
    try {
      const cursor = JSON.parse(Buffer.from(payload, 'base64url').toString()) as ProjectCursor;
      if (cursor.studentId !== studentId || Number.isNaN(Date.parse(cursor.createdAt)) || !this.isUuid(cursor.id)) throw new Error();
      return cursor;
    } catch { throw new BadRequestException('Invalid cursor'); }
  }
  private signCursor(payload: string) {
    const secret = process.env.JWT_SECRET;
    if (!secret) throw new InternalServerErrorException('Cursor signing is not configured');
    return createHmac('sha256', secret).update(payload).digest('base64url');
  }
  private isUuid(value: string) {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
  }
}
