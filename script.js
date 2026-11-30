'use strict';

(() => {
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const motionPreference = matchMedia('(prefers-reduced-motion: reduce)');
  const finePointer = matchMedia('(hover: hover) and (pointer: fine)');
  const header = $('.header');
  const hero = $('.hero');
  const heroArt = $('.hero-art');
  const scrollCue = $('.scroll-cue');
  const stage = $('.player-stage');
  const playerWindow = $('#player-window');
  const playerReveal = $('#player-reveal');
  const playerShine = $('.player-shine');
  const waveCanvas = $('#sound-waves');
  const waveContext = waveCanvas.getContext('2d');
  const iosDialog = $('#ios-dialog');
  const toast = $('#toast');
  let toastTimer;
  let reducedMotion = motionPreference.matches;
  let frameId = 0;
  let lastFrame = 0;
  let heroVisible = true;
  let stageVisible = false;
  let karaokeVisible = false;
  let sceneDirty = true;
  let pageHeight = 0;
  let waveWidth = 0;
  let waveHeight = 0;
  let pointerX = 0;
  let pointerY = 0;
  let easedX = 0;
  let easedY = 0;
  let scrollTarget = window.scrollY;
  let scrollAnimating = false;
  let eqAnimation = null;
  let karaokePlaying = true;
  let karaokeTime = 4000;
  let karaokeIndex = 1;
  let stageBounds = null;
  let tiltTargetX = 0;
  let tiltTargetY = 0;
  let tiltX = 0;
  let tiltY = 0;
  let shineTargetX = -35;
  let shineX = -35;
  let shineOpacity = 0;
  let stageHovered = false;
  let previewRevealed = false;
  let shineStarted = 0;
  let selectedTheme = 0;

  const shareTrack = { title: 'After Hours', artist: 'MorriSound Selection' };
  const presets = {
    Flat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    Phonk: [8, 6, 4, 1, -2, -3, -1, 2, 4, 3],
    Vocal: [-3, -2, -1, 0, 3, 6, 5, 3, 1, 0]
  };
  const frequencies = ['32', '64', '125', '250', '500', '1k', '2k', '4k', '8k', '16k'];
  const themeColors = ['#9cafed', '#a4c6b1', '#d0b58f', '#97d3df', '#9ba5bb', '#dca286', '#b2c28e', '#d9dce7', '#7da8d9'];
  const karaokeLines = $$('.karaoke-lines p');
  const karaokeWidget = $('.karaoke-widget');
  const progressBar = $('.karaoke-progress-track i');

  function notify(message) {
    clearTimeout(toastTimer);
    $('span', toast).textContent = message;
    toast.classList.add('visible');
    toastTimer = setTimeout(() => toast.classList.remove('visible'), 4800);
  }

  function setIcon(button, icon) {
    $('use', button).setAttribute('href', `#i-${icon}`);
  }

  function requestTick() {
    if (!frameId && !document.hidden) frameId = requestAnimationFrame(tick);
  }

  function detectPlatform() {
    const agent = navigator.userAgent;
    const isIPad = /Macintosh/.test(agent) && navigator.maxTouchPoints > 1;
    if (/iPhone|iPad|iPod/.test(agent) || isIPad) return 'ios';
    if (/Android/.test(agent)) return 'android';
    if (/Windows/.test(agent)) return 'windows';
    return null;
  }

  const detectedPlatform = detectPlatform();
  $$('[data-platform]').forEach(button => {
    if (button.dataset.platform === detectedPlatform) {
      button.classList.add('recommended');
      $('.platform-recommendation', button).textContent = 'Для твоего устройства';
    }
  });

  $$('a[data-platform]').forEach(link => {
    link.addEventListener('click', async event => {
      event.preventDefault();
      if (link.dataset.busy) return;
      link.dataset.busy = 'true';
      try {
        const response = await fetch(link.href, { method: 'HEAD', cache: 'no-store' });
        const contentType = response.headers.get('content-type') || '';
        if (!response.ok || contentType.includes('text/html')) {
          notify('Сборка пока не размещена на сайте. Загляни чуть позже.');
          return;
        }
        const download = document.createElement('a');
        download.href = link.href;
        download.download = link.getAttribute('download') || link.getAttribute('href').split('/').pop();
        document.body.append(download);
        download.click();
        download.remove();
      } catch {
        notify(location.protocol === 'file:'
          ? 'Для скачивания открой сайт через сервер и добавь файлы сборок.'
          : 'Не удалось проверить сборку. Проверь подключение и попробуй ещё раз.');
      } finally {
        delete link.dataset.busy;
      }
    });
  });

  $$('[data-ios]').forEach(button => button.addEventListener('click', () => {
    stopInertia();
    iosDialog.showModal();
    document.body.classList.add('modal-open');
  }));
  $('#close-ios').addEventListener('click', () => iosDialog.close());
  $('#ios-done').addEventListener('click', () => iosDialog.close());
  iosDialog.addEventListener('close', () => document.body.classList.remove('modal-open'));
  iosDialog.addEventListener('click', event => {
    const bounds = iosDialog.getBoundingClientRect();
    if (event.target === iosDialog && (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom)) iosDialog.close();
  });

  frequencies.forEach((frequency, index) => {
    const band = document.createElement('div');
    band.className = 'eq-band';
    const output = document.createElement('output');
    output.htmlFor = `eq-${index}`;
    const range = document.createElement('input');
    range.type = 'range';
    range.id = `eq-${index}`;
    range.min = '-12';
    range.max = '12';
    range.step = '1';
    range.value = String(presets.Phonk[index]);
    range.setAttribute('aria-label', `${frequency.includes('k') ? frequency.replace('k', ' кило') : frequency + ' '}герц`);
    range.setAttribute('aria-valuetext', `${range.value} дБ`);
    output.value = `${Number(range.value) > 0 ? '+' : ''}${range.value}`;
    const label = document.createElement('label');
    label.htmlFor = range.id;
    label.textContent = frequency;
    range.addEventListener('input', () => {
      eqAnimation = null;
      updateBand(range, output, Number(range.value));
      $$('[data-preset]').forEach(button => {
        button.classList.remove('active');
        button.setAttribute('aria-pressed', 'false');
      });
    });
    band.append(output, range, label);
    $('#eq-bands').append(band);
  });
  const eqRanges = $$('#eq-bands input');

  function updateBand(range, output, value) {
    range.value = String(value);
    output.value = `${value > 0 ? '+' : ''}${value}`;
    range.setAttribute('aria-valuetext', `${value} дБ`);
  }

  $$('[data-preset]').forEach(button => button.addEventListener('click', () => {
    $$('[data-preset]').forEach(item => {
      const active = item === button;
      item.classList.toggle('active', active);
      item.setAttribute('aria-pressed', String(active));
    });
    const values = presets[button.dataset.preset];
    if (reducedMotion) {
      eqRanges.forEach((range, index) => updateBand(range, $('output', range.parentElement), values[index]));
      return;
    }
    eqAnimation = { from: eqRanges.map(range => Number(range.value)), to: values, started: performance.now() };
    requestTick();
  }));
  $('#bass-toggle').addEventListener('click', event => {
    const button = event.currentTarget;
    button.setAttribute('aria-checked', String(button.getAttribute('aria-checked') !== 'true'));
  });

  $('#karaoke-toggle').addEventListener('click', event => {
    karaokePlaying = !karaokePlaying;
    event.currentTarget.setAttribute('aria-pressed', String(karaokePlaying));
    event.currentTarget.setAttribute('aria-label', karaokePlaying ? 'Приостановить анимацию текста' : 'Продолжить анимацию текста');
    setIcon(event.currentTarget, karaokePlaying ? 'pause' : 'play');
    requestTick();
  });

  function renderSavedTrack(saved) {
    $('#vault-status').textContent = saved ? 'Демо сохранено на этом устройстве' : 'Готов к сохранению · демо';
    $('#vault-button').classList.toggle('saved', saved);
    $('#vault-button').setAttribute('aria-label', saved ? 'Удалить сохранённый демо-трек' : 'Сохранить демо-трек локально');
    setIcon($('#vault-button'), saved ? 'check' : 'download');
  }
  let vaultSaved = false;
  try {
    vaultSaved = localStorage.getItem('morrisound-demo-vault') === 'saved';
  } catch {}
  renderSavedTrack(vaultSaved);
  $('#vault-button').addEventListener('click', () => {
    try {
      if (vaultSaved) localStorage.removeItem('morrisound-demo-vault');
      else localStorage.setItem('morrisound-demo-vault', 'saved');
      vaultSaved = !vaultSaved;
      renderSavedTrack(vaultSaved);
      notify(vaultSaved ? 'Демо-запись сохранена локально. Загрузка аудио доступна в приложении.' : 'Демо-запись удалена из локального сейфа.');
    } catch {
      notify('Браузер не разрешает локальное сохранение. Проверь настройки приватности.');
    }
  });

  $('#room-button').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText($('#room-code').textContent.replace(/\s/g, ''));
      $('#room-hint').textContent = 'Код скопирован · демонстрационная комната';
      notify('Код 482916 скопирован. Настоящие комнаты создаются в приложении.');
    } catch {
      $('#room-hint').textContent = 'Код: 482916 · демонстрационная комната';
      notify('Код комнаты: 482916. Настоящие комнаты доступны в приложении.');
    }
  });

  $$('[data-theme]').forEach(button => button.addEventListener('click', () => {
    selectedTheme = Number(button.dataset.theme);
    $$('[data-theme]').forEach(item => {
      const active = item === button;
      item.classList.toggle('active', active);
      item.setAttribute('aria-pressed', String(active));
    });
    const color = themeColors[selectedTheme];
    const rgb = [1, 3, 5].map(index => parseInt(color.slice(index, index + 2), 16)).join(',');
    $('#share-card').style.setProperty('--theme-color', color);
    $('#share-card').style.setProperty('--theme-rgb', rgb);
    $('.themes-card').style.background = `radial-gradient(ellipse at 85% 65%,rgba(${rgb},.065),transparent 55%),linear-gradient(150deg,#15181f,#0f1218)`;
  }));

  $('#share-card-button').addEventListener('click', async event => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      await document.fonts.ready;
      const canvas = document.createElement('canvas');
      canvas.width = 1080;
      canvas.height = 1350;
      const context = canvas.getContext('2d');
      const color = themeColors[selectedTheme];
      context.fillStyle = '#10151e';
      context.fillRect(0, 0, canvas.width, canvas.height);
      const glow = context.createRadialGradient(900, 250, 0, 700, 500, 900);
      glow.addColorStop(0, `${color}40`);
      glow.addColorStop(1, `${color}00`);
      context.fillStyle = glow;
      context.fillRect(0, 0, canvas.width, canvas.height);
      const logo = $('.hero-logo');
      if (logo.complete && logo.naturalWidth) context.drawImage(logo, 70, 65, 70, 70);
      context.fillStyle = '#e6ebf7';
      context.font = '700 34px "Plus Jakarta Sans", sans-serif';
      context.fillText('morrisound.', 155, 113);
      context.strokeStyle = `${color}35`;
      context.lineWidth = 2;
      for (let radius = 280; radius <= 650; radius += 55) {
        context.beginPath();
        context.arc(760, 850, radius, 0, Math.PI * 2);
        context.stroke();
      }
      context.fillStyle = color;
      context.font = '700 142px "Unbounded", sans-serif';
      context.fillText('SOUND', 70, 530);
      context.fillText('DRUG.', 70, 705);
      context.fillStyle = '#edf0f7';
      context.font = '700 52px "Plus Jakarta Sans", sans-serif';
      context.fillText(shareTrack.title, 70, 1035, 940);
      context.fillStyle = '#929eb3';
      context.font = '400 28px "Plus Jakarta Sans", sans-serif';
      context.fillText(shareTrack.artist, 70, 1090, 940);
      context.strokeStyle = '#ffffff20';
      context.beginPath();
      context.moveTo(70, 1180);
      context.lineTo(1010, 1180);
      context.stroke();
      context.fillStyle = color;
      context.font = '400 20px "JetBrains Mono", monospace';
      context.fillText('THIS IS MY SOUND.', 70, 1248);
      context.fillText('MORRISOUND / SOUND DRUG', 652, 1248);
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('Image encoding failed');
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'MorriSound-Share-Card.png';
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      notify('Share Card готова — отправь PNG в Telegram или Discord.');
    } catch {
      notify('Не удалось создать открытку. Попробуй открыть сайт через локальный сервер.');
    } finally {
      button.disabled = false;
    }
  });

  const revealObserver = new IntersectionObserver(entries => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        entry.target.classList.add('visible');
        revealObserver.unobserve(entry.target);
      }
    });
  }, { threshold: 0.08, rootMargin: '0px 0px -25px 0px' });
  if (!reducedMotion) document.documentElement.classList.add('js-motion');
  $$('.reveal').forEach(element => revealObserver.observe(element));

  const sceneObserver = new IntersectionObserver(entries => {
    entries.forEach(entry => {
      if (entry.target === hero) heroVisible = entry.isIntersecting;
      if (entry.target === stage) {
        stageVisible = entry.isIntersecting;
        stage.classList.toggle('is-in-view', stageVisible);
        if (!stageVisible) resetTilt();
        sceneDirty = true;
      }
      if (entry.target === karaokeWidget) karaokeVisible = entry.isIntersecting;
    });
    requestTick();
  }, { rootMargin: '100px' });
  [hero, stage, karaokeWidget].forEach(element => sceneObserver.observe(element));

  const navObserver = new IntersectionObserver(entries => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        $$('.header nav a').forEach(link => link.classList.toggle('active', link.getAttribute('href') === `#${entry.target.id}`));
      }
    });
  }, { rootMargin: '-20% 0px -50% 0px' });
  $$('main > section[id]').forEach(section => navObserver.observe(section));

  function resize() {
    const bounds = heroArt.getBoundingClientRect();
    waveWidth = bounds.width;
    waveHeight = bounds.height;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    waveCanvas.width = Math.round(waveWidth * ratio);
    waveCanvas.height = Math.round(waveHeight * ratio);
    if (waveContext) waveContext.setTransform(ratio, 0, 0, ratio, 0, 0);
    pageHeight = Math.max(0, document.documentElement.scrollHeight - innerHeight);
    stageBounds = null;
    sceneDirty = true;
    requestTick();
  }
  new ResizeObserver(resize).observe(document.body);
  window.addEventListener('resize', resize, { passive: true });
  document.fonts.ready.then(resize);
  resize();

  hero.addEventListener('pointermove', event => {
    if (!finePointer.matches || reducedMotion) return;
    const bounds = hero.getBoundingClientRect();
    pointerX = (event.clientX - bounds.left) / bounds.width * 2 - 1;
    pointerY = (event.clientY - bounds.top) / bounds.height * 2 - 1;
    requestTick();
  }, { passive: true });
  hero.addEventListener('pointerleave', () => {
    pointerX = 0;
    pointerY = 0;
  }, { passive: true });

  function resetTilt() {
    stageHovered = false;
    tiltTargetX = 0;
    tiltTargetY = 0;
    shineTargetX = -35;
    stage.classList.remove('is-hovered');
    requestTick();
  }

  stage.addEventListener('pointerenter', event => {
    if (!finePointer.matches || reducedMotion || event.pointerType === 'touch') return;
    stageBounds = stage.getBoundingClientRect();
    stageHovered = true;
    shineStarted = 0;
    stage.classList.add('is-hovered');
    shineTargetX = 0;
    requestTick();
  }, { passive: true });
  stage.addEventListener('pointermove', event => {
    if (!finePointer.matches || reducedMotion || event.pointerType === 'touch') return;
    if (!stageBounds) stageBounds = stage.getBoundingClientRect();
    const x = Math.max(-1, Math.min(1, (event.clientX - stageBounds.left) / stageBounds.width * 2 - 1));
    const y = Math.max(-1, Math.min(1, (event.clientY - stageBounds.top) / stageBounds.height * 2 - 1));
    tiltTargetX = -y * 4;
    tiltTargetY = x * 5.5;
    shineTargetX = x * 35;
    requestTick();
  }, { passive: true });
  stage.addEventListener('pointerleave', resetTilt, { passive: true });
  finePointer.addEventListener('change', resetTilt);

  function stopInertia() {
    scrollAnimating = false;
    scrollTarget = window.scrollY;
  }

  // Touch, keyboard, zoom and nested controls keep their native scroll behavior.
  window.addEventListener('wheel', event => {
    if (reducedMotion || !finePointer.matches || iosDialog.open || event.ctrlKey || event.metaKey || event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
    if (event.target instanceof Element && event.target.closest('input, textarea, select, dialog, [contenteditable]')) return;
    const delta = event.deltaY * (event.deltaMode === 1 ? 20 : event.deltaMode === 2 ? innerHeight : 1);
    if (!delta) return;
    const current = window.scrollY;
    if (!scrollAnimating) scrollTarget = current;
    const next = Math.max(0, Math.min(pageHeight, scrollTarget + Math.max(-350, Math.min(350, delta))));
    if (next === current && !scrollAnimating) return;
    event.preventDefault();
    scrollTarget = next;
    scrollAnimating = true;
    requestTick();
  }, { passive: false });
  window.addEventListener('pointerdown', stopInertia, { passive: true });
  window.addEventListener('touchstart', stopInertia, { passive: true });
  window.addEventListener('keydown', event => {
    if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(event.key)) stopInertia();
  });
  $$('a[href^="#"]').forEach(link => link.addEventListener('click', stopInertia));
  window.addEventListener('scroll', () => {
    stageBounds = null;
    sceneDirty = true;
    header.classList.toggle('scrolled', window.scrollY > 30);
    if (!scrollAnimating) scrollTarget = window.scrollY;
    requestTick();
  }, { passive: true });

  function drawWaves(time) {
    if (!waveContext || !waveWidth) return;
    waveContext.clearRect(0, 0, waveWidth, waveHeight);
    const centerX = waveWidth / 2;
    const centerY = waveHeight / 2;
    const mobile = waveWidth < 500;
    const gap = mobile ? 5 : 7;
    const innerGap = mobile ? 74 : 106;
    const count = Math.max(3, Math.floor((centerX - innerGap - 15) / gap));
    const phase = reducedMotion ? 0 : time * 0.0009;
    waveContext.lineWidth = mobile ? 1.2 : 1.5;
    waveContext.lineCap = 'round';
    for (let side = -1; side <= 1; side += 2) {
      for (let i = 0; i < count; i++) {
        const fraction = i / count;
        const envelope = Math.sin(fraction * Math.PI) * (1 - fraction * .45);
        const oscillation = .45 + .55 * Math.abs(Math.sin(i * .51 + phase + side * .8));
        const cursor = 1 + easedX * side * .5;
        const height = 3 + envelope * oscillation * (mobile ? 49 : 74) * cursor;
        const x = centerX + side * (innerGap + i * gap);
        const y = centerY + Math.sin(i * .2 + phase) * easedY * 9;
        waveContext.strokeStyle = `rgba(145,166,207,${(.09 + envelope * .27).toFixed(3)})`;
        waveContext.beginPath();
        waveContext.moveTo(x, y - height / 2);
        waveContext.lineTo(x, y + height / 2);
        waveContext.stroke();
      }
    }
  }

  function tick(time) {
    frameId = 0;
    const delta = lastFrame ? Math.min(time - lastFrame, 50) : 16;
    lastFrame = time;
    if (scrollAnimating) {
      const distance = scrollTarget - window.scrollY;
      if (Math.abs(distance) < 1) {
        window.scrollTo({ top: scrollTarget, behavior: 'instant' });
        scrollAnimating = false;
      } else {
        const factor = 1 - Math.exp(-delta / 95);
        window.scrollTo({ top: window.scrollY + distance * factor, behavior: 'instant' });
      }
      sceneDirty = true;
    }
    if (sceneDirty) {
      const cueBounds = scrollCue.getBoundingClientRect();
      const cueOpacity = Math.max(0, Math.min(1, (cueBounds.top - 108) / 48, (innerHeight - cueBounds.bottom) / 32));
      if (stageVisible && !reducedMotion) {
        stageBounds = stage.getBoundingClientRect();
        const progress = Math.max(0, Math.min(1, (innerHeight - stageBounds.top) / (innerHeight * .75)));
        const inverse = 1 - progress;
        playerReveal.style.transform = `translate3d(0,${(inverse * 48).toFixed(2)}px,0) rotateX(${(inverse * 16).toFixed(2)}deg) scale(${(1 - inverse * .035).toFixed(4)})`;
        playerReveal.style.opacity = String(0.65 + progress * 0.35);
        if (progress > 0.72 && !previewRevealed) {
          previewRevealed = true;
          shineStarted = stageHovered ? 0 : time;
        }
      }
      scrollCue.style.opacity = String(reducedMotion ? Number(cueOpacity === 1) : cueOpacity);
      scrollCue.style.pointerEvents = cueOpacity < 0.1 ? 'none' : '';
      sceneDirty = false;
    }
    if (heroVisible) {
      const ease = 1 - Math.exp(-delta / 120);
      easedX += (pointerX - easedX) * ease;
      easedY += (pointerY - easedY) * ease;
      heroArt.style.setProperty('--pointer-x', easedX.toFixed(3));
      heroArt.style.setProperty('--pointer-y', easedY.toFixed(3));
      drawWaves(time);
    }
    let previewAnimating = false;
    if (stageVisible && !reducedMotion) {
      const ease = 1 - Math.exp(-delta / 130);
      tiltX += (tiltTargetX - tiltX) * ease;
      tiltY += (tiltTargetY - tiltY) * ease;
      shineX += (shineTargetX - shineX) * ease;
      const opacityTarget = stageHovered ? 0.6 : 0;
      shineOpacity += (opacityTarget - shineOpacity) * ease;
      let lightX = shineX;
      let lightOpacity = shineOpacity;
      if (shineStarted) {
        const progress = Math.min(1, (time - shineStarted) / 1400);
        lightX = -55 + progress * 110;
        lightOpacity = Math.max(lightOpacity, Math.sin(progress * Math.PI) * 0.6);
        if (progress === 1) shineStarted = 0;
      }
      playerWindow.style.transform = `rotateX(${tiltX.toFixed(3)}deg) rotateY(${tiltY.toFixed(3)}deg)`;
      playerShine.style.transform = `translate3d(${lightX.toFixed(3)}%,0,0)`;
      playerShine.style.opacity = lightOpacity.toFixed(3);
      previewAnimating = Boolean(shineStarted) || Math.abs(tiltTargetX - tiltX) > 0.01 || Math.abs(tiltTargetY - tiltY) > 0.01 || Math.abs(shineTargetX - shineX) > 0.05 || Math.abs(opacityTarget - shineOpacity) > 0.001;
    }
    if (eqAnimation) {
      const progress = Math.min(1, (time - eqAnimation.started) / 360);
      const ease = 1 - Math.pow(1 - progress, 3);
      eqRanges.forEach((range, index) => {
        const value = Math.round(eqAnimation.from[index] + (eqAnimation.to[index] - eqAnimation.from[index]) * ease);
        updateBand(range, $('output', range.parentElement), value);
      });
      if (progress === 1) eqAnimation = null;
    }
    if (karaokeVisible && karaokePlaying && !reducedMotion) {
      karaokeTime += delta;
      const index = Math.floor(karaokeTime / 4000) % karaokeLines.length;
      if (index !== karaokeIndex) {
        karaokeIndex = index;
        karaokeLines.forEach((line, i) => line.classList.toggle('current', i === index));
      }
      progressBar.style.transform = `scaleX(${(karaokeTime % 4000) / 4000})`;
    }
    if ((heroVisible && !reducedMotion) || scrollAnimating || eqAnimation || previewAnimating || (karaokeVisible && karaokePlaying && !reducedMotion)) requestTick();
    else lastFrame = 0;
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      cancelAnimationFrame(frameId);
      frameId = 0;
      lastFrame = 0;
      stopInertia();
    } else requestTick();
  });
  motionPreference.addEventListener('change', event => {
    reducedMotion = event.matches;
    document.documentElement.classList.toggle('js-motion', !reducedMotion);
    resetTilt();
    if (reducedMotion) {
      tiltX = 0;
      tiltY = 0;
      shineOpacity = 0;
      shineStarted = 0;
      playerWindow.style.transform = '';
      playerReveal.style.transform = '';
      playerReveal.style.opacity = '';
      playerShine.style.opacity = '0';
    }
    stopInertia();
    sceneDirty = true;
    requestTick();
  });
  requestTick();
})();
