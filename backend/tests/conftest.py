"""The real API, started as in production, on the database built from the open data."""
import socket
import subprocess
import sys
import time
from pathlib import Path

import httpx
import pytest

BACKEND = Path(__file__).parents[1]
DATABASE = BACKEND.parent / "data/prodataviz.db"


@pytest.fixture(scope="session")
def api():
    if not DATABASE.exists():
        subprocess.run([sys.executable, "scripts/seed.py"], cwd=BACKEND, check=True, stdout=subprocess.DEVNULL)
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    server = subprocess.Popen(
        [sys.executable, "-m", "uvicorn", "app.main:app", "--port", str(port), "--log-level", "warning"], cwd=BACKEND
    )
    client = httpx.Client(base_url=f"http://127.0.0.1:{port}/api", timeout=6)
    try:
        for _ in range(100):
            assert server.poll() is None, "The API did not start"
            try:
                client.get("/academies").raise_for_status()
                break
            except httpx.TransportError:
                time.sleep(0.1)
        yield client
    finally:
        client.close()
        server.kill()
        server.wait()
