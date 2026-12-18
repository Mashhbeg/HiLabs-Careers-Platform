import { invitationKey, readInvitations, statusOf } from '../company-onboarding/onboarding.js'
import { validEmail, validPhone, phoneMessage } from '../shared/contact.js'

function host(website) {
  try {
    const url = new URL(website)
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return ''
    return url.hostname.replace(/^www\./, '').replace(/\.$/, '')
  } catch {
    return ''
  }
}

const normalName = name => name.trim().replace(/\s+/g, ' ').toLowerCase()

export function checkPartner(draft, entries, samples = []) {
  if (!draft.company || !draft.admin || !draft.location) return 'Enter the company name, location and administrator name.'
  const domain = host(draft.website)
  if (!domain || !domain.includes('.')) return 'Enter a full company website, including https:// or http://.'
  if (!validEmail(draft.email)) return 'Enter a valid administrator email.'
  if (!validPhone(draft.phone)) return phoneMessage
  if (!draft.notes) return 'Describe the checks you completed.'
  const existing = entries.filter(item => statusOf(item) === 'Pending' || (item.registration && item.review?.status !== 'Rejected'))
  for (const item of [...existing, ...samples]) {
    if (normalName(item.company ?? item.name) === normalName(draft.company)
      || host(item.registration?.website ?? item.website) === domain) {
      return 'A partner or open invitation already exists for this company. Check Companies and Company invitations.'
    }
    if ((item.email ?? item.contact)?.toLowerCase() === draft.email.toLowerCase()) {
      return 'This administrator email already belongs to a partner or open invitation.'
    }
  }
  return ''
}

export function createPartner(draft, samples) {
  const entries = readInvitations()
  const error = checkPartner(draft, entries, samples)
  if (error) return { error }
  const { company, email, admin, website, location, phone, notes } = draft
  const createdAt = Date.now()
  const partner = {
    id: crypto.randomUUID(), company, email: email.toLowerCase(), createdAt,
    source: 'hr', status: 'Registered', preApproved: true,
    registration: { admin, website, location, phone, notes, date: new Date(createdAt).toISOString() },
  }
  localStorage.setItem(invitationKey, JSON.stringify([partner, ...entries]))
  return { partner }
}
