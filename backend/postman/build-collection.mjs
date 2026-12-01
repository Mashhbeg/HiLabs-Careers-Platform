import { readFile, stat, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const directory = dirname(fileURLToPath(import.meta.url));
const onboardingCollectionPath = join(directory, 'HiLabs Careers - Flow Ready Onboarding.postman_collection.json');
const csvSizeBytes = (await stat(join(directory, 'sample-student-allowlist.csv'))).size;
const resumePdfContent = 'BT /F1 12 Tf 72 720 Td (HiLabs Careers sample resume) Tj ET\n';
const resumePdfObjects = [
  '<< /Type /Catalog /Pages 2 0 R >>',
  '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
  '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  `<< /Length ${Buffer.byteLength(resumePdfContent, 'ascii')} >>\nstream\n${resumePdfContent}endstream`,
];
let resumePdfText = '%PDF-1.4\n';
const resumePdfOffsets = [0];
for (const [index, object] of resumePdfObjects.entries()) {
  resumePdfOffsets.push(Buffer.byteLength(resumePdfText, 'ascii'));
  resumePdfText += `${index + 1} 0 obj\n${object}\nendobj\n`;
}
const resumePdfXrefOffset = Buffer.byteLength(resumePdfText, 'ascii');
resumePdfText += `xref\n0 ${resumePdfObjects.length + 1}\n0000000000 65535 f \n${resumePdfOffsets.slice(1).map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${resumePdfObjects.length + 1} /Root 1 0 R >>\nstartxref\n${resumePdfXrefOffset}\n%%EOF\n`;
await writeFile(join(directory, 'sample-resume.pdf'), resumePdfText, 'ascii');
const resumeSizeBytes = Buffer.byteLength(resumePdfText, 'ascii');
const json = (value) => JSON.stringify(value, null, 2);

const testEvent = (lines) => ({
  listen: 'test',
  script: { type: 'text/javascript', exec: lines },
});

const preRequestEvent = (lines) => ({
  listen: 'prerequest',
  script: { type: 'text/javascript', exec: lines },
});

const makeRequest = (
  name,
  method,
  path,
  { body, bodyRaw, bodyText, bodyFile, headers = [], auth, pre = [], tests = [] } = {},
) => {
  const request = {
    method,
    header: [
      ...(body || bodyRaw ? [{ key: 'Content-Type', value: 'application/json' }] : []),
      ...(path.includes('/dev/mailbox') ? [{ key: 'x-postman-mailbox-key', value: '{{postmanMailboxKey}}' }] : []),
      ...headers,
    ],
    url: path.startsWith('{{') ? path : `{{baseUrl}}${path}`,
  };
  if (body || bodyRaw) {
    request.body = {
      mode: 'raw',
      raw: bodyRaw ?? json(body),
      options: { raw: { language: 'json' } },
    };
  }
  if (bodyText !== undefined) {
    request.body = {
      mode: 'raw',
      raw: bodyText,
      options: { raw: { language: 'text' } },
    };
  }
  if (bodyFile) {
    request.body = {
      mode: 'file',
      file: { src: join(directory, 'sample-resume.pdf') },
    };
  }
  if (auth) request.auth = auth;

  const events = [];
  if (pre.length) events.push(preRequestEvent(pre));
  if (tests.length) events.push(testEvent(tests));
  return { name, request, ...(events.length ? { event: events } : {}) };
};

const noAuth = { type: 'noauth' };
const bearer = (tokenVariable = 'accessToken') => ({
  type: 'bearer',
  bearer: [{ key: 'token', value: `{{${tokenVariable}}}`, type: 'string' }],
});

const noContentTest = [
  "pm.test('returns 204 with no response body', () => {",
  '  pm.response.to.have.status(204);',
  "  pm.expect(pm.response.text()).to.eql('');",
  '});',
];

const collection = {
  info: {
    _postman_id: '9d3fa4d2-3ab7-4a4c-9f48-8d166ad7a4ab',
    name: 'HiLabs Careers - Flow Ready',
    description:
      'Flow-ready API collection. Start with 01 - Prepare allowlist, then continue through the folders in order. Local runs use DEV_MAILBOX=true and ClamAV. For a Render free-tier test deployment, configure FILE_SCAN_PROVIDER=cloudmersive and CLOUDMERSIVE_API_KEY. Also set POSTMAN_MAILBOX_ENABLED=true and DEV_MAILBOX=true, configure a private POSTMAN_MAILBOX_API_KEY of at least 32 characters, set POSTMAN_EMAIL_TEST_MODE=true and RESEND_TEST_RECIPIENT to your Gmail, and enter the key as postmanMailboxKey in this environment. Keep NODE_ENV=production. Use a test database and keep Postman cookies enabled for refresh/logout.',
    schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
  },
  auth: bearer(),
  event: [
    preRequestEvent([
      "const configuredBaseUrl = pm.environment.get('baseUrl') || pm.collectionVariables.get('baseUrl');",
      "if (!configuredBaseUrl) throw new Error('Set baseUrl in the selected Postman environment.');",
      "pm.environment.set('baseUrl', configuredBaseUrl.replace(/\\/+$/, ''));",
    ]),
  ],
  variable: [
    { key: 'baseUrl', value: 'http://localhost:3000' },
    { key: 'testEmail', value: '' },
    { key: 'testPassword', value: 'PostmanStudent!234' },
    { key: 'verificationToken', value: '' },
    { key: 'accessToken', value: '' },
    { key: 'studentId', value: '' },
    { key: 'profileEtag', value: '' },
    { key: 'educationId', value: '' },
    { key: 'experienceId', value: '' },
    { key: 'projectId', value: '' },
    { key: 'skillId', value: '' },
    { key: 'skillIds', value: '[]' },
    { key: 'skillsEtag', value: '' },
    { key: 'skillsPayload', value: '' },
    { key: 'hrAccessToken', value: '' },
    { key: 'adminSkillName', value: '' },
    { key: 'certificationId', value: '' },
    { key: 'completionBeforeCertifications', value: '' },
    { key: 'resumeFilename', value: 'sample-resume.pdf' },
    { key: 'resumeContentType', value: 'application/pdf' },
    { key: 'resumeSizeBytes', value: String(resumeSizeBytes) },
    { key: 'fileId', value: '' },
    { key: 'uploadUrl', value: '' },
    { key: 'resumeId', value: '' },
    { key: 'downloadUrl', value: '' },
    { key: 'resumeUploadIdempotencyKey', value: '' },
    { key: 'resumeUploadSucceeded', value: 'false' },
    { key: 'resumeScanClean', value: 'false' },
    { key: 'resumeScanPollCount', value: '0' },
    { key: 'resumeListed', value: 'false' },
    { key: 'resumeCurrent', value: 'false' },
    { key: 'onboardingEmail', value: 'postman.student3@example.test' },
    { key: 'revocationEmail', value: 'postman.revoke1@example.test' },
    { key: 'registrationToken', value: '' },
    { key: 'firstName', value: 'Postman' },
    { key: 'lastName', value: 'Student' },
    { key: 'programCode', value: 'POSTMAN-TEST' },
    { key: 'programId', value: '' },
    { key: 'allowlistFileId', value: '' },
    { key: 'allowlistSizeBytes', value: String(csvSizeBytes) },
    { key: 'allowlistUploadUrl', value: '' },
    { key: 'allowlistUploadIdempotencyKey', value: '' },
    { key: 'allowlistImportId', value: '' },
    { key: 'allowlistImportIdempotencyKey', value: '' },
    { key: 'allowlistImportStatus', value: '' },
    { key: 'allowlistEntryId', value: '' },
    { key: 'revocationEntryId', value: '' },
    { key: 'allowlistUploadSucceeded', value: 'false' },
    { key: 'allowlistScanClean', value: 'false' },
    { key: 'registrationPreviewValid', value: 'false' },
  ],
  item: [
    {
      name: '01 - Authentication (run in order)',
      description: 'Requires a student account created by the Student Onboarding folder. Set onboardingEmail and testPassword in the selected environment.',
      item: [
        makeRequest('1. Login and save access token', 'POST', '/api/v1/auth/login', {
          auth: noAuth,
          body: { email: '{{onboardingEmail}}', password: '{{testPassword}}' },
          tests: [
            'const body = pm.response.json();',
            "pm.test('login returns 201', () => pm.response.to.have.status(201));",
            "pm.test('login returns accessToken', () => pm.expect(body.accessToken).to.be.a('string'));",
            "if (body.accessToken) pm.environment.set('accessToken', body.accessToken);",
            "if (body.user?.id) pm.environment.set('studentId', body.user.id);",
          ],
        }),
        makeRequest('2. Rotate refresh token and save new access token', 'POST', '/api/v1/auth/refresh', {
          auth: noAuth,
          tests: [
            "pm.test('refresh returns 201', () => pm.response.to.have.status(201));",
            'const body = pm.response.json();',
            "pm.test('refresh returns accessToken', () => pm.expect(body.accessToken).to.be.a('string'));",
            "if (body.accessToken) pm.environment.set('accessToken', body.accessToken);",
          ],
        }),
        makeRequest('3. Verify bearer authentication', 'GET', '/api/v1/test/protected', {
          tests: [
            "pm.test('protected route returns 200', () => pm.response.to.have.status(200));",
            "pm.test('protected route identifies the student', () => pm.expect(pm.response.json().user.role).to.eql('STUDENT'));",
          ],
        }),
        makeRequest('4. Verify student role authorization', 'GET', '/api/v1/test/student-only', {
          tests: [
            "pm.test('student-only route returns 200', () => pm.response.to.have.status(200));",
            "pm.test('student-only route identifies the student', () => pm.expect(pm.response.json().user.role).to.eql('STUDENT'));",
          ],
        }),
      ],
    },
    {
      name: '02 - Student Profile (run in order)',
      event: [
        preRequestEvent([
          "if (!pm.environment.get('accessToken')) throw new Error('Run the Authentication folder first.');",
        ]),
      ],
      item: [
        makeRequest('1. Read initial student profile', 'GET', '/api/v1/students/me/profile', {
          tests: [
            "pm.test('profile read returns 200', () => pm.response.to.have.status(200));",
            "const etag = pm.response.headers.get('ETag'); if (etag) pm.environment.set('profileEtag', etag);",
            "pm.test('student profile includes allowlist enrollment data', () => { const d = pm.response.json().data; pm.expect(d.learner_type).to.be.a('string'); });",
          ],
        }),
        makeRequest('2. Read profile and save ETag', 'GET', '/api/v1/students/me/profile', {
          tests: [
            "pm.test('profile read returns 200', () => pm.response.to.have.status(200));",
            "const etag = pm.response.headers.get('ETag');",
            "pm.test('profile response includes ETag', () => pm.expect(etag).to.be.a('string').and.not.empty);",
            "pm.test('profile includes totalExperienceMonths', () => pm.expect(pm.response.json().data.totalExperienceMonths).to.be.a('number'));",
            "if (etag) pm.environment.set('profileEtag', etag);",
          ],
        }),
        makeRequest('3. Update profile with If-Match', 'PATCH', '/api/v1/students/me/profile', {
          headers: [{ key: 'If-Match', value: '{{profileEtag}}' }],
          body: {
            firstName: 'Postman',
            lastName: 'Student',
            headline: 'Updated by Postman',
            bio: 'Profile PATCH test passed.',
            experienceLevel: 'EXPERIENCED',
          },
          pre: [
            "if (!pm.environment.get('profileEtag')) throw new Error('Run Read profile first to capture ETag.');",
          ],
          tests: [
            "pm.test('profile update returns 200', () => pm.response.to.have.status(200));",
            "const etag = pm.response.headers.get('ETag');",
            "if (etag) pm.environment.set('profileEtag', etag);",
          ],
        }),
        makeRequest('4. Read weighted profile completion', 'GET', '/api/v1/students/me/profile/completion', {
          tests: [
            "pm.test('completion returns 200', () => pm.response.to.have.status(200));",
            "pm.test('completion contains percentage and sections', () => { const data = pm.response.json().data; pm.expect(data.percentage).to.be.a('number'); pm.expect(data.sections).to.be.an('array'); });",
          ],
        }),
      ],
    },
    {
      name: '03 - Student Education (run in order)',
      event: [
        preRequestEvent([
          "if (!pm.environment.get('accessToken')) throw new Error('Run the Authentication folder first.');",
        ]),
      ],
      item: [
        makeRequest('1. List my education records', 'GET', '/api/v1/students/me/educations?limit=20', {
          tests: [
            "pm.test('education list returns 200', () => pm.response.to.have.status(200));",
            "pm.test('education list returns data and pagination metadata', () => { const body = pm.response.json(); pm.expect(body.data).to.be.an('array'); pm.expect(body.meta.nextCursor === null || typeof body.meta.nextCursor === 'string').to.eql(true); });",
          ],
        }),
        makeRequest('2. Create education and save educationId', 'POST', '/api/v1/students/me/educations', {
          body: {
            institution: 'Example University',
            degree: "Bachelor's",
            fieldOfStudy: 'Computer Science',
            startDate: '2023-09-01',
            endDate: null,
            grade: 'A',
          },
          tests: [
            "pm.test('education create returns 201', () => pm.response.to.have.status(201));",
            'const body = pm.response.json();',
            'const id = body?.data?.id ?? body?.data?.educationId ?? body?.educationId;',
            "pm.test('create response includes education id', () => pm.expect(id).to.be.a('string').and.not.empty);",
            "if (id) pm.environment.set('educationId', id);",
          ],
        }),
        makeRequest('3. Update education', 'PATCH', '/api/v1/students/me/educations/{{educationId}}', {
          body: { fieldOfStudy: 'Software Engineering' },
          pre: [
            "if (!pm.environment.get('educationId')) throw new Error('Run Create education first.');",
          ],
          tests: [
            "pm.test('education update returns 200', () => pm.response.to.have.status(200));",
            "pm.test('education field is updated', () => pm.expect(pm.response.json().data.fieldOfStudy).to.eql('Software Engineering'));",
          ],
        }),
        makeRequest('4. Delete education', 'DELETE', '/api/v1/students/me/educations/{{educationId}}', {
          pre: [
            "if (!pm.environment.get('educationId')) throw new Error('Run Create education first.');",
          ],
          tests: [
            ...noContentTest,
            "pm.environment.unset('educationId');",
          ],
        }),
      ],
    },
    {
      name: '04 - Student Experience (run in order)',
      event: [
        preRequestEvent([
          "if (!pm.environment.get('accessToken')) throw new Error('Run the Authentication folder first.');",
        ]),
      ],
      item: [
        makeRequest('1. List my experience records', 'GET', '/api/v1/students/me/experiences?limit=20', {
          tests: [
            "pm.test('experience list returns 200', () => pm.response.to.have.status(200));",
            "pm.test('experience list returns data and pagination metadata', () => { const body = pm.response.json(); pm.expect(body.data).to.be.an('array'); pm.expect(body.meta.nextCursor === null || typeof body.meta.nextCursor === 'string').to.eql(true); });",
          ],
        }),
        makeRequest('2. Create experience and save experienceId', 'POST', '/api/v1/students/me/experiences', {
          body: {
            companyName: 'Example Company',
            jobTitle: 'Software Engineer',
            employmentType: 'FULL_TIME',
            location: 'Remote',
            startDate: '2023-09-01',
            endDate: '2024-08-31',
            isCurrent: false,
            description: 'Postman experience API test record.',
          },
          tests: [
            "pm.test('experience create returns 201', () => pm.response.to.have.status(201));",
            'const body = pm.response.json();',
            'const id = body?.data?.id ?? body?.data?.experienceId ?? body?.experienceId;',
            "pm.test('create response includes experience id', () => pm.expect(id).to.be.a('string').and.not.empty);",
            "if (id) pm.environment.set('experienceId', id);",
          ],
        }),
        makeRequest('3. Update experience', 'PATCH', '/api/v1/students/me/experiences/{{experienceId}}', {
          body: { description: 'Updated by Postman collection.' },
          pre: [
            "if (!pm.environment.get('experienceId')) throw new Error('Run Create experience first.');",
          ],
          tests: [
            "pm.test('experience update returns 200', () => pm.response.to.have.status(200));",
            "pm.test('experience description is updated', () => pm.expect(pm.response.json().data.description).to.eql('Updated by Postman collection.'));",
          ],
        }),
        makeRequest('4. Verify experience profile-completion credit', 'GET', '/api/v1/students/me/profile/completion', {
          tests: [
            "pm.test('completion after experience returns 200', () => pm.response.to.have.status(200));",
            "pm.test('experience section earns full credit', () => { const section = pm.response.json().data.sections.find(item => item.key === 'experience'); pm.expect(section.complete).to.eql(true); pm.expect(section.earned).to.eql(20); });",
          ],
        }),
        makeRequest('5. Delete experience', 'DELETE', '/api/v1/students/me/experiences/{{experienceId}}', {
          pre: [
            "if (!pm.environment.get('experienceId')) throw new Error('Run Create experience first.');",
          ],
          tests: [
            ...noContentTest,
            "pm.environment.unset('experienceId');",
          ],
        }),
      ],
    },
    {
      name: '05 - Student Projects (run in order)',
      event: [
        preRequestEvent(["if (!pm.environment.get('accessToken')) throw new Error('Run the Authentication folder first.');"]),
      ],
      item: [
        makeRequest('1. List my projects', 'GET', '/api/v1/students/me/projects?limit=20', {
          tests: [
            "pm.test('project list returns 200', () => pm.response.to.have.status(200));",
            "pm.test('project list returns data and pagination metadata', () => { const body = pm.response.json(); pm.expect(body.data).to.be.an('array'); pm.expect(body.meta.nextCursor === null || typeof body.meta.nextCursor === 'string').to.eql(true); });",
          ],
        }),
        makeRequest('2. Create project and save projectId', 'POST', '/api/v1/students/me/projects', {
          body: { title: 'Postman portfolio project', description: 'A test project created by the HiLabs Careers Postman collection.', projectUrl: 'https://example.test/project', repositoryUrl: 'https://example.test/repository', startDate: '2024-01-01', endDate: '2024-06-30' },
          tests: [
            "pm.test('project create returns 201', () => pm.response.to.have.status(201));",
            'const body = pm.response.json();',
            'const id = body?.data?.id ?? body?.data?.projectId ?? body?.projectId;',
            "pm.test('create response includes project id', () => pm.expect(id).to.be.a('string').and.not.empty);",
            "if (id) pm.environment.set('projectId', id);",
          ],
        }),
        makeRequest('3. Update project', 'PATCH', '/api/v1/students/me/projects/{{projectId}}', {
          body: { description: 'Updated by the Postman collection.' },
          pre: ["if (!pm.environment.get('projectId')) throw new Error('Run Create project first.');"],
          tests: ["pm.test('project update returns 200', () => pm.response.to.have.status(200));", "pm.test('project description is updated', () => pm.expect(pm.response.json().data.description).to.eql('Updated by the Postman collection.'));"],
        }),
        makeRequest('4. Verify project profile-completion credit', 'GET', '/api/v1/students/me/profile/completion', {
          tests: ["pm.test('completion after project returns 200', () => pm.response.to.have.status(200));", "pm.test('project section earns full credit', () => { const section = pm.response.json().data.sections.find(item => item.key === 'projects'); pm.expect(section.complete).to.eql(true); pm.expect(section.earned).to.eql(15); });"],
        }),
        makeRequest('5. Delete project', 'DELETE', '/api/v1/students/me/projects/{{projectId}}', {
          pre: ["if (!pm.environment.get('projectId')) throw new Error('Run Create project first.');"],
          tests: [...noContentTest, "pm.environment.unset('projectId');"],
        }),
      ],
    },
    {
      name: '06 - Student Skills (run in order)',
      event: [preRequestEvent(["if (!pm.environment.get('accessToken')) throw new Error('Run the Authentication folder first.');"])],
      item: [
        makeRequest('1. List skill catalog and save first skill ID', 'GET', '/api/v1/skills', {
          tests: [
            "pm.test('skill catalog returns 200', () => pm.response.to.have.status(200));",
            "const skills = pm.response.json().data;",
            "pm.test('catalog returns a data array', () => pm.expect(skills).to.be.an('array'));",
            "const ids = skills.slice(0, 5).map(skill => skill.id); pm.environment.set('skillIds', JSON.stringify(ids));",
            "if (skills.length) pm.environment.set('skillId', skills[0].id); else { pm.environment.unset('skillId'); console.warn('Skill catalog is empty; PUT will test replacing with an empty list. Add skills through an HR account to test selected skills.'); }",
          ],
        }),
        makeRequest('2. Read my skills and save ETag', 'GET', '/api/v1/students/me/skills', {
          tests: [
            "pm.test('student skills returns 200', () => pm.response.to.have.status(200));",
            "const etag = pm.response.headers.get('ETag');",
            "pm.test('student skills includes ETag', () => pm.expect(etag).to.be.a('string').and.not.empty);",
            "pm.test('student skills returns data array', () => pm.expect(pm.response.json().data).to.be.an('array'));",
            "if (etag) pm.environment.set('skillsEtag', etag);",
          ],
        }),
        makeRequest('3. Replace my skills with If-Match', 'PUT', '/api/v1/students/me/skills', {
          headers: [{ key: 'If-Match', value: '{{skillsEtag}}' }],
          bodyRaw: '{{skillsPayload}}',
          pre: [
            "if (!pm.environment.get('skillsEtag')) throw new Error('Run Read my skills first to capture ETag.');",
            "const ids = JSON.parse(pm.environment.get('skillIds') || '[]'); pm.environment.set('skillsPayload', JSON.stringify({ skillIds: ids }));",
          ],
          tests: [
            "pm.test('replace skills returns 200', () => pm.response.to.have.status(200));",
            "const body = pm.response.json(); const etag = pm.response.headers.get('ETag');",
            "pm.test('replace response returns skills array', () => pm.expect(body.data).to.be.an('array'));",
            "pm.test('replace response includes new ETag', () => pm.expect(etag).to.be.a('string').and.not.empty);",
            "if (etag) pm.environment.set('skillsEtag', etag);",
          ],
        }),
        makeRequest('4. Verify skills and profile completion credit', 'GET', '/api/v1/students/me/profile/completion', {
          tests: [
            "pm.test('completion after skills update returns 200', () => pm.response.to.have.status(200));",
            "const section = pm.response.json().data.sections.find(item => item.key === 'skills'); const count = Math.min(JSON.parse(pm.environment.get('skillIds') || '[]').length, 5); const expected = count * 3;",
            "pm.test('skills section reflects saved skills', () => { pm.expect(section.earned).to.eql(expected); pm.expect(section.complete).to.eql(count === 5); });",
          ],
        }),
      ],
    },
    {
      name: '07 - Student Certifications (run in order)',
      event: [preRequestEvent(["if (!pm.environment.get('accessToken')) throw new Error('Run the Authentication folder first.');"])],
      item: [
        makeRequest('1. List my certifications', 'GET', '/api/v1/students/me/certifications?limit=20', {
          tests: [
            "pm.test('certification list returns 200', () => pm.response.to.have.status(200));",
            "pm.test('certification list returns data and pagination metadata', () => { const body = pm.response.json(); pm.expect(body.data).to.be.an('array'); pm.expect(body.meta.nextCursor === null || typeof body.meta.nextCursor === 'string').to.eql(true); });",
          ],
        }),
        makeRequest('2. Save profile completion before certifications', 'GET', '/api/v1/students/me/profile/completion', {
          tests: [
            "pm.test('completion baseline returns 200', () => pm.response.to.have.status(200));",
            "pm.environment.set('completionBeforeCertifications', String(pm.response.json().data.percentage));",
          ],
        }),
        makeRequest('3. Create certification and save certificationId', 'POST', '/api/v1/students/me/certifications', {
          body: {
            name: 'Postman API Fundamentals',
            issuingOrganization: 'Example Learning',
            issueDate: '2025-05-10',
            expirationDate: '2027-05-10',
            credentialId: 'POSTMAN-CERT-001',
            credentialUrl: 'https://example.test/certificates/postman-001',
          },
          tests: [
            "pm.test('certification create returns 201', () => pm.response.to.have.status(201));",
            'const body = pm.response.json();',
            'const id = body?.data?.id ?? body?.data?.certificationId ?? body?.certificationId;',
            "pm.test('create response includes certification id', () => pm.expect(id).to.be.a('string').and.not.empty);",
            "if (id) pm.environment.set('certificationId', id);",
          ],
        }),
        makeRequest('4. Update certification', 'PATCH', '/api/v1/students/me/certifications/{{certificationId}}', {
          body: { credentialId: 'POSTMAN-CERT-UPDATED' },
          pre: ["if (!pm.environment.get('certificationId')) throw new Error('Run Create certification first.');"],
          tests: [
            "pm.test('certification update returns 200', () => pm.response.to.have.status(200));",
            "pm.test('certification field is updated', () => pm.expect(pm.response.json().data.credentialId).to.eql('POSTMAN-CERT-UPDATED'));",
          ],
        }),
        makeRequest('5. Verify certifications do not change profile completion', 'GET', '/api/v1/students/me/profile/completion', {
          tests: [
            "pm.test('completion after certification returns 200', () => pm.response.to.have.status(200));",
            "pm.test('certification does not affect completion score', () => pm.expect(String(pm.response.json().data.percentage)).to.eql(pm.environment.get('completionBeforeCertifications')));",
          ],
        }),
        makeRequest('6. Delete certification', 'DELETE', '/api/v1/students/me/certifications/{{certificationId}}', {
          pre: ["if (!pm.environment.get('certificationId')) throw new Error('Run Create certification first.');"],
          tests: [...noContentTest, "pm.environment.unset('certificationId');"],
        }),
      ],
    },
    {
      name: '08 - Admin Skills (requires PORTAL_HR token)',
      item: [
        makeRequest('0. Login HR for admin skills', 'POST', '/api/v1/auth/login', {
          auth: noAuth,
          body: { email: '{{hrEmail}}', password: '{{hrLoginPassword}}' },
          tests: [
            "pm.test('HR login returns 201', () => pm.response.to.have.status(201));",
            'const body = pm.response.json();',
            "pm.test('HR login returns a PORTAL_HR token', () => { pm.expect(body.accessToken).to.be.a('string').and.not.empty; pm.expect(body.user?.role).to.eql('PORTAL_HR'); });",
            "if (body.accessToken) pm.environment.set('hrAccessToken', body.accessToken);",
            "pm.test('HR token is saved for the admin request', () => pm.expect(pm.environment.get('hrAccessToken')).to.eql(body.accessToken));",
          ],
        }),
        makeRequest('Create a catalog skill', 'POST', '/api/v1/admin/skills', {
          auth: { type: 'bearer', bearer: [{ key: 'token', value: '{{hrAccessToken}}', type: 'string' }] },
          body: { name: '{{adminSkillName}}' },
          pre: [
            "if (!pm.environment.get('hrAccessToken')) { console.warn('Skipped: set hrAccessToken to a PORTAL_HR access token to run this request.'); pm.execution.skipRequest(); } pm.environment.set('adminSkillName', `Postman Test Skill ${pm.variables.replaceIn('{{$guid}}')}`);",
          ],
          tests: [
            "pm.test('admin creates catalog skill', () => pm.response.to.have.status(201));",
            "pm.test('created skill has id and name', () => { const data = pm.response.json().data; pm.expect(data.id).to.be.a('string'); pm.expect(data.name).to.eql(pm.environment.get('adminSkillName')); });",
          ],
        }),
      ],
    },
    {
      name: '09 - Invalid Requests',
      item: [
        makeRequest('Reject registration with short password', 'POST', '/api/v1/student-registrations/complete', {
          auth: noAuth,
          body: { token: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', password: 'short', firstName: 'Test', lastName: 'Student' },
          tests: ["pm.test('invalid registration password returns 422', () => pm.response.to.have.status(422));"],
        }),
        makeRequest('Reject login with wrong password', 'POST', '/api/v1/auth/login', {
          auth: noAuth,
          body: { email: '{{testEmail}}', password: 'WrongPassword!234' },
          tests: ["pm.test('invalid login returns 401', () => pm.response.to.have.status(401));"],
        }),
        makeRequest('Reject profile PATCH without If-Match', 'PATCH', '/api/v1/students/me/profile', {
          headers: [],
          body: { headline: 'Missing precondition test' },
          tests: ["pm.test('missing If-Match returns 400', () => pm.response.to.have.status(400));"],
        }),
        makeRequest('Reject unknown profile field', 'PATCH', '/api/v1/students/me/profile', {
          headers: [{ key: 'If-Match', value: '{{profileEtag}}' }],
          body: { experienceYears: 2 },
          tests: ["pm.test('unknown profile field returns 422', () => pm.response.to.have.status(422));"],
        }),
        makeRequest('Reject education without required fields', 'POST', '/api/v1/students/me/educations', {
          body: { institution: 'Example University' },
          tests: ["pm.test('missing education startDate returns 422', () => pm.response.to.have.status(422));"],
        }),
        makeRequest('Reject education with end date before start date', 'POST', '/api/v1/students/me/educations', {
          body: {
            institution: 'Example University',
            startDate: '2024-09-01',
            endDate: '2024-08-31',
          },
          tests: ["pm.test('invalid education date range returns 422', () => pm.response.to.have.status(422));"],
        }),
        makeRequest('Reject unknown education field', 'PATCH', '/api/v1/students/me/educations/00000000-0000-4000-8000-000000000000', {
          body: { schoolName: 'Unknown property' },
          tests: ["pm.test('unknown education field returns 422', () => pm.response.to.have.status(422));"],
        }),
        makeRequest('Hide missing or unowned education ID', 'PATCH', '/api/v1/students/me/educations/00000000-0000-4000-8000-000000000000', {
          body: { degree: 'Must not update' },
          tests: ["pm.test('missing or unowned education returns 404', () => pm.response.to.have.status(404));"],
        }),
        makeRequest('Reject experience without required fields', 'POST', '/api/v1/students/me/experiences', {
          body: { companyName: 'Example Company' },
          tests: ["pm.test('missing experience fields return 422', () => pm.response.to.have.status(422));"],
        }),
        makeRequest('Reject current experience with an end date', 'POST', '/api/v1/students/me/experiences', {
          body: {
            companyName: 'Example Company',
            jobTitle: 'Software Engineer',
            employmentType: 'FULL_TIME',
            startDate: '2023-09-01',
            endDate: '2024-08-31',
            isCurrent: true,
          },
          tests: ["pm.test('current experience with endDate returns 422', () => pm.response.to.have.status(422));"],
        }),
        makeRequest('Reject unknown experience field', 'PATCH', '/api/v1/students/me/experiences/00000000-0000-4000-8000-000000000000', {
          body: { roleName: 'Unknown property' },
          tests: ["pm.test('unknown experience field returns 422', () => pm.response.to.have.status(422));"],
        }),
        makeRequest('Hide missing or unowned experience ID', 'PATCH', '/api/v1/students/me/experiences/00000000-0000-4000-8000-000000000000', {
          body: { description: 'Must not update' },
          tests: ["pm.test('missing or unowned experience returns 404', () => pm.response.to.have.status(404));"],
        }),
        makeRequest('Reject project without required fields', 'POST', '/api/v1/students/me/projects', {
          body: { title: 'Missing description' },
          tests: ["pm.test('missing project description returns 422', () => pm.response.to.have.status(422));"],
        }),
        makeRequest('Reject unknown project field', 'PATCH', '/api/v1/students/me/projects/00000000-0000-4000-8000-000000000000', {
          body: { demoLink: 'https://example.test' },
          tests: ["pm.test('unknown project field returns 422', () => pm.response.to.have.status(422));"],
        }),
        makeRequest('Hide missing or unowned project ID', 'PATCH', '/api/v1/students/me/projects/00000000-0000-4000-8000-000000000000', {
          body: { title: 'Must not update' },
          tests: ["pm.test('missing or unowned project returns 404', () => pm.response.to.have.status(404));"],
        }),
        makeRequest('Reject student skills PUT without If-Match', 'PUT', '/api/v1/students/me/skills', {
          body: { skillIds: [] },
          tests: ["pm.test('missing skills If-Match returns 428', () => pm.response.to.have.status(428));"],
        }),
        makeRequest('Reject student skills PUT with stale ETag', 'PUT', '/api/v1/students/me/skills', {
          headers: [{ key: 'If-Match', value: '"stale-etag"' }],
          body: { skillIds: [] },
          tests: ["pm.test('stale skills ETag returns 412', () => pm.response.to.have.status(412));"],
        }),
        makeRequest('Reject unknown skill ID', 'PUT', '/api/v1/students/me/skills', {
          headers: [{ key: 'If-Match', value: '{{skillsEtag}}' }],
          body: { skillIds: ['00000000-0000-4000-8000-000000000000'] },
          tests: ["pm.test('unknown skill ID returns 422', () => pm.response.to.have.status(422));"],
        }),
        makeRequest('Reject unknown student skills field', 'PUT', '/api/v1/students/me/skills', {
          headers: [{ key: 'If-Match', value: '{{skillsEtag}}' }],
          body: { skillIds: [], unexpected: true },
          tests: ["pm.test('unknown skills field returns 422', () => pm.response.to.have.status(422));"],
        }),
        makeRequest('Reject certification without required fields', 'POST', '/api/v1/students/me/certifications', {
          body: { name: 'Incomplete certification' },
          tests: ["pm.test('missing certification fields returns 422', () => pm.response.to.have.status(422));"],
        }),
        makeRequest('Reject certification expiration before issue date', 'POST', '/api/v1/students/me/certifications', {
          body: {
            name: 'Invalid date certification',
            issuingOrganization: 'Example Learning',
            issueDate: '2025-06-01',
            expirationDate: '2025-05-31',
          },
          tests: ["pm.test('invalid certification date range returns 422', () => pm.response.to.have.status(422));"],
        }),
        makeRequest('Reject unknown certification field', 'POST', '/api/v1/students/me/certifications', {
          body: {
            name: 'Unknown field certification',
            issuingOrganization: 'Example Learning',
            issueDate: '2025-05-10',
            certificateUrl: 'https://example.test',
          },
          tests: ["pm.test('unknown certification field returns 422', () => pm.response.to.have.status(422));"],
        }),
        makeRequest('Hide missing or unowned certification ID', 'PATCH', '/api/v1/students/me/certifications/00000000-0000-4000-8000-000000000000', {
          body: { name: 'Must not update' },
          tests: ["pm.test('missing or unowned certification returns 404', () => pm.response.to.have.status(404));"],
        }),
        makeRequest('Hide missing or unowned certification delete ID', 'DELETE', '/api/v1/students/me/certifications/00000000-0000-4000-8000-000000000000', {
          tests: ["pm.test('missing or unowned certification delete returns 404', () => pm.response.to.have.status(404));"],
        }),
        makeRequest('Reject protected request without a token', 'GET', '/api/v1/students/me/educations', {
          auth: noAuth,
          tests: [
            "pm.test('missing bearer token returns 401', () => pm.response.to.have.status(401));",
          ],
        }),
      ],
    },
    {
      name: '10 - Files and Resume (run requests in order; sample PDF included)',
      item: [
        makeRequest('1. Create resume upload URL', 'POST', '/api/v1/files/uploads', {
          headers: [{ key: 'Idempotency-Key', value: '{{resumeUploadIdempotencyKey}}' }],
          pre: [
            "['fileId','uploadUrl','resumeId','downloadUrl'].forEach((key) => pm.environment.unset(key)); pm.environment.set('resumeUploadSucceeded','false'); pm.environment.set('resumeScanClean','false'); pm.environment.set('resumeListed','false'); pm.environment.set('resumeCurrent','false'); pm.environment.set('resumeScanPollCount','0'); pm.environment.set('resumeUploadIdempotencyKey', `resume-upload-${pm.variables.replaceIn('{{$guid}}')}`);",
            `const size = Number(pm.environment.get('resumeSizeBytes')); if (!Number.isSafeInteger(size) || size !== ${resumeSizeBytes} || size > 10485760) throw new Error('Use the included sample-resume.pdf and its exact ${resumeSizeBytes}-byte size.');`,
          ],
          bodyRaw: '{\n  "purpose": "RESUME",\n  "filename": "{{resumeFilename}}",\n  "contentType": "{{resumeContentType}}",\n  "sizeBytes": {{resumeSizeBytes}}\n}',
          tests: [
            "pm.test('upload URL returns 201', () => pm.response.to.have.status(201));",
            'const data = pm.response.json().data;',
            "pm.test('response includes file ID and signed URL', () => { pm.expect(data.fileId).to.be.a('string'); pm.expect(data.uploadUrl).to.match(/^https:\\/\\//); });",
            "pm.environment.set('fileId', data.fileId);",
            "pm.environment.set('uploadUrl', data.uploadUrl);",
          ],
        }),
        makeRequest('2. Upload the included sample-resume.pdf to R2', 'PUT', '{{uploadUrl}}', {
          bodyText: resumePdfText,
          headers: [{ key: 'Content-Type', value: '{{resumeContentType}}' }],
          auth: noAuth,
          pre: ["if (!pm.environment.get('uploadUrl') || !pm.environment.get('fileId')) { console.warn('Skipped: create a fresh resume upload URL first.'); pm.execution.skipRequest(); }"],
          tests: [
            "const uploaded = [200,204].includes(pm.response.code); pm.environment.set('resumeUploadSucceeded',String(uploaded)); pm.test('R2 accepts the included sample PDF', () => pm.expect(uploaded).to.eql(true));",
          ],
        }),
        makeRequest('3. Complete upload and queue virus scan', 'POST', '/api/v1/files/{{fileId}}/complete', {
          pre: [`if (pm.environment.get('resumeUploadSucceeded') !== 'true') { console.warn('Skipped: upload the included ${resumeSizeBytes}-byte PDF successfully first.'); pm.execution.skipRequest(); }`],
          tests: [
            "const accepted = pm.response.code === 202; pm.test('upload completion returns 202', () => pm.expect(accepted).to.eql(true));",
            "if (accepted) { pm.environment.set('resumeScanClean','false'); pm.environment.set('resumeScanPollCount','0'); pm.test('scan is queued', () => pm.expect(pm.response.json().data.virusScanStatus).to.eql('PENDING')); }",
          ],
        }),
        makeRequest('4. Check file scan status (auto-poll until READY and CLEAN)', 'GET', '/api/v1/files/{{fileId}}', {
          pre: ["if (!pm.environment.get('fileId') || pm.environment.get('resumeUploadSucceeded') !== 'true') pm.execution.skipRequest();"],
          tests: [
            "pm.test('file status is readable', () => pm.response.to.have.status(200));",
            "const d = pm.response.json().data; const clean = d.status === 'READY' && d.virusScanStatus === 'CLEAN';",
            "pm.test('file scan completes cleanly', () => { pm.expect(['PENDING','READY']).to.include(d.status); pm.expect(['PENDING','CLEAN']).to.include(d.virusScanStatus); if (d.status === 'READY') pm.expect(d.virusScanStatus).to.eql('CLEAN'); });",
            "if (clean) { pm.environment.set('resumeScanClean','true'); pm.environment.set('resumeScanPollCount','0'); } else if (d.status === 'PENDING' && d.virusScanStatus === 'PENDING') { const n=Number(pm.environment.get('resumeScanPollCount')||'0')+1; pm.environment.set('resumeScanPollCount',String(n)); if(n<30) { await new Promise(resolve => setTimeout(resolve,750)); pm.execution.setNextRequest(pm.info.requestName); } else pm.test('resume scan completes within 30 polls',()=>pm.expect(clean).to.eql(true)); }",
          ],
        }),
        makeRequest('5. Attach scanned file to my resumes', 'POST', '/api/v1/students/me/resumes', {
          headers: [{ key: 'Idempotency-Key', value: 'postman-resume-{{fileId}}' }],
          pre: ["if (pm.environment.get('resumeScanClean') !== 'true') { console.warn('Skipped: attach only a READY/CLEAN file.'); pm.execution.skipRequest(); }"],
          body: { fileId: '{{fileId}}' },
          tests: [
            "pm.test('resume is created', () => pm.response.to.have.status(201));",
            'const d = pm.response.json().data;',
            "pm.environment.set('resumeId', d.id);",
            "pm.environment.set('resumeListed','false'); pm.environment.set('resumeCurrent','false');",
          ],
        }),
        makeRequest('6. List my resumes', 'GET', '/api/v1/students/me/resumes?limit=20', {
          pre: ["if (!pm.environment.get('resumeId')) pm.execution.skipRequest();"],
          tests: [
            "pm.test('resume list returns 200', () => pm.response.to.have.status(200));",
            "const found=pm.response.code===200 && pm.response.json().data.some((r)=>r.id===pm.environment.get('resumeId')); pm.environment.set('resumeListed',String(found)); pm.test('created resume appears in list',()=>pm.expect(found).to.eql(true));",
          ],
        }),
        makeRequest('7. Set this resume as current', 'PUT', '/api/v1/students/me/resumes/{{resumeId}}/current', {
          pre: ["if (pm.environment.get('resumeListed') !== 'true') pm.execution.skipRequest();"],
          tests: ["const current=pm.response.code===200 && pm.response.json().data.isCurrent===true; pm.environment.set('resumeCurrent',String(current)); pm.test('resume becomes current',()=>pm.expect(current).to.eql(true));"],
        }),
        makeRequest('8. Get download URL for the clean file', 'GET', '/api/v1/files/{{fileId}}/download', {
          pre: ["if (pm.environment.get('resumeCurrent') !== 'true') pm.execution.skipRequest();"],
          tests: [
            "pm.test('download URL returns 200', () => pm.response.to.have.status(200));",
            "pm.environment.set('downloadUrl', pm.response.json().data.url);",
          ],
        }),
        makeRequest('9. Reject deleting the current resume', 'DELETE', '/api/v1/students/me/resumes/{{resumeId}}', {
          pre: ["if (pm.environment.get('resumeCurrent') !== 'true') pm.execution.skipRequest();"],
          tests: [
            "pm.test('current resume deletion is blocked', () => pm.response.to.have.status(409));",
            "pm.test('error code is RESUME_IN_USE', () => pm.expect(pm.response.json().code).to.eql('RESUME_IN_USE'));",
          ],
        }),
      ],
    },
    {
      name: '11 - Logout',
      item: [
        makeRequest('Logout and clear refresh cookie', 'POST', '/api/v1/auth/logout', {
          auth: noAuth,
          tests: [
            "pm.test('logout returns 201', () => pm.response.to.have.status(201));",
            "pm.test('logout confirms session end', () => pm.expect(pm.response.json().message).to.eql('Logged out successfully'));",
          ],
        }),
      ],
    },
  ],
};

const onboardingCollection = JSON.parse(await readFile(onboardingCollectionPath, 'utf8'));
collection.item.unshift(...onboardingCollection.item);
const revocationFolderIndex = collection.item.findIndex((folder) => folder.name === '03 - Optional allowlist revocation');
const adminSkillsFolderIndex = collection.item.findIndex((folder) => folder.name.startsWith('08 - Admin Skills'));
if (revocationFolderIndex !== -1 && adminSkillsFolderIndex !== -1) {
  const [revocationFolder] = collection.item.splice(revocationFolderIndex, 1);
  const adjustedAdminSkillsIndex = collection.item.findIndex((folder) => folder.name.startsWith('08 - Admin Skills'));
  collection.item.splice(adjustedAdminSkillsIndex + 1, 0, revocationFolder);
}

const environment = {
  id: 'b0fca5cf-30e3-4236-86a6-ce2c427836ab',
  name: 'HiLabs Careers - Flow Ready',
  values: [
    { key: 'baseUrl', value: 'http://localhost:3000', type: 'default', enabled: true },
    { key: 'postmanMailboxKey', value: '', type: 'secret', enabled: true },
    { key: 'hrEmail', value: 'codex-hr-65f4270ab2d5@example.test', type: 'default', enabled: true },
    { key: 'hrLoginPassword', value: 'PostmanTest!234', type: 'secret', enabled: true },
    { key: 'testEmail', value: '', type: 'default', enabled: true },
    { key: 'testPassword', value: 'PostmanStudent!234', type: 'secret', enabled: true },
    { key: 'verificationToken', value: '', type: 'secret', enabled: true },
    { key: 'accessToken', value: '', type: 'secret', enabled: true },
    { key: 'studentId', value: '', type: 'default', enabled: true },
    { key: 'profileEtag', value: '', type: 'default', enabled: true },
    { key: 'educationId', value: '', type: 'default', enabled: true },
    { key: 'experienceId', value: '', type: 'default', enabled: true },
    { key: 'projectId', value: '', type: 'default', enabled: true },
    { key: 'skillId', value: '', type: 'default', enabled: true },
    { key: 'skillIds', value: '[]', type: 'default', enabled: true },
    { key: 'skillsEtag', value: '', type: 'default', enabled: true },
    { key: 'skillsPayload', value: '', type: 'default', enabled: true },
    { key: 'hrAccessToken', value: '', type: 'secret', enabled: true },
    { key: 'adminSkillName', value: '', type: 'default', enabled: true },
    { key: 'certificationId', value: '', type: 'default', enabled: true },
    { key: 'completionBeforeCertifications', value: '', type: 'default', enabled: true },
    { key: 'resumeFilename', value: 'sample-resume.pdf', type: 'default', enabled: true },
    { key: 'resumeContentType', value: 'application/pdf', type: 'default', enabled: true },
    { key: 'resumeSizeBytes', value: String(resumeSizeBytes), type: 'default', enabled: true },
    { key: 'fileId', value: '', type: 'default', enabled: true },
    { key: 'uploadUrl', value: '', type: 'secret', enabled: true },
    { key: 'resumeId', value: '', type: 'default', enabled: true },
    { key: 'downloadUrl', value: '', type: 'secret', enabled: true },
    { key: 'resumeUploadIdempotencyKey', value: '', type: 'default', enabled: true },
    { key: 'resumeUploadSucceeded', value: 'false', type: 'default', enabled: true },
    { key: 'resumeScanClean', value: 'false', type: 'default', enabled: true },
    { key: 'resumeScanPollCount', value: '0', type: 'default', enabled: true },
    { key: 'resumeListed', value: 'false', type: 'default', enabled: true },
    { key: 'resumeCurrent', value: 'false', type: 'default', enabled: true },
    { key: 'onboardingEmail', value: 'postman.student3@example.test', type: 'default', enabled: true },
    { key: 'revocationEmail', value: 'postman.revoke1@example.test', type: 'default', enabled: true },
    { key: 'registrationToken', value: '', type: 'secret', enabled: true },
    { key: 'firstName', value: 'Postman', type: 'default', enabled: true },
    { key: 'lastName', value: 'Student', type: 'default', enabled: true },
    { key: 'programCode', value: 'POSTMAN-TEST', type: 'default', enabled: true },
    { key: 'programId', value: '', type: 'default', enabled: true },
    { key: 'allowlistFileId', value: '', type: 'default', enabled: true },
    { key: 'allowlistSizeBytes', value: '0', type: 'default', enabled: true },
    { key: 'allowlistUploadUrl', value: '', type: 'secret', enabled: true },
    { key: 'allowlistUploadIdempotencyKey', value: '', type: 'default', enabled: true },
    { key: 'allowlistImportId', value: '', type: 'default', enabled: true },
    { key: 'allowlistImportIdempotencyKey', value: '', type: 'default', enabled: true },
    { key: 'allowlistImportStatus', value: '', type: 'default', enabled: true },
    { key: 'allowlistEntryId', value: '', type: 'default', enabled: true },
    { key: 'revocationEntryId', value: '', type: 'default', enabled: true },
    { key: 'allowlistUploadSucceeded', value: 'false', type: 'default', enabled: true },
    { key: 'allowlistCompletionAccepted', value: 'false', type: 'default', enabled: true },
    { key: 'allowlistScanClean', value: 'false', type: 'default', enabled: true },
    { key: 'registrationPreviewValid', value: 'false', type: 'default', enabled: true },
    { key: 'allowlistScanPollCount', value: '0', type: 'default', enabled: true },
    { key: 'allowlistImportPollCount', value: '0', type: 'default', enabled: true },
    { key: 'runOptionalAllowlistRevocation', value: 'true', type: 'default', enabled: true },
  ],
  _postman_variable_scope: 'environment',
  _postman_exported_using: 'Postman/11',
};

// Carry over only credentials/base URL; all request-state variables start fresh.
const environmentPath = join(directory, 'HiLabs Careers.postman_environment.json');
try {
  const previous = JSON.parse(await readFile(environmentPath, 'utf8'));
  const defaults = new Map(environment.values.map((entry) => [entry.key, entry]));
  const preserved = (previous.values ?? []).filter((entry) => ['baseUrl','hrEmail','hrLoginPassword'].includes(entry.key)).map((entry) => ({
    ...(defaults.get(entry.key) ?? {}),
    ...entry,
  }));
  const keys = new Set(preserved.map((entry) => entry.key));
  environment.values = [...preserved, ...environment.values.filter((entry) => !keys.has(entry.key))];
} catch {
  // Write defaults when no companion environment exists yet.
}

await Promise.all([
  writeFile(join(directory, 'HiLabs Careers - Flow Ready.postman_collection.json'), `${json(collection)}\n`),
  writeFile(join(directory, 'HiLabs Careers - Flow Ready.postman_environment.json'), `${json(environment)}\n`),
]);

console.log('Generated Flow Ready collection and environment JSON.');
