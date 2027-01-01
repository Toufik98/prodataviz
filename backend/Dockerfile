# Contexte de build : la racine du dépôt (les données ouvertes sont dans data/).
# ---- Build stage ----
FROM python:3.12-slim AS builder

WORKDIR /app

# Locked versions. The first lines of the file give the command that renews it.
COPY backend/requirements.txt ./
RUN pip install --no-cache-dir --require-hashes -r requirements.txt

COPY backend/app/ ./app/
COPY backend/scripts/ ./scripts/
COPY data/fr-esr-insertion_professionnelle-master.json /data/
RUN python scripts/seed.py

# ---- Runtime stage ----
FROM python:3.12-slim

WORKDIR /app

COPY --from=builder /usr/local/lib/python3.12/site-packages /usr/local/lib/python3.12/site-packages
COPY --from=builder /usr/local/bin/uvicorn /usr/local/bin/uvicorn
COPY --from=builder /data/prodataviz.db /data/prodataviz.db
COPY backend/app/ ./app/

# The image has no compiled modules and runs read-only: without this, each SQL query would compile them again.
RUN python -I -S -c "import json, math, os, resource, sqlite3, sys, time"

USER nobody
EXPOSE 8000

# One worker: app/sandbox.py counts the running SQL queries in memory. They run in processes of their own.
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
