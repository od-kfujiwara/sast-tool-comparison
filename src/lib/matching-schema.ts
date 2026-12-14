import { z } from 'astro/zod';
import { deliveryLabels, executionMethodLabels, triggerLabels } from './matching-options.ts';
import { capabilityLabels, priceLabels, supportLabels } from './tool-labels.ts';

const keys = <T extends Record<string, string>>(labels: T) =>
  Object.keys(labels) as (keyof T & string)[];

export const identifier = z.string().regex(/^[a-z][a-z0-9-]*$/);
export const httpsUrl = z.url({ protocol: /^https$/ });
export const supportStatus = z.enum(keys(supportLabels));
export const priceModel = z.enum(keys(priceLabels));
export const factKeys = [
  'eligibility',
  'analysis',
  'delivery',
  'workflow',
  'customization',
  'operations',
] as const;

const text = z.string().min(1);
const source = z.union([z.enum(factKeys), z.enum(keys(capabilityLabels)), httpsUrl]);
const evidence = z.strictObject({
  status: supportStatus,
  note: z.string(),
  source: source.optional(),
  cardNote: text.optional(),
});
const customizationEvidence = evidence.extend({
  byLanguage: z.record(text, z.enum(['supported', 'unsupported'])).optional(),
});
const customization = z.partialRecord(
  z.enum(['customRules', 'customExtensions']),
  customizationEvidence,
);
const scan = z.strictObject({
  event: evidence,
  scopes: z
    .partialRecord(
      z.enum(['full', 'diff']),
      evidence.extend({
        languageOffering: identifier.optional(),
        excludedLanguages: z.array(text).min(1).optional(),
      }),
    )
    .optional(),
});
const transfer = z.strictObject({
  transfer: z.enum(['none', 'findings', 'code']).optional(),
  transferDestination: z.literal('github').optional(),
  transferNote: text.optional(),
  evidence,
  transferCondition: evidence.optional(),
});
const editor = transfer.extend({ languages: z.array(text).min(1).optional() });
const route = transfer.extend({
  delivery: z.enum(keys(deliveryLabels)),
  findingsDestination: text.optional(),
  integration: z.enum(keys(executionMethodLabels)).optional(),
  method: text.optional(),
  scans: z.partialRecord(z.enum(keys(triggerLabels)), scan).optional(),
  editor: editor.optional(),
  editorOnly: z.boolean().optional(),
  features: z
    .partialRecord(z.enum(['pr-report', 'repo-dashboard', 'org-dashboard', 'org-scan']), evidence)
    .optional(),
  customization: customization.optional(),
});
const routeData = route
  .extend({ includeIntegrationLabel: z.literal(true).optional() })
  .refine((value) => !value.includeIntegrationLabel || value.integration !== undefined, {
    path: ['includeIntegrationLabel'],
    error: 'An integration is required to include its label',
  });
const relatedFeature = z.strictObject({
  name: text,
  note: text,
  href: httpsUrl,
  status: supportStatus.optional(),
});
const sourcedNote = z.strictObject({
  note: text,
  sources: z.array(identifier).min(1),
});
const executionMethod = sourcedNote.extend({ label: text });

export const diagnosisSchema = z.array(
  z.strictObject({
    id: identifier.optional(),
    name: text.optional(),
    shortName: text.optional(),
    edition: text.optional(),
    contract: httpsUrl.optional(),
    documentation: httpsUrl.optional(),
    executionMethods: z.array(executionMethod).min(1).optional(),
    editor: editor.optional(),
    serviceFindings: sourcedNote.optional(),
    japaneseSupport: sourcedNote.optional(),
    hideLanguageCardDetails: z.literal(true).optional(),
    routes: z.array(routeData).min(1),
    languages: z
      .strictObject({
        names: z.array(text).min(1).optional(),
        note: text.optional(),
        source: httpsUrl,
        rules: z
          .array(
            z.object({
              languages: z.array(text).min(1),
              status: supportStatus,
              note: text,
            }),
          )
          .optional(),
      })
      .optional(),
    customization: customization.optional(),
    additionalOfferings: z.array(identifier).optional(),
    pricingModel: priceModel.optional(),
    pricingPlans: z.array(text).min(1).optional(),
    pricingCards: z.literal(true).optional(),
    contractVariant: z.strictObject({ label: text, href: httpsUrl }).optional(),
    relatedFeature: relatedFeature.optional(),
  }),
);

export type Status = z.infer<typeof supportStatus>;
export type Evidence = z.infer<typeof evidence>;
export type CustomizationEvidence = z.infer<typeof customizationEvidence>;
export type Route = z.infer<typeof route>;
export type RelatedFeature = z.infer<typeof relatedFeature>;
export type ExecutionMethod = z.infer<typeof executionMethod>;
export type MatchingConfiguration = z.infer<typeof diagnosisSchema>[number];
