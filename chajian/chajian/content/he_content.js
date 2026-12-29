if (!window.hasHERun) {
  window.hasHERun = true;

  var SERVER_HE_UPLOAD_URL = "http://127.0.0.1:3000/api/he/upload";
  var SERVER_HE_PUBLIC_DATA_URL = "http://127.0.0.1:3000/api/he/publicData";
  var DEBOUNCE_MS = 1500;
  var CHUNK_SIZE = 20;

  function debounce(fn, delay) {
    var t = null;
    return function() {
      var args = arguments;
      clearTimeout(t);
      t = setTimeout(function() {
        fn.apply(null, args);
      }, delay);
    };
  }

  function objectKeys(obj) {
    var keys = [];
    for (var key in obj) {
      if (obj.hasOwnProperty(key)) {
        keys.push(key);
      }
    }
    return keys;
  }

  function objectEntries(obj) {
    var entries = [];
    for (var key in obj) {
      if (obj.hasOwnProperty(key)) {
        entries.push([key, obj[key]]);
      }
    }
    return entries;
  }

  async function uploadHEInChunks(tokens, publicKey, hmacKeys, encryptedRules, tokenLimit) {
    console.log("[HE Content] Starting uploadHEInChunks...");
    var totalStart = Date.now();
    
    var total = tokens.length;
    var limitedTokens = tokenLimit > 0 ? tokens.slice(0, tokenLimit) : tokens;
    var limitedTotal = limitedTokens.length;
    var n = BigInt(publicKey.n);
    var max_val = (n / BigInt(2)) - BigInt(1);

    console.log("[HE Content] Total tokens: " + total + ", limited to: " + limitedTotal);
    console.log("[HE Content] HMAC keys count: " + hmacKeys.length);
    console.log("[HE Content] Encrypted rules sets: " + objectKeys(encryptedRules));

    var chunkCount = 0;
    for (var offset = 0; offset < limitedTotal; offset += CHUNK_SIZE) {
      chunkCount++;
      var chunkStart = Date.now();
      console.log("[HE Content] Processing chunk " + chunkCount + ", offset=" + offset + "...");
      
      var slice = limitedTokens.slice(offset, offset + CHUNK_SIZE);
      var sum_matrix = {};

      var rulesEntries = objectEntries(encryptedRules);
      for (var i = 0; i < rulesEntries.length; i++) {
        var setName = rulesEntries[i][0];
        var rules = rulesEntries[i][1];
        sum_matrix[setName] = [];

        for (var j = 0; j < slice.length; j++) {
          var token = slice[j];
          for (var keyIdx = 0; keyIdx < hmacKeys.length; keyIdx++) {
            var keyHex = hmacKeys[keyIdx];
            var hx = await window.Paillier.hmacSha256Hex(keyHex, token);
            var h_int = BigInt('0x' + hx);
            var h_mod = h_int % max_val;
            var ct_token = window.Paillier.encrypt(publicKey, h_mod.toString());

            var ruleIdx = keyIdx;
            for (var ruleOffset = 0; ruleOffset < rules.length; ruleOffset += hmacKeys.length) {
              var ct_rule = rules[ruleOffset + ruleIdx];
              var sum_ct = window.Paillier.add(publicKey, ct_token, ct_rule);
              sum_matrix[setName].push(sum_ct);
            }
          }
        }
      }

      var payload = {
        page_url: window.location.href,
        offset: offset,
        total: limitedTotal,
        n: slice.length,
        sum_matrix: sum_matrix
      };

      console.log("[HE Content] Payload keys: " + objectKeys(payload));
      console.log("[HE Content] sum_matrix keys: " + objectKeys(sum_matrix));
      var sumMatrixKeys = objectKeys(sum_matrix);
      for (var i = 0; i < sumMatrixKeys.length; i++) {
        var key = sumMatrixKeys[i];
        console.log("[HE Content] sum_matrix[" + key + "] length: " + sum_matrix[key].length);
        if (sum_matrix[key].length > 0) {
          console.log("[HE Content] sum_matrix[" + key + "][0] sample: " + sum_matrix[key][0].substring(0, 50) + "...");
        }
      }
      
      console.log("[HE Content] Uploading chunk " + chunkCount + "...");
      var uploadStart = Date.now();
      var r = await fetch(SERVER_HE_UPLOAD_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      var uploadEnd = Date.now();
      console.log("[HE Content] Server response status: " + r.status);

      if (!r.ok) {
        var errorText = await r.text();
        console.error("[HE Content] Server error response: " + errorText);
        throw new Error("HE upload failed, status=" + r.status);
      }
      
      var responseJson = await r.json();
      console.log("[HE Content] Server response: " + JSON.stringify(responseJson));
      
      var chunkEnd = Date.now();
      console.log("[HE Content] Chunk " + chunkCount + " done in " + (chunkEnd - chunkStart) + "ms (upload: " + (uploadEnd - uploadStart) + "ms)");
    }

    var totalEnd = Date.now();
    console.log("[HE Content] uploadHEInChunks complete! Total time: " + (totalEnd - totalStart) + "ms, " + chunkCount + " chunks");
  }

  async function processHEOnce() {
    console.log("[HE Content] processHEOnce called");
    var storageKeys = ["heStarted", "hePublicKey", "heHmacKeys", "heEncryptedRules", "heTokenLimit"];
    
    chrome.storage.local.get(storageKeys, function(result) {
      var heStarted = result.heStarted;
      var hePublicKey = result.hePublicKey;
      var heHmacKeys = result.heHmacKeys;
      var heEncryptedRules = result.heEncryptedRules;
      var heTokenLimit = result.heTokenLimit;

      if (!heStarted) {
        console.log("[HE Content] Not started, skipping");
        return;
      }
      if (!hePublicKey || !heHmacKeys || !heEncryptedRules) {
        console.log("[HE Content] Missing data, skipping");
        return;
      }

      var text = document.body ? document.body.innerText : "";
      var tokens = window.Tokenizer.tokenizeMixed(text, {
        includeSearchBox: true,
        maxTokens: 10000,
        englishBigrams: true,
        chineseBigram: true,
        chineseTrigram: true
      });

      console.log("[HE Content] Extracted " + tokens.length + " tokens from page");

      if (tokens.length === 0) {
        console.log("[HE Content] No tokens, skipping");
        return;
      }

      (async function() {
        try {
          await uploadHEInChunks(tokens, hePublicKey, heHmacKeys, heEncryptedRules, heTokenLimit || 0);
        } catch (e) {
          console.error("[HE Content] Error in uploadHEInChunks:", e);
        }
      })();
    });
  }

  var heObserver = null;
  var heInputHandler = null;
  var heIsRunning = false;

  var originalPushState = history.pushState;
  var originalReplaceState = history.replaceState;

  var heScheduled = debounce(function() { processHEOnce(); }, DEBOUNCE_MS);

  function setHERunning(shouldRun) {
    console.log("[HE Content] setHERunning called with shouldRun=" + shouldRun);
    if (shouldRun && !heIsRunning) {
      heIsRunning = true;
      console.log("[HE Content] Starting HE processing");
      heScheduled();

      heObserver = new MutationObserver(heScheduled);
      if (document.body) {
        heObserver.observe(document.body, { childList: true, subtree: true, characterData: true });
      }

      heInputHandler = function() { heScheduled(); };
      document.addEventListener("input", heInputHandler, true);

      history.pushState = function() {
        originalPushState.apply(this, arguments);
        heScheduled();
      };
      history.replaceState = function() {
        originalReplaceState.apply(this, arguments);
        heScheduled();
      };
      window.addEventListener("popstate", heScheduled);
    }

    if (!shouldRun && heIsRunning) {
      heIsRunning = false;
      console.log("[HE Content] Stopping HE processing");

      if (heObserver) {
        heObserver.disconnect();
        heObserver = null;
      }
      if (heInputHandler) {
        document.removeEventListener("input", heInputHandler, true);
        heInputHandler = null;
      }

      history.pushState = originalPushState;
      history.replaceState = originalReplaceState;
      window.removeEventListener("popstate", heScheduled);
    }
  }

  chrome.storage.local.get(["heStarted"], function(result) {
    console.log("[HE Content] Initial check, heStarted=", result.heStarted);
    setHERunning(!!result.heStarted);
  });

  chrome.storage.onChanged.addListener(function(changes, area) {
    if (area === "local" && changes.heStarted) {
      console.log("[HE Content] heStarted changed to", changes.heStarted.newValue);
      setHERunning(!!changes.heStarted.newValue);
    }
  });
}