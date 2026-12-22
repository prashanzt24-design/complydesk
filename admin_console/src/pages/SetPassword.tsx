/**
 * Public page opened from an emailed link. Firebase has one action URL for all
 * its emails, so this page also confirms email addresses (mode=verifyEmail).
 * Otherwise it is a login link: the user chooses their password.
 * Works for links a Super Admin copied (they point here) and for any Firebase
 * password-reset link whose action URL points here.
 */
import { FormEvent, useEffect, useRef, useState } from "react";
import { applyActionCode, confirmPasswordReset, verifyPasswordResetCode } from "firebase/auth";
import { passwordProblems } from "@domain/passwords";
import { auth } from "../lib/firebase";
import { Banner, Button, Loading, TextField, Toggle } from "../components/ui";

const codeMessage = (code: string) =>
  code === "auth/expired-action-code" || code === "auth/invalid-action-code"
    ? "This link has expired or was already used. Ask your administrator for a new login link."
    : code === "auth/user-disabled"
      ? "This account has been deactivated. Contact your administrator."
      : "This link could not be opened. Ask your administrator for a new login link.";

/** Turns a Firebase password-reset link into a link to this page (same one-time code). */
export function toSetPasswordLink(firebaseLink: string): string {
  try {
    const code = new URL(firebaseLink).searchParams.get("oobCode");
    return code ? `${window.location.origin}/set-password?oobCode=${encodeURIComponent(code)}` : firebaseLink;
  } catch {
    return firebaseLink;
  }
}

export function SetPassword() {
  const params = new URLSearchParams(window.location.search);
  return params.get("mode") === "verifyEmail" ? <ConfirmEmail oobCode={params.get("oobCode") ?? ""} /> : <ChoosePassword />;
}

function ConfirmEmail({ oobCode }: { oobCode: string }) {
  const [state, setState] = useState<"checking" | "done" | "failed">("checking");
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return; // The code works once; React may run effects twice in development.
    started.current = true;
    applyActionCode(auth, oobCode)
      .then(() => setState("done"))
      .catch(() => setState("failed"));
  }, [oobCode]);

  if (state === "checking") return <Loading label="Confirming your email…" />;
  return (
    <div className="login">
      <div className="card login-card">
        <h1>Confirm your email</h1>
        {state === "done" ? (
          <Banner kind="success">Your email is confirmed. Continue to set up your organisation.</Banner>
        ) : (
          <Banner kind="error">This link has expired or was already used. If your email is not confirmed yet, sign in and ask for a new link.</Banner>
        )}
        <a href="/signup">Continue</a>
      </div>
    </div>
  );
}

function ChoosePassword() {
  const oobCode = new URLSearchParams(window.location.search).get("oobCode") ?? "";
  const [email, setEmail] = useState<string | null>(null);
  const [checking, setChecking] = useState(true);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const problems = passwordProblems(password);
  const mismatch = confirm.length > 0 && confirm !== password;

  useEffect(() => {
    if (!oobCode) {
      setError(codeMessage(""));
      setChecking(false);
      return;
    }
    verifyPasswordResetCode(auth, oobCode)
      .then(setEmail)
      .catch((e: { code?: string }) => setError(codeMessage(e.code ?? "")))
      .finally(() => setChecking(false));
  }, [oobCode]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await confirmPasswordReset(auth, oobCode, password);
      setDone(true);
    } catch (err) {
      const code = (err as { code?: string }).code ?? "";
      setError(code === "auth/weak-password" ? "Choose a stronger password." : codeMessage(code));
    } finally {
      setBusy(false);
    }
  };

  if (checking) return <Loading label="Checking your link…" />;
  return (
    <div className="login">
      <form className="card login-card" onSubmit={submit}>
        <h1>Set your password</h1>
        {done ? (
          <>
            <Banner kind="success">Your password is set. Sign in to the ComplyDesk app with {email} and your new password.</Banner>
            <a href="/login">Administrators: go to the admin sign-in</a>
          </>
        ) : email ? (
          <>
            <p className="muted">Choose a password for {email}.</p>
            <TextField label="New password" type={show ? "text" : "password"} value={password} onChange={setPassword} required />
            <TextField label="Type it again" type={show ? "text" : "password"} value={confirm} onChange={setConfirm} required error={mismatch ? "The two passwords are different" : undefined} />
            <Toggle label="Show password" checked={show} onChange={setShow} />
            <small className="hint">{password && problems.length ? problems.join(" · ") : "At least 8 characters, with a capital letter, a lowercase letter and a number."}</small>
            {error && <Banner kind="error">{error}</Banner>}
            <Button variant="primary" type="submit" busy={busy} disabled={problems.length > 0 || confirm !== password}>
              Set password
            </Button>
          </>
        ) : (
          <Banner kind="error">{error}</Banner>
        )}
      </form>
    </div>
  );
}
