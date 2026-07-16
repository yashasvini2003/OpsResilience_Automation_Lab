import Database from 'better-sqlite3';

const DEFAULT_SERVICES = [
  {
    serviceName: 'payments-mq',
    primaryNode: 'tor-z01',
    standbyNode: 'lon-z02'
  },
  {
    serviceName: 'batch-scheduler',
    primaryNode: 'tor-z03',
    standbyNode: 'lon-z04'
  },
  {
    serviceName: 'system-alerting',
    primaryNode: 'tor-z05',
    standbyNode: 'lon-z06'
  }
];

function ensureColumn(db, tableName, columnName, definition) {
  const columns = db.prepare(`PRAGMA table_info(${tableName})`).all();
  if (!columns.some((column) => column.name === columnName)) {
    db.exec(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${definition}`);
  }
}

export function initializeSchema(db) {
  db.pragma('foreign_keys = ON');
  db.pragma('journal_mode = WAL');

  db.exec(`
    CREATE TABLE IF NOT EXISTS incidents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      server_name TEXT NOT NULL,
      severity TEXT NOT NULL,
      status TEXT NOT NULL,
      description TEXT,
      created_at TEXT NOT NULL,
      resolved_at TEXT,
      change_suggested INTEGER DEFAULT 0,
      message_id TEXT,
      service_name TEXT,
      automation_status TEXT DEFAULT 'Not evaluated'
    );

    CREATE TABLE IF NOT EXISTS changes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      incident_id INTEGER NOT NULL,
      summary TEXT NOT NULL,
      created_at TEXT NOT NULL,
      status TEXT NOT NULL,
      FOREIGN KEY (incident_id) REFERENCES incidents(id)
    );

    CREATE TABLE IF NOT EXISTS monitored_services (
      service_name TEXT PRIMARY KEY,
      primary_node TEXT NOT NULL,
      standby_node TEXT NOT NULL,
      active_node TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Healthy',
      last_heartbeat TEXT NOT NULL,
      last_recovery_at TEXT,
      recovery_count INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS operational_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      message_id TEXT NOT NULL,
      service_name TEXT NOT NULL,
      source_node TEXT NOT NULL,
      severity TEXT NOT NULL,
      raw_message TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (service_name) REFERENCES monitored_services(service_name)
    );

    CREATE TABLE IF NOT EXISTS automation_actions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      incident_id INTEGER,
      service_name TEXT NOT NULL,
      action_type TEXT NOT NULL,
      policy_name TEXT NOT NULL,
      outcome TEXT NOT NULL,
      started_at TEXT NOT NULL,
      completed_at TEXT NOT NULL,
      duration_ms INTEGER NOT NULL,
      details TEXT,
      FOREIGN KEY (incident_id) REFERENCES incidents(id),
      FOREIGN KEY (service_name) REFERENCES monitored_services(service_name)
    );

    CREATE TABLE IF NOT EXISTS dr_exercises (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      service_name TEXT NOT NULL,
      primary_node TEXT NOT NULL,
      recovery_node TEXT NOT NULL,
      started_at TEXT NOT NULL,
      completed_at TEXT NOT NULL,
      rto_target_seconds REAL NOT NULL,
      achieved_rto_seconds REAL NOT NULL,
      rpo_target_seconds REAL NOT NULL,
      achieved_rpo_seconds REAL NOT NULL,
      validation_status TEXT NOT NULL,
      failback_status TEXT NOT NULL,
      notes TEXT,
      FOREIGN KEY (service_name) REFERENCES monitored_services(service_name)
    );
  `);

  // Keep older local databases compatible with the expanded schema.
  ensureColumn(db, 'incidents', 'message_id', 'TEXT');
  ensureColumn(db, 'incidents', 'service_name', 'TEXT');
  ensureColumn(db, 'incidents', 'automation_status', "TEXT DEFAULT 'Not evaluated'");

  const insertService = db.prepare(`
    INSERT OR IGNORE INTO monitored_services
      (service_name, primary_node, standby_node, active_node, status, last_heartbeat)
    VALUES
      (@serviceName, @primaryNode, @standbyNode, @primaryNode, 'Healthy', @now)
  `);

  const now = new Date().toISOString();
  const seedServices = db.transaction(() => {
    DEFAULT_SERVICES.forEach((service) => insertService.run({ ...service, now }));
  });
  seedServices();

  return db;
}

export function createDatabase(filename = 'incident_db.sqlite') {
  return initializeSchema(new Database(filename));
}

const db = createDatabase();

export default db;
