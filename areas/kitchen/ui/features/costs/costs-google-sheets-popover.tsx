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
import {
  costsError,
  runCostsGoogleSheetsAction,
  type CostsGoogleSheetsRequest,
  type CostsMutation,
} from "./api";

type Props = Readonly<{
  organisationId: string;
  mutate: CostsMutation;
  status: CostsGoogleSheetStatus | undefined;
  canEdit: boolean;
  /** Save changes runs: no Sheets action starts. */
  saving: boolean;
  integrationsHref: string;
  /** Reloads the page after an action, with its notice. */
  onDone: (notice: string, isError: boolean) => Promise<void>;
}>;

function formatSyncTime(iso: string | null): string {
  if (iso === null) return "Never";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "—";
  return new Date(ms).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * The Sheets popover of Costs & margins (KIT-04): create or link a Google
 * Sheet, push the saved model, pull edited cells into the draft, and set
 * auto-push on Save changes.
 */
export function CostsGoogleSheetsPopover(props: Props): React.ReactNode {
  const [open, setOpen] = React.useState(false);
  const [running, setRunning] = React.useState(false);
  const [linkInput, setLinkInput] = React.useState("");
  const [pushNow, setPushNow] = React.useState(true);

  const driveConnected = props.status?.driveConnected === true;
  const link = props.status?.link ?? null;
  const busy = running || props.saving;

  const run = (request: CostsGoogleSheetsRequest): void => {
    if (busy) return;
    setRunning(true);
    void runCostsGoogleSheetsAction(props.mutate, props.organisationId, request)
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
        aria-label="Google Sheets sync"
        title={
          link !== null
            ? `Synced with Google Sheet: ${link.title}`
            : "Sync Costs & margins with Google Sheets"
        }
      >
        <FileSpreadsheet size={14} aria-hidden="true" />
        <span>Sheets</span>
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
          <Popover.Title className="costs-pop-title">
            Google Sheets sync
          </Popover.Title>
          <Popover.Description className="costs-pop-desc">
            {link !== null
              ? "Push the saved model to your Sheet, or pull its edits into the draft."
              : "Model your costs in a Google Sheet and sync the changes both ways."}
          </Popover.Description>
        </div>

        {!driveConnected ? (
          <div className="costs-sheets-connect-box">
            <p className="costs-sheets-muted">
              Connect Google Drive to create or link a Google Sheet.
            </p>
            <ButtonLink
              to={props.integrationsHref}
              variant="primary"
              onClick={() => setOpen(false)}
            >
              Open Integrations
            </ButtonLink>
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
                  Open
                  <ExternalLink size={12} aria-hidden="true" />
                </a>
              </div>
              <div className="costs-sheets-meta">
                <span>Pushed: {formatSyncTime(link.lastPushedAt)}</span>
                <span>Pulled: {formatSyncTime(link.lastPulledAt)}</span>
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
                  <Button
                    variant="primary"
                    disabled={busy}
                    onClick={() => run({ kind: "google_sheets_push" })}
                  >
                    <Upload size={13} aria-hidden="true" />
                    {running ? "Syncing…" : "Push to Sheet"}
                  </Button>
                  <Button
                    disabled={busy}
                    onClick={() => run({ kind: "google_sheets_pull" })}
                  >
                    <Download size={13} aria-hidden="true" />
                    Pull to draft
                  </Button>
                </div>

                <label className="costs-pop-toggle-row">
                  <span>Push on Save changes</span>
                  <Switch
                    disabled={busy}
                    aria-label="Push on Save changes"
                    checked={link.autoPushOnSave}
                    onCheckedChange={(autoPushOnSave) =>
                      run({ kind: "google_sheets_settings", autoPushOnSave })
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
                    Unlink Sheet
                  </Button>
                </div>
              </>
            )}
          </div>
        ) : (
          <div className="costs-sheets-body">
            {props.status?.driveAccountEmail != null && (
              <p className="costs-sheets-account">
                Google Drive: {props.status.driveAccountEmail}
              </p>
            )}
            {props.canEdit ? (
              <>
                <Button
                  variant="primary"
                  disabled={busy}
                  onClick={() => run({ kind: "google_sheets_create" })}
                >
                  <Plus size={14} aria-hidden="true" />
                  {running ? "Creating the Sheet…" : "Create a Google Sheet"}
                </Button>

                <div className="costs-sheets-divider">
                  <span>or link a Sheet that you have</span>
                </div>

                <div className="costs-sheets-link-form">
                  <input
                    type="text"
                    className="costs-sheets-url-input"
                    placeholder="Paste a Google Sheets URL or ID"
                    aria-label="Google Sheets URL or spreadsheet ID"
                    disabled={busy}
                    value={linkInput}
                    onChange={(event) =>
                      setLinkInput(event.currentTarget.value)
                    }
                  />
                  <label className="costs-pop-toggle-row">
                    <span>Push the saved model now</span>
                    <Switch
                      disabled={busy}
                      aria-label="Push the saved model now"
                      checked={pushNow}
                      onCheckedChange={setPushNow}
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
                        autoPushOnSave: true,
                      });
                      setLinkInput("");
                    }}
                  >
                    <Link2 size={13} aria-hidden="true" />
                    Link Sheet
                  </Button>
                </div>
              </>
            ) : (
              <p className="costs-sheets-muted">
                Ask an operator or an admin to link a Google Sheet.
              </p>
            )}
          </div>
        )}
      </Popover.Popup>
    </Popover.Root>
  );
}
