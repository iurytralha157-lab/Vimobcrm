package httpserver

import (
	"context"
	"fmt"
	"log/slog"
	"net/http"
	"net/url"
	"strings"
	"time"

	authpkg "github.com/vimob-crm/vimob-crm/packages/auth"
)

type Middleware func(http.Handler) http.Handler

func Chain(handler http.Handler, middlewares ...Middleware) http.Handler {
	for i := len(middlewares) - 1; i >= 0; i-- {
		handler = middlewares[i](handler)
	}

	return handler
}

func Recover(logger *slog.Logger) Middleware {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			defer func() {
				if recovered := recover(); recovered != nil {
					logger.Error("panic recovered",
						"panic_type", fmt.Sprintf("%T", recovered),
						"request_id", RequestIDFromContext(r.Context()),
						"route", RouteTemplate(r.Pattern),
					)
					WriteError(w, r, http.StatusInternalServerError, "internal_error", "Unexpected server error.")
				}
			}()

			next.ServeHTTP(w, r)
		})
	}
}

func LogRequests(logger *slog.Logger) Middleware {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			start := time.Now()
			r = r.WithContext(context.WithValue(r.Context(), operationLoggerContextKey{}, logger))
			recorder := &statusRecorder{ResponseWriter: w, status: http.StatusOK}

			next.ServeHTTP(recorder, r)

			logger.Info("http request",
				"method", logMethod(r.Method),
				"path", safeRequestPath(r),
				"status", recorder.status,
				"duration_ms", time.Since(start).Milliseconds(),
				"request_id", RequestIDFromContext(r.Context()),
			)
		})
	}
}

func logMethod(method string) string {
	switch method {
	case "GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS":
		return method
	default:
		return "OTHER"
	}
}

func safeRequestPath(r *http.Request) string {
	if r == nil || r.URL == nil {
		return ""
	}
	// Go 1.22+ fills Pattern after ServeMux dispatch. Prefer that stable route
	// template so path credentials never reach logs.
	if route := RouteTemplate(r.Pattern); route != "" {
		return route
	}

	// Preserve the safety property for requests that do not pass through a
	// ServeMux (including 404s and isolated handlers).
	const publicInvitations = "/v1/public/invitations/"
	if rest, found := strings.CutPrefix(r.URL.Path, publicInvitations); found && rest != "" {
		_, suffix, _ := strings.Cut(rest, "/")
		if suffix == "accept" || strings.HasPrefix(suffix, "accept/") {
			return publicInvitations + "{token}/accept"
		}
		return publicInvitations + "{token}"
	}
	const invitations = "/v1/invitations/"
	if rest, found := strings.CutPrefix(r.URL.Path, invitations); found {
		token, suffix, _ := strings.Cut(rest, "/")
		if token != "" && (suffix == "accept" || strings.HasPrefix(suffix, "accept/")) {
			return invitations + "{token}/accept"
		}
	}
	const olx = "/v1/public/integrations/portals/grupo-olx/"
	if rest, found := strings.CutPrefix(r.URL.Path, olx); found {
		operation, _, hasToken := strings.Cut(rest, "/")
		switch operation {
		case "feed", "leads", "import-reports":
			if hasToken {
				return olx + operation + "/{token}"
			}
		}
	}
	return ""
}

func RouteTemplate(pattern string) string {
	pattern = strings.TrimSpace(pattern)
	_, route, hasMethod := strings.Cut(pattern, " ")
	if !hasMethod {
		route = pattern
	}
	if strings.HasPrefix(route, "/") {
		return route
	}
	return ""
}

