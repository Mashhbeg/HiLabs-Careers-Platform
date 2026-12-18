export const stages = ['Applied', 'Under review', 'Shortlisted', 'Interview', 'Offered', 'Hired']
export function loadReview(key) {
  try {
    const value = JSON.parse(localStorage.getItem(key))
    return value && stages.includes(value.stage) && Array.isArray(value.history) && Array.isArray(value.notes) ? value : null
  } catch {
    return null
  }
}

export function getApplicantReviewKey(storageKey, jobId, slot = 0) {
  return `${storageKey}:applicant:${jobId}${slot ? `:${slot}` : ''}`
}

const sampleCandidate = {
  name: 'Aditi Rao (sample)',
  headline: 'Junior data analyst',
  programme: 'Data Analytics',
  skills: ['Excel', 'SQL', 'Power BI'],
  project: 'Built a sales dashboard and used SQL to summarize monthly revenue.',
}

export function addSampleApplicant(storageKey, job) {
  if (job?.status !== 'Published') return
  const key = getApplicantReviewKey(storageKey, job.id)
  if (loadReview(key)) return

  localStorage.setItem(key, JSON.stringify({
    stage: 'Applied',
    history: [{ stage: 'Applied', date: new Date().toISOString() }],
    notes: [],
  }))
}

export function loadSamplePipeline(storageKey, publishedJobs) {
  return publishedJobs.flatMap(job => {
    const review = loadReview(getApplicantReviewKey(storageKey, job.id))
    return review ? [{ job, review, candidate: sampleCandidate, slot: 0 }] : []
  })
}
