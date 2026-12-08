package site

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"net/textproto"
	"strings"
	"testing"

	"github.com/vimob-crm/vimob-crm/apps/api/internal/permissions"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/tenant"
)

func TestSiteAssetMultipartValidatesTypeAndSize(t *testing.T) {
	png := testSitePNG(t)
	ico := []byte{0, 0, 1, 0, 1, 0}
	for _, check := range []struct {
		asset, mime, want string
		body              []byte
	}{
		{"favicon", "image/png", "image/png", png},
		{"hero", "application/octet-stream", "image/png", png},
		{"favicon", "image/vnd.microsoft.icon", "image/x-icon", ico},
		{"logo", "image/x-icon", "", ico},
		{"favicon", "image/jpeg", "", png},
		{"favicon", "image/png", "", []byte("not an image")},
		{"logo", "image/svg+xml", "", []byte("<svg/>")},
		{"unknown", "image/png", "", png},
		{"favicon", "image/png", "", append(append([]byte{}, png...), make([]byte, maxSiteFaviconBytes)...)},
	} {
		asset, contentType, size, body, cleanup, err := parseAssetUpload(httptest.NewRecorder(), siteAssetRequest(t, check.asset, check.mime, check.body))
		if cleanup != nil {
			defer cleanup()
		}
		if check.want == "" {
			if !errors.Is(err, ErrInvalidInput) {
				t.Fatalf("asset=%s MIME=%s size=%d: want invalid input, got %v", check.asset, check.mime, len(check.body), err)
			}
			continue
		}
		if err != nil || asset != check.asset || contentType != check.want || size != int64(len(check.body)) {
			t.Fatalf("asset=%s MIME=%s: returned asset=%s MIME=%s size=%d err=%v", check.asset, check.mime, asset, contentType, size, err)
		}
		stored, err := io.ReadAll(body)
		if err != nil || !bytes.Equal(stored, check.body) {
			t.Fatal("multipart signature inspection changed the stored bytes")
		}
	}
	if !validSiteAssetSize("hero", maxSiteAssetBytes) || validSiteAssetSize("hero", maxSiteAssetBytes+1) || !validSiteAssetSize("favicon", maxSiteFaviconBytes) {
		t.Fatal("asset size boundaries changed")
	}
}

func TestSiteFaviconUploadProducesDistinctCanonicalStorageURLs(t *testing.T) {
	const organization = "00000000-0000-4000-8000-000000000001"
	const project = "https://storage.fixture.invalid"
	png := testSitePNG(t)
	var stored []string
	repo := NewRepository(nil, StorageConfig{ProjectURL: project, APIKey: "synthetic-fixture-token"})
	repo.storage.httpClient.Transport = siteAssetTransport(func(request *http.Request) (*http.Response, error) {
		if request.Method != http.MethodPost || request.URL.Scheme != "https" || request.URL.Host != "storage.fixture.invalid" || request.Header.Get("Content-Type") != "image/png" {
			t.Fatalf("unexpected Storage request %s %s", request.Method, request.URL)
		}
		if !strings.HasPrefix(request.URL.Path, "/storage/v1/object/logos/organizations/"+organization+"/sites/favicon-") || !strings.HasSuffix(request.URL.Path, ".png") {
			t.Fatalf("unexpected Storage path %s", request.URL.Path)
		}
		data, err := io.ReadAll(request.Body)
		if err != nil || !bytes.Equal(data, png) {
			t.Fatal("unexpected Storage bytes")
		}
		stored = append(stored, strings.TrimPrefix(request.URL.Path, "/storage/v1/object/logos/"))
		return &http.Response{StatusCode: http.StatusCreated, Body: io.NopCloser(strings.NewReader("{}"))}, nil
	})
	handler := NewHandler(repo)
	for i := 0; i < 2; i++ {
		request := siteAssetRequest(t, "favicon", "image/png", png)
		request = request.WithContext(tenant.ContextWithTenant(request.Context(), tenant.Context{
			OrganizationID: organization, Permissions: []string{permissions.SettingsSite},
		}))
		response := httptest.NewRecorder()
		handler.UploadAsset(response, request)
		var payload Envelope[AssetUpload]
		if response.Code != http.StatusCreated || json.Unmarshal(response.Body.Bytes(), &payload) != nil || len(stored) != i+1 {
			t.Fatalf("expected a successful upload, got %d %s", response.Code, response.Body)
		}
		if payload.Data.URL != project+"/storage/v1/object/public/logos/"+stored[i] {
			t.Fatalf("unexpected public URL: %s", payload.Data.URL)
		}
	}
	if stored[0] == stored[1] {
		t.Fatal("replacement must use a new Storage object URL")
	}
}

type siteAssetTransport func(*http.Request) (*http.Response, error)

func (transport siteAssetTransport) RoundTrip(request *http.Request) (*http.Response, error) {
	return transport(request)
}

func siteAssetRequest(t *testing.T, asset, mimeType string, data []byte) *http.Request {
	t.Helper()
	var content bytes.Buffer
	writer := multipart.NewWriter(&content)
	if err := writer.WriteField("type", asset); err != nil {
		t.Fatal(err)
	}
	part, err := writer.CreatePart(textproto.MIMEHeader{
		"Content-Disposition": {`form-data; name="file"; filename="fixture.txt"`},
		"Content-Type":        {mimeType},
	})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := part.Write(data); err != nil {
		t.Fatal(err)
	}
	if err := writer.Close(); err != nil {
		t.Fatal(err)
	}
	request := httptest.NewRequest(http.MethodPost, "/v1/site/assets", &content)
	request.Header.Set("Content-Type", writer.FormDataContentType())
	return request
}

func testSitePNG(t *testing.T) []byte {
	t.Helper()
	data, err := base64.StdEncoding.DecodeString("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRkcAAAAASUVORK5CYII=")
	if err != nil {
		t.Fatal(err)
	}
	return data
}
