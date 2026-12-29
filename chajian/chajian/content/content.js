// content/content.js
if (!window.hasRun) {
  window.hasRun = true;

  const SERVER_UPLOAD_URL = "http://127.0.0.1:3000/api/bloom/upload";
  const DEBOUNCE_MS = 800;
  const CHUNK_SIZE = 1200; // 每批 token 数量，按 k 调整：k 越大可以越小

  // ====== 防抖 ======
  function debounce(fn, delay) {
    let t = null;
    return (...args) => {
      clearTimeout(t);
      t = setTimeout(() => fn(...args), delay);
    };
  }

  // ====== HMAC：CryptoJS ======
  function hmacHex_SHA256(key, message) {
    const h = CryptoJS.HmacSHA256(message, key);
    return h.toString(CryptoJS.enc.Hex);
  }

  function computeMatrix(tokens, keys) {
    console.log(tokens)
    const matrix = new Array(tokens.length);
    for (let i = 0; i < tokens.length; i++) {
      const row = new Array(keys.length);
      for (let j = 0; j < keys.length; j++) {
        row[j] = hmacHex_SHA256(keys[j], tokens[i]);
      }
      matrix[i] = row;
    }
    console.log(matrix)
    return matrix;
  }

  async function uploadInChunks(tokens, keys) {
    const total = tokens.length;

    for (let offset = 0; offset < total; offset += CHUNK_SIZE) {
      const slice = tokens.slice(offset, offset + CHUNK_SIZE);
      const matrix = computeMatrix(slice, keys);

      const payload = {
        k: keys.length,
        n: slice.length,
        offset,
        total,
        matrix
      };

      const r = await fetch(SERVER_UPLOAD_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });

      if (!r.ok) {
        // 413 时尤其常见：提示你进一步调小 CHUNK_SIZE 或 server limit
        throw new Error("upload failed, status=" + r.status);
      }
    }
  }

  // ====== 主处理：抓文本 -> tokenizer -> HMAC -> 分批上传 ======
  async function processOnce() {
    const { started, stringList, bloomTokenLimit } = await chrome.storage.local.get(["started", "stringList", "bloomTokenLimit"]);
    if (!started) return;

    const keys = Array.isArray(stringList) ? stringList : [];
    if (keys.length === 0) return;

    const text = document.body?.innerText || "";

    // 调用 tokenizer（拆出去了）
    const tokens = window.Tokenizer.tokenizeMixed(text, {
      includeSearchBox: true,
      maxTokens: 10000,       // 你可以在这里调控 token 上限
      englishBigrams: true,
      chineseBigram: true,
      chineseTrigram: true
    });

    if (tokens.length === 0) return;

    const tokenLimit = bloomTokenLimit || 0;
    const limitedTokens = tokenLimit > 0 ? tokens.slice(0, tokenLimit) : tokens;

    try {
      await uploadInChunks(limitedTokens, keys);
    } catch (e) {
      // 建议只在调试期开 log，避免太吵
      // console.error("process/upload error:", e);
    }
  }

  // ====== 可启停监听框架 ======
  let observer = null;
  let inputHandler = null;
  let isRunning = false;

  const originalPushState = history.pushState;
  const originalReplaceState = history.replaceState;

  const scheduled = debounce(() => { processOnce(); }, DEBOUNCE_MS);

  function setRunning(shouldRun) {
    if (shouldRun && !isRunning) {
      isRunning = true;

      // 初次跑
      scheduled();

      // DOM 变化
      observer = new MutationObserver(scheduled);
      if (document.body) {
        observer.observe(document.body, { childList: true, subtree: true, characterData: true });
      }

      // input 变化
      inputHandler = () => scheduled();
      document.addEventListener("input", inputHandler, true);

      // SPA 路由变化
      history.pushState = function (...args) {
        originalPushState.apply(this, args);
        scheduled();
      };
      history.replaceState = function (...args) {
        originalReplaceState.apply(this, args);
        scheduled();
      };
      window.addEventListener("popstate", scheduled);
    }

    if (!shouldRun && isRunning) {
      isRunning = false;

      if (observer) {
        observer.disconnect();
        observer = null;
      }
      if (inputHandler) {
        document.removeEventListener("input", inputHandler, true);
        inputHandler = null;
      }

      history.pushState = originalPushState;
      history.replaceState = originalReplaceState;
      window.removeEventListener("popstate", scheduled);
    }
  }

  // 启动时按 storage 决定
  chrome.storage.local.get(["started"], (result) => {
    setRunning(!!result.started);
  });

  // popup 点“启动/停止”时即时生效
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.started) {
      setRunning(!!changes.started.newValue);
    }
    // keys 更新时（初始化/换 key），如果正在跑也可以触发一次立即生效
    if (area === "local" && changes.stringList) {
      chrome.storage.local.get(["started"], (r) => {
        if (r.started) scheduled();
      });
    }
  });
}