# Contexte de build : la racine du dépôt (les données ouvertes sont dans data/).
# ---- Build stage ----
FROM python:3.12-slim AS builder

WORKDIR /app

COPY backend/pyproject.toml ./
RUN pip install --no-cache-dir --upgrade pip && \
    pip install --no-cache-dir .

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

USER nobody
EXPOSE 8000

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "2"]
