"""
ProDataViz — FastAPI Application

API pour l'analyse de l'insertion professionnelle des diplômés de Master.
Données : ministère de l'Enseignement supérieur et de la Recherche (2010-2020)
"""
import os
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.openapi.docs import get_swagger_ui_html
from fastapi.responses import RedirectResponse

from .routers import academies, statistiques, analytics, sql_lab

app = FastAPI(
    title="ProDataViz API",
    description=(
        "API d'analyse de l'insertion professionnelle des diplômés de Master "
        "en France (2010-2020). Source : ministère de l'Enseignement supérieur et de la Recherche, "
        "mise à jour du 30 octobre 2023, Licence Ouverte v2.0 (Etalab). Site indépendant du ministère."
    ),
    version="1.0.0",
    docs_url="/docs",
    redoc_url="/redoc",
    servers=[{"url": ".."}],
)

# CORS — allow frontend (dev + production)
_cors_origins = os.getenv("CORS_ORIGINS", "").split(",") if os.getenv("CORS_ORIGINS") else []
_cors_origins += [
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://localhost:3001",
    "http://127.0.0.1:3001",
]
app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Include routers
app.include_router(academies.router)
app.include_router(statistiques.router)
app.include_router(analytics.router)
app.include_router(sql_lab.router)


# The public address sends only /api/* here, and removes its own prefix without saying which: the page and its
# description are under /api/, and name each other, and the API ("servers" above), by relative addresses.
@app.get("/api/openapi.json", include_in_schema=False)
def openapi():
    return app.openapi()


@app.get("/api/docs", include_in_schema=False)
def docs():
    return get_swagger_ui_html(openapi_url="openapi.json", title=app.title, swagger_favicon_url="data:,")


@app.get("/api/docs/", include_in_schema=False)
def docs_with_a_slash():
    return RedirectResponse("../docs")  # FastAPI would send to its own address, without the public prefix


@app.get("/", tags=["Health"])
def root():
    return {
        "name": "ProDataViz API",
        "version": "1.0.0",
        "docs": "/api/docs",
        "endpoints": {
            "academies": "/api/academies",
            "etablissements": "/api/etablissements",
            "domaines": "/api/domaines",
            "disciplines": "/api/disciplines",
            "statistiques": "/api/statistiques",
            "analytics": "/api/analytics/*",
            "sql_lab": "/api/sql/*",
        },
    }
