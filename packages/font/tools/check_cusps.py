#!/usr/bin/env python3
"""Find skeleton strokes that fold back on themselves (a segment whose
direction reverses against its neighbour, or a straight segment that
flips direction between masters).  These render as notches/slivers in
heavy weights and while interpolating.  usage: check_cusps.py [module ...]"""
import sys, os, importlib, pkgutil
from concurrent.futures import ProcessPoolExecutor
sys.path.insert(0, __file__.rsplit('/', 1)[0])
from bwfont.skeleton import GLYPHS, G, params_for, _unfold
from bwfont.geometry import start_tangent, end_tangent, norm, sub, dot, length


def _load(mods):
    import bwfont.glyphs as gl
    if mods:
        for name in mods:
            importlib.import_module(f"bwfont.glyphs.{name}")  # nosemgrep: python.lang.security.audit.non-literal-import.non-literal-import -- first-party glyph modules
        return
    for m in pkgutil.iter_modules(gl.__path__):
        importlib.import_module(f"bwfont.glyphs.{m.name}")  # nosemgrep: python.lang.security.audit.non-literal-import.non-literal-import -- first-party glyph modules from pkgutil, not user input


def seg_dirs(sg):
    if sg.kind == "line":
        d = sub(sg.pts[1], sg.pts[0])
        return (norm(d), norm(d), length(d))
    return (start_tangent(*sg.pts), end_tangent(*sg.pts), length(sub(sg.pts[-1], sg.pts[0])))


def _check_slice(args):
    fam, slant, mods = args
    _load(mods)
    mod_set = set(mods)
    bad = {}
    ref = {}
    items = [
        (n, gd) for n, gd in GLYPHS.items()
        if fam in gd.families
        and (not mod_set or getattr(gd.func, "__module__", "").rsplit(".", 1)[-1] in mod_set)
        # Precomposed Hangul syllables are pure component glyphs with no strokes.
        and not (gd.unicodes and 0xAC00 <= gd.unicodes[0] <= 0xD7A3)
    ]
    for stem in (84, 22, 50, 120, 150, 180):
        params = params_for(fam, stem, slant)
        for n, gd in items:
            g = G(params, n)
            try:
                gd.func(g)
            except Exception:
                continue
            if not g.strokes:
                continue
            for si, s in enumerate(_unfold(x) for x in g.strokes):
                dirs = [seg_dirs(sg) for sg in s.segs]
                for i in range(len(dirs)):
                    key = (n, si, i)
                    a0, a1, L = dirs[i]
                    # 1) fold between consecutive segments of one stroke
                    if i + 1 < len(dirs) and dirs[i + 1][2] > 1 and L > 1:
                        if dot(a1, dirs[i + 1][0]) < 0.2:
                            bad.setdefault(n, set()).add(f"fold s{si} seg{i}->{i+1} @W{stem} {fam}")
                    # 2) straight segment flips direction vs Regular
                    if s.segs[i].kind == "line" and L > 0.5:
                        if stem == 84:
                            ref[(fam, slant, key)] = a0
                        elif (fam, slant, key) in ref and dot(ref[(fam, slant, key)], a0) < 0:
                            bad.setdefault(n, set()).add(f"flip s{si} seg{i} @W{stem} {fam}")
    return bad


def main():
    mods = sys.argv[1:]
    slices = [(fam, slant, mods) for fam in ("sans", "mono") for slant in (0.0, 9.0)]
    try:
        jobs = max(1, min(len(slices), int(os.environ.get("JOBS", str(os.cpu_count() or 1)))))
    except ValueError:
        jobs = min(len(slices), os.cpu_count() or 1)
    bad = {}
    with ProcessPoolExecutor(max_workers=jobs) as ex:
        for part in ex.map(_check_slice, slices):
            for n, errs in part.items():
                bad.setdefault(n, set()).update(errs)
    for n in sorted(bad):
        print(n, "|", "; ".join(sorted(bad[n])[:4]))
    print(f"{len(bad)} glyphs with folds/flips")
    if bad:
        sys.exit(1)


if __name__ == "__main__":
    main()
