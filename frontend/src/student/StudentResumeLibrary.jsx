import { useEffect, useState } from 'react'
import {
  addStudentResume,
  deleteStudentResume,
  getStudentFileDownloadUrl,
  getStudentResumes,
  setCurrentStudentResume,
  uploadStudentResumeFile,
} from '../services/studentProfile.js'

const isClean = (resume) => resume.fileStatus === 'READY' && resume.virusScanStatus === 'CLEAN'

export default function StudentResumeLibrary({ accessToken, completionPercentage, onCurrentChanged }) {
  const [records, setRecords] = useState([])
  const [cursor, setCursor] = useState(null)
  const [file, setFile] = useState(null)
  const [pending, setPending] = useState(null)
  const [busy, setBusy] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [listError, setListError] = useState('')
  const [listAttempt, setListAttempt] = useState(0)

  useEffect(() => {
    let active = true
    getStudentResumes(accessToken)
      .then(({ records: page, nextCursor }) => {
        if (!active) return
        setRecords(page)
        setCursor(nextCursor)
      })
      .catch((problem) => { if (active) setListError(problem.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [accessToken, listAttempt])

  async function run(message, action) {
    setBusy(message)
    setNotice('')
    setError('')
    try {
      await action()
    } catch (problem) {
      setError(problem.message)
    } finally {
      setBusy('')
    }
  }

  function submit(event) {
    event.preventDefault()
    const form = event.currentTarget
    if (!file && !pending) return
    void run('Uploading resume…', async () => {
      const upload = pending || {
        idempotencyKey: crypto.randomUUID(),
        fileId: await uploadStudentResumeFile(accessToken, file),
      }
      setPending(upload)
      setBusy('Scanning resume…')
      try {
        const resume = await addStudentResume(accessToken, upload.fileId, upload.idempotencyKey)
        setRecords((current) => [
          { ...resume, fileStatus: 'READY', virusScanStatus: 'CLEAN' },
          ...current.filter((record) => record.id !== resume.id),
        ])
        setPending(null)
        setFile(null)
        form.reset()
        setNotice('Resume added. Select “Set as current” to use it for applications.')
      } catch (problem) {
        if (problem.scanFailed) {
          setPending(null)
          setFile(null)
          form.reset()
        }
        throw problem
      }
    })
  }

  function makeCurrent(resume) {
    void run('Updating current resume…', async () => {
      await setCurrentStudentResume(accessToken, resume.id)
      setRecords((current) => current.map((record) => ({ ...record, isCurrent: record.id === resume.id })))
      setNotice('Current resume updated.')
      try {
        await onCurrentChanged()
      } catch {
        setError('Your current resume was saved. Reload the page to refresh profile completion.')
      }
    })
  }

  function remove(resume) {
    if (!window.confirm(`Remove “${resume.filename}” from your resume library?`)) return
    void run('Removing resume…', async () => {
      await deleteStudentResume(accessToken, resume.id)
      setRecords((current) => current.filter((record) => record.id !== resume.id))
      setNotice('Resume removed.')
    })
  }

  function view(resume) {
    const tab = window.open('about:blank', '_blank')
    if (!tab) {
      setError('Allow pop-ups for this site to open your resume.')
      return
    }
    tab.opener = null
    void run('Opening resume…', async () => {
      try {
        const { url } = await getStudentFileDownloadUrl(accessToken, resume.fileId)
        if (!url) throw new Error('The download link is unavailable.')
        tab.location.replace(url)
      } catch (problem) {
        tab.close()
        throw problem
      }
    })
  }

  return (
    <section className="profile-card record-section resume-library" aria-labelledby="resume-upload-title">
      <div className="card-heading">
        <div>
          <h2 id="resume-upload-title">Upload a resume</h2>
          <p>PDF up to 10 MB. A clean current resume adds 10 points to profile completion.</p>
        </div>
      </div>
      <p>Profile completion: <strong>{completionPercentage}%</strong></p>
      <form className="record-form" onSubmit={submit}>
        <label className="field">
          <span className="field-label">Resume file</span>
          <input className="resume-file-input" type="file" accept=".pdf,application/pdf" disabled={Boolean(busy)} onChange={(event) => {
            setFile(event.target.files?.[0] || null)
            setPending(null)
            setError('')
            setNotice('')
          }} />
        </label>
        <div className="record-form-actions">
          <button className="button button-primary" type="submit" disabled={loading || Boolean(busy) || (!file && !pending)}>
            {pending && !busy ? 'Retry scan and save' : 'Upload resume'}
          </button>
        </div>
      </form>
      {busy && <div className="inline-state" role="status">{busy}</div>}
      {error && <div className="inline-state state-error" role="alert">{error}</div>}
      {notice && <div className="inline-state state-success" role="status">{notice}</div>}
      {loading && <div className="inline-state" role="status">Loading your resumes…</div>}
      {listError && <div className="inline-state state-error" role="alert">
        {listError}{' '}
        <button className="button" type="button" disabled={Boolean(busy)} onClick={() => {
          setListError('')
          setLoading(true)
          setListAttempt((attempt) => attempt + 1)
        }}>Retry list</button>
      </div>}
      {!loading && !listError && records.length === 0 && <p>No resumes in your library yet.</p>}
      {records.length > 0 && <div className="record-list">
        {records.map((resume) => <article className="record-item" key={resume.id}>
          <div className="record-item-copy">
            <h3>{resume.filename}</h3>
            <p>{isClean(resume) ? 'Ready' : 'Unavailable'}{resume.isCurrent && ' · Current resume'}</p>
          </div>
          <div className="record-item-actions">
            <button className="button" type="button" disabled={Boolean(busy) || !isClean(resume)} onClick={() => view(resume)}>View or download</button>
            {!resume.isCurrent && <>
              <button className="button" type="button" disabled={Boolean(busy) || !isClean(resume)} onClick={() => makeCurrent(resume)}>Set as current</button>
              <button className="button" type="button" disabled={Boolean(busy)} onClick={() => remove(resume)}>Delete</button>
            </>}
          </div>
        </article>)}
      </div>}
      {cursor && <button className="button" type="button" disabled={Boolean(busy)} onClick={() => void run('Loading more resumes…', async () => {
        const { records: page, nextCursor } = await getStudentResumes(accessToken, cursor)
        setRecords((current) => [...current, ...page.filter((record) => !current.some((item) => item.id === record.id))])
        setCursor(nextCursor)
      })}>Load more</button>}
    </section>
  )
}
