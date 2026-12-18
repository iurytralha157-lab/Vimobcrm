package httpserver

import (
	"net/http"
	"strings"
)

var exactUserErrorMessages = map[string]string{
	"api_key_scopes_not_ready":             "As permissões novas das chaves de API ainda não foram liberadas no servidor. Gere a chave só com “Criar leads” ou fale com o suporte.",
	"api_scope_denied":                     "Esta chave de API não tem permissão para isso. Ligue a permissão na chave, em Integrações › API.",
	"api_key_owner_unavailable":            "Quem criou esta chave de API não tem mais acesso à conta. Gere uma chave nova com um usuário ativo.",
	"analytics_failed":                     "Não foi possível carregar os indicadores. Tente novamente.",
	"ai_autoreply_disabled":                "A resposta automática da IA ainda não está configurada.",
	"automation_execution_already_active":  "Este lead já possui uma automação em execução.",
	"automation_execution_not_cancellable": "Esta execução já terminou e não pode mais ser cancelada.",
	"automation_flow_in_use":               "Esta automação possui uma execução ativa e ainda não pode ser alterada.",
	"automation_media_in_use":              "Este arquivo está sendo usado por uma automação ativa.",
	"automation_misconfigured":             "A automação está incompleta ou configurada incorretamente.",
	"billing_access_required":              "Regularize a assinatura para continuar usando os recursos da plataforma.",
	"empty_body":                           "Nenhum dado foi enviado na solicitação.",
	"financial_module_unavailable":         "O módulo financeiro não está disponível para esta organização.",
	"gamification_schema_not_ready":        "A gamificação ainda não está pronta para esta organização.",
	"integration_function_not_allowed":     "Esta função de integração não está disponível.",
	"invitation_already_pending":           "Já existe um convite pendente para este usuário nesta imobiliária.",
	"invitation_email_failed":              "Não foi possível enviar o convite por e-mail. Verifique a configuração de envio.",
	"invitation_email_missing":             "Este convite não possui um e-mail para reenvio.",
	"invitation_operation_in_progress":     "Este convite já está sendo processado. Aguarde e tente novamente.",
	"invitation_user_already_member":       "Este usuário já está cadastrado na sua imobiliária.",
	"lead_already_exists":                  "Este lead já está cadastrado.",
	"lead_cadence_completion_conflict":     "Esta tarefa já foi concluída com outro resultado. Atualize a cadência e revise suas anotações.",
	"lead_feedback_command_conflict":       "Esta tentativa de feedback já foi registrada com outro conteúdo. Preserve suas anotações e inicie um novo envio.",
	"lead_feedback_storage_unavailable":    "O registro seguro de feedback ainda não está disponível. Preserve suas anotações e tente novamente mais tarde.",
	"lead_move_destination_unavailable":    "A coluna ou o funil de destino não está mais disponível. Atualize a Pipeline e escolha uma coluna ativa.",
	"lead_move_configuration_conflict":     "A coluna de destino tem regras de Ganho/Perdido incompatíveis. Peça a um gestor para revisar a coluna e suas automações.",
	"lead_linked_property_invalid":         "O imóvel vinculado não está disponível nesta organização. Revise o vínculo antes de alterar o resultado do lead.",
	"lead_creation_workflow_unavailable":   "A criação de contatos ganhos ainda precisa da atualização do fluxo comercial. Nenhum contato foi gravado; preserve os dados e contate o administrador.",
	"lead_destination_unavailable":         "O funil selecionado precisa ter uma coluna ativa. Revise o destino do lead e tente novamente.",
	"lead_destination_busy":                "O destino do lead está sendo alterado em outra sessão. Aguarde e revise a coluna antes de tentar novamente.",
	"lead_realtime_busy":                   "A atualização do lead está temporariamente ocupada. Aguarde um instante e tente novamente.",
	"lead_intake_destination_unavailable":  "Não foi possível receber o contato neste momento. Tente novamente mais tarde.",
	"lead_phone_conflict":                  "Já existe um lead cadastrado com este telefone.",
	"marketing_capacity_unavailable":       "O serviço de dados atingiu o limite temporário de conexões. Aguarde alguns instantes e tente novamente.",
	"marketing_query_timeout":              "A consulta de Marketing demorou mais que o esperado. Aguarde alguns instantes e tente novamente.",
	"marketing_schema_unavailable":         "A estrutura de dados de Marketing ainda não está disponível neste ambiente.",
	"marketing_sync_in_progress":           "Já existe uma sincronização de Marketing em andamento para esta organização.",
	"meta_app_secret_missing":              "A chave secreta da Meta ainda não foi configurada.",
	"meta_crm_dataset_unavailable":         "Este Dataset não está disponível para esta organização.",
	"meta_verify_token_missing":            "O token de verificação da Meta ainda não foi configurado.",
	"method_not_allowed":                   "Esta ação não é permitida neste endereço.",
	"module_unavailable":                   "Este módulo não está disponível para esta organização.",
	"organization_access_denied":           "Você não tem acesso a esta organização.",
	"organization_required":                "Não foi possível identificar a organização. Atualize a página e tente novamente.",
	"permission_denied":                    "Você não tem permissão para realizar esta ação.",
	"permission_storage_unavailable":       "O armazenamento de permissões ainda não está disponível.",
	"pipeline_has_leads":                   "Esta pipeline possui leads e não pode ser excluída.",
	"portal_module_unavailable":            "O módulo de portais não está disponível para esta organização.",
	"site_contact_rate_limited":            "Muitas tentativas. Aguarde um minuto e tente novamente.",
	"property_has_linked_leads":            "N\u00e3o \u00e9 poss\u00edvel excluir este im\u00f3vel porque h\u00e1 leads vinculados a ele. Desvincule o im\u00f3vel desses leads e tente novamente.",
	"property_location_identity_conflict":  "J\u00e1 existe uma cidade, bairro ou condom\u00ednio com os mesmos dados, possivelmente desativado. Reative o cadastro existente ou use dados diferentes.",
	"streaming_not_supported":              "A atualização em tempo real não está disponível neste ambiente.",
	"tag_already_exists":                   "Já existe uma tag com este nome.",
	"tag_name_already_exists":              "Já existe uma tag com este nome. Escolha outro nome ou use a tag existente.",
	"tag_changed":                          "Esta tag foi alterada por outra pessoa. Atualize os dados e revise sua alteração antes de salvar.",
	"tag_in_use":                           "Esta tag está sendo usada em uma configuração. Remova os vínculos indicados antes de excluí-la.",
	"invalid_creation_key":                 "Não foi possível identificar esta tentativa de criação. Reabra o formulário e tente novamente.",
	"creation_key_conflict":                "Esta tentativa já foi registrada com outros dados. Atualize a lista antes de iniciar uma nova criação.",
	"create_result_unavailable":            "O cadastro desta tentativa já foi removido. Atualize a lista antes de iniciar uma nova criação.",
	"management_create_key_required":       "Reabra o formulário para identificar esta tentativa de criação.",
	"management_create_conflict":           "Esta tentativa de criação já foi registrada. Atualize a lista e confira o cadastro antes de tentar novamente.",
	"round_robin_revision_required":        "Atualize os dados da fila antes de alterar sua configuração.",
	"round_robin_revision_conflict":        "Esta fila foi alterada por outra pessoa. Atualize os dados e revise seu rascunho antes de salvar.",
	"round_robin_busy":                     "A fila está sendo alterada em outra sessão. Aguarde e revise o destino antes de tentar novamente.",
	"team_revision_conflict":               "Esta equipe foi alterada por outra pessoa. Atualize os dados e revise seu rascunho antes de salvar.",
	"round_robin_pending_whatsapp_intake":  "Esta fila ainda possui entradas do WhatsApp aguardando processamento ou revisão. Aguarde a conclusão antes de excluí-la.",
	"team_in_use":                          "Não é possível excluir esta equipe porque ela está sendo usada em uma fila de distribuição. Remova-a da fila antes de tentar novamente.",
	"tenant_resolution_failed":             "Não foi possível identificar a organização. Atualize a página e tente novamente.",
	"unauthorized":                         "Sua sessão expirou ou não é válida. Entre novamente.",
	"user_conflict":                        "Já existe um usuário cadastrado com esses dados.",
	"user_team_membership_changed":         "As equipes deste usuário mudaram durante a exclusão. Atualize a página e tente novamente.",
	"user_inactive":                        "Este usuário está inativo.",
	"whatsapp_provider_failed":             "O WhatsApp não respondeu à solicitação. Tente novamente.",
	"whatsapp_feature_unavailable":         "Este recurso do WhatsApp não está disponível.",
	"whatsapp_webhook_session_mismatch":    "A conexão do WhatsApp recebida não corresponde à sessão configurada.",
}

