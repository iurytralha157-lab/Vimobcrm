package jsonvalue

import "strings"

// RemoveMetaLeadAdsReceipts removes legacy copies of a Lead Ads batch from a
// decoded projection. Its entries can belong to different organizations.
// Submission fields and unrelated providers' webhook data are kept.
func RemoveMetaLeadAdsReceipts(value any) {
	switch current := value.(type) {
	case map[string]any:
		if isMetaLeadAdsReceipt(current) {
			clear(current)
			return
		}
		for key, item := range current {
			if object, ok := item.(map[string]any); ok && isMetaLeadAdsReceipt(object) {
				delete(current, key)
				continue
			}
			RemoveMetaLeadAdsReceipts(item)
		}
	case []any:
		for _, item := range current {
			RemoveMetaLeadAdsReceipts(item)
		}
	case []map[string]any:
		for _, item := range current {
			RemoveMetaLeadAdsReceipts(item)
		}
	}
}

func isMetaLeadAdsReceipt(value map[string]any) bool {
	entries, _ := value["entry"].([]any)
	for _, item := range entries {
		entry, _ := item.(map[string]any)
		changes, _ := entry["changes"].([]any)
		for _, item := range changes {
			change, _ := item.(map[string]any)
			field, _ := change["field"].(string)
			if strings.EqualFold(strings.TrimSpace(field), "leadgen") {
				return true
			}
		}
	}
	return false
}
