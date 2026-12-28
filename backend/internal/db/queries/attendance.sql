-- name: EnsureAttendancePartition :one
SELECT ensure_attendance_partition($1::DATE);

-- name: RefreshReports :exec
SELECT refresh_reports();

-- name: ListShiftCodes :many
SELECT code, label, is_present, is_leave, is_off, is_composite, component_shifts, color_hex, sort_order
FROM shift_codes
WHERE is_active = TRUE
ORDER BY sort_order ASC;

-- name: ListHolidaysByMonth :many
SELECT att_date, reason
FROM holidays
WHERE att_date >= $1::DATE AND att_date < ($1::DATE + INTERVAL '1 month')::DATE
ORDER BY att_date ASC;
