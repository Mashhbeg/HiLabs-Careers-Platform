import { useEffect, useState } from 'react'
import StudentEducationExperience from './StudentEducationExperience.jsx'
import StudentProjectsSkills from './StudentProjectsSkills.jsx'
import StudentResumeLibrary from './StudentResumeLibrary.jsx'
import StudentDiscoverJobs from './StudentDiscoverJobs.jsx'
import StudentApplications from './StudentApplications.jsx'
import CompanyJobs from './CompanyJobs.jsx'
import HiLabsHrOverview from './HiLabsHrOverview.jsx'
import { useStudentLocation } from './studentLocation.js'
import {
  getStudentFileDownloadUrl,
  getStudentFileStatus,
  getStudentProfile,
  getStudentProfileCompletion,
  getStudentRegistration,
  completeStudentRegistration,
  getCurrentUser,
  getPrograms,
  addStudentAllowlistEntry,
  loginAccount,
  logoutStudent,
  requestPasswordReset,
  confirmPasswordReset,
  resendEmailVerification,
  requestStudentRegistration,
  updateStudentProfile,
  uploadStudentProfilePhoto,
} from './api/studentProfile.js'
import './App.css'

const navItems = [
  ['overview', 'Overview', '⌂'],
  ['profile', 'My profile', '◉'],
  ['jobs', 'Discover jobs', '⌕'],
  ['applications', 'My applications', '▤'],
  ['interviews', 'Interviews', '▣'],
  ['saved-jobs', 'Saved jobs', '☆'],
]

const studentDestinations = {
  notifications: 'Notifications',
  account: 'Account settings',
  ...Object.fromEntries(navItems.map(([id, label]) => [id, label])),
}

function getStudentPage(page) {
  if (page === 'links') return 'profile'
  if (page === 'apply') return 'applications'
  return Object.hasOwn(studentDestinations, page) ? page : 'overview'
}

