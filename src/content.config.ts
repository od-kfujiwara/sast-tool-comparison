import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';
import { capabilityLabels, integrationLabels, priceLabels, supportLabels } from './lib/tool-labels';
import { versionPattern } from './lib/coverage';

const identifier = z.string().regex(/^[a-z][a-z0-9-]*$/);
const integrationKeys = Object.keys(integrationLabels) as (keyof typeof integrationLabels)[];
const priceKeys = Object.keys(priceLabels) as (keyof typeof priceLabels)[];
const capabilityKeys = Object.keys(capabilityLabels) as (keyof typeof capabilityLabels)[];
const supportKeys = Object.keys(supportLabels) as (keyof typeof supportLabels)[];
const citedText = z.object({
  text: z.string().min(1),
  sources: z.array(identifier).min(1),
});
const price = citedText.extend({
  label: z.string().min(1),
  text: z.string().min(1).optional(),
});
const status = z.enum(supportKeys);
const languageRules = z.array(
  z.object({
    languages: z.array(z.string().min(1)).min(1),
    status,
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

const tools = defineCollection({
  loader: glob({ pattern: '*.yaml', base: './src/data/tools' }),
  schema: z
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
          url: z.url({ protocol: /^https$/ }),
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
            languageNotes: citedText,
            languageScope: z.enum(['partial', 'preview']).optional(),
            languageRules: languageRules.optional(),
            versions: versions.optional(),
            integrations: z.partialRecord(
              z.enum(integrationKeys),
              citedText.extend({
                coverage: status.optional(),
                languageRules: languageRules.optional(),
                versions: versions.optional(),
              }),
            ),
            pricing: z
              .array(
                price.extend({
                  plan: z.string().min(1).optional(),
                  models: z.array(z.enum(priceKeys)).min(1),
                }),
              )
              .min(1),
            capabilities: z.record(
              z.enum(capabilityKeys),
              citedText.extend({ status, cardNote: z.string().min(1).optional() }),
            ),
            facts: z.object({
              eligibility: citedText.extend({ summary: z.string().min(1).optional() }),
              analysis: citedText,
              delivery: citedText,
              workflow: citedText,
              customization: citedText,
              operations: citedText,
            }),
          }),
        )
        .min(1),
    })
    .superRefine((tool, context) => {
      const identifiers = new Set<string>();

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
          offering.languageNotes,
          ...Object.values(offering.integrations),
          ...offering.pricing,
          ...Object.values(offering.capabilities),
          ...Object.values(offering.facts),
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
      }
    }),
});

export const collections = { tools };
