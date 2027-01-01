"""Thermal loads for the folded tray and its restrained cooling study."""

import numpy as np


def panel_angles(edges):
    left, right = edges
    bend = (left + right) * 0.5
    twist = (left - right) * np.array([-0.095, 0.095]) / 0.4
    return bend, twist


class TrayCooling:
    def __init__(self, model, settings, temperatures):
        self.settings = settings
        self.deck = np.tile(temperatures, (2, 1)).astype(float)
        self.rim = self.deck.copy()
        self.rack = settings["room"]
        self.previous = np.zeros(3)
        sections = [
            model.body("baked_" + part).id for part in ("front", "tray", "rear")
        ]
        capacity = model.body_mass[sections] * settings["specific_heat"] / 2
        self.rim_capacity = capacity * settings["rim_fraction"]
        self.deck_capacity = capacity - self.rim_capacity
        self.set_angles = np.zeros((2, 2))
        self.hardening = np.zeros((2, 2))

    def free_angles(self):
        strain = self.deck - self.rim
        return (
            (strain[:, 1:2] + strain[:, [0, 2]])
            * np.array([-0.5, 0.5])
            * self.settings["bend_per_k"]
        )

    def exchange(self, dt, air, ambient, sink, contact):
        p = self.settings
        edge = (self.deck - self.rim) * p["rim_link"] / 2
        rails = (self.deck - sink) * contact
        power = (ambient - self.deck) * air * p["deck_area"] / 2 - edge - rails
        flow = np.diff(self.deck, axis=1) * p["deck_link"] / 2
        power[:, :-1] += flow
        power[:, 1:] -= flow
        across = (self.deck[1] - self.deck[0]) * p["across_link"]
        power[0] += across
        power[1] -= across
        self.deck += dt * power / self.deck_capacity
        rim_loss = (self.rim - ambient) * air * p["rim_area"] / 2
        self.rim += dt * (edge - rim_loss) / self.rim_capacity
        return rails.sum()

    def advance(self, dt, position, rack_impulse, weight):
        speed = np.linalg.norm(position - self.previous) / dt
        self.previous[:] = position
        travel = max(-position[1] - 0.198, abs(position[0]) - 0.25)
        if travel <= -0.15:
            return
        exposure = np.clip(
            (travel + np.array([0.15, 0.055, -0.055])) / [0.095, 0.11, 0.095], 0, 1
        )
        p = self.settings
        air = exposure * (p["air_still"] + p["air_motion"] * np.sqrt(speed))
        contact = p["rack_link"] * rack_impulse / (dt * weight)
        rails = self.exchange(dt, air, p["room"], self.rack, contact)
        self.rack += (
            dt * (rails - p["rack_air"] * (self.rack - p["room"])) / p["rack_capacity"]
        )

    def restrain(self, dt):
        p = self.settings
        metal = (self.deck + self.rim) / 2
        temperature = (metal[:, 1:2] + metal[:, [0, 2]]) / 2
        fraction = np.clip((temperature - p["room"]) / (180 - p["room"]), 0, 1)
        limit = (
            p["yield_cold"]
            + fraction * (p["yield_hot"] - p["yield_cold"])
            + self.hardening
        )
        error = -self.set_angles - self.free_angles()
        excess = error - np.clip(error, -limit, limit)
        change = excess * (1 - np.exp(-dt / p["relaxation_s"]))
        self.set_angles += change
        self.hardening += p["hardening"] * np.abs(change)

    def condition(self, cycles):
        p = self.settings
        room = p["room"]
        fixture = np.array(p["fixture_link"])
        history = []
        for _ in range(cycles):
            for _ in range(900):
                self.exchange(1.0, 38, 180, room, 0)
            for _ in range(160):
                self.exchange(0.25, p["air_still"], room, room, fixture)
                self.restrain(0.25)
            for _ in range(1800):
                self.exchange(1.0, 18, room, room, 0)
            if max(self.deck.max(), self.rim.max()) > room + 0.1:
                raise RuntimeError("Tray still warm during cold inspection")
            bend, twist = panel_angles(self.set_angles)
            history.append({"bend": bend.tolist(), "twist": twist.tolist()})
        return history

    def frame(self):
        bend, twist = panel_angles(self.free_angles())
        residual_bend, residual_twist = panel_angles(self.set_angles)
        return {
            "deckC": self.deck.mean(axis=0).tolist(),
            "rimC": self.rim.mean(axis=0).tolist(),
            "rackC": self.rack,
            "freeBend": bend.tolist(),
            "freeTwist": twist.tolist(),
            "setBend": residual_bend.tolist(),
            "setTwist": residual_twist.tolist(),
        }