func CORS(allowedOrigins []string) Middleware {
	allowAll := false
	allowPrivateDevOrigins := false
	allowed := make(map[string]struct{}, len(allowedOrigins))
	for _, origin := range allowedOrigins {
		origin = strings.TrimSpace(origin)
		if origin == "*" {
			allowAll = true
			continue
		}
		if origin != "" {
			allowed[origin] = struct{}{}
			if isPrivateDevOrigin(origin) {
				allowPrivateDevOrigins = true
			}
		}
	}

	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			origin := r.Header.Get("Origin")
			if origin != "" {
				if allowAll {
					w.Header().Set("Access-Control-Allow-Origin", "*")
				} else if _, ok := allowed[origin]; ok || (allowPrivateDevOrigins && isPrivateDevOrigin(origin)) {
					w.Header().Set("Access-Control-Allow-Origin", origin)
					w.Header().Set("Vary", "Origin")
				} else if strings.HasPrefix(r.URL.Path, "/v1/public/") {
					// Public routes serve the client sites, each on its own domain. They carry no
					// cookies, so any origin may call them: a site on a domain missing from the
					// list must still deliver its leads.
					w.Header().Set("Access-Control-Allow-Origin", "*")
				}
			}

			w.Header().Set("Access-Control-Allow-Methods", "GET,POST,PATCH,PUT,DELETE,OPTIONS")
			w.Header().Set("Access-Control-Allow-Headers", "Authorization,Content-Type,Idempotency-Key,If-Match,Last-Event-ID,X-Organization-ID,X-Request-ID,X-Webhook-Token")
			w.Header().Set("Access-Control-Expose-Headers", "X-Request-ID, X-Vimob-Route")
			w.Header().Set("Access-Control-Max-Age", "600")

			if r.Method == http.MethodOptions {
				w.WriteHeader(http.StatusNoContent)
				return
			}

			next.ServeHTTP(w, r)
		})
	}
}

func isPrivateDevOrigin(origin string) bool {
	parsed, err := url.Parse(origin)
	if err != nil || parsed.Scheme != "http" {
		return false
	}

	port := parsed.Port()
	if port != "" && port != "3000" && port != "3001" {
		return false
	}

	host := strings.ToLower(parsed.Hostname())
	if host == "localhost" || host == "127.0.0.1" || host == "0.0.0.0" {
		return true
	}
	if strings.HasPrefix(host, "192.168.") || strings.HasPrefix(host, "10.") {
		return true
	}
	if strings.HasPrefix(host, "172.") {
		secondOctet, _, ok := strings.Cut(strings.TrimPrefix(host, "172."), ".")
		if ok {
			switch secondOctet {
			case "16", "17", "18", "19", "20", "21", "22", "23", "24", "25", "26", "27", "28", "29", "30", "31":
				return true
			}
		}
	}

	return false
}

func RequireAuth(verifier *authpkg.Verifier, next http.Handler) http.Handler {
	return requireAuth(verifier, false, next)
}

// RequirePasswordChangeAuth permits a recovery session only for the exact
// password-change endpoint. All other authenticated routes must use RequireAuth.
func RequirePasswordChangeAuth(verifier *authpkg.Verifier, next http.Handler) http.Handler {
	return requireAuth(verifier, true, next)
}

func requireAuth(verifier *authpkg.Verifier, allowPasswordRecovery bool, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		token := bearerToken(r.Header.Get("Authorization"))
		if token == "" {
			WriteError(w, r, http.StatusUnauthorized, "unauthorized", "Missing bearer token.")
			return
		}

		user, err := verifier.Verify(r.Context(), token)
		if err != nil {
			WriteError(w, r, http.StatusUnauthorized, "unauthorized", "Invalid or expired bearer token.")
			return
		}
		passwordRecoveryAllowed := allowPasswordRecovery &&
			r.Method == http.MethodPost &&
			r.URL.Path == "/v1/settings/password"
		if user.IsPasswordRecovery() && !passwordRecoveryAllowed {
			WriteError(w, r, http.StatusForbidden, "recovery_session_restricted", "Password recovery sessions cannot access this resource.")
			return
		}

		next.ServeHTTP(w, r.WithContext(ContextWithUser(r.Context(), user)))
	})
}

func bearerToken(header string) string {
	const prefix = "Bearer "
	if !strings.HasPrefix(header, prefix) {
		return ""
	}

	return strings.TrimSpace(strings.TrimPrefix(header, prefix))
}

type statusRecorder struct {
	http.ResponseWriter
	status int
}

func (recorder *statusRecorder) WriteHeader(status int) {
	recorder.status = status
	recorder.ResponseWriter.WriteHeader(status)
}

func (recorder *statusRecorder) Flush() {
	if flusher, ok := recorder.ResponseWriter.(http.Flusher); ok {
		flusher.Flush()
	}
}

func (recorder *statusRecorder) Unwrap() http.ResponseWriter {
	return recorder.ResponseWriter
}
