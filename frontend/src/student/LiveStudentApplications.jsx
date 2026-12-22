import { useEffect, useRef, useState } from 'react'
import PageHeading from '../shared/PageHeading.jsx'
import LiveStudentOffer from './LiveStudentOffer.jsx'
import { getDiscoverJob } from '../services/jobs.js'
import { applicationStageLabel, getApplicationResumes, getStudentApplication, listStudentApplications, submitApplication } from '../services/applications.js'

const dateLabel = date => new Date(date).toLocaleDateString('en-IN')

export default function LiveStudentApplications({ accessToken, review, recordId, onOpenResumeLibrary }) {
  const [load, setLoad] = useState(null)
  const [attempt, setAttempt] = useState(0)
  const [saving, setSaving] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const [selectedResumeId, setSelectedResumeId] = useState('')
  const inFlight = useRef(false)
  const submission = useRef(null)
  const resumes = load?.resumes
  const resume = resumes?.find(record => record.id === selectedResumeId) ?? resumes?.find(record => record.isCurrent) ?? resumes?.[0]

  useEffect(() => {
    let active = true
    let request
    if (review && recordId) {
      request = Promise.all([getDiscoverJob(accessToken, recordId), getApplicationResumes(accessToken)])
        .then(([job, resumes]) => ({ job, resumes }))
    } else if (recordId && !review) {
      request = getStudentApplication(accessToken, recordId).then(application => ({ application }))
    } else {
      request = listStudentApplications(accessToken).then(records => ({ records }))
    }
    request.then(data => {
      if (active) setLoad({ ...data, attempt })
    }).catch(error => {
      if (active) setLoad({ error: error.message, attempt })
    })
    return () => { active = false }
  }, [accessToken, attempt, recordId, review])

  async function apply(event) {
    event.preventDefault()
    if (inFlight.current) return
    if (!resume) {
      setSubmitError('Add a resume in Resume Library and wait for its security scan to pass before submitting.')
      return
    }
    const coverLetter = String(new FormData(event.currentTarget).get('coverLetter') ?? '').trim()
    const body = { resumeId: resume.id, ...(coverLetter && { coverLetter }) }
    const fingerprint = JSON.stringify(body)
    if (submission.current?.fingerprint !== fingerprint) {
      submission.current = { fingerprint, key: crypto.randomUUID() }
    }
    inFlight.current = true
    setSaving(true)
    setSubmitError('')
    try {
      const application = await submitApplication(accessToken, recordId, body, submission.current.key)
      if (window.location.hash === `#apply/${recordId}`) window.location.hash = `applications/${application.id}`
    } catch (error) {
      setSubmitError(error.message)
    } finally {
      inFlight.current = false
      setSaving(false)
    }
  }

  const heading = review ? 'Review application' : recordId ? 'Application details' : 'My applications'
  if (!load || load.attempt !== attempt || load.error) return <div className="discover-jobs">
    <section className="jobs-panel">
      <PageHeading>{heading}</PageHeading>
      {load?.attempt === attempt && load.error ? <>
        <p role="alert">{load.error}</p>
        <button type="button" className="button job-save" onClick={() => setAttempt(value => value + 1)}>Try again</button>
        <a className="button job-save" href="#applications">My applications</a>
      </> : <p role="status">Loading…</p>}
    </section>
  </div>

  if (load.job) {
    const { job } = load
    return <div className="discover-jobs">
      <a className="jobs-back" href={`#jobs/${job.id}`}>← Back to job details</a>
      <section className="jobs-panel">
        <PageHeading>{heading}</PageHeading>
        <h2>{job.title}</h2>
        <p>{job.company}</p>
        <p>Applications require a profile that is at least 50% complete and a resume that has passed its security scan.</p>
        <a href="#profile">Review my profile</a>
      </section>
      <form className="jobs-panel company-editor" onSubmit={apply}>
        <h2>Resume to submit</h2>
        {resume ? <label>Resume
          <select value={resume.id} onChange={event => setSelectedResumeId(event.target.value)} disabled={saving}>
            {resumes.map(record => <option key={record.id} value={record.id}>
              {record.filename || 'Resume'}{record.isCurrent ? ' (current)' : ''}
            </option>)}
          </select>
        </label> : <p>No resume has passed its security scan yet.</p>}
        <label>Cover letter (optional)<textarea name="coverLetter" rows={5} maxLength={5000} disabled={saving} /></label>
        {submitError && <p role="alert">{submitError}</p>}
        <div className="job-actions">
          <button className="button job-action" type="submit" disabled={saving}>{saving ? 'Submitting…' : 'Submit application'}</button>
          <a className="button job-save" href="#profile" onClick={onOpenResumeLibrary}>Open Resume Library</a>
          {submitError && <a className="button job-save" href="#applications">My applications</a>}
        </div>
      </form>
    </div>
  }

  if (load.application) {
    const application = load.application
    return <div className="discover-jobs">
      <a className="jobs-back" href="#applications">← Back to My applications</a>
      <section className="jobs-panel">
        <PageHeading>{application.jobTitle}</PageHeading>
        <p>{application.companyName} · Applied {dateLabel(application.appliedAt)}</p>
        <span className="application-status">{applicationStageLabel(application.stage)}</span>
      </section>
      {['OFFERED', 'HIRED', 'WITHDRAWN', 'REJECTED'].includes(application.stage) &&
        <LiveStudentOffer accessToken={accessToken} applicationId={application.id} />}
      <section className="jobs-panel">
        <h2>Application history</h2>
        <ol className="application-timeline">{application.history?.map((entry, index) => (
          <li key={index} className="is-complete"><strong>{applicationStageLabel(entry.toStage)}</strong>
            <span>{dateLabel(entry.createdAt)}</span>
            {entry.messageToCandidate && <p>{entry.messageToCandidate}</p>}
          </li>
        ))}</ol>
      </section>
    </div>
  }

  return <div className="discover-jobs">
    <section className="jobs-panel">
      <PageHeading>My applications</PageHeading>
      {load.records.length ? <ul className="application-list">{load.records.map(application => <li key={application.id}>
        <div><strong>{application.jobTitle}</strong><p>{application.companyName}</p></div>
        <div className="job-actions">
          <span className="application-status">{applicationStageLabel(application.stage)}</span>
          <a className="button job-save" href={`#applications/${application.id}`}>View application</a>
        </div>
      </li>)}</ul> : <>
        <p>You haven’t applied to any jobs yet.</p>
        <a className="button job-action" href="#jobs">Discover jobs</a>
      </>}
    </section>
  </div>
}
