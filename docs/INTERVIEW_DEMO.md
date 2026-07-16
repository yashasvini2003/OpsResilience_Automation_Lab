# Five-Minute Interview Demonstration

## 1. Explain the problem

“The original application reported incidents but did not perform operational recovery. I extended it into a policy-driven resilience lab that connects alerting, remediation, disaster-recovery testing, auditability, and metrics.”

## 2. Show the topology

Select a service and point out its primary node, standby node, active role, health state, and recovery count.

## 3. Demonstrate restart

Run **Test restart** and show:

- the generated operational message;
- the incident;
- failed health check;
- successful restart action;
- automatically resolved status.

## 4. Demonstrate failover

Run **Test failover** and show that the failed restart remains in the audit history before the standby node becomes active.

## 5. Demonstrate the safety boundary

Run **Test escalation** and explain why reliable automation includes a controlled stopping point rather than forcing every action to succeed.

## 6. Demonstrate DR validation

Run **DR exercise** and show target versus achieved RTO/RPO, validation status, and controlled failback.

## 7. State the scope accurately

“This is a simulation adapter, not production z/OS or GDPS. It proves my programming, monitoring, recovery-design, testing, and documentation foundation. I am complementing it with hands-on IBM Z Xplore training.”
