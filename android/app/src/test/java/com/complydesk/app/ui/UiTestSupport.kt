package com.complydesk.app.ui

import android.app.Application
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isDialog
import androidx.compose.ui.test.junit4.ComposeContentTestRule
import androidx.test.core.app.ApplicationProvider
import androidx.work.testing.WorkManagerTestInitHelper
import com.complydesk.app.AppContainer
import com.complydesk.app.core.FirebaseConfig
import com.complydesk.app.data.local.ObligationEntity
import com.complydesk.app.data.local.PendingOperationEntity
import com.complydesk.app.data.repo.AppSession
import com.complydesk.app.domain.CompanyRole
import com.complydesk.app.domain.Dates
import com.google.firebase.FirebaseApp
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals

/**
 * A real AppContainer (Room, repositories, WorkManager) for JVM UI tests.
 * Firebase points at 127.0.0.2, where nothing listens, so the app behaves as
 * it does offline and no test reaches a server.
 */
class TestApp {
    val app: Application = ApplicationProvider.getApplicationContext()
    val c: AppContainer

    init {
        WorkManagerTestInitHelper.initializeTestWorkManager(app)
        c = AppContainer(
            app,
            FirebaseConfig(
                projectId = "demo-complydesk",
                apiKey = "test-api-key",
                appId = "1:000000000000:android:0000000000000000",
                storageBucket = "demo-complydesk.appspot.com",
                functionsRegion = "asia-south1",
                useEmulators = true,
                emulatorHost = "127.0.0.2",
            ),
        )
    }

    fun close() {
        c.db.close()
        app.deleteDatabase("complydesk.db")
        // A fresh FirebaseApp per test, so emulator settings can be applied again.
        FirebaseApp.getApps(app).forEach { it.delete() }
    }

    fun seed(vararg items: ObligationEntity) = runBlocking { c.db.obligations().upsert(items.toList()) }

    fun queue(op: PendingOperationEntity) = runBlocking { c.db.pending().insert(op) }

    fun pending(): List<PendingOperationEntity> = runBlocking { c.db.pending().all() }
}

const val COMPANY = "C1"
const val OBLIGATION_ID = "D1__E1__2026-11_P1"

fun session(uid: String, vararg roles: CompanyRole) =
    AppSession(uid, "$uid@example.com", uid.replaceFirstChar { it.uppercase() }, false, COMPANY, "Acme Industries", roles.toSet())

fun obligation(
    status: String,
    id: String = OBLIGATION_ID,
    title: String = "PF monthly return",
    dueDate: String = Dates.plusDays(Dates.today(), 5),
    makerId: String? = "maker",
    checkerId: String? = "checker",
    submittedBy: String? = null,
    verifiedBy: String? = null,
    locked: Boolean = false,
    overdue: Boolean = false,
) = ObligationEntity(
    companyId = COMPANY, id = id, definitionId = "D1", code = "PF-ECR", title = title, complianceType = "RETURN",
    criticality = "HIGH", frequency = "MONTHLY", department = null, legalReference = "EPF Act, Para 38",
    establishmentId = "E1", establishmentName = "Pune plant", periodKey = "2026-11/P1", periodStart = "2026-11-01",
    periodEnd = "2026-11-30", eventDate = null, eventReference = null, dueDate = dueDate,
    dueWindowStart = Dates.plusDays(dueDate, -7), makerRequired = true, checkerRequired = true, approverRequired = true,
    evidenceRequired = false, evidenceTypes = emptyList(), reminderOffsets = emptyList(), status = status, overdue = overdue,
    makerId = makerId, makerName = "Maker", checkerId = checkerId, checkerName = "Checker", approverId = "approver",
    approverName = "Approver", submittedBy = submittedBy, verifiedBy = verifiedBy, submissionVersion = if (submittedBy != null) 1 else 0,
    evidenceCount = 0, locked = locked, hasDraft = false, draftCompletedOn = null, draftReference = "", draftDetails = "",
    lastRemarks = null, updatedAtMillis = 0,
)

/** A queued workflow action, as the detail screen would have created it. */
fun queuedTransition(
    action: String,
    uid: String,
    expectedStatus: String,
    state: String = PendingOperationEntity.STATE_QUEUED,
    lastError: String? = null,
) = PendingOperationEntity(
    id = "op-$action", uid = uid, companyId = COMPANY, obligationId = OBLIGATION_ID, obligationTitle = "PF monthly return",
    type = PendingOperationEntity.TYPE_TRANSITION, action = action, expectedStatus = expectedStatus, remarks = null,
    hasDraft = false, draftCompletedOn = null, draftReference = "", draftDetails = "", localFilePath = null, fileName = null,
    contentType = null, sizeBytes = null, description = null, replacesEvidenceId = null, evidenceId = null,
    storagePath = null, stage = PendingOperationEntity.STAGE_NEW, state = state, attempts = if (lastError != null) 1 else 0,
    lastError = lastError, createdAtMillis = 1,
)

private const val WAIT_MS = 10_000L

fun ComposeContentTestRule.waitForText(text: String) =
    waitUntil(WAIT_MS) { onAllNodes(hasText(text)).fetchSemanticsNodes().isNotEmpty() }

/**
 * Asserts nothing on screen shows this text. Only meaningful because the test
 * screen is tall enough for lazy lists to compose every row.
 */
fun ComposeContentTestRule.assertNothingWithText(text: String) {
    waitForIdle()
    assertEquals("Expected no node with text \"$text\"", 0, onAllNodes(hasText(text) and !hasAnyAncestor(isDialog())).fetchSemanticsNodes().size)
}
