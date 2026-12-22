/** User and Role Management for the selected company, plus platform user controls for Super Admins. */
import { useState } from "react";
import { orderBy } from "firebase/firestore";
import { COMPANY_ROLES, CompanyRole } from "@domain/types";
import { call } from "../lib/api";
import { useCollection, WithId } from "../lib/hooks";
import { useSession } from "../lib/session";
import { DataTable } from "../components/DataTable";
import { NeedsCompany, PageHeader } from "../components/Layout";
import { Banner, Button, CheckboxGroup, Chip, Dialog, PageState, TextArea, TextField, Toggle } from "../components/ui";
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
  const [notice, setNotice] = useState<{ text: string; link?: string } | null>(null);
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
              Password set-up link for the new user (share it securely; it expires):{" "}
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
                ? [{ key: "account", label: "Account", sortable: false, value: () => "", render: (r: WithId<Member>) => (r.uid !== user?.uid ? <Button variant="text" onClick={(e) => { e.stopPropagation(); setAccountDialog(r); }}>Platform access…</Button> : null) }]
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
    </>
  );
}

function MemberForm({ companyId, initial, establishments, onClose, onSaved }: { companyId: string; initial?: WithId<Member>; establishments: Array<WithId<{ name: string }>>; onClose: () => void; onSaved: (text: string, link?: string) => void }) {
  const { isSuperAdmin } = useSession();
  const [email, setEmail] = useState(initial?.email ?? "");
  const [displayName, setDisplayName] = useState(initial?.displayName ?? "");
  const [roles, setRoles] = useState<string[]>(initial?.roles ?? []);
  const [establishmentIds, setEstablishmentIds] = useState<string[]>(initial?.establishmentIds ?? []);
  const [active, setActive] = useState(initial?.active ?? true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const roleOptions = COMPANY_ROLES.filter((r) => isSuperAdmin || r !== "COMPANY_ADMIN" || initial?.roles.includes("COMPANY_ADMIN")).map((r) => ({ value: r, label: ROLE_LABELS[r] }));
  const conflicting = roles.includes("MAKER") && (roles.includes("CHECKER") || roles.includes("APPROVER"));

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await call<{ uid: string; passwordSetupLink: string | null }>("upsertMember", { companyId, email, displayName, roles, establishmentIds, active });
      onSaved(initial ? `${displayName} was updated.` : `${displayName} was added.`, r.passwordSetupLink ?? undefined);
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
          <Button variant="primary" busy={busy} disabled={!email.trim() || !displayName.trim() || roles.length === 0} onClick={save}>Save</Button>
        </>
      }
    >
      <div className="grid2">
        <TextField label="Email" type="email" value={email} onChange={setEmail} required disabled={!!initial} />
        <TextField label="Name" value={displayName} onChange={setDisplayName} required />
      </div>
      <CheckboxGroup label="Roles" value={roles} onChange={setRoles} options={roleOptions} required />
      {!isSuperAdmin && <small className="hint">Only a Super Admin can grant or remove the Company Admin role.</small>}
      {conflicting && <Banner kind="info">This user can make and also check or approve. The system still stops anyone from checking or approving their own submission.</Banner>}
      <CheckboxGroup label="Establishment access" hint="Leave all unticked for access to every establishment and company-level records." value={establishmentIds} onChange={setEstablishmentIds} options={establishments.map((e) => ({ value: e.id, label: e.name }))} />
      <Toggle label="Active member" checked={active} onChange={setActive} hint="Inactive members lose access to this company immediately" />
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
