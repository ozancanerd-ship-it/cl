"""Die Cloudflare-Anleitung verlinkt worker/dist/*.js. Bis 25.12.2026 schloss .gitignore den
Ordner aus — der Link lief ins Leere, und lokal fiel es nicht auf."""

import subprocess
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]


def test_fertige_worker_liegen_im_repo() -> None:
    aus = subprocess.run(["git", "ls-files", "worker/dist"], cwd=REPO, capture_output=True, text=True, check=True).stdout.split()
    assert {"worker/dist/worker.js", "worker/dist/worker-test.js"} <= set(aus)
