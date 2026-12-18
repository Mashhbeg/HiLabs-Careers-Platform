import { readInvitations, transition } from '../../company-onboarding/onboarding.js'
import { validEmail, validPhone, phoneMessage } from '../../shared/contact.js'

export function readRecruiter(key, memberId) {
  if (!memberId) {
    const saved = JSON.parse(localStorage.getItem(key + ':preview-profile') || '{}')
    return { name: 'Riya Shah', designation: 'Talent Partner', phone: '', ...saved, email: 'recruiter@example.test' }
  }
  const member = readInvitations(key + ':recruiters').find(item => item.id === memberId && item.status === 'Active')
  if (!member) throw new Error('Active membership required')
  return member
}

export function saveRecruiter(key, memberId, draft) {
  const fields = { name: draft.name.trim(), designation: draft.designation?.trim() ?? '', phone: draft.phone?.trim() ?? '' }
  if (!fields.name) return { error: 'Enter your name.' }
  if (!validPhone(fields.phone)) return { error: phoneMessage }
  if (memberId) {
    if (!validEmail(readRecruiter(key, memberId).email)) return { error: 'Ask your company administrator to correct your account email.' }
    return { profile: transition(key + ':recruiters', memberId, 'Active', () => fields) }
  }
  localStorage.setItem(key + ':preview-profile', JSON.stringify(fields))
  return { profile: readRecruiter(key, memberId) }
}
