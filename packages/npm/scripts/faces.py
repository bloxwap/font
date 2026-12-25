"""Decode hash-pinned static WOFF2s into native TTFs in @bloxwap/font.
Outlines, cmap, metrics, and shaping features stay intact while mobile-unused
TrueType hinting bytecode/tables and post v2.0 glyph names are stripped.
Variable web font files are never edited.
"""
from collections import defaultdict
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
from functools import lru_cache
import hashlib
from io import BytesIO
import json
import os
from pathlib import Path
import fontTools
from fontTools.ttLib import TTFont, newTable
from fontTools.ttLib.tables import ttProgram
from fontTools.unicodedata import script
from static_sources import read_source, resolve_sources

ROOT = Path(__file__).resolve().parents[1]
NATIVE_ROOT = ROOT / 'native'
VERSION = json.loads((ROOT / 'package.json').read_text())['version']
GENERATOR = f'fonttools {fontTools.__version__} (native-unhinted-v2)'
WEIGHTS = {100: 'Thin', 200: 'ExtraLight', 300: 'Light', 400: 'Regular',
           500: 'Medium', 600: 'SemiBold', 700: 'Bold', 800: 'ExtraBold', 900: 'Black'}
NATIVE_GROUPS = {'core': ['BloxwapSans', 'BloxwapMono', 'BloxwapPixel']}
for suffix in ['Arabic', 'Hebrew', 'Armenian', 'Georgian', 'JP', 'KR', 'SC']:
    NATIVE_GROUPS[suffix.lower()] = [f'BloxwapSans{suffix}', f'BloxwapMono{suffix}']


@lru_cache(maxsize=None)
def _digest(path, size, mtime_ns):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def digest(path):
    # Reuse hashes within each process, but never reuse one after a file is rewritten.
    status = path.stat()
    return _digest(path, status.st_size, status.st_mtime_ns)


def metadata(path, font, asset_path=None, **extra):
    if 'name' not in font or 'OS/2' not in font:
        raise RuntimeError(f'Font missing required name or OS/2 table: {path}')
    cmap = font.getBestCmap() if 'cmap' in font else None
    script_tags = {script(cp) for cp in (cmap or ())}
    scripts = sorted(script_tags - {'Zyyy', 'Zinh', 'Zzzz'}) or sorted(script_tags - {'Zzzz'})
    return dict(dict(path=asset_path or str(path.relative_to(ROOT)), family=font['name'].getDebugName(1),
                weight=font['OS/2'].usWeightClass,
                style='italic' if font['OS/2'].fsSelection & 1 else 'normal',
                scripts=scripts,
                version=font['name'].getDebugName(5), packageVersion=VERSION,
                bytes=path.stat().st_size, sha256=digest(path)), **extra)


def face_path(face, native_root=NATIVE_ROOT):
    raw = face['path']
    if not isinstance(raw, str) or not raw or '\x00' in raw or '\\' in raw:
        raise RuntimeError(f'Invalid face path: {raw!r}')
    if face['format'] == 'woff2':
        base = ROOT
        rel = raw
    else:
        base = Path(native_root)
        rel = raw.removeprefix('native/')
    rel_path = Path(rel)
    if not rel or rel_path.is_absolute() or '..' in rel_path.parts:
        raise RuntimeError(f'Invalid face path: {raw!r}')
    candidate = base / rel_path
    base_resolved = base.resolve()
    target_resolved = candidate.resolve()
    if target_resolved == base_resolved or not target_resolved.is_relative_to(base_resolved):
        raise RuntimeError(f'Face path escapes root: {raw!r}')
    return candidate


def _write_if_changed(path, data):
    raw = data.encode() if isinstance(data, str) else data
    if path.is_file() and path.read_bytes() == raw:
        return
    path.write_bytes(raw)


