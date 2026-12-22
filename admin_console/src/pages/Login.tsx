import { FormEvent, useState } from "react";
import { Link } from "react-router-dom";
import { sendPasswordResetEmail, signInWithEmailAndPassword } from "firebase/auth";
import { auth, configMissing } from "../lib/firebase";
import { Banner, Button, TextField } from "../components/ui";

const authMessage = (code: string) => {
  switch (code) {
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return "The email or password is incorrect.";
    case "auth/too-many-requests":
      return "Too many attempts. Wait a few minutes, or reset your password.";
    case "auth/user-disabled":
      return "This account has been deactivated. Contact your administrator.";
    case "auth/network-request-failed":
      return "No connection to the server. Check your network.";
    default:
      return "Sign-in failed. Try again.";
  }
};

export function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
    } catch (err) {
      setError(authMessage((err as { code?: string }).code ?? ""));
    } finally {
      setBusy(false);
    }
  };

  const reset = async () => {
    if (!email.trim()) {
      setError("Enter your email address first.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await sendPasswordResetEmail(auth, email.trim());
      setInfo("If an account exists for this email, a password reset link has been sent.");
    } catch (err) {
      setError(authMessage((err as { code?: string }).code ?? ""));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login">
      <form className="card login-card" onSubmit={submit}>
        <Link to="/" className="site-brand">ComplyDesk</Link>
        <h1>Sign in</h1>
        <p className="muted">For account owners and company administrators.</p>
        {configMissing && <Banner kind="warning">Firebase is not configured. Copy .env.example to .env.local and fill in your project's web app settings.</Banner>}
        <TextField label="Email" type="email" value={email} onChange={setEmail} required />
        <TextField label="Password" type="password" value={password} onChange={setPassword} required />
        {error && <Banner kind="error">{error}</Banner>}
        {info && <Banner kind="info">{info}</Banner>}
        <Button variant="primary" type="submit" busy={busy} disabled={!email || !password}>
          Sign in
        </Button>
        <Button variant="text" type="button" onClick={reset} disabled={busy}>
          Forgot password?
        </Button>
        <p>New to ComplyDesk? <Link to="/signup">Start a free demo</Link></p>
      </form>
    </div>
  );
}
