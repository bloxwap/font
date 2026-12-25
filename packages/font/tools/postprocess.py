#!/usr/bin/env python3
"""Post-process compiled fonts into the distributable layout.

build/<fam>/{variable,otf,ttf}  ->  fonts/<PS>/{variable,otf,ttf,woff2,woff}
                                ->  apps/docs/public/fonts/<PS>/..., apps/docs/public/downloads/*.zip,
                                    apps/docs/public/bloxwap-font.css (the website, see apps/docs/)
"""
from __future__ import annotations

import io
import os
import shutil
import subprocess
import sys
import zipfile
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from fontTools.ttLib import TTFont, newTable

ROOT = Path(__file__).resolve().parent.parent          # packages/font
REPO = ROOT.parent.parent                               # repository root
DOCS = REPO / "apps" / "docs"                           # the Fumadocs website
LICENSE = REPO / "LICENSE"                              # SIL OFL 1.1 text (shipped as OFL.txt)
sys.path.insert(0, str(Path(__file__).resolve().parent))
from bwfont.families import FAMILIES  # noqa: E402

PS = {fid: f.ps for fid, f in FAMILIES.items()}
# CJK (massive Hangul/Han glyph sets) and bitmap-grid Pixel faces must not receive Latin stem hinting.
UNHINTED_PS = frozenset(
    f.ps for f in FAMILIES.values()
    if f.style == "pixel" or any(p in f.packs for p in ("hangul", "han", "han-jp", "kana"))
)


def fix_common(font: TTFont, hinted=False):
    from fontTools.misc.timeTools import timestampNow
    font["OS/2"].fsType = 0
    font["head"].fontRevision = 1.0
    # created and modified. save() recalculates modified from SOURCE_DATE_EPOCH.
    stamp = timestampNow()
    font["head"].created = stamp
    font["head"].modified = stamp
    if "gasp" not in font:
        gasp = newTable("gasp")
        gasp.version = 1
        # smooth + gridfit everywhere (symmetric smoothing for ClearType)
        gasp.gaspRange = {0xFFFF: 0x000F if hinted else 0x000A}
        font["gasp"] = gasp


def autohint(src: Path, dst: Path) -> bool:
    if src.stem.split("-", 1)[0] in UNHINTED_PS:
        return False
    try:
        import ttfautohint
        # hint_composites=False lets composite glyphs inherit component hints instead of duplicating bytecode.
        ttfautohint.ttfautohint(in_file=str(src), out_file=str(dst), hint_composites=False,
                                no_info=True, increase_x_height=0, default_script="latn",
                                fallback_script="latn")
        return True
    except Exception as e:  # pragma: no cover - hinting is best-effort
        print(f"      autohint skipped for {src.name}: {e}")
        return False


def process_static_ttf(args):
    src, out_ttf, out_woff2, out_woff = args
    tmp = out_ttf.with_suffix(".hinted.ttf")
    hinted = autohint(src, tmp)
    f = TTFont(tmp if hinted else src)
    fix_common(f, hinted)
    f.save(out_ttf)
    if hinted:
        tmp.unlink()
    # Reuse the saved TTF bytes in memory (avoid re-reading from disk twice);
    # encode WOFF before WOFF2 so WOFF2 table transforms never affect WOFF.
    raw = out_ttf.read_bytes()
    for flavor, out in (("woff", out_woff), ("woff2", out_woff2)):
        w = TTFont(io.BytesIO(raw), recalcTimestamp=False)
        w.flavor = flavor
        w.save(out)
    return out_ttf.name


def process_otf(args):
    src, out = args
    f = TTFont(src)
    fix_common(f)
    f.save(out)
    return out.name


OVERLAP_SIMPLE = 0x40
OVERLAP_COMPOUND = 0x0400


def set_overlap_flags(font: TTFont):
    """Variable fonts keep their overlapping strokes (removing overlaps would break
    master compatibility). Flag them so Apple's rasterizer (Safari, and Chrome on
    macOS) fills overlaps with the non-zero rule cleanly instead of anti-aliasing
    seams and dark spots along every join, which reads as jagged text."""
    glyf = font["glyf"]
    for name in glyf.keys():
        g = glyf[name]
        if g.isComposite():
            if g.components:
                g.components[0].flags |= OVERLAP_COMPOUND
        elif g.numberOfContours > 0:
            if getattr(g, "flags", None):
                g.flags[0] |= OVERLAP_SIMPLE


