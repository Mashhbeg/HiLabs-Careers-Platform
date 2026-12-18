import test, { beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { readRecruiter, saveRecruiter } from '../src/company/recruiters/recruiterProfile.js'

const member = { id: 'one', name: 'Riya', email: 'riya@nova.example', status: 'Active' }
const draft = { name: ' Riya Sharma ', designation: 'Senior recruiter', phone: '+91 98765 43210' }

beforeEach(() => {
  const store = new Map()
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: key => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, value),
  } })
  localStorage.setItem('nova:recruiters', JSON.stringify([member, { ...member, id: 'two' }]))
  localStorage.setItem('orbit:recruiters', JSON.stringify([member]))
})

test('recruiter edits preserve account identity and other memberships', () => {
  saveRecruiter('nova', 'one', { ...draft, email: 'changed@example.test', status: 'Rejected' })
  assert.deepEqual(readRecruiter('nova', 'one'), { ...member, ...draft, name: 'Riya Sharma' })
  assert.deepEqual(readRecruiter('nova', 'two'), { ...member, id: 'two' })
  assert.deepEqual(readRecruiter('orbit', 'one'), member)
})

test('invalid fields and deactivated memberships cannot overwrite the profile', () => {
  assert.ok(saveRecruiter('nova', 'one', { ...draft, name: ' ' }).error)
  assert.ok(saveRecruiter('nova', 'one', { ...draft, phone: 'abc' }).error)
  assert.deepEqual(readRecruiter('nova', 'one'), member)
  localStorage.setItem('nova:recruiters', JSON.stringify([{ ...member, status: 'Inactive' }]))
  assert.throws(() => saveRecruiter('nova', 'one', draft))
})

test('standalone previews store edits separately from invited members', () => {
  saveRecruiter('nova', null, draft)
  assert.equal(readRecruiter('nova', null).name, 'Riya Sharma')
  assert.equal(readRecruiter('nova', null).phone, draft.phone)
  assert.deepEqual(readRecruiter('nova', 'one'), member)
})

test('blank phones and missing account emails block saves without changing records', () => {
  for (const phone of ['', '  ', undefined]) {
    assert.ok(saveRecruiter('nova', 'one', { ...draft, phone }).error)
    assert.ok(saveRecruiter('nova', null, { ...draft, phone }).error)
  }
  localStorage.setItem('nova:recruiters', JSON.stringify([{ ...member, email: '' }]))
  assert.ok(saveRecruiter('nova', 'one', draft).error)
  assert.equal(readRecruiter('nova', 'one').name, member.name)
})
