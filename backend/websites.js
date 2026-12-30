import express from 'express'
import crypto from 'crypto'
import { query } from './db.js'

// Websites published by Trappy (TrappistAI) and hosted by ScreenerLand.
// - Write routes are server-to-server only: they require the SERVICE_API_SECRET header.
//   Credits (credits_usd) are charged by TrappistAI before it calls these routes.
// - Public pages are served at /sites/:slug inside a CSP sandbox (opaque origin, no network access).

const MAX_HTML_BYTES = 200_000
const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/

// Slugs that would shadow frontend routes or backend paths
const RESERVED_SLUGS = new Set([
  'api', 'sites', 'uploads', 'health', 'websites', 'website', 'screener', 'community', 'feed', 'token',
  'tokens', 'chat', 'profile', 'wallet', 'admin', 'admin-cleanup', 'launchpad', 'stories', 'assets',
  'images', 'static', 'login', 'logout', 'about', 'docs', 'terms', 'privacy', 'trappy', 'trappist',
  'screenerland', 'www', 'robots.txt', 'sitemap.xml', 'favicon.png', 'logo.png'
])

const FRAME_ANCESTORS = [
  'https://screener.land', 'https://www.screener.land', 'https://screenerland.netlify.app',
  'http://localhost:5173', 'http://localhost:3000'
]

function pageCsp() {
  const extra = (process.env.CORS_ORIGINS || process.env.FRONTEND_URL || '')
    .split(',').map(o => o.trim()).filter(Boolean)
  const ancestors = [...new Set([...FRAME_ANCESTORS, ...extra])].join(' ')
  return [
    'sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox allow-top-navigation-by-user-activation',
    "default-src 'none'",
    'img-src https: data:',
    'media-src https: data:',
    "style-src 'unsafe-inline'",
    "script-src 'unsafe-inline'",
    "connect-src 'none'",
    "form-action 'none'",
    "base-uri 'none'",
    `frame-ancestors ${ancestors}`
  ].join('; ')
}

function requireService(req, res, next) {
  const secret = process.env.SERVICE_API_SECRET
  if (!secret) return res.status(503).json({ error: 'Website publishing is not configured' })
  const provided = Buffer.from(String(req.get('x-service-secret') || ''))
  const expected = Buffer.from(secret)
  if (provided.length !== expected.length || !crypto.timingSafeEqual(provided, expected)) {
    return res.status(401).json({ error: 'Unauthorized' })
  }
  next()
}

const normalizeWallet = (w) => String(w || '').trim().toLowerCase()

function slugify(text) {
  const base = String(text || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30).replace(/-+$/, '')
  return base.length >= 3 ? base : 'site'
}

function generateSlug(title) {
  return `${slugify(title)}-${crypto.randomBytes(2).toString('hex')}`
}

function extractTitle(html) {
  const m = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)
  return m ? m[1].replace(/\s+/g, ' ').trim().slice(0, 200) : ''
}

function validateHtml(html) {
  if (typeof html !== 'string') return 'html is required'
  if (Buffer.byteLength(html) > MAX_HTML_BYTES) return `html is too big (max ${MAX_HTML_BYTES} bytes)`
  if (html.trim().length < 50 || !/<(!doctype|html)\b/i.test(html)) return 'html must be a complete HTML document'
  return null
}