var leadPropertyUnavailableMessages = map[string]string{
	"Este imovel ja esta reservado. Consulte o administrador antes de marcar o lead como ganho.":             "O imóvel selecionado já está reservado. Consulte o administrador antes de marcar o lead como ganho.",
	"Este imovel ja esta vendido e nao pode ser marcado como ganho.":                                         "O imóvel selecionado já está vendido. Confira o cadastro antes de marcar o lead como ganho.",
	"Este imovel ja esta alugado e nao pode ser marcado como ganho.":                                         "O imóvel selecionado já está alugado. Confira o cadastro antes de marcar o lead como ganho.",
	"Este imovel esta em rascunho e nao pode ser marcado como ganho.":                                        "O imóvel selecionado está em rascunho. Confira o cadastro antes de marcar o lead como ganho.",
	"Este imovel esta arquivado e nao pode ser marcado como ganho.":                                          "O imóvel selecionado está arquivado. Confira o cadastro antes de marcar o lead como ganho.",
	"Este imóvel pertence ao espelho de um empreendimento. Faça a reserva pela unidade vinculada.":           "Este imóvel está vinculado a uma unidade de empreendimento. Faça a reserva nessa unidade.",
	"Este imóvel pertence ao espelho de um empreendimento. Reabra a disponibilidade pela unidade vinculada.": "Este imóvel está vinculado a uma unidade de empreendimento. Reabra a disponibilidade nessa unidade.",
	"O imóvel de interesse está sendo alterado. Aguarde e tente novamente.":                                  "O imóvel de interesse está sendo alterado. Aguarde e tente novamente.",
}

