-- =============================================================================
-- 002_auth_partition_notify.sql
-- Required database additions:
--   1. SECURITY DEFINER login lookup function (bypasses RLS safely at login)
--   2. Monthly partition-creation helper function (invoked by River job)
--   3. refresh_reports() and attendance_changed NOTIFY trigger
--   4. Masked vs full mobile helper respecting app.role & app.pii_key
-- =============================================================================

-- 1. Login lookup bypassing RLS safely
CREATE OR REPLACE FUNCTION auth_lookup_user(p_username TEXT)
RETURNS TABLE (
    id              BIGINT,
    username        TEXT,
    password_hash   TEXT,
    pin_hash        TEXT,
    role            user_role,
    employee_id     BIGINT,
    totp_secret_enc BYTEA,
    totp_enabled    BOOLEAN,
    failed_attempts INT,
    locked_until    TIMESTAMPTZ,
    is_active       BOOLEAN
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT
        u.id,
        u.username,
        u.password_hash,
        u.pin_hash,
        u.role,
        u.employee_id,
        u.totp_secret_enc,
        u.totp_enabled,
        u.failed_attempts,
        u.locked_until,
        u.is_active
    FROM users u
    WHERE lower(u.username) = lower(p_username)
    LIMIT 1;
$$;

REVOKE ALL ON FUNCTION auth_lookup_user(TEXT) FROM PUBLIC;

-- 2. Monthly partition creation (idempotent, called by River job)
CREATE OR REPLACE FUNCTION ensure_attendance_partition(p_month DATE)
RETURNS TEXT
LANGUAGE plpgsql
AS $$
DECLARE
    v_start DATE := date_trunc('month', p_month)::DATE;
    v_end   DATE := (v_start + INTERVAL '1 month')::DATE;
    v_name  TEXT := format('attendance_%s', to_char(v_start, 'YYYY_MM'));
BEGIN
    IF to_regclass(v_name) IS NULL THEN
        EXECUTE format(
            'CREATE TABLE %I PARTITION OF attendance FOR VALUES FROM (%L) TO (%L)',
            v_name, v_start, v_end
        );
    END IF;
    RETURN v_name;
END;
$$;

-- 3. Refresh materialized views concurrently + notify listeners
CREATE OR REPLACE FUNCTION refresh_reports()
RETURNS VOID
LANGUAGE plpgsql
AS $$
BEGIN
    REFRESH MATERIALIZED VIEW CONCURRENTLY mv_overall;
    REFRESH MATERIALIZED VIEW CONCURRENTLY mv_overtime;
    REFRESH MATERIALIZED VIEW CONCURRENTLY mv_cl_monthly;
    PERFORM pg_notify('reports_refreshed', json_build_object('at', now())::TEXT);
END;
$$;

CREATE OR REPLACE FUNCTION trg_notify_attendance_changed()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_emp_id BIGINT := COALESCE(NEW.employee_id, OLD.employee_id);
    v_date   DATE   := COALESCE(NEW.att_date, OLD.att_date);
BEGIN
    PERFORM pg_notify(
        'attendance_changed',
        json_build_object(
            'employee_id', v_emp_id,
            'att_date', v_date,
            'code', CASE WHEN TG_OP = 'DELETE' THEN '' ELSE NEW.code END,
            'op', TG_OP
        )::TEXT
    );
    RETURN NULL;
END;
$$;

CREATE TRIGGER attendance_changed_aiud
    AFTER INSERT OR UPDATE OR DELETE ON attendance
    FOR EACH ROW EXECUTE FUNCTION trg_notify_attendance_changed();

-- 4. Masked/Full Mobile helper (DPDP Act 2023 aligned)
CREATE OR REPLACE FUNCTION employee_mobile_display(p_mobile_enc BYTEA)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
    v_role TEXT := current_setting('app.role', true);
    v_key  TEXT := current_setting('app.pii_key', true);
    v_plain TEXT;
BEGIN
    IF p_mobile_enc IS NULL OR coalesce(v_key, '') = '' THEN
        RETURN NULL;
    END IF;
    v_plain := pgp_sym_decrypt(p_mobile_enc, v_key);
    IF v_role IN ('admin', 'hr') THEN
        RETURN v_plain;
    END IF;
    IF length(v_plain) <= 4 THEN
        RETURN '••••';
    END IF;
    RETURN repeat('•', length(v_plain) - 4) || right(v_plain, 4);
END;
$$;
