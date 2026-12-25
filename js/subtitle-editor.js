/* Video subtitle controls and a playback-clock-driven preview. */
window.createSubtitleEditor = async function createSubtitleEditor(onChange) {
  const response = await fetch('/assets/subtitle-style.json');
  if (!response.ok) throw new Error('Subtitle style controls could not be loaded.');
  const schema = await response.json();
  const defaults = Object.fromEntries(Object.entries(schema).map(([key, rule]) => [key, Array.isArray(rule) ? rule[0] : rule]));
  const panel = document.getElementById('subtitle-style-panel');
  const fields = document.getElementById('subtitle-style-fields');
  const stage = document.getElementById('video-stage');
  const video = document.getElementById('real-video-el');
  const plane = document.getElementById('video-caption-plane');
  const caption = document.getElementById('video-caption');
  const controls = new Map();
  const labels = {
    x: 'X position (%)', y: 'Y position (%)', font: 'Font family', size: 'Font size',
    weight: 'Font weight', spacing: 'Letter spacing', lineHeight: 'Line height', color: 'Text color',
    highlight: 'Highlight color', box: 'Background box', boxColor: 'Background color', opacity: 'Box opacity (%)',
    radius: 'Corner radius', padding: 'Box padding', outline: 'Outline width', outlineColor: 'Outline color',
    shadow: 'Shadow distance', shadowColor: 'Shadow color', blur: 'Shadow blur', language: 'Subtitle languages',
    effect: 'Subtitle effect',
  };
  const choices = {
    '700': 'Bold', '400': 'Regular', sorani: 'Sorani only', english: 'English only', both: 'Both (stacked)',
    none: 'None', fade: 'Fade in / out', pop: 'Pop / zoom in', reveal: 'Typewriter / word reveal',
    slide: 'Slide up', karaoke: 'Karaoke highlight',
  };
  let style = { ...defaults };
  let cue = null;
  let time = 0;
  let scale = 1;
  let frameWidth = 1280;
  let layoutKey = '';
  let words = [];
  let frame;
  let drag = null;

  for (const [key, rule] of Object.entries(schema)) {
    const label = document.createElement('label');
    label.className = 'ut-subtitle-field';
    const name = document.createElement('span');
    name.className = 'ut-field-label';
    name.textContent = labels[key];
    const options = Array.isArray(rule) && typeof rule[0] === 'string';
    const input = document.createElement(options ? 'select' : 'input');
    input.name = key;
    if (options) {
      input.className = 'ut-select';
      for (const value of rule) input.append(new Option(choices[value] || value, value));
    } else if (Array.isArray(rule)) {
      input.type = ['x', 'y'].includes(key) ? 'number' : 'range';
      input.className = input.type === 'number' ? 'ut-input' : '';
      [input.min, input.max, input.step] = rule.slice(1);
    } else {
      input.type = typeof rule === 'boolean' ? 'checkbox' : 'color';
    }
    const output = input.type === 'range' ? document.createElement('output') : null;
    input.addEventListener('input', () => {
      const value = input.type === 'checkbox' ? input.checked : Array.isArray(rule) && !options ? input.valueAsNumber : input.value;
      if (Array.isArray(rule) && !options && !Number.isFinite(value)) return;
      const adjusted = Array.isArray(rule) && !options ? Math.min(rule[2], Math.max(rule[1], value)) : value;
      update({ [key]: adjusted }, key);
    });
    input.addEventListener('change', syncControls);
    controls.set(key, { input, output });
    label.append(name, input);
    if (output) label.append(output);
    fields.append(label);
  }

  function syncControls(skip) {
    for (const [key, { input, output }] of controls) {
      if (input.type === 'checkbox') input.checked = style[key];
      else if (key !== skip) input.value = style[key];
      if (output) output.value = style[key];
    }
  }

  function update(patch, skip) {
    style = { ...style, ...patch };
    syncControls(skip);
    onChange({ ...style });
    draw();
  }

  function alignPlane() {
    if (!stage.clientWidth || !stage.clientHeight) return;
    const ratio = video.videoWidth && video.videoHeight ? video.videoWidth / video.videoHeight : 16 / 9;
    const width = Math.min(video.clientWidth, video.clientHeight * ratio);
    const height = width / ratio;
    scale = height / 720;
    frameWidth = Math.round(720 * ratio);
    plane.style.width = `${width}px`;
    plane.style.height = `${height}px`;
    draw();
  }

  function units(text) {
    return [...text].reduce((width, char) => width
      + (/\p{Mark}/u.test(char) ? 0 : char === ' ' ? .34 : char.codePointAt(0) >= 0x600 ? .65 : .58), 0);
  }

  function lines(text, size) {
    const rows = [];
    const limit = frameWidth * .82 - style.padding * 2;
    for (const paragraph of text.trim().split(/\r?\n/)) {
      let line = '';
      for (const word of paragraph.split(/\s+/).filter(Boolean)) {
        const candidate = line ? `${line} ${word}` : word;
        if (line && units(candidate) * size + [...candidate].length * style.spacing > limit) {
          rows.push(line);
          line = word;
        } else line = candidate;
      }
      if (line) rows.push(line);
    }
    return rows;
  }

  function rebuild() {
    const englishSize = style.size * (style.language === 'both' ? .72 : 1);
    const groups = [];
    if (style.language !== 'english') groups.push({ text: cue.ckb, size: style.size, dir: 'rtl' });
    if (style.language !== 'sorani') groups.push({ text: cue.en, size: englishSize, dir: 'ltr' });
    caption.replaceChildren();
    words = [];
    let width = 0;
    for (const { text, size, dir } of groups) {
      for (const line of lines(text || '', size)) {
        width = Math.max(width, units(line) * size + [...line].length * style.spacing);
        const row = document.createElement('div');
        row.dir = dir;
        row.style.fontSize = `${size * scale}px`;
        if (style.effect === 'reveal' || style.effect === 'karaoke') {
          for (const word of line.split(' ')) {
            if (row.childNodes.length) row.append(' ');
            const span = document.createElement('span');
            span.textContent = word;
            row.append(span);
            words.push(span);
          }
        } else row.textContent = line;
        caption.append(row);
      }
    }
    const padding = style.box ? style.padding : 0;
    caption.style.width = `${scale * Math.min(frameWidth * .92, width + padding * 2)}px`;
  }

  function draw(clock = time) {
    caption.hidden = !cue;
    if (!cue) {
      // A cue-less editing position should not resurrect the previous caption.
      layoutKey = '';
      return;
    }
    const key = JSON.stringify([cue.ckb, cue.en, scale, frameWidth, style.size, style.spacing, style.language, style.effect, style.box, style.padding]);
    if (key !== layoutKey) {
      rebuild();
      layoutKey = key;
    }
    caption.hidden = caption.childElementCount === 0;
    const duration = Math.max(.01, cue.end - cue.start);
    const elapsed = Math.min(duration, Math.max(0, clock - cue.start));
    const entrance = Math.min(1, elapsed / Math.min(.22, duration / 2));
    const fadeTime = Math.min(.2, duration / 2);
    caption.style.left = `${style.x}%`;
    caption.style.top = `${style.y}%`;
    caption.style.opacity = style.effect === 'fade' ? Math.min(1, elapsed / fadeTime, (duration - elapsed) / fadeTime) : 1;
    caption.style.setProperty('--subtitle-slide', `${style.effect === 'slide' ? (1 - entrance) * 28 * scale : 0}px`);
    caption.style.setProperty('--subtitle-zoom', style.effect === 'pop' ? .88 + entrance * .12 : 1);
    caption.style.fontFamily = `"${style.font}", var(--font-arabic)`;
    caption.style.fontWeight = style.weight;
    caption.style.lineHeight = style.lineHeight;
    caption.style.letterSpacing = `${style.spacing * scale}px`;
    caption.style.color = style.color;
    caption.style.setProperty('--subtitle-highlight', style.highlight);
    caption.style.webkitTextStroke = `${2 * style.outline * scale}px ${style.outlineColor}`;
    caption.style.textShadow = style.shadow ? `0 ${style.shadow * scale}px ${style.blur * scale}px ${style.shadowColor}` : 'none';
    caption.style.backgroundColor = style.box ? `${style.boxColor}${Math.round(style.opacity * 2.55).toString(16).padStart(2, '0')}` : 'transparent';
    caption.style.borderRadius = `${style.radius * scale}px`;
    caption.style.padding = style.box ? `${style.padding * scale}px` : '0';
    const through = elapsed / (duration * (style.effect === 'reveal' ? .65 : 1));
    words.forEach((word, index) => {
      const active = index / words.length <= through;
      word.classList.toggle('is-revealed', style.effect !== 'reveal' || active);
      word.classList.toggle('is-highlighted', style.effect === 'karaoke' && active);
    });
  }

  function animate() {
    draw(video.currentTime);
    if (!video.paused && !video.ended && cue && style.effect !== 'none') frame = requestAnimationFrame(animate);
    else frame = undefined;
  }

  panel.querySelectorAll('[data-subtitle-y]').forEach(button => button.addEventListener('click', () => {
    update({ x: 50, y: Number(button.dataset.subtitleY) });
  }));
  panel.querySelector('[data-subtitle-reset]').addEventListener('click', () => update(defaults));
  caption.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return;
    event.preventDefault();
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, startX: style.x, startY: style.y };
    caption.setPointerCapture(event.pointerId);
  });
  caption.addEventListener('pointermove', event => {
    if (!drag || drag.id !== event.pointerId || !plane.clientWidth || !plane.clientHeight) return;
    const clamp = value => Math.round(Math.max(0, Math.min(100, value)) * 10) / 10;
    update({
      x: clamp(drag.startX + (event.clientX - drag.x) / plane.clientWidth * 100),
      y: clamp(drag.startY + (event.clientY - drag.y) / plane.clientHeight * 100),
    });
  });
  caption.addEventListener('lostpointercapture', () => { drag = null; });
  new ResizeObserver(alignPlane).observe(stage);
  video.addEventListener('loadedmetadata', alignPlane);
  syncControls();

  return {
    defaults,
    setStyle(value) { style = { ...defaults, ...value }; syncControls(); draw(); },
    render(nextCue, seconds) {
      cue = nextCue;
      time = seconds;
      draw();
      if (frame === undefined && cue && !video.paused && style.effect !== 'none') frame = requestAnimationFrame(animate);
    },
  };
};
