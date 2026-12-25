"""Pin and verify Bloxwap static WOFF2 release sources (SIL OFL-1.1).

lock --tag vX rebuilds the inventory from local release zips; fetch downloads only
families with missing dist inputs. No authentication or third-party data is used.
"""
import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
from io import BytesIO
import json
import os
from pathlib import Path
import re
import struct
import tempfile
from urllib.request import urlopen
from zipfile import BadZipFile, ZipFile
import zlib

ROOT = Path(__file__).resolve().parents[1]
REPO = ROOT.parents[1]
LOCK = ROOT / 'static-sources.json'
DIST = REPO / 'packages/font/fonts'
DOWNLOADS = REPO / 'apps/docs/public/downloads'
RELEASES = 'https://github.com/bloxwap/font/releases/download'
MAX_ZIP_BYTES = 256 * 1024 * 1024


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def verify(data, expected, description):
    actual = sha256(data)
    if actual != expected:
        raise RuntimeError(f'SHA256 mismatch for {description}: expected {expected}, got {actual}. '
                           'Restore the pinned input, or rebuild and commit static-sources.json with the font release.')
    return data


def _valid_tag(tag):
    return isinstance(tag, str) and '..' not in tag and bool(re.fullmatch(r'v[0-9A-Za-z._-]+', tag))


def _safe_relative_path(base, raw_path, description):
    if not isinstance(raw_path, str) or not raw_path or '\x00' in raw_path or '\\' in raw_path:
        raise RuntimeError(f'Invalid {description}: {raw_path!r}')
    rel = Path(raw_path)
    if rel.is_absolute() or '..' in rel.parts:
        raise RuntimeError(f'Invalid {description}: {raw_path!r}')
    base_resolved = Path(base).resolve()
    target = (base_resolved / rel).resolve()
    if target == base_resolved or not target.is_relative_to(base_resolved):
        raise RuntimeError(f'Invalid {description}: {raw_path!r}')
    return target


def _read_zip_member(zipped, member, description):
    info = zipped.getinfo(member)
    if info.file_size > MAX_ZIP_BYTES:
        raise RuntimeError(f'Archive member exceeds {MAX_ZIP_BYTES} bytes: {description}')
    return zipped.read(info)


def load_lock(path=LOCK):
    try:
        lock = json.loads(path.read_text())
    except (OSError, json.JSONDecodeError) as error:
        raise RuntimeError(f'Invalid static source lock {path}: {error}') from error
    if (not isinstance(lock, dict)
            or lock.get('schemaVersion') != 1
            or lock.get('license') != 'OFL-1.1'
            or not isinstance(lock.get('families'), dict)):
        raise RuntimeError(f'Unsupported static source lock: {path}')
    return lock


def lock_sources(tag, downloads=DOWNLOADS, output=LOCK):
    if not _valid_tag(tag):
        raise ValueError(f'Invalid release tag: {tag}')
    families = {}
    for directory in sorted((REPO / 'apps/docs/public/fonts').iterdir()):
        if not directory.is_dir():
            continue
        family = directory.name
        asset = f'{family}.zip'
        archive = downloads / asset
        data = archive.read_bytes()
        try:
            with ZipFile(BytesIO(data)) as zipped:
                if _read_zip_member(zipped, f'{family}/OFL.txt', f'{asset}:{family}/OFL.txt') != (REPO / 'LICENSE').read_bytes():
                    raise RuntimeError(f'{asset} must carry the repository OFL license')
                paths = sorted(n for n in zipped.namelist()
                               if n.startswith(f'{family}/woff2/') and n.endswith('.woff2'))
                variables = list((directory / 'variable').glob('*.woff2'))
                labels = ['Thin', 'ExtraLight', 'Light', 'Regular', 'Medium', 'SemiBold', 'Bold', 'ExtraBold', 'Black']
                expected = {f'{family}/woff2/{family}-' +
                            (('Italic' if label == 'Regular' else label + 'Italic') if '-Italic' in variable.name else label) + '.woff2'
                            for variable in variables for label in labels}
                if not paths or len(paths) != len(set(paths)) or set(paths) != expected:
                    raise RuntimeError(f'Incomplete, unexpected or duplicate static WOFF2 entries in {asset}')
                files = [dict(path=p, sha256=sha256(_read_zip_member(zipped, p, f'{asset}:{p}'))) for p in paths]
        except (BadZipFile, KeyError, zlib.error, EOFError, struct.error, NotImplementedError, RuntimeError) as error:
            if isinstance(error, RuntimeError) and (
                'OFL license' in str(error) or 'Incomplete, unexpected' in str(error) or 'exceeds' in str(error)
            ):
                raise
            raise RuntimeError(f'Invalid release archive {asset}: {error}') from error
        families[family] = dict(tag=tag, asset=asset, sha256=sha256(data), files=files,
                                variableFiles={p.name: sha256(p.read_bytes()) for p in sorted(variables)})
    if not families:
        raise RuntimeError('No font families found')
    result = dict(schemaVersion=1, license='OFL-1.1', families=families)
    output.write_text(json.dumps(result, indent=2) + '\n')
    print(f'Locked {len(families)} families at {tag}: {output}')
    return result


