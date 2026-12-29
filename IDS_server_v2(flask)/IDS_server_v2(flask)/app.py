import os
from flask import Flask, request, jsonify, send_from_directory
from flask_cors import CORS

from services.bloom_manager import BloomManager
from services.config_store import load_config, normalize_config, save_config, derive_keys_from_seeds
from services.he_manager import HEManager
from services.he_config_store import load_he_config, save_he_config, normalize_he_config
import json, os, time


BASE_DIR = os.path.dirname(os.path.abspath(__file__))
RULES_DIR = os.path.join(BASE_DIR, "rules")

app = Flask(__name__, static_folder="static", static_url_path="/")
CORS(app)
app.config["MAX_CONTENT_LENGTH"] = 50 * 1024 * 1024

bm = BloomManager(rules_dir=RULES_DIR, m_bits=2_000_000)
bloom_initialized = False

hem = HEManager(rules_dir=RULES_DIR)
he_initialized = False


BLOOM_RESULTS_PATH = os.path.join(BASE_DIR, "data", "bloom_results.jsonl")
HE_RESULTS_PATH = os.path.join(BASE_DIR, "data", "he_results.jsonl")
os.makedirs(os.path.join(BASE_DIR, "data"), exist_ok=True)

def append_jsonl(path: str, obj: dict):
    with open(path, "a", encoding="utf-8") as f:
        f.write(json.dumps(obj, ensure_ascii=False) + "\n")

def read_jsonl_tail(path: str, limit: int):
    if not os.path.exists(path):
        return []
    with open(path, "r", encoding="utf-8") as f:
        lines = f.readlines()
    tail = lines[-limit:] if limit > 0 else lines
    out = []
    for line in tail:
        line = line.strip()
        if not line:
            continue
        try:
            out.append(json.loads(line))
        except Exception:
            pass
    return out


def get_available_rule_sets():
    if not os.path.isdir(RULES_DIR):
        return []
    sets = []
    for fn in os.listdir(RULES_DIR):
        if fn.lower().endswith(".txt"):
            sets.append(os.path.splitext(fn)[0])
    return sorted(sets)

def get_rule_set_counts():
    if not os.path.isdir(RULES_DIR):
        return {}
    counts = {}
    for fn in os.listdir(RULES_DIR):
        if fn.lower().endswith(".txt"):
            set_name = os.path.splitext(fn)[0]
            path = os.path.join(RULES_DIR, fn)
            try:
                with open(path, "r", encoding="gbk") as f:
                    count = sum(1 for line in f if line.strip() and len(line.strip()) >= 2)
            except UnicodeDecodeError:
                try:
                    with open(path, "r", encoding="utf-8") as f:
                        count = sum(1 for line in f if line.strip() and len(line.strip()) >= 2)
                except:
                    count = 0
            counts[set_name] = count
    return counts


@app.get("/")
def index():
    return send_from_directory(app.static_folder, "index.html")


# ===================== BLOOM FILTER API =====================

@app.get("/api/bloom/init")
def api_bloom_init():
    global bloom_initialized
    if not bloom_initialized:
        bm.reload()
        bloom_initialized = True
    cfg = normalize_config(load_config())
    keys = derive_keys_from_seeds(cfg["seeds"])
    return jsonify({"k": cfg["k"], "keys": keys, "initialized": bloom_initialized})

@app.get("/api/bloom/config")
def api_bloom_get_config():
    cfg = normalize_config(load_config())
    cfg["available_sets"] = get_available_rule_sets()
    cfg["set_counts"] = get_rule_set_counts()
    return jsonify(cfg)

@app.post("/api/bloom/updateConfig")
def api_bloom_update_config():
    body = request.get_json(force=True, silent=True) or {}
    current_cfg = load_config()
    current_cfg["k"] = body.get("k")
    current_cfg["seeds"] = body.get("seeds")
    current_cfg["selected_sets"] = body.get("selected_sets", [])
    current_cfg["word_limits"] = body.get("word_limits", {})
    cfg = normalize_config(current_cfg)
    save_config(cfg)
    if bloom_initialized:
        meta = bm.reload()
    else:
        meta = None
    return jsonify({"status": "updated", "saved": cfg, "bloom": meta})

@app.post("/api/bloom/reloadRules")
def api_bloom_reload_rules():
    meta = bm.reload() if bloom_initialized else None
    return jsonify({"status": "ok", "bloom": meta})

@app.get("/api/bloom/meta")
def api_bloom_meta():
    if not bloom_initialized:
        return jsonify({"initialized": False})
    meta = {
        "initialized": True,
        "k": bm.k,
        "m_bits": bm.m_bits,
        "sets": {name: bf.item_count for name, bf in bm.filters.items()}
    }
    return jsonify(meta)

@app.post("/api/bloom/upload")
def api_bloom_upload():
    if not bloom_initialized:
        return jsonify({"error": "Bloom not initialized"}), 400
    body = request.get_json(force=True, silent=True) or {}
    matrix = body.get("matrix", [])
    if not isinstance(matrix, list):
        return jsonify({"error": "matrix must be a list"}), 400
    counts, _hits_detail = bm.match_hash_matrix(matrix)
    hit_sets = [name for name, c in counts.items() if c and c > 0]
    record = {
        "ts": int(time.time() * 1000),
        "batch": {
            "offset": body.get("offset"),
            "total": body.get("total"),
            "n": body.get("n"),
            "k": body.get("k"),
        },
        "hit_sets": hit_sets,
        "hit_counts": counts
    }
    append_jsonl(BLOOM_RESULTS_PATH, record)
    return jsonify({"status": "ok", "hit_sets": hit_sets, "hit_counts": counts})

