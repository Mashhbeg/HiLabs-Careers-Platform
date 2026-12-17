import { useState } from 'react'

const storageKey = 'hilabs:admin:platform-settings'
const groups = [
  { title: 'Readiness & application rules', fields: [
    { key: 'applyThreshold', label: 'Apply completion threshold (%)', min: 0, max: 100, initial: 50 },
    { key: 'talentThreshold', label: 'Talent search threshold (%)', min: 0, max: 100, initial: 80 },
    { key: 'cooldown', label: 'Reapply cooldown (days)', min: 0, max: 365, initial: 90 },
    { key: 'applications', label: 'Applications per student per day', min: 1, max: 1000, initial: 30 },
  ] },
  { title: 'Invitations & access limits', fields: [
    { key: 'hrExpiry', label: 'HR invitation expiry (days)', min: 1, max: 30, initial: 7 },
    { key: 'companyExpiry', label: 'Company invitation expiry (days)', min: 1, max: 60, initial: 14 },
    { key: 'profileViews', label: 'Profile views per company per day', min: 10, max: 5000, initial: 200 },
    { key: 'idleTimeout', label: 'Idle session timeout (minutes)', min: 15, max: 120, initial: 30 },
  ] },
]
const fields = groups.flatMap((group) => group.fields)
const defaults = Object.fromEntries(fields.map((field) => [field.key, field.initial]))

function readSettings() {
  const value = JSON.parse(localStorage.getItem(storageKey) || 'null')
  if (!value) return { values: defaults, history: [] }
  if (!value.values || !Array.isArray(value.history)) throw new Error('Saved settings could not be read.')
  return value
}

export default function MasterAdminSettings() {
  const [initial] = useState(() => {
    try { return { record: readSettings() } } catch { return { error: 'Saved settings could not be loaded. Reload before editing.' } }
  })
  const [saved, setSaved] = useState(initial.record)
  const [draft, setDraft] = useState(initial.record?.values || defaults)
  const [reviewing, setReviewing] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState(initial.error || '')
  const changes = fields.filter((field) => Number(draft[field.key]) !== saved?.values[field.key])

  function review(event) {
    event.preventDefault()
    setError('')
    setMessage('')
    if (fields.some((field) => draft[field.key] === '' || !Number.isInteger(Number(draft[field.key])) || Number(draft[field.key]) < field.min || Number(draft[field.key]) > field.max)) {
      setError('Enter a whole number within each field’s limits.')
      return
    }
    if (Number(draft.talentThreshold) < Number(draft.applyThreshold)) {
      setError('Talent search threshold must be at least the apply completion threshold.')
      return
    }
    setReviewing(true)
  }

  function handleSave() {
    try {
      const latest = readSettings()
      if (JSON.stringify(latest.values) !== JSON.stringify(saved.values)) throw new Error('Settings changed in another tab. Reload to review the latest values.')
      const values = Object.fromEntries(fields.map((field) => [field.key, Number(draft[field.key])]))
      const record = {
        values,
        history: [...latest.history, {
          id: crypto.randomUUID(), date: new Date().toISOString(),
          changes: changes.map((field) => ({ label: field.label, before: saved.values[field.key], after: values[field.key] })),
        }],
      }
      localStorage.setItem(storageKey, JSON.stringify(record))
      setSaved(record)
      setDraft(values)
      setReviewing(false)
      setMessage('Settings saved in this browser.')
    } catch (failure) {
      setError(failure.message)
    }
  }

  return <>
    {error && <p role="alert">{error}</p>}
    {message && <p role="status">{message}</p>}
    {!initial.error && (reviewing ? <section className="jobs-panel">
      <h2>Review settings changes</h2>
      <ul className="application-list">{changes.map((field) => <li key={field.key}>
        <div className="hr-placement-copy"><strong>{field.label}</strong><p>{saved.values[field.key]} → {draft[field.key]}</p></div>
      </li>)}</ul>
      <div className="job-actions">
        <button className="button job-action" type="button" onClick={handleSave}>Confirm &amp; save</button>
        <button className="button job-save" type="button" onClick={() => { setReviewing(false); setError('') }}>Back to editing</button>
      </div>
    </section> : <form className="company-editor" onSubmit={review}>
      {groups.map((group) => <section className="jobs-panel" key={group.title}>
        <h2>{group.title}</h2>
        <div className="company-fields">{group.fields.map((field) => <label key={field.key}>
          {field.label}
          <input type="number" required step={1} min={field.min} max={field.max} value={draft[field.key]} onChange={(event) => {
            setDraft({ ...draft, [field.key]: event.target.value })
            setMessage('')
          }} aria-describedby={`setting-${field.key}`} />
          <span id={`setting-${field.key}`}>{field.min}–{field.max}</span>
        </label>)}</div>
      </section>)}
      <div className="job-actions">
        <button className="button job-action" type="submit" disabled={!changes.length}>Review changes</button>
        <button className="button job-save" type="button" disabled={!changes.length} onClick={() => { setDraft(saved.values); setError(''); setMessage('') }}>Discard changes</button>
      </div>
    </form>)}
    {saved?.history.length > 0 && <section className="jobs-panel">
      <h2>Settings history</h2>
      <ul className="application-list">{[...saved.history].reverse().map((entry) => <li key={entry.id}>
        <div className="hr-placement-copy">
          <strong>{new Date(entry.date).toLocaleString('en-IN')}</strong>
          <details><summary>View changes</summary>{entry.changes.map((change) => <p key={change.label}>{change.label} · {change.before} → {change.after}</p>)}</details>
        </div>
      </li>)}</ul>
    </section>}
  </>
}
