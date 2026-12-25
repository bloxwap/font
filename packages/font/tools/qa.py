#!/usr/bin/env python3
"""Release QA: OTS (browser sanitizer) on every font, basic table sanity,
glyph/cmap counts and Hyperglot language support.  usage: qa.py [fonts_dir]"""
import json, os, subprocess, sys, tempfile
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
import ots
from fontTools.ttLib import TTFont, TTLibError
from check_unicode import unicode_errors


def _check_file(path: Path):
    ots_err = None
    resolved = path.resolve()
    r = ots.sanitize(str(resolved), "/dev/null", capture_output=True)
    if r.returncode != 0:
        ots_err = (path.name, (r.stderr or b"").decode("utf-8", errors="replace")[:300])
        return ots_err, []
    try:
        with TTFont(resolved) as font:
            uni_errs = [(path.name, error) for error in unicode_errors(font)]
    except (TTLibError, OSError, KeyError, ValueError) as exc:
        return (path.name, str(exc)[:300]), []
    return ots_err, uni_errs


def _check_family(fam: Path):
    files = sorted(f for f in fam.rglob("*") if f.suffix in (".otf", ".ttf", ".woff", ".woff2"))
    bad = []
    unicode_bad = []
    for f in files:
        ots_err, uni_errs = _check_file(f)
        if ots_err is not None:
            bad.append(ots_err)
        unicode_bad.extend(uni_errs)
    vf = sorted((fam / "variable").glob("*.ttf"))
    info = {"files": len(files), "ots_failures": len(bad), "unicode_failures": len(unicode_bad)}
    if vf:
        with TTFont(vf[0]) as t:
            info["glyphs"] = len(t.getGlyphOrder())
            info["codepoints"] = len(t.getBestCmap() or ())
            info["axes"] = [(a.axisTag, a.minValue, a.defaultValue, a.maxValue) for a in t["fvar"].axes] if "fvar" in t else []
            gsub = sorted({fr.FeatureTag for fr in t["GSUB"].table.FeatureList.FeatureRecord}) if ("GSUB" in t and t["GSUB"].table.FeatureList) else []
            gpos = sorted({fr.FeatureTag for fr in t["GPOS"].table.FeatureList.FeatureRecord}) if ("GPOS" in t and t["GPOS"].table.FeatureList) else []
            info["features"] = sorted(set(gsub) | set(gpos))
        with tempfile.TemporaryDirectory(prefix="bloxwap-hyperglot-qa-") as tmp:
            out = subprocess.run([str(Path(sys.executable).parent / "hyperglot"), str(vf[0].resolve())],
                                 cwd=tmp, capture_output=True, text=True).stdout
        tot = [l for l in out.splitlines() if "languages supported in total" in l]
        info["languages"] = int(tot[0].split()[0]) if tot else 0
    return fam.name, info, bad, unicode_bad


def main():
    root = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parent.parent / "fonts")
    fams = sorted(p for p in root.iterdir() if p.is_dir())
    try:
        jobs = max(1, min(max(1, len(fams)), int(os.environ.get("JOBS", str(os.cpu_count() or 1)))))
    except ValueError:
        jobs = min(max(1, len(fams)), os.cpu_count() or 1)
    fails = 0
    report = {}
    with ProcessPoolExecutor(max_workers=jobs) as ex:
        for fam_name, info, bad, unicode_bad in ex.map(_check_family, fams):
            report[fam_name] = info
            for name, err in bad:
                print(f"OTS FAIL {fam_name}/{name}: {err}")
            for name, err in unicode_bad:
                print(f"UNICODE FAIL {fam_name}/{name}: {err}")
            fails += len(bad) + len(unicode_bad)
    print(json.dumps(report, indent=1))
    sys.exit(1 if fails else 0)


if __name__ == "__main__":
    main()
