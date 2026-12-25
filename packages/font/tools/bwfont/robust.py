"""Verified overlap removal.

skia-pathops occasionally returns a *wrong* union (silently dropping a
region) when contours have near-coincident curves — which our stroked
design produces at every corner (two round caps around the same point).
`robust_union` validates the result against the original nonzero fill by
sampling winding numbers on a grid and retries with tiny perturbations.
"""
from __future__ import annotations

from functools import lru_cache

import numpy as np
import pathops

GRID = 20


@lru_cache(maxsize=8)
def _bezier_basis(steps):
    if not isinstance(steps, int) or isinstance(steps, bool) or steps < 1:
        raise ValueError(f"steps must be >= 1, got {steps!r}")
    t = np.linspace(0, 1, steps + 1)[1:, None]
    quad = np.hstack(((1 - t) ** 2, 2 * (1 - t) * t, t ** 2))
    cubic = np.hstack(((1 - t) ** 3, 3 * (1 - t) ** 2 * t,
                       3 * (1 - t) * t ** 2, t ** 3))
    return quad, cubic


# Most callers use eight steps. Populate this before the first glyph.
_bezier_basis(8)


def _flatten_path(path: pathops.Path, steps=8):
    """pathops.Path -> list of polygons (numpy arrays)."""
    quad, cubic = _bezier_basis(steps)
    polys, chunks, n_pts, last = [], [], 0, None
    for verb, pts in path:
        if verb == pathops.PathVerb.MOVE:
            if n_pts > 2:
                polys.append(np.vstack(chunks))
            p0 = pts[0]
            chunks = [np.array((p0,), dtype=np.float64)]
            n_pts = 1
            last = p0
        elif verb == pathops.PathVerb.LINE:
            p0 = pts[0]
            chunks.append(np.array((p0,), dtype=np.float64))
            n_pts += 1
            last = p0
        elif verb == pathops.PathVerb.QUAD:
            if last is None:
                raise ValueError("QUAD verb before MOVE")
            p0, (p1, p2) = last, pts
            if steps == 8:
                seg = quad @ np.array((p0, p1, p2), dtype=np.float64)
            else:
                # Non-dyadic sample positions retain the original sum order.
                seg = (quad[:, 0, None] * np.array(p0) + quad[:, 1, None] * np.array(p1)
                       + quad[:, 2, None] * np.array(p2))
            chunks.append(seg)
            n_pts += steps
            last = p2
        elif verb == pathops.PathVerb.CUBIC:
            if last is None:
                raise ValueError("CUBIC verb before MOVE")
            p0, (p1, p2, p3) = last, pts
            if steps == 8:
                seg = cubic @ np.array((p0, p1, p2, p3), dtype=np.float64)
            else:
                seg = (cubic[:, 0, None] * np.array(p0) + cubic[:, 1, None] * np.array(p1)
                       + cubic[:, 2, None] * np.array(p2) + cubic[:, 3, None] * np.array(p3))
            chunks.append(seg)
            n_pts += steps
            last = p3
        elif verb == pathops.PathVerb.CLOSE:
            if n_pts > 2:
                polys.append(np.vstack(chunks))
            chunks = []
            n_pts = 0
            last = None
    if n_pts > 2:
        polys.append(np.vstack(chunks))
    return polys


def _winding(polys, pts):
    """Exact nonzero winding, testing only scanline-crossing edges to the right.

    Bucket edges once for each distinct sample y, then evaluate the original
    cross product on the surviving point/edge pairs. Avoid intersection division
    so points on or very close to an edge retain the original boundary rule.
    """
    if not polys or not len(pts):
        return np.zeros(len(pts), dtype=int)
    a = np.concatenate(polys)
    b = np.concatenate([np.vstack((p[1:], p[:1])) for p in polys])
    ys, inverse = np.unique(pts[:, 1], return_inverse=True)
    up = (a[:, 1][None] <= ys[:, None]) & (b[:, 1][None] > ys[:, None])
    dn = (b[:, 1][None] <= ys[:, None]) & (a[:, 1][None] > ys[:, None])
    rows, edges = np.nonzero(up | dn)
    if not len(edges):
        return np.zeros(len(pts), dtype=int)
    counts = np.bincount(rows, minlength=len(ys))
    width = counts.max()
    buckets = np.zeros((len(ys), width), dtype=int)
    columns = np.arange(len(edges)) - np.repeat(np.cumsum(counts) - counts, counts)
    buckets[rows, columns] = edges
    candidates = buckets[inverse]
    xmax = np.maximum(a[:, 0], b[:, 0])
    valid = (np.arange(width)[None] < counts[inverse, None]) & (xmax[candidates] >= pts[:, 0, None])
    points, columns = np.nonzero(valid)
    edges = candidates[points, columns]
    x0, y0 = a[edges, 0], a[edges, 1]
    x1, y1 = b[edges, 0], b[edges, 1]
    cr = (x1 - x0) * (pts[points, 1] - y0) - (pts[points, 0] - x0) * (y1 - y0)
    signs = np.where((y1 > y0) & (cr > 0), 1, np.where((y1 < y0) & (cr < 0), -1, 0))
    result = np.zeros(len(pts), dtype=int)
    np.add.at(result, points, signs)
    return result


