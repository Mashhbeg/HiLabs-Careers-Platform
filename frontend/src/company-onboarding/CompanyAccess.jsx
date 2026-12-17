import { registeredCompanies } from './onboarding.js'
import sharedBackground from '../assets/shared-background.png'

const memberships = [
  { id: 'primary', name: 'Example Analytics', role: 'Company Admin', location: 'Lucknow', status: 'Active', destination: 'company' },
  { id: 'secondary', name: 'Orbit Labs', role: 'Company HR', location: 'Bengaluru', status: 'Active', destination: 'recruiter' },
]

export default function CompanyAccess({ showSample }) {
  let registered
  try {
    registered = registeredCompanies().filter(item => item.activatedAt).map(item => ({ ...item, role: 'Company Admin', destination: 'company' }))
  } catch { registered = [] }
  const companies = showSample ? [...registered, ...memberships] : registered
  return <div className="company-jobs student-workspace student-workspace-dark shared-account-workspace">
    <header className="topbar">
      <a className="student-brand" href={window.location.pathname}>
        <span className="student-brand-mark" aria-hidden="true">H</span><span>HiLabs Careers</span>
      </a>
      <a className="company-exit" href={window.location.pathname}>Exit preview</a>
    </header>
    <main className="main-content discover-jobs">
      <header className="jobs-heading" style={{ background: `linear-gradient(90deg, #141629 10%, #141629df 38%, #14162914 80%), url("${sharedBackground}") right center / cover no-repeat` }}>
        <span className="company-context">Company</span>
        <h1>Your company access</h1>
        <p>Choose a company to open its workspace.</p>
      </header>
      <section className="company-editor" aria-label="Company memberships">
        {companies.length ? companies.map((company) => <article className="jobs-panel" key={company.id}>
          <div className="company-jobs-actions">
            <h2>{company.name}</h2>
            <span className="application-status">{company.status}</span>
          </div>
          <p>{company.role} · {company.location}</p>
          <div className="job-actions">
            <a className="button job-action" href={`?preview=${company.destination}&company=${company.id}`} aria-label={`Open ${company.name} workspace`}>Open workspace</a>
          </div>
        </article>) : <div className="jobs-panel">
          <h2>No company access yet</h2>
          <p>Your companies will appear here after your membership is approved.</p>
        </div>}
      </section>
      <section className="jobs-panel">
        <h2>Waiting for access?</h2>
        <a href="?preview=onboarding">View company invitations</a>
        <p>Ask your company administrator for an invitation. Accepted invitations may require approval before you can open the workspace.</p>
      </section>
    </main>
  </div>
}
