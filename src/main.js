import { sfx } from './audio/sfx.js';
import { CATEGORY_LABELS, QUESTIONS_DB, generateExamDeck } from './data/questionsDb.js';
import { getSignCanvas } from './three/textures.js';
import { DrivingWorld } from './three/world.js';

const PERSIAN_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];

function toFa(value) {
  return String(value).replace(/\d/g, (d) => PERSIAN_DIGITS[Number(d)]);
}

const STORAGE_KEY = 'aeenran_last_result_v1';

// ارجاع به عناصر رابط کاربری
const els = {
  canvasContainer: document.getElementById('canvas-container'),
  webglFallback: document.getElementById('webgl-fallback'),
  hudTop: document.getElementById('hud-top'),
  hudModeLabel: document.getElementById('hud-mode-label'),
  hudProgress: document.getElementById('hud-progress'),
  hudCorrect: document.getElementById('hud-correct'),
  hudWrong: document.getElementById('hud-wrong'),
  hudSpeed: document.getElementById('hud-speed'),
  hudSignal: document.getElementById('hud-signal'),
  btnMute: document.getElementById('btn-mute'),
  iconSound: document.getElementById('icon-sound'),
  btnMenu: document.getElementById('btn-menu'),
  drivingBar: document.getElementById('driving-bar'),
  drivingStatusText: document.getElementById('driving-status-text'),
  btnBoost: document.getElementById('btn-boost'),
  btnSteerLeft: document.getElementById('btn-steer-left'),
  btnSteerRight: document.getElementById('btn-steer-right'),
  quizDock: document.getElementById('quiz-dock'),
  qCategory: document.getElementById('q-category'),
  qNumber: document.getElementById('q-number'),
  qPassHint: document.getElementById('q-pass-hint'),
  qSignWrap: document.getElementById('q-sign-wrap'),
  qSignPreview: document.getElementById('q-sign-preview'),
  qText: document.getElementById('q-text'),
  qOptions: document.getElementById('q-options'),
  qFeedback: document.getElementById('q-feedback'),
  feedbackVerdict: document.getElementById('feedback-verdict'),
  feedbackExplanation: document.getElementById('feedback-explanation'),
  btnNext: document.getElementById('btn-next'),
  btnToggleCam: document.getElementById('btn-toggle-cam'),
  menuOverlay: document.getElementById('menu-overlay'),
  dbCountLabel: document.getElementById('db-count-label'),
  btnStartOfficial: document.getElementById('btn-start-official'),
  btnStartPractice: document.getElementById('btn-start-practice'),
  selectCategory: document.getElementById('select-category'),
  menuHistory: document.getElementById('menu-history'),
  lastScoreText: document.getElementById('last-score-text'),
  resultsOverlay: document.getElementById('results-overlay'),
  resVerdictTag: document.getElementById('res-verdict-tag'),
  resTitle: document.getElementById('res-title'),
  resSubtitle: document.getElementById('res-subtitle'),
  resScore: document.getElementById('res-score'),
  resCorrect: document.getElementById('res-correct'),
  resWrong: document.getElementById('res-wrong'),
  resPercent: document.getElementById('res-percent'),
  reviewHeading: document.getElementById('review-heading'),
  reviewList: document.getElementById('review-list'),
  btnRetry: document.getElementById('btn-retry'),
  btnBackMenu: document.getElementById('btn-back-menu'),
};

const state = {
  mode: 'official', // 'official' | 'practice'
  categoryFilter: 'all',
  deck: [],
  currentIndex: 0,
  correctCount: 0,
  wrongCount: 0,
  answeredCurrent: false,
  mistakes: [],
  muted: false,
  phase: 'menu', // 'menu' | 'driving' | 'question' | 'feedback' | 'results'
};

els.dbCountLabel.textContent = `${toFa(QUESTIONS_DB.length)} سوال استاندارد`;

function loadLastHistory() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const data = JSON.parse(raw);
    if (typeof data.correct === 'number' && typeof data.total === 'number') {
      const verdict = data.passed ? 'قبول' : 'مردود';
      els.lastScoreText.textContent = `${toFa(data.correct)} از ${toFa(data.total)} (${verdict})`;
      els.lastScoreText.className = `tabular ${data.passed ? 'text-ok' : 'text-err'}`;
      els.menuHistory.classList.remove('hidden');
    }
  } catch {
    // نادیده گرفتن خطای دسترسی حافظه مرورگر
  }
}

