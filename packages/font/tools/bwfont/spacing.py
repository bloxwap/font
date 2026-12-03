"""Automatic sidebearings (HT-Letterspacer-style area measurement)."""
from __future__ import annotations

import numpy as np

from .preview import union, path_polys


def polygons(contours):
    if not contours:
        return []
    return [p for p in path_polys(union(contours), steps=8) if len(p) >= 3]


def profile(polys, ys):
    """For each y return (xmin, xmax) of ink, or None."""
    if not polys or not ys:
        return [None] * len(ys)
    x0s = []
    y0s = []
    x1s = []
    y1s = []
    for poly in polys:
        arr = np.asarray(poly, dtype=np.float64)
        nxt = np.roll(arr, -1, axis=0)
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
    dy = by - ay
    slope = (bx - ax) / dy
    ymin_e = np.minimum(ay, by)
    ymax_e = np.maximum(ay, by)
    ya = np.asarray(ys, dtype=np.float64)[:, None]
    hit = (ymin_e <= ya) & (ya < ymax_e)
    out = []
    for row_hit, y in zip(hit, ys):
        if not np.any(row_hit):
            out.append(None)
        else:
            xs = ax[row_hit] + (y - ay[row_hit]) * slope[row_hit]
            out.append((float(xs.min()), float(xs.max())))
    return out


def bbox(polys):
    xs = [p[0] for poly in polys for p in poly]
    ys = [p[1] for poly in polys for p in poly]
    if not xs:
        return None
    return min(xs), min(ys), max(xs), max(ys)


def target_sb(W):
    # (stem, sidebearing) — tighter as weight grows
    pts = [(20, 66), (84, 60), (180, 42)]
    if W <= pts[0][0]:
        return pts[0][1]
    for (a, sa), (b, sb) in zip(pts, pts[1:]):
        if W <= b:
            return sa + (sb - sa) * (W - a) / (b - a)
    return pts[-1][1]


def autospace(contours, zone, W, xh, cap, factor=0.66, scale=1.0, polys=None, bb=None):
    """Return (lsb, rsb, xmin, xmax) for the glyph."""
    if polys is None:
        polys = polygons(contours)
    if bb is None:
        bb = bbox(polys)
    if bb is None:
        return None
    xmin, ymin, xmax, ymax = bb
    if zone == "uc" or zone == "fig":
        z0, z1 = 0, cap
        S = target_sb(W) * 1.12
    elif zone == "lc":
        z0, z1 = 0, xh
        S = target_sb(W)
    else:
        z0 = max(ymin, -1e9)
        z1 = ymax
        if ymax > xh * 0.6 and ymin < xh * 0.4:
            z0, z1 = max(ymin, 0), min(ymax, cap)
        S = target_sb(W)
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
    lo = 6 + W * 0.04
    lsb = max(lo, S - factor * ml)
    rsb = max(lo, S - factor * mr)
    return lsb, rsb, xmin, xmax
