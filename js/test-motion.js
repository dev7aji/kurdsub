/* TEST-ONLY Home preview, bridge connector, divider beam and reveal. */
(() => {
  'use strict';

  const media = window.matchMedia?.('(prefers-reduced-motion: reduce)');

  function startAuthEnhancement() {
    const modal = document.getElementById('auth-modal');
    const card = modal?.querySelector('.ut-modal');
    const form = document.getElementById('auth-form');
    if (!card || !form || card.classList.contains('ut-auth-enhanced')) return;
    card.classList.add('ut-auth-enhanced');

    const banner = document.createElement('div');
    banner.className = 'ut-auth-banner';
    const mark = document.createElement('span');
    mark.className = 'ut-auth-wave';
    mark.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < 5; i++) mark.append(document.createElement('i'));
    const brand = document.createElement('span');
    brand.className = 'ut-auth-brand';
    brand.textContent = 'KurdSub';
    const reassurance = document.createElement('span');
    reassurance.className = 'ut-auth-reassurance';
    banner.append(mark, brand, reassurance);
    card.insertBefore(banner, card.querySelector('#auth-modal-title'));

    const footer = document.createElement('div');
    footer.className = 'ut-auth-footer';
    const separator = document.createElement('span');
    separator.className = 'ut-auth-separator';
    const demo = document.createElement('button');
    demo.type = 'button';
    demo.className = 'ut-auth-demo';
    let returnFocus = true;
    demo.addEventListener('click', () => {
      returnFocus = false;
      window.closeAuthModal();
      window.goToHomeSection('home-live-preview');
    });
    footer.append(separator, demo);
    card.append(footer);

    function updateLanguage() {
      const sorani = document.body.classList.contains('lang-ckb');
      reassurance.textContent = sorani
        ? 'ستۆدیۆی کوردیی سۆرانی بە پێشینەی پاراستنی تایبەتمەندی'
        : 'Privacy-first Kurdish Sorani studio';
      separator.textContent = sorani ? 'یان دەستبەجێ تاقی بکەرەوە' : 'or test instantly';
      demo.textContent = sorani ? 'پێشبینینی نموونە ببینە' : 'Explore demo preview';
      document.getElementById('toggle-pw-btn')?.setAttribute('aria-label',
        sorani ? 'پیشاندان یان شاردنەوەی تێپەڕەوشە' : 'Show or hide password');
    }
    updateLanguage();
    new MutationObserver(updateLanguage).observe(document.body, {
      attributes: true, attributeFilter: ['class'],
    });

    const iconPaths = {
      'auth-identifier': ['circle:12,8,3', 'path:M5 20a7 7 0 0 1 14 0'],
      'auth-username': ['circle:12,8,3', 'path:M5 20a7 7 0 0 1 14 0'],
      'auth-name': ['circle:12,8,3', 'path:M5 20a7 7 0 0 1 14 0'],
      'auth-email': ['rect:3,5,18,14,2', 'path:m4 7 8 6 8-6'],
      'auth-password': ['rect:5,10,14,11,2', 'path:M8 10V7a4 4 0 0 1 8 0v3'],
    };
    const messages = {
      identifier: ['Enter your username or email.', 'ناوی بەکارهێنەر یان ئیمەیڵ بنووسە.'],
      username: ['Username must be 3–24 characters using only letters, numbers, and underscores.',
        'ناوی بەکارهێنەر دەبێت ٣ تا ٢٤ کاراکتەر بێت و تەنها پیت، ژمارە و _ لەخۆ بگرێت.'],
      name: ['Enter your full name.', 'ناوی تەواوت بنووسە.'],
      email: ['Enter a valid email address.', 'ناونیشانێکی دروستی ئیمەیڵ بنووسە.'],
      password: ['Enter your password.', 'تێپەڕەوشە بنووسە.'],
      signupPassword: ['Password must be at least 8 characters.', 'تێپەڕەوشە دەبێت لانیکەم ٨ کاراکتەر بێت.'],
    };
    const fields = {};
    for (const id of Object.keys(iconPaths)) {
      const input = document.getElementById(id);
      if (!input) continue;
      const isPassword = id === 'auth-password';
      const wrap = isPassword ? input.parentElement : document.createElement('div');
      wrap.classList.add('ut-auth-input-wrap');
      if (!isPassword) {
        input.replaceWith(wrap);
        wrap.append(input);
      }
      const icon = document.createElement('span');
      icon.className = 'ut-auth-input-icon';
      icon.setAttribute('aria-hidden', 'true');
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      for (const path of iconPaths[id]) {
        const [shape, params] = path.split(':');
        const part = document.createElementNS('http://www.w3.org/2000/svg', shape);
        if (shape === 'circle') {
          const [cx, cy, r] = params.split(',');
          Object.entries({ cx, cy, r }).forEach(([name, value]) => part.setAttribute(name, value));
        } else if (shape === 'rect') {
          const [x, y, width, height, rx] = params.split(',');
          Object.entries({ x, y, width, height, rx }).forEach(([name, value]) => part.setAttribute(name, value));
        } else part.setAttribute('d', params);
        svg.append(part);
      }
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('width', '18');
      svg.setAttribute('height', '18');
      svg.setAttribute('fill', 'none');
      svg.setAttribute('stroke', 'currentColor');
      svg.setAttribute('stroke-width', '1.8');
      svg.setAttribute('stroke-linecap', 'round');
      svg.setAttribute('stroke-linejoin', 'round');
      icon.append(svg);
      wrap.prepend(icon);
      const error = document.createElement('p');
      error.className = 'ut-auth-field-error';
      error.id = `${id}-error`;
      error.setAttribute('aria-live', 'polite');
      wrap.after(error);
      input.setAttribute('aria-describedby', [input.getAttribute('aria-describedby'), error.id].filter(Boolean).join(' '));
      input.addEventListener('input', () => clearField(id));
      fields[id] = { input, error };
    }
    const password = fields['auth-password']?.input;
    const toggle = document.getElementById('toggle-pw-btn');
    if (password) password.dir = 'ltr';

    function clearField(id) {
      const field = fields[id];
      if (!field) return;
      field.error.textContent = '';
      field.input.removeAttribute('aria-invalid');
    }
    function clearFields() {
      Object.keys(fields).forEach(clearField);
    }
    function fail(id, key) {
      const field = fields[id];
      if (!field) return false;
      field.error.textContent = messages[key][document.body.classList.contains('lang-ckb') ? 1 : 0];
      field.input.setAttribute('aria-invalid', 'true');
      field.input.focus();
      return true;
    }
    const loginTab = document.getElementById('auth-tab-login');
    const signupTab = document.getElementById('auth-tab-signup');
    function syncTabs() {
      loginTab.setAttribute('aria-pressed', String(loginTab.classList.contains('is-active')));
      signupTab.setAttribute('aria-pressed', String(signupTab.classList.contains('is-active')));
      clearFields();
    }
    for (const tab of [loginTab, signupTab]) {
      if (tab) new MutationObserver(syncTabs).observe(tab, { attributes: true, attributeFilter: ['class'] });
    }
    if (loginTab && signupTab) syncTabs();

    form.addEventListener('submit', (event) => {
      const signup = signupTab?.classList.contains('is-active');
      const value = id => fields[id]?.input.value.trim() || '';
      let invalid = null;
      if (signup) {
        if (!/^[A-Za-z0-9_]{3,24}$/.test(value('auth-username'))) invalid = ['auth-username', 'username'];
        else if (!value('auth-name')) invalid = ['auth-name', 'name'];
        else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value('auth-email'))) invalid = ['auth-email', 'email'];
        else if ((password?.value || '').length < 8) invalid = ['auth-password', 'signupPassword'];
      } else {
        if (!value('auth-identifier')) invalid = ['auth-identifier', 'identifier'];
        else if (!password?.value) invalid = ['auth-password', 'password'];
      }
      if (!invalid) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      fail(...invalid);
    }, true);

    const submit = document.getElementById('auth-submit-btn');
    if (submit) {
      const syncBusy = () => {
        const busy = submit.disabled;
        submit.classList.toggle('is-loading', busy);
        submit.setAttribute('aria-busy', String(busy));
      };
      new MutationObserver(syncBusy).observe(submit, { attributes: true, attributeFilter: ['disabled'] });
      syncBusy();
    }

    let previousFocus = null;
    new MutationObserver(() => {
      if (modal.classList.contains('ut-hidden')) {
        clearFields();
        if (returnFocus && previousFocus?.isConnected && previousFocus.getClientRects().length) previousFocus.focus();
        previousFocus = null;
      } else {
        returnFocus = true;
        previousFocus = document.activeElement;
      }
    }).observe(modal, { attributes: true, attributeFilter: ['class'] });
    modal.addEventListener('keydown', (event) => {
      if (event.key !== 'Tab' || modal.classList.contains('ut-hidden')) return;
      const focusable = [...card.querySelectorAll('button, input, a[href]')]
        .filter(node => !node.disabled && node.getClientRects().length);
      if (!focusable.length) return;
      if (event.shiftKey && document.activeElement === focusable[0]) {
        event.preventDefault();
        focusable.at(-1).focus();
      } else if (!event.shiftKey && document.activeElement === focusable.at(-1)) {
        event.preventDefault();
        focusable[0].focus();
      }
    });
  }

  function startPreview() {
    const bridge = document.querySelector('#view-home .ut-bridge-wrap');
    if (!bridge || document.getElementById('home-live-preview')) return;

    function element(tag, className, text) {
      const node = document.createElement(tag);
      node.className = className;
      if (text) node.textContent = text;
      return node;
    }

    const recordings = [
      {
        title: 'Podcast', file: 'AI_Design_Talk_ep04.mp3',
        lines: [
          { name: 'Nora', en: 'We spent the last month testing the new interface with working editors.',
            ckb: 'مانگی ڕابردوو ڕووکارە نوێیەکەمان لەگەڵ دەستکاریکەرانی پیشەیی تاقی کردەوە.' },
          { name: 'Adam', en: 'The biggest change is how quickly they can review each subtitle.',
            ckb: 'گەورەترین گۆڕان ئەوەیە کە چەندە خێرا دەتوانن هەر ژێرنووسێک بپشکنن.' },
          { name: 'Sara', en: 'Now the timing and translation stay together on one screen.',
            ckb: 'ئێستا کات‌بەندی و وەرگێڕان لە یەک شاشەدا پێکەوە دەمێننەوە.' },
        ],
      },
      {
        title: 'Keynote', file: 'Product_Keynote_2026.mp3',
        lines: [
          { name: 'Maya', en: 'Today we are sharing a simpler way to edit recordings.',
            ckb: 'ئەمڕۆ ڕێگایەکی ئاسانتر بۆ دەستکاریکردنی تۆمارەکان پێشکەش دەکەین.' },
          { name: 'Omar', en: 'Every subtitle can be checked before the final export.',
            ckb: 'هەر ژێرنووسێک دەتوانرێت پێش هەناردەکردنی کۆتایی بپشکنرێت.' },
          { name: 'Lena', en: 'That gives teams more time to focus on the story.',
            ckb: 'ئەمە کاتی زیاتر بە تیمەکان دەدات بۆ ئەوەی سەرنج لەسەر چیرۆکەکە بدەن.' },
        ],
      },
      {
        title: 'Interview', file: 'Research_Interview_07.mp3',
        lines: [
          { name: 'Rana', en: 'What did you notice when the first recording was ready?',
            ckb: 'کاتێک یەکەم تۆمار ئامادە بوو، چی تێبینیت کرد؟' },
          { name: 'Daniel', en: 'I could follow the conversation without losing the context.',
            ckb: 'توانیم گفتوگۆکە بەدوادا بچم بەبێ ئەوەی چوارچێوەکە لەدەست بدەم.' },
          { name: 'Leila', en: 'The speaker labels made the review much easier for everyone.',
            ckb: 'ناونیشانەکانی قسەکەران پشکنینەوەکەیان بۆ هەمووان زۆر ئاسانتر کرد.' },
        ],
      },
    ];
    const times = ['00:00', '00:06', '00:12'];
    let activeRecording = 0;

    const section = element('section', 'ut-preview-section');
    section.id = 'home-live-preview';
    section.setAttribute('aria-label', 'Interactive sample subtitle preview');
    const card = element('div', 'ut-clean-card');
    const top = element('div', 'ut-clean-top');
    const title = element('div', 'ut-clean-title-row');
    const wave = element('span', 'ut-clean-wave');
    wave.setAttribute('aria-hidden', 'true');
    for (let index = 0; index < 6; index++) wave.append(document.createElement('i'));
    const filename = element('strong', 'ut-preview-filename');
    const duration = element('span', 'ut-preview-duration', '00:18');
    title.append(wave, filename, duration);
    const tabs = element('div', 'ut-clean-pill-tabs');
    tabs.setAttribute('role', 'group');
    tabs.setAttribute('aria-label', 'Sample recording');
    const tabButtons = recordings.map((recording, index) => {
      const button = element('button', 'ut-clean-tab', recording.title);
      button.type = 'button';
      button.setAttribute('aria-pressed', String(index === 0));
      button.addEventListener('click', () => selectRecording(index));
      tabs.append(button);
      return button;
    });
    top.append(title, tabs);

    const body = element('div', 'ut-clean-body');
    const transcript = element('div', 'ut-clean-col');
    const translations = element('div', 'ut-clean-col');
    body.dir = 'ltr';
    transcript.append(element('div', 'ut-clean-label', 'Transcript'));
    translations.append(element('div', 'ut-clean-label', 'Kurdish Sorani • کوردی سۆرانی'));
    const translatedLines = element('div', 'ut-preview-translations');
    translatedLines.dir = 'rtl';
    translatedLines.lang = 'ckb';

    const rows = times.map((time, index) => {
      const row = element('button', 'ut-clean-row');
      row.type = 'button';
      row.setAttribute('aria-pressed', String(index === 0));
      const avatar = element('span', `ut-clean-avatar is-${'abc'[index]}`, `S${index + 1}`);
      avatar.setAttribute('aria-hidden', 'true');
      const content = element('span', 'ut-preview-row-content');
      const meta = element('span', 'ut-preview-meta');
      meta.append(element('strong', 'ut-preview-speaker'),
        element('span', 'ut-preview-time', time));
      content.append(meta, element('span', 'ut-preview-row-text'));
      row.append(avatar, content);
      row.addEventListener('click', () => selectLine(index));
      transcript.append(row);
      return row;
    });

    const translationRows = times.map(() => {
      const item = element('div', 'ut-clean-ckb-item');
      const check = element('span', 'ut-clean-check', '✓');
      check.setAttribute('aria-hidden', 'true');
      item.append(check, element('span', 'ut-preview-translation'));
      translatedLines.append(item);
      return item;
    });
    const footer = element('div', 'ut-clean-foot');
    footer.dir = 'ltr';
    footer.append(element('span', 'ut-preview-export-label', 'Export to'));
    for (const format of ['SRT', 'VTT', 'TXT', 'JSON']) {
      const chip = element('button', 'ut-clean-chip', `.${format}`);
      chip.type = 'button';
      chip.setAttribute('aria-label', `Download sample ${format}`);
      chip.addEventListener('click', () => exportSample(format));
      footer.append(chip);
    }
    translations.append(translatedLines, footer);

    function selectLine(index) {
      rows.forEach((row, current) => {
        row.classList.toggle('is-active', current === index);
        row.setAttribute('aria-pressed', String(current === index));
        translationRows[current].classList.toggle('is-active', current === index);
      });
    }

    function selectRecording(index) {
      activeRecording = index;
      filename.textContent = recordings[index].file;
      tabButtons.forEach((button, current) => {
        button.classList.toggle('is-active', current === index);
        button.setAttribute('aria-pressed', String(current === index));
      });
      recordings[index].lines.forEach((line, current) => {
        rows[current].querySelector('.ut-preview-speaker').textContent = line.name;
        rows[current].querySelector('.ut-preview-row-text').textContent = line.en;
        translationRows[current].querySelector('.ut-preview-translation').textContent = line.ckb;
      });
      selectLine(0);
    }

    function exportSample(format) {
      const lines = recordings[activeRecording].lines;
      const timestamp = (seconds, separator) => `00:00:${String(seconds).padStart(2, '0')}${separator}000`;
      const cues = lines.map((line, index) => {
        const time = `${timestamp(index * 6, format === 'SRT' ? ',' : '.')} --> ${timestamp((index + 1) * 6, format === 'SRT' ? ',' : '.')}`;
        return `${format === 'SRT' ? `${index + 1}\n` : ''}${time}\n${line.ckb}\n`;
      }).join('\n');
      const content = format === 'JSON'
        ? JSON.stringify(lines.map((line, index) => ({
          start: index * 6, end: (index + 1) * 6,
          speaker: line.name, english: line.en, sorani: line.ckb,
        })), null, 2)
        : format === 'TXT'
          ? lines.map(line => line.ckb).join('\n')
          : format === 'VTT' ? `WEBVTT\n\n${cues}` : cues;
      const blob = new Blob([format === 'SRT' ? '\uFEFF' : '', content],
        { type: format === 'JSON' ? 'application/json;charset=utf-8' : 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${recordings[activeRecording].file.replace(/\.mp3$/i, '')}.${format.toLowerCase()}`;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    body.append(transcript, translations);
    card.append(top, body);
    section.append(card);
    bridge.after(section);
    bridge.closest('#view-home').classList.add('ut-has-preview');
    selectRecording(0);
  }

  function startBridge() {
    const badge = document.querySelector('#view-home .ut-bridge-badge');
    if (!badge || badge.querySelector('.ut-connector-line')) return;
    const connector = document.createElement('span');
    connector.className = 'ut-connector-line';
    badge.append(connector);
  }

  function startBeam() {
    const home = document.getElementById('view-home');
    const dividers = home?.querySelectorAll(':scope > .ut-section:not(#home-features)');
    if (!dividers?.length) return;
    const connector = home.querySelector('.ut-connector-line');
    const cta = home.querySelector('.ut-bottom-dark');
    let target = window.scrollY;
    let current = target;
    let frame = 0;

    function update() {
      frame = 0;
      target = window.scrollY;
      if (media?.matches || !home.classList.contains('is-active')) {
        current = target;
        return;
      }
      // Cap large navigation jumps so the beam never lags a whole section behind.
      if (Math.abs(target - current) > 160) {
        current = target - Math.sign(target - current) * 160;
      }
      current += (target - current) * 0.08;
      if (Math.abs(target - current) < 0.2) current = target;
      const lag = target - current;
      const beamWidth = Math.max(120, Math.min(320, window.innerWidth * 0.24));
      const start = window.innerHeight * 0.88;
      const span = window.innerHeight * 1.3;
      for (const divider of dividers) {
        const rect = divider.getBoundingClientRect();
        const smoothedTop = rect.top + lag;
        const progress = Math.max(0, Math.min(1, (start - smoothedTop) / span));
        const x = -beamWidth + (rect.width + beamWidth) * progress;
        const glow = Math.sin(Math.PI * progress) * 0.85;
        divider.style.setProperty('--ut-beam-shift', `${Math.round(x)}px`);
        divider.style.setProperty('--ut-beam-opacity', glow.toFixed(3));
      }
      connector?.style.setProperty('--ut-beam-shift', `${Math.max(-3, Math.min(3, lag * 0.025)).toFixed(2)}px`);
      cta?.style.setProperty('--ut-beam-shift', `${Math.max(-16, Math.min(16, lag * 0.08)).toFixed(2)}px`);
      if (current !== target) frame = requestAnimationFrame(update);
    }

    function scheduleUpdate() {
      target = window.scrollY;
      if (!frame) frame = requestAnimationFrame(update);
    }

    window.addEventListener('scroll', scheduleUpdate, { passive: true });
    window.addEventListener('resize', scheduleUpdate);
    media?.addEventListener?.('change', scheduleUpdate);
    new MutationObserver(scheduleUpdate).observe(home, { attributes: true, attributeFilter: ['class'] });
    document.documentElement.classList.add('ut-test-beam-ready');
    scheduleUpdate();
  }

  function start() {
    startAuthEnhancement();
    startPreview();
    startBridge();
    startBeam();
    if (media?.matches) return;
    if (typeof IntersectionObserver === 'undefined') return;
    const cards = document.querySelectorAll(
      '#view-home .ut-stat-card, #view-home .ut-section .ut-card, ' +
      '#view-home .ut-price-card, #view-home .ut-faq'
    );
    if (!cards.length) return;

    const observer = new IntersectionObserver((entries, self) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.add('is-visible');
        self.unobserve(entry.target);
      }
    }, { threshold: 0.07, rootMargin: '0px 0px -4% 0px' });

    for (const card of cards) {
      card.classList.add('ut-test-reveal');
      const rect = card.getBoundingClientRect();
      if (rect.width && rect.height && rect.top < window.innerHeight * 0.9 && rect.bottom > 0) {
        card.classList.add('is-visible');
      } else {
        observer.observe(card);
      }
    }
    document.documentElement.classList.add('ut-test-motion-ready');

    media?.addEventListener?.('change', (event) => {
      if (!event.matches) return;
      observer.disconnect();
      cards.forEach((card) => card.classList.add('is-visible'));
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
})();
