
document.addEventListener("DOMContentLoaded", async function() {
  const savedTab = await chrome.storage.local.get("currentPopupTab");
  let currentPopupTab = savedTab.currentPopupTab || "bloom";

  function switchPopupTab(tab) {
    currentPopupTab = tab;
    chrome.storage.local.set({ currentPopupTab: tab });
    document.querySelectorAll(".popup-nav-tab").forEach(t => t.classList.toggle("active", t.dataset.tab === tab));
    document.querySelectorAll(".popup-tab").forEach(s => s.classList.toggle("active", s.id === tab + "-tab"));
  }

  document.querySelectorAll(".popup-nav-tab").forEach(tab => {
    tab.onclick = () => switchPopupTab(tab.dataset.tab);
  });

  // ===================== BLOOM UI =====================

  const bloomInitBtn = document.getElementById("bloom-initBtn");
  const bloomStartBtn = document.getElementById("bloom-startBtn");
  const bloomStopBtn = document.getElementById("bloom-stopBtn");
  const bloomStatusBadge = document.getElementById("bloom-statusBadge");
  const bloomKeyDisplay = document.getElementById("bloom-keyDisplay");
  const bloomKValue = document.getElementById("bloom-kValue");
  const bloomTokenLimit = document.getElementById("bloom-tokenLimit");
  const bloomHint = document.getElementById("bloom-hint");

  function setBloomStatusUI(started) {
    bloomStatusBadge.textContent = started ? "正在监听" : "已停止";
    bloomStatusBadge.className = "badge " + (started ? "on" : "off");
  }

  async function refreshBloomUI() {
    const { started, stringList, hmacConfig, bloomTokenLimit: savedLimit } = await chrome.storage.local.get([
      "started",
      "stringList",
      "hmacConfig",
      "bloomTokenLimit"
    ]);

    const keys = (stringList && Array.isArray(stringList)) ? stringList
               : (hmacConfig && Array.isArray(hmacConfig.keys)) ? hmacConfig.keys
               : [];

    const k = keys.length;

    setBloomStatusUI(!!started);
    bloomKValue.textContent = k ? String(k) : "-";
    bloomKeyDisplay.textContent = keys.length ? JSON.stringify(keys, null, 2) : "(暂无)";
    bloomTokenLimit.value = savedLimit || 0;
  }

  function setBloomHint(msg) {
    bloomHint.textContent = msg || "";
  }

  bloomInitBtn.onclick = async () => {
    try {
      const res = await fetch("http://127.0.0.1:3000/api/bloom/init");
      if (!res.ok) throw new Error("HTTP " + res.status);

      const data = await res.json();
      if (!Array.isArray(data.keys)) throw new Error("服务器未返回 keys 数组");

      await chrome.storage.local.set({
        stringList: data.keys,
        hmacConfig: data,
      });

      setBloomHint("初始化成功：已保存 keys（持久化）");
      await refreshBloomUI();
    } catch (e) {
      setBloomHint("初始化失败：" + e.message);
    }
  };

  bloomStartBtn.onclick = async () => {
    const limit = parseInt(bloomTokenLimit.value) || 0;
    await chrome.storage.local.set({ started: true, bloomTokenLimit: limit });
    setBloomHint("已启动监听");
    await refreshBloomUI();
  };

  bloomStopBtn.onclick = async () => {
    await chrome.storage.local.set({ started: false });
    setBloomHint("已停止监听");
    await refreshBloomUI();
  };

  bloomTokenLimit.onchange = async () => {
    const limit = parseInt(bloomTokenLimit.value) || 0;
    await chrome.storage.local.set({ bloomTokenLimit: limit });
  };

  // ===================== HE UI =====================

  const heInitBtn = document.getElementById("he-initBtn");
  const heStartBtn = document.getElementById("he-startBtn");
  const heStopBtn = document.getElementById("he-stopBtn");
  const heStatusBadge = document.getElementById("he-statusBadge");
  const hePkDisplay = document.getElementById("he-pkDisplay");
  const heTokenLimit = document.getElementById("he-tokenLimit");
  const heHint = document.getElementById("he-hint");

  function setHEStatusUI(started) {
    heStatusBadge.textContent = started ? "正在监听" : "已停止";
    heStatusBadge.className = "badge " + (started ? "on" : "off");
  }

  async function refreshHEUI() {
    const { heStarted, hePublicKey, heHmacKeys, heTokenLimit: savedLimit } = await chrome.storage.local.get([
      "heStarted",
      "hePublicKey",
      "heHmacKeys",
      "heTokenLimit"
    ]);

    setHEStatusUI(!!heStarted);
    const pkInfo = hePublicKey ? JSON.stringify(hePublicKey, null, 2) : "(暂无)";
    const hkInfo = heHmacKeys ? "HMAC Keys: " + heHmacKeys.length + " keys" : "";
    hePkDisplay.textContent = pkInfo + (hkInfo ? "\n" + hkInfo : "");
    heTokenLimit.value = savedLimit || 0;
  }

  function setHEHint(msg) {
    heHint.textContent = msg || "";
  }

  heInitBtn.onclick = async () => {
    console.log("[HE Popup] Starting initialization...");
    const totalStart = Date.now();
    try {
      console.log("[HE Popup] Step 1: Calling /api/he/init...");
      setHEHint("正在初始化服务器...");
      const step1Start = Date.now();
      const initRes = await fetch("http://127.0.0.1:3000/api/he/init", { method: "POST" });
      if (!initRes.ok) throw new Error("HTTP " + initRes.status);
      const initData = await initRes.json();
      const step1End = Date.now();
      console.log(`[HE Popup] Step 1 done in ${step1End - step1Start}ms, response:`, initData);

      console.log("[HE Popup] Step 2: Calling /api/he/publicData...");
      setHEHint("正在获取公钥、密钥和规则...");
      const step2Start = Date.now();
      const dataRes = await fetch("http://127.0.0.1:3000/api/he/publicData");
      if (!dataRes.ok) throw new Error("HTTP " + dataRes.status);
      const data = await dataRes.json();
      const step2End = Date.now();
      console.log(`[HE Popup] Step 2 done in ${step2End - step2Start}ms`);
      console.log(`[HE Popup]  - Public key: ${data.public_key ? 'present' : 'missing'}`);
      console.log(`[HE Popup]  - HMAC keys: ${data.hmac_keys ? data.hmac_keys.length : 0} keys`);
      console.log(`[HE Popup]  - Encrypted rules sets: ${data.encrypted_rules ? Object.keys(data.encrypted_rules) : []}`);
      if (data.encrypted_rules) {
        for (const [name, rules] of Object.entries(data.encrypted_rules)) {
          console.log(`[HE Popup]    - ${name}: ${rules.length} encrypted values`);
        }
      }

      console.log("[HE Popup] Step 3: Saving to chrome.storage.local...");
      const step3Start = Date.now();
      await chrome.storage.local.set({
        hePublicKey: data.public_key,
        heHmacKeys: data.hmac_keys,
        heEncryptedRules: data.encrypted_rules
      });
      const step3End = Date.now();
      console.log(`[HE Popup] Step 3 done in ${step3End - step3Start}ms`);

      const totalEnd = Date.now();
      console.log(`[HE Popup] Total initialization time: ${totalEnd - totalStart}ms`);
      setHEHint("初始化成功");
      await refreshHEUI();
    } catch (e) {
      console.error("[HE Popup] Initialization failed:", e);
      setHEHint("初始化失败：" + e.message);
    }
  };

  heStartBtn.onclick = async () => {
    const limit = parseInt(heTokenLimit.value) || 0;
    await chrome.storage.local.set({ heStarted: true, heTokenLimit: limit });
    setHEHint("已启动监听");
    await refreshHEUI();
  };

  heStopBtn.onclick = async () => {
    await chrome.storage.local.set({ heStarted: false });
    setHEHint("已停止监听");
    await refreshHEUI();
  };

  heTokenLimit.onchange = async () => {
    const limit = parseInt(heTokenLimit.value) || 0;
    await chrome.storage.local.set({ heTokenLimit: limit });
  };

  switchPopupTab(currentPopupTab);

  refreshBloomUI();
  refreshHEUI();

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === "local") {
      if (changes.started || changes.stringList || changes.hmacConfig) {
        refreshBloomUI();
      }
      if (changes.heStarted || changes.hePublicKey || changes.heHmacKeys) {
        refreshHEUI();
      }
    }
  });
});
