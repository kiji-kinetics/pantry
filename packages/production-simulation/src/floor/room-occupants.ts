// Where the workers and the customers stand in the room at one time of a shift
// (Refactor 18, step 10, F48). The functions read the run and the orders; the
// page gives the positions of its open floor plan through `RoomGeometry`, and
// it writes the customer status in its own language.

import type { StationId } from "@kiji-kinetics/bakery-model/bakery";
import type { ApplianceId, AppliancePose } from "./appliance-catalogue";
import { plan61ASubstepAt } from "../recipes/bakery/plan-61a-substeps";
import type { Run } from "../recipes/bakery/schedule-types";
import type { VitrineCustomerOrder } from "../recipes/bakery/vitrine-types";

type RoomPoint = readonly [number, number];

/** A place to stand and the point to face from it. */
type RoomStand = Readonly<{ point: RoomPoint; facingTarget: RoomPoint }>;

type StorefrontPoints = Readonly<{
  doorThreshold: RoomPoint;
  doorFacing: RoomPoint;
  vitrineStand: RoomStand;
  benchStand: RoomStand;
}>;

/** The positions of the open floor plan that the room states read. */
export type RoomGeometry = Readonly<{
  /** A point on the walk from `from` to `to`, at `u` from 0 to 1. */
  walk(from: RoomPoint, to: RoomPoint, u: number): RoomPoint;
  handoff(id: ApplianceId): RoomPoint;
  localHandoff(id: ApplianceId, lateralOffset: number): RoomStand;
  pose(id: ApplianceId): AppliancePose;
  workerReady(workerIndex: number): RoomPoint;
  coldStorage(): RoomStand;
  washSink(): RoomStand;
  vitrine(): RoomStand;
  storefront(): StorefrontPoints;
}>;

/** What a customer does; the page writes it as text. */
export type CustomerStatus =
  | Readonly<{
      kind:
        | "arriving"
        | "placing"
        | "walking"
        | "waiting"
        | "returning"
        | "receiving"
        | "seated"
        | "departing";
    }>
  | Readonly<{ kind: "brewing" | "enjoying"; beverage: string }>;

export type WorkerRoomState = Readonly<{
  x: number;
  z: number;
  priority: number;
  walking: boolean;
  working: boolean;
  carrying: boolean;
  facingTarget: readonly [number, number];
}>;

export type CustomerRoomState = WorkerRoomState &
  Readonly<{
    orderId: string;
    channelLabel: string;
    status: CustomerStatus;
  }>;

