// Quản lý lưu trữ lịch sử, điểm cao, thống kê từng bộ thủ, danh sách đã thuộc và chỉnh sửa cá nhân (localStorage).
const Storage = {
  HISTORY_KEY: "bo_thu_quiz_history",
  WRONG_KEY: "bo_thu_quiz_wrong_ids",
  STATS_KEY: "bo_thu_quiz_radical_stats",
  LEARNED_KEY: "bo_thu_quiz_learned_ids",
  CUSTOM_KEY: "botu_custom",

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
      return { ok: true };
    } catch {
      return {
        ok: false,
        error: "Không thể lưu vào trình duyệt (localStorage bị tắt hoặc đầy bộ nhớ)."
      };
    }
  },

  getHistory() {
    const list = this._read(this.HISTORY_KEY, []);
    return Array.isArray(list) ? list : [];
  },

  saveResult(entry) {
    const history = this.getHistory();
    history.unshift(entry);
    return this._write(this.HISTORY_KEY, history.slice(0, 20));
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
    return this._write(this.STATS_KEY, stats);
  },

  getWrongIds() {
    const ids = this._read(this.WRONG_KEY, []);
    return Array.isArray(ids) ? ids : [];
  },

  addWrongId(id) {
    const ids = new Set(this.getWrongIds());
    ids.add(id);
    return this._write(this.WRONG_KEY, [...ids]);
  },

  removeWrongId(id) {
    const ids = this.getWrongIds().filter((item) => item !== id);
    return this._write(this.WRONG_KEY, ids);
  },

  getLearnedIds() {
    const ids = this._read(this.LEARNED_KEY, []);
    return Array.isArray(ids) ? ids : [];
  },

  markLearned(id) {
    const ids = new Set(this.getLearnedIds());
    ids.add(id);
    return this._write(this.LEARNED_KEY, [...ids]);
  },

  unmarkLearned(id) {
    const ids = this.getLearnedIds().filter((item) => item !== id);
    return this._write(this.LEARNED_KEY, ids);
  },

  // --- Quản lý nghĩa & ghi chú tự sửa (botu_custom) ---
  getAllCustom() {
    const data = this._read(this.CUSTOM_KEY, {});
    return data && typeof data === "object" && !Array.isArray(data) ? data : {};
  },

  getCustom(id) {
    const all = this.getAllCustom();
    return all[String(id)] || null;
  },

  saveCustom(id, { meaning, note }) {
    const all = this.getAllCustom();
    all[String(id)] = {
      meaning: String(meaning || "").trim().slice(0, 200),
      note: String(note || "").trim().slice(0, 500),
      updatedAt: new Date().toISOString()
    };
    return this._write(this.CUSTOM_KEY, all);
  },

  resetCustom(id) {
    const all = this.getAllCustom();
    delete all[String(id)];
    return this._write(this.CUSTOM_KEY, all);
  },

  clearAllCustom() {
    try {
      localStorage.removeItem(this.CUSTOM_KEY);
      return { ok: true };
    } catch {
      return { ok: false, error: "Không thể xóa dữ liệu chỉnh sửa." };
    }
  },

  // Gộp dữ liệu gốc với bản chỉnh sửa của người dùng (nếu có)
  getRadical(radicalOrId, allRadicals = []) {
    const base =
      typeof radicalOrId === "object" && radicalOrId !== null
        ? radicalOrId
        : allRadicals.find((r) => r.id === Number(radicalOrId));
    if (!base) return null;

    const custom = this.getCustom(base.id);
    if (!custom) {
      return { ...base, isCustom: false };
    }
    return {
      ...base,
      meaning: custom.meaning !== undefined ? custom.meaning : base.meaning,
      note: custom.note !== undefined ? custom.note : base.note,
      originalMeaning: base.meaning,
      originalNote: base.note,
      updatedAt: custom.updatedAt,
      isCustom: true
    };
  },

  mergeCustomData(importedObj, mode = "merge") {
    const current = mode === "overwrite" ? {} : this.getAllCustom();
    const next = { ...current };
    Object.entries(importedObj).forEach(([key, val]) => {
      if (mode === "merge" && next[key]) return;
      next[key] = {
        meaning: String(val.meaning || "").trim().slice(0, 200),
        note: String(val.note || "").trim().slice(0, 500),
        updatedAt: val.updatedAt || new Date().toISOString()
      };
    });
    return this._write(this.CUSTOM_KEY, next);
  },

  clearAll() {
    try {
      localStorage.removeItem(this.HISTORY_KEY);
      localStorage.removeItem(this.WRONG_KEY);
      localStorage.removeItem(this.STATS_KEY);
      localStorage.removeItem(this.LEARNED_KEY);
      return { ok: true };
    } catch {
      return { ok: false, error: "Không thể xóa dữ liệu." };
    }
  }
};
