import { useState } from 'react'
import { learnerStorageKey, loadImportedLearners, reviewCsv } from './hrLearnerImport.js'

export default function HiLabsHrImports() {
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const valid = rows?.filter((row) => !row.issue) || []

  async function upload(event) {
    const file = event.target.files[0]
    setRows(null)
    setError('')
    setNotice('')
    if (!file) return
    setBusy(true)
    try {
      if (!file.name.toLowerCase().endsWith('.csv') || file.size > 1024 * 1024) throw new Error('Choose a CSV file up to 1 MB.')
      const reviewed = reviewCsv(await file.text(), loadImportedLearners())
      if (!reviewed.length) throw new Error('The CSV has no learner rows.')
      if (reviewed.length > 1000) throw new Error('Upload up to 1,000 learners at a time.')
      setRows(reviewed)
    } catch (failure) {
      setError(failure.message)
    } finally {
      setBusy(false)
    }
  }

  function confirm() {
    setError('')
    try {
      const existing = loadImportedLearners()
      const emails = new Set(existing.map((learner) => learner.email.toLowerCase()))
      const added = valid.filter(({ learner }) => !emails.has(learner.email)).map(({ learner }) => ({
        ...learner, importedAt: Date.now(), id: crypto.randomUUID(), readiness: 0, placements: [],
      }))
      localStorage.setItem(learnerStorageKey, JSON.stringify([...existing, ...added]))
      setRows(null)
      setNotice(`${added.length} learner${added.length === 1 ? '' : 's'} imported. ${valid.length - added.length} existing email${valid.length - added.length === 1 ? '' : 's'} skipped.`)
    } catch {
      setError('Could not save the import. Check browser storage and try again.')
    }
  }

  return <>
    <section className="jobs-panel company-editor">
      <h2>Upload learners</h2>
      <p>Use the columns email, name, programme, cohort. Upload a CSV up to 1 MB and 1,000 learners.</p>
      <a className="jobs-back" download="learner-import-template.csv" href={'data:text/csv;charset=utf-8,' + encodeURIComponent('email,name,programme,cohort\n')}>Download CSV template</a>
      <label>CSV file<input type="file" accept=".csv,text/csv" disabled={busy} onChange={upload} /></label>
      {busy && <p role="status">Checking learner rows…</p>}
    </section>
    {error && <p role="alert">{error}</p>}
    {notice && <section className="jobs-panel"><p role="status">{notice}</p><a className="jobs-back" href="?preview=hr&page=students">Open Student directory</a></section>}
    {rows && <section className="jobs-panel">
      <h2>Review import</h2>
      <p role="status">{valid.length} ready to import · {rows.length - valid.length} {rows.length - valid.length === 1 ? 'row needs' : 'rows need'} attention</p>
      <ul className="application-list">{rows.map(({ learner, row, issue }) => <li key={row}>
        <div className="hr-placement-copy"><strong>Row {row} · {learner.name || 'Missing name'}</strong><p>{learner.email}</p><p>{learner.programme} · {learner.cohort}</p><p>{issue || 'Ready to import'}</p></div>
      </li>)}</ul>
      <div className="job-actions">
        <button className="button job-action" type="button" disabled={!valid.length} onClick={confirm}>Import {valid.length} valid learner{valid.length === 1 ? '' : 's'}</button>
        <button className="button job-save" type="button" onClick={() => setRows(null)}>Cancel</button>
      </div>
    </section>}
  </>
}
