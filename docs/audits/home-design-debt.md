# Dívida visual em relação ao padrão Home

Este relatório é gerado por `scripts/audits/inventory-home-design-debt.mjs`.

Ele prioriza candidatos a revisão; não substitui inspeção renderizada. Cores que codificam dados, status e gráficos não devem ser removidas mecanicamente.

## Resumo

- Arquivos analisados: 724
- Arquivos com achados: 103
- Achados: 599
- Arquivos protegidos/mistos com achados: 92
- Achados alcançáveis pelo CRM protegido: 583
- Distribuição por superfície: protected-only 461, protected-and-public 122, public-only 14, infraestrutura 2
- P1: 414
- P2: 149
- P3: 36

## Regras

| Prioridade | Regra | Quantidade | Direção |
| --- | --- | ---: | --- |
| P1 | Sombra forte | 12 | Usar shadow-none ou a sombra sutil dos pop-ups globais. |
| P2 | Sombra fora do padrão | 7 | Blocos Home não usam sombra; validar se a elevação é realmente necessária. |
| P1 | Raio acima de 8px | 51 | Blocos usam 8px; controles 6px; microelementos 4px. |
| P1 | Tipografia pesada | 4 | Texto normal usa 300; títulos usam 400. |
| P1 | Cor hardcoded | 347 | Usar tokens --app-* ou cores semânticas do domínio. |
| P2 | Superfície branca/preta fixa | 139 | Usar --app-surface-solid, --app-surface-soft ou --app-surface-hover. |
| P2 | Movimento agressivo | 0 | Remover scale/translate decorativo de cards e ações operacionais. |
| P3 | Caixa alta/tracking | 36 | Preferir texto natural em 10–12px e peso 300. |
| P2 | Blur no painel | 3 | O overlay pode escurecer; o painel deve usar superfície sólida. |

## Arquivos prioritários

### CRM protegido e componentes compartilhados

