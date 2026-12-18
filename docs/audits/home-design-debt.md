# Dívida visual em relação ao padrão Home

Este relatório é gerado por `scripts/audits/inventory-home-design-debt.mjs`.

Ele prioriza candidatos a revisão; não substitui inspeção renderizada. Cores que codificam dados, status e gráficos não devem ser removidas mecanicamente.

## Resumo

- Arquivos analisados: 729
- Arquivos com achados: 132
- Achados: 933
- Arquivos protegidos/mistos com achados: 122
- Achados alcançáveis pelo CRM protegido: 918
- Distribuição por superfície: protected-only 789, protected-and-public 129, public-only 14, infraestrutura 1
- P1: 597
- P2: 300
- P3: 36

## Regras

| Prioridade | Regra | Quantidade | Direção |
| --- | --- | ---: | --- |
| P1 | Sombra forte | 15 | Usar shadow-none ou a sombra sutil dos pop-ups globais. |
| P2 | Sombra fora do padrão | 7 | Blocos Home não usam sombra; validar se a elevação é realmente necessária. |
| P1 | Raio acima de 8px | 48 | Blocos usam 8px; controles 6px; microelementos 4px. |
| P1 | Tipografia pesada | 4 | Texto normal usa 300; títulos usam 400. |
| P1 | Cor hardcoded | 530 | Usar tokens --app-* ou cores semânticas do domínio. |
| P2 | Superfície branca/preta fixa | 288 | Usar --app-surface-solid, --app-surface-soft ou --app-surface-hover. |
| P2 | Movimento agressivo | 0 | Remover scale/translate decorativo de cards e ações operacionais. |
| P3 | Caixa alta/tracking | 36 | Preferir texto natural em 10–12px e peso 300. |
| P2 | Blur no painel | 5 | O overlay pode escurecer; o painel deve usar superfície sólida. |

## Arquivos prioritários

### CRM protegido e componentes compartilhados

