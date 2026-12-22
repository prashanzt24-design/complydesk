package com.complydesk.app.domain

/**
 * Client-side mirror of the backend workflow engine
 * (backend/functions/src/domain/workflow.ts, `decideTransition`).
 *
 * The app uses it only to decide which buttons to show, to explain why an
 * action is unavailable and to predict the status after a queued offline
 * action. The server re-checks every action and is always authoritative.
 */
data class Actor(val uid: String, val roles: Set<CompanyRole>, val superAdmin: Boolean = false)

sealed interface Decision {
    data class Allowed(val toStatus: ObligationStatus) : Decision
    data class Refused(val reason: String) : Decision
}

object WorkflowRules {

    fun statusAfterSubmit(r: Requirements): ObligationStatus = when {
        r.checkerRequired -> ObligationStatus.SUBMITTED
        r.approverRequired -> ObligationStatus.UNDER_REVIEW
        else -> ObligationStatus.COMPLETED
    }

    private fun canPrepare(o: Obligation, a: Actor): String? {
        if (CompanyRole.MAKER !in a.roles) return "Only a user with the Maker role can prepare or submit this compliance"
        if (o.requirements.makerRequired) {
            if (o.makerId == null) return "A Maker must be assigned before this compliance can be prepared"
            if (o.makerId != a.uid) return "Only the assigned Maker can prepare or submit this compliance"
        } else if (o.makerId != null && o.makerId != a.uid) {
            return "This compliance is assigned to another Maker"
        }
        return null
    }