export function customerRoomStatesAt(
  orders: readonly VitrineCustomerOrder[],
  time: number,
  reduced: boolean,
  room: RoomGeometry,
  maxVisitors: number,
): readonly CustomerRoomState[] {
  const pts = room.storefront();
  const results: CustomerRoomState[] = [];

  for (const ord of orders) {
    if (results.length >= maxVisitors) break;
    const enterStart = Math.max(0, ord.orderedAt - 90);
    const serviceEnd =
      ord.fulfilledAt !== null
        ? ord.fulfilledAt > ord.orderedAt
          ? ord.fulfilledAt + 60
          : Math.max(ord.orderedAt + 210, ord.brewEnd + 60)
        : Infinity;
    const leaveEnd = serviceEnd + 90;
    const maxWaitEnd = ord.orderedAt + 900;
    if (
      time < enterStart ||
      (Number.isFinite(leaveEnd) ? time > leaveEnd : time > maxWaitEnd)
    ) {
      continue;
    }

    if (time < ord.orderedAt) {
      const u = reduced
        ? 1
        : clamp(
            (time - enterStart) / Math.max(1, ord.orderedAt - enterStart),
            0,
            1,
          );
      const pt = room.walk(pts.doorThreshold, pts.vitrineStand.point, u);
      const ahead = room.walk(
        pts.doorThreshold,
        pts.vitrineStand.point,
        Math.min(1, u + 0.08),
      );
      results.push({
        x: pt[0],
        z: pt[1],
        priority: 1,
        walking: !reduced && u > 0 && u < 1,
        working: false,
        carrying: false,
        facingTarget:
          Math.hypot(ahead[0] - pt[0], ahead[1] - pt[1]) > 1e-3
            ? ahead
            : pts.vitrineStand.facingTarget,
        orderId: ord.id,
        channelLabel: ord.channelLabel,
        status: { kind: "arriving" },
      });
      continue;
    }

    const waitedForRefill =
      ord.status === "waiting-refill" ||
      (ord.fulfilledAt !== null && ord.fulfilledAt > ord.orderedAt);
    if (waitedForRefill) {
      if (ord.fulfilledAt === null || time < ord.fulfilledAt) {
        if (time < ord.orderedAt + 45) {
          results.push({
            x: pts.vitrineStand.point[0],
            z: pts.vitrineStand.point[1],
            priority: 1,
            walking: false,
            working: !reduced,
            carrying: false,
            facingTarget: pts.vitrineStand.facingTarget,
            orderId: ord.id,
            channelLabel: ord.channelLabel,
            status: { kind: "placing" },
          });
          continue;
        }
        if (time < ord.orderedAt + 90) {
          const u = reduced ? 1 : (time - (ord.orderedAt + 45)) / 45;
          results.push(
            benchWalk(room, pts, ord, u, reduced, { kind: "walking" }),
          );
          continue;
        }
        results.push({
          x: pts.benchStand.point[0],
          z: pts.benchStand.point[1],
          priority: 1,
          walking: false,
          working: false,
          carrying: false,
          facingTarget: pts.benchStand.facingTarget,
          orderId: ord.id,
          channelLabel: ord.channelLabel,
          status: { kind: "waiting" },
        });
        continue;
      }
      if (time < ord.fulfilledAt + 30) {
        const u = reduced ? 1 : (time - ord.fulfilledAt) / 30;
        const pt = room.walk(pts.benchStand.point, pts.vitrineStand.point, u);
        results.push({
          x: pt[0],
          z: pt[1],
          priority: 1,
          walking: !reduced,
          working: false,
          carrying: false,
          facingTarget: pts.vitrineStand.point,
          orderId: ord.id,
          channelLabel: ord.channelLabel,
          status: { kind: "returning" },
        });
        continue;
      }
      if (time < serviceEnd) {
        results.push({
          x: pts.vitrineStand.point[0],
          z: pts.vitrineStand.point[1],
          priority: 1,
          walking: false,
          working: !reduced,
          carrying: true,
          facingTarget: pts.vitrineStand.facingTarget,
          orderId: ord.id,
          channelLabel: ord.channelLabel,
          status: { kind: "receiving" },
        });
        continue;
      }
    } else if (time < serviceEnd) {
      if (
        ord.channel === "qr-order" &&
        time >= ord.orderedAt + 45 &&
        time < serviceEnd - 45
      ) {
        const toBenchEnd = ord.orderedAt + 80;
        if (time < toBenchEnd) {
          const u = reduced ? 1 : (time - (ord.orderedAt + 45)) / 35;
          results.push(
            benchWalk(room, pts, ord, u, reduced, { kind: "seated" }),
          );
          continue;
        }
        results.push({
          x: pts.benchStand.point[0],
          z: pts.benchStand.point[1],
          priority: 1,
          walking: false,
          working: false,
          carrying: time >= ord.brewEnd,
          facingTarget: pts.benchStand.facingTarget,
          orderId: ord.id,
          channelLabel: ord.channelLabel,
          status:
            time < ord.brewEnd
              ? { kind: "brewing", beverage: ord.beverageLabel }
              : { kind: "enjoying", beverage: ord.beverageLabel },
        });
        continue;
      }
      results.push({
        x: pts.vitrineStand.point[0],
        z: pts.vitrineStand.point[1],
        priority: 1,
        walking: false,
        working: !reduced && time < ord.orderedAt + 90,
        carrying: time >= ord.orderedAt + 90,
        facingTarget: pts.vitrineStand.facingTarget,
        orderId: ord.id,
        channelLabel: ord.channelLabel,
        status:
          time < ord.brewEnd
            ? { kind: "brewing", beverage: ord.beverageLabel }
            : { kind: "receiving" },
      });
      continue;
    }

    const leaveU = reduced
      ? 1
      : clamp((time - serviceEnd) / Math.max(1, leaveEnd - serviceEnd), 0, 1);
    const pt = room.walk(pts.vitrineStand.point, pts.doorThreshold, leaveU);
    const ahead = room.walk(
      pts.vitrineStand.point,
      pts.doorThreshold,
      Math.min(1, leaveU + 0.08),
    );
    results.push({
      x: pt[0],
      z: pt[1],
      priority: 1,
      walking: !reduced && leaveU < 1,
      working: false,
      carrying: true,
      facingTarget:
        leaveU < 0.92 && Math.hypot(ahead[0] - pt[0], ahead[1] - pt[1]) > 1e-3
          ? ahead
          : pts.doorFacing,
      orderId: ord.id,
      channelLabel: ord.channelLabel,
      status: { kind: "departing" },
    });
  }

  return results;
}

function isStationOccupiedByPeerAt(
  run: Run,
  stationId: StationId,
  selfId: Run["resources"][number]["id"],
  time: number,
): boolean {
  for (const task of run.intervals) {
    if (
      task.kind === "wait" ||
      !task.attended ||
      task.executor === selfId ||
      task.start > time ||
      task.end <= time
    ) {
      continue;
    }
    if (task.station === stationId) return true;
    if (task.kind === "transfer" && task.from === stationId) return true;
  }
  return false;
}

