package com.complydesk.app.push

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Test

class PushPayloadTest {
    private val data = mapOf(
        "uid" to "U1",
        "notificationId" to "N1",
        "type" to "WORKFLOW",
        "title" to "PF return submitted",
        "body" to "Ready for your review.",
        "companyId" to "C1",
        "obligationId" to "D1__E1__2026-11_P1",
    )

    @Test fun parsesThePayloadForTheSignedInUser() {
        val n = PushPayload.parse(data, "U1", 1_000L)!!
        assertEquals("U1", n.uid)
        assertEquals("N1", n.id)
        assertEquals("WORKFLOW", n.type)
        assertEquals("PF return submitted", n.title)
        assertEquals("Ready for your review.", n.body)
        assertEquals("C1", n.companyId)
        assertEquals("D1__E1__2026-11_P1", n.obligationId)
        assertEquals(1_000L, n.createdAtMillis)
        assertFalse(n.read)
        assertFalse(n.posted)
    }

    @Test fun dropsPushesForAnotherUserOrWhenSignedOut() {
        assertNull(PushPayload.parse(data, "U2", 0L))
        assertNull(PushPayload.parse(data, null, 0L))
    }

    @Test fun emptyOptionalFieldsBecomeNullAndMissingTypeIsSystem() {
        val n = PushPayload.parse(data + mapOf("companyId" to "", "obligationId" to "", "type" to ""), "U1", 0L)!!
        assertNull(n.companyId)
        assertNull(n.obligationId)
        assertEquals("SYSTEM", n.type)
    }

    @Test fun rejectsMalformedPayloads() {
        assertNull(PushPayload.parse(data - "notificationId", "U1", 0L))
        assertNull(PushPayload.parse(data - "uid", "U1", 0L))
        assertNull(PushPayload.parse(data + mapOf("title" to "", "body" to ""), "U1", 0L))
    }
}
