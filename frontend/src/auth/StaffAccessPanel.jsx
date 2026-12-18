import PageHeading from '../shared/PageHeading.jsx'
import { validEmail } from '../shared/contact.js'
import { useEffect, useState } from 'react'
import { getPrograms, addStudentAllowlistEntry, requestStudentRegistration } from '../services/studentProfile.js'

export default function StaffAccessPanel({ accessToken, user, onSignOut }) {
  const [form, setForm] = useState({ email: '', firstName: '', lastName: '', learnerType: 'PLACEMENT_SUPPORT', programId: '', cohort: '', batchYear: '' })
  const [programs, setPrograms] = useState([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    getPrograms().then(setPrograms).catch(() => setPrograms([]))
  }, [])

  const update = (event) => setForm((current) => ({ ...current, [event.target.name]: event.target.value }))

  const submit = async (event) => {
    event.preventDefault()
    if (!validEmail(form.email)) return setError('Enter a valid student email address.')
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await addStudentAllowlistEntry(accessToken, {
        email: form.email.trim(),
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim(),
        learnerType: form.learnerType,
        ...(form.learnerType === 'ENROLLED' ? { programId: form.programId } : {}),
        ...(form.cohort.trim() ? { cohort: form.cohort.trim() } : {}),
        ...(form.batchYear ? { batchYear: Number(form.batchYear) } : {}),
      })
      await requestStudentRegistration(form.email.trim())
      setNotice(`Access approved and a one-time registration link was requested for ${form.email.trim()}. They can create their password from that link.`)
      setForm({ email: '', firstName: '', lastName: '', learnerType: 'PLACEMENT_SUPPORT', programId: '', cohort: '', batchYear: '' })
    } catch (requestError) {
      setError(requestError.message || 'Could not approve student access.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="signin-page">
      <a className="brand signin-brand" href="#staff-access" aria-label="HiLabs Careers">Hi<span>Labs</span></a>
      <section className="signin-card staff-access-card">
        <div className="page-kicker">AUTHORIZED HI LABS ACCESS</div>
        <PageHeading>Student access &amp; onboarding</PageHeading>
        <p className="signin-intro">Signed in as {user?.email} · {user?.role}. Approve the student’s email first; we’ll then request their one-time registration link.</p>
        {error && <div className="inline-state state-error" role="alert">{error}</div>}
        {notice && <div className="inline-state state-success" role="status">{notice}</div>}
        <form className="signin-form" onSubmit={submit}>
          <label className="field" htmlFor="access-email"><span className="field-label">Student email *</span><input id="access-email" name="email" type="email" value={form.email} onChange={update} required /></label>
          <div className="field-grid">
            <label className="field" htmlFor="access-first"><span className="field-label">First name</span><input id="access-first" name="firstName" value={form.firstName} onChange={update} required /></label>
            <label className="field" htmlFor="access-last"><span className="field-label">Last name</span><input id="access-last" name="lastName" value={form.lastName} onChange={update} required /></label>
          </div>
          <label className="field" htmlFor="access-type"><span className="field-label">Learner type</span><select id="access-type" name="learnerType" value={form.learnerType} onChange={update}><option value="PLACEMENT_SUPPORT">Placement support</option><option value="ENROLLED">Enrolled in a program</option></select></label>
          {form.learnerType === 'ENROLLED' && <>
            <label className="field" htmlFor="access-program"><span className="field-label">Program</span><select id="access-program" name="programId" value={form.programId} onChange={update} required><option value="">Select an active program</option>{programs.filter((program) => program.status === 'ACTIVE').map((program) => <option key={program.id} value={program.id}>{program.name} ({program.code})</option>)}</select></label>
            <div className="field-grid">
              <label className="field" htmlFor="access-cohort"><span className="field-label">Cohort · optional</span><input id="access-cohort" name="cohort" value={form.cohort} onChange={update} /></label>
              <label className="field" htmlFor="access-batch"><span className="field-label">Batch year · optional</span><input id="access-batch" name="batchYear" type="number" min="2000" max="2200" value={form.batchYear} onChange={update} /></label>
            </div>
          </>}
          <button className="button button-primary signin-submit" type="submit" disabled={busy}>{busy ? 'Approving and sending…' : 'Approve & send registration link'}</button>
        </form>
        <p className="signin-footnote">This action is available only to Portal HR and Master Admin accounts. A student still must complete the link and choose their own password.</p>
        <div className="signin-links"><button type="button" onClick={onSignOut}>Sign out</button></div>
      </section>
    </main>
  )
}
