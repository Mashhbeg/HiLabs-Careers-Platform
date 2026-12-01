import { BadRequestException, ConflictException, Injectable, NotFoundException, PreconditionFailedException, HttpException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { DatabaseService } from '../database/database.service.js';
import type { PoolClient } from 'pg';

type Actor = { id: string; email: string; role: string };
const PREFS_DEFAULT = { jobAlerts: true, applicationUpdates: true, productUpdates: false, email: true, inApp: true };

@Injectable()
export class PlatformService {
  constructor(private readonly db: DatabaseService) {}

  async searchTalent(actor: Actor, companyId: string, query: Record<string, unknown>) {
    const limit = this.limit(query.limit, 20, 100);
    const term = typeof query.query === 'string' ? query.query.trim() : '';
    return this.db.withUserContext(actor.id, actor.role, async (c) => {
      if (actor.role === 'COMPANY_USER') await this.requireCompanyMember(c, actor.id, companyId);
      else await this.requireCompany(c, companyId);
      const scopeResult=await c.query('SELECT talent_scope FROM public.companies WHERE id=$1',[companyId]);
      const scope=scopeResult.rows[0]?.talent_scope??{batchYears:[],programIds:[],learnerTypes:[]};
      const result = await c.query(
        `SELECT sp.user_id AS "studentId", sp.first_name AS "firstName", sp.last_name AS "lastName",
                sp.headline, sp.location, sp.experience_level AS "experienceLevel",
                sp.learner_type AS "learnerType", sp.program_id AS "programId", p.name AS "programName",
                sp.cohort, sp.batch_year AS "batchYear", sp.profile_data AS "profileData",
                sp.updated_at AS "updatedAt"
         FROM public.student_profiles sp LEFT JOIN public.programs p ON p.id=sp.program_id
         WHERE sp.discoverable IS TRUE
           AND (COALESCE(jsonb_array_length($3::jsonb->'batchYears'),0)=0 OR sp.batch_year=ANY(ARRAY(SELECT jsonb_array_elements_text($3::jsonb->'batchYears'))::int[]))
           AND (COALESCE(jsonb_array_length($3::jsonb->'programIds'),0)=0 OR sp.program_id::text=ANY(ARRAY(SELECT jsonb_array_elements_text($3::jsonb->'programIds'))))
           AND (COALESCE(jsonb_array_length($3::jsonb->'learnerTypes'),0)=0 OR sp.learner_type=ANY(ARRAY(SELECT jsonb_array_elements_text($3::jsonb->'learnerTypes'))))
           AND ($1::text='' OR concat_ws(' ',sp.first_name,sp.last_name,sp.headline,sp.location) ILIKE '%'||$1||'%')
         ORDER BY sp.updated_at DESC, sp.user_id LIMIT $2`, [term, limit,JSON.stringify(scope)]);
      return { data: result.rows, meta: { limit } };
    }, { readOnly: true });
  }

  async publicStudentProfile(actor: Actor, studentId: string) {
    return this.db.withUserContext(actor.id, actor.role, async (c) => {
      const result = await c.query(
        `SELECT sp.user_id AS "studentId", sp.first_name AS "firstName", sp.last_name AS "lastName",
                sp.headline, sp.bio, sp.location, sp.experience_level AS "experienceLevel",
                sp.learner_type AS "learnerType", p.name AS "programName", sp.cohort,
                sp.batch_year AS "batchYear", sp.profile_data AS "profileData", sp.updated_at AS "updatedAt"
         FROM public.student_profiles sp LEFT JOIN public.programs p ON p.id=sp.program_id
         JOIN public.users u ON u.id=sp.user_id
         WHERE sp.user_id=$1 AND u.role='STUDENT' AND sp.discoverable IS TRUE AND u.is_active IS TRUE`, [studentId]);
      if (!result.rowCount) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Student profile not found' });
      return { data: result.rows[0] };
    }, { readOnly: true });
  }

  async listNotifications(actor: Actor, query: Record<string, unknown>) {
    const limit = this.limit(query.limit, 20, 100);
    const before = typeof query.before === 'string' ? query.before : null;
    return this.db.withUserContext(actor.id, actor.role, async (c) => {
      const result = await c.query(
        `SELECT id, event_type AS "eventType", title, body, payload,
                read_at AS "readAt", created_at AS "createdAt"
         FROM public.notifications WHERE user_id=$1 AND ($2::timestamptz IS NULL OR created_at<$2::timestamptz)
         ORDER BY created_at DESC,id DESC LIMIT $3`, [actor.id, before, limit]);
      return { data: result.rows, meta: { limit, nextBefore: result.rows.length === limit ? result.rows.at(-1)?.createdAt : null } };
    }, { readOnly: true });
  }

  async unreadCount(actor: Actor) {
    return this.db.withUserContext(actor.id, actor.role, async (c) => {
      const result = await c.query('SELECT count(*)::int AS count FROM public.notifications WHERE user_id=$1 AND read_at IS NULL', [actor.id]);
      return { data: { unreadCount: result.rows[0].count } };
    }, { readOnly: true });
  }

  async markNotificationRead(actor: Actor, id: string) {
    return this.db.withUserContext(actor.id, actor.role, async (c) => {
      const result = await c.query(
        `UPDATE public.notifications SET read_at=COALESCE(read_at,now()) WHERE id=$1 AND user_id=$2
         RETURNING id,event_type AS "eventType",title,body,payload,read_at AS "readAt",created_at AS "createdAt"`, [id, actor.id]);
      if (!result.rowCount) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Notification not found' });
      return { data: result.rows[0] };
    });
  }

  async getPreferences(actor: Actor) {
    return this.db.withUserContext(actor.id, actor.role, async (c) => {
      const r = await c.query(`INSERT INTO public.student_preferences(user_id,preferences) VALUES($1,$2::jsonb)
        ON CONFLICT(user_id) DO NOTHING`, [actor.id, JSON.stringify(PREFS_DEFAULT)]);
      void r;
      const result = await c.query('SELECT preferences,revision FROM public.student_preferences WHERE user_id=$1', [actor.id]);
      const row = result.rows[0];
      return { data: row.preferences, etag: this.etag(row.revision) };
    });
  }

  async updatePreferences(actor: Actor, body: unknown, ifMatch?: string) {
    const preferences = this.object(body, 'preferences');
    if (!ifMatch) throw new HttpException({ code: 'IF_MATCH_REQUIRED', message: 'If-Match header is required' }, 428);
    return this.db.withUserContext(actor.id, actor.role, async (c) => {
      await c.query('INSERT INTO public.student_preferences(user_id,preferences) VALUES($1,$2::jsonb) ON CONFLICT(user_id) DO NOTHING', [actor.id, JSON.stringify(PREFS_DEFAULT)]);
      const current = await c.query('SELECT revision FROM public.student_preferences WHERE user_id=$1 FOR UPDATE', [actor.id]);
      this.checkEtag(current.rows[0].revision, ifMatch);
      const updated = await c.query(`UPDATE public.student_preferences SET preferences=$2::jsonb,revision=revision+1,updated_at=now()
        WHERE user_id=$1 RETURNING preferences,revision`, [actor.id, JSON.stringify(preferences)]);
      return { data: updated.rows[0].preferences, etag: this.etag(updated.rows[0].revision) };
    });
  }

  async createStaff(actor: Actor, body: unknown) {
    const input = this.object(body, 'staff');
    const email = this.text(input.email, 'email', 3, 320).toLowerCase();
    const name = this.text(input.fullName, 'fullName', 2, 160);
    const password = this.text(input.password, 'password', 8, 128);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new BadRequestException({ code: 'VALIDATION_ERROR', message: 'email must be valid' });
    const passwordHash = await bcrypt.hash(password, 12);
    return this.db.withUserContext(actor.id, actor.role, async (c) => {
      const exists = await c.query('SELECT 1 FROM public.users WHERE email=$1', [email]);
      if (exists.rowCount) throw new ConflictException({ code: 'EMAIL_EXISTS', message: 'An account already exists for this email' });
      const r = await c.query(`INSERT INTO public.users(email,password_hash,role,email_verified_at,is_active,created_at,updated_at)
        VALUES($1,$2,'PORTAL_HR',now(),true,now(),now()) RETURNING id,email,role,email_verified_at AS "emailVerifiedAt",is_active AS "isActive",created_at AS "createdAt"`, [email,passwordHash]);
      await c.query('INSERT INTO public.portal_staff_profiles(user_id,full_name) VALUES($1,$2)', [r.rows[0].id,name]);
      await this.audit(c, actor.id, 'PORTAL_STAFF_CREATED', 'USER', r.rows[0].id, { email, fullName: name });
      return { data: { ...r.rows[0], fullName: name } };
    });
  }

  async listStaff(actor: Actor, query: Record<string, unknown>) {
    const limit = this.limit(query.limit, 50, 200);
    return this.db.withUserContext(actor.id, actor.role, async (c) => {
      const result = await c.query(`SELECT u.id,u.email,u.role,p.full_name AS "fullName",u.email_verified_at AS "emailVerifiedAt",u.is_active AS "isActive",u.created_at AS "createdAt"
        FROM public.users u LEFT JOIN public.portal_staff_profiles p ON p.user_id=u.id
        WHERE u.role IN ('PORTAL_HR','MASTER_ADMIN') ORDER BY u.created_at DESC,u.id LIMIT $1`, [limit]);
      return { data: result.rows, meta: { limit } };
    }, { readOnly: true });
  }

  async setStaffActive(actor: Actor, userId: string, active: boolean, body: unknown) {
    const input = body === undefined || body === null ? {} : this.object(body, 'body');
    const reason = input.reason === undefined ? null : this.text(input.reason, 'reason', 3, 500);
    if (actor.id === userId && !active) throw new BadRequestException({ code: 'SELF_DEACTIVATION_BLOCKED', message: 'You cannot deactivate your own account' });
    return this.db.withUserContext(actor.id, actor.role, async (c) => {
      const r = await c.query(`UPDATE public.users SET is_active=$2,updated_at=now() WHERE id=$1 AND role IN ('PORTAL_HR','MASTER_ADMIN')
        RETURNING id,email,role,is_active AS "isActive",updated_at AS "updatedAt"`, [userId, active]);
      if (!r.rowCount) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Portal staff account not found' });
      if (!active) await c.query('UPDATE public.refresh_sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL', [userId]);
      await this.audit(c, actor.id, active ? 'PORTAL_STAFF_REACTIVATED' : 'PORTAL_STAFF_DEACTIVATED', 'USER', userId, { reason });
      return { data: r.rows[0] };
    });
  }

  async assignCompany(actor: Actor, companyId: string, body: unknown) {
    const input = this.object(body, 'assignment');
    const staffUserId = this.text(input.staffUserId ?? input.userId, 'staffUserId', 36, 36);
    const reason = input.reason === undefined ? null : this.text(input.reason, 'reason', 3, 500);
    return this.db.withUserContext(actor.id, actor.role, async (c) => {
      await this.requireCompany(c, companyId);
      const staff = await c.query("SELECT id,email FROM public.users WHERE id=$1 AND role IN ('PORTAL_HR','MASTER_ADMIN') AND is_active IS TRUE", [staffUserId]);
      if (!staff.rowCount) throw new NotFoundException({ code: 'STAFF_NOT_FOUND', message: 'Active portal staff account not found' });
      const result = await c.query(`INSERT INTO public.portal_company_assignments(company_id,staff_user_id,assigned_by,reason)
        VALUES($1,$2,$3,$4) ON CONFLICT(company_id) DO UPDATE SET staff_user_id=EXCLUDED.staff_user_id,assigned_by=EXCLUDED.assigned_by,reason=EXCLUDED.reason,updated_at=now()
        RETURNING company_id AS "companyId",staff_user_id AS "staffUserId",assigned_by AS "assignedBy",reason,updated_at AS "updatedAt"`, [companyId,staffUserId,actor.id,reason]);
      await this.audit(c, actor.id, 'COMPANY_ASSIGNED', 'COMPANY', companyId, { staffUserId, reason });
      return { data: { ...result.rows[0], email: staff.rows[0].email } };
    });
  }

  async getSettings(actor: Actor) {
    return this.db.withUserContext(actor.id, actor.role, async (c) => {
      const r = await c.query('SELECT settings,revision,updated_at AS "updatedAt" FROM public.platform_settings WHERE singleton=true');
      return { data: r.rows[0].settings, etag: this.etag(r.rows[0].revision) };
    }, { readOnly: true });
  }

  async patchSettings(actor: Actor, body: unknown, ifMatch?: string) {
    const changes = this.object(body, 'settings');
    if (!ifMatch) throw new HttpException({ code: 'IF_MATCH_REQUIRED', message: 'If-Match header is required' }, 428);
    return this.db.withUserContext(actor.id, actor.role, async (c) => {
      const current = await c.query('SELECT settings,revision FROM public.platform_settings WHERE singleton=true FOR UPDATE');
      this.checkEtag(current.rows[0].revision, ifMatch);
      const merged = { ...current.rows[0].settings, ...changes };
      const result = await c.query(`UPDATE public.platform_settings SET settings=$1::jsonb,revision=revision+1,updated_by=$2,updated_at=now()
        WHERE singleton=true RETURNING settings,revision,updated_at AS "updatedAt"`, [JSON.stringify(merged),actor.id]);
      await this.audit(c, actor.id, 'PLATFORM_SETTINGS_UPDATED', 'PLATFORM', 'singleton', { changedKeys: Object.keys(changes) });
      return { data: result.rows[0].settings, etag: this.etag(result.rows[0].revision) };
    });
  }

  private async requireCompany(c: PoolClient, companyId: string) {
    const r = await c.query('SELECT id FROM public.companies WHERE id=$1', [companyId]);
    if (!r.rowCount) throw new NotFoundException({ code: 'COMPANY_NOT_FOUND', message: 'Company not found' });
  }
  private async requireCompanyMember(c: PoolClient, userId: string, companyId: string) {
    const r = await c.query("SELECT 1 FROM public.company_memberships WHERE company_id=$1 AND user_id=$2 AND status='ACTIVE'", [companyId,userId]);
    if (!r.rowCount) throw new NotFoundException({ code: 'COMPANY_NOT_FOUND', message: 'Company not found' });
  }
  private async audit(c: PoolClient, actorId: string, action: string, type: string, id: string, details: Record<string, unknown>) {
    await c.query('INSERT INTO public.platform_audit_log(actor_user_id,action,subject_type,subject_id,details) VALUES($1,$2,$3,$4,$5::jsonb)', [actorId,action,type,id,JSON.stringify(details)]);
  }
  private object(value: unknown, name: string): Record<string, any> {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new BadRequestException({ code: 'VALIDATION_ERROR', message: `${name} must be a JSON object` });
    return value as Record<string, any>;
  }
  private text(value: unknown, name: string, min: number, max: number): string {
    if (typeof value !== 'string' || value.trim().length < min || value.trim().length > max) throw new BadRequestException({ code: 'VALIDATION_ERROR', message: `${name} must be ${min}-${max} characters` });
    return value.trim();
  }
  private limit(value: unknown, fallback: number, max: number) {
    if (value === undefined) return fallback;
    const n = Number(value);
    if (!Number.isInteger(n) || n < 1 || n > max) throw new BadRequestException({ code: 'VALIDATION_ERROR', message: `limit must be between 1 and ${max}` });
    return n;
  }
  private etag(revision: number | string) { return `"${revision}"`; }
  private checkEtag(revision: number | string, etag: string) {
    if (etag.replace(/^W\//, '').replaceAll('"', '') !== String(revision)) throw new PreconditionFailedException({ code: 'ETAG_MISMATCH', message: 'The resource changed; fetch it and retry with the latest ETag' });
  }
}