function saveLastHistory(correct, total, passed) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ correct, total, passed }));
    loadLastHistory();
  } catch {
    // نادیده گرفتن
  }
}

const world = new DrivingWorld(els.canvasContainer, {
  onWebGLError: () => {
    els.webglFallback.classList.remove('hidden');
  },
  onSpeedChange: (kmh) => {
    els.hudSpeed.innerHTML = `${kmh} <small>km/h</small>`;
  },
  onTurnSignalChange: (sig) => {
    if (!sig) {
      els.hudSignal.classList.add('hidden');
      els.hudSignal.textContent = '';
    } else {
      els.hudSignal.classList.remove('hidden');
      els.hudSignal.textContent = sig === 'left' ? '◀ راهنمای چپ' : 'راهنمای راست ▶';
    }
  },
  onReachQuestion: (idx) => {
    openQuestion(idx);
  },
  onRouteFinished: () => {
    showResults();
  },
});

function updateHud() {
  const total = state.deck.length || 30;
  const shownNum = Math.min(state.currentIndex + 1, total);
  els.hudProgress.textContent = `${toFa(shownNum)} / ${toFa(total)}`;
  els.hudCorrect.textContent = toFa(state.correctCount);
  els.hudWrong.textContent = toFa(state.wrongCount);
  els.hudModeLabel.textContent =
    state.mode === 'official' ? 'آزمون اصلی ۳۰ سوالی' : 'تمرین سریع ۱۰ سوالی';
}

function startExam(mode) {
  state.mode = mode;
  state.categoryFilter = els.selectCategory.value || 'all';
  state.deck = generateExamDeck(mode, state.categoryFilter);
  state.currentIndex = 0;
  state.correctCount = 0;
  state.wrongCount = 0;
  state.answeredCurrent = false;
  state.mistakes = [];
  state.phase = 'driving';

  els.menuOverlay.classList.add('hidden');
  els.resultsOverlay.classList.add('hidden');
  els.quizDock.classList.add('hidden');
  els.hudTop.classList.remove('hidden');
  els.drivingBar.classList.remove('hidden');
  els.drivingStatusText.textContent = `در حال رانندگی به سمت سوال ${toFa(1)} از ${toFa(state.deck.length)}...`;

  updateHud();
  world.loadExamRoute(state.deck);
}

function openQuestion(idx) {
  state.currentIndex = idx;
  state.answeredCurrent = false;
  state.phase = 'question';

  const q = state.deck[idx];
  const total = state.deck.length;
  const passThreshold = state.mode === 'official' ? 27 : Math.ceil(total * 0.9);

  sfx.playEncounter();
  updateHud();

  els.drivingBar.classList.add('hidden');
  els.qFeedback.classList.add('hidden');
  els.quizDock.classList.remove('hidden');

  els.qCategory.textContent = CATEGORY_LABELS[q.category] || 'آیین‌نامه';
  els.qNumber.textContent = `سوال ${toFa(idx + 1)} از ${toFa(total)}`;
  els.qPassHint.textContent = `حد نصاب: ${toFa(passThreshold)} از ${toFa(total)}`;
  els.qText.textContent = q.question;

  if (q.scenarioType === 'sign' && q.sceneConfig?.signKey) {
    const srcCanvas = getSignCanvas(q.sceneConfig.signKey);
    const ctx = els.qSignPreview.getContext('2d');
    ctx.clearRect(0, 0, els.qSignPreview.width, els.qSignPreview.height);
    if (srcCanvas) {
      ctx.drawImage(srcCanvas, 0, 0, els.qSignPreview.width, els.qSignPreview.height);
    }
    els.qSignWrap.classList.remove('hidden');
  } else {
    els.qSignWrap.classList.add('hidden');
  }

  els.qOptions.innerHTML = '';
  q.options.forEach((optText, optIdx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'option-btn';
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-checked', 'false');

    const numSpan = document.createElement('span');
    numSpan.className = 'option-num tabular';
    numSpan.textContent = toFa(optIdx + 1);

    const textSpan = document.createElement('span');
    textSpan.className = 'option-text';
    textSpan.textContent = optText;

    const stateSpan = document.createElement('span');
    stateSpan.className = 'option-state';

    btn.append(numSpan, textSpan, stateSpan);
    btn.addEventListener('click', () => handleAnswer(optIdx));
    els.qOptions.appendChild(btn);
  });
}

