---
title: Robots and safety
description: What the robot arm of Kiji Gantry can do today, what comes next, and which safety rules never change.
---

# Robots and safety

::: warning Simulation only
No Kiji robot works in a shop today, and no real arm has moved through Pantry. This page
describes the design and what we tested in simulation.
:::

## The idea

An arm hangs from a rail on the ceiling. It moves trays from the table to the oven, and from the oven
to the cooling rack. The floor stays free for the baker.

![Simulation: the arm takes a tray to the oven, next to the cooling rack](/screens/gantry-oven-load.webp)

The baker still makes the dough, shapes the pastry and decides when it is good. The arm does the hot,
heavy and repeated part.

## What we tested in simulation

- A full bake with one arm, the FAIRINO FR10: it loads the oven, waits, and unloads the trays to the
  rack. The bake time is an assumption.
- One cold tray, moved between the table, the rack and the oven with five arms: FAIRINO FR5 and FR10,
  FANUC CRX-10iA/L, Universal Robots UR5e and Dobot CR10.
- Faults: a lost connection, a stop during a task and a result that nobody knows.

The simulation has no measurements from a real arm yet. It shows that the plan can work, not that the
machine does.

## Who controls what

| The machine and its safety system          | Pantry                                |
| ------------------------------------------ | ------------------------------------- |
| Emergency stop, guards, speed limits       | Which task is next                    |
| Each movement                              | Who can start it, and who approved it |
| The decision to stop when a person is near | The record of what happened           |

- Pantry sends a task with a name. It never sends a movement.
- Pantry cannot switch off a safety control of the machine.
- A task starts only when the device is ready. See the
  [four facts](/gantry/how-it-works#facts-go-out).
- When a result is unknown, the work stops until a person checks the machine.

## What must happen before a robot works in a shop

1. The sensors and the devices of the kitchen report to Pantry each day.
2. One real arm does one task on a test bench.
3. A safety expert checks the machine, the rail and the room.
4. The arm works in the shop with a person next to it.

We give no date for these steps.
