// WGS84 latitude/longitude -> British National Grid (OSGB36).
// With the OS OSTN15 NTv2 file present: survey-grade datum shift.
// Without it: 7-parameter Helmert transformation (typically within about 5 m).
(function (root) {
  const D = Math.PI / 180;
  const GRS80 = { a: 6378137, b: 6356752.314140 };
  const AIRY = { a: 6377563.396, b: 6356256.909 };

  function helmert(lat, lon) {
    const e2 = 1 - (GRS80.b / GRS80.a) ** 2, p = lat * D, l = lon * D;
    const nu = GRS80.a / Math.sqrt(1 - e2 * Math.sin(p) ** 2);
    const x = nu * Math.cos(p) * Math.cos(l), y = nu * Math.cos(p) * Math.sin(l), z = nu * (1 - e2) * Math.sin(p);
    const sec = D / 3600;
    const tx = -446.448, ty = 125.157, tz = -542.060, s = 1 + 20.4894e-6;
    const rx = -0.1502 * sec, ry = -0.2470 * sec, rz = -0.8421 * sec;
    const X = tx + x * s - y * rz + z * ry;
    const Y = ty + x * rz + y * s - z * rx;
    const Z = tz - x * ry + y * rx + z * s;
    const E2 = 1 - (AIRY.b / AIRY.a) ** 2, r = Math.hypot(X, Y);
    let phi = Math.atan2(Z, r * (1 - E2));
    for (let i = 0; i < 6; i++) {
      const v = AIRY.a / Math.sqrt(1 - E2 * Math.sin(phi) ** 2);
      phi = Math.atan2(Z + E2 * v * Math.sin(phi), r);
    }
    return { lat: phi / D, lon: Math.atan2(Y, X) / D };
  }

  // Transverse Mercator projection, formulae from the OS guide to coordinate systems.
  function project(lat, lon) {
    const { a, b } = AIRY, F0 = 0.9996012717, p0 = 49 * D, l0 = -2 * D, N0 = -100000, E0 = 400000;
    const p = lat * D, dl = lon * D - l0, e2 = 1 - (b / a) ** 2, n = (a - b) / (a + b);
    const s = Math.sin(p), c = Math.cos(p), t2 = Math.tan(p) ** 2;
    const nu = a * F0 / Math.sqrt(1 - e2 * s * s);
    const rho = a * F0 * (1 - e2) / (1 - e2 * s * s) ** 1.5;
    const eta2 = nu / rho - 1, d = p - p0, m = p + p0;
    const M = b * F0 * (
      (1 + n + 1.25 * n * n + 1.25 * n ** 3) * d
      - (3 * n + 3 * n * n + 21 / 8 * n ** 3) * Math.sin(d) * Math.cos(m)
      + (15 / 8 * n * n + 15 / 8 * n ** 3) * Math.sin(2 * d) * Math.cos(2 * m)
      - 35 / 24 * n ** 3 * Math.sin(3 * d) * Math.cos(3 * m));
    const I = M + N0, II = nu / 2 * s * c;
    const III = nu / 24 * s * c ** 3 * (5 - t2 + 9 * eta2);
    const IIIA = nu / 720 * s * c ** 5 * (61 - 58 * t2 + t2 * t2);
    const IV = nu * c, V = nu / 6 * c ** 3 * (nu / rho - t2);
    const VI = nu / 120 * c ** 5 * (5 - 18 * t2 + t2 * t2 + 14 * eta2 - 58 * t2 * eta2);
    return {
      e: E0 + IV * dl + V * dl ** 3 + VI * dl ** 5,
      n: I + II * dl ** 2 + III * dl ** 4 + IIIA * dl ** 6
    };
  }

  // Minimal NTv2 (.gsb) reader.
  function parseNTv2(buf) {
    const v = new DataView(buf), le = v.getInt32(8, true) === 11;
    const num = off => v.getInt32(off + 8, le), dbl = off => v.getFloat64(off + 8, le);
    if (num(0) !== 11) throw new Error('Not an NTv2 file');
    const grids = [], count = num(2 * 16);
    let off = 11 * 16;
    for (let g = 0; g < count; g++) {
      const h = i => off + i * 16;
      const G = { s: dbl(h(4)), n: dbl(h(5)), e: dbl(h(6)), w: dbl(h(7)), dLat: dbl(h(8)), dLon: dbl(h(9)), data: off + 176 };
      G.cols = Math.round((G.w - G.e) / G.dLon) + 1;
      G.rows = Math.round((G.n - G.s) / G.dLat) + 1;
      grids.push(G);
      off = G.data + num(h(10)) * 16;
    }
    // Shift in arc-seconds at a point; NTv2 longitudes are positive WEST.
    return function shift(lat, lon) {
      const y = lat * 3600, x = -lon * 3600;
      const G = grids.find(g => y >= g.s && y < g.n && x >= g.e && x < g.w);
      if (!G) return null;
      const fx = (x - G.e) / G.dLon, fy = (y - G.s) / G.dLat;
      const i = Math.floor(fx), j = Math.floor(fy), u = fx - i, w = fy - j;
      const at = (ci, rj, k) => v.getFloat32(G.data + (rj * G.cols + ci) * 16 + k * 4, le);
      const mix = k => at(i, j, k) * (1 - u) * (1 - w) + at(i + 1, j, k) * u * (1 - w)
        + at(i, j + 1, k) * (1 - u) * w + at(i + 1, j + 1, k) * u * w;
      return { lat: mix(0), lon: mix(1) };
    };
  }

  function gridRef(e, n) {
    e = Math.floor(e); n = Math.floor(n);
    if (e < 0 || e >= 700000 || n < 0 || n >= 1300000) return null;
    const e1 = Math.floor(e / 100000), n1 = Math.floor(n / 100000);
    let a = (19 - n1) - (19 - n1) % 5 + Math.floor((e1 + 10) / 5);
    let b = (19 - n1) * 5 % 25 + e1 % 5;
    if (a > 7) a++;
    if (b > 7) b++; // the grid has no letter I
    const five = x => String(x % 100000).padStart(5, '0');
    return String.fromCharCode(65 + a, 65 + b) + ' ' + five(e) + ' ' + five(n);
  }

  // shift: function from parseNTv2 (OSGB36 -> ETRS89 file), or null.
  function toBNG(lat, lon, shift) {
    let os = null, method = 'Helmert (approx. 5 m)';
    if (shift) {
      let p = { lat, lon }, d;
      for (let i = 0; i < 6 && p; i++) {
        d = shift(p.lat, p.lon);
        p = d ? { lat: lat - d.lat / 3600, lon: lon + d.lon / 3600 } : null;
      }
      if (p) { os = p; method = 'OSTN15'; }
    }
    if (!os) os = helmert(lat, lon);
    const { e, n } = project(os.lat, os.lon);
    const ref = gridRef(e, n);
    return ref ? { ref, easting: Math.round(e), northing: Math.round(n), method } : null;
  }

  // Parse a typed grid reference. Accepts "SU 12345 67890", "SU1234567890", "SU123678" (even digit
  // counts of 2-10), or numeric "451234 207890". Returns the south-west corner of the square, or null.
  function parseRef(text) {
    const s = String(text).trim().toUpperCase();
    let m = s.match(/^([A-HJ-Z])\s*([A-HJ-Z])\s*((?:\d\s*){2,10})$/);
    if (m) {
      const digits = m[3].replace(/\s+/g, '');
      const parts = m[3].trim().split(/\s+/);
      if (digits.length % 2) return null;
      if (parts.length === 2 && parts[0].length !== parts[1].length) return null;
      const k = digits.length / 2, scale = 10 ** (5 - k);
      const idx = ch => { const i = ch.charCodeAt(0) - 65; return i > 8 ? i - 1 : i; };
      const a = idx(m[1]), b = idx(m[2]);
      const e100 = ((a - 2) % 5 + 5) % 5 * 5 + b % 5;
      const n100 = 19 - Math.floor(a / 5) * 5 - Math.floor(b / 5);
      const e = e100 * 100000 + Number(digits.slice(0, k)) * scale;
      const n = n100 * 100000 + Number(digits.slice(k)) * scale;
      if (e < 0 || e >= 700000 || n < 0 || n >= 1300000) return null;
      return { easting: e, northing: n, precision: scale, ref: gridRef(e, n) };
    }
    m = s.match(/^(\d{6})\s*[, ]\s*(\d{6,7})$/);
    if (m) {
      const e = Number(m[1]), n = Number(m[2]), ref = gridRef(e, n);
      return ref ? { easting: e, northing: n, precision: 1, ref } : null;
    }
    return null;
  }

  const api = { toBNG, project, gridRef, parseNTv2, parseRef };
  if (typeof module !== 'undefined') module.exports = api; else root.Geo = api;
})(this);
