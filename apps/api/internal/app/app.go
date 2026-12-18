package app

import (
	"context"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/admin"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/ai"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/analytics"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/attention"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/audit"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/automations"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/billing"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/cadences"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/config"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/developments"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/financial"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/gamification"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/health"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/help"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/homenotices"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/httpserver"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/integrations"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/leads"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/marketing"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/me"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/meta"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/pipelines"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/portals"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/presence"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/properties"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/publicapi"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/publications"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/publicingress"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/realtime"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/roundrobin"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/schedule"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/settings"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/site"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/stageconfig"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/stagemovement"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/teams"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/telemetry"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/tenant"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/users"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/webhooks"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/whatsapp"
	authpkg "github.com/vimob-crm/vimob-crm/packages/auth"
	dbpkg "github.com/vimob-crm/vimob-crm/packages/db"
)

type App struct {
	handler              http.Handler
	db                   *dbpkg.Postgres
	auth                 *authpkg.Verifier
	realtime             *realtime.Hub
	cancelDurableWorkers context.CancelFunc
	durableWorkers       []workerExit
	logger               *slog.Logger
}

func New(ctx context.Context, cfg config.Config, logger *slog.Logger) (*App, error) {
	backgroundWorkers := newBackgroundWorkerStartup(cfg.BackgroundWorkersEnabled)
	if !cfg.BackgroundWorkersEnabled && logger != nil {
		logger.Info(
			"api background workers disabled",
			"config", "API_BACKGROUND_WORKERS_ENABLED",
		)
	}

	publicClientIPResolver, err := publicingress.NewClientIPResolver(
		cfg.HTTP.TrustedProxyCIDRs,
	)
	if err != nil {
		return nil, err
	}

	authVerifier, err := authpkg.NewVerifier(ctx, cfg.Auth)
	if err != nil {
		return nil, err
	}

	postgres, err := dbpkg.NewPostgres(ctx, cfg.Database)
	if err != nil {
		return nil, err
	}

	if cfg.WhatsApp.LiveBoundDeadBacklogBypassEnabled {
		if err := whatsapp.ValidateLiveBoundDeadBacklogBypassSchema(ctx, postgres); err != nil {
			postgres.Close()
			authVerifier.Close()
			return nil, err
		}
	}

	mux := http.NewServeMux()
	realtimeHub := realtime.NewDurableHub(realtime.NewPostgresStore(postgres), logger)
	// Every API replica serves realtime. Only event retention follows the worker gate.
	if err := realtimeHub.Start(ctx, cfg.BackgroundWorkersEnabled); err != nil {
		postgres.Close()
		authVerifier.Close()
		return nil, err
	}

	marketingMetaAssets, marketingAssetErr := marketing.ParseMetaAssetAllowlist(cfg.Marketing.MetaAssetAllowlist)
	marketingOrganizations := cfg.Marketing.EnabledOrganizations
	if marketingAssetErr != nil {
		logger.Warn("Meta Marketing disabled", "error", marketingAssetErr.Error())
		marketingOrganizations = nil
	}
	marketingHandler := marketing.NewHandler(marketing.NewService(marketing.Config{
		EnabledOrganizations: marketingOrganizations,
		AllowedOrigins:       append([]string{cfg.Email.AppURL}, cfg.Marketing.AllowedOrigins...),
		MetaAssets:           marketingMetaAssets,
		RequireMetaAssets:    cfg.Environment == "production",
		Meta: marketing.MetaConfig{
			AppID:         cfg.Marketing.MetaAppID,
			AppSecret:     cfg.Marketing.MetaAppSecret,
			LoginConfigID: cfg.Marketing.MetaLoginConfigID,
			GraphVersion:  cfg.Marketing.MetaGraphVersion,
			GraphBaseURL:  cfg.Meta.GraphBaseURL,
			CallbackURL:   cfg.Marketing.MetaCallbackURL,
		},
	}, marketing.NewPostgresStore(postgres.Pool(), marketingMetaAssets), marketingConnectionSyncer{
		service: meta.NewMarketingSyncService(postgres, meta.Config{
			AppSecret:    cfg.Marketing.MetaAppSecret,
			GraphVersion: cfg.Marketing.MetaGraphVersion,
			GraphBaseURL: cfg.Meta.GraphBaseURL,
		}, nil),
	}))

	var metaOAuthHandler *meta.OAuthHandler
	if strings.TrimSpace(cfg.Meta.AppID) != "" {
		metaOAuthHandler, err = meta.NewOAuthHandler(postgres, meta.OAuthConfig{
			AppID:          cfg.Meta.AppID,
			AppSecret:      cfg.Meta.AppSecret,
			LoginConfigID:  cfg.Meta.LoginConfigID,
			GraphVersion:   cfg.Meta.GraphVersion,
			CallbackURL:    cfg.Meta.OAuthCallbackURL,
			AllowedOrigins: meta.ParseOAuthAllowedOrigins(cfg.Email.AppURL, strings.Join(cfg.Meta.OAuthAllowedOrigins, ",")),
			GraphBaseURL:   cfg.Meta.GraphBaseURL,
		})
		if err != nil {
			realtimeHub.Close()
			postgres.Close()
			authVerifier.Close()
			return nil, err
		}
	}
	durableWorkerCtx, cancelDurableWorkers := context.WithCancel(ctx)
	billingReconciler := billing.NewReconciler(postgres, billing.Config{
		Enabled:         cfg.Asaas.ReconciliationEnabled,
		SplitWorkers:    cfg.Asaas.BillingSplitWorkers,
		BaseURL:         cfg.Asaas.APIURL,
		APIKey:          cfg.Asaas.APIKey,
		FunctionsURL:    cfg.Storage.ProjectURL,
		FunctionsAPIKey: cfg.Storage.APIKey,
		AppURL:          cfg.Email.AppURL,
		Interval:        cfg.Asaas.ReconciliationInterval,
		BatchSize:       cfg.Asaas.ReconciliationBatch,
		RequestTimeout:  cfg.Asaas.RequestTimeout,
	})
	var billingDone <-chan struct{}
	backgroundWorkers.Run(func() { billingDone = billingReconciler.Start(durableWorkerCtx, logger) })

	var notificationDispatchStats func() leads.NotificationDispatchStats
	var whatsappRuntimeStats func() map[string]any
	var publicationWorkerStats func() map[string]any
	workerLogger := logger
	if workerLogger == nil {
		workerLogger = slog.Default()
	}
	workerLogger = workerLogger.With("release", health.ReleaseSHA())
	var publicationDone, metaWebhookDone, metaFeedbackDone <-chan struct{}
	activeSessions := postgresActiveSessionChecker{database: postgres}
	streamSessions := newRealtimeSessionBatch(durableWorkerCtx, activeSessions.activeSessionBatch)
	healthHandler := health.NewHandler(postgres, cfg.Database.HealthTimeout).WithDatabaseReadOnly(cfg.Database.ForceReadOnly).WithRuntimeStats(
		func() map[string]any {
			runtime := map[string]any{
				"realtime":              realtimeHub.Stats(),
				"realtimeSessionBatch":  streamSessions.stats(),
				"billingReconciliation": billingReconciler.Stats(),
				"notificationDispatch": map[string]any{
					"backgroundWorkersEnabled": cfg.BackgroundWorkersEnabled,
					"workerEnabled":            cfg.Notifications.DispatchWorkerEnabled,
				},
				"whatsapp": map[string]any{
					"backgroundWorkersEnabled":          cfg.BackgroundWorkersEnabled,
					"webhookWorkerEnabled":              cfg.WhatsApp.WebhookWorkerEnabled,
					"outboxWorkerEnabled":               cfg.WhatsApp.OutboxWorkerEnabled,
					"mediaWorkerEnabled":                cfg.WhatsApp.MediaWorkerEnabled,
					"unlinkedRetentionWorkerEnabled":    cfg.WhatsApp.UnlinkedRetentionWorkerEnabled,
					"backlogRecoveryWorkerEnabled":      cfg.WhatsApp.BacklogRecoveryWorkerEnabled,
					"backlogRecoveryWindowUTC":          cfg.WhatsApp.BacklogRecoveryWindowUTC,
					"liveBoundDeadBacklogBypassEnabled": cfg.WhatsApp.LiveBoundDeadBacklogBypassEnabled,
					"mediaWorkerConcurrency":            cfg.WhatsApp.MediaWorkerConcurrency,
				},
			}
			if notificationDispatchStats != nil {
				runtime["notificationDispatch"].(map[string]any)["stats"] = notificationDispatchStats()
			}
			if whatsappRuntimeStats != nil {
				runtime["whatsapp"].(map[string]any)["stats"] = whatsappRuntimeStats()
			}
			if publicationWorkerStats != nil {
				runtime["propertyPublications"] = publicationWorkerStats()
			}
			return runtime
		},
	).WithDrainSignal(durableWorkerCtx.Done())
	helpHandler := help.NewHandler(help.NewRepository(postgres))
	realtimeHandler := realtime.NewHandler(realtimeHub).WithStreamSessionChecker(streamSessions)
	analyticsHandler := analytics.NewHandler(analytics.NewRepository(postgres))
	attentionRepository := attention.NewRepository(postgres)
	backgroundWorkers.Run(func() {
		attentionRepository.StartWorker(ctx, logger)
	})
	attentionHandler := attention.NewHandler(attentionRepository)
	homeNoticesHandler := homenotices.NewHandler(homenotices.NewRepository(postgres))
	gamificationRepository := gamification.NewRepository(postgres)
	backgroundWorkers.Run(func() {
		gamificationRepository.StartWorker(ctx, logger)
	})
	gamificationHandler := gamification.NewHandler(gamificationRepository)
	cadencesHandler := cadences.NewHandler(cadences.NewRepository(postgres))
	financialHandler := financial.NewHandler(financial.NewRepository(postgres, financial.StorageConfig{
		ProjectURL: cfg.Storage.ProjectURL,
		APIKey:     cfg.Storage.APIKey,
	}))
	adminHandler := admin.NewHandler(admin.NewRepository(postgres, admin.ExternalConfig{
		Environment:          cfg.Environment,
		ProjectURL:           cfg.Storage.ProjectURL,
		APIKey:               cfg.Storage.APIKey,
		ResendAPIKey:         cfg.Email.ResendAPIKey,
		FromEmail:            cfg.Email.FromEmail,
		ReplyTo:              cfg.Email.ReplyTo,
		SupportEmail:         cfg.Email.SupportEmail,
		AppURL:               cfg.Email.AppURL,
		EvolutionGoURL:       cfg.EvolutionGo.APIURL,
		EvolutionGoAPIKey:    cfg.EvolutionGo.APIKey,
		AsaasURL:             cfg.Asaas.APIURL,
		AsaasAPIKey:          cfg.Asaas.APIKey,
		SignupRecoverySecret: cfg.Email.SignupRecoverySecret,
	}), realtimeHub).WithPublicClientIPResolver(publicClientIPResolver)
	aiRepository := ai.NewRepository(postgres)
	aiService := ai.NewService(aiRepository, ai.Config{
		OpenAIAPIKey:  cfg.AI.OpenAIAPIKey,
		OpenAIBaseURL: cfg.AI.OpenAIBaseURL,
		DefaultModel:  cfg.AI.DefaultModel,
		RealtimeModel: cfg.AI.RealtimeModel,
		RealtimeVoice: cfg.AI.RealtimeVoice,
	})
	aiHandler := ai.NewHandler(aiRepository, aiService)
	meHandler := me.NewHandler(me.NewRepository(postgres))
	tenantRepository := tenant.NewRepository(postgres)
	auditHandler := audit.NewHandler(audit.NewRepository(postgres))
	leadsRepository := leads.NewRepository(postgres, gamificationRepository, leads.StorageConfig{
		ProjectURL: cfg.Storage.ProjectURL,
		APIKey:     cfg.Storage.APIKey,
		EvolutionGo: leads.EvolutionGoConfig{
			APIURL: cfg.EvolutionGo.APIURL,
			APIKey: cfg.EvolutionGo.APIKey,
		},
		Email: leads.EmailConfig{
			ResendAPIKey:   cfg.Email.ResendAPIKey,
			FromEmail:      cfg.Email.FromEmail,
			ReplyTo:        cfg.Email.ReplyTo,
			SupportEmail:   cfg.Email.SupportEmail,
			AppURL:         cfg.Email.AppURL,
			AuthProjectURL: cfg.Storage.ProjectURL,
		},
		Push: leads.PushConfig{
			VAPIDPublicKey:        cfg.Push.VAPIDPublicKey,
			VAPIDPrivateKey:       cfg.Push.VAPIDPrivateKey,
			VAPIDSubject:          cfg.Push.VAPIDSubject,
			FCMServerKey:          cfg.Push.FCMServerKey,
			FCMProjectID:          cfg.Push.FCMProjectID,
			FCMServiceAccountJSON: cfg.Push.FCMServiceAccountJSON,
			FCMServiceAccountFile: cfg.Push.FCMServiceAccountFile,
		},
	})
	notificationDispatchStats = leadsRepository.NotificationDispatchStats
	backgroundWorkers.Run(func() {
		leadsRepository.StartRedistributionWorker(ctx, logger, realtimeHub)
	})
	backgroundWorkers.Run(func() {
		if cfg.PoolCheckWorkerEnabled {
			leadsRepository.StartPoolCheckWorker(ctx, logger, cfg.PoolCheckWorkerInterval, cfg.PoolCheckWorkerSince)
		} else if logger != nil {
			logger.Info("lead pool check worker disabled", "config", "POOL_CHECK_WORKER_ENABLED")
		}
	})
	backgroundWorkers.Run(func() {
		if !startNotificationDispatchWorker(cfg.Notifications.DispatchWorkerEnabled, func() {
			leadsRepository.StartNotificationDispatchWorker(ctx, logger)
		}) && logger != nil {
			logger.Info(
				"notification dispatch worker disabled",
				"config", "NOTIFICATION_DISPATCH_WORKER_ENABLED",
			)
		}
	})
	leadsHandler := leads.NewHandler(leadsRepository, realtimeHub).WithDashboardCreativeMediaResolver(
		meta.NewDashboardCreativeMediaResolver(postgres, meta.Config{
			AppSecret: cfg.Meta.AppSecret, GraphVersion: cfg.Meta.GraphVersion, GraphBaseURL: cfg.Meta.GraphBaseURL,
		}),
	).WithMentionResolver(tenantRepository)
	pipelinesHandler := pipelines.NewHandler(pipelines.NewRepository(postgres))
	propertiesRepository := properties.NewRepository(postgres, properties.StorageConfig{
		ProjectURL: cfg.Storage.ProjectURL,
		APIKey:     cfg.Storage.APIKey,
	})
	backgroundWorkers.Run(func() {
		go propertiesRepository.StartAssetCleanupWorker(ctx, logger)
	})
	propertiesHandler := properties.NewHandler(propertiesRepository)
	publicationsRepository := publications.NewRepository(postgres, publications.Config{
		PublicBaseURL: cfg.Publications.PublicBaseURL,
		AppURL:        cfg.Email.AppURL,
		StorageURL:    cfg.Storage.ProjectURL,
		StorageAPIKey: cfg.Storage.APIKey,
		Worker: publications.WorkerConfig{
			Enabled:     cfg.Publications.WorkerEnabled && cfg.BackgroundWorkersEnabled,
			Interval:    cfg.Publications.WorkerInterval,
			BatchSize:   cfg.Publications.WorkerBatch,
			Lease:       cfg.Publications.WorkerLease,
			MaxAttempts: cfg.Publications.MaxAttempts,
		},
	})
	publicationWorkerStats = publicationsRepository.WorkerStats
	backgroundWorkers.Run(func() {
		publicationDone = publicationsRepository.StartWorker(durableWorkerCtx, workerLogger)
	})
	publicationsHandler := publications.NewHandler(publicationsRepository)
	developmentsRepository := developments.NewRepository(postgres)
	backgroundWorkers.Run(func() {
		developmentsRepository.StartReservationExpirationWorker(ctx, logger, developments.ReservationExpirationWorkerConfig{
			Enabled:   cfg.Developments.ReservationExpirationWorkerEnabled,
			Interval:  cfg.Developments.ReservationExpirationWorkerInterval,
			BatchSize: cfg.Developments.ReservationExpirationWorkerBatch,
		})
	})
	developmentsHandler := developments.NewHandler(developmentsRepository)
	roundRobinHandler := roundrobin.NewHandler(roundrobin.NewRepository(postgres), realtimeHub)
	scheduleHandler := schedule.NewHandler(schedule.NewRepository(postgres, gamificationRepository, cfg.GoogleCalendar.ImmediateDispatchEnabled), realtimeHub)
	stageInactivityRepository := stageconfig.NewRepository(postgres).WithStageInactivityRuntime(cfg.StageInactivityEnabled && cfg.BackgroundWorkersEnabled).
		// "Move after X days without interaction" rules reuse the board's
		// canonical move, run as the manager who saved the rule.
		WithStageInactivityMover(func(ctx context.Context, tx pgx.Tx, move stageconfig.StageInactivityMoveRequest) (string, error) {
			outcome, err := leadsRepository.MoveLeadForStageInactivity(ctx, tx, tenantRepository, leads.StageInactivityMove{
				OrganizationID: move.OrganizationID, ActorID: move.ActorID, LeadID: move.LeadID,
				FromStageID: move.FromStageID, ToStageID: move.ToStageID,
				AutomationID: move.AutomationID, EpisodeKey: move.EpisodeKey,
			})
			return string(outcome), err
		}).
		WithStageInactivityRedistributor(func(ctx context.Context, tx pgx.Tx, request stageconfig.StageInactivityRedistributionRequest) (string, time.Time, error) {
			return leadsRepository.RedistributeLeadForStageInactivity(ctx, tx, tenantRepository, leads.StageInactivityRedistribution(request))
		})
	stageConfigHandler := stageconfig.NewHandler(stageInactivityRepository)
	settingsHandler := settings.NewHandler(settings.NewRepository(postgres, settings.ExternalConfig{
		ProjectURL:          cfg.Storage.ProjectURL,
		APIKey:              cfg.Storage.APIKey,
		ResendAPIKey:        cfg.Email.ResendAPIKey,
		FromEmail:           cfg.Email.FromEmail,
		ReplyTo:             cfg.Email.ReplyTo,
		SupportEmail:        cfg.Email.SupportEmail,
		AppURL:              cfg.Email.AppURL,
		VAPIDPublicKey:      cfg.Push.VAPIDPublicKey,
		AsaasURL:            cfg.Asaas.APIURL,
		AsaasAPIKey:         cfg.Asaas.APIKey,
		AsaasRequestTimeout: cfg.Asaas.RequestTimeout,
	}), realtimeHub)
	siteHandler := site.NewHandler(site.NewRepository(postgres, site.StorageConfig{
		ProjectURL: cfg.Storage.ProjectURL,
		APIKey:     cfg.Storage.APIKey,
	}), realtimeHub).WithPublicClientIPResolver(publicClientIPResolver)
	teamsHandler := teams.NewHandler(teams.NewRepository(postgres, teams.StorageConfig{
		ProjectURL: cfg.Storage.ProjectURL,
		APIKey:     cfg.Storage.APIKey,
	}), realtimeHub)
	telemetryHandler := telemetry.NewHandler(telemetry.NewRepository(postgres), mux)
	presenceHandler := presence.NewHandler(presence.NewRepository(postgres))
	usersHandler := users.NewHandler(users.NewRepository(postgres, users.AuthAdminConfig{
		ProjectURL: cfg.Storage.ProjectURL,
		APIKey:     cfg.Storage.APIKey,
	}), realtimeHub)
	automationsRepository := automations.NewRepository(postgres, automations.FunctionsConfig{
		ProjectURL: cfg.Storage.ProjectURL,
		APIKey:     cfg.Storage.APIKey,
	}, automations.StorageConfig{
		ProjectURL: cfg.Storage.ProjectURL,
		APIKey:     cfg.Storage.APIKey,
	})
	var automationDone <-chan struct{}
	backgroundWorkers.Run(func() {
		automationDone = automationsRepository.StartRuntimeWorker(durableWorkerCtx, workerLogger, automations.WorkerConfig{
			Enabled:             cfg.Automations.RuntimeWorkerEnabled,
			DurableCoordination: cfg.Automations.RuntimeDurableCoordination,
			RuntimeInterval:     cfg.Automations.RuntimeWorkerInterval,
			InactivityInterval:  cfg.Automations.InactivityWorkerInterval,
			RunTimeout:          cfg.Automations.WorkerRunTimeout,
			LockTimeout:         cfg.Automations.WorkerLockTimeout,
		})
	})
	automationsHandler := automations.NewHandler(automationsRepository)
	// Column rules ("when the agent contacts the lead, move to X; when the lead
	// is won, warn the manager"). Every action goes through the canonical
	// command of its own module, as the manager who enabled the rule.
	stageMovementRepository := stagemovement.NewRepository(postgres).WithRuntime(cfg.StageMovementEnabled && cfg.BackgroundWorkersEnabled).
		WithActorCheck(func(ctx context.Context, tx pgx.Tx, organizationID, actorID string) (bool, error) {
			return leadsRepository.StageMovementActorAllowed(ctx, tx, tenantRepository, organizationID, actorID)
		}).
		WithMover(func(ctx context.Context, tx pgx.Tx, move stagemovement.MoveRequest) (stagemovement.MoveResult, error) {
			result, err := leadsRepository.MoveLeadForStageMovementRule(ctx, tx, tenantRepository, leads.StageMovementMove{
				OrganizationID: move.OrganizationID, ActorID: move.ActorID, LeadID: move.LeadID,
				FromStageID: move.FromStageID, ToStageID: move.ToStageID,
				RuleID: move.RuleID, TriggerKind: move.TriggerKind, LostReason: move.LostReason, DealStatus: move.DealStatus,
			})
			return stagemovement.MoveResult{Outcome: string(result.Outcome), AfterCommit: result.AfterCommit}, err
		}).
		WithAssigner(func(ctx context.Context, tx pgx.Tx, assign stagemovement.AssignRequest) (stagemovement.AssignResult, error) {
			outcome, userName, err := leadsRepository.AssignLeadForStageMovementRule(ctx, tx, tenantRepository, leads.StageMovementAssign{
				OrganizationID: assign.OrganizationID, ActorID: assign.ActorID, LeadID: assign.LeadID,
				UserID: assign.UserID, RuleID: assign.RuleID, TriggerKind: assign.TriggerKind,
			})
			return stagemovement.AssignResult{Outcome: string(outcome), UserName: userName}, err
		}).
		WithAutomationStarter(func(ctx context.Context, tx pgx.Tx, start stagemovement.AutomationRequest) (stagemovement.AutomationResult, error) {
			started, err := automationsRepository.QueueForStageRule(ctx, tx, start.OrganizationID, start.AutomationID, start.LeadID)
			return stagemovement.AutomationResult{
				Outcome: started.Outcome, ExecutionID: started.ExecutionID, AutomationName: started.AutomationName,
				AfterCommit: automationsRepository.WakeRuntime,
			}, err
		})
	stageMovementHandler := stagemovement.NewHandler(stageMovementRepository)
	whatsappRepository := whatsapp.NewRepository(postgres, gamificationRepository, whatsapp.StorageConfig{
		WhatsAppPostFormFollowUpGuardEnabled: cfg.WhatsApp.PostFormFollowUpGuardEnabled,
		LegacyNativeCompatEnabled:            cfg.WhatsApp.LegacyNativeCompatEnabled,
		PrivateCollisionCaptureEnabled:       cfg.WhatsApp.PrivateCollisionCaptureEnabled,
		LiveBoundDeadBacklogBypassEnabled:    cfg.WhatsApp.LiveBoundDeadBacklogBypassEnabled,
		ProjectURL:                           cfg.Storage.ProjectURL,
		APIKey:                               cfg.Storage.APIKey,
		EvolutionGo: whatsapp.EvolutionGoConfig{
			APIURL:                   cfg.EvolutionGo.APIURL,
			APIKey:                   cfg.EvolutionGo.APIKey,
			ImageDigest:              cfg.EvolutionGo.ImageDigest,
			WebhookURL:               cfg.EvolutionGo.WebhookURL,
			BackendWebhookURL:        cfg.EvolutionGo.BackendWebhookURL,
			WebhookProcessorMode:     cfg.EvolutionGo.WebhookProcessorMode,
			WebhookRolloutSessionIDs: cfg.EvolutionGo.WebhookRolloutSessionIDs,
		},
	}, realtimeHub)
	if cfg.BackgroundWorkersEnabled && cfg.WhatsApp.SessionHealthNotifications {
		whatsappRepository = whatsappRepository.WithSessionHealthNotifications(leadsRepository.EnqueueSessionHealthNotification)
	}
	whatsappHandler := whatsapp.NewHandler(whatsappRepository).WithAutoReply(aiService, cfg.AI.AutoReplyToken).WithWorkerConfig(whatsapp.WorkerConfig{
		AIWorkerEnabled:                cfg.WhatsApp.AIWorkerEnabled,
		AIWorkerInterval:               cfg.WhatsApp.AIWorkerInterval,
		AIFollowUpWorkerEnabled:        cfg.WhatsApp.AIFollowUpWorkerEnabled,
		AIFollowUpWorkerInterval:       cfg.WhatsApp.AIFollowUpWorkerInterval,
		OutboxWorkerEnabled:            cfg.WhatsApp.OutboxWorkerEnabled,
		OutboxWorkerInterval:           cfg.WhatsApp.OutboxWorkerInterval,
		OutboxWorkerBatch:              cfg.WhatsApp.OutboxWorkerBatch,
		OutboxWorkerConcurrency:        cfg.WhatsApp.OutboxWorkerConcurrency,
		WebhookWorkerEnabled:           cfg.WhatsApp.WebhookWorkerEnabled,
		WebhookWorkerInterval:          cfg.WhatsApp.WebhookWorkerInterval,
		WebhookWorkerBatch:             cfg.WhatsApp.WebhookWorkerBatch,
		WebhookWorkerConcurrency:       cfg.WhatsApp.WebhookWorkerConcurrency,
		MediaWorkerEnabled:             cfg.WhatsApp.MediaWorkerEnabled,
		MediaWorkerInterval:            cfg.WhatsApp.MediaWorkerInterval,
		MediaWorkerLease:               cfg.WhatsApp.MediaWorkerLease,
		MediaWorkerConcurrency:         cfg.WhatsApp.MediaWorkerConcurrency,
		UnlinkedRetentionWorkerEnabled: cfg.WhatsApp.UnlinkedRetentionWorkerEnabled,
		BacklogRecoveryWorkerEnabled:   cfg.WhatsApp.BacklogRecoveryWorkerEnabled,
		BacklogRecoveryWindowUTC:       cfg.WhatsApp.BacklogRecoveryWindowUTC,
		BacklogRecoveryBatch:           cfg.WhatsApp.BacklogRecoveryBatch,
		SessionSupervisorEnabled:       cfg.WhatsApp.SessionSupervisorEnabled,
		SessionSupervisorInitialDelay:  cfg.WhatsApp.SessionSupervisorInitialDelay,
		SessionSupervisorInterval:      cfg.WhatsApp.SessionSupervisorInterval,
		SessionSupervisorBatch:         cfg.WhatsApp.SessionSupervisorBatch,
		SessionSupervisorRecoveryIDs:   cfg.WhatsApp.SessionSupervisorRecoveryIDs,
	})
	whatsappRuntimeStats = whatsappHandler.RuntimeStats
	backgroundWorkers.Run(func() {
		whatsappHandler.StartAIWorker(ctx, logger)
	})
	var whatsappOutboxDone, whatsappWebhookDone <-chan struct{}
	backgroundWorkers.Run(func() {
		whatsappOutboxDone = whatsappHandler.StartOutboxWorker(durableWorkerCtx, workerLogger)
	})
	backgroundWorkers.Run(func() {
		whatsappWebhookDone = whatsappHandler.StartWebhookWorker(durableWorkerCtx, workerLogger)
	})
	backgroundWorkers.Run(func() {
		whatsappHandler.StartMediaWorker(ctx, logger)
	})
	backgroundWorkers.Run(func() {
		whatsappHandler.StartUnlinkedRetentionWorker(ctx, logger)
	})
	backgroundWorkers.Run(func() {
		whatsappHandler.StartBacklogRecoveryWorker(ctx, logger)
	})
	backgroundWorkers.Run(func() {
		whatsappHandler.StartAvatarWorker(ctx, logger)
	})
	backgroundWorkers.Run(func() {
		whatsappHandler.StartSessionSupervisor(ctx, logger)
	})
	webhooksRepository := webhooks.NewRepository(postgres)
	backgroundWorkers.Run(func() {
		go webhooksRepository.StartDeliveryWorker(ctx, logger)
	})
	webhooksHandler := webhooks.NewHandler(webhooksRepository, realtimeHub).
		WithPublicClientIPResolver(publicClientIPResolver)
	publicAPIRepository := publicapi.NewRepository(postgres)
	publicAPIHandler := publicapi.NewHandler(
		publicAPIRepository,
		webhooksRepository,
	).WithPublicClientIPResolver(publicClientIPResolver).
		WithReadAccess(publicAPIRepository, tenantRepository)
	metaHandler := meta.NewHandler(meta.NewRepository(postgres, meta.Config{
		AppSecret:                               cfg.Meta.AppSecret,
		WebhookVerifyToken:                      cfg.Meta.WebhookVerifyToken,
		GraphVersion:                            cfg.Meta.GraphVersion,
		GraphBaseURL:                            cfg.Meta.GraphBaseURL,
		ConversionFeedbackWorkerEnabled:         cfg.Meta.ConversionFeedbackWorkerEnabled,
		ConversionFeedbackWorkerInterval:        cfg.Meta.ConversionFeedbackWorkerInterval,
		ConversionFeedbackWorkerBatch:           cfg.Meta.ConversionFeedbackWorkerBatch,
		ConversionFeedbackWorkerLease:           cfg.Meta.ConversionFeedbackWorkerLease,
		ConversionFeedbackRequestTimeout:        cfg.Meta.ConversionFeedbackRequestTimeout,
		ConversionFeedbackPartnerAgent:          cfg.Meta.ConversionFeedbackPartnerAgent,
		ConversionFeedbackAppSecretProofEnabled: cfg.Meta.ConversionFeedbackAppSecretProofEnabled,
	}), realtimeHub)
	backgroundWorkers.Run(func() {
		if cfg.Meta.WebhookWorkerEnabled {
			metaWebhookDone = metaHandler.StartWebhookWorker(durableWorkerCtx, workerLogger)
		}
	})
	backgroundWorkers.Run(func() {
		metaFeedbackDone = metaHandler.StartConversionFeedbackWorker(durableWorkerCtx, workerLogger)
	})
	metaMarketingSyncHandler := meta.NewMarketingSyncHTTPHandler(meta.NewMarketingSyncService(postgres, meta.Config{
		AppSecret:    cfg.Meta.AppSecret,
		GraphVersion: cfg.Meta.GraphVersion,
		GraphBaseURL: cfg.Meta.GraphBaseURL,
	}, nil))
	integrationsHandler := integrations.NewHandler(integrations.NewRepository(postgres, integrations.ExternalConfig{
		ProjectURL:            cfg.Storage.ProjectURL,
		APIKey:                cfg.Storage.APIKey,
		ClientIPSigningSecret: cfg.Storage.EdgeClientIPSigningSecret,
		MetaAppSecret:         cfg.Meta.AppSecret,
		MetaGraphVersion:      cfg.Meta.GraphVersion,
		MetaGraphBaseURL:      cfg.Meta.GraphBaseURL,
	})).WithPublicClientIPResolver(publicClientIPResolver)
	metaOAuthActionHandler := http.HandlerFunc(metaOAuthUnavailable)
	metaOAuthCallbackHandler := http.HandlerFunc(metaOAuthUnavailable)
	if metaOAuthHandler != nil {
		metaOAuthActionHandler = metaOAuthHandler.Action
		metaOAuthCallbackHandler = metaOAuthHandler.Callback
	}
	portalsRepository := portals.NewRepository(postgres, portals.Config{
		WebhookSecret:              cfg.Portals.GrupoOLXWebhookSecret,
		ImportReportWorkerEnabled:  cfg.Portals.ImportReportWorkerEnabled,
		ImportReportWorkerInterval: cfg.Portals.ImportReportWorkerInterval,
		ImportReportWorkerBatch:    cfg.Portals.ImportReportWorkerBatch,
		ChavesNaMaoEnabled:         cfg.Portals.ChavesNaMaoEnabled,
	})
	backgroundWorkers.Run(func() {
		portalsRepository.StartImportReportWorker(ctx, logger)
	})
	portalsHandler := portals.NewHandler(portalsRepository).WithPublicClientIPResolver(publicClientIPResolver)

	registerRoutes(mux, routeDependencies{
		authVerifier:           authVerifier,
		activeSessionChecker:   activeSessions,
		tenantRepository:       tenantRepository,
		adminHandler:           adminHandler,
		aiHandler:              aiHandler,
		analyticsHandler:       analyticsHandler,
		attentionHandler:       attentionHandler,
		auditHandler:           auditHandler,
		automationsHandler:     automationsHandler,
		cadencesHandler:        cadencesHandler,
		developmentsHandler:    developmentsHandler,
		financialHandler:       financialHandler,
		gamificationHandler:    gamificationHandler,
		healthHandler:          healthHandler,
		helpHandler:            helpHandler,
		homeNoticesHandler:     homeNoticesHandler,
		integrationsHandler:    integrationsHandler,
		leadsHandler:           leadsHandler,
		automationStageHandler: leads.NewAutomationStageCommandHandler(leadsRepository, tenantRepository, cfg.Automations.CommandToken),
		automationQueueHandler: leads.NewAutomationDistributionCommandHandler(leadsRepository, tenantRepository, cfg.Automations.CommandToken),
		operationsChecks:       newOperationsChecksHandler(leadsRepository, cfg.OperationsChecksToken, cfg.BackgroundWorkersEnabled, cfg.HTTP.WriteTimeout),
		workerHealth: newWorkerHealthHandler(cfg.OperationsChecksToken, postgres.Pool(), workerHealthProbes(
			cfg.BackgroundWorkersEnabled && cfg.Meta.WebhookWorkerEnabled,
			cfg.BackgroundWorkersEnabled && cfg.WhatsApp.WebhookWorkerEnabled,
			cfg.BackgroundWorkersEnabled && cfg.WhatsApp.OutboxWorkerEnabled,
			cfg.BackgroundWorkersEnabled && cfg.Automations.RuntimeWorkerEnabled,
			cfg.BackgroundWorkersEnabled && cfg.Publications.WorkerEnabled,
		)),
		marketingHandler:         marketingHandler,
		meHandler:                meHandler,
		metaHandler:              metaHandler,
		metaMarketingSyncHandler: metaMarketingSyncHandler,
		metaOAuthActionHandler:   metaOAuthActionHandler,
		metaOAuthCallbackHandler: metaOAuthCallbackHandler,
		pipelinesHandler:         pipelinesHandler,
		portalsHandler:           portalsHandler,
		presenceHandler:          presenceHandler,
		propertiesHandler:        propertiesHandler,
		publicAPIHandler:         publicAPIHandler,
		publicationsHandler:      publicationsHandler,
		realtimeHandler:          realtimeHandler,
		roundRobinHandler:        roundRobinHandler,
		scheduleHandler:          scheduleHandler,
		settingsHandler:          settingsHandler,
		siteHandler:              siteHandler,
		stageConfigHandler:       stageConfigHandler,
		stageMovementHandler:     stageMovementHandler,
		teamsHandler:             teamsHandler,
		telemetryHandler:         telemetryHandler,
		usersHandler:             usersHandler,
		webhooksHandler:          webhooksHandler,
		whatsappHandler:          whatsappHandler,
	})
	handler := httpserver.Chain(
		mux,
		httpserver.Recover(logger),
		httpserver.RequestID,
		httpserver.LogRequests(logger),
		httpserver.CORS(cfg.HTTP.CORSOrigins),
	)

	var stageInactivityDone <-chan struct{}
	backgroundWorkers.Run(func() {
		stageInactivityDone = stageInactivityRepository.StartStageInactivityWorker(durableWorkerCtx, workerLogger, stageconfig.StageInactivityWorkerConfig{
			Enabled: cfg.StageInactivityEnabled && cfg.BackgroundWorkersEnabled,
		})
	})
	var stageMovementDone <-chan struct{}
	backgroundWorkers.Run(func() {
		stageMovementDone = stageMovementRepository.StartWorker(durableWorkerCtx, workerLogger, stagemovement.WorkerConfig{
			Enabled:  cfg.StageMovementEnabled && cfg.BackgroundWorkersEnabled,
			Interval: 10 * time.Second,
		})
	})
	return &App{
		handler:              handler,
		db:                   postgres,
		auth:                 authVerifier,
		realtime:             realtimeHub,
		cancelDurableWorkers: cancelDurableWorkers,
		logger:               workerLogger,
		durableWorkers: []workerExit{
			{"realtime_session_batch", streamSessions.done},
			{"billing", billingDone},
			{"meta_webhook", metaWebhookDone},
			{"meta_conversion_feedback", metaFeedbackDone},
			{"whatsapp_outbox", whatsappOutboxDone},
			{"whatsapp_webhook", whatsappWebhookDone},
			{"property_publications", publicationDone},
			{"automations", automationDone},
			{"stage_inactivity", stageInactivityDone},
			{"stage_movement", stageMovementDone},
		},
	}, nil
}

