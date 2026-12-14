import type { CollectionEntry } from 'astro:content';
import type { Candidate } from './matching';
import { executionMethodLabels } from './matching-options.ts';
import type { MatchingConfiguration, Route } from './matching-schema';

type Tool = CollectionEntry<'tools'>['data'];
type Offering = Tool['offerings'][number];
type Configuration = Omit<MatchingConfiguration, 'routes'> & { routes: Route[] };

export function resolveConfiguration(config: MatchingConfiguration): Configuration {
  const { editor, ...definition } = config;
  const routes = config.routes.map(({ includeIntegrationLabel, ...data }) => {
    const route = { ...data, editor: data.editor ?? editor };
    if (!includeIntegrationLabel || !route.integration) return route;
    return {
      ...route,
      evidence: {
        ...route.evidence,
        note: `${executionMethodLabels[route.integration]}します。${route.evidence.note}`,
      },
    };
  });
  return { ...definition, routes };
}

function getPricing(config: Configuration, offering: Offering, additional: Offering[], tool: Tool) {
  const plans = config.pricingPlans;
  const model = config.pricingModel;
  const prices = plans
    ? offering.pricing.filter(({ plan }) => plan && plans.includes(plan))
    : model
      ? [offering, ...additional].flatMap(({ pricing }) =>
          pricing.filter(({ models }) => models.includes(model)),
        )
      : config.contract
        ? []
        : offering.pricing;
  const base = config.id ? tool.basePrices?.[config.id] : undefined;
  const edition = config.edition ?? offering.edition;
  const rows = [
    ...(base ? [{ ...base, heading: '基本料金', addOn: false }] : []),
    ...prices.map((price, index) => ({
      ...price,
      heading: base && index === 0 ? '追加料金' : price.plan === edition ? undefined : price.plan,
    })),
  ];
  const links = new Map<string, string>();
  if (config.contract) {
    const source = Object.values(tool.sources).find(({ url }) => url === config.contract);
    links.set(config.contract, source?.title ?? '契約・利用条件');
  }
  for (const { sources } of rows) {
    for (const id of sources) {
      const { url, title } = tool.sources[id];
      if (!links.has(url)) links.set(url, title);
    }
  }
  if (config.contractVariant) links.set(config.contractVariant.href, config.contractVariant.label);
  const requiredPrices = prices.filter(({ addOn }) => !addOn);
  const isFree =
    !base &&
    requiredPrices.length > 0 &&
    requiredPrices.every(
      ({ models }) => models.includes('free-private') || models.includes('free-public'),
    );
  return { rows, links, isFree };
}

