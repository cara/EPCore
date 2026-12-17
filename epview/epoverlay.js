/* CT shells laid over a map: which structure a file is, and where it sits.
 *
 * A CT segmentation (Easy LA / Easy Heart Segmentator, TotalSegmentator, 3D
 * Slicer …) exports one surface per structure — left atrium, veins, appendage,
 * the other chambers, the myocardium. The viewer shows them as translucent
 * shells next to the map. Nothing here segments anything; it only reads what a
 * file name says and measures the geometry it is given.
 *
 * What this deliberately does not do: register. CT coordinates (the scanner's
 * patient frame) and the mapping system's coordinates are different frames,
 * and a rigid fit needs landmarks or a surface match nobody has checked here.
 * `centroidOffset` moves the shells by one translation onto the map's centre
 * of area — a rough placement the page labels as such, never a registration.
 */

/* Structure names, most specific first: "left atrial appendage" contains
 * "left atri…", and "pulmonary artery" must not end up as a pulmonary vein.
 * The colours follow the usual anatomy-atlas convention — left heart blue,
 * right heart red-violet, appendage orange, veins purple — so a shell reads
 * the same here as in the segmentation tool it came from. */
export const SHELL_STRUCTURES = [
  { id: 'laa', color: '#f08c2e', patterns: [/\blaa\b/, /appendage/, /\bohr\b/, /vorhofohr/] },
  { id: 'pv', color: '#9a6fd1', patterns: [/pulmonary[ _-]?vein/, /\b[lr][siam]pv\b/, /\bpvs?\b/, /\bveins?\b/, /lungenvene/] },
  { id: 'pa', color: '#4fb3c9', patterns: [/pulmonary[ _-]?arter/, /\bpa\b/, /pulmonary[ _-]?trunk/, /lungenarterie/] },
  { id: 'aorta', color: '#d64545', patterns: [/aort/] },
  { id: 'svc', color: '#5c7fb8', patterns: [/superior[ _-]?vena/, /\bsvc\b/, /\bvcs\b/] },
  { id: 'ivc', color: '#4a6a99', patterns: [/inferior[ _-]?vena/, /\bivc\b/, /\bvci\b/] },
  { id: 'cs', color: '#7aa36a', patterns: [/coronary[ _-]?sinus/, /\bcs\b/] },
  { id: 'myo', color: '#c98a8a', patterns: [/myocard/, /\bmyo\b/, /\blvm\b/] },
  { id: 'la', color: '#4f8fe6', patterns: [/atrium[ _-]?left/, /left[ _-]?atri/, /\bla\b/, /linke?r?[ _-]?vorhof/] },
  { id: 'ra', color: '#e0729a', patterns: [/atrium[ _-]?right/, /right[ _-]?atri/, /\bra\b/, /rechte?r?[ _-]?vorhof/] },
  { id: 'lv', color: '#3557a8', patterns: [/ventricle[ _-]?left/, /left[ _-]?ventric/, /\blv\b/, /linke?r?[ _-]?ventrikel/] },
  { id: 'rv', color: '#b8457a', patterns: [/ventricle[ _-]?right/, /right[ _-]?ventric/, /\brv\b/, /rechte?r?[ _-]?ventrikel/] },
];
export const SHELL_OTHER = { id: 'other', color: '#a0a8b0' };

/** Which structure a shell file is, read from its name alone.
 *
 * `_`, `-` and `.` count as word breaks, so `heart_atrium_left.stl` and
 * `LA-shell.vtk` both match. A name that says nothing gives `other` — named
 * as such in the panel, not guessed into a chamber. */
export function shellStructure(fileName) {
  const stem = String(fileName || '')
    .replace(/^.*[\\/]/, '')
    .replace(/\.[a-z0-9]+$/i, '')
    .toLowerCase()
    .replace(/[_.\-]+/g, ' ');
  for (const s of SHELL_STRUCTURES) {
    if (s.patterns.some((re) => re.test(stem))) return { id: s.id, color: s.color };
  }
  return { ...SHELL_OTHER };
}

/** The centre of area of a triangle surface, in its own coordinates.
 *
 * By area, not by vertex: a segmentation mesh is fine where the surface bends
 * and coarse where it is flat, and the plain vertex mean drifts towards the
 * fine part. Without triangles (a point cloud) the vertex mean is all there is.
 * Returns null for no geometry. */
export function surfaceCentroid(positions, faces) {
  const n = positions ? Math.floor(positions.length / 3) : 0;
  if (!n) return null;
  let sx = 0, sy = 0, sz = 0, total = 0;
  if (faces && faces.length >= 3) {
    for (let t = 0; t + 2 < faces.length; t += 3) {
      const a = faces[t] * 3, b = faces[t + 1] * 3, c = faces[t + 2] * 3;
      const ux = positions[b] - positions[a], uy = positions[b + 1] - positions[a + 1], uz = positions[b + 2] - positions[a + 2];
      const vx = positions[c] - positions[a], vy = positions[c + 1] - positions[a + 1], vz = positions[c + 2] - positions[a + 2];
      const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
      const area = Math.hypot(cx, cy, cz) / 2;
      sx += area * (positions[a] + positions[b] + positions[c]) / 3;
      sy += area * (positions[a + 1] + positions[b + 1] + positions[c + 1]) / 3;
      sz += area * (positions[a + 2] + positions[b + 2] + positions[c + 2]) / 3;
      total += area;
    }
    if (total > 0) return [sx / total, sy / total, sz / total];
  }
  for (let i = 0; i < n * 3; i += 3) { sx += positions[i]; sy += positions[i + 1]; sz += positions[i + 2]; }
  return [sx / n, sy / n, sz / n];
}

/** The one translation that puts the reference shell's centre of area on the
 * map's. Applied to every shell alike, so shells from one CT keep their
 * positions to one another — moving each onto the map on its own would stack
 * the chambers into one another. */
export function centroidOffset(mapCentroid, shellCentroid) {
  if (!mapCentroid || !shellCentroid) return [0, 0, 0];
  return [0, 1, 2].map((k) => mapCentroid[k] - shellCentroid[k]);
}

/** How far apart two boxes' centres are, against the size of the larger box.
 *
 * Used to say, before anyone wonders, that the shells sit somewhere else than
 * the map: CT coordinates and mapping coordinates seldom share an origin. A
 * ratio above 1 means the centres are further apart than the larger box is
 * wide — the shells are beside the map, not around it. */
export function separationRatio(boxA, boxB) {
  if (!boxA || !boxB) return 0;
  const centre = (b) => [0, 1, 2].map((k) => (b.min[k] + b.max[k]) / 2);
  const size = (b) => Math.hypot(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]);
  const ca = centre(boxA), cb = centre(boxB);
  const d = Math.hypot(ca[0] - cb[0], ca[1] - cb[1], ca[2] - cb[2]);
  const s = Math.max(size(boxA), size(boxB));
  return s > 0 ? d / s : 0;
}

/** Bounding box of a positions array, or null. */
export function boundsOf(positions) {
  const n = positions ? Math.floor(positions.length / 3) : 0;
  if (!n) return null;
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < n * 3; i += 3) {
    for (let k = 0; k < 3; k++) {
      const v = positions[i + k];
      if (v < min[k]) min[k] = v;
      if (v > max[k]) max[k] = v;
    }
  }
  return { min, max };
}
