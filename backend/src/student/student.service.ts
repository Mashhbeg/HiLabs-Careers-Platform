import {
  Injectable,
  NotFoundException,
  InternalServerErrorException,
  ConflictException,
  BadRequestException,
  PreconditionFailedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { DatabaseService } from '../database/database.service.js';

@Injectable()
export class StudentService {
  constructor(private readonly database: DatabaseService) {}

  // GET STUDENT PROFILE
  async getProfile(userId: string) {
    try {
      const result = await this.database.withUserContext(
        userId,
        'STUDENT',
        (client) => client.query(
        `SELECT
          u.id AS user_id,
          u.email,
          u.role,
          u.email_verified_at,
          u.created_at AS account_created_at,
          sp.id AS profile_id,
          sp.full_name,
          sp.first_name,
          sp.last_name,
          sp.phone,
          sp.headline,
          sp.bio,
          sp.location,
          sp.date_of_birth,
          sp.profile_photo_file_id,
          sp.profile_data,
          sp.experience_level,
          sp.learner_type,
          sp.program_id,
          p.code AS program_code,
          p.name AS program_name,
          sp.cohort,
          sp.batch_year,
          sp.discoverable,
          sp.created_at AS profile_created_at,
          sp.updated_at AS profile_updated_at,
          md5(to_jsonb(sp)::text) AS profile_etag
        FROM public.users u
        LEFT JOIN public.student_profiles sp
          ON sp.user_id = u.id
        LEFT JOIN public.programs p
          ON p.id = sp.program_id
        WHERE u.id = $1
          AND u.role = 'STUDENT'
        LIMIT 1`,
        [userId],
        ),
      );

      if (result.rows.length === 0) {
        throw new NotFoundException(
          'Student account not found',
        );
      }

      const profile = result.rows[0];
      const totalExperienceMonths = await this.getTotalExperienceMonths(
        userId,
        profile.experience_level,
      );

      return {
        data: { ...profile, totalExperienceMonths },
      };
    } catch (error) {
      if (error instanceof NotFoundException) {
        throw error;
      }

      console.error('Student profile error:', error);

      throw new InternalServerErrorException(
        'Unable to retrieve student profile',
      );
    }
  }

  private async getTotalExperienceMonths(
    userId: string,
    experienceLevel: string | null,
  ): Promise<number> {
    if (experienceLevel === 'FRESHER') return 0;

    const result = await this.database.withUserContext(
      userId,
      'STUDENT',
      (client) => client.query(
      `SELECT start_date::text AS "startDate",
              COALESCE(end_date, CURRENT_DATE)::text AS "endDate"
       FROM public.student_experiences
       WHERE student_id = $1
         AND employment_type NOT IN ('INTERNSHIP', 'APPRENTICESHIP')`,
      [userId],
      ),
    );
    const intervals = result.rows
      .map((row) => ({
        start: this.dateToDayNumber(row.startDate),
        end: this.dateToDayNumber(row.endDate) + 1,
      }))
      .sort((left, right) => left.start - right.start);

    const merged: Array<{ start: number; end: number }> = [];
    for (const interval of intervals) {
      const previous = merged.at(-1);
      if (!previous || interval.start > previous.end) {
        merged.push({ ...interval });
      } else {
        previous.end = Math.max(previous.end, interval.end);
      }
    }

    return merged.reduce(
      (total, interval) =>
        total +
        this.completedCalendarMonths(
          interval.start,
          interval.end,
        ),
      0,
    );
  }

  private dateToDayNumber(value: string): number {
    const [year, month, day] = value.split('-').map(Number);
    return Math.floor(Date.UTC(year, month - 1, day) / 86_400_000);
  }

  private completedCalendarMonths(startDay: number, endDayExclusive: number): number {
    const start = new Date(startDay * 86_400_000);
    const end = new Date(endDayExclusive * 86_400_000);
    let months =
      (end.getUTCFullYear() - start.getUTCFullYear()) * 12 +
      end.getUTCMonth() -
      start.getUTCMonth();
    if (end.getUTCDate() < start.getUTCDate()) months -= 1;
    return Math.max(0, months);
  }

  // CREATE STUDENT PROFILE
  async createProfile(
    userId: string,
    body: {
      full_name: string;
      phone?: string;
      headline?: string;
      bio?: string;
      location?: string;
    },
  ) {
    try {
      if (!body.full_name || !body.full_name.trim()) {
        throw new BadRequestException(
          'Full name is required',
        );
      }

      const result = await this.database.withUserContext(
        userId,
        'STUDENT',
        (client) => client.query(
        `INSERT INTO public.student_profiles (
          user_id,
          full_name,
          phone,
          headline,
          bio,
          location
        )
        VALUES ($1, $2, $3, $4, $5, $6)
        ON CONFLICT (user_id) DO NOTHING
        RETURNING *`,
        [
          userId,
          body.full_name.trim(),
          body.phone ?? null,
          body.headline ?? null,
          body.bio ?? null,
          body.location ?? null,
        ],
        ),
      );

      if (result.rows.length === 0) {
        throw new ConflictException(
          'Student profile already exists',
        );
      }

      return {
        message: 'Student profile created successfully',
        data: result.rows[0],
      };
    } catch (error) {
      if (
        error instanceof BadRequestException ||
        error instanceof ConflictException
      ) {
        throw error;
      }

      console.error(
        'Create student profile error:',
        error,
      );

      throw new InternalServerErrorException(
        'Unable to create student profile',
      );
    }
  }

  // UPDATE STUDENT PROFILE
  async updateProfile(
    userId: string,
    body: Record<string, any>,
    ifMatch: string,
  ) {
    try {
      if (!ifMatch) {
        throw new BadRequestException(
          'If-Match header is required',
        );
      }

      const allowedFields = [
        'firstName',
        'lastName',
        'phone',
        'headline',
        'bio',
        'location',
        'dateOfBirth',
        'profilePhotoFileId',
        'profileData',
        'experienceLevel',
        'discoverable',
      ];

      const unknownFields = Object.keys(body).filter(
        (field) => !allowedFields.includes(field),
      );

      if (unknownFields.length > 0) {
        throw new UnprocessableEntityException(
          `Unknown fields: ${unknownFields.join(', ')}`,
        );
      }

      if (Object.keys(body).length === 0) {
        throw new BadRequestException(
          'At least one profile field is required',
        );
      }

      // Validate experience level
      if (
        body.experienceLevel !== undefined &&
        body.experienceLevel !== null &&
        !['FRESHER', 'EXPERIENCED'].includes(
          body.experienceLevel,
        )
      ) {
        throw new UnprocessableEntityException(
          'experienceLevel must be FRESHER or EXPERIENCED',
        );
      }

      // Validate discoverability
      if (
        body.discoverable !== undefined &&
        typeof body.discoverable !== 'boolean'
      ) {
        throw new UnprocessableEntityException(
          'discoverable must be true or false',
        );
      }

      // Validate profileData
      if (body.profileData !== undefined) {
        if (
          body.profileData === null ||
          typeof body.profileData !== 'object' ||
          Array.isArray(body.profileData)
        ) {
          throw new UnprocessableEntityException(
            'profileData must be an object',
          );
        }

        const allowedLinks = [
          'githubUrl',
          'linkedinUrl',
          'portfolioUrl',
          'preferredWorkMode',
        ];

        const invalidLinks = Object.keys(
          body.profileData,
        ).filter(
          (key) => !allowedLinks.includes(key),
        );

        if (invalidLinks.length > 0) {
          throw new UnprocessableEntityException(
            `Invalid profileData fields: ${invalidLinks.join(', ')}`,
          );
        }

        if (
          body.profileData.preferredWorkMode !== undefined &&
          body.profileData.preferredWorkMode !== null &&
          !['ONSITE', 'HYBRID', 'REMOTE'].includes(body.profileData.preferredWorkMode)
        ) {
          throw new UnprocessableEntityException(
            'preferredWorkMode must be ONSITE, HYBRID, or REMOTE',
          );
        }

        for (const value of Object.values(
          body.profileData,
        )) {
          if (value === 'ONSITE' || value === 'HYBRID' || value === 'REMOTE') {
            continue;
          }
          if (
            value !== null &&
            typeof value !== 'string'
          ) {
            throw new UnprocessableEntityException(
              'Profile links must be strings or null',
            );
          }
        }
      }

      // Validate date of birth
      if (
        body.dateOfBirth !== undefined &&
        body.dateOfBirth !== null &&
        (
          typeof body.dateOfBirth !== 'string' ||
          !/^\d{4}-\d{2}-\d{2}$/.test(body.dateOfBirth) ||
          Number.isNaN(
            Date.parse(`${body.dateOfBirth}T00:00:00Z`),
          ) ||
          new Date(
            `${body.dateOfBirth}T00:00:00Z`,
          ).toISOString().slice(0, 10) !==
            body.dateOfBirth
        )
      ) {
        throw new UnprocessableEntityException(
          'dateOfBirth must be a valid YYYY-MM-DD date',
        );
      }

      // Validate profile text fields
      const textFields = [
        'firstName',
        'lastName',
        'phone',
        'headline',
        'bio',
        'location',
      ];

      for (const field of textFields) {
        if (
          body[field] !== undefined &&
          body[field] !== null &&
          typeof body[field] !== 'string'
        ) {
          throw new UnprocessableEntityException(
            `${field} must be a string or null`,
          );
        }
      }

      // Validate profile photo UUID
      if (
        body.profilePhotoFileId !== undefined &&
        body.profilePhotoFileId !== null &&
        (
          typeof body.profilePhotoFileId !== 'string' ||
          !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
            body.profilePhotoFileId,
          )
        )
      ) {
        throw new UnprocessableEntityException(
          'profilePhotoFileId must be a valid UUID',
        );
      }

      if (body.profilePhotoFileId) {
        const photoResult = await this.database.withUserContext(
          userId,
          'STUDENT',
          (client) => client.query<{ status: string; virusScanStatus: string }>(
            `SELECT status, virus_scan_status AS "virusScanStatus"
             FROM public.files
             WHERE id = $1 AND owner_user_id = $2 AND purpose = 'PROFILE_PHOTO'`,
            [body.profilePhotoFileId, userId],
          ),
        );
        const photo = photoResult.rows[0];
        if (!photo) {
          throw new UnprocessableEntityException(
            'profilePhotoFileId must belong to this student and use purpose PROFILE_PHOTO',
          );
        }
        if (photo.status !== 'READY' || photo.virusScanStatus !== 'CLEAN') {
          throw new ConflictException(
            'Profile photo must finish scanning and be clean before it can be saved',
          );
        }
      }

      const fields: Record<string, string> = {
        firstName: 'first_name',
        lastName: 'last_name',
        phone: 'phone',
        headline: 'headline',
        bio: 'bio',
        location: 'location',
        dateOfBirth: 'date_of_birth',
        profilePhotoFileId: 'profile_photo_file_id',
        experienceLevel: 'experience_level',
        discoverable: 'discoverable',
      };

      const updates: string[] = [];
      const values: any[] = [];

      for (const [key, column] of Object.entries(fields)) {
        if (body[key] !== undefined) {
          values.push(body[key]);
          updates.push(
            `${column} = $${values.length}`,
          );
        }
      }

      if (body.profileData !== undefined) {
        values.push(JSON.stringify(body.profileData));

        updates.push(
          `profile_data = profile_data || $${values.length}::jsonb`,
        );
      }

      updates.push('updated_at = NOW()');

      values.push(userId);
      const userIdPosition = values.length;

      // Remove quotes from the ETag value
      const expectedEtag = ifMatch.replace(
        /^W\//,
        '',
      ).replace(/^"|"$/g, '');

      if (!/^[a-f0-9]{32}$/i.test(expectedEtag)) {
        throw new BadRequestException(
          'Invalid If-Match header',
        );
      }

      values.push(expectedEtag);

      const etagPosition = values.length;

      const result = await this.database.withUserContext(
        userId,
        'STUDENT',
        (client) => client.query(
        `UPDATE public.student_profiles
         SET ${updates.join(', ')}
         WHERE user_id = $${userIdPosition}
           AND md5(to_jsonb(student_profiles)::text) = $${etagPosition}
         RETURNING *,
           md5(to_jsonb(student_profiles)::text) AS profile_etag`,
        values,
        ),
      );

      if (result.rows.length === 0) {
        const existing = await this.database.withUserContext(
          userId,
          'STUDENT',
          (client) => client.query(
          `SELECT id
           FROM public.student_profiles
           WHERE user_id = $1`,
          [userId],
          ),
        );

        if (existing.rows.length === 0) {
          throw new NotFoundException(
            'Student profile not found',
          );
        }

        throw new PreconditionFailedException(
          'Profile has changed. Please fetch the latest profile and try again.',
        );
      }

      return {
        message: 'Student profile updated successfully',
        data: result.rows[0],
      };
    } catch (error) {
      if (
        error instanceof BadRequestException ||
        error instanceof NotFoundException ||
        error instanceof PreconditionFailedException ||
        error instanceof UnprocessableEntityException
      ) {
        throw error;
      }

      console.error(
        'Update student profile error:',
        error,
      );

      throw new InternalServerErrorException(
        'Unable to update student profile',
      );
    }
  }
}