function handleAnswer(selectedIdx) {
  if (state.answeredCurrent || state.phase !== 'question') return;
  state.answeredCurrent = true;
  state.phase = 'feedback';

  const q = state.deck[state.currentIndex];
  const isCorrect = selectedIdx === q.correctIndex;

  if (isCorrect) {
    state.correctCount += 1;
    sfx.playCorrect();
  } else {
    state.wrongCount += 1;
    sfx.playWrong();
    state.mistakes.push({
      question: q.question,
      chosen: q.options[selectedIdx],
      correct: q.options[q.correctIndex],
      explanation: q.explanation,
    });
  }

  updateHud();

  const optionButtons = els.qOptions.querySelectorAll('.option-btn');
  optionButtons.forEach((btn, idx) => {
    btn.disabled = true;
    const stateBadge = btn.querySelector('.option-state');
    if (idx === q.correctIndex) {
      btn.classList.add('is-correct');
      btn.setAttribute('aria-checked', idx === selectedIdx ? 'true' : 'false');
      stateBadge.textContent = '✓ صحیح';
    } else if (idx === selectedIdx && !isCorrect) {
      btn.classList.add('is-wrong');
      btn.setAttribute('aria-checked', 'true');
      stateBadge.textContent = '✕ انتخاب شما';
    } else {
      btn.classList.add('is-dimmed');
    }
  });

  els.feedbackVerdict.textContent = isCorrect
    ? 'پاسخ صحیح است'
    : `پاسخ نادرست — گزینه ${toFa(q.correctIndex + 1)} صحیح است`;
  els.feedbackVerdict.className = `feedback-verdict ${isCorrect ? 'text-ok' : 'text-err'}`;
  els.feedbackExplanation.textContent = q.explanation;

  const isLast = state.currentIndex >= state.deck.length - 1;
  els.btnNext.textContent = isLast ? 'مشاهده کارنامه آزمون' : 'ادامه رانندگی';
  els.qFeedback.classList.remove('hidden');
}

function continueDriving() {
  if (state.phase !== 'feedback') return;

  if (state.currentIndex >= state.deck.length - 1) {
    showResults();
    return;
  }

  state.phase = 'driving';
  els.quizDock.classList.add('hidden');
  els.drivingBar.classList.remove('hidden');
  els.drivingStatusText.textContent = `در حال رانندگی به سمت سوال ${toFa(state.currentIndex + 2)} از ${toFa(state.deck.length)}...`;
  world.resumeAfterAnswer();
}

function showResults() {
  state.phase = 'results';
  world.showResultsMode();

  const total = state.deck.length;
  const passThreshold = state.mode === 'official' ? 27 : Math.ceil(total * 0.9);
  const passed = state.correctCount >= passThreshold;
  const percent = Math.round((state.correctCount / total) * 100);

  if (passed) sfx.playPass();
  saveLastHistory(state.correctCount, total, passed);

  els.hudTop.classList.add('hidden');
  els.drivingBar.classList.add('hidden');
  els.quizDock.classList.add('hidden');
  els.resultsOverlay.classList.remove('hidden');

  els.resVerdictTag.textContent = passed ? 'وضعیت نهایی: قبول' : 'وضعیت نهایی: مردود';
  els.resVerdictTag.className = `res-verdict ${passed ? 'text-ok' : 'text-err'}`;
  els.resTitle.textContent = passed
    ? 'تبریک! در آزمون آیین‌نامه قبول شدید'
    : 'نیاز به تمرین بیشتر دارید';
  els.resSubtitle.textContent = passed
    ? `شما با کسب ${toFa(state.correctCount)} پاسخ صحیح از ${toFa(total)} سوال، حد نصاب قبولی (${toFa(passThreshold)}) را به دست آوردید.`
    : `برای قبولی در این آزمون حداقل به ${toFa(passThreshold)} پاسخ صحیح نیاز بود. اشتباهات خود را در زیر مرور کنید و آزمون تصادفی جدیدی بدهید.`;

  els.resScore.textContent = `${toFa(state.correctCount)} / ${toFa(total)}`;
  els.resCorrect.textContent = toFa(state.correctCount);
  els.resWrong.textContent = toFa(state.wrongCount);
  els.resPercent.textContent = `${toFa(percent)}٪`;

  els.reviewList.innerHTML = '';
  if (state.mistakes.length === 0) {
    els.reviewHeading.textContent = 'عملکرد بدون خطا';
    const emptyMsg = document.createElement('div');
    emptyMsg.className = 'review-item';
    emptyMsg.textContent = 'آفرین! به تمام سوالات این آزمون پاسخ صحیح دادید.';
    els.reviewList.appendChild(emptyMsg);
  } else {
    els.reviewHeading.textContent = `مرور اشتباهات (${toFa(state.mistakes.length)} مورد)`;
    state.mistakes.forEach((m, i) => {
      const item = document.createElement('div');
      item.className = 'review-item';

      const qEl = document.createElement('div');
      qEl.className = 'review-q';
      qEl.textContent = `${toFa(i + 1)}. ${m.question}`;

      const ansEl = document.createElement('div');
      ansEl.className = 'review-answers';
      ansEl.innerHTML = `
        <span class="text-err">انتخاب شما: ${m.chosen}</span>
        <span class="text-ok">پاسخ صحیح: ${m.correct}</span>
      `;

      const expEl = document.createElement('div');
      expEl.className = 'review-exp';
      expEl.textContent = m.explanation;

      item.append(qEl, ansEl, expEl);
      els.reviewList.appendChild(item);
    });
  }
}

