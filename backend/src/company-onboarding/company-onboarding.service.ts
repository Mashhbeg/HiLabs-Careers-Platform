import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  GoneException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import * as bcrypt from 'bcrypt';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service.js';
import { DevMailboxService } from '../student-onboarding/dev-mailbox.service.js';
import { EmailOutboxService } from '../email/email-outbox.service.js';

const PUBLIC_ID = '00000000-0000-0000-0000-000000000000';
const INVITE_DAYS = 14;
const ACTIVATION_HOURS = 24;
type Actor = { id: string; role: string };
type CompanyInput = {
  name: string; website: string; location: string; linkedinUrl?: string | null;
  gstin?: string | null; emailDomains: string[];
};

@Injectable()
export class CompanyOnboardingService {
  constructor(
    private readonly database: DatabaseService,
    private readonly devMailbox: DevMailboxService,
    private readonly emailOutbox: EmailOutboxService,
  ) {}

  async createInvitation(actor: Actor, body: unknown) {
    const input = this.object(body);
    this.only(input, ['proposedCompanyName', 'contactEmail', 'preApproved', 'note']);
    const name = this.text(input.proposedCompanyName, 'proposedCompanyName', 2, 200);
    const email = this.email(input.contactEmail);
    const preApproved = input.preApproved === undefined ? false : this.boolean(input.preApproved, 'preApproved');
    const note = input.note === undefined ? null : this.text(input.note, 'note', 1, 1000);
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + this.invitationTtlDays() * 86400000);
    const result = await this.database.withUserContext(actor.id, actor.role, (client) => client.query(
      `INSERT INTO public.company_registration_invitations
         (proposed_company_name, contact_email, pre_approved, note, token_hash, expires_at, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id AS "invitationId", status, expires_at AS "expiresAt"`,
      [name, email, preApproved, note, this.hash(token), expiresAt, actor.id],
    ));
    const link = `${this.apiBase()}/company-registration-invitations/${encodeURIComponent(token)}`;
    await this.sendEmailSafely(email, 'company_registration_invitation', 'Complete your HiLabs Careers company registration', token, link);
    return { data: result.rows[0] };
  }

  async listInvitations(actor: Actor, query: Record<string, unknown>) {
    const limit = this.limit(query.limit);
    const status = typeof query.status === 'string' ? query.status.toUpperCase() : undefined;
    const result = await this.database.withUserContext(actor.id, actor.role, (client) => client.query(
      `SELECT id AS "invitationId", proposed_company_name AS "proposedCompanyName",
              contact_email AS "contactEmail", pre_approved AS "preApproved", note, status,
              expires_at AS "expiresAt", created_at AS "createdAt", used_at AS "usedAt", revoked_at AS "revokedAt"
       FROM public.company_registration_invitations
       WHERE ($1::text IS NULL OR status = $1)
       ORDER BY created_at DESC, id DESC LIMIT $2`, [status ?? null, limit],
    ));
    return { data: result.rows };
  }

  async revokeInvitation(actor: Actor, id: string, body: unknown) {
    const input = this.object(body);
    this.only(input, ['reason']);
    const reason = input.reason === undefined ? null : this.text(input.reason, 'reason', 1, 1000);
    const result = await this.database.withUserContext(actor.id, actor.role, (client) => client.query(
      `UPDATE public.company_registration_invitations
       SET status = 'REVOKED', revoked_at = now()
       WHERE id = $1 AND status = 'PENDING' AND expires_at > now()
       RETURNING id AS "invitationId", status, revoked_at AS "revokedAt"`, [id],
    ));
    if (!result.rowCount) throw new ConflictException({ code: 'INVALID_TRANSITION', message: 'Only a pending, unexpired invitation can be revoked', reason });
    return { data: result.rows[0] };
  }

  async getInvitation(token: string) {
    const result = await this.database.withUserContext(PUBLIC_ID, 'PUBLIC', (client) => client.query(
      `SELECT proposed_company_name AS "proposedCompanyName", status, expires_at AS "expiresAt"
       FROM public.company_registration_invitations WHERE token_hash = $1`, [this.hash(token)],
    ));
    const invite = result.rows[0];
    if (!invite || invite.status !== 'PENDING' || new Date(invite.expiresAt).getTime() <= Date.now()) {
      throw new GoneException({ code: 'INVITATION_EXPIRED', message: 'This company invitation has expired or was already used' });
    }
    return { data: invite };
  }

  async registerCompany(body: unknown) {
    const input = this.object(body);
    this.only(input, ['invitationToken', 'name', 'website', 'location', 'linkedinUrl', 'gstin', 'emailDomains', 'adminName', 'adminEmail', 'adminPassword']);
    const token = this.text(input.invitationToken, 'invitationToken', 20, 200);
    const company = this.companyInput(input);
    const adminName = this.text(input.adminName, 'adminName', 2, 160);
    const adminEmail = this.email(input.adminEmail);
    const password = this.password(input.adminPassword);
    const userId = randomUUID();
    const companyId = randomUUID();
    const activationToken = randomBytes(32).toString('base64url');
    const activationHash = this.hash(activationToken);
    const passwordHash = await bcrypt.hash(password, 12);
    const result = await this.database.withUserContext(PUBLIC_ID, 'PUBLIC', async (client) => {
      const selected = await client.query<{ id: string; contactEmail: string; preApproved: boolean }>(
        `SELECT id, contact_email AS "contactEmail", pre_approved AS "preApproved"
         FROM public.company_registration_invitations
         WHERE token_hash = $1 AND status = 'PENDING' AND expires_at > now() FOR UPDATE`, [this.hash(token)],
      );
      const invite = selected.rows[0];
      if (!invite) throw new GoneException({ code: 'INVITATION_EXPIRED', message: 'This company invitation has expired or was already used' });
      if (await this.userExists(client, adminEmail)) throw new ConflictException({ code: 'EMAIL_ALREADY_REGISTERED', message: 'An account already exists for this email' });
      const emailVerified = adminEmail === invite.contactEmail;
      const status = emailVerified ? (invite.preApproved ? 'ACTIVE' : 'IN_REVIEW') : 'PENDING_ADMIN';
      const emailToken = emailVerified ? null : randomBytes(32).toString('base64url');
      await client.query(
        `INSERT INTO public.companies
          (id, name, website, location, linkedin_url, gstin, email_domains, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [companyId, company.name, company.website, company.location, company.linkedinUrl, company.gstin, company.emailDomains, status],
      );
      await this.insertDomains(client, companyId, company.emailDomains);
      await client.query(
        `INSERT INTO public.users
          (id, email, password_hash, role, email_verified_at, email_verification_token_hash,
           email_verification_expires_at, created_at, updated_at)
         VALUES ($1,$2,$3,'COMPANY_USER',CASE WHEN $4 THEN now() ELSE NULL END,$5,$6,now(),now())`,
        [userId, adminEmail, passwordHash, emailVerified, emailToken ? this.hash(emailToken) : null,
          emailToken ? new Date(Date.now() + ACTIVATION_HOURS * 3600000) : null],
      );
      await client.query(`INSERT INTO public.company_user_profiles (user_id, full_name) VALUES ($1,$2)`, [userId, adminName]);
      await client.query(`INSERT INTO public.company_memberships (company_id,user_id,role,status) VALUES ($1,$2,'COMPANY_ADMIN','ACTIVE')`, [companyId, userId]);
      await client.query(`UPDATE public.company_registration_invitations SET status='USED', used_at=now() WHERE id=$1`, [invite.id]);
      if (emailToken) await client.query(
        `INSERT INTO public.company_account_activations (user_id,company_id,token_hash,expires_at,requires_password,activation_status)
         VALUES ($1,$2,$3,$4,false,$5)`, [userId, companyId, this.hash(emailToken), new Date(Date.now() + ACTIVATION_HOURS * 3600000), invite.preApproved ? 'ACTIVE' : 'IN_REVIEW'],
      );
      return { emailVerified, status, emailToken };
    });
    if (result.emailToken) await this.sendEmailSafely(adminEmail, 'email_verification', 'Verify your HiLabs Careers company admin email', result.emailToken, `${this.apiBase().replace('/api/v1', '')}/api/v1/account-activations/${encodeURIComponent(result.emailToken)}`);
    return { data: { companyId, status: result.status, adminEmailVerificationRequired: !result.emailVerified } };
  }

  async createCompany(actor: Actor, body: unknown) {
    const input = this.object(body);
    this.only(input, ['name', 'website', 'location', 'linkedinUrl', 'gstin', 'emailDomains', 'admin', 'verificationChecklist', 'note']);
    const company = this.companyInput(input);
    const admin = this.object(input.admin);
    this.only(admin, ['name', 'email']);
    const adminName = this.text(admin.name, 'admin.name', 2, 160);
    const adminEmail = this.email(admin.email);
    const checklist = this.object(input.verificationChecklist ?? {});
    this.only(checklist, ['websiteChecked', 'linkedinChecked', 'gstinChecked']);
    for (const key of Object.keys(checklist)) this.boolean(checklist[key], `verificationChecklist.${key}`);
    const note = input.note === undefined ? null : this.text(input.note, 'note', 1, 1000);
    const userId = randomUUID();
    const companyId = randomUUID();
    const activationToken = randomBytes(32).toString('base64url');
    const result = await this.database.withUserContext(actor.id, actor.role, async (client) => {
      if (await this.userExists(client, adminEmail)) throw new ConflictException({ code: 'EMAIL_ALREADY_REGISTERED', message: 'An account already exists for this email' });
      await client.query(
        `INSERT INTO public.companies
          (id,name,website,location,linkedin_url,gstin,email_domains,status,verification_checklist,verification_note)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'ACTIVE',$8::jsonb,$9)`,
        [companyId, company.name, company.website, company.location, company.linkedinUrl, company.gstin, company.emailDomains, JSON.stringify(checklist), note],
      );
      await this.insertDomains(client, companyId, company.emailDomains);
      await client.query(
        `INSERT INTO public.users (id,email,password_hash,role,email_verified_at,created_at,updated_at)
         VALUES ($1,$2,$3,'COMPANY_USER',NULL,now(),now())`,
        [userId, adminEmail, await bcrypt.hash(randomBytes(32).toString('base64url'), 12)],
      );
      await client.query(`INSERT INTO public.company_user_profiles (user_id,full_name) VALUES ($1,$2)`, [userId, adminName]);
      await client.query(`INSERT INTO public.company_memberships (company_id,user_id,role,status) VALUES ($1,$2,'COMPANY_ADMIN','ACTIVE')`, [companyId, userId]);
      await client.query(
        `INSERT INTO public.company_account_activations (user_id,company_id,token_hash,expires_at,requires_password,activation_status)
         VALUES ($1,$2,$3,$4,true,'ACTIVE')`, [userId, companyId, this.hash(activationToken), new Date(Date.now() + ACTIVATION_HOURS * 3600000)],
      );
      return true;
    });
    void result;
    await this.sendEmailSafely(adminEmail, 'account_activation', 'Activate your HiLabs Careers company account', activationToken, `${this.apiBase().replace('/api/v1', '')}/api/v1/account-activations/${encodeURIComponent(activationToken)}`);
    return { data: { companyId, status: 'ACTIVE', adminActivationSent: true } };
  }

  async verifyCompanyDomain(actor: Actor, companyId: string, domainId: string, body: unknown) {
    const input = this.object(body ?? {});
    this.only(input, ['decision', 'reason']);
    const decision = input.decision === undefined ? 'VERIFIED' : input.decision;
    if (!['VERIFIED', 'REJECTED'].includes(String(decision))) throw this.validation('decision must be VERIFIED or REJECTED');
    const reason = input.reason === undefined ? null : this.text(input.reason, 'reason', 1, 1000);
    const result = await this.database.withUserContext(actor.id, actor.role, (client) => client.query(
      `UPDATE public.company_domains SET status=$3,verified_by=$4,verified_at=CASE WHEN $3='VERIFIED' THEN now() ELSE NULL END
       WHERE id=$1 AND company_id=$2 RETURNING id AS "domainId",domain,status,verified_at AS "verifiedAt"`,
      [domainId, companyId, decision, actor.id],
    ));
    if (!result.rowCount) throw new NotFoundException('Company domain not found');
    return { data: { ...result.rows[0], reason } };
  }

  async getCompanyProfile(actor: Actor, companyId: string) {
    return this.database.withUserContext(actor.id, actor.role, async (client) => {
      const membership = await this.companyAccess(client, actor, companyId, false);
      const company = await client.query(
        `SELECT id AS "companyId",name,website,location,linkedin_url AS "linkedinUrl",gstin,status,
                created_at AS "createdAt",updated_at AS "updatedAt"
         FROM public.companies WHERE id=$1`, [companyId],
      );
      const domains = await client.query(
        `SELECT id AS "domainId",domain,status,verified_at AS "verifiedAt" FROM public.company_domains WHERE company_id=$1 ORDER BY domain`, [companyId],
      );
      return { data: { ...company.rows[0], domains: domains.rows, myRole: membership.role } };
    });
  }

  async patchCompanyProfile(actor: Actor, companyId: string, body: unknown) {
    const input = this.object(body);
    this.only(input, ['name', 'website', 'location', 'linkedinUrl', 'gstin']);
    if (!Object.keys(input).length) throw this.validation('At least one company field is required');
    const patch = {
      name: input.name === undefined ? null : this.text(input.name, 'name', 2, 200),
      website: input.website === undefined ? null : this.url(input.website, 'website'),
      location: input.location === undefined ? null : this.text(input.location, 'location', 2, 200),
      linkedinUrl: input.linkedinUrl === undefined ? null : input.linkedinUrl === null ? null : this.url(input.linkedinUrl, 'linkedinUrl'),
      gstin: input.gstin === undefined ? null : input.gstin === null ? null : this.text(input.gstin, 'gstin', 1, 30).toUpperCase(),
    };
    return this.database.withUserContext(actor.id, actor.role, async (client) => {
      await this.companyAccess(client, actor, companyId, true);
      const updated = await client.query(
        `UPDATE public.companies SET name=COALESCE($2,name),website=COALESCE($3,website),location=COALESCE($4,location),
            linkedin_url=CASE WHEN $5::boolean THEN $6 ELSE linkedin_url END,
            gstin=CASE WHEN $7::boolean THEN $8 ELSE gstin END,updated_at=now()
         WHERE id=$1 RETURNING id AS "companyId",name,website,location,linkedin_url AS "linkedinUrl",gstin,status,updated_at AS "updatedAt"`,
        [companyId, patch.name, patch.website, patch.location, Object.hasOwn(input,'linkedinUrl'), patch.linkedinUrl,
          Object.hasOwn(input,'gstin'), patch.gstin],
      );
      return { data: updated.rows[0] };
    });
  }

  async createHrInvitation(actor: Actor, companyId: string, body: unknown) {
    const input = this.object(body);
    this.only(input, ['email', 'membershipRole', 'preApproved']);
    const email = this.email(input.email);
    const membershipRole = input.membershipRole === undefined ? 'COMPANY_HR' : input.membershipRole;
    if (membershipRole !== 'COMPANY_HR') throw this.validation('membershipRole must be COMPANY_HR');
    const preApproved = input.preApproved === undefined ? false : this.boolean(input.preApproved, 'preApproved');
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + this.hrInvitationTtlDays() * 86400000);
    const result = await this.database.withUserContext(actor.id, actor.role, async (client) => {
      await this.companyAccess(client, actor, companyId, true);
      const company = await client.query<{ status: string }>('SELECT status FROM public.companies WHERE id=$1', [companyId]);
      if (company.rows[0]?.status !== 'ACTIVE') throw new ForbiddenException({ code: 'COMPANY_NOT_ACTIVE', message: 'HR invitations require an active company' });
      const existing = await client.query(
        `SELECT 1 FROM public.company_memberships m JOIN public.users u ON u.id=m.user_id
         WHERE m.company_id=$1 AND u.email=$2 AND m.status IN ('PENDING','ACTIVE') LIMIT 1`, [companyId,email],
      );
      if (existing.rowCount) throw new ConflictException({ code: 'ALREADY_A_MEMBER', message: 'This user already has a membership in this company' });
      const pending = await client.query(
        `SELECT 1 FROM public.company_hr_invitations WHERE company_id=$1 AND invited_email=$2 AND status='PENDING' AND expires_at>now() LIMIT 1`, [companyId,email],
      );
      if (pending.rowCount) throw new ConflictException({ code: 'INVITATION_ALREADY_PENDING', message: 'An active invitation already exists for this email' });
      const created = await client.query(
        `INSERT INTO public.company_hr_invitations (company_id,invited_email,membership_role,pre_approved,token_hash,expires_at,invited_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id AS "invitationId",invited_email AS "invitedEmail",status,expires_at AS "expiresAt"`,
        [companyId,email,membershipRole,preApproved,this.hash(token),expiresAt,actor.id],
      );
      return created.rows[0];
    });
    const link = `${this.apiBase().replace('/api/v1','')}/api/v1/hr-invitations/${encodeURIComponent(token)}`;
    await this.sendEmailSafely(email,'hr_invitation','Join your HiLabs Careers company team',token,link);
    return { data: result };
  }

  async listHrInvitations(actor: Actor, companyId: string) {
    const result = await this.database.withUserContext(actor.id,actor.role,async client => {
      await this.companyAccess(client,actor,companyId,true);
      return client.query(
        `SELECT id AS "invitationId",invited_email AS "invitedEmail",membership_role AS "membershipRole",
                pre_approved AS "preApproved",status,expires_at AS "expiresAt",created_at AS "createdAt"
         FROM public.company_hr_invitations WHERE company_id=$1 ORDER BY created_at DESC`,[companyId],
      );
    });
    return { data: result.rows };
  }

  async revokeHrInvitation(actor: Actor, companyId: string, invitationId: string, body: unknown) {
    const input=this.object(body ?? {}); this.only(input,['reason']);
    const reason=input.reason===undefined?null:this.text(input.reason,'reason',1,1000);
    const result=await this.database.withUserContext(actor.id,actor.role,async client=>{
      await this.companyAccess(client,actor,companyId,true);
      return client.query(`UPDATE public.company_hr_invitations SET status='REVOKED',revoked_at=now()
        WHERE id=$1 AND company_id=$2 AND status='PENDING' AND expires_at>now() RETURNING id AS "invitationId",status,revoked_at AS "revokedAt"`,[invitationId,companyId]);
    });
    if(!result.rowCount) throw new ConflictException({code:'INVALID_TRANSITION',message:'Only a pending, unexpired HR invitation can be revoked',reason});
    return {data:result.rows[0]};
  }

  async getHrInvitation(token: string) {
    const result=await this.database.withUserContext(PUBLIC_ID,'PUBLIC',client=>client.query(
      `SELECT i.invited_email AS "invitedEmail",i.membership_role AS "membershipRole",i.pre_approved AS "preApproved",
              i.status,i.expires_at AS "expiresAt",c.name AS "companyName"
       FROM public.company_hr_invitations i JOIN public.companies c ON c.id=i.company_id
       WHERE i.token_hash=$1 AND i.status='PENDING'`,[this.hash(token)],
    ));
    const row=result.rows[0];
    if(!row||new Date(row.expiresAt).getTime()<=Date.now()) throw new GoneException({code:'INVITATION_EXPIRED',message:'This HR invitation has expired or was already used'});
    return {data:row};
  }

  async acceptHrInvitation(token: string, body: unknown) {
    const input=this.object(body); this.only(input,['name','password','designation','phone']);
    const fullName=this.text(input.name,'name',2,160); const password=this.password(input.password);
    const designation=input.designation===undefined?null:this.text(input.designation,'designation',1,120);
    const phone=input.phone===undefined?null:this.text(input.phone,'phone',5,40);
    const tokenHash=this.hash(token); const userId=randomUUID(); const passwordHash=await bcrypt.hash(password,12);
    const result=await this.database.withUserContext(PUBLIC_ID,'PUBLIC',async client=>{
      const selected=await client.query<{id:string;companyId:string;email:string;preApproved:boolean;membershipRole:string}>(
        `SELECT id,company_id AS "companyId",invited_email AS email,pre_approved AS "preApproved",membership_role AS "membershipRole"
         FROM public.company_hr_invitations WHERE token_hash=$1 AND status='PENDING' AND expires_at>now() FOR UPDATE`,[tokenHash],
      );
      const invite=selected.rows[0]; if(!invite) throw new GoneException({code:'INVITATION_EXPIRED',message:'This HR invitation has expired or was already used'});
      const user=await client.query<{id:string;passwordHash:string;role:string}>(`SELECT id,password_hash AS "passwordHash",role FROM public.users WHERE email=$1`,[invite.email]);
      let newUserId: string=userId;
      if(user.rows[0]){
        if(user.rows[0].role!=='COMPANY_USER'||!await bcrypt.compare(password,user.rows[0].passwordHash)) throw new UnauthorizedException({code:'INVALID_CREDENTIALS',message:'Use the existing account password to accept this invitation'});
        newUserId=user.rows[0].id;
      } else {
        await client.query(`INSERT INTO public.users(id,email,password_hash,role,email_verified_at,created_at,updated_at) VALUES($1,$2,$3,'COMPANY_USER',now(),now(),now())`,[userId,invite.email,passwordHash]);
      }
      await client.query(`INSERT INTO public.company_user_profiles(user_id,full_name,designation,phone) VALUES($1,$2,$3,$4)
        ON CONFLICT(user_id) DO UPDATE SET full_name=EXCLUDED.full_name,designation=EXCLUDED.designation,phone=EXCLUDED.phone,updated_at=now()`,[newUserId,fullName,designation,phone]);
      const member=await client.query(`INSERT INTO public.company_memberships(company_id,user_id,role,status) VALUES($1,$2,$3,$4)
        RETURNING id AS "membershipRequestId",status`,[invite.companyId,newUserId,invite.membershipRole,invite.preApproved?'ACTIVE':'PENDING']);
      await client.query(`UPDATE public.company_hr_invitations SET status='USED',used_at=now() WHERE id=$1`,[invite.id]);
      return member.rows[0];
    });
    return {data:{...result,emailVerified:true}};
  }

  async listMembershipRequests(actor: Actor, companyId: string) {
    const result=await this.database.withUserContext(actor.id,actor.role,async client=>{
      await this.companyAccess(client,actor,companyId,true);
      return client.query(`SELECT m.id AS "membershipRequestId",m.user_id AS "userId",u.email,p.full_name AS name,
        p.designation,p.phone,m.role,m.status,m.created_at AS "createdAt"
        FROM public.company_memberships m JOIN public.users u ON u.id=m.user_id
        LEFT JOIN public.company_user_profiles p ON p.user_id=m.user_id WHERE m.company_id=$1 AND m.status='PENDING' ORDER BY m.created_at`,[companyId]);
    });
    return {data:result.rows};
  }

  async decideMembershipRequest(actor: Actor, companyId: string, requestId: string, body: unknown) {
    const input=this.object(body); this.only(input,['decision','reason']);
    if(!['APPROVED','REJECTED'].includes(String(input.decision))) throw this.validation('decision must be APPROVED or REJECTED');
    const target=input.decision==='APPROVED'?'ACTIVE':'REJECTED';
    const reason=input.reason===undefined?null:this.text(input.reason,'reason',1,1000);
    const result=await this.database.withUserContext(actor.id,actor.role,async client=>{
      await this.companyAccess(client,actor,companyId,true);
      return client.query(`UPDATE public.company_memberships SET status=$3,updated_at=now() WHERE id=$1 AND company_id=$2 AND status='PENDING'
        RETURNING id AS "membershipRequestId",user_id AS "userId",status`,[requestId,companyId,target]);
    });
    if(!result.rowCount) throw new ConflictException({code:'INVALID_TRANSITION',message:'Only a pending membership request can be decided'});
    return {data:{...result.rows[0],reason}};
  }

  async listMembers(actor: Actor, companyId: string) {
    const result=await this.database.withUserContext(actor.id,actor.role,async client=>{
      await this.companyAccess(client,actor,companyId,false);
      return client.query(`SELECT m.user_id AS "userId",u.email,p.full_name AS name,p.designation,p.phone,m.role,m.status,m.created_at AS "joinedAt"
        FROM public.company_memberships m JOIN public.users u ON u.id=m.user_id
        LEFT JOIN public.company_user_profiles p ON p.user_id=m.user_id WHERE m.company_id=$1 ORDER BY m.created_at`,[companyId]);
    });
    return {data:result.rows};
  }

  async deactivateMember(actor: Actor, companyId: string, userId: string, body: unknown) {
    const input=this.object(body); this.only(input,['reason']); const reason=this.text(input.reason,'reason',1,1000);
    const result=await this.database.withUserContext(actor.id,actor.role,async client=>{
      await this.companyAccess(client,actor,companyId,true);
      const target=await client.query<{id:string;role:string;status:string}>(`SELECT id,role,status FROM public.company_memberships WHERE company_id=$1 AND user_id=$2 FOR UPDATE`,[companyId,userId]);
      if(!target.rows[0]) throw new NotFoundException('Company member not found');
      if(target.rows[0].role==='COMPANY_ADMIN'&&target.rows[0].status==='ACTIVE'){
        const count=await client.query<{count:string}>(`SELECT count(*)::text AS count FROM public.company_memberships WHERE company_id=$1 AND role='COMPANY_ADMIN' AND status='ACTIVE'`,[companyId]);
        if(Number(count.rows[0].count)<=1) throw new ConflictException({code:'LAST_COMPANY_ADMIN',message:'The last active Company Admin cannot be deactivated'});
      }
      return client.query(`UPDATE public.company_memberships SET status='DEACTIVATED',updated_at=now() WHERE company_id=$1 AND user_id=$2
        RETURNING user_id AS "userId",role,status,updated_at AS "updatedAt"`,[companyId,userId]);
    });
    return {data:{...result.rows[0],reason}};
  }

  async getMyCompanyProfile(actor: Actor) {
    const result=await this.database.withUserContext(actor.id,actor.role,client=>client.query(
      `SELECT p.full_name AS "fullName",p.designation,p.phone,m.company_id AS "companyId",m.role AS "membershipRole",m.status AS "membershipStatus"
       FROM public.company_user_profiles p JOIN public.company_memberships m ON m.user_id=p.user_id WHERE p.user_id=$1`,[actor.id],
    ));
    if(!result.rows[0]) throw new NotFoundException('Company user profile not found');
    return {data:result.rows[0]};
  }

  async patchMyCompanyProfile(actor: Actor, body: unknown) {
    const input=this.object(body); this.only(input,['fullName','designation','phone']);
    const fullName=input.fullName===undefined?null:this.text(input.fullName,'fullName',2,160);
    const designation=input.designation===undefined?null:input.designation===null?null:this.text(input.designation,'designation',1,120);
    const phone=input.phone===undefined?null:input.phone===null?null:this.text(input.phone,'phone',5,40);
    if(!Object.keys(input).length) throw this.validation('At least one profile field is required');
    const result=await this.database.withUserContext(actor.id,actor.role,client=>client.query(
      `UPDATE public.company_user_profiles SET full_name=COALESCE($2,full_name),designation=CASE WHEN $3::boolean THEN $4 ELSE designation END,
       phone=CASE WHEN $5::boolean THEN $6 ELSE phone END,updated_at=now() WHERE user_id=$1
       RETURNING user_id AS "userId",full_name AS "fullName",designation,phone,updated_at AS "updatedAt"`,
      [actor.id,fullName,Object.hasOwn(input,'designation'),designation,Object.hasOwn(input,'phone'),phone],
    ));
    if(!result.rowCount) throw new NotFoundException('Company user profile not found');
    return {data:result.rows[0]};
  }

  private async companyAccess(client: PoolClient, actor: Actor, companyId: string, requireAdmin: boolean) {
    const result=await client.query<{role:string;membershipStatus:string;companyStatus:string}>(
      `SELECT m.role,m.status AS "membershipStatus",c.status AS "companyStatus"
       FROM public.company_memberships m JOIN public.companies c ON c.id=m.company_id
       WHERE m.company_id=$1 AND m.user_id=$2`,[companyId,actor.id],
    );
    const membership=result.rows[0];
    if(!membership||membership.membershipStatus!=='ACTIVE') throw new ForbiddenException({code:'COMPANY_MEMBERSHIP_REQUIRED',message:'An active company membership is required'});
    if(requireAdmin&&membership.role!=='COMPANY_ADMIN') throw new ForbiddenException({code:'COMPANY_ADMIN_REQUIRED',message:'Company Admin access is required'});
    if(membership.companyStatus==='SUSPENDED') throw new ForbiddenException({code:'COMPANY_SUSPENDED',message:'This company is suspended'});
    return membership;
  }

  private async insertDomains(client: PoolClient, companyId: string, domains: string[]) {
    for(const domain of domains) await client.query(
      `INSERT INTO public.company_domains(company_id,domain) VALUES($1,$2) ON CONFLICT(company_id,domain) DO NOTHING`,[companyId,domain],
    );
  }

  async listCompanies(actor: Actor, query: Record<string, unknown>) {
    const limit = this.limit(query.limit);
    const status = typeof query.status === 'string' ? query.status.toUpperCase() : null;
    const result = await this.database.withUserContext(actor.id, actor.role, (client) => client.query(
      `SELECT id AS "companyId",name,website,location,status,email_domains AS "emailDomains",
              verification_checklist AS "verificationChecklist",created_at AS "createdAt"
       FROM public.companies WHERE ($1::text IS NULL OR status=$1)
       ORDER BY created_at DESC,id DESC LIMIT $2`, [status, limit],
    ));
    return { data: result.rows };
  }

  async getCompany(actor: Actor, id: string) {
    const result = await this.database.withUserContext(actor.id, actor.role, (client) => client.query(
      `SELECT id AS "companyId",name,website,location,linkedin_url AS "linkedinUrl",gstin,
              email_domains AS "emailDomains",status,verification_checklist AS "verificationChecklist",
              verification_note AS note,decided_by AS "decidedBy",decided_at AS "decidedAt",created_at AS "createdAt",
              contact_reveal_stage AS "contactRevealStage",talent_scope AS "talentScope",permissions_revision AS revision
       FROM public.companies WHERE id=$1`, [id],
    ));
    if (!result.rows[0]) throw new NotFoundException('Company not found');
    return { data: result.rows[0], etag: `"${result.rows[0].revision}"` };
  }

  async updateCompanyPermissions(actor: Actor, id: string, body: unknown, ifMatch?: string) {
    const input = this.object(body);
    this.only(input, ['contactRevealStage', 'talentScope', 'reason']);
    if (!ifMatch) throw new HttpException({ code: 'IF_MATCH_REQUIRED', message: 'If-Match header is required' }, 428);
    const reason = this.text(input.reason, 'reason', 5, 1000);
    const stage = input.contactRevealStage;
    if (!['APPLIED', 'SHORTLISTED', 'INTERVIEW', 'OFFERED'].includes(String(stage))) throw this.validation('contactRevealStage must be APPLIED, SHORTLISTED, INTERVIEW, or OFFERED');
    const scope = this.object(input.talentScope);
    this.only(scope, ['batchYears', 'programIds', 'learnerTypes']);
    const list = (value: unknown, key: string) => {
      if (!Array.isArray(value) || value.length > 100 || value.some((v) => !['string', 'number'].includes(typeof v))) throw this.validation(`talentScope.${key} must be an array with at most 100 scalar values`);
      return value;
    };
    const talentScope = {
      batchYears: list(scope.batchYears ?? [], 'batchYears').map(Number),
      programIds: list(scope.programIds ?? [], 'programIds').map(String),
      learnerTypes: list(scope.learnerTypes ?? [], 'learnerTypes').map(String),
    };
    return this.database.withUserContext(actor.id, actor.role, async (client) => {
      const current = await client.query('SELECT permissions_revision FROM public.companies WHERE id=$1 FOR UPDATE', [id]);
      if (!current.rowCount) throw new NotFoundException('Company not found');
      if (ifMatch.replace(/^W\//, '').replaceAll('"', '') !== String(current.rows[0].permissions_revision)) throw new ConflictException({ code: 'ETAG_MISMATCH', message: 'Company permissions changed; fetch them and retry' });
      const updated = await client.query(`UPDATE public.companies SET contact_reveal_stage=$2,talent_scope=$3::jsonb,
          permissions_revision=permissions_revision+1,updated_at=now() WHERE id=$1
          RETURNING contact_reveal_stage AS "contactRevealStage",talent_scope AS "talentScope",permissions_revision AS revision,updated_at AS "updatedAt"`,
        [id, stage, JSON.stringify(talentScope)]);
      await client.query(`INSERT INTO public.platform_audit_log(actor_user_id,action,subject_type,subject_id,details)
        VALUES($1,'COMPANY_PERMISSIONS_UPDATED','COMPANY',$2,$3::jsonb)`, [actor.id, id, JSON.stringify({ reason, ...updated.rows[0] })]);
      return { data: updated.rows[0], etag: `"${updated.rows[0].revision}"` };
    });
  }

  async verificationDecision(actor: Actor, id: string, body: unknown) {
    const input = this.object(body);
    this.only(input, ['decision', 'reason', 'verificationChecklist']);
    if (!['APPROVED', 'REJECTED'].includes(String(input.decision))) throw this.validation('decision must be APPROVED or REJECTED');
    const decision = input.decision as string;
    const reason = input.reason === undefined ? null : this.text(input.reason, 'reason', decision === 'REJECTED' ? 10 : 1, 1000);
    if (decision === 'REJECTED' && !reason) throw this.validation('reason is required when rejecting');
    const checklist = input.verificationChecklist === undefined ? null : this.object(input.verificationChecklist);
    const result = await this.database.withUserContext(actor.id, actor.role, (client) => client.query(
      `UPDATE public.companies SET status=$2, decided_by=$3, decided_at=now(),
          verification_note=COALESCE($4,verification_note),
          verification_checklist=COALESCE($5::jsonb,verification_checklist), updated_at=now()
       WHERE id=$1 AND status='IN_REVIEW'
       RETURNING id AS "companyId",status,decided_at AS "decidedAt",decided_by AS "decidedBy"`,
      [id, decision === 'APPROVED' ? 'ACTIVE' : 'REJECTED', actor.id, reason, checklist ? JSON.stringify(checklist) : null],
    ));
    if (!result.rowCount) throw new ConflictException({ code: 'INVALID_TRANSITION', message: 'Verification decisions are only allowed for IN_REVIEW companies' });
    return { data: result.rows[0] };
  }

  async changeCompanyState(actor: Actor, id: string, body: unknown, target: 'ACTIVE' | 'SUSPENDED') {
    const input = this.object(body);
    this.only(input, ['reason']);
    const reason = this.text(input.reason, 'reason', 1, 1000);
    const source = target === 'SUSPENDED' ? 'ACTIVE' : 'SUSPENDED';
    const result = await this.database.withUserContext(actor.id, actor.role, (client) => client.query(
      `UPDATE public.companies SET status=$2, verification_note=$3, decided_by=$4, decided_at=now(), updated_at=now()
       WHERE id=$1 AND status=$5 RETURNING id AS "companyId",status,decided_at AS "decidedAt",decided_by AS "decidedBy"`,
      [id, target, reason, actor.id, source],
    ));
    if (!result.rowCount) throw new ConflictException({ code: 'INVALID_TRANSITION', message: `Only ${source} companies can transition to ${target}` });
    return { data: result.rows[0] };
  }

  async getActivation(token: string) {
    const result = await this.database.withUserContext(PUBLIC_ID, 'PUBLIC', (client) => client.query(
      `SELECT p.full_name AS "adminName",c.name AS "companyName",a.requires_password AS "passwordRequired",a.expires_at AS "expiresAt"
       FROM public.company_account_activations a JOIN public.company_user_profiles p ON p.user_id=a.user_id
       JOIN public.companies c ON c.id=a.company_id
       WHERE a.token_hash=$1 AND a.used_at IS NULL`, [this.hash(token)],
    ));
    const row = result.rows[0];
    if (!row || new Date(row.expiresAt).getTime() <= Date.now()) throw new GoneException({ code: 'ACTIVATION_EXPIRED', message: 'This activation link has expired or was already used' });
    return { data: row };
  }

  async activateAccount(token: string, body: unknown) {
    const input = this.object(body);
    this.only(input, ['password']);
    const password = input.password === undefined ? undefined : this.password(input.password);
    const hash = this.hash(token);
    const passwordHash = password ? await bcrypt.hash(password, 12) : undefined;
    const output = await this.database.withUserContext(PUBLIC_ID, 'PUBLIC', async (client) => {
      const selected = await client.query<{ userId: string; requiresPassword: boolean; activationStatus: string; companyId: string }>(
        `SELECT user_id AS "userId",requires_password AS "requiresPassword",activation_status AS "activationStatus",company_id AS "companyId" FROM public.company_account_activations
         WHERE token_hash=$1 AND used_at IS NULL AND expires_at>now() FOR UPDATE`, [hash],
      );
      const activation = selected.rows[0];
      if (!activation) throw new GoneException({ code: 'ACTIVATION_EXPIRED', message: 'This activation link has expired or was already used' });
      if (activation.requiresPassword && !passwordHash) throw this.validation('password is required to activate this account');
      await client.query(
        `UPDATE public.users SET email_verified_at=now(), email_verification_token_hash=NULL,
           email_verification_expires_at=NULL, password_hash=COALESCE($2,password_hash), updated_at=now() WHERE id=$1`,
        [activation.userId, passwordHash ?? null],
      );
      await client.query(`UPDATE public.company_account_activations SET used_at=now() WHERE token_hash=$1`, [hash]);
      await client.query(`UPDATE public.companies SET status=$2, updated_at=now() WHERE id=$1 AND status='PENDING_ADMIN'`, [activation.companyId, activation.activationStatus]);
      return activation.userId;
    });
    return { data: { activated: true, userId: output } };
  }

  private async userExists(client: import('pg').PoolClient, email: string) {
    return (await client.query('SELECT 1 FROM public.users WHERE email=$1 LIMIT 1', [email])).rowCount !== 0;
  }

  private companyInput(input: Record<string, unknown>): CompanyInput {
    const name = this.text(input.name, 'name', 2, 200);
    const website = this.url(input.website, 'website');
    const location = this.text(input.location, 'location', 2, 200);
    const linkedinUrl = input.linkedinUrl == null ? null : this.url(input.linkedinUrl, 'linkedinUrl');
    const gstin = input.gstin == null ? null : this.text(input.gstin, 'gstin', 1, 30).toUpperCase();
    const rawDomains = input.emailDomains === undefined ? [] : input.emailDomains;
    if (!Array.isArray(rawDomains) || rawDomains.some((domain) => typeof domain !== 'string')) throw this.validation('emailDomains must be an array of domains');
    const emailDomains = rawDomains.map((domain) => (domain as string).trim().toLowerCase().replace(/^@/, ''));
    if (emailDomains.some((domain) => !/^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain))) throw this.validation('emailDomains contains an invalid domain');
    if (emailDomains.some((domain) => ['gmail.com','outlook.com','yahoo.com','hotmail.com','icloud.com'].includes(domain))) throw this.validation('Free email domains cannot be company domains');
    if(new Set(emailDomains).size!==emailDomains.length) throw this.validation('emailDomains must not contain duplicates');
    return { name, website, location, linkedinUrl, gstin, emailDomains };
  }

  private object(value: unknown): Record<string, unknown> {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw this.validation('Request body must be a JSON object');
    return value as Record<string, unknown>;
  }
  private only(input: Record<string, unknown>, allowed: string[]) {
    const unknown = Object.keys(input).filter((key) => !allowed.includes(key));
    if (unknown.length) throw this.validation(`Unknown field(s): ${unknown.join(', ')}`);
  }
  private text(value: unknown, field: string, min: number, max: number) {
    if (typeof value !== 'string' || value.trim().length < min || value.trim().length > max) throw this.validation(`${field} must contain ${min}-${max} characters`);
    return value.trim();
  }
  private email(value: unknown) {
    const email = this.text(value, 'email', 3, 254).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw this.validation('email must be a valid email address');
    return email;
  }
  private password(value: unknown) {
    const password = this.text(value, 'password', 12, 128);
    if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/[0-9]/.test(password) || !/[^A-Za-z0-9]/.test(password)) throw this.validation('password must include lowercase, uppercase, number, and symbol characters');
    return password;
  }
  private url(value: unknown, field: string) {
    const text = this.text(value, field, 8, 500);
    let parsed: URL;
    try { parsed = new URL(text); } catch { throw this.validation(`${field} must be a valid URL`); }
    if (!['http:', 'https:'].includes(parsed.protocol)) throw this.validation(`${field} must use HTTP or HTTPS`);
    return parsed.toString().replace(/\/$/, '');
  }
  private boolean(value: unknown, field: string) {
    if (typeof value !== 'boolean') throw this.validation(`${field} must be a boolean`);
    return value;
  }
  private limit(value: unknown) {
    if (value === undefined) return 20;
    const limit = Number(value);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw this.validation('limit must be between 1 and 100');
    return limit;
  }
  private invitationTtlDays() {
    const configured = Number(process.env.COMPANY_INVITATION_TTL_DAYS ?? INVITE_DAYS);
    return Number.isInteger(configured) && configured >= 1 && configured <= 90 ? configured : INVITE_DAYS;
  }
  private hrInvitationTtlDays() {
    const configured=Number(process.env.COMPANY_HR_INVITATION_TTL_DAYS ?? 7);
    return Number.isInteger(configured)&&configured>=1&&configured<=90?configured:7;
  }
  private apiBase() { return (process.env.PUBLIC_API_BASE_URL || 'http://localhost:3000/api/v1').replace(/\/$/, ''); }
  private hash(value: string) { return createHash('sha256').update(value).digest('hex'); }
  private validation(message: string) { return new UnprocessableEntityException({ code: 'VALIDATION_ERROR', message }); }
  private async sendEmailSafely(to: string, template: string, subject: string, token: string, link: string) {
    this.devMailbox.recordMessage(to, template, token, link);
    await this.emailOutbox.enqueue({
      to,
      subject,
      text: `Complete your HiLabs Careers request using this secure link:\n${link}`,
      category: 'SECURITY',
    });
  }
}
