import { validEmail, validPhone, phoneMessage } from '../shared/contact.js'
import PageHeading from '../shared/PageHeading.jsx'
import { useState } from 'react'
import sharedBackground from '../assets/shared-background.png'
import { activateCompany, invitationKey, readInvitations, registeredCompanies, statusOf, transition, workspaceKey } from './onboarding.js'

function resolveFlow(id, company) {
  try {
    if (!id) return { entries: readInvitations().filter(item => ['Pending', 'Registered'].includes(statusOf(item))) }
    const recruiter = Boolean(company)
    const parent = recruiter && registeredCompanies().find(item => item.id === company && item.activatedAt)
    const name = recruiter && (parent?.name || (company === 'primary' ? 'Example Analytics' : company === 'secondary' ? 'Orbit Labs' : null))
    if (recruiter && !name) return {}
    const key = recruiter ? workspaceKey(company) + ':recruiters' : invitationKey
    const entry = readInvitations(key).find(item => item.id === id)
    if (!entry) return {}
    let status = statusOf(entry)
    if (status === 'Registered') {
      status = entry.activatedAt ? 'Active' : entry.preApproved || entry.review?.status === 'Active' ? 'Approved' : entry.review?.status || 'Awaiting approval'
    }
    return { entry, status, key, name: name || entry.company }
  } catch { return {} }
}

