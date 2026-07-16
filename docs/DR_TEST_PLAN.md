# Disaster-Recovery Test Plan

## Objective

Validate that a monitored service can move from its active node to its configured recovery node, satisfy defined recovery objectives, and return through controlled failback.

## Measures

- **Recovery Time Objective (RTO):** maximum allowed time to make the recovery node active.
- **Recovery Point Objective (RPO):** maximum allowed simulated data-loss window.
- **Validation status:** Pass only when the service is Healthy on the recovery node and both objectives are met.
- **Failback status:** Pass only when the original active node is restored successfully.

Default simulation targets:

| Measure | Target |
| --- | ---: |
| RTO | 30 seconds |
| RPO | 5 seconds |

## Preconditions

1. Target service exists in `monitored_services`.
2. Primary and standby nodes are different.
3. Service begins in a known state.
4. No arbitrary operating-system command is enabled.

## Procedure

1. Capture the original active node and timestamp.
2. Activate the configured recovery node.
3. Validate active role and health state.
4. Calculate achieved RTO and RPO.
5. Record Pass or Fail with explanatory notes.
6. Restore the original active node.
7. Record the failback outcome in the automation audit trail.

## Evidence retained

Each exercise stores:

- service and node names;
- start and completion timestamps;
- target and achieved RTO/RPO;
- validation result;
- failback result;
- explanatory notes;
- separate failover and failback audit actions.

## Limitations

This validates the orchestration logic and evidence model, not real infrastructure replication. A production exercise would also verify storage consistency, application transactions, dependencies, security controls, network routing, stakeholder communications, and formal sign-off.
