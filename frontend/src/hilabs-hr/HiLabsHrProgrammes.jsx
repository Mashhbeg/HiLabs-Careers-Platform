import { useState } from 'react'

const storageKey = 'hilabs:hr:programmes'
const blank = { code: '', name: '', status: 'Active', cohorts: '' }

function loadProgrammes() {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey))
    return Array.isArray(value) ? value.filter((item) => item && typeof item.id === 'string' && typeof item.code === 'string' && typeof item.name === 'string' && ['Active', 'Completed'].includes(item.status) && typeof item.cohorts === 'string') : []
  } catch {
    return []
  }
}

export default function HiLabsHrProgrammes() {
  const [programmes, setProgrammes] = useState(loadProgrammes)
  const [draft, setDraft] = useState(null)
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const matches = programmes.filter((programme) => (
    (!status || programme.status === status)
    && `${programme.code} ${programme.name} ${programme.cohorts}`.toLowerCase().includes(search.trim().toLowerCase())
  ))

  function openEditor(programme) {
    setDraft(programme)
    setError('')
    setMessage('')
  }

  function save(event) {
    event.preventDefault()
    setError('')
    const fields = Object.fromEntries(new FormData(event.currentTarget))
    const next = { ...fields, id: draft.id || crypto.randomUUID(), code: fields.code.trim().toUpperCase(), name: fields.name.trim(), cohorts: [...new Set(fields.cohorts.split(',').map((value) => value.trim()).filter(Boolean))].join(', ') }
    if (!next.code || !next.name) return setError('Enter a programme code and name.')
    const latest = loadProgrammes()
    if (latest.some((item) => item.id !== next.id && item.code.toUpperCase() === next.code)) return setError('This programme code is already in use.')
    next.history = [...(latest.find((item) => item.id === next.id)?.history || []), { action: draft.id ? 'Programme updated' : 'Programme created', date: Date.now(), detail: `${next.code} · ${next.status} · ${next.cohorts}` }]
    const updated = draft.id ? latest.map((item) => item.id === next.id ? next : item) : [...latest, next]
    if (draft.id && !latest.some((item) => item.id === draft.id)) return setError('This programme is no longer available. Return to the list and try again.')
    try {
      localStorage.setItem(storageKey, JSON.stringify(updated))
      setProgrammes(updated)
      setDraft(null)
      setSearch('')
      setStatus('')
      setMessage('Programme saved.')
    } catch {
      setError('Could not save the programme. Please try again.')
    }
  }

  if (draft) return <form className="jobs-panel company-editor" onSubmit={save}>
    <h2>{draft.id ? 'Edit programme' : 'Create programme'}</h2>
    <div className="company-fields">
      <label>Programme code<input name="code" required maxLength={30} defaultValue={draft.code} /></label>
      <label>Programme name<input name="name" required maxLength={150} defaultValue={draft.name} /></label>
      <label>Status<select name="status" defaultValue={draft.status}><option>Active</option><option>Completed</option></select></label>
      <label>Cohort labels<input name="cohorts" maxLength={500} defaultValue={draft.cohorts} aria-describedby="cohort-help" /></label>
    </div>
    <p id="cohort-help">Separate cohort labels with commas, for example Jan 2027, Jul 2027.</p>
    {error && <p role="alert">{error}</p>}
    <div className="job-actions">
      <button type="submit" className="button job-action">Save programme</button>
      <button type="button" className="button job-save" onClick={() => setDraft(null)}>Cancel</button>
    </div>
  </form>

  return <>
    {message && <p role="status">{message}</p>}
    <div className="job-actions"><button className="button job-action" type="button" onClick={() => openEditor(blank)}>Create programme</button></div>
    <section className="jobs-panel company-fields talent-filters" aria-label="Filter programmes">
      <label>Search programmes<input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name, code or cohort" /></label>
      <label>Status<select value={status} onChange={(event) => setStatus(event.target.value)}><option value="">All statuses</option><option>Active</option><option>Completed</option></select></label>
    </section>
    <section className="jobs-panel">
      <h2>Programme catalogue</h2>
      <p role="status">{programmes.length ? `${matches.length} programme${matches.length === 1 ? '' : 's'} found` : 'No programmes yet. Create your first programme to get started.'}</p>
      <ul className="application-list">{matches.map((programme) => <li key={programme.id}>
        <div className="hr-placement-copy"><strong>{programme.name}</strong><p>{programme.code} · {programme.status}</p><p>{programme.cohorts || 'No cohort labels added'}</p></div>
        <button className="button job-save" type="button" onClick={() => openEditor(programme)} aria-label={`Edit ${programme.name}`}>Edit programme</button>
      </li>)}</ul>
      {(search || status) && <button className="button job-save" type="button" onClick={() => { setSearch(''); setStatus('') }}>Clear filters</button>}
    </section>
  </>
}
