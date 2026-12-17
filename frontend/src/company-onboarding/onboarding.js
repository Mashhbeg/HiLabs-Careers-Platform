export const invitationKey = 'hilabs:hr:company-invitations'

export function readInvitations(key = invitationKey) {
  const value = JSON.parse(localStorage.getItem(key) || '[]')
  if (!Array.isArray(value)) throw new Error('Saved invitations could not be read.')
  return value
}

export function statusOf(entry) {
  return entry.status === 'Pending' && entry.expiresAt <= Date.now() ? 'Expired' : entry.status
}

export function workspaceKey(id) {
  if (id === 'primary') return 'hilabsCompanyJobs:design-preview'
  if (id === 'secondary') return 'hilabsCompanyJobs:design-preview-secondary'
  return 'hilabsCompanyJobs:registration-' + id
}

export function registeredCompanies() {
  return readInvitations().filter(item => item.registration).map(item => ({
    ...item.registration, id: item.id, name: item.company, contact: item.email,
    summary: 'Company administrator · ' + item.registration.admin,
    status: item.review?.status || (item.preApproved ? 'Active' : 'In review'),
    verification: item.review ? (item.review.status === 'Active' ? 'Approved' : 'Rejected') : (item.preApproved ? 'Pre-approved' : 'Pending review'),
    review: item.review, activatedAt: item.activatedAt,
  }))
}

export function transition(key, id, expected, changes) {
  const entries = readInvitations(key)
  const entry = entries.find(item => item.id === id)
  if (!entry || statusOf(entry) !== expected || entry.activatedAt) {
    throw new Error('This invitation has changed. Refresh to check its status.')
  }
  const next = { ...entry, ...changes(entry) }
  localStorage.setItem(key, JSON.stringify(entries.map(item => item.id === id ? next : item)))
  return next
}

export function reviewCompany(id, review) {
  return transition(invitationKey, id, 'Registered', entry => {
    if (entry.preApproved || entry.review) throw new Error('Already reviewed')
    return { review }
  })
}

export function activateCompany(id) {
  return transition(invitationKey, id, 'Registered', entry => {
    if (!entry.registration || !(entry.preApproved || entry.review?.status === 'Active')) throw new Error('Approval required')
    return { activatedAt: new Date().toISOString() }
  })
}
