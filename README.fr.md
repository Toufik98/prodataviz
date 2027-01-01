<p align="center">
  <a href="https://github.com/Toufik98/prodataviz">
    <img src="frontend/public/favicon.svg" width="80" height="80" alt="Logo ProDataViz" />
  </a>
</p>

<h1 align="center">ProDataViz</h1>

<p align="center">
  <strong>Explorer les salaires et l'emploi des diplômés de master en France, de 2010 à 2020, puis interroger les mêmes données en SQL : 10 leçons et 20 défis.</strong>
</p>

<p align="center">
  <a href="https://tferhat.com/projects/prodataviz/fr/">Ouvrir le site</a>
</p>

<p align="center">
  <a href="#-lancement-rapide"><img src="https://img.shields.io/badge/Lancement_Rapide-→-6366f1?style=for-the-badge" alt="Démarrage" /></a>&nbsp;
  <a href="README.md"><img src="https://img.shields.io/badge/🇬🇧_English-→-a855f7?style=for-the-badge" alt="English" /></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Next.js-16-black?logo=next.js" alt="Next.js 16" />
  <img src="https://img.shields.io/badge/FastAPI-%E2%89%A50.128.8-009688?logo=fastapi&logoColor=white" alt="FastAPI" />
  <img src="https://img.shields.io/badge/SQLite-7_tables-003B57?logo=sqlite&logoColor=white" alt="SQLite" />
  <img src="https://img.shields.io/badge/Chart.js-4-FF6384?logo=chartdotjs&logoColor=white" alt="Chart.js" />
  <img src="https://img.shields.io/badge/Monaco_Editor-VS_Code-007ACC?logo=visualstudiocode&logoColor=white" alt="Monaco" />
  <img src="https://img.shields.io/badge/i18n-FR_|_EN-f59e0b" alt="i18n" />
  <img src="https://img.shields.io/badge/licence-MIT-10b981" alt="Licence MIT" />
</p>

---

## Pourquoi ProDataViz ?

La plupart des cours de SQL utilisent des données inventées. **ProDataViz** utilise l'enquête d'insertion professionnelle du ministère de l'Enseignement supérieur, publiée sur [le portail du ministère](https://data.enseignementsup-recherche.gouv.fr/explore/dataset/fr-esr-insertion_professionnelle-master/) : 19 603 enregistrements, soit 19 242 lignes par université, discipline et enquête, et 361 lignes nationales.

<table>
<tr>
<td width="50%">

### 📊 Suite Analytique
- **Tableau de bord** — Le salaire national publié par le ministère, à côté de la moyenne simple des universités et de sa couverture
- **Explorateur** — Toutes les lignes, avec filtres, tri, export CSV et adresses à partager
- **Classements** — Universités et disciplines par salaire et par taux d'insertion, pour une enquête à la fois
- **Comparer** — Jusqu'à 5 universités sur la même enquête ; une valeur absente est dite, jamais tracée à 0

</td>
<td width="50%">

### 🎓 Apprentissage SQL
- **Apprendre SQL** — 10 leçons interactives du SELECT aux fonctions de fenêtrage
- **Atelier SQL** — Éditeur Monaco, navigateur de schéma, plans EXPLAIN, score de complexité
- **20 Défis** — Exercices progressifs gamifiés avec correction automatique et visualisations

</td>
</tr>
</table>

---

## 🖥️ Captures d'écran

| Tableau de bord | Comparer | Défis |
|:---------:|:--------:|:-----:|
| ![Tableau de bord : volumes, salaire national par année et dix salaires les plus élevés](docs/images/dashboard-fr.webp) | ![Comparer : Lille, Bordeaux et Lorraine en informatique, enquête 2018, avec la valeur nationale](docs/images/compare-fr.webp) | ![Défi 1 et sa requête de référence](docs/images/challenge-fr.webp) |

---

## 🏗️ Architecture

```
prodataviz/
├── backend/                 # API REST FastAPI
│   ├── app/
│   │   ├── models.py        # 7 modèles SQLAlchemy
│   │   ├── crud.py          # Couche requêtes
│   │   ├── schemas.py       # Validation Pydantic
│   │   └── routers/         # academies, analytics, sql_lab, statistiques
│   └── scripts/seed.py      # Pipeline ETL CSV → SQLite
├── frontend/                # Next.js 16 (App Router)
│   ├── app/[locale]/        # Pages i18n (fr / en)
│   │   ├── page.js          # Tableau de bord
│   │   ├── explorer/        # Explorateur de données
│   │   ├── classements/     # Classements
│   │   ├── comparer/        # Comparateur d'universités
│   │   ├── apprendre-sql/   # Cours SQL en 10 leçons
│   │   ├── sql-lab/         # Éditeur SQL complet
│   │   └── defis/           # 20 défis gamifiés
│   ├── components/          # Composants UI partagés
│   ├── lib/                 # Client API, choix dans l'adresse, progression
│   ├── e2e/                 # Essais dans le navigateur
│   └── messages/            # Fichiers de traduction i18n
├── data/                    # Jeu de données CSV + JSON
├── docs/                    # Architecture BDD, chiffres de l'API & guide SQL
├── source/                  # Le projet universitaire de 2021-2022 (MySQL, Pandas)
└── start.sh                 # Installe, construit la base, lance les deux serveurs
```

