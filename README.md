# OpsResilience Automation Lab

An infrastructure monitoring, operational automation, and disaster-recovery validation lab built with Node.js, Express, SQLite, and React.

This project began as an incident reporting dashboard. It now demonstrates the complete operational path from an enterprise-style system message to policy evaluation, recovery, validation, escalation, and an auditable record of every action.

> **Scope:** The application uses a safe simulation adapter. It does not connect to a production environment, execute privileged operating-system commands, or claim IBM z/OS/GDPS experience. It demonstrates transferable automation and recovery concepts while preserving clear safety boundaries.

## What the project demonstrates

| Capability | Implementation |
| --- | --- |
| Infrastructure monitoring | Three services with primary/standby nodes, health state, heartbeat, active role, and recovery count |
| Message and system alerting | Operational message ingestion, identifier parsing, severity classification, incident creation, and filtering |
| Operational automation | Policy-based health check, restart, failover, failback, and escalation workflows |
| Disaster-recovery validation | Controlled failover/failback exercise with recorded RTO and RPO targets and results |
| Coding standards | Modular database, API, policy engine, simulation adapter, input validation, and automated tests |
| Security and control | Allowed service catalogue, bounded inputs, no arbitrary shell execution, audit trail, and manual escalation boundary |
| Performance reporting | MTTR, automation success rate, incident trend, recovery action count, and DR results |

## Architecture

```mermaid
flowchart TD
    A[Operational message] --> B[Classification and policy engine]
    B --> C[Incident record]
    B --> D{Recovery decision}
    D -->|Restart| E[Health validation]
    D -->|Failover| F[Standby activation]
    D -->|Safety boundary| G[Manual escalation]
    E --> H[Audit and metrics]
    F --> H
    G --> H
    I[DR exercise] --> F
    F --> J[Controlled failback]
    J --> H
```

## Operational scenarios

The dashboard provides four deterministic demonstrations:

1. **Test restart** — confirms a failed health check, applies `OPS-RECOVERY-001`, restarts the service through the simulation adapter, validates health, and closes the incident.
2. **Test failover** — records a failed restart, applies `OPS-RECOVERY-002`, activates the standby node, validates recovery, and closes the incident.
3. **Test escalation** — stops at the configured safety boundary and leaves the incident in progress for manual intervention.
4. **Run DR exercise** — moves the active role to the recovery node, evaluates RTO/RPO, records the result, and performs controlled failback.

Every outcome is stored in `automation_actions`; DR evidence is stored separately in `dr_exercises`.

## Technology

- **Backend:** Node.js, Express
- **Database:** SQLite with `better-sqlite3`
- **Frontend:** React, Vite, CSS
- **Testing:** Node test runner plus an in-process HTTP integration test
- **Automation:** Policy-driven simulation adapter and event generator

## Run locally

### Backend

```bash
cd server
npm install
npm run seed
npm start
```

The API runs at `http://localhost:4000`.

### Frontend

```bash
cd client
npm install
npm run dev
```

Open the Vite URL, normally `http://localhost:5173`.

### Continuous event simulation

In another terminal:

```bash
cd server
npm run simulate
```

The simulator emits informational, warning, high-severity, and critical messages every 12 seconds and routes them through the same policy engine used by the API.

## Test and build

```bash
cd server
npm test
```

```bash
cd client
npm run lint
npm run build
```

The test suite verifies message classification, restart recovery, standby failover, safe escalation, DR validation/failback, and the HTTP API.

## Main API routes

| Method | Route | Purpose |
| --- | --- | --- |
| `GET` | `/api/services` | Monitored service topology and health |
| `POST` | `/api/messages` | Ingest and evaluate an operational message |
| `POST` | `/api/simulations/failure` | Run restart, failover, or escalation scenario |
| `GET` | `/api/actions` | Retrieve the automation audit trail |
| `POST` | `/api/dr-exercises` | Execute and validate a DR exercise |
| `GET` | `/api/stats` | Incident, recovery, and resilience metrics |
| `GET` | `/api/health` | API health check |

## Documentation

- [Automation runbook](docs/AUTOMATION_RUNBOOK.md)
- [Disaster-recovery test plan](docs/DR_TEST_PLAN.md)
- [Interview demonstration guide](docs/INTERVIEW_DEMO.md)

## Next mainframe-learning step

The next stage is to complete hands-on IBM Z Xplore labs and add separately verified JCL, REXX, USS, and z/OS exercises. Those should only be represented as IBM Z experience after they have actually been completed; this repository intentionally remains an enterprise operations simulation.
