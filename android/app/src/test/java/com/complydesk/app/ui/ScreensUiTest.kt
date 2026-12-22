package com.complydesk.app.ui

import android.app.Application
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import com.complydesk.app.data.local.PendingOperationEntity
import com.complydesk.app.data.repo.AppSession
import com.complydesk.app.domain.CompanyRole
import com.complydesk.app.domain.Dates
import com.complydesk.app.ui.screens.DashboardScreen
import com.complydesk.app.ui.screens.ObligationDetailScreen
import com.complydesk.app.ui.theme.ComplyDeskTheme
import org.junit.After
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * Compose UI tests for the screens where mistakes cost the most: the
 * role-aware workflow actions on an obligation, sync feedback, and the
 * dashboard figures. The real screens render real Room data.
 *
 * The confirmation dialogs contain a text field, and Robolectric never
 * settles when a text field sits inside a dialog window, so the step behind
 * each dialog's Confirm button is tested in DetailViewModelTest instead.
 */
@RunWith(RobolectricTestRunner::class)
// A very tall screen so lazy lists compose every row: otherwise a "button is
// absent" assertion could pass just because the row was off screen.
@Config(sdk = [35], application = Application::class, qualifiers = "w411dp-h4000dp")
class ScreensUiTest {
    @get:Rule
    val compose = createComposeRule()

    private lateinit var t: TestApp
    private val today = Dates.today()

    @Before
    fun setUp() {
        t = TestApp()
    }

    @After
    fun tearDown() = t.close()

    // ---- obligation detail: role-aware workflow actions ------------------------

    @Test
    fun makerIsOfferedOnlyPreparationActions() {
        t.seed(obligation(status = "DUE"))
        showDetail(session("maker", CompanyRole.MAKER))

        compose.waitForText("Submit")
        assertButton("Start")
        assertButton("Save draft")
        compose.assertNothingWithText("Verify")
        compose.assertNothingWithText("Approve")
        compose.assertNothingWithText("Return for correction")
    }

    @Test
    fun checkerIsOfferedReviewActionsOnASubmission() {
        t.seed(obligation(status = "SUBMITTED", submittedBy = "maker"))
        showDetail(session("checker", CompanyRole.CHECKER))

        compose.waitForText("Verify")
        assertButton("Return for correction")
        compose.assertNothingWithText("Approve")
        compose.assertNothingWithText("Submit")
    }

    @Test
    fun makerWithCheckerRoleCannotReviewTheirOwnSubmission() {
        t.seed(obligation(status = "SUBMITTED", submittedBy = "maker", checkerId = null))
        showDetail(session("maker", CompanyRole.MAKER, CompanyRole.CHECKER))

        compose.waitForText("PF monthly return")
        compose.assertNothingWithText("Verify")
        compose.assertNothingWithText("Return for correction")
    }

    @Test
    fun approverActsOnlyAfterTheCheckerHasVerified() {
        t.seed(obligation(status = "SUBMITTED", submittedBy = "maker"))
        showDetail(session("approver", CompanyRole.APPROVER))

        compose.waitForText("PF monthly return")
        compose.assertNothingWithText("Approve")
        compose.assertNothingWithText("Reject")
    }

    @Test
    fun approvedObligationIsLockedAndOffersTheMakerNoActions() {
        t.seed(obligation(status = "APPROVED", submittedBy = "maker", verifiedBy = "checker", locked = true))
        showDetail(session("maker", CompanyRole.MAKER))

        compose.waitForText("Locked. Approved submissions cannot change unless a Company Admin reopens it.")
        compose.assertNothingWithText("Submit")
        compose.assertNothingWithText("Save draft")
        compose.assertNothingWithText("Actions")
    }

    // ---- sync feedback ------------------------------------------------------------

    @Test
    fun queuedActionIsShownAsWaitingWithTheStatusItWillLeadTo() {
        t.seed(obligation(status = "SUBMITTED", submittedBy = "maker"))
        t.queue(queuedTransition("VERIFY", uid = "checker", expectedStatus = "SUBMITTED"))
        showDetail(session("checker", CompanyRole.CHECKER))

        compose.waitForText("Waiting to sync: Verify")
        compose.waitForText("→ Under review after sync")
        // Once verified locally, the checker cannot verify again.
        compose.assertNothingWithText("Return for correction")
    }

    @Test
    fun actionRefusedByTheServerIsShownWithRetryAndDiscard() {
        t.seed(obligation(status = "SUBMITTED", submittedBy = "maker"))
        t.queue(
            queuedTransition(
                "VERIFY", uid = "checker", expectedStatus = "SUBMITTED",
                state = PendingOperationEntity.STATE_FAILED,
                lastError = "This compliance changed to RETURNED since you last loaded it. Refresh and try again.",
            ),
        )
        showDetail(session("checker", CompanyRole.CHECKER))

        compose.waitForText("Not sent")
        compose.waitForText("Verify: This compliance changed to RETURNED since you last loaded it. Refresh and try again.")
        assertButton("Retry")
        assertButton("Discard")
    }

    // ---- dashboard --------------------------------------------------------------

    @Test
    fun dashboardFiguresComeFromStoredObligations() {
        t.seed(
            obligation(id = "late", status = "OVERDUE", dueDate = Dates.plusDays(today, -3), overdue = true),
            obligation(id = "today", status = "DUE", dueDate = today, title = "ESI monthly contribution"),
            obligation(id = "done", status = "APPROVED", dueDate = Dates.plusDays(today, -1), locked = true, makerId = "someone-else"),
        )
        showDashboard(session("maker", CompanyRole.MAKER))

        compose.waitForText("Due today")
        compose.onNode(statTile("1", "Overdue")).assertExists()
        compose.onNode(statTile("1", "Due today")).assertExists()
        compose.onNode(statTile("2", "Waiting for me")).assertExists()
        compose.waitForText("ESI monthly contribution")
        compose.assertNothingWithText("No compliances yet")
    }

    @Test
    fun dashboardShowsAnEmptyStateRatherThanABlankScreen() {
        showDashboard(session("maker", CompanyRole.MAKER))

        compose.waitForText("No compliances yet")
        compose.waitForText("Nothing is waiting for you.")
    }

    // ---- helpers ----------------------------------------------------------------

    private fun showDetail(session: AppSession) {
        val ws = WorkspaceViewModel(t.c, session)
        compose.setContent { ComplyDeskTheme { ObligationDetailScreen(t.c, ws, OBLIGATION_ID, onBack = {}) } }
    }

    private fun showDashboard(session: AppSession) {
        val ws = WorkspaceViewModel(t.c, session)
        compose.setContent { ComplyDeskTheme { DashboardScreen(ws, onOpen = {}, onShowList = {}) } }
    }

    /** A dashboard tile showing exactly this value and label. */
    private fun statTile(value: String, label: String) = SemanticsMatcher("tile \"$label\" = $value") { node ->
        node.config.getOrNull(SemanticsProperties.Text)?.map { it.text } == listOf(value, label)
    }

    private fun assertButton(label: String) {
        compose.waitForText(label)
        compose.onNode(hasText(label) and hasClickAction()).assertExists()
    }
}
