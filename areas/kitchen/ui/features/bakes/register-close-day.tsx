import React from "react";
import { Button } from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";

import { BAKES_MESSAGES } from "./bakes-messages";
import { CloseDayDrawer } from "./close-day-drawer";
import "./bakes.css";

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
