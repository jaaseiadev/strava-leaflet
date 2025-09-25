import { useEffect, useMemo, useState } from 'react'
import './App.css'
import 'leaflet/dist/leaflet.css'
import { MapContainer, TileLayer, GeoJSON, useMap } from 'react-leaflet'
import L from 'leaflet'
import 'leaflet.heat'

type Athlete = { id: number; username: string; firstname: string; lastname: string }
type AuthStatus = { authenticated: boolean; athlete: Athlete | null }

type Filters = {
  sports: string[]
  after?: string
  before?: string
}

function useAuth() {
  const [status, setStatus] = useState<AuthStatus>({ authenticated: false, athlete: null })
  const refresh = async () => {
    const r = await fetch('/api/auth/status')
    setStatus(await r.json())
  }
  useEffect(() => {
    refresh()
  }, [])
  return { status, refresh }
}


function App() {
  // Philippines bounds and center
  const PH_BOUNDS: [[number, number], [number, number]] = [
    [4.5, 116.5], // southwest [lat, lng]
    [21.5, 127],  // northeast [lat, lng]
  ]
  const PH_CENTER: [number, number] = [12.8797, 121.774] // approx geographic center
  const { status, refresh } = useAuth()
  const [filters, setFilters] = useState<Filters>({
    sports: ['Run', 'Ride'],
    after: undefined,
    before: undefined,
  })
  const [geojson, setGeojson] = useState<any | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [heatmapOn, setHeatmapOn] = useState(false)
  // Removed boundsRef, map bounds, and privacy

  const queryString = useMemo(() => {
    const p = new URLSearchParams()
    if (filters.sports.length) p.set('sports', filters.sports.join(','))
    if (filters.after) p.set('after', filters.after)
    if (filters.before) p.set('before', filters.before)
    return p.toString()
  }, [filters])

  const fetchActivities = async () => {
    setLoading(true)
    setError(null)
    try {
      const r = await fetch(`/api/activities?${queryString}`)
      if (!r.ok) {
        if (r.status === 401) {
          setError('Not authenticated with Strava')
        } else {
          setError('Failed to fetch activities')
        }
        setGeojson(null)
      } else {
        const gj = await r.json()
        setGeojson(gj)
      }
    } catch (e: any) {
      setError(e?.message || 'Network error')
      setGeojson(null)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (status.authenticated) fetchActivities()
  }, [status.authenticated, queryString])

  const login = () => {
    const returnTo = window.location.pathname + window.location.search
    window.location.href = `/api/auth/login?returnTo=${encodeURIComponent(returnTo)}`
  }
  const logout = async () => {
    await fetch('/api/auth/logout', { method: 'POST' })
    await refresh()
    setGeojson(null)
  }

  // Build heatmap points from current GeoJSON and selected sports
  const heatPoints = useMemo(() => {
    if (!geojson?.features) return [] as Array<[number, number, number]>
    const allowed = new Set(filters.sports)
    const pts: Array<[number, number, number]> = []
    const sampleStep = 3 // take every 3rd point for performance
    for (const f of geojson.features) {
      const t = f?.properties?.type
      if (!allowed.has(t)) continue
      if (f.geometry?.type === 'LineString') {
        const coords: [number, number][] = f.geometry.coordinates
        for (let i = 0; i < coords.length; i += sampleStep) {
          const [lng, lat] = coords[i]
          // heat expects [lat, lng, intensity]
          pts.push([lat, lng, 0.6])
        }
      }
    }
    return pts
  }, [geojson, filters.sports])

  function HeatLayer({ points }: { points: Array<[number, number, number]> }) {
    const map = useMap()
    useEffect(() => {
      if (!points?.length) return
      const heat = (L as any).heatLayer(points, {
        radius: 20,
        blur: 25,
        maxZoom: 18,
        minOpacity: 0.3,
      })
      heat.addTo(map)
      return () => {
        heat.remove()
      }
    }, [map, points])
    return null
  }

  return (
    <div className="app">
      <header className="toolbar">
        <div className="left">
          <strong>Strava + Leaflet</strong>
          {status.authenticated && status.athlete ? (
            <span style={{ marginLeft: 8 }}>
              Hello {status.athlete.firstname} {status.athlete.lastname}
            </span>
          ) : null}
        </div>
        <div className="right">
          {status.authenticated ? (
            <button onClick={logout}>Logout</button>
          ) : (
            <button onClick={login}>Login with Strava</button>
          )}
        </div>
      </header>
      <div className="content">
        <div className="sidebar">
          <fieldset>
            <legend>Sport</legend>
            {['Run', 'Ride', 'Hike', 'Walk'].map((s) => (
              <label key={s} className="row">
                <input
                  type="checkbox"
                  checked={filters.sports.includes(s)}
                  onChange={(e) => {
                    setFilters((f) => {
                      const on = e.target.checked
                      const set = new Set(f.sports)
                      if (on) set.add(s)
                      else set.delete(s)
                      return { ...f, sports: Array.from(set) }
                    })
                  }}
                />
                <span>{s}</span>
              </label>
            ))}
          </fieldset>



          <button onClick={fetchActivities} disabled={!status.authenticated || loading}>
            {loading ? 'Loading…' : 'Refresh'}
          </button>
          <div className="row">
            <label>
              <input
                type="checkbox"
                checked={heatmapOn}
                onChange={(e) => setHeatmapOn(e.target.checked)}
              />
              <span style={{ marginLeft: 6 }}>Heatmap mode (uses selected sports)</span>
            </label>
          </div>
          {error ? <div className="error">{error}</div> : null}
        </div>

        <div className="map">
          <MapContainer
            center={PH_CENTER}
            zoom={6}
            maxBounds={PH_BOUNDS}
            maxBoundsViscosity={0.9}
            style={{ height: '100%', width: '100%' }}
          >
            <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" attribution="&copy; OpenStreetMap contributors" />
            {!heatmapOn && geojson ? (
              <GeoJSON
                key={JSON.stringify(geojson)?.length}
                data={geojson}
                style={feature => {
                  // Per-sport color: Walk=bold orange, Run=red, Ride=bold blue
                  const t = feature?.properties?.type || ''
                  let color = '#888888'
                  if (t === 'Walk') color = '#0066ff' // bold blue
                  else if (t === 'Run') color = '#ff6600' // brighter orange
                  else if (t === 'Ride') color = '#ff9900' // bright bold orange
                  return {
                    color,
                    weight: 3,
                    opacity: 0.9,
                  }
                }}
              />
            ) : null}
            {heatmapOn && heatPoints.length ? <HeatLayer points={heatPoints} /> : null}
          </MapContainer>
        </div>
      </div>
    </div>
  )
}

export default App
