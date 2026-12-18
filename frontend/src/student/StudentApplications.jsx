import PageHeading from '../shared/PageHeading.jsx'
import { useEffect, useRef, useState } from 'react'
import { sampleJobs } from './sampleJobs.js'

const sampleResume = 'Student Resume.pdf'
const stages = ['Applied', 'Under review', 'Shortlisted', 'Interview', 'Offered', 'Hired']

function readApplications(storageKey) {
  if (!storageKey) return []
  try {
    const entries = JSON.parse(localStorage.getItem(storageKey))
    return Array.isArray(entries) ? entries : []
  } catch {
    return []
  }
}

function formatDate(value) {
  return new Date(value).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
}

export default function StudentApplications({ studentId, destination, review, jobId }) {
  const storageKey = studentId ? `hilabsPreviewApplications:${studentId}` : null
  const [applications, setApplications] = useState(() => readApplications(storageKey))
  const [filter, setFilter] = useState('all')
  const [notice, setNotice] = useState('')
  const [storageError, setStorageError] = useState(false)
  const title = useRef(null)
  const job = sampleJobs.find((item) => item.id === jobId)
  const application = applications.find((item) => item.jobId === jobId)

  useEffect(() => {
    title.current?.focus()
  }, [destination, review, jobId])

  function persist(entries) {
    if (!storageKey) return false
    try {
      localStorage.setItem(storageKey, JSON.stringify(entries))
      setApplications(entries)
      setStorageError(false)
      return true
    } catch {
      setStorageError(true)
      return false
    }
  }

  function submitApplication(event) {
    event.preventDefault()
    if (!job || application) return
    const entries = readApplications(storageKey)
    if (entries.some((item) => item.jobId === job.id)) {
      setApplications(entries)
      window.location.hash = `applications/${job.id}`
      return
    }
    const coverLetter = String(new FormData(event.currentTarget).get('coverLetter') || '').trim()
    if (persist([{ jobId: job.id, submittedAt: new Date().toISOString(), coverLetter }, ...entries])) {
      setNotice('Application saved in this browser.')
      window.location.hash = `applications/${job.id}`
    }
  }

  function withdrawApplication() {
    if (!application || application.withdrawnAt || !window.confirm('Withdraw this application?')) return
    const entries = readApplications(storageKey)
    if (persist(entries.map((item) => item.jobId === jobId && !item.withdrawnAt
      ? { ...item, withdrawnAt: new Date().toISOString() }
      : item))) {
      setNotice('Application withdrawn.')
    }
  }

  const feedback = <>
    {storageError && <p className="inline-state state-error" role="alert">This browser could not save the change. Try again.</p>}
    {notice && <p className="inline-state state-success" role="status">{notice}</p>}
  </>
  const heading = (label, subtitle) => <header className="jobs-heading"><PageHeading ref={title} tabIndex={-1}>{label}</PageHeading><p>{subtitle}</p></header>

  if (destination === 'notifications') {
    const updates = applications.flatMap((item) => {
      const listing = sampleJobs.find((sample) => sample.id === item.jobId)
      if (!listing) return []
      const events = [{ type: 'Application submitted', date: item.submittedAt }]
      if (item.withdrawnAt) events.push({ type: 'Application withdrawn', date: item.withdrawnAt })
      return events.map((event) => ({ ...event, listing }))
    }).sort((first, second) => second.date.localeCompare(first.date))

    return <div className="discover-jobs">
      {heading('Notifications', 'Keep up with your application activity.')}
      <section className="jobs-panel" aria-labelledby="recent-updates-title">
        <h2 id="recent-updates-title">Recent updates</h2>
        {updates.length ? <ul className="application-list">{updates.map(({ type, date, listing }) => (
          <li key={`${listing.id}-${type}`}>
            <div>
              <strong>{type}</strong>
              <p>{listing.title} · {listing.company} · {formatDate(date)}</p>
            </div>
            <a className="button job-action" href={`#applications/${listing.id}`} aria-label={`View application: ${listing.title}`}>View application</a>
          </li>
        ))}</ul> : <>
          <p>No updates yet. Application activity will appear here after you apply.</p>
          <a className="button job-action" href="#jobs">Discover jobs</a>
        </>}
      </section>
    </div>
  }

  if (destination === 'interviews') {
    const previewJob = sampleJobs[0]
    return <div className="discover-jobs">
      {heading('Interviews', 'Follow applications that reach the interview stage.')}
      <section className="jobs-panel">
        <h2>No interviews yet</h2>
        <p>When a recruiter moves your application to Interview, you’ll see it here. The employer will contact you to arrange the time.</p>
        <a className="button job-action" href="#applications">View my applications</a>
      </section>
      <details className="jobs-panel interview-template">
        <summary>Preview an interview card</summary>
        <article className="interview-preview" aria-label="Interview card preview">
          <div className="jobs-results">
            <h2>{previewJob.title}</h2>
            <span className="application-status">Interview</span>
          </div>
          <p>{previewJob.company} · {previewJob.location} · {previewJob.mode}</p>
          <div className="interview-next-step">
            <strong>Scheduling</strong>
            <p>The recruiter will contact you to confirm the date, time, and format.</p>
          </div>
        </article>
      </details>
    </div>
  }

  if (review && job) {
    return <div className="discover-jobs">
      <a className="jobs-back" href={`#jobs/${job.id}`}>← Back to job details</a>
      {heading('Review application', `${job.title} · ${job.company}`)}
      {feedback}
      <form className="jobs-panel application-review" onSubmit={submitApplication}>
        <h2>Resume to submit</h2>
        <strong>{sampleResume}</strong>
        <p>Preview mode. Your application is saved in this browser. The employer won’t receive it.</p>
        {application ? <a className="button job-action" href={`#applications/${job.id}`}>View application</a> : <>
          <label className="field">Cover letter (optional)<textarea name="coverLetter" rows="4" maxLength={2000} placeholder="Introduce yourself and explain why you’re interested." /></label>
          <button className="button job-action" type="submit" disabled={!storageKey}>Submit application</button>
        </>}
      </form>
    </div>
  }

  if (!review && application && job) {
    return <div className="discover-jobs">
      <a className="jobs-back" href="#applications">← Back to My applications</a>
      {heading('Application timeline', `${job.title} · ${job.company}`)}
      {feedback}
      <section className="jobs-panel">
        <h2>{application.withdrawnAt ? 'Withdrawn' : 'Applied'}</h2>
        <p>Submitted {formatDate(application.submittedAt)} · {sampleResume}</p>
        <ol className="application-timeline">
          {stages.map((stage, index) => <li key={stage} className={index === 0 ? 'is-complete' : ''}>
            <strong>{stage}</strong>
            <span>{index === 0 ? formatDate(application.submittedAt) : application.withdrawnAt ? 'Not reached' : 'Pending'}</span>
          </li>)}
          {application.withdrawnAt && <li className="is-complete"><strong>Withdrawn</strong><span>{formatDate(application.withdrawnAt)}</span></li>}
        </ol>
        {!application.withdrawnAt && <div className="job-actions">
          <button type="button" className="button job-save" onClick={withdrawApplication}>Withdraw application</button>
        </div>}
      </section>
      {application.coverLetter && <section className="jobs-panel"><h2>Submitted cover letter</h2><p className="application-letter">{application.coverLetter}</p></section>}
    </div>
  }

  if (jobId) return <div className="discover-jobs">
    {heading('Application not found', 'Choose a job or open an application from your tracker.')}
    <a className="jobs-back" href="#applications">Go to My applications</a>
  </div>

  const visible = applications.filter((item) => filter === 'all' || (filter === 'withdrawn' ? item.withdrawnAt : !item.withdrawnAt))
  return <div className="discover-jobs">
    {heading('My applications', 'Track your applications and see where each one stands.')}
    <section className="jobs-panel">
      <div className="jobs-results">
        <h2>Application tracker</h2>
        <label className="application-filter">Status
          <select value={filter} onChange={(event) => setFilter(event.target.value)}>
            <option value="all">All applications</option>
            <option value="active">In progress</option>
            <option value="withdrawn">Withdrawn</option>
          </select>
        </label>
      </div>
      {visible.length ? <ul className="application-list">{visible.map((item) => {
        const listing = sampleJobs.find((sample) => sample.id === item.jobId)
        if (!listing) return null
        return <li key={item.jobId}>
          <div><strong>{listing.title}</strong><p>{listing.company} · {formatDate(item.submittedAt)}</p></div>
          <div className="job-actions"><span className="application-status">{item.withdrawnAt ? 'Withdrawn' : 'Applied'}</span>
            <a className="button job-action" href={`#applications/${item.jobId}`}>View timeline</a></div>
        </li>
      })}</ul> : <>
        <p>{applications.length ? 'No applications match this filter.' : 'You haven’t applied for any jobs yet.'}</p>
        {!applications.length && <a className="button job-action" href="#jobs">Discover jobs</a>}
      </>}
    </section>
  </div>
}
