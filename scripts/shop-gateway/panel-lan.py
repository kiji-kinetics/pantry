"""Run a private MQTT → shop-gateway → HTTPS panel journey on loopback.

Only Pantry's grant endpoint and the physical sensor and panel are fixtures.
Run with python3 scripts/shop-gateway/panel-lan.py. The journey uses a temporary gateway configuration.
"""
from contextlib import closing, contextmanager
from hashlib import sha256
from http.client import HTTPSConnection
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import argparse
import json
import os
from pathlib import Path
import secrets
import shutil
import socket
import ssl
import subprocess
import tempfile
import threading
import time

ROOT = Path(__file__).resolve().parents[2]
OUTPUT = ROOT / "output/guition/lan-report.json"
HOST = "127.0.0.1"
TOKEN = secrets.token_hex(32)
CREDENTIAL = secrets.token_hex(24)
PANEL = "panel_" + secrets.token_hex(12)
PASSWORD = secrets.token_hex(12)
BINDING = {"sourceKey": "esphome:kiji-bench", "measure": "humidity", "unit": "%"}
GRANT = {
    "id": PANEL,
    "revision": 3,
    "hash": sha256(TOKEN.encode()).hexdigest(),
    "bindings": [BINDING, None],
}


class Pantry(BaseHTTPRequestHandler):
    def do_GET(self):
        # No Pantry websocket. Sensor monitoring must work during the outage.
        self.send_error(503)

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        if (self.headers.get("Authorization") != f"Bearer {CREDENTIAL}"
                or self.path != "/v1/device-gateways/panels"
                or body != self.server.registration):
            self.send_error(400)
            return
        self.server.registered.set()
        code, grants = self.server.answer
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(json.dumps({"grants": grants}).encode())

    def log_message(self, *args):
        pass


def packet_string(text):
    data = text.encode()
    return len(data).to_bytes(2, "big") + data


def mqtt_send(client, command, body):
    if len(body) >= 128:
        raise ValueError("This fixture only sends short MQTT packets.")
    client.sendall(bytes((command, len(body))) + body)


def connect(port):
    client = socket.create_connection((HOST, port), timeout=2)
    # MQTT 3.1.1, clean session, user, password, and offline will.
    payload = b"".join(map(packet_string, (
        "bench", "kiji-bench/status", "offline", "pantry", PASSWORD,
    )))
    mqtt_send(client, 0x10, packet_string("MQTT") + b"\x04\xc6\x00\x3c" + payload)
    if client.recv(4, socket.MSG_WAITALL) != b"\x20\x02\x00\x00":
        raise RuntimeError("Broker refused the sensor")
    return client


def publish(client, humidity):
    for name, value in (("temperature", 23.4), ("humidity", humidity)):
        topic = packet_string(f"kiji-bench/sensor/{name}/state")
        mqtt_send(client, 0x30, topic + str(value).encode())


def request(tls, token=TOKEN, method="GET"):
    with closing(HTTPSConnection(HOST, 8443, context=tls, timeout=2)) as connection:
        connection.request(method, "/v1/panel", headers={"Authorization": f"Bearer {token}"})
        response = connection.getresponse()
        return response.status, json.load(response)


def wait_for(read, matches, timeout=6):
    deadline = time.monotonic() + timeout
    last = None
    while time.monotonic() < deadline:
        try:
            last = read()
            if matches(last):
                return last
        except ConnectionError as error:
            last = str(error)
        time.sleep(0.1)
    raise RuntimeError(f"Expected response never arrived. Last response: {last}")


def visible(tls, expected):
    def matches(reply):
        status, body = reply
        if status != 200 or body["revision"] != 3 or body["panelId"] != PANEL:
            return False
        first, second = body["facts"]
        if second is not None:
            raise RuntimeError("Unbound panel position exposed data.")
        if isinstance(expected, str):
            return first == {"kind": "state", "state": expected}
        if first["kind"] != "value":
            return False
        points = first["points"]
        if any(point["value"] == 23.4 for point in points):
            raise RuntimeError("Unpublished temperature leaked into the feed.")
        return points[-1]["value"] == expected and abs(time.time() - points[-1]["at"]/1000) < 5

    reply = wait_for(lambda: request(tls), matches)[1]
    return {"at": int(time.time()), "reply": reply}


@contextmanager
def gateway(folder, server, binary):
    server.registered.clear()
    with subprocess.Popen(
        [binary, "run"], cwd=folder,
        env=dict(os.environ, HOME=str(folder), PANTRY_GATEWAY_HOME=str(folder)),
        stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True,
    ) as process:
        try:
            if not server.registered.wait(5):
                raise RuntimeError("Gateway did not register the expected endpoint and CA")
            yield
        except Exception:
            process.terminate()
            print(process.communicate(timeout=5)[1])
            raise
        finally:
            process.terminate()
            process.wait(timeout=5)


