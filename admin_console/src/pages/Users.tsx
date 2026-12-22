/** User and Role Management for the selected company, plus platform user controls for Super Admins. */
import { useEffect, useState } from "react";
import { orderBy } from "firebase/firestore";
import { ActionCodeSettings, sendPasswordResetEmail } from "firebase/auth";
import { passwordProblems } from "@domain/passwords";
import { COMPANY_ROLES, CompanyRole } from "@domain/types";
import { call } from "../lib/api";
import { auth, usingEmulators } from "../lib/firebase";
import { toSetPasswordLink } from "./SetPassword";
import { useCollection, WithId } from "../lib/hooks";
import { useSession } from "../lib/session";
import { DataTable } from "../components/DataTable";
import { NeedsCompany, PageHeader } from "../components/Layout";
import { Banner, Button, CheckboxGroup, Chip, Dialog, PageState, Select, TextArea, TextField, Toggle } from "../components/ui";
import { useDocument } from "../lib/hooks";

export const ROLE_LABELS: Record<CompanyRole, string> = {
  COMPANY_ADMIN: "Company Admin",
  COMPLIANCE_MANAGER: "HR / Compliance Manager",
  MAKER: "Maker",
  CHECKER: "Checker",
  APPROVER: "Approver",
  AUDITOR: "Auditor",
};

export interface Member {
  uid: string;
  email: string;
  displayName: string;
  roles: CompanyRole[];
  establishmentIds: string[];
  active: boolean;
}

export function UsersPage() {
  return (
    <NeedsCompany>
      <Users />
    </NeedsCompany>
  );
}

function Users() {
  const { companyId, isSuperAdmin, user } = useSession();
  const members = useCollection<Member>(`companies/${companyId}/members`, [orderBy("displayName")], companyId!);
  const establishments = useCollection<{ name: string }>(`companies/${companyId}/establishments`, [orderBy("name")], companyId!);
  const [editing, setEditing] = useState<WithId<Member> | "new" | null>(null);
  const [superDialog, setSuperDialog] = useState(false);
  const [accountDialog, setAccountDialog] = useState<WithId<Member> | null>(null);
  const [loginDialog, setLoginDialog] = useState<WithId<Member> | null>(null);
  const [notice, setNoticeState] = useState<{ text: string; link?: string } | null>(null);
  // Links point at this console's own "Set your password" page.
  const setNotice = (n: { text: string; link?: string } | null) => setNoticeState(n && { ...n, link: n.link && toSetPasswordLink(n.link) });
  useEffect(() => {
    if (notice) window.scrollTo({ top: 0, behavior: "smooth" });
  }, [notice]);
  const estName = (id: string) => establishments.data.find((e) => e.id === id)?.name ?? id;

  return (
    <>
      <PageHeader
        title="Users and roles"
        subtitle="Members of this company, their roles and the establishments they can access."
        actions={
          <>
            {isSuperAdmin && <Button onClick={() => setSuperDialog(true)}>Grant Super Admin</Button>}
            <Button variant="primary" onClick={() => setEditing("new")}>Add user</Button>
          </>
        }
      />
      {notice && (
        <Banner kind="success" onClose={() => setNotice(null)}>
          {notice.text}
          {notice.link && (
            <div className="small">
              Login link for the user (share it securely, for example by email or WhatsApp; it expires, and a newer link replaces it):{" "}
              <input readOnly className="copy" value={notice.link} onFocus={(e) => e.target.select()} aria-label="Password set-up link" />
            </div>
          )}
        </Banner>
      )}
      <PageState state={members}>
        {(rows) => (
          <DataTable
            rows={rows}
            emptyTitle="No users yet."
            onRowClick={(r) => setEditing(r)}
            columns={[
              { key: "name", label: "Name", value: (r) => r.displayName },
              { key: "email", label: "Email", value: (r) => r.email },
              { key: "roles", label: "Roles", value: (r) => r.roles.map((x) => ROLE_LABELS[x] ?? x).join(", ") },
              { key: "est", label: "Establishments", value: (r) => (r.establishmentIds?.length ? r.establishmentIds.map(estName).join(", ") : "All") },
              { key: "status", label: "Status", value: (r) => (r.active ? "Active" : "Inactive"), render: (r) => <Chip label={r.active ? "Active" : "Inactive"} color={r.active ? "#2E7D32" : "#455A64"} /> },
              ...(isSuperAdmin
                ? [{
                    key: "account",
                    label: "Account",
                    sortable: false,
                    value: () => "",
                    render: (r: WithId<Member>) =>
                      r.uid !== user?.uid ? (
                        <>
                          <Button variant="text" onClick={(e) => { e.stopPropagation(); setLoginDialog(r); }}>Login and password…</Button>
                          <Button variant="text" onClick={(e) => { e.stopPropagation(); setAccountDialog(r); }}>Platform access…</Button>
                        </>
                      ) : null,
                  }]
                : []),
            ]}
          />
        )}
      </PageState>
      {editing && (
        <MemberForm
          companyId={companyId!}
          initial={editing === "new" ? undefined : editing}
          establishments={establishments.data}
          onClose={() => setEditing(null)}
          onSaved={(text, link) => {
            setEditing(null);
            setNotice({ text, link });
          }}
        />
      )}
      {superDialog && <SuperAdminDialog onClose={() => setSuperDialog(false)} onDone={(t) => setNotice({ text: t })} />}
      {accountDialog && <AccountDialog member={accountDialog} onClose={() => setAccountDialog(null)} onDone={(t) => setNotice({ text: t })} />}
      {loginDialog && <LoginDialog member={loginDialog} onClose={() => setLoginDialog(null)} onDone={(text, link) => setNotice({ text, link })} />}
    </>
  );
}

