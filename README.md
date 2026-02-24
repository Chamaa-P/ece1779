# Chamaa API

A production-ready RESTful backend for managing **Chamaa** (savings groups) — members, contributions, and withdrawals.

---

## Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                         Client (HTTP)                           │
└───────────────────────────────┬─────────────────────────────────┘
                                │ :3000
┌───────────────────────────────▼─────────────────────────────────┐
│                    Express API (Node.js 20)                      │
│                                                                 │
│  ┌──────────┐  ┌──────────┐  ┌──────────────┐  ┌───────────┐  │
│  │/api/auth │  │/api/groups│  │/api/trans…   │  │/api/health│  │
│  └──────────┘  └──────────┘  └──────────────┘  └───────────┘  │
│                                                                 │
│  Middleware: helmet · cors · morgan · rate-limit · JWT auth     │
└───────────────────────────────┬─────────────────────────────────┘
                                │
┌───────────────────────────────▼─────────────────────────────────┐
│                   PostgreSQL 16 (pg pool)                        │
│                                                                 │
│  users  ──< group_members >── groups ──< transactions           │
└─────────────────────────────────────────────────────────────────┘

Monitoring stack (optional)
  Prometheus :9090 ──► Grafana :3001
```

---

## Tech Stack

| Layer        | Technology                     |
|--------------|--------------------------------|
| Runtime      | Node.js 20                     |
| Framework    | Express 4                      |
| Database     | PostgreSQL 16                  |
| Auth         | JSON Web Tokens (jsonwebtoken) |
| Passwords    | bcryptjs (cost factor 12)      |
| Container    | Docker / Docker Compose        |
| Orchestration| Docker Swarm                   |
| Monitoring   | Prometheus + Grafana           |
| CI/CD        | GitHub Actions                 |
| PaaS         | Fly.io                         |

---

## Prerequisites

- Node.js ≥ 20
- Docker & Docker Compose v2
- (Optional) Fly CLI for Fly.io deployments

---

## Local Development with Docker Compose

```bash
# 1. Clone the repo
git clone https://github.com/chamaa-p/ece1779.git
cd ece1779

# 2. Create backend env file
cp backend/.env.example backend/.env
# Edit backend/.env and set a strong JWT_SECRET

# 3. Start all services (API + DB + Prometheus + Grafana)
docker compose up --build

# API   → http://localhost:3000
# Grafana → http://localhost:3001  (admin / admin)
# Prometheus → http://localhost:9090
```

The migration SQL is automatically applied by Postgres via `docker-entrypoint-initdb.d`.

### Running the API without Docker

```bash
cd backend
npm install
# Ensure a local Postgres instance is running and .env is configured
npm run migrate   # apply schema
npm run dev       # nodemon hot-reload
```

---

## Running Tests

```bash
cd backend
npm test
```

Tests use mocked DB calls and do **not** require a live database.

---

## Docker Swarm Deployment

```bash
# Initialise swarm (first time)
docker swarm init

# Create secrets
echo "strongpassword"  | docker secret create db_password -
echo "supersecretjwt"  | docker secret create jwt_secret -

# Deploy stack
docker stack deploy -c docker-stack.yml chamaa

# Check services
docker service ls
docker service logs chamaa_api -f
```

The API service is scaled to **3 replicas** with rolling updates (1 at a time, 10 s delay).

---

## Fly.io Deployment

```bash
# Install CLI
curl -L https://fly.io/install.sh | sh

# Authenticate
fly auth login

# Create app (first time)
fly launch --config fly.toml

# Set secrets
fly secrets set JWT_SECRET=<your-secret>
fly secrets set DB_PASSWORD=<your-db-password>
# … set DB_HOST, DB_NAME, DB_USER etc.

