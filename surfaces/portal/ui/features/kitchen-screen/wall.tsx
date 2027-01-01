import { useNow } from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLocale } from "@kiji-kinetics/ui/language-state";
import React from "react";
import { MemoryRouter } from "react-router";
import {
  TodayBakeBoard,
  TodayBakeFacts,
  TodayCounter,
  TodayCounterTile,
  TodayInventory,
  TodayKitchen,
  TodayStockTile,
} from "../../page-code";
import { ProductPhotosProvider } from "../../product-photos-provider";
import { reloadForNewRelease } from "../../stale-release";
import VoiceBench from "../../voice-bench";
import { KitchenMode } from "../kitchen-mode/kitchen-mode";
import type { WallState } from "../kitchen-mode/viewer";
import { KITCHEN_SCREEN_MESSAGES } from "./messages";

const RELEASE_CHECK_MS = 60 * 60_000;
const NO_PAGE = "/";

export function KitchenWall(
  props: Readonly<{
    organisationId: string;
    name: string;
    checkSession: () => void;
  }>,
): React.ReactNode {
  const { organisationId, checkSession } = props;
  const text = useMessages(KITCHEN_SCREEN_MESSAGES);
  const now = useNow(60_000);
  const [{ resting, refused }, watch] = React.useState<WallState>({
    resting: true,
    refused: false,
  });
  React.useEffect(() => {
    if (refused) checkSession();
  }, [refused, now, checkSession]);
  const hour = Math.floor(now / RELEASE_CHECK_MS);
  const checkedHour = React.useRef(hour);
  React.useEffect(() => {
    if (!resting || checkedHour.current === hour) return;
    checkedHour.current = hour;
    void reloadForNewRelease(null);
  }, [resting, hour]);
  const day = new Intl.DateTimeFormat(portalLocale(), {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(now);
  return (
    <MemoryRouter>
      <React.Suspense fallback={null}>
        <VoiceBench organisationId={organisationId} />
        <ProductPhotosProvider organisationId={organisationId}>
          <TodayBakeBoard organisationId={organisationId}>
            <TodayInventory organisationId={organisationId}>
              <KitchenMode
                organisationId={organisationId}
                viewer={{ kind: "shared_screen", name: props.name, watch }}
                day={text.today(day)}
                blocks={{
                  tiles: (
                    <React.Suspense fallback={null}>
                      <TodayKitchen
                        organisationId={organisationId}
                        queueHref={NO_PAGE}
                      />
                      <TodayCounterTile bakesHref={NO_PAGE} />
                      <TodayStockTile stockHref={NO_PAGE} />
                    </React.Suspense>
                  ),
                  counter: (
                    <React.Suspense fallback={null}>
                      <TodayCounter bakesHref={null} />
                    </React.Suspense>
                  ),
                  bakeFacts: (inventoryItemId) => (
                    <React.Suspense fallback={null}>
                      <TodayBakeFacts
                        organisationId={organisationId}
                        inventoryItemId={inventoryItemId}
                      />
                    </React.Suspense>
                  ),
                }}
              />
            </TodayInventory>
          </TodayBakeBoard>
        </ProductPhotosProvider>
      </React.Suspense>
    </MemoryRouter>
  );
}
