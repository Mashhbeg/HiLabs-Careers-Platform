import { useState } from 'react'

function InterviewCard({ job, candidate, slot, storageKey, onReview }) {
  const key = `${storageKey}:interview:${job.id}${slot ? `:${slot}` : ''}`
  const [saved, setSaved] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(key)) || null
    } catch {
      return null
    }
  })
  const [editing, setEditing] = useState(false)
  const [message, setMessage] = useState('')

  function save(event) {
    event.preventDefault()
    const data = Object.fromEntries(new FormData(event.currentTarget))
    data.location = data.location.trim()
    if (!data.location) return setMessage('Enter a meeting link or location.')
    try {
      localStorage.setItem(key, JSON.stringify(data))
      setSaved(data)
      setEditing(false)
      setMessage('Interview details saved in this browser.')
    } catch {
      setMessage('Could not save interview details in this browser.')
    }
  }

  return <article className="jobs-panel">
    <div className="company-jobs-actions">
      <div>
        <h2>{candidate.name}</h2>
        <p>{job.title}</p>
        <p>{saved ? `${saved.date} · ${saved.time} · ${saved.zone}` : 'Awaiting scheduling'}</p>
      </div>
      <div className="job-actions">
        <button className="button job-save" type="button" onClick={() => onReview(job, slot)}>View application</button>
        {!editing && <button className="button job-action" type="button" onClick={() => {
          setMessage('')
          setEditing(true)
        }}>{saved ? 'Edit interview' : 'Schedule interview'}</button>}
      </div>
    </div>
    {editing && <form className="company-editor" onSubmit={save}>
      <div className="company-fields">
        <label>Interview date<input type="date" name="date" required defaultValue={saved?.date} /></label>
        <label>Interview time<input type="time" name="time" required defaultValue={saved?.time} /></label>
        <label>Time zone<input name="zone" required defaultValue={saved?.zone ?? 'Asia/Kolkata'} /></label>
        <label>Meeting link or location<input name="location" required defaultValue={saved?.location} /></label>
      </div>
      <div className="job-actions">
        <button className="button job-action" type="submit">Save interview details</button>
        <button className="button job-save" type="button" onClick={() => {
          setMessage('')
          setEditing(false)
        }}>Cancel</button>
      </div>
    </form>}
    {message && <p role="status">{message}</p>}
    {saved && !editing && <details className="company-resume-preview">
      <summary>Preview student interview card</summary>
      <div>
        <strong>{job.title}</strong>
        <span>{saved.date} · {saved.time} · {saved.zone}</span>
        <span className="interview-location">{saved.location}</span>
      </div>
    </details>}
  </article>
}

export default function CompanyInterviews({ pipeline, storageKey, onReview }) {
  const interviews = pipeline.filter(({ review }) => review.stage === 'Interview')
  return <div className="company-editor">
    {interviews.length ? interviews.map(({ job, candidate, slot }) => (
      <InterviewCard key={`${job.id}:${slot}`} job={job} slot={slot} candidate={candidate} storageKey={storageKey} onReview={onReview} />
    )) : <section className="jobs-panel">
      <h2>No interviews yet</h2>
      <p>Move a candidate to Interview in Applicants to add scheduling details here.</p>
      <button className="button job-action" type="button" onClick={() => onReview()}>Open applicants</button>
    </section>}
  </div>
}
