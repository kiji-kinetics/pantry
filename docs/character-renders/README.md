# Simulator Character Renders, Variants & Rigging

Reference renders, animation loops, and rigging documentation for the Studio
Ghibli-styled 3D characters shipped in the Workflow Simulator
(`human-patissier-male.glb` and `human-patissier-female.glb`, pinned in
[`repo-binaries.json`](../../repo-binaries.json) and driven by
[`figure-palettes.ts`](../../areas/kitchen/ui/features/workflow-simulator/spatial/figure-palettes.ts),
[`figure-cel-look.ts`](../../areas/kitchen/ui/features/workflow-simulator/spatial/figure-cel-look.ts),
and
[`human-worker-figure.ts`](../../areas/kitchen/ui/features/workflow-simulator/spatial/human-worker-figure.ts)).

## Showcase Sheets

### Hero Staff & Visitor Crowd Lineup

![Hero staff and visitor crowd lineup](./crowd-lineup.png)

### Faces from the front and above

The hair and apron meshes store highlights and folds in the `_TONE` vertex attribute.
The simulator applies this paint to each character’s hair and apron colours.
The brass studs share the apron rig. The hair uses its surface normals for the outline.

![Front, overhead and blink portraits in the simulator renderer](./blink-portraits.png)

### Walk Stride (`apron_front`) & Seated Café Bench Poses

![Walk stride with flat apron panel and seated café bench poses](./poses-apron-sit.png)

### Live Production Floor (`pantry.kiji.sh`)

![Live production floor with seated café bench customer and working baker](./live-seated.png)

## 17-Bone Rigging & Animation Loops

### 17-Bone Skeleton X-Ray

![17-bone skeleton X-ray projected directly from the shipped GLBs](./rig-17-bone-xray.png)

### Walk Cycle & `apron_front` Cloth Follow

![Looping walk cycle showing the flat apron_front cloth panel](./anim-walk-apron.gif)

### Carrying Batter Bowl & Working at Station

![Looping carry batter bowl with per-model offset and station work with blink](./anim-work-carry.gif)

### Stand-to-Seated Bench Blend, 40/60 Head Glance & Ghibli Blink

![Looping stand to seated bench blend, 40/60 neck and head glance, and Ghibli blink](./anim-sit-blink.gif)

### Bone Hierarchy (`human_armature`)

```text
pelvis (root; walk drop -|sin(phase)| * 0.018 m; seated Y = 0.508 m male / 0.528 m female)
├── spine
│   ├── neck (40% slerp of neckPivot glance/nod)
│   │   └── head (60% slerp of neckPivot glance/nod)
│   ├── left_shoulder  -> left_elbow  -> left_wrist
│   └── right_shoulder -> right_elbow -> right_wrist
├── left_hip   -> left_knee  -> left_ankle
├── right_hip  -> right_knee -> right_ankle
└── apron_front (#17; forward cloth plane: 0.90x fwd hip in walk -> 1.00x in sit)
```

### Rigging & Motion Contract

| Mechanism                     | Implementation                                                                                                                                   | Purpose                                                                                                                                                  |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **17th bone (`apron_front`)** | `forwardHipX = min(leftHipX, rightHipX, 0)` with piecewise follow (`0.90x` in walk ramping to `1.00x` in sit)                                    | Moves the entire front apron skirt and pocket as one flat cloth panel ahead of whichever thigh swings forward — zero pocket shear or thigh poke-through. |
| **Smooth pose blending**      | Exponential quaternion `slerp` with `tau = 60 ms` (~180 ms to 95% settle) for limbs and `tau = 55 ms` for facing yaw                             | Eliminates hard snapping across walk, work, carry, idle, and seated bench transitions.                                                                   |
| **40% / 60% cervical split**  | `neck` receives `slerp(I, neckPivot, 0.4)` and `head` receives `slerp(I, neckPivot, 0.6)` (clamped to `±0.45 rad` yaw, `±0.25 rad` pitch)        | Prevents stiff doll-like head pivots during station glances and café seating.                                                                            |
| **Per-model offsets**         | `CARRY_OFFSET_BY_MODEL` (`+111.6 mm` male / `+28.8 mm` female) and `SIT_PELVIS_Y_BY_MODEL` (`0.508 m` / `0.528 m`)                                 | Centers carried vessels between each model's hands and keeps soles flat at `y = 0` on café benches despite the 10 cm height difference.                |
| **Ghibli face blinking**      | Deterministic per-figure cadence (`3.2–5.5 s` interval, `120–140 ms` closed) toggling `mesh_face` + `mesh_lash_ink` off and `mesh_face_blink` on | Adds lifelike cadence with zero extra bones or morph targets; pauses cleanly under `reducedMotion` or simulation pause.                                  |

## Shipped Asset Metrics

The male baker measures 1.75 m and the female baker measures 1.65 m from the soles to the hair. The beret adds about 2 cm.

| Asset                                             | File size           | Triangles | Bones                        | Face rig                         | SHA-256 (R2 pin)      |
| ------------------------------------------------- | ------------------- | --------- | ---------------------------- | -------------------------------- | --------------------- |
| `assets/bakery-living/human-patissier-male.glb`   | 0.92 MB (922,528 B) | 23,601    | 17 (16 core + `apron_front`) | Open + Blink (`mesh_face_blink`) | `f62166e95161b6b6...` |
| `assets/bakery-living/human-patissier-female.glb` | 0.98 MB (984,196 B) | 25,969    | 17 (16 core + `apron_front`) | Open + Blink (`mesh_face_blink`) | `ed6e1c45cfbd0dc5...` |

