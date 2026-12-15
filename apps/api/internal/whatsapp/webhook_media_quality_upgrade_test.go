package whatsapp

import (
	"context"
	"testing"
)

// The shapes below are the ones the provider delivers when a phone sends a
// video or a photo in HD: first the standard copy as an ordinary message, a
// few seconds later the HD copy as an "associated child" of the first.
const (
	mediaUpgradeParentEvent = `{
		"event":"Message",
		"data":{
			"Info":{"ID":"3AD767A2A8CAC7B97D55","Chat":"5511999992222@s.whatsapp.net","IsFromMe":true,"IsGroup":false,"Type":"media","MediaType":"video","Timestamp":"2026-12-15T13:31:43Z"},
			"Message":{
				"videoMessage":{"URL":"https://mmg.whatsapp.net/v/standard","mimetype":"video/mp4","fileLength":3202753,"mediaKey":"key","directPath":"/v/standard","contextInfo":{"pairedMediaType":1}},
				"messageContextInfo":{"deviceListMetadataVersion":2}
			}
		}
	}`
	mediaUpgradeVideoChildEvent = `{
		"event":"Message",
		"data":{
			"Info":{"ID":"3A4F0E1B22819A7B13C6","Chat":"5511999992222@s.whatsapp.net","IsFromMe":true,"IsGroup":false,"Type":"media","MediaType":"video","Timestamp":"2026-12-15T13:31:46Z"},
			"Message":{
				"messageContextInfo":{
					"deviceListMetadataVersion":2,
					"messageAssociation":{"associationType":5,"parentMessageKey":{"ID":"3AD767A2A8CAC7B97D55","fromMe":true,"remoteJID":"5511999992222@s.whatsapp.net"}}
				},
				"associatedChildMessage":{"message":{"videoMessage":{"URL":"https://mmg.whatsapp.net/v/hd","mimetype":"video/mp4","fileLength":5828732,"mediaKey":"key","directPath":"/v/hd","contextInfo":{"pairedMediaType":2}}}}
			}
		}
	}`
	mediaUpgradeImageChildEvent = `{
		"event":"Message",
		"data":{
			"Info":{"ID":"3A77AA10C3D2E4F5A6B7","Chat":"5511999992222@s.whatsapp.net","IsFromMe":false,"IsGroup":false,"Type":"media","MediaType":"image","Timestamp":"2026-12-15T13:40:02Z"},
			"Message":{
				"messageContextInfo":{"messageAssociation":{"associationType":10,"parentMessageKey":{"ID":"3A11BB22CC33DD44EE55","fromMe":false,"remoteJID":"5511999992222@s.whatsapp.net"}}},
				"associatedChildMessage":{"message":{"imageMessage":{"URL":"https://mmg.whatsapp.net/v/hd-image","mimetype":"image/jpeg","fileLength":812345,"mediaKey":"key","contextInfo":{"pairedMediaType":4}}}}
			}
		}
	}`
)

func mediaUpgradeMessages(t *testing.T, payload string) []nativeEvolutionMessage {
	t.Helper()
	decoded, err := decodeNativeEvolutionPayload([]byte(payload))
	if err != nil {
		t.Fatal(err)
	}
	return extractNativeEvolutionMessages(decoded)
}

func TestHDCopyOfAPhotoOrVideoIsNotASecondMessage(t *testing.T) {
	for name, payload := range map[string]string{
		"video sent from the phone": mediaUpgradeVideoChildEvent,
		"photo received":            mediaUpgradeImageChildEvent,
	} {
		t.Run(name, func(t *testing.T) {
			messages := mediaUpgradeMessages(t, payload)
			if len(messages) != 1 {
				t.Fatalf("messages = %d, want the single child", len(messages))
			}
			if !nativeEvolutionMessageIsMediaQualityUpgrade(messages[0]) {
				t.Fatal("the HD copy was not recognized")
			}
			if left := withoutNativeEvolutionMediaQualityUpgrades(messages); len(left) != 0 {
				t.Fatalf("the HD copy would still become a message: %#v", left[0].ProviderMessageID)
			}
		})
	}
}

