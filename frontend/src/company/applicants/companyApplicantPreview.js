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
