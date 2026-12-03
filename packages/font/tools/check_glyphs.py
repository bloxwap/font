#!/usr/bin/env python3
"""Check glyph skeletons: they must build at every master (upright+italic,
sans+mono) and stay point-compatible across weights.

usage: check_glyphs.py [module_name ...]     e.g. check_glyphs.py latin_upper
       (no args = all glyphs)
"""
import os, sys, traceback
from concurrent.futures import ProcessPoolExecutor
sys.path.insert(0, __file__.rsplit('/', 1)[0])
from bwfont.build import load_glyph_modules
from bwfont.skeleton import GLYPHS, G, params_for, outline
from bwfont.geometry import Plan
from bwfont import preview


def _mod(gd):
    return getattr(gd.func, "__module__", "").rsplit(".", 1)[-1]


def sig(cs):
    return [tuple(op[0] for op in c.ops) for c in cs]


def _check_slice(args):
    fam, slant, packs, mods = args
    load_glyph_modules(packs)
    mod_set = set(mods)
    names = [n for n, gd in GLYPHS.items() if ((not mod_set) or _mod(gd) in mod_set)
             and (packs is None or set(gd.pack if isinstance(gd.pack, tuple) else (gd.pack,)) & packs)]
    plan = Plan()
    bad = 0
    messages = []
    for n in names:
        gd = GLYPHS[n]
        if fam not in gd.families:
            continue
        sigs = {}
        try:
            for stem in (84, 22, 180):
                g = G(params_for(fam, stem, slant), n)
                gd.func(g)
                cs = outline(g, plan, n)
                sigs[stem] = sig(cs)
                if cs:
                    preview.union(cs)
        except Exception as e:
            bad += 1
            messages.append(f"ERROR {n} [{fam} slant={slant}]: {e!r}\n{traceback.format_exc(limit=3)}")
            continue
        if not (sigs[84] == sigs[22] == sigs[180]):
            bad += 1
            messages.append(
                f"INCOMPATIBLE {n} [{fam} slant={slant}]: contours "
                f"{[len(x) for x in sigs[22]]} / {[len(x) for x in sigs[84]]} / {[len(x) for x in sigs[180]]}"
            )
    return len(names), bad, messages


def main():
    args = sys.argv[1:]
    packs = None
    if "--pack" in args:
        i = args.index("--pack")
        packs = set(args[i + 1].split(","))
        args = args[:i] + args[i + 2:]
    mods = args
    slices = [(fam, slant, packs, mods) for fam in ("sans", "mono") for slant in (0.0, 9.0)]
    jobs = max(1, min(len(slices), int(os.environ.get("JOBS", str(os.cpu_count() or 1)))))
    bad = 0
    total = 0
    with ProcessPoolExecutor(max_workers=jobs) as ex:
        for count, b, messages in ex.map(_check_slice, slices):
            total = count
            bad += b
            for msg in messages:
                print(msg)
    print(f"checked {total} glyphs, {bad} problems")
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
