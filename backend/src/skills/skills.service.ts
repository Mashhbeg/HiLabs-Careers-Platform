import {
  ConflictException,
  HttpException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
  PreconditionFailedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { DatabaseService } from '../database/database.service.js';

type SkillListBody = { skillIds: string[] };

@Injectable()
export class SkillsService {
  constructor(private readonly database: DatabaseService) {}

  async getCatalog() {
    try {
      const result = await this.database.query(
        `SELECT id, name
         FROM public.skills
         ORDER BY lower(name), id`,
      );
      return { data: result.rows };
    } catch (error) {
      console.error('Get skill catalog error:', error);
      throw new InternalServerErrorException('Unable to retrieve the skill catalog');
    }
  }

  async addCatalogSkill(actorId: string, actorRole: string, body: unknown) {
    const name = this.validateCatalogBody(body);
    try {
      const result = await this.database.withUserContext(
        actorId,
        actorRole,
        (client) => client.query(
        `INSERT INTO public.skills (name)
         VALUES ($1)
         RETURNING id, name, created_at AS "createdAt", updated_at AS "updatedAt"`,
        [name],
        ),
      );
      return { message: 'Skill created successfully', data: result.rows[0] };
    } catch (error) {
      if ((error as { code?: string })?.code === '23505') {
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          code: 'SKILL_ALREADY_EXISTS',
          message: 'A skill with this name already exists',
        });
      }
      console.error('Create catalog skill error:', error);
      throw new InternalServerErrorException('Unable to create skill');
    }
  }

  async renameCatalogSkill(actorId: string, actorRole: string, skillId: string, body: unknown) {
    const name = this.validateCatalogBody(body);
    try {
      return await this.database.withUserContext(actorId, actorRole, async client => {
        const updated = await client.query(`UPDATE public.skills SET name=$2,updated_at=now() WHERE id=$1
          RETURNING id,name,created_at AS "createdAt",updated_at AS "updatedAt"`, [skillId,name]);
        if (!updated.rowCount) throw new NotFoundException({code:'SKILL_NOT_FOUND',message:'Skill not found'});
        await client.query(`INSERT INTO public.platform_audit_log(actor_user_id,action,subject_type,subject_id,details)
          VALUES($1,'SKILL_RENAMED','SKILL',$2,$3::jsonb)`, [actorId,skillId,JSON.stringify({name})]);
        return {message:'Skill updated successfully',data:updated.rows[0]};
      });
    } catch (error) {
      if (error instanceof NotFoundException || error instanceof ConflictException) throw error;
      if ((error as {code?:string})?.code==='23505') throw new ConflictException({code:'SKILL_ALREADY_EXISTS',message:'A skill with this name already exists'});
      throw error;
    }
  }

  async getStudentSkills(studentId: string) {
    try {
      return await this.database.withUserContext(
        studentId,
        'STUDENT',
        async (client) => {
          const versionResult = await client.query(
            'SELECT revision FROM public.student_skill_sets WHERE student_id = $1',
            [studentId],
          );
          const skillsResult = await client.query(
            `SELECT skill.id AS "skillId", skill.name
             FROM public.student_skills AS selected
             JOIN public.skills AS skill ON skill.id = selected.skill_id
             WHERE selected.student_id = $1
             ORDER BY lower(skill.name), skill.id`,
          [studentId],
          );
          const revision = versionResult.rows[0]?.revision ?? '0';
          return { data: skillsResult.rows, etag: this.createEtag(revision) };
        },
        { isolationLevel: 'REPEATABLE READ', readOnly: true },
      );
    } catch (error) {
      console.error('Get student skills error:', error);
      throw new InternalServerErrorException('Unable to retrieve student skills');
    }
  }

  async replaceStudentSkills(
    studentId: string,
    body: unknown,
    ifMatch?: string,
  ) {
    if (!ifMatch) {
      throw new HttpException({
        statusCode: 428,
        error: 'Precondition Required',
        code: 'IF_MATCH_REQUIRED',
        message: 'If-Match header is required',
      }, 428);
    }
    const { skillIds } = this.validateSkillListBody(body);
    try {
      return await this.database.withUserContext(
        studentId,
        'STUDENT',
        async (client) => {
      await client.query(
        `INSERT INTO public.student_skill_sets (student_id)
         VALUES ($1)
         ON CONFLICT (student_id) DO NOTHING`,
        [studentId],
      );
      const versionResult = await client.query(
        `SELECT revision
         FROM public.student_skill_sets
         WHERE student_id = $1
         FOR UPDATE`,
        [studentId],
      );
      const currentEtag = this.createEtag(versionResult.rows[0].revision);
      if (ifMatch !== currentEtag) {
        throw new PreconditionFailedException({
          statusCode: 412,
          error: 'Precondition Failed',
          code: 'ETAG_MISMATCH',
          message: 'The student skills list has changed; fetch it and retry',
        });
      }

      const foundSkills = await client.query(
        'SELECT id FROM public.skills WHERE id = ANY($1::uuid[])',
        [skillIds],
      );
      if (foundSkills.rows.length !== skillIds.length) {
        throw new UnprocessableEntityException(
          'skillIds contains an unknown skill ID',
        );
      }

      await client.query(
        'DELETE FROM public.student_skills WHERE student_id = $1',
        [studentId],
      );
      if (skillIds.length > 0) {
        await client.query(
          `INSERT INTO public.student_skills (student_id, skill_id)
           SELECT $1, selected.skill_id
           FROM unnest($2::uuid[]) AS selected(skill_id)`,
          [studentId, skillIds],
        );
      }
      const updatedVersion = await client.query(
        `UPDATE public.student_skill_sets
         SET revision = revision + 1, updated_at = now()
         WHERE student_id = $1
         RETURNING revision`,
        [studentId],
      );
      const skillsResult = await client.query(
        `SELECT skill.id AS "skillId", skill.name
         FROM public.student_skills AS selected
         JOIN public.skills AS skill ON skill.id = selected.skill_id
         WHERE selected.student_id = $1
         ORDER BY lower(skill.name), skill.id`,
        [studentId],
      );
      return {
        message: 'Student skills updated successfully',
        data: skillsResult.rows,
        etag: this.createEtag(updatedVersion.rows[0].revision),
      };
        },
      );
    } catch (error) {
      if (
        error instanceof PreconditionFailedException ||
        error instanceof UnprocessableEntityException
      ) {
        throw error;
      }
      console.error('Replace student skills error:', error);
      throw new InternalServerErrorException('Unable to update student skills');
    }
  }

  private validateCatalogBody(body: unknown): string {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new UnprocessableEntityException('Request body must be an object');
    }
    const input = body as Record<string, unknown>;
    const unknownFields = Object.keys(input).filter((field) => field !== 'name');
    if (unknownFields.length > 0) {
      throw new UnprocessableEntityException(
        `Unknown skill field(s): ${unknownFields.join(', ')}`,
      );
    }
    if (typeof input.name !== 'string') {
      throw new UnprocessableEntityException('name is required and must be a string');
    }
    const name = input.name.trim();
    if (!name || name.length > 100) {
      throw new UnprocessableEntityException(
        'name must contain 1 to 100 characters',
      );
    }
    return name;
  }

  private validateSkillListBody(body: unknown): SkillListBody {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new UnprocessableEntityException('Request body must be an object');
    }
    const input = body as Record<string, unknown>;
    const unknownFields = Object.keys(input).filter((field) => field !== 'skillIds');
    if (unknownFields.length > 0) {
      throw new UnprocessableEntityException(
        `Unknown student skills field(s): ${unknownFields.join(', ')}`,
      );
    }
    if (!Array.isArray(input.skillIds)) {
      throw new UnprocessableEntityException('skillIds must be an array');
    }
    const skillIds = input.skillIds as unknown[];
    if (skillIds.some((id) => typeof id !== 'string' || !this.isUuid(id))) {
      throw new UnprocessableEntityException(
        'Every skillIds entry must be a UUID',
      );
    }
    if (new Set(skillIds).size !== skillIds.length) {
      throw new UnprocessableEntityException('skillIds must not contain duplicates');
    }
    return { skillIds: skillIds as string[] };
  }

  private createEtag(revision: string | number | bigint): string {
    return `"skills-${revision.toString()}"`;
  }

  private isUuid(value: string): boolean {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      value,
    );
  }
}
