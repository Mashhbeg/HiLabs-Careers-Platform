import { useState } from 'react'
import { loadImportedLearners } from './hrLearnerImport.js'
import { readOverrideRequests } from '../master-admin/adminOverrideRequests.js'

function readActivity() {
  const invitations = JSON.parse(localStorage.getItem('hilabs:hr:company-invitations') || '[]')
  const reviews = JSON.parse(localStorage.getItem('hilabs:hr:sample-company-reviews') || '{}')
  const programmes = JSON.parse(localStorage.getItem('hilabs:hr:programmes') || '[]')
  const learners = loadImportedLearners()
  return [
    ...readOverrideRequests().map((entry) => ({ id: entry.id, type: 'Override', action: 'Override request recorded', target: entry.targetId, date: entry.date, detail: entry.reason })),
    ...invitations.flatMap((entry) => [
      entry.source === 'hr'
        ? { id: entry.id, type: 'Company review', action: 'Partner created', target: entry.company, date: entry.createdAt, detail: entry.email + ' - ' + entry.registration.notes }
        : { id: entry.id, type: 'Company invitation', action: 'Invitation created', target: entry.company, date: entry.createdAt, detail: entry.email },
      ...(entry.registration && entry.source !== 'hr' ? [{ id: entry.id + '-registration', type: 'Company invitation', action: 'Company registered', target: entry.company, date: entry.registration.date, detail: entry.email }] : []),
      ...(entry.review ? [{ id: entry.id + '-review', type: 'Company review', action: entry.review.status === 'Active' ? 'Company approved' : 'Company rejected', target: entry.company, date: entry.review.date, detail: entry.review.reason }] : []),
      ...(entry.activatedAt ? [{ id: entry.id + '-activation', type: entry.source === 'hr' ? 'Company review' : 'Company invitation', action: 'Administrator activated', target: entry.company, date: entry.activatedAt, detail: entry.email }] : []),
      ...(entry.revokedAt ? [{ id: entry.id + '-revoked', type: 'Company invitation', action: 'Invitation revoked', target: entry.company, date: entry.revokedAt, detail: entry.email }] : []),
    ]),
    ...Object.entries(reviews).map(([id, review]) => ({ id, type: 'Company review', action: review.status === 'Active' ? 'Company approved' : 'Company rejected', target: id, date: review.date, detail: review.reason })),
    ...programmes.flatMap((entry) => (entry.history || []).map((event, index) => ({ id: entry.id + index, type: 'Programme', action: event.action, target: entry.name, date: event.date, detail: event.detail }))),
    ...learners.filter((entry) => entry.importedAt).map((entry) => ({ id: entry.id, type: 'Learner', action: 'Learner imported', target: entry.name, date: entry.importedAt, detail: entry.email })),
    ...learners.flatMap((entry) => (entry.adminHistory || []).map((event) => ({
      id: event.id, type: 'Learner',
      action: event.action === 'enrolment' ? 'Enrolment updated' : event.action === 'deactivate' ? 'Learner deactivated' : 'Learner reactivated',
      target: entry.name, date: event.date, detail: event.reason,
    }))),
  ].filter((event) => Number.isFinite(new Date(event.date).getTime())).sort((a, b) => new Date(b.date) - new Date(a.date))
}

export default function HiLabsHrAudit() {
  const [type, setType] = useState('')
  const [search, setSearch] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  let entries = [], error = ''
  try { entries = readActivity() } catch { error = 'Activity could not be loaded from this browser.' }
  const invalidRange = from && to && from > to
  const results = entries.filter((entry) => {
    const date = new Date(entry.date)
    const localDate = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
    return (!type || entry.type === type)
      && `${entry.target} ${entry.action} ${entry.detail}`.toLowerCase().includes(search.trim().toLowerCase())
      && (!from || localDate >= from) && (!to || localDate <= to)
  })
  return <>
    <section className="jobs-panel company-fields talent-filters" aria-label="Filter audit records">
      <label>Search activity<input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name, email or action" /></label>
      <label>Record type<select value={type} onChange={(event) => setType(event.target.value)}>
        <option value="">All types</option>
        {['Company invitation', 'Company review', 'Programme', 'Learner', 'Override'].map((name) => <option key={name}>{name}</option>)}
      </select></label>
      <label>From<input type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label>
      <label>To<input type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label>
    </section>
    {(error || invalidRange) && <p role="alert">{error || 'Choose an end date on or after the start date.'}</p>}
    {!error && !invalidRange && <section className="jobs-panel">
      <h2>Audit records</h2>
      <p role="status">{results.length} {results.length === 1 ? 'record' : 'records'} found</p>
      {!results.length && <p>No activity matches these filters.</p>}
      <ul className="application-list">{results.map((entry) => <li key={entry.type + entry.id}>
        <div className="hr-placement-copy">
          <strong>{entry.action}</strong>
          <p>{entry.target}</p>
          <time dateTime={new Date(entry.date).toISOString()}>{new Date(entry.date).toLocaleString('en-IN')}</time>
          <details><summary>View details</summary><p>{entry.detail}</p><p>Recorded in this browser</p></details>
        </div>
        <span className="application-status">{entry.type}</span>
      </li>)}</ul>
    </section>}
    {(type || search || from || to) && <div className="job-actions"><button className="button job-save" type="button" onClick={() => { setType(''); setSearch(''); setFrom(''); setTo('') }}>Clear filters</button></div>}
  </>
}
