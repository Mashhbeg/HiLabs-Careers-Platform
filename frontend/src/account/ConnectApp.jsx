import PageHeading from '../shared/PageHeading.jsx'
import { useState } from 'react'
import sharedBackground from '../assets/shared-background.png'

export default function ConnectApp() {
  const [allowChanges, setAllowChanges] = useState(false)
  const [decision, setDecision] = useState(null)
  return <div className="company-jobs student-workspace student-workspace-dark shared-account-workspace">
    <header className="topbar">
      <a className="student-brand" href={window.location.pathname}>
        <span className="student-brand-mark" aria-hidden="true">H</span><span>HiLabs Careers</span>
      </a>
      <a className="company-exit" href={window.location.pathname}>Exit preview</a>
    </header>
    <main className="main-content discover-jobs">
      <header className="jobs-heading" style={{ background: `linear-gradient(90deg, #141629 10%, #141629df 38%, #14162914 80%), url("${sharedBackground}") right center / cover no-repeat` }}>
        <span className="company-context">Connect an app</span>
        <PageHeading>Connect Research Assistant</PageHeading>
        <p>Review the app and the access it is requesting.</p>
      </header>
      {decision ? <section className="jobs-panel" aria-live="polite">
        <h2>{decision === 'allow' ? 'Access choice recorded' : 'Request denied'}</h2>
        <p>{decision === 'allow' ? `You selected ${allowChanges ? 'read and change access' : 'read-only access'} for Research Assistant.` : 'You declined this access request.'}</p>
        <p>This is a connection preview. App authorization will be available after backend integration.</p>
        <div className="job-actions">
          <button className="button job-save" type="button" onClick={() => { setDecision(null); setAllowChanges(false) }}>Review another request</button>
          <a className="button job-save" href={window.location.pathname}>Return to HiLabs Careers</a>
        </div>
      </section> : <>
        <section className="jobs-panel">
          <h2>App details</h2>
          <div className="company-fields">
            <div><h3>App name</h3><p>Research Assistant</p></div>
            <div><h3>App address</h3><p className="interview-location">https://research-assistant.example</p></div>
          </div>
          <p>The app chose its name. Check that the address matches the app you intended to connect.</p>
        </section>
        <section className="jobs-panel company-editor">
          <h2>Access requested</h2>
          <p>Read your profile, jobs, applications, and notifications within your account permissions.</p>
          <label className="company-check">
            <input type="checkbox" checked={allowChanges} onChange={(event) => setAllowChanges(event.target.checked)} />
            Also allow changes
          </label>
          <p>{allowChanges ? 'Change access can include applying to jobs, withdrawing applications, and moving applicants through hiring stages, depending on your role.' : 'Read-only access lets the app view information available to your account.'}</p>
          <div className="job-actions">
            <button className="button job-action" type="button" onClick={() => setDecision('allow')}>Allow access</button>
            <button className="button job-save" type="button" onClick={() => setDecision('deny')}>Deny</button>
          </div>
        </section>
      </>}
    </main>
  </div>
}
