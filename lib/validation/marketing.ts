import { z } from "zod";

import { apiEnvelopeSchema, nonNegativeIntegerSchema } from "./common";
import { filterTextSchema, MAX_LEAD_SOURCE_FILTER_LENGTH } from './filter-text';

const finiteNumberSchema = z.number().finite();
const finiteIntegerSchema = z.number().int().finite();
const nullableMetricSchema = finiteNumberSchema.nullable();
const nullableTextSchema = z.string().trim().max(20_000).nullable();
const providerIdSchema = filterTextSchema(255, 1);
const calendarDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return (
      Number.isFinite(parsed.getTime()) &&
      parsed.toISOString().slice(0, 10) === value
    );
  }, "Data inválida");

function optionalQueryText(maxLength: number) {
  return z.preprocess((value) => {
    if (value === null || value === undefined) return undefined;
    if (typeof value !== "string") return value;
    const normalized = value.trim();
    return !normalized || normalized.toLowerCase() === "all"
      ? undefined
      : normalized;
  }, filterTextSchema(maxLength, 1).optional());
}

function optionalQueryUUID() {
  return z.preprocess((value) => {
    if (value === null || value === undefined) return undefined;
    if (typeof value !== "string") return value;
    const normalized = value.trim();
    return !normalized || normalized.toLowerCase() === "all"
      ? undefined
      : normalized;
  }, z.string().regex(z.regexes.guid, "Invalid uuid").optional());
}

const optionalCampaignIdsSchema = z.array(providerIdSchema).max(50)
  .transform((ids) => [...new Set(ids)].sort()).nullish().transform((ids) => ids ?? undefined);

export const metaInsightsQuerySchema = z.object({
  dateFrom: calendarDateSchema.optional(),
  dateTo: calendarDateSchema.optional(),
  campaignId: optionalQueryText(255),
  campaignIds: optionalCampaignIdsSchema,
  adSetId: optionalQueryText(255),
  adId: optionalQueryText(255),
}).strict().refine((query) => (!query.dateFrom && !query.dateTo) || Boolean(query.dateFrom && query.dateTo && query.dateFrom <= query.dateTo), { path: ['dateTo'], message: 'Informe um período completo e válido' });

function optionalQueryUUIDList(maxItems = 50) {
  return z.preprocess((value) => {
    if (value === null || value === undefined) return undefined;
    if (typeof value !== "string") return value;
    const normalized = Array.from(
      new Set(value.split(",").map((item) => item.trim()).filter(Boolean)),
    );
    return normalized.length > 0 ? normalized.join(",") : undefined;
  }, z.string().max(maxItems * 37).optional().superRefine((value, context) => {
    if (!value) return;
    const values = value.split(",");
    if (values.length > maxItems) {
      context.addIssue({
        code: z.ZodIssueCode.too_big,
        maximum: maxItems,
        origin: "array",
        inclusive: true,
        message: `Selecione no máximo ${maxItems} tags`,
      });
      return;
    }
    values.forEach((item, index) => {
      if (!z.string().regex(z.regexes.guid, "Invalid uuid").safeParse(item).success) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: [index],
          message: "Tag inválida",
        });
      }
    });
  }));
}

