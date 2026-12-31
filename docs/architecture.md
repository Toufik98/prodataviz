# Database Architecture (ProDataViz)

> 🇫🇷 [Version française ci-dessous](#-architecture-de-la-base-de-données-prodataviz)

ProDataViz is built on a normalized relational architecture (3NF) specifically designed to ensure data integrity while delivering excellent performance for the analytics dashboard and the interactive SQL learning tool.

## 📊 Entity-Relationship Diagram (ERD)

```mermaid
erDiagram
    Academie {
        int id PK
        string nom
    }
    
    Etablissement {
        int id PK
        string nom
        int id_academie FK
    }
    
    Domaine { 
        string nom
    }
    
    Discipline {
        string code PK
        string nom
        string code_domaine FK
    }
    
    Enquete {
        int id PK
        int annee
        string situation
    }
    
    Statistique {
        int id PK
        int id_etablissement FK
        string code_discipline FK
        int id_enquete FK
        float taux_insertion
        int salaire_net_median
        float emplois_cadre
        float emplois_stables
        float emplois_temps_plein
        float emplois_hors_region
        float pct_femmes
        int nombre_reponses
        boolean est_total
    }
    
    DonneesNationales {
        int id PK
        string code_discipline FK
        int id_enquete FK
        float taux_insertion
        int salaire_net_median
        boolean est_total
    }

    Academie ||--o{ Etablissement : "contains"
    Domaine ||--o{ Discipline : "groups"
    Etablissement ||--o{ Statistique : "produces"
    Discipline ||--o{ Statistique : "concerns"
    Enquete ||--o{ Statistique : "measures"
    Discipline ||--o{ DonneesNationales : "aggregates"
    Enquete ||--o{ DonneesNationales : "measures"
```

---

## 🏗️ Data Model Justification (Third Normal Form — 3NF)

The source JSON dataset ("fr-esr-insertion_professionnelle-master.json") is **completely denormalized**. Each record repeats academy names, institution names, domain names, and discipline names (redundancy factor of 100+).

To comply with academic standards and relational database best practices, we split the dataset into **7 separate tables**:

### 1. Geographic Dimension
- **`Academie`** (Academy): Isolated to avoid repeating long academy names (e.g. "Clermont-Auvergne").
- **`Etablissement`** (Institution): Depends on the academy. Enables ultra-fast first-level filtering on the frontend.

### 2. Educational Dimension
- **`Domaine`** (Domain, e.g. "Sciences, technologies et santé"): The highest level of educational granularity.
- **`Discipline`** (e.g. "disc16" — Computer Science): Attached to a domain. Users typically filter by discipline; isolating these keys allows populating dropdown menus (`SELECT nom FROM discipline`) in milliseconds.

### 3. Temporal & Context Dimension
- **`Enquete`** (Survey): Builds an implicit composite PK (Year + Situation, e.g. "2018" + "30 months after graduation"). Isolating the survey ensures that a single typo in the source JSON won't corrupt the dashboard's temporal dimension.

### 4. Fact Tables (Statistics)
- **`Statistique`**: The central fact table. It contains **no heavy text strings** beyond its foreign keys (id_etablissement, code_discipline, id_enquete) and pure numeric indicators (salaries, rates, counts).
- **`DonneesNationales`** (National Data): A separate table for national-level aggregation, since it doesn't depend on any specific institution but follows the same time and subject dimensions.
- **`est_total`**, on both: 1 when the row is the sum of other rows of the same survey. Filter on `est_total = 0` before any `SUM` or `AVG`. It depends on the survey and the discipline, not on the whole key: a deliberate exception to 3NF, checked at loading. The regional columns (`taux_chomage_regional`, `salaire_median_regional`, `salaire_regional_q1`, `salaire_regional_q3`) are another one: the source repeats them on every row. See [api-chiffres.md](api-chiffres.md) (in French).

---

## Indexes

Read from the database (`backend/app/models.py`, `backend/scripts/seed.py`). `statistique` holds 19,242 rows and `donnees_nationales` 361.

| Index | Columns | Used for |
|---|---|---|
| `idx_stat_enquete_disc` | `id_enquete, code_discipline` | One discipline in one survey: rankings, evolution |
| `idx_stat_etab_enquete` | `id_etablissement, id_enquete` | One university in one survey: comparison |
| `idx_stat_etab`, `idx_stat_disc`, `idx_stat_enquete` | one foreign key each | Filters and joins |
| `idx_stat_salaire`, `idx_stat_insertion` | the indicator | Sorting without a temporary B-tree |
| `idx_nat_enquete`, `idx_nat_disc` | one foreign key each | National values |
| `idx_etab_academie`, `idx_disc_domaine` | the foreign key | Joins |

SQLite does not index a foreign key by itself: each one is declared.

---

## 🧩 FastAPI-Side Modeling (Pydantic & SQLAlchemy)
- SQLAlchemy models (`models.py`) use `relationship(back_populates="...")`, enabling the Python backend to process data as object graphs (Lazy Loading or Joined Loading) before serialization.
- Pydantic models (`schemas.py`) filter the attributes returned to the frontend and ensure correct casting of floats and strings.

---
---

# 🇫🇷 Architecture de la Base de Données (ProDataViz)

L'application ProDataViz repose sur une architecture relationnelle normalisée (3NF) conçue spécifiquement pour garantir l'intégrité des données tout en offrant d'excellentes performances pour le tableau de bord analytique et l'outil d'apprentissage SQL interactif.

## 📊 Diagramme Entité-Relation (ERD)

```mermaid
erDiagram
    Academie {
        int id PK
        string nom
    }
    
    Etablissement {
        int id PK
        string nom
        int id_academie FK
    }
    
    Domaine {
        string code PK
        string nom
    }
    
    Discipline {
        string code PK
        string nom
        string code_domaine FK
    }
    
    Enquete {
        int id PK
        int annee
        string situation
    }
    
    Statistique {
        int id PK
        int id_etablissement FK
        string code_discipline FK
        int id_enquete FK
        float taux_insertion
        int salaire_net_median
        float emplois_cadre
        float emplois_stables
        float emplois_temps_plein
        float emplois_hors_region
        float pct_femmes
        int nombre_reponses
        boolean est_total
    }
    
    DonneesNationales {
        int id PK
        string code_discipline FK
        int id_enquete FK
        float taux_insertion
        int salaire_net_median
        boolean est_total
    }

    Academie ||--o{ Etablissement : "contient"
    Domaine ||--o{ Discipline : "regroupe"
    Etablissement ||--o{ Statistique : "produit"
    Discipline ||--o{ Statistique : "concerne"
    Enquete ||--o{ Statistique : "mesure"
    Discipline ||--o{ DonneesNationales : "agrège"
    Enquete ||--o{ DonneesNationales : "mesure"
```

---

## 🏗️ Justification de la Modélisation (Troisième Forme Normale — 3NF)

Le dataset source JSON (« fr-esr-insertion_professionnelle-master.json ») est **complètement dénormalisé**. Chaque enregistrement répète les noms d'académies, d'établissements, de domaines et de disciplines (redondance d'un facteur 100+). 

Afin de respecter les règles académiques et pratiques des SGBD relationnels, nous avons découpé le set de données en **7 tables séparées** :

### 1. Dimension Géographique
- **`Academie`** : Isolé pour éviter la répétition du nom long de l'académie (ex: "Clermont-Auvergne").
- **`Etablissement`** : Dépend de l'académie. Cela permet un filtrage de premier niveau ultra-rapide côté front-end.

### 2. Dimension Pédagogique
- **`Domaine`** (ex: "Sciences, technologies et santé") : La plus haute granularité d'apprentissage.
- **`Discipline`** (ex: "disc16" — Informatique) : Rattachée à un domaine. Les utilisateurs filtrent généralement par discipline, isoler ces clés permet de populer les menus déroulants (`SELECT nom FROM discipline`) en quelques millisecondes.

### 3. Dimension Temporelle & Contexte
- **`Enquete`** : Construit une PK composite implicite (Année + Situation, ex: "2018" + "30 mois après le diplôme"). Isoler l'enquête garantit qu'une simple faute de frappe dans le JSON source ne corrompt pas la dimension temporelle du Dashboard.

### 4. Tables de Faits (Statistiques)
- **`Statistique`** : La table centrale (Fact Table). Elle ne contient **aucune chaîne de caractères lourde** hormis ses clés étrangères (id_etablissement, code_discipline, id_enquete) et de purs indicateurs numériques (salaires, taux, effectifs). 
- **`DonneesNationales`** : Table séparée pour l'agrégation nationale, car elle ne dépend d'aucun établissement spécifique mais obéit aux mêmes dimensions de temps et de matière.
- **`est_total`**, dans les deux : 1 quand la ligne est la somme d'autres lignes de la même enquête. Filtrer sur `est_total = 0` avant tout `SUM` ou `AVG`. Elle dépend de l'enquête et de la discipline, pas de toute la clé : exception voulue à la 3NF, vérifiée au chargement. Les colonnes régionales (`taux_chomage_regional`, `salaire_median_regional`, `salaire_regional_q1`, `salaire_regional_q3`) en sont une autre : la source les répète sur chaque ligne. Voir [api-chiffres.md](api-chiffres.md).

---

## Index

Lus dans la base (`backend/app/models.py`, `backend/scripts/seed.py`). `statistique` contient 19 242 lignes et `donnees_nationales` 361.

| Index | Colonnes | Sert à |
|---|---|---|
| `idx_stat_enquete_disc` | `id_enquete, code_discipline` | Une discipline dans une enquête : classements, évolution |
| `idx_stat_etab_enquete` | `id_etablissement, id_enquete` | Une université dans une enquête : comparaison |
| `idx_stat_etab`, `idx_stat_disc`, `idx_stat_enquete` | une clé étrangère chacun | Filtres et jointures |
| `idx_stat_salaire`, `idx_stat_insertion` | l'indicateur | Trier sans B-tree temporaire |
| `idx_nat_enquete`, `idx_nat_disc` | une clé étrangère chacun | Valeurs nationales |
| `idx_etab_academie`, `idx_disc_domaine` | la clé étrangère | Jointures |

SQLite n'indexe pas de lui-même une clé étrangère : chacune est déclarée.

---

## 🧩 Modélisation Côté FastAPI (Pydantic & SQLAlchemy)
- Les modèles SQLAlchemy (`models.py`) utilisent `relationship(back_populates="...")`, ce qui permet au backend Python de traiter les données sous forme de graphes d'objets (Lazy Loading ou Joined Loading) avant de les sérialiser.
- Les modèles Pydantic (`schemas.py`) filtrent les attributs renvoyés au front et assurent le cast correct des valeurs flottantes et des chaînes.
