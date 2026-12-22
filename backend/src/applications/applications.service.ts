import { BadRequestException, ConflictException, ForbiddenException, HttpException, Injectable, NotFoundException, PreconditionFailedException, UnprocessableEntityException } from '@nestjs/common';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { DatabaseService } from '../database/database.service.js';
import { ProfileCompletionService } from '../student/profile-completion.service.js';

export type ApplicationActor = { id: string; role: string };
const STAGES = ['APPLIED','UNDER_REVIEW','SHORTLISTED','INTERVIEW','OFFERED','HIRED'] as const;
const REASONS = ['SKILLS_MISMATCH','EXPERIENCE_MISMATCH','POSITION_FILLED','INTERVIEW_NOT_CLEARED','NO_SHOW','OTHER'];
const WITHDRAWAL_REASONS = ['OFFER_DECLINED','ACCEPTED_OTHER_OFFER','NOT_INTERESTED','OTHER'];
const INTERVIEW_FIELDS = `i.application_id AS "applicationId", i.scheduled_at AS "scheduledAt",
  i.time_zone AS "timeZone", i.location,
  to_char(i.scheduled_at AT TIME ZONE i.time_zone, 'YYYY-MM-DD') AS date,
  to_char(i.scheduled_at AT TIME ZONE i.time_zone, 'HH24:MI') AS time`;
const OFFER_FIELDS = `application_id AS "applicationId", to_char(start_date, 'YYYY-MM-DD') AS "startDate",
  details, status, sent_at AS "sentAt", responded_at AS "respondedAt"`;

@Injectable()
export class ApplicationsService {
  constructor(private readonly db: DatabaseService, private readonly completion: ProfileCompletionService) {}

  async getOffer(actor: ApplicationActor, applicationId: string, companyId?: string) {
    return this.db.withUserContext(actor.id, actor.role, async client => {
      if (companyId) await this.companyAccess(client, actor, companyId);
      const application = await this.findApplication(client, applicationId);
      if (companyId ? application.company_id !== companyId : application.student_id !== actor.id) {
        throw new NotFoundException('Application not found');
      }
      const offer = await client.query(`SELECT ${OFFER_FIELDS} FROM public.application_offers WHERE application_id = $1`, [applicationId]);
      return { data: { offer: offer.rows[0] ?? null, stage: application.stage, revision: Number(application.revision) } };
    }, { readOnly: true });
  }