### Outils techniques

| Couche | Technologie | Rôle |
|--------|------------|------|
| **Frontend** | Next.js 16, React 19 | App Router, SSR, routage i18n |
| **Éditeur** | Monaco Editor | Édition SQL niveau VS Code |
| **Graphiques** | Chart.js + react-chartjs-2 | Visualisations Bar, Line, Radar, Doughnut |
| **i18n** | next-intl | Français / Anglais transparent |
| **Backend** | FastAPI, SQLAlchemy 2.0 | API REST, ORM |
| **Base de données** | SQLite, 7 tables | Un fichier en lecture seule, construit depuis les données ouvertes |
| **Design** | CSS sur mesure (Glassmorphism) | Thème sombre, à partir de 360 px de large |
| **Outillage** | uv, npm | Gestion rapide des dépendances |

### Schéma de la Base

```
academie ──< etablissement ──< statistique >── enquete
                                   │               │
                                   ∨               ∧
              domaine ──< discipline ──< donnees_nationales
```

19 242 lignes dans `statistique`, 361 dans `donnees_nationales`. Voir [docs/architecture.md](docs/architecture.md) pour le diagramme et les index.

---

## 🚀 Lancement Rapide

### Prérequis

| Outil | Version | Installation |
|-------|---------|-------------|
| Python | 3.12+ | [python.org](https://python.org) |
| uv | dernière | `curl -LsSf https://astral.sh/uv/install.sh \| sh` |
| Node.js | 20+ | [nodejs.org](https://nodejs.org) |

### Option A : Lancement en une commande

```bash
# Cloner le dépôt
git clone https://github.com/Toufik98/prodataviz.git
cd prodataviz

# Installer les dépendances, construire la base si elle manque, lancer les deux serveurs
./start.sh
```

Le script a besoin des ports 3000 et 8000. Si l'un est pris, il s'arrête sans rien fermer.

### Option B : Installation manuelle

<details>
<summary><strong>Instructions pas-à-pas</strong></summary>

#### 1. Backend

```bash
cd backend

# Installer les dépendances
uv sync

# Alimenter la base SQLite depuis le CSV (~2s)
uv run scripts/seed.py

# Lancer le serveur API sur le port 8000
uv run uvicorn app.main:app --port 8000
```

#### 2. Frontend (nouveau terminal)

```bash
cd frontend

# Installer les dépendances
npm ci

# Lancer le serveur de développement sur le port 3000, avec l'adresse de l'API
NEXT_PUBLIC_API_URL=http://localhost:8000 npm run dev
```

</details>

Ouvrez **[http://localhost:3000/projects/prodataviz/fr/](http://localhost:3000/projects/prodataviz/fr/)**.

---

## 🎯 Fonctionnalités en Détail

### Apprentissage SQL Interactif (10 Leçons)

Un parcours structuré de zéro à avancé, utilisant le vrai jeu de données ProDataViz :

| # | Sujet | Concepts Clés |
|---|-------|--------------|
| 1 | `SELECT` | Choix de colonnes, `FROM`, `*` |
| 2 | `WHERE` | Filtrage, opérateurs de comparaison, `LIKE`, `AND`/`OR` |
| 3 | `ORDER BY` & `LIMIT` | Tri, pagination, `ASC`/`DESC` |
| 4 | Agrégats | `COUNT`, `SUM`, `AVG`, `MIN`, `MAX` |
| 5 | `GROUP BY` | Regroupement, agrégation par catégorie |
| 6 | `HAVING` | Filtrage des groupes post-agrégation |
| 7 | `JOIN` | `INNER JOIN`, mise en relation de tables |
| 8 | JOINs multi-tables | 3+ tables, relations complexes |
| 9 | Sous-requêtes | `SELECT` imbriqués, `IN`, corrélés |
| 10 | Fonctions de fenêtrage | `ROW_NUMBER`, `RANK`, `LAG`, `OVER` |

Chaque leçon comprend une **théorie**, une **référence syntaxique**, un **exemple interactif en direct** et un **exercice pratique** avec système d'indices et vérification automatique.

### Défis SQL (20 Exercices)

Correction automatique, indices, et requête de référence à la demande. La progression reste dans le navigateur et peut être effacée.

- ⭐ **Débutant (1–5)** — `SELECT`, `WHERE`, `ORDER BY`, `COUNT`, `MAX`
- ⭐⭐ **Intermédiaire (6–10)** — `JOIN`, `GROUP BY`, `HAVING`, `CASE WHEN`, sous-requêtes
- ⭐⭐⭐ **Avancé (11–15)** — `RANK()`, `LAG()`, `ROW_NUMBER()`, CTE, requêtes complexes
- 📊 **Visualisation (16–20)** — Défis produisant des graphiques **Bar, Line, Doughnut et Multi-line**

### Atelier SQL

Un atelier SQL complet :

- **Éditeur Monaco** avec coloration syntaxique SQL
- **Navigateur de schéma** — cliquez pour explorer les 7 tables et colonnes
- **EXPLAIN Query Plan** — visualisez les plans d'exécution SQLite
- **Score de complexité** — dans les défis, le travail de SQLite (nombre d'instructions) comparé à celui de la requête de référence ; dans l'Atelier, lecture du plan d'exécution
- **Table de résultats** — jusqu'à 1 000 lignes, avec le temps d'exécution
- **Limites** — lecture seule, 2 secondes par requête, 2 requêtes à la fois (`backend/app/sandbox.py`)

---

## 🌐 Internationalisation

Support complet français et anglais grâce à `next-intl` :

- Routage par locale dans l'URL (`/fr/...`, `/en/...`)
- Tout le texte de l'interface externalisé dans des fichiers JSON
- Sélecteur de langue dans la barre latérale
- Contenu des leçons SQL disponible dans les deux langues

---

## 📚 Documentation

| Document | Description |
|----------|-------------|
| [Architecture de la BDD](docs/architecture.md) | Diagramme, modèle de données, index |
| [Ce que disent les chiffres](docs/api-chiffres.md) | Valeurs nationales, moyennes simples, valeurs absentes |
| [Référence de l'API](https://tferhat.com/projects/prodataviz/api/docs) | Toutes les routes, à essayer dans le navigateur |
| [Guide SQL](docs/sql_guide.md) | 15 autres exercices avec solutions ; celles des 20 défis sont sur le site |

---

## 🤝 Contribuer

Les contributions sont les bienvenues ! Voici comment :

1. **Forkez** le dépôt
2. **Créez** une branche feature (`git checkout -b feature/super-fonctionnalité`)
3. **Testez** le backend (`cd backend && uv run --extra test pytest`), puis le site : les deux serveurs construits et lancés, `cd frontend && npx playwright install chromium && npm test`
4. **Committez** vos changements (`git commit -m 'Ajout super fonctionnalité'`)
5. **Pushez** la branche (`git push origin feature/super-fonctionnalité`)
6. **Ouvrez** une Pull Request

---

## 📄 Licence

Le code est sous licence MIT — voir le fichier [LICENSE](LICENSE). Les données du dossier `data/` ne sont pas sous licence MIT : elles viennent du ministère de l'Enseignement supérieur et de la Recherche, sous [Licence Ouverte v2.0 (Etalab)](https://www.etalab.gouv.fr/wp-content/uploads/2017/04/ETALAB-Licence-Ouverte-v2.0.pdf). Le fichier JSON utilisé par le site est à jour du 30 octobre 2023. Le fichier CSV, gardé pour le projet de 2021-2022, est une version plus ancienne.

Ce projet est indépendant : le ministère ne l'a ni validé ni approuvé.

---

## 👥 Auteurs

- **2021-2022, projet universitaire** de Toufik Ferhat et Asma Dagmoune : modèle de données, MySQL et Pandas. Il est gardé dans [`source/`](source/).
- **2026, l'application actuelle** de Toufik Ferhat : FastAPI, SQLite et Next.js, avec les leçons et les défis SQL.

---

<p align="center">
  <strong>Données :</strong> ministère de l'Enseignement supérieur et de la Recherche, <a href="https://data.enseignementsup-recherche.gouv.fr/explore/dataset/fr-esr-insertion_professionnelle-master/">« Insertion professionnelle des diplômés de Master en universités et établissements assimilés »</a>, mise à jour du 30 octobre 2023, <a href="https://www.etalab.gouv.fr/wp-content/uploads/2017/04/ETALAB-Licence-Ouverte-v2.0.pdf">Licence Ouverte v2.0 (Etalab)</a>
</p>

<p align="center">
  <sub>Construit avec ❤️ en utilisant Next.js, FastAPI, Chart.js &amp; Monaco Editor</sub>
</p>
