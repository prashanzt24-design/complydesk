package com.complydesk.app.e2e

import android.app.Application
import android.net.Uri
import android.os.Looper
import androidx.test.core.app.ApplicationProvider
import androidx.work.testing.WorkManagerTestInitHelper
import com.complydesk.app.AppContainer
import com.complydesk.app.core.FirebaseConfig
import com.complydesk.app.data.local.PendingOperationEntity
import com.complydesk.app.data.repo.PickedFile
import com.complydesk.app.data.repo.SessionState
import com.complydesk.app.domain.Actor
import com.complydesk.app.domain.Dates
import com.complydesk.app.domain.Draft
import com.complydesk.app.domain.Obligation
import com.complydesk.app.domain.ObligationStatus
import com.complydesk.app.domain.WorkflowAction
import com.complydesk.app.domain.WorkflowRules
import com.complydesk.app.sync.SyncProcessor
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.flow.first
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.FixMethodOrder
import org.junit.Test
import org.junit.runner.RunWith
import org.junit.runners.MethodSorters
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.io.File

/**
 * Runs the app's real data layer (Firebase SDKs, LiveSync -> Room, the offline
 * queue and SyncProcessor) against the local Firebase emulators seeded with
 * `npm run seed:demo` (backend/functions). Skipped unless -Pcomplydesk.e2e=true.
 *
 *   firebase emulators:start --project demo-complydesk --only auth,firestore,functions,storage
 *   (cd backend/functions && npm run build && npm run seed:demo)
 *   ./gradlew :app:testDebugUnitTest --tests '*EmulatorFlowTest' -Pcomplydesk.e2e=true
 *
 * One test method so the steps share state and run in order.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
@FixMethodOrder(MethodSorters.NAME_ASCENDING)
class EmulatorFlowTest {
    private lateinit var c: AppContainer

    @Before
    fun setUp() {
        assumeTrue("Set -Pcomplydesk.e2e=true to run against the emulators", System.getProperty("complydesk.e2e") == "true")
        org.robolectric.shadows.ShadowLog.stream = System.out
        val app = ApplicationProvider.getApplicationContext<Application>()
        WorkManagerTestInitHelper.initializeTestWorkManager(app)
        c = AppContainer(
            app,
            FirebaseConfig(
                projectId = "demo-complydesk",
                apiKey = "AIzaSyDemoKeyForLocalEmulatorsOnly00000",
                appId = "1:000000000000:android:0000000000000000",
                storageBucket = "demo-complydesk.appspot.com",
                functionsRegion = "asia-south1",
                useEmulators = true,
                emulatorHost = System.getProperty("complydesk.e2e.host") ?: "127.0.0.1",
                // Under Robolectric the JVM's HttpURLConnection reads headers case-sensitively, so the
                // Storage SDK goes through a small header-normalising shim (see android/README.md).
                storageEmulatorPort = (System.getProperty("complydesk.e2e.storagePort") ?: "9199").toInt(),
            ),
        )
    }

    // ---- helpers: Firebase delivers callbacks on the main looper, which Robolectric pauses ----

    private fun <T> run(timeoutMs: Long = 60_000, block: suspend CoroutineScope.() -> T): T {
        val job = CoroutineScope(Dispatchers.IO).async(block = block)
        val end = System.currentTimeMillis() + timeoutMs
        while (!job.isCompleted) {
            shadowOf(Looper.getMainLooper()).idle()
            Thread.sleep(20)
            check(System.currentTimeMillis() < end) { "Timed out" }
        }
        @OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)
        job.getCompletionExceptionOrNull()?.let { throw it }
        @OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)
        return job.getCompleted()
    }

    private fun waitUntil(what: String, timeoutMs: Long = 30_000, cond: () -> Boolean) {
        val end = System.currentTimeMillis() + timeoutMs
        while (!cond()) {
            shadowOf(Looper.getMainLooper()).idle()
            Thread.sleep(50)
            check(System.currentTimeMillis() < end) { "Timed out waiting for $what" }
        }
    }

    private data class Signed(val uid: String, val companyId: String, val actor: Actor)

    private fun signIn(who: String): Signed {
        c.sessionRepository.signOut()
        run { c.sessionRepository.signIn("$who@demo.local", "Demo@12345") }
        waitUntil("$who session") { c.sessionRepository.state.value is SessionState.Ready && (c.sessionRepository.state.value as SessionState.Ready).session.email == "$who@demo.local" }
        val s = (c.sessionRepository.state.value as SessionState.Ready).session
        c.liveSync.start(s.uid, s.companyId, s.superAdmin)
        waitUntil("$who obligations") { run { c.db.obligations().all(s.companyId) }.isNotEmpty() }
        return Signed(s.uid, s.companyId, Actor(s.uid, s.roles, s.superAdmin))
    }

    private fun obligation(companyId: String, id: String): Obligation = run { c.db.obligations().get(companyId, id)!!.toDomain() }

    private fun sync(): SyncProcessor.Outcome = run { c.syncProcessor.run() }.also { out ->
        if (out != SyncProcessor.Outcome.DONE) println("sync left: " + run { c.db.pending().all() }.map { "${it.type}/${it.action}/${it.stage}: ${it.lastError}" })
    }

    @Test
    fun fullWorkflowThroughTheAppDataLayer() {
        // 1. Maker signs in; the company, lookups and obligations reach Room.
        val maker = signIn("maker")
        val lookups = run { c.obligationRepository.lookups().first { it.items.isNotEmpty() } }
        assertEquals("Due", lookups.statusLabel(ObligationStatus.DUE))
        val all = run { c.db.obligations().all(maker.companyId) }.map { it.toDomain() }
        assertEquals(5, all.size)
        val due = all.first { it.status == ObligationStatus.DUE }
        assertEquals(maker.uid, due.makerId)
        assertTrue(due.requirements.evidenceRequired && due.requirements.checkerRequired && due.requirements.approverRequired)
        assertEquals(listOf(7, 3, 1, 0), due.reminderOffsets)
        assertEquals("Pune Plant", due.establishmentName)
        waitUntil("establishments") { run { c.obligationRepository.establishments(maker.companyId).first() }.size == 1 }

        // 2. A stale offline action is refused as a conflict and blocks later actions on that item.
        val overdue = all.first { it.status == ObligationStatus.OVERDUE }
        run {
            c.db.pending().insert(stale(maker, overdue, "PENDING"))
            c.obligationRepository.queueTransition(overdue, maker.actor, WorkflowAction.SAVE_DRAFT, null, Draft(null, "draft", ""))
        }
        sync()
        val afterConflict = run { c.db.pending().all() }
        assertEquals(2, afterConflict.size)
        assertEquals(PendingOperationEntity.STATE_FAILED, afterConflict.first().state)
        assertTrue("conflict message: " + afterConflict.first().lastError, afterConflict.first().lastError!!.contains("changed"))
        assertEquals(PendingOperationEntity.STATE_QUEUED, afterConflict.last().state)
        run { c.obligationRepository.discard(afterConflict.first()) }
        sync()
        assertTrue(run { c.db.pending().all() }.isEmpty())

        // 3. Offline: start, attach evidence and submit, then sync once in order.
        run { c.obligationRepository.queueTransition(due, maker.actor, WorkflowAction.START, null, Draft(null, "", "")) }
        val pdf = File.createTempFile("challan", ".pdf").apply { writeBytes("%PDF-1.4\n% ComplyDesk test\n".toByteArray()) }
        run { c.obligationRepository.queueUpload(due, maker.uid, PickedFile(Uri.fromFile(pdf), "ECR challan.pdf", pdf.length(), "application/pdf"), "Paid challan", null) }
        val submitDraft = Draft(Dates.today(), "TRRN-123456", "ECR filed and paid")
        run { c.obligationRepository.queueTransition(due, maker.actor, WorkflowAction.SUBMIT, null, submitDraft) }
        val queued = run { c.db.pending().all() }
        assertEquals(listOf("IN_PROGRESS"), queued.filter { it.action == "SUBMIT" }.map { it.expectedStatus })
        assertEquals("sync: " + run { c.db.pending().all() }.map { "${it.type}/${it.stage}: ${it.lastError}" }, SyncProcessor.Outcome.DONE, sync())
        assertTrue("queue drained: " + run { c.db.pending().all() }.map { it.lastError }, run { c.db.pending().all() }.isEmpty())
        waitUntil("submitted in Room") { obligation(maker.companyId, due.id).status == ObligationStatus.SUBMITTED }
        val submitted = obligation(maker.companyId, due.id)
        assertEquals(1, submitted.evidenceCount)
        assertEquals(1, submitted.submissionVersion)
        assertEquals("TRRN-123456", submitted.draft?.referenceNumber)

        // 4. A retried request with the same clientRequestId is replayed, not repeated.
        val replay = run {
            c.api.transitionObligation(maker.companyId, due.id, "SUBMIT", queued.last().id, null, null, submitDraft)
        }
        assertTrue(replay.replayed)
        assertEquals("SUBMITTED", replay.status)

        // 5. Detail listeners bring evidence, history and the submission snapshot into Room.
        val reg = c.liveSync.listenDetail(maker.companyId, due.id)
        waitUntil("detail") {
            run { c.obligationRepository.evidence(maker.companyId, due.id).first() }.any { it.status == "ACTIVE" } &&
                run { c.obligationRepository.submissions(maker.companyId, due.id).first() }.size == 1 &&
                run { c.obligationRepository.history(maker.companyId, due.id).first() }.size >= 4
        }
        reg.remove()
        val sub = run { c.obligationRepository.submissions(maker.companyId, due.id).first() }.single()
        assertEquals(1, sub.evidenceIds.size)
        assertEquals("ECR filed and paid", sub.draft.details)

        // 6. Checker sees the submission, gets a workflow notification and verifies it.
        val checker = signIn("checker")
        waitUntil("checker notification") { run { c.db.notifications().snapshot(checker.uid) }.any { it.obligationId == due.id } }
        val forChecker = obligation(checker.companyId, due.id)
        assertEquals(listOf(WorkflowAction.VERIFY, WorkflowAction.RETURN), WorkflowRules.availableActions(forChecker, checker.actor))
        run { c.obligationRepository.queueTransition(forChecker, checker.actor, WorkflowAction.VERIFY, "Matches the challan", null) }
        assertEquals(SyncProcessor.Outcome.DONE, sync())
        waitUntil("under review") { obligation(checker.companyId, due.id).status == ObligationStatus.UNDER_REVIEW }

        // 7. Approver opens the evidence privately and approves; the item locks.
        val approver = signIn("approver")
        val reg2 = c.liveSync.listenDetail(approver.companyId, due.id)
        waitUntil("approver evidence") { run { c.obligationRepository.evidence(approver.companyId, due.id).first() }.any { it.status == "ACTIVE" } }
        val ev = run { c.obligationRepository.evidence(approver.companyId, due.id).first() }.first { it.status == "ACTIVE" }
        val downloaded = run { c.obligationRepository.download(ev) }
        assertEquals(pdf.length(), downloaded.length())
        reg2.remove()
        val forApprover = obligation(approver.companyId, due.id)
        run { c.obligationRepository.queueTransition(forApprover, approver.actor, WorkflowAction.APPROVE, "OK", null) }
        assertEquals(SyncProcessor.Outcome.DONE, sync())
        waitUntil("approved") { obligation(approver.companyId, due.id).status == ObligationStatus.APPROVED }
        assertTrue(obligation(approver.companyId, due.id).locked)

        // 8. Manager records an event through the callable; it appears in Room.
        val manager = signIn("manager")
        waitUntil("event definitions") { run { c.obligationRepository.eventDefinitions(manager.companyId).first() }.isNotEmpty() }
        val eventDef = run { c.obligationRepository.eventDefinitions(manager.companyId).first() }.single()
        val est = run { c.obligationRepository.establishments(manager.companyId).first() }.single()
        run { c.obligationRepository.recordEvent(manager.companyId, eventDef.id, est.id, Dates.today(), "ACC-1", "Minor injury in press shop") }
        waitUntil("event obligation") { run { c.db.obligations().all(manager.companyId) }.any { it.eventReference == "ACC-1" } }
        c.liveSync.stop()
        c.sessionRepository.signOut()
    }

    private fun stale(s: Signed, o: Obligation, expected: String) = PendingOperationEntity(
        id = "stale-" + System.nanoTime(), uid = s.uid, companyId = o.companyId, obligationId = o.id, obligationTitle = o.title,
        type = PendingOperationEntity.TYPE_TRANSITION, action = "START", expectedStatus = expected, remarks = null, hasDraft = false,
        draftCompletedOn = null, draftReference = "", draftDetails = "", localFilePath = null, fileName = null, contentType = null,
        sizeBytes = null, description = null, replacesEvidenceId = null, evidenceId = null, storagePath = null,
        stage = PendingOperationEntity.STAGE_NEW, state = PendingOperationEntity.STATE_QUEUED, attempts = 0, lastError = null,
        createdAtMillis = System.currentTimeMillis() - 1000,
    )
}
