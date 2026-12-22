import test from 'node:test'
import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { request } from '../src/services/studentProfile.js'

const token = (sub, role, sequence) => `test.${Buffer.from(JSON.stringify({ sub, role, sequence })).toString('base64url')}.test`

test('refresh keeps each browser tab on its original account', async t => {
  const student = token('student-a', 'STUDENT', 1)
  const renewed = token('student-a', 'STUDENT', 2)
  const company = token('company-b', 'COMPANY_USER', 1)
  const values = new Map([['studentAccessToken', student], ['studentSessionRole', 'STUDENT']])
  const original = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: {
    getItem: key => values.get(key),
    setItem: (key, value) => values.set(key, value),
  } })
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'sessionStorage', original)
    else delete globalThis.sessionStorage
  })

  const calls = []
  let refreshResult = company
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const path = new URL(url).pathname
    calls.push([path, options.headers.get('Authorization')])
    if (path.endsWith('/auth/refresh')) {
      assert.deepEqual(JSON.parse(options.body), { expectedUserId: 'student-a' })
      return Response.json({ accessToken: refreshResult })
    }
    if (options.headers.get('Authorization') === `Bearer ${renewed}`) return Response.json({ data: [] })
    return Response.json({ message: 'Access token expired' }, { status: 401 })
  })

  await assert.rejects(request('/students/me/interviews', { accessToken: student }), { status: 401 })
  assert.equal(values.get('studentAccessToken'), student)
  assert.equal(calls.length, 2)
  assert.ok(calls.every(([, auth]) => auth !== `Bearer ${company}`))

  refreshResult = renewed
  await request('/students/me/interviews', { accessToken: student })
  assert.equal(values.get('studentAccessToken'), renewed)
  assert.equal(calls.at(-1)[1], `Bearer ${renewed}`)

  values.set('studentAccessToken', company)
  await assert.rejects(request('/students/me/interviews', { accessToken: company }), { status: 401 })
})
