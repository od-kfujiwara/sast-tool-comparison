import { z } from 'astro/zod';
import { capabilityLabels, integrationLabels } from './tool-labels.ts';
import { versionPattern } from './coverage.ts';
import {
  diagnosisSchema,
  factKeys,
  httpsUrl,
  identifier,
  priceModel,
  supportStatus,
} from './matching-schema.ts';

const integrationKeys = Object.keys(integrationLabels) as (keyof typeof integrationLabels)[];
const capabilityKeys = Object.keys(capabilityLabels) as (keyof typeof capabilityLabels)[];
const citedText = z.object({
  text: z.string().min(1),
  sources: z.array(identifier).min(1),
});
const price = citedText.extend({
  label: z.string().min(1),
  text: z.string().min(1).optional(),
});
const languageRules = z.array(
  z.object({
    languages: z.array(z.string().min(1)).min(1),
    status: supportStatus,
    note: z.string().min(1),
  }),
);
const version = z.string().regex(versionPattern);
const versions = z.record(
  z.string(),
  z.object({
    ranges: z.array(z.object({ from: version, through: version })).min(1),
    text: z.string().min(1),
  }),
);

export const toolSchema = z
  .object({
    name: z.string().min(1),
    vendor: z.string().min(1),
    logo: identifier,
    summary: z.string().min(1),
    verifiedOn: z.iso.date(),
    sources: z.record(
      identifier,
      z.object({
        title: z.string().min(1),
        url: httpsUrl,
      }),
    ),
    basePrices: z.record(identifier, price.extend({ plan: z.string().min(1) })).optional(),
    offerings: z
      .array(
        z.object({
          id: identifier,
          name: z.string().min(1),
          edition: z.string().min(1).optional(),
          languages: z.array(z.string().min(1)),
          languageNotes: citedText.optional(),
          languageSource: identifier.optional(),
          languageScope: z.enum(['all', 'partial', 'preview']).optional(),
          languageRules: languageRules.optional(),
          versions: versions.optional(),
          integrations: z.partialRecord(
            z.enum(integrationKeys),
            z.object({
              text: z.string().min(1).optional(),
              sources: z.array(identifier).min(1),
              coverage: supportStatus.optional(),
              languageRules: languageRules.optional(),
              versions: versions.optional(),
            }),
          ),
          pricing: z
            .array(
              price.extend({
                plan: z.string().min(1).optional(),
                addOn: z.literal(true).optional(),
                models: z.array(priceModel).min(1),
              }),
            )
            .min(1),
          capabilities: z.record(
            z.enum(capabilityKeys),
            citedText.extend({ status: supportStatus, cardNote: z.string().min(1).optional() }),
          ),
          facts: z.object({
            eligibility: citedText.extend({ summary: z.string().min(1).optional() }),
            analysis: citedText,
            delivery: citedText,
            workflow: citedText,
            customization: citedText,
            operations: citedText,
          } satisfies Record<(typeof factKeys)[number], z.ZodType>),
          diagnosis: diagnosisSchema,
        }),
      )
      .min(1),
  })
  .superRefine((tool, context) => {
    const identifiers = new Set<string>();
    const offeringsById = new Map(tool.offerings.map((offering) => [offering.id, offering]));

    for (const [plan, price] of Object.entries(tool.basePrices ?? {})) {
      for (const source of price.sources) {
        if (!Object.hasOwn(tool.sources, source)) {
          context.addIssue({
            code: 'custom',
            path: ['basePrices', plan, 'sources'],
            message: `Unknown source: ${source}`,
          });
        }
      }
    }

    for (const [index, offering] of tool.offerings.entries()) {
      if (identifiers.has(offering.id)) {
        context.addIssue({
          code: 'custom',
          path: ['offerings', index, 'id'],
          message: 'Duplicate offering ID',
        });
      }
      identifiers.add(offering.id);

      const cited = [
        ...(offering.languageNotes ? [offering.languageNotes] : []),
        ...Object.values(offering.integrations),
        ...offering.pricing,
        ...Object.values(offering.capabilities),
        ...Object.values(offering.facts),
        ...offering.diagnosis.flatMap(({ serviceFindings, japaneseSupport }) =>
          [serviceFindings, japaneseSupport].filter((entry) => entry !== undefined),
        ),
      ];
      for (const { sources } of cited) {
        for (const id of sources) {
          if (!Object.hasOwn(tool.sources, id)) {
            context.addIssue({
              code: 'custom',
              path: ['offerings', index],
              message: `Unknown source: ${id}`,
            });
          }
        }
      }

      if (offering.languageSource && !Object.hasOwn(tool.sources, offering.languageSource)) {
        context.addIssue({
          code: 'custom',
          path: ['offerings', index, 'languageSource'],
          message: `Unknown language source: ${offering.languageSource}`,
        });
      }

      offering.diagnosis.forEach((config, configIndex) => {
        for (const [methodIndex, method] of (config.executionMethods ?? []).entries()) {
          for (const source of method.sources) {
            if (!Object.hasOwn(tool.sources, source)) {
              context.addIssue({
                code: 'custom',
                path: [
                  'offerings',
                  index,
                  'diagnosis',
                  configIndex,
                  'executionMethods',
                  methodIndex,
                  'sources',
                ],
                message: `Unknown source: ${source}`,
              });
            }
          }
        }
      });

      const configurations = new Set<string | undefined>();
      offering.diagnosis.forEach((config, configIndex) => {
        const path = ['offerings', index, 'diagnosis', configIndex] as const;
        if (configurations.has(config.id)) {
          context.addIssue({
            code: 'custom',
            path: [...path, 'id'],
            message: 'Duplicate configuration ID',
          });
        }
        configurations.add(config.id);

        const additional = new Set(config.additionalOfferings);
        for (const [additionalIndex, id] of (config.additionalOfferings ?? []).entries()) {
          if (id === offering.id || !offeringsById.has(id)) {
            context.addIssue({
              code: 'custom',
              path: [...path, 'additionalOfferings', additionalIndex],
              message: `Invalid additional offering: ${id}`,
            });
          }
        }

        for (const [routeIndex, route] of config.routes.entries()) {
          for (const [trigger, scan] of Object.entries(route.scans ?? {})) {
            for (const [scope, { languageOffering }] of Object.entries(scan.scopes ?? {})) {
              if (languageOffering && !additional.has(languageOffering)) {
                context.addIssue({
                  code: 'custom',
                  path: [
                    ...path,
                    'routes',
                    routeIndex,
                    'scans',
                    trigger,
                    'scopes',
                    scope,
                    'languageOffering',
                  ],
                  message: `Language offering must be listed in additionalOfferings: ${languageOffering}`,
                });
              }
            }
          }
        }
      });
    }
  });