export function workerRoomStateAt(
  run: Run,
  resource: Run["resources"][number],
  workerIndex: number,
  time: number,
  reduced: boolean,
  room: RoomGeometry,
): WorkerRoomState {
  const readyPt = room.workerReady(workerIndex);
  let lastStationId: StationId | null = null;
  let lastEnd = 0;

  for (const task of run.intervals) {
    if (
      task.kind === "wait" ||
      !task.attended ||
      task.executor !== resource.id ||
      task.start > time
    ) {
      continue;
    }
    if (task.end <= time) {
      lastStationId = task.station;
      lastEnd = task.end;
      continue;
    }

    const prevPt =
      lastStationId !== null ? room.handoff(lastStationId) : readyPt;

    if (task.kind === "transfer") {
      const fromPt = room.handoff(task.from);
      const toPt = room.handoff(task.station);
      if (reduced) {
        const stId = time < task.pickup ? task.from : task.station;
        const pt = room.handoff(stId);
        const stPose = room.pose(stId);
        return {
          x: pt[0],
          z: pt[1],
          priority: 2,
          walking: false,
          working: false,
          carrying: false,
          facingTarget: [stPose.x, stPose.z],
        };
      }
      if (time < task.pickupStart) {
        const u = clamp(
          (time - task.start) / Math.max(1, task.pickupStart - task.start),
          0,
          1,
        );
        return walkingState(room, prevPt, fromPt, u, false);
      }
      if (time < task.pickup) {
        const stPose = room.pose(task.from);
        return {
          x: fromPt[0],
          z: fromPt[1],
          priority: 2,
          walking: false,
          working: true,
          carrying: true,
          facingTarget: [stPose.x, stPose.z],
        };
      }
      if (time < task.loadedEnd) {
        const u = clamp(
          (time - task.pickup) / Math.max(1, task.loadedEnd - task.pickup),
          0,
          1,
        );
        return walkingState(room, fromPt, toPt, u, true);
      }
      const stPose = room.pose(task.station);
      return {
        x: toPt[0],
        z: toPt[1],
        priority: 2,
        walking: false,
        working: true,
        carrying: true,
        facingTarget: [stPose.x, stPose.z],
      };
    }

    const targetPt =
      task.kind === "process" && task.operation === "stage"
        ? room.localHandoff("stage", -0.38).point
        : task.kind === "process" && task.operation === "portion"
          ? room.localHandoff("portion", -0.34).point
          : room.handoff(task.station);
    const stPose = room.pose(task.station);
    if (reduced || task.start === 0 || time >= task.arrival) {
      if (reduced || task.kind !== "process") {
        return {
          x: targetPt[0],
          z: targetPt[1],
          priority: 2,
          walking: false,
          working: !reduced,
          carrying: false,
          facingTarget: [stPose.x, stPose.z],
        };
      }
      const sub = plan61ASubstepAt(task, time);
      if (task.operation === "stage") {
        const scaleStand = room.localHandoff("stage", -0.38);
        if (sub.id === "pull-cold-ingredients") {
          const coldStand = room.coldStorage();
          if (sub.progress < 0.35) {
            const walkU = sub.progress / 0.35;
            const pt = room.walk(scaleStand.point, coldStand.point, walkU);
            return {
              x: pt[0],
              z: pt[1],
              priority: 2,
              walking: true,
              working: false,
              carrying: false,
              facingTarget: coldStand.point,
            };
          }
          if (sub.progress < 0.65) {
            return {
              x: coldStand.point[0],
              z: coldStand.point[1],
              priority: 2,
              walking: false,
              working: true,
              carrying: true,
              facingTarget: coldStand.facingTarget,
            };
          }
          const walkU = (sub.progress - 0.65) / 0.35;
          const pt = room.walk(coldStand.point, scaleStand.point, walkU);
          return {
            x: pt[0],
            z: pt[1],
            priority: 2,
            walking: true,
            working: false,
            carrying: true,
            facingTarget: scaleStand.point,
          };
        }
        const subStand =
          sub.id === "weigh-ingredients"
            ? scaleStand
            : sub.id === "cook-brown-butter"
              ? room.localHandoff("stage", -0.04)
              : room.localHandoff("stage", 0.34);
        return {
          x: subStand.point[0],
          z: subStand.point[1],
          priority: 2,
          walking: false,
          working: true,
          carrying: false,
          facingTarget: subStand.facingTarget,
        };
      }
      if (task.operation === "portion") {
        const subStand =
          sub.id === "butter-moulds"
            ? room.localHandoff("portion", -0.34)
            : room.localHandoff("portion", 0.04);
        return {
          x: subStand.point[0],
          z: subStand.point[1],
          priority: 2,
          walking: false,
          working: true,
          carrying: false,
          facingTarget: subStand.facingTarget,
        };
      }
      if (task.operation === "demould") {
        const coolPt = room.handoff("cool");
        const sinkStand = room.washSink();
        if (sub.id === "wash-moulds") {
          if (sub.progress < 0.28) {
            const walkU = sub.progress / 0.28;
            const pt = room.walk(coolPt, sinkStand.point, walkU);
            return {
              x: pt[0],
              z: pt[1],
              priority: 2,
              walking: true,
              working: false,
              carrying: true,
              facingTarget: sinkStand.point,
            };
          }
          return {
            x: sinkStand.point[0],
            z: sinkStand.point[1],
            priority: 2,
            walking: false,
            working: true,
            carrying: false,
            facingTarget: sinkStand.facingTarget,
          };
        }
        if (sub.id === "return-clean-moulds") {
          const pt = room.walk(sinkStand.point, coolPt, sub.progress);
          return {
            x: pt[0],
            z: pt[1],
            priority: 2,
            walking: true,
            working: false,
            carrying: true,
            facingTarget: coolPt,
          };
        }
      }
      if (task.operation === "pack" && sub.id === "refill-vitrine") {
        const packPt = room.handoff("pack");
        const vitrineStand = room.vitrine();
        if (sub.progress < 0.35) {
          const walkU = sub.progress / 0.35;
          const pt = room.walk(packPt, vitrineStand.point, walkU);
          return {
            x: pt[0],
            z: pt[1],
            priority: 2,
            walking: true,
            working: false,
            carrying: true,
            facingTarget: vitrineStand.point,
          };
        }
        return {
          x: vitrineStand.point[0],
          z: vitrineStand.point[1],
          priority: 2,
          walking: false,
          working: true,
          carrying: false,
          facingTarget: vitrineStand.facingTarget,
        };
      }
      return {
        x: targetPt[0],
        z: targetPt[1],
        priority: 2,
        walking: false,
        working: true,
        carrying: false,
        facingTarget: [stPose.x, stPose.z],
      };
    }

    const u = clamp(
      (time - task.start) / Math.max(1, task.arrival - task.start),
      0,
      1,
    );
    return walkingState(room, prevPt, targetPt, u, false);
  }

  if (lastStationId === null) {
    const stagePose = room.pose("stage");
    return {
      x: readyPt[0],
      z: readyPt[1],
      priority: 0,
      walking: false,
      working: false,
      carrying: false,
      facingTarget: [stagePose.x, stagePose.z],
    };
  }

  const lastPt = room.handoff(lastStationId);
  const lastPose = room.pose(lastStationId);
  const peerNeedsStation = isStationOccupiedByPeerAt(
    run,
    lastStationId,
    resource.id,
    time,
  );
  if (peerNeedsStation || time - lastEnd > 4) {
    const idleElapsed = peerNeedsStation ? time - lastEnd : time - lastEnd - 4;
    const retreatU = reduced ? 1 : clamp(idleElapsed / 2.2, 0, 1);
    const pt = room.walk(lastPt, readyPt, retreatU);
    return {
      x: pt[0],
      z: pt[1],
      priority: 0,
      walking: !reduced && retreatU > 0 && retreatU < 1,
      working: false,
      carrying: false,
      facingTarget: retreatU < 1 ? readyPt : [lastPose.x, lastPose.z],
    };
  }

  return {
    x: lastPt[0],
    z: lastPt[1],
    priority: 0,
    walking: false,
    working: false,
    carrying: false,
    facingTarget: [lastPose.x, lastPose.z],
  };
}

