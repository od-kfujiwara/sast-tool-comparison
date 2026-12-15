import { initializeMatchingDetail } from './matching-detail-browser';
import { compareChecks, getCriteria, matchCandidate, recommendDeliveries } from './matching';
import type { Answers, Candidate, Match } from './matching';
import { deliveryLabels, scanScopeAvailability } from './matching-options';
import type { Delivery, Question } from './matching-options';

const root = document.querySelector<HTMLElement>('[data-matching]');
if (root) initializeMatching(root);

function readAnswers(form: HTMLFormElement): Answers {
  const answers: Answers = Object.create(null);
  for (const [name, value] of new FormData(form)) {
    if (typeof value === 'string' && value) (answers[name] ??= []).push(value);
  }
  return answers;
}

function setAnswers(form: HTMLFormElement, answers?: Answers) {
  for (const input of form.querySelectorAll<HTMLInputElement>(
    'input[type="checkbox"], input[type="radio"]',
  )) {
    const values = answers?.[input.name];
    input.checked =
      Array.isArray(values) && values.length ? values.includes(input.value) : input.value === '';
  }
}

function bindScopeChoices(form: HTMLFormElement) {
  const triggerInputs = [...form.querySelectorAll<HTMLInputElement>('input[name="trigger"]')];
  const fullScope = form.querySelector<HTMLInputElement>('input[name="scope"][value="full"]')!;
  const diffScope = form.querySelector<HTMLInputElement>('input[name="scope"][value="diff"]')!;
  const diffCard = diffScope.closest('label')!;
  return () => {
    const selectedTriggers = triggerInputs
      .filter(({ checked }) => checked)
      .map(({ value }) => value);
    const { full, diff } = scanScopeAvailability(selectedTriggers);
    fullScope.disabled = !full;
    diffScope.disabled = !diff;
    diffCard.hidden = !diff;
    if (!full) fullScope.checked = false;
    if (!diff) diffScope.checked = false;
    return full;
  };
}

