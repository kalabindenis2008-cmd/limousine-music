/* ============================================================
   Limousine Music — Kai Angel
   Audio player + line-by-line lyric synchronization
   ============================================================ */

(() => {
  "use strict";

  /* ----------------------------------------------------------
      Project data
      ----------------------------------------------------------
      Audio: local file assets/audio/limousine-music.mp3
      Lyrics: generated into assets/lyrics.js (window.LYRICS_DATA)
      from the user's own текста.odt file.
      ---------------------------------------------------------- */

  const CONFIG = {
    audioSrc: "assets/audio/limousine-music.mp3",
    initialVolume: 0.45,
    seekStep: 5, // seconds
    finale: {
      enabled: true,
      text: "И напоследок… Я не знаю, что нас ждёт впереди, но я точно знаю, что очень ценю тебя. Мне хотелось создать для тебя что-то особенное, чтобы ты знала, насколько много ты для меня значишь. Спасибо, что ты есть. ♡",
    },
  };

  const LYRICS = Array.isArray(window.LYRICS_DATA) ? window.LYRICS_DATA : [];

  /* ---------------------------------------------------------- */

  const $ = (id) => document.getElementById(id);

  const audio = $("audio");
  const playBtn = $("playBtn");
  const seekEl = $("seek");
  const seekFill = $("seekFill");
  const seekThumb = $("seekThumb");
  const elapsedEl = $("elapsed");
  const durationEl = $("duration");
  const volumeEl = $("volume");
  const volumeFill = $("volumeFill");
  const volumeThumb = $("volumeThumb");
  const muteBtn = $("muteBtn");
  const statusEl = $("status");
  const finaleEl = $("finale");
  const finaleCardEl = $("finaleCard");

  const columns = [
    {
      track: $("originalTrack"),
      viewport: $("originalViewport"),
      key: "original",
      lines: [],
    },
    {
      track: $("translationTrack"),
      viewport: $("translationViewport"),
      key: "translation",
      lines: [],
    },
  ];

  let activeIndex = -1;
  let animationFrame = 0;
  let lastRenderedSecond = -1;
  let lastAudibleVolume = CONFIG.initialVolume;
  let scrubbing = false;
  let volumeDragging = false;

  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

  /* ---------------- Rendering ---------------- */

  function renderLyrics() {
    LYRICS.forEach((line, index) => {
      columns.forEach((column) => {
        const item = document.createElement("li");
        item.className = "line" + (line.highlight ? " line--highlight" : "");
        item.dataset.index = String(index);
        item.textContent = line[column.key];
        column.track.appendChild(item);
        column.lines.push(item);
      });
    });
  }

  /* ---------------- Time helpers ---------------- */

  function getDuration() {
    return Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
  }

  function formatTime(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) return "--:--";
    const total = Math.floor(seconds + 0.0001);
    const minutes = Math.floor(total / 60);
    const rest = total % 60;
    return String(minutes).padStart(2, "0") + ":" + String(rest).padStart(2, "0");
  }

  function indexAt(time) {
    let low = 0;
    let high = LYRICS.length - 1;
    let candidate = -1;

    while (low <= high) {
      const middle = (low + high) >> 1;
      if (LYRICS[middle].start <= time) {
        candidate = middle;
        low = middle + 1;
      } else {
        high = middle - 1;
      }
    }

    if (candidate === -1) return -1;
    return time < LYRICS[candidate].end ? candidate : -1;
  }

  /* ---------------- Lyric state + scrolling ---------------- */

  function scrollToLine(index) {
    if (index < 0) return;

    columns.forEach((column) => {
      const line = column.lines[index];
      if (!line) return;
      const offset =
        line.offsetTop + line.offsetHeight / 2 - column.viewport.clientHeight / 2;
      column.track.style.transform = "translate3d(0, " + (-offset) + "px, 0)";
    });
  }

  function resetScroll() {
    columns.forEach((column) => {
      column.track.style.transform = "translate3d(0, 0, 0)";
    });
  }

  function setActive(index, options = {}) {
    const { scroll = true } = options;

    if (index === activeIndex && !options.force) return;

    activeIndex = index;

    columns.forEach((column) => {
      column.lines.forEach((line, lineIndex) => {
        line.classList.toggle("is-active", lineIndex === index);
        line.classList.toggle(
          "is-past",
          index !== -1 && lineIndex < index
        );
        if (lineIndex === index) {
          line.setAttribute("aria-current", "true");
        } else {
          line.removeAttribute("aria-current");
        }
      });
    });

    if (scroll) scrollToLine(index);
  }

  /* ---------------- Progress ---------------- */

  function updateProgress(force = false) {
    const duration = getDuration();
    const current = duration
      ? clamp(audio.currentTime, 0, duration)
      : Math.max(0, audio.currentTime || 0);
    const percent = duration ? (current / duration) * 100 : 0;
    const second = Math.floor(current);

    seekFill.style.width = percent + "%";
    seekThumb.style.left = percent + "%";

    if (force || second !== lastRenderedSecond) {
      lastRenderedSecond = second;
      elapsedEl.textContent = formatTime(current);
      durationEl.textContent = duration ? formatTime(duration) : "--:--";
      seekEl.setAttribute("aria-valuenow", String(Math.round(percent)));
      seekEl.setAttribute(
        "aria-valuetext",
        formatTime(current) + " из " + formatTime(duration)
      );
    }
  }

  function seekToRatio(ratio) {
    const duration = getDuration();
    if (!duration) return;

    const target = clamp(ratio, 0, 1) * duration;
    const safeTarget = Math.min(target, Math.max(0, duration - 0.05));

    try {
      audio.currentTime = safeTarget;
    } catch (error) {
      return;
    }

    updateProgress(true);
    setActive(indexAt(audio.currentTime));
  }

  function ratioFromPointer(event, element) {
    const rect = element.getBoundingClientRect();
    if (!rect.width) return 0;
    return clamp((event.clientX - rect.left) / rect.width, 0, 1);
  }

  /* ---------------- Playback loop ---------------- */

  function stopLoop() {
    if (animationFrame) {
      cancelAnimationFrame(animationFrame);
      animationFrame = 0;
    }
  }

  function startLoop() {
    stopLoop();

    const tick = () => {
      animationFrame = 0;
      if (audio.paused || audio.ended) return;

      updateProgress();
      setActive(indexAt(audio.currentTime));
      animationFrame = requestAnimationFrame(tick);
    };

    animationFrame = requestAnimationFrame(tick);
  }

  /* ---------------- Volume ---------------- */

  function updateVolumeUI() {
    const effective = audio.muted ? 0 : audio.volume;
    const percent = Math.round(clamp(effective, 0, 1) * 100);
    const muted = audio.muted || effective === 0;

    volumeFill.style.width = percent + "%";
    volumeThumb.style.left = percent + "%";
    volumeEl.setAttribute("aria-valuenow", String(percent));
    volumeEl.setAttribute("aria-valuetext", percent + "%");
    muteBtn.classList.toggle("is-muted", muted);
    muteBtn.setAttribute("aria-pressed", String(muted));
    muteBtn.setAttribute("aria-label", muted ? "Включить звук" : "Выключить звук");
  }

  function setVolume(value) {
    const next = clamp(value, 0, 1);

    if (next > 0) {
      audio.muted = false;
      lastAudibleVolume = next;
    } else {
      audio.muted = true;
    }

    audio.volume = next;
    updateVolumeUI();
  }

  /* ---------------- Finale ---------------- */

  function hideFinale() {
    document.body.classList.remove("is-finished");
    const reasons = document.getElementById("reasonsGallery");
    if (reasons) reasons.classList.remove("is-visible");
    finaleCardEl.classList.remove("is-visible");
    finaleEl.classList.remove("is-visible");
    finaleEl.textContent = "";
  }

  function showFinale() {
    if (!CONFIG.finale.enabled || !CONFIG.finale.text.trim()) return;
    finaleEl.textContent = CONFIG.finale.text;
    document.body.classList.add("is-finished");
    requestAnimationFrame(() => {
      finaleCardEl.classList.add("is-visible");
      finaleEl.classList.add("is-visible");
      const reasons = document.getElementById("reasonsGallery");
      if (reasons) {
        window.setTimeout(() => reasons.classList.add("is-visible"), 650);
      }
    });
  }

  /* ---------------- Status ---------------- */

  function showStatus(message) {
    statusEl.textContent = message;
    statusEl.hidden = false;
  }

  function hideStatus() {
    statusEl.hidden = true;
    statusEl.textContent = "";
  }

  /* ---------------- Playback controls ---------------- */

  async function togglePlayback() {
    if (playBtn.disabled) return;

    if (audio.ended) {
      audio.currentTime = 0;
      resetScroll();
      setActive(-1);
      hideFinale();
      updateProgress(true);
    }

    if (audio.paused) {
      try {
        await audio.play();
      } catch (error) {
        showStatus(
          "Не удалось начать воспроизведение. Проверьте, что аудиофайл доступен."
        );
      }
    } else {
      audio.pause();
    }
  }

  /* ---------------- Audio events ---------------- */

  audio.addEventListener("loadedmetadata", () => {
    hideStatus();
    playBtn.disabled = false;
    durationEl.textContent = formatTime(audio.duration);
    updateProgress(true);
    setActive(indexAt(audio.currentTime), { force: true });
  });

  audio.addEventListener("durationchange", () => {
    if (getDuration()) durationEl.textContent = formatTime(audio.duration);
    updateProgress(true);
  });

  audio.addEventListener("play", () => {
    playBtn.classList.add("is-playing");
    playBtn.setAttribute("aria-label", "Пауза");
    hideFinale();
    startLoop();
  });

  audio.addEventListener("pause", () => {
    playBtn.classList.remove("is-playing");
    playBtn.setAttribute("aria-label", "Воспроизвести");
    stopLoop();
    updateProgress(true);
    setActive(indexAt(audio.currentTime));
  });

  audio.addEventListener("seeked", () => {
    updateProgress(true);
    setActive(indexAt(audio.currentTime));
  });

  audio.addEventListener("timeupdate", () => {
    if (audio.paused) {
      updateProgress();
      setActive(indexAt(audio.currentTime));
    }
  });

  audio.addEventListener("ended", () => {
    stopLoop();
    playBtn.classList.remove("is-playing");
    playBtn.setAttribute("aria-label", "Воспроизвести");
    updateProgress(true);
    setActive(-1, { scroll: false });
    showFinale();
  });

  audio.addEventListener("error", () => {
    const messages = {
      1: "Загрузка аудио была прервана.",
      2: "Ошибка сети при загрузке аудио.",
      3: "Не удалось декодировать аудиофайл.",
      4: "Аудиофайл не найден или формат не поддерживается.",
    };
    const code = audio.error ? audio.error.code : 0;
    showStatus(
      (messages[code] || "Не удалось загрузить аудио.") +
        " Проверьте файл " +
        CONFIG.audioSrc +
        "."
    );
    playBtn.disabled = true;
    playBtn.classList.remove("is-playing");
    playBtn.setAttribute("aria-label", "Аудио недоступно");
  });

  /* ---------------- Seek interaction ---------------- */

  seekEl.addEventListener("pointerdown", (event) => {
    if (!getDuration()) return;
    scrubbing = true;
    try {
      seekEl.setPointerCapture(event.pointerId);
    } catch (error) {
      /* ignore */
    }
    seekToRatio(ratioFromPointer(event, seekEl));
    event.preventDefault();
  });

  seekEl.addEventListener("pointermove", (event) => {
    if (!scrubbing) return;
    seekToRatio(ratioFromPointer(event, seekEl));
  });

  const endScrub = (event) => {
    if (!scrubbing) return;
    scrubbing = false;
    try {
      seekEl.releasePointerCapture(event.pointerId);
    } catch (error) {
      /* ignore */
    }
  };

  seekEl.addEventListener("pointerup", endScrub);
  seekEl.addEventListener("pointercancel", endScrub);
  seekEl.addEventListener("lostpointercapture", () => {
    scrubbing = false;
  });

  seekEl.addEventListener("keydown", (event) => {
    const duration = getDuration();
    if (!duration) return;

    if (event.key === "ArrowRight" || event.key === "ArrowUp") {
      event.preventDefault();
      seekToRatio((audio.currentTime + CONFIG.seekStep) / duration);
    } else if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
      event.preventDefault();
      seekToRatio((audio.currentTime - CONFIG.seekStep) / duration);
    } else if (event.key === "Home") {
      event.preventDefault();
      seekToRatio(0);
    } else if (event.key === "End") {
      event.preventDefault();
      seekToRatio(1);
    } else if (event.key === " " || event.key === "Spacebar") {
      event.preventDefault();
      togglePlayback();
    }
  });

  /* ---------------- Volume interaction ---------------- */

  muteBtn.addEventListener("click", () => {
    if (audio.muted || audio.volume === 0) {
      audio.muted = false;
      audio.volume = lastAudibleVolume > 0 ? lastAudibleVolume : 0.6;
    } else {
      lastAudibleVolume = audio.volume;
      audio.muted = true;
    }
    updateVolumeUI();
  });

  volumeEl.addEventListener("pointerdown", (event) => {
    volumeDragging = true;
    try {
      volumeEl.setPointerCapture(event.pointerId);
    } catch (error) {
      /* ignore */
    }
    setVolume(ratioFromPointer(event, volumeEl));
    event.preventDefault();
  });

  volumeEl.addEventListener("pointermove", (event) => {
    if (!volumeDragging) return;
    setVolume(ratioFromPointer(event, volumeEl));
  });

  const endVolumeDrag = (event) => {
    if (!volumeDragging) return;
    volumeDragging = false;
    try {
      volumeEl.releasePointerCapture(event.pointerId);
    } catch (error) {
      /* ignore */
    }
  };

  volumeEl.addEventListener("pointerup", endVolumeDrag);
  volumeEl.addEventListener("pointercancel", endVolumeDrag);
  volumeEl.addEventListener("lostpointercapture", () => {
    volumeDragging = false;
  });

  volumeEl.addEventListener("keydown", (event) => {
    if (event.key === "ArrowRight" || event.key === "ArrowUp") {
      event.preventDefault();
      setVolume(audio.volume + 0.05);
    } else if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
      event.preventDefault();
      setVolume(audio.volume - 0.05);
    } else if (event.key === "Home" || event.key === "0") {
      event.preventDefault();
      setVolume(0);
    } else if (event.key === "End" || event.key === "1") {
      event.preventDefault();
      setVolume(1);
    }
  });

  /* ---------------- Global shortcuts ---------------- */

  document.addEventListener("keydown", (event) => {
    const target = event.target;
    const isFormControl =
      target instanceof Element &&
      target.closest(
        'button, a, input, textarea, select, [contenteditable="true"], [role="slider"]'
      );

    if (isFormControl) return;

    if (event.code === "Space" && !event.repeat) {
      event.preventDefault();
      togglePlayback();
      return;
    }

    const duration = getDuration();
    if (!duration) return;

    if (event.key === "ArrowRight") {
      event.preventDefault();
      seekToRatio((audio.currentTime + CONFIG.seekStep) / duration);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      seekToRatio((audio.currentTime - CONFIG.seekStep) / duration);
    }
  });

  /* ---------------- Resize ---------------- */

  let resizeTimer = 0;
  window.addEventListener("resize", () => {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      if (activeIndex >= 0) scrollToLine(activeIndex);
    }, 120);
  });

  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => {
      if (activeIndex >= 0) scrollToLine(activeIndex);
    });
  }

  /* ---------------- Init ---------------- */

  renderLyrics();

  audio.preload = "metadata";
  audio.volume = CONFIG.initialVolume;
  lastAudibleVolume = CONFIG.initialVolume;
  audio.src = CONFIG.audioSrc;

  playBtn.addEventListener("click", togglePlayback);

  updateProgress(true);
  updateVolumeUI();
  setActive(-1, { force: true, scroll: false });

})();
