import { useSyncExternalStore } from 'react'

function subscribe(onChange) {
  window.addEventListener('hashchange', onChange)
  return () => window.removeEventListener('hashchange', onChange)
}

function readHash() {
  return window.location.hash.slice(1)
}

export function useStudentLocation() {
  const hash = useSyncExternalStore(subscribe, readHash)
  const [page, recordId = ''] = hash.split('/')
  return { page, recordId }
}
