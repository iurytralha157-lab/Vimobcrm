package meta

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
)

const metaLeadDetailsFields = "id,created_time,field_data,ad_id,ad_name,adset_id,adset_name,campaign_id,campaign_name,form_id,platform"

const metaAdWithCreativeFields = "id,name,creative{id,name,thumbnail_url,image_url,object_url,object_type,object_story_spec,asset_feed_spec,instagram_permalink_url,effective_object_story_id,effective_instagram_story_id,video_id,url_tags,template_url}"

func (repo Repository) leadDetails(ctx context.Context, change leadgenChange, integration metaIntegration) (map[string]any, error) {
	if hasFieldData(change.Raw) {
		return cloneObject(change.Raw), nil
	}
	if integration.AccessToken == nil || strings.TrimSpace(*integration.AccessToken) == "" {
		return nil, errors.New("Meta page access token is missing")
	}

	body, err := repo.metaGraphGet(ctx, change.LeadgenID, *integration.AccessToken, metaLeadDetailsFields)
	if err != nil {
		return nil, err
	}

	for key, value := range change.Raw {
		if _, exists := body[key]; !exists {
			body[key] = value
		}
	}
	return body, nil
}

func (repo Repository) metaGraphGet(ctx context.Context, objectID string, accessToken string, fields string) (map[string]any, error) {
	objectID = strings.TrimSpace(objectID)
	accessToken = strings.TrimSpace(accessToken)
	if objectID == "" {
		return nil, errors.New("Meta Graph object id is missing")
	}
	if accessToken == "" {
		return nil, errors.New("Meta access token is missing")
	}

	endpoint, err := url.Parse(strings.TrimRight(repo.config.GraphBaseURL, "/") + "/" + strings.Trim(strings.TrimSpace(repo.config.GraphVersion), "/") + "/" + url.PathEscape(objectID))
	if err != nil {
		return nil, err
	}

	query := endpoint.Query()
	if strings.TrimSpace(fields) != "" {
		query.Set("fields", fields)
	}
	if strings.TrimSpace(repo.config.AppSecret) != "" {
		query.Set("appsecret_proof", oauthAppSecretProof(repo.config.AppSecret, accessToken))
	}
	endpoint.RawQuery = query.Encode()

	request, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint.String(), nil)
	if err != nil {
		return nil, err
	}
	request.Header.Set("Accept", "application/json")
	request.Header.Set("Authorization", "Bearer "+accessToken)

	response, err := repo.client.Do(request)
	if err != nil {
		return nil, err
	}
	defer response.Body.Close()

	var body map[string]any
	if err := json.NewDecoder(io.LimitReader(response.Body, 4<<20)).Decode(&body); err != nil {
		return nil, err
	}
	if response.StatusCode >= 400 {
		return nil, fmt.Errorf("Meta Graph returned HTTP %d: %s", response.StatusCode, metaGraphErrorMessage(body))
	}
	return body, nil
}

func metaGraphErrorMessage(body map[string]any) string {
	if errorObject, ok := body["error"].(map[string]any); ok {
		if message := textFromAny(errorObject["message"]); message != "" {
			return message
		}
	}
	return "unknown error"
}
