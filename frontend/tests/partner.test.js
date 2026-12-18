import test, { beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { checkPartner, createPartner } from '../src/hilabs-hr/partner.js'
import { activateCompany, invitationKey, readInvitations, registeredCompanies } from '../src/company-onboarding/onboarding.js'

const draft = {
  company: 'Maple Labs', website: 'https://maple.example', location: 'Pune',
  admin: 'Isha Rao', email: 'HR@maple.example', phone: '+91 98765 43210', notes: 'Website and contact checked.',
}

beforeEach(() => {
  const store = new Map()
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: key => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, value),
  } })
})

test('review is read-only and direct registration still requires activation', () => {
  assert.equal(checkPartner(draft, []), '')
  assert.deepEqual(readInvitations(), [])
  const { partner } = createPartner(draft)
  const [company] = registeredCompanies()
  assert.equal(company.contact, 'hr@maple.example')
  assert.equal(company.verification, 'Pre-approved')
  assert.equal(company.notes, draft.notes)
  assert.ok(!company.activatedAt)
  activateCompany(partner.id)
  assert.ok(registeredCompanies()[0].activatedAt)
  assert.throws(() => activateCompany(partner.id))
})

test('confirmation rechecks names, websites and administrator emails', () => {
  assert.equal(checkPartner(draft, []), '')
  createPartner(draft)
  const other = { ...draft, company: 'Other', website: 'https://other.example', email: 'hr@other.example' }
  for (const duplicate of [{ company: 'MAPLE  Labs' }, { website: 'http://www.maple.example/about' }, { email: 'hr@maple.example' }]) {
    assert.ok(createPartner({ ...other, ...duplicate }).error)
  }
  assert.equal(readInvitations().length, 1)
})

test('required details and contact validation prevent incomplete records', () => {
  for (const field of Object.keys(draft)) assert.ok(createPartner({ ...draft, [field]: '' }).error)
  for (const invalid of [{ website: 'ftp://maple.example' }, { email: 'bad' }, { phone: '123' }]) {
    assert.ok(createPartner({ ...draft, ...invalid }).error)
  }
  assert.deepEqual(readInvitations(), [])
})

test('pending invitations are protected and retained', () => {
  const invitation = { company: draft.company, email: 'other@example.test', status: 'Pending', expiresAt: Date.now() + 60000 }
  localStorage.setItem(invitationKey, JSON.stringify([invitation]))
  assert.ok(createPartner(draft).error)
  assert.deepEqual(readInvitations(), [invitation])
})
