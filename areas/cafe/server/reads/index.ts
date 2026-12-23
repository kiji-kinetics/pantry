import { counterRegisterRead, saleReceiptRead } from "./counter-register";
import { menuPublicationRead } from "./menu-publication";
import { menuScreensRead } from "./menu-screens";
import { orderTimesRead } from "./order-times";
import { terminalsRead } from "./terminals";

/** The reads of Café (FND-12), in the order of the tool list. */
export const CAFE_READS = [
  orderTimesRead,
  terminalsRead,
  menuPublicationRead,
  menuScreensRead,
  saleReceiptRead,
  counterRegisterRead,
] as const;
