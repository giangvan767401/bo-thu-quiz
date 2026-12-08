// Điều hướng giữa 4 màn hình và điều khiển toàn bộ luồng chơi quiz.
document.addEventListener("DOMContentLoaded", () => {
  const QUESTION_TIME_MS = 15000;
  const NEXT_DELAY_MS = 2000;

  const screens = {
    home: document.getElementById("screen-home"),
    play: document.getElementById("screen-play"),
    flashcard: document.getElementById("screen-flashcard"),
    result: document.getElementById("screen-result"),
    history: document.getElementById("screen-history")
  };

  const elScore = document.getElementById("play-score");
  const elStreak = document.getElementById("play-streak");
  const elProgress = document.getElementById("play-progress");
  const elTimerBar = document.getElementById("timer-bar");
  const elQuestionText = document.getElementById("question-hanzi");
  const elPrompt = document.getElementById("question-prompt");
  const elFeedback = document.getElementById("question-feedback");
  const elMuteBtn = document.getElementById("btn-mute");
  const answerButtons = Array.from(document.querySelectorAll("#answers-grid .answer-btn"));

  const elResultScore = document.getElementById("result-score");
  const elResultCorrect = document.getElementById("result-correct");
  const elWrongList = document.getElementById("wrong-list");
  const elReviewWrongBtn = document.getElementById("btn-review-wrong");

  const elFlashcard = document.getElementById("flashcard");
  const elFcChar = document.getElementById("fc-char");
  const elFcHanViet = document.getElementById("fc-hanviet");
  const elFcStrokes = document.getElementById("fc-strokes");
  const elFcMeaning = document.getElementById("fc-meaning");
  const elFcCounter = document.getElementById("fc-counter");
  const elHomeStatus = document.getElementById("home-status");
  const elStartBtn = document.getElementById("btn-start");

  const state = {
    activeScreen: "home",
    selectedType: "A",
    questions: [],
    currentIndex: 0,
    score: 0,
    streak: 0,
    correctCount: 0,
    wrongRadicals: [],
    isMuted: false,
    answered: false,
    startTime: 0,
    remainingMs: QUESTION_TIME_MS,
    rafId: null,
    nextTimerId: null,
    audioCtx: null,
    fcCards: [],
    fcWeights: {},
    fcCurrent: null,
    fcCount: 0
  };

  function setHomeStatus(type, message) {
    if (!elHomeStatus) return;
    elHomeStatus.textContent = message || "";
    elHomeStatus.className = type ? `status-banner is-${type}` : "status-banner";
  }

  function showScreen(name) {
    state.activeScreen = name;
    Object.entries(screens).forEach(([key, el]) => {
      if (el) el.classList.toggle("active", key === name);
    });
  }

  function stopTimers() {
    if (state.rafId) {
      cancelAnimationFrame(state.rafId);
      state.rafId = null;
    }
    if (state.nextTimerId) {
      clearTimeout(state.nextTimerId);
      state.nextTimerId = null;
    }
  }

  function playSound(isCorrect) {
    if (state.isMuted) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    if (!state.audioCtx) {
      state.audioCtx = new AudioCtx();
    }
    if (state.audioCtx.state === "suspended") {
      state.audioCtx.resume();
    }

    const ctx = state.audioCtx;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.connect(gain);
    gain.connect(ctx.destination);

    if (isCorrect) {
      osc.type = "sine";
      osc.frequency.setValueAtTime(523.25, now); // C5
      osc.frequency.setValueAtTime(659.25, now + 0.09); // E5
      gain.gain.setValueAtTime(0.18, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      osc.start(now);
      osc.stop(now + 0.28);
    } else {
      osc.type = "triangle";
      osc.frequency.setValueAtTime(240, now);
      osc.frequency.linearRampToValueAtTime(160, now + 0.25);
      gain.gain.setValueAtTime(0.2, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      osc.start(now);
      osc.stop(now + 0.28);
    }
  }

  function updateTopbar() {
    elScore.textContent = state.score;
    elStreak.textContent = state.streak >= 3 ? `🔥 ${state.streak} (x2)` : `🔥 ${state.streak}`;
  }

  function startTimer() {
    state.startTime = performance.now();
    state.remainingMs = QUESTION_TIME_MS;
    elTimerBar.style.width = "100%";

    const tick = (now) => {
      const elapsed = now - state.startTime;
      state.remainingMs = Math.max(0, QUESTION_TIME_MS - elapsed);
      const pct = (state.remainingMs / QUESTION_TIME_MS) * 100;
      elTimerBar.style.width = `${pct}%`;

      if (state.remainingMs <= 0) {
        handleAnswer(-1);
        return;
      }
      state.rafId = requestAnimationFrame(tick);
    };

    state.rafId = requestAnimationFrame(tick);
  }

  function renderQuestion() {
    stopTimers();
    state.answered = false;

    const q = state.questions[state.currentIndex];
    elProgress.textContent = `${state.currentIndex + 1} / ${state.questions.length}`;
    elQuestionText.textContent = q.questionText;
    elQuestionText.classList.toggle("is-text", q.type !== "A");
    elPrompt.textContent = q.prompt;

    elFeedback.textContent = "";
    elFeedback.className = "question-feedback";

    answerButtons.forEach((btn, idx) => {
      const opt = q.options[idx];
      btn.classList.remove("is-correct", "is-wrong");
      btn.disabled = !opt;
      const textEl = btn.querySelector(".answer-text");
      if (textEl) textEl.textContent = opt ? opt.text : "";
    });

    startTimer();
  }

  function handleAnswer(selectedIndex) {
    if (state.answered) return;
    state.answered = true;
    stopTimers();

    const q = state.questions[state.currentIndex];
    const selectedOpt = selectedIndex >= 0 ? q.options[selectedIndex] : null;
    const isCorrect = Boolean(selectedOpt && selectedOpt.isCorrect);

    answerButtons.forEach((btn, idx) => {
      btn.disabled = true;
      const opt = q.options[idx];
      if (opt && opt.isCorrect) {
        btn.classList.add("is-correct");
      } else if (idx === selectedIndex && !isCorrect) {
        btn.classList.add("is-wrong");
      }
    });

    let earned = 0;
    if (isCorrect) {
      state.correctCount += 1;
      state.streak += 1;
      earned = Math.round(1000 * (state.remainingMs / QUESTION_TIME_MS));
      if (state.streak >= 3) {
        earned *= 2;
      }
      state.score += earned;
      Storage.removeWrongId(q.radical.id);
    } else {
      state.streak = 0;
      state.wrongRadicals.push(q.radical);
      Storage.addWrongId(q.radical.id);
    }
    Storage.recordRadicalResult(q.radical.id, isCorrect);

    updateTopbar();
    playSound(isCorrect);

    const r = q.radical;
    const shortMeaning = r.meaning ? ` - ${r.meaning}` : "";
    const statusText = isCorrect
      ? `Chính xác (+${earned} đ)!`
      : selectedIndex === -1
      ? "Hết giờ!"
      : "Chưa đúng!";
    elFeedback.textContent = `${statusText} ${r.char} là ${r.hanViet}${shortMeaning}`;
    elFeedback.className = `question-feedback ${isCorrect ? "is-correct" : "is-wrong"}`;

    state.nextTimerId = setTimeout(() => {
      state.currentIndex += 1;
      if (state.currentIndex < state.questions.length) {
        renderQuestion();
      } else {
        finishGame();
      }
    }, NEXT_DELAY_MS);
  }

  function finishGame() {
    stopTimers();
    if (state.questions.length > 0) {
      Storage.saveResult({
        date: new Date().toISOString(),
        score: state.score,
        correct: state.correctCount,
        total: state.questions.length,
        mode: state.selectedType
      });
    }
    elResultScore.textContent = state.score;
    elResultCorrect.textContent = `${state.correctCount} / ${state.questions.length}`;

    elWrongList.innerHTML = "";
    if (state.wrongRadicals.length === 0) {
      const li = document.createElement("li");
      li.className = "wrong-item";
      li.textContent = "Tuyệt vời! Bạn không sai câu nào.";
      elWrongList.appendChild(li);
      elReviewWrongBtn.disabled = true;
    } else {
      elReviewWrongBtn.disabled = false;
      state.wrongRadicals.forEach((r) => {
        const li = document.createElement("li");
        li.className = "wrong-item";
        li.innerHTML = `
          <span class="wrong-hanzi">${r.char}</span>
          <div class="wrong-info">
            <div class="wrong-hanviet">${r.hanViet} (${r.strokes} nét)</div>
            <div class="wrong-meaning">${r.meaning || "Chưa có nghĩa"}</div>
          </div>
        `;
        elWrongList.appendChild(li);
      });
    }

    showScreen("result");
  }

  function pickNextFlashcard() {
    const cards = state.fcCards;
    if (cards.length === 0) return null;
    if (cards.length === 1) return cards[0];

    const pool = state.fcCurrent ? cards.filter((c) => c.id !== state.fcCurrent.id) : cards;
    const totalWeight = pool.reduce((sum, c) => sum + (state.fcWeights[c.id] || 1), 0);
    let rand = Math.random() * totalWeight;

    for (const card of pool) {
      rand -= state.fcWeights[card.id] || 1;
      if (rand <= 0) return card;
    }
    return pool[pool.length - 1];
  }

  function renderFlashcard() {
    const card = pickNextFlashcard();
    if (!card) return;
    state.fcCurrent = card;
    state.fcCount += 1;

    elFlashcard.classList.remove("is-flipped");
    elFcCounter.textContent = state.fcCount;
    elFcChar.textContent = card.char;
    elFcHanViet.textContent = card.hanViet;
    elFcStrokes.textContent = `${card.strokes} nét`;
    elFcMeaning.textContent = card.meaning || "Chưa có nghĩa";
  }

  async function startFlashcard() {
    setHomeStatus("loading", "Đang tải dữ liệu bộ thủ...");
    if (elStartBtn) elStartBtn.disabled = true;
    try {
      const strokes = document.getElementById("stroke-range").value;
      let cards = await Quiz.loadRadicals();
      if (strokes !== "all") {
        cards = cards.filter((r) => r.strokes === Number(strokes));
      }
      if (cards.length === 0) {
        setHomeStatus("error", "Không có bộ thủ phù hợp với phạm vi đã chọn.");
        return;
      }

      setHomeStatus("", "");
      state.fcCards = cards;
      state.fcWeights = {};
      cards.forEach((c) => {
        state.fcWeights[c.id] = 1;
      });
      state.fcCurrent = null;
      state.fcCount = 0;

      showScreen("flashcard");
      renderFlashcard();
    } catch {
      setHomeStatus("error", "Không thể tải dữ liệu bộ thủ. Vui lòng thử lại.");
    } finally {
      if (elStartBtn) elStartBtn.disabled = false;
    }
  }

  async function startReviewWrong() {
    const wrongIds = Storage.getWrongIds();
    if (wrongIds.length === 0) {
      setHomeStatus("error", "Bạn chưa có câu sai nào được lưu!");
      return;
    }
    setHomeStatus("loading", "Đang tải dữ liệu bộ thủ...");
    if (elStartBtn) elStartBtn.disabled = true;
    try {
      const allRadicals = await Quiz.loadRadicals();
      const wrongRadicals = allRadicals.filter((r) => wrongIds.includes(r.id));
      if (wrongRadicals.length === 0) {
        setHomeStatus("error", "Không tìm thấy dữ liệu các bộ thủ sai.");
        return;
      }
      setHomeStatus("", "");
      await startGame(wrongRadicals);
    } catch {
      setHomeStatus("error", "Không thể tải dữ liệu bộ thủ. Vui lòng thử lại.");
    } finally {
      if (elStartBtn) elStartBtn.disabled = false;
    }
  }

  async function startGame(customRadicals = null) {
    setHomeStatus("loading", "Đang tải dữ liệu bộ thủ...");
    if (elStartBtn) elStartBtn.disabled = true;
    try {
      const count = document.getElementById("question-count").value;
      const strokes = document.getElementById("stroke-range").value;

      let questions;
      if (Array.isArray(customRadicals) && customRadicals.length > 0) {
        const allRadicals = await Quiz.loadRadicals();
        questions = Quiz.shuffle(customRadicals).map((r) =>
          Quiz.buildQuestion(r, state.selectedType === "B" && !Quiz.hasMeaning(r) ? "A" : state.selectedType, allRadicals)
        );
      } else {
        questions = await Quiz.generateQuestions({
          type: state.selectedType,
          count,
          strokes
        });
      }

      if (questions.length === 0) {
        setHomeStatus("error", "Không có bộ thủ phù hợp với phạm vi đã chọn.");
        return;
      }

      setHomeStatus("", "");
      state.questions = questions;
      state.currentIndex = 0;
      state.score = 0;
      state.streak = 0;
      state.correctCount = 0;
      state.wrongRadicals = [];

      updateTopbar();
      showScreen("play");
      renderQuestion();
    } catch {
      setHomeStatus("error", "Không thể tải dữ liệu bộ thủ. Vui lòng thử lại.");
    } finally {
      if (elStartBtn) elStartBtn.disabled = false;
    }
  }

  // Chọn chế độ chơi ở Trang chủ
  const modeButtons = document.querySelectorAll("#mode-options .chip-btn");
  modeButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      modeButtons.forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.selectedType = btn.dataset.type || "A";
    });
  });

  // Chọn đáp án bằng chuột
  answerButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = Number(btn.dataset.index);
      handleAnswer(idx);
    });
  });

  // Phím tắt 1-2-3-4 trên máy tính
  document.addEventListener("keydown", (e) => {
    if (state.activeScreen !== "play" || state.answered) return;
    if (["1", "2", "3", "4"].includes(e.key)) {
      handleAnswer(Number(e.key) - 1);
    }
  });

  // Nút tắt/bật âm thanh
  elMuteBtn?.addEventListener("click", () => {
    state.isMuted = !state.isMuted;
    elMuteBtn.textContent = state.isMuted ? "🔇" : "🔊";
  });

  // Điều hướng các nút
  document.getElementById("btn-start")?.addEventListener("click", () => {
    if (state.selectedType === "flashcard") {
      startFlashcard();
    } else if (state.selectedType === "review-wrong") {
      startReviewWrong();
    } else {
      startGame();
    }
  });

  // Flashcard tương tác (chuột + bàn phím Space/Enter)
  elFlashcard?.addEventListener("click", () => {
    elFlashcard.classList.toggle("is-flipped");
  });
  elFlashcard?.addEventListener("keydown", (e) => {
    if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      elFlashcard.classList.toggle("is-flipped");
    }
  });
  document.getElementById("btn-fc-unlearned")?.addEventListener("click", () => {
    if (state.fcCurrent) {
      const cur = state.fcWeights[state.fcCurrent.id] || 1;
      state.fcWeights[state.fcCurrent.id] = Math.min(10, cur + 3);
      Storage.unmarkLearned(state.fcCurrent.id);
    }
    renderFlashcard();
  });
  document.getElementById("btn-fc-learned")?.addEventListener("click", () => {
    if (state.fcCurrent) {
      const cur = state.fcWeights[state.fcCurrent.id] || 1;
      state.fcWeights[state.fcCurrent.id] = Math.max(1, cur - 1);
      Storage.markLearned(state.fcCurrent.id);
    }
    renderFlashcard();
  });
  document.getElementById("btn-fc-quit")?.addEventListener("click", () => showScreen("home"));
  async function renderHistory() {
    const history = Storage.getHistory();
    const totalGames = history.length;
    const bestScore = Storage.getBestScore();
    const totalCorrect = history.reduce((sum, h) => sum + (Number(h.correct) || 0), 0);
    const totalQuestions = history.reduce((sum, h) => sum + (Number(h.total) || 0), 0);
    const accuracy = totalQuestions > 0 ? Math.round((totalCorrect / totalQuestions) * 100) : 0;

    document.getElementById("stat-total-games").textContent = totalGames;
    document.getElementById("stat-best-score").textContent = bestScore;
    document.getElementById("stat-accuracy").textContent = `${accuracy}%`;

    // Biểu đồ cột CSS (tối đa 8 lượt gần nhất)
    const chartEl = document.getElementById("score-chart");
    chartEl.innerHTML = "";
    const recentForChart = history.slice(0, 8).reverse();
    if (recentForChart.length === 0) {
      chartEl.innerHTML = '<div class="chart-empty">Chưa có dữ liệu lượt chơi</div>';
    } else {
      const maxScore = Math.max(...recentForChart.map((h) => Number(h.score) || 0), 100);
      recentForChart.forEach((item, idx) => {
        const pct = Math.max(5, Math.round(((Number(item.score) || 0) / maxScore) * 100));
        const col = document.createElement("div");
        col.className = "bar-col";
        col.innerHTML = `
          <span class="bar-value">${item.score}</span>
          <div class="bar-fill" style="height: ${pct}%"></div>
          <span class="bar-label">#${idx + 1}</span>
        `;
        chartEl.appendChild(col);
      });
    }

    // Top 5 bộ hay sai nhất
    const tbody = document.getElementById("top-wrong-body");
    tbody.innerHTML = "";
    const radicalStats = Storage.getRadicalStats();
    const allRadicals = await Quiz.loadRadicals();
    const topWrong = allRadicals
      .map((r) => {
        const st = radicalStats[String(r.id)] || { correct: 0, wrong: 0 };
        return { ...r, correct: st.correct, wrong: st.wrong };
      })
      .filter((r) => r.wrong > 0)
      .sort((a, b) => b.wrong - a.wrong)
      .slice(0, 5);

    if (topWrong.length === 0) {
      tbody.innerHTML = '<tr><td colspan="4">Chưa có bộ thủ nào bị sai.</td></tr>';
    } else {
      topWrong.forEach((r) => {
        const tr = document.createElement("tr");
        tr.innerHTML = `
          <td class="table-hanzi">${r.char}</td>
          <td>${r.hanViet}</td>
          <td>${r.correct}</td>
          <td>${r.wrong}</td>
        `;
        tbody.appendChild(tr);
      });
    }

    // Danh sách 20 lượt chơi gần nhất
    const listEl = document.getElementById("history-list");
    listEl.innerHTML = "";
    if (history.length === 0) {
      listEl.innerHTML = '<li class="history-item">Chưa có lượt chơi nào.</li>';
    } else {
      history.forEach((item) => {
        const d = new Date(item.date);
        const dateStr = isNaN(d.getTime())
          ? ""
          : d.toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" });
        const li = document.createElement("li");
        li.className = "history-item";
        li.innerHTML = `
          <div>
            <div class="history-mode">Chế độ ${item.mode || "A"}</div>
            <div class="history-date">${dateStr}</div>
          </div>
          <div class="history-score">${item.score} đ · ${item.correct}/${item.total}</div>
        `;
        listEl.appendChild(li);
      });
    }
  }

  document.getElementById("btn-history")?.addEventListener("click", () => {
    renderHistory();
    showScreen("history");
  });

  document.getElementById("btn-clear-data")?.addEventListener("click", () => {
    if (confirm("Bạn có chắc muốn xóa toàn bộ lịch sử và thống kê?")) {
      Storage.clearAll();
      renderHistory();
    }
  });
  document.getElementById("btn-quit")?.addEventListener("click", () => {
    stopTimers();
    showScreen("home");
  });
  document.getElementById("btn-replay")?.addEventListener("click", () => startGame());
  document.getElementById("btn-review-wrong")?.addEventListener("click", () => {
    if (state.wrongRadicals.length > 0) {
      startGame([...state.wrongRadicals]);
    }
  });
  document.getElementById("btn-result-home")?.addEventListener("click", () => showScreen("home"));
  document.getElementById("btn-history-back")?.addEventListener("click", () => showScreen("home"));
});
