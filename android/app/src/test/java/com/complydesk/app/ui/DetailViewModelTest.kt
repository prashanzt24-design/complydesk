package com.complydesk.app.ui

import android.app.Application
import android.os.Looper
import com.complydesk.app.data.local.PendingOperationEntity
import com.complydesk.app.data.repo.AppSession
import com.complydesk.app.domain.CompanyRole
import com.complydesk.app.domain.Dates
import com.complydesk.app.domain.Draft
import com.complydesk.app.domain.WorkflowAction
import com.complydesk.app.ui.screens.DetailViewModel
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/**
 * What happens when a user confirms a workflow dialog on the detail screen:
 * DetailViewModel.perform either refuses with a message the screen shows, or
 * queues exactly one operation for the server. Nothing fails silently.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class DetailViewModelTest {
    private lateinit var t: TestApp
    private val collectors = CoroutineScope(Dispatchers.Main + Job())

    @Before
    fun setUp() {
        t = TestApp()
    }

    @After
    fun tearDown() {
        collectors.cancel()
        t.close()
    }

    @Test
    fun submitWithoutACompletionDateIsRefusedWithAMessageAndNothingIsQueued() {
        t.seed(obligation(status = "DUE"))
        val vm = loaded(session("maker", CompanyRole.MAKER))

        vm.perform(WorkflowAction.SUBMIT, "")

        assertEquals("Enter the completion date before submitting", vm.message.value)
        assertTrue(t.pending().isEmpty())
    }

    @Test
    fun submitWithCompletionDetailsQueuesTheSubmissionWithItsDraft() {
        t.seed(obligation(status = "IN_PROGRESS"))
        val vm = loaded(session("maker", CompanyRole.MAKER))
        vm.editDraft(Draft(completedOn = Dates.today(), referenceNumber = "ECR-2026-11-0042", details = "Filed on the EPFO portal"))

        vm.perform(WorkflowAction.SUBMIT, "")
        awaitPending(1)

        with(t.pending().single { it.type == PendingOperationEntity.TYPE_TRANSITION }) {
            assertEquals("SUBMIT", action)
            assertEquals("IN_PROGRESS", expectedStatus)
            assertTrue(hasDraft)
            assertEquals("ECR-2026-11-0042", draftReference)
        }
    }

    @Test
    fun checkerVerificationIsQueuedWithTheStatusTheCheckerSaw() {
        t.seed(obligation(status = "SUBMITTED", submittedBy = "maker"))
        val vm = loaded(session("checker", CompanyRole.CHECKER))

        vm.perform(WorkflowAction.VERIFY, "")
        awaitPending(1)

        with(t.pending().single()) {
            assertEquals(PendingOperationEntity.TYPE_TRANSITION, type)
            assertEquals("VERIFY", action)
            // Sent to the server so it can detect that someone else acted first.
            assertEquals("SUBMITTED", expectedStatus)
            assertEquals(PendingOperationEntity.STATE_QUEUED, state)
        }
        awaitMessage(vm)
        assertTrue(vm.message.value!!.startsWith("Verify: saved."))
    }

    @Test
    fun returnWithoutRemarksIsRefused() {
        t.seed(obligation(status = "SUBMITTED", submittedBy = "maker"))
        val vm = loaded(session("checker", CompanyRole.CHECKER))

        vm.perform(WorkflowAction.RETURN, "  ")

        assertTrue("expected a refusal message", vm.message.value?.isNotBlank() == true)
        assertTrue(t.pending().isEmpty())
    }

    @Test
    fun makerCannotVerifyTheirOwnSubmissionEvenWithTheCheckerRole() {
        t.seed(obligation(status = "SUBMITTED", submittedBy = "maker", checkerId = null))
        val vm = loaded(session("maker", CompanyRole.MAKER, CompanyRole.CHECKER))

        vm.perform(WorkflowAction.VERIFY, "")

        assertTrue("expected a refusal message", vm.message.value?.isNotBlank() == true)
        assertTrue(t.pending().isEmpty())
    }

    // ---- helpers ----------------------------------------------------------------

    /** A DetailViewModel whose obligation has loaded from Room, as on screen. */
    private fun loaded(session: AppSession): DetailViewModel {
        val vm = DetailViewModel(t.c, session, OBLIGATION_ID)
        // The screen collects these; their values stay null without a collector.
        collectors.launch { vm.obligation.collect {} }
        collectors.launch { vm.effective.collect {} }
        collectors.launch { vm.pending.collect {} }
        await("obligation to load") { vm.effective.value != null }
        return vm
    }

    private fun awaitPending(n: Int) = await("$n pending operation(s)") { t.pending().size == n }

    private fun awaitMessage(vm: DetailViewModel) = await("a message") { vm.message.value != null }

    private fun await(what: String, condition: () -> Boolean) {
        val deadline = System.currentTimeMillis() + 10_000
        while (System.currentTimeMillis() < deadline) {
            shadowOf(Looper.getMainLooper()).idle()
            if (condition()) return
            Thread.sleep(20)
        }
        fail("Timed out waiting for $what")
    }
}