export const campaignInsightsQuerySchema = z
  .object({
    dateFrom: calendarDateSchema,
    dateTo: calendarDateSchema,
    teamId: optionalQueryUUID(),
    pipelineId: optionalQueryUUID(),
    userId: z.preprocess((value) => value === null || value === undefined || value === 'all' || value === '' ? undefined : value,
      z.union([z.string().trim().regex(z.regexes.guid, "Invalid uuid"), z.literal('unassigned')]).optional()),
    source: optionalQueryText(MAX_LEAD_SOURCE_FILTER_LENGTH),
    accountId: optionalQueryText(255),
    objective: optionalQueryText(255),
    pageId: optionalQueryText(255),
    campaignId: optionalQueryText(255),
    campaignIds: optionalCampaignIdsSchema,
    adSetId: optionalQueryText(255),
    adId: optionalQueryText(255),
    tagIds: optionalQueryUUIDList(),
    tagId: optionalQueryUUID(),
    dealStatus: z.preprocess(
      (value) => {
        if (value === null || value === undefined) return undefined;
        if (typeof value !== "string") return value;
        const normalized = value.trim().toLowerCase();
        return !normalized || normalized === "all" ? undefined : normalized;
      },
      z.enum(["open", "won", "lost"]).optional(),
    ),
  })
  .strict()
  .superRefine((query, context) => {
    const start = new Date(`${query.dateFrom}T00:00:00.000Z`);
    const end = new Date(`${query.dateTo}T00:00:00.000Z`);

    if (end < start) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["dateTo"],
        message: "A data final deve ser igual ou posterior à inicial",
      });
      return;
    }

    if (end.getTime() - start.getTime() > 365 * 24 * 60 * 60 * 1_000) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["dateTo"],
        message: "O período não pode ultrapassar 366 dias",
      });
    }
  });

export const metaMarketingSyncInputSchema = z
  .object({
    date_start: calendarDateSchema,
    date_stop: calendarDateSchema,
  })
  .strict()
  .superRefine((input, context) => {
    const start = new Date(`${input.date_start}T00:00:00.000Z`);
    const end = new Date(`${input.date_stop}T00:00:00.000Z`);
    if (end < start) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["date_stop"],
        message: "A data final deve ser igual ou posterior à inicial",
      });
      return;
    }
    if (end.getTime() - start.getTime() > 89 * 24 * 60 * 60 * 1_000) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["date_stop"],
        message: "Cada sincronização pode abranger no máximo 90 dias",
      });
    }
  });

export const metaMarketingSyncResponseSchema = z
  .object({
    success: z.boolean().optional().default(true),
    synced: nonNegativeIntegerSchema.optional().default(0),
    media_synced: nonNegativeIntegerSchema.optional().default(0),
    social_synced: nonNegativeIntegerSchema.optional().default(0),
    errors: z
      .array(z.string().trim().min(1).max(255))
      .max(1_000)
      .optional()
      .default([]),
  })
  .passthrough();

export type MetaMarketingSyncInput = z.infer<
  typeof metaMarketingSyncInputSchema
>;
export type MetaMarketingSyncResponse = z.infer<
  typeof metaMarketingSyncResponseSchema
>;

const marketingAdSchema = z
  .object({
    ad_id: providerIdSchema,
    ad_name: z.string().trim().min(1).max(500),
    spend: nullableMetricSchema.optional().default(null),
    impressions: nullableMetricSchema.optional().default(null),
    reach: nullableMetricSchema.optional().default(null),
    clicks: nullableMetricSchema.optional().default(null),
    link_clicks: nullableMetricSchema.optional().default(null),
    leads_reported: nonNegativeIntegerSchema.optional().default(0),
    leads_count: nonNegativeIntegerSchema.optional().default(0),
    contacted_count: nonNegativeIntegerSchema.optional().default(0),
    responded_count: nonNegativeIntegerSchema.optional().default(0),
    qualified_count: nonNegativeIntegerSchema.optional().default(0),
    won_count: nonNegativeIntegerSchema.optional().default(0),
    sales_count: nonNegativeIntegerSchema.nullable().optional().default(null),
    lost_count: nonNegativeIntegerSchema.optional().default(0),
    open_count: nonNegativeIntegerSchema.optional().default(0),
    conversations_count: nonNegativeIntegerSchema.optional().default(0),
    revenue: finiteNumberSchema.optional().default(0),
    cpl: nullableMetricSchema.optional().default(null),
    ctr: nullableMetricSchema.optional().default(null),
    cpc: nullableMetricSchema.optional().default(null),
    hook_rate: nullableMetricSchema.optional().default(null),
    status: nullableTextSchema.optional().default(null),
    creative_id: nullableTextSchema.optional().default(null),
    creative_url: nullableTextSchema.optional().default(null),
    creative_video_url: nullableTextSchema.optional().default(null),
    creative_permalink_url: nullableTextSchema.optional().default(null),
    thumbnail_url: nullableTextSchema.optional().default(null),
    currency: z
      .string()
      .trim()
      .min(1)
      .max(16)
      .nullable()
      .optional()
      .default(null),
  })
  .passthrough();

