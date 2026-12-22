import { getStudentResumes, request } from './studentProfile.js'

const companyPath = companyId => `/companies/${encodeURIComponent(companyId)}`
const jobPath = jobId => `/jobs/${encodeURIComponent(jobId)}`
const interviewPath = (companyId, applicationId) => `${companyPath(companyId)}/applications/${encodeURIComponent(applicationId)}/interview`
const studentOfferPath = applicationId => `/applications/${encodeURIComponent(applicationId)}/offer`
const companyOfferPath = (companyId, applicationId) => `${companyPath(companyId)}${studentOfferPath(applicationId)}`
export const applicationStageLabel = stage => (stage || '').toLowerCase().replaceAll('_', ' ').replace(/^./, first => first.toUpperCase())

export async function getApplicationResumes(accessToken) {
  const resumes = []
  let cursor
  do {
    const page = await getStudentResumes(accessToken, cursor)
    resumes.push(...page.records.filter(resume => resume.fileStatus === 'READY' && resume.virusScanStatus === 'CLEAN'))
    cursor = page.nextCursor
  } while (cursor)
  return resumes
}

export async function submitApplication(accessToken, jobId, details, idempotencyKey) {
  const { payload } = await request(`${jobPath(jobId)}/applications`, {
    accessToken, method: 'POST',
    headers: { 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify(details),
  })
  return payload.data
}

export async function listStudentApplications(accessToken) {
  const { payload } = await request('/students/me/applications?limit=100', { accessToken })
  return payload.data
}

export async function getStudentApplication(accessToken, applicationId) {
  const { payload } = await request(`/applications/${encodeURIComponent(applicationId)}`, { accessToken })
  return payload.data
}

export async function listJobApplicants(accessToken, companyId, jobId) {
  const records = []
  let cursor
  do {
    const query = new URLSearchParams({ limit: '100' })
    if (cursor) query.set('cursor', cursor)
    const { payload } = await request(`${companyPath(companyId)}${jobPath(jobId)}/applications?${query}`, { accessToken })
    records.push(...payload.data)
    cursor = payload.meta?.nextCursor
  } while (cursor)
  return records
}

export async function moveApplicantStage(accessToken, companyId, application, stage) {
  const path = `${companyPath(companyId)}/applications/${encodeURIComponent(application.id)}/stage-transitions`
  const { payload } = await request(path, {
    accessToken, method: 'POST', headers: { 'If-Match': `"application-${application.revision}"` },
    body: JSON.stringify({ stage }),
  })
  return payload.data
}

export async function getCompanyInterview(accessToken, companyId, applicationId) {
  const { payload } = await request(interviewPath(companyId, applicationId), { accessToken })
  return payload.data
}

export async function saveCompanyInterview(accessToken, companyId, applicationId, revision, details) {
  const { payload } = await request(interviewPath(companyId, applicationId), {
    accessToken, method: 'PUT', headers: { 'If-Match': `"application-${revision}"` },
    body: JSON.stringify(details),
  })
  return payload.data
}

export async function listStudentInterviews(accessToken) {
  const { payload } = await request('/students/me/interviews', { accessToken })
  return payload.data
}

export async function getApplicationOffer(accessToken, applicationId, companyId) {
  const path = companyId ? companyOfferPath(companyId, applicationId) : studentOfferPath(applicationId)
  const { payload } = await request(path, { accessToken })
  return payload.data
}

export async function sendApplicationOffer(accessToken, companyId, applicationId, revision, details) {
  return postOffer(companyOfferPath(companyId, applicationId), accessToken, revision, details)
}

export async function respondToApplicationOffer(accessToken, applicationId, revision, decision) {
  return postOffer(`${studentOfferPath(applicationId)}/response`, accessToken, revision, { decision })
}

async function postOffer(path, accessToken, revision, body) {
  const { payload } = await request(path, {
    accessToken, method: 'POST', headers: { 'If-Match': `"application-${revision}"` },
    body: JSON.stringify(body),
  })
  return payload.data
}
