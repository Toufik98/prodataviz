<p align="center">
  <a href="https://github.com/Toufik98/prodataviz">
    <img src="frontend/public/favicon.svg" width="80" height="80" alt="ProDataViz Logo" />
  </a>
</p>

<h1 align="center">ProDataViz</h1>

<p align="center">
  <strong>Explore salaries and employment rates of French master's graduates, 2010 to 2020, then query the same data in SQL: 10 lessons and 20 challenges.</strong>
</p>

<p align="center">
  <a href="https://tferhat.com/projects/prodataviz/en/">Open the site</a>
</p>

<p align="center">
  <a href="#-quick-start"><img src="https://img.shields.io/badge/Quick_Start-→-6366f1?style=for-the-badge" alt="Quick Start" /></a>&nbsp;
  <a href="README.fr.md"><img src="https://img.shields.io/badge/🇫🇷_Français-→-a855f7?style=for-the-badge" alt="French" /></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Next.js-16-black?logo=next.js" alt="Next.js 16" />
  <img src="https://img.shields.io/badge/FastAPI-%E2%89%A50.128.8-009688?logo=fastapi&logoColor=white" alt="FastAPI" />
  <img src="https://img.shields.io/badge/SQLite-7_tables-003B57?logo=sqlite&logoColor=white" alt="SQLite" />
  <img src="https://img.shields.io/badge/Chart.js-4-FF6384?logo=chartdotjs&logoColor=white" alt="Chart.js" />
  <img src="https://img.shields.io/badge/Monaco_Editor-VS_Code-007ACC?logo=visualstudiocode&logoColor=white" alt="Monaco" />
  <img src="https://img.shields.io/badge/i18n-FR_|_EN-f59e0b" alt="i18n" />
  <img src="https://img.shields.io/badge/license-MIT-10b981" alt="MIT License" />
</p>

---

## Why ProDataViz?

