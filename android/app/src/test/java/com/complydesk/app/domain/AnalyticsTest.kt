package com.complydesk.app.domain

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.YearMonth

class AnalyticsTest {
    private val today = "2026-12-14"
    private val crit = listOf(
        LookupItem("criticalities", "CRITICAL", "Critical", "#B3261E", 1, emptyList(), emptyList(), true),
        LookupItem("criticalities", "HIGH", "High", null, 2, emptyList(), emptyList(), true),
    )

    @Test fun dashboardMatchesConsoleDefinitions() {
        val list = listOf(
            obligation(id = "a", status = ObligationStatus.APPROVED, dueDate = "2026-12-01"),
            obligation(id = "b", status = ObligationStatus.OVERDUE, dueDate = "2026-12-10", overdue = true, criticality = "CRITICAL"),
            obligation(id = "c", status = ObligationStatus.IN_PROGRESS, dueDate = "2026-12-14"),
            obligation(id = "d", status = ObligationStatus.DUE, dueDate = "2026-12-18"),
            obligation(id = "e", status = ObligationStatus.CANCELLED, dueDate = "2026-12-02"),
            obligation(id = "f", status = ObligationStatus.COMPLETED, dueDate = "2026-12-12", establishmentId = null),
        )
        val s = Analytics.dashboard(list, today, crit, "maker")
        assertEquals(5, s.total) // cancelled excluded
        assertEquals(1, s.dueToday)
        assertEquals(2, s.dueThisWeek)
        assertEquals(1, s.overdue)
        assertEquals(1, s.criticalOverdue)
        assertEquals(4, s.dueSoFar)
        assertEquals(2, s.closed)
        assertEquals(50, s.compliancePercent)
        assertEquals(3, s.myOpenTasks)
        assertEquals(listOf("Company level", "Plant E1"), s.establishments.map { it.name })
        assertEquals(100, s.establishments.first().percent)
    }

    @Test fun emptyDashboardHasNoPercent() {
        assertNull(Analytics.dashboard(emptyList(), today, crit, null).compliancePercent)
    }

    @Test fun myTaskFollowsStage() {
        assertTrue(Analytics.isMyTask(obligation(status = ObligationStatus.SUBMITTED), "checker"))
        assertFalse(Analytics.isMyTask(obligation(status = ObligationStatus.SUBMITTED), "maker"))
        assertTrue(Analytics.isMyTask(obligation(status = ObligationStatus.UNDER_REVIEW), "approver"))
        assertFalse(Analytics.isMyTask(obligation(status = ObligationStatus.APPROVED), "approver"))
    }

    @Test fun filterMatches() {
        val o = obligation(dueDate = "2026-12-20")
        assertTrue(ObligationFilter(query = "pf monthly").matches(o, "maker", today))
        assertFalse(ObligationFilter(query = "gratuity").matches(o, "maker", today))
        assertTrue(ObligationFilter(establishmentId = "E1").matches(o, null, today))
        assertFalse(ObligationFilter(establishmentId = ObligationFilter.COMPANY_LEVEL).matches(o, null, today))
        assertFalse(ObligationFilter(toDate = "2026-12-19").matches(o, null, today))
        assertFalse(ObligationFilter(onlyLate = true).matches(o, null, today))
        assertTrue(ObligationFilter(onlyMine = true).matches(o, "maker", today))
    }

    @Test fun sortingPutsLateWorkFirst() {
        val list = listOf(
            obligation(id = "closed", status = ObligationStatus.APPROVED, dueDate = "2026-11-01"),
            obligation(id = "soon", dueDate = "2026-12-15"),
            obligation(id = "late", status = ObligationStatus.OVERDUE, dueDate = "2026-12-01"),
        )
        assertEquals(listOf("late", "soon", "closed"), list.sortedForWork(today) { 1 }.map { it.id })
    }

    @Test fun monthGridIsMondayFirst() {
        val cells = CalendarModel.monthGrid(YearMonth.of(2026, 12)) // 1 Dec 2026 is a Tuesday
        assertNull(cells[0])
        assertEquals(1, cells[1]!!.dayOfMonth)
        assertEquals(0, cells.size % 7)
    }

    @Test fun csvQuotesAndBlocksFormulas() {
        assertEquals("\"a,b\"", ReportExport.escape("a,b"))
        assertEquals("\"say \"\"hi\"\"\"", ReportExport.escape("say \"hi\""))
        assertEquals("'=SUM(A1)", ReportExport.escape("=SUM(A1)"))
        val csv = ReportExport.csv(listOf(obligation()), today, { it.defaultLabel }) { _, c -> c }
        assertTrue(csv.startsWith("Code,Title,"))
        assertEquals(2, csv.trim().lines().size)
    }

    @Test fun remindersOnOffsetsAndOverdue() {
        val o = obligation(dueDate = "2026-12-17", reminderOffsets = listOf(3, 0))
        assertEquals(1, ReminderPlanner.remindersFor(o, "maker", today).size)
        assertTrue(ReminderPlanner.remindersFor(o, "maker", "2026-12-15").isEmpty())
        assertTrue(ReminderPlanner.remindersFor(o, "checker", today).isEmpty())
        val late = obligation(status = ObligationStatus.OVERDUE, dueDate = "2026-12-10")
        assertTrue(ReminderPlanner.remindersFor(late, "maker", today).single().title.startsWith("Overdue"))
    }

    @Test fun datesInIndia() {
        assertEquals("2026-04-01", Dates.financialYearStart("2026-12-14"))
        assertEquals("2025-04-01", Dates.financialYearStart("2026-03-31"))
        assertEquals("Due today", Dates.relativeDue("2026-12-14", today))
        assertEquals("3 days overdue", Dates.relativeDue("2026-12-11", today))
        assertEquals("14 Dec 2026", Dates.format("2026-12-14"))
    }
}
