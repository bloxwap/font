#!/usr/bin/env python3
"""One bounded pool for source generation and all fontmake work (SIL OFL-1.1)."""
from __future__ import annotations

import argparse
import heapq
import itertools
import multiprocessing
import os
import shutil
import subprocess
import sys
from concurrent.futures import FIRST_COMPLETED, ProcessPoolExecutor, ThreadPoolExecutor, wait
from dataclasses import dataclass
from pathlib import Path
from typing import Callable, Iterable

ROOT = Path(__file__).resolve().parent.parent
PY = ".venv/bin/python"
FONTMAKE = ".venv/bin/fontmake"


@dataclass
class Task:
    name: str
    priority: int | tuple
    # Success returns newly ready work; dependent tasks cannot start earlier.
    action: Callable[[], Iterable[Task]]


def run_pool(tasks: Iterable[Task], jobs: int) -> int:
    """Run ready tasks longest-family-first, with at most jobs subprocess owners."""
    if jobs < 1:
        raise ValueError("JOBS must be a positive integer")
    ready = []
    sequence = itertools.count()

    def enqueue(tasks):
        for task in tasks:
            heapq.heappush(ready, (task.priority, next(sequence), task))

    enqueue(tasks)
    maximum = 0
    try:
        with ThreadPoolExecutor(max_workers=jobs) as pool:
            running = {}
            while ready or running:
                while ready and len(running) < jobs:
                    _, _, task = heapq.heappop(ready)
                    running[pool.submit(task.action)] = task
                    maximum = max(maximum, len(running))
                done, _ = wait(running, return_when=FIRST_COMPLETED)
                # Check every completed task before releasing any dependent work.
                completed = []
                for future in done:
                    task = running.pop(future)
                    try:
                        completed.extend(future.result())
                    except Exception as e:
                        raise RuntimeError(f"{task.name}: {e}") from e
                enqueue(completed)
    finally:
        print(f"max concurrency: {maximum} (JOBS={jobs})", flush=True)
    return maximum


def family_priority(fid: str) -> int:
    for rank, suffix in enumerate(("-sc", "-jp", "-kr")):
        if fid.endswith(suffix):
            return rank
    return 4 if fid in ("sans", "mono", "pixel") else 3


def command(argv: list[str], log: Path | None = None, append=False) -> None:
    if log is None:
        subprocess.run(argv, cwd=ROOT, check=True)
        return
    with log.open("a" if append else "w") as output:
        result = subprocess.run(argv, cwd=ROOT, stdout=output, stderr=subprocess.STDOUT)
    if result.returncode:
        print("\n".join(log.read_text(errors="replace").splitlines()[-30:]), file=sys.stderr)
        result.check_returncode()


def static_tasks(fid: str, ps: str, workers: ProcessPoolExecutor) -> list[Task]:
    from compile_static import compile_instance
    from make_instances import instance_descriptors

    ds = ROOT / "sources" / fid / f"{ps}.designspace"
    out = ROOT / "build" / fid
    out.mkdir(parents=True, exist_ok=True)

    def static(group, index, filename):
        workers.submit(compile_instance, str(ds), group, index, filename, str(out)).result()
        return []

    tasks = [Task(f"{fid}: {Path(filename).stem}", (family_priority(fid), fid, group),
                  lambda group=group, index=index, filename=filename:
                      static(group, index, filename))
             for group, index, filename in instance_descriptors(ds)]
    if not tasks:
        raise RuntimeError(f"no static instances for {fid}")
    return tasks


def family_task(fid: str, ps: str, workers: ProcessPoolExecutor) -> Task:
    priority = family_priority(fid)
    ds = f"sources/{fid}/{ps}.designspace"
    out = Path("build") / fid

    def variable():
        command([FONTMAKE, "-m", ds, "-o", "variable", "--output-dir", str(out / "variable")],
                ROOT / out / "fontmake.log")
        print(f"    {fid}: variable done", flush=True)
        return []

    def generate():
        command([PY, "tools/generate.py", fid])
        if (ROOT / out).exists():
            shutil.rmtree(ROOT / out)
        (ROOT / out).mkdir(parents=True)
        # Static instances only depend on the designspace and master UFOs, so
        # run them concurrently with variable compilation instead of behind it.
        return [
            Task(f"{fid}: variable", (priority, fid, -1), variable),
            *static_tasks(fid, ps, workers),
        ]

    return Task(f"{fid}: generate", (priority, fid, -2), generate)


def main(argv=None) -> int:
    from toolchain import check_toolchain, ensure_source_date_epoch
    check_toolchain()
    ensure_source_date_epoch()
    from bwfont.families import FAMILIES

    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("families", nargs="*", choices=list(FAMILIES))
    ap.add_argument("--static-only", action="store_true",
                    help="compile existing designspaces to both static formats")
    args = ap.parse_args(argv)
    try:
        jobs = int(os.environ.get("JOBS", str(os.cpu_count() or 1)))
        if jobs < 1:
            raise ValueError
    except ValueError:
        ap.error("JOBS must be a positive integer")
    families = list(dict.fromkeys(args.families or FAMILIES))
    # The scheduler grants one slot per active action. Its static actions wait
    # on one persistent process worker each, so interpolation never creates a
    # nested JOBS pool alongside other families' generation/variable work.
    with ProcessPoolExecutor(max_workers=jobs,
                             mp_context=multiprocessing.get_context("spawn")) as workers:
        if args.static_only:
            tasks = [task for fid in families
                     for task in static_tasks(fid, FAMILIES[fid].ps, workers)]
        else:
            tasks = [family_task(fid, FAMILIES[fid].ps, workers) for fid in families]
        run_pool(tasks, jobs)
    for fid in families:
        out = ROOT / "build" / fid
        print(f"    {fid}: {len(list((out / 'otf').glob('*.otf')))} otf, "
              f"{len(list((out / 'ttf').glob('*.ttf')))} ttf")
    return 0


if __name__ == "__main__":
    sys.exit(main())
