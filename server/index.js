import express from 'express'
import axios from 'axios'
import cookieSession from 'cookie-session'
import dotenv from 'dotenv'
import polyline from '@mapbox/polyline'

dotenv.config()

const app = express()
const PORT = process.env.PORT ? Number(process.env.PORT) : 5175

app.use(express.json())
app.use(
  cookieSession({
    name: 'session',
    secret: process.env.SESSION_SECRET || 'dev-secret',
    httpOnly: true,
    sameSite: 'lax',
  }),
)

const STRAVA_CLIENT_ID = process.env.STRAVA_CLIENT_ID
const STRAVA_CLIENT_SECRET = process.env.STRAVA_CLIENT_SECRET
const STRAVA_REDIRECT_URI = process.env.STRAVA_REDIRECT_URI

if (!STRAVA_CLIENT_ID || !STRAVA_CLIENT_SECRET || !STRAVA_REDIRECT_URI) {
  // eslint-disable-next-line no-console
  console.warn(
    'Missing STRAVA_CLIENT_ID/STRAVA_CLIENT_SECRET/STRAVA_REDIRECT_URI in environment. Auth will not work until configured.',
  )
}

// Helpers
function toEpoch(dateStr) {
  if (!dateStr) return undefined
  const d = new Date(dateStr)
  if (isNaN(d.getTime())) return undefined
  return Math.floor(d.getTime() / 1000)
}

function haversineMeters(a, b) {
  const R = 6371000
  const toRad = (x) => (x * Math.PI) / 180
  const dLat = toRad(b[0] - a[0])
  const dLon = toRad(b[1] - a[1])
  const lat1 = toRad(a[0])
  const lat2 = toRad(b[0])
  const sinDLat = Math.sin(dLat / 2)
  const sinDLon = Math.sin(dLon / 2)
  const h =
    sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLon * sinDLon
  const c = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h))
  return R * c
}

function trimLineByMeters(latlngs, trimStart = 0, trimEnd = 0) {
  if (!latlngs || latlngs.length < 2) return latlngs
  let startIndex = 0
  let endIndex = latlngs.length - 1
  // Trim from start
  let acc = 0
  for (let i = 1; i < latlngs.length; i++) {
    const d = haversineMeters(latlngs[i - 1], latlngs[i])
    if (acc + d >= trimStart) {
      // interpolate point along segment
      const remain = trimStart - acc
      const t = Math.max(0, Math.min(1, remain / d))
      const lat = latlngs[i - 1][0] + t * (latlngs[i][0] - latlngs[i - 1][0])
      const lng = latlngs[i - 1][1] + t * (latlngs[i][1] - latlngs[i - 1][1])
      const sliced = [[lat, lng], ...latlngs.slice(i)]
      latlngs = sliced
      break
    }
    acc += d
    startIndex = i
  }
  // Trim from end
  acc = 0
  for (let i = latlngs.length - 1; i > 0; i--) {
    const d = haversineMeters(latlngs[i - 1], latlngs[i])
    if (acc + d >= trimEnd) {
      const remain = trimEnd - acc
      const t = Math.max(0, Math.min(1, remain / d))
      const lat = latlngs[i][0] + t * (latlngs[i - 1][0] - latlngs[i][0])
      const lng = latlngs[i][1] + t * (latlngs[i - 1][1] - latlngs[i][1])
      const sliced = [...latlngs.slice(0, i), [lat, lng]]
      latlngs = sliced
      break
    }
    acc += d
    endIndex = i - 1
  }
  return latlngs
}

function lineIntersectsBbox(latlngs, bbox) {
  if (!bbox || bbox.length !== 4) return true
  const [west, south, east, north] = bbox.map((n) => Number(n))
  for (const [lat, lng] of latlngs) {
    if (lat >= south && lat <= north && lng >= west && lng <= east) return true
  }
  return false
}

async function ensureToken(req) {
  const token = req.session?.stravaToken
  if (!token) return null
  const now = Math.floor(Date.now() / 1000)
  if (token.expires_at && token.expires_at - 60 > now) return token
  // Refresh
  const resp = await axios.post('https://www.strava.com/oauth/token', {
    client_id: STRAVA_CLIENT_ID,
    client_secret: STRAVA_CLIENT_SECRET,
    grant_type: 'refresh_token',
    refresh_token: token.refresh_token,
  })
  req.session.stravaToken = resp.data
  return resp.data
}

