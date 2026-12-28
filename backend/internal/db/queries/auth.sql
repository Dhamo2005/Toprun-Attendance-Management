-- name: LookupUserForLogin :one
SELECT
    id,
    username,
    password_hash,
    pin_hash,
    role,
    employee_id,
    totp_secret_enc,
    totp_enabled,
    failed_attempts,
    locked_until,
    is_active
FROM auth_lookup_user($1);

-- name: RecordFailedLogin :exec
UPDATE users
SET
    failed_attempts = failed_attempts + 1,
    locked_until = CASE
        WHEN failed_attempts + 1 >= 5 THEN now() + make_interval(mins => LEAST(30, POWER(2, failed_attempts - 4)::INT))
        ELSE locked_until
    END,
    updated_at = now()
WHERE id = $1;

-- name: ResetFailedLogin :exec
UPDATE users
SET failed_attempts = 0, locked_until = NULL, updated_at = now()
WHERE id = $1;
