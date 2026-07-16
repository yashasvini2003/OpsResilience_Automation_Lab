# Automation Runbook

## Purpose

This runbook describes how the simulation responds to monitored-service events and when it deliberately requires manual intervention.

## Monitored services

| Service | Primary | Standby |
| --- | --- | --- |
| `payments-mq` | `tor-z01` | `lon-z02` |
| `batch-scheduler` | `tor-z03` | `lon-z04` |
| `system-alerting` | `tor-z05` | `lon-z06` |

These names model an enterprise primary/standby topology. They do not represent real hosts.

## Policy flow

1. Receive a message through the API or event simulator.
2. Validate the target against the monitored-service catalogue.
3. Store the raw message and its classification.
4. Open an incident for Medium, High, or Critical events.
5. Run a health check and record the outcome.
6. Apply exactly one configured path:
   - `restart`: restart and validate the current active node;
   - `failover`: record a failed restart and activate the standby node;
   - `escalate`: stop at the safety boundary and request manual intervention.
7. Store each policy decision, timing, result, and explanation in the audit table.

## Policy catalogue

| Policy | Trigger | Action | Success condition |
| --- | --- | --- | --- |
| `OPS-ALERT-001` | Degraded service message | Health check and incident creation | Message and incident are recorded |
| `OPS-RECOVERY-001` | Recoverable service failure | Restart current active service | Service becomes Healthy and incident closes |
| `OPS-RECOVERY-002` | Restart validation failure | Activate standby node | Standby becomes active and incident closes |
| `DR-EXERCISE-001` | Authorized DR exercise | Failover, validate, fail back | RTO/RPO pass and original node is restored |

## Safety controls

- The service name must exist in the fixed service catalogue.
- Recovery mode must be `restart`, `failover`, or `escalate`.
- The API rejects oversized JSON requests.
- The project never evaluates user input as a shell command.
- The simulation adapter changes database state only.
- The escalation path demonstrates that automation should stop when a safe recovery cannot be proven.

## Operator checks

After any scenario:

1. Confirm service `status` and `active_node`.
2. Confirm incident status and `automation_status`.
3. Review the ordered actions for the incident.
4. Confirm unsuccessful steps were retained rather than overwritten.
5. If escalation occurred, resolve or reopen the incident through the dashboard only after documenting the decision.