const marketingAdsetSchema = z
  .object({
    adset_id: providerIdSchema,
    adset_name: z.string().trim().min(1).max(500),
    spend: nullableMetricSchema.optional().default(null),
    impressions: nullableMetricSchema.optional().default(null),
    reach: nullableMetricSchema.optional().default(null),
    clicks: nullableMetricSchema.optional().default(null),
    link_clicks: nullableMetricSchema.optional().default(null),
    leads_reported: nonNegativeIntegerSchema.optional().default(0),
    leads_count: nonNegativeIntegerSchema.optional().default(0),
    contacted_count: nonNegativeIntegerSchema.optional().default(0),
    responded_count: nonNegativeIntegerSchema.optional().default(0),
    qualified_count: nonNegativeIntegerSchema.optional().default(0),
    won_count: nonNegativeIntegerSchema.optional().default(0),
    sales_count: nonNegativeIntegerSchema.nullable().optional().default(null),
    lost_count: nonNegativeIntegerSchema.optional().default(0),
    open_count: nonNegativeIntegerSchema.optional().default(0),
    conversations_count: nonNegativeIntegerSchema.optional().default(0),
    revenue: finiteNumberSchema.optional().default(0),
    cpl: nullableMetricSchema.optional().default(null),
    ctr: nullableMetricSchema.optional().default(null),
    cpc: nullableMetricSchema.optional().default(null),
    hook_rate: nullableMetricSchema.optional().default(null),
    status: nullableTextSchema.optional().default(null),
    budget: nullableMetricSchema.optional().default(null),
    budget_type: nullableTextSchema.optional().default(null),
    optimization_goal: nullableTextSchema.optional().default(null),
    currency: z
      .string()
      .trim()
      .min(1)
      .max(16)
      .nullable()
      .optional()
      .default(null),
    ads: z.array(marketingAdSchema).max(10_000).optional().default([]),
  })
  .passthrough();

const marketingFormReconciliationSchema = z.object({
  knownIds: nonNegativeIntegerSchema,
  matchedIds: nonNegativeIntegerSchema,
  pendingIds: nonNegativeIntegerSchema,
  terminalUnmatchedIds: nonNegativeIntegerSchema,
  indeterminateIds: nonNegativeIntegerSchema,
}).refine((result) => result.knownIds ===
  result.matchedIds + result.pendingIds + result.terminalUnmatchedIds + result.indeterminateIds);

