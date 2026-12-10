(() => {
  const storageKey = 'sast-comparison-theme';
  const root = document.documentElement;
  const themeColor = document.querySelector('meta[name="theme-color"]');

  function applyTheme(theme = 'dark') {
    root.dataset.theme = theme;
    themeColor?.setAttribute('content', theme === 'light' ? '#ffffff' : '#111111');
  }

  try {
    applyTheme(localStorage.getItem(storageKey) === 'light' ? 'light' : 'dark');
  } catch {
    applyTheme();
  }

  document.addEventListener(
    'DOMContentLoaded',
    () => {
      const toggle = document.querySelector('[data-theme-toggle]');
      if (!toggle) return;
      const updateLabel = () => {
        const nextMode = root.dataset.theme === 'light' ? 'ダークモード' : 'ライトモード';
        toggle.setAttribute('aria-label', `${nextMode}に切り替える`);
      };
      updateLabel();
      toggle.addEventListener('click', () => {
        const theme = root.dataset.theme === 'light' ? 'dark' : 'light';
        applyTheme(theme);
        updateLabel();
        try {
          localStorage.setItem(storageKey, theme);
        } catch {
          // Keep switching available when browser storage is unavailable.
        }
      });
      toggle.removeAttribute('hidden');
    },
    { once: true },
  );
})();
