// content/tokenizer.js
// 提供一个全局对象 Tokenizer，供 content.js 调用
(function () {
  function normalizeText(t) {
    return (t || "")
      .replace(/\u00A0/g, " ")
      .replace(/[ \t]+/g, " ")
      .trim();
  }

  function getSearchBoxValue() {
    // 百度
    const baidu = document.querySelector("#kw");
    if (baidu && typeof baidu.value === "string") return baidu.value.trim();

    // Google
    const google = document.querySelector("input[name='q']");
    if (google && typeof google.value === "string") return google.value.trim();

    return null;
  }

  // 规则：提取英文单词（支持 can't、state-of-the-art 这类）
  function extractEnglishWords(text) {
    const out = [];
    const re = /[A-Za-z]+(?:'[A-Za-z]+)?(?:-[A-Za-z]+)*/g;
    let m;
    while ((m = re.exec(text)) !== null) {
      const w = m[0].toLowerCase();
      // 过滤太短/太长（可调）
      if (w.length >= 2 && w.length <= 30) out.push(w);
    }
    return out;
  }

  // 提取中文连续片段
  function extractChineseRuns(text) {
    const out = [];
    const re = /[\u4e00-\u9fff]+/g;
    let m;
    while ((m = re.exec(text)) !== null) {
      const s = m[0];
      if (s.length >= 2) out.push(s);
    }
    console.log(out)
    return out;
  }

  // 生成 n-gram（字符级）
  function charNgrams(str, n) {
    const out = [];
    if (!str || str.length < n) return out;
    for (let i = 0; i + n <= str.length; i++) out.push(str.slice(i, i + n));
    // console.log(out)
    return out;
  }

  // 生成词 bigram（词级）
  function wordBigrams(words) {
    const out = [];
    for (let i = 0; i + 1 < words.length; i++) {
      out.push(words[i] + " " + words[i + 1]);
    }
    return out;
  }

  // 稳定采样：用一个轻量 hash 决定保留哪些 token（可复现）
  function fnv1a32(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = (h * 0x01000193) >>> 0;
    }
    return h >>> 0;
  }

  function stableDownsample(tokens, maxTokens) {
    if (tokens.length <= maxTokens) return tokens;

    // 依据 hash 排序后取前 maxTokens：稳定、结果可复现
    const scored = tokens.map(t => [fnv1a32(t), t]);
    scored.sort((a, b) => a[0] - b[0]);
    return scored.slice(0, maxTokens).map(x => x[1]);
  }

  /**
   * 生成 token 列表（用于后续 HMAC）
   * @param {string} text - 页面正文文本（document.body.innerText）
   * @param {object} options
   *   - includeSearchBox: boolean（默认 true）
   *   - maxTokens: number（默认 10000）
   *   - englishBigrams: boolean（默认 true）
   *   - chineseBigram: boolean（默认 true）
   *   - chineseTrigram: boolean（默认 true）
   * @returns {string[]} tokens（去重 + 控量）
   */
  function tokenizeMixed(text, options = {}) {
    const {
      includeSearchBox = true,
      maxTokens = 10000,
      englishBigrams = true,
      chineseBigram = true,
      chineseTrigram = true
    } = options;

    let fullText = normalizeText(text);

    if (includeSearchBox) {
      const q = getSearchBoxValue();
      if (q) fullText += "\n" + q;
    }

    const tokenSet = new Set();

    // 英文：词 + 可选词 bigram
    const enWords = extractEnglishWords(fullText);
    for (const w of enWords) tokenSet.add(w);
    if (englishBigrams && enWords.length >= 2) {
      for (const bg of wordBigrams(enWords)) tokenSet.add(bg);
    }

    // 中文：字 bigram/trigram（对语义比纯滑窗更好、数量也可控）
    const zhRuns = extractChineseRuns(fullText);
    for (const run of zhRuns) {
      if (chineseBigram) for (const g of charNgrams(run, 2)) tokenSet.add(g);
      if (chineseTrigram) for (const g of charNgrams(run, 3)) tokenSet.add(g);
    }

    // 最终 tokens：稳定控量
    const tokens = Array.from(tokenSet);
    return stableDownsample(tokens, maxTokens);
  }

  window.Tokenizer = {
    tokenizeMixed
  };
})();