| Arquivo | Score | Achados | Distribuição |
| --- | ---: | ---: | --- |
| `components/features/site/editor/SiteEditorSections.tsx` | 284 | 77 | hardcoded-color: 65, hardcoded-surface: 12 |
| `components/features/teams/TeamEditorScreen.tsx` | 192 | 55 | hardcoded-color: 41, hardcoded-surface: 14 |
| `components/features/site/editor/site-editor-ui.tsx` | 157 | 47 | hardcoded-color: 30, uppercase-tracking: 1, hardcoded-surface: 14, heavy-shadow: 2 |
| `components/features/schedule/event-sheet/event-form-ui.tsx` | 147 | 42 | hardcoded-color: 32, uppercase-tracking: 1, hardcoded-surface: 9 |
| `components/features/schedule/event-sheet/EventFormSections.tsx` | 141 | 43 | hardcoded-color: 26, hardcoded-surface: 14, uppercase-tracking: 1, heavy-shadow: 2 |
| `components/features/teams/team-editor-ui.tsx` | 97 | 29 | hardcoded-color: 20, uppercase-tracking: 1, hardcoded-surface: 8 |
| `components/features/site/editor/SiteEditorScreen.tsx` | 90 | 28 | hardcoded-color: 17, hardcoded-surface: 11 |
| `components/features/properties/property-form/PropertyFormPage.tsx` | 72 | 23 | hardcoded-color: 13, hardcoded-surface: 10 |
| `components/features/site/editor/SiteEditorLists.tsx` | 66 | 19 | hardcoded-color: 14, hardcoded-surface: 5 |
| `components/features/site/editor/SiteEditorPreview.tsx` | 58 | 15 | hardcoded-color: 14, hardcoded-surface: 1 |
| `components/shared/SearchableTagPicker.tsx` | 40 | 11 | hardcoded-color: 9, hardcoded-surface: 2 |
| `components/features/marketing/MarketingScopeFilters.tsx` | 30 | 8 | oversized-radius: 2, hardcoded-color: 6 |
| `components/features/properties/PropertyFormScreen.tsx` | 30 | 8 | hardcoded-color: 7, hardcoded-surface: 1 |
| `components/features/schedule/EventSheet.tsx` | 29 | 10 | heavy-shadow: 1, oversized-radius: 1, hardcoded-color: 3, hardcoded-surface: 5 |
| `components/features/properties/property-form/sections/PortfolioFields.tsx` | 22 | 7 | hardcoded-color: 4, hardcoded-surface: 3 |
| `components/features/properties/PropertySettingsScreen.tsx` | 21 | 7 | oversized-radius: 7 |
| `components/features/site/DnsVerificationStatus.tsx` | 20 | 6 | hardcoded-color: 4, hardcoded-surface: 2 |
| `components/features/integrations/MetaFormConfigDialog.tsx` | 17 | 7 | uppercase-tracking: 2, hardcoded-color: 2, hardcoded-surface: 2, oversized-radius: 1 |
| `components/features/home/HomePublicationCarousel.tsx` | 16 | 8 | hardcoded-surface: 5, panel-blur: 3 |
| `components/features/marketing/MarketingSocialTab.tsx` | 16 | 6 | oversized-radius: 1, uppercase-tracking: 1, heavy-shadow: 1, hardcoded-color: 1, hardcoded-surface: 2 |
| `components/features/properties/FeatureSelector.tsx` | 16 | 5 | hardcoded-color: 3, hardcoded-surface: 2 |
| `components/features/site/DomainConnectionGuide.tsx` | 16 | 5 | hardcoded-color: 3, hardcoded-surface: 2 |
| `components/features/marketing/marketing-ui.tsx` | 14 | 4 | oversized-radius: 2, hardcoded-color: 2 |
| `components/features/site/SiteAnalyticsTab.tsx` | 12 | 4 | oversized-radius: 4 |
| `components/features/integrations/MetaIntegrationSettings.tsx` | 9 | 5 | oversized-radius: 2, uppercase-tracking: 3 |
| `components/features/marketing/MarketingCreativeSpotlight.tsx` | 9 | 3 | oversized-radius: 1, hardcoded-color: 1, hardcoded-surface: 1 |
| `components/features/properties/developments/DevelopmentCatalogCard.tsx` | 9 | 3 | oversized-radius: 3 |
| `components/features/properties/property-locations/LocationPanels.tsx` | 9 | 3 | oversized-radius: 3 |
| `components/features/schedule/dashboard/AgendaDashboard.tsx` | 9 | 3 | oversized-radius: 3 |
| `components/features/dashboard/LeadDistributionSection.tsx` | 8 | 4 | uppercase-tracking: 2, oversized-radius: 2 |
| `components/features/site/VisitorMap.tsx` | 8 | 4 | medium-shadow: 4 |
| `components/features/properties/property-form/sections/StructureSection.tsx` | 8 | 3 | hardcoded-color: 1, hardcoded-surface: 2 |
| `components/features/properties/property-form/PropertyFormFields.tsx` | 8 | 2 | hardcoded-color: 2 |
| `components/shared/forms/EditorDialogWorkspace.tsx` | 8 | 2 | hardcoded-color: 2 |
| `components/features/leads/SdrDistributionButton.tsx` | 7 | 5 | medium-shadow: 2, uppercase-tracking: 3 |
| `components/features/admin/home-publications/PublicationImageField.tsx` | 6 | 2 | hardcoded-color: 1, hardcoded-surface: 1 |
| `components/features/dashboard/DashboardKpis.tsx` | 6 | 2 | oversized-radius: 2 |
| `components/features/dashboard/DashboardScreen.tsx` | 6 | 2 | oversized-radius: 2 |
| `components/features/integrations/marketing-connections/MarketingConnectionsScreen.tsx` | 6 | 2 | oversized-radius: 2 |
| `components/features/marketing/MarketingMediaTab.tsx` | 6 | 2 | hardcoded-color: 1, hardcoded-surface: 1 |
| `components/features/properties/property-form/sections/ValuesSection.tsx` | 6 | 2 | hardcoded-color: 1, hardcoded-surface: 1 |
| `components/features/whatsapp/ScrollToLatestButton.tsx` | 6 | 2 | heavy-shadow: 1, hardcoded-surface: 1 |
| `components/features/contacts/contacts-screen/ContactsLeadActionDialog.tsx` | 4 | 2 | oversized-radius: 1, uppercase-tracking: 1 |
| `components/features/schedule/CalendarView.tsx` | 4 | 2 | hardcoded-surface: 2 |
| `components/features/whatsapp/MediaViewer.tsx` | 4 | 2 | hardcoded-surface: 2 |
| `components/features/chat/FloatingChatButton.tsx` | 4 | 1 | heavy-shadow: 1 |
| `components/features/chat/FloatingConversationFilters.tsx` | 4 | 1 | heavy-shadow: 1 |
| `components/features/contacts/ContactCard.tsx` | 4 | 1 | hardcoded-color: 1 |
| `components/features/contacts/contacts-screen/ContactsList.tsx` | 4 | 1 | hardcoded-color: 1 |
| `components/features/leads/lead-detail/LeadTagPickerContent.tsx` | 4 | 1 | hardcoded-color: 1 |

