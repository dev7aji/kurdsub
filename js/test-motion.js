/* Sign-in dialog and narrated subtitle examples. */
(() => {
  'use strict';

  function startAuthEnhancement() {
    const modal = document.getElementById('auth-modal');
    const card = modal?.querySelector('.ut-modal');
    const form = document.getElementById('auth-form');
    if (!card || !form || !card.querySelector('#auth-tab-login') || !card.querySelector('#auth-tab-signup')
        || card.classList.contains('ut-auth-enhanced')) return;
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
    banner.append(mark, brand);
    card.insertBefore(banner, card.querySelector('#auth-modal-title'));

    const footer = document.createElement('div');
    footer.className = 'ut-auth-footer';
    const demo = document.createElement('button');
    demo.type = 'button';
    demo.className = 'ut-auth-demo';
    let returnFocus = true;
    demo.addEventListener('click', () => {
      returnFocus = false;
      window.closeAuthModal();
      window.goToHomeSection('home-live-preview');
      document.querySelector('#home-live-preview .ut-clean-tab.is-active')?.focus({ preventScroll: true });
    });
    footer.append(demo);
    card.append(footer);

    function updateLanguage() {
      const sorani = document.body.classList.contains('lang-ckb');
      demo.textContent = sorani ? 'نموونەکە ببینە' : 'View sample';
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
    if (password && toggle) {
      password.dir = 'ltr';
      toggle.setAttribute('aria-controls', password.id);
      const syncPassword = () => toggle.setAttribute('aria-pressed', String(password.type === 'text'));
      new MutationObserver(syncPassword).observe(password, { attributeFilter: ['type'] });
      syncPassword();
    }

    function clearField(id) {
      const field = fields[id];
      if (!field) return;
      field.error.textContent = '';
      field.input.removeAttribute('aria-invalid');
    }
    function clearFields() {
      Object.keys(fields).forEach(clearField);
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

    const submit = document.getElementById('auth-submit-btn');
    if (submit) {
      const syncBusy = () => {
        const busy = submit.disabled;
        for (const tab of [loginTab, signupTab]) if (tab) tab.disabled = busy;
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

  // Narration is the only clock. Let the decoder advance between corrections:
  // assigning currentTime every animation frame would continually flush its buffer.
  function createHeroReel(scene) {
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    const video = scene.querySelector('.hero-video');
    video.muted = true;
    let idle = true, visible = true, playing = false, blocked = false;
    let time = 0;

    function sync(force = false) {
      if (motion.matches) return video.pause();
      if (!(idle ? visible : playing)) video.pause();
      else if (video.paused && !blocked) {
        video.play().catch(error => {
          if (error.name === 'AbortError') return;
          blocked = true;
          console.warn('[Hero] Inline montage playback failed:', error);
        });
      }
      if (!Number.isFinite(video.duration) || !video.duration) return;
      const target = idle ? video.currentTime : time % video.duration;
      const delta = target - video.currentTime;
      if (!idle && ((force && Math.abs(delta) > .001) || (!video.seeking && Math.abs(delta) > .065))) {
        video.currentTime = target;
      }
      const rate = 1 + (Math.abs(delta) > .012 && !force
        ? Math.max(-.08, Math.min(.08, delta * 2)) : 0);
      if (video.playbackRate !== rate) video.playbackRate = rate;
    }
    motion.addEventListener('change', () => sync(true));
    video.addEventListener('loadedmetadata', () => sync(true));
    video.addEventListener('error', () => console.error('[Hero] Montage load failed:', video.error));
    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (idle) sync();
    }).observe(scene);

    return {
      preview() {
        idle = true;
        sync();
      },
      update(seconds, running, force = false) {
        idle = false;
        time = seconds;
        playing = running;
        if (force) blocked = false;
        sync(force);
      },
    };
  }

  function startPreview() {
    const strip = document.querySelector('#view-home .ut-stats-strip');
    if (!strip || document.getElementById('home-live-preview')) return;

    function element(tag, className, text) {
      const node = document.createElement(tag);
      node.className = className;
      if (text) node.textContent = text;
      return node;
    }

    const recordings = [
      {
        title: 'Documentary', file: 'Bradost Ridge — Dawn.mp4', audio: 'summit',
        times: [0, 3.25, 7, 12],
        lines: [
          { name: 'Ava', en: 'We left the village... before sunrise.',
            ckb: 'لە گوندەکە دەرچووین… پێش هەڵاتنی خۆر.' },
          { name: 'Ava', en: 'It took us two hours to get up here.',
            ckb: 'دوو کاتژمێرمان پێ چوو تا گەیشتینە ئێرە.' },
          { name: 'Ava', en: "See that bend in the river? ... That's where we started.",
            ckb: 'ئەو چەماوەی ڕووبارەکە دەبینیت؟ … لەوێوە بە ڕێ کەوتین.' },
        ],
      },
      {
        title: 'Podcast', file: 'After Hours 08 — The bakery.mp3', audio: 'podcast',
        times: [0, 2.924, 7.924, 11.548],
        lines: [
          { name: 'Nora', en: 'What time do you open the bakery?',
            ckb: 'کاتژمێر چەند نانەواخانەکە دەکەیتەوە؟' },
          { name: 'Sara', en: 'At six. But I’m usually there by four.',
            ckb: 'لە شەش. بەڵام زۆرجار کاتژمێر چوار لەوێم.' },
          { name: 'Nora', en: 'Four in the morning? Every day?',
            ckb: 'چواری بەیانی؟ هەموو ڕۆژێک؟' },
        ],
      },
      {
        title: 'Keynote', file: 'City Library — Opening remarks.mp3', audio: 'keynote',
        times: [0, 4.049, 8.050, 12.998],
        lines: [
          { name: 'Maya', en: 'Our first library was a room above a shop.',
            ckb: 'یەکەم کتێبخانەمان ژوورێک بوو لە سەرووی دووکانێکەوە.' },
          { name: 'Maya', en: 'We had two shelves and a borrowed desk.',
            ckb: 'دوو ڕەفە و مێزێکی خوازراومان هەبوو.' },
          { name: 'Maya', en: 'Last week, we lent out our ten thousandth book.',
            ckb: 'هەفتەی ڕابردوو دەهەزارەمین کتێبمان بە خواستن دا.' },
        ],
      },
      {
        title: 'Interview', file: 'Rana Salih — 12 May.mp3', audio: 'interview',
        times: [0, 3.586, 8.165, 11.899],
        lines: [
          { name: 'Leila', en: 'Who taught you to take photographs?',
            ckb: 'کێ فێری وێنەگرتنی کردی؟' },
          { name: 'Rana', en: 'My father. He used to photograph weddings.',
            ckb: 'باوکم. جاران لە ئاهەنگی هاوسەرگیریدا وێنەی دەگرت.' },
          { name: 'Rana', en: 'He let me use his old camera on Fridays.',
            ckb: 'هەینییان ڕێگەی دەدام کامێرا کۆنەکەی بەکاربهێنم.' },
        ],
      },
    ];
    let times, duration;
    const clockText = seconds => '00:' + String(Math.floor(seconds)).padStart(2, '0');
    let activeRecording = 0;

    const section = element('section', 'ut-preview-section');
    section.id = 'home-live-preview';
    section.setAttribute('aria-label', 'Interactive sample subtitle preview');
    const card = element('div', 'ut-clean-card');
    const top = element('div', 'ut-clean-top');
    const title = element('div', 'ut-clean-title-row');
    title.dir = 'ltr';
    const wave = element('span', 'ut-clean-wave');
    wave.setAttribute('aria-hidden', 'true');
    for (let index = 0; index < 6; index++) wave.append(document.createElement('i'));
    const filename = element('strong', 'ut-preview-filename');
    title.append(wave, filename);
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
    const film = document.getElementById('film');
    const captions = film.querySelector('.film-caption');
    const landscape = document.querySelector('.ridge-scene');
    const hero = landscape.parentElement;
    const reel = createHeroReel(landscape);
    const firstPair = captions.firstElementChild;
    const spare = firstPair.cloneNode(true);
    spare.classList.remove('is-current');
    spare.setAttribute('aria-hidden', 'true');
    captions.append(spare);
    const pairs = [firstPair, spare];
    let current = 0;
    let shown = recordings[0].lines[0];

    function writePair(pair, line) {
      pair.firstElementChild.textContent = line.ckb;
      pair.lastElementChild.textContent = line.en;
    }
    writePair(firstPair, shown);

    function showScene(line) {
      if (line === shown) return;
      const next = 1 - current;
      writePair(pairs[next], line);
      pairs.forEach((pair, i) => {
        pair.classList.toggle('is-current', i === next);
        pair.setAttribute('aria-hidden', String(i !== next));
      });
      current = next;
      shown = line;
    }

    document.addEventListener('fullscreenchange', () => {
      (document.fullscreenElement === film ? film : hero).prepend(landscape);
    });
    const expand = film.querySelector('.film-expand');
    const cc = film.querySelector('.film-cc');
    cc.addEventListener('click', () => {
      captions.hidden = !captions.hidden;
      cc.setAttribute('aria-pressed', String(!captions.hidden));
    });
    expand.hidden = !document.fullscreenEnabled;
    expand.addEventListener('click', () => {
      if (document.fullscreenElement === film) document.exitFullscreen();
      else film.requestFullscreen().catch(() => goToHomeSection('home-live-preview'));
    });

    // Both views share one clock, including when a cue is selected in the transcript.
    function createTransport(size) {
      const transport = element('div', 'sample-transport');
      transport.dir = 'ltr';
      const timeline = element('div', 'ut-preview-timeline');
      const play = element('button', 'sample-play');
      play.type = 'button';
      play.addEventListener('click', togglePlayback);
      const seek = element('input', 'sample-seek');
      Object.assign(seek, { type:'range', min:0, step:0.001, value:0 });
      seek.setAttribute('aria-label', 'Subtitle preview time');
      seek.addEventListener('input', () => {
        seekTo(seek.valueAsNumber);
      });
      const clock = element('span', 'sample-clock');
      const cursor = element('span', 'sample-cursor');
      const bars = [];
      timeline.append(seek, cursor);
      const end = element('span', 'sample-end');
      transport.append(play, clock, timeline, end);
      for (let i = 0; i < size; i++) {
        const bar = document.createElement('i');
        bar.style.height = '10%';
        timeline.append(bar);
        bars.push(bar);
      }
      let played = 0;
      function update(seconds, label) {
        seek.value = seconds;
        if (clock.textContent !== label) clock.textContent = label;
        cursor.style.left = `${seconds/duration*100}%`;
        const count = Math.round(seconds/duration * bars.length);
        while (played < count) bars[played++].classList.add('played');
        while (played > count) bars[--played].classList.remove('played');
      }
      function drawPeaks(samples) {
        const stride = samples.length / bars.length;
        bars.forEach((bar, i) => {
          let peak = 0;
          for (let j = Math.floor(i * stride); j < (i + 1) * stride; j++) {
            peak = Math.max(peak, Math.abs(samples[j]));
          }
          bar.style.height = `${8 + 92 * Math.min(1, Math.sqrt(peak))}%`;
        });
      }
      return {transport, play, update, seek, end, drawPeaks};
    }
    const editorPlayer = createTransport(180);
    const filmPlayer = createTransport(96);
    filmPlayer.transport.append(cc, expand);
    film.append(filmPlayer.transport);
    const players = [editorPlayer, filmPlayer];
    body.dir = 'ltr';
    const sheet = element('div','sample-sheet');
    sheet.append(element('div', 'ut-clean-label', 'English transcript'),
      element('div', 'ut-clean-label', 'Kurdish Sorani'));

    const rows = recordings[0].lines.map((_, index) => {
      const row = element('button', 'ut-clean-row');
      row.type = 'button';
      row.setAttribute('aria-pressed', String(index === 0));
      const content = element('span', 'ut-preview-row-content');
      const meta = element('span', 'ut-preview-meta');
      meta.append(element('strong', 'ut-preview-speaker'),
        element('span', 'ut-preview-time'));
      content.append(meta, element('span', 'ut-preview-row-text'));
      row.append(content);
      row.addEventListener('click', () => selectLine(index));
      return row;
    });

    const translationRows = recordings[0].lines.map((_, index) => {
      const item = element('button', 'ut-clean-ckb-item');
      item.type = 'button';
      item.addEventListener('click', () => selectLine(index));
      const check = element('span', 'ut-clean-check', '✓');
      check.setAttribute('aria-hidden', 'true');
      item.append(check, element('span', 'ut-preview-translation'));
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

    let frame, origin, currentTime = 0, activeCue = -1;
    const narration = new Audio();
    let sourceVersion = 0, audioReady = false;
    // WebKit can reject blob: audio. Set the real URL before the first user gesture.
    async function loadVoice(name) {
      const version = ++sourceVersion;
      narration.src = `assets/${name}.mp3${name === 'summit' ? '?v=pauses1' : ''}`;
      audioReady = true;
      if (!window.OfflineAudioContext) return;
      try {
        const response = await fetch(narration.src);
        if (!response.ok) return;
        // Decode once per selection, without blocking playback or opening an audio device.
        const decoder = new OfflineAudioContext(1, 1, 16000);
        const decoded = await decoder.decodeAudioData(await response.arrayBuffer());
        if (version === sourceVersion) players.forEach(player => player.drawPeaks(decoded.getChannelData(0)));
      } catch (error) {
        console.warn('[Hero] Waveform decoding failed:', error);
      }
    }
    function startVoice() {
      if (Math.abs(narration.currentTime - currentTime) > .001) narration.currentTime = currentTime;
      narration.play().catch(error => {
        if (!frame || !narration.paused) return;
        console.warn(`[Hero] Narration play() rejected: ${error.name}: ${error.message}`);
        audioReady = false;
        origin = performance.now() - currentTime*1000;
      });
    }
    function seekTo(seconds) {
      origin = performance.now() - seconds*1000;
      if (audioReady) narration.currentTime = seconds;
      renderTime(seconds);
      reel.update(seconds, Boolean(frame), true);
    }
    function setPlaying(on) {
      film.classList.toggle('running', on);
      players.forEach(({play}) => {
        play.classList.toggle('playing', on);
        play.setAttribute('aria-label', on ? 'Pause subtitle preview' : 'Play subtitle preview');
      });
    }
    function stop() {
      narration.pause();
      if (frame && audioReady && !narration.ended) renderTime(Math.min(duration, narration.currentTime));
      cancelAnimationFrame(frame);
      frame = null;
      reel.update(currentTime, false, true);
      setPlaying(false);
    }
    function renderTime(seconds) {
      currentTime = seconds;
      const label = `00:${String(Math.floor(seconds)).padStart(2,'0')}`;
      players.forEach(player => player.update(seconds,label));
      const index = Math.min(rows.length - 1, times.findLastIndex(start => seconds >= start));
      if (activeCue !== index) selectLine(index, false);
    }
    function tick(now) {
      if (!section.getClientRects().length) return stop();
      const elapsed = audioReady ? narration.currentTime : (now-origin)/1000;
      const seconds = narration.ended && audioReady ? duration : Math.max(0, Math.min(duration, elapsed));
      renderTime(seconds);
      if (seconds === duration) return stop();
      reel.update(seconds, !audioReady || (!narration.seeking && narration.readyState >= 3));
      frame = requestAnimationFrame(tick);
    }
    function togglePlayback() {
      if (frame) return stop();
      renderTime(currentTime % duration);
      origin = performance.now() - currentTime * 1000;
      if (audioReady) startVoice();
      reel.update(currentTime, true, true);
      setPlaying(true);
      frame = requestAnimationFrame(tick);
    }
    function selectLine(index, jump = true) {
      activeCue = index;
      const line = recordings[activeRecording].lines[index];
      showScene(line);
      if (jump) {
        seekTo(times[index]);
      }
      rows.forEach((row, current) => {
        row.classList.toggle('is-active', current === index);
        row.setAttribute('aria-pressed', String(current === index));
        translationRows[current].classList.toggle('is-active', current === index);
        translationRows[current].setAttribute('aria-pressed', String(current === index));
      });
    }

    function selectRecording(index) {
      stop();
      activeRecording = index;
      times = recordings[index].times;
      duration = times.at(-1);
      players.forEach(({seek, end}) => {
        seek.max = duration;
        end.textContent = clockText(duration);
      });
      rows.forEach((row, i) => {
        row.querySelector('.ut-preview-time').textContent = clockText(times[i]) + times[i].toFixed(3).slice(-4);
      });
      loadVoice(recordings[index].audio);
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
      selectLine(0, false);
      renderTime(0);
      reel.preview();
    }

    function exportSample(format) {
      const lines = recordings[activeRecording].lines.map(line => ({
        ...line, ckb: `\u2067${line.ckb.trim()}\u2069`,
      }));
      const timestamp = (seconds, separator) => '00:' + clockText(seconds) + separator + seconds.toFixed(3).slice(-3);
      const cues = lines.map((line, index) => {
        const time = `${timestamp(times[index], format === 'SRT' ? ',' : '.')} --> ${timestamp(times[index + 1], format === 'SRT' ? ',' : '.')}`;
        return `${format === 'SRT' ? `${index + 1}\n` : ''}${time}\n${line.ckb}\n`;
      }).join('\n');
      const content = format === 'JSON'
        ? JSON.stringify(lines.map((line, index) => ({
          start: times[index], end: times[index + 1],
          speaker: line.name, english: line.en, sorani: line.ckb,
        })), null, 2)
        : format === 'TXT'
          ? lines.map(line => line.ckb).join('\n')
          : format === 'VTT' ? `WEBVTT\n\n${cues}` : cues;
      const type = { JSON: 'application/json', VTT: 'text/vtt', SRT: 'application/x-subrip', TXT: 'text/plain' }[format];
      const blob = new Blob(['\uFEFF', content], { type: `${type};charset=utf-8` });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${recordings[activeRecording].file.replace(/\.mp[34]$/i, '')}.${format.toLowerCase()}`;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    // Keep cue pairs adjacent for screen readers and narrow, single-column displays.
    rows.forEach((row, index) => {
      const translation = translationRows[index];
      translation.dir = 'rtl';
      translation.lang = 'ckb';
      sheet.append(row, translation);
    });
    body.append(sheet, footer);
    card.append(top, editorPlayer.transport, body);
    section.append(card);
    strip.after(section);

    selectRecording(0);
    window.addEventListener('pagehide', stop);
  }

  function start() {
    startAuthEnhancement();
    startPreview();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
})();
