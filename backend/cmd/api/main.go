package main

import (
	"context"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"attendance-sys/internal/db"
	"attendance-sys/internal/jobs"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/labstack/echo/v4"
	"github.com/labstack/echo/v4/middleware"
	"github.com/riverqueue/river"
	"github.com/riverqueue/river/riverdriver/riverpgxv5"
)

func main() {
	logger := slog.New(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo}))
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	dsn := os.Getenv("DATABASE_URL")
	if dsn == "" {
		logger.Error("DATABASE_URL is required")
		os.Exit(1)
	}

	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		logger.Error("parse database config", "err", err)
		os.Exit(1)
	}
	cfg.MaxConns = 20
	cfg.MinConns = 2

	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		logger.Error("connect postgres", "err", err)
		os.Exit(1)
	}
	defer pool.Close()

	// River job workers (partition management + debounced report refresh)
	workers := river.NewWorkers()
	river.AddWorker(workers, &jobs.EnsurePartitionWorker{Pool: pool})
	river.AddWorker(workers, &jobs.RefreshReportsWorker{Pool: pool})

	riverClient, err := river.NewClient(riverpgxv5.New(pool), &river.Config{
		Queues: map[string]river.QueueConfig{
			river.QueueDefault: {MaxWorkers: 2},
		},
		Workers: workers,
		PeriodicJobs: []*river.PeriodicJob{
			river.NewPeriodicJob(
				river.PeriodicInterval(24*time.Hour),
				func() (river.JobArgs, *river.InsertOpts) {
					return jobs.EnsurePartitionArgs{}, nil
				},
				&river.PeriodicJobOpts{RunOnStart: true},
			),
		},
	})
	if err != nil {
		logger.Error("init river client", "err", err)
		os.Exit(1)
	}
	if err := riverClient.Start(ctx); err != nil {
		logger.Error("start river", "err", err)
		os.Exit(1)
	}
	defer func() { _ = riverClient.Stop(context.Background()) }()

	// Listen for Postgres attendance_changed notifications -> debounced refresh
	go listenAttendanceChanges(ctx, dsn, riverClient, logger)

	e := echo.New()
	e.HideBanner = true
	e.Use(middleware.Recover())
	e.Use(middleware.RequestID())
	e.Use(middleware.Secure())

	e.GET("/api/health", func(c echo.Context) error {
		if err := pool.Ping(c.Request().Context()); err != nil {
			return c.JSON(http.StatusServiceUnavailable, map[string]string{"status": "unhealthy"})
		}
		return c.JSON(http.StatusOK, map[string]string{"status": "ok"})
	})

	// Placeholder authenticated group demonstrating RLS context wiring
	api := e.Group("/api/v1")
	api.GET("/me", func(c echo.Context) error {
		// Step 2 replaces this stub with verified session middleware
		ac := db.AuthContext{UserID: 0, Role: "viewer", PIIKey: os.Getenv("PII_KEY")}
		var role string
		err := db.WithRLSTx(c.Request().Context(), pool, ac, func(tx pgx.Tx) error {
			return tx.QueryRow(c.Request().Context(), `SELECT current_setting('app.role', true)`).Scan(&role)
		})
		if err != nil {
			return c.JSON(http.StatusInternalServerError, map[string]string{"error": "database context error"})
		}
		return c.JSON(http.StatusOK, map[string]string{"role": role})
	})

	addr := os.Getenv("LISTEN_ADDR")
	if addr == "" {
		addr = "127.0.0.1:8080"
	}

	go func() {
		<-ctx.Done()
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = e.Shutdown(shutdownCtx)
	}()

	if err := e.Start(addr); err != nil && err != http.ErrServerClosed {
		logger.Error("echo server failed", "err", err)
		os.Exit(1)
	}
}

func listenAttendanceChanges(ctx context.Context, dsn string, rc *river.Client[pgx.Tx], logger *slog.Logger) {
	for {
		if ctx.Err() != nil {
			return
		}
		conn, err := pgx.Connect(ctx, dsn)
		if err != nil {
			logger.Warn("listen connect failed; retrying", "err", err)
			time.Sleep(3 * time.Second)
			continue
		}
		if _, err := conn.Exec(ctx, "LISTEN attendance_changed"); err != nil {
			_ = conn.Close(ctx)
			time.Sleep(3 * time.Second)
			continue
		}
		for {
			_, err := conn.WaitForNotification(ctx)
			if err != nil {
				_ = conn.Close(ctx)
				break
			}
			if err := jobs.EnqueueDebouncedRefresh(ctx, rc); err != nil {
				logger.Warn("enqueue refresh_reports failed", "err", err)
			}
		}
	}
}
