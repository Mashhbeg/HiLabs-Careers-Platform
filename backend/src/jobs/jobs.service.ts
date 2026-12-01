import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  NotFoundException,
  PreconditionFailedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service.js';

export type Actor = { id: string; role: string };
type JobInput = {
  title: string;
  description: string;
  employmentType: string;
  workMode: string;
  locations: string[];
  openings: number;
  salary: Record<string, unknown> | null;
  skills: { skillId: string; mandatory: boolean }[];
  minExperienceMonths: number;
  countInternships: boolean;
  eligibility: { batchYears: number[]; programIds: string[]; learnerTypes: string[] };
  applicationDeadline: Date;
};

const JOB_SELECT = `
  j.id, j.company_id AS "companyId", j.title, j.description,
  j.employment_type AS "employmentType", j.work_mode AS "workMode",
  j.locations, j.openings, j.min_experience_months AS "minExperienceMonths",
  j.count_internships AS "countInternships", j.eligibility,
  j.application_deadline AS "applicationDeadline", j.status,
  j.revision, j.created_at AS "createdAt", j.updated_at AS "updatedAt",
  c.name AS "companyName", NULL::text AS "logoUrl",
  CASE WHEN (current_setting('app.role',true)='COMPANY_USER'
            AND EXISTS (SELECT 1 FROM public.company_memberships jm
                        WHERE jm.company_id=c.id
                          AND jm.user_id=nullif(current_setting('app.user_id',true),'')::uuid
                          AND jm.status='ACTIVE'))
            OR (j.salary->>'visible')::boolean IS TRUE THEN j.salary ELSE NULL END AS salary,
  EXISTS (SELECT 1 FROM public.company_domains cd
          WHERE cd.company_id = c.id AND cd.status = 'VERIFIED') AS "domainVerified",
  COALESCE((SELECT jsonb_agg(jsonb_build_object('skillId', s.id, 'name', s.name, 'mandatory', js.mandatory)
                            ORDER BY lower(s.name), s.id)
            FROM public.job_skills js JOIN public.skills s ON s.id = js.skill_id
            WHERE js.job_id = j.id), '[]'::jsonb) AS skills`;

@Injectable()
export class JobsService {
  constructor(private readonly database: DatabaseService) {}

  async copyJob(actor: Actor, companyId: string, jobId: string) {
    return this.database.withUserContext(actor.id, actor.role, async client => {
      await this.companyAccess(client, actor, companyId);
      const source = await client.query(`SELECT * FROM public.jobs WHERE id=$1 AND company_id=$2`, [jobId,companyId]);
      if (!source.rowCount) throw new NotFoundException({code:'NOT_FOUND',message:'Job not found'});
      const j=source.rows[0];
      const inserted=await client.query(`INSERT INTO public.jobs(company_id,created_by,title,description,employment_type,work_mode,locations,openings,salary,min_experience_months,count_internships,eligibility,application_deadline,status,revision)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'DRAFT',1) RETURNING id`,
        [companyId,actor.id,`${j.title} (Copy)`.slice(0,180),j.description,j.employment_type,j.work_mode,j.locations,j.openings,j.salary,j.min_experience_months,j.count_internships,j.eligibility,j.application_deadline]);
      await client.query(`INSERT INTO public.job_skills(job_id,skill_id,mandatory) SELECT $1,skill_id,mandatory FROM public.job_skills WHERE job_id=$2`,[inserted.rows[0].id,jobId]);
      const result=this.present(await this.getJobRow(client,inserted.rows[0].id,companyId));
      return {data:result,etag:this.etag(result.revision)};
    });
  }

