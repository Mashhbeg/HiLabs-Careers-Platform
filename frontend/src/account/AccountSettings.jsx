import PageHeading from '../shared/PageHeading.jsx'
import { useState } from 'react'
import sharedBackground from '../assets/shared-background.png'

export default function AccountSettings({ showSample }) {
  const [passwordOpen, setPasswordOpen] = useState(false)
  const [tokenOpen, setTokenOpen] = useState(false)
  const [sessions, setSessions] = useState(showSample ? ['Chrome on Windows', 'Mobile browser'] : [])
  const [apps, setApps] = useState(showSample ? ['Research Assistant'] : [])
  const [tokens, setTokens] = useState([])
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [preferences, setPreferences] = useState(() => {
    try { return JSON.parse(localStorage.getItem('hilabs:account:preview-preferences')) || { hiring: true, jobs: false } } catch { return { hiring: true, jobs: false } }
  })

  function reviewPassword(event) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    if (data.get('password') !== data.get('confirm')) return setError('The new passwords must match.')
    if (data.get('current') === data.get('password')) return setError('Choose a different new password.')
    setPasswordOpen(false)
    setError('')
    setMessage('Password form checked. Password changes will be available after backend integration.')
  }

  function savePreferences() {
    try {
      localStorage.setItem('hilabs:account:preview-preferences', JSON.stringify(preferences))
      setError('')
      setMessage('Email preferences saved in this browser.')
    } catch {
      setError('Could not save preferences.')
    }
  }

  function createToken(event) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const name = data.get('name').trim()
    if (!name) return setError('Enter a token name.')
    setTokens([...tokens, { id: crypto.randomUUID(), name, scope: data.get('scope'), days: data.get('days') }])
    setTokenOpen(false)
    setError('')
    setMessage('Token configuration added to this preview. Token generation requires backend integration.')
  }

  return <div className="company-jobs student-workspace student-workspace-dark shared-account-workspace">
    <header className="topbar">
      <a className="student-brand" href={window.location.pathname}><span className="student-brand-mark" aria-hidden="true">H</span><span>HiLabs Careers</span></a>
      <a className="company-exit" href={window.location.pathname}>Exit preview</a>
    </header>
    <main className="main-content discover-jobs">
      <header className="jobs-heading" style={{ background: `linear-gradient(90deg, #141629 10%, #141629df 38%, #14162914 80%), url("${sharedBackground}") right center / cover no-repeat` }}>
        <span className="company-context">Account</span><PageHeading>Account settings</PageHeading>
        <p>Manage your password, sessions, and app access.</p>
      </header>
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
      <section className="jobs-panel company-editor">
        <h2>Password</h2>
        {passwordOpen ? <form className="company-editor" onSubmit={reviewPassword}>
          <label>Current password<input name="current" type="password" required autoComplete="current-password" /></label>
          <div className="company-fields">
            <label>New password<input name="password" type="password" required minLength={12} maxLength={128} autoComplete="new-password" /></label>
            <label>Confirm new password<input name="confirm" type="password" required minLength={12} maxLength={128} autoComplete="new-password" /></label>
          </div>
          <p>Use at least 12 characters.</p>
          <div className="job-actions">
            <button className="button job-action" type="submit">Review password change</button>
            <button className="button job-save" type="button" onClick={() => { setPasswordOpen(false); setError('') }}>Cancel</button>
          </div>
        </form> : <div className="job-actions"><button className="button job-save" type="button" onClick={() => { setPasswordOpen(true); setMessage(''); setError('') }}>Change password</button></div>}
      </section>
      <section className="jobs-panel">
        <h2>Sessions</h2>
        <p>This browser · Current session</p>
        {sessions.length ? <>
          <ul className="application-list">{sessions.map((session, index) => <li key={session}>
            <span>{session}</span>
            <button className="button job-save" type="button" onClick={() => { setSessions(sessions.filter((_, item) => item !== index)); setMessage('Session removed from the preview.') }}>Sign out session</button>
          </li>)}</ul>
          <div className="job-actions"><button className="button job-save" type="button" onClick={() => { setSessions([]); setMessage('Other sessions removed from the preview.') }}>Sign out other sessions</button></div>
        </> : <p>No other sessions shown.</p>}
      </section>
      <section className="jobs-panel company-editor">
        <h2>Email preferences</h2>
        <label className="company-check"><input type="checkbox" checked={preferences.hiring} onChange={(event) => setPreferences({ ...preferences, hiring: event.target.checked })} />Application and interview updates</label>
        <label className="company-check"><input type="checkbox" checked={preferences.jobs} onChange={(event) => setPreferences({ ...preferences, jobs: event.target.checked })} />Job recommendations</label>
        <p>Security and account emails are always enabled.</p>
        <div className="job-actions"><button className="button job-action" type="button" onClick={savePreferences}>Save preferences</button></div>
      </section>
      <section className="jobs-panel company-editor">
        <h2>API tokens &amp; connected apps</h2>
        {apps.length ? <ul className="application-list">{apps.map((app) => <li key={app}>
          <div className="hr-placement-copy"><strong>{app}</strong><p>Read only · Preview connection</p></div>
          <button className="button job-save" type="button" onClick={() => { setApps(apps.filter((name) => name !== app)); setMessage('App removed from the preview.') }}>Revoke access</button>
        </li>)}</ul> : <p>No connected apps shown.</p>}
        {tokens.map((token) => <div className="company-jobs-actions" key={token.id}>
          <div><strong>{token.name}</strong><p>{token.scope} · {token.days} days · Preview configuration</p></div>
          <button className="button job-save" type="button" onClick={() => setTokens(tokens.filter((item) => item.id !== token.id))}>Remove token</button>
        </div>)}
        {tokenOpen ? <form className="company-editor" onSubmit={createToken}>
          <label>Token name<input name="name" required maxLength={100} /></label>
          <div className="company-fields">
            <label>Access<select name="scope" defaultValue="Read only"><option>Read only</option><option>Read and change</option></select></label>
            <label>Expiry<select name="days" defaultValue="30"><option value="7">7 days</option><option value="30">30 days</option><option value="90">90 days</option></select></label>
          </div>
          <div className="job-actions"><button className="button job-action" type="submit">Review token configuration</button><button className="button job-save" type="button" onClick={() => setTokenOpen(false)}>Cancel</button></div>
        </form> : <div className="job-actions"><button className="button job-save" type="button" onClick={() => setTokenOpen(true)}>Configure token</button><a className="button job-save" href="?preview=connect">Review app connection</a></div>}
      </section>
    </main>
  </div>
}
