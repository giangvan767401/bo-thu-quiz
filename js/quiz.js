// Đọc data/radicals.json và sinh câu hỏi trắc nghiệm cho 3 dạng A, B, C.
const Quiz = {
  dataUrl: "data/radicals.json",
  radicals: [],

  async loadRadicals() {
    if (this.radicals.length === 0) {
      const res = await fetch(this.dataUrl);
      if (!res.ok) {
        throw new Error(`Không thể tải dữ liệu: ${res.status}`);
      }
      this.radicals = await res.json();
    }
    return this.radicals.map((r) => Storage.getRadical(r));
  },

  truncateOption(text, maxLen = 60) {
    if (typeof text !== "string" || text.length <= maxLen) return text;
    return `${text.slice(0, maxLen - 3).trimEnd()}...`;
  },

  shuffle(list) {
    const arr = [...list];
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  },

  hasMeaning(radical) {
    return typeof radical.meaning === "string" && radical.meaning.trim() !== "";
  },

  isConfusable(target, candidate) {
    if (Array.isArray(target.confusable)) {
      return (
        target.confusable.includes(candidate.id) ||
        target.confusable.includes(candidate.char)
      );
    }
    return Boolean(candidate.confusable && target.confusable);
  },

  pickDistractors(target, pool, getValue, count = 3) {
    const usedValues = new Set([getValue(target)]);
    const candidates = pool.filter((r) => r.id !== target.id);

    const tier1 = this.shuffle(candidates.filter((r) => this.isConfusable(target, r)));
    const tier2 = this.shuffle(
      candidates.filter((r) => !this.isConfusable(target, r) && r.strokes === target.strokes)
    );
    const tier3 = this.shuffle(
      candidates.filter((r) => !this.isConfusable(target, r) && r.strokes !== target.strokes)
    );

    const ordered = [...tier1, ...tier2, ...tier3];
    const distractors = [];

    for (const item of ordered) {
      const val = getValue(item);
      if (!val || usedValues.has(val)) continue;
      usedValues.add(val);
      distractors.push(item);
      if (distractors.length === count) break;
    }

    return distractors;
  },

  formatFullLabel(r) {
    return this.hasMeaning(r) ? `${r.hanViet} - ${r.meaning}` : r.hanViet;
  },

  buildQuestion(target, type, allRadicals) {
    let prompt = "";
    let questionText = "";
    let getOptionText = (r) => r.char;

    if (type === "A") {
      questionText = target.char;
      prompt = "Chọn tên Hán Việt và nghĩa đúng của bộ thủ trên";
      getOptionText = (r) => this.formatFullLabel(r);
    } else {
      questionText = this.formatFullLabel(target);
      prompt = "Chọn chữ Hán đúng với tên và nghĩa trên";
      getOptionText = (r) => r.char;
    }

    const distractors = this.pickDistractors(target, allRadicals, getOptionText, 3);
    const rawOptions = [
      { text: this.truncateOption(getOptionText(target)), isCorrect: true, radicalId: target.id },
      ...distractors.map((d) => ({
        text: this.truncateOption(getOptionText(d)),
        isCorrect: false,
        radicalId: d.id
      }))
    ];

    return {
      radical: target,
      type,
      questionText,
      prompt,
      options: this.shuffle(rawOptions)
    };
  },

  /**
   * Tạo danh sách câu hỏi trắc nghiệm.
   * @param {Object} config
   * @param {"A"|"B"|"C"} [config.type="A"] Dạng câu hỏi
   * @param {10|15|"all"} [config.count=10] Số câu hỏi
   * @param {"all"|number|string} [config.strokes="all"] Lọc theo số nét
   */
  async generateQuestions({ type = "A", count = 10, strokes = "all", ids = null } = {}) {
    const allRadicals = await this.loadRadicals();

    let eligible = allRadicals;
    if (Array.isArray(ids)) {
      const idSet = new Set(ids.map(Number));
      eligible = allRadicals.filter((r) => idSet.has(r.id));
    } else if (strokes !== "all") {
      const strokeNum = Number(strokes);
      eligible = eligible.filter((r) => r.strokes === strokeNum);
    }

    const shuffled = this.shuffle(eligible);
    const limit =
      Array.isArray(ids) || count === "all"
        ? shuffled.length
        : Math.min(Number(count), shuffled.length);

    return shuffled.slice(0, limit).map((target) => this.buildQuestion(target, type, allRadicals));
  }
};