### Todas as superfícies

| Arquivo | Score | Achados | Distribuição |
| --- | ---: | ---: | --- |
| `components/features/site/editor/SiteEditorSections.tsx` | 284 | 77 | hardcoded-color: 65, hardcoded-surface: 12 |
| `components/features/teams/TeamEditorScreen.tsx` | 192 | 55 | hardcoded-color: 41, hardcoded-surface: 14 |
| `components/features/site/editor/site-editor-ui.tsx` | 157 | 47 | hardcoded-color: 30, uppercase-tracking: 1, hardcoded-surface: 14, heavy-shadow: 2 |
| `components/features/schedule/event-sheet/event-form-ui.tsx` | 147 | 42 | hardcoded-color: 32, uppercase-tracking: 1, hardcoded-surface: 9 |
| `components/features/schedule/event-sheet/EventFormSections.tsx` | 141 | 43 | hardcoded-color: 26, hardcoded-surface: 14, uppercase-tracking: 1, heavy-shadow: 2 |
| `components/features/teams/team-editor-ui.tsx` | 97 | 29 | hardcoded-color: 20, uppercase-tracking: 1, hardcoded-surface: 8 |
| `components/features/site/editor/SiteEditorScreen.tsx` | 90 | 28 | hardcoded-color: 17, hardcoded-surface: 11 |
| `components/features/properties/property-form/PropertyFormPage.tsx` | 72 | 23 | hardcoded-color: 13, hardcoded-surface: 10 |
| `components/features/site/editor/SiteEditorLists.tsx` | 66 | 19 | hardcoded-color: 14, hardcoded-surface: 5 |
| `components/features/site/editor/SiteEditorPreview.tsx` | 58 | 15 | hardcoded-color: 14, hardcoded-surface: 1 |
| `components/shared/SearchableTagPicker.tsx` | 40 | 11 | hardcoded-color: 9, hardcoded-surface: 2 |
| `components/features/marketing/MarketingScopeFilters.tsx` | 30 | 8 | oversized-radius: 2, hardcoded-color: 6 |
| `components/features/properties/PropertyFormScreen.tsx` | 30 | 8 | hardcoded-color: 7, hardcoded-surface: 1 |
| `components/features/schedule/EventSheet.tsx` | 29 | 10 | heavy-shadow: 1, oversized-radius: 1, hardcoded-color: 3, hardcoded-surface: 5 |
| `components/features/properties/property-form/sections/PortfolioFields.tsx` | 22 | 7 | hardcoded-color: 4, hardcoded-surface: 3 |
| `components/features/properties/PropertySettingsScreen.tsx` | 21 | 7 | oversized-radius: 7 |
| `components/features/site/DnsVerificationStatus.tsx` | 20 | 6 | hardcoded-color: 4, hardcoded-surface: 2 |
| `components/features/integrations/MetaFormConfigDialog.tsx` | 17 | 7 | uppercase-tracking: 2, hardcoded-color: 2, hardcoded-surface: 2, oversized-radius: 1 |
| `components/features/home/HomePublicationCarousel.tsx` | 16 | 8 | hardcoded-surface: 5, panel-blur: 3 |
| `components/features/marketing/MarketingSocialTab.tsx` | 16 | 6 | oversized-radius: 1, uppercase-tracking: 1, heavy-shadow: 1, hardcoded-color: 1, hardcoded-surface: 2 |
| `components/features/properties/FeatureSelector.tsx` | 16 | 5 | hardcoded-color: 3, hardcoded-surface: 2 |
| `components/features/site/DomainConnectionGuide.tsx` | 16 | 5 | hardcoded-color: 3, hardcoded-surface: 2 |
| `components/features/marketing/marketing-ui.tsx` | 14 | 4 | oversized-radius: 2, hardcoded-color: 2 |
| `components/features/site/SiteAnalyticsTab.tsx` | 12 | 4 | oversized-radius: 4 |
| `components/features/public-site/editorial/EditorialFilters.tsx` | 12 | 3 | hardcoded-color: 3 |
| `components/features/integrations/MetaIntegrationSettings.tsx` | 9 | 5 | oversized-radius: 2, uppercase-tracking: 3 |
| `components/features/marketing/MarketingCreativeSpotlight.tsx` | 9 | 3 | oversized-radius: 1, hardcoded-color: 1, hardcoded-surface: 1 |
| `components/features/properties/developments/DevelopmentCatalogCard.tsx` | 9 | 3 | oversized-radius: 3 |
| `components/features/properties/property-locations/LocationPanels.tsx` | 9 | 3 | oversized-radius: 3 |
| `components/features/schedule/dashboard/AgendaDashboard.tsx` | 9 | 3 | oversized-radius: 3 |
| `components/features/dashboard/LeadDistributionSection.tsx` | 8 | 4 | uppercase-tracking: 2, oversized-radius: 2 |
| `components/features/site/VisitorMap.tsx` | 8 | 4 | medium-shadow: 4 |
| `components/features/properties/property-form/sections/StructureSection.tsx` | 8 | 3 | hardcoded-color: 1, hardcoded-surface: 2 |
| `components/features/properties/property-form/PropertyFormFields.tsx` | 8 | 2 | hardcoded-color: 2 |
| `components/features/public-site/editorial/EditorialGallery.tsx` | 8 | 2 | hardcoded-color: 2 |
| `components/features/public-site/editorial/EditorialPages.tsx` | 8 | 2 | hardcoded-color: 2 |
| `components/features/public-site/editorial/EditorialPropertyDetail.tsx` | 8 | 2 | hardcoded-color: 2 |
| `components/shared/forms/EditorDialogWorkspace.tsx` | 8 | 2 | hardcoded-color: 2 |
| `components/features/leads/SdrDistributionButton.tsx` | 7 | 5 | medium-shadow: 2, uppercase-tracking: 3 |
| `components/features/admin/home-publications/PublicationImageField.tsx` | 6 | 2 | hardcoded-color: 1, hardcoded-surface: 1 |
| `components/features/dashboard/DashboardKpis.tsx` | 6 | 2 | oversized-radius: 2 |
| `components/features/dashboard/DashboardScreen.tsx` | 6 | 2 | oversized-radius: 2 |
| `components/features/integrations/marketing-connections/MarketingConnectionsScreen.tsx` | 6 | 2 | oversized-radius: 2 |
| `components/features/marketing/MarketingMediaTab.tsx` | 6 | 2 | hardcoded-color: 1, hardcoded-surface: 1 |
| `components/features/properties/property-form/sections/ValuesSection.tsx` | 6 | 2 | hardcoded-color: 1, hardcoded-surface: 1 |
| `components/features/whatsapp/ScrollToLatestButton.tsx` | 6 | 2 | heavy-shadow: 1, hardcoded-surface: 1 |
| `components/features/contacts/contacts-screen/ContactsLeadActionDialog.tsx` | 4 | 2 | oversized-radius: 1, uppercase-tracking: 1 |
| `components/features/schedule/CalendarView.tsx` | 4 | 2 | hardcoded-surface: 2 |
| `components/features/whatsapp/MediaViewer.tsx` | 4 | 2 | hardcoded-surface: 2 |
| `components/features/chat/FloatingChatButton.tsx` | 4 | 1 | heavy-shadow: 1 |
