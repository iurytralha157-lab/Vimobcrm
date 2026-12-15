package config

import "testing"

// The worker of the column movement rules runs unless it is turned off: with
// no rule saved it does nothing, and the variable is the switch to stop it.
func TestStageMovementConfigurationIsOnUnlessTurnedOff(t *testing.T) {
	// Prevent Load from looking for development env files in the checkout.
	t.Chdir(t.TempDir())
	t.Setenv("API_ENV", "development")
	t.Setenv("SUPABASE_PROJECT_URL", "https://supabase.example.test")
	t.Setenv("DATABASE_URL", "postgresql://test:test@localhost:5432/test")
	t.Setenv("SUPABASE_SERVICE_ROLE_KEY", "synthetic-key")
	for _, tc := range []struct {
		value string
		want  bool
	}{{"", true}, {"true", true}, {"malformed", true}, {"false", false}} {
		t.Run(tc.value, func(t *testing.T) {
			t.Setenv("STAGE_MOVEMENT_WORKER_ENABLED", tc.value)
			cfg, err := Load()
			if err != nil {
				t.Fatal(err)
			}
			if cfg.StageMovementEnabled != tc.want {
				t.Fatalf("stage movement enabled = %v, want %v", cfg.StageMovementEnabled, tc.want)
			}
		})
	}
}
