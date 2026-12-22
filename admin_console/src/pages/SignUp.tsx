/** Self-service sign-up: create a login, confirm the email address, describe the organisation, start the demo. */
import { FormEvent, useEffect, useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { createUserWithEmailAndPassword, sendEmailVerification, signOut, updateProfile } from "firebase/auth";
import { passwordProblems } from "@domain/passwords";
import { call } from "../lib/api";
import { auth, usingEmulators } from "../lib/firebase";
import { usePublicPlans } from "../lib/plans";
import { useSession } from "../lib/session";
import { Banner, Button, ErrorBox, Loading, Select, TextField, Toggle } from "../components/ui";

const message = (code: string) => {
  switch (code) {
    case "auth/email-already-in-use":
      return "This email already has a login. Sign in, or use Forgot password on the sign-in page.";
    case "auth/invalid-email":
      return "Enter a valid email address.";
    case "auth/weak-password":
    case "auth/password-does-not-meet-requirements":
      return "Choose a stronger password.";
    case "auth/too-many-requests":
      return "Too many attempts. Wait a few minutes and try again.";
    case "auth/network-request-failed":
      return "No connection to the server. Check your network.";
    default:
      return "Sign-up did not work. Try again.";
  }
};

const verificationSettings = () => ({ url: `${window.location.origin}/login` });

export function SignUpPage() {
  const { user } = useSession();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const problems = passwordProblems(password);

  if (user && !busy) return <Navigate to="/" replace />;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { user: created } = await createUserWithEmailAndPassword(auth, email.trim(), password);
      await updateProfile(created, { displayName: name.trim() });
      // A failed email is not fatal: the next page can send it again.
      await sendEmailVerification(created, verificationSettings()).catch(() => undefined);
    } catch (err) {
      setError(message((err as { code?: string }).code ?? ""));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="login">
      <form className="card login-card" onSubmit={submit}>
        <Link to="/" className="site-brand">ComplyDesk</Link>
        <h1>Start your free demo</h1>
        <p className="muted">No card needed.</p>
        <TextField label="Your name" value={name} onChange={setName} required />
        <TextField label="Work email" type="email" value={email} onChange={setEmail} required />
        <TextField label="Password" type={show ? "text" : "password"} value={password} onChange={setPassword} required />
        <Toggle label="Show password" checked={show} onChange={setShow} />
        <small className="hint">{password && problems.length ? problems.join(" · ") : "At least 8 characters, with a capital letter, a lowercase letter and a number."}</small>
        <label className="check toggle">
          <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
          <span>I accept the <a href="/terms" target="_blank">terms</a> and <a href="/privacy" target="_blank">privacy policy</a></span>
        </label>
        {error && <Banner kind="error">{error}</Banner>}
        <Button variant="primary" type="submit" busy={busy} disabled={!name.trim() || !email.trim() || problems.length > 0 || !agree}>Create my account</Button>
        <p>Already have a login? <Link to="/login">Sign in</Link></p>
      </form>
    </div>
  );
}

/** Shown to a signed-in person who has no ComplyDesk profile yet. */
export function Onboarding() {
  const { user } = useSession();
  const [verified, setVerified] = useState(user?.emailVerified === true);
  if (!verified) return <ConfirmEmail onVerified={() => setVerified(true)} />;
  return <OrganisationForm />;
}

