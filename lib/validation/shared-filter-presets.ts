import { z } from 'zod';
import { filterTextSchema } from '@/lib/validation/filter-text';
import { dashboardSourceFilterTextSchema } from '@/lib/validation/dashboard-filter-text';
import { customDateFilterSchema } from '@/lib/filters/custom-date-filter';

const nullableId = z.string().regex(z.regexes.guid, "Invalid uuid").nullable().default(null);
const nullableText = filterTextSchema(255, 1).nullable().default(null);
export const sharedFilterSnapshotSchema = z.object({
  version: z.literal(2),
  datePreset: z.enum(['today', 'yesterday', 'last7days', 'last30days', 'thisMonth', 'lastMonth', 'thisQuarter', 'thisYear', 'custom']).nullable().default(null),
  customDateRange: z.object({ from: z.string().datetime({ offset: true }), to: z.string().datetime({ offset: true }) }).nullable().default(null),
  pipelineId: nullableId, teamId: nullableId,
  userId: z.union([z.string().regex(z.regexes.guid, "Invalid uuid"), z.literal('unassigned')]).nullable().default(null),
  source: dashboardSourceFilterTextSchema.nullable().default(null),
  pageId: nullableText, campaignId: nullableText,
  campaignIds: z.array(filterTextSchema(255, 1)).max(50).default([]),
  adSetId: nullableText, adId: nullableText,
  tagIds: z.array(z.string().regex(z.regexes.guid, "Invalid uuid")).max(50).default([]),
  dealStatus: z.enum(['open', 'won', 'lost']).nullable().default(null),
  propertyId: nullableId,
  propertyDealType: z.enum(['venda', 'locacao']).nullable().default(null),
  propertyPortfolioType: z.enum(['ready', 'launch', 'third_party']).nullable().default(null),
  propertyTypeName: filterTextSchema(120, 1).nullable().default(null),
  customDateFilter: customDateFilterSchema.nullable().default(null),
  searchQuery: filterTextSchema(180).default(''),
}).strict().superRefine((value, ctx) => {
  if (value.datePreset === 'custom' && !value.customDateRange) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['customDateRange'], message: 'Selecione o período personalizado.' });
  }
  if (value.customDateRange && Date.parse(value.customDateRange.from) > Date.parse(value.customDateRange.to)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['customDateRange'], message: 'Período inválido.' });
  }
});

export type SharedFilterSnapshot = z.infer<typeof sharedFilterSnapshotSchema>;
