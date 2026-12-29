import os, hmac, hashlib
from typing import Dict, List, Tuple
from .bloom import BitSet, BloomFilter
from .config_store import load_config, normalize_config, derive_keys_from_seeds

class BloomManager:
    def __init__(self, rules_dir: str, m_bits: int = 2_000_000):
        self.rules_dir = rules_dir
        self.m_bits = int(m_bits)
        self.filters: Dict[str, BloomFilter] = {}
        self.k = None
        self.keys: List[str] = []

    def _hmac_sha256_hex(self, key_hex_str: str, msg: str) -> str:
        # key_hex_str 是 64 hex chars（我们 derive 的 key），这里当作“字符串 key”
        key_bytes = key_hex_str.encode("utf-8")
        msg_bytes = msg.encode("utf-8")
        return hmac.new(key_bytes, msg_bytes, hashlib.sha256).hexdigest()

    def _positions_from_token(self, token: str) -> List[int]:
        # 计算 token 的 k 个 digest -> k 个 positions
        positions = []
        for key in self.keys:
            hx = self._hmac_sha256_hex(key, token)
            positions.append(int(hx, 16) % self.m_bits)
        return positions

    def reload(self):
        # 1) 读取配置 => keys/k
        cfg = normalize_config(load_config())
        self.k = cfg["k"]
        self.keys = derive_keys_from_seeds(cfg["seeds"])
        selected_sets = cfg.get("selected_sets", [])
        word_limits = cfg.get("word_limits", {})

        # 2) 清空旧 filters
        self.filters = {}

        # 3) 遍历 rules/*.txt
        if not os.path.isdir(self.rules_dir):
            os.makedirs(self.rules_dir, exist_ok=True)

        for fn in os.listdir(self.rules_dir):
            if not fn.lower().endswith(".txt"):
                continue
            path = os.path.join(self.rules_dir, fn)
            name = os.path.splitext(fn)[0]
            
            # 如果有选中的集合，只加载选中的
            if selected_sets and name not in selected_sets:
                continue

            bf = BloomFilter(
                name=name,
                m=self.m_bits,
                k=self.k,
                bitset=BitSet(self.m_bits),
                item_count=0
            )

            def open_text_file_auto(path):
                try:
                    return open(path, "r", encoding="gbk")
                except UnicodeDecodeError:
                    return open(path, "r", encoding="utf-8")

            limit = word_limits.get(name, 0)
            count = 0
            
            with open_text_file_auto(path) as f:
                for line in f:
                    token = line.strip()
                    if not token:
                        continue
                    # 可选：跳过太短的词，减少噪声
                    if len(token) < 2:
                        continue
                    pos = self._positions_from_token(token)
                    bf.add_positions(pos)
                    
                    count += 1
                    if limit > 0 and count >= limit:
                        break

            self.filters[name] = bf

        return {
            "k": self.k,
            "m_bits": self.m_bits,
            "sets": {name: self.filters[name].item_count for name in self.filters}
        }

    def match_hash_matrix(self, matrix: List[List[str]]) -> Tuple[Dict[str, int], List[List[str]]]:
        """
        matrix: n×k，matrix[i][j] 是 hex digest（插件上传）
        返回：
          - counts: 每个集合命中的 token 数
          - hits_detail: 可选详细命中（默认只返回命中的集合名列表）
        """
        if not self.filters:
            raise RuntimeError("Bloom filters not loaded. Call reload() first.")

        counts = {name: 0 for name in self.filters.keys()}
        hits_detail = []

        # matrix 每行一个 token 的 k 个 digest
        for row in matrix:
            if not isinstance(row, list) or len(row) != self.k:
                continue

            # row digest -> positions（无需重算 HMAC，直接用上传的 digest）
            positions = [int(hx, 16) % self.m_bits for hx in row]

            hit_sets = []
            for name, bf in self.filters.items():
                if bf.might_contain_positions(positions):
                    counts[name] += 1
                    hit_sets.append(name)

            hits_detail.append(hit_sets)

        return counts, hits_detail