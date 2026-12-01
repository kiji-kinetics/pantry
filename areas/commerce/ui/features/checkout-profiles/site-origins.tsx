import React from "react";
import { X } from "lucide-react";
import {
  COMMERCE_SITE_ORIGIN_LIMIT,
  isCommerceSiteOrigin,
} from "@kiji-kinetics/commerce-contracts/records/api-site-origins";
import { Button, useLatestRead, useMutation } from "@kiji-kinetics/ui/index";
import {
  isStaleSiteOrigins,
  readSiteOrigins,
  saveSiteOrigins,
  siteOriginsErrorMessage,
} from "./site-origins-requests";

const FORM_RULE =
  "Give https:// and the host, such as https://shop.example. No path, no final slash and no wildcard.";

/**
 * The sites that may show each storefront's checkout (Plan 98). An admin sees
 * it under the checkout that those sites show.
 */
export function SiteOriginsSection(
  props: Readonly<{
    organisationId: string;
    storefrontIds: readonly string[];
  }>,
): React.ReactNode {
  return (
    <section className="checkout-sites" aria-label="Sites">
      <header>
        <h2>Sites</h2>
        <p>
          Your own sites that may show this checkout. Kiji's own pages always
          can.
        </p>
      </header>
      {props.storefrontIds.map((storefrontId) => (
        <StorefrontSites
          key={storefrontId}
          organisationId={props.organisationId}
          storefrontId={storefrontId}
        />
      ))}
    </section>
  );
}

function StorefrontSites(
  props: Readonly<{ organisationId: string; storefrontId: string }>,
): React.ReactNode {
  const { organisationId, storefrontId } = props;
  const list = useLatestRead(
    React.useCallback(
      () => readSiteOrigins(organisationId, storefrontId),
      [organisationId, storefrontId],
    ),
  );
  const [draft, setDraft] = React.useState("");
  const [problem, setProblem] = React.useState<string | null>(null);
  // A list that another person changed stays on screen until it is read again.
  const [stale, setStale] = React.useState(false);
  const save = useMutation(
    (
      input: Readonly<{ revision: number; sites: readonly string[] }>,
      idempotencyKey: string,
    ) =>
      saveSiteOrigins(
        organisationId,
        storefrontId,
        input.revision,
        input.sites,
        idempotencyKey,
      ),
  );
  const field = React.useRef<HTMLInputElement>(null);
  const id = React.useId();
  const busy = save.state("sites").kind === "running";

  if (list.read.kind === "loading")
    return <p className="checkout-sites-note">Loading sites…</p>;
  if (list.read.kind === "failed")
    return (
      <div className="checkout-sites-note" role="alert">
        <p>{siteOriginsErrorMessage(list.read.error)}</p>
        <Button variant="secondary" onClick={() => void list.retry()}>
          Try again
        </Button>
      </div>
    );
  const { revision, siteOrigins } = list.read.value;

  const replace = async (sites: readonly string[]): Promise<boolean> => {
    setProblem(null);
    const saved = await save.run("sites", { revision, sites });
    if (saved.kind === "failed") {
      setStale(isStaleSiteOrigins(saved.error));
      setProblem(siteOriginsErrorMessage(saved.error));
    }
    if (saved.kind !== "done") return false;
    await list.reload();
    return true;
  };
  const add = async (): Promise<void> => {
    const site = draft.trim();
    if (!isCommerceSiteOrigin(site)) setProblem(FORM_RULE);
    else if (siteOrigins.includes(site))
      setProblem("This site is already in the list.");
    else if (siteOrigins.length >= COMMERCE_SITE_ORIGIN_LIMIT)
      setProblem(
        `A storefront can list ${COMMERCE_SITE_ORIGIN_LIMIT} sites. Remove one first.`,
      );
    else if (await replace([...siteOrigins, site])) setDraft("");
    field.current?.focus();
  };
  const readAgain = async (): Promise<void> => {
    await list.reload();
    setStale(false);
    setProblem(null);
    field.current?.focus();
  };

  return (
    <div className="checkout-sites-storefront">
      <h3>{storefrontId}</h3>
      {siteOrigins.length === 0 ? (
        <p className="checkout-sites-note">No site of your own yet.</p>
      ) : (
        <ul aria-label={`Sites of ${storefrontId}`}>
          {siteOrigins.map((site) => (
            <li key={site}>
              <span>{site}</span>
              <button
                type="button"
                className="icon-button"
                aria-label={`Remove ${site}`}
                disabled={busy || stale}
                onClick={() =>
                  void replace(
                    siteOrigins.filter((candidate) => candidate !== site),
                  ).then(() => field.current?.focus())
                }
              >
                <X size={16} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy && !stale) void add();
        }}
      >
        <label htmlFor={`${id}-site`}>Site address</label>
        <div className="checkout-sites-add">
          <input
            ref={field}
            id={`${id}-site`}
            type="url"
            value={draft}
            maxLength={255}
            placeholder="https://shop.example"
            autoComplete="off"
            spellCheck={false}
            aria-invalid={problem !== null && !stale ? true : undefined}
            aria-describedby={problem === null ? undefined : `${id}-problem`}
            onChange={(event) => {
              setDraft(event.currentTarget.value);
              if (!stale) setProblem(null);
            }}
          />
          <Button type="submit" variant="secondary" disabled={busy || stale}>
            Add site
          </Button>
        </div>
        {problem === null ? null : (
          <p
            className="checkout-sites-problem"
            id={`${id}-problem`}
            role="alert"
          >
            {problem}
          </p>
        )}
        {stale ? (
          <Button variant="secondary" onClick={() => void readAgain()}>
            Read it again
          </Button>
        ) : null}
      </form>
    </div>
  );
}
