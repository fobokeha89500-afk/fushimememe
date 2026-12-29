import json, os, hashlib

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT_DIR = os.path.join(BASE_DIR, "..")
DATA_DIR = os.path.join(ROOT_DIR, "data")
CONFIG_PATH = os.path.join(DATA_DIR, "config.json")

def load_config():
    os.makedirs(DATA_DIR, exist_ok=True)
    if not os.path.exists(CONFIG_PATH):
        cfg = {"k": 3, "seeds": [10, 20, 30], "selected_sets": [], "word_limits": {}}
        save_config(cfg)
        return cfg
    with open(CONFIG_PATH, "r", encoding="utf-8") as f:
        return json.load(f)

def save_config(cfg: dict):
    os.makedirs(DATA_DIR, exist_ok=True)
    tmp = CONFIG_PATH + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(cfg, f, ensure_ascii=False, indent=2)
    os.replace(tmp, CONFIG_PATH)

def normalize_config(cfg: dict):
    k = int(cfg.get("k", 3) or 3)
    k = max(1, k)
    seeds = cfg.get("seeds", [])
    if not isinstance(seeds, list):
        seeds = []
    seeds = [int(x) if str(x).isdigit() else 1 for x in seeds]
    if len(seeds) < k:
        start = seeds[-1] if seeds else 10
        while len(seeds) < k:
            seeds.append(start + (len(seeds) + 1) * 10)
    elif len(seeds) > k:
        seeds = seeds[:k]
    
    selected_sets = cfg.get("selected_sets", [])
    if not isinstance(selected_sets, list):
        selected_sets = []
    
    word_limits = cfg.get("word_limits", {})
    if not isinstance(word_limits, dict):
        word_limits = {}
    
    return {"k": k, "seeds": seeds, "selected_sets": selected_sets, "word_limits": word_limits}

def derive_keys_from_seeds(seeds):
    # 生成 k 个 key（hex string）
    keys = []
    for s in seeds:
        keys.append(hashlib.sha256(str(s).encode("utf-8")).hexdigest())
    return keys