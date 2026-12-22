import test from 'node:test'
import assert from 'node:assert/strict'
import { getApplicationOffer, getApplicationResumes, getCompanyInterview, getStudentApplication, listJobApplicants, listStudentApplications, listStudentInterviews, moveApplicantStage, respondToApplicationOffer, saveCompanyInterview, sendApplicationOffer, submitApplication } from '../src/services/applications.js'

test('student and company API requests cover applications, interviews, and offers', async (t) => {
  const application = { id: 'app-1', jobId: 'job-1', stage: 'APPLIED', revision: 1 }
  const shortlisted = { ...application, stage: 'SHORTLISTED', revision: 2 }
  const student = 'student-token'
  const company = 'company-token'
  const list = '/api/v1/companies/company-1/jobs/job-1/applications'
  const transition = '/api/v1/companies/company-1/applications/app-1/stage-transitions'
  const companyInterview = '/api/v1/companies/company-1/applications/app-1/interview'
  const companyOffer = '/api/v1/companies/company-1/applications/app-1/offer'
  const studentOffer = '/api/v1/applications/app-1/offer'
  const offerDetails = { startDate: '2099-03-01', details: 'Junior Data Analyst test offer.' }
  const offer = { ...offerDetails, applicationId: application.id, status: 'PENDING' }
  const schedule = { date: '2099-02-01', time: '10:30', timeZone: 'Asia/Kolkata', location: 'Test room' }
  const interview = { ...schedule, applicationId: application.id, scheduledAt: '2099-02-01T05:00:00Z' }
  const resumes = '/api/v1/students/me/resumes'
  const cleanResume = { id: 'resume-1', isCurrent: false, fileStatus: 'READY', virusScanStatus: 'CLEAN' }
  const steps = [
    ['GET', resumes, student, {
      data: [{ id: 'resume-pending', isCurrent: true, fileStatus: 'PENDING', virusScanStatus: 'PENDING' }],
      meta: { nextCursor: 'resume-page' },
    }],
    ['GET', resumes, student, { data: [cleanResume], meta: { nextCursor: null } }],
    ['POST', '/api/v1/jobs/job-1/applications', student, { data: application }],
    ['GET', '/api/v1/students/me/applications', student, { data: [application] }],
    ['GET', list, company, { data: [{ ...application, student: { name: 'Test Student' } }], meta: { nextCursor: 'next-page' } }],
    ['GET', list, company, { data: [], meta: { nextCursor: null } }],
    ['POST', transition, company, { data: shortlisted }],
    ['POST', transition, company, { message: 'Application changed' }, 412],
    ['GET', '/api/v1/applications/app-1', student, { data: { ...shortlisted, history: [{ toStage: 'SHORTLISTED' }] } }],
    ['GET', companyInterview, company, { data: { interview: null, revision: 2, stage: 'SHORTLISTED' } }],
    ['PUT', companyInterview, company, { data: { interview, revision: 3, stage: 'INTERVIEW' } }],
    ['GET', '/api/v1/students/me/interviews', student, { data: [interview] }],
    ['POST', companyOffer, company, { data: { offer, revision: 4, stage: 'OFFERED' } }],
    ['GET', studentOffer, student, { data: { offer, revision: 4, stage: 'OFFERED' } }],
    ['POST', studentOffer + '/response', student, { data: { offer: { ...offer, status: 'ACCEPTED' }, revision: 5, stage: 'OFFERED' } }],
    ['GET', companyOffer, company, { data: { offer: { ...offer, status: 'ACCEPTED' }, revision: 5, stage: 'OFFERED' } }],
  ]
  const original = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: { getItem: () => null } })
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'sessionStorage', original)
    else delete globalThis.sessionStorage
  })

  const details = { resumeId: 'resume-1', coverLetter: 'Interested in the role.' }
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const [method, path, token, response, status] = steps.shift()
    const target = new URL(url)
    assert.equal(target.pathname, path)
    assert.equal(options.method ?? 'GET', method)
    assert.equal(options.headers.get('Authorization'), `Bearer ${token}`)
    if (path === resumes && response.meta.nextCursor === null) assert.equal(target.searchParams.get('cursor'), 'resume-page')
    if (path === '/api/v1/jobs/job-1/applications') {
      assert.equal(options.headers.get('Idempotency-Key'), 'test-application')
      assert.deepEqual(JSON.parse(options.body), details)
    }
    if (path === list && response.meta.nextCursor === null) assert.equal(target.searchParams.get('cursor'), 'next-page')
    if (path === transition) {
      assert.equal(options.headers.get('If-Match'), '"application-1"')
      assert.deepEqual(JSON.parse(options.body), { stage: 'SHORTLISTED' })
    }
    if (path === companyInterview && method === 'PUT') {
      assert.equal(options.headers.get('If-Match'), '"application-2"')
      assert.deepEqual(JSON.parse(options.body), schedule)
    }
    if (path === companyOffer && method === 'POST') {
      assert.equal(options.headers.get('If-Match'), '"application-3"')
      assert.deepEqual(JSON.parse(options.body), offerDetails)
    }
    if (path === studentOffer + '/response') {
      assert.equal(options.headers.get('If-Match'), '"application-4"')
      assert.deepEqual(JSON.parse(options.body), { decision: 'ACCEPTED' })
    }
    return Response.json(response, { status })
  })

  assert.deepEqual(await getApplicationResumes(student), [cleanResume])
  assert.deepEqual(await submitApplication(student, 'job-1', details, 'test-application'), application)
  assert.deepEqual(await listStudentApplications(student), [application])
  const [candidate] = await listJobApplicants(company, 'company-1', 'job-1')
  assert.equal(candidate.student.name, 'Test Student')
  assert.deepEqual(await moveApplicantStage(company, 'company-1', candidate, 'SHORTLISTED'), shortlisted)
  await assert.rejects(moveApplicantStage(company, 'company-1', candidate, 'SHORTLISTED'), { status: 412 })
  assert.equal((await getStudentApplication(student, application.id)).history[0].toStage, 'SHORTLISTED')
  const previous = await getCompanyInterview(company, 'company-1', application.id)
  assert.equal(previous.interview, null)
  assert.equal((await saveCompanyInterview(company, 'company-1', application.id, previous.revision, schedule)).stage, 'INTERVIEW')
  assert.deepEqual(await listStudentInterviews(student), [interview])
  assert.equal((await sendApplicationOffer(company, 'company-1', application.id, 3, offerDetails)).offer.status, 'PENDING')
  const pending = await getApplicationOffer(student, application.id)
  assert.equal((await respondToApplicationOffer(student, application.id, pending.revision, 'ACCEPTED')).offer.status, 'ACCEPTED')
  assert.equal((await getApplicationOffer(company, application.id, 'company-1')).offer.status, 'ACCEPTED')
  assert.equal(steps.length, 0)
})