| Arquivo | Score | Achados | Distribuição |
| --- | ---: | ---: | --- |
| `components/features/site/editor/SiteEditorSections.tsx` | 284 | 77 | hardcoded-color: 65, hardcoded-surface: 12 |
| `components/features/teams/TeamEditorScreen.tsx` | 192 | 55 | hardcoded-color: 41, hardcoded-surface: 14 |
| `components/shared/settings-ui/settings-ui.tsx` | 157 | 47 | hardcoded-color: 30, uppercase-tracking: 1, hardcoded-surface: 14, heavy-shadow: 2 |
| `components/features/schedule/event-sheet/event-form-ui.tsx` | 147 | 42 | hardcoded-color: 32, uppercase-tracking: 1, hardcoded-surface: 9 |
| `components/features/schedule/event-sheet/EventFormSections.tsx` | 141 | 43 | hardcoded-color: 26, hardcoded-surface: 14, uppercase-tracking: 1, heavy-shadow: 2 |
| `components/features/integrations/ai-assistant/AIAssistantIntegrationDialog.tsx` | 104 | 32 | hardcoded-color: 20, hardcoded-surface: 12 |
| `components/features/pipelines/StageSettingsDialog.tsx` | 102 | 35 | hardcoded-color: 16, hardcoded-surface: 19 |
| `components/features/teams/team-editor-ui.tsx` | 97 | 29 | hardcoded-color: 20, uppercase-tracking: 1, hardcoded-surface: 8 |
| `components/features/integrations/integration-dialog/IntegrationDialogShell.tsx` | 96 | 27 | heavy-shadow: 1, hardcoded-color: 20, hardcoded-surface: 5, panel-blur: 1 |
| `components/features/pipelines/stage-movement/ui.tsx` | 92 | 27 | hardcoded-color: 19, hardcoded-surface: 8 |
| `components/features/site/editor/SiteEditorScreen.tsx` | 90 | 28 | hardcoded-color: 17, hardcoded-surface: 11 |
| `components/features/integrations/api-access/ApiAccessIntegrationDialog.tsx` | 80 | 22 | hardcoded-color: 18, hardcoded-surface: 4 |
| `components/features/integrations/portal-dialog/portal-dialog-ui.tsx` | 80 | 21 | hardcoded-color: 18, heavy-shadow: 1, hardcoded-surface: 1, panel-blur: 1 |
| `components/features/automations/AutomationForm.tsx` | 78 | 32 | hardcoded-color: 7, hardcoded-surface: 25 |
| `components/features/properties/property-form/PropertyFormPage.tsx` | 72 | 23 | hardcoded-color: 13, hardcoded-surface: 10 |
| `components/features/site/editor/SiteEditorLists.tsx` | 66 | 19 | hardcoded-color: 14, hardcoded-surface: 5 |
| `components/features/cadences/stage-operational-rules/BrokerPreview.tsx` | 58 | 19 | hardcoded-color: 10, hardcoded-surface: 9 |
| `components/features/site/editor/SiteEditorPreview.tsx` | 58 | 15 | hardcoded-color: 14, hardcoded-surface: 1 |
| `components/features/automations/AutomationsList.tsx` | 50 | 22 | hardcoded-surface: 19, hardcoded-color: 3 |
| `components/shared/SearchableTagPicker.tsx` | 40 | 11 | hardcoded-color: 9, hardcoded-surface: 2 |
| `components/features/integrations/google-site/GoogleSiteIntegrationDialog.tsx` | 40 | 10 | hardcoded-color: 10 |
| `components/features/cadences/stage-operational-rules/AttentionSection.tsx` | 36 | 16 | hardcoded-color: 2, hardcoded-surface: 14 |
| `components/features/marketing/MarketingScopeFilters.tsx` | 30 | 8 | oversized-radius: 2, hardcoded-color: 6 |
| `components/features/properties/PropertyFormScreen.tsx` | 30 | 8 | hardcoded-color: 7, hardcoded-surface: 1 |
| `components/features/schedule/EventSheet.tsx` | 29 | 10 | heavy-shadow: 1, oversized-radius: 1, hardcoded-color: 3, hardcoded-surface: 5 |
| `components/features/cadences/stage-operational-rules/CadenceSection.tsx` | 28 | 11 | hardcoded-color: 3, hardcoded-surface: 8 |
| `components/features/cadences/stage-operational-rules/RuleFields.tsx` | 28 | 9 | hardcoded-color: 5, hardcoded-surface: 4 |
| `components/features/integrations/webhooks/WebhooksIntegrationDialog.tsx` | 26 | 8 | hardcoded-color: 5, hardcoded-surface: 3 |
| `components/features/pipelines/stage-inactivity-alert.tsx` | 22 | 7 | hardcoded-surface: 3, hardcoded-color: 4 |
| `components/features/properties/property-form/sections/PortfolioFields.tsx` | 22 | 7 | hardcoded-color: 4, hardcoded-surface: 3 |
| `components/features/properties/PropertySettingsScreen.tsx` | 21 | 7 | oversized-radius: 7 |
| `components/features/pipelines/stage-movement/StageMovementRules.tsx` | 20 | 6 | hardcoded-color: 4, hardcoded-surface: 2 |
| `components/features/site/DnsVerificationStatus.tsx` | 20 | 6 | hardcoded-color: 4, hardcoded-surface: 2 |
| `components/features/home/HomePublicationCarousel.tsx` | 16 | 8 | hardcoded-surface: 5, panel-blur: 3 |
| `components/features/marketing/MarketingSocialTab.tsx` | 16 | 6 | oversized-radius: 1, uppercase-tracking: 1, heavy-shadow: 1, hardcoded-color: 1, hardcoded-surface: 2 |
| `components/features/properties/FeatureSelector.tsx` | 16 | 5 | hardcoded-color: 3, hardcoded-surface: 2 |
| `components/features/site/DomainConnectionGuide.tsx` | 16 | 5 | hardcoded-color: 3, hardcoded-surface: 2 |
| `components/features/leads/lead-detail/LeadPoolAdminBar.tsx` | 16 | 4 | hardcoded-color: 4 |
| `components/features/cadences/StageOperationalRules.tsx` | 14 | 6 | hardcoded-color: 1, hardcoded-surface: 5 |
| `components/features/marketing/marketing-ui.tsx` | 14 | 4 | oversized-radius: 2, hardcoded-color: 2 |
| `components/features/site/SiteAnalyticsTab.tsx` | 12 | 4 | oversized-radius: 4 |
| `components/features/integrations/chaves-na-mao/ChavesNaMaoIntegrationDialog.tsx` | 12 | 3 | hardcoded-color: 3 |
| `components/features/leads/lead-detail/LeadPoolClaimDialog.tsx` | 12 | 3 | hardcoded-color: 3 |
| `components/features/leads/QueuePoolClaimButton.tsx` | 12 | 3 | hardcoded-color: 3 |
| `components/features/marketing/MarketingCreativeSpotlight.tsx` | 9 | 3 | oversized-radius: 1, hardcoded-color: 1, hardcoded-surface: 1 |
| `components/features/properties/developments/DevelopmentCatalogCard.tsx` | 9 | 3 | oversized-radius: 3 |
| `components/features/properties/property-locations/LocationPanels.tsx` | 9 | 3 | oversized-radius: 3 |
| `components/features/schedule/dashboard/AgendaDashboard.tsx` | 9 | 3 | oversized-radius: 3 |
| `components/features/dashboard/LeadDistributionSection.tsx` | 8 | 4 | uppercase-tracking: 2, oversized-radius: 2 |
| `components/features/pipelines/StageColorPicker.tsx` | 8 | 4 | hardcoded-surface: 4 |

