package com.complydesk.app.domain

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class WorkflowRulesTest {
    private fun allowed(d: Decision) = (d as? Decision.Allowed)?.toStatus
    private fun refused(d: Decision) = (d as? Decision.Refused)?.reason

    @Test fun makerStartsAndSubmitsToChecker() {
        val o = obligation()
        assertEquals(ObligationStatus.IN_PROGRESS, allowed(WorkflowRules.decide(o, MAKER, WorkflowAction.START)))
        assertEquals(ObligationStatus.SUBMITTED, allowed(WorkflowRules.decide(o, MAKER, WorkflowAction.SUBMIT)))
    }

    @Test fun submitSkipsStagesThatAreNotRequired() {
        val noChecker = obligation(requirements = Requirements(true, checkerRequired = false, approverRequired = true, evidenceRequired = false))
        assertEquals(ObligationStatus.UNDER_REVIEW, allowed(WorkflowRules.decide(noChecker, MAKER, WorkflowAction.SUBMIT)))
        val makerOnly = obligation(requirements = Requirements(true, false, false, false))
        assertEquals(ObligationStatus.COMPLETED, allowed(WorkflowRules.decide(makerOnly, MAKER, WorkflowAction.SUBMIT)))
    }

    @Test fun onlyAssignedMakerCanPrepare() {
        val o = obligation(makerId = "someone-else")
        assertTrue(refused(WorkflowRules.decide(o, MAKER, WorkflowAction.START))!!.contains("assigned Maker"))
        val unassigned = obligation(makerId = null)
        assertTrue(refused(WorkflowRules.decide(unassigned, MAKER, WorkflowAction.START))!!.contains("must be assigned"))
        val optional = obligation(makerId = null, requirements = Requirements(makerRequired = false))
        assertEquals(ObligationStatus.IN_PROGRESS, allowed(WorkflowRules.decide(optional, MAKER, WorkflowAction.START)))
    }

    @Test fun evidenceRequiredBlocksSubmit() {
        val o = obligation(requirements = Requirements(evidenceRequired = true))
        assertTrue(refused(WorkflowRules.decide(o, MAKER, WorkflowAction.SUBMIT))!!.contains("Evidence is required"))
        assertEquals(ObligationStatus.SUBMITTED, allowed(WorkflowRules.decide(o, MAKER, WorkflowAction.SUBMIT, evidenceCount = 1)))
    }

    @Test fun segregationOfDuties() {
        // A person with both roles cannot check their own submission.
        val both = Actor("maker", setOf(CompanyRole.MAKER, CompanyRole.CHECKER, CompanyRole.APPROVER))
        val submitted = obligation(status = ObligationStatus.SUBMITTED, checkerId = null, submittedBy = "maker")
        assertTrue(refused(WorkflowRules.decide(submitted, both, WorkflowAction.VERIFY))!!.contains("own submission"))
        val review = obligation(status = ObligationStatus.UNDER_REVIEW, approverId = null, submittedBy = "x", verifiedBy = "maker")
        assertTrue(refused(WorkflowRules.decide(review, both, WorkflowAction.APPROVE))!!.contains("Checker of a submission"))
    }

    @Test fun checkerVerifiesOrReturnsWithRemarks() {
        val o = obligation(status = ObligationStatus.SUBMITTED, submittedBy = "maker")
        assertEquals(ObligationStatus.UNDER_REVIEW, allowed(WorkflowRules.decide(o, CHECKER, WorkflowAction.VERIFY)))
        assertTrue(refused(WorkflowRules.decide(o, CHECKER, WorkflowAction.RETURN, ""))!!.contains("Remarks"))
        assertEquals(ObligationStatus.RETURNED, allowed(WorkflowRules.decide(o, CHECKER, WorkflowAction.RETURN, "Wrong challan")))
    }

    @Test fun approverApprovesOrRejects() {
        val o = obligation(status = ObligationStatus.UNDER_REVIEW, submittedBy = "maker", verifiedBy = "checker")
        assertEquals(ObligationStatus.APPROVED, allowed(WorkflowRules.decide(o, APPROVER, WorkflowAction.APPROVE)))
        assertTrue(refused(WorkflowRules.decide(o, APPROVER, WorkflowAction.REJECT))!!.contains("Remarks"))
        assertEquals(ObligationStatus.REJECTED, allowed(WorkflowRules.decide(o, APPROVER, WorkflowAction.REJECT, "Late")))
        assertTrue(refused(WorkflowRules.decide(o, CHECKER, WorkflowAction.APPROVE)) != null)
    }

    @Test fun lockedAndFinalItems() {
        val approved = obligation(status = ObligationStatus.APPROVED, locked = true)
        assertTrue(refused(WorkflowRules.decide(approved, MAKER, WorkflowAction.SAVE_DRAFT)) != null)
        assertTrue(refused(WorkflowRules.decide(approved, MANAGER, WorkflowAction.CANCEL, "x")) != null)
        assertTrue(refused(WorkflowRules.decide(approved, MANAGER, WorkflowAction.REOPEN, "x"))!!.contains("Company Admin"))
        assertEquals(ObligationStatus.RETURNED, allowed(WorkflowRules.decide(approved, ADMIN, WorkflowAction.REOPEN, "Wrong period")))
    }

    @Test fun cancelNeedsManagerAndReason() {
        val o = obligation()
        assertTrue(refused(WorkflowRules.decide(o, MAKER, WorkflowAction.CANCEL, "x")) != null)
        assertTrue(refused(WorkflowRules.decide(o, MANAGER, WorkflowAction.CANCEL, ""))!!.contains("reason"))
        assertEquals(ObligationStatus.CANCELLED, allowed(WorkflowRules.decide(o, MANAGER, WorkflowAction.CANCEL, "Unit closed")))
    }

    @Test fun availableActionsPerRole() {
        val due = obligation()
        assertEquals(listOf(WorkflowAction.START, WorkflowAction.SAVE_DRAFT, WorkflowAction.SUBMIT), WorkflowRules.availableActions(due, MAKER))
        assertEquals(listOf(WorkflowAction.CANCEL), WorkflowRules.availableActions(due, MANAGER))
        assertTrue(WorkflowRules.availableActions(due, CHECKER).isEmpty())
        val submitted = obligation(status = ObligationStatus.SUBMITTED, submittedBy = "maker")
        assertEquals(listOf(WorkflowAction.VERIFY, WorkflowAction.RETURN), WorkflowRules.availableActions(submitted, CHECKER))
        // SUBMIT stays offered without evidence so the reason can be shown.
        val needsEvidence = obligation(requirements = Requirements(evidenceRequired = true))
        assertTrue(WorkflowAction.SUBMIT in WorkflowRules.availableActions(needsEvidence, MAKER))
    }

    @Test fun predictedStatusDrivesNextActions() {
        val o = obligation()
        val afterSubmit = WorkflowRules.availableActions(o, MAKER, status = ObligationStatus.SUBMITTED)
        assertFalse(WorkflowAction.SUBMIT in afterSubmit)
    }
}