def process_vf(args):
    src, out_ttf, out_woff2 = args
    f = TTFont(src)
    fix_common(f)
    set_overlap_flags(f)
    f.save(out_ttf)
    w = TTFont(io.BytesIO(out_ttf.read_bytes()), recalcTimestamp=False)
    w.flavor = "woff2"
    w.save(out_woff2)
    return out_ttf.name


def _dispatch(item):
    kind, args = item
    if kind == "vf":
        return process_vf(args)
    if kind == "otf":
        return process_otf(args)
    return process_static_ttf(args)


def _jobs() -> int:
    try:
        return max(1, int(os.environ.get("JOBS", str(os.cpu_count() or 1))))
    except ValueError:
        return os.cpu_count() or 1


def _run(fams):
    jobs_static, jobs_otf, jobs_vf = [], [], []
    for fam in fams:
        expected = 18 if FAMILIES[fam].italic else 9
        for sub, ext, count in [('variable', 'ttf', expected // 9), ('otf', 'otf', expected), ('ttf', 'ttf', expected)]:
            found = list((ROOT / 'build' / fam / sub).glob('*.' + ext))
            if len(found) != count:
                raise RuntimeError(f'{fam}/{sub}: expected {count} inputs, found {len(found)}; output retained')
    for fam in fams:
        ps = PS[fam]
        b = ROOT / "build" / fam
        d = ROOT / "fonts" / ps
        if d.exists():
            shutil.rmtree(d)
        for sub in ("variable", "otf", "ttf", "woff2", "woff"):
            (d / sub).mkdir(parents=True, exist_ok=True)
        for p in sorted((b / "variable").glob("*.ttf")):
            jobs_vf.append((p, d / "variable" / p.name, d / "variable" / (p.stem + ".woff2")))
        for p in sorted((b / "otf").glob("*.otf")):
            jobs_otf.append((p, d / "otf" / p.name))
        for p in sorted((b / "ttf").glob("*.ttf")):
            jobs_static.append((p, d / "ttf" / p.name, d / "woff2" / (p.stem + ".woff2"),
                                d / "woff" / (p.stem + ".woff")))
    # Schedule all VF/static/OTF work in one pool sorted largest-input-first so
    # slow CJK fonts start immediately without stage barriers between formats.
    all_jobs = (
        [("vf", j) for j in jobs_vf]
        + [("static", j) for j in jobs_static]
        + [("otf", j) for j in jobs_otf]
    )
    all_jobs.sort(key=lambda item: item[1][0].stat().st_size, reverse=True)
    with ProcessPoolExecutor(max_workers=min(_jobs(), max(1, len(all_jobs)))) as ex:
        for _ in ex.map(_dispatch, all_jobs):
            pass
    print(f"    {len(jobs_vf)} variable, {len(jobs_otf)} otf, {len(jobs_static)} ttf/woff/woff2")


def run(fams):
    """Generate every replacement before committing any distribution changes."""
    import tempfile
    global ROOT
    original = ROOT
    with tempfile.TemporaryDirectory(dir=original, prefix='.postprocess-') as temporary:
        stage = Path(temporary)
        (stage / 'build').symlink_to(original / 'build', target_is_directory=True)
        try:
            ROOT = stage
            _run(fams)
        finally:
            ROOT = original
        committed = []
        backups = []
        try:
            for fam in fams:
                target = original / 'fonts' / PS[fam]
                target.parent.mkdir(parents=True, exist_ok=True)
                backup = stage / ('backup-' + fam)
                if target.exists():
                    target.rename(backup)
                    backups.append((backup, target))
                (stage / 'fonts' / PS[fam]).rename(target)
                committed.append(target)
        except BaseException:
            for target in committed:
                shutil.rmtree(target)
            for backup, target in backups:
                backup.rename(target)
            raise


def _zip_compress(p: Path) -> int:
    # WOFF2 (Brotli) and WOFF (zlib) are already compressed; deflating them wastes CPU.
    return zipfile.ZIP_STORED if p.suffix in (".woff2", ".woff") else zipfile.ZIP_DEFLATED


def _package_family_zip(args):
    ps, src_dir, dst_zip, lic = args
    with zipfile.ZipFile(dst_zip, "w", zipfile.ZIP_DEFLATED) as z:
        z.write(lic, f"{ps}/OFL.txt")
        for p in sorted(src_dir.rglob("*")):
            if p.is_file():
                rel = p.relative_to(src_dir)
                z.write(p, f"{ps}/{rel}", compress_type=_zip_compress(p))
    return ps


def _package_bundle_zip(args):
    core_dirs, dst_zip, lic = args
    with zipfile.ZipFile(dst_zip, "w", zipfile.ZIP_DEFLATED) as allzip:
        allzip.write(lic, "Bloxwap-Fonts/OFL.txt")
        for ps, d in core_dirs:
            for p in sorted(d.rglob("*")):
                if p.is_file():
                    rel = p.relative_to(d)
                    allzip.write(p, f"Bloxwap-Fonts/{ps}/{rel}", compress_type=_zip_compress(p))
    return "Bloxwap-Fonts"


def _package_zip_task(item):
    kind, args = item
    return _package_bundle_zip(args) if kind == "bundle" else _package_family_zip(args)


def package():
    """Zips and web copies for the website (apps/docs/, a Fumadocs app served at /font/):
    apps/docs/public/downloads/<PS>.zip + Bloxwap-Fonts.zip, apps/docs/public/fonts/<PS>/variable/
    (WOFF2 only) and apps/docs/public/OFL.txt."""
    public = DOCS / "public"
    dl = public / "downloads"
    dl.mkdir(parents=True, exist_ok=True)
    # The all-in-one zip carries the three core families only: with the CJK
    # companions it would exceed GitHub's 100 MB per-file limit.  Script
    # companions ship as their own zips.
    ALL = ("BloxwapSans", "BloxwapMono", "BloxwapPixel")
    zip_tasks = []
    present = []
    for ps in PS.values():
        d = ROOT / "fonts" / ps
        if not d.exists():
            continue
        present.append((ps, d))
        zip_tasks.append(("family", (ps, d, dl / f"{ps}.zip", LICENSE)))
    core_present = [(ps, d) for ps, d in present if ps in ALL]
    zip_tasks.insert(0, ("bundle", (core_present, dl / "Bloxwap-Fonts.zip", LICENSE)))
    if zip_tasks:
        with ProcessPoolExecutor(max_workers=min(_jobs(), len(zip_tasks))) as ex:
            list(ex.map(_package_zip_task, zip_tasks))
    for ps, d in present:
        # Hosted variable WOFF2 only; static web and desktop fonts ship in the zips.
        w = public / "fonts" / ps
        if w.exists():
            shutil.rmtree(w)
        (w / "variable").mkdir(parents=True)
        for p in (d / "variable").glob("*.woff2"):
            shutil.copy2(p, w / "variable" / p.name)
        shutil.copy2(LICENSE, w / "variable" / "LICENSE")
    shutil.copy2(LICENSE, public / "OFL.txt")
    # the two static TTFs the website's social cards are rendered with (Satori needs TTF/OTF)
    og = DOCS / "assets" / "og"
    og.mkdir(parents=True, exist_ok=True)
    for style in ("SemiBold", "Black"):
        src = ROOT / "fonts" / "BloxwapSans" / "ttf" / f"BloxwapSans-{style}.ttf"
        if src.exists():
            shutil.copy2(src, og / src.name)


def stamp_site():
    """Cache-busting for the website: hash the web fonts, then write the combined
    stylesheet apps/docs/public/bloxwap-font.css (URLs carry ?v=<hash>) and the
    FONT_VERSION constant in apps/docs/lib/font-version.ts that the app appends to
    its own font and stylesheet URLs. See tools/webfonts.py."""
    import webfonts
    webfonts.write_subsets(DOCS / "public")
    webfonts.write_css(DOCS / "public")


if __name__ == "__main__":
    from toolchain import check_toolchain, ensure_source_date_epoch
    check_toolchain()
    ensure_source_date_epoch()
    fams = sys.argv[1:] or [f for f in PS if (ROOT / "build" / f).exists()]
    run(fams)
    package()
    stamp_site()
    sd = ROOT / "tools" / "site_data.py"
    if sd.exists():
        subprocess.run([sys.executable, str(sd),
                        *[arg for fam in fams for arg in ("--only", fam)]], check=True)