  async sendOffer(actor: ApplicationActor, companyId: string, applicationId: string, ifMatch: string | undefined, body: unknown) {
    if (!ifMatch) throw new HttpException({ code: 'IF_MATCH_REQUIRED', message: 'If-Match header is required' }, 428);
    const input = this.obj(body);
    this.only(input, ['startDate', 'details']);
    const startDate = this.text(input.startDate, 'startDate', 10, 10);
    const date = new Date(`${startDate}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== startDate) {
      throw new UnprocessableEntityException('Enter a valid start date.');
    }
    const details = this.text(input.details, 'details', 1, 4000);
    return this.db.withUserContext(actor.id, actor.role, async client => {
      await this.companyAccess(client, actor, companyId);
      const application = await this.findApplication(client, applicationId, true);
      if (application.company_id !== companyId) throw new NotFoundException('Application not found');
      this.checkEtag(application, ifMatch);
      if (application.stage !== 'INTERVIEW') {
        throw new ConflictException({ code: 'INVALID_TRANSITION', message: 'Only an applicant at the Interview stage can receive an offer.' });
      }
      const offer = await client.query(`INSERT INTO public.application_offers (application_id, company_id, start_date, details)
        VALUES ($1, $2, $3::date, $4) ON CONFLICT (application_id) DO NOTHING RETURNING ${OFFER_FIELDS}`,
      [applicationId, companyId, startDate, details]);
      if (!offer.rowCount) throw new ConflictException({ code: 'OFFER_ALREADY_SENT', message: 'An offer has already been sent.' });
      const updated = await client.query(`UPDATE public.job_applications
        SET stage = 'OFFERED', revision = revision + 1, updated_at = now() WHERE id = $1 RETURNING revision`, [applicationId]);
      await client.query(`INSERT INTO public.application_stage_history
        (application_id, changed_by, from_stage, to_stage) VALUES ($1, $2, 'INTERVIEW', 'OFFERED')`, [applicationId, actor.id]);
      return { data: { offer: offer.rows[0], stage: 'OFFERED', revision: Number(updated.rows[0].revision) } };
    });
  }

  async respondToOffer(actor: ApplicationActor, applicationId: string, ifMatch: string | undefined, body: unknown) {
    if (!ifMatch) throw new HttpException({ code: 'IF_MATCH_REQUIRED', message: 'If-Match header is required' }, 428);
    const input = this.obj(body);
    this.only(input, ['decision']);
    const decision = this.oneOf(input.decision, 'decision', ['ACCEPTED', 'DECLINED']);
    return this.db.withUserContext(actor.id, actor.role, async client => {
      const application = await this.findApplication(client, applicationId, true);
      if (application.student_id !== actor.id) throw new NotFoundException('Application not found');
      this.checkEtag(application, ifMatch);
      if (application.stage !== 'OFFERED') throw new ConflictException('This application has no offer awaiting a response.');
      const updated = await client.query(`UPDATE public.application_offers SET status = $2, responded_at = now()
        WHERE application_id = $1 AND status = 'PENDING' RETURNING ${OFFER_FIELDS}`, [applicationId, decision]);
      if (!updated.rowCount) throw new ConflictException({ code: 'OFFER_NOT_PENDING', message: 'This offer is no longer awaiting a response.' });
      const revision = await client.query(`UPDATE public.job_applications SET revision = revision + 1, updated_at = now()
        WHERE id = $1 RETURNING revision`, [applicationId]);
      return { data: { offer: updated.rows[0], stage: application.stage, revision: Number(revision.rows[0].revision) } };
    });
  }

  async getInterview(actor: ApplicationActor, companyId: string, applicationId: string) {
    return this.db.withUserContext(actor.id, actor.role, async client => {
      await this.companyAccess(client, actor, companyId);
      const application = await this.findApplication(client, applicationId);
      if (application.company_id !== companyId) throw new NotFoundException('Application not found');
      const interview = await client.query(`SELECT ${INTERVIEW_FIELDS} FROM public.application_interviews i
        WHERE i.application_id = $1 AND i.company_id = $2`, [applicationId, companyId]);
      return {
        data: { interview: interview.rows[0] ?? null, revision: Number(application.revision), stage: application.stage },
        etag: this.etag(application.revision),
      };
    }, { readOnly: true });
  }

  async saveInterview(actor: ApplicationActor, companyId: string, applicationId: string, ifMatch: string | undefined, body: unknown) {
    if (!ifMatch) throw new HttpException({ code: 'IF_MATCH_REQUIRED', message: 'If-Match header is required' }, 428);
    const input = this.obj(body);
    this.only(input, ['date', 'time', 'timeZone', 'location']);
    const date = this.text(input.date, 'date', 10, 10);
    const time = this.text(input.time, 'time', 5, 5);
    const location = this.text(input.location, 'location', 1, 500);
    const requestedZone = this.text(input.timeZone, 'timeZone', 1, 120);
    const localTime = `${date}T${time}`;
    const parsed = new Date(`${localTime}:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(localTime) ||
        !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 16) !== localTime) {
      throw new UnprocessableEntityException('Enter a valid interview date and time.');
    }
    let timeZone: string;
    try {
      timeZone = new Intl.DateTimeFormat('en', { timeZone: requestedZone }).resolvedOptions().timeZone;
      if (!/^[A-Za-z]/.test(timeZone)) throw new RangeError('Expected a named time zone.');
    } catch {
      throw new UnprocessableEntityException('Enter a valid time zone, such as Asia/Kolkata.');
    }
    return this.db.withUserContext(actor.id, actor.role, async client => {
      await this.companyAccess(client, actor, companyId);
      const application = await this.findApplication(client, applicationId, true);
      if (application.company_id !== companyId) throw new NotFoundException('Application not found');
      this.checkEtag(application, ifMatch);
      if (!['SHORTLISTED', 'INTERVIEW'].includes(application.stage)) {
        throw new ConflictException({ code: 'INVALID_TRANSITION', message: 'Shortlist the candidate before scheduling an interview.' });
      }
      const converted = await client.query(`SELECT
        ($1::timestamp AT TIME ZONE $2) > now() AS future,
        (($1::timestamp AT TIME ZONE $2) AT TIME ZONE $2) = $1::timestamp AS "validLocalTime"`, [localTime, timeZone]);
      if (!converted.rows[0].validLocalTime) {
        throw new UnprocessableEntityException('That local time does not exist in the selected time zone. Choose another time.');
      }
      if (!converted.rows[0].future) throw new UnprocessableEntityException('Choose a future interview date and time.');
      const interview = await client.query(`INSERT INTO public.application_interviews AS i
        (application_id, company_id, scheduled_at, time_zone, location)
        VALUES ($1, $2, $3::timestamp AT TIME ZONE $4, $4, $5)
        ON CONFLICT (application_id) DO UPDATE SET scheduled_at = EXCLUDED.scheduled_at,
          time_zone = EXCLUDED.time_zone, location = EXCLUDED.location, updated_at = now()
        RETURNING ${INTERVIEW_FIELDS}`, [applicationId, companyId, localTime, timeZone, location]);
      const updated = await client.query(`UPDATE public.job_applications
        SET stage = 'INTERVIEW', revision = revision + 1, updated_at = now()
        WHERE id = $1 RETURNING revision`, [applicationId]);
      if (application.stage === 'SHORTLISTED') {
        await client.query(`INSERT INTO public.application_stage_history
          (application_id, changed_by, from_stage, to_stage) VALUES ($1, $2, 'SHORTLISTED', 'INTERVIEW')`, [applicationId, actor.id]);
      }
      const revision = updated.rows[0].revision;
      return { data: { interview: interview.rows[0], revision: Number(revision), stage: 'INTERVIEW' }, etag: this.etag(revision) };
    });
  }

  listStudentInterviews(actor: ApplicationActor) {
    return this.db.withUserContext(actor.id, actor.role, async client => {
      const interviews = await client.query(`SELECT ${INTERVIEW_FIELDS}, j.title AS "jobTitle", c.name AS "companyName"
        FROM public.application_interviews i
        JOIN public.job_applications a ON a.id = i.application_id
        JOIN public.jobs j ON j.id = a.job_id
        JOIN public.companies c ON c.id = a.company_id
        WHERE a.student_id = $1 AND a.stage = 'INTERVIEW'
        ORDER BY i.scheduled_at, i.application_id`, [actor.id]);
      return { data: interviews.rows };
    }, { readOnly: true });
  }

  async apply(actor: ApplicationActor, jobId: string, key: string | undefined, body: unknown) {
    this.requireKey(key); const input=this.obj(body); this.only(input,['resumeId','coverLetter']);
    const resumeId=input.resumeId===undefined?null:this.uuid(input.resumeId,'resumeId');
    const coverLetter=input.coverLetter===undefined?null:this.text(input.coverLetter,'coverLetter',0,5000);
    const requestHash=createHash('sha256').update(JSON.stringify({jobId,resumeId,coverLetter})).digest('hex');
    return this.db.withUserContext(actor.id,actor.role,async client=>{
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1),hashtext($2))',[actor.id,key]);
      const prior=await client.query(`SELECT a.*, (a.student_id=$1) AS owner FROM public.job_applications a WHERE a.student_id=$1 AND a.idempotency_key=$2`,[actor.id,key]);
      if(prior.rowCount){const p=prior.rows[0]; if(p.request_hash!==requestHash)throw new UnprocessableEntityException({code:'IDEMPOTENCY_KEY_REUSED',message:'Idempotency-Key was used with a different application'});return {data:this.publicApplication(p),etag:this.etag(p.revision),replayed:true};}
      const jr=await client.query(`SELECT j.*,c.status AS company_status FROM public.jobs j JOIN public.companies c ON c.id=j.company_id WHERE j.id=$1`,[jobId]);
      const job=jr.rows[0]; if(!job||job.status!=='PUBLISHED'||job.company_status!=='ACTIVE')throw new ConflictException({code:'JOB_NOT_OPEN',message:'Job is not open for applications'});
      if(new Date(job.application_deadline).getTime()<=Date.now())throw new UnprocessableEntityException({code:'JOB_DEADLINE_PASSED',message:'The application deadline has passed'});
      const old=await client.query(`SELECT a.stage,COALESCE((SELECT max(h.created_at) FROM public.application_stage_history h WHERE h.application_id=a.id AND h.to_stage='WITHDRAWN'),a.applied_at) AS withdrawn_at FROM public.job_applications a WHERE a.student_id=$1 AND a.job_id=$2 ORDER BY a.applied_at DESC LIMIT 1`,[actor.id,jobId]);
      if(old.rowCount && old.rows[0].stage!=='WITHDRAWN')throw new ConflictException({code:'APPLICATION_ALREADY_EXISTS',message:'An application already exists for this job'});
      let grantId:string|null=null;
      if(old.rowCount && new Date(old.rows[0].withdrawn_at).getTime()>Date.now()-90*86400000){
        const grant=await client.query(`SELECT id FROM public.student_reapply_grants WHERE student_id=$1 AND job_id=$2 AND used_at IS NULL AND expires_at>now() ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,[actor.id,jobId]);
        if(!grant.rowCount)throw new ConflictException({code:'REAPPLY_COOLDOWN',availableFrom:new Date(new Date(old.rows[0].withdrawn_at).getTime()+90*86400000).toISOString(),message:'You can reapply 90 days after withdrawing unless a portal staff grant is active'});
        grantId=grant.rows[0].id;
      }
      const eligibility=job.eligibility??{};
      const candidate=await client.query(`SELECT learner_type AS "learnerType",program_id AS "programId",batch_year AS "batchYear" FROM public.student_profiles WHERE user_id=$1`,[actor.id]);
      const p=candidate.rows[0];
      if((eligibility.learnerTypes?.length&&!eligibility.learnerTypes.includes(p?.learnerType))||(eligibility.programIds?.length&&!eligibility.programIds.includes(p?.programId))||(eligibility.batchYears?.length&&!eligibility.batchYears.includes(Number(p?.batchYear))))throw new UnprocessableEntityException({code:'JOB_NOT_ELIGIBLE',message:'Your student profile does not meet this job’s eligibility requirements'});
      const comp=await this.completion.getCompletion(actor.id); const percentage=Number(comp.data.percentage);
      if(percentage<50)throw new UnprocessableEntityException({code:'PROFILE_INCOMPLETE',message:'Complete at least 50% of your profile before applying',missingSections:comp.data.sections.filter(s=>!s.complete).map(s=>s.key)});
      const resume=await client.query(`SELECT r.id,r.file_id,f.status,f.virus_scan_status FROM public.student_resumes r JOIN public.files f ON f.id=r.file_id WHERE r.student_id=$1 AND ($2::uuid IS NULL AND r.is_current OR r.id=$2) FOR UPDATE OF r,f`,[actor.id,resumeId]);
      if(!resume.rowCount)throw new UnprocessableEntityException({code:'RESUME_REQUIRED',message:'A current READY and CLEAN resume is required'});
      if(resume.rows[0].status==='PENDING'||resume.rows[0].virus_scan_status==='PENDING')throw new ConflictException({code:'FILE_SCAN_PENDING',message:'Resume scan is still pending'});
      if(resume.rows[0].status!=='READY'||resume.rows[0].virus_scan_status!=='CLEAN')throw new UnprocessableEntityException({code:'FILE_REJECTED',message:'Resume did not pass its security scan'});
      const snapshot=await this.snapshot(client,actor.id);
      const match=await client.query(`SELECT COALESCE(array_agg(s.name) FILTER (WHERE js.mandatory AND NOT EXISTS(SELECT 1 FROM public.student_skills ss WHERE ss.student_id=$2 AND ss.skill_id=js.skill_id)), '{}') AS missing_skills FROM public.job_skills js JOIN public.skills s ON s.id=js.skill_id WHERE js.job_id=$1`,[jobId,actor.id]);
      const reasons:string[]=[]; if(match.rows[0].missing_skills.length)reasons.push('MISSING_MANDATORY_SKILLS');
      const exp=await client.query(`SELECT COALESCE(sum(GREATEST(1,((COALESCE(end_date,CURRENT_DATE)-start_date)/30)::int)),0)::int AS months FROM public.student_experiences WHERE student_id=$1 AND employment_type NOT IN ('INTERNSHIP','APPRENTICESHIP')`,[actor.id]);
      if(Number(exp.rows[0].months)<Number(job.min_experience_months))reasons.push('INSUFFICIENT_EXPERIENCE');
      const added=await client.query(`INSERT INTO public.job_applications(job_id,company_id,student_id,resume_id,cover_letter,student_snapshot,qualification,qualification_reasons,idempotency_key,request_hash)
        VALUES($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9,$10) RETURNING *`,[jobId,job.company_id,actor.id,resume.rows[0].id,coverLetter,JSON.stringify(snapshot),reasons.length?'NOT_QUALIFIED':'QUALIFIED',reasons,key,requestHash]);
      const a=added.rows[0]; await client.query(`INSERT INTO public.application_stage_history(application_id,changed_by,to_stage) VALUES($1,$2,'APPLIED')`,[a.id,actor.id]);
      if(grantId)await client.query('UPDATE public.student_reapply_grants SET used_at=now() WHERE id=$1',[grantId]);
      return {data:this.publicApplication(a),etag:this.etag(a.revision),replayed:false};
    });
  }

  listMine(actor:ApplicationActor,q:Record<string,unknown>){const limit=this.limit(q.limit);return this.db.withUserContext(actor.id,actor.role,async c=>{const r=await c.query(`SELECT a.*,j.title AS "jobTitle",j.status AS "jobStatus",co.name AS "companyName" FROM public.job_applications a JOIN public.jobs j ON j.id=a.job_id JOIN public.companies co ON co.id=a.company_id WHERE a.student_id=$1 AND ($2::text IS NULL OR a.stage=$2) ORDER BY a.applied_at DESC,a.id DESC LIMIT $3`,[actor.id,q.stage?String(q.stage).toUpperCase():null,limit]);return {data:r.rows.map(x=>this.publicApplication(x))};},{readOnly:true});}
  async getMine(actor:ApplicationActor,id:string){return this.db.withUserContext(actor.id,actor.role,async c=>{const a=await this.findApplication(c,id);if(a.student_id!==actor.id)throw new NotFoundException({code:'NOT_FOUND',message:'Application not found'});const h=await c.query(`SELECT from_stage AS "fromStage",to_stage AS "toStage",reason_code AS "reasonCode",message_to_candidate AS "messageToCandidate",created_at AS "createdAt" FROM public.application_stage_history WHERE application_id=$1 ORDER BY created_at,id`,[id]);return {data:{...this.publicApplication(a),history:h.rows},etag:this.etag(a.revision)};},{readOnly:true});}
  async withdraw(actor:ApplicationActor,id:string,ifMatch:string|undefined,body:unknown){if(!ifMatch)throw new HttpException({code:'IF_MATCH_REQUIRED',message:'If-Match header is required'},428);const x=this.obj(body);this.only(x,['reason','note']);const reason=this.oneOf(x.reason,'reason',WITHDRAWAL_REASONS);const note=x.note===undefined?null:this.text(x.note,'note',0,2000);return this.db.withUserContext(actor.id,actor.role,async c=>{const a=await this.findApplication(c,id,true);if(a.student_id!==actor.id)throw new NotFoundException({code:'NOT_FOUND',message:'Application not found'});this.checkEtag(a,ifMatch);if(['HIRED','REJECTED','WITHDRAWN'].includes(a.stage))throw new ConflictException({code:'INVALID_TRANSITION',message:'This application can no longer be withdrawn'});const old=a.stage;const r=await c.query(`UPDATE public.job_applications SET stage='WITHDRAWN',revision=revision+1,updated_at=now() WHERE id=$1 RETURNING *`,[id]);await c.query(`INSERT INTO public.application_stage_history(application_id,changed_by,from_stage,to_stage,reason_code,message_to_candidate) VALUES($1,$2,$3,'WITHDRAWN',$4,$5)`,[id,actor.id,old,reason,note]);return {data:this.publicApplication(r.rows[0]),etag:this.etag(r.rows[0].revision)};});}

  async listForJob(actor: ApplicationActor, companyId: string, jobId: string, q: Record<string, unknown>) {
    const limit = this.limit(q.limit);
    const stages = this.parseStages(q.stage);
    const qualification = q.qualification === undefined ? null : this.oneOf(q.qualification, 'qualification', ['QUALIFIED', 'NOT_QUALIFIED']);
    const search = q.query === undefined ? null : this.text(q.query, 'query', 1, 120);
    const learnerType = q.learnerType === undefined ? null : this.oneOf(q.learnerType, 'learnerType', ['ENROLLED', 'PLACEMENT_SUPPORT']);
    const batchYear = q.batchYear === undefined ? null : Number(q.batchYear);
    if (batchYear !== null && (!Number.isInteger(batchYear) || batchYear < 2000 || batchYear > 2200)) {
      throw new BadRequestException({ code: 'VALIDATION_ERROR', message: 'batchYear must be between 2000 and 2200' });
    }
    const requestedSort = String(q.sort ?? 'appliedAt');
    const sort = requestedSort === 'recent' ? 'appliedAt' : requestedSort;
    if (!['appliedAt', 'qualification', 'matchScore'].includes(sort)) {
      throw new BadRequestException({ code: 'VALIDATION_ERROR', message: 'sort must be appliedAt, qualification, or matchScore' });
    }
    const cursor = this.parseRecruiterCursor(q.cursor, sort);

    return this.db.withUserContext(actor.id, actor.role, async c => {
      await this.companyAccess(c, actor, companyId);
      const r = await c.query(`WITH scored AS (
        SELECT a.*, p.first_name AS \"firstName\", p.last_name AS \"lastName\", p.headline,
          p.learner_type AS \"learnerType\", pr.name AS \"programName\", p.batch_year AS \"batchYear\",
          p.profile_photo_file_id AS \"photoFileId\",
          CASE WHEN array_position(ARRAY['APPLIED','UNDER_REVIEW','SHORTLISTED','INTERVIEW','OFFERED','HIRED']::text[],a.stage)>=array_position(ARRAY['APPLIED','SHORTLISTED','INTERVIEW','OFFERED']::text[],co.contact_reveal_stage) THEN u.email END AS \"contactEmail\",
          CASE WHEN array_position(ARRAY['APPLIED','UNDER_REVIEW','SHORTLISTED','INTERVIEW','OFFERED','HIRED']::text[],a.stage)>=array_position(ARRAY['APPLIED','SHORTLISTED','INTERVIEW','OFFERED']::text[],co.contact_reveal_stage) THEN p.phone END AS \"contactPhone\",
          (CASE WHEN req.total=0 THEN 45 ELSE round(45.0*req.matched/req.total) END
            + CASE WHEN COALESCE(exp.months,0)>=j.min_experience_months THEN 20 ELSE 0 END
            + CASE WHEN rs.parsed_data IS NULL OR req.total=0 THEN 0 ELSE round(25.0*(SELECT count(*) FROM public.job_skills js JOIN public.skills s ON s.id=js.skill_id WHERE js.job_id=a.job_id AND rs.parsed_data::text ILIKE '%'||s.name||'%')/req.total) END
            + CASE WHEN proj.n>0 THEN 10 ELSE 0 END)::int AS match_score,
          jsonb_build_object(
            'skills', CASE WHEN req.total=0 THEN 45 ELSE round(45.0*req.matched/req.total) END,
            'experience', CASE WHEN COALESCE(exp.months,0)>=j.min_experience_months THEN 20 ELSE 0 END,
            'resume', CASE WHEN rs.parsed_data IS NULL OR req.total=0 THEN 0 ELSE round(25.0*(SELECT count(*) FROM public.job_skills js JOIN public.skills s ON s.id=js.skill_id WHERE js.job_id=a.job_id AND rs.parsed_data::text ILIKE '%'||s.name||'%')/req.total) END,
            'projects', CASE WHEN proj.n>0 THEN 10 ELSE 0 END
          ) AS \"matchBreakdown\",
          COALESCE(exp.months,0)::int AS \"totalExperienceMonths\",
          CASE WHEN p.profile_photo_file_id IS NULL THEN NULL ELSE '/api/v1/files/'||p.profile_photo_file_id::text||'/download' END AS \"photoUrl\",
          pr.name AS program_name
        FROM public.job_applications a
        JOIN public.student_profiles p ON p.user_id=a.student_id
        JOIN public.users u ON u.id=a.student_id
        JOIN public.jobs j ON j.id=a.job_id
        JOIN public.companies co ON co.id=a.company_id
        LEFT JOIN public.programs pr ON pr.id=p.program_id
        CROSS JOIN LATERAL (
          SELECT count(*)::int AS total, count(*) FILTER (WHERE ss.skill_id IS NOT NULL)::int AS matched
          FROM public.job_skills js
          LEFT JOIN public.student_skills ss ON ss.skill_id=js.skill_id AND ss.student_id=a.student_id
          WHERE js.job_id=a.job_id
        ) req
        LEFT JOIN LATERAL (
          SELECT COALESCE(sum(GREATEST(1,((COALESCE(end_date,CURRENT_DATE)-start_date)/30)::int)),0)::int AS months
          FROM public.student_experiences
          WHERE student_id=a.student_id AND employment_type NOT IN ('INTERNSHIP','APPRENTICESHIP')
        ) exp ON true
        LEFT JOIN LATERAL (SELECT count(*)::int AS n FROM public.student_projects WHERE student_id=a.student_id) proj ON true
        LEFT JOIN public.student_resumes rs ON rs.id=a.resume_id
        WHERE a.company_id=$1 AND a.job_id=$2
      )
      SELECT scored.*, match_score AS \"matchScore\"
      FROM scored
      WHERE ($3::text[] IS NULL OR stage=ANY($3::text[]))
        AND ($4::text IS NULL OR qualification=$4)
        AND ($5::text IS NULL OR concat_ws(' ', \"firstName\", \"lastName\", program_name) ILIKE '%'||$5||'%')
        AND ($6::text IS NULL OR \"learnerType\"=$6)
        AND ($7::int IS NULL OR \"batchYear\"=$7)
        AND (
          $9::timestamptz IS NULL
          OR ($8='appliedAt' AND (applied_at,id)<($9::timestamptz,$10::uuid))
          OR ($8='qualification' AND (
            (CASE WHEN qualification='QUALIFIED' THEN 0 ELSE 1 END)>$11::int
            OR ((CASE WHEN qualification='QUALIFIED' THEN 0 ELSE 1 END)=$11::int AND (applied_at,id)<($9::timestamptz,$10::uuid))
          ))
          OR ($8='matchScore' AND (match_score<$12::int OR (match_score=$12::int AND (applied_at,id)<($9::timestamptz,$10::uuid))))
        )
      ORDER BY
        CASE WHEN $8='qualification' THEN CASE WHEN qualification='QUALIFIED' THEN 0 ELSE 1 END END ASC NULLS LAST,
        CASE WHEN $8='matchScore' THEN match_score END DESC NULLS LAST,
        applied_at DESC,id DESC
      LIMIT $13`, [companyId, jobId, stages, qualification, search, learnerType, batchYear, sort,
        cursor?.appliedAt ?? null, cursor?.id ?? null, cursor?.qualificationRank ?? null, cursor?.matchScore ?? null, limit + 1]);
      const hasMore = r.rows.length > limit;
      const rows = r.rows.slice(0, limit);
      const last = rows.at(-1);
      const nextCursor = hasMore && last ? this.encodeRecruiterCursor({
        sort,
        appliedAt: new Date(last.applied_at).toISOString(),
        id: last.id,
        qualificationRank: last.qualification === 'QUALIFIED' ? 0 : 1,
        matchScore: Number(last.matchScore),
      }) : null;
      return { data: rows.map(a => this.recruiterApplication(a)), meta: { limit, nextCursor } };
    }, { readOnly: true });
  }

  async getForCompany(actor:ApplicationActor,companyId:string,id:string){return this.db.withUserContext(actor.id,actor.role,async c=>{await this.companyAccess(c,actor,companyId);const a=await this.findApplication(c,id);if(a.company_id!==companyId)throw new NotFoundException({code:'NOT_FOUND',message:'Application not found'});const company=await c.query('SELECT contact_reveal_stage FROM public.companies WHERE id=$1',[companyId]);const stages=['APPLIED','UNDER_REVIEW','SHORTLISTED','INTERVIEW','OFFERED','HIRED'];if(stages.indexOf(a.stage)>=stages.indexOf(company.rows[0]?.contact_reveal_stage??'SHORTLISTED')){const contact=await c.query(`SELECT u.email,p.phone FROM public.users u JOIN public.student_profiles p ON p.user_id=u.id WHERE u.id=$1`,[a.student_id]);a.contactEmail=contact.rows[0]?.email??null;a.contactPhone=contact.rows[0]?.phone??null;}const profile=await c.query(`SELECT p.first_name AS "firstName",p.last_name AS "lastName",p.headline,p.learner_type AS "learnerType",pr.name AS "programName",p.batch_year AS "batchYear",COALESCE(exp.months,0)::int AS "totalExperienceMonths",CASE WHEN p.profile_photo_file_id IS NULL THEN NULL ELSE '/api/v1/files/'||p.profile_photo_file_id::text||'/download' END AS "photoUrl" FROM public.student_profiles p LEFT JOIN public.programs pr ON pr.id=p.program_id LEFT JOIN LATERAL (SELECT COALESCE(sum(GREATEST(1,((COALESCE(end_date,CURRENT_DATE)-start_date)/30)::int)),0)::int AS months FROM public.student_experiences WHERE student_id=p.user_id AND employment_type NOT IN ('INTERNSHIP','APPRENTICESHIP')) exp ON true WHERE p.user_id=$1`,[a.student_id]);Object.assign(a,profile.rows[0]??{});const h=await c.query(`SELECT from_stage AS "fromStage",to_stage AS "toStage",reason_code AS "reasonCode",message_to_candidate AS "messageToCandidate",created_at AS "createdAt" FROM public.application_stage_history WHERE application_id=$1 ORDER BY created_at,id`,[id]);return {data:{...this.recruiterApplication(a),snapshot:a.student_snapshot,history:h.rows},etag:this.etag(a.revision)};},{readOnly:true});}
  async transition(actor:ApplicationActor,companyId:string,id:string,ifMatch:string|undefined,body:unknown){if(!ifMatch)throw new HttpException({code:'IF_MATCH_REQUIRED',message:'If-Match header is required'},428);const x=this.obj(body);this.only(x,['stage','reasonCode','messageToCandidate']);const next=this.oneOf(x.stage,'stage',[...STAGES,'REJECTED']);const reason=x.reasonCode===undefined?null:this.oneOf(x.reasonCode,'reasonCode',REASONS);if(next==='REJECTED'&&!reason)throw new UnprocessableEntityException({code:'REJECTION_REASON_REQUIRED',message:'reasonCode is required when rejecting'});const message=x.messageToCandidate===undefined?null:this.text(x.messageToCandidate,'messageToCandidate',0,2000);return this.db.withUserContext(actor.id,actor.role,async c=>{await this.companyAccess(c,actor,companyId);const a=await this.findApplication(c,id,true);if(a.company_id!==companyId)throw new NotFoundException({code:'NOT_FOUND',message:'Application not found'});this.checkEtag(a,ifMatch);if(['HIRED','REJECTED','WITHDRAWN'].includes(a.stage))throw new ConflictException({code:'INVALID_TRANSITION',message:'Application is already in a terminal stage'});if(next!=='REJECTED'&&STAGES.indexOf(next as any)<=STAGES.indexOf(a.stage as any))throw new ConflictException({code:'INVALID_TRANSITION',message:'Recruiter stages may only move forward'});if(next==='HIRED'){const offer=await c.query('SELECT status FROM public.application_offers WHERE application_id = $1',[id]);if(offer.rowCount&&offer.rows[0].status!=='ACCEPTED')throw new ConflictException({code:'OFFER_NOT_ACCEPTED',message:'The student must accept this offer before being marked hired'});}const updated=await c.query(`UPDATE public.job_applications SET stage=$2,revision=revision+1,updated_at=now() WHERE id=$1 RETURNING *`,[id,next]);await c.query(`INSERT INTO public.application_stage_history(application_id,changed_by,from_stage,to_stage,reason_code,message_to_candidate) VALUES($1,$2,$3,$4,$5,$6)`,[id,actor.id,a.stage,next,reason,message]);return {data:this.recruiterApplication(updated.rows[0]),etag:this.etag(updated.rows[0].revision)};});}

  listNotes(actor:ApplicationActor,companyId:string,id:string){return this.db.withUserContext(actor.id,actor.role,async c=>{await this.companyAccess(c,actor,companyId);await this.assertCompanyApplication(c,companyId,id);const r=await c.query(`SELECT id,author_id AS "authorId",body,created_at AS "createdAt" FROM public.application_notes WHERE application_id=$1 ORDER BY created_at,id`,[id]);return {data:r.rows};},{readOnly:true});}
  async addNote(actor:ApplicationActor,companyId:string,id:string,key:string|undefined,body:unknown){this.requireKey(key);const x=this.obj(body);this.only(x,['body']);const note=this.text(x.body,'body',1,5000);return this.db.withUserContext(actor.id,actor.role,async c=>{await this.companyAccess(c,actor,companyId);await this.assertCompanyApplication(c,companyId,id);const r=await c.query(`INSERT INTO public.application_notes(application_id,company_id,author_id,body,idempotency_key) VALUES($1,$2,$3,$4,$5) ON CONFLICT(author_id,idempotency_key) DO NOTHING RETURNING id,author_id AS "authorId",body,created_at AS "createdAt"`,[id,companyId,actor.id,note,key]);if(r.rowCount)return {data:r.rows[0]};const old=await c.query(`SELECT id,author_id AS "authorId",body,created_at AS "createdAt" FROM public.application_notes WHERE author_id=$1 AND idempotency_key=$2`,[actor.id,key]);if(old.rows[0]?.body!==note)throw new ConflictException({code:'IDEMPOTENCY_KEY_REUSED',message:'Idempotency-Key was used with another note'});return {data:old.rows[0]};});}

  listSaved(actor:ApplicationActor){return this.db.withUserContext(actor.id,actor.role,c=>c.query(`SELECT j.id,j.title,j.status,j.application_deadline AS "applicationDeadline",co.name AS "companyName",s.created_at AS "savedAt" FROM public.student_saved_jobs s JOIN public.jobs j ON j.id=s.job_id JOIN public.companies co ON co.id=j.company_id WHERE s.student_id=$1 ORDER BY s.created_at DESC,s.job_id`,[actor.id]).then(r=>({data:r.rows})),{readOnly:true});}
  async save(actor:ApplicationActor,jobId:string){return this.db.withUserContext(actor.id,actor.role,async c=>{const r=await c.query(`INSERT INTO public.student_saved_jobs(student_id,job_id) SELECT $1,j.id FROM public.jobs j JOIN public.companies co ON co.id=j.company_id WHERE j.id=$2 AND j.status='PUBLISHED' AND co.status='ACTIVE' ON CONFLICT DO NOTHING RETURNING job_id AS "jobId",created_at AS "savedAt"`,[actor.id,jobId]);if(r.rowCount)return {data:r.rows[0]};const old=await c.query(`SELECT job_id AS "jobId",created_at AS "savedAt" FROM public.student_saved_jobs WHERE student_id=$1 AND job_id=$2`,[actor.id,jobId]);if(old.rowCount)return {data:old.rows[0]};throw new NotFoundException({code:'NOT_FOUND',message:'Published job not found'});});}
  async unsave(actor:ApplicationActor,jobId:string){await this.db.withUserContext(actor.id,actor.role,c=>c.query(`DELETE FROM public.student_saved_jobs WHERE student_id=$1 AND job_id=$2`,[actor.id,jobId]));}

  private async snapshot(c:any,id:string){const p=await c.query(`SELECT p.first_name AS "firstName",p.last_name AS "lastName",p.headline,p.bio,p.location,p.experience_level AS "experienceLevel",p.learner_type AS "learnerType",p.program_id AS "programId",p.cohort,p.batch_year AS "batchYear",p.profile_data AS "profileData" FROM public.student_profiles p WHERE p.user_id=$1`,[id]);if(!p.rowCount)throw new UnprocessableEntityException({code:'PROFILE_INCOMPLETE',message:'Student profile is required'});const ed=await c.query(`SELECT institution,degree,field_of_study AS "fieldOfStudy",start_date AS "startDate",end_date AS "endDate",grade FROM public.student_educations WHERE student_id=$1 ORDER BY start_date DESC`,[id]);const ex=await c.query(`SELECT company_name AS "companyName",job_title AS "jobTitle",employment_type AS "employmentType",location,start_date AS "startDate",end_date AS "endDate",is_current AS "isCurrent",description FROM public.student_experiences WHERE student_id=$1 ORDER BY start_date DESC`,[id]);const pr=await c.query(`SELECT title,description,project_url AS "projectUrl",repository_url AS "repositoryUrl",start_date AS "startDate",end_date AS "endDate" FROM public.student_projects WHERE student_id=$1 ORDER BY created_at DESC`,[id]);const sk=await c.query(`SELECT s.id,s.name FROM public.student_skills ss JOIN public.skills s ON s.id=ss.skill_id WHERE ss.student_id=$1 ORDER BY lower(s.name)`,[id]);const months=await c.query(`SELECT COALESCE(sum(GREATEST(1,((COALESCE(end_date,CURRENT_DATE)-start_date)/30)::int)),0)::int AS months FROM public.student_experiences WHERE student_id=$1 AND employment_type NOT IN ('INTERNSHIP','APPRENTICESHIP')`,[id]);const resume=await c.query(`SELECT r.id,r.file_id AS "fileId" FROM public.student_resumes r WHERE r.student_id=$1 AND r.is_current`,[id]);return {...p.rows[0],education:ed.rows,experience:ex.rows,projects:pr.rows,skills:sk.rows,totalExperienceMonths:Number(months.rows[0].months),resume:resume.rows[0]??null};}
  private async findApplication(c:any,id:string,lock=false){if(!this.isUuid(id))throw new NotFoundException({code:'NOT_FOUND',message:'Application not found'});const r=await c.query(`SELECT a.*,j.title AS "jobTitle",co.name AS "companyName" FROM public.job_applications a JOIN public.jobs j ON j.id=a.job_id JOIN public.companies co ON co.id=a.company_id WHERE a.id=$1 ${lock?'FOR UPDATE OF a':''}`,[id]);if(!r.rowCount)throw new NotFoundException({code:'NOT_FOUND',message:'Application not found'});return r.rows[0];}
  private async companyAccess(c:any,a:ApplicationActor,companyId:string){const r=await c.query(`SELECT 1 FROM public.company_memberships m JOIN public.companies co ON co.id=m.company_id WHERE m.company_id=$1 AND m.user_id=$2 AND m.status='ACTIVE' AND co.status='ACTIVE'`,[companyId,a.id]);if(!r.rowCount)throw new ForbiddenException({code:'COMPANY_MEMBERSHIP_REQUIRED',message:'Active company membership is required'});}
  private async assertCompanyApplication(c:any,companyId:string,id:string){const r=await c.query(`SELECT 1 FROM public.job_applications WHERE id=$1 AND company_id=$2`,[id,companyId]);if(!r.rowCount)throw new NotFoundException({code:'NOT_FOUND',message:'Application not found'});}
  private publicApplication(a:any){const {id,job_id:jobId,student_id:studentId,company_id:companyId,resume_id:resumeId,cover_letter:coverLetter,qualification,qualification_reasons:qualificationReasons,stage,revision,applied_at:appliedAt,updated_at:updatedAt,jobTitle,companyName}=a;return {id,jobId,studentId,companyId,resumeId,coverLetter,qualification,qualificationReasons,stage,revision:Number(revision),appliedAt,updatedAt,...(jobTitle?{jobTitle}:{}),...(companyName?{companyName}:{})};}
  private recruiterApplication(a:any){const {student_id:studentId,firstName,lastName,headline,stage,qualification,...rest}=a;const result:any={...this.publicApplication({...a,student_id:studentId}),student:{id:studentId,name:[firstName,lastName].filter(Boolean).join(' '),headline:headline??null,learnerType:a.learnerType??null,program:a.programName??null,batchYear:a.batchYear===null||a.batchYear===undefined?null:Number(a.batchYear),totalExperienceMonths:Number(a.totalExperienceMonths??0),photoUrl:a.photoUrl??null},qualification,stage};if(a.matchScore!==undefined)result.matchScore=Number(a.matchScore);if(a.matchBreakdown!==undefined)result.matchBreakdown=a.matchBreakdown;if(['SHORTLISTED','INTERVIEW','OFFERED','HIRED'].includes(stage))result.contact={email:a.contactEmail??null,phone:a.contactPhone??null};return result;}
  private checkEtag(a:any,tag:string){if(this.etag(a.revision)!==tag)throw new PreconditionFailedException({code:'ETAG_MISMATCH',message:'Application changed; fetch the latest version and retry'});}
  private etag(revision:unknown){return `"application-${revision}"`;}
  private requireKey(k:string|undefined){if(!k||k.length<8||k.length>128)throw new BadRequestException({code:'IDEMPOTENCY_KEY_REQUIRED',message:'Idempotency-Key must be 8 to 128 characters'});}
  private obj(v:unknown):Record<string,any>{if(!v||typeof v!=='object'||Array.isArray(v))throw new UnprocessableEntityException('Request body must be an object');return v as Record<string,any>}
  private only(x:Record<string,unknown>,keys:string[]){const bad=Object.keys(x).filter(k=>!keys.includes(k));if(bad.length)throw new UnprocessableEntityException(`Unknown fields: ${bad.join(', ')}`)}
  private text(v:unknown,k:string,min:number,max:number){if(typeof v!=='string'||v.trim().length<min||v.trim().length>max)throw new UnprocessableEntityException(`${k} must contain ${min}-${max} characters`);return v.trim()}
  private oneOf(v:unknown,k:string,values:string[]){if(typeof v!=='string'||!values.includes(v.toUpperCase()))throw new UnprocessableEntityException(`${k} must be one of ${values.join(', ')}`);return v.toUpperCase()}
  private uuid(v:unknown,k:string){const s=this.text(v,k,36,36);if(!this.isUuid(s))throw new UnprocessableEntityException(`${k} must be a UUID`);return s}
  private isUuid(s:string){return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(s)}
  private limit(v:unknown){const n=v===undefined?20:Number(v);if(!Number.isInteger(n)||n<1||n>100)throw new BadRequestException('limit must be from 1 to 100');return n}
  private parseStages(value:unknown):string[]|null{if(value===undefined)return null;const raw=Array.isArray(value)?value:[value];const values=raw.flatMap(item=>String(item).split(',')).map(item=>item.trim().toUpperCase()).filter(Boolean);if(!values.length||values.some(item=>!['APPLIED','UNDER_REVIEW','SHORTLISTED','INTERVIEW','OFFERED','HIRED','REJECTED','WITHDRAWN'].includes(item)))throw new BadRequestException({code:'VALIDATION_ERROR',message:'stage contains an invalid application stage'});return [...new Set(values)];}
  private encodeRecruiterCursor(value:{sort:string;appliedAt:string;id:string;qualificationRank:number;matchScore:number}){const payload=Buffer.from(JSON.stringify(value)).toString('base64url');const signature=createHmac('sha256',process.env.JWT_SECRET??'').update(payload).digest('base64url');return `${payload}.${signature}`;}
  private parseRecruiterCursor(value:unknown,sort:string){if(value===undefined)return null;try{if(typeof value!=='string'||value.length>2048)throw new Error('shape');const [payload,signature,...extra]=value.split('.');if(!payload||!signature||extra.length)throw new Error('shape');const expected=createHmac('sha256',process.env.JWT_SECRET??'').update(payload).digest('base64url');if(signature.length!==expected.length||!timingSafeEqual(Buffer.from(signature),Buffer.from(expected)))throw new Error('signature');const data=JSON.parse(Buffer.from(payload,'base64url').toString());if(data.sort!==sort||!this.isUuid(data.id)||!Number.isFinite(Date.parse(data.appliedAt))||![0,1].includes(data.qualificationRank)||!Number.isInteger(data.matchScore))throw new Error('payload');return data as {sort:string;appliedAt:string;id:string;qualificationRank:number;matchScore:number};}catch{throw new BadRequestException({code:'INVALID_CURSOR',message:'cursor is invalid'});}}
}