const marketingCampaignSchema = z
  .object({
    campaign_id: providerIdSchema,
    campaign_name: z.string().trim().min(1).max(500),
    spend: nullableMetricSchema,
    impressions: nullableMetricSchema,
    reach: nullableMetricSchema,
    clicks: nullableMetricSchema.optional().default(null),
    link_clicks: nullableMetricSchema.optional().default(null),
    leads_reported: nonNegativeIntegerSchema.optional().default(0),
    leads_count: nonNegativeIntegerSchema,
    meta_reported_leads: nonNegativeIntegerSchema.optional(),
    meta_reported_conversations: nonNegativeIntegerSchema.optional(),
    reported_results: nonNegativeIntegerSchema.optional(),
    crm_attributed_leads: nonNegativeIntegerSchema.optional(),
    capture_gap: finiteIntegerSchema.optional(),
    capture_rate: nullableMetricSchema.optional(),
    formReconciliation: marketingFormReconciliationSchema.nullable().optional(),
    contacted_count: nonNegativeIntegerSchema.optional().default(0),
    responded_count: nonNegativeIntegerSchema.optional().default(0),
    qualified_count: nonNegativeIntegerSchema.optional().default(0),
    conversations_count: nonNegativeIntegerSchema,
    won_count: nonNegativeIntegerSchema,
    sales_count: nonNegativeIntegerSchema.nullable().optional().default(null),
    lost_count: nonNegativeIntegerSchema.optional().default(0),
    open_count: nonNegativeIntegerSchema.optional().default(0),
    revenue: finiteNumberSchema,
    cpl: nullableMetricSchema,
    reported_cpl: nullableMetricSchema.optional().default(null),
    cpql: nullableMetricSchema.optional().default(null),
    cac: nullableMetricSchema.optional().default(null),
    ctr: nullableMetricSchema,
    cpc: nullableMetricSchema.optional().default(null),
    cpm: nullableMetricSchema.optional().default(null),
    frequency: nullableMetricSchema.optional().default(null),
    hook_rate: nullableMetricSchema,
    status: nullableTextSchema,
    budget: nullableMetricSchema,
    budget_type: nullableTextSchema,
    objective: nullableTextSchema,
    currency: z
      .string()
      .trim()
      .min(1)
      .max(16)
      .nullable()
      .optional()
      .default(null),
    adsets: z.array(marketingAdsetSchema).max(10_000),
  })
  .passthrough()
  .transform((campaign) => {
    const metaReportedLeads =
      campaign.meta_reported_leads ?? campaign.leads_reported;
    const metaReportedConversations =
      campaign.meta_reported_conversations ?? campaign.conversations_count;
    const reportedResults =
      campaign.reported_results ??
      metaReportedLeads + metaReportedConversations;
    const crmAttributedLeads =
      campaign.crm_attributed_leads ?? campaign.leads_count;
    return {
      ...campaign,
      meta_reported_leads: metaReportedLeads,
      meta_reported_conversations: metaReportedConversations,
      reported_results: reportedResults,
      crm_attributed_leads: crmAttributedLeads,
      capture_gap: campaign.capture_gap ?? reportedResults - crmAttributedLeads,
      capture_rate:
        campaign.capture_rate ??
        (reportedResults > 0
          ? (crmAttributedLeads * 100) / reportedResults
          : null),
    };
  });

const marketingTopCreativeSchema = z
  .object({
    ad_id: providerIdSchema,
    ad_name: z
      .string()
      .trim()
      .min(1)
      .max(500)
      .nullish()
      .transform((value) => value || "Anúncio"),
    campaign_name: z
      .string()
      .trim()
      .min(1)
      .max(500)
      .nullish()
      .transform((value) => value || "Campanha"),
    leads_count: nonNegativeIntegerSchema,
    leads_reported: nonNegativeIntegerSchema.optional().default(0),
    contacted_count: nonNegativeIntegerSchema.optional().default(0),
    responded_count: nonNegativeIntegerSchema.optional().default(0),
    qualified_count: nonNegativeIntegerSchema.optional().default(0),
    won_count: nonNegativeIntegerSchema,
    sales_count: nonNegativeIntegerSchema.nullable().optional().default(null),
    lost_count: nonNegativeIntegerSchema.optional().default(0),
    revenue: finiteNumberSchema,
    score: finiteNumberSchema,
    creative_url: nullableTextSchema,
    creative_video_url: nullableTextSchema,
    creative_permalink_url: nullableTextSchema,
    thumbnail_url: nullableTextSchema.optional().default(null),
    spend: nullableMetricSchema,
    cpl: nullableMetricSchema,
    ctr: nullableMetricSchema,
    cpc: nullableMetricSchema.optional().default(null),
    hook_rate: nullableMetricSchema,
    currency: z
      .string()
      .trim()
      .min(1)
      .max(16)
      .nullable()
      .optional()
      .default(null),
  })
  .passthrough();