func userFacingErrorMessage(code string, original string, status int) string {
	code = strings.ToLower(strings.TrimSpace(code))
	if message := exactUserErrorMessages[code]; message != "" {
		return message
	}
	if code == "lead_property_unavailable" && status == http.StatusConflict {
		if message := leadPropertyUnavailableMessages[strings.TrimSpace(original)]; message != "" {
			return message
		}
		return "Não foi possível concluir a operação com este imóvel. Confira o cadastro do imóvel e tente novamente."
	}

	// Business conflicts may contain useful context such as the existing queue name.
	if code == "round_robin_condition_conflict" || code == "team_in_active_queue" {
		return strings.TrimSpace(original)
	}
	normalizedOriginal := strings.ToLower(original)
	if code == "invalid_round_robin_input" {
		if _, teams, ok := strings.Cut(original, "automatic redistribution team is inactive: "); ok && strings.TrimSpace(teams) != "" {
			return "A equipe " + strings.TrimSpace(teams) + " desta fila está desativada, então a fila fica sem corretores para a redistribuição. Ative a equipe em Gestão › Equipes ou desligue a redistribuição desta fila."
		}
	}
	if code == "invalid_round_robin_input" && strings.Contains(normalizedOriginal, "automatic redistribution requires at least two active eligible users") {
		return "A redistribuição automática precisa de pelo menos dois corretores ativos. Adicione outro corretor ou desative a redistribuição."
	}
	if code == "invalid_round_robin_input" && strings.Contains(normalizedOriginal, "whatsapp message distribution") && strings.Contains(normalizedOriginal, "required check-in") {
		return "O check-in obrigatório ainda não é compatível com esta regra do WhatsApp. Desative essa configuração para ativar a fila."
	}
	if code == "invalid_round_robin_input" && strings.Contains(normalizedOriginal, "whatsapp message distribution") && strings.Contains(normalizedOriginal, "requires team entries") {
		return "Não foi possível validar os participantes desta fila. Revise os corretores e as equipes e tente novamente."
	}
	if code == "invalid_round_robin_input" && strings.Contains(normalizedOriginal, "whatsapp message distribution") {
		return "Para ativar esta regra do WhatsApp, escolha uma conexão válida e ativa."
	}
	if code == "invalid_lead_input" && strings.Contains(normalizedOriginal, "managed whatsapp message distribution") {
		return "Este lead pertence a uma campanha do WhatsApp e não pode usar a redistribuição genérica. Você ainda pode transferi-lo manualmente para outro corretor."
	}
	if strings.HasPrefix(code, "no_") && strings.HasSuffix(code, "_changes") {
		return "Nenhuma alteração foi informada."
	}
	if strings.Contains(code, "limit_exceeded") || strings.HasSuffix(code, "_rate_limited") {
		return "O limite desta operação foi atingido. Aguarde e tente novamente."
	}
	if strings.HasSuffix(code, "_body_too_large") || code == "body_too_large" {
		return "O conteúdo enviado é muito grande. Reduza o tamanho e tente novamente."
	}
	if strings.HasPrefix(code, "invalid_") {
		if strings.Contains(code, "token") || strings.Contains(code, "auth") {
			return "A autenticação informada é inválida."
		}
		if strings.Contains(code, "reference") {
			return "Uma ou mais informações relacionadas são inválidas ou não pertencem a esta organização."
		}
		return "Os dados informados são inválidos. Revise os campos e tente novamente."
	}
	if strings.HasSuffix(code, "_unauthorized") || strings.HasSuffix(code, "_verification_failed") {
		return "Não foi possível validar a autenticação desta solicitação."
	}
	if strings.HasSuffix(code, "_not_found") {
		return "O registro solicitado não foi encontrado. Ele pode ter sido removido."
	}
	if strings.HasSuffix(code, "_not_configured") || strings.HasSuffix(code, "_unavailable") {
		return "Este recurso não está disponível ou ainda não foi configurado."
	}
	if strings.HasSuffix(code, "_missing") {
		return "Uma configuração necessária ainda não foi informada."
	}
	if strings.HasSuffix(code, "_already_exists") || strings.HasSuffix(code, "_conflict") {
		return "Já existe um registro com essas informações."
	}
	if strings.HasSuffix(code, "_not_retryable") {
		return "Esta operação não pode ser repetida com segurança."
	}
	if strings.HasSuffix(code, "_operation_failed") || strings.HasSuffix(code, "_storage_failed") ||
		strings.HasSuffix(code, "_auth_failed") || strings.HasSuffix(code, "_enqueue_failed") ||
		strings.HasSuffix(code, "_dispatch_failed") {
		return "Não foi possível concluir a operação. Tente novamente."
	}

	switch status {
	case http.StatusUnauthorized:
		return "Sua sessão expirou ou não é válida. Entre novamente."
	case http.StatusForbidden:
		return "Você não tem permissão para realizar esta ação."
	case http.StatusNotFound:
		return "O registro solicitado não foi encontrado."
	case http.StatusRequestEntityTooLarge:
		return "O conteúdo enviado é muito grande. Reduza o tamanho e tente novamente."
	case http.StatusTooManyRequests:
		return "Muitas tentativas. Aguarde um momento e tente novamente."
	}
	if status >= http.StatusInternalServerError {
		return "Não foi possível concluir a operação. Tente novamente."
	}

	message := strings.TrimSpace(original)
	if message == "" {
		return "Não foi possível concluir a operação. Tente novamente."
	}
	return message
}
