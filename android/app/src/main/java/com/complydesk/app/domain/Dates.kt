package com.complydesk.app.domain

import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

/** Business dates are ISO strings (YYYY-MM-DD) in Indian Standard Time, as on the server. */
object Dates {
    val IST: ZoneId = ZoneId.of("Asia/Kolkata")
    private val display = DateTimeFormatter.ofPattern("d MMM yyyy", Locale.ENGLISH)
    private val displayShort = DateTimeFormatter.ofPattern("d MMM", Locale.ENGLISH)

    fun today(): String = LocalDate.now(IST).toString()

    fun parse(iso: String?): LocalDate? = try {
        if (iso.isNullOrBlank()) null else LocalDate.parse(iso)
    } catch (_: Exception) {
        null
    }

    fun format(iso: String?): String = parse(iso)?.format(display) ?: (iso ?: "")
    fun formatShort(iso: String?): String = parse(iso)?.format(displayShort) ?: (iso ?: "")

    fun daysBetween(fromIso: String, toIso: String): Long? {
        val a = parse(fromIso) ?: return null
        val b = parse(toIso) ?: return null
        return java.time.temporal.ChronoUnit.DAYS.between(a, b)
    }

    fun plusDays(iso: String, days: Long): String = (parse(iso) ?: LocalDate.now(IST)).plusDays(days).toString()

    /** 1 April of the Indian financial year containing [iso]. */
    fun financialYearStart(iso: String): String {
        val d = parse(iso) ?: LocalDate.now(IST)
        val year = if (d.monthValue >= 4) d.year else d.year - 1
        return LocalDate.of(year, 4, 1).toString()
    }

    /** "Due in 3 days", "Due today", "5 days overdue". */
    fun relativeDue(dueIso: String, today: String = today()): String {
        val days = daysBetween(today, dueIso) ?: return ""
        return when {
            days == 0L -> "Due today"
            days == 1L -> "Due tomorrow"
            days > 1 -> "Due in $days days"
            days == -1L -> "1 day overdue"
            else -> "${-days} days overdue"
        }
    }
}