function MemberForm({ companyId, initial, establishments, onClose, onSaved }: { companyId: string; initial?: WithId<Member>; establishments: Array<WithId<{ name: string }>>; onClose: () => void; onSaved: (text: string, link?: string) => void }) {
  const { isSuperAdmin, account } = useSession();
  const managesAdmins = isSuperAdmin || !!account?.companyIds.includes(companyId);
  const [email, setEmail] = useState(initial?.email ?? "");
  const [displayName, setDisplayName] = useState(initial?.displayName ?? "");
  const [roles, setRoles] = useState<string[]>(initial?.roles ?? []);
  const [establishmentIds, setEstablishmentIds] = useState<string[]>(initial?.establishmentIds ?? []);
  const [active, setActive] = useState(initial?.active ?? true);
  const [setup, setSetup] = useState<"EMAIL" | "LINK" | "PASSWORD">("EMAIL");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const roleOptions = COMPANY_ROLES.filter((r) => managesAdmins || r !== "COMPANY_ADMIN" || initial?.roles.includes("COMPANY_ADMIN")).map((r) => ({ value: r, label: ROLE_LABELS[r] }));
  const conflicting = roles.includes("MAKER") && (roles.includes("CHECKER") || roles.includes("APPROVER"));
  const isNew = !initial;
  const settingPassword = isNew && isSuperAdmin && setup === "PASSWORD";
  const problems = settingPassword ? passwordProblems(password) : [];

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await call<{ uid: string; passwordSetupLink: string | null }>("upsertMember", { companyId, email, displayName, roles, establishmentIds, active, ...(settingPassword ? { password } : {}) });
      if (initial) return onSaved(`${displayName} was updated.`);
      if (settingPassword) return onSaved(`${displayName} was added with the password you chose. Tell them the password securely; they can change it with Forgot password.`);
      if (setup === "EMAIL" && r.passwordSetupLink) {
        try {
          await sendPasswordResetEmail(auth, email.trim(), loginLinkSettings(roles));
          return onSaved(`${displayName} was added and a login link was emailed to ${email.trim()}.${EMULATOR_EMAIL_NOTE}`, r.passwordSetupLink);
        } catch {
          return onSaved(`${displayName} was added, but the login email could not be sent. Share the link below instead.`, r.passwordSetupLink);
        }
      }
      onSaved(r.passwordSetupLink ? `${displayName} was added. Copy the login link below and send it to them.` : `${displayName} already had an account and was added to this company. They can sign in with their existing password.`, r.passwordSetupLink ?? undefined);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save");
      setBusy(false);
    }
  };

  return (
    <Dialog
      title={initial ? `Edit ${initial.displayName}` : "Add user"}
      onClose={() => !busy && onClose()}
      footer={
        <>
          <Button variant="text" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button variant="primary" busy={busy} disabled={!email.trim() || !displayName.trim() || roles.length === 0 || problems.length > 0} onClick={save}>Save</Button>
        </>
      }
    >
      <div className="grid2">
        <TextField label="Email" type="email" value={email} onChange={setEmail} required disabled={!!initial} />
        <TextField label="Name" value={displayName} onChange={setDisplayName} required />
      </div>
      <CheckboxGroup label="Roles" value={roles} onChange={setRoles} options={roleOptions} required />
      {!managesAdmins && <small className="hint">Only the account owner can grant or remove the Company Admin role.</small>}
      {conflicting && <Banner kind="info">This user can make and also check or approve. The system still stops anyone from checking or approving their own submission.</Banner>}
      <CheckboxGroup label="Establishment access" hint="Leave all unticked for access to every establishment and company-level records." value={establishmentIds} onChange={setEstablishmentIds} options={establishments.map((e) => ({ value: e.id, label: e.name }))} />
      <Toggle label="Active member" checked={active} onChange={setActive} hint="Inactive members lose access to this company immediately" />
      {isNew && (
        <Select
          label="How the user gets their login"
          value={setup}
          onChange={(v) => setSetup(v as typeof setup)}
          options={[
            { value: "EMAIL", label: "Email them a link to choose their password" },
            { value: "LINK", label: "Show me a link to send them myself" },
            ...(isSuperAdmin ? [{ value: "PASSWORD", label: "Set their password now" }] : []),
          ]}
        />
      )}
      {settingPassword && <NewPasswordField value={password} onChange={setPassword} />}
      {isNew && <small className="hint">If this email already has a ComplyDesk account, the user keeps their existing password.</small>}
      {error && <Banner kind="error">{error}</Banner>}
    </Dialog>
  );
}

