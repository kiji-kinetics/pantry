import {
  parsePageBrowserBinding,
  type PageBrowserBinding,
  type PageBrowserContext,
} from "@kiji-kinetics/contracts";
import type { BakerySurfaceToolCommandName } from "./bakery-surface.ts";

export type BakeryBrowserBinding = PageBrowserBinding;
export type BakeryBrowserContext = PageBrowserContext;
export const parseBakeryBrowserBinding = parsePageBrowserBinding;

export type BakeryContextPreparationCommand = Readonly<{
  kind: "prepare_context";
  schemaVersion: 1;
  binding: BakeryBrowserBinding;
  requiredCommand: BakerySurfaceToolCommandName;
  target?: never;
}>;
