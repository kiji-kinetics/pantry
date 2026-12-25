---
title: How Gantry works
description: One small program in the shop joins the machines to Pantry. It sends facts out, and it takes only named tasks.
---

# How Gantry works

```mermaid
flowchart TB
    subgraph Shop["Your shop"]
        Sensors["Sensors"] --> Gateway["Shop gateway"]
        Machines["Machines"] <--> Gateway
        Safety["Safety controls of the machine"] --> Machines
    end
    Gateway <-->|"one connection, from the shop out"| Pantry["Kiji Pantry"]
    Pantry --> Page["Devices page"]
    Pantry --> Slack["Alerts in Slack"]
```

## The gateway

The gateway is a small program on a computer in the shop: a Mac with Apple silicon, or a
64-bit Linux computer. It reads the devices that you connect to it, and tells Pantry.

- The gateway opens the connection from the shop **out** to Pantry. You open no port in your
  router.
- The connection is encrypted. Each gateway has its own key, and you can stop it at any time.
- When the internet stops, the gateway still reads your sensors. It connects again by itself when
  it can, and tells Pantry [what happened in between](/gantry/sensors#when-the-internet-is-down).

## Facts go out

The gateway tells Pantry four facts about each device. Pantry keeps them apart, because each one
asks for another action.

| Fact       | The question that it answers           | Example                              |
| ---------- | -------------------------------------- | ------------------------------------ |
| Enrollment | Does the shop know this device?        | Pending, active, restricted, revoked |
| Connection | Does Pantry hear it now?               | Connected, quiet, offline            |
| Health     | What does the device say about itself? | OK, warning, fault                   |
| Work       | What does it do now?                   | Free, busy, result unknown           |

A device is **ready** only when all four are good. So a robot with a fault, or a robot that Pantry
cannot hear, gets no new task.

## Only named tasks come in

Pantry can send a task with a name, such as "move the tray to the oven". It cannot send a
movement, a speed or a voltage. The machine decides how to move, with its own limits.

Today, Pantry sends tasks to the robot simulator, and it prints on a receipt printer. From each
other device it only reads.

## Safety stays on the machine

The emergency stop, the guards and the speed limits are on the machine. Pantry cannot switch them
off. **Request pause** in Pantry stops new tasks. It does not stop a machine that
runs, and it does not replace the emergency stop.

## An unknown result stops the work

If the connection drops during a task, nobody knows if the tray moved. Pantry then marks the result
as unknown and gives the device no new task. A person looks at the machine and chooses **Mark as
checked**.
