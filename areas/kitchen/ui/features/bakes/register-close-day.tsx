import React from "react";
import { Button } from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";

import { BAKES_MESSAGES } from "./bakes-messages";
import { CloseDayDrawer } from "./close-day-drawer";
import "./bakes.css";

/*
 * Close the day from the Register (KIT-05, Plan 110 phase 2): the same sheet
 * as on the Bakes page, which reads the counter itself. The Register of Café
 * shows it in its heading; the Portal fills that slot, so Café imports no
 * Kitchen file.
 */
export function RegisterCloseDay(
  props: Readonly<{ organisationId: string; hoursHref: string | null }>,
): React.ReactNode {
  const text = useMessages(BAKES_MESSAGES).sellOuts;
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        {text.closeDay}
      </Button>
      <CloseDayDrawer
        organisationId={props.organisationId}
        board={null}
        open={open}
        close={() => setOpen(false)}
        changed={async () => {}}
        hoursHref={props.hoursHref}
      />
    </>
  );
}