## Saved Character Variants

All 12 first-cycle cast looks (Hero Bakers 0–1 plus deterministic Visitors 0–9,
covering every coat, scarf, and visitor hair shade in
[`figure-palettes.ts`](../../areas/kitchen/ui/features/workflow-simulator/spatial/figure-palettes.ts))
are saved under [`variants/`](./variants/):

| Variant        | Model  | Role    | Coat / Apron                                       | Scarf                  | Hair                        | Render                                                                                                              |
| -------------- | ------ | ------- | -------------------------------------------------- | ---------------------- | --------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Baker 0 (Hero) | Male   | Staff   | Cream shirt + Blue apron (`#3F72AF`)               | —                      | Hero Espresso (`#43312A`)   | [`baker-0-male-hero.png`](./variants/baker-0-male-hero.png)                                                         |
| Baker 1 (Hero) | Female | Staff   | Cream shirt + Terracotta apron (`#B5543C`) + Beret | —                      | Hero Chestnut (`#9A5331`)   | [`baker-1-female-hero.png`](./variants/baker-1-female-hero.png)                                                     |
| Visitor 0      | Female | Visitor | Camel (`#C29B70`)                                  | Cream (`#F3ECE0`)      | Dark Chestnut (`#55301F`)   | [`visitor-0-female-camel-cream-dark-chestnut.png`](./variants/visitor-0-female-camel-cream-dark-chestnut.png)       |
| Visitor 1      | Male   | Visitor | Forest (`#4B6358`)                                 | Ochre (`#D8A84E`)      | Chestnut (`#6E4129`)        | [`visitor-1-male-forest-ochre-chestnut.png`](./variants/visitor-1-male-forest-ochre-chestnut.png)                   |
| Visitor 2      | Female | Visitor | Plum (`#8C584C`)                                   | Oat (`#DCCBB5`)        | Honey (`#B3824F`)           | [`visitor-2-female-plum-oat-honey.png`](./variants/visitor-2-female-plum-oat-honey.png)                             |
| Visitor 3      | Male   | Visitor | Camel (`#C29B70`)                                  | Terracotta (`#C46B4E`) | Near Black (`#2A201C`)      | [`visitor-3-male-camel-terracotta-black.png`](./variants/visitor-3-male-camel-terracotta-black.png)                 |
| Visitor 4      | Female | Visitor | Navy (`#3B4D6B`)                                   | Ochre (`#D8A84E`)      | Deep Brown (`#3A2A22`)      | [`visitor-4-female-navy-ochre-deep-brown.png`](./variants/visitor-4-female-navy-ochre-deep-brown.png)               |
| Visitor 5      | Male   | Visitor | Plum (`#8C584C`)                                   | Sage (`#99AB8C`)       | Light Brown (`#8A6446`)     | [`visitor-5-male-plum-sage-light-brown.png`](./variants/visitor-5-male-plum-sage-light-brown.png)                   |
| Visitor 6      | Female | Visitor | Forest (`#4B6358`)                                 | Terracotta (`#C46B4E`) | Oat-Silver (`#A3988C`)      | [`visitor-6-female-forest-terracotta-oat-silver.png`](./variants/visitor-6-female-forest-terracotta-oat-silver.png) |
| Visitor 7      | Male   | Visitor | Navy (`#3B4D6B`)                                   | Cream (`#F3ECE0`)      | Pewter-Silver (`#948E86`)   | [`visitor-7-male-navy-cream-pewter-silver.png`](./variants/visitor-7-male-navy-cream-pewter-silver.png)             |
| Visitor 8      | Female | Visitor | Camel (`#C29B70`)                                  | Sage (`#99AB8C`)       | Hazelnut (`#7A5C46`)        | [`visitor-8-female-camel-sage-hazelnut.png`](./variants/visitor-8-female-camel-sage-hazelnut.png)                   |
| Visitor 9      | Male   | Visitor | Forest (`#4B6358`)                                 | Oat (`#DCCBB5`)        | Salt-and-Pepper (`#625852`) | [`visitor-9-male-forest-oat-salt-pepper.png`](./variants/visitor-9-male-forest-oat-salt-pepper.png)                 |

## Summary of Shipped Character Upgrades

1. **Rigging & Blinking:** Added the 17th bone (`apron_front`) so the apron skirt and pocket swing cleanly as one flat cloth panel during strides instead of shearing across thighs, paired with lossless Ghibli closed-eye `mesh_face_blink` plates synced with `mesh_lash_ink` toggling at randomized per-character intervals.
2. **Pose & Animation:** Added smooth quaternion pose blending across state transitions, subtle ambient head glances, per-gender carry tray offsets, and a dedicated seated café bench posture for waiting customers.
3. **Mesh Performance:** Reduced triangles by ~50% (preserving head, face, and silhouette fidelity via targeted interior hair/body decimation) and kept both GLB payloads under 1 MB with the cel-shaded ink look intact.
4. **Crowd Variety:** Expanded deterministic visitor palettes across 4 coats, 5 contrast-checked scarves (cream, ochre, sage, oat, terracotta), and 5 brow-safe hair shades per model including warm pewter-silver and oat-silver regulars, plus subtle alternate hair shades for extra staff (`workerIndex >= 2`).
