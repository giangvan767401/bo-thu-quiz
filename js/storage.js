// Quản lý lưu trữ lịch sử, điểm cao, thống kê từng bộ thủ và danh sách đã thuộc (localStorage).
const Storage = {
  HISTORY_KEY: "bo_thu_quiz_history",
  WRONG_KEY: "bo_thu_quiz_wrong_ids",
  STATS_KEY: "bo_thu_quiz_radical_stats",
  LEARNED_KEY: "bo_thu_quiz_learned_ids",

  _read(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  },

  _write(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Bỏ qua lỗi quota hoặc private mode
    }
  },

  getHistory() {
    const list = this._read(this.HISTORY_KEY, []);
    return Array.isArray(list) ? list : [];
  },

  saveResult(entry) {
    const history = this.getHistory();
    history.unshift(entry);
    this._write(this.HISTORY_KEY, history.slice(0, 20));
  },

  getBestScore() {
    const history = this.getHistory();
    return history.reduce((max, item) => Math.max(max, Number(item.score) || 0), 0);
  },

  getRadicalStats() {
    const stats = this._read(this.STATS_KEY, {});
    return stats && typeof stats === "object" ? stats : {};
  },

  recordRadicalResult(id, isCorrect) {
    const stats = this.getRadicalStats();
    const key = String(id);
    if (!stats[key]) {
      stats[key] = { correct: 0, wrong: 0 };
    }
    if (isCorrect) {
      stats[key].correct += 1;
    } else {
      stats[key].wrong += 1;
    }
    this._write(this.STATS_KEY, stats);
  },

  getWrongIds() {
    const ids = this._read(this.WRONG_KEY, []);
    return Array.isArray(ids) ? ids : [];
  },

  addWrongId(id) {
    const ids = new Set(this.getWrongIds());
    ids.add(id);
    this._write(this.WRONG_KEY, [...ids]);
  },

  removeWrongId(id) {
    const ids = this.getWrongIds().filter((item) => item !== id);
    this._write(this.WRONG_KEY, ids);
  },

  getLearnedIds() {
    const ids = this._read(this.LEARNED_KEY, []);
    return Array.isArray(ids) ? ids : [];
  },

  markLearned(id) {
    const ids = new Set(this.getLearnedIds());
    ids.add(id);
    this._write(this.LEARNED_KEY, [...ids]);
  },

  unmarkLearned(id) {
    const ids = this.getLearnedIds().filter((item) => item !== id);
    this._write(this.LEARNED_KEY, ids);
  },

  clearAll() {
    try {
      localStorage.removeItem(this.HISTORY_KEY);
      localStorage.removeItem(this.WRONG_KEY);
      localStorage.removeItem(this.STATS_KEY);
      localStorage.removeItem(this.LEARNED_KEY);
    } catch {
      // Bỏ qua nếu localStorage không khả dụng
    }
  }
};
