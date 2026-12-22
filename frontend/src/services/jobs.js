import { request } from './studentProfile.js'

const employmentTypes = {
  INTERNSHIP: 'Internship', APPRENTICESHIP: 'Apprenticeship',
  FULL_TIME: 'Full-time', PART_TIME: 'Part-time', CONTRACT: 'Contract',
}
const workModes = { ONSITE: 'On-site', HYBRID: 'Hybrid', REMOTE: 'Remote' }
const learnerTypes = { ENROLLED: 'Enrolled', PLACEMENT_SUPPORT: 'Placement support' }
const statuses = { DRAFT: 'Draft', PUBLISHED: 'Published', CLOSED: 'Closed' }
const companyJobsPath = companyId => `/companies/${encodeURIComponent(companyId)}/jobs`
const jobPath = (companyId, jobId) => `${companyJobsPath(companyId)}/${encodeURIComponent(jobId)}`
const codeFor = (labels, label) => Object.keys(labels).find(key => labels[key] === label)
const csv = value => value.split(',').map(part => part.trim()).filter(Boolean)

async function listJobs(path, accessToken) {
  const jobs = []
  let cursor
  do {
    const params = new URLSearchParams({ limit: '100' })
    if (cursor) params.set('cursor', cursor)
    const { payload } = await request(`${path}?${params}`, { accessToken })
    jobs.push(...payload.data)
    cursor = payload.meta?.nextCursor
  } while (cursor)
  return jobs
}

export async function getCompanyJobs(accessToken, companyId) {
  return (await listJobs(companyJobsPath(companyId), accessToken)).map(toCompanyJob)
}

export async function saveCompanyJob(accessToken, companyId, draft, body, idempotencyKey) {
  const editing = Boolean(draft.id)
  const { payload } = await request(editing ? jobPath(companyId, draft.id) : companyJobsPath(companyId), {
    accessToken,
    method: editing ? 'PATCH' : 'POST',
    headers: editing ? { 'If-Match': `"job-${draft.revision}"` } : { 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify(body),
  })
  return toCompanyJob(payload.data)
}

export async function publishCompanyJob(accessToken, companyId, jobId) {
  const path = jobPath(companyId, jobId)
  try {
    const { payload } = await request(`${path}/publication`, { accessToken, method: 'POST' })
    return toCompanyJob(payload.data)
  } catch (error) {
    // A connection failure can occur after the server has already published the job.
    const result = await request(path, { accessToken }).catch(() => null)
    if (result?.payload?.data?.status === 'PUBLISHED') return toCompanyJob(result.payload.data)
    throw error
  }
}

export async function getDiscoverJobs(accessToken) {
  return (await listJobs('/jobs', accessToken)).map(toStudentJob)
}

export async function getDiscoverJob(accessToken, jobId) {
  const { payload } = await request(`/jobs/${encodeURIComponent(jobId)}`, { accessToken })
  return toStudentJob(payload.data)
}

export function jobRequestBody(draft, catalog) {
  const deadline = new Date(draft.deadline)
  const employmentType = codeFor(employmentTypes, draft.employmentType)
  const workMode = codeFor(workModes, draft.mode)
  const locations = draft.location === draft.locations?.join(', ') ? draft.locations : csv(draft.location)
  if (draft.title.trim().length < 3 || !draft.description.trim() || !locations.length || !employmentType || !workMode || !Number.isFinite(deadline.getTime())) {
    throw new Error('Enter a title of at least 3 characters, a description, employment type, work mode, location, and deadline.')
  }
  const skillIds = new Map(catalog.map(skill => [skill.name.toLowerCase(), skill.id]))
  const skills = new Map()
  for (const [value, mandatory] of [[draft.preferredSkills, false], [draft.skills, true]]) {
    for (const name of csv(value)) {
      const skillId = skillIds.get(name.toLowerCase())
      if (!skillId) throw new Error(`Choose “${name}” from the skills catalog or remove it.`)
      skills.set(skillId, { skillId, mandatory })
    }
  }
  return {
    title: draft.title.trim(),
    description: draft.description.trim(),
    employmentType,
    workMode,
    locations,
    openings: Number(draft.openings),
    salary: draft.minSalary || draft.maxSalary ? {
      min: draft.minSalary || null, max: draft.maxSalary || null,
      currency: draft.currency.trim().toUpperCase(), period: draft.period.toUpperCase(), visible: draft.visibleSalary,
    } : null,
    skills: [...skills.values()],
    minExperienceMonths: Number(draft.experience),
    countInternships: draft.countInternships,
    eligibility: {
      batchYears: csv(draft.batchYears).map(Number),
      programIds: csv(draft.programmes),
      learnerTypes: csv(draft.learnerType).map(label => codeFor(learnerTypes, label)),
    },
    applicationDeadline: deadline.toISOString(),
  }
}

function toCompanyJob(job) {
  const { salary, eligibility } = job
  const deadline = new Date(job.applicationDeadline)
  const localDeadline = new Date(deadline.getTime() - deadline.getTimezoneOffset() * 60000)
  return {
    id: job.id, revision: job.revision, title: job.title, description: job.description,
    status: statuses[job.status], employmentType: employmentTypes[job.employmentType], mode: workModes[job.workMode],
    location: job.locations.join(', '), locations: job.locations, openings: String(job.openings),
    deadline: job.applicationDeadline ? localDeadline.toISOString().slice(0, 16) : '',
    minSalary: salary?.min ?? '', maxSalary: salary?.max ?? '', currency: salary?.currency ?? 'INR',
    period: salary?.period ? salary.period[0] + salary.period.slice(1).toLowerCase() : 'Month', visibleSalary: salary?.visible ?? true,
    skills: job.skills.filter(skill => skill.mandatory).map(skill => skill.name).join(', '),
    preferredSkills: job.skills.filter(skill => !skill.mandatory).map(skill => skill.name).join(', '),
    experience: String(job.minExperienceMonths), countInternships: job.countInternships,
    programmes: eligibility?.programIds?.join(', ') ?? '', batchYears: eligibility?.batchYears?.join(', ') ?? '',
    learnerType: eligibility?.learnerTypes?.map(code => learnerTypes[code]).join(', ') ?? '',
  }
}

function toStudentJob(job) {
  const salary = job.salary
  const amounts = [salary?.min, salary?.max].filter(value => value != null)
  return {
    id: job.id, title: job.title, company: job.company.name, initials: job.company.name.slice(0, 1),
    location: job.locations.join(', '), locations: job.locations,
    type: employmentTypes[job.employmentType], mode: workModes[job.workMode], description: job.description,
    skills: job.skills.map(skill => skill.name),
    salary: salary?.visible && amounts.length ? `${salary.currency} ${amounts.join('–')} / ${salary.period.toLowerCase()}` : '',
    deadline: job.applicationDeadline ? new Date(job.applicationDeadline).toLocaleDateString('en-IN') : '',
  }
}
