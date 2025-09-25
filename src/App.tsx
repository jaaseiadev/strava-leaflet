import { useEffect, useMemo, useRef, useState } from 'react'
import './App.css'
import 'leaflet/dist/leaflet.css'
import { MapContainer, TileLayer, GeoJSON, useMap } from 'react-leaflet'

type Athlete = { id: number; username: string; firstname: string; lastname: string }
type AuthStatus = { authenticated: boolean; athlete: Athlete | null }

type Filters = {
  sports: string[]
  after?: string
  before?: string
  minDistanceMeters: number
  trimStartMeters: number
  trimEndMeters: number
  restrictToBounds: boolean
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

function BoundsFetcher({ onChange }: { onChange: (bbox: number[] | null) => void }) {
  const map = useMap()
  const cb = () => {
    const b = map.getBounds()
    onChange([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()])
  }
  useEffect(() => {
    map.on('moveend', cb)
    cb()
    return () => {
      map.off('moveend', cb)
    }
  }, [map])
  return null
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
    minDistanceMeters: 0,
    trimStartMeters: 0,
    trimEndMeters: 0,
    restrictToBounds: false,
  })
  const [geojson, setGeojson] = useState<any | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const boundsRef = useRef<number[] | null>(null)

  const queryString = useMemo(() => {
    const p = new URLSearchParams()
    if (filters.sports.length) p.set('sports', filters.sports.join(','))
    if (filters.after) p.set('after', filters.after)
    if (filters.before) p.set('before', filters.before)
    if (filters.minDistanceMeters) p.set('minDistanceMeters', String(filters.minDistanceMeters))
    if (filters.trimStartMeters) p.set('trimStartMeters', String(filters.trimStartMeters))
    if (filters.trimEndMeters) p.set('trimEndMeters', String(filters.trimEndMeters))
    if (filters.restrictToBounds && boundsRef.current) {
      p.set('bounds', boundsRef.current.join(','))
    }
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

          <fieldset>
            <legend>Date range</legend>
            <label className="row">
              <span>After</span>
              <input
                type="date"
                value={filters.after || ''}
                onChange={(e) => setFilters((f) => ({ ...f, after: e.target.value || undefined }))}
              />
            </label>
            <label className="row">
              <span>Before</span>
              <input
                type="date"
                value={filters.before || ''}
                onChange={(e) => setFilters((f) => ({ ...f, before: e.target.value || undefined }))}
              />
            </label>
          </fieldset>

          <fieldset>
            <legend>Distance and privacy</legend>
            <label className="row">
              <span>Min distance (km)</span>
              <input
                type="number"
                min={0}
                step={0.1}
                value={filters.minDistanceMeters / 1000}
                onChange={(e) =>
                  setFilters((f) => ({ ...f, minDistanceMeters: Math.max(0, Number(e.target.value) * 1000) }))
                }
              />
            </label>
            <label className="row">
              <span>Trim start (m)</span>
              <input
                type="number"
                min={0}
                step={10}
                value={filters.trimStartMeters}
                onChange={(e) =>
                  setFilters((f) => ({ ...f, trimStartMeters: Math.max(0, Number(e.target.value)) }))
                }
              />
            </label>
            <label className="row">
              <span>Trim end (m)</span>
              <input
                type="number"
                min={0}
                step={10}
                value={filters.trimEndMeters}
                onChange={(e) =>
                  setFilters((f) => ({ ...f, trimEndMeters: Math.max(0, Number(e.target.value)) }))
                }
              />
            </label>
          </fieldset>

          <fieldset>
            <legend>Map bounds</legend>
            <label className="row">
              <input
                type="checkbox"
                checked={filters.restrictToBounds}
                onChange={(e) => setFilters((f) => ({ ...f, restrictToBounds: e.target.checked }))}
              />
              <span>Only within current map</span>
            </label>
          </fieldset>

          <button onClick={fetchActivities} disabled={!status.authenticated || loading}>
            {loading ? 'Loading…' : 'Refresh'}
          </button>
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
            <BoundsFetcher onChange={(b) => (boundsRef.current = b)} />
            {geojson ? (
              <GeoJSON
                key={JSON.stringify(geojson)?.length}
                data={geojson}
                style={() => ({ color: 'orange', weight: 3, opacity: 0.8 })}
              />
            ) : null}
            {geojson ? (
              <GeoJSON
                data={geojson}
                style={() => ({
                  color: '#ff0000', // red
                  weight: 3,
                  opacity: 0.9,
                })}
              />
            ) : null}
          </MapContainer>
        </div>
      </div>
    </div>
  )
}

export default App