func metaOAuthUnavailable(w http.ResponseWriter, r *http.Request) {
	httpserver.WriteError(
		w,
		r,
		http.StatusServiceUnavailable,
		"meta_oauth_not_configured",
		"Meta OAuth is not configured on the backend.",
	)
}

func (app *App) Handler() http.Handler {
	return app.handler
}

func (app *App) Close() {
	// Leave the pool open while admitted work ends or returns its durable claim.
	startedAt := time.Now()
	drainCtx, cancel := context.WithTimeout(context.Background(), workerDrainBudget)
	defer cancel()
	if app.cancelDurableWorkers != nil {
		app.cancelDurableWorkers()
	}
	pending := awaitWorkerDrain(drainCtx, app.durableWorkers)
	if app.logger != nil {
		if len(pending) > 0 {
			app.logger.Warn("worker drain reached deadline", "phase", "worker_drain", "pending", pending, "duration_ms", time.Since(startedAt).Milliseconds())
		} else {
			app.logger.Info("tracked workers drained", "phase", "worker_drain", "duration_ms", time.Since(startedAt).Milliseconds())
		}
	}
	if app.realtime != nil {
		app.realtime.Close()
	}

	if app.db != nil {
		// pgxpool.Close can wait for borrowed connections. Keep its deadline
		// shared with worker drain so a wedged lease cannot hold process exit.
		closed := make(chan struct{})
		go func() {
			defer close(closed)
			app.db.Close()
		}()
		if len(awaitWorkerDrain(drainCtx, []workerExit{{"database_pool", closed}})) > 0 && app.logger != nil {
			app.logger.Warn("database pool close reached deadline", "phase", "pool_close")
		}
	}

	if app.auth != nil {
		app.auth.Close()
	}
}
