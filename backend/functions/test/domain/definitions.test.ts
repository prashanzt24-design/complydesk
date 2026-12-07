import { describe, expect, it } from "vitest";
import { decidePendingVersion, decideStatusChange, DefinitionState, planProposal, searchTokens } from "../../src/domain/definitions";

const state = (over: Partial<DefinitionState> = {}): DefinitionState => ({
  status: "PENDING_APPROVAL", currentVersion: null, pendingVersion: 1, latestVersion: 1, ...over,
});
const ctx = (actorUid: string, selfApprovalAllowed = false) => ({ actorUid, proposedBy: "proposer", selfApprovalAllowed });

describe("definition lifecycle", () => {
  it("creates version 1 pending approval", () => {
    expect(planProposal(null)).toEqual({ ok: true, value: { version: 1, replacesPending: false, status: "PENDING_APPROVAL" } });
  });

  it("replaces an undecided pending version in place", () => {
    expect(planProposal(state())).toMatchObject({ ok: true, value: { version: 1, replacesPending: true } });
  });

  it("proposes the next version for an approved definition without changing its status", () => {
    const active = state({ status: "ACTIVE", currentVersion: 2, pendingVersion: null, latestVersion: 3 });
    expect(planProposal(active)).toMatchObject({ ok: true, value: { version: 4, replacesPending: false, status: "ACTIVE" } });
    const inactive = { ...active, status: "INACTIVE" as const };
    expect(planProposal(inactive)).toMatchObject({ value: { status: "INACTIVE" } });
  });

  it("sends a rejected, never-approved definition back to pending approval", () => {
    const rejected = state({ status: "REJECTED", pendingVersion: null, latestVersion: 1 });
    expect(planProposal(rejected)).toMatchObject({ ok: true, value: { version: 2, status: "PENDING_APPROVAL" } });
  });

  it("approves a first version and activates the definition", () => {
    expect(decidePendingVersion(state(), 1, "APPROVE", ctx("approver"))).toEqual({
      ok: true, value: { status: "ACTIVE", currentVersion: 1, supersedes: null },
    });
  });

  it("supersedes the previous approved version", () => {
    const s = state({ status: "INACTIVE", currentVersion: 1, pendingVersion: 2, latestVersion: 2 });
    expect(decidePendingVersion(s, 2, "APPROVE", ctx("approver"))).toEqual({
      ok: true, value: { status: "INACTIVE", currentVersion: 2, supersedes: 1 },
    });
  });

  it("rejecting keeps an approved definition in force", () => {
    const s = state({ status: "ACTIVE", currentVersion: 1, pendingVersion: 2, latestVersion: 2 });
    expect(decidePendingVersion(s, 2, "REJECT", ctx("approver"))).toMatchObject({ ok: true, value: { status: "ACTIVE", currentVersion: 1 } });
    expect(decidePendingVersion(state(), 1, "REJECT", ctx("approver"))).toMatchObject({ ok: true, value: { status: "REJECTED", currentVersion: null } });
  });

  it("blocks self-approval unless allowed", () => {
    expect(decidePendingVersion(state(), 1, "APPROVE", ctx("proposer"))).toMatchObject({ ok: false, code: "PERMISSION_DENIED" });
    expect(decidePendingVersion(state(), 1, "APPROVE", ctx("proposer", true))).toMatchObject({ ok: true });
  });

  it("detects stale or missing pending versions", () => {
    expect(decidePendingVersion(state({ pendingVersion: 2, latestVersion: 2 }), 1, "APPROVE", ctx("a"))).toMatchObject({ ok: false, code: "CONFLICT" });
    expect(decidePendingVersion(state({ pendingVersion: null }), 1, "APPROVE", ctx("a"))).toMatchObject({ ok: false, code: "CONFLICT" });
  });

  it("only toggles approved definitions", () => {
    expect(decideStatusChange(state(), "ACTIVE")).toMatchObject({ ok: false });
    expect(decideStatusChange(state({ status: "ACTIVE", currentVersion: 1 }), "INACTIVE")).toEqual({ ok: true, value: "INACTIVE" });
    expect(decideStatusChange(state({ status: "ACTIVE", currentVersion: 1 }), "ACTIVE")).toMatchObject({ ok: false });
  });

  it("builds search tokens", () => {
    expect(searchTokens({ code: "PF-ECR", title: "Monthly PF ECR filing", actName: "EPF Act", lawName: "" })).toEqual(
      expect.arrayContaining(["pf", "ecr", "monthly", "filing", "epf", "act"]),
    );
  });
});
