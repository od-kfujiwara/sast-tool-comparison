import { supportLabels } from './tool-labels';
import {
  compareChecks,
  getConfigurationDetails,
  getCriteria,
  matchCandidate,
  recommendDeliveries,
} from './matching';
import type { Answers, Candidate, Check, Match } from './matching';
import type { Route } from './matching-evidence';
import { deliveryLabels, executionMethodLabels, scanScopeAvailability } from './matching-options';
import type { Question } from './matching-options';

const root = document.querySelector<HTMLElement>('[data-matching]');
if (root) initializeMatching(root);

function initializeMatching(root: HTMLElement) {
  const form = root.querySelector<HTMLFormElement>('[data-matching-form]')!;
  const steps = [...form.querySelectorAll<HTMLElement>('[data-step]')];
  const progress = form.querySelector<HTMLProgressElement>('progress')!;
  const stepNumber = form.querySelector<HTMLElement>('[data-step-number]')!;
  const stepTotal = form.querySelector<HTMLElement>('[data-step-total]')!;
  const back = form.querySelector<HTMLButtonElement>('[data-back]')!;
  const next = form.querySelector<HTMLButtonElement>('[data-next]')!;
  const clearChoice = form.querySelector<HTMLButtonElement>('[data-clear-choice]')!;
  const triggerInputs = [...form.querySelectorAll<HTMLInputElement>('input[name="trigger"]')];
  const scopeStep = form.querySelector<HTMLElement>('[data-step="scope"]')!;
  const fullScope = scopeStep.querySelector<HTMLInputElement>('input[value="full"]')!;
  const diffScope = scopeStep.querySelector<HTMLInputElement>('input[value="diff"]')!;
  const diffCard = diffScope.closest('label')!;
  const results = root.querySelector<HTMLElement>('[data-matching-results]')!;
  const dialog = root.querySelector<HTMLDialogElement>('[data-match-dialog]')!;
  const detailTitle = dialog.querySelector<HTMLElement>('[data-match-detail-title]')!;
  const detailBody = dialog.querySelector<HTMLElement>('[data-match-detail-body]')!;
  const resultAnswers = results.querySelector<HTMLUListElement>('[data-answers]')!;
  const recommendationSection = results.querySelector<HTMLElement>('[data-recommendations]')!;
  const recommendationTitle = recommendationSection.querySelector<HTMLElement>(
    '[data-recommendation-title]',
  )!;
  const recommendationList = recommendationSection.querySelector<HTMLElement>(
    '[data-recommendation-list]',
  )!;
  const recommendationEmpty = recommendationSection.querySelector<HTMLElement>(
    '[data-recommendation-empty]',
  )!;
  const groups = [...results.querySelectorAll<HTMLElement>('[data-match-group]')];
  const questions = JSON.parse(root.dataset.questions!) as Question[];
  const candidates = JSON.parse(root.dataset.candidates!) as Candidate[];
  const templates = new Map(
    [...root.querySelectorAll<HTMLTemplateElement>('[data-match-card]')].map((template) => [
      template.dataset.matchCard!,
      template,
    ]),
  );
  const recommendationTemplates = new Map(
    [...root.querySelectorAll<HTMLTemplateElement>('[data-recommendation-card]')].map(
      (template) => [template.dataset.recommendationCard!, template],
    ),
  );
  let currentStep = steps[0];
  let activeSteps = steps;
  let detailOpener: HTMLButtonElement | undefined;
  let startedOnBackdrop = false;

  function focusHeading(heading: HTMLElement) {
    heading.focus({ preventScroll: true });
    heading.scrollIntoView({ block: 'nearest' });
  }

  function showStep(selectedStep: HTMLElement, moveFocus = true) {
    currentStep = selectedStep;
    for (const step of steps) {
      step.hidden = step !== currentStep;
      step.inert = step.hidden;
    }
    results.hidden = true;
    form.hidden = false;
    syncDependentChoices();
    updateClearChoice();
    if (moveFocus) focusHeading(currentStep.querySelector('h2')!);
  }

  function updateClearChoice() {
    clearChoice.hidden = !currentStep.querySelector('input[type="radio"]:checked');
  }

  function syncDependentChoices() {
    const selectedTriggers = triggerInputs
      .filter(({ checked }) => checked)
      .map(({ value }) => value);
    const { full, diff } = scanScopeAvailability(selectedTriggers);
    fullScope.disabled = !full;
    diffScope.disabled = !diff;
    diffCard.hidden = !diff;
    if (!full) fullScope.checked = false;
    if (!diff) diffScope.checked = false;

    activeSteps = full ? steps : steps.filter((step) => step !== scopeStep);
    const position = activeSteps.indexOf(currentStep);
    stepNumber.textContent = String(position + 1);
    stepTotal.textContent = String(activeSteps.length);
    progress.max = activeSteps.length;
    progress.value = position + 1;
    back.hidden = position === 0;
    next.textContent = position === activeSteps.length - 1 ? '結果を見る' : '次へ';
  }

  function showResults() {
    const data = new FormData(form);
    const answers: Answers = Object.fromEntries(
      [...new Set(data.keys())].map((name) => [name, data.getAll(name).map(String)]),
    );
    const criteria = getCriteria(questions, answers);
    const matches = criteria.length
      ? candidates
          .map((candidate) => matchCandidate(candidate, criteria))
          .sort((left, right) => compareChecks(left.checks, right.checks))
      : [];

    const recommendations = recommendDeliveries(matches);
    recommendationSection.hidden = criteria.length === 0;
    recommendationEmpty.hidden = recommendations.length > 0;
    recommendationTitle.textContent =
      recommendations.length === 1
        ? `おすすめは${deliveryLabels[recommendations[0]]}です`
        : recommendations.length
          ? 'おすすめの提供形態'
          : '追加確認が必要';
    recommendationList.replaceChildren(
      ...recommendations.map((delivery) => {
        const card = recommendationTemplates
          .get(delivery)!
          .content.cloneNode(true) as DocumentFragment;
        card.querySelector<HTMLElement>('[data-recommendation-label]')!.hidden =
          recommendations.length === 1;
        return card;
      }),
    );
    resultAnswers.replaceChildren(
      ...criteria.map(({ question, label }) => {
        const item = document.createElement('li');
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'button filter-chip';
        button.textContent = label;
        button.setAttribute('aria-label', `${label}の回答を見直す`);
        button.addEventListener('click', () => showStep(steps[questions.indexOf(question)]));
        item.append(button);
        return item;
      }),
    );
    resultAnswers.hidden = criteria.length === 0;
    for (const group of groups) {
      const items = matches.filter((item) => item.group === group.dataset.matchGroup);
      group.hidden = items.length === 0;
      group.querySelector<HTMLElement>('[data-group-count]')!.textContent = String(items.length);
      group
        .querySelector<HTMLElement>('[data-match-list]')!
        .replaceChildren(...items.map(makeCard));
      if (group instanceof HTMLDetailsElement) group.open = group.dataset.matchGroup === 'review';
    }

    form.hidden = true;
    results.hidden = false;
    focusHeading(results.querySelector('h2')!);
  }

  function routeMethod(route: Route) {
    return route.method ?? (route.integration && executionMethodLabels[route.integration]);
  }

  function makeCard(match: Match) {
    const card = templates.get(match.key)!.content.cloneNode(true) as DocumentFragment;
    const template = card.querySelector<HTMLTemplateElement>('[data-match-detail]')!;
    const opener = card.querySelector<HTMLButtonElement>('[data-open-match-detail]')!;
    const logo = card.querySelector('.tool-logo')!;
    const product = card.querySelector('h4')!.textContent ?? '';
    template.remove();
    const condition =
      match.group !== 'mismatch' &&
      match.checks.find(({ status, cardNote }) => status === 'conditional' && cardNote)?.cardNote;
    if (condition) {
      const note = card.querySelector<HTMLElement>('[data-card-condition]')!;
      note.textContent = condition;
      note.hidden = false;
      opener.setAttribute('aria-describedby', note.id);
    }

    opener.addEventListener('click', () => {
      const content = template.content.cloneNode(true) as DocumentFragment;
      populateDetails(
        content,
        match,
        candidates.find(({ key }) => key === match.key)!,
      );
      detailTitle.replaceChildren(logo.cloneNode(true), product);
      detailBody.replaceChildren(content);
      detailOpener = opener;
      dialog.showModal();
      dialog.scrollTop = 0;
      detailTitle.focus({ preventScroll: true });
    });
    return card;
  }

  function populateDetails(content: DocumentFragment, match: Match, candidate: Candidate) {
    const { route } = match;
    const facts = getConfigurationDetails(candidate, route);
    const execution: Check[] = [facts.transfer];
    if (route) {
      const deliveryBadge = content.querySelector<HTMLElement>('[data-detail-delivery]')!;
      deliveryBadge.textContent = deliveryLabels[route.delivery];
      deliveryBadge.hidden = false;
      execution.unshift({
        ...route.evidence,
        label: '実行方法',
        note:
          route.evidence.note && route.evidence.note !== facts.transfer.note
            ? route.evidence.note
            : (routeMethod(route) ?? ''),
        badgeLabel: null,
      });
    }

    const otherMethods = new Map<string, Check>();
    for (const other of candidate.routes ?? []) {
      if (other.evidence.status !== 'supported' && other.evidence.status !== 'conditional')
        continue;
      const method = routeMethod(other);
      if (route && other.delivery === route.delivery && method === routeMethod(route)) continue;
      const label = [deliveryLabels[other.delivery], method].filter(Boolean).join(' · ');
      if (!otherMethods.has(label))
        otherMethods.set(label, { ...other.evidence, label, badgeLabel: null });
    }
    if (otherMethods.size) {
      const otherRoutes = content.querySelector<HTMLDetailsElement>('[data-other-routes]')!;
      otherRoutes.hidden = false;
      otherRoutes
        .querySelector('ul')!
        .append(...[...otherMethods.values()].map((check) => makeCheck(check, candidate)));
    }

    const selectedLanguages = match.checks.filter(({ question }) => question === 'language');
    if (selectedLanguages.length) {
      const list = content.querySelector<HTMLUListElement>('[data-selected-languages]')!;
      list.hidden = false;
      list.append(...selectedLanguages.map((check) => makeCheck(check, candidate)));
      const languages = content.querySelector<HTMLDetailsElement>('[data-detail-languages]')!;
      const selected = new Set(selectedLanguages.map(({ label }) => label));
      for (const language of languages.querySelectorAll('[data-detail-language]')) {
        if (selected.has(language.textContent?.trim() ?? '')) language.remove();
      }
      languages.querySelector('summary')!.textContent = languages.querySelector(
        '[data-detail-language]',
      )
        ? '他の対応言語を見る'
        : '対応範囲・出典を見る';
    }

    for (const [selector, checks] of [
      ['[data-execution]', execution],
      ['[data-scan-facts]', facts.scans],
      ['[data-scan-scopes]', facts.scanScopes],
      ['[data-result-locations]', facts.results],
      ['[data-customization-facts]', facts.customization],
    ] as const) {
      const list = content.querySelector<HTMLUListElement>(selector)!;
      if (checks.length) {
        list.hidden = false;
        list.append(...checks.map((check) => makeCheck(check, candidate)));
      } else if (!list.hidden) {
        const item = document.createElement('li');
        item.textContent = 'この構成について公開資料で確認できる情報はありません。';
        list.append(item);
      }
    }
  }

  function makeCheck(check: Check, candidate: Candidate) {
    const item = document.createElement('li');
    if (check.badgeLabel !== null) {
      const badge = document.createElement('span');
      badge.className = 'support-tag';
      badge.dataset.status = check.status;
      badge.textContent = check.badgeLabel ?? supportLabels[check.status];
      item.append(badge);
    }
    const label = document.createElement('strong');
    label.textContent = check.label;
    item.append(label);
    for (const text of [check.summary, check.note]) {
      if (!text) continue;
      const paragraph = document.createElement('p');
      paragraph.textContent = text;
      item.append(paragraph);
    }
    const source = check.source && (candidate.referenceUrls?.[check.source] ?? check.source);
    if (source?.startsWith('https://')) {
      const link = document.createElement('a');
      link.className = 'section-link';
      link.textContent = '出典・条件を見る';
      link.href = source;
      item.append(link);
    }
    return item;
  }

  function advance() {
    const upcomingStep = activeSteps[activeSteps.indexOf(currentStep) + 1];
    if (upcomingStep) showStep(upcomingStep);
    else showResults();
  }

  function isBackdropClickTarget(event: MouseEvent) {
    if (event.target !== dialog) return false;
    const { left, right, top, bottom } = dialog.getBoundingClientRect();
    const { clientX, clientY } = event;
    return clientX < left || clientX >= right || clientY < top || clientY >= bottom;
  }

  form.addEventListener('input', () => {
    syncDependentChoices();
    updateClearChoice();
  });
  dialog.addEventListener('pointerdown', (event) => {
    startedOnBackdrop = isBackdropClickTarget(event);
  });
  dialog.addEventListener('click', (event) => {
    const dismiss = startedOnBackdrop && isBackdropClickTarget(event);
    startedOnBackdrop = false;
    if (dismiss) dialog.close();
  });
  dialog.addEventListener('close', () => detailOpener?.focus({ preventScroll: true }));
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    advance();
  });
  back.addEventListener('click', () => showStep(activeSteps[activeSteps.indexOf(currentStep) - 1]));
  clearChoice.addEventListener('click', () => {
    const selected = currentStep.querySelector<HTMLInputElement>('input[type="radio"]:checked');
    if (selected) {
      selected.checked = false;
      selected.focus();
    }
    syncDependentChoices();
    updateClearChoice();
  });
  results
    .querySelector('[data-edit-answers]')!
    .addEventListener('click', () => showStep(currentStep));
  results.querySelector('[data-reset-answers]')!.addEventListener('click', () => {
    form.reset();
    form.querySelector('details')?.removeAttribute('open');
    showStep(steps[0]);
  });
  showStep(steps[0], false);
}