Most SQL courses use made-up data. **ProDataViz** uses the graduate employment survey of the French ministry of higher education, published on [the ministry's open data portal](https://data.enseignementsup-recherche.gouv.fr/explore/dataset/fr-esr-insertion_professionnelle-master/): 19,603 records, that is 19,242 rows by university, discipline and survey, and 361 national rows.

<table>
<tr>
<td width="50%">

### 📊 Analytics Suite
- **Dashboard** — The national salary published by the ministry, next to the simple mean of universities and its coverage
- **Data Explorer** — Every row, with filters, sorting, CSV export and shareable addresses
- **Rankings** — Universities and disciplines by salary and by employment rate, for one survey at a time
- **Compare** — Up to 5 universities on the same survey; a missing value is said, never drawn as 0

</td>
<td width="50%">

### 🎓 SQL Learning
- **Learn SQL** — 10 interactive lessons from SELECT to Window Functions
- **SQL Lab** — Monaco editor, live schema browser, EXPLAIN plans, complexity scoring
- **20 Challenges** — Gamified progressive exercises with auto-grading & chart visualizations

</td>
</tr>
</table>

---

## 🖥️ Screenshots

| Dashboard | Compare | Challenges |
|:---------:|:-------:|:----------:|
| ![Dashboard: figures, national salary by year and ten highest salaries](docs/images/dashboard-en.webp) | ![Compare: Lille, Bordeaux and Lorraine in computer science, 2018 survey, with the national value](docs/images/compare-en.webp) | ![Challenge 1 with its reference query](docs/images/challenge-en.webp) |

---

## 🏗️ Architecture

```
prodataviz/
├── backend/                 # FastAPI REST API
│   ├── app/
│   │   ├── models.py        # 7 SQLAlchemy models
│   │   ├── crud.py          # Query layer
│   │   ├── schemas.py       # Pydantic validation
│   │   └── routers/         # academies, analytics, sql_lab, statistiques
│   └── scripts/seed.py      # CSV → SQLite ETL pipeline
├── frontend/                # Next.js 16 (App Router)
│   ├── app/[locale]/        # i18n-aware pages (fr / en)
│   │   ├── page.js          # Dashboard
│   │   ├── explorer/        # Data Explorer
│   │   ├── classements/     # Rankings
│   │   ├── comparer/        # University Comparator
│   │   ├── apprendre-sql/   # 10-lesson SQL course
│   │   ├── sql-lab/         # Full SQL editor
│   │   └── defis/           # 20 gamified challenges
│   ├── components/          # Shared UI components
│   ├── lib/                 # API client, address and progress state
│   ├── e2e/                 # Browser tests
│   └── messages/            # i18n translation files
├── data/                    # Raw CSV + JSON dataset
├── docs/                    # DB architecture, API figures & SQL guide
├── source/                  # The 2021-2022 university project (MySQL, Pandas)
└── start.sh                 # Installs, builds the database, runs both servers
```

### Tech Stack

| Layer | Technology | Purpose |
|-------|-----------|---------|
| **Frontend** | Next.js 16, React 19 | App Router, SSR, i18n routing |
| **Editor** | Monaco Editor | VS Code-grade SQL editing |
| **Charts** | Chart.js + react-chartjs-2 | Bar, Line, Radar, Doughnut visualizations |
| **i18n** | next-intl | Seamless French / English |
| **Backend** | FastAPI, SQLAlchemy 2.0 | REST API, ORM |
| **Database** | SQLite, 7 tables | One read-only file, built from the open data |
| **Styling** | Custom CSS (Glassmorphism) | Dark theme, from 360 px wide |
| **Tooling** | uv, npm | Fast dependency management |

### Database Schema

```
academie ──< etablissement ──< statistique >── enquete
                                   │               │
                                   ∨               ∧
              domaine ──< discipline ──< donnees_nationales
```

19,242 rows in `statistique`, 361 in `donnees_nationales`. See [docs/architecture.md](docs/architecture.md) for the diagram and the indexes.

---

## 🚀 Quick Start

### Prerequisites

| Tool | Version | Install |
|------|---------|---------|
| Python | 3.12+ | [python.org](https://python.org) |
| uv | latest | `curl -LsSf https://astral.sh/uv/install.sh \| sh` |
| Node.js | 20+ | [nodejs.org](https://nodejs.org) |

### Option A: One-Command Launch

```bash
# Clone the repo
git clone https://github.com/Toufik98/prodataviz.git
cd prodataviz

# Install the dependencies, build the database if it is missing, start both servers
./start.sh
```

The script needs ports 3000 and 8000. If one is taken, it stops and closes nothing.

### Option B: Manual Setup

<details>
<summary><strong>Step-by-step instructions</strong></summary>

#### 1. Backend

```bash
cd backend

# Install dependencies
uv sync

# Seed the SQLite database from CSV (~2s)
uv run scripts/seed.py

# Start API server on port 8000
uv run uvicorn app.main:app --port 8000
```

#### 2. Frontend (new terminal)

```bash
cd frontend

# Install dependencies
npm ci

# Start dev server on port 3000, with the address of the API
NEXT_PUBLIC_API_URL=http://localhost:8000 npm run dev
```

</details>

Open **[http://localhost:3000/projects/prodataviz/en/](http://localhost:3000/projects/prodataviz/en/)**.

---

## 🎯 Features in Detail

### Interactive SQL Learning (10 Lessons)

A structured course from zero to advanced SQL, using the real ProDataViz dataset:

| # | Topic | Key Concepts |
|---|-------|-------------|
| 1 | `SELECT` | Choosing columns, `FROM`, `*` |
| 2 | `WHERE` | Filtering, comparison operators, `LIKE`, `AND`/`OR` |
| 3 | `ORDER BY` & `LIMIT` | Sorting, pagination, `ASC`/`DESC` |
| 4 | Aggregates | `COUNT`, `SUM`, `AVG`, `MIN`, `MAX` |
| 5 | `GROUP BY` | Grouping, aggregation per category |
| 6 | `HAVING` | Filtering groups post-aggregation |
| 7 | `JOIN` | `INNER JOIN`, relating tables |
| 8 | Multi-table JOINs | 3+ tables, complex relationships |
| 9 | Subqueries | Nested `SELECT`, `IN`, correlated |
| 10 | Window Functions | `ROW_NUMBER`, `RANK`, `LAG`, `OVER` |

Each lesson includes **theory**, **syntax reference**, **live interactive example**, and a **practice exercise** with hint system and auto-verification.

### SQL Challenges (20 Exercises)

Automatic grading, hints, and the reference query on request. Progress stays in the browser and can be erased.

- ⭐ **Beginner (1–5)** — `SELECT`, `WHERE`, `ORDER BY`, `COUNT`, `MAX`
- ⭐⭐ **Intermediate (6–10)** — `JOIN`, `GROUP BY`, `HAVING`, `CASE WHEN`, subqueries
- ⭐⭐⭐ **Advanced (11–15)** — `RANK()`, `LAG()`, `ROW_NUMBER()`, CTE, complex queries
- 📊 **Visualization (16–20)** — Data viz challenges that render results as **Bar, Line, Doughnut, and Multi-line charts**

### SQL Lab

A full-featured SQL workbench:

- **Monaco Editor** with SQL syntax highlighting
- **Schema Browser** — click to explore all 7 tables and columns
- **EXPLAIN Query Plan** — see SQLite execution plans
- **Complexity Score** — in the challenges, the work of SQLite (number of instructions) next to that of the reference query; in the workshop, a reading of the execution plan
- **Result Table** — up to 1,000 rows, with execution time
- **Limits** — read-only, 2 seconds per query, 2 queries at once (`backend/app/sandbox.py`)

---

## 🌐 Internationalization

Full French and English support powered by `next-intl`:

- URL-based locale routing (`/fr/...`, `/en/...`)
- All UI text externalized in JSON translation files
- Language switcher in the sidebar
- SQL lesson content available in both languages

---

## 📚 Documentation

| Document | Description |
|----------|-------------|
| [Database Architecture](docs/architecture.md) | Diagram, data model, indexes |
| [What the figures say](docs/api-chiffres.md) | National values, simple means, missing values (in French) |
| [API reference](https://tferhat.com/projects/prodataviz/api/docs) | Every route, to try in the browser |
| [SQL Guide](docs/sql_guide.md) | 15 more exercises with solutions; those of the 20 challenges are on the site |

---

## 🤝 Contributing

Contributions are welcome! Here's how:

1. **Fork** the repository
2. **Create** a feature branch (`git checkout -b feature/amazing-feature`)
3. **Test** the backend (`cd backend && uv run --extra test pytest`), then the site: with both servers built and running, `cd frontend && npx playwright install chromium && npm test`
4. **Commit** your changes (`git commit -m 'Add amazing feature'`)
5. **Push** to the branch (`git push origin feature/amazing-feature`)
6. **Open** a Pull Request

---

## 📄 License

The code is licensed under the MIT License — see the [LICENSE](LICENSE) file. The data in `data/` is not under the MIT License: it comes from the French Ministry of Higher Education and Research, under the French [Licence Ouverte v2.0 (Etalab)](https://www.etalab.gouv.fr/wp-content/uploads/2017/04/ETALAB-Licence-Ouverte-v2.0.pdf) open licence. The JSON file used by the site was last updated on 30 October 2023. The CSV file, kept for the 2021-2022 project, is an older version.

This project is independent: the ministry has neither reviewed nor endorsed it.

---

## 👥 Authors

- **2021-2022, university project** by Toufik Ferhat and Asma Dagmoune: data model, MySQL and Pandas. It is kept in [`source/`](source/).
- **2026, the current application** by Toufik Ferhat: FastAPI, SQLite and Next.js, with the SQL lessons and challenges.

---

<p align="center">
  <strong>Data:</strong> French Ministry of Higher Education and Research, <a href="https://data.enseignementsup-recherche.gouv.fr/explore/dataset/fr-esr-insertion_professionnelle-master/">“Insertion professionnelle des diplômés de Master en universités et établissements assimilés”</a>, updated 30 October 2023, <a href="https://www.etalab.gouv.fr/wp-content/uploads/2017/04/ETALAB-Licence-Ouverte-v2.0.pdf">Licence Ouverte v2.0 (Etalab)</a>
</p>

<p align="center">
  <sub>Built with ❤️ using Next.js, FastAPI, Chart.js &amp; Monaco Editor</sub>
</p>
