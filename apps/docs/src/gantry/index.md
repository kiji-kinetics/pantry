---
title: What Gantry is
description: Kiji Gantry joins the machines of a bakery kitchen to Pantry. Devices and sensors today, robots later.
---

# What Gantry is

Kiji Gantry is the machine side of the kitchen. It joins the sensors and the
receipt printer of a shop to [Kiji Pantry](/pantry/), and it plays a shift in a simulator before the shift
starts. Later, it moves trays with a robot arm on a ceiling rail.

::: info No robot works in a shop today
The devices, the sensors, the alerts and the simulator work now. The robot arm works only in our
simulation. See [Robots and safety](/gantry/robots).
:::

![Simulation: an arm on a ceiling rail puts a tray of pastries into an oven](/screens/gantry-oven-load.webp)

## What works today

| Part                                  | State                                                         |
| ------------------------------------- | ------------------------------------------------------------- |
| [Devices](/gantry/devices)            | Works. One list of each machine, its state and its history    |
| [Sensors and alerts](/gantry/sensors) | Works. New: we still check the sensor models in real kitchens |
| [Simulator](/gantry/simulator)        | Works. Plays a bakery shift in the browser                    |
| Ovens and fridges                     | A sensor measures them. Pantry cannot switch them on or off   |
| Camera pictures on a fault            | Built in Pantry. No camera model is supported yet             |
| [Robot arm](/gantry/robots)           | Simulation only                                               |

## Where you find it

Gantry is a part of the Portal. Look for **Gantry** in the sidebar: it has **Simulator** and
**Devices**. You need no second account.

## Why in this order

A sensor in a fridge helps a shop on its first day, and it costs little. A robot needs a kitchen
that already reports its state. So the sensors come first, then the robots.

## Next

- [How Gantry works](/gantry/how-it-works)
- [Add your first gateway](/gantry/devices#add-a-gateway)
- [Try the simulator](https://pantry.kiji.sh/workflow-simulator), with no account