const marketingDailyPerformanceSchema = z
  .object({
    date: calendarDateSchema,
    spend: finiteNumberSchema.optional().default(0),
    impressions: nonNegativeIntegerSchema.optional().default(0),
    reach: nonNegativeIntegerSchema.optional().default(0),
    clicks: nonNegativeIntegerSchema.optional().default(0),
    linkClicks: nonNegativeIntegerSchema.optional().default(0),
    leadsReported: nonNegativeIntegerSchema.optional().default(0),
    leads: nonNegativeIntegerSchema,
    metaReportedLeads: nonNegativeIntegerSchema.optional(),
    metaReportedConversations: nonNegativeIntegerSchema.optional(),
    reportedResults: nonNegativeIntegerSchema.optional(),
    crmAttributedLeads: nonNegativeIntegerSchema.optional(),
    captureGap: finiteIntegerSchema.optional(),
    captureRate: nullableMetricSchema.optional(),
    contacted: nonNegativeIntegerSchema.optional().default(0),
    responded: nonNegativeIntegerSchema.optional().default(0),
    qualified: nonNegativeIntegerSchema.optional().default(0),
    won: nonNegativeIntegerSchema.optional().default(0),
    crmSalesCount: nonNegativeIntegerSchema.nullable().optional().default(null),
    lost: nonNegativeIntegerSchema.optional().default(0),
    revenue: finiteNumberSchema.optional().default(0),
    conversations: nonNegativeIntegerSchema,
    total: nonNegativeIntegerSchema,
  })
  .passthrough()
  .transform((day) => {
    const metaReportedLeads = day.metaReportedLeads ?? day.leadsReported;
    const metaReportedConversations =
      day.metaReportedConversations ?? day.conversations;
    const reportedResults =
      day.reportedResults ?? metaReportedLeads + metaReportedConversations;
    const crmAttributedLeads = day.crmAttributedLeads ?? day.leads;
    return {
      ...day,
      metaReportedLeads,
      metaReportedConversations,
      reportedResults,
      crmAttributedLeads,
      captureGap: day.captureGap ?? reportedResults - crmAttributedLeads,
      captureRate:
        day.captureRate ??
        (reportedResults > 0
          ? (crmAttributedLeads * 100) / reportedResults
          : null),
    };
  });

const marketingMediaAssetSchema = z
  .object({
    id: z.string().trim().min(1).max(255),
    provider: z.string().trim().min(1).max(80),
    source_kind: z.enum(["paid", "organic"]),
    external_media_id: providerIdSchema,
    media_type: nullableTextSchema,
    title: nullableTextSchema,
    caption: nullableTextSchema,
    campaign_id: nullableTextSchema,
    campaign_name: nullableTextSchema,
    adset_id: nullableTextSchema,
    adset_name: nullableTextSchema,
    ad_id: nullableTextSchema,
    ad_name: nullableTextSchema,
    creative_id: nullableTextSchema,
    thumbnail_url: nullableTextSchema,
    media_url: nullableTextSchema,
    video_url: nullableTextSchema,
    permalink_url: nullableTextSchema,
    published_at: nullableTextSchema,
    metrics: z.record(z.string(), z.unknown()).default({}),
    last_synced_at: z.string().trim().min(1).max(64),
  })
  .passthrough();

const currencyBreakdownSchema = z
  .array(
    z
      .object({
        currency: z.string().trim().min(1).max(16),
        spend: finiteNumberSchema,
      })
      .passthrough(),
  )
  .max(100);

const marketingAudienceCountsSchema = z.array(z.object({
  label: z.string().trim().min(1).max(200),
  value: finiteNumberSchema.pipe(z.number().nonnegative()),
})).max(45).optional().default([]);

const nullableSocialCountSchema = nonNegativeIntegerSchema.nullable().optional().default(null);

