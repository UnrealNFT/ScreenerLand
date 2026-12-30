import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { FaSearch, FaEye } from 'react-icons/fa'
import { API_URL } from '../config'

const PAGE_SIZE = 24

export default function Websites() {
  const [sites, setSites] = useState([])
  const [total, setTotal] = useState(0)
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(true)
  const [offset, setOffset] = useState(0)

  useEffect(() => {
    setOffset(0)
  }, [query])

  useEffect(() => {
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      setLoading(true)
      try {
        const params = new URLSearchParams({ limit: PAGE_SIZE, offset })
        if (query.trim()) params.set('q', query.trim())
        const res = await fetch(`${API_URL}/api/websites?${params}`, { signal: controller.signal })
        const data = await res.json()
        setSites(data.websites || [])
        setTotal(data.total || 0)
      } catch (error) {
        if (error.name !== 'AbortError') setSites([])
      } finally {
        setLoading(false)
      }
    }, 250)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [query, offset])

  return (
    <div className="max-w-6xl mx-auto px-4 py-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
        <div>
          <h1 className="text-3xl font-bold text-white">Websites</h1>
          <p className="text-gray-400 mt-1">
            Sites built with Trappy and hosted on ScreenerLand. Every site shows its code.
          </p>
        </div>
        <div className="relative">
          <FaSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search a site or token"
            className="pl-9 pr-3 py-2 rounded-lg bg-white/5 border border-white/10 text-white w-full sm:w-72"
          />
        </div>
      </div>

      {loading ? (
        <div className="text-center text-gray-400 py-16">Loading...</div>
      ) : sites.length === 0 ? (
        <div className="text-center text-gray-400 py-16">No website yet.</div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {sites.map((site) => (
            <Link
              key={site.slug}
              to={`/${site.slug}`}
              className="block rounded-xl border border-white/10 bg-white/5 hover:bg-white/10 transition p-4"
            >
              <div className="flex items-start justify-between gap-2">
                <h2 className="text-white font-semibold truncate">{site.title || site.slug}</h2>
                {site.tokenSymbol && (
                  <span className="text-xs px-2 py-0.5 rounded bg-red-500/20 text-red-300 shrink-0">
                    {site.tokenSymbol}
                  </span>
                )}
              </div>
              <p className="text-sm text-gray-400 mt-1">screener.land/{site.slug}</p>
              <div className="flex items-center justify-between text-xs text-gray-500 mt-4">
                <span>{new Date(site.createdAt).toLocaleDateString()}</span>
                <span className="flex items-center gap-1"><FaEye /> {site.views}</span>
              </div>
            </Link>
          ))}
        </div>
      )}

      {total > PAGE_SIZE && (
        <div className="flex justify-center gap-3 mt-8">
          <button
            disabled={offset === 0}
            onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
            className="px-4 py-2 rounded-lg bg-white/5 text-white disabled:opacity-40"
          >
            Previous
          </button>
          <button
            disabled={offset + PAGE_SIZE >= total}
            onClick={() => setOffset(offset + PAGE_SIZE)}
            className="px-4 py-2 rounded-lg bg-white/5 text-white disabled:opacity-40"
          >
            Next
          </button>
        </div>
      )}
    </div>
  )
}