def web_face(task):
    path, cached = task
    if cached and cached['packageVersion'] == VERSION and cached['sha256'] == digest(path):
        return cached
    with TTFont(path, recalcTimestamp=False, lazy=True) as variable:
        if 'fvar' not in variable:
            raise RuntimeError(f'Expected variable font with fvar table: {path}')
        axes = {a.axisTag: dict(min=a.minValue, default=a.defaultValue, max=a.maxValue)
                for a in variable['fvar'].axes}
        if 'wght' not in axes:
            raise RuntimeError(f'Variable font missing wght axis: {path}')
        return metadata(path, variable, format='woff2', axes=axes,
                        weight=[axes['wght']['min'], axes['wght']['max']],
                        **({'subset': path.stem.rsplit('.', 1)[1]} if '.' in path.stem else {}))


def _optimize_native_ttf(face):
    """Strip unused Windows ClearType TT bytecode and post v2.0 glyph names for mobile TTFs.
    Outlines, cmap, metrics, GSUB, GPOS, and post header flags (including isFixedPitch) stay intact.
    """
    for tag in ('fpgm', 'prep', 'cvt ', 'hdmx', 'LTSH', 'VDMX'):
        if tag in face:
            del face[tag]
    if 'glyf' in face:
        glyf = face['glyf']
        for glyph_name in glyf.keys():
            glyph = glyf[glyph_name]
            if glyph.isComposite():
                if hasattr(glyph, 'program'):
                    del glyph.program
                for comp in glyph.components:
                    comp.flags &= ~0x0100  # WE_HAVE_INSTRUCTIONS
            elif glyph.numberOfContours > 0:
                prog = ttProgram.Program()
                prog.fromBytecode(b'')
                glyph.program = prog
    maxp = face['maxp']
    if hasattr(maxp, 'maxZones'):
        maxp.maxZones = 1
        maxp.maxTwilightPoints = 0
    if hasattr(maxp, 'maxStorage'):
        maxp.maxStorage = 0
        maxp.maxFunctionDefs = 0
        maxp.maxInstructionDefs = 0
        maxp.maxStackElements = 0
        maxp.maxSizeOfInstructions = 0
    face['head'].flags &= ~0x0014
    gasp = newTable('gasp')
    gasp.version = 1
    gasp.gaspRange = {0xFFFF: 0x000A}
    face['gasp'] = gasp
    if 'post' in face:
        face['post'].formatType = 3.0
        face['post'].extraNames = []
        face['post'].mapping = {}


def native_face(task):
    web, weight, label, cached, native_root, sources = task
    path = ROOT / web['path']
    family = path.parent.name
    italic = web['style'] == 'italic'
    source_suffix = ('Italic' if label == 'Regular' else label + 'Italic') if italic else label
    static_source = sources[family, f'{family}-{source_suffix}.woff2']
    name = f'{family}-{label}' + ('Italic' if italic else '')
    target = native_root / family / f'{name}.ttf'
    asset_path = f'native/{family}/{name}.ttf'
    provenance = dict(package='@bloxwap/font', registrationName=name,
                      source=static_source[3], sourceSha256=static_source[2],
                      variableSource=web['path'], variableSourceSha256=web['sha256'],
                      generation='decode-static-woff2-and-register')
    if (cached and cached['packageVersion'] == VERSION and cached['path'] == asset_path
            and all(cached.get(key) == value for key, value in provenance.items())
            and target.is_file() and cached['sha256'] == digest(target)):
        return cached
    with TTFont(BytesIO(read_source(static_source)), recalcTimestamp=False, recalcBBoxes=False, lazy=True) as face:
        if 'fvar' in face or face.sfntVersion != '\x00\x01\x00\x00':
            raise RuntimeError(f'Expected pinned static TrueType source: {static_source}')
        source_weight = face['OS/2'].usWeightClass
        if source_weight != weight:
            raise RuntimeError(f'Expected named usWeightClass {weight}, got {source_weight}: {static_source}')
        # A distinct family for each face works with Expo registration and bare RN on both OSes.
        # Request only this family; do not ask the native renderer to synthesize fontWeight/style.
        for name_id, value in {1: name, 2: 'Regular', 3: f'{VERSION};{name}', 4: name,
                               6: name, 16: name, 17: 'Regular'}.items():
            face['name'].removeNames(nameID=name_id)
            for platform, encoding, language in [(3, 1, 0x409), (1, 0, 0)]:
                face['name'].setName(value, name_id, platform, encoding, language)
        _optimize_native_ttf(face)
        face.flavor = None
        target.parent.mkdir(parents=True, exist_ok=True)
        with open(target, 'wb') as out:
            face.save(out)
        location = {tag: axis['default'] for tag, axis in web['axes'].items()}
        location['wght'] = weight
        return metadata(target, face, asset_path=asset_path, format='ttf', **provenance,
                        sourceWeight=source_weight, axes=location)


