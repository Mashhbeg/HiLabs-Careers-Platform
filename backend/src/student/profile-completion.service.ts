import {
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import { DatabaseService } from '../database/database.service.js';

const APPLY_THRESHOLD = 50;
const TALENT_SEARCH_THRESHOLD = 80;

type CompletionSection = {
  key: string;
  weight: number;
  earned: number;
  complete: boolean;
  missing?: string[];
  via?: string;
};

@Injectable()
export class ProfileCompletionService {
  constructor(private readonly database: DatabaseService) {}

  async getCompletion(studentId: string) {
    try {
      const [
        profileResult,
        educationResult,
        experienceResult,
        projectResult,
        skillsResult,
      ] = await this.database.withUserContext(
        studentId,
        'STUDENT',
        async (client) => {
          const profileResult = await client.query(
            `SELECT first_name,
                    last_name,
                    phone,
                    headline,
                    bio,
                    location,
                    experience_level,
                    profile_photo_file_id
             FROM public.student_profiles
             WHERE user_id = $1
             LIMIT 1`,
            [studentId],
          );
          const educationResult = await client.query(
            `SELECT EXISTS (
               SELECT 1
               FROM public.student_educations
               WHERE student_id = $1
                 AND NULLIF(BTRIM(institution), '') IS NOT NULL
                 AND start_date IS NOT NULL
             ) AS complete`,
            [studentId],
          );
          const experienceResult = await client.query(
            `SELECT EXISTS (
               SELECT 1
               FROM public.student_experiences
               WHERE student_id = $1
             ) AS complete`,
            [studentId],
          );
          const projectResult = await client.query(
            `SELECT EXISTS (
               SELECT 1
               FROM public.student_projects
               WHERE student_id = $1
                 AND NULLIF(BTRIM(title), '') IS NOT NULL
                 AND NULLIF(BTRIM(description), '') IS NOT NULL
             ) AS complete`,
            [studentId],
          );
          const skillsResult = await client.query(
            `SELECT COUNT(*)::int AS count
             FROM public.student_skills
             WHERE student_id = $1`,
            [studentId],
          );

          return [
            profileResult,
            educationResult,
            experienceResult,
            projectResult,
            skillsResult,
          ];
        },
        { isolationLevel: 'REPEATABLE READ', readOnly: true },
      );

      const profile = profileResult.rows[0] ?? {};
      const personalFields = [
        ['firstName', profile.first_name],
        ['lastName', profile.last_name],
        ['phone', profile.phone],
        ['headline', profile.headline],
        ['bio', profile.bio],
        ['location', profile.location],
      ] as const;
      const missingPersonal = personalFields
        .filter(([, value]) => !this.hasText(value))
        .map(([field]) => `Add ${field}`);
      const personalEarned =
        (personalFields.length - missingPersonal.length) * 2.5;
      const personalComplete = missingPersonal.length === 0;

      const hasEducation = Boolean(educationResult.rows[0]?.complete);
      const experienceLevel = profile.experience_level as
        | 'FRESHER'
        | 'EXPERIENCED'
        | null
        | undefined;
      const isFresher = experienceLevel === 'FRESHER';
      const hasExperience = Boolean(experienceResult.rows[0]?.complete);
      const hasProject = Boolean(projectResult.rows[0]?.complete);
      const skillCount = Number(skillsResult.rows[0]?.count ?? 0);
      const skillsComplete = skillCount >= 5;
      const skillsEarned = Math.min(skillCount, 5) * 3;
      const experienceComplete =
        isFresher || (experienceLevel === 'EXPERIENCED' && hasExperience);

      const sections: CompletionSection[] = [
        {
          key: 'personal',
          weight: 15,
          earned: personalEarned,
          complete: personalComplete,
          ...(personalComplete ? {} : { missing: missingPersonal }),
        },
        {
          key: 'education',
          weight: 20,
          earned: hasEducation ? 20 : 0,
          complete: hasEducation,
          ...(hasEducation
            ? {}
            : { missing: ['Add at least 1 education entry with institution and start date'] }),
        },
        {
          key: 'experience',
          weight: 20,
          earned: experienceComplete ? 20 : 0,
          complete: experienceComplete,
          ...(isFresher ? { via: 'FRESHER' } : {}),
          ...(!experienceComplete
            ? {
                missing: [
                  experienceLevel === 'EXPERIENCED'
                    ? 'Add at least 1 experience entry'
                    : 'Select FRESHER or EXPERIENCED',
                ],
              }
            : {}),
        },
        {
          key: 'projects',
          weight: 15,
          earned: hasProject ? 15 : 0,
          complete: hasProject,
          ...(hasProject ? {} : { missing: ['Add at least 1 project with a title and description'] }),
        },
        {
          key: 'skills',
          weight: 15,
          earned: skillsEarned,
          complete: skillsComplete,
          ...(!skillsComplete
            ? {
                missing: [
                  `Add ${5 - skillCount} more skill${5 - skillCount === 1 ? '' : 's'}`,
                ],
              }
            : {}),
        },
        {
          key: 'resume',
          weight: 10,
          earned: 0,
          complete: false,
          missing: ['Upload a current resume whose file is READY and CLEAN'],
        },
        {
          key: 'photo',
          weight: 5,
          earned: 0,
          complete: false,
          missing: [
            profile.profile_photo_file_id
              ? 'Profile photo file must be READY and CLEAN'
              : 'Upload a profile photo whose file is READY and CLEAN',
          ],
        },
      ];

      const percentage = Math.floor(
        sections.reduce((total, section) => total + section.earned, 0),
      );
      const label =
        percentage >= 100
          ? 'COMPLETE'
          : percentage >= TALENT_SEARCH_THRESHOLD
            ? 'PLACEMENT_READY'
            : percentage >= APPLY_THRESHOLD
              ? 'READY_TO_APPLY'
              : 'INCOMPLETE';

      return {
        data: {
          percentage,
          label,
          thresholds: {
            apply: APPLY_THRESHOLD,
            talentSearch: TALENT_SEARCH_THRESHOLD,
          },
          sections,
        },
      };
    } catch (error) {
      console.error('Student profile completion error:', error);
      throw new InternalServerErrorException(
        'Unable to calculate student profile completion',
      );
    }
  }

  private hasText(value: unknown): boolean {
    return typeof value === 'string' && value.trim().length > 0;
  }
}
