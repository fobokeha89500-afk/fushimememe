from dataclasses import dataclass

class BitSet:
    def __init__(self, m_bits: int):
        self.m = int(m_bits)
        self.buf = bytearray((self.m + 7) // 8)

    def set(self, idx: int):
        idx %= self.m
        byte_i = idx >> 3
        bit_i = idx & 7
        self.buf[byte_i] |= (1 << bit_i)

    def get(self, idx: int) -> bool:
        idx %= self.m
        byte_i = idx >> 3
        bit_i = idx & 7
        return (self.buf[byte_i] >> bit_i) & 1 == 1

@dataclass
class BloomFilter:
    name: str
    m: int
    k: int
    bitset: BitSet
    item_count: int = 0

    def add_positions(self, positions):
        for p in positions:
            self.bitset.set(p)
        self.item_count += 1

    def might_contain_positions(self, positions) -> bool:
        for p in positions:
            if not self.bitset.get(p):
                return False
        return True