    /**
     * @param evidenceCount active evidence including uploads queued offline.
     * @param remarks remarks the user entered (required for some actions).
     */
    fun decide(
        o: Obligation,
        a: Actor,
        action: WorkflowAction,
        remarks: String = "",
        evidenceCount: Int = o.evidenceCount,
        status: ObligationStatus = o.status,
    ): Decision {
        val r = remarks.trim()
        fun refuse(msg: String) = Decision.Refused(msg)
        val has = { role: CompanyRole -> role in a.roles }
        return when (action) {
            WorkflowAction.START, WorkflowAction.SAVE_DRAFT -> {
                if (o.locked) return refuse("This compliance is locked. It must be reopened before it can be changed")
                val allowed = if (action == WorkflowAction.START) {
                    setOf(ObligationStatus.PENDING, ObligationStatus.DUE, ObligationStatus.OVERDUE, ObligationStatus.RETURNED)
                } else ObligationStatus.PRE_SUBMISSION
                if (status !in allowed) return refuse("Not available while the status is ${status.defaultLabel}")
                canPrepare(o, a)?.let { return refuse(it) }
                Decision.Allowed(ObligationStatus.IN_PROGRESS)
            }
            WorkflowAction.SUBMIT -> {
                if (o.locked) return refuse("This compliance is locked. It must be reopened before it can be resubmitted")
                if (!status.isPreSubmission) return refuse("Cannot submit while the status is ${status.defaultLabel}")
                canPrepare(o, a)?.let { return refuse(it) }
                if (o.requirements.evidenceRequired && evidenceCount < 1) {
                    return refuse("Evidence is required. Upload at least one evidence file before submitting")
                }
                Decision.Allowed(statusAfterSubmit(o.requirements))
            }
            WorkflowAction.VERIFY -> {
                if (status != ObligationStatus.SUBMITTED) return refuse("Only submitted compliances can be verified")
                if (!o.requirements.checkerRequired) return refuse("This compliance does not use a Checker stage")
                if (!has(CompanyRole.CHECKER)) return refuse("Only a user with the Checker role can verify submissions")
                if (o.checkerId != null && o.checkerId != a.uid) return refuse("Only the assigned Checker can verify this submission")
                if (o.submittedBy == a.uid) return refuse("A Maker cannot act as Checker for their own submission")
                Decision.Allowed(if (o.requirements.approverRequired) ObligationStatus.UNDER_REVIEW else ObligationStatus.COMPLETED)
            }
            WorkflowAction.RETURN -> when (status) {
                ObligationStatus.SUBMITTED -> when {
                    !has(CompanyRole.CHECKER) -> refuse("Only a Checker can return a submitted compliance")
                    o.checkerId != null && o.checkerId != a.uid -> refuse("Only the assigned Checker can return this submission")
                    o.submittedBy == a.uid -> refuse("A Maker cannot review their own submission")
                    r.isEmpty() -> refuse("Remarks are required when returning a submission for correction")
                    else -> Decision.Allowed(ObligationStatus.RETURNED)
                }
                ObligationStatus.UNDER_REVIEW -> when {
                    !has(CompanyRole.APPROVER) -> refuse("Only an Approver can return a compliance under review")
                    o.approverId != null && o.approverId != a.uid -> refuse("Only the assigned Approver can return this submission")
                    o.submittedBy == a.uid -> refuse("A Maker cannot review their own submission")
                    o.verifiedBy == a.uid -> refuse("The Checker of a submission cannot also act as its Approver")
                    r.isEmpty() -> refuse("Remarks are required when returning a submission for correction")
                    else -> Decision.Allowed(ObligationStatus.RETURNED)
                }
                else -> refuse("Cannot return a compliance with status ${status.defaultLabel}")
            }
            WorkflowAction.APPROVE, WorkflowAction.REJECT -> when {
                status != ObligationStatus.UNDER_REVIEW -> refuse("Only compliances under review can be approved or rejected")
                !o.requirements.approverRequired -> refuse("This compliance does not use an Approver stage")
                !has(CompanyRole.APPROVER) -> refuse("Only a user with the Approver role can approve or reject")
                o.approverId != null && o.approverId != a.uid -> refuse("Only the assigned Approver can act on this submission")
                o.submittedBy == a.uid -> refuse("A Maker cannot approve their own submission")
                o.verifiedBy == a.uid -> refuse("The Checker of a submission cannot also act as its Approver")
                action == WorkflowAction.REJECT && r.isEmpty() -> refuse("Remarks are required when rejecting a submission")
                action == WorkflowAction.REJECT -> Decision.Allowed(ObligationStatus.REJECTED)
                else -> Decision.Allowed(ObligationStatus.APPROVED)
            }
            WorkflowAction.CANCEL -> when {
                status.isFinal -> refuse("Cannot cancel a compliance with status ${status.defaultLabel}")
                !(a.superAdmin || has(CompanyRole.COMPANY_ADMIN) || has(CompanyRole.COMPLIANCE_MANAGER)) ->
                    refuse("Only a Company Admin or Compliance Manager can cancel a compliance")
                r.isEmpty() -> refuse("A reason is required to cancel a compliance")
                else -> Decision.Allowed(ObligationStatus.CANCELLED)
            }
            WorkflowAction.REOPEN -> when {
                !status.isFinal -> refuse("Only approved, completed, rejected or cancelled compliances can be reopened")
                !(a.superAdmin || has(CompanyRole.COMPANY_ADMIN)) -> refuse("Only a Company Admin can reopen a compliance")
                r.isEmpty() -> refuse("A reason is required to reopen a compliance")
                else -> Decision.Allowed(ObligationStatus.RETURNED)
            }
        }
    }

    /**
     * Actions worth offering as buttons: those that would be allowed given
     * suitable remarks. Remarks are checked when the user confirms.
     */
    fun availableActions(o: Obligation, a: Actor, evidenceCount: Int = o.evidenceCount, status: ObligationStatus = o.status): List<WorkflowAction> =
        WorkflowAction.entries.filter { action ->
            val probe = if (action.needsRemarks) "x" else ""
            // SUBMIT stays visible without evidence so the user sees why it is blocked.
            val d = decide(o, a, action, probe, if (action == WorkflowAction.SUBMIT) maxOf(evidenceCount, 1) else evidenceCount, status)
            d is Decision.Allowed
        }.filterNot { it == WorkflowAction.START && status == ObligationStatus.IN_PROGRESS }
}