function returnToMenu() {
  state.phase = 'menu';
  world.showMenuMode();
  els.hudTop.classList.add('hidden');
  els.drivingBar.classList.add('hidden');
  els.quizDock.classList.add('hidden');
  els.resultsOverlay.classList.add('hidden');
  els.menuOverlay.classList.remove('hidden');
}

function toggleMute() {
  state.muted = !state.muted;
  sfx.setMuted(state.muted);
  els.iconSound.textContent = state.muted ? '🔇' : '🔊';
}

// رویدادهای دکمه‌ها
els.btnStartOfficial.addEventListener('click', () => startExam('official'));
els.btnStartPractice.addEventListener('click', () => startExam('practice'));
els.btnNext.addEventListener('click', continueDriving);
els.btnToggleCam.addEventListener('click', () => world.toggleCameraAngle());
els.btnMute.addEventListener('click', toggleMute);
els.btnMenu.addEventListener('click', returnToMenu);
els.btnBackMenu.addEventListener('click', returnToMenu);
els.btnRetry.addEventListener('click', () => startExam(state.mode));

// کنترل‌های لمسی و ماوس برای رانندگی
function bindHoldControl(el, onDown, onUp) {
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    onDown();
  });
  const end = () => onUp();
  el.addEventListener('pointerup', end);
  el.addEventListener('pointerleave', end);
  el.addEventListener('pointercancel', end);
}

bindHoldControl(
  els.btnBoost,
  () => world.setBoost(true),
  () => world.setBoost(false),
);
bindHoldControl(
  els.btnSteerLeft,
  () => world.setSteer(1),
  () => world.setSteer(0),
);
bindHoldControl(
  els.btnSteerRight,
  () => world.setSteer(-1),
  () => world.setSteer(0),
);

// میانبرهای صفحه‌کلید
window.addEventListener('keydown', (e) => {
  if (e.key === 'm' || e.key === 'M') {
    toggleMute();
    return;
  }

  if (state.phase === 'driving') {
    if (e.code === 'Space' || e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
      e.preventDefault();
      world.setBoost(true);
    } else if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
      world.setSteer(1);
    } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
      world.setSteer(-1);
    }
  } else if (state.phase === 'question') {
    const keyMap = { '1': 0, '2': 1, '3': 2, '4': 3, '۱': 0, '۲': 1, '۳': 2, '۴': 3 };
    if (e.key in keyMap) {
      handleAnswer(keyMap[e.key]);
    }
  } else if (state.phase === 'feedback') {
    if (e.key === 'Enter' || e.code === 'Space') {
      e.preventDefault();
      continueDriving();
    }
  }
});

window.addEventListener('keyup', (e) => {
  if (e.code === 'Space' || e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
    world.setBoost(false);
  } else if (
    e.key === 'ArrowLeft' ||
    e.key === 'a' ||
    e.key === 'A' ||
    e.key === 'ArrowRight' ||
    e.key === 'd' ||
    e.key === 'D'
  ) {
    world.setSteer(0);
  }
});

loadLastHistory();