/** A worker on the walk from `from` to `to` at `u`, facing the way ahead. */
function walkingState(
  room: RoomGeometry,
  from: RoomPoint,
  to: RoomPoint,
  u: number,
  carrying: boolean,
): WorkerRoomState {
  const pt = room.walk(from, to, u);
  const ahead = room.walk(from, to, Math.min(1, u + 0.08));
  return {
    x: pt[0],
    z: pt[1],
    priority: 1,
    walking: true,
    working: false,
    carrying,
    facingTarget:
      Math.hypot(ahead[0] - pt[0], ahead[1] - pt[1]) > 1e-3 ? ahead : to,
  };
}

/** A customer on the walk from the vitrine to the café bench. */
function benchWalk(
  room: RoomGeometry,
  pts: StorefrontPoints,
  ord: VitrineCustomerOrder,
  u: number,
  reduced: boolean,
  status: CustomerStatus,
): CustomerRoomState {
  const pt = room.walk(pts.vitrineStand.point, pts.benchStand.point, u);
  return {
    x: pt[0],
    z: pt[1],
    priority: 1,
    walking: !reduced,
    working: false,
    carrying: false,
    facingTarget: pts.benchStand.point,
    orderId: ord.id,
    channelLabel: ord.channelLabel,
    status,
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
