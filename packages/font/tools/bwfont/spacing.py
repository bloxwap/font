"""Automatic sidebearings (HT-Letterspacer-style area measurement)."""
from __future__ import annotations

import numpy as np

from .preview import union
from .robust import _flatten_path


def polygons(contours):
    if not contours:
        return []
    return _flatten_path(union(contours), steps=8)


def profile(polys, ys):
    """For each y return (xmin, xmax) of ink, or None."""
    if not polys or not ys:
        return [None] * len(ys)
    x0s = []
    y0s = []
    x1s = []
    y1s = []
    for poly in polys:
        arr = poly if isinstance(poly, np.ndarray) else np.asarray(poly, dtype=np.float64)
        if arr.ndim != 2 or len(arr) < 2:
            continue
        nxt = np.empty_like(arr)
        nxt[:-1] = arr[1:]
        nxt[-1] = arr[0]
        mask = arr[:, 1] != nxt[:, 1]
        if np.any(mask):
            x0s.append(arr[mask, 0])
            y0s.append(arr[mask, 1])
            x1s.append(nxt[mask, 0])
            y1s.append(nxt[mask, 1])
    if not x0s:
        return [None] * len(ys)
    ax = np.concatenate(x0s)
    ay = np.concatenate(y0s)
    bx = np.concatenate(x1s)
    by = np.concatenate(y1s)
    slope = (bx - ax) / (by - ay)
    ymin_e = np.minimum(ay, by)
    ymax_e = np.maximum(ay, by)
    ya = np.asarray(ys, dtype=np.float64)[:, None]
    hit = (ymin_e <= ya) & (ya < ymax_e)
    has_hit = hit.any(axis=1)
    xs = ax + (ya - ay) * slope
    mins = np.where(hit, xs, np.inf).min(axis=1)
    maxs = np.where(hit, xs, -np.inf).max(axis=1)
    return [(float(lo), float(hi)) if ok else None for ok, lo, hi in zip(has_hit, mins, maxs)]


def bbox(polys):
    if not polys:
        return None
    if isinstance(polys[0], np.ndarray):
        allp = np.vstack(polys)
        if not len(allp):
            return None
        mn = allp.min(axis=0)
        mx = allp.max(axis=0)
        return float(mn[0]), float(mn[1]), float(mx[0]), float(mx[1])
    xs = [p[0] for poly in polys for p in poly]
    ys = [p[1] for poly in polys for p in poly]
    if not xs:
        return None
    return min(xs), min(ys), max(xs), max(ys)


def target_sb(W, fixed_advance=False):
    # Proportional letters keep Regular's sidebearing all the way to Black, so
    # the white between heavier strokes does not shrink as they grow (text
    # spacing at every weight; tighter display setting is left to tracking).
    # Fixed cells (Mono, tabular figures) use the original targets: their ink
    # is balanced inside a fixed advance, so the target does not set the gap.
    pts = [(20, 66), (84, 60), (180, 42 if fixed_advance else 60)]
    if W <= pts[0][0]:
        return pts[0][1]
    for (a, sa), (b, sb) in zip(pts, pts[1:]):
        if W <= b:
            return sa + (sb - sa) * (W - a) / (b - a)
    return pts[-1][1]


def autospace(contours, zone, W, xh, cap, factor=0.66, scale=1.0, polys=None, bb=None, fixed_advance=False):
    """Return (lsb, rsb, xmin, xmax) for the glyph."""
    if polys is None:
        polys = polygons(contours)
    if bb is None:
        bb = bbox(polys)
    if bb is None:
        return None
    xmin, ymin, xmax, ymax = bb
    S = target_sb(W, fixed_advance)
    if zone == "uc" or zone == "fig":
        z0, z1 = 0, cap
        S *= 1.12
    elif zone == "lc":
        z0, z1 = 0, xh
    else:
        z0 = max(ymin, -1e9)
        z1 = ymax
        if ymax > xh * 0.6 and ymin < xh * 0.4:
            z0, z1 = max(ymin, 0), min(ymax, cap)
    S *= scale
    if z1 - z0 < 20:
        z0, z1 = ymin, ymax
    n = 40
    ys = [z0 + (z1 - z0) * (i + 0.5) / n for i in range(n)]
    prof = profile(polys, ys)
    clip = 0.2 * xh + W * 0.15
    dl = []
    dr = []
    for pr in prof:
        if pr is None:
            dl.append(clip)
            dr.append(clip)
        else:
            dl.append(min(pr[0] - xmin, clip))
            dr.append(min(xmax - pr[1], clip))
    ml = sum(dl) / len(dl)
    mr = sum(dr) / len(dr)
    # Minimum sidebearing. Diagonal and open-sided letters (A V T Z r k y)
    # sit on this floor rather than on S, so past Regular it grows faster with
    # the stem to keep heavy pairs like VZ / rt / ry from crowding.
    lo = 6 + W * 0.04 + (0.0 if fixed_advance else 0.12 * max(0.0, W - 84))
    lsb = max(lo, S - factor * ml)
    rsb = max(lo, S - factor * mr)
    return lsb, rsb, xmin, xmax
