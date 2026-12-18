import { useState } from 'react'
import { validEmail, validPhone, phoneMessage } from '../shared/contact.js'

const storageKey = 'hilabs:admin:staff'

function readStaff() {
  const saved = JSON.parse(localStorage.getItem(storageKey) || '[]')
  if (!Array.isArray(saved)) throw new Error('Staff records could not be read.')
  return saved
}

export default function MasterAdminStaff() {
  const [staff, setStaff] = useState(() => {
    try { return readStaff() } catch { return [] }
  })
  const [editing, setEditing] = useState(null)
  const [creating, setCreating] = useState(false)
  const [deactivating, setDeactivating] = useState(null)
  const [search, setSearch] = useState('')
  const [feedback, setFeedback] = useState(null)
  const visible = staff.filter((entry) => `${entry.name} ${entry.email}`.toLowerCase().includes(search.trim().toLowerCase()))

  function save(next, message) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(next))
      setStaff(next)
      setFeedback({ message })
      setCreating(false)
      setEditing(null)
      setDeactivating(null)
    } catch {
      setFeedback({ error: true, message: 'Could not save staff changes. Please try again.' })
    }
  }

  function submit(event) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    try {
      const latest = readStaff()
      const name = fields.get('name').trim()
      const email = fields.get('email').trim().toLowerCase()
      const phone = fields.get('phone').trim()
      const companies = [...new Set(fields.get('companies').split(',').map((name) => name.trim()).filter(Boolean))]
      if (!name || !validEmail(email)) throw new Error('Enter a name and valid email.')
      if (!validPhone(phone)) throw new Error(phoneMessage)
      if (latest.some((entry) => entry.email === email && entry.id !== editing?.id)) throw new Error('A staff record already uses this email.')
      if (editing && !latest.some((entry) => entry.id === editing.id)) throw new Error('This staff record is unavailable. Reopen the list.')
      const conflicting = latest.find((entry) => entry.id !== editing?.id && entry.status !== 'Inactive' && entry.companies.some((company) => companies.some((name) => name.toLowerCase() === company.toLowerCase())))
      if (conflicting) throw new Error(`A company is already assigned to ${conflicting.name}. Update that assignment first.`)
      const record = { ...(editing || {}), id: editing?.id || crypto.randomUUID(), name, email, phone, companies, status: editing?.status || 'Pending activation' }
      save(editing ? latest.map((entry) => entry.id === record.id ? record : entry) : [...latest, record], editing ? 'Staff details saved.' : 'Staff record created. Activation email delivery will be available after backend integration.')
    } catch (error) {
      setFeedback({ error: true, message: error.message })
    }
  }

  function deactivate(event) {
    event.preventDefault()
    try {
      const latest = readStaff()
      const source = latest.find((entry) => entry.id === deactivating.id)
      if (!source || source.status === 'Inactive') throw new Error('This staff record has changed. Reopen the list.')
      const data = new FormData(event.currentTarget)
      const reason = data.get('reason').trim()
      const replacement = latest.find((entry) => entry.id === data.get('replacement') && entry.id !== source.id && entry.status !== 'Inactive')
      if (reason.length < 10) throw new Error('Enter a reason of at least 10 characters.')
      if (source.companies.length && !replacement) throw new Error('Choose another staff member for the company assignments.')
      const next = latest.map((entry) => {
        if (entry.id === source.id) return { ...entry, status: 'Inactive', previousStatus: entry.status, companies: [], reason }
        if (entry.id === replacement?.id) return { ...entry, companies: [...new Set([...entry.companies, ...source.companies])] }
        return entry
      })
      save(next, 'Staff deactivated and company assignments updated.')
    } catch (error) {
      setFeedback({ error: true, message: error.message })
    }
  }

  function reactivate(id) {
    try {
      const latest = readStaff()
      save(latest.map((entry) => entry.id === id ? { ...entry, status: entry.previousStatus || 'Pending activation' } : entry), 'Staff record reactivated.')
    } catch {
      setFeedback({ error: true, message: 'Could not read staff records.' })
    }
  }

  function cancel() {
    setCreating(false)
    setEditing(null)
    setDeactivating(null)
    setFeedback(null)
  }

  return <>
    {feedback && <p role={feedback.error ? 'alert' : 'status'}>{feedback.message}</p>}
    {creating || editing ? <form className="jobs-panel company-editor" onSubmit={submit}>
      <h2>{editing ? 'Edit staff' : 'Add HiLabs HR'}</h2>
      <div className="company-fields">
        <label>Name<input name="name" required maxLength={100} defaultValue={editing?.name} autoComplete="name" /></label>
        <label>Email *<input name="email" type="email" required maxLength={254} defaultValue={editing?.email} autoComplete="email" /></label>
        <label>Phone *<input name="phone" type="tel" required maxLength={25} defaultValue={editing?.phone} autoComplete="tel" /></label>
      </div>
      <label>Assigned companies<input name="companies" maxLength={1000} defaultValue={editing?.companies.join(', ')} aria-describedby="staff-companies-help" /></label>
      <p id="staff-companies-help">Separate company names with commas. Each company has one assigned HR owner.</p>
      <p>Platform role · HiLabs HR</p>
      <div className="job-actions"><button className="button job-action" type="submit">Save staff</button><button className="button job-save" type="button" onClick={cancel}>Cancel</button></div>
    </form> : deactivating ? <form className="jobs-panel company-editor" onSubmit={deactivate}>
      <h2>Deactivate {deactivating.name}</h2>
      <p>Assigned companies · {deactivating.companies.join(', ') || 'None'}</p>
      {deactivating.companies.length > 0 && <label>Reassign companies to<select name="replacement" required defaultValue="">
        <option value="" disabled>Select a staff member</option>
        {staff.filter((entry) => entry.id !== deactivating.id && entry.status !== 'Inactive').map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
      </select></label>}
      <label>Reason<textarea name="reason" required minLength={10} maxLength={1000} rows={3} /></label>
      <div className="job-actions"><button className="button job-action" type="submit">Confirm deactivation</button><button className="button job-save" type="button" onClick={cancel}>Cancel</button></div>
    </form> : <>
      <div className="job-actions"><button className="button job-action" type="button" onClick={() => { setCreating(true); setFeedback(null) }}>Add HiLabs HR</button></div>
      <section className="jobs-panel talent-filters"><label>Search staff<input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name or email" /></label></section>
      <section className="jobs-panel">
        <h2>HiLabs HR staff</h2>
        <p role="status">{visible.length} staff record{visible.length === 1 ? '' : 's'}</p>
        {!visible.length && <p>{staff.length ? 'No staff match your search.' : 'Add your first staff record to get started.'}</p>}
        <ul className="application-list">{visible.map((entry) => <li key={entry.id}>
          <div className="hr-placement-copy"><strong>{entry.name}</strong><p>{entry.email}</p><p>{entry.companies.join(', ') || 'No assigned companies'}</p></div>
          <div className="job-actions">
            <span className="application-status">{entry.status}</span>
            {entry.status === 'Inactive' ? <button className="button job-save" type="button" onClick={() => reactivate(entry.id)}>Reactivate</button> : <>
              <button className="button job-save" type="button" onClick={() => { setEditing(entry); setFeedback(null) }}>Edit staff</button>
              <button className="button job-save" type="button" onClick={() => { setDeactivating(entry); setFeedback(null) }}>Deactivate</button>
            </>}
          </div>
        </li>)}</ul>
      </section>
    </>}
  </>
}
