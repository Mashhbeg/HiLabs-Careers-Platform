import { useState } from 'react'

import { getApplicantReviewKey, loadReview, stages } from './companyApplicantPreview.js'

function dateLabel(date) {
  return new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }).format(new Date(date))
}

export default function CompanyApplicants({ job, storageKey, applicants, initialSlot, onBack, onAddSample }) {
  const [records, setRecords] = useState(() => applicants.map(({ review }) => review))
  const [selected, setSelected] = useState(initialSlot ?? null)
  const key = getApplicantReviewKey(storageKey, job?.id, selected)
  const record = records[selected]
  const [stageFilter, setStageFilter] = useState('All stages')
  const [note, setNote] = useState('')
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const candidate = applicants[selected]?.candidate

  function persist(next, message, slot = selected) {
    setNotice('')
    setError('')
    try {
      localStorage.setItem(getApplicantReviewKey(storageKey, job.id, slot), JSON.stringify(next))
      setRecords((current) => current.map((entry, index) => index === slot ? next : entry))
      setNotice(message)
      return true
    } catch {
      setError('This browser couldn’t save your changes.')
      return false
    }
  }

  function saveNote(event) {
    event.preventDefault()
    const text = note.trim()
    if (!text) return
    const latest = loadReview(key) || record
    const entry = { id: crypto.randomUUID(), date: new Date().toISOString(), text }
    if (persist({ ...latest, notes: [entry, ...latest.notes] }, 'Private note saved.')) setNote('')
  }

  function advanceCandidate() {
    const latest = loadReview(key) || record
    const stage = stages[stages.indexOf(record.stage) + 1]
    if (!stage) return
    if (latest.stage !== record.stage) {
      setRecords((entries) => entries.map((entry, index) => index === selected ? latest : entry))
      setNotice('The stage was updated in another tab. Review the current stage and try again.')
      return
    }
    persist({ ...latest, stage, history: [...latest.history, { stage, date: new Date().toISOString() }] }, `Candidate moved to ${stage}.`)
  }

  if (!job) return <section className="jobs-panel">
    <h2>No published jobs yet</h2>
    <p>Publish a job before reviewing applicants.</p>
    <button className="button job-action" type="button" onClick={onBack}>Company jobs</button>
  </section>

  const feedback = <>
    {error && <p className="inline-state state-error" role="alert">{error}</p>}
    {notice && <p className="inline-state state-success" role="status">{notice}</p>}
  </>

  if (selected !== null && record) {
    const nextStage = stages[stages.indexOf(record.stage) + 1]
    return <>
      <div className="job-actions"><button className="button job-save" type="button" onClick={() => {
        setSelected(null)
        setNote('')
        setNotice('')
        setError('')
      }}>← Back to applicants</button></div>
      <section className="jobs-panel">
        <div className="jobs-results"><h2>{candidate.name}</h2><span className="application-status">{record.stage}</span></div>
        <p>{candidate.headline} · {candidate.programme}</p>
        <p>Applied for {job.title}</p>
        <ul className="job-tags">{candidate.skills.map((skill) => <li key={skill}>{skill}</li>)}</ul>
      </section>
      {feedback}
      <div className="job-detail-grid">
        <section className="jobs-panel">
          <h2>Submitted resume</h2>
          <details className="company-resume-preview">
            <summary>View resume preview</summary>
            <div>
              <strong>{candidate.name}</strong>
              <p>{candidate.headline} · {candidate.programme}</p>
              <p>{candidate.project}</p>
              <p>Skills: {candidate.skills.join(', ')}</p>
            </div>
          </details>
        </section>
        <section className="jobs-panel">
          <h2>Next stage</h2>
          {nextStage ? <>
            <p>Current stage: {record.stage}</p>
            <button className="button job-action" type="button" onClick={advanceCandidate}>Move to {nextStage}</button>
          </> : <p>This candidate has reached the final stage.</p>}
        </section>
      </div>
      <form className="jobs-panel company-editor" onSubmit={saveNote}>
        <h2>Private recruiter notes</h2>
        <label>Add a note<textarea value={note} onChange={(event) => setNote(event.target.value)} rows={3} maxLength={2000} /></label>
        <button className="button job-action" type="submit" disabled={!note.trim()}>Save note</button>
        {record.notes.length > 0 && <ul className="application-list">{record.notes.map((entry) => (
          <li key={entry.id}><p className="application-letter">{entry.text}</p><small>{dateLabel(entry.date)}</small></li>
        ))}</ul>}
      </form>
      <section className="jobs-panel">
        <h2>Application history</h2>
        <ol className="application-timeline">{record.history.map(({ stage, date }) => (
          <li key={stage} className="is-complete"><strong>{stage}</strong><span>{dateLabel(date)}</span></li>
        ))}</ol>
      </section>
    </>
  }

  return <>
    <section className="jobs-panel">
      <div className="jobs-results">
        <div><h2>Applicants</h2><p>{job.title}</p></div>
        {records.some(Boolean) && <label className="application-filter">Stage
          <select value={stageFilter} onChange={(event) => setStageFilter(event.target.value)}>
            {['All stages', ...stages].map((stage) => <option key={stage}>{stage}</option>)}
          </select>
        </label>}
      </div>
      {records.some(Boolean) ? (
        <ul className="application-list">{records.map((entry, slot) => {
          if (!entry || (stageFilter !== 'All stages' && stageFilter !== entry.stage)) return null
          const applicant = applicants[slot].candidate
          return <li key={slot}>
            <div><strong>{applicant.name}</strong><p>{applicant.programme}</p></div>
            <div className="job-actions"><span className="application-status">{entry.stage}</span>
              <button className="button job-action" type="button" onClick={() => {
                setSelected(slot)
                setNotice('')
                setError('')
              }}>Review candidate</button>
            </div>
          </li>
        })}</ul>
      ) : <>
        <p>No applications for this opening yet.</p>
        {onAddSample && <div className="job-actions">
          <button className="button job-action" type="button" onClick={onAddSample}>Add sample applicant</button>
        </div>}
      </>}
      {stageFilter !== 'All stages' && !records.some((entry) => entry?.stage === stageFilter) && <p>No applicants in this stage.</p>}
    </section>
    {feedback}
  </>
}
