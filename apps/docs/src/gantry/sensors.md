---
title: Sensors and alerts
description: Measure the temperature of a fridge, watch a door, and get an alert in Slack before the food is lost.
---

# Sensors and alerts

A sensor measures. You set the limit. Slack tells you when the limit is passed.

::: info New
The software works from the sensor to the Slack alert in our tests. We still check the sensor models
in real kitchens. Do not use it as your only food-safety record yet.
:::

## Which sensors

| Kind            | Good for                               | Models                                                                     |
| --------------- | -------------------------------------- | -------------------------------------------------------------------------- |
| Wi-Fi (ESPHome) | A few sensors near the router          | M5Stack ATOM Lite with a room sensor (ENV III) or a fridge probe (DS18B20) |
| Radio (LoRaWAN) | Cold rooms, cellars, long battery life | SenseCAP S2101 and S2107, Milesight EM300-TH and EM300-MCS (door)          |

A LoRaWAN sensor also needs a LoRaWAN gateway in the shop, such as the SenseCAP M2.

## Add a sensor

You need a [gateway](/gantry/devices#add-a-gateway) and a Slack channel for the alerts. You
chose this channel in the [setup](/pantry/get-started#_4-connect-slack). With no channel, a problem
shows only on the **Devices** page.

The first sensor also needs a setup of the board and of the gateway. This is not a
self-service step yet, so ask us, and we do it with you.

After that:

1. Turn the sensor on. A Wi-Fi sensor shows on the **Devices** page by itself.
2. Confirm it, and give it a name that your staff know.
3. Set its limits.

## Set a limit

An admin opens the sensor and chooses its **Limits**.

- **A measure**: above or below a value, for a number of minutes. Example: above 8 °C for
  20 minutes. A short time with the door open then gives no alert.
- **A door**: how many minutes it can stay open.

The gateway in the shop judges the limits. The page says when it has the new ones.

## What tells you

| What happens                                                | In Pantry       | In Slack                     |
| ----------------------------------------------------------- | --------------- | ---------------------------- |
| A limit is passed, or a door is open for too long           | Needs attention | At once, day and night       |
| A Wi-Fi sensor loses its power or its Wi-Fi                 | Warning         | After 5 minutes              |
| A sensor sends nothing: 5 minutes for Wi-Fi, 35 for LoRaWAN | Warning         | After 5 more minutes         |
| The battery is below 20 %                                   | Warning         | After 5 minutes              |
| The gateway is offline                                      | Needs attention | In shop hours, after a delay |

One problem makes one card in Slack. When the problem ends, the same card says so.

## When the internet is down

The gateway still reads your sensors and judges their limits. But no sensor alert can go out until
the connection returns. Then the gateway tells Pantry what happened, with the true times:

- **A problem that still stands** gives its alert at once, and the card says when it started.
- **A problem that is over** gives one card in Slack. The card says from when to when it lasted, so
  you can decide if the food is still good. A warning shorter than 5 minutes gives no card.
- **The readings** go to the minutes in which the sensors sent them.

The gateway keeps this in its memory. If its computer loses power or restarts in the outage, what
it saw before that is lost. So put the gateway and the router on a power supply with a battery.

## What Pantry keeps

Pantry keeps one value for each minute for 7 days, and each change of state for 90 days.