def _samples(polys):
    allp = np.concatenate(polys)
    x0, y0 = allp.min(axis=0)
    x1, y1 = allp.max(axis=0)
    # offset grid so samples rarely sit on boundaries
    xs = np.linspace(x0, x1, GRID + 2)[1:-1] + 0.3137
    ys = np.linspace(y0, y1, GRID + 2)[1:-1] + 0.2719
    gx, gy = np.meshgrid(xs, ys)
    return np.stack([gx.ravel(), gy.ravel()], axis=1)


def _ok(want, result: pathops.Path, pts):
    got = _winding(_flatten_path(result), pts) != 0
    bad = int((want != got).sum())
    return bad <= max(2, len(pts) // 100)


def _build(draw_fns, jitter):
    path = pathops.Path()
    pen = path.getPen()
    for i, draw in enumerate(draw_fns):
        if jitter:
            dx = jitter * (((i * 7919) % 13) / 13.0 - 0.5)
            dy = jitter * (((i * 104729) % 17) / 17.0 - 0.5)
            draw(_ShiftPen(pen, dx, dy))
        else:
            draw(pen)
    return path


class _ShiftPen:
    def __init__(self, pen, dx, dy):
        self.pen, self.dx, self.dy = pen, dx, dy

    def _t(self, p):
        return (p[0] + self.dx, p[1] + self.dy)

    def moveTo(self, p):
        self.pen.moveTo(self._t(p))

    def lineTo(self, p):
        self.pen.lineTo(self._t(p))

    def curveTo(self, *ps):
        self.pen.curveTo(*[self._t(p) for p in ps])

    def qCurveTo(self, *ps):
        self.pen.qCurveTo(*[self._t(p) if p is not None else None for p in ps])

    def closePath(self):
        self.pen.closePath()

    def endPath(self):
        self.pen.endPath()


def robust_union(draw_fns, memo=None):
    """draw_fns: list of callables drawing one contour each into a segment
    pen.  Returns a simplified pathops.Path whose fill equals the nonzero
    fill of the input."""
    orig = _build(draw_fns, 0)
    if memo is not None:
        # Exact contour content, including order and the validation shortcut.
        # The caller owns this cache and limits its lifetime to one instance.
        key = (len(draw_fns), tuple(orig))
        if key in memo:
            return pathops.Path(memo[key])
        result = _union(draw_fns, orig)
        memo[key] = pathops.Path(result)
        return result
    return _union(draw_fns, orig)


def _union(draw_fns, orig):
    if len(draw_fns) < 2:
        if not draw_fns:
            return orig
        p = pathops.Path(orig)
        try:
            p.simplify(fix_winding=True, keep_starting_points=False)
            return p
        except pathops.PathOpsError:
            pass
    orig_polys = _flatten_path(orig)
    if not orig_polys:
        return orig
    pts = _samples(orig_polys)
    want = _winding(orig_polys, pts) != 0 if len(draw_fns) >= 2 else None
    last = None
    for jitter in (0, 0.02, 0.08, 0.25, 0.6, 1.2, 2.0, 3.0):
        p = pathops.Path(orig) if jitter == 0 else _build(draw_fns, jitter)
        try:
            p.simplify(fix_winding=True, keep_starting_points=False)
        except pathops.PathOpsError:
            continue
        last = p
        if len(draw_fns) < 2 or _ok(want, p, pts):
            return p
    # drop contours that are degenerate on their own (collapsed counters)
    keep = []
    for draw in draw_fns:
        one = _build([draw], 0)
        try:
            one.simplify(fix_winding=False)
            keep.append(draw)
        except pathops.PathOpsError:
            pass
    if 0 < len(keep) < len(draw_fns):
        for jitter in (0, 0.02, 0.25, 1.0):
            p = _build(keep, jitter)
            try:
                p.simplify(fix_winding=True, keep_starting_points=False)
                return p
            except pathops.PathOpsError:
                continue
    import logging
    logging.getLogger("bwfont").warning("robust_union: could not verify union; using best effort")
    return last if last is not None else orig
