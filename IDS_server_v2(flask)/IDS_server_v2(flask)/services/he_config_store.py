import json, os, hashlib

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT_DIR = os.path.join(BASE_DIR, "..")
DATA_DIR = os.path.join(ROOT_DIR, "data")
HE_CONFIG_PATH = os.path.join(DATA_DIR, "he_config.json")

def load_he_config():
    os.makedirs(DATA_DIR, exist_ok=True)
    if not os.path.exists(HE_CONFIG_PATH):
        cfg = {
            "selected_sets": [],
            "word_limits": {},
            "public_key": None,
            "private_key": None,
            "k": 1,
            "seeds": [42]
        }
        save_he_config(cfg)
        return cfg
    with open(HE_CONFIG_PATH, "r", encoding="utf-8") as f:
        return json.load(f)

def save_he_config(cfg: dict):
    os.makedirs(DATA_DIR, exist_ok=True)
    tmp = HE_CONFIG_PATH + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(cfg, f, ensure_ascii=False, indent=2)
    os.replace(tmp, HE_CONFIG_PATH)

def derive_keys_from_seeds(seeds):
    keys = []
    for s in seeds:
        keys.append(hashlib.sha256(str(s).encode("utf-8")).hexdigest())
    return keys

def normalize_he_config(cfg: dict, available_sets: list):
    selected_sets = cfg.get("selected_sets", [])
    if not isinstance(selected_sets, list):
        selected_sets = []
    selected_sets = [s for s in selected_sets if s in available_sets]
    
    word_limits = cfg.get("word_limits", {})
    if not isinstance(word_limits, dict):
        word_limits = {}
    normalized_limits = {}
    for s in available_sets:
        limit = word_limits.get(s, 0)
        normalized_limits[s] = max(0, int(limit))
    
    k = int(cfg.get("k", 1) or 1)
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
    
    public_key = cfg.get("public_key")
    private_key = cfg.get("private_key")
    
    return {
        "selected_sets": selected_sets,
        "word_limits": normalized_limits,
        "public_key": public_key,
        "private_key": private_key,
        "k": k,
        "seeds": seeds
    }
