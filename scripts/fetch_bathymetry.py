# /// script
# requires-python = ">=3.11"
# dependencies = [
#     "numpy",
#     "pyshp",
#     "shapely>=2.1",
# ]
# ///
"""
Convert shapefiles of polygons to a compact JSON list of merged polygons.
"""

import argparse
import json
import os
import shutil
import tempfile
import urllib.request
import zipfile

import numpy as np
import shapefile
import shapely
import shapely.geometry
from shapely.geometry import Polygon
from shapely.geometry.polygon import orient

WGS84_A = 6378137.0
WGS84_F = 1 / 298.257223563
WGS84_B = (1 - WGS84_F) * WGS84_A

DECIMAL_PLACES = 6
MAX_LATITUDE = 89.999999

BATHYMETRY_URLS = [
    'https://www.naturalearthdata.com/download/10m/physical/ne_10m_bathymetry_all.zip',
    'https://naciscdn.org/naturalearth/10m/physical/ne_10m_bathymetry_all.zip',
]
BATHYMETRY_OUTFILE = 'ne_10m_bathymetry.json'


def vincenty(lon1, lat1, lon2, lat2, maxiter=200, tol=1e-12):
    """Vincenty distance in meters on the WGS84 ellipsoid; degrees in, arrays broadcast."""
    a, b, f = WGS84_A, WGS84_B, WGS84_F
    lon1, lat1, lon2, lat2 = np.broadcast_arrays(
        *(np.radians(np.asarray(v, dtype=float)) for v in (lon1, lat1, lon2, lat2)))
    L = (lon2 - lon1 + np.pi) % (2 * np.pi) - np.pi
    U1 = np.arctan((1 - f) * np.tan(lat1))
    U2 = np.arctan((1 - f) * np.tan(lat2))
    sinU1, cosU1 = np.sin(U1), np.cos(U1)
    sinU2, cosU2 = np.sin(U2), np.cos(U2)
    lam = L.copy()
    for _ in range(maxiter):
        sinLam, cosLam = np.sin(lam), np.cos(lam)
        sinSigma = np.hypot(cosU2 * sinLam, cosU1 * sinU2 - sinU1 * cosU2 * cosLam)
        cosSigma = sinU1 * sinU2 + cosU1 * cosU2 * cosLam
        sigma = np.arctan2(sinSigma, cosSigma)
        safeSinSigma = np.where(sinSigma == 0, 1, sinSigma)
        sinAlpha = cosU1 * cosU2 * sinLam / safeSinSigma
        cos2Alpha = 1 - sinAlpha ** 2
        safeCos2Alpha = np.where(cos2Alpha == 0, 1, cos2Alpha)
        cos2SigmaM = np.where(
            cos2Alpha == 0, 0, cosSigma - 2 * sinU1 * sinU2 / safeCos2Alpha)
        C = f / 16 * cos2Alpha * (4 + f * (4 - 3 * cos2Alpha))
        lamPrev = lam
        lam = L + (1 - C) * f * sinAlpha * (sigma + C * sinSigma * (
            cos2SigmaM + C * cosSigma * (-1 + 2 * cos2SigmaM ** 2)))
        if np.all(np.abs(lam - lamPrev) < tol):
            break
    u2 = cos2Alpha * (a * a - b * b) / (b * b)
    A = 1 + u2 / 16384 * (4096 + u2 * (-768 + u2 * (320 - 175 * u2)))
    B = u2 / 1024 * (256 + u2 * (-128 + u2 * (74 - 47 * u2)))
    deltaSigma = B * sinSigma * (cos2SigmaM + B / 4 * (
        cosSigma * (-1 + 2 * cos2SigmaM ** 2) -
        B / 6 * cos2SigmaM * (-3 + 4 * sinSigma ** 2) * (-3 + 4 * cos2SigmaM ** 2)))
    return np.where(sinSigma == 0, 0.0, b * A * (sigma - deltaSigma))