const marketingSocialSchema = z
  .object({
    provider: nullableTextSchema.optional().default(null),
    profileName: nullableTextSchema.optional().default(null),
    profileCount: nonNegativeIntegerSchema.optional().default(0),
    followers: nullableSocialCountSchema,
    followerGrowth: finiteNumberSchema.nullable().optional().default(null),
    posts: nullableSocialCountSchema,
    impressions: nullableSocialCountSchema,
    reach: nullableSocialCountSchema,
    interactions: nullableSocialCountSchema,
    likes: nullableSocialCountSchema,
    comments: nullableSocialCountSchema,
    saves: nullableSocialCountSchema,
    shares: nullableSocialCountSchema,
    profileViews: nullableSocialCountSchema,
    websiteClicks: nullableSocialCountSchema,
    videoViews: nullableSocialCountSchema,
    audience: z.object({
      fetchedAt: z.string().datetime({ offset: true }),
      age: marketingAudienceCountsSchema,
      city: marketingAudienceCountsSchema,
      online: marketingAudienceCountsSchema,
    }).nullable().optional().default(null),
    unavailable: z.array(z.string()).max(12).optional().default([]),
    lastSync: nullableTextSchema.optional().default(null),
  })
  .passthrough()
  .transform((social) => ({
    ...social,
    followerGrowth: social.unavailable.includes("follower_growth") ? null : social.followerGrowth,
    posts: social.unavailable.includes("posts") ? null : social.posts,
    impressions: social.unavailable.includes("impressions") ? null : social.impressions,
    reach: social.unavailable.includes("reach") ? null : social.reach,
    interactions: social.unavailable.includes("interactions") ? null : social.interactions,
    likes: social.unavailable.includes("likes") ? null : social.likes,
    comments: social.unavailable.includes("comments") ? null : social.comments,
    saves: social.unavailable.includes("saves") ? null : social.saves,
    shares: social.unavailable.includes("shares") ? null : social.shares,
    profileViews: social.unavailable.includes("profile_views") ? null : social.profileViews,
    websiteClicks: social.unavailable.includes("website_clicks") ? null : social.websiteClicks,
    videoViews: social.unavailable.includes("video_views") ? null : social.videoViews,
  }));

const marketingSummarySchema = z
  .object({
    totalLeads: nonNegativeIntegerSchema,
    reportedLeads: nonNegativeIntegerSchema.optional().default(0),
    metaReportedLeads: nonNegativeIntegerSchema.optional(),
    metaReportedConversations: nonNegativeIntegerSchema.optional(),
    reportedResults: nonNegativeIntegerSchema.optional(),
    crmAttributedLeads: nonNegativeIntegerSchema.optional(),
    crmConfirmedFormLeads: nonNegativeIntegerSchema.optional(),
    crmPaidWhatsAppLeads: nonNegativeIntegerSchema.optional(),
    captureGap: finiteIntegerSchema.optional(),
    captureRate: nullableMetricSchema.optional(),
    totalContacted: nonNegativeIntegerSchema.optional().default(0),
    totalResponded: nonNegativeIntegerSchema.optional().default(0),
    totalQualified: nonNegativeIntegerSchema.optional().default(0),
    totalWon: nonNegativeIntegerSchema,
    crmSalesCount: nonNegativeIntegerSchema.nullable().optional().default(null),
    crmAttributedSales: nonNegativeIntegerSchema.nullable().optional().default(null),
    totalLost: nonNegativeIntegerSchema.optional().default(0),
    totalOpen: nonNegativeIntegerSchema.optional().default(0),
    totalRevenue: finiteNumberSchema,
    totalCampaigns: nonNegativeIntegerSchema,
    totalAdsets: nonNegativeIntegerSchema,
    totalAds: nonNegativeIntegerSchema,
    totalSpend: nullableMetricSchema,
    currency: z
      .string()
      .trim()
      .min(1)
      .max(16)
      .nullable()
      .optional()
      .default(null),
    currencyBreakdown: currencyBreakdownSchema.optional().default([]),
    avgCpl: nullableMetricSchema,
    totalImpressions: nullableMetricSchema,
    totalReach: nullableMetricSchema,
    totalClicks: nullableMetricSchema.optional().default(null),
    totalLinkClicks: nullableMetricSchema.optional().default(null),
    conversations_count: nonNegativeIntegerSchema,
    reportedCpl: nullableMetricSchema.optional().default(null),
    cpql: nullableMetricSchema.optional().default(null),
    cac: nullableMetricSchema.optional().default(null),
    ctr: nullableMetricSchema.optional().default(null),
    cpc: nullableMetricSchema.optional().default(null),
    cpm: nullableMetricSchema.optional().default(null),
    responseRate: nullableMetricSchema.optional().default(null),
    qualificationRate: nullableMetricSchema.optional().default(null),
    conversionRate: nullableMetricSchema.optional().default(null),
    roas: nullableMetricSchema.optional().default(null),
  })
  .passthrough()
  .transform((summary) => {
    const metaReportedLeads =
      summary.metaReportedLeads ?? summary.reportedLeads;
    const metaReportedConversations =
      summary.metaReportedConversations ?? summary.conversations_count;
    const reportedResults =
      summary.reportedResults ?? metaReportedLeads + metaReportedConversations;
    const crmAttributedLeads = summary.crmAttributedLeads ?? summary.totalLeads;
    return {
      ...summary,
      metaReportedLeads,
      metaReportedConversations,
      reportedResults,
      crmAttributedLeads,
      captureGap: summary.captureGap ?? reportedResults - crmAttributedLeads,
      captureRate:
        summary.captureRate ??
        (reportedResults > 0
          ? (crmAttributedLeads * 100) / reportedResults
          : null),
    };
  });

