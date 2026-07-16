import { useCallback, useEffect, useMemo, useState } from 'react';
import './index.css';

const API_BASE = import.meta.env.VITE_API_BASE || 'http://localhost:4000';

function formatDateTime(iso) {
  return iso ? new Date(iso).toLocaleString() : '—';
}

function severityClass(severity) {
  return `sev-pill sev-${severity.toLowerCase()}`;
}

function statusClass(status) {
  if (status === 'In Progress') return 'status-pill status-in-progress';
  return `status-pill status-${status.toLowerCase()}`;
}

async function request(path, options) {
  const response = await fetch(`${API_BASE}${path}`, options);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || `Request failed: ${response.status}`);
  return data;
}

function App() {
  const [stats, setStats] = useState(null);
  const [incidents, setIncidents] = useState([]);
  const [services, setServices] = useState([]);
  const [actions, setActions] = useState([]);
  const [drExercises, setDrExercises] = useState([]);
  const [selectedService, setSelectedService] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [filters, setFilters] = useState({ status: '', severity: '', serviceName: '' });

  const fetchIncidents = useCallback(async () => {
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([key, value]) => value && params.append(key, value));
    setIncidents(await request(`/api/incidents?${params}`));
  }, [filters]);

  const refreshOperations = useCallback(async () => {
    const [nextStats, nextServices, nextActions, nextExercises] = await Promise.all([
      request('/api/stats'),
      request('/api/services'),
      request('/api/actions?limit=12'),
      request('/api/dr-exercises?limit=8')
    ]);
    setStats(nextStats);
    setServices(nextServices);
    setActions(nextActions);
    setDrExercises(nextExercises);
    if (nextServices.length) {
      setSelectedService((current) => current || nextServices[0].service_name);
    }
  }, []);

  const refreshAll = useCallback(async () => {
    try {
      await Promise.all([refreshOperations(), fetchIncidents()]);
    } catch (error) {
      setNotice(error.message);
    }
  }, [fetchIncidents, refreshOperations]);

  useEffect(() => {
    refreshOperations().catch((error) => setNotice(error.message));
  }, [refreshOperations]);

  useEffect(() => {
    fetchIncidents().catch((error) => setNotice(error.message));
  }, [fetchIncidents]);

  const runOperation = async (path, body, successMessage) => {
    if (!selectedService) return;
    setBusy(true);
    setNotice('');
    try {
      await request(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ serviceName: selectedService, ...body })
      });
      setNotice(successMessage);
      await refreshAll();
    } catch (error) {
      setNotice(error.message);
    } finally {
      setBusy(false);
    }
  };

  const updateStatus = async (id, status) => {
    await request(`/api/incidents/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status })
    });
    await refreshAll();
  };

  const incidentsPerDay = stats?.incidentsPerDay || [];
  const maxDailyCount = Math.max(1, ...incidentsPerDay.map((day) => day.count));
  const selected = useMemo(
    () => services.find((service) => service.service_name === selectedService),
    [services, selectedService]
  );

  return (
    <main className="app-root">
      <div className="dashboard-container">
        <header className="dashboard-header">
          <div className="dashboard-title">
            <span>OpsResilience Automation Lab</span>
            <span className="dashboard-subtitle">
              Infrastructure monitoring, automated recovery and DR validation
            </span>
          </div>
          <div className="header-actions">
            <span className="badge"><span className="badge-dot" />Simulation adapter active</span>
            <button className="refresh-button" onClick={refreshAll}>⟳ Refresh</button>
          </div>
        </header>

        {notice && <div className="notice" role="status">{notice}</div>}

        <section className="metrics-grid">
          <div className="stat-card"><span className="stat-label">Monitored Services</span><strong className="stat-value">{stats?.healthyServices ?? '—'}/3</strong><span className="stat-meta">Currently healthy</span></div>
          <div className="stat-card"><span className="stat-label">Open Incidents</span><strong className="stat-value">{stats?.openIncidents ?? '—'}</strong><span className="stat-meta">Awaiting resolution</span></div>
          <div className="stat-card"><span className="stat-label">Recovery Actions</span><strong className="stat-value">{stats?.recoveryActions ?? '—'}</strong><span className="stat-meta">Restart, failover and failback</span></div>
          <div className="stat-card"><span className="stat-label">Automation Success</span><strong className="stat-value">{stats?.automationSuccessRate != null ? `${stats.automationSuccessRate}%` : '—'}</strong><span className="stat-meta">Successful recovery actions</span></div>
          <div className="stat-card"><span className="stat-label">Passed DR Exercises</span><strong className="stat-value">{stats?.passedDrExercises ?? '—'}</strong><span className="stat-meta">RTO/RPO validation</span></div>
          <div className="stat-card"><span className="stat-label">MTTR</span><strong className="stat-value">{stats?.mttrHours != null ? `${stats.mttrHours}h` : '—'}</strong><span className="stat-meta">Mean time to resolve</span></div>
        </section>

        <section className="grid grid-2 operations-grid">
          <div className="panel-card">
            <div className="panel-heading">
              <div><h2>Service Topology</h2><p>Primary/standby nodes and active role</p></div>
            </div>
            <div className="service-list">
              {services.map((service) => (
                <button
                  key={service.service_name}
                  className={`service-card ${selectedService === service.service_name ? 'selected' : ''}`}
                  onClick={() => setSelectedService(service.service_name)}
                >
                  <span><strong>{service.service_name}</strong><small>Active: {service.active_node}</small></span>
                  <span className={`health-dot ${service.status.toLowerCase()}`} title={service.status} />
                </button>
              ))}
            </div>
          </div>

          <div className="panel-card">
            <div className="panel-heading">
              <div><h2>Automation Control</h2><p>Run deterministic operational scenarios</p></div>
            </div>
            <label className="control-label" htmlFor="service-select">Target service</label>
            <select id="service-select" className="control-select" value={selectedService} onChange={(event) => setSelectedService(event.target.value)}>
              {services.map((service) => <option key={service.service_name} value={service.service_name}>{service.service_name}</option>)}
            </select>
            {selected && <p className="topology-note">{selected.primary_node} → standby {selected.standby_node}</p>}
            <div className="control-buttons">
              <button disabled={busy} onClick={() => runOperation('/api/simulations/failure', { recoveryMode: 'restart' }, 'Restart policy recovered the service and closed the incident.')}>Test restart</button>
              <button disabled={busy} onClick={() => runOperation('/api/simulations/failure', { recoveryMode: 'failover' }, 'Restart failed as planned; standby failover succeeded.')}>Test failover</button>
              <button disabled={busy} onClick={() => runOperation('/api/simulations/failure', { recoveryMode: 'escalate' }, 'Safety boundary stopped automation and escalated the incident.')}>Test escalation</button>
              <button className="primary" disabled={busy} onClick={() => runOperation('/api/dr-exercises', {}, 'DR exercise passed and controlled failback completed.')}>Run DR exercise</button>
            </div>
          </div>
        </section>

        <section className="grid grid-2 operations-grid">
          <div className="filters-card">
            <span className="filter-label">Incident filters</span>
            <select className="filter-select" value={filters.status} onChange={(event) => setFilters((current) => ({ ...current, status: event.target.value }))}>
              <option value="">All statuses</option><option>Open</option><option>In Progress</option><option>Resolved</option>
            </select>
            <select className="filter-select" value={filters.severity} onChange={(event) => setFilters((current) => ({ ...current, severity: event.target.value }))}>
              <option value="">All severities</option><option>Low</option><option>Medium</option><option>High</option><option>Critical</option>
            </select>
            <select className="filter-select" value={filters.serviceName} onChange={(event) => setFilters((current) => ({ ...current, serviceName: event.target.value }))}>
              <option value="">All services</option>{services.map((service) => <option key={service.service_name}>{service.service_name}</option>)}
            </select>
          </div>
          <div className="stat-card">
            <span className="stat-label">Seven-day Incident Trend</span>
            <div className="mini-chart">
              {incidentsPerDay.map((day) => <div key={day.day} className="mini-bar" style={{ height: `${Math.max(8, (day.count / maxDailyCount) * 100)}%` }} title={`${day.day}: ${day.count}`} />)}
            </div>
          </div>
        </section>

        <section className="table-card">
          <div className="table-header"><div><h2 className="table-title">Incident Queue</h2><p className="table-subtitle">Message, service, recovery decision and resolution</p></div><span className="table-subtitle">{incidents.length} records</span></div>
          <div className="table-responsive">
            <table><thead><tr><th>ID</th><th>Message</th><th>Service / Node</th><th>Severity</th><th>Status</th><th>Automation</th><th>Created</th><th>Actions</th></tr></thead>
              <tbody>{incidents.map((incident) => (
                <tr key={incident.id}>
                  <td>{incident.id}</td><td>{incident.message_id || 'Manual'}<small className="cell-detail">{incident.description}</small></td><td>{incident.service_name || '—'}<small className="cell-detail">{incident.server_name}</small></td>
                  <td><span className={severityClass(incident.severity)}>{incident.severity}</span></td><td><span className={statusClass(incident.status)}>{incident.status}</span></td><td>{incident.automation_status || 'Not evaluated'}</td><td>{formatDateTime(incident.created_at)}</td>
                  <td className="table-actions">{incident.status !== 'Resolved' && <button onClick={() => updateStatus(incident.id, 'Resolved')}>Resolve</button>}{incident.status === 'Resolved' && <button onClick={() => updateStatus(incident.id, 'Open')}>Reopen</button>}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </section>

        <section className="grid grid-2 operations-grid">
          <div className="table-card compact-table">
            <div className="table-header"><div><h2 className="table-title">Automation Audit Trail</h2><p className="table-subtitle">Policy decisions and outcomes</p></div></div>
            <div className="table-responsive"><table><thead><tr><th>Action</th><th>Service</th><th>Outcome</th><th>Policy</th></tr></thead><tbody>{actions.map((action) => <tr key={action.id}><td>{action.action_type}</td><td>{action.service_name}</td><td>{action.outcome}</td><td>{action.policy_name}</td></tr>)}</tbody></table></div>
          </div>
          <div className="table-card compact-table">
            <div className="table-header"><div><h2 className="table-title">Disaster-Recovery Validation</h2><p className="table-subtitle">Measured RTO/RPO and failback</p></div></div>
            <div className="table-responsive"><table><thead><tr><th>Service</th><th>Recovery node</th><th>RTO</th><th>RPO</th><th>Result</th></tr></thead><tbody>{drExercises.map((exercise) => <tr key={exercise.id}><td>{exercise.service_name}</td><td>{exercise.recovery_node}</td><td>{exercise.achieved_rto_seconds}s / {exercise.rto_target_seconds}s</td><td>{exercise.achieved_rpo_seconds}s / {exercise.rpo_target_seconds}s</td><td>{exercise.validation_status}</td></tr>)}</tbody></table></div>
          </div>
        </section>
      </div>
    </main>
  );
}

export default App;
