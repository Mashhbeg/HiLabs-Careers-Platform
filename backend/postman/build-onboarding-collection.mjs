import { stat, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const directory = dirname(fileURLToPath(import.meta.url));
const csvFilePath = join(directory, 'sample-student-allowlist.csv');
const csvSizeBytes = (await stat(csvFilePath)).size;
const base = '{{baseUrl}}';
const json = (value) => JSON.stringify(value, null, 2);
const bearer = (variable) => ({
  type: 'bearer',
  bearer: [{ key: 'token', value: `{{${variable}}}`, type: 'string' }],
});
const noAuth = { type: 'noauth' };

function request(name, method, path, options = {}) {
  const headers = [
    ...(path.includes('/dev/mailbox') ? [{ key: 'x-postman-mailbox-key', value: '{{postmanMailboxKey}}' }] : []),
    ...(options.headers ?? []),
  ];
  const result = {
    name,
    request: {
      method,
      header: headers,
      url: path.startsWith('{{') ? path : `${base}${path}`,
      ...(options.auth ? { auth: options.auth } : {}),
      ...(options.body !== undefined
        ? { body: { mode: 'raw', raw: json(options.body), options: { raw: { language: 'json' } } } }
        : {}),
      ...(options.bodyRaw !== undefined
        ? { body: { mode: 'raw', raw: options.bodyRaw, options: { raw: { language: 'json' } } } }
        : {}),
      ...(options.bodyText !== undefined
        ? { body: { mode: 'raw', raw: options.bodyText, options: { raw: { language: 'text' } } } }
        : {}),
      ...(options.fileBody ? { body: { mode: 'file', file: { src: csvFilePath } } } : {}),
    },
  };
  if (options.pre?.length) {
    result.event = [{ listen: 'prerequest', script: { type: 'text/javascript', exec: options.pre } }];
  }
  if (options.tests?.length) {
    result.event = [...(result.event ?? []), { listen: 'test', script: { type: 'text/javascript', exec: options.tests } }];
  }
  return result;
}

const admin = bearer('hrAccessToken');
const student = bearer('accessToken');
const collection = {
  info: {
    name: 'HiLabs Careers - Flow Ready Onboarding',
    description: 'Run Prepare Allowlist first. It generates and uploads a fresh two-row CSV. For a Render free-tier test deployment, keep NODE_ENV=production, set FILE_SCAN_PROVIDER=cloudmersive and CLOUDMERSIVE_API_KEY, and enable DEV_MAILBOX=true, POSTMAN_MAILBOX_ENABLED=true, POSTMAN_MAILBOX_API_KEY (32+ random characters), and POSTMAN_EMAIL_TEST_MODE=true. Set RESEND_TEST_RECIPIENT to your Gmail and enter the same mailbox key as postmanMailboxKey in the selected Postman environment.',
    schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
  },
  variable: [
    { key: 'baseUrl', value: 'http://localhost:3000' },
    { key: 'hrAccessToken', value: '' },
    { key: 'accessToken', value: '' },
    { key: 'onboardingEmail', value: 'postman.student3@example.test' },
    { key: 'testEmail', value: '' },
    { key: 'revocationEmail', value: 'postman.revoke1@example.test' },
    { key: 'testRunId', value: '' },
    { key: 'allowlistCsvPayload', value: '' },
    { key: 'registrationToken', value: '' },
    { key: 'postmanMailboxKey', value: '' },
    { key: 'testPassword', value: 'PostmanStudent!234' },
    { key: 'firstName', value: 'Postman' },
    { key: 'lastName', value: 'Student' },
    { key: 'programCode', value: 'POSTMAN-TEST' },
    { key: 'programId', value: '' },
    { key: 'allowlistFileId', value: '' },
    { key: 'allowlistSizeBytes', value: '0' },
    { key: 'allowlistUploadUrl', value: '' },
    { key: 'allowlistUploadIdempotencyKey', value: '' },
    { key: 'allowlistImportId', value: '' },
    { key: 'allowlistImportIdempotencyKey', value: '' },
    { key: 'allowlistEntryId', value: '' },
    { key: 'revocationEntryId', value: '' },
    { key: 'allowlistUploadSucceeded', value: 'false' },
    { key: 'allowlistCompletionAccepted', value: 'false' },
    { key: 'allowlistScanClean', value: 'false' },
    { key: 'registrationPreviewValid', value: 'false' },
    { key: 'runOptionalAllowlistRevocation', value: 'true' },
    { key: 'studentId', value: '' },
  ],
  item: [
    {
      name: '01 - Prepare allowlist (HR/admin; run in order)',
      description: 'Run in order. It generates a unique CSV for this run, uploads it automatically, then waits for a clean scan and completed import before looking up both entries.',
      item: [
        request('0. Login HR and refresh access token', 'POST', '/api/v1/auth/login', { auth: noAuth, body: { email: '{{hrEmail}}', password: '{{hrLoginPassword}}' }, pre: [
          "pm.environment.set('allowlistUploadIdempotencyKey', `csv-upload-${pm.variables.replaceIn('{{$guid}}')}`);",
          "pm.environment.set('allowlistImportIdempotencyKey', `csv-import-${pm.variables.replaceIn('{{$guid}}')}`);",
          "const runId = pm.variables.replaceIn('{{$guid}}').replace(/-/g, '').slice(0, 12).toLowerCase(); const onboardingEmail = `postman.student.${runId}@example.test`; const revocationEmail = `postman.revoke.${runId}@example.test`; const csv = `email,firstName,lastName,learnerType,programCode,cohort,batchYear\\n${onboardingEmail},Postman,Student,ENROLLED,POSTMAN-TEST,LOCAL-TEST,2026\\n${revocationEmail},Postman,Revocation,ENROLLED,POSTMAN-TEST,LOCAL-TEST,2026\\n`; pm.environment.set('testRunId', runId); pm.environment.set('onboardingEmail', onboardingEmail); pm.environment.set('revocationEmail', revocationEmail); pm.environment.set('allowlistCsvPayload', csv); pm.environment.set('allowlistSizeBytes', String(Buffer.byteLength(csv, 'utf8')));",
          "['allowlistFileId','allowlistUploadUrl','allowlistImportId','allowlistImportStatus','allowlistEntryId','revocationEntryId','allowlistScanPollCount'].forEach((key) => pm.environment.unset(key)); pm.environment.unset('hrAccessToken');",
          "pm.environment.set('allowlistUploadSucceeded', 'false'); pm.environment.set('allowlistCompletionAccepted','false'); pm.environment.set('allowlistScanClean', 'false');",
        ], tests: [
          "pm.test('HR login returns 201', () => pm.response.to.have.status(201));",
          "const body = pm.response.json(); pm.test('HR login returns access token', () => pm.expect(body.accessToken).to.be.a('string'));",
          "pm.test('HR login identifies an HR/admin role', () => pm.expect(['PORTAL_HR', 'MASTER_ADMIN']).to.include(body.user?.role));",
          "if (body.accessToken) pm.environment.set('hrAccessToken', body.accessToken);",
          "pm.test('HR token is saved for admin requests', () => pm.expect(pm.environment.get('hrAccessToken')).to.eql(body.accessToken));",
        ] }),
        request('1. List programs', 'GET', '/api/v1/programs', { auth: noAuth, tests: [
          "pm.test('program catalog returns 200', () => pm.response.to.have.status(200));",
          "pm.test('program catalog contains data array', () => pm.expect(pm.response.json().data).to.be.an('array'));",
        ] }),
        request('2. Create test program (skip if code already exists)', 'POST', '/api/v1/admin/programs', { auth: admin, pre: ["if (!pm.environment.get('hrAccessToken')) pm.execution.skipRequest();"], body: { code: 'POSTMAN-TEST', name: 'Postman Test Program' }, tests: [
          "pm.test('program was created or already exists', () => pm.expect(pm.response.code).to.be.oneOf([201, 409]));",
          "if (pm.response.code === 201) pm.environment.set('programId', pm.response.json().data.id);",
        ] }),
        request('3. Create allowlist CSV upload URL', 'POST', '/api/v1/files/uploads', { auth: admin, headers: [
          { key: 'Content-Type', value: 'application/json' },
          { key: 'Idempotency-Key', value: '{{allowlistUploadIdempotencyKey}}' },
        ], pre: [
          "if (!pm.environment.get('hrAccessToken')) pm.execution.skipRequest();",
          "const size = Number(pm.environment.get('allowlistSizeBytes')); if (!Number.isSafeInteger(size) || size < 1 || size > 5242880) throw new Error('Set allowlistSizeBytes to the exact CSV file size in bytes (maximum 5242880).');",
          "if (!pm.environment.get('allowlistUploadIdempotencyKey')) pm.environment.set('allowlistUploadIdempotencyKey', `csv-upload-${pm.variables.replaceIn('{{$guid}}')}`);",
        ], bodyRaw: '{\n  "purpose": "ALLOWLIST_CSV",\n  "filename": "student-allowlist.csv",\n  "contentType": "text/csv",\n  "sizeBytes": {{allowlistSizeBytes}}\n}', tests: [
          "pm.test('allowlist upload URL returns 201', () => pm.response.to.have.status(201));",
          "const d = pm.response.json().data; pm.environment.set('allowlistFileId', d.fileId); pm.environment.set('allowlistUploadUrl', d.uploadUrl);",
        ] }),
        request('4. Upload generated CSV to R2 automatically', 'PUT', '{{allowlistUploadUrl}}', { auth: noAuth, pre: ["if (!pm.environment.get('allowlistUploadUrl') || !pm.environment.get('allowlistCsvPayload')) pm.execution.skipRequest();"], bodyText: '{{allowlistCsvPayload}}', headers: [
          { key: 'Content-Type', value: 'text/csv' },
        ], tests: [
          "const uploaded = [200, 204].includes(pm.response.code); pm.environment.set('allowlistUploadSucceeded', String(uploaded));",
          "pm.test('R2 accepts the CSV binary', () => pm.expect(uploaded).to.eql(true));",
        ] }),
        request('5. Complete CSV upload and queue scan', 'POST', '/api/v1/files/{{allowlistFileId}}/complete', { auth: admin, pre: [
          "if (pm.environment.get('allowlistUploadSucceeded') !== 'true' || !pm.environment.get('allowlistFileId')) { console.warn('Skipped: upload the included CSV successfully first.'); pm.execution.skipRequest(); }",
        ], tests: [
          "const queued = pm.response.code === 202; pm.environment.set('allowlistCompletionAccepted',String(queued)); pm.environment.set('allowlistScanClean', 'false');",
          "pm.test('completion returns 202', () => pm.response.to.have.status(202));",
          "pm.test('virus scan was queued', () => pm.expect(pm.response.json().data.virusScanStatus).to.eql('PENDING'));",
        ] }),
        request('6. Check CSV scan status (auto-poll until READY and CLEAN)', 'GET', '/api/v1/files/{{allowlistFileId}}', { auth: admin, pre: [
          "if (!pm.environment.get('allowlistFileId') || pm.environment.get('allowlistCompletionAccepted') !== 'true') pm.execution.skipRequest();",
        ], tests: [
          "pm.test('file status returns 200', () => pm.response.to.have.status(200));",
          "const d = pm.response.json().data; const clean = d.status === 'READY' && d.virusScanStatus === 'CLEAN';",
          "pm.test('CSV scan completes cleanly', () => { pm.expect(['PENDING','READY']).to.include(d.status); pm.expect(['PENDING','CLEAN']).to.include(d.virusScanStatus); if (d.status === 'READY') pm.expect(d.virusScanStatus).to.eql('CLEAN'); });",
          "if (clean) { pm.environment.set('allowlistScanClean','true'); pm.environment.unset('allowlistScanPollCount'); } else if (d.status === 'PENDING' && d.virusScanStatus === 'PENDING') { const n = Number(pm.environment.get('allowlistScanPollCount') || '0') + 1; pm.environment.set('allowlistScanPollCount', String(n)); if (n < 30) { await new Promise(resolve => setTimeout(resolve, 750)); pm.execution.setNextRequest(pm.info.requestName); } else pm.test('CSV scan completed within 30 polls', () => pm.expect(clean).to.eql(true)); }",
        ] }),
        request('7. Start allowlist import', 'POST', '/api/v1/admin/allowlist/imports', { auth: admin, pre: [
          "if (pm.environment.get('allowlistScanClean') !== 'true') { console.warn('Skipped: CSV scan must be READY and CLEAN.'); pm.execution.skipRequest(); }",
        ], headers: [
          { key: 'Content-Type', value: 'application/json' },
          { key: 'Idempotency-Key', value: '{{allowlistImportIdempotencyKey}}' },
        ], pre: [
          "if (pm.environment.get('allowlistScanClean') !== 'true') pm.execution.skipRequest();",
          "if (!pm.environment.get('allowlistImportIdempotencyKey')) pm.environment.set('allowlistImportIdempotencyKey', `csv-import-${pm.variables.replaceIn('{{$guid}}')}`);",
        ], body: { fileId: '{{allowlistFileId}}', programCode: '{{programCode}}', learnerType: 'ENROLLED' }, tests: [
          "pm.test('import is accepted', () => pm.response.to.have.status(202));",
          "pm.environment.set('allowlistImportId', pm.response.json().data.importId);",
        ] }),
        request('8. Check allowlist import status (auto-poll until COMPLETED)', 'GET', '/api/v1/admin/allowlist/imports/{{allowlistImportId}}', { auth: admin, pre: [
          "if (!pm.environment.get('allowlistImportId')) pm.execution.skipRequest();",
        ], tests: [
          "pm.test('import status returns 200', () => pm.response.to.have.status(200));",
          "const status = pm.response.json().data.status; pm.environment.set('allowlistImportStatus', status);",
          "if (status === 'PROCESSING') { const n = Number(pm.environment.get('allowlistImportPollCount') || '0') + 1; pm.environment.set('allowlistImportPollCount', String(n)); if (n < 30) { await new Promise(resolve => setTimeout(resolve, 400)); pm.execution.setNextRequest(pm.info.requestName); } else pm.test('allowlist import completes within 30 polls', () => pm.expect(status).to.eql('COMPLETED')); } else { pm.environment.unset('allowlistImportPollCount'); pm.test('allowlist import completed', () => pm.expect(status).to.eql('COMPLETED')); }",
        ] }),
        request('9. Find the registration allowlist entry', 'GET', '/api/v1/admin/allowlist?status=AVAILABLE&query={{onboardingEmail}}', { auth: admin, pre: [
          "if (pm.environment.get('allowlistImportStatus') !== 'COMPLETED') pm.execution.skipRequest();",
        ], tests: [
          "pm.test('allowlist query returns 200', () => pm.response.to.have.status(200));",
          "const row = pm.response.json().data.find((entry) => entry.email === pm.environment.get('onboardingEmail').toLowerCase());",
          "pm.test('registration email is available', () => pm.expect(row?.status).to.eql('AVAILABLE'));",
          "if (row?.id) pm.environment.set('allowlistEntryId', row.id);",
        ] }),
        request('10. Find the separate revocation allowlist entry', 'GET', '/api/v1/admin/allowlist?status=AVAILABLE&query={{revocationEmail}}', { auth: admin, pre: [
          "if (pm.environment.get('allowlistImportStatus') !== 'COMPLETED') pm.execution.skipRequest();",
        ], tests: [
          "pm.test('revocation allowlist query returns 200', () => pm.response.to.have.status(200));",
          "const row = pm.response.json().data.find((entry) => entry.email === pm.environment.get('revocationEmail').toLowerCase());",
          "pm.test('separate revocation email is available', () => pm.expect(row?.status).to.eql('AVAILABLE'));",
          "if (row?.id) pm.environment.set('revocationEntryId', row.id);",
        ] }),
      ],
    },
    {
      name: '02 - Complete student registration (run after allowlist import)',
      description: 'The signup request deliberately returns a generic response. The next request fetches its token from the development mailbox. For Render, enable the protected Postman mailbox with POSTMAN_MAILBOX_ENABLED=true and POSTMAN_MAILBOX_API_KEY; the request sends postmanMailboxKey from your selected environment. Synthetic example.test emails are forwarded to RESEND_TEST_RECIPIENT.',
      item: [
        request('1. Request student registration link', 'POST', '/api/v1/student-registrations', { auth: noAuth, pre: [
          "['registrationToken','registrationPreviewValid'].forEach((key) => pm.environment.unset(key));",
          "if (pm.environment.get('allowlistImportStatus') !== 'COMPLETED' || !pm.environment.get('allowlistEntryId')) { console.warn('Skipped: run Prepare Allowlist and use an AVAILABLE, unused email first.'); pm.execution.skipRequest(); }",
        ], body: { email: '{{onboardingEmail}}' }, tests: [
          "pm.test('registration request returns generic 202', () => pm.response.to.have.status(202));",
          "pm.test('response does not reveal allowlist status', () => pm.expect(pm.response.json().message).to.eql('If this email is eligible, we have sent a link to continue.'));",
        ] }),
        request('2. Fetch newest registration token automatically', 'GET', '/dev/mailbox?email={{onboardingEmail}}', { auth: noAuth, tests: [
          "const ok = pm.response.code === 200; pm.test('development mailbox returns the newest token', () => pm.response.to.have.status(200));",
          "if (ok) { const d = pm.response.json().data; pm.environment.set('registrationToken', d.token); pm.test('mailbox token belongs to onboarding email', () => pm.expect(d.email).to.eql(pm.environment.get('onboardingEmail').toLowerCase())); } else { pm.execution.setNextRequest(null); }",
        ] }),
        request('3. Preview registration link', 'GET', '/api/v1/student-registrations/{{registrationToken}}', { auth: noAuth, pre: [
          "if (!pm.environment.get('registrationToken')) pm.execution.skipRequest();",
        ], tests: [
          "pm.test('registration token is valid', () => pm.response.to.have.status(200));",
          "const matches = pm.response.code === 200 && pm.response.json().data.email === pm.environment.get('onboardingEmail').toLowerCase(); pm.environment.set('registrationPreviewValid', String(matches));",
          "pm.test('preview email matches allowlist email', () => pm.expect(matches).to.eql(true));",
        ] }),
        request('4. Complete registration and save student token', 'POST', '/api/v1/student-registrations/complete', { auth: noAuth, pre: [
          "if (pm.environment.get('registrationPreviewValid') !== 'true') { console.warn('Skipped: preview a valid registration token first.'); pm.execution.skipRequest(); }",
        ], body: { token: '{{registrationToken}}', password: '{{testPassword}}', firstName: '{{firstName}}', lastName: '{{lastName}}' }, tests: [
          "pm.test('registration completes', () => pm.response.to.have.status(201));",
          "const d = pm.response.json().data; pm.environment.set('accessToken', d.accessToken); pm.environment.set('studentId', d.user.id); pm.environment.set('testEmail', d.user.email);",
          "pm.test('new account is verified student', () => { pm.expect(d.user.role).to.eql('STUDENT'); pm.expect(d.user.emailVerified).to.eql(true); });",
        ] }),
        request('5. Read program catalog as the new student', 'GET', '/api/v1/programs', { auth: student, pre: [
          "if (!pm.environment.get('accessToken')) pm.execution.skipRequest();",
        ], tests: [
          "pm.test('student can read program catalog', () => pm.response.to.have.status(200));",
        ] }),
      ],
    },
    {
      name: '03 - Optional allowlist revocation',
      description: 'This changes the separate revocationEmail entry to REVOKED. It does not revoke the student entry used by registration. Set runOptionalAllowlistRevocation=true to execute it.',
      item: [
        request('Revoke separate available allowlist entry', 'POST', '/api/v1/admin/allowlist/{{revocationEntryId}}/revoke', { auth: admin, pre: [
          "if (pm.environment.get('runOptionalAllowlistRevocation') !== 'true' || !pm.environment.get('revocationEntryId')) pm.execution.skipRequest();",
        ], body: { reason: 'Revoked from Postman local test' }, tests: [
          "pm.test('allowlist entry was revoked', () => pm.response.to.have.status(201));",
          "pm.test('entry status is REVOKED', () => pm.expect(pm.response.json().data.status).to.eql('REVOKED'));",
        ] }),
      ],
    },
  ],
};

const environment = {
  id: '37c0a90d-20ea-4cf3-adfc-befad6d81712',
  name: 'HiLabs Careers - Onboarding Local Test',
  values: collection.variable.map(({ key, value }) => ({
    key,
    value,
    type: ['hrAccessToken', 'accessToken', 'registrationToken', 'allowlistUploadUrl', 'postmanMailboxKey'].includes(key) ? 'secret' : 'default',
    enabled: true,
  })),
  _postman_variable_scope: 'environment',
  _postman_exported_using: 'Postman/11',
};

await Promise.all([
  writeFile(join(directory, 'HiLabs Careers - Flow Ready Onboarding.postman_collection.json'), `${json(collection)}\n`),
  writeFile(join(directory, 'HiLabs Careers - Flow Ready Onboarding.postman_environment.json'), `${json(environment)}\n`),
]);

console.log('Generated Student Onboarding collection and environment JSON.');
