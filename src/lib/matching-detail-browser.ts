import { getPlanDetails } from './matching';
import type { Candidate, Check, DetailCard, Match } from './matching';
import type { Route } from './matching-schema';
import { deliveryLabels, executionMethodLabels } from './matching-options';
import { supportLabels } from './tool-labels';

type DetailOpener = {
  template: HTMLTemplateElement;
  opener: HTMLButtonElement;
  logo: Element;
  product: string;
  match: Match;
};
type DetailText = Pick<Check, 'label' | 'note' | 'source' | 'summary'>;

export function initializeMatchingDetail(root: HTMLElement, candidates: Candidate[]) {
  const dialog = root.querySelector<HTMLDialogElement>('[data-match-dialog]')!;
  const title = dialog.querySelector<HTMLElement>('[data-match-detail-title]')!;
  const body = dialog.querySelector<HTMLElement>('[data-match-detail-body]')!;
  const icons = new Map(
    [...root.querySelectorAll<HTMLTemplateElement>('[data-detail-icon]')].map((template) => [
      template.dataset.detailIcon!,
      template,
    ]),
  );
  const byKey = new Map(candidates.map((candidate) => [candidate.key, candidate]));
  let lastOpener: HTMLButtonElement | undefined;
  let startedOnBackdrop = false;

  function isBackdrop(event: MouseEvent) {
    if (event.target !== dialog) return false;
    const { left, right, top, bottom } = dialog.getBoundingClientRect();
    return (
      event.clientX < left ||
      event.clientX >= right ||
      event.clientY < top ||
      event.clientY >= bottom
    );
  }

  dialog.addEventListener('pointerdown', (event) => {
    startedOnBackdrop = isBackdrop(event);
  });
  dialog.addEventListener('click', (event) => {
    const dismiss = startedOnBackdrop && isBackdrop(event);
    startedOnBackdrop = false;
    if (dismiss) dialog.close();
  });
  dialog.addEventListener('close', () => lastOpener?.focus({ preventScroll: true }));

  return ({ template, opener, logo, product, match }: DetailOpener) => {
    const candidate = byKey.get(match.key)!;
    const content = template.content.cloneNode(true) as DocumentFragment;
    const { route } = match;
    const languages = match.checks.filter(({ question }) => question === 'language');
    const facts = getPlanDetails(
      candidate,
      route,
      languages.map(({ label }) => label),
    );
    renderExecution(content, candidate, route, facts.transfer);
    renderLanguages(content, candidate, match.checks);
    for (const panel of content.querySelectorAll<HTMLElement>('[data-detail-disclosure]')) {
      panel.before(makeToggle(panel.dataset.detailDisclosure!, panel));
    }
    for (const [selector, cards] of [
      ['[data-scan-facts]', facts.scans],
      ['[data-scan-scopes]', facts.scanScopes],
      ['[data-result-locations]', facts.results],
      ['[data-customization-facts]', facts.customization],
    ] as const) {
      const list = content.querySelector(selector)!;
      list.append(
        ...cards.map((card) =>
          makeCard(card, candidate, card.icon, icons.get(card.icon)!, card.entries),
        ),
      );
    }
    const documentation = content.querySelector<HTMLAnchorElement>('[data-offering-link]')!;
    const cited = [...content.querySelectorAll<HTMLAnchorElement>('a[href]')].some(
      (link) => link !== documentation && link.href === documentation.href,
    );
    if (cited) documentation.parentElement!.remove();

    title.replaceChildren(logo.cloneNode(true), product);
    body.replaceChildren(content);
    lastOpener = opener;
    dialog.showModal();
    dialog.scrollTop = 0;
    title.focus({ preventScroll: true });
  };
}

function routeMethod(route: Route) {
  return route.method ?? (route.integration && executionMethodLabels[route.integration]);
}