// Auth endpoints
app.get('/api/auth/login', (req, res) => {
  const returnTo = req.query.returnTo || '/'
  req.session.returnTo = returnTo
  const params = new URLSearchParams({
    client_id: String(STRAVA_CLIENT_ID || ''),
    response_type: 'code',
    redirect_uri: String(STRAVA_REDIRECT_URI || ''),
    approval_prompt: 'auto',
    scope: 'activity:read_all',
  })
  const url = `https://www.strava.com/oauth/authorize?${params.toString()}`
  res.redirect(url)
})

app.get('/api/auth/callback', async (req, res) => {
  try {
    const code = req.query.code
    if (!code) return res.status(400).send('Missing code')
    const resp = await axios.post('https://www.strava.com/oauth/token', {
      client_id: STRAVA_CLIENT_ID,
      client_secret: STRAVA_CLIENT_SECRET,
      code,
      grant_type: 'authorization_code',
    })
    req.session.stravaToken = resp.data
    const base = process.env.PUBLIC_APP_URL || 'http://localhost:5173'
    const returnTo = req.session.returnTo || '/'
    // clear the stored value so it's not reused
    req.session.returnTo = undefined
    res.redirect(new URL(returnTo, base).toString())
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err?.response?.data || err?.message)
    res.status(500).json({ error: 'Auth failed' })
  }
})

app.get('/api/auth/status', (req, res) => {
  const token = req.session?.stravaToken
  res.json({
    authenticated: !!token,
    athlete: token?.athlete || null,
  })
})

app.post('/api/auth/logout', (req, res) => {
  req.session = null
  res.json({ ok: true })
})

// Activities endpoint
app.get('/api/activities', async (req, res) => {
  try {
    const token = await ensureToken(req)
    if (!token) return res.status(401).json({ error: 'Unauthorized' })

    const after = toEpoch(req.query.after)
    const before = toEpoch(req.query.before)
    const sports = (req.query.sports || '')
      .toString()
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
    const minDistanceMeters = Number(req.query.minDistanceMeters || 0)
    const trimStartMeters = Number(req.query.trimStartMeters || 0)
    const trimEndMeters = Number(req.query.trimEndMeters || 0)
    const bounds = req.query.bounds
      ? req.query.bounds.toString().split(',').map(Number)
      : null // west,south,east,north

    const perPage = 200
    let page = 1
    const all = []
    // Loop pages
    while (true) {
      const params = new URLSearchParams({ per_page: String(perPage), page: String(page) })
      if (after) params.set('after', String(after))
      if (before) params.set('before', String(before))

      const resp = await axios.get('https://www.strava.com/api/v3/athlete/activities', {
        headers: { Authorization: `Bearer ${token.access_token}` },
        params,
      })
      const items = resp.data || []
      all.push(...items)
      if (items.length < perPage) break
      page += 1
      if (page > 50) break // safety
    }

    const filtered = all.filter((a) => {
      const sport = a.sport_type || a.type
      if (sports.length && !sports.includes(sport)) return false
      if (minDistanceMeters && a.distance < minDistanceMeters) return false
      return true
    })

    const features = []
    for (const a of filtered) {
      const summary = a.map?.summary_polyline || a.map?.polyline
      if (!summary) continue
      let latlngs = polyline.decode(summary) // [[lat,lng], ...]
      if (trimStartMeters || trimEndMeters) {
        latlngs = trimLineByMeters(latlngs, trimStartMeters, trimEndMeters)
        if (!latlngs || latlngs.length < 2) continue
      }
      if (bounds && !lineIntersectsBbox(latlngs, bounds)) continue

      const coords = latlngs.map(([lat, lng]) => [lng, lat])
      features.push({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: coords },
        properties: {
          id: a.id,
          name: a.name,
          type: a.sport_type || a.type,
          distance: a.distance,
          moving_time: a.moving_time,
          start_date: a.start_date,
          kudos_count: a.kudos_count,
        },
      })
    }

    res.json({ type: 'FeatureCollection', features })
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err?.response?.data || err?.message)
    res.status(500).json({ error: 'Failed to fetch activities' })
  }
})

app.get('/api/health', (_req, res) => res.json({ ok: true }))

// Redirect server root to the frontend app to avoid "Cannot GET /"
app.get('/', (_req, res) => {
  const base = process.env.PUBLIC_APP_URL || 'http://localhost:5173'
  res.redirect(base)
})

app.listen(PORT, () => {
  // eslint-disable-next-line no-console
  console.log(`Server listening on http://localhost:${PORT}`)
})
