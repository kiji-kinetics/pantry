"""Generate tight multi-part convex collision meshes (<=64 verts/hull) for FAIRINO FR5 & FR10.

Run via:
  uv run --with coacd --with trimesh --with scipy --with numpy \
    python scripts/bakery-robots/build_fairino_colliders.py

Reads unmodified manufacturer STLs under `assets/bakery-robots/vendor/fairino/meshes/`
and writes deterministic Wavefront OBJ convex hulls under:
  - `assets/bakery-robots/fairino-fr5/meshes/collision/`
  - `assets/bakery-robots/fairino-fr10/meshes/collision/`
plus a `manifest.json` comparing raw STL volume, single convex hull volume, and
decomposed multi-hull volume for every link.
"""

from __future__ import annotations

import json
from pathlib import Path

import coacd
import numpy as np
import trimesh

ROOT = Path(__file__).resolve().parents[2]
ASSETS = ROOT / "assets/bakery-robots"
VENDOR_MESHES = ASSETS / "vendor/fairino/meshes"

TARGETS = (
    ("fairino-fr5", "fairino5_v6"),
    ("fairino-fr10", "fairino10_v6"),
)

# Concave / stepped cast housings use CoACD multi-part convex hulls (<=64 verts/hull)
# to eliminate inner-bend and flange-step bridging; nearly convex links keep a single
# tight <=64-vertex hull. If decomposition does not beat single-hull volume, we keep
# a single <=64-vertex decimated convex hull so we never inflate an already-convex link.
LINK_CONFIG: dict[str, dict[str, float | int]] = {
    "base_link": {"max_hulls": 2, "threshold": 0.04, "max_vert": 64},
    "shoulder_link": {"max_hulls": 2, "threshold": 0.04, "max_vert": 64},
    "upperarm_link": {"max_hulls": 4, "threshold": 0.04, "max_vert": 64},
    "forearm_link": {"max_hulls": 4, "threshold": 0.04, "max_vert": 64},
    "wrist1_link": {"max_hulls": 2, "threshold": 0.04, "max_vert": 64},
    "wrist2_link": {"max_hulls": 2, "threshold": 0.04, "max_vert": 64},
    "wrist3_link": {"max_hulls": 1, "threshold": 0.08, "max_vert": 64},
}


def write_obj(path: Path, vertices: np.ndarray, faces: np.ndarray, header: str) -> None:
    lines = [f"# {header}"]
    for vx, vy, vz in vertices:
        lines.append(f"v {vx:.8g} {vy:.8g} {vz:.8g}")
    for f0, f1, f2 in faces:
        lines.append(f"f {int(f0) + 1} {int(f1) + 1} {int(f2) + 1}")
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def mesh_volume(vertices: np.ndarray, faces: np.ndarray) -> float:
    tris = vertices[faces]
    return abs(float(np.sum(np.einsum("ij,ij->i", tris[:, 0], np.cross(tris[:, 1], tris[:, 2]))) / 6.0))


def normalize_hull(verts: np.ndarray, faces: np.ndarray) -> tuple[np.ndarray, np.ndarray, float] | None:
    hull_tm = trimesh.Trimesh(vertices=verts, faces=faces, process=False).convex_hull
    hv = np.asarray(hull_tm.vertices, dtype=np.float64)
    hf = np.asarray(hull_tm.faces, dtype=np.int32)
    tris = hv[hf]
    sv = float(np.sum(np.einsum("ij,ij->i", tris[:, 0], np.cross(tris[:, 1], tris[:, 2]))) / 6.0)
    if sv < 0:
        hf = hf[:, ::-1]
        sv = -sv
    if sv < 1e-9 or len(hv) < 4:
        return None
    return hv, hf, sv


def decimate_single_hull(verts: np.ndarray, faces: np.ndarray, max_vert: int) -> tuple[np.ndarray, np.ndarray, float]:
    """Produce a single outer convex hull with <= max_vert vertices via CoACD decimation."""
    parts = coacd.run_coacd(
        coacd.Mesh(verts, faces),
        threshold=0.99,
        max_convex_hull=1,
        decimate=True,
        max_ch_vertex=max_vert,
        preprocess_mode="off",
        seed=42,
    )
    if parts:
        norm = normalize_hull(np.asarray(parts[0][0]), np.asarray(parts[0][1]))
        if norm is not None and len(norm[0]) <= max_vert:
            return norm
    # Fallback: furthest-point sample of convex hull vertices capped at max_vert
    ch = trimesh.Trimesh(vertices=verts, faces=faces, process=False).convex_hull
    pts = np.asarray(ch.vertices, dtype=np.float64)
    if len(pts) > max_vert:
        chosen = [0]
        dists = np.linalg.norm(pts - pts[0], axis=1)
        for _ in range(max_vert - 1):
            nxt = int(np.argmax(dists))
            chosen.append(nxt)
            dists = np.minimum(dists, np.linalg.norm(pts - pts[nxt], axis=1))
        pts = pts[chosen]
    ch2 = trimesh.PointCloud(pts).convex_hull
    norm = normalize_hull(np.asarray(ch2.vertices), np.asarray(ch2.faces))
    assert norm is not None
    return norm