@app.get("/api/bloom/results")
def api_bloom_results():
    limit = int(request.args.get("limit", 20))
    limit = max(1, min(limit, 200))
    data = read_jsonl_tail(BLOOM_RESULTS_PATH, limit)
    return jsonify(data)


# ===================== HOMOMORPHIC ENCRYPTION API =====================

@app.get("/api/he/availableSets")
def api_he_available_sets():
    return jsonify({"sets": get_available_rule_sets()})

@app.get("/api/he/config")
def api_he_get_config():
    cfg = normalize_he_config(load_he_config(), get_available_rule_sets())
    cfg.pop("private_key", None)
    cfg["available_sets"] = get_available_rule_sets()
    cfg["set_counts"] = get_rule_set_counts()
    return jsonify(cfg)

@app.post("/api/he/updateConfig")
def api_he_update_config():
    body = request.get_json(force=True, silent=True) or {}
    current_cfg = load_he_config()
    current_cfg["selected_sets"] = body.get("selected_sets", [])
    current_cfg["word_limits"] = body.get("word_limits", {})
    if "k" in body:
        current_cfg["k"] = body["k"]
    if "seeds" in body:
        current_cfg["seeds"] = body["seeds"]
    cfg = normalize_he_config(current_cfg, get_available_rule_sets())
    save_he_config(cfg)
    cfg.pop("private_key", None)
    return jsonify({"status": "updated", "saved": cfg})

@app.post("/api/he/init")
def api_he_init():
    global he_initialized
    try:
        print("HE init starting...")
        meta = hem.reload(force_rekey=True)
        he_initialized = True
        print("HE init completed successfully")
        return jsonify({"status": "ok", "meta": meta})
    except Exception as e:
        import traceback
        print(f"HE init error: {e}")
        print(traceback.format_exc())
        return jsonify({"error": str(e), "traceback": traceback.format_exc()}), 500

@app.get("/api/he/publicData")
def api_he_public_data():
    try:
        if not he_initialized:
            return jsonify({"error": "HE not initialized"}), 400
        data = hem.get_public_data()
        return jsonify(data)
    except Exception as e:
        import traceback
        print(f"HE publicData error: {e}")
        print(traceback.format_exc())
        return jsonify({"error": str(e), "traceback": traceback.format_exc()}), 500

@app.post("/api/he/upload")
def api_he_upload():
    print(f"[HE API] Received /api/he/upload request")
    if not he_initialized:
        print(f"[HE API] Error: HE not initialized")
        return jsonify({"error": "HE not initialized"}), 400
    
    body = request.get_json(force=True, silent=True) or {}
    print(f"[HE API] Request body keys: {list(body.keys())}")
    print(f"[HE API] Page URL: {body.get('page_url')}")
    print(f"[HE API] Batch: offset={body.get('offset')}, total={body.get('total')}, n={body.get('n')}")
    
    sum_matrix = body.get("sum_matrix", {})
    if not isinstance(sum_matrix, dict):
        print(f"[HE API] Error: sum_matrix must be a dict, got {type(sum_matrix)}")
        return jsonify({"error": "sum_matrix must be a dict"}), 400
    
    print(f"[HE API] Sum matrix sets: {list(sum_matrix.keys())}")
    
    counts, _hits_detail = hem.match_sum_matrix(sum_matrix)
    hit_sets = [name for name, c in counts.items() if c and c > 0]
    print(f"[HE API] Hit sets: {hit_sets}, counts: {counts}")
    
    record = {
        "ts": int(time.time() * 1000),
        "batch": {
            "offset": body.get("offset"),
            "total": body.get("total"),
            "n": body.get("n"),
        },
        "hit_sets": hit_sets,
        "hit_counts": counts
    }
    append_jsonl(HE_RESULTS_PATH, record)
    print(f"[HE API] Result saved to he_results.jsonl")
    
    return jsonify({"status": "ok", "hit_sets": hit_sets, "hit_counts": counts})

@app.get("/api/he/results")
def api_he_results():
    limit = int(request.args.get("limit", 20))
    limit = max(1, min(limit, 200))
    data = read_jsonl_tail(HE_RESULTS_PATH, limit)
    return jsonify(data)


# ===================== BACKWARD COMPATIBILITY: OLD API ENDPOINTS =====================

@app.get("/api/init")
def api_old_init():
    return api_bloom_init()

@app.get("/api/config")
def api_old_config():
    return api_bloom_get_config()

@app.post("/api/updateConfig")
def api_old_update_config():
    return api_bloom_update_config()

@app.post("/api/reloadRules")
def api_old_reload_rules():
    return api_bloom_reload_rules()

@app.get("/api/bloomMeta")
def api_old_bloom_meta():
    return api_bloom_meta()

@app.post("/api/upload")
def api_old_upload():
    return api_bloom_upload()

@app.get("/api/results")
def api_old_results():
    return api_bloom_results()


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=3000, debug=True)
