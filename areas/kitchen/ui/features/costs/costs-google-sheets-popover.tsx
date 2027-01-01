import React from "react";
import {
  Download,
  ExternalLink,
  FileSpreadsheet,
  Link2,
  Plus,
  Unlink,
  Upload,
} from "lucide-react";
import type { CostsGoogleSheetStatus } from "@kiji-kinetics/kitchen-control-api";
import { Button, ButtonLink, Popover, Switch } from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLocale } from "@kiji-kinetics/ui/language-state";
import { COSTS_MESSAGES } from "./costs-messages";
import {
  costsError,
  runCostsGoogleSheetsAction,
  type CostsGoogleSheetsRequest,
} from "./api";

type Props = Readonly<{
  organisationId: string;
  status: CostsGoogleSheetStatus | undefined;
  canEdit: boolean;
  saving: boolean;
  integrationsHref: string;
  onDone: (notice: string, isError: boolean) => Promise<void>;
}>;

function formatSyncTime(iso: string | null, never: string): string {
  if (iso === null) return never;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "—";
  return new Date(ms).toLocaleString(portalLocale(), {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function CostsGoogleSheetsPopover(props: Props): React.ReactNode {
  const text = useMessages(COSTS_MESSAGES).sheets;
  const [open, setOpen] = React.useState(false);
  const [running, setRunning] = React.useState(false);
  const [linkInput, setLinkInput] = React.useState("");
  const [pushNow, setPushNow] = React.useState(false);
  const [autoPushOnSave, setAutoPushOnSave] = React.useState(false);

  const exportAccess = props.status?.exportAccess ?? "none";
  const canManage = exportAccess === "manage";
  const driveConnected = props.status?.driveConnected === true;
  const link = props.status?.link ?? null;
  const busy = running || props.saving;

  const run = (request: CostsGoogleSheetsRequest): void => {
    if (busy) return;
    setRunning(true);
    void runCostsGoogleSheetsAction(props.organisationId, request)
      .then(
        (notice) => props.onDone(notice, false),
        (error: unknown) => props.onDone(costsError(error), true),
      )
      .finally(() => setRunning(false));
  };

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        type="button"
        className={`costs-sheets-trigger${link !== null ? " is-linked" : ""}`}
        aria-label={text.sync}
        title={link !== null ? text.syncedWith(link.title) : text.syncTitle}
      >
        <FileSpreadsheet size={14} aria-hidden="true" />
        <span>{text.button}</span>
        {link !== null && (
          <span
            className={`costs-sheets-dot${link.lastSyncError !== null ? " is-error" : ""}`}
            aria-hidden="true"
          />
        )}
      </Popover.Trigger>

      <Popover.Popup
        className="costs-sheets-popover"
        align="end"
        sideOffset={8}
      >
        <div className="costs-pop-header">
          <Popover.Title className="costs-pop-title">{text.sync}</Popover.Title>
          <Popover.Description className="costs-pop-desc">
            {link !== null ? text.linkedDescription : text.unlinkedDescription}
          </Popover.Description>
        </div>

        {!driveConnected ? (
          <div className="costs-sheets-connect-box">
            <p className="costs-sheets-muted">
              {canManage ? text.connectDrive : text.askAdmin}
            </p>
            {canManage && (
              <ButtonLink
                to={props.integrationsHref}
                variant="primary"
                onClick={() => setOpen(false)}
              >
                {text.openIntegrations}
              </ButtonLink>
            )}
          </div>
        ) : link !== null ? (
          <div className="costs-sheets-body">
            <div className="costs-sheets-linked-card">
              <div className="costs-sheets-linked-head">
                <span className="costs-sheets-linked-title">{link.title}</span>
                <a
                  href={link.spreadsheetUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="costs-sheets-open-link"
                >
                  {text.open}
                  <ExternalLink size={12} aria-hidden="true" />
                </a>
              </div>
              <div className="costs-sheets-meta">
                <span>
                  {text.pushedAt(formatSyncTime(link.lastPushedAt, text.never))}
                </span>
                <span>
                  {text.pulledAt(formatSyncTime(link.lastPulledAt, text.never))}
                </span>
              </div>
              {link.lastSyncError !== null && (
                <p className="costs-sheets-error-note" role="alert">
                  {link.lastSyncError}
                </p>
              )}
            </div>

            {props.canEdit && (
              <>
                <div className="costs-sheets-action-row">
                  {exportAccess !== "none" && (
                    <Button
                      variant="primary"
                      disabled={busy}
                      onClick={() => run({ kind: "google_sheets_push" })}
                    >
                      <Upload size={13} aria-hidden="true" />
                      {running ? text.syncing : text.push}
                    </Button>
                  )}
                  <Button
                    disabled={busy}
                    onClick={() => run({ kind: "google_sheets_pull" })}
                  >
                    <Download size={13} aria-hidden="true" />
                    {text.pull}
                  </Button>
                </div>

                {canManage && (
                  <>
                    <label className="costs-pop-toggle-row">
                      <span>{text.pushOnSave}</span>
                      <Switch
                        disabled={busy}
                        aria-label={text.pushOnSave}
                        checked={link.autoPushOnSave}
                        onCheckedChange={(autoPushOnSave) =>
                          run({
                            kind: "google_sheets_settings",
                            autoPushOnSave,
                          })
                        }
                      />
                    </label>

                    <div className="costs-sheets-footer">
                      <Button
                        variant="danger"
                        disabled={busy}
                        onClick={() =>
                          run({ kind: "google_sheets_settings", unlink: true })
                        }
                      >
                        <Unlink size={12} aria-hidden="true" />
                        {text.unlink}
                      </Button>
                    </div>
                  </>
                )}
              </>
            )}
          </div>
        ) : (
          <div className="costs-sheets-body">
            {props.status?.driveAccountEmail != null && (
              <p className="costs-sheets-account">
                {text.driveAccount(props.status.driveAccountEmail)}
              </p>
            )}
            {canManage ? (
              <>
                <Button
                  variant="primary"
                  disabled={busy}
                  onClick={() => run({ kind: "google_sheets_create" })}
                >
                  <Plus size={14} aria-hidden="true" />
                  {running ? text.creating : text.create}
                </Button>

                <div className="costs-sheets-divider">
                  <span>{text.orLink}</span>
                </div>

                <div className="costs-sheets-link-form">
                  <input
                    type="text"
                    className="costs-sheets-url-input"
                    placeholder={text.paste}
                    aria-label={text.pasteCell}
                    disabled={busy}
                    value={linkInput}
                    onChange={(event) =>
                      setLinkInput(event.currentTarget.value)
                    }
                  />
                  <label className="costs-pop-toggle-row">
                    <span>{text.pushNow}</span>
                    <Switch
                      disabled={busy}
                      aria-label={text.pushNow}
                      checked={pushNow}
                      onCheckedChange={setPushNow}
                    />
                  </label>
                  <label className="costs-pop-toggle-row">
                    <span>{text.pushOnSave}</span>
                    <Switch
                      disabled={busy}
                      aria-label={text.pushOnSave}
                      checked={autoPushOnSave}
                      onCheckedChange={setAutoPushOnSave}
                    />
                  </label>
                  <Button
                    disabled={busy || linkInput.trim().length === 0}
                    onClick={() => {
                      const spreadsheetIdOrUrl = linkInput.trim();
                      if (spreadsheetIdOrUrl.length === 0) return;
                      run({
                        kind: "google_sheets_link",
                        spreadsheetIdOrUrl,
                        pushNow,
                        autoPushOnSave,
                      });
                      setLinkInput("");
                      setPushNow(false);
                      setAutoPushOnSave(false);
                    }}
                  >
                    <Link2 size={13} aria-hidden="true" />
                    {text.link}
                  </Button>
                </div>
              </>
            ) : (
              <p className="costs-sheets-muted">{text.askAdmin}</p>
            )}
          </div>
        )}
      </Popover.Popup>
    </Popover.Root>
  );
}