const EMULATOR_EMAIL_NOTE = usingEmulators ? " (Practice server: no real email is sent; the link appears in the server's log.)" : "";

/** Where the password page sends the user afterwards: the console for administrators, nowhere for app users. */
function loginLinkSettings(roles: string[]): ActionCodeSettings | undefined {
  return roles.includes("COMPANY_ADMIN") ? { url: `${window.location.origin}/login` } : undefined;
}

function NewPasswordField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [show, setShow] = useState(false);
  const problems = passwordProblems(value);
  return (
    <>
      <TextField label="Password" type={show ? "text" : "password"} value={value} onChange={onChange} required />
      <Toggle label="Show password" checked={show} onChange={setShow} />
      <small className="hint">{value && problems.length ? problems.join(" · ") : "At least 8 characters, with a capital letter, a lowercase letter and a number."}</small>
    </>
  );
}

/** Super Admin: send a login link, or set a new password, for a user. */
function LoginDialog({ member, onClose, onDone }: { member: WithId<Member>; onClose: () => void; onDone: (text: string, link?: string) => void }) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState<"EMAIL" | "COPY" | "PASSWORD" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const settings = loginLinkSettings(member.roles);

  const run = async (kind: "EMAIL" | "COPY" | "PASSWORD") => {
    setBusy(kind);
    setError(null);
    try {
      if (kind === "PASSWORD") {
        await call("setUserPassword", { uid: member.uid, password });
        onDone(`${member.displayName}'s password was changed and they were signed out on every device. Tell them the new password securely.`);
      } else if (kind === "COPY") {
        const r = await call<{ link: string }>("issueLoginLink", { uid: member.uid, delivery: "COPY" });
        onDone(`Login link created for ${member.displayName}. Copy it and send it to them.`, r.link);
      } else {
        const r = await call<{ email: string }>("issueLoginLink", { uid: member.uid, delivery: "EMAIL" });
        await sendPasswordResetEmail(auth, r.email, settings);
        onDone(`A login link was emailed to ${r.email}.${EMULATOR_EMAIL_NOTE}`);
      }
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "That did not work. Try again.");
      setBusy(null);
    }
  };

  return (
    <Dialog title={`Login and password: ${member.displayName}`} onClose={() => !busy && onClose()} footer={<Button variant="text" onClick={onClose} disabled={!!busy}>Close</Button>}>
      <h3>Send a login link</h3>
      <p>The link opens a page where {member.displayName} chooses a new password. It expires, and only the newest link works. Their current password keeps working until they change it.</p>
      <div className="actions">
        <Button variant="primary" busy={busy === "EMAIL"} disabled={!!busy} onClick={() => run("EMAIL")}>Email link to {member.email}</Button>
        <Button busy={busy === "COPY"} disabled={!!busy} onClick={() => run("COPY")}>Copy link to send myself</Button>
      </div>
      <h3>Set a new password</h3>
      <p>Use this when they cannot get the email. They are signed out on every device and must use the new password.</p>
      <NewPasswordField value={password} onChange={setPassword} />
      <div className="actions">
        <Button variant="danger" busy={busy === "PASSWORD"} disabled={!!busy || passwordProblems(password).length > 0} onClick={() => run("PASSWORD")}>Set new password</Button>
      </div>
      {error && <Banner kind="error">{error}</Banner>}
    </Dialog>
  );
}