function initializeMatching(root: HTMLElement) {
  const overview = root.querySelector<HTMLElement>('[data-matching-overview]')!;
  const form = root.querySelector<HTMLFormElement>('[data-matching-form]')!;
  const steps = [...form.querySelectorAll<HTMLElement>('[data-step]')];
  const progressHeader = form.querySelector<HTMLElement>('[data-question-progress]')!;
  const questionPanel = form.querySelector<HTMLElement>('[data-question-panel]')!;
  const progress = form.querySelector<HTMLProgressElement>('progress')!;
  const stepNumber = form.querySelector<HTMLElement>('[data-step-number]')!;
  const stepTotal = form.querySelector<HTMLElement>('[data-step-total]')!;
  const back = form.querySelector<HTMLButtonElement>('[data-back]')!;
  const next = form.querySelector<HTMLButtonElement>('[data-next]')!;
  const clearChoice = form.querySelector<HTMLButtonElement>('[data-clear-choice]')!;
  const syncQuizScopes = bindScopeChoices(form);
  const scopeStep = form.querySelector<HTMLElement>('[data-step="scope"]')!;
  const results = root.querySelector<HTMLElement>('[data-matching-results]')!;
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
      (template) => [template.dataset.recommendationCard as Delivery, template],
    ),
  );
  const showDetail = initializeMatchingDetail(root, candidates);
  let currentStep = steps[0];
  let activeSteps = steps;
  const storageKey = `sast-matching-dev:${location.pathname}`;

  function saveProgress() {
    if (!import.meta.env.DEV) return;
    try {
      sessionStorage.setItem(
        storageKey,
        JSON.stringify({
          step: currentStep.dataset.step,
          results: !results.hidden,
          answers: readAnswers(form),
        }),
      );
    } catch {
      // The quiz can continue when browser storage is unavailable.
    }
  }

  function restoreProgress() {
    try {
      const saved = JSON.parse(sessionStorage.getItem(storageKey) ?? 'null');
      if (!saved) return false;
      setAnswers(form, saved.answers);
      syncDependentChoices();
      const step = activeSteps.find((step) => step.dataset.step === saved.step) ?? steps[0];
      showStep(step, false);
      if (saved.results === true) showResults(false);
      return true;
    } catch {
      return false;
    }
  }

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
    saveProgress();
    if (moveFocus) focusHeading(currentStep.querySelector('h2')!);
  }

  function updateClearChoice() {
    clearChoice.hidden = !currentStep.querySelector('input[type="radio"]:checked');
  }

  function syncDependentChoices() {
    activeSteps = syncQuizScopes() ? steps : steps.filter((step) => step !== scopeStep);
    const position = activeSteps.indexOf(currentStep);
    const isIntro = position === 0;
    overview.hidden = !isIntro || !results.hidden;
    progressHeader.hidden = isIntro;
    questionPanel.hidden = isIntro;
    stepNumber.textContent = String(position);
    stepTotal.textContent = String(activeSteps.length - 1);
    progress.max = activeSteps.length - 1;
    progress.value = position;
    back.hidden = isIntro;
    next.textContent = isIntro
      ? '診断を始める'
      : position === activeSteps.length - 1
        ? '結果を見る'
        : '次へ';
  }

  function showResults(moveFocus = true) {
    const answers = getCriteria(questions, readAnswers(form));
    const budget = answers.find(({ question }) => question.id === 'budget')?.value;
    const criteria = answers.filter(({ question }) => question.id !== 'budget');
    const hasCriteria = criteria.length > 0;
    const freeOnly = budget === 'free-only';
    const preferFree = budget === 'prefer-free';
    const matches = candidates
      .map((candidate) => {
        const match = matchCandidate(candidate, criteria);
        const isFree = Boolean(candidate.isFree);
        return {
          ...match,
          isFree,
          group: freeOnly && !isFree ? ('mismatch' as const) : match.group,
        };
      })
      .sort(
        (left, right) =>
          (preferFree ? Number(right.isFree) - Number(left.isFree) : 0) ||
          compareChecks(left.checks, right.checks),
      );

    const displayedDeliveries =
      hasCriteria || freeOnly ? recommendDeliveries(matches) : [...recommendationTemplates.keys()];
    const singleRecommendation = hasCriteria && displayedDeliveries.length === 1;
    recommendationSection.hidden = false;
    recommendationEmpty.hidden = displayedDeliveries.length > 0;
    recommendationTitle.textContent = singleRecommendation
      ? `おすすめは${deliveryLabels[displayedDeliveries[0]]}です`
      : displayedDeliveries.length
        ? 'おすすめの提供形態'
        : '追加確認が必要';
    recommendationList.replaceChildren(
      ...displayedDeliveries.map((delivery) => {
        const card = recommendationTemplates
          .get(delivery)!
          .content.cloneNode(true) as DocumentFragment;
        card.querySelector<HTMLElement>('[data-recommendation-label]')!.hidden =
          singleRecommendation;
        return card;
      }),
    );
    for (const tag of resultAnswers.querySelectorAll('[data-answer-tag]')) tag.remove();
    resultAnswers.append(
      ...answers.map(({ label }) => {
        const item = document.createElement('li');
        item.setAttribute('data-answer-tag', '');
        item.className = 'button bg-[ButtonFace] text-[ButtonText]';
        item.textContent = label;
        return item;
      }),
    );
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
    saveProgress();
    if (moveFocus) focusHeading(results.querySelector('h2')!);
  }

  function makeCard(match: Match) {
    const card = templates.get(match.key)!.content.cloneNode(true) as DocumentFragment;
    const template = card.querySelector<HTMLTemplateElement>('[data-match-detail]')!;
    const opener = card.querySelector<HTMLButtonElement>('[data-open-match-detail]')!;
    const logo = card.querySelector('[data-tool-logo]')!;
    const product = card.querySelector('h4')!.textContent ?? '';
    template.remove();
    const notes = match.checks.filter(
      ({ status, cardNote }) => status === 'conditional' && cardNote,
    );
    const condition =
      match.group !== 'mismatch' &&
      (notes.find(({ partialLanguageSupport }) => partialLanguageSupport) ?? notes[0])?.cardNote;
    if (condition) {
      const note = card.querySelector<HTMLElement>('[data-card-condition]')!;
      note.textContent = condition;
      note.hidden = false;
      opener.setAttribute('aria-describedby', note.id);
    }

    opener.addEventListener('click', () => showDetail({ template, opener, logo, product, match }));
    return card;
  }

  function advance() {
    const upcomingStep = activeSteps[activeSteps.indexOf(currentStep) + 1];
    if (upcomingStep) showStep(upcomingStep);
    else showResults();
  }

  form.addEventListener('input', () => {
    syncDependentChoices();
    updateClearChoice();
    saveProgress();
  });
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
    saveProgress();
  });
  results
    .querySelector('[data-edit-answers]')!
    .addEventListener('click', () => showStep(currentStep));
  results.querySelector('[data-reset-answers]')!.addEventListener('click', () => {
    form.reset();
    form.querySelector('details')?.removeAttribute('open');
    showStep(steps[0]);
  });
  initializeResultFilters(root, form, () => {
    syncDependentChoices();
    showResults(false);
  });
  if (!import.meta.env.DEV || !restoreProgress()) showStep(steps[0], false);
}

function initializeResultFilters(root: HTMLElement, quiz: HTMLFormElement, apply: () => void) {
  const opener = root.querySelector<HTMLButtonElement>('[data-open-filters]')!;
  const dialog = root.querySelector<HTMLDialogElement>('#matching-filters')!;
  const form = dialog.querySelector<HTMLFormElement>('[data-filter-form]')!;
  const body = form.querySelector<HTMLElement>('[data-filter-body]')!;
  const scope = form.querySelector<HTMLElement>('[data-filter-question="scope"]')!;
  const moreLanguages = form.querySelector<HTMLDetailsElement>('[data-filter-more-languages]');
  const syncScopes = bindScopeChoices(form);

  function syncFilterChoices() {
    scope.hidden = !syncScopes();
  }

  opener.addEventListener('click', () => {
    setAnswers(form, readAnswers(quiz));
    syncFilterChoices();
    if (moreLanguages) {
      moreLanguages.open = Boolean(moreLanguages.querySelector('input:checked'));
    }
    dialog.showModal();
    body.scrollTop = 0;
    dialog.querySelector('h2')!.focus({ preventScroll: true });
  });
  form.addEventListener('input', syncFilterChoices);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    setAnswers(quiz, readAnswers(form));
    dialog.close();
    apply();
  });
  for (const cancel of form.querySelectorAll<HTMLButtonElement>('[data-filter-cancel]')) {
    cancel.addEventListener('click', () => dialog.close());
  }
  dialog.addEventListener('close', () => opener.focus({ preventScroll: true }));
}
