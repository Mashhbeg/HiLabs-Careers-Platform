import assert from 'node:assert/strict'
import test from 'node:test'
import { loadImportedLearners, reviewCsv } from '../src/hilabs-hr/hrLearnerImport.js'
import { previewCompanies, previewProfile } from '../src/company/previewCompanies.js'
import { validPhone, validEmail } from '../src/shared/contact.js'

test('contact fields reject missing values and allow common phone formats', () => {
  for (const value of [null, undefined, '', '  ', 'abc']) {
    assert.equal(validPhone(value), false)
    assert.equal(validEmail(value), false)
  }
  assert.ok(validPhone('+91 98765 43210'))
  assert.ok(validPhone('9876543210'))
  assert.ok(!validPhone('123456'))
  assert.ok(!validPhone('1234567890123456'))
  assert.ok(validEmail('hr+team@nova.example'))
  assert.ok(!validEmail('hr@'))
})

const columns = 'email,name,programme,cohort'

test('imports reject extra, duplicate and missing columns', () => {
  for (const header of [columns + ',status', columns + ',adminHistory', 'email,name,name,cohort', 'email,name,programme']) {
    assert.throws(() => reviewCsv(header, []), /template columns/)
  }
})

test('Excel CSV handles quoted commas, blank rows, mailto and duplicate addresses', () => {
  const rows = reviewCsv('\uFEFF' + columns + '\r\n\r\nmailto:A@example.test,"Shah, Riya",Analytics,Jul 2027\r\na@example.test,Other,Analytics,Jul 2027', [])
  assert.equal(rows[0].row, 3)
  assert.equal(rows[0].issue, '')
  assert.equal(rows[0].learner.email, 'a@example.test')
  assert.equal(rows[0].learner.name, 'Shah, Riya')
  assert.equal(rows[1].issue, 'Duplicate email')
})

test('legacy text history is ignored without losing valid events', () => {
  const event = { id: '1', action: 'enrolment' }
  const saved = JSON.stringify([{ adminHistory: 'old' }, { adminHistory: [null, event] }])
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => saved } })
  const learners = loadImportedLearners()
  assert.deepEqual(learners.map(item => item.adminHistory), [[], [event]])
})

test('verification defaults agree with the company selector and access page', () => {
  for (const company of previewCompanies) {
    const profile = previewProfile(company.id)
    assert.equal(profile.name, company.name)
    assert.equal(profile.location, company.location)
    assert.equal(new URL(profile.website).hostname, company.domain)
  }
})

test('legacy sample identity is corrected while custom profile edits survive', () => {
  const old = { name: 'Northstar Analytics', website: 'https://northstar.example', location: 'Pune', restrictInvitations: true }
  assert.deepEqual(previewProfile('primary', old), { ...previewProfile('primary'), restrictInvitations: true })
  const custom = { name: 'Custom', website: 'https://custom.example', location: 'Delhi' }
  assert.deepEqual(previewProfile('secondary', custom), custom)
})
