package jobs

import (
	"context"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/riverqueue/river"
)

// EnsurePartitionArgs schedules creation of the attendance_YYYY_MM partition.
type EnsurePartitionArgs struct {
	TargetMonth string `json:"target_month"` // YYYY-MM-01
}

func (EnsurePartitionArgs) Kind() string { return "ensure_attendance_partition" }

type EnsurePartitionWorker struct {
	river.WorkerDefaults[EnsurePartitionArgs]
	Pool *pgxpool.Pool
}

func (w *EnsurePartitionWorker) Work(ctx context.Context, job *river.Job[EnsurePartitionArgs]) error {
	target := job.Args.TargetMonth
	if target == "" {
		nextMonth := time.Now().UTC().AddDate(0, 1, 0)
		target = time.Date(nextMonth.Year(), nextMonth.Month(), 1, 0, 0, 0, 0, time.UTC).Format("2006-01-02")
	}
	var partName string
	if err := w.Pool.QueryRow(ctx, `SELECT ensure_attendance_partition($1::DATE)`, target).Scan(&partName); err != nil {
		return fmt.Errorf("ensure partition %s: %w", target, err)
	}
	return nil
}

// RefreshReportsArgs triggers concurrent refresh of mv_overall, mv_overtime, mv_cl_monthly.
// Enqueued with a unique key + 2s schedule delay to debounce rapid cell edits.
type RefreshReportsArgs struct {
	Bucket string `json:"bucket"`
}

func (RefreshReportsArgs) Kind() string { return "refresh_reports" }

func (RefreshReportsArgs) InsertOpts() river.InsertOpts {
	return river.InsertOpts{
		UniqueOpts: river.UniqueOpts{
			ByArgs:   true,
			ByPeriod: 5 * time.Second,
		},
	}
}

type RefreshReportsWorker struct {
	river.WorkerDefaults[RefreshReportsArgs]
	Pool *pgxpool.Pool
}

func (w *RefreshReportsWorker) Work(ctx context.Context, _ *river.Job[RefreshReportsArgs]) error {
	_, err := w.Pool.Exec(ctx, `SELECT refresh_reports()`)
	return err
}

// EnqueueDebouncedRefresh inserts a debounced refresh_reports job inside or outside a tx.
func EnqueueDebouncedRefresh(ctx context.Context, client *river.Client[pgx.Tx]) error {
	_, err := client.Insert(ctx, RefreshReportsArgs{Bucket: "global"}, &river.InsertOpts{
		ScheduledAt: time.Now().UTC().Add(2 * time.Second),
	})
	return err
}