const marketingConnectionSchema = z
  .object({
    isConnected: z.boolean().optional().default(false),
    connectedPages: nonNegativeIntegerSchema.optional().default(0),
    adAccounts: nonNegativeIntegerSchema.optional().default(0),
    instagramAccounts: nonNegativeIntegerSchema.optional().default(0),
    marketingTokenAvailable: z.boolean().optional().default(false),
    instagramInsightsAvailable: z.boolean().optional().default(false),
    lastIntegrationSync: nullableTextSchema.optional().default(null),
  })
  .passthrough();

const marketingDataQualitySchema = z
  .object({
    model: z
      .string()
      .trim()
      .min(1)
      .max(120)
      .optional()
      .default("legacy_campaign_insights"),
    attribution: z
      .string()
      .trim()
      .min(1)
      .max(160)
      .optional()
      .default("unavailable"),
    qualification: z
      .string()
      .trim()
      .min(1)
      .max(160)
      .optional()
      .default("unavailable"),
    reportedResultsRule: z
      .string()
      .trim()
      .min(1)
      .max(160)
      .optional()
      .default("meta_leads_plus_messaging_conversations_non_unique"),
    reportedResultsMayOverlap: z.boolean().optional().default(true),
    hasDailyFacts: z.boolean().optional().default(false),
    hasAccountFacts: z.boolean().optional().default(false),
    hasCRMAttribution: z.boolean().optional().default(false),
    hasCRMEvents: z.boolean().optional().default(false),
    hasCRMScopedFilters: z.boolean().optional().default(false),
    formReconciliationCoverage: z.literal("retained_signed_receipts_with_known_campaign").nullable().optional(),
    coverageFrom: calendarDateSchema.nullable().optional().default(null),
    coverageTo: calendarDateSchema.nullable().optional().default(null),
    reportTimezone: z
      .string()
      .trim()
      .min(1)
      .max(120)
      .optional()
      .default("America/Sao_Paulo"),
    socialProfileCount: nonNegativeIntegerSchema.optional().default(0),
    reachAggregation: z
      .string()
      .trim()
      .min(1)
      .max(120)
      .optional()
      .default("unknown"),
    reachIsUniqueAcrossPeriod: z.boolean().optional().default(false),
    multipleCurrencies: z.boolean().optional().default(false),
    currencyBreakdown: currencyBreakdownSchema.optional().default([]),
    summaryLevel: z
      .string()
      .trim()
      .min(1)
      .max(120)
      .optional()
      .default("campaign_fallback"),
    legacyRowsIgnored: nonNegativeIntegerSchema.optional().default(0),
  })
  .passthrough();

