package com.complydesk.app.domain

import com.complydesk.app.data.repo.Lookups
import org.junit.Assert.assertEquals
import org.junit.Test

class LookupsTest {
    private fun item(code: String, label: String) = LookupItem("obligationStatuses", code, label, null, null, emptyList(), emptyList(), true)

    @Test
    fun statusLabelUsesTheAdminConfiguredLabel() {
        assertEquals("Awaiting checker", Lookups(listOf(item("SUBMITTED", "Awaiting checker"))).statusLabel(ObligationStatus.SUBMITTED))
    }

    @Test
    fun statusLabelFallsBackToTheBuiltInLabelRatherThanTheRawCode() {
        // Before lookups first sync to the device.
        assertEquals("Under review", Lookups(emptyList()).statusLabel(ObligationStatus.UNDER_REVIEW))
        // A configured list that is missing a status, or has a blank label.
        val partial = Lookups(listOf(item("DUE", "Due"), item("RETURNED", " ")))
        assertEquals("In progress", partial.statusLabel(ObligationStatus.IN_PROGRESS))
        assertEquals("Returned", partial.statusLabel(ObligationStatus.RETURNED))
    }
}
