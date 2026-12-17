import { useState } from 'react'

const candidates = []
const programmes = [...new Set(candidates.map((candidate) => candidate.programme.split(' · ')[0]))]

export default function CompanyTalentSearch() {
  const [search, setSearch] = useState('')
  const [programme, setProgramme] = useState('')
  const keywords = search.toLowerCase().trim().split(/\s+/)
  const results = candidates.filter((candidate) => {
    const searchable = [candidate.name, candidate.headline, candidate.programme, ...candidate.skills].join(' ').toLowerCase()
    return (!programme || candidate.programme.split(' · ')[0] === programme)
      && keywords.every((keyword) => searchable.includes(keyword))
  })

  return <>
    <section className="jobs-panel company-fields talent-filters" aria-label="Talent filters">
      <label>
        <span>Name, role or skill</span>
        <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="e.g. React or data analyst" />
      </label>
      <label>
        <span>Programme</span>
        <select value={programme} onChange={(event) => setProgramme(event.target.value)}>
          <option value="">All programmes</option>
          {programmes.map((name) => <option key={name}>{name}</option>)}
        </select>
      </label>
    </section>
    <section aria-label="Talent search results">
      <p role="status">{results.length} {results.length === 1 ? 'candidate' : 'candidates'} found</p>
      {results.length ? <div className="company-fields">
        {results.map((candidate) => <article className="jobs-panel" key={candidate.name}>
          <h2>{candidate.name}</h2>
          <p>{candidate.headline}</p>
          <p>{candidate.programme}</p>
          <p>{candidate.skills.join(' · ')}</p>
          <details>
            <summary>View project</summary>
            <p>{candidate.project}</p>
          </details>
        </article>)}
      </div> : <div className="jobs-panel">
        <h2>{search || programme ? 'No matching candidates' : 'No candidate profiles available yet'}</h2>
        {(search || programme) && <button className="button job-save" type="button" onClick={() => { setSearch(''); setProgramme('') }}>Clear filters</button>}
      </div>}
    </section>
  </>
}
