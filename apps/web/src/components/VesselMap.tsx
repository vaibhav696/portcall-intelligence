import { useEffect, useRef } from 'react'
import { LngLatBounds, Map as MLMap, NavigationControl, setWorkerUrl, type ExpressionSpecification, type GeoJSONSource, type MapLayerMouseEvent } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import type { Positions } from '../api/types'

// MapLibre 6 runs its tile worker as a separate module; point it at the bundled file.
setWorkerUrl(workerUrl)

// OpenFreeMap: free vector tiles from OpenStreetMap data (ODbL), no API key.
// Swap for a licensed or self-hosted style in production via VITE_MAP_STYLE.
const STYLE_LIGHT = import.meta.env.VITE_MAP_STYLE ?? 'https://tiles.openfreemap.org/styles/positron'
const STYLE_DARK = import.meta.env.VITE_MAP_STYLE_DARK ?? 'https://tiles.openfreemap.org/styles/dark'

const RISK_HEX = { high: '#da1e28', medium: '#f1c21b', low: '#24a148' } as const

/** A heading arrow per risk level, drawn once at 2x for sharp edges. */
function arrowImage(fill: string): ImageData {
  const s = 48
  const c = document.createElement('canvas')
  c.width = c.height = s
  const g = c.getContext('2d')!
  g.beginPath()
  g.moveTo(s / 2, 4)
  g.lineTo(s - 10, s - 6)
  g.lineTo(s / 2, s - 15)
  g.lineTo(10, s - 6)
  g.closePath()
  g.fillStyle = fill
  g.strokeStyle = '#161616'
  g.lineWidth = 3
  g.lineJoin = 'round'
  g.fill()
  g.stroke()
  return g.getImageData(0, 0, s, s)
}

function addLayers(map: MLMap, data: Positions) {
  const { port } = data
  map.addSource('vessels', { type: 'geojson', data })
  map.addSource('port', {
    type: 'geojson',
    data: {
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', geometry: { type: 'Point', coordinates: port.pilot }, properties: { kind: 'pilot', label: 'Pilot boarding point' } },
        { type: 'Feature', geometry: { type: 'Point', coordinates: port.anchorage }, properties: { kind: 'anchorage', label: 'Anchorage' } },
        ...port.berths.map((b) => ({ type: 'Feature' as const, geometry: { type: 'Point' as const, coordinates: b.coordinates }, properties: { kind: 'berth', label: b.code } })),
      ],
    },
  })
  for (const [risk, hex] of Object.entries(RISK_HEX)) {
    if (!map.hasImage(`arrow-${risk}`)) map.addImage(`arrow-${risk}`, arrowImage(hex), { pixelRatio: 2 })
  }
  map.addLayer({ id: 'anchorage', type: 'circle', source: 'port', filter: ['==', ['get', 'kind'], 'anchorage'],
    paint: { 'circle-radius': 26, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': '#8d8d8d', 'circle-stroke-width': 1.5 } })
  map.addLayer({ id: 'pilot', type: 'circle', source: 'port', filter: ['==', ['get', 'kind'], 'pilot'],
    paint: { 'circle-radius': 7, 'circle-color': '#ffffff', 'circle-stroke-color': '#eb4a26', 'circle-stroke-width': 3 } })
  map.addLayer({ id: 'berths', type: 'circle', source: 'port', filter: ['==', ['get', 'kind'], 'berth'],
    paint: { 'circle-radius': 4, 'circle-color': '#6f6f6f' } })
  map.addLayer({ id: 'port-labels', type: 'symbol', source: 'port',
    layout: { 'text-field': ['get', 'label'], 'text-size': 11, 'text-offset': [0, 1.4], 'text-anchor': 'top', 'text-font': ['Noto Sans Regular'] },
    paint: { 'text-color': '#6f6f6f', 'text-halo-color': '#ffffff', 'text-halo-width': 1.2 } })
  map.addLayer({ id: 'vessel-halo', type: 'circle', source: 'vessels', filter: ['==', ['get', 'risk'], 'high'],
    paint: { 'circle-radius': 16, 'circle-color': '#da1e28', 'circle-opacity': 0.18 } })
  map.addLayer({ id: 'vessels', type: 'symbol', source: 'vessels',
    layout: {
      'icon-image': ['concat', 'arrow-', ['get', 'risk']] as unknown as ExpressionSpecification, 'icon-size': 1, 'icon-allow-overlap': true, 'icon-rotation-alignment': 'map',
      'icon-rotate': ['coalesce', ['get', 'cog'], 0],
      'text-field': ['slice', ['get', 'name'], 10], 'text-size': 12, 'text-offset': [0, 1.5], 'text-anchor': 'top',
      'text-font': ['Noto Sans Bold'], 'text-optional': true,
    },
    paint: { 'text-color': '#161616', 'text-halo-color': '#ffffff', 'text-halo-width': 1.4 } })
}

export function VesselMap({ data, dark, onSelect }: { data: Positions | undefined; dark: boolean; onSelect: (callId: number) => void }) {
  const el = useRef<HTMLDivElement>(null)
  const map = useRef<MLMap | null>(null)
  const latest = useRef(data)
  latest.current = data
  const select = useRef(onSelect)
  select.current = onSelect

  useEffect(() => {
    if (!el.current || !data) return
    const m = new MLMap({ container: el.current, style: dark ? STYLE_DARK : STYLE_LIGHT, center: data.port.pilot, zoom: 8.2, attributionControl: { compact: true } })
    m.addControl(new NavigationControl({ showCompass: false }), 'top-right')
    m.on('load', () => {
      const d = latest.current
      if (!d) return
      addLayers(m, d)
      // Frame the port and every tracked vessel once; later updates leave the view alone.
      const bounds = new LngLatBounds(d.port.pilot, d.port.pilot)
      d.port.berths.forEach((b) => bounds.extend(b.coordinates))
      d.features.forEach((f) => bounds.extend(f.geometry.coordinates))
      m.fitBounds(bounds, { padding: 48, maxZoom: 10, duration: 0 })
    })
    m.on('click', 'vessels', (e: MapLayerMouseEvent) => {
      const id = e.features?.[0]?.properties?.call_id
      if (id) select.current(Number(id))
    })
    m.on('mouseenter', 'vessels', () => (m.getCanvas().style.cursor = 'pointer'))
    m.on('mouseleave', 'vessels', () => (m.getCanvas().style.cursor = ''))
    map.current = m
    return () => {
      m.remove()
      map.current = null
    }
    // Recreate only when the port or theme changes; positions update below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dark, data?.port.pilot[0], data?.port.pilot[1]])

  useEffect(() => {
    const src = map.current?.getSource('vessels') as GeoJSONSource | undefined
    if (src && data) src.setData(data)
  }, [data])

  return <div ref={el} className="pc-map" role="region" aria-label="Map of vessels approaching the port" />
}
