import { useState } from 'react'
import { learnerStorageKey, loadImportedLearners } from '../hilabs-hr/hrLearnerImport.js'

export default function MasterAdminStudents() {
  const [learners, setLearners] = useState(() => {
    try { return loadImportedLearners() } catch { return [] }
  })
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const [selectedId, setSelectedId] = useState(null)
  const [action, setAction] = useState(null)
  const [feedback, setFeedback] = useState(null)
  const selected = learners.find((learner) => learner.id === selectedId)
  const matches = learners.filter((learner) => (
    (!status || (learner.status || 'Active') === status)
    && `${learner.name} ${learner.email} ${learner.programme} ${learner.cohort}`.toLowerCase().includes(search.trim().toLowerCase())
  ))

  function submit(event) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    try {
      const latest = loadImportedLearners()
      const learner = latest.find((entry) => entry.id === selectedId)
      if (!learner) throw new Error('This learner is unavailable. Return to the list and try again.')
      const reason = fields.get('reason').trim()
      if (reason.length < 10) throw new Error('Enter a reason of at least 10 characters.')
      const changes = action === 'enrolment' ? {
        programme: fields.get('programme').trim(),
        cohort: fields.get('cohort').trim(),
      } : { status: action === 'deactivate' ? 'Inactive' : 'Active' }
      if (action === 'enrolment' && (!changes.programme || !changes.cohort)) throw new Error('Enter a programme and cohort.')
      if (action === 'deactivate' && learner.status === 'Inactive') throw new Error('This learner is already inactive.')
      if (action === 'reactivate' && learner.status !== 'Inactive') throw new Error('This learner is already active.')
      const history = [...(learner.adminHistory || []), {
        id: crypto.randomUUID(), action, reason, date: Date.now(),
        before: { programme: learner.programme, cohort: learner.cohort, status: learner.status || 'Active' },
        after: { programme: learner.programme, cohort: learner.cohort, status: learner.status || 'Active', ...changes },
      }]
      const next = latest.map((entry) => entry.id === selectedId ? { ...entry, ...changes, adminHistory: history } : entry)
      localStorage.setItem(learnerStorageKey, JSON.stringify(next))
      setLearners(next)
      setAction(null)
      setFeedback({ message: 'Learner record updated.' })
    } catch (error) {
      setFeedback({ error: true, message: error.message })
    }
  }

  function openAction(next) {
    setAction(next)
    setFeedback(null)
  }

  return <>
    {feedback && <p role={feedback.error ? 'alert' : 'status'}>{feedback.message}</p>}
    {selected ? <>
      <div className="job-actions"><button className="button job-save" type="button" onClick={() => { setSelectedId(null); setAction(null); setFeedback(null) }}>Back to learners</button></div>
      <section className="jobs-panel">
        <div className="company-jobs-actions"><h2>{selected.name}</h2><span className="application-status">{selected.status || 'Active'}</span></div>
        <p>{selected.email}</p>
        <p>{selected.programme} · {selected.cohort}</p>
        <p>Profile readiness · {selected.readiness ?? 0}%</p>
        {!action && <div className="job-actions">
          <button className="button job-save" type="button" onClick={() => openAction('enrolment')}>Edit enrolment</button>
          <button className="button job-save" type="button" onClick={() => openAction(selected.status === 'Inactive' ? 'reactivate' : 'deactivate')}>{selected.status === 'Inactive' ? 'Reactivate learner' : 'Deactivate learner'}</button>
        </div>}
      </section>
      {action && <form className="jobs-panel company-editor" onSubmit={submit}>
        <h2>{action === 'enrolment' ? 'Edit enrolment' : action === 'deactivate' ? 'Deactivate learner' : 'Reactivate learner'}</h2>
        {action === 'enrolment' && <div className="company-fields">
          <label>Programme<input name="programme" defaultValue={selected.programme} maxLength={150} required /></label>
          <label>Cohort<input name="cohort" defaultValue={selected.cohort} maxLength={100} required /></label>
        </div>}
        <label>Reason<textarea name="reason" required minLength={10} maxLength={1000} rows={3} /></label>
        <div className="job-actions">
          <button className="button job-action" type="submit">{action === 'enrolment' ? 'Save enrolment' : 'Confirm change'}</button>
          <button className="button job-save" type="button" onClick={() => setAction(null)}>Cancel</button>
        </div>
      </form>}
      {selected.adminHistory?.length > 0 && <section className="jobs-panel">
        <h2>Record history</h2>
        <ul className="application-list">{[...selected.adminHistory].reverse().map((entry) => <li key={entry.id}>
          <div className="hr-placement-copy">
            <strong>{entry.action === 'enrolment' ? 'Enrolment updated' : entry.action === 'deactivate' ? 'Learner deactivated' : 'Learner reactivated'}</strong>
            <p>{new Date(entry.date).toLocaleString('en-IN')}</p>
            <p>{entry.reason}</p>
            <details><summary>View change</summary><p>Before · {entry.before.programme} · {entry.before.cohort} · {entry.before.status}</p><p>After · {entry.after.programme} · {entry.after.cohort} · {entry.after.status}</p></details>
          </div>
        </li>)}</ul>
      </section>}
    </> : <>
      <section className="jobs-panel company-fields talent-filters">
        <label>Search learners<input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name, email, programme or cohort" /></label>
        <label>Status<select value={status} onChange={(event) => setStatus(event.target.value)}><option value="">All statuses</option><option>Active</option><option>Inactive</option></select></label>
      </section>
      <section className="jobs-panel">
        <h2>All learners</h2>
        <p role="status">{matches.length} learner{matches.length === 1 ? '' : 's'} found</p>
        {!matches.length && <p>{learners.length ? 'No learners match your filters.' : 'Learners imported through HiLabs HR will appear here.'}</p>}
        <ul className="application-list">{matches.map((learner) => <li key={learner.id}>
          <div className="hr-placement-copy"><strong>{learner.name}</strong><p>{learner.programme} · {learner.cohort}</p></div>
          <div className="job-actions"><span className="application-status">{learner.status || 'Active'}</span><button className="button job-save" type="button" onClick={() => setSelectedId(learner.id)} aria-label={`Manage ${learner.name}`}>Manage learner</button></div>
        </li>)}</ul>
      </section>
    </>}
  </>
}
