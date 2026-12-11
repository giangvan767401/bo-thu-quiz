// Điều hướng giữa 4 màn hình và điều khiển toàn bộ luồng chơi quiz.
document.addEventListener("DOMContentLoaded", () => {
  const QUESTION_TIME_MS = 15000;
  const NEXT_DELAY_MS = 2000;

  const screens = {
    home: document.getElementById("screen-home"),
    play: document.getElementById("screen-play"),
    flashcard: document.getElementById("screen-flashcard"),
    result: document.getElementById("screen-result"),
    history: document.getElementById("screen-history"),
    list: document.getElementById("screen-list")
  };
  const appShell = document.querySelector(".app-shell");

  const elScore = document.getElementById("play-score");
  const elStreak = document.getElementById("play-streak");
  const elProgress = document.getElementById("play-progress");
  const elQuestionText = document.getElementById("question-hanzi");
  const elPrompt = document.getElementById("question-prompt");
  const elFeedback = document.getElementById("question-feedback");
  const elNextBtn = document.getElementById("btn-next-question");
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
    nextTimerId: null,
    audioCtx: null,
    fcCards: [],
    fcWeights: {},
    fcCurrent: null,
    fcCount: 0,
    listStrokeFilter: "all",
    listHideMeaning: false,
    listOnlyCustom: false,
    listSearchQuery: "",
    modalRadical: null,
    pendingImportData: null,
    activeExam: null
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
    if (appShell) {
      appShell.classList.toggle("is-wide", name === "list");
    }
    if (name === "home") {
      renderMyExams();
    }
  }

  function stopTimers() {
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
    if (elNextBtn) elNextBtn.hidden = true;

    answerButtons.forEach((btn, idx) => {
      const opt = q.options[idx];
      btn.classList.remove("is-correct", "is-wrong");
      btn.disabled = !opt;
      const textEl = btn.querySelector(".answer-text");
      if (textEl) textEl.textContent = opt ? opt.text : "";
    });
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
      earned = 1000;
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

    if (elNextBtn) {
      elNextBtn.textContent =
        state.currentIndex + 1 < state.questions.length ? "Câu tiếp theo →" : "Xem kết quả";
      elNextBtn.hidden = false;
    }
  }

  elNextBtn?.addEventListener("click", () => {
    state.currentIndex += 1;
    if (state.currentIndex < state.questions.length) {
      renderQuestion();
    } else {
      finishGame();
    }
  });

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

    const elExamName = document.getElementById("result-exam-name");
    const elExamCompare = document.getElementById("result-exam-compare");
    const elNewRecord = document.getElementById("result-new-record");
    const elReplayBtn = document.getElementById("btn-replay");

    if (state.activeExam) {
      const wrongIds = state.wrongRadicals.map((r) => r.id);
      Storage.addAttempt(state.activeExam.id, {
        date: new Date().toISOString(),
        total: state.questions.length,
        correct: state.correctCount,
        score: state.score,
        wrongIds,
        retryWrong: state.activeExam.onlyWrong
      });

      elExamName.textContent = state.activeExam.name;
      elExamName.hidden = false;
      elReplayBtn.textContent = "Làm lại bộ đề";

      const prev = state.activeExam.prevAttempt;
      if (prev) {
        const diff = state.correctCount - prev.correct;
        const diffStr = diff > 0 ? ` (+${diff})` : diff < 0 ? ` (${diff})` : " (0)";
        elExamCompare.textContent = `Lần trước ${prev.correct}/${prev.total} → lần này ${state.correctCount}/${state.questions.length}${diffStr}`;
        elExamCompare.hidden = false;
      } else {
        elExamCompare.hidden = true;
      }

      elNewRecord.hidden = !(
        state.activeExam.prevBestScore !== null && state.score > state.activeExam.prevBestScore
      );
    } else {
      elExamName.hidden = true;
      elExamCompare.hidden = true;
      elNewRecord.hidden = true;
      elReplayBtn.textContent = "Chơi lại";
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
    const fcNoteEl = document.getElementById("fc-note");
    if (fcNoteEl) {
      fcNoteEl.textContent = card.note ? `Ghi chú: ${card.note}` : "";
      fcNoteEl.hidden = !card.note;
    }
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

  async function startExam(examId, { onlyWrong = false } = {}) {
    const exam = Storage.getExam(examId);
    if (!exam) return;

    const attempts = Array.isArray(exam.attempts) ? exam.attempts : [];
    const prevAttempt = attempts.length > 0 ? attempts[attempts.length - 1] : null;
    const prevBestScore =
      attempts.length > 0 ? Math.max(...attempts.map((a) => Number(a.score) || 0)) : null;

    const targetIds = onlyWrong && prevAttempt ? prevAttempt.wrongIds : exam.ids;
    if (!Array.isArray(targetIds) || targetIds.length === 0) {
      setHomeStatus("error", "Không có câu hỏi nào trong bộ đề này.");
      return;
    }

    setHomeStatus("loading", "Đang tải bộ đề...");
    try {
      const questions = await Quiz.generateQuestions({
        type: state.selectedType,
        ids: targetIds,
        examId: exam.id,
        onlyWrong
      });
      if (questions.length === 0) {
        setHomeStatus(
          "error",
          "Không còn câu hỏi hợp lệ trong bộ đề (các bộ được chọn chưa có nghĩa)."
        );
        return;
      }
      setHomeStatus("", "");
      state.activeExam = {
        id: exam.id,
        name: exam.name,
        onlyWrong,
        prevAttempt,
        prevBestScore
      };
      state.questions = questions;
      state.currentIndex = 0;
      state.score = 0;
      state.streak = 0;
      state.correctCount = 0;
      state.wrongRadicals = [];

      updateTopbar();
      showScreen("play");
      renderQuestion();
      elPrompt.textContent = `Bài kiểm tra có ${questions.length} câu · ${questions[0].prompt}`;
    } catch {
      setHomeStatus("error", "Không thể tải dữ liệu bộ đề. Vui lòng thử lại.");
    }
  }

  async function startGame(customRadicals = null) {
    state.activeExam = null;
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

  // --- Màn hình Danh sách bộ thủ ---
  const elListContainer = document.getElementById("list-container");
  const elListFilters = document.getElementById("list-stroke-filters");
  const elListSearch = document.getElementById("list-search");
  const elToggleHideBtn = document.getElementById("btn-toggle-hide-meaning");
  const elFilterCustomBtn = document.getElementById("btn-filter-custom");
  const elSelectAllBtn = document.getElementById("btn-select-all");
  let lastFilteredRadicals = [];
  const elModal = document.getElementById("radical-modal");
  const elModalView = document.getElementById("modal-view");
  const elModalEdit = document.getElementById("modal-edit");
  const elEditMeaning = document.getElementById("edit-meaning");
  const elEditNote = document.getElementById("edit-note");
  const elEditMeaningErr = document.getElementById("edit-meaning-error");
  const elEditStorageErr = document.getElementById("edit-storage-error");
  const elResetConfirm = document.getElementById("edit-reset-confirm");
  const elModalToast = document.getElementById("modal-toast");
  let toastTimerId = null;

  // Chuẩn hóa chuỗi để tìm kiếm không phân biệt hoa thường và dấu tiếng Việt
  function normalizeText(str) {
    return (str || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/đ/g, "d");
  }

  function updateCharCounters() {
    document.getElementById("edit-meaning-count").textContent = `${elEditMeaning.value.length} / 200`;
    document.getElementById("edit-note-count").textContent = `${elEditNote.value.length} / 500`;
  }

  function showModalToast(msg) {
    if (!elModalToast) return;
    elModalToast.textContent = msg;
    elModalToast.hidden = false;
    clearTimeout(toastTimerId);
    toastTimerId = setTimeout(() => {
      elModalToast.hidden = true;
    }, 2000);
  }

  function openRadicalModal(r) {
    const merged = Storage.getRadical(r) || r;
    state.modalRadical = merged;

    elModalView.hidden = false;
    elModalEdit.hidden = true;
    elResetConfirm.hidden = true;
    elEditMeaningErr.hidden = true;
    elEditStorageErr.hidden = true;

    document.getElementById("modal-custom-badge").hidden = !merged.isCustom;
    document.getElementById("modal-char").textContent = merged.char;
    document.getElementById("modal-variant").textContent = merged.variant
      ? `Biến thể: ${merged.variant}`
      : "";
    document.getElementById("modal-title").textContent = merged.hanViet;
    document.getElementById("modal-meta").textContent = `Bộ số ${merged.id} · ${merged.strokes} nét`;
    document.getElementById("modal-meaning").textContent = merged.meaning || "Chưa có nghĩa";
    document.getElementById("modal-note").textContent = merged.note
      ? `Ghi chú: ${merged.note}`
      : "";
    elModal.hidden = false;
  }

  function openEditMode() {
    const r = state.modalRadical;
    if (!r) return;
    elModalView.hidden = true;
    elModalEdit.hidden = false;
    elResetConfirm.hidden = true;
    elEditMeaningErr.hidden = true;
    elEditStorageErr.hidden = true;

    document.getElementById("edit-title").textContent = `Sửa bộ ${r.char} (${r.hanViet})`;
    elEditMeaning.value = r.meaning || "";
    elEditNote.value = r.note || "";
    const origMeaning = r.isCustom ? r.originalMeaning : r.meaning;
    document.getElementById("edit-original-meaning").textContent = origMeaning
      ? `Nghĩa gốc: ${origMeaning}`
      : "Nghĩa gốc: (chưa có nghĩa)";
    document.getElementById("btn-edit-reset").hidden = !r.isCustom;
    updateCharCounters();
    elEditMeaning.focus();
  }

  function closeRadicalModal() {
    if (elModal) elModal.hidden = true;
    state.modalRadical = null;
  }

  function renderStrokeFilters(radicals) {
    if (!elListFilters) return;
    const strokes = [...new Set(radicals.map((r) => r.strokes))].sort((a, b) => a - b);
    elListFilters.innerHTML = "";

    const makePill = (label, value) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `filter-pill${state.listStrokeFilter === value ? " active" : ""}`;
      btn.textContent = label;
      btn.addEventListener("click", () => {
        state.listStrokeFilter = value;
        renderStrokeFilters(radicals);
        renderRadicalList(radicals);
      });
      return btn;
    };

    elListFilters.appendChild(makePill("Tất cả", "all"));
    strokes.forEach((s) => elListFilters.appendChild(makePill(`${s} nét`, String(s))));
  }

  function renderRadicalList(radicals) {
    if (!elListContainer) return;
    const learnedIds = new Set(Storage.getLearnedIds());
    const selectedIds = new Set(Storage.getSelectedIds().map(Number));
    const q = normalizeText(state.listSearchQuery.trim());

    const filtered = radicals.filter((r) => {
      if (state.listOnlyCustom && !r.isCustom) {
        return false;
      }
      if (state.listStrokeFilter !== "all" && String(r.strokes) !== state.listStrokeFilter) {
        return false;
      }
      if (!q) return true;
      return (
        r.char.includes(state.listSearchQuery.trim()) ||
        normalizeText(r.hanViet).includes(q) ||
        normalizeText(r.meaning).includes(q) ||
        normalizeText(r.note).includes(q)
      );
    });

    lastFilteredRadicals = filtered;
    const allVisibleSelected =
      filtered.length > 0 && filtered.every((r) => selectedIds.has(r.id));
    if (elSelectAllBtn) {
      elSelectAllBtn.classList.toggle("active", allVisibleSelected);
      elSelectAllBtn.textContent = allVisibleSelected ? "Bỏ chọn tất cả" : "Chọn tất cả";
    }

    elListContainer.innerHTML = "";
    if (filtered.length === 0) {
      elListContainer.innerHTML = '<div class="list-empty">Không tìm thấy kết quả</div>';
      return;
    }

    // Nhóm theo số nét
    const groups = new Map();
    filtered.forEach((r) => {
      if (!groups.has(r.strokes)) groups.set(r.strokes, []);
      groups.get(r.strokes).push(r);
    });

    [...groups.keys()].sort((a, b) => a - b).forEach((strokeCount) => {
      const items = groups.get(strokeCount);
      const section = document.createElement("div");

      const header = document.createElement("div");
      header.className = "stroke-group-title";

      const headerLabel = document.createElement("span");
      headerLabel.textContent = `${strokeCount} nét (${items.length})`;
      header.appendChild(headerLabel);

      const allGroupSelected = items.every((r) => selectedIds.has(r.id));
      const groupTickBtn = document.createElement("button");
      groupTickBtn.type = "button";
      groupTickBtn.className = `group-tick-btn${allGroupSelected ? " is-checked" : ""}`;
      groupTickBtn.textContent = allGroupSelected ? "✓ Đã chọn nhóm" : "Chọn nhóm";
      groupTickBtn.setAttribute("aria-label", `Chọn tất cả bộ ${strokeCount} nét`);
      groupTickBtn.addEventListener("click", () => {
        const curSet = new Set(Storage.getSelectedIds().map(Number));
        if (allGroupSelected) {
          items.forEach((r) => curSet.delete(r.id));
        } else {
          items.forEach((r) => curSet.add(r.id));
        }
        Storage.saveSelectedIds([...curSet]);
        updateSelectionBar();
        renderRadicalList(radicals);
      });
      header.appendChild(groupTickBtn);
      section.appendChild(header);

      const grid = document.createElement("div");
      grid.className = "radical-grid";

      items.forEach((r) => {
        const card = document.createElement("div");
        card.setAttribute("role", "button");
        card.tabIndex = 0;
        const isLearned = learnedIds.has(r.id);
        const isSelected = selectedIds.has(r.id);
        card.className = `radical-card${isLearned ? " is-learned" : ""}${
          isSelected ? " is-selected" : ""
        }${state.listHideMeaning ? " is-hidden" : ""}`;

        // Tạo phần tử bằng textContent để tránh XSS với dữ liệu người dùng nhập
        const topEl = document.createElement("div");
        topEl.className = "radical-card-top";
        const idSpan = document.createElement("span");
        idSpan.textContent = `#${r.id}`;
        topEl.appendChild(idSpan);

        const tickBtn = document.createElement("button");
        tickBtn.type = "button";
        tickBtn.className = `card-tick${isSelected ? " is-checked" : ""}`;
        tickBtn.textContent = isSelected ? "✓" : "";
        tickBtn.setAttribute("aria-label", `Chọn bộ ${r.hanViet}`);
        tickBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          const next = Storage.toggleSelectedId(r.id);
          const checked = next.includes(r.id);
          tickBtn.classList.toggle("is-checked", checked);
          tickBtn.textContent = checked ? "✓" : "";
          card.classList.toggle("is-selected", checked);
          updateSelectionBar();
        });
        topEl.appendChild(tickBtn);

        const charEl = document.createElement("div");
        charEl.className = "radical-card-char";
        charEl.textContent = r.char;

        const hvEl = document.createElement("div");
        hvEl.className = "radical-card-hanviet";
        hvEl.textContent = r.hanViet;

        const meaningEl = document.createElement("div");
        meaningEl.className = `radical-card-meaning${r.meaning ? "" : " is-empty"}`;
        meaningEl.textContent = r.meaning || "chưa có nghĩa";

        card.append(topEl, charEl, hvEl, meaningEl);
        card.addEventListener("click", () => {
          if (card.classList.contains("is-hidden")) {
            card.classList.remove("is-hidden");
            return;
          }
          openRadicalModal(r);
        });
        grid.appendChild(card);
      });

      section.appendChild(grid);
      elListContainer.appendChild(section);
    });
  }

  async function openListScreen() {
    setHomeStatus("loading", "Đang tải dữ liệu bộ thủ...");
    try {
      const radicals = await Quiz.loadRadicals();
      setHomeStatus("", "");
      renderStrokeFilters(radicals);
      renderRadicalList(radicals);
      showScreen("list");
    } catch {
      setHomeStatus("error", "Không thể tải dữ liệu bộ thủ. Vui lòng thử lại.");
    }
  }

  document.getElementById("btn-list")?.addEventListener("click", openListScreen);
  document.getElementById("btn-list-back")?.addEventListener("click", () => showScreen("home"));
  elListSearch?.addEventListener("input", async (e) => {
    state.listSearchQuery = e.target.value;
    const radicals = await Quiz.loadRadicals();
    renderRadicalList(radicals);
  });
  elToggleHideBtn?.addEventListener("click", async () => {
    state.listHideMeaning = !state.listHideMeaning;
    elToggleHideBtn.classList.toggle("is-active", state.listHideMeaning);
    elToggleHideBtn.textContent = state.listHideMeaning ? "Hiện nghĩa" : "Ẩn nghĩa";
    const radicals = await Quiz.loadRadicals();
    renderRadicalList(radicals);
  });
  elFilterCustomBtn?.addEventListener("click", async () => {
    state.listOnlyCustom = !state.listOnlyCustom;
    elFilterCustomBtn.classList.toggle("active", state.listOnlyCustom);
    const radicals = await Quiz.loadRadicals();
    renderRadicalList(radicals);
  });
  elSelectAllBtn?.addEventListener("click", async () => {
    const radicals = await Quiz.loadRadicals();
    const targetList = lastFilteredRadicals.length > 0 ? lastFilteredRadicals : radicals;
    const curSet = new Set(Storage.getSelectedIds().map(Number));
    const allSelected = targetList.length > 0 && targetList.every((r) => curSet.has(r.id));
    if (allSelected) {
      targetList.forEach((r) => curSet.delete(r.id));
    } else {
      targetList.forEach((r) => curSet.add(r.id));
    }
    Storage.saveSelectedIds([...curSet]);
    updateSelectionBar();
    renderRadicalList(radicals);
  });

  // Sự kiện form sửa trong modal
  document.getElementById("btn-modal-edit")?.addEventListener("click", openEditMode);
  document.getElementById("btn-edit-cancel")?.addEventListener("click", () => {
    if (state.modalRadical) openRadicalModal(state.modalRadical);
  });
  elEditMeaning?.addEventListener("input", () => {
    elEditMeaningErr.hidden = true;
    updateCharCounters();
  });
  elEditNote?.addEventListener("input", updateCharCounters);

  elModalEdit?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const meaning = elEditMeaning.value.trim();
    if (!meaning) {
      elEditMeaningErr.textContent = "Vui lòng nhập nghĩa trước khi lưu.";
      elEditMeaningErr.hidden = false;
      elEditMeaning.focus();
      return;
    }
    const res = Storage.saveCustom(state.modalRadical.id, {
      meaning,
      note: elEditNote.value.trim()
    });
    if (!res.ok) {
      elEditStorageErr.textContent = res.error;
      elEditStorageErr.hidden = false;
      return;
    }
    const radicals = await Quiz.loadRadicals();
    renderRadicalList(radicals);
    const updated = radicals.find((r) => r.id === state.modalRadical.id);
    openRadicalModal(updated);
    showModalToast("Đã lưu");
  });

  document.getElementById("btn-edit-reset")?.addEventListener("click", () => {
    elResetConfirm.hidden = false;
  });
  document.getElementById("btn-reset-no")?.addEventListener("click", () => {
    elResetConfirm.hidden = true;
  });
  document.getElementById("btn-reset-yes")?.addEventListener("click", async () => {
    const res = Storage.resetCustom(state.modalRadical.id);
    if (!res.ok) {
      elEditStorageErr.textContent = res.error;
      elEditStorageErr.hidden = false;
      return;
    }
    const radicals = await Quiz.loadRadicals();
    renderRadicalList(radicals);
    const updated = radicals.find((r) => r.id === state.modalRadical.id);
    openRadicalModal(updated);
    showModalToast("Đã khôi phục bản gốc");
  });

  document.getElementById("btn-modal-close")?.addEventListener("click", closeRadicalModal);
  elModal?.addEventListener("click", (e) => {
    if (e.target === elModal) closeRadicalModal();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && elModal && !elModal.hidden) {
      if (!elModalEdit.hidden) {
        openRadicalModal(state.modalRadical);
      } else {
        closeRadicalModal();
      }
    }
  });

  // --- Sao lưu & khôi phục chỉnh sửa (màn Thống kê) ---
  const elBackupStatus = document.getElementById("backup-status");
  const elImportFile = document.getElementById("import-custom-file");
  const elImportModeBox = document.getElementById("import-mode-box");
  const elClearCustomConfirm = document.getElementById("clear-custom-confirm");

  function setBackupStatus(type, msg) {
    if (!elBackupStatus) return;
    elBackupStatus.textContent = msg || "";
    elBackupStatus.className = type ? `status-banner is-${type}` : "status-banner";
  }

  document.getElementById("btn-export-custom")?.addEventListener("click", () => {
    const data = Storage.getAllCustom();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "botu-chinh-sua.json";
    a.click();
    URL.revokeObjectURL(url);
    setBackupStatus("loading", "Đã tải xuống file botu-chinh-sua.json.");
  });

  document.getElementById("btn-import-custom")?.addEventListener("click", () => {
    setBackupStatus("", "");
    elImportFile.value = "";
    elImportFile.click();
  });

  elImportFile?.addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("Cấu trúc file JSON không hợp lệ.");
      }
      const radicals = await Quiz.loadRadicals();
      const validIds = new Set(radicals.map((r) => String(r.id)));
      for (const [id, val] of Object.entries(parsed)) {
        if (!validIds.has(id) || !val || typeof val !== "object") {
          throw new Error(`Dữ liệu không hợp lệ ở bộ thủ #${id}.`);
        }
        if (typeof val.meaning !== "string" || val.meaning.length > 200) {
          throw new Error(`Nghĩa của bộ #${id} không hợp lệ (tối đa 200 ký tự).`);
        }
        if (val.note !== undefined && (typeof val.note !== "string" || val.note.length > 500)) {
          throw new Error(`Ghi chú của bộ #${id} không hợp lệ (tối đa 500 ký tự).`);
        }
      }
      state.pendingImportData = parsed;
      elImportModeBox.hidden = false;
    } catch (err) {
      state.pendingImportData = null;
      elImportModeBox.hidden = true;
      setBackupStatus("error", err.message || "Không thể đọc file JSON.");
    }
  });

  function applyImport(mode) {
    if (!state.pendingImportData) return;
    const res = Storage.mergeCustomData(state.pendingImportData, mode);
    state.pendingImportData = null;
    elImportModeBox.hidden = true;
    if (!res.ok) {
      setBackupStatus("error", res.error);
      return;
    }
    setBackupStatus("loading", "Đã nhập dữ liệu chỉnh sửa thành công.");
  }

  document.getElementById("btn-import-merge")?.addEventListener("click", () => applyImport("merge"));
  document.getElementById("btn-import-overwrite")?.addEventListener("click", () => applyImport("overwrite"));
  document.getElementById("btn-import-cancel")?.addEventListener("click", () => {
    state.pendingImportData = null;
    elImportModeBox.hidden = true;
  });

  document.getElementById("btn-clear-custom")?.addEventListener("click", () => {
    elClearCustomConfirm.hidden = false;
  });
  document.getElementById("btn-clear-custom-no")?.addEventListener("click", () => {
    elClearCustomConfirm.hidden = true;
  });
  document.getElementById("btn-clear-custom-yes")?.addEventListener("click", () => {
    const res = Storage.clearAllCustom();
    elClearCustomConfirm.hidden = true;
    setBackupStatus(res.ok ? "loading" : "error", res.ok ? "Đã xóa mọi chỉnh sửa." : res.error);
  });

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
  document.getElementById("btn-replay")?.addEventListener("click", () => {
    if (state.activeExam) {
      startExam(state.activeExam.id, { onlyWrong: false });
    } else {
      startGame();
    }
  });
  document.getElementById("btn-review-wrong")?.addEventListener("click", () => {
    if (state.wrongRadicals.length > 0) {
      startGame([...state.wrongRadicals]);
    }
  });
  document.getElementById("btn-result-home")?.addEventListener("click", () => showScreen("home"));
  document.getElementById("btn-history-back")?.addEventListener("click", () => showScreen("home"));

  // --- Tick chọn & Lưu thành bộ đề ---
  function updateSelectionBar() {
    const selected = Storage.getSelectedIds();
    const countEl = document.getElementById("selection-count");
    const saveBtn = document.getElementById("btn-save-exam");
    if (countEl) countEl.textContent = `Đã chọn ${selected.length} / 214 bộ`;
    if (saveBtn) saveBtn.disabled = selected.length === 0 || !Storage.isAvailable();
  }

  // --- Bộ đề của tôi (Trang chủ) ---
  async function renderMyExams() {
    const section = document.getElementById("my-exams-section");
    const listEl = document.getElementById("my-exams-list");
    if (!section || !listEl) return;

    if (!Storage.isAvailable()) {
      section.hidden = true;
      return;
    }

    const exams = Storage.getExams();
    if (exams.length === 0) {
      section.hidden = true;
      return;
    }

    section.hidden = false;
    let allRadicals = [];
    try {
      allRadicals = await Quiz.loadRadicals();
    } catch {
      allRadicals = [];
    }
    const charMap = new Map(allRadicals.map((r) => [r.id, r.char]));

    const sorted = [...exams].sort((a, b) => {
      const aLast = a.attempts?.length ? a.attempts[a.attempts.length - 1].date : a.createdAt;
      const bLast = b.attempts?.length ? b.attempts[b.attempts.length - 1].date : b.createdAt;
      return new Date(bLast).getTime() - new Date(aLast).getTime();
    });

    listEl.innerHTML = "";
    sorted.forEach((exam) => {
      const attempts = Array.isArray(exam.attempts) ? exam.attempts : [];
      const latest = attempts.length > 0 ? attempts[attempts.length - 1] : null;
      const bestScore =
        attempts.length > 0 ? Math.max(...attempts.map((a) => Number(a.score) || 0)) : 0;

      const card = document.createElement("div");
      card.className = "exam-card";

      const title = document.createElement("div");
      title.className = "exam-card-title";
      title.textContent = exam.name;

      const meta = document.createElement("div");
      meta.className = "exam-card-meta";
      const lastDateStr = latest
        ? new Date(latest.date).toLocaleDateString("vi-VN")
        : "Chưa làm";
      meta.textContent = `${exam.ids.length} bộ · ${attempts.length} lần làm${
        latest ? ` · Gần nhất: ${latest.correct}/${latest.total} (${lastDateStr}) · Cao nhất: ${bestScore} đ` : ""
      }`;

      const preview = document.createElement("div");
      preview.className = "exam-card-preview";
      preview.textContent = exam.ids
        .slice(0, 8)
        .map((id) => charMap.get(id) || "")
        .join(" ");

      const actions = document.createElement("div");
      actions.className = "exam-card-actions";

      const btnPlay = document.createElement("button");
      btnPlay.type = "button";
      btnPlay.className = "btn btn-primary btn-sm";
      btnPlay.textContent = "Làm bài";
      btnPlay.addEventListener("click", () => startExam(exam.id));
      actions.appendChild(btnPlay);

      if (latest && Array.isArray(latest.wrongIds) && latest.wrongIds.length > 0) {
        const btnRetry = document.createElement("button");
        btnRetry.type = "button";
        btnRetry.className = "btn btn-accent btn-sm";
        btnRetry.textContent = "Làm lại câu sai";
        btnRetry.addEventListener("click", () => startExam(exam.id, { onlyWrong: true }));
        actions.appendChild(btnRetry);
      }

      const btnRename = document.createElement("button");
      btnRename.type = "button";
      btnRename.className = "btn btn-secondary btn-sm";
      btnRename.textContent = "Đổi tên";
      actions.appendChild(btnRename);

      const btnDelete = document.createElement("button");
      btnDelete.type = "button";
      btnDelete.className = "btn btn-wrong btn-sm";
      btnDelete.textContent = "Xóa";
      actions.appendChild(btnDelete);

      const renameBox = document.createElement("div");
      renameBox.className = "exam-rename-box";
      renameBox.hidden = true;
      const renameInput = document.createElement("input");
      renameInput.type = "text";
      renameInput.className = "select-input";
      renameInput.maxLength = 30;
      renameInput.value = exam.name;
      renameInput.setAttribute("aria-label", "Tên bộ đề mới");
      const btnRenameSave = document.createElement("button");
      btnRenameSave.type = "button";
      btnRenameSave.className = "btn btn-primary btn-sm";
      btnRenameSave.textContent = "Lưu";
      const btnRenameCancel = document.createElement("button");
      btnRenameCancel.type = "button";
      btnRenameCancel.className = "btn btn-secondary btn-sm";
      btnRenameCancel.textContent = "Hủy";
      renameBox.append(renameInput, btnRenameSave, btnRenameCancel);

      btnRename.addEventListener("click", () => {
        renameBox.hidden = false;
        renameInput.focus();
      });
      btnRenameCancel.addEventListener("click", () => {
        renameBox.hidden = true;
      });
      btnRenameSave.addEventListener("click", () => {
        const res = Storage.renameExam(exam.id, renameInput.value);
        if (res.ok) renderMyExams();
      });

      const delBox = document.createElement("div");
      delBox.className = "inline-confirm";
      delBox.hidden = true;
      const delText = document.createElement("p");
      delText.className = "inline-confirm-text";
      delText.textContent = `Xóa bộ đề "${exam.name}"?`;
      const delActions = document.createElement("div");
      delActions.className = "inline-confirm-actions";
      const btnDelYes = document.createElement("button");
      btnDelYes.type = "button";
      btnDelYes.className = "btn btn-wrong btn-sm";
      btnDelYes.textContent = "Xác nhận";
      const btnDelNo = document.createElement("button");
      btnDelNo.type = "button";
      btnDelNo.className = "btn btn-secondary btn-sm";
      btnDelNo.textContent = "Không";
      delActions.append(btnDelYes, btnDelNo);
      delBox.append(delText, delActions);

      btnDelete.addEventListener("click", () => {
        delBox.hidden = false;
      });
      btnDelNo.addEventListener("click", () => {
        delBox.hidden = true;
      });
      btnDelYes.addEventListener("click", () => {
        Storage.deleteExam(exam.id);
        renderMyExams();
      });

      card.append(title, meta, preview, actions, renameBox, delBox);
      listEl.appendChild(card);
    });
  }

  // Modal tạo bộ đề
  const elExamModal = document.getElementById("exam-save-modal");
  const elExamNameInput = document.getElementById("exam-name-input");
  const elExamNameErr = document.getElementById("exam-name-error");
  const elExamPreview = document.getElementById("exam-char-preview");
  const elExamDupBox = document.getElementById("exam-dup-box");
  const elExamDupText = document.getElementById("exam-dup-text");
  let duplicateExamId = null;

  function showListToast(msg) {
    const el = document.getElementById("list-toast");
    if (!el) return;
    el.textContent = msg;
    el.hidden = false;
    setTimeout(() => {
      el.hidden = true;
    }, 2000);
  }

  async function openExamSaveModal() {
    const selected = Storage.getSelectedIds();
    if (selected.length === 0) return;

    const exams = Storage.getExams();
    elExamNameInput.value = `Bộ đề ${exams.length + 1}`;
    elExamNameErr.hidden = true;
    elExamDupBox.hidden = true;
    duplicateExamId = null;

    const allRadicals = await Quiz.loadRadicals();
    const map = new Map(allRadicals.map((r) => [r.id, r]));
    elExamPreview.innerHTML = "";
    selected.forEach((id) => {
      const r = map.get(Number(id));
      if (!r) return;
      const tile = document.createElement("span");
      tile.className = "exam-preview-tile";
      tile.textContent = r.char;
      elExamPreview.appendChild(tile);
    });

    elExamModal.hidden = false;
    elExamNameInput.focus();
  }

  function closeExamSaveModal() {
    if (elExamModal) elExamModal.hidden = true;
  }

  async function handleSaveExam({ playNow = false, forceCopy = false } = {}) {
    const name = elExamNameInput.value.trim();
    if (!name) {
      elExamNameErr.textContent = "Vui lòng nhập tên bộ đề.";
      elExamNameErr.hidden = false;
      elExamNameInput.focus();
      return;
    }

    const selected = Storage.getSelectedIds();
    const allRadicals = await Quiz.loadRadicals();

    if (!forceCopy) {
      const selectedKey = [...new Set(selected.map(Number))].sort((a, b) => a - b).join(",");
      const dup = Storage.getExams().find(
        (e) => [...e.ids].sort((a, b) => a - b).join(",") === selectedKey
      );
      if (dup) {
        duplicateExamId = dup.id;
        elExamDupText.textContent = `Bộ đề này đã tồn tại với tên '${dup.name}'`;
        elExamDupBox.hidden = false;
        return;
      }
    }

    const res = Storage.addExam(name, selected, allRadicals);
    if (!res.ok) {
      elExamNameErr.textContent = res.error;
      elExamNameErr.hidden = false;
      return;
    }

    closeExamSaveModal();
    showListToast("Đã lưu bộ đề");
    renderMyExams();
    if (playNow && res.exam) {
      startExam(res.exam.id);
    }
  }

  document.getElementById("btn-save-exam")?.addEventListener("click", openExamSaveModal);
  document.getElementById("btn-exam-modal-close")?.addEventListener("click", closeExamSaveModal);
  document.getElementById("btn-exam-cancel")?.addEventListener("click", closeExamSaveModal);
  document.getElementById("exam-save-form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    handleSaveExam({ playNow: false });
  });
  document.getElementById("btn-exam-save-play")?.addEventListener("click", () => {
    handleSaveExam({ playNow: true });
  });
  document.getElementById("btn-exam-use-old")?.addEventListener("click", () => {
    if (duplicateExamId) {
      closeExamSaveModal();
      startExam(duplicateExamId);
    }
  });
  document.getElementById("btn-exam-force-copy")?.addEventListener("click", () => {
    handleSaveExam({ playNow: false, forceCopy: true });
  });

  // Trợ lý Mèo Vũ Trụ khích lệ khi bấm vào
  const mascotEl = document.getElementById("space-mascot");
  const mascotBubble = document.getElementById("mascot-bubble");
  const mascotQuotes = [
    "Cố lên nào! ✨",
    "Mỗi ngày vài bộ thủ nhé! 🚀",
    "Bạn làm tốt lắm! 🌟",
    "Ghi nhớ thật chắc nha! 🐱",
    "Chạm vào mình để đổi câu! 💫"
  ];
  let mascotIdx = 0;
  mascotEl?.addEventListener("click", () => {
    mascotIdx = (mascotIdx + 1) % mascotQuotes.length;
    if (mascotBubble) mascotBubble.textContent = mascotQuotes[mascotIdx];
  });

  renderMyExams();
  updateSelectionBar();
});
