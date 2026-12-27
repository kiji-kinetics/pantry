import { counterRegisterRead, saleReceiptRead } from "./counter-register";
import { menuPublicationRead } from "./menu-publication";
import { menuScreensRead } from "./menu-screens";
import { orderQueueRead } from "./order-queue";
import { orderTimesRead } from "./order-times";
import { rosterRead } from "./roster";
import { salesRead } from "./sales";
import { shopHoursRead } from "./shop-hours";
import { terminalsRead } from "./terminals";

/** The reads of Café (FND-12), in the order of the tool list. */
export const CAFE_READS = [
  orderTimesRead,
  orderQueueRead,
  terminalsRead,
  menuPublicationRead,
  menuScreensRead,
  saleReceiptRead,
  counterRegisterRead,
  salesRead,
  shopHoursRead,
  rosterRead,
] as const;
