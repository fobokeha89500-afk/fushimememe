
import sys
import os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from services.he_manager import HEManager

RULES_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "rules")

print("Testing HE Manager initialization...")
try:
    hem = HEManager(rules_dir=RULES_DIR)
    print("HE Manager created successfully")
    
    print("Calling reload()...")
    meta = hem.reload(force_rekey=True)
    print(f"reload() completed successfully!")
    print(f"Meta: {meta}")
    
    print("Getting public data...")
    public_data = hem.get_public_data()
    print(f"Public data keys: {list(public_data.keys())}")
    print(f"Public key exists: {public_data.get('public_key') is not None}")
    print(f"HMAC keys count: {len(public_data.get('hmac_keys', []))}")
    print(f"Encrypted rules: {list(public_data.get('encrypted_rules', {}).keys())}")
    
    print("\n✓ All tests passed!")
    
except Exception as e:
    import traceback
    print(f"\n✗ Error: {e}")
    print("\nTraceback:")
    print(traceback.format_exc())
