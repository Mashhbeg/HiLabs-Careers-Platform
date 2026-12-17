import test, { beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { activateCompany, invitationKey, registeredCompanies, reviewCompany, transition, workspaceKey } from '../src/company-onboarding/onboarding.js'

beforeEach(() => {
  const store = new Map()
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: key => store.get(key), setItem: (key, value) => store.set(key, value),
  } })
})

function invite(data = {}, key = invitationKey) {
  localStorage.setItem(key, JSON.stringify([{ id: 'abc', status: 'Pending', expiresAt: Date.now() + 60000, ...data }]))
}

function register() {
  transition(invitationKey, 'abc', 'Pending', () => ({ status: 'Registered', registration: { admin: 'Test Admin' } }))
}

test('approval is required and activation is single use', () => {
  invite()
  register()
  assert.throws(register)
  assert.equal(registeredCompanies()[0].status, 'In review')
  assert.throws(() => activateCompany('abc'))
  reviewCompany('abc', { status: 'Active' })
  assert.throws(() => reviewCompany('abc', { status: 'Rejected' }))
  activateCompany('abc')
  assert.ok(registeredCompanies()[0].activatedAt)
  assert.throws(() => activateCompany('abc'))
})

test('rejected registrations cannot activate', () => {
  invite()
  register()
  reviewCompany('abc', { status: 'Rejected' })
  assert.equal(registeredCompanies()[0].status, 'Rejected')
  assert.throws(() => activateCompany('abc'))
})

test('pre-approved registrations skip manual review', () => {
  invite({ preApproved: true })
  register()
  activateCompany('abc')
  assert.ok(registeredCompanies()[0].activatedAt)
})

test('expired, revoked and missing invitations cannot register', () => {
  assert.throws(register)
  invite({ expiresAt: 0 })
  assert.throws(register)
  invite({ status: 'Revoked' })
  assert.throws(register)
})

test('recruiter invitations are isolated by company and cannot be reused', () => {
  const key = workspaceKey('abc') + ':recruiters'
  invite({}, key)
  const accept = storage => transition(storage, 'abc', 'Pending', () => ({ status: 'Awaiting approval' }))
  assert.throws(() => accept(workspaceKey('xyz') + ':recruiters'))
  assert.equal(accept(key).status, 'Awaiting approval')
  assert.throws(() => accept(key))
})
