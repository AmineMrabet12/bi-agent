# BI Agent - Intelligent Business Intelligence Dashboard Generator

A comprehensive BI Agent application that uses AI to analyze data, clean it, and generate interactive dashboards.

## Features

- **Multi-format Data Import**: Support for CSV, Excel, and SQL databases
- **AI-Powered Data Cleaning**: Intelligent data cleaning with interactive approval workflow
- **Advanced Dashboard Generation**: Automatically creates comprehensive dashboards with advanced visualizations
- **Export Functionality**: Save dashboards and cleaned data
- **Interactive UI**: Choose between Streamlit or modern React + TypeScript frontend

## Architecture

- **Backend**: FastAPI with OpenAI API integration for BI Agent reasoning
- **Frontend Options**:
  - Streamlit (Python-based, simple setup)
  - React + TypeScript (Modern, animated, single-page UI) ⭐ **NEW**
- **AI Agent**: Uses OpenAI's reasoning API to analyze data and generate insights

## Quick start

Needs Python 3.10–3.13, Node.js 18+ and Docker Desktop (running).

```bash
./run.sh          # starts Postgres (Docker), the API on :8000 and the app on :3000
./run.sh test     # backend smoke test (Claude mocked, no cost) + frontend build
./run.sh db       # only start the database
```

### Database

Users, saved projects (pipeline state, dashboards, reports, pivot tables, quality results),
saved cleaning rules, published embeds and AI usage are stored in **PostgreSQL 16**, run with
Docker Compose ([docker-compose.yml](./docker-compose.yml)):

| Table | Holds |
|---|---|
| `users` | accounts: e-mail, scrypt password hash, phone, language |
| `projects` | each saved project: name and full workspace snapshot (JSONB) |
| `cleaning_configs` | cleaning rules per user and file name, re-applied on the next import |
| `embeds` | dashboards published to client websites, allowed origins, view counts, per-viewer filter settings |
| `ai_usage` | Claude calls and tokens per user per day (daily limits) |
| `workspaces`, `workspace_members`, `invitations` | teams, roles (owner / editor / viewer), plan, branding, Stripe subscription |
| `identities`, `oauth_states` | Google / Microsoft sign-in links and short-lived sign-in state |
| `project_versions` | the last 30 saved versions of each project |
| `share_links`, `comments` | read-only client links (only a hash of the token is stored) and comments |
| `data_sources` | live connectors; credentials encrypted with `DATA_ENCRYPTION_KEY` |
| `metrics` | shared metric definitions per workspace |
| `report_schedules`, `alerts`, `outbox` | e-mail reports, KPI / anomaly alerts and the outgoing e-mail queue |
| `audit_log`, `billing_events` | who did what, and processed Stripe events |

- On first start `run.sh` adds `POSTGRES_*`, `DATABASE_URL` and `AUTH_SECRET` to `.env` with random values.
- The database listens on `127.0.0.1:5433` only (5432 is often taken by a local Postgres).
- Data lives in the Docker volume `agentbi-pgdata`: `docker compose down` keeps it,
  `docker compose down -v` deletes it.
- Open a SQL shell: `docker exec -it agentbi-db psql -U agentbi agentbi`
- Back up: `docker exec agentbi-db pg_dump -U agentbi agentbi > backup.sql`
- Tables are created automatically when the API starts. Without `DATABASE_URL` the API falls back
  to a local SQLite file (used by the smoke test).
- Uploaded datasets are not stored in the database: working sessions stay in `DATA_DIR/sessions` and
  expire after `SESSION_TTL_HOURS`. When a project is saved, a copy of its data is kept in
  `DATA_DIR/projects/<id>` so it can be reopened, refreshed and shared.
- Existing databases are upgraded automatically on start: new columns are added and every user
  gets a personal workspace holding their existing projects.
- Sign-in is handled by the API itself (`/api/auth/signup`, `/api/auth/login`): passwords are hashed
  with scrypt and the browser keeps a signed token valid `AUTH_TOKEN_DAYS` days.

### Teams, live data and client delivery

