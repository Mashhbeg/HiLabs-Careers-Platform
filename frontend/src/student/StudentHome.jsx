import PageHeading from '../shared/PageHeading.jsx'
export default function StudentHome({ firstName, percentage, completion, loading, isPlacementReady, onProfileSection }) {
  const missing = completion?.sections?.find((section) => !section.complete)
  const nextSection = { experience: 'education', education: 'education', projects: 'projects', skills: 'projects', resume: 'resumes' }[missing?.key] || 'personal'
  return (
    <div className="student-home">
      <PageHeading pageTitle="Student overview">{firstName ? `Welcome back, ${firstName}` : 'Welcome'}</PageHeading>
      <section className="student-home-hero" aria-labelledby="student-home-title">
        <div>
          <span className="student-home-kicker">Profile readiness</span>
          <h2 id="student-home-title">{loading ? 'Loading your profile…' : isPlacementReady ? 'You’re placement ready.' : 'Get ready for placements.'}</h2>
          <p>{missing?.key === 'experience' ? 'Choose your experience level to complete this part of your profile.' : missing?.missing?.[0] || 'Keep your profile and resume up to date.'}</p>
          <a className="button student-home-action" href="#profile" onClick={() => onProfileSection(nextSection)}>{missing?.key === 'experience' ? 'Set experience level' : 'Open my profile'}</a>
        </div>
        {completion && <div className="student-home-score">
          <strong>{percentage}%</strong>
          <span>Profile complete</span>
          <progress aria-label="Profile completion" max="100" value={percentage} />
        </div>}
      </section>
      <div className="student-home-grid">
        <section className="profile-card student-home-card">
          <h2>Jobs to explore</h2>
          <p>Browse roles by location, work mode, and job type.</p>
          <a href="#jobs">Discover jobs <span aria-hidden="true">→</span></a>
          <a href="#saved-jobs">Saved jobs <span aria-hidden="true">→</span></a>
        </section>
        <section className="profile-card student-home-card">
          <h2>Application activity</h2>
          <p>Your application updates will appear here after you apply.</p>
          <a href="#applications">My applications <span aria-hidden="true">→</span></a>
          <a href="#interviews">Interviews <span aria-hidden="true">→</span></a>
        </section>
      </div>
    </div>
  )
}
