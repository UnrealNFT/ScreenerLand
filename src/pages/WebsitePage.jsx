import { useEffect, useState } from 'react'
import { useParams, Link } from 'react-router-dom'
import { FaCode, FaExternalLinkAlt, FaCoins } from 'react-icons/fa'
import { API_URL } from '../config'

export default function WebsitePage() {
  const { slug } = useParams()
  const [site, setSite] = useState(null)
  const [notFound, setNotFound] = useState(false)
  const [source, setSource] = useState(null)
  const [showSource, setShowSource] = useState(false)

  useEffect(() => {
    setSite(null)
    setNotFound(false)
    setSource(null)
    setShowSource(false)
    fetch(`${API_URL}/api/websites/${encodeURIComponent(slug)}`)
      .then((res) => {
        if (!res.ok) throw new Error('not found')
        return res.json()
      })
      .then(setSite)
      .catch(() => setNotFound(true))
  }, [slug])

  useEffect(() => {
    if (site) document.title = `${site.title || site.slug} | ScreenerLand`
  }, [site])

  const toggleSource = async () => {
    if (!showSource && source === null) {
      const res = await fetch(`${API_URL}/api/websites/${encodeURIComponent(slug)}/source`)
      setSource(res.ok ? await res.text() : 'Source unavailable')
    }
    setShowSource((v) => !v)
  }

  if (notFound) {
    return (
      <div className="max-w-xl mx-auto px-4 py-24 text-center">
        <h1 className="text-3xl font-bold text-white mb-3">Page not found</h1>
        <p className="text-gray-400 mb-6">There is no website at screener.land/{slug}</p>
        <Link to="/websites" className="text-red-400 hover:text-red-300">Browse websites</Link>
      </div>
    )
  }

  if (!site) {
    return <div className="text-center text-gray-400 py-24">Loading...</div>
  }

  return (
    <div className="flex flex-col" style={{ height: 'calc(100vh - 80px)' }}>
      <div className="flex items-center justify-between gap-3 px-4 py-2 border-b border-white/10 text-sm">
        <div className="flex items-center gap-3 min-w-0">
          <Link to="/websites" className="text-gray-400 hover:text-white shrink-0">Websites</Link>
          <span className="text-white font-semibold truncate">{site.title || site.slug}</span>
          <span className="text-gray-500 shrink-0">v{site.version}</span>
        </div>
        <div className="flex items-center gap-4 shrink-0">
          {site.tokenHash && (
            <Link to={`/token/${site.tokenHash}`} className="flex items-center gap-1 text-red-400 hover:text-red-300">
              <FaCoins /> {site.tokenSymbol || 'Token'}
            </Link>
          )}
          <button onClick={toggleSource} className="flex items-center gap-1 text-gray-300 hover:text-white">
            <FaCode /> {showSource ? 'Hide code' : 'View code'}
          </button>
          <a href={site.rawUrl} target="_blank" rel="noopener noreferrer"
             className="flex items-center gap-1 text-gray-300 hover:text-white">
            <FaExternalLinkAlt /> Full page
          </a>
        </div>
      </div>
      {showSource ? (
        <pre className="flex-1 overflow-auto p-4 text-xs text-gray-200 bg-black/40 whitespace-pre-wrap break-words">
          {source}
        </pre>
      ) : (
        <iframe
          title={site.title || site.slug}
          src={site.rawUrl}
          className="flex-1 w-full bg-white"
          sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox allow-top-navigation-by-user-activation"
          referrerPolicy="no-referrer"
        />
      )}
    </div>
  )
}