| Feature | Where | Notes |
|---|---|---|
| Workspaces & roles | sidebar switcher, Settings → Members | owner / editor / viewer; invitations by e-mail or link (7 days, single use) |
| Plans & billing | Settings → Plan & billing | Free / Pro / Agency limits in `backend/plans.py`; Stripe Checkout + customer portal |
| Live data sources | Settings → Data sources, import → Connected sources | SQL, BigQuery, Snowflake, Google Sheets, Stripe, Shopify, HubSpot, GA4; hourly/daily/weekly refresh |
| Ask your data | dashboard → Ask | Claude picks a chart spec, the numbers are computed locally from the data |
| Forecast & what-if | chart menu → Add forecast; dashboard → What-if | Holt smoothing with a 95% range; scale a numeric column by ±50% |
| Shared metrics | Settings → Metrics | definitions Claude must reuse in dashboards and answers |
| Industry templates | import → Templates | six templates with realistic sample data and KPI guidance |
| Client links & comments | dashboard → Share | read-only, expiring, revocable; guests can comment if allowed |
| E-mail reports & alerts | dashboard → Share / Alerts | daily, weekly or monthly reports; above / below / % change / anomaly alerts |
| PowerPoint export | dashboard → Export | native, editable charts |
| Per-viewer embed filters | Share → Embed | Agency plan; the host signs a short-lived HS256 token with the embed's secret |
| Client branding | Settings → Workspace | Agency plan; used on client links, embeds, e-mails and slides |
| Trust | Settings → Activity log / Your account | audit log, version history, data export (JSON) and account deletion |
| Google / Microsoft sign-in | sign-in dialog | shown when the client IDs are set |

Background jobs (refresh, reports, alerts, e-mail) run inside the API process every
`SCHEDULER_INTERVAL_SECONDS`; with several API replicas a Postgres advisory lock makes sure only one
runs them. They can also be run by hand:

```bash
python backend/manage.py run-jobs           # one pass of refresh, reports and outgoing e-mail
python backend/manage.py list-workspaces
python backend/manage.py set-plan <workspace-id> agency   # e.g. for invoiced customers
```

Without SMTP settings, e-mails are written to the `outbox` table and the API log instead of being sent.
Without Stripe settings, plans can only be changed with `manage set-plan`.

**Data location.** Everything (database, uploaded files, project data, encrypted credentials) stays
on the server you deploy. To offer EU hosting, deploy the API, Postgres and `DATA_DIR` in an EU region.
Claude is called through Anthropic's API with column names, summaries and small samples, not whole files.

## Setup

### Prerequisites
- Python 3.8 or higher
- Node.js 18+ and npm (for React frontend)
- OpenAI API key (for GPT-4 access)
- Conda (optional, recommended) or venv

### Installation

1. Clone the repository and navigate to the project directory:
```bash
cd agent-bi
```

2. Create and activate a virtual environment:

**Using Conda (Recommended):**
```bash
conda create -n bi-agent python=3.10 -y
conda activate bi-agent
```

**Using venv:**
```bash
python -m venv venv
source venv/bin/activate  # On Windows: venv\Scripts\activate
```

3. Install dependencies:
```bash
pip install -r requirements.txt
```

4. Configure environment variables:
```bash
cp .env.example .env
# Edit .env and add your OpenAI API key:
# OPENAI_API_KEY=your_openai_api_key_here
```

### Running the Application

**Option 1: Using the provided scripts**

1. Start the FastAPI backend (in one terminal):
```bash
./start_backend.sh
# Or manually:
cd backend
uvicorn main:app --reload --host 0.0.0.0 --port 8000
```

2. Start a frontend (choose one):

**React Frontend (Recommended):**
```bash
cd frontend-react
npm install
npm run dev
# Opens at http://localhost:3000
```

**Streamlit Frontend:**
```bash
./start_frontend.sh
# Or manually:
streamlit run frontend/app.py --server.port 8501
# Opens at http://localhost:8501
```

See [REACT_SETUP.md](./REACT_SETUP.md) for detailed React setup instructions.

**Option 2: Manual startup**

1. Terminal 1 - Backend:
```bash
cd backend
uvicorn main:app --reload --host 0.0.0.0 --port 8000
```

2. Terminal 2 - Frontend:
```bash
streamlit run frontend/app.py --server.port 8501
```

The application will be available at:
- **Frontend**: http://localhost:8501
- **Backend API**: http://localhost:8000
- **API Docs**: http://localhost:8000/docs

## Usage

1. Upload your data file (CSV, Excel) or connect to a SQL database
2. Review the data preview
3. Let the BI Agent analyze and suggest cleaning operations
4. Approve or modify the cleaning suggestions
5. Generate and view the interactive dashboard
6. Export the dashboard and cleaned data

## Project Structure

```
agent-bi/
├── backend/
│   ├── main.py                 # FastAPI application
│   ├── services/
│   │   ├── bi_agent.py        # OpenAI BI Agent service
│   │   ├── data_processor.py  # Data ingestion and processing
│   │   └── dashboard_generator.py  # Dashboard creation
│   ├── models/
│   │   └── schemas.py         # Pydantic models
│   └── utils/
│       └── database.py        # Database utilities
├── frontend/
│   └── app.py                 # Streamlit application
├── requirements.txt
└── README.md
```