def fetch_zip(entry, cache=None):
    tag, asset = entry['tag'], entry['asset']
    if (not _valid_tag(tag) or not isinstance(asset, str)
            or '..' in asset
            or not re.fullmatch(r'[A-Za-z0-9._-]+\.zip', asset)):
        raise RuntimeError(f'Invalid locked release source: {tag}/{asset}')
    base = Path(cache or os.environ.get('BLOXWAP_STATIC_SOURCES_CACHE',
                                      Path.home() / '.cache/bloxwap-font/static-sources')).resolve()
    target = (base / tag / asset).resolve()
    if not target.is_relative_to(base):
        raise RuntimeError(f'Invalid locked release source: {tag}/{asset}')
    if target.exists():
        data = verify(target.read_bytes(), entry['sha256'], target)
    else:
        url = f"{RELEASES}/{tag}/{asset}"
        if not url.startswith(f"{RELEASES}/"):
            raise RuntimeError(f'Refusing to fetch {url}')
        print(f'Fetching {url}', flush=True)
        try:
            # nosemgrep: python.lang.security.audit.dynamic-urllib-use-detected.dynamic-urllib-use-detected -- URL is https://github.com/bloxwap/font/releases/download plus a validated lockfile tag and zip name; body is SHA-256 verified
            with urlopen(url, timeout=120) as response:
                raw = response.read(MAX_ZIP_BYTES + 1)
                if len(raw) > MAX_ZIP_BYTES:
                    raise RuntimeError(f'Release asset exceeds {MAX_ZIP_BYTES} bytes: {url}')
                data = verify(raw, entry['sha256'], url)
        except OSError as error:
            raise RuntimeError(f'Cannot fetch {url}: {error}. Provide matching dist WOFF2s or '
                               'run static_sources.py fetch with network access.') from error
    try:
        with ZipFile(BytesIO(data)) as zipped:
            for file in entry['files']:
                verify(_read_zip_member(zipped, file['path'], f"{entry['asset']}:{file['path']}"),
                       file['sha256'], f"{entry['asset']}:{file['path']}")
            license_path = f"{Path(entry['asset']).stem}/OFL.txt"
            if _read_zip_member(zipped, license_path, f"{entry['asset']}:{license_path}") != (REPO / 'LICENSE').read_bytes():
                raise RuntimeError(f"{entry['asset']} must carry the repository OFL license")
    except (BadZipFile, KeyError, zlib.error, EOFError, struct.error, NotImplementedError, RuntimeError) as error:
        if isinstance(error, RuntimeError) and (
            'SHA256 mismatch' in str(error) or 'OFL license' in str(error) or 'exceeds' in str(error)
        ):
            raise
        raise RuntimeError(f"Invalid release archive {entry['asset']}: {error}") from error
    if not target.exists():
        target.parent.mkdir(parents=True, exist_ok=True)
        # Readers never observe a partially downloaded zip.
        temporary_path = None
        try:
            with tempfile.NamedTemporaryFile(dir=target.parent, delete=False) as temporary:
                temporary_path = Path(temporary.name)
                temporary.write(data)
            temporary_path.replace(target)
        except BaseException:
            if temporary_path is not None:
                temporary_path.unlink(missing_ok=True)
            raise
    return target


