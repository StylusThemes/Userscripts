// ==UserScript==
// @name          Mediux - Auto-fill description field
// @version       1.1.1
// @description   Adds a button to auto-fill the description field with attribution text
// @author        Journey Over
// @license       MIT
// @match         *://mediux.io/*
// @require       https://cdn.jsdelivr.net/gh/StylusThemes/Userscripts@9e8f1b9bdc1acac2e76f3e8d2348f76817ec5bf4/libs/utils/utils.min.js
// @grant         none
// @run-at        document-end
// @icon          https://www.google.com/s2/favicons?sz=32&domain=mediux.io
// @homepageURL   https://github.com/StylusThemes/Userscripts
// @downloadURL   https://raw.githubusercontent.com/StylusThemes/Userscripts/main/userscripts/mediux-autofill-description.user.js
// @updateURL     https://raw.githubusercontent.com/StylusThemes/Userscripts/main/userscripts/mediux-autofill-description.user.js
// ==/UserScript==

(function() {
  'use strict';

  const logger = Logger('Mediux - Auto-fill description field', { debug: false });

  const BUTTON_CLASS = 'mediux-autofill-btn';
  const LINK_PATTERN = () => /\[([^\]]+)\]\(([^)\s]+)\)/g;
  const BUTTON_LABEL = 'Fill Credits';
  const TOOLBAR_SELECTOR = '[role="toolbar"][aria-label="Formatting"]';
  const RICH_EDITOR_SELECTOR = '.ProseMirror[contenteditable="true"]';
  const TEXTAREA_SELECTOR = 'textarea';
  const SETTLE_DELAY_MS = 100;
  const FLASH_DELAY_MS = 1500;
  const INJECT_DELAY_MS = 150;

  const BUTTON_CLASSES = [
    'group/button relative inline-flex shrink-0 items-center justify-center',
    'rounded-action font-medium whitespace-nowrap outline-none select-none',
    'hover:bg-muted active:bg-muted-hover touch-hit h-8 min-w-8 gap-1.5',
    'rounded-menu-item px-2 text-caption text-muted-foreground hover:text-foreground'
  ].join(' ');

  const ATTRIBUTION = {
    intro: 'All artwork, text, and assets used are sourced from or created using:',
    items: [
      'Databases & Repositories: CineMaterial, FanArt.tv, IMDB, MediUX, MovieStillsDB, PXFuel, Rotten Tomatoes, TMDB, TPDB, and TVDB.',
      'Official Sources: Original networks, streaming services, and promotional materials.',
      'General Search: Google Images.',
      'Tools: [Poster Tools](https://postertools.org/poster-lab/)',
      'Original Content: Created and edited by me unless specifically stated otherwise.'
    ],
    outro: 'If you feel that your artwork has been used improperly, please report the poster.'
  };

  // Verify every line landed; a pre-existing intro must not pass for a complete fill.
  const MARKER_LINES = [ATTRIBUTION.intro, ...ATTRIBUTION.items, ATTRIBUTION.outro]
    .map(line => line.replace(LINK_PATTERN(), '$1'));

  const escapeHtml = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  const asHtml = (line) => escapeHtml(line).replace(LINK_PATTERN(), '<a href="$2">$1</a>');
  const asMarkdown = (line) => line;
  const asText = (line) => line.replace(LINK_PATTERN(), '$1 ($2)');

  const ATTRIBUTION_HTML = [
    `<p>${asHtml(ATTRIBUTION.intro)}</p>`,
    '<ul>',
    ...ATTRIBUTION.items.map(item => `<li>${asHtml(item)}</li>`),
    '</ul>',
    `<p>${asHtml(ATTRIBUTION.outro)}</p>`
  ].join('');

  const ATTRIBUTION_MARKDOWN = [
    asMarkdown(ATTRIBUTION.intro),
    '',
    ...ATTRIBUTION.items.map(item => `- ${asMarkdown(item)}`),
    '',
    asMarkdown(ATTRIBUTION.outro)
  ].join('\n');

  const ATTRIBUTION_TEXT = [
    asText(ATTRIBUTION.intro),
    '',
    ...ATTRIBUTION.items.map(asText),
    '',
    asText(ATTRIBUTION.outro)
  ].join('\n');

  const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

  function isVisible(element) {
    return Boolean(element.offsetWidth || element.offsetHeight || element.getClientRects().length);
  }

  function getEditorTarget(container) {
    const textarea = container.querySelector(TEXTAREA_SELECTOR);
    const richEditor = container.querySelector(RICH_EDITOR_SELECTOR);

    // The editor switches between a ProseMirror "Rich text" view and a plain
    // textarea in "Markdown" mode, so use whichever one is actually visible.
    if (textarea && (!richEditor || isVisible(textarea))) return { kind: 'plain', element: textarea };
    if (richEditor) return { kind: 'rich', element: richEditor };
    if (textarea) return { kind: 'plain', element: textarea };
    return null;
  }

  function selectAll(element) {
    element.focus();

    const selection = window.getSelection();
    if (!selection) return;

    const range = document.createRange();
    range.selectNodeContents(element);
    selection.removeAllRanges();
    selection.addRange(range);

    // Nudge ProseMirror into syncing its internal selection before editing.
    document.dispatchEvent(new Event('selectionchange'));
  }

  function containsAttribution(element) {
    if (element instanceof HTMLTextAreaElement) {
      return element.value.includes(ATTRIBUTION_MARKDOWN);
    }

    const content = element.textContent || '';
    return MARKER_LINES.every(line => content.includes(line));
  }

  function pasteHtml(element) {
    const data = new DataTransfer();
    data.setData('text/html', ATTRIBUTION_HTML);
    data.setData('text/plain', ATTRIBUTION_TEXT);

    element.dispatchEvent(new ClipboardEvent('paste', {
      bubbles: true,
      cancelable: true,
      clipboardData: data
    }));
  }

  // Tried in order until one lands. execCommand is deprecated but keeps the
  // change in ProseMirror's undo/redo history, which direct DOM edits would bypass.
  const RICH_STRATEGIES = [
    () => document.execCommand('insertHTML', false, ATTRIBUTION_HTML),
    (editor) => pasteHtml(editor),
    () => document.execCommand('insertText', false, ATTRIBUTION_TEXT)
  ];

  async function fillRichEditor(editor) {
    for (const strategy of RICH_STRATEGIES) {
      selectAll(editor);

      try {
        strategy(editor);
      } catch (error) {
        logger.warn('Insertion strategy failed', error);
        continue;
      }

      // ProseMirror parses the DOM change asynchronously, so verify after a tick.
      await sleep(SETTLE_DELAY_MS);
      if (containsAttribution(editor)) return true;
    }

    return false;
  }

  function fillTextarea(textarea) {
    textarea.focus();

    // Use the native setter so React-style controlled inputs pick up the change.
    const valueSetter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
    valueSetter.call(textarea, ATTRIBUTION_MARKDOWN);
    textarea.dispatchEvent(new Event('input', { bubbles: true }));

    return containsAttribution(textarea);
  }

  async function fillEditor(container) {
    const target = getEditorTarget(container);
    if (!target) {
      logger.error('Description editor not found.');
      return false;
    }

    return target.kind === 'rich' ? fillRichEditor(target.element) : fillTextarea(target.element);
  }

  async function flashButton(button, message) {
    button.textContent = message;
    await sleep(FLASH_DELAY_MS);
    button.textContent = BUTTON_LABEL;
  }

  function createButton(toolbar) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `${BUTTON_CLASS} ${BUTTON_CLASSES}`;
    button.textContent = BUTTON_LABEL;
    button.title = 'Fill the description with attribution credits';
    button.setAttribute('aria-label', button.title);

    button.addEventListener('click', async () => {
      // Resolve the editor at click time; the page may have swapped it out since injection.
      const container = findEditorContainer(toolbar);
      const filled = container ? await fillEditor(container) : false;
      if (!filled) logger.warn('Attribution text was not inserted.');
      flashButton(button, filled ? 'Filled!' : 'Failed');
    });

    return button;
  }

  function findEditorContainer(toolbar) {
    let container = toolbar.parentElement;

    // Walk up so a wrapper added around the toolbar does not break injection.
    while (container && container !== document.body) {
      if (getEditorTarget(container)) return container;
      container = container.parentElement;
    }

    return null;
  }

  function injectButtons() {
    for (const toolbar of document.querySelectorAll(TOOLBAR_SELECTOR)) {
      if (toolbar.querySelector(`.${BUTTON_CLASS}`)) continue;

      const container = findEditorContainer(toolbar);
      if (!container) continue;

      const button = createButton(toolbar);
      const modeToggle = toolbar.querySelector('.ml-auto');

      if (modeToggle?.parentElement === toolbar) {
        modeToggle.before(button);
      } else {
        toolbar.append(button);
      }
    }
  }

  // Throttle rather than debounce: a debounce never fires while the page keeps
  // mutating (SPA route changes, animations), which would starve re-injection.
  let injectionQueued = false;

  function scheduleInjection() {
    if (injectionQueued) return;
    injectionQueued = true;
    setTimeout(() => {
      injectionQueued = false;
      injectButtons();
    }, INJECT_DELAY_MS);
  }

  // Observe the root so a replaced <body> during navigation can't orphan the observer.
  new MutationObserver(scheduleInjection).observe(document.documentElement, { childList: true, subtree: true });

  injectButtons();
})();
