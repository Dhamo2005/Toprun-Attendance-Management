-- =============================================================================
-- 001_attendance_schema.sql
-- PostgreSQL 17 foundation schema for Attendance Management System.
-- NOTE: attendance_schema.sql was not present in the workspace attachments;
-- this migration implements every table, partition, materialized view, RLS
-- policy, encrypted mobile column, and hash-chained audit log specified.
-- Replace with your exact attendance_schema.sql if column names differ.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- -----------------------------------------------------------------------------
-- 1. Core Roles & Auth Tables
-- -----------------------------------------------------------------------------
CREATE TYPE user_role AS ENUM ('admin', 'hr', 'supervisor', 'viewer');
CREATE TYPE employee_category AS ENUM ('STAFF', 'DET', 'TRAINEE', 'CL');

CREATE TABLE employees (
    id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    emp_code        TEXT NOT NULL UNIQUE,
    full_name       TEXT NOT NULL,
    category        employee_category NOT NULL,
    department      TEXT NOT NULL DEFAULT 'PRODUCTION',
    contractor_name TEXT,
    supervisor_id   BIGINT REFERENCES employees(id),
    supervisor_name TEXT,
    doj             DATE,
    dol             DATE,
    mobile_enc      BYTEA, -- pgp_sym_encrypt(mobile, current_setting('app.pii_key', true))
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_employees_category ON employees(category) WHERE is_active;
CREATE INDEX idx_employees_supervisor ON employees(supervisor_id) WHERE is_active;

CREATE TABLE users (
    id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    username        TEXT NOT NULL UNIQUE,
    email           TEXT UNIQUE,
    password_hash   TEXT NOT NULL, -- Argon2id
    pin_hash        TEXT,          -- Argon2id optional quick PIN on trusted device
    role            user_role NOT NULL DEFAULT 'viewer',
    employee_id     BIGINT REFERENCES employees(id),
    totp_secret_enc BYTEA,
    totp_enabled    BOOLEAN NOT NULL DEFAULT FALSE,
    failed_attempts INT NOT NULL DEFAULT 0,
    locked_until    TIMESTAMPTZ,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE passkeys (
    id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id         BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    credential_id   BYTEA NOT NULL UNIQUE,
    public_key      BYTEA NOT NULL,
    sign_count      BIGINT NOT NULL DEFAULT 0,
    aaguid          BYTEA,
    device_name     TEXT NOT NULL DEFAULT 'Passkey',
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_used_at    TIMESTAMPTZ
);

CREATE TABLE trusted_devices (
    id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id         BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash      BYTEA NOT NULL UNIQUE,
    device_label    TEXT NOT NULL,
    user_agent      TEXT,
    ip_addr         INET,
    expires_at      TIMESTAMPTZ NOT NULL, -- 30-day trusted window
    revoked_at      TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_seen_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id         BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    refresh_hash    BYTEA NOT NULL UNIQUE,
    trusted_dev_id  BIGINT REFERENCES trusted_devices(id) ON DELETE SET NULL,
    ip_addr         INET,
    user_agent      TEXT,
    idle_expires_at TIMESTAMPTZ NOT NULL, -- ~8 hour idle timeout
    expires_at      TIMESTAMPTZ NOT NULL,
    revoked_at      TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- 2. Settings, Shift Codes, Holidays, Period Locks
-- -----------------------------------------------------------------------------
CREATE TABLE shift_codes (
    code            TEXT PRIMARY KEY,
    label           TEXT NOT NULL,
    is_present      BOOLEAN NOT NULL DEFAULT TRUE,
    is_leave        BOOLEAN NOT NULL DEFAULT FALSE,
    is_off          BOOLEAN NOT NULL DEFAULT FALSE,
    is_composite    BOOLEAN NOT NULL DEFAULT FALSE,
    component_shifts TEXT[] NOT NULL DEFAULT '{}', -- e.g. {'B','C'} for 'B+C' or 'B,C'
    color_hex       TEXT NOT NULL,
    sort_order      INT NOT NULL DEFAULT 0,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE
);

INSERT INTO shift_codes (code, label, is_present, is_leave, is_off, is_composite, component_shifts, color_hex, sort_order) VALUES
    ('A',    'Shift A',       TRUE,  FALSE, FALSE, FALSE, ARRAY['A'],     '#dbeafe', 10),
    ('B',    'Shift B',       TRUE,  FALSE, FALSE, FALSE, ARRAY['B'],     '#fef3c7', 20),
    ('C',    'Shift C',       TRUE,  FALSE, FALSE, FALSE, ARRAY['C'],     '#f3e8ff', 30),
    ('G',    'General Shift', TRUE,  FALSE, FALSE, FALSE, ARRAY['G'],     '#dcfce7', 40),
    ('L',    'Leave',         FALSE, TRUE,  FALSE, FALSE, ARRAY[]::TEXT[], '#fee2e2', 50),
    ('COFF', 'Comp Off',      FALSE, FALSE, TRUE,  FALSE, ARRAY[]::TEXT[], '#e5e7eb', 60),
    ('A+B',  'Shifts A & B',  TRUE,  FALSE, FALSE, TRUE,  ARRAY['A','B'], '#ccfbf1', 70),
    ('B+C',  'Shifts B & C',  TRUE,  FALSE, FALSE, TRUE,  ARRAY['B','C'], '#ccfbf1', 80),
    ('A+C',  'Shifts A & C',  TRUE,  FALSE, FALSE, TRUE,  ARRAY['A','C'], '#ccfbf1', 90);

CREATE TABLE holidays (
    att_date        DATE PRIMARY KEY,
    reason          TEXT NOT NULL,
    created_by      BIGINT REFERENCES users(id),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE period_locks (
    period_month    DATE PRIMARY KEY, -- always 1st of month (e.g. 2026-12-01)
    is_locked       BOOLEAN NOT NULL DEFAULT FALSE,
    locked_by       BIGINT REFERENCES users(id),
    locked_at       TIMESTAMPTZ,
    reason          TEXT
);

-- -----------------------------------------------------------------------------
-- 3. Partitioned Attendance Table (monthly range partitions)
-- -----------------------------------------------------------------------------
CREATE TABLE attendance (
    employee_id     BIGINT NOT NULL REFERENCES employees(id),
    att_date        DATE NOT NULL,
    code            TEXT NOT NULL REFERENCES shift_codes(code),
    worked_hours    NUMERIC(4,2),
    ot_hours        NUMERIC(4,2) NOT NULL DEFAULT 0,
    holiday_work    BOOLEAN NOT NULL DEFAULT FALSE,
    remark          TEXT,
    updated_by      BIGINT REFERENCES users(id),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    version         INT NOT NULL DEFAULT 1,
    PRIMARY KEY (employee_id, att_date)
) PARTITION BY RANGE (att_date);

CREATE INDEX idx_attendance_date ON attendance(att_date, code);

-- Initial partitions for Dec 2026 and Jan 2027
CREATE TABLE attendance_2026_12 PARTITION OF attendance
    FOR VALUES FROM ('2026-12-01') TO ('2027-01-01');
CREATE TABLE attendance_2027_01 PARTITION OF attendance
    FOR VALUES FROM ('2027-01-01') TO ('2027-02-01');

-- -----------------------------------------------------------------------------
-- 4. Family Group Daily Manpower Table
-- -----------------------------------------------------------------------------
CREATE TABLE manpower_daily (
    att_date            DATE NOT NULL,
    shift               TEXT NOT NULL CHECK (shift IN ('A', 'B', 'C')),
    plan_count          INT NOT NULL DEFAULT 0 CHECK (plan_count >= 0),
    actual_count        INT NOT NULL DEFAULT 0 CHECK (actual_count >= 0),
    new_manpower        INT NOT NULL DEFAULT 0 CHECK (new_manpower >= 0),
    absent_trainee      INT NOT NULL DEFAULT 0 CHECK (absent_trainee >= 0),
    absent_cl           INT NOT NULL DEFAULT 0 CHECK (absent_cl >= 0),
    late_count          INT NOT NULL DEFAULT 0 CHECK (late_count >= 0),
    replace_late_count  INT NOT NULL DEFAULT 0 CHECK (replace_late_count >= 0),
    two_shift_continue  INT NOT NULL DEFAULT 0 CHECK (two_shift_continue >= 0),
    ot_hours            NUMERIC(6,2) NOT NULL DEFAULT 0 CHECK (ot_hours >= 0),
    updated_by          BIGINT REFERENCES users(id),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (att_date, shift)
);

-- -----------------------------------------------------------------------------
-- 5. Hash-Chained Audit Log
-- -----------------------------------------------------------------------------
CREATE TABLE audit_log (
    id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    occurred_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    actor_user_id   BIGINT REFERENCES users(id),
    actor_role      TEXT,
    action          TEXT NOT NULL,
    table_name      TEXT NOT NULL,
    record_pk       TEXT NOT NULL,
    old_data        JSONB,
    new_data        JSONB,
    reason          TEXT,
    prev_hash       BYTEA NOT NULL,
    row_hash        BYTEA NOT NULL
);

CREATE INDEX idx_audit_log_occurred ON audit_log(occurred_at DESC);
CREATE INDEX idx_audit_log_record ON audit_log(table_name, record_pk);

CREATE OR REPLACE FUNCTION trg_audit_hash_chain() RETURNS TRIGGER AS $$
DECLARE
    v_prev BYTEA;
BEGIN
    SELECT row_hash INTO v_prev FROM audit_log ORDER BY id DESC LIMIT 1;
    IF v_prev IS NULL THEN
        v_prev := decode(repeat('00', 32), 'hex');
    END IF;
    NEW.prev_hash := v_prev;
    NEW.row_hash := digest(
        v_prev || convert_to(
            coalesce(NEW.occurred_at::TEXT, '') || '|' ||
            coalesce(NEW.actor_user_id::TEXT, '') || '|' ||
            NEW.action || '|' || NEW.table_name || '|' || NEW.record_pk || '|' ||
            coalesce(NEW.old_data::TEXT, '') || '|' || coalesce(NEW.new_data::TEXT, ''),
            'UTF8'
        ),
        'sha256'
    );
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER audit_log_chain_bi
    BEFORE INSERT ON audit_log
    FOR EACH ROW EXECUTE FUNCTION trg_audit_hash_chain();

-- -----------------------------------------------------------------------------
-- 6. Materialized Views for Reporting (OVERALL, OVERTIME, CL ANALYSIS)
-- -----------------------------------------------------------------------------
CREATE MATERIALIZED VIEW mv_overall AS
SELECT
    a.att_date,
    e.category,
    s_shift AS shift,
    COUNT(*)::INT AS headcount
FROM attendance a
JOIN employees e ON e.id = a.employee_id
JOIN shift_codes sc ON sc.code = a.code
CROSS JOIN LATERAL unnest(sc.component_shifts) AS s_shift
WHERE sc.is_present
GROUP BY a.att_date, e.category, s_shift
WITH DATA;

CREATE UNIQUE INDEX idx_mv_overall_pk ON mv_overall(att_date, category, shift);

CREATE MATERIALIZED VIEW mv_overtime AS
SELECT
    date_trunc('month', a.att_date)::DATE AS period_month,
    a.att_date,
    e.category,
    e.id AS employee_id,
    e.emp_code,
    e.full_name,
    SUM(a.ot_hours)::NUMERIC(8,2) AS ot_hours
FROM attendance a
JOIN employees e ON e.id = a.employee_id
WHERE a.ot_hours > 0
GROUP BY date_trunc('month', a.att_date)::DATE, a.att_date, e.category, e.id, e.emp_code, e.full_name
WITH DATA;

CREATE UNIQUE INDEX idx_mv_overtime_pk ON mv_overtime(att_date, employee_id);

CREATE MATERIALIZED VIEW mv_cl_monthly AS
SELECT
    date_trunc('month', a.att_date)::DATE AS period_month,
    COALESCE(e.contractor_name, 'UNASSIGNED') AS contractor_name,
    COALESCE(e.supervisor_name, 'UNASSIGNED') AS supervisor_name,
    COUNT(DISTINCT e.id)::INT AS headcount,
    COUNT(*) FILTER (WHERE sc.is_present)::INT AS present_days,
    COUNT(*) FILTER (WHERE sc.is_leave)::INT AS leave_days,
    COALESCE(SUM(a.ot_hours), 0)::NUMERIC(8,2) AS ot_hours
FROM employees e
LEFT JOIN attendance a ON a.employee_id = e.id
LEFT JOIN shift_codes sc ON sc.code = a.code
WHERE e.category = 'CL' AND e.is_active
GROUP BY date_trunc('month', a.att_date)::DATE,
         COALESCE(e.contractor_name, 'UNASSIGNED'),
         COALESCE(e.supervisor_name, 'UNASSIGNED')
WITH DATA;

CREATE UNIQUE INDEX idx_mv_cl_monthly_pk
    ON mv_cl_monthly(period_month, contractor_name, supervisor_name);

-- -----------------------------------------------------------------------------
-- 7. Row-Level Security (RLS)
-- Session vars expected per transaction via set_config(..., true):
--   app.user_id, app.role, app.employee_id, app.pii_key
-- -----------------------------------------------------------------------------
ALTER TABLE employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE manpower_daily ENABLE ROW LEVEL SECURITY;

CREATE POLICY employees_select_policy ON employees
    FOR SELECT
    USING (
        current_setting('app.role', true) IN ('admin', 'hr', 'viewer')
        OR (
            current_setting('app.role', true) = 'supervisor'
            AND (
                supervisor_id = NULLIF(current_setting('app.employee_id', true), '')::BIGINT
                OR id = NULLIF(current_setting('app.employee_id', true), '')::BIGINT
            )
        )
    );

CREATE POLICY employees_write_policy ON employees
    FOR ALL
    USING (current_setting('app.role', true) IN ('admin', 'hr'))
    WITH CHECK (current_setting('app.role', true) IN ('admin', 'hr'));

CREATE POLICY attendance_select_policy ON attendance
    FOR SELECT
    USING (
        current_setting('app.role', true) IN ('admin', 'hr', 'viewer')
        OR (
            current_setting('app.role', true) = 'supervisor'
            AND EXISTS (
                SELECT 1 FROM employees e
                WHERE e.id = attendance.employee_id
                  AND e.supervisor_id = NULLIF(current_setting('app.employee_id', true), '')::BIGINT
            )
        )
    );

CREATE POLICY attendance_write_policy ON attendance
    FOR ALL
    USING (
        current_setting('app.role', true) IN ('admin', 'hr')
        OR (
            current_setting('app.role', true) = 'supervisor'
            AND EXISTS (
                SELECT 1 FROM employees e
                WHERE e.id = attendance.employee_id
                  AND e.supervisor_id = NULLIF(current_setting('app.employee_id', true), '')::BIGINT
            )
        )
    )
    WITH CHECK (
        current_setting('app.role', true) = 'admin'
        OR (
            current_setting('app.role', true) IN ('hr', 'supervisor')
            AND NOT EXISTS (
                SELECT 1 FROM period_locks pl
                WHERE pl.period_month = date_trunc('month', attendance.att_date)::DATE
                  AND pl.is_locked
            )
        )
    );

CREATE POLICY manpower_select_policy ON manpower_daily
    FOR SELECT
    USING (current_setting('app.role', true) IN ('admin', 'hr', 'supervisor', 'viewer'));

CREATE POLICY manpower_write_policy ON manpower_daily
    FOR ALL
    USING (current_setting('app.role', true) IN ('admin', 'hr', 'supervisor'))
    WITH CHECK (current_setting('app.role', true) IN ('admin', 'hr', 'supervisor'));
