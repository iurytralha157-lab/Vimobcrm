package whatsapp

import (
	"errors"
	"strings"
	"time"
)

// CallState and CallRecording are versioned, CRM-owned provider contracts.
// Never infer a call from WhatsMeow's raw struct JSON or a click in the UI.
type evolutionCallState struct {
	CallID         string
	InstanceID     string
	PeerJID        string
	Direction      string
	State          string
	OccurredAt     time.Time
	PeerAnsweredAt *time.Time
	Reason         string
}

type evolutionCallRecording struct {
	CallID     string
	InstanceID string
	Status     string
	OccurredAt time.Time
	Channels   []map[string]any
}

var errCallStateNotYetReceived = errors.New("Evolution call state has not arrived before recording")

func evolutionCallEventKind(eventType string) string {
	switch compactEvolutionWebhookControlName(eventType) {
	case "callstate":
		return "state"
	case "callrecording":
		return "recording"
	default:
		return ""
	}
}

func parseEvolutionCallState(payload []byte) (evolutionCallState, error) {
	decoded, err := decodeNativeEvolutionPayload(payload)
	if err != nil {
		return evolutionCallState{}, err
	}
	data := mapFromAny(decoded["data"])
	if nativeInt64(data["version"]) != 1 {
		return evolutionCallState{}, errors.New("Evolution call state version is unsupported")
	}
	rawPeerJID := normalizeRemoteAlias(stringFromAny(data["peerJid"]))
	if !strings.HasSuffix(rawPeerJID, "@s.whatsapp.net") &&
		!strings.HasSuffix(rawPeerJID, "@c.us") &&
		!strings.HasSuffix(rawPeerJID, "@lid") {
		return evolutionCallState{}, errors.New("Evolution call state peer is not a direct WhatsApp JID")
	}
	event := evolutionCallState{
		CallID:     strings.TrimSpace(stringFromAny(data["callId"])),
		InstanceID: strings.TrimSpace(stringFromAny(data["instanceId"])),
		PeerJID:    newWhatsAppContactIdentity("", rawPeerJID, false).RemoteJID,
		Direction:  strings.TrimSpace(stringFromAny(data["direction"])),
		State:      strings.TrimSpace(stringFromAny(data["state"])),
		Reason:     strings.TrimSpace(stringFromAny(data["reason"])),
	}
	if event.CallID == "" || len(event.CallID) > 256 || event.InstanceID == "" ||
		event.PeerJID == "" || len(event.PeerJID) > 256 ||
		isOpaqueWhatsAppJID(event.PeerJID) && !strings.HasSuffix(event.PeerJID, "@lid") ||
		strings.Contains(event.PeerJID, "@g.us") ||
		!stringIn(event.Direction, "incoming", "outgoing") ||
		!stringIn(event.State, "incoming", "outgoing", "ringing", "active", "end_pending", "reject_pending", "outcome_unknown", "rejected", "ended", "failed") {
		return evolutionCallState{}, errors.New("Evolution call state is invalid")
	}
	event.OccurredAt, err = time.Parse(time.RFC3339Nano, strings.TrimSpace(stringFromAny(data["occurredAt"])))
	if err != nil || event.OccurredAt.IsZero() {
		return evolutionCallState{}, errors.New("Evolution call state timestamp is invalid")
	}
	// Preserve delayed provider callbacks as history, but reject implausible
	// future timestamps so a forged callback cannot keep a call ringing.
	if event.OccurredAt.After(time.Now().Add(5 * time.Minute)) {
		return evolutionCallState{}, errors.New("Evolution call state timestamp is in the future")
	}
	if raw, present := data["peerAnsweredAt"]; present {
		answered, parseErr := time.Parse(time.RFC3339Nano, stringFromAny(raw))
		if parseErr != nil || answered.IsZero() || answered.After(event.OccurredAt) || event.Direction != "outgoing" {
			return evolutionCallState{}, errors.New("Evolution call answer timestamp is invalid")
		}
		event.PeerAnsweredAt = &answered
	}
	return event, nil
}

func parseEvolutionCallRecording(payload []byte) (evolutionCallRecording, error) {
	decoded, err := decodeNativeEvolutionPayload(payload)
	if err != nil {
		return evolutionCallRecording{}, err
	}
	data := mapFromAny(decoded["data"])
	if nativeInt64(data["version"]) != 1 {
		return evolutionCallRecording{}, errors.New("Evolution call recording version is unsupported")
	}
	event := evolutionCallRecording{
		CallID:     strings.TrimSpace(stringFromAny(data["callId"])),
		InstanceID: strings.TrimSpace(stringFromAny(data["instanceId"])),
		Status:     strings.TrimSpace(stringFromAny(data["status"])),
	}
	if event.CallID == "" || len(event.CallID) > 256 || event.InstanceID == "" ||
		!stringIn(event.Status, "complete", "partial", "failed") {
		return evolutionCallRecording{}, errors.New("Evolution call recording is invalid")
	}
	event.OccurredAt, err = time.Parse(time.RFC3339Nano, strings.TrimSpace(stringFromAny(data["occurredAt"])))
	if err != nil || event.OccurredAt.IsZero() {
		return evolutionCallRecording{}, errors.New("Evolution call recording timestamp is invalid")
	}
	seen := map[string]bool{}
	for _, raw := range nativeObjectList(data["channels"]) {
		channel := strings.TrimSpace(stringFromAny(raw["channel"]))
		if !stringIn(channel, "incoming", "outgoing") ||
			seen[channel] || strings.TrimSpace(stringFromAny(raw["contentType"])) != "audio/wav" ||
			nativeInt64(raw["sizeBytes"]) < 0 || nativeInt64(raw["sizeBytes"]) > 256<<20 {
			return evolutionCallRecording{}, errors.New("Evolution call recording manifest is invalid")
		}
		seen[channel] = true
		event.Channels = append(event.Channels, map[string]any{
			"channel": channel, "contentType": "audio/wav", "sizeBytes": nativeInt64(raw["sizeBytes"]),
		})
	}
	if event.Status != "failed" && len(event.Channels) == 0 {
		return evolutionCallRecording{}, errors.New("Evolution call recording has no channels")
	}
	return event, nil
}

func callStateRank(state string) int {
	switch state {
	case "incoming", "outgoing":
		return 0
	case "ringing":
		return 1
	case "active":
		return 2
	case "end_pending", "reject_pending":
		return 3
	case "outcome_unknown":
		return 4
	case "rejected", "ended", "failed":
		return 5
	default:
		return -1
	}
}

func nextCallState(previous, incoming string, previousAt, incomingAt time.Time) string {
	if callStateRank(previous) >= 5 {
		return previous
	}
	if callStateRank(incoming) > callStateRank(previous) ||
		(callStateRank(incoming) == callStateRank(previous) && !incomingAt.Before(previousAt)) {
		return incoming
	}
	return previous
}

func callStateDescription(direction, state string) string {
	switch state {
	case "incoming":
		return "Ligação recebida"
	case "outgoing":
		return "Ligação iniciada"
	case "ringing":
		return "Chamando"
	case "active":
		return "Ligação atendida"
	case "end_pending":
		return "Encerrando ligação"
	case "reject_pending":
		return "Recusando ligação"
	case "outcome_unknown":
		return "Confirmação da ligação pendente"
	case "rejected":
		return "Ligação recusada"
	case "ended":
		return "Ligação encerrada"
	case "failed":
		return "Ligação não concluída"
	default:
		if direction == "incoming" {
			return "Ligação recebida"
		}
		return "Ligação realizada"
	}
}
