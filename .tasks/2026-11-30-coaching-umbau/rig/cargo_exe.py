import json
import sys

target = sys.argv[1]
found = None
for line in sys.stdin:
    try:
        message = json.loads(line)
    except ValueError:
        continue
    if message.get("reason") == "compiler-artifact" and message.get("executable"):
        if message.get("target", {}).get("name") == target:
            found = message["executable"]
    if message.get("reason") == "build-finished" and not message.get("success"):
        sys.exit(1)
if not found:
    sys.exit(1)
print(found)