function renderExecution(
  content: DocumentFragment,
  candidate: Candidate,
  route: Route | undefined,
  transfer: ReturnType<typeof getPlanDetails>['transfer'],
) {
  for (const [kind, value] of Object.entries(transfer.destinations)) {
    const destination = content.querySelector(`[data-transfer-destination="${kind}"]`)!;
    destination.textContent = value ?? '要確認';
    destination.toggleAttribute('data-unverified', value === undefined);
  }
  const execution = content.querySelector<HTMLElement>('[data-execution]')!;
  const transferDescription = content.querySelector('[data-transfer-description]')!;
  if (!transfer.findingsByMethod.length) appendText(transferDescription, transfer);
  const transferSource = makeSourceLink(transfer, candidate);
  if (candidate.executionMethods?.length) {
    execution.hidden = false;
    const description = execution.querySelector<HTMLElement>('[data-execution-description]')!;
    const list = document.createElement('ol');
    list.className = 'matching-execution-methods';
    list.setAttribute('role', 'list');
    for (const [index, method] of candidate.executionMethods.entries()) {
      const item = document.createElement('li');
      const heading = document.createElement('strong');
      heading.textContent = method.label;
      const note = document.createElement('p');
      note.textContent = method.note;
      const sources = document.createElement('div');
      sources.className = 'matching-execution-sources';
      sources.id = `matching-execution-sources-${index}`;
      sources.append(...method.sources.map(({ url, title }) => makeUrlLink(url, title)));
      item.append(heading, note, makeToggle(method.label, sources), sources);
      list.append(item);
    }
    description.append(list);
  }
  if (route) {
    const method: DetailText = {
      ...route.evidence,
      label: '実行方法',
      note: route.evidence.note || routeMethod(route) || '',
    };
    if (!candidate.executionMethods?.length) {
      execution.hidden = false;
      const description = execution.querySelector('[data-execution-description]')!;
      appendText(description, method);
      const methodSource = makeSourceLink(method, candidate);
      if (methodSource && methodSource.href !== transferSource?.href) {
        description.append(methodSource);
      }
    }
  }
  const { serviceFindings } = candidate;
  if (
    transferSource ||
    serviceFindings ||
    transfer.findingsByMethod.length ||
    !transfer.destinations.findings
  ) {
    const sources = document.createElement('div');
    sources.className = 'matching-transfer-sources matching-execution-sources';
    sources.id = 'matching-transfer-sources';
    const unknownFindings = 'この実行方法での解析結果の保存・送信先を公開資料で特定できません。';
    for (const { label, destination, note, source } of transfer.findingsByMethod) {
      const detail = {
        label: '実行方法の資料',
        summary: `${label}（${destination ?? '要確認'}）`,
        note: destination ? note : unknownFindings,
        source,
      };
      const row = document.createElement('div');
      appendText(row, detail);
      const link = makeSourceLink(detail, candidate);
      if (link) row.append(link);
      sources.append(row);
    }
    if (!transfer.destinations.findings) {
      appendText(sources, { label: transfer.label, note: unknownFindings });
    }
    if (serviceFindings) {
      appendText(sources, { label: '解析結果', note: serviceFindings.note });
      sources.append(...serviceFindings.sources.map(({ url, title }) => makeUrlLink(url, title)));
    }
    if (transferSource) sources.append(transferSource);
    const details = content.querySelector<HTMLElement>('[data-transfer-details]')!;
    details.hidden = false;
    details.append(makeToggle(transfer.label, sources));
    details.closest('dl')!.after(sources);
  }

  const methods = candidate.executionMethods?.length ? [] : otherMethods(candidate, route);
  if (methods.length) {
    execution.hidden = false;
    const list = execution.querySelector<HTMLUListElement>('[data-other-routes]')!;
    list.hidden = false;
    list.append(...methods.map((method) => makeNote(method, candidate)));
  }
}

function makeUrlLink(url: string, label: string) {
  const link = document.createElement('a');
  link.className = 'section-link';
  link.textContent = label;
  link.href = url;
  link.target = '_blank';
  link.rel = 'noreferrer';
  return link;
}

function otherMethods(candidate: Candidate, selected: Route | undefined) {
  const methods = new Map<string, Check>();
  for (const route of candidate.routes ?? []) {
    if (route.evidence.status !== 'supported' && route.evidence.status !== 'conditional') continue;
    const method = routeMethod(route);
    if (selected?.delivery === route.delivery && method === routeMethod(selected)) continue;
    const label = [deliveryLabels[route.delivery], method].filter(Boolean).join(' · ');
    if (!methods.has(label)) methods.set(label, { ...route.evidence, label, badgeLabel: null });
  }
  return [...methods.values()];
}

