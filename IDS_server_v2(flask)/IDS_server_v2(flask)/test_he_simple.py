
import sys
import os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from services.he_manager import HEManager
import tempfile

RULES_DIR = tempfile.mkdtemp()

with open(os.path.join(RULES_DIR, "test.txt"), "w", encoding="gbk") as f:
    f.write("test1\ntest2\ntest3\n")

print("Testing HE Manager with simple test...")
try:
    hem = HEManager(rules_dir=RULES_DIR)
    print("HE Manager created successfully")
    
    print("Calling reload()...")
    meta = hem.reload(force_rekey=True)
    print(f"✓ reload() completed successfully!")
    
    print("Getting public data...")
    public_data = hem.get_public_data()
    print(f"✓ Public data retrieved")
    print(f"  - Public key: {public_data.get('public_key') is not None}")
    print(f"  - HMAC keys: {len(public_data.get('hmac_keys', []))}")
    print(f"  - Encrypted rules: {list(public_data.get('encrypted_rules', {}).keys())}")
    
    print("\n✓ All tests passed!")
    
except Exception as e:
    import traceback
    print(f"\n✗ Error: {e}")
    print("\nTraceback:")
    print(traceback.format_exc())

import shutil
shutil.rmtree(RULES_DIR)
