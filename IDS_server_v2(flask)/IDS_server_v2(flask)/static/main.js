
document.addEventListener("DOMContentLoaded", function() {
  let currentTab = localStorage.getItem("currentTab") || "bloom";
  const bloomState = { timer: null };
  const heState = { timer: null };

  function fmtTime(ts) {
    try { return new Date(ts).toLocaleString(); } catch { return String(ts); }
  }

  function buildHitChips(hitSets, hitCounts, showCounts) {
    const frag = document.createDocumentFragment();
    if (!hitSets || hitSets.length === 0) {
      const chip = document.createElement("div");
      chip.className = "chip";
      chip.textContent = "未命中任何词库";
      frag.appendChild(chip);
      return frag;
    }
    for (const name of hitSets) {
      const chip = document.createElement("div");
      chip.className = "chip hit";
      chip.textContent = name;
      if (showCounts && hitCounts && typeof hitCounts[name] === "number") {
        const c = document.createElement("span");
        c.className = "count";
        c.textContent = "(" + hitCounts[name] + ")";
        chip.appendChild(c);
      }
      frag.appendChild(chip);
    }
    return frag;
  }

  function switchTab(tab) {
    currentTab = tab;
    localStorage.setItem("currentTab", tab);
    document.querySelectorAll(".nav-tab").forEach(t => t.classList.toggle("active", t.dataset.tab === tab));
    document.querySelectorAll(".tab-section").forEach(s => s.classList.toggle("active", s.id === tab + "-section"));
    
    if (tab === "bloom") {
      stopHETimer();
      startBloomTimer();
      fetchBloomResults();
    } else {
      stopBloomTimer();
      startHETimer();
      fetchHEResults();
    }
  }

  document.querySelectorAll(".nav-tab").forEach(tab => {
    tab.onclick = () => switchTab(tab.dataset.tab);
  });

  // ===================== BLOOM FILTER UI =====================

  function renderBloomResults(list) {
    console.log("[Bloom Render] Called with list:", list);
    const resultsEl = document.getElementById("bloom-results");
    const statTotal = document.getElementById("bloom-statTotal");
    const statHit = document.getElementById("bloom-statHit");
    const statNoHit = document.getElementById("bloom-statNoHit");
    const onlyHitChk = document.getElementById("bloom-onlyHit");
    const showCountsChk = document.getElementById("bloom-showCounts");

    resultsEl.innerHTML = "";
    const items = list.slice().reverse();
    console.log("[Bloom Render] Items to display (reversed):", items);
    const rawHit = items.filter(r => (Array.isArray(r.hit_sets) ? r.hit_sets.length : 0) > 0).length;
    const rawNo = items.length - rawHit;

    statTotal.textContent = String(items.length);
    statHit.textContent = String(rawHit);
    statNoHit.textContent = String(rawNo);

    console.log("[Bloom Render] Stats - Total:", items.length, "Hit:", rawHit, "NoHit:", rawNo);

    for (const r of items) {
      const hitSets = Array.isArray(r.hit_sets) ? r.hit_sets : [];
      const isHit = hitSets.length > 0;
      if (onlyHitChk.checked && !isHit) continue;

      const div = document.createElement("div");
      div.className = "item " + (isHit ? "hit" : "ok");
      const row1 = document.createElement("div");
      row1.className = "row1";
      const left = document.createElement("div");
      left.className = "time";
      left.textContent = fmtTime(r.ts);
      const right = document.createElement("div");
      right.className = "time";
      const batch = r.batch || {};
      const n = batch.n || "-";
      const k = batch.k || "-";
      const offset = batch.offset || "-";
      const totalTok = batch.total || "-";
      right.textContent = "batch n=" + n + ", k=" + k + ", offset=" + offset + "/" + totalTok;
      row1.appendChild(left);
      row1.appendChild(right);
      div.appendChild(row1);

      const hits = document.createElement("div");
      hits.className = "hits";
      hits.appendChild(buildHitChips(hitSets, r.hit_counts, showCountsChk.checked));
      div.appendChild(hits);
      const foot = document.createElement("div");
      foot.className = "footerline";
      foot.textContent = isHit ? "疑似命中规则库（Bloom 可能存在误报）" : "未发现命中";
      div.appendChild(foot);
      resultsEl.appendChild(div);
    }
  }

  async function fetchBloomResults() {
    const connBadge = document.getElementById("bloom-connBadge");
    try {
      const res = await fetch("/api/bloom/results?limit=20", { cache: "no-store" });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const data = await res.json();
      console.log("[Bloom Results] Received data:", data);
      console.log("[Bloom Results] Data length:", data ? data.length : 0);
      setBloomConn(true, "已连接");
      renderBloomResults(Array.isArray(data) ? data : []);
    } catch (e) {
      console.error("[Bloom Results] Error fetching:", e);
      setBloomConn(false, "连接失败");
    }
  }

  function setBloomConn(ok, msg) {
    const connBadge = document.getElementById("bloom-connBadge");
    connBadge.textContent = msg;
    connBadge.className = "badge " + (ok ? "ok" : "bad");
  }

  function openBloomDrawer() {
    document.getElementById("bloom-configDrawer").classList.remove("hidden");
    document.getElementById("bloom-drawerBackdrop").classList.remove("hidden");
    loadBloomConfigToUI();
    
    setTimeout(() => {
      const content = document.getElementById("bloom-hmacContent");
      const collapsed = localStorage.getItem("bloomHmacCollapsed") === "true";
      if (content && !collapsed) {
        content.style.maxHeight = content.scrollHeight + "px";
      }
    }, 50);
  }

  function closeBloomDrawer() {
    document.getElementById("bloom-configDrawer").classList.add("hidden");
    document.getElementById("bloom-drawerBackdrop").classList.add("hidden");
  }

  function renderSeedSliders(k, seeds) {
    const container = document.getElementById("bloom-seedContainer");
    container.innerHTML = "";
    for (let i = 0; i < k; i++) {
      const seed = (seeds && seeds[i] != null) ? Number(seeds[i]) : (i + 1) * 10;
      const row = document.createElement("div");
      row.className = "seedRow";
      row.innerHTML = '<div class="seedRowHead"><div class="seedName">Hash函数 ' + (i + 1) + ' 的 Seed</div><div class="seedVal mono"><span class="seedValNum">' + seed + '</span></div></div><input type="range" min="1" max="1000" value="' + seed + '" class="seedSlider">';
      const slider = row.querySelector(".seedSlider");
      const valNum = row.querySelector(".seedValNum");
      slider.addEventListener("input", () => { valNum.textContent = slider.value; });
      container.appendChild(row);
    }
  }

  function setupCollapsible() {
    const toggle = document.getElementById("bloom-hmacToggle");
    const content = document.getElementById("bloom-hmacContent");
    const icon = toggle.querySelector(".collapsibleIcon");
    
    if (!toggle || !content || !icon) return;
    
    let collapsed = localStorage.getItem("bloomHmacCollapsed") === "true";
    
    function updateCollapseState() {
      if (collapsed) {
        content.classList.add("collapsed");
        content.style.maxHeight = "0";
        icon.style.transform = "rotate(-90deg)";
      } else {
        content.classList.remove("collapsed");
        content.style.maxHeight = content.scrollHeight + "px";
        icon.style.transform = "rotate(0deg)";
      }
      localStorage.setItem("bloomHmacCollapsed", collapsed);
    }
    
    toggle.onclick = () => {
      collapsed = !collapsed;
      updateCollapseState();
    };
    
    updateCollapseState();
  }

  async function loadBloomConfigToUI() {
    const configHint = document.getElementById("bloom-configHint");
    const kSlider = document.getElementById("bloom-kSlider");
    const kValue = document.getElementById("bloom-kValue");
    configHint.textContent = "加载配置中...";
    try {
      const res = await fetch("/api/bloom/config", { cache: "no-store" });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const cfg = await res.json();
      const k = Number(cfg.k || 3);
      const seeds = Array.isArray(cfg.seeds) ? cfg.seeds : [];
      const availableSets = cfg.available_sets || [];
      const selectedSets = cfg.selected_sets || [];
      const wordLimits = cfg.word_limits || {};
      const setCounts = cfg.set_counts || {};
      
      kSlider.value = String(k);
      kValue.textContent = String(k);
      renderSeedSliders(k, seeds);
      
      const bloomSetList = document.getElementById("bloom-setList");
      if (bloomSetList) {
        bloomSetList.innerHTML = "";
        for (const setName of availableSets) {
          const row = document.createElement("div");
          row.className = "setRow";
          const isSelected = selectedSets.includes(setName);
          const limit = wordLimits[setName] || 0;
          const maxCount = setCounts && setCounts[setName] ? setCounts[setName] : 10000;
          
          row.innerHTML = '<div class="setRowTop"><label class="setChk"><input type="checkbox" class="setCheck" data-set="' + setName + '" ' + (isSelected ? "checked" : "") + '><span class="setName">' + setName + '</span><span class="setCount"> (共' + maxCount + '条)</span></label></div><div class="limitControl"><span class="limitLabel">词数限制：</span><button class="limitBtn minus" data-set="' + setName + '">-</button><input type="number" class="limitInput" data-set="' + setName + '" min="0" max="' + maxCount + '" value="' + limit + '"><button class="limitBtn plus" data-set="' + setName + '">+</button><input type="range" class="limitSlider" data-set="' + setName + '" min="0" max="' + maxCount + '" value="' + limit + '"><span class="limitVal mono">' + (limit === 0 ? '全部' : limit) + '</span></div>';
          
          const slider = row.querySelector(".limitSlider");
          const valSpan = row.querySelector(".limitVal");
          const input = row.querySelector(".limitInput");
          const btnMinus = row.querySelector(".limitBtn.minus");
          const btnPlus = row.querySelector(".limitBtn.plus");
          
          function updateLimitValue(newVal) {
            newVal = Math.max(0, Math.min(maxCount, newVal));
            slider.value = newVal;
            input.value = newVal;
            valSpan.textContent = newVal === 0 ? '全部' : newVal;
          }
          
          slider.addEventListener("input", () => updateLimitValue(parseInt(slider.value)));
          input.addEventListener("input", () => updateLimitValue(parseInt(input.value)));
          btnMinus.addEventListener("click", () => updateLimitValue(parseInt(input.value) - 1));
          btnPlus.addEventListener("click", () => updateLimitValue(parseInt(input.value) + 1));
          
          bloomSetList.appendChild(row);
        }
      }
      
      setupCollapsible();
      
      configHint.textContent = "已加载当前配置";
      configHint.style.color = "var(--muted)";
    } catch (e) {
      configHint.textContent = "加载失败：" + e.message;
      configHint.style.color = "var(--danger)";
    }
  }

  async function applyBloomConfig() {
    const configHint = document.getElementById("bloom-configHint");
    const kSlider = document.getElementById("bloom-kSlider");
    try {
      const k = Number(kSlider.value);
      const seeds = Array.from(document.querySelectorAll("#bloom-seedContainer .seedSlider")).map(s => Number(s.value));
      
      const selectedSets = [];
      const wordLimits = {};
      document.querySelectorAll("#bloom-setList .setCheck").forEach(cb => {
        if (cb.checked) selectedSets.push(cb.dataset.set);
      });
      document.querySelectorAll("#bloom-setList .limitInput").forEach(input => {
        wordLimits[input.dataset.set] = parseInt(input.value) || 0;
      });
      
      configHint.textContent = "保存中...";
      const res = await fetch("/api/bloom/updateConfig", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ 
          k: k, 
          seeds: seeds,
          selected_sets: selectedSets,
          word_limits: wordLimits
        })
      });
      if (!res.ok) throw new Error("HTTP " + res.status);
      configHint.textContent = "保存成功";
      configHint.style.color = "var(--muted)";
      fetchBloomResults();
    } catch (e) {
      configHint.textContent = "保存失败：" + e.message;
      configHint.style.color = "var(--danger)";
    }
  }

  function startBloomTimer() {
    const intervalSel = document.getElementById("bloom-intervalSel");
    if (bloomState.timer) clearInterval(bloomState.timer);
    bloomState.timer = setInterval(fetchBloomResults, parseInt(intervalSel.value, 10));
  }

  function stopBloomTimer() {
    if (bloomState.timer) {
      clearInterval(bloomState.timer);
      bloomState.timer = null;
    }
  }

  document.getElementById("bloom-configToggleBtn").onclick = openBloomDrawer;
  document.getElementById("bloom-drawerCloseBtn").onclick = closeBloomDrawer;
  document.getElementById("bloom-drawerBackdrop").onclick = closeBloomDrawer;
  document.getElementById("bloom-kSlider").oninput = () => {
    const k = Number(document.getElementById("bloom-kSlider").value);
    document.getElementById("bloom-kValue").textContent = String(k);
    renderSeedSliders(k, null);
  };
  document.getElementById("bloom-loadConfigBtn").onclick = loadBloomConfigToUI;
  document.getElementById("bloom-applyConfigBtn").onclick = applyBloomConfig;
  document.getElementById("bloom-refreshBtn").onclick = fetchBloomResults;
  document.getElementById("bloom-clearBtn").onclick = () => {
    document.getElementById("bloom-results").innerHTML = "";
    document.getElementById("bloom-statTotal").textContent = "-";
    document.getElementById("bloom-statHit").textContent = "-";
    document.getElementById("bloom-statNoHit").textContent = "-";
  };
  document.getElementById("bloom-onlyHit").onchange = fetchBloomResults;
  document.getElementById("bloom-showCounts").onchange = fetchBloomResults;
  document.getElementById("bloom-intervalSel").onchange = () => {
    if (currentTab === "bloom") {
      stopBloomTimer();
      startBloomTimer();
    }
  };

  // ===================== HOMOMORPHIC ENCRYPTION UI =====================

  function renderHEResults(list) {
    const resultsEl = document.getElementById("he-results");
    const statTotal = document.getElementById("he-statTotal");
    const statHit = document.getElementById("he-statHit");
    const statNoHit = document.getElementById("he-statNoHit");
    const onlyHitChk = document.getElementById("he-onlyHit");
    const showCountsChk = document.getElementById("he-showCounts");

    resultsEl.innerHTML = "";
    const items = list.slice().reverse();
    const rawHit = items.filter(r => (Array.isArray(r.hit_sets) ? r.hit_sets.length : 0) > 0).length;
    const rawNo = items.length - rawHit;

    statTotal.textContent = String(items.length);
    statHit.textContent = String(rawHit);
    statNoHit.textContent = String(rawNo);

    for (const r of items) {
      const hitSets = Array.isArray(r.hit_sets) ? r.hit_sets : [];
      const isHit = hitSets.length > 0;
      if (onlyHitChk.checked && !isHit) continue;

      const div = document.createElement("div");
      div.className = "item " + (isHit ? "hit" : "ok");
      const row1 = document.createElement("div");
      row1.className = "row1";
      const left = document.createElement("div");
      left.className = "time";
      left.textContent = fmtTime(r.ts);
      const right = document.createElement("div");
      right.className = "time";
      const batch = r.batch || {};
      const n = batch.n || "-";
      const offset = batch.offset || "-";
      const totalTok = batch.total || "-";
      right.textContent = "batch n=" + n + ", offset=" + offset + "/" + totalTok;
      row1.appendChild(left);
      row1.appendChild(right);
      div.appendChild(row1);

      const hits = document.createElement("div");
      hits.className = "hits";
      hits.appendChild(buildHitChips(hitSets, r.hit_counts, showCountsChk.checked));
      div.appendChild(hits);
      const foot = document.createElement("div");
      foot.className = "footerline";
      foot.textContent = isHit ? "疑似命中规则库（同态加密）" : "未发现命中";
      div.appendChild(foot);
      resultsEl.appendChild(div);
    }
  }

  async function fetchHEResults() {
    const connBadge = document.getElementById("he-connBadge");
    try {
      const res = await fetch("/api/he/results?limit=20", { cache: "no-store" });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const data = await res.json();
      setHEConn(true, "已连接");
      renderHEResults(Array.isArray(data) ? data : []);
    } catch {
      setHEConn(false, "连接失败");
    }
  }

  function setHEConn(ok, msg) {
    const connBadge = document.getElementById("he-connBadge");
    connBadge.textContent = msg;
    connBadge.className = "badge " + (ok ? "ok" : "bad");
  }

  function openHEDrawer() {
    document.getElementById("he-configDrawer").classList.remove("hidden");
    document.getElementById("he-drawerBackdrop").classList.remove("hidden");
    loadHEConfigToUI();
  }

  function closeHEDrawer() {
    document.getElementById("he-configDrawer").classList.add("hidden");
    document.getElementById("he-drawerBackdrop").classList.add("hidden");
  }

  function renderSetList(availableSets, selectedSets, wordLimits, setCounts) {
    const container = document.getElementById("he-setList");
    container.innerHTML = "";
    for (const setName of availableSets) {
      const row = document.createElement("div");
      row.className = "setRow";
      const isSelected = selectedSets.includes(setName);
      const limit = wordLimits[setName] || 0;
      const maxCount = setCounts && setCounts[setName] ? setCounts[setName] : 10000;
      
      row.innerHTML = '<div class="setRowTop"><label class="setChk"><input type="checkbox" class="setCheck" data-set="' + setName + '" ' + (isSelected ? "checked" : "") + '><span class="setName">' + setName + '</span><span class="setCount"> (共' + maxCount + '条)</span></label></div><div class="limitControl"><span class="limitLabel">词数限制：</span><button class="limitBtn minus" data-set="' + setName + '">-</button><input type="number" class="limitInput" data-set="' + setName + '" min="0" max="' + maxCount + '" value="' + limit + '"><button class="limitBtn plus" data-set="' + setName + '">+</button><input type="range" class="limitSlider" data-set="' + setName + '" min="0" max="' + maxCount + '" value="' + limit + '"><span class="limitVal mono">' + (limit === 0 ? '全部' : limit) + '</span></div>';
      
      const slider = row.querySelector(".limitSlider");
      const valSpan = row.querySelector(".limitVal");
      const input = row.querySelector(".limitInput");
      const btnMinus = row.querySelector(".limitBtn.minus");
      const btnPlus = row.querySelector(".limitBtn.plus");
      
      function updateLimitValue(newVal) {
        newVal = Math.max(0, Math.min(maxCount, newVal));
        slider.value = newVal;
        input.value = newVal;
        valSpan.textContent = newVal === 0 ? '全部' : newVal;
      }
      
      slider.addEventListener("input", () => updateLimitValue(parseInt(slider.value)));
      input.addEventListener("input", () => updateLimitValue(parseInt(input.value)));
      btnMinus.addEventListener("click", () => updateLimitValue(parseInt(input.value) - 1));
      btnPlus.addEventListener("click", () => updateLimitValue(parseInt(input.value) + 1));
      
      container.appendChild(row);
    }
  }

  async function loadHEConfigToUI() {
    const configHint = document.getElementById("he-configHint");
    configHint.textContent = "加载配置中...";
    try {
      const res = await fetch("/api/he/config", { cache: "no-store" });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const cfg = await res.json();
      const seedSlider = document.getElementById("he-seedSlider");
      const seedValue = document.getElementById("he-seedValue");
      const seed = cfg.seeds && cfg.seeds[0] != null ? Number(cfg.seeds[0]) : 42;
      seedSlider.value = String(seed);
      seedValue.textContent = String(seed);
      renderSetList(cfg.available_sets, cfg.selected_sets, cfg.word_limits, cfg.set_counts);
      configHint.textContent = "已加载当前配置";
      configHint.style.color = "var(--muted)";
    } catch (e) {
      configHint.textContent = "加载失败：" + e.message;
      configHint.style.color = "var(--danger)";
    }
  }

  async function applyHEConfig() {
    const configHint = document.getElementById("he-configHint");
    try {
      const selectedSets = [];
      const wordLimits = {};
      document.querySelectorAll("#he-setList .setCheck").forEach(cb => {
        if (cb.checked) selectedSets.push(cb.dataset.set);
      });
      document.querySelectorAll("#he-setList .limitSlider").forEach(slider => {
        wordLimits[slider.dataset.set] = parseInt(slider.value) || 0;
      });
      const seedSlider = document.getElementById("he-seedSlider");
      const seed = Number(seedSlider.value);
      configHint.textContent = "保存中...";
      const res = await fetch("/api/he/updateConfig", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ 
          selected_sets: selectedSets, 
          word_limits: wordLimits,
          k: 1,
          seeds: [seed]
        })
      });
      if (!res.ok) throw new Error("HTTP " + res.status);
      configHint.textContent = "保存成功";
      configHint.style.color = "var(--muted)";
    } catch (e) {
      configHint.textContent = "保存失败：" + e.message;
      configHint.style.color = "var(--danger)";
    }
  }

  function startHETimer() {
    const intervalSel = document.getElementById("he-intervalSel");
    if (heState.timer) clearInterval(heState.timer);
    heState.timer = setInterval(fetchHEResults, parseInt(intervalSel.value, 10));
  }

  function stopHETimer() {
    if (heState.timer) {
      clearInterval(heState.timer);
      heState.timer = null;
    }
  }

  document.getElementById("he-configToggleBtn").onclick = openHEDrawer;
  document.getElementById("he-drawerCloseBtn").onclick = closeHEDrawer;
  document.getElementById("he-drawerBackdrop").onclick = closeHEDrawer;
  document.getElementById("he-loadConfigBtn").onclick = loadHEConfigToUI;
  document.getElementById("he-applyConfigBtn").onclick = applyHEConfig;
  document.getElementById("he-seedSlider").oninput = () => {
    const seed = document.getElementById("he-seedSlider").value;
    document.getElementById("he-seedValue").textContent = seed;
  };
  document.getElementById("he-refreshBtn").onclick = fetchHEResults;
  document.getElementById("he-clearBtn").onclick = () => {
    document.getElementById("he-results").innerHTML = "";
    document.getElementById("he-statTotal").textContent = "-";
    document.getElementById("he-statHit").textContent = "-";
    document.getElementById("he-statNoHit").textContent = "-";
  };
  document.getElementById("he-onlyHit").onchange = fetchHEResults;
  document.getElementById("he-showCounts").onchange = fetchHEResults;
  document.getElementById("he-intervalSel").onchange = () => {
    if (currentTab === "he") {
      stopHETimer();
      startHETimer();
    }
  };

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      closeBloomDrawer();
      closeHEDrawer();
    }
  });

  switchTab(currentTab);
});