const EMPTY_SOCIAL = marketingSocialSchema.parse({});
const EMPTY_CONNECTION = marketingConnectionSchema.parse({});
const EMPTY_DATA_QUALITY = marketingDataQualitySchema.parse({});

const marketingFilterOptionsSchema = z
  .object({
    accounts: z
      .array(
        z
          .object({
            id: providerIdSchema,
            name: z.string().trim().min(1).max(500),
            currency: z.string().trim().min(1).max(16).nullable(),
          })
          .passthrough(),
      )
      .max(1_000)
      .optional()
      .default([]),
    objectives: z
      .array(
        z
          .object({
            value: z.string().trim().min(1).max(255),
            label: z.string().trim().min(1).max(500),
          })
          .passthrough(),
      )
      .max(1_000)
      .optional()
      .default([]),
  })
  .passthrough();

const EMPTY_FILTER_OPTIONS = marketingFilterOptionsSchema.parse({});

export const marketingCampaignInsightsSchema = z
  .object({
    filterOptions: marketingFilterOptionsSchema
      .optional()
      .default(EMPTY_FILTER_OPTIONS),
    campaigns: z.array(marketingCampaignSchema).max(10_000),
    topCreatives: z.array(marketingTopCreativeSchema).max(10_000),
    dailyData: z.array(marketingDailyPerformanceSchema).max(2_000),
    media: z
      .array(marketingMediaAssetSchema)
      .max(10_000)
      .optional()
      .default([]),
    socialDaily: z
      .array(
        z
          .object({
            date: z.string(),
            reach: nullableSocialCountSchema,
            interactions: nullableSocialCountSchema,
            posts: nullableSocialCountSchema,
            unavailable: z.array(z.string()).max(3).optional().default([]),
          })
          .passthrough()
          .transform((day) => ({
            ...day,
            reach: day.unavailable.includes("reach") ? null : day.reach,
            interactions: day.unavailable.includes("interactions") ? null : day.interactions,
            posts: day.unavailable.includes("posts") ? null : day.posts,
          })),
      )
      .max(2_000)
      .optional()
      .default([]),
    social: marketingSocialSchema.optional().default(EMPTY_SOCIAL),
    summary: marketingSummarySchema,
    connection: marketingConnectionSchema.optional().default(EMPTY_CONNECTION),
    dataQuality: marketingDataQualitySchema
      .optional()
      .default(EMPTY_DATA_QUALITY),
    lastSync: nullableTextSchema,
    hasSpendData: z.boolean(),
  })
  .passthrough();

export const apiMarketingCampaignInsightsResponseSchema = apiEnvelopeSchema(
  marketingCampaignInsightsSchema,
);

export type MarketingCampaignInsights = z.infer<
  typeof marketingCampaignInsightsSchema
>;
export type CampaignInsightsQuery = z.infer<typeof campaignInsightsQuerySchema>;

export function createEmptyMarketingCampaignInsights(): MarketingCampaignInsights {
  return marketingCampaignInsightsSchema.parse({
    campaigns: [],
    topCreatives: [],
    dailyData: [],
    summary: {
      totalLeads: 0,
      totalWon: 0,
      totalRevenue: 0,
      totalCampaigns: 0,
      totalAdsets: 0,
      totalAds: 0,
      totalSpend: null,
      avgCpl: null,
      totalImpressions: null,
      totalReach: null,
      conversations_count: 0,
    },
    lastSync: null,
    hasSpendData: false,
  });
}
