package db

import (
	"context"
	"fmt"
	"strconv"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// AuthContext carries the verified session identity injected into every
// PostgreSQL transaction via set_config(..., is_local=true).
type AuthContext struct {
	UserID     int64
	Role       string
	EmployeeID *int64
	PIIKey     string
}

// WithRLSTx starts a transaction, applies app.user_id, app.role,
// app.employee_id, and app.pii_key locally to the transaction, and commits
// on a nil error.
func WithRLSTx(ctx context.Context, pool *pgxpool.Pool, ac AuthContext, fn func(tx pgx.Tx) error) error {
	tx, err := pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return fmt.Errorf("begin tx: %w", err)
	}
	defer func() {
		_ = tx.Rollback(ctx)
	}()

	empID := ""
	if ac.EmployeeID != nil {
		empID = strconv.FormatInt(*ac.EmployeeID, 10)
	}

	_, err = tx.Exec(ctx, `
		SELECT
			set_config('app.user_id',     $1, true),
			set_config('app.role',        $2, true),
			set_config('app.employee_id', $3, true),
			set_config('app.pii_key',     $4, true)
	`, strconv.FormatInt(ac.UserID, 10), ac.Role, empID, ac.PIIKey)
	if err != nil {
		return fmt.Errorf("apply rls context: %w", err)
	}

	if err := fn(tx); err != nil {
		return err
	}

	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit tx: %w", err)
	}
	return nil
}