def _web_cache_hit(task):
    path, cached = task
    if cached and cached['packageVersion'] == VERSION and cached['sha256'] == digest(path):
        return cached
    return None


def _native_cache_hit(task):
    web, weight, label, cached, native_root, sources = task
    path = ROOT / web['path']
    family = path.parent.name
    italic = web['style'] == 'italic'
    source_suffix = ('Italic' if label == 'Regular' else label + 'Italic') if italic else label
    static_source = sources[family, f'{family}-{source_suffix}.woff2']
    name = f'{family}-{label}' + ('Italic' if italic else '')
    target = native_root / family / f'{name}.ttf'
    asset_path = f'native/{family}/{name}.ttf'
    provenance = dict(package='@bloxwap/font', registrationName=name,
                      source=static_source[3], sourceSha256=static_source[2],
                      variableSource=web['path'], variableSourceSha256=web['sha256'],
                      generation='decode-static-woff2-and-register')
    if (cached and cached['packageVersion'] == VERSION and cached['path'] == asset_path
            and all(cached.get(key) == value for key, value in provenance.items())
            and target.is_file() and cached['sha256'] == digest(target)):
        return cached
    return None


def build(workers=None, paths=None, native_root=NATIVE_ROOT, manifest_path=ROOT / 'manifest.json'):
    if fontTools.__version__ != '4.66.1':
        raise RuntimeError('Build requires fonttools[woff,unicode]==4.66.1; see README')
    if workers is not None and (isinstance(workers, bool) or not isinstance(workers, int) or workers < 1):
        raise ValueError(f'workers must be a positive integer, got {workers!r}')
    # Each invocation must observe fresh file contents, including tests running multiple builds.
    _digest.cache_clear()
    cached = {}
    if manifest_path.exists():
        try:
            previous = json.loads(manifest_path.read_text(encoding='utf-8'))
            if (isinstance(previous, dict)
                    and previous.get('version') == VERSION
                    and previous.get('generator') == GENERATOR
                    and isinstance(previous.get('faces'), list)):
                cached = {
                    f['path']: f for f in previous['faces']
                    if isinstance(f, dict) and isinstance(f.get('path'), str)
                }
        except (OSError, json.JSONDecodeError, UnicodeDecodeError):
            cached = {}
    paths = sorted(paths if paths is not None else (ROOT / 'fonts').glob('*/*.woff2'))
    sources = resolve_sources({p.parent.name for p in paths})
    max_workers = workers or os.cpu_count() or 1
    web_tasks = [(p, cached.get(str(p.relative_to(ROOT)))) for p in paths]
    # Check SHA-256 cache hits on threads (hashlib releases the GIL) so warm builds
    # avoid spawning ProcessPoolExecutor + importing fontTools in every worker.
    with ThreadPoolExecutor(max_workers=min(max_workers, max(1, len(web_tasks)))) as threads:
        web_hits = list(threads.map(_web_cache_hit, web_tasks))
    web_misses = [(i, t) for i, (t, hit) in enumerate(zip(web_tasks, web_hits)) if hit is None]
    web_faces = list(web_hits)
    executor = None
    pool_size = 0
    try:
        if web_misses:
            pool_size = min(max_workers, len(web_misses))
            executor = ProcessPoolExecutor(max_workers=pool_size)
            for (i, _), result in zip(web_misses, executor.map(web_face, [t for _, t in web_misses])):
                web_faces[i] = result
        tasks = []
        for web in web_faces:
            if 'subset' in web:
                continue  # Native generation uses only the complete web sources.
            family = Path(web['path']).parent.name
            for weight, label in WEIGHTS.items():
                name = f'{family}-{label}' + ('Italic' if web['style'] == 'italic' else '')
                asset_path = f'native/{family}/{name}.ttf'
                tasks.append((web, weight, label, cached.get(asset_path), native_root, sources))
        with ThreadPoolExecutor(max_workers=min(max_workers, max(1, len(tasks)))) as threads:
            native_hits = list(threads.map(_native_cache_hit, tasks))
        native_misses = [(i, t) for i, (t, hit) in enumerate(zip(tasks, native_hits)) if hit is None]
        native_faces = list(native_hits)
        if native_misses:
            needed = min(max_workers, len(native_misses))
            if executor is None or needed > pool_size:
                if executor is not None:
                    executor.shutdown(wait=True)
                pool_size = needed
                executor = ProcessPoolExecutor(max_workers=pool_size)
            # Schedule largest source archives first (LPT) so CJK faces start immediately;
            # results are placed by original index i to preserve serial manifest order.
            scheduled = sorted(
                native_misses,
                key=lambda item: (item[1][0]['bytes'], item[0]),
                reverse=True,
            )
            for (i, _), result in zip(scheduled, executor.map(native_face, [t for _, t in scheduled])):
                native_faces[i] = result
    finally:
        if executor is not None:
            executor.shutdown(wait=True)
    # map preserves input order even when workers finish out of order. Keep the serial manifest order.
    faces = []
    index = 0
    for web in web_faces:
        faces.append(web)
        if 'subset' not in web:
            faces.extend(native_faces[index * len(WEIGHTS):(index + 1) * len(WEIGHTS)])
            index += 1
    manifest = dict(schemaVersion=1, package='@bloxwap/font', version=VERSION,
                    license='OFL-1.1', generator=GENERATOR, faces=faces)
    native_root.mkdir(parents=True, exist_ok=True)
    _write_if_changed(native_root / 'package.json', '{"type":"commonjs"}\n')
    license_src = ROOT.parents[1] / 'LICENSE'
    if license_src.is_file():
        _write_if_changed(native_root / 'LICENSE', license_src.read_bytes())
    by_family = defaultdict(list)
    for f in native_faces:
        by_family[Path(f['path']).parent.name].append(f)
    for families in NATIVE_GROUPS.values():
        for family in families:
            entries = by_family.get(family)
            if not entries:
                continue
            family_dir = native_root / family
            _write_if_changed(family_dir / 'index.js', '// Generated Metro asset map. Register before rendering.\nmodule.exports = {\n' +
                ''.join(f'  "{f["registrationName"]}": require("./{Path(f["path"]).name}"),\n' for f in entries) + '};\n')
            _write_if_changed(family_dir / 'index.d.ts', 'declare const faces: {\n' +
                ''.join(f'  readonly "{f["registrationName"]}": number;\n' for f in entries) + '};\nexport = faces;\n')
    # Publish the inventory only after every worker and asset map succeeds.
    _write_if_changed(manifest_path, json.dumps(manifest, separators=(',', ':')) + '\n')
    print(f'Manifest: {len(faces)} faces, {sum(f["bytes"] for f in faces)} bytes')
    return manifest


if __name__ == '__main__':
    build()