export default function CompanyOnboarding({ id, company }) {
  const [flow, setFlow] = useState(() => resolveFlow(id, company))
  const [error, setError] = useState('')
  const [showPasswords, setShowPasswords] = useState(false)
  const [justActivated, setJustActivated] = useState(false)
  const { entries, entry, status, name, key } = flow
  const recruiter = Boolean(company)
  const title = entries ? 'Company onboarding' : status === 'Pending' ? (recruiter ? 'Accept recruiter invitation' : 'Company registration')
    : status === 'Approved' ? 'Activate your account' : status === 'Active' ? 'Workspace ready'
    : status === 'Awaiting approval' ? 'Approval pending' : status === 'Rejected' ? (recruiter ? 'Request rejected' : 'Registration rejected') : 'Invitation unavailable'

  function submit(event) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const field = name => String(data.get(name) || '').trim()
    setError('')
    if (!validEmail(entry.email)) return setError('Ask the sender for an invitation with a valid email address.')
    if (status === 'Approved' || recruiter) {
      const password = String(data.get('password') ?? '')
      if (password.length < 12 || !password.trim()) return setError('Enter a test password of at least 12 characters.')
      if (password !== data.get('confirm')) return setError('Password and Confirm password must match exactly.')
    }
    try {
      if (status === 'Approved') {
        activateCompany(id)
        setJustActivated(true)
      } else {
        if (!field('name')) return setError('Enter your full name.')
        if (!validPhone(field('phone'))) return setError(phoneMessage)
        if (recruiter) {
          transition(key, id, 'Pending', item => ({
            name: field('name'), designation: field('designation'), phone: field('phone'),
            status: item.preApproved ? 'Active' : 'Awaiting approval', acceptedAt: new Date().toISOString(),
          }))
        } else {
          if (!field('location')) return setError('Enter the company location.')
          if (!/^https?:\/\//i.test(field('website')) || (field('linkedin') && !/^https?:\/\//i.test(field('linkedin')))) return setError('Use a website address starting with https:// or http://.')
          transition(key, id, 'Pending', () => ({ status: 'Registered', registration: {
            admin: field('name'), phone: field('phone'), location: field('location'), website: field('website'),
            linkedin: field('linkedin'), gstin: field('gstin').toUpperCase(), domains: field('domains'), date: new Date().toISOString(),
          } }))
        }
      }
      setFlow(resolveFlow(id, company))
      window.scrollTo(0, 0)
    } catch {
      setError('Unable to save. Refresh to check the invitation and browser storage.')
    }
  }

  return <div className="company-jobs student-workspace student-workspace-dark shared-account-workspace">
    <header className="topbar">
      <a className="student-brand" href="?preview=onboarding"><span className="student-brand-mark">H</span>HiLabs Careers</a>
      <a className="company-exit" href={window.location.pathname}>Exit preview</a>
    </header>
    <main className="main-content discover-jobs">
      <header className="jobs-heading" style={{ background: `linear-gradient(90deg, #141629 10%, #141629df 38%, #14162914 80%), url("${sharedBackground}") right center / cover no-repeat` }}>
        <span className="company-context">Company access</span>
        <PageHeading>{title}</PageHeading>
        <p>{name ? name + ' · ' + entry.email : 'Registration starts with a private invitation.'}</p>
      </header>
      {entries ? <section className="jobs-panel company-editor">
        <h2>Company invitations</h2>
        <p>Use test details. This preview saves changes in this browser only.</p>
        <div className="job-actions"><a className="button job-action" href="?preview=hr&page=invitations">Invite a company</a>
          <a className="button job-save" href="?preview=admin&page=companies">Review companies</a></div>
        <ul className="application-list">{entries.map(item => <li key={item.id}>
          <div><strong>{item.company}</strong><p>{item.email}</p></div>
          <a className="button job-save" href={`?preview=onboarding&invite=${item.id}`}>{item.registration ? 'View status' : 'Register company'}</a>
        </li>)}</ul>
      </section> : ['Pending', 'Approved'].includes(status) ? <form className="jobs-panel company-editor" key={status} onSubmit={submit}>
        {status === 'Pending' && <>
          <h2>{recruiter ? 'Your details' : 'Company details'}</h2>
          <p>{entry.preApproved ? 'This invitation is pre-approved.' : 'An administrator will review your request.'}</p>
          <div className="company-fields">
            {!recruiter && <>
              <label>Company name<input readOnly value={name} /></label>
              <label>Website<input name="website" type="url" placeholder="https://company.example" required maxLength={250} /></label>
              <label>Location<input name="location" required maxLength={120} /></label>
              <label>LinkedIn (optional)<input name="linkedin" type="url" maxLength={250} /></label>
              <label>GSTIN (optional)<input name="gstin" maxLength={15} /></label>
              <label>Email domains (optional)<input name="domains" placeholder="company.example" maxLength={250} /></label>
            </>}
            <label>{recruiter ? 'Full name' : 'Administrator name'}<input name="name" required maxLength={120} /></label>
            <label>Invited email *<input type="email" value={entry.email ?? ''} readOnly aria-required="true" /></label>
            <label>{recruiter ? 'Phone' : 'Administrator phone'} *<input type="tel" name="phone" required autoComplete="tel" maxLength={25} /></label>
            {recruiter && <>
              <label>Designation (optional)<input name="designation" maxLength={100} /></label>
            </>}
          </div>
        </>}
        {(recruiter || status === 'Approved') && <>
          <h2>{recruiter ? 'Set a password' : 'Company approved'}</h2>
          <p>Use a test password of at least 12 characters. This preview never saves passwords or creates a live login.</p>
          <div className="company-fields">
            <label>Password<input type={showPasswords ? 'text' : 'password'} name="password" required minLength={12} maxLength={128} autoComplete="new-password" /></label>
            <label>Confirm password<input type={showPasswords ? 'text' : 'password'} name="confirm" required minLength={12} maxLength={128} autoComplete="new-password" /></label>
          </div>
          <label className="company-check">
            <input type="checkbox" checked={showPasswords} onChange={event => setShowPasswords(event.target.checked)} />
            Show passwords
          </label>
        </>}
        {error && <p role="alert">{error}</p>}
        <div className="job-actions"><button className="button job-action">{recruiter ? 'Accept invitation' : status === 'Approved' ? 'Activate account' : 'Register company'}</button></div>
      </form> : <section className="jobs-panel company-editor">
        {status === 'Active' ? <>
          <h2>{recruiter ? 'Recruiter access approved' : 'Administrator account activated'}</h2>
          <p>Your workspace is available in this browser preview.</p>
          <div className="job-actions"><a className="button job-action" href={recruiter ? `?preview=recruiter&company=${company}&member=${id}` : `?preview=company&company=${id}${justActivated ? '&page=welcome' : ''}`}>Open workspace</a></div>
        </> : status === 'Awaiting approval' ? <>
          <h2>{recruiter ? 'Invitation accepted' : 'Registration submitted'}</h2>
          <p>{recruiter ? 'Your company administrator can approve access under Recruiters & invitations → Requests.' : 'HiLabs will review your website and contact details. Return here after approval to activate your account.'}</p>
          <div className="job-actions"><button className="button job-action" onClick={() => setFlow(resolveFlow(id, company))}>Check status</button>
            <a className="button job-save" target="_blank" rel="noreferrer" href={recruiter ? `?preview=company&company=${company}&page=recruiters` : '?preview=admin&page=companies'}>Open reviewer preview</a></div>
        </> : status === 'Rejected' ? <>
          <h2>Access was declined</h2><p>Contact {recruiter ? 'your company administrator' : 'HiLabs HR'} to review your details and request a new invitation.</p>
        </> : <p role="alert">This invitation is {status?.toLowerCase() || 'invalid'}. Ask the sender for a new link.</p>}
      </section>}
    </main>
  </div>
}