def local_distance(lon1, lat1, lon2, lat2):
    """Distance in meters, within a fraction of a percent of Vincenty below ~100 km."""
    a, f = WGS84_A, WGS84_F
    e2 = f * (2 - f)
    phi = np.radians((lat1 + lat2) / 2)
    w = 1 - e2 * np.sin(phi) ** 2
    meridional = a * (1 - e2) / w ** 1.5
    normal = a / np.sqrt(w)
    dlon = (lon2 - lon1 + 180) % 360 - 180
    return np.hypot(np.radians(dlon) * normal * np.cos(phi),
                    np.radians(lat2 - lat1) * meridional)


def closest_on_segment(pts, start, end):
    """Lon and lat arrays of the closest point on a lon/lat segment to each point."""
    scale = np.cos(np.radians((start[1] + end[1]) / 2))
    dx = (end[0] - start[0]) * scale
    dy = end[1] - start[1]
    seglen2 = dx * dx + dy * dy
    if seglen2:
        t = (((pts[:, 0] - start[0]) * scale * dx + (pts[:, 1] - start[1]) * dy) /
             seglen2)
        t = np.clip(t, 0, 1)
    else:
        t = np.zeros(len(pts))
    return start[0] + t * (end[0] - start[0]), start[1] + t * (end[1] - start[1])


def farthest_beyond(pts, start, end, epsilon):
    """Index of the point farthest from the segment if over epsilon away, else None."""
    lon, lat = closest_on_segment(pts, start, end)
    approx_dist = local_distance(pts[:, 0], pts[:, 1], lon, lat)
    approx_max = approx_dist.max()
    safety_margin = 0.9
    if approx_max <= epsilon * safety_margin:
        return None
    candidates = np.nonzero(approx_dist >= max(epsilon, approx_max) * safety_margin)[0]
    dist = vincenty(pts[candidates, 0], pts[candidates, 1], lon[candidates], lat[candidates])
    farthest = int(np.argmax(dist))
    if dist[farthest] <= epsilon:
        return None
    return int(candidates[farthest])


def rdp(points, epsilon):
    """Ramer-Douglas-Peucker on a list of [lon, lat] points, keeping both ends."""
    if len(points) < 3:
        return points
    pts = np.array(points, dtype=float)
    keep = np.zeros(len(pts), dtype=bool)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        first, last = stack.pop()
        if last - first < 2:
            continue
        idx = farthest_beyond(pts[first + 1:last], pts[first], pts[last], epsilon)
        if idx is not None:
            idx += first + 1
            keep[idx] = True
            stack.append((first, idx))
            stack.append((idx, last))
    return pts[keep].tolist()


def polygons_in(geom):
    """The polygons in a geometry, without any points or lines."""
    if geom.geom_type == 'Polygon':
        return [] if geom.is_empty else [geom]
    if hasattr(geom, 'geoms'):
        return [poly for part in geom.geoms for poly in polygons_in(part)]
    return []


def merge_polygons(geoms):
    """Union polygons into disjoint polygons, which may touch at points."""
    geoms = shapely.make_valid(geoms, method='structure', keep_collapsed=False)
    geoms = [poly for geom in geoms for poly in polygons_in(geom)]
    merged = shapely.union_all(geoms, grid_size=10 ** -DECIMAL_PLACES)
    merged = shapely.transform(merged, lambda coords: np.round(coords, DECIMAL_PLACES))
    return polygons_in(merged)


def read_level(path):
    """Read a shapefile; return its number of polygons and the merged polygons."""
    sf = shapefile.Reader(path)
    polys = []
    for idx in range(len(sf)):
        record = sf.shape(idx)
        if record.shapeType == shapefile.NULL or not record.points:
            continue
        polys.extend(polygons_in(shapely.geometry.shape(record.__geo_interface__)))
    sf.close()

    def clamp_latitude(coords):
        coords[:, 1] = np.clip(coords[:, 1], -MAX_LATITUDE, MAX_LATITUDE)
        return coords

    polys = shapely.transform(polys, clamp_latitude)
    return len(polys), merge_polygons(polys)