def _resolve_family(family, entry, verify_vars, dist, cache):
    if not isinstance(entry, dict) or not isinstance(entry.get('files'), list):
        raise RuntimeError(f'{family}: malformed lock entry')
    if verify_vars:
        variables = entry.get('variableFiles')
        if not isinstance(variables, dict) or not variables:
            raise RuntimeError(f'{family}: missing variable source pins; regenerate the lock')
        directory = REPO / 'apps/docs/public/fonts' / family / 'variable'
        safe_targets = {}
        for name, expected in variables.items():
            if not isinstance(name, str) or '/' in name:
                raise RuntimeError(f'Invalid {family} variable source path: {name!r}')
            safe_targets[name] = (_safe_relative_path(directory, name, f'{family} variable source path'), expected)
        if {p.name for p in directory.glob('*.woff2')} != set(safe_targets):
            raise RuntimeError(f'{family}: variable source inventory changed')
        for name, (target, expected) in safe_targets.items():
            verify(target.read_bytes(), expected, name)
    archive = None
    out = {}
    for file in entry['files']:
        local = _safe_relative_path(dist, file['path'], f'{family} static source path')
        if local.is_file():
            verify(local.read_bytes(), file['sha256'], local)
            path, inner = local, None
        else:
            if archive is None:
                archive = fetch_zip(entry, cache)
            path, inner = archive, file['path']
        provenance = f"{entry['asset']}:{file['path']}@{entry['tag']}"
        out[family, Path(file['path']).name] = (path, inner, file['sha256'], provenance)
    return out


def resolve_sources(families=None, lock=None, dist=DIST, cache=None):
    """Validate dist first; fetch each missing family's zip once before workers start."""
    locked = lock if lock is not None else load_lock()
    target_families = sorted(families if families is not None else locked['families'])
    unknown = [f for f in target_families if f not in locked['families']]
    if unknown:
        raise RuntimeError(f"Unknown font families in source lock: {', '.join(unknown)}")
    verify_vars = lock is None
    sources = {}
    if len(target_families) <= 1:
        for family in target_families:
            sources.update(_resolve_family(family, locked['families'][family], verify_vars, dist, cache))
        return sources
    # SHA-256 and zlib decompression release the GIL, so verifying families on threads scales cleanly.
    with ThreadPoolExecutor(max_workers=min(os.cpu_count() or 1, len(target_families))) as pool:
        futures = [pool.submit(_resolve_family, f, locked['families'][f], verify_vars, dist, cache)
                   for f in target_families]
        for future in futures:
            sources.update(future.result())
    return sources


def read_source(source):
    path, inner, expected, provenance = source
    if inner:
        try:
            with ZipFile(path) as zipped:
                data = _read_zip_member(zipped, inner, provenance)
        except (BadZipFile, KeyError, zlib.error, EOFError, struct.error, NotImplementedError, RuntimeError) as error:
            if isinstance(error, RuntimeError) and 'exceeds' in str(error):
                raise
            raise RuntimeError(f'Invalid release archive {path}: {error}') from error
    else:
        data = path.read_bytes()
    return verify(data, expected, provenance)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest='command', required=True)
    lock = commands.add_parser('lock')
    lock.add_argument('--tag', required=True)
    lock.add_argument('--downloads', type=Path, default=DOWNLOADS)
    lock.add_argument('--output', type=Path, default=LOCK)
    fetch = commands.add_parser('fetch')
    fetch.add_argument('--family', action='append', help='Fetch only this family (repeatable)')
    fetch.add_argument('--cache', type=Path)
    verify = commands.add_parser('verify')
    verify.add_argument('--family', action='append', help='Verify only this family (repeatable)')
    verify.add_argument('--cache', type=Path)
    args = parser.parse_args()
    if args.command == 'lock':
        lock_sources(args.tag, args.downloads, args.output)
    else:
        sources = resolve_sources(args.family, cache=args.cache)
        print(f'Verified {len(sources)} static WOFF2 sources')


if __name__ == '__main__':
    main()
