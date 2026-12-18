import { useEffect } from 'react'

export default function PageHeading({ children, pageTitle = children, ...props }) {
  useEffect(() => {
    document.title = `${pageTitle} · HiLabs Careers`
    return () => { document.title = 'HiLabs Careers' }
  }, [pageTitle])

  return <h1 {...props}>{children}</h1>
}
