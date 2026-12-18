import test from 'node:test'
import assert from 'node:assert/strict'
import { addSampleApplicant, getApplicantReviewKey, loadSamplePipeline } from '../src/company/applicants/companyApplicantPreview.js'

test('sample applicant is opt-in and keeps its stage scoped to the company and job', () => {
  const store = new Map()
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: key => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, value),
  } })
  const workspace = 'maple:sample-pipeline'
  const job = { id: 'analyst', status: 'Published' }
  const draft = { id: 'draft', status: 'Draft' }

  assert.deepEqual(loadSamplePipeline(workspace, [job]), [])
  addSampleApplicant(workspace, draft)
  assert.equal(store.size, 0)

  addSampleApplicant(workspace, job)
  const [{ review }] = loadSamplePipeline(workspace, [job])
  assert.equal(review.stage, 'Applied')
  assert.equal(review.history[0].stage, 'Applied')

  const history = [...review.history, { stage: 'Interview', date: new Date().toISOString() }]
  localStorage.setItem(getApplicantReviewKey(workspace, job.id), JSON.stringify({ ...review, stage: 'Interview', history }))
  addSampleApplicant(workspace, job)
  assert.deepEqual(loadSamplePipeline(workspace, [job])[0].review.history, history)
  assert.equal(loadSamplePipeline(workspace, [job])[0].review.stage, 'Interview')
  assert.deepEqual(loadSamplePipeline('orbit:sample-pipeline', [job]), [])
  assert.deepEqual(loadSamplePipeline(workspace, [{ ...job, id: 'another-job' }]), [])
})
