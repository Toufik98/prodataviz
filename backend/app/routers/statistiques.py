"""Router for statistiques — the main data endpoint."""
from typing import Annotated, Literal, Optional

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy.orm import Session
from ..database import get_db
from .. import crud
from ..filtres import Annee, CodeDiscipline, Diplome, Niveau, Situation

router = APIRouter(prefix="/api", tags=["Statistiques"])


def filtres(
    annee: Annee = None,
    discipline: CodeDiscipline = None,
    domaine: Annotated[Optional[str], Query(pattern="^([A-Z]{2,5})?$", description="Code domaine (DEG, STS…)")] = None,
    etablissement: Annotated[Optional[str], Query(pattern="^([0-9]{7}[A-Z])?$",
                                                  description="N° UAI de l'établissement")] = None,
    academie: Annotated[Optional[str], Query(pattern="^(A[0-9]{2})?$", description="Code académie (A01…A70)")] = None,
    situation: Situation = None,
    diplome: Diplome = None,
    min_reponses: int = Query(None, ge=0, description="Minimum de répondants"),
    niveau: Niveau = "detail",
    exclude_fragile: bool = Query(False, description="Exclure les lignes qui portent une remarque ; leur nombre est renvoyé"),
    tri: Literal[crud.TRIS] = Query("annee", description="Colonne de tri ; les valeurs absentes sont à la fin"),
    ordre: Literal["asc", "desc"] = "desc",
):
    return locals()


@router.get("/statistiques")
def list_statistiques(
    demande: dict = Depends(filtres),
    limit: int = Query(100, ge=1, le=1000),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
):
    """
    Requête multi-filtres sur les statistiques d'insertion professionnelle.
    Retourne les données avec pagination (limit/offset). Un total n'est jamais listé avec ses détails.
    """
    return crud.get_statistiques(db, **demande, limit=limit, offset=offset)


@router.get("/statistiques/export.csv", response_class=Response)
def export_statistiques(demande: dict = Depends(filtres), db: Session = Depends(get_db)):
    """Toutes les lignes filtrées, en CSV, avec la source et les filtres en tête de fichier."""
    return Response(
        crud.exporter_statistiques(db, **demande), media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="prodataviz-statistiques.csv"'},
    )
