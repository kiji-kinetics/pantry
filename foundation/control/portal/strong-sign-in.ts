import {
  parseStrongSignInOffer,
  type PasskeyAssertion,
  type PasskeyRequest,
} from "@kiji-kinetics/control-api";
import { assertNever } from "@kiji-kinetics/std";
import { signInForApproval, signInForPasskey } from "./approval-sign-in-popup";
import { controlWrite } from "./control-client";
import { controlPath } from "./control-paths";
import {
  createPasskey,
  passkeysSupported,
  readPasskeys,
  signWithPasskey,
} from "./passkeys";

export type IdentityProof = Readonly<{ passkey?: PasskeyAssertion }>;

export type SignInProblem = "passkey" | "google" | "blocked" | "not_created";

export type SignInView =
  | Readonly<{ kind: "closed" }>
  | Readonly<{
      kind: "confirm";
      passkey: boolean;
      busy: boolean;
      problem: SignInProblem | null;
    }>
  | Readonly<{
      kind: "offer";
      busy: boolean;
      problem: SignInProblem | null;
    }>;

type Ceremony = Readonly<{
  organisationId: string;
  subjectId: string;
  passkey: PasskeyRequest | null;
  end: (proof: IdentityProof | null) => void;
}>;

const CLOSED: SignInView = { kind: "closed" };
const OFFER_REFUSED_KEY = "pantry:passkey-offer";

let view: SignInView = CLOSED;
let ceremony: Ceremony | null = null;
const listeners = new Set<() => void>();

export function watchSignIn(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function signInView(): SignInView {
  return view;
}

function show(next: SignInView): void {
  view = next;
  for (const listener of listeners) listener();
}

export async function confirmIdentity(
  organisationId: string,
  subjectId: string,
): Promise<IdentityProof | null> {
  const offer = parseStrongSignInOffer(
    await controlWrite(controlPath(organisationId, "strong-sign-in"), "POST", {
      id: subjectId,
    }),
  );
  const passkey = passkeysSupported() ? offer.passkey : null;
  if (passkey !== null) {
    const assertion = await signWithPasskey(passkey);
    if (assertion !== null) return { passkey: assertion };
  }
  finish(null);
  return new Promise((end) => {
    ceremony = { organisationId, subjectId, passkey, end };
    show({
      kind: "confirm",
      passkey: passkey !== null,
      busy: false,
      problem: passkey === null ? null : "passkey",
    });
  });
}

function finish(proof: IdentityProof | null, next: SignInView = CLOSED): void {
  const ended = ceremony;
  ceremony = null;
  show(next);
  ended?.end(proof);
}

export function closeSignIn(): void {
  if (view.kind === "offer") refuseOffer();
  finish(null);
}

export async function confirmWithPasskey(): Promise<void> {
  const open = ceremony;
  if (open === null || open.passkey === null) return;
  show({ kind: "confirm", passkey: true, busy: true, problem: null });
  const assertion = await signWithPasskey(open.passkey);
  if (ceremony !== open) return;
  if (assertion !== null) finish({ passkey: assertion });
  else
    show({ kind: "confirm", passkey: true, busy: false, problem: "passkey" });
}

export async function confirmWithGoogle(): Promise<void> {
  const open = ceremony;
  if (open === null) return;
  const passkey = open.passkey !== null;
  show({ kind: "confirm", passkey, busy: true, problem: null });
  const signIn = await signInForApproval(open.organisationId, open.subjectId);
  if (ceremony !== open) return;
  switch (signIn) {
    case "signed_in":
      finish(
        {},
        passkey || !passkeysSupported() || offerRefused()
          ? CLOSED
          : { kind: "offer", busy: false, problem: null },
      );
      return;
    case "closed":
    case "blocked":
      show({
        kind: "confirm",
        passkey,
        busy: false,
        problem: signIn === "blocked" ? "blocked" : "google",
      });
      return;
    default:
      assertNever(signIn);
  }
}

export async function acceptPasskeyOffer(): Promise<void> {
  show({ kind: "offer", busy: true, problem: null });
  const created = await createFromSetUp();
  if (view.kind !== "offer") return;
  show(
    created ? CLOSED : { kind: "offer", busy: false, problem: "not_created" },
  );
}

export async function addPasskey(
  signedIn: boolean,
): Promise<SignInProblem | null> {
  const signIn = signedIn ? "signed_in" : await signInForPasskey();
  if (signIn !== "signed_in")
    return signIn === "blocked" ? "blocked" : "google";
  return (await createFromSetUp()) ? null : "not_created";
}

async function createFromSetUp(): Promise<boolean> {
  try {
    const { setUp, passkeys } = await readPasskeys();
    return setUp !== null && (await createPasskey(setUp, passkeys));
  } catch {
    return false;
  }
}

function offerRefused(): boolean {
  try {
    return localStorage.getItem(OFFER_REFUSED_KEY) !== null;
  } catch {
    return false;
  }
}

function refuseOffer(): void {
  try {
    localStorage.setItem(OFFER_REFUSED_KEY, "refused");
  } catch {
    return;
  }
}