// A meta refresh could send the sandboxed page to another site on load
function cleanHtml(html) {
  return html.replace(/<meta\b[^>]*http-equiv\s*=\s*["']?refresh[^>]*>/gi, '')
}

const clip = (value, max) => (value == null ? null : String(value).trim().slice(0, max) || null)

const PUBLIC_COLUMNS = `slug, owner_wallet, title, description, token_hash, token_symbol, version,
  views_count, created_at, updated_at`

function toPublic(row, baseUrl) {
  return {
    slug: row.slug,
    ownerWallet: row.owner_wallet,
    title: row.title,
    description: row.description,
    tokenHash: row.token_hash,
    tokenSymbol: row.token_symbol,
    version: row.version,
    views: row.views_count,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    url: `${baseUrl}/${row.slug}`
  }
}

export function createWebsitesRouter({ publicSiteUrl, publicApiUrl }) {
  const router = express.Router()
  const siteUrl = publicSiteUrl.replace(/\/$/, '')
  const apiUrl = publicApiUrl.replace(/\/$/, '')
  const withLinks = (row) => ({ ...toPublic(row, siteUrl), rawUrl: `${apiUrl}/sites/${row.slug}` })

  // Publish a new website (Trappy)
  router.post('/api/websites', requireService, async (req, res) => {
    try {
      const { ownerWallet, html, slug, title, description, tokenHash, tokenSymbol } = req.body || {}
      const wallet = normalizeWallet(ownerWallet)
      if (!wallet) return res.status(400).json({ error: 'ownerWallet is required' })
      const htmlError = validateHtml(html)
      if (htmlError) return res.status(400).json({ error: htmlError })

      const finalTitle = clip(title, 200) || extractTitle(html)
      const wanted = slug ? String(slug).trim().toLowerCase() : null
      if (wanted && (!SLUG_RE.test(wanted) || RESERVED_SLUGS.has(wanted))) {
        return res.status(400).json({ error: 'Invalid or reserved slug (3-40 chars: a-z, 0-9, hyphen)' })
      }

      for (let attempt = 0; attempt < 5; attempt++) {
        const candidate = wanted || generateSlug(finalTitle)
        try {
          const result = await query(
            `INSERT INTO websites (slug, owner_wallet, title, description, html, token_hash, token_symbol)
             VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING ${PUBLIC_COLUMNS}`,
            [candidate, wallet, finalTitle, clip(description, 300), cleanHtml(html),
              clip(tokenHash, 100), clip(tokenSymbol, 20)]
          )
          return res.status(201).json(withLinks(result.rows[0]))
        } catch (error) {
          if (error.code !== '23505') throw error
          if (wanted) return res.status(409).json({ error: 'This slug is already taken' })
        }
      }
      res.status(500).json({ error: 'Could not allocate a slug, try again' })
    } catch (error) {
      console.error('❌ Error publishing website:', error.message)
      res.status(500).json({ error: 'Failed to publish website' })
    }
  })

  // Update an existing website: same link, new content (Trappy)
  router.put('/api/websites/:slug', requireService, async (req, res) => {
    try {
      const { ownerWallet, html, title, description, tokenHash, tokenSymbol } = req.body || {}
      const wallet = normalizeWallet(ownerWallet)
      if (!wallet) return res.status(400).json({ error: 'ownerWallet is required' })
      if (html !== undefined) {
        const htmlError = validateHtml(html)
        if (htmlError) return res.status(400).json({ error: htmlError })
      }

      const existing = await query('SELECT owner_wallet, html FROM websites WHERE slug = $1', [req.params.slug])
      if (existing.rows.length === 0) return res.status(404).json({ error: 'Website not found' })
      if (existing.rows[0].owner_wallet !== wallet) return res.status(403).json({ error: 'Not the owner' })

      const newHtml = html !== undefined ? cleanHtml(html) : null
      const newTitle = clip(title, 200) || (newHtml ? extractTitle(newHtml) : null)
      const result = await query(
        `UPDATE websites SET
           html = COALESCE($2, html),
           title = COALESCE($3, title),
           description = COALESCE($4, description),
           token_hash = COALESCE($5, token_hash),
           token_symbol = COALESCE($6, token_symbol),
           version = version + CASE WHEN $2::text IS NULL THEN 0 ELSE 1 END,
           updated_at = CURRENT_TIMESTAMP
         WHERE slug = $1 RETURNING ${PUBLIC_COLUMNS}`,
        [req.params.slug, newHtml, newTitle, clip(description, 300), clip(tokenHash, 100), clip(tokenSymbol, 20)]
      )
      res.json(withLinks(result.rows[0]))
    } catch (error) {
      console.error('❌ Error updating website:', error.message)
      res.status(500).json({ error: 'Failed to update website' })
    }
  })

  router.delete('/api/websites/:slug', requireService, async (req, res) => {
    try {
      const wallet = normalizeWallet(req.body?.ownerWallet || req.query.ownerWallet)
      if (!wallet) return res.status(400).json({ error: 'ownerWallet is required' })
      const result = await query('DELETE FROM websites WHERE slug = $1 AND owner_wallet = $2 RETURNING slug',
        [req.params.slug, wallet])
      if (result.rows.length === 0) return res.status(404).json({ error: 'Website not found for this owner' })
      res.json({ success: true })
    } catch (error) {
      console.error('❌ Error deleting website:', error.message)
      res.status(500).json({ error: 'Failed to delete website' })
    }
  })

  // Public gallery
  router.get('/api/websites', async (req, res) => {
    try {
      const limit = Math.min(Math.max(parseInt(req.query.limit) || 24, 1), 60)
      const offset = Math.max(parseInt(req.query.offset) || 0, 0)
      const conditions = ['is_public = true']
      const params = []
      if (req.query.owner) {
        params.push(normalizeWallet(req.query.owner))
        conditions.push(`owner_wallet = $${params.length}`)
      }
      if (req.query.token) {
        params.push(String(req.query.token).trim())
        conditions.push(`token_hash = $${params.length}`)
      }
      if (req.query.q) {
        params.push(`%${String(req.query.q).trim().slice(0, 60)}%`)
        conditions.push(`(title ILIKE $${params.length} OR slug ILIKE $${params.length} OR token_symbol ILIKE $${params.length})`)
      }
      const where = conditions.join(' AND ')
      const total = await query(`SELECT COUNT(*)::int AS count FROM websites WHERE ${where}`, params)
      params.push(limit, offset)
      const result = await query(
        `SELECT ${PUBLIC_COLUMNS} FROM websites WHERE ${where}
         ORDER BY created_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
        params
      )
      res.json({ total: total.rows[0].count, websites: result.rows.map(withLinks) })
    } catch (error) {
      console.error('❌ Error listing websites:', error.message)
      res.status(500).json({ error: 'Failed to list websites' })
    }
  })

  router.get('/api/websites/:slug', async (req, res) => {
    try {
      const result = await query(`SELECT ${PUBLIC_COLUMNS} FROM websites WHERE slug = $1 AND is_public = true`,
        [req.params.slug])
      if (result.rows.length === 0) return res.status(404).json({ error: 'Website not found' })
      res.json(withLinks(result.rows[0]))
    } catch (error) {
      console.error('❌ Error reading website:', error.message)
      res.status(500).json({ error: 'Failed to read website' })
    }
  })

  // Open source: anyone can read (and copy) the code of a published site
  router.get('/api/websites/:slug/source', async (req, res) => {
    try {
      const result = await query('SELECT html FROM websites WHERE slug = $1 AND is_public = true', [req.params.slug])
      if (result.rows.length === 0) return res.status(404).json({ error: 'Website not found' })
      res.set('X-Content-Type-Options', 'nosniff').type('text/plain; charset=utf-8').send(result.rows[0].html)
    } catch (error) {
      console.error('❌ Error reading website source:', error.message)
      res.status(500).json({ error: 'Failed to read website' })
    }
  })

  // The page itself. Sandboxed by CSP so user code can never touch screener.land data or call any API.
  router.get('/sites/:slug', async (req, res) => {
    try {
      const result = await query(
        'UPDATE websites SET views_count = views_count + 1 WHERE slug = $1 AND is_public = true RETURNING html',
        [req.params.slug]
      )
      if (result.rows.length === 0) return res.status(404).type('text/plain').send('Website not found')
      res.set({
        'Content-Security-Policy': pageCsp(),
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
        'Cache-Control': 'no-cache'
      })
      res.type('text/html; charset=utf-8').send(result.rows[0].html)
    } catch (error) {
      console.error('❌ Error serving website:', error.message)
      res.status(500).type('text/plain').send('Failed to load website')
    }
  })

  return router
}