function describeOffering(id: string, tool: Tool, offering: Offering, config: Configuration) {
  const key = [id, offering.id, config.id].filter(Boolean).join('/');
  const firstSource = ({ sources }: { sources: string[] }) => tool.sources[sources[0]];
  const linksByUrl = new Map(Object.values(tool.sources).map((link) => [link.url, link]));
  const additional = tool.offerings.filter(({ id }) => config.additionalOfferings?.includes(id));
  const languages = config.languages?.names ?? offering.languages;
  const languageLink = config.languages
    ? (linksByUrl.get(config.languages.source) ?? {
        url: config.languages.source,
        title: '対応言語と解析範囲',
      })
    : offering.languageNotes
      ? firstSource(offering.languageNotes)
      : offering.languageSource
        ? tool.sources[offering.languageSource]
        : firstSource(offering.facts.analysis);
  const note = config.languages?.note;
  const languageRules =
    config.languages?.rules ??
    (note ? [{ languages, status: 'unverified' as const, note }] : offering.languageRules);
  const pricing = getPricing(config, offering, additional, tool);
  const customization = Object.entries(config.customization ?? {}).map(
    ([key, { note, ...evidence }]) => [key, { ...evidence, text: note }],
  );
  const coverage = ({ languages, languageScope, languageRules, integrations }: Offering) => ({
    languages,
    languageScope,
    languageRules,
    integrations,
  });
  const candidate: Candidate = {
    key,
    isFree: pricing.isFree,
    routes: config.routes,
    coverage: {
      ...coverage(offering),
      languages,
      languageRules,
    },
    capabilities: { ...offering.capabilities, ...Object.fromEntries(customization) },
    languageNotes: offering.languageNotes?.text ?? '',
    languageSource: languageLink.url,
    referenceLinks: Object.fromEntries([
      ...linksByUrl,
      ...Object.entries({ ...offering.facts, ...offering.capabilities }).map(([key, fact]) => [
        key,
        firstSource(fact),
      ]),
      ...Object.entries(offering.integrations).map(([key, fact]) => [
        `integrations/${key}`,
        firstSource(fact),
      ]),
    ]),
    additionalCoverage: additional.length
      ? Object.fromEntries(
          additional.map((analyzer) => [
            analyzer.id,
            {
              coverage: coverage(analyzer),
              source: analyzer.languageNotes
                ? firstSource(analyzer.languageNotes).url
                : analyzer.languageSource
                  ? tool.sources[analyzer.languageSource].url
                  : firstSource(analyzer.facts.analysis).url,
            },
          ]),
        )
      : undefined,
    relatedFeature: config.relatedFeature,
    serviceFindings: config.serviceFindings && {
      note: config.serviceFindings.note,
      sources: config.serviceFindings.sources.map((source) => tool.sources[source]),
    },
    executionMethods: config.executionMethods?.map(({ sources, ...method }) => ({
      ...method,
      sources: sources.map((source) => tool.sources[source]),
    })),
  };
  const edition = config.edition ?? offering.edition;
  return {
    candidate,
    card: {
      key,
      product: tool.name,
      logo: tool.logo,
      featureName: offering.name,
      shortName: config.shortName ?? offering.name,
      serviceName: config.name,
      edition,
      deliveries: [
        ...new Set(
          config.routes
            .filter(
              ({ evidence }) =>
                evidence.status === 'supported' || evidence.status === 'conditional',
            )
            .map(({ delivery }) => delivery),
        ),
      ],
      languages,
      referenceLanguageList: Boolean(note),
      hideLanguageCardDetails: config.hideLanguageCardDetails,
      languageNote: note ?? (offering.languageScope ? offering.languageNotes?.text : undefined),
      languageLink,
      analyzerDetails: additional.length
        ? [offering, ...additional].map((analyzer) => ({
            name: analyzer.name,
            languages: analyzer.languages,
            analysis: analyzer.facts.analysis.text,
            note: analyzer.languageNotes?.text ?? '',
            source: analyzer.languageNotes
              ? firstSource(analyzer.languageNotes)
              : analyzer.languageSource
                ? tool.sources[analyzer.languageSource]
                : firstSource(analyzer.facts.analysis),
          }))
        : [],
      priceRows: pricing.rows,
      pricingCards: config.pricingCards,
      contractLinks: pricing.links,
      japaneseSupport: config.japaneseSupport && {
        note: config.japaneseSupport.note,
        sources: config.japaneseSupport.sources.map((source) => tool.sources[source]),
      },
      documentation: config.documentation
        ? (linksByUrl.get(config.documentation) ?? {
            url: config.documentation,
            title: `${tool.name}の製品概要`,
          })
        : firstSource(offering.facts.analysis),
    },
  };
}

export function getMatchingCatalog(tools: CollectionEntry<'tools'>[]) {
  const ordered = [...tools].sort((left, right) =>
    left.data.name.localeCompare(right.data.name, 'en'),
  );
  const entries = ordered.flatMap(({ id, data }) => {
    const configurations = data.offerings.flatMap((offering) =>
      offering.diagnosis.map((config) =>
        describeOffering(id, data, offering, resolveConfiguration(config)),
      ),
    );
    return configurations.map(({ card, candidate }) => {
      const { edition, serviceName, featureName, shortName } = card;
      const needsFeature = configurations.some(
        ({ card: other }) =>
          other.edition === edition &&
          other.serviceName === serviceName &&
          other.featureName !== featureName,
      );
      return {
        candidate,
        card: {
          ...card,
          name: [...new Set([featureName, serviceName, edition])].filter(Boolean).join(' · '),
          subtitle: [edition, serviceName, needsFeature && shortName].filter(Boolean).join(' · '),
        },
      };
    });
  });
  const languages = new Set(
    entries.flatMap(({ card }) => [
      ...card.languages,
      ...card.analyzerDetails.flatMap(({ languages }) => languages),
    ]),
  );
  return {
    cards: entries.map(({ card }) => card),
    candidates: entries.map(({ candidate }) => candidate),
    languages: [...languages].sort((left, right) => left.localeCompare(right, 'en')),
  };
}

export type MatchingOffering = ReturnType<typeof getMatchingCatalog>['cards'][number];
