import PageHeading from '../shared/PageHeading.jsx'
import { validEmail } from '../shared/contact.js'
import { useState } from 'react'

const accessCopy = {
  signin: ['Sign in', 'Use your verified student, company, or HiLabs staff account.'],
  request: ['Request account access', 'Enter the email address registered with your HiLabs placement team.'],
  inbox: ['Check your inbox', 'Check your inbox and spam folder for your one-time registration link.'],
  register: ['Create student account', 'Set your name and password to finish your one-time registration.'],
  forgot: ['Reset your password', 'Enter your account email to request a secure reset link.'],
  reset: ['Choose a new password', 'Enter a new password for your HiLabs account.'],
}

export default function StudentAccess({ view, onViewChange, onSignIn, onRequestAccess, onRequestPasswordReset, onResendVerification, onConfirmPasswordReset, onCompleteRegistration, busy, error, notice, registration, registrationLoading, hasRegistrationToken, resetToken }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [firstName, setFirstName] = useState(null)
  const [lastName, setLastName] = useState(null)
  const [formError, setFormError] = useState('')

  const registrationFirstName = firstName ?? registration?.firstName ?? ''
  const registrationLastName = lastName ?? registration?.lastName ?? ''

  const submit = async (event) => {
    event.preventDefault()
    setFormError('')
    if (view === 'register' && !validEmail(registration?.email)) return setFormError('Request a new registration link with a valid email address.')
    if (['signin', 'request', 'forgot'].includes(view) && !validEmail(email)) return setFormError('Enter a valid email address.')
    if (view === 'signin') return onSignIn(email, password)
    if (view === 'request') return onRequestAccess(email)
    if (view === 'forgot') return onRequestPasswordReset(email)
    if (view === 'reset') {
      if (password.length < 8) return setFormError('Choose a password with at least 8 characters.')
      if (password !== confirmPassword) return setFormError('The passwords do not match.')
      return onConfirmPasswordReset(password)
    }
    if (view === 'register') {
      if (password.length < 12) {
        setFormError('Choose a password with at least 12 characters.')
        return
      }
      if (password !== confirmPassword) {
        setFormError('The passwords do not match.')
        return
      }
      return onCompleteRegistration({
        firstName: registrationFirstName,
        lastName: registrationLastName,
        password,
      })
    }
  }

  const [title, description] = accessCopy[view]

  return (
    <div className="student-access">
      <header className="student-access-header">
        <a href="#signin" onClick={() => onViewChange('signin')}>
          <span aria-hidden="true">H</span> HiLabs Careers
        </a>
      </header>
      <main className="student-access-main">
        <div className="student-access-content">
          <PageHeading>{title}</PageHeading>
          <div className="student-access-layout">
            <section className="signin-card" aria-labelledby="account-access-heading">
              <h2 id="account-access-heading">Account access</h2>
              <p className="signin-intro">{description}</p>
              {view === 'register' && registrationLoading && <div className="inline-state" role="status">Checking your registration link…</div>}
              {view === 'register' && !registrationLoading && hasRegistrationToken && !registration && <div className="inline-state state-error" role="alert">This registration link is invalid, expired, or already used. Request a new link.</div>}
              {error && <div className="inline-state state-error" role="alert">{error}</div>}
              {notice && <div className="inline-state state-success" role="status">{notice}</div>}
              {formError && <div className="inline-state state-error" role="alert">{formError}</div>}
              {view !== 'inbox' && !(view === 'register' && (!registration || registrationLoading)) && <form className="signin-form" onSubmit={submit}>
                {view === 'register' && <>
                  <label className="field" htmlFor="student-first-name"><span className="field-label">First name</span><input id="student-first-name" value={registrationFirstName} onChange={(event) => setFirstName(event.target.value)} autoComplete="given-name" required /></label>
                  <label className="field" htmlFor="student-last-name"><span className="field-label">Last name</span><input id="student-last-name" value={registrationLastName} onChange={(event) => setLastName(event.target.value)} autoComplete="family-name" required /></label>
                </>}
                {view !== 'reset' && <label className="field" htmlFor="student-email">
                  <span className="field-label">Email *</span>
                  <input id="student-email" type="email" autoComplete="username" value={view === 'register' ? registration?.email ?? '' : email} onChange={(event) => setEmail(event.target.value)} readOnly={view === 'register'} required />
                </label>}
                {view === 'signin' && <label className="field" htmlFor="student-password">
                  <span className="field-label">Password</span>
                  <input id="student-password" type="password" autoComplete={view === 'signin' ? 'current-password' : 'new-password'} value={password} onChange={(event) => setPassword(event.target.value)} required />
                </label>}
                {(view === 'register' || view === 'reset') && <>
                  <label className="field" htmlFor="student-password"><span className="field-label">{view === 'register' ? 'Create password' : 'New password'}</span><input id="student-password" type="password" autoComplete="new-password" minLength={view === 'register' ? 12 : 8} maxLength="128" value={password} onChange={(event) => setPassword(event.target.value)} required /></label>
                  <label className="field" htmlFor="student-confirm-password"><span className="field-label">Confirm password</span><input id="student-confirm-password" type="password" autoComplete="new-password" minLength={view === 'register' ? 12 : 8} maxLength="128" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} required /></label>
                </>}
                <button className="button button-primary signin-submit" type="submit" disabled={busy || (view === 'register' && !registration) || (view === 'reset' && !resetToken)}>{busy ? (view === 'request' || view === 'forgot' ? 'Sending…' : view === 'register' ? 'Creating account…' : view === 'reset' ? 'Updating password…' : 'Signing in…') : view === 'request' ? 'Email me a registration link' : view === 'forgot' ? 'Email me a reset link' : view === 'reset' ? 'Save new password' : view === 'register' ? 'Create student account' : 'Sign in'}</button>
              </form>}
              {view === 'request' && <p className="signin-footnote">For privacy, the response is the same whether the email is eligible or not. An HR/admin must add your email to the student allowlist first.</p>}
              {view === 'register' && <p className="signin-footnote">This one-time link expires after 24 hours. Your password must be 12–128 characters.</p>}
              {view === 'reset' && <p className="signin-footnote">This reset link expires after 15 minutes. Your new password must be 8–128 characters.</p>}
              {view === 'signin' && <p className="signin-footnote">Your profile is available after you sign in. Email verification is required.</p>}
              <div className="signin-links">
                {view !== 'signin' && <button type="button" onClick={() => onViewChange('signin')}>Back to sign in</button>}
                {view === 'inbox' && <button type="button" onClick={() => onViewChange('request')}>Use a different email</button>}
                {view === 'register' && !registrationLoading && !registration && <button type="button" onClick={() => onViewChange('request')}>Request a new link</button>}
                {view === 'signin' && <><button type="button" onClick={() => onViewChange('forgot')}>Forgot password?</button><button type="button" onClick={() => onResendVerification(email)}>Resend verification email</button><button type="button" onClick={() => onViewChange('request')}>Request account access</button></>}
              </div>
            </section>
            <blockquote>“The work you do today opens doors tomorrow.”</blockquote>
          </div>
        </div>
      </main>
    </div>
  )
}