function ConfirmEmail({ onVerified }: { onVerified: () => void }) {
  const { user } = useSession();
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState<string | null>(null);

  const check = async (quiet: boolean) => {
    const u = auth.currentUser;
    if (!u) return;
    if (!quiet) setBusy(true);
    try {
      await u.reload();
      if (u.emailVerified) {
        await u.getIdToken(true); // the server reads the confirmation from the token
        return onVerified();
      }
      if (!quiet) setInfo("Not confirmed yet. Open the link in the email first.");
    } catch {
      if (!quiet) setInfo("Could not check. Try again.");
    } finally {
      if (!quiet) setBusy(false);
    }
  };
  useEffect(() => {
    const t = setInterval(() => void check(true), 5000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const resend = async () => {
    setBusy(true);
    try {
      await sendEmailVerification(auth.currentUser!, verificationSettings());
      setInfo("A new email is on its way.");
    } catch (e) {
      setInfo(message((e as { code?: string }).code ?? ""));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="login">
      <div className="card login-card">
        <h1>Confirm your email</h1>
        <p>We sent a link to <strong>{user?.email}</strong>. Open it, then come back here. Check your spam folder if you cannot find it.</p>
        {usingEmulators && <Banner kind="info">Practice server: no real email is sent. The link appears in the server's log.</Banner>}
        {info && <Banner kind="info">{info}</Banner>}
        <Button variant="primary" busy={busy} onClick={() => void check(false)}>I have confirmed it</Button>
        <div className="actions">
          <Button variant="text" onClick={resend} disabled={busy}>Send the email again</Button>
          <Button variant="text" onClick={() => signOut(auth)}>Use another email</Button>
        </div>
      </div>
    </div>
  );
}

function OrganisationForm() {
  const { user, setCompanyId } = useSession();
  const plans = usePublicPlans();
  const [f, setF] = useState({ ownerName: user?.displayName ?? "", organisation: "", phone: "", companyType: "", industry: "MANUFACTURING", state: "", siteName: "", establishmentType: "FACTORY", city: "", employeeCount: "", contractWorkerCount: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (v: string) => setF((s) => ({ ...s, [k]: v }));

  if (plans.loading) return <Loading />;
  if (!plans.data) return <ErrorBox message={plans.error ?? "Could not load the form."} onRetry={() => window.location.reload()} />;
  const { lists, settings } = plans.data;
  const options = (k: keyof typeof lists) => lists[k].map((i) => ({ value: i.code, label: i.label }));
  const count = (v: string) => Math.max(0, Math.floor(Number(v)) || 0);
  const ready = f.ownerName.trim() && f.organisation.trim() && f.phone.trim() && f.companyType && f.industry && f.state && f.siteName.trim() && f.establishmentType && f.employeeCount !== "";

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await call<{ companyId: string }>("startTrial", { ...f, employeeCount: count(f.employeeCount), contractWorkerCount: count(f.contractWorkerCount) });
      setCompanyId(r.companyId);
      // The live profile now exists, so the app opens by itself.
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start the demo");
      setBusy(false);
    }
  };
  return (
    <div className="login">
      <form className="card login-card wide" onSubmit={submit}>
        <h1>Tell us about your organisation</h1>
        <p className="muted">We use this to find the laws that apply to you. You can change it later. Your {settings.trialDays}-day demo starts when you finish.</p>
        <div className="grid2">
          <TextField label="Your name" value={f.ownerName} onChange={set("ownerName")} required />
          <TextField label="Phone" type="tel" value={f.phone} onChange={set("phone")} required />
          <TextField label="Organisation name" value={f.organisation} onChange={set("organisation")} required />
          <Select label="Company type" value={f.companyType} onChange={set("companyType")} options={options("companyTypes")} required />
          <Select label="Industry" value={f.industry} onChange={set("industry")} options={options("industries")} required />
          <Select label="State" value={f.state} onChange={set("state")} options={options("states")} required />
          <TextField label="Factory or site name" value={f.siteName} onChange={set("siteName")} required placeholder="Main factory" />
          <Select label="Type of site" value={f.establishmentType} onChange={set("establishmentType")} options={options("establishmentTypes")} required />
          <TextField label="City" value={f.city} onChange={set("city")} />
          <TextField label="Employees" type="number" value={f.employeeCount} onChange={set("employeeCount")} required />
          <TextField label="Contract workers" type="number" value={f.contractWorkerCount} onChange={set("contractWorkerCount")} />
        </div>
        {error && <Banner kind="error">{error}</Banner>}
        <Button variant="primary" type="submit" busy={busy} disabled={!ready}>Start my free demo</Button>
        <Button variant="text" type="button" onClick={() => signOut(auth)} disabled={busy}>Sign out</Button>
      </form>
    </div>
  );
}
