import { useState } from 'react'
import { overrideStorageKey, readOverrideRequests } from './adminOverrideRequests.js'

export default function MasterAdminOverride() {
  const [requests, setRequests] = useState(() => {
    try { return readOverrideRequests() } catch { return [] }
  })
  const [draft, setDraft] = useState(null)
  const [formValues, setFormValues] = useState({})
  const [confirmation, setConfirmation] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  function review(event) {
    event.preventDefault()
    const fields = Object.fromEntries(new FormData(event.currentTarget))
    const targetId = fields.targetId.trim()
    const company = fields.company.trim()
    const reason = fields.reason.trim()
    if (!targetId || !company || reason.length < 20) {
      setError('Enter a target ID, company, and a reason of at least 20 characters.')
      return
    }
    setDraft({ targetId, company, reason })
    setFormValues({ targetId, company, reason })
    setConfirmation('')
    setError('')
    setMessage('')
  }

  function save(event) {
    event.preventDefault()
    if (confirmation.trim() !== draft.targetId) return setError('Enter the exact target ID to confirm.')
    try {
      const latest = readOverrideRequests()
      if (latest.some((entry) => entry.targetId === draft.targetId && entry.status === 'Awaiting verification')) {
        throw new Error('A request for this target is already awaiting verification.')
      }
      const next = [{
        ...draft,
        id: crypto.randomUUID(),
        date: new Date().toISOString(),
        action: 'Reopen application',
        status: 'Awaiting verification',
      }, ...latest]
      localStorage.setItem(overrideStorageKey, JSON.stringify(next))
      setRequests(next)
      setDraft(null)
      setFormValues({})
      setMessage('Override request recorded. Target verification and application changes require backend integration.')
    } catch (failure) {
      setError(failure.message)
    }
  }

  return <>
    <section className="jobs-panel">
      <h2>Exceptional application changes</h2>
      <p>Record a reason and review the request before confirmation.</p>
      <p>Target status and affected recipients will be verified during backend integration.</p>
    </section>
    {error && <p role="alert">{error}</p>}
    {message && <p role="status">{message}</p>}
    {draft ? <form className="jobs-panel company-editor" onSubmit={save}>
      <h2>Review override request</h2>
      <div className="company-fields">
        <div><h3>Target</h3><p>Application · {draft.targetId}</p></div>
        <div><h3>Company</h3><p>{draft.company}</p></div>
        <div><h3>Requested action</h3><p>Reopen application</p></div>
        <div><h3>Verification status</h3><p>Awaiting verification</p></div>
      </div>
      <div><h3>Reason</h3><p className="application-letter">{draft.reason}</p></div>
      <label>Confirm target ID<input required value={confirmation} onChange={(event) => setConfirmation(event.target.value)} autoComplete="off" spellCheck={false} /></label>
      <div className="job-actions">
        <button type="submit" className="button job-action" disabled={confirmation.trim() !== draft.targetId}>Record override request</button>
        <button type="button" className="button job-save" onClick={() => { setDraft(null); setError('') }}>Back to editing</button>
      </div>
    </form> : <form key={requests.length} className="jobs-panel company-editor" onSubmit={review}>
      <h2>Select target</h2>
      <div className="company-fields">
        <label>Target type<input readOnly value="Application" /></label>
        <label>Target ID<input name="targetId" defaultValue={formValues.targetId} required maxLength={100} autoComplete="off" /></label>
        <label>Company<input name="company" defaultValue={formValues.company} required maxLength={150} /></label>
        <label>Requested action<input readOnly value="Reopen application" /></label>
      </div>
      <label>Reason<textarea name="reason" defaultValue={formValues.reason} required minLength={20} maxLength={2000} rows={4} /></label>
      <div className="job-actions"><button type="submit" className="button job-action">Review override</button></div>
    </form>}
    <section className="jobs-panel">
      <h2>Recorded requests</h2>
      {!requests.length && <p>No override requests recorded.</p>}
      <ul className="application-list">{requests.map((entry) => <li key={entry.id}>
        <div className="hr-placement-copy">
          <strong>{entry.targetId} · {entry.action}</strong>
          <p>{entry.company}</p>
          <p>{new Date(entry.date).toLocaleString('en-IN')}</p>
          <details><summary>View reason</summary><p className="application-letter">{entry.reason}</p></details>
        </div>
        <span className="application-status">{entry.status}</span>
      </li>)}</ul>
    </section>
  </>
}