### Todas as superfícies

| Arquivo | Score | Achados | Distribuição |
| --- | ---: | ---: | --- |
| `components/features/site/editor/SiteEditorSections.tsx` | 284 | 77 | hardcoded-color: 65, hardcoded-surface: 12 |
| `components/features/teams/TeamEditorScreen.tsx` | 192 | 55 | hardcoded-color: 41, hardcoded-surface: 14 |
| `components/shared/settings-ui/settings-ui.tsx` | 157 | 47 | hardcoded-color: 30, uppercase-tracking: 1, hardcoded-surface: 14, heavy-shadow: 2 |
| `components/features/schedule/event-sheet/event-form-ui.tsx` | 147 | 42 | hardcoded-color: 32, uppercase-tracking: 1, hardcoded-surface: 9 |
| `components/features/schedule/event-sheet/EventFormSections.tsx` | 141 | 43 | hardcoded-color: 26, hardcoded-surface: 14, uppercase-tracking: 1, heavy-shadow: 2 |
| `components/features/integrations/ai-assistant/AIAssistantIntegrationDialog.tsx` | 104 | 32 | hardcoded-color: 20, hardcoded-surface: 12 |
| `components/features/pipelines/StageSettingsDialog.tsx` | 102 | 35 | hardcoded-color: 16, hardcoded-surface: 19 |
| `components/features/teams/team-editor-ui.tsx` | 97 | 29 | hardcoded-color: 20, uppercase-tracking: 1, hardcoded-surface: 8 |
| `components/features/integrations/integration-dialog/IntegrationDialogShell.tsx` | 96 | 27 | heavy-shadow: 1, hardcoded-color: 20, hardcoded-surface: 5, panel-blur: 1 |
| `components/features/pipelines/stage-movement/ui.tsx` | 92 | 27 | hardcoded-color: 19, hardcoded-surface: 8 |
| `components/features/site/editor/SiteEditorScreen.tsx` | 90 | 28 | hardcoded-color: 17, hardcoded-surface: 11 |
| `components/features/integrations/api-access/ApiAccessIntegrationDialog.tsx` | 80 | 22 | hardcoded-color: 18, hardcoded-surface: 4 |
| `components/features/integrations/portal-dialog/portal-dialog-ui.tsx` | 80 | 21 | hardcoded-color: 18, heavy-shadow: 1, hardcoded-surface: 1, panel-blur: 1 |
| `components/features/automations/AutomationForm.tsx` | 78 | 32 | hardcoded-color: 7, hardcoded-surface: 25 |
| `components/features/properties/property-form/PropertyFormPage.tsx` | 72 | 23 | hardcoded-color: 13, hardcoded-surface: 10 |
| `components/features/site/editor/SiteEditorLists.tsx` | 66 | 19 | hardcoded-color: 14, hardcoded-surface: 5 |
| `components/features/cadences/stage-operational-rules/BrokerPreview.tsx` | 58 | 19 | hardcoded-color: 10, hardcoded-surface: 9 |
| `components/features/site/editor/SiteEditorPreview.tsx` | 58 | 15 | hardcoded-color: 14, hardcoded-surface: 1 |
| `components/features/automations/AutomationsList.tsx` | 50 | 22 | hardcoded-surface: 19, hardcoded-color: 3 |
| `components/shared/SearchableTagPicker.tsx` | 40 | 11 | hardcoded-color: 9, hardcoded-surface: 2 |
| `components/features/integrations/google-site/GoogleSiteIntegrationDialog.tsx` | 40 | 10 | hardcoded-color: 10 |
| `components/features/cadences/stage-operational-rules/AttentionSection.tsx` | 36 | 16 | hardcoded-color: 2, hardcoded-surface: 14 |
| `components/features/marketing/MarketingScopeFilters.tsx` | 30 | 8 | oversized-radius: 2, hardcoded-color: 6 |
| `components/features/properties/PropertyFormScreen.tsx` | 30 | 8 | hardcoded-color: 7, hardcoded-surface: 1 |
| `components/features/schedule/EventSheet.tsx` | 29 | 10 | heavy-shadow: 1, oversized-radius: 1, hardcoded-color: 3, hardcoded-surface: 5 |
| `components/features/cadences/stage-operational-rules/CadenceSection.tsx` | 28 | 11 | hardcoded-color: 3, hardcoded-surface: 8 |
| `components/features/cadences/stage-operational-rules/RuleFields.tsx` | 28 | 9 | hardcoded-color: 5, hardcoded-surface: 4 |
| `components/features/integrations/webhooks/WebhooksIntegrationDialog.tsx` | 26 | 8 | hardcoded-color: 5, hardcoded-surface: 3 |
| `components/features/pipelines/stage-inactivity-alert.tsx` | 22 | 7 | hardcoded-surface: 3, hardcoded-color: 4 |
| `components/features/properties/property-form/sections/PortfolioFields.tsx` | 22 | 7 | hardcoded-color: 4, hardcoded-surface: 3 |
| `components/features/properties/PropertySettingsScreen.tsx` | 21 | 7 | oversized-radius: 7 |
| `components/features/pipelines/stage-movement/StageMovementRules.tsx` | 20 | 6 | hardcoded-color: 4, hardcoded-surface: 2 |
| `components/features/site/DnsVerificationStatus.tsx` | 20 | 6 | hardcoded-color: 4, hardcoded-surface: 2 |
| `components/features/home/HomePublicationCarousel.tsx` | 16 | 8 | hardcoded-surface: 5, panel-blur: 3 |
| `components/features/marketing/MarketingSocialTab.tsx` | 16 | 6 | oversized-radius: 1, uppercase-tracking: 1, heavy-shadow: 1, hardcoded-color: 1, hardcoded-surface: 2 |
| `components/features/properties/FeatureSelector.tsx` | 16 | 5 | hardcoded-color: 3, hardcoded-surface: 2 |
| `components/features/site/DomainConnectionGuide.tsx` | 16 | 5 | hardcoded-color: 3, hardcoded-surface: 2 |
| `components/features/leads/lead-detail/LeadPoolAdminBar.tsx` | 16 | 4 | hardcoded-color: 4 |
| `components/features/cadences/StageOperationalRules.tsx` | 14 | 6 | hardcoded-color: 1, hardcoded-surface: 5 |
| `components/features/marketing/marketing-ui.tsx` | 14 | 4 | oversized-radius: 2, hardcoded-color: 2 |
| `components/features/site/SiteAnalyticsTab.tsx` | 12 | 4 | oversized-radius: 4 |
| `components/features/integrations/chaves-na-mao/ChavesNaMaoIntegrationDialog.tsx` | 12 | 3 | hardcoded-color: 3 |
| `components/features/leads/lead-detail/LeadPoolClaimDialog.tsx` | 12 | 3 | hardcoded-color: 3 |
| `components/features/leads/QueuePoolClaimButton.tsx` | 12 | 3 | hardcoded-color: 3 |
| `components/features/public-site/editorial/EditorialFilters.tsx` | 12 | 3 | hardcoded-color: 3 |
| `components/features/marketing/MarketingCreativeSpotlight.tsx` | 9 | 3 | oversized-radius: 1, hardcoded-color: 1, hardcoded-surface: 1 |
| `components/features/properties/developments/DevelopmentCatalogCard.tsx` | 9 | 3 | oversized-radius: 3 |
| `components/features/properties/property-locations/LocationPanels.tsx` | 9 | 3 | oversized-radius: 3 |
| `components/features/schedule/dashboard/AgendaDashboard.tsx` | 9 | 3 | oversized-radius: 3 |
| `components/features/dashboard/LeadDistributionSection.tsx` | 8 | 4 | uppercase-tracking: 2, oversized-radius: 2 |
