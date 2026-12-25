---
title: Devices
description: Add a gateway, confirm the devices of the shop, and read their state, history and faults.
---

# Devices

The **Devices** page lists each machine of the shop: gateways, sensors, kitchen machines, menu
screens, shop Macs and payment terminals.

![The Devices page with 14 devices. A bar shows how many are ready, busy or need attention](/screens/devices.webp)

## Add a gateway

You need an admin role and a computer that stays on in the shop: a Mac with Apple silicon, or a
64-bit Linux computer. On a Mac, stay signed in: the gateway runs only while you are.

1. Open **Gantry › Devices** and choose **Add gateway**.
2. Give it a name and a location. Pantry shows one command with a one-time code.
3. Run the command on the computer in the shop within 15 minutes.
4. The gateway shows as connected. Each device that you connect to it then shows as pending.

The code works one time. If it is too old, choose **Add gateway** again.

## Confirm a new device

A new device waits until an admin confirms it.

1. Open the device.
2. Compare the serial number with the label on the machine.
3. Give it a name that your staff know, such as "Fridge, back room", and a station.

This only adds the device to the list. No machine moves.

## Read a device

Each row shows the state. The row of a gateway or a kitchen device also shows the last hour of its
main measure and a strip of the last 24 hours. A viewer sees the state only.
**Needs attention** shows only the devices with a problem.

![A deck oven with a fault. The chart shows that its temperature falls after the fault](/screens/device-fault.webp)

Open a device to see:

- what it says about the fault, in its own words
- a chart of each measure for the last two hours
- its model, serial number and gateway
- its activity: each change of state, and who did what

Pantry keeps the measures for 7 days, and the changes and faults for 90 days.

## Act on a device

| Action              | What it does                                                                    | Who      |
| ------------------- | ------------------------------------------------------------------------------- | -------- |
| **Request pause**   | Stops new tasks for the device                                                  | Operator |
| **Resume**          | Lets new tasks start again                                                      | Operator |
| **Mark as checked** | Says that a person looked at the machine after an unknown result                | Operator |
| **Restrict**        | Blocks the device, with a reason. Only an admin can choose **Lift restriction** | Operator |
| **Revoke access**   | Removes the device or the gateway. Its key stops at once                        | Admin    |

A sensor takes no task, so it has no **Request pause**. The emergency stop stays on the machine.

## Alerts

The alerts go to the Slack channel of the [setup](/pantry/get-started#_4-connect-slack). With no
channel, a problem shows only on this page.

## When the gateway is silent

A gateway is **quiet** after 90 seconds with no message, and **offline** after 3 minutes. In shop
hours, Pantry then sends an alert to Slack. **Alert times** sets how long Pantry waits: 5 minutes,
if you do not change it.

Outside the shop hours, Pantry sends no alert for an offline gateway. So a power cut at night
reaches Slack when the shop opens.

## Ask Sous Chef

"Which devices need attention?" and "How warm was the fridge last night?" are good questions. Sous Chef
can also pause a device. A restriction, a resume or a new limit waits for the yes of a person.