function renderLanguages(content: DocumentFragment, candidate: Candidate, checks: Check[]) {
  const selected = checks.filter(({ question }) => question === 'language');
  if (!selected.length) return;

  const list = content.querySelector<HTMLUListElement>('[data-selected-languages]')!;
  list.hidden = false;
  const hideDetails = list.hasAttribute('data-hide-card-details');
  list.append(
    ...selected.map((check) => {
      const { label, status, badgeLabel } = check;
      const card = hideDetails
        ? { label, status, badgeLabel, note: '' }
        : status === 'supported'
          ? {
              ...check,
              summary: undefined,
              ...(check.note ? {} : { source: undefined }),
            }
          : check;
      return makeCard(card, candidate, `language-${encodeURIComponent(label)}`);
    }),
  );
  const languages = content.querySelector<HTMLDetailsElement>('[data-detail-languages]')!;
  const labels = new Set(selected.map(({ label }) => label));
  for (const language of languages.querySelectorAll('[data-detail-language]')) {
    if (labels.has(language.textContent?.trim() ?? '')) language.remove();
  }
  const summary = languages.querySelector('summary')!;
  if (!languages.querySelector('[data-detail-language]')) {
    summary.textContent = '対応範囲を見る';
  } else if (!languages.hasAttribute('data-reference-list')) {
    summary.textContent = '他の対応言語を見る';
  }
}

function makeSourceLink(check: DetailText, candidate: Candidate) {
  const source = check.source ? candidate.referenceLinks?.[check.source] : undefined;
  const url = source?.url ?? check.source;
  if (!url?.startsWith('https://')) return;
  const link = document.createElement('a');
  link.className = 'section-link';
  link.textContent = source?.title ?? check.label;
  link.href = url;
  return link;
}

function appendText(element: Element, { summary, note }: DetailText) {
  for (const text of new Set([summary, note])) {
    if (!text) continue;
    const paragraph = document.createElement('p');
    paragraph.textContent = text;
    element.append(paragraph);
  }
}

function makeBadge(check: Check) {
  if (check.badgeLabel === null) return;
  const badge = document.createElement('span');
  badge.className = 'support-tag';
  badge.dataset.status = check.status;
  badge.textContent = check.badgeLabel ?? supportLabels[check.status];
  return badge;
}

function makeNote(check: Check, candidate: Candidate) {
  const item = document.createElement('li');
  item.dataset.status = check.status;
  const heading = document.createElement('strong');
  heading.textContent = check.label;
  const badge = makeBadge(check);
  if (badge) item.append(badge);
  item.append(heading);
  appendText(item, check);
  const source = makeSourceLink(check, candidate);
  if (source) item.append(source);
  return item;
}

function makeCard(
  check: Check,
  candidate: Candidate,
  id: string,
  icon?: HTMLTemplateElement,
  entries: DetailCard['entries'] = [],
) {
  const item = document.createElement('li');
  item.dataset.status = check.status;
  item.dataset.detailCard = id;
  const face = document.createElement('div');
  face.className = 'matching-detail-card-face flex flex-col justify-between gap-[0.32rem]';
  const heading = document.createElement('div');
  heading.className =
    'matching-detail-card-heading relative flex flex-col items-center gap-[0.18rem] text-center leading-[1.38]';
  if (icon) heading.append(icon.content.cloneNode(true));
  const label = document.createElement('strong');
  label.textContent = check.label;
  heading.append(label);
  const badge = makeBadge(check);
  if (badge) {
    badge.classList.toggle('matching-visually-hidden', check.status === 'supported');
    heading.append(badge);
  }
  face.append(heading);
  item.append(face);
  const source = makeSourceLink(check, candidate);
  if (check.summary || check.note || source || entries.length) {
    const notes = document.createElement('div');
    notes.className = 'matching-detail-card-notes';
    notes.id = `matching-detail-notes-${id}`;
    appendText(notes, check);
    if (source) notes.append(source);
    if (entries.length) {
      const evidence = document.createElement('ul');
      evidence.className = 'matching-detail-card-evidence';
      evidence.append(...entries.map((entry) => makeNote(entry, candidate)));
      notes.append(evidence);
    }
    face.append(makeToggle(check.label, notes));
    item.append(notes);
  }
  return item;
}

function makeToggle(label: string, notes: HTMLElement) {
  notes.hidden = true;
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className =
    'matching-detail-card-toggle flex cursor-pointer items-center gap-[0.35rem] self-center rounded-[5px] border border-solid border-ui-line bg-transparent px-[0.55rem] py-[0.22rem] text-[0.75rem] text-inherit';
  toggle.textContent = '詳細';
  toggle.setAttribute('aria-label', `${label}の詳細`);
  toggle.setAttribute('aria-controls', notes.id);
  toggle.setAttribute('aria-expanded', 'false');
  toggle.addEventListener('click', () => {
    notes.hidden = !notes.hidden;
    toggle.setAttribute('aria-expanded', String(!notes.hidden));
  });
  return toggle;
}