func TestStandardCopyAndOrdinaryMediaStayAsMessages(t *testing.T) {
	cases := map[string]string{
		"standard copy that has an HD pair": mediaUpgradeParentEvent,
		"media without a pair": `{"event":"Message","data":{
			"Info":{"ID":"3A000000000000000001","Chat":"5511999992222@s.whatsapp.net","IsFromMe":false,"MediaType":"image"},
			"Message":{"imageMessage":{"URL":"https://mmg.whatsapp.net/v/one","mimetype":"image/jpeg","contextInfo":{"pairedMediaType":0}}}}}`,
		"album item that names its album": `{"event":"Message","data":{
			"Info":{"ID":"3A000000000000000002","Chat":"5511999992222@s.whatsapp.net","IsFromMe":false,"MediaType":"image"},
			"Message":{
				"messageContextInfo":{"messageAssociation":{"associationType":1,"parentMessageKey":{"ID":"3A000000000000000009"}}},
				"imageMessage":{"URL":"https://mmg.whatsapp.net/v/album","mimetype":"image/jpeg"}}}}`,
		"child without a parent": `{"event":"Message","data":{
			"Info":{"ID":"3A000000000000000003","Chat":"5511999992222@s.whatsapp.net","IsFromMe":false,"MediaType":"image"},
			"Message":{"associatedChildMessage":{"message":{"imageMessage":{"URL":"https://mmg.whatsapp.net/v/orphan","mimetype":"image/jpeg"}}}}}}`,
		"child that is not a photo or video": `{"event":"Message","data":{
			"Info":{"ID":"3A000000000000000004","Chat":"5511999992222@s.whatsapp.net","IsFromMe":false},
			"Message":{
				"messageContextInfo":{"messageAssociation":{"associationType":3,"parentMessageKey":{"ID":"3A000000000000000009"}}},
				"associatedChildMessage":{"message":{"conversation":"texto"}}}}}`,
		"plain text": `{"event":"Message","data":{
			"Info":{"ID":"3A000000000000000005","Chat":"5511999992222@s.whatsapp.net","IsFromMe":false},
			"Message":{"conversation":"oi"}}}`,
	}
	for name, payload := range cases {
		t.Run(name, func(t *testing.T) {
			messages := mediaUpgradeMessages(t, payload)
			if len(messages) != 1 {
				t.Fatalf("messages = %d, want 1", len(messages))
			}
			if nativeEvolutionMessageIsMediaQualityUpgrade(messages[0]) {
				t.Fatal("an ordinary message was taken for an HD copy")
			}
			if left := withoutNativeEvolutionMediaQualityUpgrades(messages); len(left) != 1 {
				t.Fatal("an ordinary message was dropped")
			}
		})
	}
	parent := mediaUpgradeMessages(t, mediaUpgradeParentEvent)[0]
	if parent.MessageType != "video" || parent.MediaMimeType != "video/mp4" || parent.MediaSize != 3202753 {
		t.Fatalf("standard copy lost its media: %q %q %d", parent.MessageType, parent.MediaMimeType, parent.MediaSize)
	}
}

// The event of an HD copy is finished without touching the database: nothing
// is stored and nothing is left to retry.
func TestHDCopyEventIsAcknowledgedWithoutStoringAnything(t *testing.T) {
	item := pendingEvolutionWebhook{
		OrganizationID: "55f02ce7-4290-47f8-9ee3-61fc84619747",
		SessionID:      "13eea7e8-a74f-4bfb-bb36-024e3d26ccc9",
		EventType:      "message",
		Payload:        []byte(mediaUpgradeVideoChildEvent),
	}
	handled, err := Repository{}.processEvolutionWebhookNative(context.Background(), item)
	if err != nil {
		t.Fatalf("HD copy event error = %v", err)
	}
	if !handled {
		t.Fatal("HD copy event was left unhandled")
	}
}
