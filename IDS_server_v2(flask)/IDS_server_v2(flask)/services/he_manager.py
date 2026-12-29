import os, hmac, hashlib, time
from typing import Dict, List, Tuple
from phe import paillier
from .he_config_store import load_he_config, save_he_config, normalize_he_config, derive_keys_from_seeds

def hmac_sha256_hex(key_hex_str: str, msg: str) -> str:
    key_bytes = bytes.fromhex(key_hex_str)
    msg_bytes = msg.encode("utf-8")
    return hmac.new(key_bytes, msg_bytes, hashlib.sha256).hexdigest()

class HEManager:
    def __init__(self, rules_dir: str):
        self.rules_dir = rules_dir
        self.public_key = None
        self.private_key = None
        self.encrypted_rules: Dict[str, List[str]] = {}
        self.hmac_keys = []
        self.initialized = False

    def _get_available_sets(self) -> List[str]:
        if not os.path.isdir(self.rules_dir):
            return []
        sets = []
        for fn in os.listdir(self.rules_dir):
            if fn.lower().endswith(".txt"):
                sets.append(os.path.splitext(fn)[0])
        return sorted(sets)

    def _serialize_public_key(self, pk) -> dict:
        return {"n": str(pk.n), "g": str(pk.g)}

    def _deserialize_public_key(self, data: dict):
        return paillier.PaillierPublicKey(n=int(data["n"]))

    def _serialize_private_key(self, sk, pk) -> dict:
        return {"p": str(sk.p), "q": str(sk.q), "public_key": self._serialize_public_key(pk)}

    def _deserialize_private_key(self, data: dict):
        pk = self._deserialize_public_key(data["public_key"])
        return paillier.PaillierPrivateKey(pk, p=int(data["p"]), q=int(data["q"]))

    def _encrypt_number(self, pk, num: int) -> str:
        encrypted = pk.encrypt(num)
        return str(encrypted.ciphertext())

    def _decrypt_number(self, sk, ct_str: str) -> int:
        ct_int = int(ct_str)
        n = sk.public_key.n
        n_sq = n * n
        p = sk.p
        q = sk.q
        
        lambda_ = (p - 1) * (q - 1)
        g = n + 1
        
        def lcm(a, b):
            from math import gcd
            return a * b // gcd(a, b)
        
        lambda_ = lcm(p - 1, q - 1)
        
        def l_function(u, n_val):
            return (u - 1) // n_val
        
        l_g_lambda = l_function(pow(g, lambda_, n_sq), n)
        
        def modinv(a, m):
            g, x, y = extended_gcd(a, m)
            if g != 1:
                raise Exception('Modular inverse does not exist')
            else:
                return x % m
        
        def extended_gcd(a, b):
            if a == 0:
                return (b, 0, 1)
            else:
                g, y, x = extended_gcd(b % a, a)
                return (g, x - (b // a) * y, y)
        
        mu = modinv(l_g_lambda, n)
        
        c_lambda = pow(ct_int, lambda_, n_sq)
        l_val = l_function(c_lambda, n)
        m = (l_val * mu) % n
        
        if m > n // 2:
            m -= n
        
        return m

    def reload(self, force_rekey: bool = False):
        print(f"[HE] Starting reload...")
        t0 = time.time()
        
        available_sets = self._get_available_sets()
        print(f"[HE] Available sets: {available_sets}")
        t1 = time.time()
        
        cfg = normalize_he_config(load_he_config(), available_sets)
        print(f"[HE] Config loaded, selected sets: {cfg['selected_sets']}")
        t2 = time.time()

        if force_rekey or not cfg.get("public_key") or not cfg.get("private_key"):
            print(f"[HE] Generating Paillier keypair (2048 bits)...")
            t_key_start = time.time()
            self.public_key, self.private_key = paillier.generate_paillier_keypair(n_length=2048)
            t_key_end = time.time()
            print(f"[HE] Keypair generated in {t_key_end - t_key_start:.2f}s")
            cfg["public_key"] = self._serialize_public_key(self.public_key)
            cfg["private_key"] = self._serialize_private_key(self.private_key, self.public_key)
        else:
            print(f"[HE] Using existing keypair")
            self.public_key = self._deserialize_public_key(cfg["public_key"])
            self.private_key = self._deserialize_private_key(cfg["private_key"])
        t3 = time.time()

        self.hmac_keys = derive_keys_from_seeds(cfg["seeds"])
        print(f"[HE] HMAC keys derived, count: {len(self.hmac_keys)}")
        t4 = time.time()

        self.encrypted_rules = {}
        for set_name in available_sets:
            if set_name not in cfg["selected_sets"]:
                print(f"[HE] Skipping set: {set_name} (not selected)")
                continue
                
            print(f"[HE] Processing set: {set_name}")
            t_set_start = time.time()
            
            path = os.path.join(self.rules_dir, set_name + ".txt")
            
            def open_text_file_auto(path):
                try:
                    return open(path, "r", encoding="gbk")
                except UnicodeDecodeError:
                    return open(path, "r", encoding="utf-8")

            rules = []
            limit = cfg["word_limits"].get(set_name, 0)
            count = 0
            token_count = 0

            with open_text_file_auto(path) as f:
                for line in f:
                    token = line.strip()
                    if not token or len(token) < 2:
                        continue
                    
                    token_count += 1
                    for key_idx, key in enumerate(self.hmac_keys):
                        hx = hmac_sha256_hex(key, token)
                        n = self.public_key.n
                        max_val = (n // 2) - 1
                        h_int = int(hx, 16)
                        h_mod = h_int % max_val
                        neg_h = -h_mod
                        ct = self._encrypt_number(self.public_key, neg_h)
                        rules.append(ct)
                    
                    count += 1
                    if limit > 0 and count >= limit:
                        break
            
            t_set_end = time.time()
            print(f"[HE] Set {set_name} processed: {token_count} tokens, {len(rules)} encrypted values in {t_set_end - t_set_start:.2f}s")
            
            self.encrypted_rules[set_name] = rules
        
        t5 = time.time()

        save_he_config(cfg)
        self.initialized = True
        t6 = time.time()

        print(f"[HE] Reload complete! Total time: {t6 - t0:.2f}s")
        print(f"[HE] Breakdown: available_sets={t1-t0:.2f}s, load_config={t2-t1:.2f}s, keypair={t3-t2:.2f}s, hmac_keys={t4-t3:.2f}s, encrypt_rules={t5-t4:.2f}s, save_config={t6-t5:.2f}s")

        return {
            "selected_sets": cfg["selected_sets"],
            "word_limits": cfg["word_limits"],
            "k": cfg["k"],
            "seeds": cfg["seeds"],
            "rule_counts": {name: len(rules) // len(self.hmac_keys) for name, rules in self.encrypted_rules.items()}
        }

    def get_public_data(self):
        if not self.initialized:
            return None
        cfg = normalize_he_config(load_he_config(), self._get_available_sets())
        hmac_keys = derive_keys_from_seeds(cfg["seeds"])
        return {
            "public_key": self._serialize_public_key(self.public_key),
            "hmac_keys": hmac_keys,
            "encrypted_rules": self.encrypted_rules
        }

    def match_sum_matrix(self, sum_matrix: Dict[str, List[str]]) -> Tuple[Dict[str, int], List]:
        print(f"[HE match_sum_matrix] Starting...")
        t_start = time.time()
        
        if not self.initialized or not self.private_key:
            raise RuntimeError("HE not initialized. Call reload() first.")

        counts = {name: 0 for name in self.encrypted_rules.keys()}
        hits_detail = []

        total_decrypted = 0
        for set_name, sums in sum_matrix.items():
            print(f"[HE match_sum_matrix] Processing set: {set_name}, {len(sums)} ciphertexts")
            if set_name not in self.encrypted_rules:
                print(f"[HE match_sum_matrix] Warning: set {set_name} not found in encrypted_rules")
                continue
            
            for i, ct_str in enumerate(sums):
                try:
                    val = self._decrypt_number(self.private_key, ct_str)
                    total_decrypted += 1
                    if val == 0:
                        counts[set_name] += 1
                        hits_detail.append({"set": set_name, "hit": True})
                    if (i + 1) % 10 == 0:
                        print(f"[HE match_sum_matrix] Decrypted {i + 1}/{len(sums)} for {set_name}")
                except Exception as e:
                    print(f"[HE match_sum_matrix] Error decrypting ciphertext {i} for {set_name}: {e}")
                    import traceback
                    print(traceback.format_exc())

        t_end = time.time()
        print(f"[HE match_sum_matrix] Complete! Total decrypted: {total_decrypted}, time: {t_end - t_start:.2f}s")
        print(f"[HE match_sum_matrix] Counts: {counts}")

        return counts, hits_detail