def simplify_polygon(poly, epsilon):
    """Simplify each ring of a polygon; None if the outer ring collapses."""
    outer = rdp(list(poly.exterior.coords), epsilon)
    if len(outer) < 4:
        return None
    holes = [rdp(list(ring.coords), epsilon) for ring in poly.interiors]
    return Polygon(outer, [hole for hole in holes if len(hole) >= 4])


def ring_is_smaller_than(ring, epsilon):
    """True if every pair of vertices of the ring is less than epsilon apart."""
    pts = np.array(ring.coords)
    max_from_first = vincenty(pts[0, 0], pts[0, 1], pts[:, 0], pts[:, 1]).max()
    if max_from_first >= epsilon:
        return False
    if max_from_first * 2 < epsilon:
        return True
    first, second = np.triu_indices(len(pts), 1)
    return vincenty(pts[first, 0], pts[first, 1],
                    pts[second, 0], pts[second, 1]).max() < epsilon


def simplify_level(polys, epsilon):
    """
    Simplify, merge again to resolve crossings, and drop rings smaller than
    epsilon.  Returns the polygons, the number that crossed themselves before
    merging, and the number of small rings dropped.
    """
    simplified = [simple for simple in (simplify_polygon(poly, epsilon) for poly in polys)
                  if simple is not None]
    num_crossing = sum(not poly.is_valid for poly in simplified)
    result = []
    num_dropped = 0
    for poly in merge_polygons(simplified):
        if ring_is_smaller_than(poly.exterior, epsilon):
            num_dropped += 1 + len(poly.interiors)
            continue
        holes = [ring for ring in poly.interiors if not ring_is_smaller_than(ring, epsilon)]
        num_dropped += len(poly.interiors) - len(holes)
        result.append(Polygon(poly.exterior, holes))
    return result, num_crossing, num_dropped


def to_json(poly):
    """A list of points, or an outer/inner dict; outer rings clockwise."""
    poly = orient(poly, sign=-1.0)
    outer = [list(pt) for pt in poly.exterior.coords]
    if not poly.interiors:
        return outer
    return {
        'outer': outer,
        'inner': [[list(pt) for pt in ring.coords] for ring in poly.interiors],
    }


def count_rings(polys):
    return sum(1 + len(poly.interiors) for poly in polys)


def count_vertices(polys):
    return sum(len(ring.coords) for poly in polys
               for ring in [poly.exterior, *poly.interiors])


def smallest_edge(rings):
    """Shortest edge in meters and its endpoints: (distance, [lon, lat], [lon, lat])."""
    shortest = (np.inf, None, None)
    for ring in rings:
        pts = np.array(ring, dtype=float)
        dist = vincenty(pts[:-1, 0], pts[:-1, 1], pts[1:, 0], pts[1:, 1])
        idx = int(np.argmin(dist))
        if dist[idx] < shortest[0]:
            shortest = (float(dist[idx]), pts[idx].tolist(), pts[idx + 1].tolist())
    return shortest


def download_shapefiles(urls, destdir):
    """
    Download a zip of shapefiles from the first url that yields a zip file and
    extract its shapefiles into destdir.
    """
    zippath = os.path.join(destdir, 'download.zip')
    for url in urls:
        print(f'Downloading {url}')
        request = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'})
        try:
            with urllib.request.urlopen(request) as response, open(zippath, 'wb') as fptr:
                shutil.copyfileobj(response, fptr)
        except OSError as exc:
            print(f'Download failed: {exc}')
            continue
        if zipfile.is_zipfile(zippath):
            break
        print('Download is not a zip file')
    else:
        raise SystemExit('Could not download the shapefiles')
    shapedir = os.path.join(destdir, 'shapefiles')
    os.makedirs(shapedir)
    with zipfile.ZipFile(zippath) as zptr:
        for info in zptr.infolist():
            name = os.path.basename(info.filename)
            if info.is_dir() or not name.lower().endswith(('.shp', '.shx', '.dbf')):
                continue
            with zptr.open(info) as src, open(os.path.join(shapedir, name), 'wb') as dest:
                shutil.copyfileobj(src, dest)
    os.unlink(zippath)
    return shapedir


