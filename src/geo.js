// Geographic helpers: WGS84 lat/lon <-> local ENU-ish scene metres, Web Mercator tile math.
// Scene frame: x = east, y = up, z = south (Three.js right-handed, so north is -z).

const R = 6378137;
const D2R = Math.PI / 180;

export class LocalFrame {
  constructor(lat0, lon0) {
    this.lat0 = lat0;
    this.lon0 = lon0;
    this.kx = R * Math.cos(lat0 * D2R) * D2R; // metres per degree longitude
    this.ky = R * D2R;                         // metres per degree latitude
  }
  /** lat/lon -> {x, z} scene metres (z positive = south). */
  toLocal(lat, lon) {
    return { x: (lon - this.lon0) * this.kx, z: -(lat - this.lat0) * this.ky };
  }
  /** scene x,z -> {lat, lon}. */
  toLatLon(x, z) {
    return { lat: this.lat0 - z / this.ky, lon: this.lon0 + x / this.kx };
  }
}

/** Web Mercator tile indices for lat/lon at zoom. */
export function tileAt(lat, lon, z) {
  const n = 2 ** z;
  const r = lat * D2R;
  return {
    x: Math.floor(((lon + 180) / 360) * n),
    y: Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n),
  };
}

/** Geographic bounds of tile (x,y,z): {north, south, west, east}. */
export function tileBounds(x, y, z) {
  const n = 2 ** z;
  const lon = (i) => (i / n) * 360 - 180;
  const lat = (j) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * j) / n))) * 180) / Math.PI;
  return { west: lon(x), east: lon(x + 1), north: lat(y), south: lat(y + 1) };
}

/** Metres per pixel of a 256px tile at zoom and latitude. */
export function metresPerPixel(lat, z) {
  return (156543.03392 * Math.cos(lat * D2R)) / 2 ** z;
}

/** Heading (deg, clockwise from north) and distance (m) from a to b. */
export function headingDistance(frame, a, b) {
  const pa = frame.toLocal(a.lat, a.lon);
  const pb = frame.toLocal(b.lat, b.lon);
  const dx = pb.x - pa.x, dn = -(pb.z - pa.z);
  return { heading: ((Math.atan2(dx, dn) * 180) / Math.PI + 360) % 360, distance: Math.hypot(dx, dn) };
}
