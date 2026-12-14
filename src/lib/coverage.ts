import type { integrationLabels, supportLabels } from './tool-labels';

type Status = keyof typeof supportLabels;
type Integration = keyof typeof integrationLabels;

type LanguageRule = {
  languages: string[];
  status: Status;
  note: string;
};

type VersionRanges = {
  ranges: { from: string; through: string }[];
  text: string;
};

type RouteCoverage = {
  coverage?: Status;
  languageRules?: LanguageRule[];
  versions?: Record<string, VersionRanges>;
  text?: string;
};

export type Coverage = {
  languages: string[];
  languageScope?: 'all' | 'partial' | 'preview';
  languageRules?: LanguageRule[];
  versions?: Record<string, VersionRanges>;
  integrations: Partial<Record<Integration, RouteCoverage>>;
};

type LanguageAssessment = { status: Status; note?: string };

const priority: Record<Status, number> = {
  supported: 0,
  conditional: 1,
  unverified: 2,
  unsupported: 3,
};

function narrow(first: Status, second: Status): Status {
  return priority[second] > priority[first] ? second : first;
}

function versionStatus(version: string, ranges: VersionRanges | undefined): Status {
  if (!ranges) return 'unverified';
  const number = versionNumber(version);
  return ranges.ranges.some(
    ({ from, through }) => versionNumber(from) <= number && versionNumber(through) >= number,
  )
    ? 'supported'
    : 'unverified';
}

function versionNumber(version: string): number {
  const [major, minor] = version.split('.').map(Number);
  return major * 1000 + minor;
}

function findLanguageRule(language: string, rules?: LanguageRule[]) {
  return rules?.find((rule) => rule.languages.includes(language));
}

function assessLanguage(coverage: Coverage, language: string): LanguageAssessment {
  const rule = findLanguageRule(language, coverage.languageRules);
  if (rule) return { status: rule.status, note: `${language} ${rule.note}` };
  if (coverage.languageScope === 'all') return { status: 'supported' };
  if (coverage.languageScope === 'preview') return { status: 'conditional' };
  if (coverage.languages.includes(language)) return { status: 'supported' };
  if (coverage.languageScope === 'partial')
    return { status: 'unverified', note: `${language} の対応は要確認` };
  return { status: 'unsupported' };
}

function assessRouteLanguage(language: string, route?: RouteCoverage): LanguageAssessment {
  if (!route) return { status: 'supported' };
  const rule = findLanguageRule(language, route.languageRules);
  if (rule) return { status: rule.status, note: `${language} ${rule.note}` };
  const status = route.coverage ?? 'unverified';
  return status === 'unverified'
    ? { status, note: `${language} とこの実行方式の組み合わせは要確認` }
    : { status };
}

function assessVersion(
  generalRanges: VersionRanges | undefined,
  route: RouteCoverage | undefined,
  language: string,
  version: string,
) {
  const routeRanges = route?.versions?.[language];
  const ranges = routeRanges ?? generalRanges;
  const appliesToRoute =
    !route || !!routeRanges || route.coverage === 'supported' || route.coverage === 'conditional';
  const notes = ranges ? [ranges.text] : [];
  if (!ranges || !appliesToRoute) notes.push(`${language} ${version} の対応範囲は要確認`);
  return { status: versionStatus(version, appliesToRoute ? ranges : undefined), notes };
}

export const versionPattern = /^\d{1,3}\.\d{1,3}$/;

export function assessCoverage(
  coverage: Coverage,
  languages: string[],
  integration?: Integration,
  version = '',
) {
  const route = integration ? coverage.integrations[integration] : undefined;
  if (integration && !route) return { status: 'unsupported' as const, notes: [] };

  let status: Status = 'supported';
  const notes = new Set<string>();
  for (const language of languages) {
    const general = assessLanguage(coverage, language);
    const integrated = assessRouteLanguage(language, route);
    status = narrow(status, narrow(general.status, integrated.status));
    if (general.note) notes.add(general.note);
    if (integrated.note) notes.add(integrated.note);

    if (!version) continue;
    const versionSupport = assessVersion(coverage.versions?.[language], route, language, version);
    status = narrow(status, versionSupport.status);
    for (const note of versionSupport.notes) notes.add(note);
  }

  if (route?.text) notes.add(route.text);
  return { status, notes: [...notes] };
}