function StudentHome({ firstName, percentage, completion, loading, isPlacementReady, onProfileSection }) {
  const missing = completion?.sections?.find((section) => !section.complete)
  const nextSection = { experience: 'education', education: 'education', projects: 'projects', skills: 'projects', resume: 'resumes' }[missing?.key] || 'personal'
  return (
    <div className="student-home">
      <h1>{firstName ? `Welcome back, ${firstName}` : 'Welcome'}</h1>
      <section className="student-home-hero" aria-labelledby="student-home-title">
        <div>
          <span className="student-home-kicker">Profile readiness</span>
          <h2 id="student-home-title">{loading ? 'Loading your profile…' : isPlacementReady ? 'You’re placement ready.' : 'Get ready for placements.'}</h2>
          <p>{missing?.key === 'experience' ? 'Choose your experience level to complete this part of your profile.' : missing?.missing?.[0] || 'Keep your profile and résumé up to date.'}</p>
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

const emptyProfile = {
  firstName: '',
  lastName: '',
  phone: '',
  location: '',
  headline: '',
  dateOfBirth: '',
  bio: '',
  githubUrl: '',
  linkedinUrl: '',
  portfolioUrl: '',
  preferredWorkMode: '',
  discoverable: false,
  profilePhotoFileId: null,
}

function profileToForm(profile) {
  const links = profile.profile_data || {}
  return {
    firstName: profile.first_name || profile.full_name?.split(' ')[0] || '',
    lastName: profile.last_name || profile.full_name?.split(' ').slice(1).join(' ') || '',
    phone: profile.phone || '',
    location: profile.location || '',
    headline: profile.headline || '',
    dateOfBirth: profile.date_of_birth?.slice(0, 10) || '',
    bio: profile.bio || '',
    githubUrl: links.githubUrl || '',
    linkedinUrl: links.linkedinUrl || '',
    portfolioUrl: links.portfolioUrl || '',
    preferredWorkMode: links.preferredWorkMode || '',
    discoverable: Boolean(profile.discoverable),
    profilePhotoFileId: profile.profile_photo_file_id || null,
  }
}

function Field({ label, value, onChange, required, type = 'text', placeholder, name }) {
  return (
    <label className="field" htmlFor={name}>
      <span className="field-label">{label}{required && <b aria-hidden="true"> *</b>}</span>
      <input
        id={name}
        name={name}
        type={type}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        required={required}
      />
    </label>
  )
}

const accessCopy = {
  signin: ['Sign in', 'Use your verified student, company, or HiLabs staff account.'],
  request: ['Request account access', 'Enter the email address registered with your HiLabs placement team.'],
  inbox: ['Check your inbox', 'Check your inbox and spam folder for your one-time registration link.'],
  register: ['Create student account', 'Set your name and password to finish your one-time registration.'],
  forgot: ['Reset your password', 'Enter your account email to request a secure reset link.'],
  reset: ['Choose a new password', 'Enter a new password for your HiLabs account.'],
}

function StudentAccess({ view, onViewChange, onSignIn, onRequestAccess, onRequestPasswordReset, onResendVerification, onConfirmPasswordReset, onCompleteRegistration, busy, error, notice, registration, registrationLoading, hasRegistrationToken, resetToken }) {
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
          <h1>{title}</h1>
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
                  <span className="field-label">Email</span>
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

function StaffAccessPanel({ accessToken, user, onSignOut }) {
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
        <h1>Student access &amp; onboarding</h1>
        <p className="signin-intro">Signed in as {user?.email} · {user?.role}. Approve the student’s email first; we’ll then request their one-time registration link.</p>
        {error && <div className="inline-state state-error" role="alert">{error}</div>}
        {notice && <div className="inline-state state-success" role="status">{notice}</div>}
        <form className="signin-form" onSubmit={submit}>
          <label className="field" htmlFor="access-email"><span className="field-label">Student email</span><input id="access-email" name="email" type="email" value={form.email} onChange={update} required /></label>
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

function App() {
  const { page, recordId } = useStudentLocation()
  const studentPage = getStudentPage(page)
  const [form, setForm] = useState(emptyProfile)
  const [profileSection, setProfileSection] = useState('personal')
  const [etag, setEtag] = useState(null)
  const [completion, setCompletion] = useState(null)
  const [student, setStudent] = useState(null)
  const [photoUrl, setPhotoUrl] = useState('')
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [photoBusy, setPhotoBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [scanMessage, setScanMessage] = useState('')

  const [accessToken, setAccessToken] = useState(() => sessionStorage.getItem('studentAccessToken'))
  const [sessionRole, setSessionRole] = useState(() => sessionStorage.getItem('studentSessionRole'))
  const [sessionUser, setSessionUser] = useState(null)
  const [authBusy, setAuthBusy] = useState(false)
  const queryParams = new URLSearchParams(window.location.search)
  const registrationToken = queryParams.get('registrationToken')
  const resetToken = queryParams.get('passwordResetToken')
  const [accessView, setAccessView] = useState(resetToken ? 'reset' : registrationToken ? 'register' : 'signin')
  const [registration, setRegistration] = useState(null)
  const [registrationLoading, setRegistrationLoading] = useState(Boolean(registrationToken))
  const requiredProfileFields = ['firstName', 'lastName', 'phone', 'location', 'headline', 'bio']
  const completedDraftFields = requiredProfileFields.filter((field) => String(form[field] || '').trim()).length
  const draftPercentage = Math.round((completedDraftFields / requiredProfileFields.length) * 100)
  const percentage = Math.max(0, Math.min(100, Number(completion?.percentage ?? draftPercentage)))
  const isPlacementReady = completion?.label === 'PLACEMENT_READY' || percentage >= 80

  useEffect(() => {
    if (!accessToken) return

    let active = true
    setLoading(true)
    getCurrentUser(accessToken).then(async (user) => {
      if (!active) return
      setSessionRole(user?.role || null)
      setSessionUser(user || null)
      if (user?.role) sessionStorage.setItem('studentSessionRole', user.role)
      if (user?.role !== 'STUDENT') return
      const [profileResult, completionResult] = await Promise.all([
        getStudentProfile(accessToken),
        getStudentProfileCompletion(accessToken),
      ])
      if (!active) return
      setStudent(profileResult.profile)
      setForm(profileToForm(profileResult.profile || {}))
      setEtag(profileResult.etag)
      setCompletion(completionResult || {})

      const photoId = profileResult.profile?.profile_photo_file_id
      if (photoId) {
        try {
          const [file, download] = await Promise.all([
            getStudentFileStatus(accessToken, photoId),
            getStudentFileDownloadUrl(accessToken, photoId),
          ])
          if (active && file?.status === 'READY' && file?.virusScanStatus === 'CLEAN') {
            setPhotoUrl(download?.url || '')
          }
        } catch {
          if (active) setPhotoUrl('')
        }
      }
    }).catch((requestError) => {
      if (!active) return
      if (requestError.status === 401) {
        sessionStorage.removeItem('studentAccessToken')
        sessionStorage.removeItem('studentSessionRole')
        setAccessToken(null)
        setSessionRole(null)
        setSessionUser(null)
        setForm(emptyProfile)
        setCompletion(null)
        setError('Your session expired. Sign in again to continue.')
      } else {
        setError(requestError.message || 'Could not load your profile.')
      }
    }).finally(() => {
      if (active) setLoading(false)
    })

    return () => { active = false }
  }, [accessToken])

  useEffect(() => {
    if (!registrationToken || accessToken) return
    let active = true
    getStudentRegistration(registrationToken)
      .then((details) => { if (active) setRegistration(details) })
      .catch((requestError) => { if (active) setError(requestError.message || 'This registration link is invalid or expired.') })
      .finally(() => { if (active) setRegistrationLoading(false) })
    return () => { active = false }
  }, [registrationToken, accessToken])

  const updateField = (event) => {
    const { name, value, type, checked } = event.target
    setForm((current) => ({ ...current, [name]: type === 'checkbox' ? checked : value }))
  }

  const handleSignIn = async (email, password) => {
    setAuthBusy(true)
    setError('')
    try {
      const session = await loginAccount(email, password)
      sessionStorage.setItem('studentAccessToken', session.accessToken)
      sessionStorage.setItem('studentSessionRole', session.user.role)
      setSessionRole(session.user.role)
      setSessionUser(session.user)
      setForm(emptyProfile)
      setCompletion(null)
      setStudent(session.user)
      setEtag(null)
      setAccessToken(session.accessToken)
    } catch (signInError) {
      setError(signInError.message || 'Could not sign in. Check your email and password.')
    } finally {
      setAuthBusy(false)
    }
  }

  const handleRequestAccess = async (email) => {
    setAuthBusy(true)
    setError('')
    setNotice('')
    try {
      await requestStudentRegistration(email)
      setAccessView('inbox')
      setNotice('If this email is eligible, we’ve sent a link to continue. The link is valid for 24 hours.')
    } catch (requestError) {
      setError(requestError.message || 'Could not send the registration request.')
    } finally {
      setAuthBusy(false)
    }
  }

  const handleRequestPasswordReset = async (email) => {
    setAuthBusy(true)
    setError('')
    setNotice('')
    try {
      await requestPasswordReset(email)
      setNotice('If an active account exists for this email, password reset instructions have been sent. Check your inbox.')
    } catch (requestError) {
      setError(requestError.message || 'Could not request a password reset.')
    } finally {
      setAuthBusy(false)
    }
  }

  const handleResendVerification = async (email) => {
    if (!email.trim()) {
      setError('Enter your email address first.')
      return
    }
    setAuthBusy(true)
    setError('')
    setNotice('')
    try {
      await resendEmailVerification(email)
      setNotice('If this account needs verification, a verification link has been sent. Open it, then sign in again.')
    } catch (requestError) {
      setError(requestError.message || 'Could not resend the verification email.')
    } finally {
      setAuthBusy(false)
    }
  }

  const handleConfirmPasswordReset = async (newPassword) => {
    if (!resetToken) return setError('The reset link is missing its token. Request a new password reset link.')
    setAuthBusy(true)
    setError('')
    setNotice('')
    try {
      await confirmPasswordReset(resetToken, newPassword)
      window.history.replaceState({}, '', window.location.pathname)
      setAccessView('signin')
      setNotice('Password updated. Sign in with your new password.')
    } catch (resetError) {
      setError(resetError.message || 'Could not reset the password. Request a fresh link.')
    } finally {
      setAuthBusy(false)
    }
  }

  const handleCompleteRegistration = async ({ firstName, lastName, password }) => {
    if (!registrationToken) return setError('The registration link is missing its token. Request a new link.')
    setAuthBusy(true)
    setError('')
    try {
      const session = await completeStudentRegistration({ token: registrationToken, email: registration?.email, firstName, lastName, password })
      sessionStorage.setItem('studentAccessToken', session.accessToken)
      sessionStorage.setItem('studentSessionRole', 'STUDENT')
      window.history.replaceState({}, '', window.location.pathname)
      setForm(emptyProfile)
      setCompletion(null)
      setStudent(session.user)
      setEtag(null)
      setAccessToken(session.accessToken)
      setSessionRole('STUDENT')
    } catch (registrationError) {
      setError(registrationError.message || 'Could not create the student account.')
    } finally {
      setAuthBusy(false)
    }
  }

  const handleSave = async (event) => {
    event.preventDefault()
    setError('')
    setNotice('')

    if (!accessToken) {
      setNotice('Preview mode: profile changes are not sent until student sign-in is connected.')
      return
    }

    setSaving(true)
    try {
      const result = await updateStudentProfile(accessToken, etag, {
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim(),
        phone: form.phone.trim(),
        location: form.location.trim(),
        headline: form.headline.trim(),
        dateOfBirth: form.dateOfBirth || null,
        bio: form.bio.trim(),
        discoverable: form.discoverable,
        profilePhotoFileId: form.profilePhotoFileId,
        profileData: {
          ...(student?.profile_data || {}),
          githubUrl: form.githubUrl.trim() || null,
          linkedinUrl: form.linkedinUrl.trim() || null,
          portfolioUrl: form.portfolioUrl.trim() || null,
          preferredWorkMode: form.preferredWorkMode || null,
        },
      })
      setStudent(result.profile)
      setEtag(result.etag || etag)
      const latestCompletion = await getStudentProfileCompletion(accessToken)
      setCompletion(latestCompletion || completion)
      setNotice('Profile saved.')
    } catch (requestError) {
      if (requestError.status === 412) {
        try {
          const latest = await getStudentProfile(accessToken)
          setStudent(latest.profile)
          setForm(profileToForm(latest.profile || {}))
          setEtag(latest.etag)
          setError('Your profile changed elsewhere. The latest version has been loaded; review it and save again.')
        } catch {
          setError('Your profile changed elsewhere. Reload the page before saving again.')
        }
      } else {
        setError(requestError.message || 'Could not save your profile.')
      }
    } finally {
      setSaving(false)
    }
  }

  const handlePhoto = async (event) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setError('')
    setNotice('')

    if (!accessToken) {
      setNotice('Preview mode: sign in before uploading a profile photo.')
      return
    }

    setPhotoBusy(true)
    setScanMessage('Uploading photo…')
    try {
      const upload = await uploadStudentProfilePhoto(accessToken, file, (status) => {
        setScanMessage(status?.status === 'READY' ? 'Photo scan complete.' : 'Security scan in progress…')
      })
      const latest = await getStudentProfile(accessToken)
      const saved = await updateStudentProfile(accessToken, latest.etag, {
        profilePhotoFileId: upload.fileId,
      })
      setForm((current) => ({ ...current, profilePhotoFileId: upload.fileId }))
      setStudent(saved.profile)
      setEtag(saved.etag)
      const download = await getStudentFileDownloadUrl(accessToken, upload.fileId)
      setPhotoUrl(download?.url || URL.createObjectURL(file))
      setNotice('Profile photo uploaded, scanned, and saved.')
      setScanMessage('Uploaded and clean')
      setCompletion(await getStudentProfileCompletion(accessToken))
    } catch (uploadError) {
      setError(uploadError.message || 'Could not upload the profile photo.')
      setScanMessage('')
    } finally {
      setPhotoBusy(false)
    }
  }

  const handleSignOut = async () => {
    try {
      if (accessToken) await logoutStudent(accessToken)
    } catch {
      // Clear the local access token even if the network is unavailable.
    }
    sessionStorage.removeItem('studentAccessToken')
    sessionStorage.removeItem('studentSessionRole')
    setAccessToken(null)
    setSessionRole(null)
    setSessionUser(null)
    setStudent(null)
    setForm(emptyProfile)
    setEtag(null)
    setCompletion(null)
    setPhotoUrl('')
    setError('')
    setNotice('')
  }

  const fullName = [form.firstName, form.lastName].filter(Boolean).join(' ')
  const initials = [form.firstName, form.lastName].filter(Boolean).map((part) => part[0]).join('').slice(0, 2).toUpperCase()

  async function saveExperienceLevel(event) {
    const experienceLevel = event.target.value
    if (!experienceLevel) return
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const result = await updateStudentProfile(accessToken, etag, { experienceLevel })
      setStudent(result.profile)
      setEtag(result.etag || etag)
      setNotice('Experience level saved.')
      setCompletion(await getStudentProfileCompletion(accessToken))
    } catch (requestError) {
      if (requestError.status === 412) {
        try {
          const latest = await getStudentProfile(accessToken)
          setStudent(latest.profile)
          setEtag(latest.etag)
          setError('Your profile changed elsewhere. Review the current experience level and try again.')
        } catch {
          setError('Reload your profile before changing your experience level.')
        }
      } else {
        setError(requestError.message || 'Could not update your experience level.')
      }
    } finally {
      setSaving(false)
    }
  }

  const previewParams = new URLSearchParams(window.location.search)
  const previewRole = previewParams.get('preview')
  if (import.meta.env.DEV && previewRole === 'hr') {
    return <HiLabsHrOverview page={previewParams.get('page')} showSample={previewParams.get('sample') === '1'} />
  }
  if (import.meta.env.DEV && (previewRole === 'company' || previewRole === 'recruiter')) {
    const previewCompany = previewParams.get('company') === 'secondary' ? 'secondary' : 'primary'
    return <CompanyJobs role={previewRole === 'recruiter' ? 'Company HR' : 'Company Admin'} preview previewCompany={previewCompany} />
  }

  if (!accessToken) {
    return <StudentAccess
      view={accessView}
      onViewChange={(nextView) => { setError(''); setNotice(''); setAccessView(nextView) }}
      onSignIn={handleSignIn}
      onRequestAccess={handleRequestAccess}
      onRequestPasswordReset={handleRequestPasswordReset}
      onResendVerification={handleResendVerification}
      onConfirmPasswordReset={handleConfirmPasswordReset}
      onCompleteRegistration={handleCompleteRegistration}
      busy={authBusy}
      error={error}
      notice={notice}
      registration={registration}
      registrationLoading={registrationLoading}
      hasRegistrationToken={Boolean(registrationToken)}
      resetToken={resetToken}
    />
  }

  if (sessionRole === 'PORTAL_HR' || sessionRole === 'MASTER_ADMIN') {
    return <StaffAccessPanel accessToken={accessToken} user={sessionUser} onSignOut={handleSignOut} />
  }

  if (sessionRole === 'COMPANY_USER') {
    if (sessionUser?.companyId) {
      return <CompanyJobs key={sessionUser.companyId} companyId={sessionUser.companyId} email={sessionUser.email} accessToken={accessToken}
        role={sessionUser.membershipRole === 'COMPANY_ADMIN' ? 'Company Admin' : 'Company HR'} onSignOut={handleSignOut} />
    }
    return <main className="signin-page"><section className="signin-card">
      <p role="status">{error || (loading ? 'Loading your company access…' : 'No active company membership was found.')}</p>
      <button className="button button-outline" type="button" onClick={handleSignOut}>Sign out</button>
    </section></main>
  }

  if (sessionRole !== 'STUDENT') {
    return <main className="signin-page"><section className="signin-card"><p role="status">Loading your account…</p></section></main>
  }

  return (
    <div className="workspace student-workspace student-workspace-dark">
      <aside className="sidebar" aria-label="Student workspace navigation">
        <a className="student-brand" href="#overview" aria-label="HiLabs Careers home"><span className="student-brand-mark" aria-hidden="true">H</span><span>HiLabs Careers</span></a>
        <nav className="side-nav">
          {navItems.map(([id, label, icon]) => (
            <a key={id} className={`nav-link ${studentPage === id ? 'active' : ''}`} href={`#${id}`} aria-label={label} aria-current={studentPage === id ? 'page' : undefined}>
              <span className="nav-icon" aria-hidden="true">{icon}</span><span>{label}</span>
            </a>
          ))}
        </nav>
        <section className="guidance-card">
          <strong>A little guidance?</strong>
          <p>Your placement team is here to help.</p>
          <a href="mailto:placements@hilabs.com">Contact HiLabs <span aria-hidden="true">→</span></a>
        </section>
        <div className="sidebar-bottom">
          <a href="#account">Account settings</a>
          <button type="button" onClick={handleSignOut}>Sign out</button>
        </div>
      </aside>

      <div className="page-column">
        <header className="topbar">
          <div className="breadcrumbs"><span>My workspace</span><i>/</i><strong>{studentDestinations[studentPage]}</strong></div>
          <div className="topbar-actions">
            <a className="icon-button notification-button" href="#notifications" aria-label="Notifications" aria-current={studentPage === 'notifications' ? 'page' : undefined}><span className="student-bell" aria-hidden="true" /></a>
            <a className="top-avatar" href="#account" aria-label="Account settings" aria-current={studentPage === 'account' ? 'page' : undefined}>{initials || '•'}</a>
            <span className="top-name">{fullName || 'Student account'}</span>
          </div>
        </header>

        {studentPage !== 'profile' ? <main id={studentPage} className="main-content">
          {error && <div className="inline-state state-error" role="alert">{error}</div>}
          {studentPage === 'overview' ? <StudentHome
            firstName={student?.first_name || student?.firstName}
            percentage={percentage}
            completion={completion}
            loading={loading}
            isPlacementReady={isPlacementReady}
            onProfileSection={setProfileSection}
          /> : (studentPage === 'jobs' || studentPage === 'saved-jobs') ? <StudentDiscoverJobs
            key={sessionUser?.id}
            studentId={sessionUser?.id}
            savedOnly={studentPage === 'saved-jobs'}
            jobId={recordId}
          /> : ['applications', 'interviews', 'notifications'].includes(studentPage) ? <StudentApplications
            key={sessionUser?.id}
            studentId={sessionUser?.id}
            destination={studentPage}
            review={page === 'apply'}
            jobId={recordId}
          /> : <section className="profile-card student-destination">
            <h1>Account settings</h1>
            <p>{sessionUser?.email}</p>
            <button className="button button-outline" type="button" onClick={handleSignOut}>Sign out</button>
            <a href="#overview">Back to overview</a>
          </section>}
        </main> : <main id="profile" className="main-content student-profile">
          <div className="page-heading">
            <div>
              <h1>{profileSection === 'education' ? 'Education & experience' : profileSection === 'projects' ? 'Projects & skills' : profileSection === 'resumes' ? 'Resume Library' : 'My profile'}</h1>
              {profileSection !== 'resumes' && <p>{profileSection === 'education' ? 'Add your learning and work history in one place.' : profileSection === 'projects' ? 'Show the work you’ve built and the skills you bring.' : 'Tell your story. Give employers a clear view of what you can do.'}</p>}
            </div>
          </div>

          <nav className="profile-tabs" aria-label="Profile sections">
            <button type="button" className={profileSection === 'personal' ? 'active' : ''} aria-current={profileSection === 'personal' ? 'page' : undefined} onClick={() => setProfileSection('personal')}>Personal</button>
            <button type="button" className={profileSection === 'education' ? 'active' : ''} aria-current={profileSection === 'education' ? 'page' : undefined} onClick={() => setProfileSection('education')}>Education &amp; experience</button>
            <button type="button" className={profileSection === 'projects' ? 'active' : ''} aria-current={profileSection === 'projects' ? 'page' : undefined} onClick={() => setProfileSection('projects')}>Projects &amp; skills</button>
            <button type="button" className={profileSection === 'resumes' ? 'active' : ''} aria-current={profileSection === 'resumes' ? 'page' : undefined} onClick={() => setProfileSection('resumes')}>Resume Library</button>
          </nav>

          {loading && <div className="inline-state" role="status">Loading your profile…</div>}
          {error && <div className="inline-state state-error" role="alert">{error}</div>}
          {notice && <div className="inline-state state-success" role="status">{notice}</div>}

          {profileSection === 'education' ? <>
          <section className="profile-card record-section">
            <label className="field" htmlFor="experience-level">
              <span className="field-label">Experience level</span>
              <select id="experience-level" value={student?.experience_level || ''} disabled={loading || saving || !etag} onChange={saveExperienceLevel}>
                <option value="" disabled>Select experience level</option>
                <option value="FRESHER">Fresher</option>
                <option value="EXPERIENCED">Experienced</option>
              </select>
            </label>
          </section>
          <StudentEducationExperience
            accessToken={accessToken}
            onRecordsChanged={async () => {
              const latest = await getStudentProfileCompletion(accessToken)
              setCompletion(latest || {})
            }}
          /></> : profileSection === 'projects' ? <StudentProjectsSkills
            accessToken={accessToken}
            onRecordsChanged={async () => {
              const latest = await getStudentProfileCompletion(accessToken)
              setCompletion(latest || {})
            }}
          /> : profileSection === 'resumes' ? <StudentResumeLibrary
            accessToken={accessToken}
            completionPercentage={percentage}
            onCurrentChanged={async () => {
              const latest = await getStudentProfileCompletion(accessToken)
              setCompletion(latest || {})
            }}
          /> : <>
          <section className="completion-banner" aria-label={`Profile ${percentage}% complete`}>
            <div className="completion-copy">
              <span className="banner-kicker">{accessToken ? 'YOUR PLACEMENT JOURNEY' : 'PROFILE DETAILS'}</span>
              <h2>{accessToken ? (isPlacementReady ? 'You’re placement ready.' : 'Keep building your profile.') : 'Start with your profile details.'}</h2>
              <p>{accessToken ? `${percentage}% complete · ${isPlacementReady ? 'Placement ready.' : 'Add more details to move forward.'}` : `${completedDraftFields} of ${requiredProfileFields.length} required details completed. Sign in to see your full placement completion score.`}</p>
              <div className="progress-track" role="progressbar" aria-valuenow={percentage} aria-valuemin="0" aria-valuemax="100"><span style={{ width: `${percentage}%` }} /></div>
            </div>
            <a className="button button-banner" href="#links">Complete my profile</a>
          </section>

          <form className="profile-form" onSubmit={handleSave}>
            <section className="profile-card personal-card">
              <div className="card-heading"><div><h2>Personal details</h2><p>Your profile information is kept private from talent search.</p></div></div>
              <div className="field-grid">
                <Field name="firstName" label="First name" value={form.firstName} onChange={updateField} required />
                <Field name="lastName" label="Last name" value={form.lastName} onChange={updateField} required />
                <Field name="phone" label="Phone" value={form.phone} onChange={updateField} required />
                <Field name="location" label="Location" value={form.location} onChange={updateField} required />
                <Field name="headline" label="Headline" value={form.headline} onChange={updateField} required />
                <Field name="dateOfBirth" label="Date of birth · optional" value={form.dateOfBirth} onChange={updateField} type="date" />
              </div>

              <label className="field bio-field" htmlFor="bio">
                <span className="field-label">About you</span>
                <textarea id="bio" name="bio" value={form.bio} onChange={updateField} rows="3" maxLength="1200" required />
                <span className="field-help">A brief introduction for your profile.</span>
              </label>

              <div className="photo-row">
                <div className="photo-preview">
                  {photoUrl ? <img src={photoUrl} alt="Your profile" /> : <span aria-hidden="true">＋</span>}
                </div>
                <div className="photo-copy">
                  <strong>Profile photo <span className="clean-status"><i /> {scanMessage || (form.profilePhotoFileId ? 'Uploaded and clean' : 'Optional')}</span></strong>
                  <small>JPG, PNG, or WEBP · up to 5 MB</small>
                </div>
                <label className={`button button-outline photo-button ${photoBusy ? 'is-loading' : ''}`}>
                  {photoBusy ? 'Scanning…' : 'Replace photo'}
                  <input type="file" accept="image/jpeg,image/png,image/webp" onChange={handlePhoto} disabled={photoBusy} />
                </label>
              </div>
            </section>

            <section className="profile-card enrollment-card">
              <div className="card-heading"><div><h2>Your HiLabs enrolment</h2><p>{student?.program_name || 'Enrollment information appears here after student sign-in.'}</p></div>{student && <span className="enrollment-badge">ENROLLED</span>}</div>
              {student ? <><div className="enrollment-meta"><span>Cohort <b>{student?.cohort || '—'}</b></span><span>Batch year <b>{student?.batch_year || '—'}</b></span></div><p className="managed-note">Managed by HiLabs. Contact your placement team to request a correction.</p></> : <p className="managed-note">No enrollment details are prefilled in this draft.</p>}
            </section>

            <section id="links" className="profile-card links-card">
              <div className="card-heading"><div><h2>Links &amp; preferences</h2><p>Help employers learn more about your work.</p></div></div>
              <div className="field-grid">
                <Field name="linkedinUrl" label="LinkedIn · optional" value={form.linkedinUrl} onChange={updateField} placeholder="linkedin.com/in/your-name" />
                <Field name="githubUrl" label="GitHub · optional" value={form.githubUrl} onChange={updateField} placeholder="github.com/your-name" />
                <Field name="portfolioUrl" label="Portfolio · optional" value={form.portfolioUrl} onChange={updateField} placeholder="yourportfolio.dev" />
                <label className="field" htmlFor="preferredWorkMode">
                  <span className="field-label">Preferred work mode</span>
                  <select id="preferredWorkMode" name="preferredWorkMode" value={form.preferredWorkMode} onChange={updateField}>
                    <option value="">Select work mode</option><option value="ONSITE">On-site</option><option value="HYBRID">Hybrid</option><option value="REMOTE">Remote</option>
                  </select>
                </label>
              </div>

              <label className="discoverability-note">
                <span className="discoverability-icon" aria-hidden="true">✓</span>
                <span><strong>Discoverability is {form.discoverable ? 'ON' : 'OFF'}.</strong> At 80% or higher, partner recruiters can find your profile. Your email, phone and date of birth never appear in talent search.</span>
                <input className="sr-only" type="checkbox" name="discoverable" checked={form.discoverable} onChange={updateField} aria-label="Allow partner recruiters to discover your profile" />
                <button className={`toggle ${form.discoverable ? 'on' : ''}`} type="button" role="switch" aria-checked={form.discoverable} aria-label="Toggle profile discoverability" onClick={() => setForm((current) => ({ ...current, discoverable: !current.discoverable }))}><span /></button>
              </label>

              <div className="form-footer">
                <button className="button button-primary" type="submit" disabled={saving || loading}>{saving ? 'Saving…' : 'Save profile'}</button>
                {saving && <span className="save-hint">Saving your changes securely</span>}
              </div>
            </section>
          </form>
          </>}
        </main>}

        <nav className="mobile-nav" aria-label="Student navigation">
          {navItems.slice(0, 4).map(([id, label, icon]) => (
            <a key={id} className={studentPage === id ? 'active' : ''} href={`#${id}`} aria-label={label} aria-current={studentPage === id ? 'page' : undefined}><span aria-hidden="true">{icon}</span><small>{id === 'applications' ? 'Applications' : label.replace('My ', '')}</small></a>
          ))}
        </nav>
      </div>
    </div>
  )
}

export default App
