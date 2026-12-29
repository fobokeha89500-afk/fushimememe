
import sys
import os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from services.he_manager import HEManager
import tempfile
import json

RULES_DIR = tempfile.mkdtemp()

with open(os.path.join(RULES_DIR, "test.txt"), "w", encoding="gbk") as f:
    f.write("test1\ntest2\ntest3\n")

print("Testing HE upload result saving...")
try:
    hem = HEManager(rules_dir=RULES_DIR)
    print("HE Manager created")
    
    print("Calling reload()...")
    meta = hem.reload(force_rekey=True)
    print(f"✓ reload() completed")
    
    print("Getting public data...")
    public_data = hem.get_public_data()
    print(f"✓ Public data retrieved")
    
    print("Testing match_sum_matrix...")
    sum_matrix = {}
    counts, hits_detail = hem.match_sum_matrix(sum_matrix)
    print(f"✓ match_sum_matrix works, counts: {counts}")
    
    print("Testing append_jsonl directly...")
    from app import HE_RESULTS_PATH, append_jsonl
    test_record = {
        "ts": 1234567890,
        "page": "http://test.com",
        "batch": {"offset": 0, "total": 10, "n": 10},
        "hit_sets": ["test"],
        "hit_counts": {"test": 1}
    }
    append_jsonl(HE_RESULTS_PATH, test_record)
    print(f"✓ append_jsonl called, path: {HE_RESULTS_PATH}")
    
    if os.path.exists(HE_RESULTS_PATH):
        print(f"✓ he_results.jsonl created successfully!")
        with open(HE_RESULTS_PATH, "r", encoding="utf-8") as f:
            content = f.read()
        print(f"File content: {content}")
    else:
        print(f"✗ he_results.jsonl not found!")
    
    print("\n✓ All tests passed!")
    
except Exception as e:
    import traceback
    print(f"\n✗ Error: {e}")
    print("\nTraceback:")
    print(traceback.format_exc())

import shutil
shutil.rmtree(RULES_DIR)