  async createJob(actor: Actor, companyId: string, body: unknown, key?: string) {
    this.validateIdempotencyKey(key);
    const input = this.validateJob(body, true);
    const requestHash = this.hash(JSON.stringify(input));
    return this.database.withUserContext(actor.id, actor.role, async (client) => {
      const company = await this.companyAccess(client, actor, companyId);
      if (company.companyStatus !== 'ACTIVE') throw new ForbiddenException({ code: 'COMPANY_NOT_ACTIVE', message: 'Company must be active to create jobs' });
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))', [actor.id, key]);
      const previous = await client.query(
        `SELECT request_hash AS "requestHash", response_body AS "responseBody", created_at AS "createdAt"
         FROM public.job_idempotency_keys WHERE user_id=$1 AND idempotency_key=$2`,
        [actor.id, key],
      );
      if (previous.rowCount) {
        if (Date.now() - new Date(previous.rows[0].createdAt).getTime() >= 24 * 60 * 60 * 1000) {
          await client.query('DELETE FROM public.job_idempotency_keys WHERE user_id=$1 AND idempotency_key=$2', [actor.id,key]);
        } else {
        if (previous.rows[0].requestHash !== requestHash) {
          throw new UnprocessableEntityException({ code: 'IDEMPOTENCY_KEY_REUSED', message: 'This Idempotency-Key was already used with a different request' });
        }
        const data = previous.rows[0].responseBody;
        return { data, etag: this.etag(data.revision) };
        }
      }
      await this.ensureSkills(client, input.skills);
      const inserted = await client.query(
        `INSERT INTO public.jobs
          (company_id, created_by, title, description, employment_type, work_mode, locations,
           openings, salary, min_experience_months, count_internships, eligibility, application_deadline,
           status, revision)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,$11,$12::jsonb,$13,'DRAFT',1)
         RETURNING id`,
        [companyId, actor.id, input.title, input.description, input.employmentType, input.workMode,
          input.locations, input.openings, JSON.stringify(input.salary), input.minExperienceMonths,
          input.countInternships, JSON.stringify(input.eligibility), input.applicationDeadline],
      );
      const jobId = inserted.rows[0].id as string;
      await this.replaceSkills(client, jobId, input.skills);
      const data = this.present(await this.getJobRow(client, jobId));
      await client.query(
        `INSERT INTO public.job_idempotency_keys(user_id,idempotency_key,request_hash,response_body)
         VALUES($1,$2,$3,$4::jsonb)`, [actor.id, key, requestHash, JSON.stringify(data)],
      );
      return { data, etag: this.etag(data.revision) };
    });
  }

  async listCompanyJobs(actor: Actor, companyId: string, query: Record<string, unknown>) {
    const limit = this.limit(query.limit);
    const status = typeof query.status === 'string' ? query.status.toUpperCase() : null;
    if (status && !['DRAFT', 'PUBLISHED', 'CLOSED'].includes(status)) throw this.validation('status must be DRAFT, PUBLISHED, or CLOSED');
    const cursor = query.cursor ? this.decodeCursor(String(query.cursor),'recent') : null;
    return this.database.withUserContext(actor.id, actor.role, async (client) => {
      await this.companyAccess(client, actor, companyId);
      const values: unknown[] = [companyId,status];
      let cursorClause='';
      if(cursor){values.push(cursor.value,cursor.id);cursorClause=` AND (j.created_at,j.id)<($3::timestamptz,$4::uuid)`;}
      values.push(limit+1);
      const result = await client.query(
        `SELECT ${JOB_SELECT} FROM public.jobs j JOIN public.companies c ON c.id=j.company_id
         WHERE j.company_id=$1 AND ($2::text IS NULL OR j.status=$2) ${cursorClause}
         ORDER BY j.created_at DESC,j.id DESC LIMIT $${values.length}`, values,
      );
      const hasMore=result.rows.length>limit, rows=result.rows.slice(0,limit), last=rows.at(-1);
      return { data: rows.map(row=>this.present(row)), meta: { nextCursor: hasMore&&last?this.encodeCursor(last.createdAt,last.id,'recent'):null } };
    });
  }

  async getCompanyJob(actor: Actor, companyId: string, jobId: string) {
    return this.database.withUserContext(actor.id, actor.role, async (client) => {
      await this.companyAccess(client, actor, companyId);
      const data = this.present(await this.getJobRow(client, jobId, companyId));
      return { data, etag: this.etag(data.revision) };
    }, { readOnly: true });
  }

  async updateJob(actor: Actor, companyId: string, jobId: string, body: unknown, ifMatch?: string) {
    if (!ifMatch) throw new HttpException({ statusCode: 428, error: 'Precondition Required', code: 'IF_MATCH_REQUIRED', message: 'If-Match header is required' }, 428);
    const input = this.validatePatch(body);
    return this.database.withUserContext(actor.id, actor.role, async (client) => {
      await this.companyAccess(client, actor, companyId);
      const current = await client.query(
        'SELECT revision,status FROM public.jobs WHERE id=$1 AND company_id=$2 FOR UPDATE', [jobId, companyId],
      );
      if (!current.rowCount) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Job not found' });
      if (this.etag(current.rows[0].revision) !== ifMatch) throw new PreconditionFailedException({ code: 'ETAG_MISMATCH', message: 'Job changed since it was read; fetch the latest job and retry' });
      if (current.rows[0].status === 'CLOSED') throw new ConflictException({ code: 'INVALID_TRANSITION', message: 'A closed job cannot be edited' });
      if (input.skills) await this.ensureSkills(client, input.skills);
      const sets: string[] = [];
      const values: unknown[] = [jobId, companyId];
      const fields: [keyof JobInput, string, (v: unknown) => unknown][] = [
        ['title','title',v=>v],['description','description',v=>v],['employmentType','employment_type',v=>v],
        ['workMode','work_mode',v=>v],['locations','locations',v=>v],['openings','openings',v=>v],
        ['salary','salary',v=>JSON.stringify(v)],['minExperienceMonths','min_experience_months',v=>v],
        ['countInternships','count_internships',v=>v],['eligibility','eligibility',v=>JSON.stringify(v)],
        ['applicationDeadline','application_deadline',v=>v],
      ];
      for (const [field, column, transform] of fields) if (Object.hasOwn(input, field)) {
        values.push(transform(input[field]));
        sets.push(`${column}=$${values.length}${['salary','eligibility'].includes(column) ? '::jsonb' : ''}`);
      }
      values.push(Number(current.rows[0].revision) + 1);
      sets.push(`revision=$${values.length}`, 'updated_at=now()');
      await client.query(`UPDATE public.jobs SET ${sets.join(',')} WHERE id=$1 AND company_id=$2`, values);
      if (input.skills) await this.replaceSkills(client, jobId, input.skills);
      const data = this.present(await this.getJobRow(client, jobId, companyId));
      return { data, etag: this.etag(data.revision) };
    });
  }

  async publishJob(actor: Actor, companyId: string, jobId: string) {
    return this.changeJobState(actor, companyId, jobId, 'PUBLISHED');
  }

  async closeJob(actor: Actor, companyId: string, jobId: string) {
    return this.changeJobState(actor, companyId, jobId, 'CLOSED');
  }

  private async changeJobState(actor: Actor, companyId: string, jobId: string, next: 'PUBLISHED' | 'CLOSED') {
    return this.database.withUserContext(actor.id, actor.role, async (client) => {
      await this.companyAccess(client, actor, companyId);
      const current = await client.query(
        `SELECT j.id,j.status,j.application_deadline AS "applicationDeadline",c.status AS "companyStatus",
          (SELECT count(*)::int FROM public.job_skills s WHERE s.job_id=j.id) AS "skillCount"
         FROM public.jobs j JOIN public.companies c ON c.id=j.company_id
         WHERE j.id=$1 AND j.company_id=$2 FOR UPDATE OF j`, [jobId, companyId],
      );
      const job = current.rows[0];
      if (!job) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Job not found' });
      if (next === 'PUBLISHED') {
        if (job.status !== 'DRAFT') throw new ConflictException({ code: 'INVALID_TRANSITION', message: 'Only a draft job can be published' });
        if (job.companyStatus !== 'ACTIVE') throw this.validation('Company must be ACTIVE before a job can be published');
        if (new Date(job.applicationDeadline).getTime() <= Date.now()) throw this.validation('applicationDeadline must be in the future');
        if (Number(job.skillCount) < 1) throw this.validation('At least one skill is required to publish a job');
      } else if (job.status !== 'PUBLISHED') {
        throw new ConflictException({ code: 'INVALID_TRANSITION', message: 'Only a published job can be closed' });
      }
      await client.query('UPDATE public.jobs SET status=$2,revision=revision+1,updated_at=now() WHERE id=$1', [jobId, next]);
      const data = this.present(await this.getJobRow(client, jobId, companyId));
      return { data, etag: this.etag(data.revision) };
    });
  }

  async listJobs(actor: Actor, query: Record<string, unknown>) {
    const limit = this.limit(query.limit);
    const sort = query.sort === undefined ? 'recent' : String(query.sort);
    if (!['recent', 'deadline'].includes(sort)) throw this.validation('sort must be recent or deadline');
    const cursor = query.cursor ? this.decodeCursor(String(query.cursor), sort) : null;
    const filters: string[] = ["j.status='PUBLISHED'", "c.status='ACTIVE'", '(j.application_deadline IS NULL OR j.application_deadline > now())'];
    // The query references $1 for the student profile but doesn't use role as
    // a SQL bind value; leaving actor.role at $2 makes PostgreSQL reject the
    // parameter list with SQLSTATE 42P18 (could not determine data type).
    const values: unknown[] = [actor.id];
    const add = (value: unknown, cast = '') => { values.push(value); return `$${values.length}${cast}`; };
    if (query.query) {
      const p=add(`%${String(query.query).trim()}%`);
      filters.push(`(j.title ILIKE ${p} OR c.name ILIKE ${p} OR EXISTS (SELECT 1 FROM public.job_skills qjs JOIN public.skills qs ON qs.id=qjs.skill_id WHERE qjs.job_id=j.id AND qs.name ILIKE ${p}))`);
    }
    if (query.workMode) filters.push(`j.work_mode=${add(String(query.workMode).toUpperCase())}`);
    if (query.employmentType) filters.push(`j.employment_type=${add(String(query.employmentType).toUpperCase())}`);
    if (query.companyId) filters.push(`j.company_id=${add(String(query.companyId),'::uuid')}`);
    if (query.location) filters.push(`EXISTS (SELECT 1 FROM unnest(j.locations) AS loc WHERE loc ILIKE ${add('%'+String(query.location).trim()+'%')})`);
    if (query.postedAfter) {
      const date=new Date(String(query.postedAfter)); if (!Number.isFinite(date.getTime())) throw this.validation('postedAfter must be a valid date');
      filters.push(`j.created_at >= ${add(date.toISOString(),'::timestamptz')}`);
    }
    if (query.skillIds) {
      const ids=String(query.skillIds).split(',').map(v=>v.trim()).filter(Boolean);
      filters.push(`EXISTS (SELECT 1 FROM public.job_skills fs WHERE fs.job_id=j.id AND fs.skill_id = ANY(${add(ids,'::uuid[]')}))`);
    }
    if (actor.role === 'STUDENT') {
      filters.push(`((jsonb_array_length(j.eligibility->'batchYears')=0 AND jsonb_array_length(j.eligibility->'programIds')=0 AND jsonb_array_length(j.eligibility->'learnerTypes')=0)
        OR EXISTS (SELECT 1 FROM public.student_profiles sp WHERE sp.user_id=$1
          AND (jsonb_array_length(j.eligibility->'batchYears')=0 OR (j.eligibility->'batchYears') ? sp.batch_year::text)
          AND (jsonb_array_length(j.eligibility->'programIds')=0 OR j.eligibility->'programIds' ? sp.program_id::text)
          AND (jsonb_array_length(j.eligibility->'learnerTypes')=0 OR j.eligibility->'learnerTypes' ? sp.learner_type)))`);
    }
    if (cursor) {
      const cmp = sort === 'deadline' ? '>' : '<';
      const p1=add(cursor.value,'::timestamptz'),p2=add(cursor.id,'::uuid');
      filters.push(`(j.${sort==='deadline'?'application_deadline':'created_at'},j.id) ${cmp} (${p1},${p2})`);
    }
    const direction = sort === 'deadline' ? 'ASC' : 'DESC';
    const take = add(limit+1);
    const result = await this.database.withUserContext(actor.id, actor.role, (client) => client.query(
      `SELECT ${JOB_SELECT} FROM public.jobs j JOIN public.companies c ON c.id=j.company_id
       WHERE ${filters.join(' AND ')} ORDER BY j.${sort==='deadline'?'application_deadline':'created_at'} ${direction},j.id ${direction} LIMIT ${take}`,
      values,
    ), { readOnly: true });
    const hasMore = result.rows.length > limit;
    const data = result.rows.slice(0, limit);
    const last = data.at(-1);
    return { data: data.map(row=>this.present(row)), meta: { nextCursor: hasMore && last ? this.encodeCursor(sort==='deadline' ? last.applicationDeadline : last.createdAt, last.id, sort) : null } };
  }

  async getJob(actor: Actor, jobId: string) {
    return this.database.withUserContext(actor.id, actor.role, async (client) => {
      const data = await this.getJobRow(client, jobId);
      const visibleToCompany = actor.role === 'COMPANY_USER' && await this.isCompanyMember(client, actor, data.companyId);
      const visibleToStudent = actor.role !== 'STUDENT' || await this.studentEligible(client, actor.id, data);
      if (data.status !== 'PUBLISHED' && !visibleToCompany) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Job not found' });
      if (data.status === 'PUBLISHED' && data.companyStatus !== 'ACTIVE') throw new NotFoundException({ code: 'NOT_FOUND', message: 'Job not found' });
      if (!visibleToStudent) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Job not found' });
      return { data: this.present(data), etag: this.etag(data.revision) };
    }, { readOnly: true });
  }

  private async getJobRow(client: PoolClient, jobId: string, companyId?: string) {
    const r = await client.query(`SELECT ${JOB_SELECT},c.status AS "companyStatus"
      FROM public.jobs j JOIN public.companies c ON c.id=j.company_id
      WHERE j.id=$1 AND ($2::uuid IS NULL OR j.company_id=$2)`, [jobId,companyId ?? null]);
    if (!r.rowCount) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Job not found' });
    return r.rows[0];
  }

  private present(row: Record<string, any>): Record<string, any> {
    const { companyName, logoUrl, domainVerified, companyStatus, ...job } = row;
    return {
      ...job,
      company: { id: row.companyId, name: companyName, logoUrl, domainVerified },
      saved: false,
      applied: false,
    };
  }

  private async companyAccess(client: PoolClient, actor: Actor, companyId: string) {
    const r = await client.query(
      `SELECT m.role,m.status AS "membershipStatus",c.status AS "companyStatus"
       FROM public.company_memberships m JOIN public.companies c ON c.id=m.company_id
       WHERE m.company_id=$1 AND m.user_id=$2`,[companyId,actor.id]);
    const membership=r.rows[0];
    if (!membership || membership.membershipStatus!=='ACTIVE') throw new ForbiddenException({code:'COMPANY_MEMBERSHIP_REQUIRED',message:'An active company membership is required'});
    if (membership.companyStatus==='SUSPENDED') throw new ForbiddenException({code:'COMPANY_SUSPENDED',message:'This company is suspended'});
    return membership as {role:string;membershipStatus:string;companyStatus:string};
  }

  private async isCompanyMember(client: PoolClient, actor: Actor, companyId: string) {
    const r=await client.query(`SELECT 1 FROM public.company_memberships m JOIN public.companies c ON c.id=m.company_id
      WHERE m.company_id=$1 AND m.user_id=$2 AND m.status='ACTIVE' AND c.status='ACTIVE'`,[companyId,actor.id]);
    return Boolean(r.rowCount);
  }

  private async studentEligible(client: PoolClient, studentId: string, job: Record<string, any>) {
    const r=await client.query(`SELECT learner_type AS "learnerType",program_id AS "programId",batch_year AS "batchYear",discoverable
      FROM public.student_profiles WHERE user_id=$1`,[studentId]);
    const eligibility=job.eligibility ?? {};
    const p=r.rows[0];
    if (!p) return !eligibility.batchYears?.length && !eligibility.programIds?.length && !eligibility.learnerTypes?.length;
    return (!eligibility.batchYears?.length || eligibility.batchYears.includes(Number(p.batchYear))) &&
      (!eligibility.programIds?.length || eligibility.programIds.includes(p.programId)) &&
      (!eligibility.learnerTypes?.length || eligibility.learnerTypes.includes(p.learnerType));
  }

  private async ensureSkills(client: PoolClient, skills: JobInput['skills']) {
    const ids=[...new Set(skills.map(s=>s.skillId))];
    const result=await client.query('SELECT id FROM public.skills WHERE id=ANY($1::uuid[])', [ids]);
    if (result.rowCount!==ids.length) throw this.validation('skills contains an unknown skillId');
  }

  private async replaceSkills(client: PoolClient, jobId: string, skills: JobInput['skills']) {
    await client.query('DELETE FROM public.job_skills WHERE job_id=$1',[jobId]);
    for (const skill of skills) await client.query('INSERT INTO public.job_skills(job_id,skill_id,mandatory) VALUES($1,$2,$3)',[jobId,skill.skillId,skill.mandatory]);
  }

  private validateJob(body: unknown, requireAll: boolean): JobInput {
    const x=this.object(body);
    const allowed=['title','description','employmentType','workMode','locations','openings','salary','skills','minExperienceMonths','countInternships','eligibility','applicationDeadline'];
    this.only(x,allowed);
    const title=x.title===undefined&&!requireAll?'':this.text(x.title,'title',3,180);
    const description=x.description===undefined&&!requireAll?'':this.text(x.description,'description',1,20000);
    const employmentType=x.employmentType===undefined&&!requireAll?'':this.oneOf(x.employmentType,'employmentType',['INTERNSHIP','APPRENTICESHIP','FULL_TIME','PART_TIME','CONTRACT']);
    const workMode=x.workMode===undefined&&!requireAll?'':this.oneOf(x.workMode,'workMode',['ONSITE','HYBRID','REMOTE']);
    let locations:string[]=[];
    if (x.locations!==undefined || requireAll) {
      if (!Array.isArray(x.locations)||x.locations.length<1||x.locations.length>20) throw this.validation('locations must contain between 1 and 20 strings');
      locations=[...new Set(x.locations.map((v,i)=>this.text(v,`locations[${i}]`,1,120)))];
    }
    const openings=x.openings===undefined&&!requireAll?0:this.integer(x.openings,'openings',1,10000);
    const salary=x.salary===undefined?null:this.validateSalary(x.salary);
    const skills=x.skills===undefined?[]:this.validateSkills(x.skills);
    const minExperienceMonths=x.minExperienceMonths===undefined&&!requireAll?0:this.integer(x.minExperienceMonths,'minExperienceMonths',0,1200);
    const countInternships=x.countInternships===undefined?false:this.boolean(x.countInternships,'countInternships');
    const eligibility=x.eligibility===undefined?{batchYears:[],programIds:[],learnerTypes:[]} : this.validateEligibility(x.eligibility);
    const applicationDeadline=x.applicationDeadline===undefined&&!requireAll?new Date(8640000000000000):this.date(x.applicationDeadline,'applicationDeadline');
    return {title,description,employmentType,workMode,locations,openings,salary,skills,minExperienceMonths,countInternships,eligibility,applicationDeadline};
  }

  private validatePatch(body: unknown): Partial<JobInput> {
    const x=this.object(body); if (!Object.keys(x).length) throw this.validation('At least one job field is required');
    const valid=this.validateJob(x,false); const result:Record<string,unknown>={};
    for (const key of Object.keys(x)) result[key]=valid[key as keyof JobInput];
    return result as Partial<JobInput>;
  }

  private validateSalary(value: unknown) {
    if (value===null) return null;
    const x=this.object(value); this.only(x,['min','max','currency','period','visible']);
    const currency=this.text(x.currency,'salary.currency',3,3).toUpperCase();
    if (!/^[A-Z]{3}$/.test(currency)) throw this.validation('salary.currency must be a 3-letter code');
    const period=this.oneOf(x.period,'salary.period',['HOUR','DAY','WEEK','MONTH','YEAR']);
    const amount=(v:unknown,k:string)=>{if(v===undefined||v===null||v==='')return null;const n=Number(v);if(!Number.isFinite(n)||n<0)throw this.validation(`${k} must be a non-negative number`);return n.toFixed(2);};
    const min=amount(x.min,'salary.min'),max=amount(x.max,'salary.max');
    if(min!==null&&max!==null&&Number(min)>Number(max))throw this.validation('salary.min must not exceed salary.max');
    return {min,max,currency,period,visible:x.visible===undefined?true:this.boolean(x.visible,'salary.visible')};
  }

  private validateSkills(value: unknown): JobInput['skills'] {
    if(!Array.isArray(value)||value.length>100)throw this.validation('skills must contain no more than 100 items');
    const result=value.map((item,i)=>{const x=this.object(item);this.only(x,['skillId','mandatory']);return {skillId:this.uuid(x.skillId,`skills[${i}].skillId`),mandatory:this.boolean(x.mandatory,`skills[${i}].mandatory`)}});
    if(new Set(result.map(x=>x.skillId)).size!==result.length)throw this.validation('skills cannot contain duplicate skillIds');
    return result;
  }

  private validateEligibility(value: unknown): JobInput['eligibility'] {
    const x=this.object(value);this.only(x,['batchYears','programIds','learnerTypes']);
    const batchYears=(x.batchYears??[]) as unknown,programIds=(x.programIds??[]) as unknown,learnerTypes=(x.learnerTypes??[]) as unknown;
    if(!Array.isArray(batchYears)||!Array.isArray(programIds)||!Array.isArray(learnerTypes))throw this.validation('eligibility arrays must be arrays');
    return {batchYears:batchYears.map((v,i)=>this.integer(v,`eligibility.batchYears[${i}]`,2000,2200)),programIds:programIds.map((v,i)=>this.uuid(v,`eligibility.programIds[${i}]`)),learnerTypes:learnerTypes.map(v=>this.oneOf(v,'eligibility.learnerTypes',['ENROLLED','PLACEMENT_SUPPORT']))};
  }

  private object(value:unknown):Record<string,any>{if(!value||typeof value!=='object'||Array.isArray(value))throw this.validation('Request body must be a JSON object');return value as Record<string,any>}
  private only(value:Record<string,unknown>,keys:string[]){const unknown=Object.keys(value).filter(k=>!keys.includes(k));if(unknown.length)throw this.validation(`Unknown fields: ${unknown.join(', ')}`)}
  private text(value:unknown,field:string,min:number,max:number){if(typeof value!=='string'||value.trim().length<min||value.trim().length>max)throw this.validation(`${field} must contain ${min} to ${max} characters`);return value.trim()}
  private oneOf(value:unknown,field:string,choices:string[]){if(typeof value!=='string'||!choices.includes(value.toUpperCase()))throw this.validation(`${field} must be one of ${choices.join(', ')}`);return value.toUpperCase()}
  private integer(value:unknown,field:string,min:number,max:number){const n=Number(value);if(!Number.isInteger(n)||n<min||n>max)throw this.validation(`${field} must be an integer from ${min} to ${max}`);return n}
  private boolean(value:unknown,field:string){if(typeof value!=='boolean')throw this.validation(`${field} must be a boolean`);return value}
  private uuid(value:unknown,field:string){const s=this.text(value,field,36,36);if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(s))throw this.validation(`${field} must be a UUID`);return s}
  private date(value:unknown,field:string){const d=new Date(String(value));if(!Number.isFinite(d.getTime()))throw this.validation(`${field} must be a valid ISO date`);return d}
  private limit(value:unknown){if(value===undefined)return 20;const n=Number(value);if(!Number.isInteger(n)||n<1||n>100)throw new BadRequestException('limit must be an integer from 1 to 100');return n}
  private validateIdempotencyKey(value?:string){if(!value||value.length<8||value.length>128)throw new BadRequestException({code:'IDEMPOTENCY_KEY_REQUIRED',message:'Idempotency-Key must contain 8 to 128 characters'})}
  private etag(revision:unknown){return `"job-${revision}"`}
  private hash(value:string){return createHash('sha256').update(value).digest('hex')}
  private validation(message:string){return new UnprocessableEntityException({code:'VALIDATION_ERROR',message})}

  private encodeCursor(value:unknown,id:string,sort:string){
    const payload=Buffer.from(JSON.stringify({value:new Date(value as string).toISOString(),id,sort})).toString('base64url');
    const signature=createHmac('sha256',process.env.JWT_SECRET??'').update(payload).digest('base64url');return `${payload}.${signature}`;
  }
  private decodeCursor(token:string,sort:string){
    try{const [payload,signature]=token.split('.');if(!payload||!signature)throw new Error('shape');const expected=createHmac('sha256',process.env.JWT_SECRET??'').update(payload).digest('base64url');if(signature.length!==expected.length||!timingSafeEqual(Buffer.from(signature),Buffer.from(expected)))throw new Error('signature');const data=JSON.parse(Buffer.from(payload,'base64url').toString());if(data.sort!==sort||!data.id||!Number.isFinite(new Date(data.value).getTime()))throw new Error('payload');return data as {value:string;id:string;sort:string}}catch{throw new BadRequestException({code:'INVALID_CURSOR',message:'cursor is invalid'})}
  }
}