def convert(args):
    """Convert the shapefiles in args.basepath to args.outfile."""
    output = []
    before = {'polygons': 0, 'rings': 0, 'vertices': 0}
    total_crossing = total_dropped = 0
    for file in sorted(os.listdir(args.basepath)):
        if not file.endswith('.shp'):
            continue
        num_input, polys = read_level(os.path.join(args.basepath, file))
        message = f'{file}: {num_input} polygons merged into {len(polys)}'
        if args.simplify:
            before['polygons'] += len(polys)
            before['rings'] += count_rings(polys)
            before['vertices'] += count_vertices(polys)
            polys, num_crossing, num_dropped = simplify_level(polys, args.simplify)
            total_crossing += num_crossing
            total_dropped += num_dropped
            message += (f', {len(polys)} after simplification ({num_crossing} crossed '
                        f'themselves, {num_dropped} small rings dropped)')
        print(message)
        output.extend(to_json(poly) for poly in polys)
    with open(args.outfile, 'w') as fptr:
        fptr.write(json.dumps(output, separators=(',', ':')))

    rings = [ring for poly in output
             for ring in ([poly] if isinstance(poly, list)
                          else [poly['outer']] + poly['inner'])]
    vertices = sum(len(ring) for ring in rings)
    num_with_holes = sum(1 for poly in output if isinstance(poly, dict))
    print(f'Polygons: {len(output)} ({num_with_holes} with holes)')
    print(f'Rings: {len(rings)}')
    print(f'Vertices: {vertices} ({vertices - len(rings)} excluding the '
          'repeated closing vertex of each ring)')
    if rings:
        dist, pt1, pt2 = smallest_edge(rings)
        print(f'Smallest edge: {dist:.4g} m, from {pt1} to {pt2}')
    if args.simplify:
        print(f'Simplification at {args.simplify:g} m: polygons '
              f'{before["polygons"]} -> {len(output)}, rings {before["rings"]} -> '
              f'{len(rings)}, vertices {before["vertices"]} -> {vertices}; '
              f'{total_crossing} crossed themselves; {total_dropped} small rings dropped')


def main():
    parser = argparse.ArgumentParser(description=__doc__.strip().split('\n')[0])
    parser.add_argument(
        'basepath', nargs='?',
        help='Directory of shapefiles to convert (default: current directory).  '
        'With --download, omit this and give only the outfile.')
    parser.add_argument(
        'outfile', nargs='?',
        help='Output JSON file (default: polygons.json, or '
        f'{BATHYMETRY_OUTFILE} with --download).')
    parser.add_argument(
        '--download', action='store_true',
        help='Download the Natural Earth 10m bathymetry shapefiles to a '
        'temporary directory and convert them.')
    parser.add_argument(
        '--url', action='append',
        help='With --download, the zip file of shapefiles to download.  Repeat '
        'to give fallbacks (default: the Natural Earth site, then its CDN).')
    parser.add_argument(
        '--simplify', type=float, metavar='METERS',
        help='Simplify rings with Ramer-Douglas-Peucker, removing vertices '
        'within this Vincenty distance in meters of the simplified outline.')
    args = parser.parse_args()
    if args.url and not args.download:
        parser.error('--url requires --download')
    if args.download:
        if args.outfile is not None:
            parser.error('with --download, give only the outfile')
        args.outfile = args.basepath or BATHYMETRY_OUTFILE
        with tempfile.TemporaryDirectory() as tempdir:
            args.basepath = download_shapefiles(args.url or BATHYMETRY_URLS, tempdir)
            convert(args)
    else:
        args.basepath = args.basepath or '.'
        args.outfile = args.outfile or 'polygons.json'
        convert(args)


if __name__ == '__main__':
    main()
