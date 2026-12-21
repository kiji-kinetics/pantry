"""Local 3D preview. Measure floor envelopes and unobstructed access with MuJoCo."""
import json
import math
from http.server import BaseHTTPRequestHandler, HTTPServer

import mujoco as mj
import numpy as np


def box(row):
    if len(row) != 5 or not all(type(v) in (int, float) and abs(v) < 20 for v in row):
        raise ValueError
    x, z, width, depth, yaw = row
    if min(width, depth) < 0.01:
        raise ValueError
    return (f'<geom type="box" pos="{x} {-z} .4" '
            f'size="{width/2} {depth/2} .4" euler="0 0 {yaw}"/>')


def measure(rows):
    if not 2 <= len(rows) <= 48:
        raise ValueError
    geoms = ''.join(box(row) for row in rows)
    xml = ('<mujoco><compiler angle="radian"/><worldbody>' + geoms +
           '<body mocap="true"><geom type="box" size=".001 .001 .4"/></body>'
           '</worldbody></mujoco>')
    model = mj.MjModel.from_xml_string(xml)
    data = mj.MjData(model)
    mj.mj_forward(model, data)
    results = []
    for i, (x, z, width, depth, angle) in enumerate(rows):
        peers = [j for j in range(len(rows)) if j != i]
        gap, neighbor = min((mj.mj_geomDistance(model, data, i, j, 20, None), j) for j in peers)
        # Sweep a thin bar as wide as this cabinet across its front.
        # A 2 mm inset at each end excludes adjoining flush side faces.
        bar = len(rows)
        model.geom_size[bar, 0] = width / 2 - .002
        model.geom_rbound[bar] = np.linalg.norm(model.geom_size[bar])
        data.mocap_quat[0] = [math.cos(angle/2), 0, 0, math.sin(angle/2)]
        limit = 2.0
        blocker = None
        # Use bisection on an expanding box so a thin obstacle cannot be skipped.
        low, high = 0., limit
        for _ in range(13):
            length = (low + high) / 2
            offset = depth/2 + length/2
            model.geom_size[bar, 1] = length/2
            model.geom_rbound[bar] = np.linalg.norm(model.geom_size[bar])
            data.mocap_pos[0] = [x + math.sin(angle)*offset, -z - math.cos(angle)*offset, .4]
            mj.mj_forward(model, data)
            hits = [j for j in peers if mj.mj_geomDistance(model, data, bar, j, 3, None) < -1e-7]
            if hits:
                high, blocker = length, hits[0]
            else:
                low = length
        results.append(dict(gap=round(gap*1000, 2), neighbor=neighbor,
                            front=round(low*1000), blocker=blocker))
    return results


class Handler(BaseHTTPRequestHandler):
    def do_POST(self):
        if self.path != '/clearances' or self.headers.get('Origin') != 'http://127.0.0.1:5285':
            self.send_error(403)
            return
        try:
            size = int(self.headers.get('Content-Length', '0'))
            if not 0 < size < 16000:
                raise ValueError
            result = measure(json.loads(self.rfile.read(size)))
        except (ValueError, TypeError, KeyError, OverflowError):
            self.send_error(400)
            return
        payload = json.dumps(result).encode()
        self.send_response(200)
        self.send_header('Access-Control-Allow-Origin', 'http://127.0.0.1:5285')
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)


if __name__ == '__main__':
    HTTPServer(('127.0.0.1', 5297), Handler).serve_forever()
