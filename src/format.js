// How speeds are written, on the panel and on the trams.

export function formatSpeed(v) {
  if (v < 100) return `${v.toFixed(1)} m/s`;
  if (v < 10000) return `${Math.round(v)} m/s`;
  return `${Math.round(v / 1000).toLocaleString('en')} km/s`;
}

export function formatFraction(beta) {
  // Round down, so the display never claims 1.00c, and show more digits when it gets close
  const scale = beta < 0.99 ? 100 : 10000;
  return `${(Math.floor(beta * scale) / scale).toFixed(beta < 0.99 ? 2 : 4)}c`;
}

/** Exposure in stops: each one doubles the brightness. */
export function formatStops(stops) {
  return stops === 0 ? 'normal' : `${stops > 0 ? '+' : '−'}${Math.abs(stops).toFixed(1)} stops`;
}