def journey(folder, server, binary):
    checks = {}
    env = dict(os.environ, PANTRY_GATEWAY_HOME=str(folder))
    subprocess.run([ROOT / "services/shop-gateway/setup-panels.sh", HOST], env=env, check=True)
    ca = folder / "panel-ca.pem"
    server.registration = {"origin": f"https://{HOST}:8443", "ca": ca.read_text()}
    server.registered = threading.Event()
    server.answer = (200, [GRANT])
    threading.Thread(target=server.serve_forever, daemon=True).start()
    tls = ssl.create_default_context(cafile=ca)
    with socket.socket() as listener:
        listener.bind((HOST, 0))
        port = listener.getsockname()[1]
    sensors = {
        "listen": {"host": HOST, "port": port, "username": "pantry", "password": PASSWORD},
        "sensors": [{
            "name": "Bench", "esphome": "kiji-bench", "readings": ["temperature", "humidity"],
            "silentMinutes": 0.05, "limits": [{"measure": "humidity", "above": 80, "minutes": 0}],
        }],
    }
    (folder / "url").write_text(f"http://{HOST}:{server.server_port}")
    (folder / "credential").write_text(CREDENTIAL)
    (folder / "sensors.json").write_text(json.dumps(sensors))
    cache = folder / "panel-grants.json"
    with gateway(folder, server, binary):
        checks["wrongToken"] = request(tls, secrets.token_hex(32))[0]
        checks["commandRefused"] = request(tls, method="POST")[0]
        if checks["wrongToken"] != 401 or checks["commandRefused"] != 404:
            raise RuntimeError("The panel endpoint accepted an invalid request.")
        with connect(port) as client:
            publish(client, 63)
            checks["humidityOnly"] = visible(tls, 63)
            checks["silentSensor"] = visible(tls, "stale")
            publish(client, 85)
            checks["limitExceeded"] = visible(tls, "fault")
            publish(client, 64)
            checks["recovered"] = visible(tls, 64)
        checks["mqttWill"] = visible(tls, "offline")
        if cache.stat().st_mode & 0o077 or TOKEN in cache.read_text():
            raise RuntimeError("Insecure grant cache.")
    # The server cannot renew these grants and the previous measurements are gone.
    server.answer = (503, [])
    with gateway(folder, server, binary):
        checks["restartBeforeSample"] = visible(tls, "missing")
        with connect(port) as client:
            publish(client, 67)
            checks["outage"] = visible(tls, 67)
            server.answer = (200, [])
            checks["revoked"] = wait_for(lambda: request(tls)[0], lambda status: status == 401, 35)
    server.answer = (200, [GRANT])
    with gateway(folder, server, binary):
        visible(tls, "missing")
    old = json.loads(cache.read_text())
    old["saved"] -= 86401
    cache.write_text(json.dumps(old))
    server.answer = (503, [])
    with gateway(folder, server, binary):
        checks["expired"] = request(tls)[0]
        if checks["expired"] != 401:
            raise RuntimeError("Gateway restored an expired grant.")
    server.answer = (403, [])
    with gateway(folder, server, binary):
        wait_for(cache.exists, lambda exists: not exists)
        checks["gatewayDenied"] = request(tls)[0]
        if checks["gatewayDenied"] != 401:
            raise RuntimeError("Gateway kept grants after access ended.")
    return checks


def replay_display(renderer, checks, folder):
    # Use the exact HTTPS replies. The first slot is the only authorised
    # sensor. The other slot is a local timer and must stay independent.
    layout = json.loads(Path(__file__).with_name("bench-panel.json").read_text())
    layout["panelId"] = PANEL
    layout["revision"] = GRANT["revision"]
    humidity, timer = layout["widgets"][1:3]
    humidity["rect"] = {"x": 16, "y": 56, "width": 448, "height": 196}
    timer["rect"] = {"x": 16, "y": 268, "width": 448, "height": 196}
    layout["widgets"] = [humidity, timer]
    layout.pop("facts")
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / "replay.json"
    path.write_text(json.dumps({"layout": layout, "checks": checks}, indent=2))
    subprocess.run([renderer.resolve(), path], cwd=folder, check=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--renderer", type=Path, help="Replay the HTTPS responses through the native Guition renderer")
    parser.add_argument("--gateway", type=Path, help="Check this gateway executable instead of building a debug binary")
    args = parser.parse_args()
    source = args.gateway
    if source is None:
        subprocess.run(["cargo", "build", "--locked", "-p", "shop-gateway"], cwd=ROOT, check=True)
        source = ROOT / "target/debug/shop-gateway"
    with tempfile.TemporaryDirectory() as temp:
        folder = Path(temp)
        binary = folder / "shop-gateway"
        shutil.copy2(source, binary)
        digest = sha256(binary.read_bytes()).hexdigest()
        output = OUTPUT
        if args.gateway:
            output = OUTPUT.parent / "gateway-preflight" / digest / OUTPUT.name
        output.parent.mkdir(parents=True, exist_ok=True)
        report = {"gatewaySha256": digest, "result": "failed"}
        try:
            with ThreadingHTTPServer((HOST, 0), Pantry) as server:
                evidence = journey(folder, server, binary)
            if args.renderer:
                replay_display(args.renderer, evidence, output.parent / "gateway-display")
            report.update(result="passed", checks=evidence, displayReplay=bool(args.renderer))
        except RuntimeError as error:
            report["reason"] = str(error).split("Last response:")[0].strip()
            raise
        finally:
            output.write_text(json.dumps(report, indent=2) + "\n")
            print(output)
