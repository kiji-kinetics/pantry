# Reads each receipt photo once with a real model through the claude CLI,
# with the product's instructions and prompt. Writes <out>/<model>/NN.json.
import json, os, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
photos, promptfile, model, out = sys.argv[1:5]
p = json.load(open(promptfile))
os.makedirs(f"{out}/{model}", exist_ok=True)
files = sorted(f for f in os.listdir(photos) if f.endswith(".jpg"))
def read(f):
    target = f"{out}/{model}/{f[:-4]}.json"
    if os.path.exists(target):
        return f, "kept"
    text = (p["instructions"] + "\n\n" + p["prompt"] +
            f"\n\nThe image is the file {photos}/{f}. Read it with the Read tool, then answer with the JSON object only.")
    r = subprocess.run(["claude", "-p", text, "--model", model, "--output-format", "json",
                        "--allowedTools", "Read", "--permission-mode", "dontAsk"],
                       stdin=subprocess.DEVNULL, capture_output=True, text=True, cwd=out, timeout=300)
    json.dump({"returncode": r.returncode, "stdout": r.stdout, "stderr": r.stderr[-2000:]}, open(target, "w"))
    return f, r.returncode
with ThreadPoolExecutor(6) as pool:
    for f, code in pool.map(read, files):
        print(f, code, flush=True)
