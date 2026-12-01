import { BadRequestException, ConflictException, HttpException, Injectable, NotFoundException, PreconditionFailedException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { DatabaseService } from '../database/database.service.js';

type Actor = { id: string; role: string };
@Injectable()
export class RemainingPlatformService {
  constructor(private readonly db: DatabaseService) {}

  async createReapplyGrant(a: Actor, studentId: string, body: unknown, key?: string) {
    const x = this.obj(body); this.only(x, ['jobId', 'reason']);
    if (!key || key.length < 8 || key.length > 128) throw new BadRequestException({ code: 'IDEMPOTENCY_KEY_REQUIRED', message: 'Idempotency-Key must contain 8 to 128 characters' });
    const jobId = this.uuid(x.jobId, 'jobId'); const reason = this.str(x.reason, 'reason', 5, 1000);
    const hash = createHash('sha256').update(JSON.stringify({ studentId, jobId, reason })).digest('hex');
    return this.db.withUserContext(a.id, a.role, async c => {
      await c.query('SELECT pg_advisory_xact_lock(hashtext($1),hashtext($2))',[a.id,key]);
      const prior = await c.query('SELECT *,request_hash AS "requestHash" FROM public.student_reapply_grants WHERE created_by=$1 AND idempotency_key=$2', [a.id, key]);
      if (prior.rowCount) { if (prior.rows[0].requestHash !== hash) throw new ConflictException({ code: 'IDEMPOTENCY_KEY_REUSED', message: 'Key was used for a different grant' }); return { data: prior.rows[0], replayed: true }; }
      const student = await c.query("SELECT id FROM public.users WHERE id=$1 AND role='STUDENT' AND is_active IS TRUE", [studentId]);
      if (!student.rowCount) throw new NotFoundException({ code: 'STUDENT_NOT_FOUND', message: 'Active student not found' });
      const job = await c.query('SELECT id FROM public.jobs WHERE id=$1', [jobId]); if (!job.rowCount) throw new NotFoundException({ code: 'JOB_NOT_FOUND', message: 'Job not found' });
      const r = await c.query(`INSERT INTO public.student_reapply_grants(student_id,job_id,created_by,reason,idempotency_key,request_hash)
        VALUES($1,$2,$3,$4,$5,$6) RETURNING id AS "grantId",student_id AS "studentId",job_id AS "jobId",reason,expires_at AS "expiresAt",created_at AS "createdAt"`, [studentId,jobId,a.id,reason,key,hash]);
      await this.audit(c,a.id,'STUDENT_REAPPLY_GRANT_CREATED','USER',studentId,{jobId,grantId:r.rows[0].grantId,reason});
      return { data:r.rows[0], replayed:false };
    });
  }

  async auditLogs(a: Actor,q: Record<string,unknown>) {
    const limit=this.limit(q.limit,50,200);
    return this.db.withUserContext(a.id,a.role,async c=>{
      const r=await c.query(`SELECT l.id,l.actor_user_id AS "actorId",l.action,l.subject_type AS "targetType",l.subject_id AS "targetId",l.details,l.created_at AS "createdAt"
        FROM public.platform_audit_log l WHERE ($1::uuid IS NULL OR l.actor_user_id=$1) AND ($2::text IS NULL OR l.subject_type=$2)
        AND ($3::text IS NULL OR l.subject_id=$3) AND ($4::text IS NULL OR l.action=$4)
        AND ($5::timestamptz IS NULL OR l.created_at >= $5) AND ($6::timestamptz IS NULL OR l.created_at < $6)
        AND ($7::timestamptz IS NULL OR l.created_at < $7)
        AND (current_setting('app.role',true)='MASTER_ADMIN' OR l.subject_type<>'COMPANY' OR EXISTS(SELECT 1 FROM public.portal_company_assignments p WHERE p.company_id::text=l.subject_id AND p.staff_user_id=$8))
        ORDER BY l.created_at DESC,l.id DESC LIMIT $9`, [q.actorId??null,q.targetType??null,q.targetId??null,q.action??null,q.from??null,q.to??null,q.before??null,a.id,limit]);
      return {data:r.rows,meta:{limit,nextBefore:r.rows.length===limit?r.rows.at(-1)?.createdAt:null}};
    },{readOnly:true});
  }

  async override(a:Actor,body:unknown) {
    const x=this.obj(body); this.only(x,['targetType','targetId','action','payload','reason']);
    const type=this.oneOf(x.targetType,'targetType',['APPLICATION','COMPANY','MEMBERSHIP','JOB']);
    const targetId=this.uuid(x.targetId,'targetId'); const action=this.str(x.action,'action',1,80).toUpperCase();
    const payload=this.obj(x.payload??{}); const reason=this.str(x.reason,'reason',20,1000);
    return this.db.withUserContext(a.id,a.role,async c=>{
      await c.query("SELECT set_config('app.override_active','true',true)");
      let before:unknown; let after:unknown;
      if(type==='APPLICATION' && action==='SET_STAGE') {
        this.only(payload,['stage']); const stage=this.oneOf(payload.stage,'payload.stage',['APPLIED','UNDER_REVIEW','SHORTLISTED','INTERVIEW','OFFERED','HIRED','REJECTED','WITHDRAWN']);
        const old=await c.query('SELECT stage,revision FROM public.job_applications WHERE id=$1 FOR UPDATE',[targetId]); if(!old.rowCount)throw new NotFoundException({code:'NOT_FOUND',message:'Application not found'}); before=old.rows[0];
        const upd=await c.query("UPDATE public.job_applications SET stage=$2,revision=revision+1,updated_at=now() WHERE id=$1 RETURNING stage,revision,updated_at AS \"updatedAt\"",[targetId,stage]); after=upd.rows[0];
        await c.query('INSERT INTO public.application_stage_history(application_id,changed_by,from_stage,to_stage) VALUES($1,$2,$3,$4)',[targetId,a.id,old.rows[0].stage,stage]);
      } else if(type==='COMPANY' && action==='SET_STATUS') {
        this.only(payload,['status']);const status=this.oneOf(payload.status,'payload.status',['ACTIVE','SUSPENDED','IN_REVIEW','REJECTED']);
        const old=await c.query('SELECT status FROM public.companies WHERE id=$1 FOR UPDATE',[targetId]);if(!old.rowCount)throw new NotFoundException({code:'NOT_FOUND',message:'Company not found'});before=old.rows[0];
        const upd=await c.query('UPDATE public.companies SET status=$2,updated_at=now() WHERE id=$1 RETURNING id AS "companyId",status,updated_at AS "updatedAt"',[targetId,status]);after=upd.rows[0];
      } else if(type==='MEMBERSHIP' && action==='SET_STATUS') {
        this.only(payload,['status']);const status=this.oneOf(payload.status,'payload.status',['PENDING','ACTIVE','REJECTED','DEACTIVATED']);
        const old=await c.query('SELECT status,role,company_id AS "companyId",user_id AS "userId" FROM public.company_memberships WHERE id=$1 FOR UPDATE',[targetId]);if(!old.rowCount)throw new NotFoundException({code:'NOT_FOUND',message:'Company membership not found'});before=old.rows[0];
        const upd=await c.query('UPDATE public.company_memberships SET status=$2,updated_at=now() WHERE id=$1 RETURNING id,status,role,company_id AS "companyId",user_id AS "userId",updated_at AS "updatedAt"',[targetId,status]);after=upd.rows[0];
      } else if(type==='JOB' && action==='SET_STATUS') {
        this.only(payload,['status']);const status=this.oneOf(payload.status,'payload.status',['DRAFT','PUBLISHED','CLOSED']);
        const old=await c.query('SELECT status,company_id AS "companyId",title FROM public.jobs WHERE id=$1 FOR UPDATE',[targetId]);if(!old.rowCount)throw new NotFoundException({code:'NOT_FOUND',message:'Job not found'});before=old.rows[0];
        const upd=await c.query('UPDATE public.jobs SET status=$2,revision=revision+1,updated_at=now() WHERE id=$1 RETURNING id,status,company_id AS "companyId",revision,updated_at AS "updatedAt"',[targetId,status]);after=upd.rows[0];
      } else throw new BadRequestException({code:'UNSUPPORTED_OVERRIDE',message:'Supported override actions are APPLICATION/SET_STAGE and COMPANY, MEMBERSHIP, or JOB/SET_STATUS'});
      await this.audit(c,a.id,'ADMIN_OVERRIDE_APPLIED',type,targetId,{action,reason,before,after}); return {data:{targetType:type,targetId,action,before,after}};
    });
  }

  async getFlags(a:Actor){return this.db.withUserContext(a.id,a.role,async c=>{const r=await c.query("SELECT settings->'featureFlags' AS flags,revision FROM public.platform_settings WHERE singleton=true");return {data:r.rows[0]?.flags??{},etag:`\"${r.rows[0]?.revision??1}\"`};},{readOnly:true});}
  async patchFlag(a:Actor,key:string,body:unknown,ifMatch?:string){if(!/^[a-z][a-zA-Z0-9_.-]{1,79}$/.test(key))throw new BadRequestException({code:'VALIDATION_ERROR',message:'Invalid feature flag key'});const x=this.obj(body);this.only(x,['enabled','reason']);if(typeof x.enabled!=='boolean')throw new BadRequestException({code:'VALIDATION_ERROR',message:'enabled must be boolean'});const reason=this.str(x.reason,'reason',5,1000);if(!ifMatch)throw new HttpException({code:'IF_MATCH_REQUIRED',message:'If-Match header is required'},428);return this.db.withUserContext(a.id,a.role,async c=>{const r=await c.query('SELECT settings,revision FROM public.platform_settings WHERE singleton=true FOR UPDATE');if(String(r.rows[0].revision)!==ifMatch.replaceAll('"','').replace(/^W\//,''))throw new PreconditionFailedException({code:'ETAG_MISMATCH',message:'Fetch current platform settings and retry'});const flags={...(r.rows[0].settings.featureFlags??{}),[key]:x.enabled};const u=await c.query("UPDATE public.platform_settings SET settings=jsonb_set(settings,'{featureFlags}',$1::jsonb,true),revision=revision+1,updated_by=$2,updated_at=now() WHERE singleton=true RETURNING revision",[JSON.stringify(flags),a.id]);await this.audit(c,a.id,'FEATURE_FLAG_UPDATED','FEATURE_FLAG',key,{enabled:x.enabled,reason});return {data:{key,enabled:x.enabled},etag:`\"${u.rows[0].revision}\"`};});}

  async metrics(a:Actor){return this.db.withUserContext(a.id,a.role,async c=>{const r=await c.query(`SELECT (SELECT count(*)::int FROM public.users WHERE role='STUDENT' AND is_active) AS students,(SELECT count(*)::int FROM public.companies) AS companies,(SELECT count(*)::int FROM public.jobs) AS jobs,(SELECT count(*)::int FROM public.job_applications) AS applications,(SELECT count(*)::int FROM public.job_applications WHERE stage='HIRED') AS hires`);return {data:r.rows[0],generatedAt:new Date().toISOString()};},{readOnly:true});}

  async getSearchFilters(a:Actor){return this.db.withUserContext(a.id,a.role,async c=>{const r=await c.query("SELECT settings->'searchFilters' AS filters,revision FROM public.platform_settings WHERE singleton=true");return {data:r.rows[0]?.filters??{},etag:`\"${r.rows[0]?.revision??1}\"`};},{readOnly:true});}
  async putSearchFilters(a:Actor,body:unknown,ifMatch?:string){const x=this.obj(body);this.only(x,['filters']);const filters=this.obj(x.filters,'filters');if(!ifMatch)throw new HttpException({code:'IF_MATCH_REQUIRED',message:'If-Match header is required'},428);return this.db.withUserContext(a.id,a.role,async c=>{const r=await c.query('SELECT settings,revision FROM public.platform_settings WHERE singleton=true FOR UPDATE');if(String(r.rows[0].revision)!==ifMatch.replaceAll('"','').replace(/^W\//,''))throw new PreconditionFailedException({code:'ETAG_MISMATCH',message:'Fetch current filters and retry'});const settings={...r.rows[0].settings,searchFilters:filters};const u=await c.query('UPDATE public.platform_settings SET settings=$1::jsonb,revision=revision+1,updated_by=$2,updated_at=now() WHERE singleton=true RETURNING revision',[JSON.stringify(settings),a.id]);await this.audit(c,a.id,'SEARCH_FILTERS_UPDATED','PLATFORM','searchFilters',{filters});return {data:filters,etag:`\"${u.rows[0].revision}\"`};});}

  async listSupport(a:Actor,companyId:string){return this.db.withUserContext(a.id,a.role,async c=>{await this.requireCompanyAccess(c,a,companyId);const r=await c.query('SELECT id,company_id AS "companyId",sender_user_id AS "senderUserId",body,created_at AS "createdAt" FROM public.company_support_messages WHERE company_id=$1 ORDER BY created_at,id LIMIT 200',[companyId]);return {data:r.rows};},{readOnly:true});}
  async createSupport(a:Actor,companyId:string,body:unknown){const x=this.obj(body);this.only(x,['message']);const message=this.str(x.message,'message',1,5000);return this.db.withUserContext(a.id,a.role,async c=>{await this.requireCompanyAccess(c,a,companyId);const r=await c.query('INSERT INTO public.company_support_messages(company_id,sender_user_id,body) VALUES($1,$2,$3) RETURNING id,company_id AS "companyId",sender_user_id AS "senderUserId",body,created_at AS "createdAt"',[companyId,a.id,message]);return {data:r.rows[0]};});}
  private async requireCompanyAccess(c:any,a:Actor,id:string){if(a.role==='COMPANY_USER'){const r=await c.query("SELECT 1 FROM public.company_memberships WHERE company_id=$1 AND user_id=$2 AND status='ACTIVE' AND role IN ('COMPANY_ADMIN','COMPANY_HR')",[id,a.id]);if(!r.rowCount)throw new NotFoundException({code:'COMPANY_NOT_FOUND',message:'Company not found'});}else if(a.role==='PORTAL_HR'){const r=await c.query('SELECT 1 FROM public.portal_company_assignments WHERE company_id=$1 AND staff_user_id=$2',[id,a.id]);if(!r.rowCount)throw new NotFoundException({code:'COMPANY_NOT_FOUND',message:'Company not found'});}}
  private async audit(c:any,id:string,action:string,type:string,target:string,details:unknown){await c.query('INSERT INTO public.platform_audit_log(actor_user_id,action,subject_type,subject_id,details) VALUES($1,$2,$3,$4,$5::jsonb)',[id,action,type,target,JSON.stringify(details)]);}
  private obj(v:unknown,n='body'):Record<string,any>{if(!v||typeof v!=='object'||Array.isArray(v))throw new BadRequestException({code:'VALIDATION_ERROR',message:`${n} must be an object`});return v as Record<string,any>;}
  private only(v:Record<string,any>,keys:string[]){const bad=Object.keys(v).filter(k=>!keys.includes(k));if(bad.length)throw new BadRequestException({code:'UNKNOWN_FIELDS',fields:bad});}
  private str(v:unknown,n:string,min:number,max:number){if(typeof v!=='string'||v.trim().length<min||v.trim().length>max)throw new BadRequestException({code:'VALIDATION_ERROR',message:`${n} must be ${min}-${max} characters`});return v.trim();}
  private uuid(v:unknown,n:string){const s=this.str(v,n,36,36);if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(s))throw new BadRequestException({code:'VALIDATION_ERROR',message:`${n} must be a UUID`});return s;}
  private oneOf(v:unknown,n:string,allowed:string[]){if(typeof v!=='string'||!allowed.includes(v))throw new BadRequestException({code:'VALIDATION_ERROR',message:`${n} must be one of ${allowed.join(', ')}`});return v;}
  private limit(v:unknown,d:number,m:number){if(v===undefined)return d;const n=Number(v);if(!Number.isInteger(n)||n<1||n>m)throw new BadRequestException({code:'VALIDATION_ERROR',message:`limit must be from 1 to ${m}`});return n;}
}