function SuperAdminDialog({ onClose, onDone }: { onClose: () => void; onDone: (t: string) => void }) {
  const [email, setEmail] = useState("");
  const [grant, setGrant] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog
      title="Super Admin access"
      onClose={() => !busy && onClose()}
      footer={
        <>
          <Button variant="text" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button
            variant={grant ? "primary" : "danger"}
            busy={busy}
            disabled={!email.trim()}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                await call("setSuperAdmin", { email, superAdmin: grant });
                onDone(grant ? `${email} is now a Super Admin.` : `Super Admin access removed from ${email}.`);
                onClose();
              } catch (e) {
                setError(e instanceof Error ? e.message : "Could not save");
                setBusy(false);
              }
            }}
          >
            {grant ? "Grant" : "Revoke"}
          </Button>
        </>
      }
    >
      <p>Super Admins manage every company, global statutory data and platform settings.</p>
      <TextField label="Email of an existing user" type="email" value={email} onChange={setEmail} required />
      <Toggle label="Grant access (untick to revoke)" checked={grant} onChange={setGrant} />
      {error && <Banner kind="error">{error}</Banner>}
    </Dialog>
  );
}

/** Super Admin: activate or deactivate a user's platform account (signs them out everywhere). */
function AccountDialog({ member, onClose, onDone }: { member: WithId<Member>; onClose: () => void; onDone: (t: string) => void }) {
  const account = useDocument<{ active?: boolean }>(`users/${member.uid}`);
  const currentlyActive = account.data?.active !== false;
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog
      title={`Platform account: ${member.displayName}`}
      onClose={() => !busy && onClose()}
      footer={
        <>
          <Button variant="text" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button
            variant={currentlyActive ? "danger" : "primary"}
            busy={busy}
            disabled={account.loading || !reason.trim()}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                await call("setUserActive", { uid: member.uid, active: !currentlyActive, reason });
                onDone(currentlyActive ? `${member.displayName}'s account was deactivated.` : `${member.displayName}'s account was reactivated.`);
                onClose();
              } catch (e) {
                setError(e instanceof Error ? e.message : "Could not save");
                setBusy(false);
              }
            }}
          >
            {currentlyActive ? "Deactivate account" : "Reactivate account"}
          </Button>
        </>
      }
    >
      <p>
        The account is currently <strong>{account.loading ? "…" : currentlyActive ? "active" : "deactivated"}</strong>.{" "}
        {currentlyActive ? "Deactivating signs the user out everywhere and blocks access to every company." : "Reactivating restores sign-in; company memberships are unchanged."}
      </p>
      <TextArea label="Reason" value={reason} onChange={setReason} required />
      {error && <Banner kind="error">{error}</Banner>}
    </Dialog>
  );
}