# Deploy
fly deploy
```

---

## API Documentation

### Authentication

All protected routes require an `Authorization: Bearer <token>` header.

#### `POST /api/auth/register`

| Field    | Type   | Required | Notes                       |
|----------|--------|----------|-----------------------------|
| username | string | ✓        | 3–50 alphanumeric/_         |
| email    | string | ✓        | valid email address         |
| password | string | ✓        | ≥ 8 characters              |

**Response 201**
```json
{
  "token": "<JWT>",
  "user":  { "id": "uuid", "username": "alice", "email": "alice@example.com", "created_at": "…" }
}
```

#### `POST /api/auth/login`

| Field    | Type   | Required |
|----------|--------|----------|
| email    | string | ✓        |
| password | string | ✓        |

**Response 200** — same shape as register.

---

### Groups 🔒

#### `GET /api/groups`
List groups the authenticated user belongs to.

#### `POST /api/groups`

| Field       | Type   | Required |
|-------------|--------|----------|
| name        | string | ✓        |
| description | string |          |

#### `GET /api/groups/:id`
Group details + member list.

#### `POST /api/groups/:id/members` *(admin only)*

| Field  | Type   | Required | Notes                    |
|--------|--------|----------|--------------------------|
| userId | UUID   | ✓        | existing user            |
| role   | string |          | `admin` or `member`      |

#### `DELETE /api/groups/:id` *(admin/creator only)*
Returns `204 No Content`.

---

### Transactions 🔒

#### `GET /api/transactions/group/:groupId`
List all transactions for a group (members only).

#### `POST /api/transactions/group/:groupId`

| Field       | Type   | Required | Notes                         |
|-------------|--------|----------|-------------------------------|
| amount      | number | ✓        | positive decimal              |
| type        | string | ✓        | `contribution` or `withdrawal`|
| description | string |          |                               |

#### `GET /api/transactions/group/:groupId/summary`
Returns total contributions, total withdrawals, and current balance.

---

### Health

| Endpoint         | Description                  |
|------------------|------------------------------|
| `GET /api/health`    | Basic liveness check         |
| `GET /api/health/db` | DB connectivity + latency    |

---

## Monitoring Setup

After starting the Docker Compose stack:

1. **Prometheus** — http://localhost:9090  
   Scrapes `api:3000/metrics` every 15 s.

2. **Grafana** — http://localhost:3001 (admin / admin)  
   Prometheus is auto-provisioned as a datasource.  
   Import dashboards from the Grafana community (e.g., Node.js dashboard ID `11159`).

---

## CI/CD Pipeline

Triggered on `push` to `main` and `pull_request` to `main`:

```
push / PR
  │
  ├─ test   → npm ci + migrations + npm test (Postgres service container)
  ├─ lint   → node --check on all source files
  │
  └─ build  → Docker build & push to ghcr.io  (on push to main)
       │
       └─ deploy → SSH into server + docker stack deploy  (on push to main)
```

Required GitHub secrets:

| Secret            | Purpose                               |
|-------------------|---------------------------------------|
| `GITHUB_TOKEN`    | Provided automatically by Actions     |
| `DEPLOY_HOST`     | Production server IP / hostname       |
| `DEPLOY_USER`     | SSH username                          |
| `DEPLOY_SSH_KEY`  | Private SSH key (PEM)                 |

---

## Environment Variables Reference

| Variable       | Default                         | Description                      |
|----------------|---------------------------------|----------------------------------|
| `NODE_ENV`     | `development`                   | Runtime environment              |
| `PORT`         | `3000`                          | HTTP listen port                 |
| `DB_HOST`      | `localhost`                     | Postgres host                    |
| `DB_PORT`      | `5432`                          | Postgres port                    |
| `DB_NAME`      | `chamaa_db`                     | Database name                    |
| `DB_USER`      | `chamaa_user`                   | Database user                    |
| `DB_PASSWORD`  | —                               | Database password (**required**) |
| `JWT_SECRET`   | —                               | JWT signing secret (**required**)|
| `JWT_EXPIRES_IN`| `7d`                           | JWT expiry duration              |

---

## License

MIT