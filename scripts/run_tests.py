"""Run the full automated verification suite for Meshok Online in one command."""

from __future__ import annotations

import os
import shutil
import subprocess
import sys
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parents[1]


def _resolve_executable(name: str) -> str:
    found = shutil.which(name)
    if not found:
        raise RuntimeError(f"Required executable '{name}' was not found in PATH.")
    return found


def _run_step(
    title: str,
    command: list[str],
    cwd: Path = ROOT_DIR,
    extra_env: dict[str, str] | None = None,
) -> None:
    print(f"\n=== {title} ===", flush=True)
    print(f"$ {' '.join(command)}", flush=True)
    env = {**os.environ, **extra_env} if extra_env else None
    result = subprocess.run(command, cwd=str(cwd), env=env, check=False)
    if result.returncode != 0:
        print(f"FAILED: {title} (exit code {result.returncode})", flush=True)
        sys.exit(result.returncode)


def main() -> None:
    docker = _resolve_executable("docker")
    npm = _resolve_executable("npm")

    _run_step(
        "1/4 Start PostgreSQL (docker compose)",
        [docker, "compose", "up", "-d", "--wait"],
    )
    _run_step(
        "2/4 Backend unit + integration + security tests (pytest)",
        [sys.executable, "-m", "pytest", "backend/tests", "-v"],
    )
    _run_step(
        "3/4 Frontend TypeScript check + production build",
        [npm, "--prefix", "frontend", "run", "check"],
    )
    _run_step(
        "4/4 Playwright E2E tests (P1 + Security XSS/WS)",
        [npm, "--prefix", "frontend", "run", "test:e2e"],
        extra_env={"PYTHON_BIN": sys.executable},
    )

    print("\nALL CHECKS PASSED.", flush=True)


if __name__ == "__main__":
    main()
