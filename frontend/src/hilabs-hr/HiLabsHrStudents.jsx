import { useState } from 'react'

const emptyLearners = []

export default function HiLabsHrStudents({ learners = emptyLearners, recordHref }) {
  const [search, setSearch] = useState('')
  const [programme, setProgramme] = useState('')
  const programmes = [...new Set(learners.map((learner) => learner.programme))].sort()
  const query = search.trim().toLowerCase()
  const matches = learners.filter((learner) => (
    (!programme || learner.programme === programme)
    && `${learner.name} ${learner.programme} ${learner.cohort ?? ''}`.toLowerCase().includes(query)
  ))

  return <>
    <section className="jobs-panel company-fields talent-filters" aria-label="Filter learners">
      <label>
        Search learners
        <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name, programme or cohort" />
      </label>
      <label>
        Programme
        <select value={programme} onChange={(event) => setProgramme(event.target.value)}>
          <option value="">All programmes</option>
          {programmes.map((name) => <option key={name}>{name}</option>)}
        </select>
      </label>
    </section>
    <section className="jobs-panel" aria-labelledby="hr-learners-heading">
      <h2 id="hr-learners-heading">Learners</h2>
      <p role="status">{learners.length === 0 ? 'No learners in the directory yet.' :
        matches.length === 0 ? 'No learners match your filters.' :
          `${matches.length} ${matches.length === 1 ? 'learner' : 'learners'} found`}</p>
      {matches.length > 0 && <ul className="application-list">
        {matches.map((learner) => <li key={learner.id}>
          <div><strong>{learner.name}</strong><p>{[learner.programme, learner.cohort].filter(Boolean).join(' · ')}</p></div>
          <a className="button job-action" href={recordHref(learner.id)} aria-label={`Open learner record for ${learner.name}`}>Open record</a>
        </li>)}
      </ul>}
    </section>
  </>
}
