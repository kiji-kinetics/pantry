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
import { Link } from "react-router";
import type { CostsGoogleSheetStatus } from "@purin-labs/kitchen-control-api";
import { Popover, Switch } from "@purin-labs/ui/index";

type Props = Readonly<{
  status: CostsGoogleSheetStatus | undefined;
  open: boolean;
  canEdit: boolean;
  busy: boolean;
  integrationsHref?: string;
  onOpenChange: (open: boolean) => void;
  onCreate: () => void;
  onLink: (spreadsheetIdOrUrl: string, pushNow: boolean) => void;
  onPush: () => void;
  onPull: () => void;
  onToggleAutoPush: (autoPushOnSave: boolean) => void;
  onUnlink: () => void;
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

export function CostsGoogleSheetsPopover(props: Props): React.ReactNode {
  const [linkInput, setLinkInput] = React.useState("");
  const [pushNow, setPushNow] = React.useState(true);

  const driveConnected = props.status?.driveConnected === true;
  const link = props.status?.link ?? null;
  const isLinked = link !== null;

  return (
    <Popover.Root open={props.open} onOpenChange={props.onOpenChange}>
      <Popover.Trigger
        type="button"
        className={`costs-sheets-trigger${isLinked ? " is-linked" : ""}`}
        aria-label="Google Sheets sync"
        title={
          isLinked
            ? `Synced with Google Sheet: ${link.title}`
            : "Sync Costs & margins with Google Sheets"
        }
      >
        <FileSpreadsheet size={14} aria-hidden="true" />
        <span>Sheets</span>
        {isLinked && (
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
            {isLinked
              ? "Two-way sync between Costs & margins and your live spreadsheet."
              : "Model projections in Google Sheets and sync changes both ways."}
          </Popover.Description>
        </div>

        {!driveConnected ? (
          <div className="costs-sheets-connect-box">
            <p className="costs-sheets-muted">
              Connect Google Drive to create or sync a live Google Sheet from
              this workspace.
            </p>
            {props.integrationsHref !== undefined && (
              <Link
                to={props.integrationsHref}
                className="costs-sheets-primary-btn"
                onClick={() => props.onOpenChange(false)}
              >
                Open Integrations
              </Link>
            )}
          </div>
        ) : isLinked ? (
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
                  <button
                    type="button"
                    className="costs-sheets-primary-btn"
                    disabled={props.busy}
                    onClick={props.onPush}
                  >
                    <Upload size={13} aria-hidden="true" />
                    <span>{props.busy ? "Syncing…" : "Push to Sheet"}</span>
                  </button>
                  <button
                    type="button"
                    className="costs-sheets-secondary-btn"
                    disabled={props.busy}
                    onClick={props.onPull}
                  >
                    <Download size={13} aria-hidden="true" />
                    <span>Pull to draft</span>
                  </button>
                </div>

                <label className="costs-pop-toggle-row">
                  <span>Auto-push on Save changes</span>
                  <Switch
                    disabled={props.busy}
                    aria-label="Auto-push on Save changes"
                    checked={link.autoPushOnSave}
                    onCheckedChange={props.onToggleAutoPush}
                  />
                </label>

                <div className="costs-sheets-footer">
                  <button
                    type="button"
                    className="costs-sheets-unlink-btn"
                    disabled={props.busy}
                    onClick={props.onUnlink}
                  >
                    <Unlink size={12} aria-hidden="true" />
                    <span>Unlink Sheet</span>
                  </button>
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
                <button
                  type="button"
                  className="costs-sheets-primary-btn"
                  disabled={props.busy}
                  onClick={props.onCreate}
                >
                  <Plus size={14} aria-hidden="true" />
                  <span>
                    {props.busy
                      ? "Creating Sheet…"
                      : "Create new Google Sheet"}
                  </span>
                </button>

                <div className="costs-sheets-divider">
                  <span>or link an existing Sheet</span>
                </div>

                <div className="costs-sheets-link-form">
                  <input
                    type="text"
                    className="costs-sheets-url-input"
                    placeholder="Paste Google Sheets URL or ID"
                    aria-label="Google Sheets URL or spreadsheet ID"
                    disabled={props.busy}
                    value={linkInput}
                    onChange={(event) => setLinkInput(event.currentTarget.value)}
                  />
                  <label className="costs-sheets-checkbox">
                    <input
                      type="checkbox"
                      checked={pushNow}
                      disabled={props.busy}
                      onChange={(event) =>
                        setPushNow(event.currentTarget.checked)
                      }
                    />
                    <span>Push current Pantry model now</span>
                  </label>
                  <button
                    type="button"
                    className="costs-sheets-secondary-btn"
                    disabled={props.busy || linkInput.trim().length === 0}
                    onClick={() => {
                      const val = linkInput.trim();
                      if (val.length === 0) return;
                      props.onLink(val, pushNow);
                      setLinkInput("");
                    }}
                  >
                    <Link2 size={13} aria-hidden="true" />
                    <span>Link Sheet</span>
                  </button>
                </div>
              </>
            ) : (
              <p className="costs-sheets-muted">
                Ask an operator or admin to link a Google Sheet for this
                workspace.
              </p>
            )}
          </div>
        )}
      </Popover.Popup>
    </Popover.Root>
  );
}
