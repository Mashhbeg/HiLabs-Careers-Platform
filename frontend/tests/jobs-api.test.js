import test from 'node:test'
import assert from 'node:assert/strict'
import { getCompanyJobs, getDiscoverJob, getDiscoverJobs, jobRequestBody, publishCompanyJob, saveCompanyJob } from '../src/services/jobs.js'

test('company draft and publication use the API contract and students read the published job', async (t) => {
  const base = {
    id: 'job-1', revision: 1, status: 'DRAFT', title: 'Junior Data Analyst',
    description: 'Prepare reports.', employmentType: 'FULL_TIME', workMode: 'ONSITE',
    locations: ['Pune, India', 'Lucknow'], openings: 1, applicationDeadline: '2099-01-31T10:30:00.000Z',
    minExperienceMonths: 0, countInternships: false,
    eligibility: { programIds: ['programme-1'], batchYears: [2027], learnerTypes: ['ENROLLED', 'PLACEMENT_SUPPORT'] },
    salary: { min: '20000.00', max: null, currency: 'INR', period: 'MONTH', visible: false },
    skills: [{ skillId: 'skill-1', name: 'SQL', mandatory: true }],
    company: { name: 'Example Analytics' },
  }
  const published = { ...base, status: 'PUBLISHED', revision: 2 }
  const companyPath = '/api/v1/companies/company-1/jobs'
  const pending = [
    ['GET', companyPath, 'company-token', { data: [base], meta: { nextCursor: 'older' } }],
    ['GET', companyPath, 'company-token', { data: [], meta: { nextCursor: null } }],
    ['POST', companyPath, 'company-token', { data: base }],
    ['PATCH', companyPath + '/job-1', 'company-token', { data: base }],
    ['POST', companyPath + '/job-1/publication', 'company-token', { data: published }],
    ['GET', '/api/v1/jobs', 'student-token', { data: [published], meta: { nextCursor: null } }],
    ['GET', '/api/v1/jobs/job-1', 'student-token', { data: published }],
    ['POST', companyPath + '/job-1/publication', 'company-token', null],
    ['GET', companyPath + '/job-1', 'company-token', { data: published }],
  ]
  const sessionDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: { getItem: () => null } })
  t.after(() => {
    if (sessionDescriptor) Object.defineProperty(globalThis, 'sessionStorage', sessionDescriptor)
    else delete globalThis.sessionStorage
  })
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const [method, path, token, payload] = pending.shift()
    const target = new URL(url)
    assert.equal(target.pathname, path)
    assert.equal(options.method ?? 'GET', method)
    assert.equal(options.headers.get('Authorization'), `Bearer ${token}`)
    if (payload?.meta?.nextCursor === null && path === companyPath) assert.equal(target.searchParams.get('cursor'), 'older')
    if (method === 'PATCH') assert.equal(options.headers.get('If-Match'), '"job-1"')
    if (method === 'POST' && path === companyPath) assert.equal(options.headers.get('Idempotency-Key'), 'test-create-key')
    if (!payload) throw new TypeError('Connection interrupted after publishing')
    return Response.json(payload)
  })

  const [draft] = await getCompanyJobs('company-token', 'company-1')
  assert.equal(draft.status, 'Draft')
  const input = jobRequestBody(draft, [{ id: 'skill-1', name: 'SQL' }])
  assert.deepEqual(input.locations, base.locations)
  assert.deepEqual(input.skills, [{ skillId: 'skill-1', mandatory: true }])
  assert.deepEqual(input.eligibility, base.eligibility)
  assert.throws(() => jobRequestBody(draft, []), /skills catalog/)
  const saved = await saveCompanyJob('company-token', 'company-1', {}, input, 'test-create-key')
  await saveCompanyJob('company-token', 'company-1', saved, input)
  assert.equal((await publishCompanyJob('company-token', 'company-1', saved.id)).status, 'Published')

  const [studentJob] = await getDiscoverJobs('student-token')
  assert.equal(studentJob.title, base.title)
  assert.equal(studentJob.salary, '')
  assert.deepEqual(await getDiscoverJob('student-token', studentJob.id), studentJob)
  assert.equal((await publishCompanyJob('company-token', 'company-1', saved.id)).status, 'Published')
  assert.equal(pending.length, 0)
})