def build_for_robot(slug: str, vendor_subdir: str) -> dict:
    out_dir = ASSETS / slug / "meshes" / "collision"
    out_dir.mkdir(parents=True, exist_ok=True)
    for old in out_dir.glob("*.obj"):
        old.unlink()

    coacd.set_log_level("error")
    summary: dict[str, object] = {
        "robot": slug,
        "vendor_meshes": f"../vendor/fairino/meshes/{vendor_subdir}",
        "links": {},
    }
    total_parts = 0
    for link, cfg in LINK_CONFIG.items():
        stl_path = VENDOR_MESHES / vendor_subdir / f"{link}.STL"
        tm = trimesh.load(str(stl_path), force="mesh")
        raw_verts = np.asarray(tm.vertices, dtype=np.float64)
        raw_faces = np.asarray(tm.faces, dtype=np.int32)
        stl_vol = mesh_volume(raw_verts, raw_faces)

        single_hull = tm.convex_hull
        single_vol = float(single_hull.volume)

        max_hulls = int(cfg["max_hulls"])
        max_vert = int(cfg["max_vert"])
        threshold = float(cfg["threshold"])

        normalized_parts: list[tuple[np.ndarray, np.ndarray, float]] = []
        if max_hulls == 1 or single_vol / max(stl_vol, 1e-12) < 1.12:
            # Already tightly convex (<12% inflation): keep a clean single <=64-vert hull.
            normalized_parts.append(decimate_single_hull(raw_verts, raw_faces, max_vert))
        else:
            parts = coacd.run_coacd(
                coacd.Mesh(raw_verts, raw_faces),
                threshold=threshold,
                max_convex_hull=max_hulls,
                decimate=True,
                max_ch_vertex=max_vert,
                preprocess_mode="auto",
                preprocess_resolution=32,
                mcts_max_depth=3,
                mcts_iterations=80,
                seed=42,
            )
            for pv, pf in parts:
                norm = normalize_hull(np.asarray(pv), np.asarray(pf))
                if norm is not None:
                    normalized_parts.append(norm)
            decomp_vol_try = sum(p[2] for p in normalized_parts)
            # Only keep multi-part if it strictly reduces volume inflation vs single hull.
            if not normalized_parts or decomp_vol_try >= single_vol * 0.98:
                normalized_parts = [decimate_single_hull(raw_verts, raw_faces, max_vert)]

        normalized_parts.sort(key=lambda item: tuple(np.round(item[0].mean(axis=0), 5)))

        part_records = []
        decomp_vol = 0.0
        for idx, (hv, hf, sv) in enumerate(normalized_parts):
            decomp_vol += sv
            fname = f"{link}.obj" if len(normalized_parts) == 1 else f"{link}__part{idx}.obj"
            write_obj(
                out_dir / fname,
                hv,
                hf,
                f"CoACD convex collision hull for {slug} {link} (<= {max_vert} verts); derived from vendor STL",
            )
            part_records.append(
                {
                    "file": f"meshes/collision/{fname}",
                    "vertices": int(len(hv)),
                    "faces": int(len(hf)),
                    "volume_cm3": round(sv * 1e6, 2),
                }
            )
        total_parts += len(part_records)
        summary["links"][link] = {
            "raw_stl_volume_cm3": round(stl_vol * 1e6, 2),
            "single_hull_volume_cm3": round(single_vol * 1e6, 2),
            "single_hull_inflation": round(single_vol / max(stl_vol, 1e-12), 3),
            "decomposed_volume_cm3": round(decomp_vol * 1e6, 2),
            "decomposed_inflation": round(decomp_vol / max(stl_vol, 1e-12), 3),
            "parts": part_records,
        }
        print(
            f"  {slug:12s} {link:14s}: {len(part_records)} hull(s) | "
            f"STL={stl_vol*1e6:7.1f} cm3 | single={single_vol/stl_vol:.2f}x -> decomp={decomp_vol/stl_vol:.2f}x | "
            f"verts={[p['vertices'] for p in part_records]}"
        )

    summary["total_collision_hulls"] = total_parts
    (out_dir / "manifest.json").write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")
    return summary


def main() -> None:
    for slug, subdir in TARGETS:
        print(f"Building CoACD collision hulls for {slug}...")
        build_for_robot(slug, subdir)


if __name__ == "__main__":
    main()
