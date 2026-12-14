package com.complydesk.app.domain

/**
 * Dashboard figures, filters, calendar grouping and report export, computed
 * from cached obligation records with the same definitions as the admin
 * console dashboard (admin_console/src/pages/Dashboard.tsx).
 */
data class EstablishmentPerformance(
    val key: String,
    val name: String,
    val dueSoFar: Int,
    val closed: Int,
    val late: Int,
) {
    val percent: Int? get() = if (dueSoFar == 0) null else Math.round(closed * 100.0 / dueSoFar).toInt()
}

data class DashboardStats(
    val total: Int,
    val byStatus: Map<ObligationStatus, Int>,
    val dueToday: Int,
    val dueThisWeek: Int,
    val overdue: Int,
    val criticalOverdue: Int,
    val dueSoFar: Int,
    val closed: Int,
    val compliancePercent: Int?,
    val myOpenTasks: Int,
    val establishments: List<EstablishmentPerformance>,
)

object Analytics {

    /** True when the item is late and still needs work. */
    fun isLate(o: Obligation, today: String): Boolean =
        !o.status.isFinal && (o.overdue || o.status == ObligationStatus.OVERDUE || o.dueDate < today)

    /** Codes of the criticality levels with the top (lowest) rank. */
    fun topCriticalities(criticalities: List<LookupItem>): Set<String> {
        val ranked = criticalities.filter { it.rank != null }
        if (ranked.isEmpty()) return setOf("CRITICAL")
        val top = ranked.minOf { it.rank!! }
        return ranked.filter { it.rank == top }.map { it.code }.toSet()
    }

    /** Is the item waiting for this user to act (as Maker, Checker or Approver)? */
    fun isMyTask(o: Obligation, uid: String): Boolean = when (o.status) {
        ObligationStatus.PENDING, ObligationStatus.DUE, ObligationStatus.OVERDUE,
        ObligationStatus.IN_PROGRESS, ObligationStatus.RETURNED -> o.makerId == uid
        ObligationStatus.SUBMITTED -> o.checkerId == uid
        ObligationStatus.UNDER_REVIEW -> o.approverId == uid
        else -> false
    }

    fun dashboard(all: List<Obligation>, today: String, criticalities: List<LookupItem>, uid: String?): DashboardStats {
        val list = all.filter { it.status != ObligationStatus.CANCELLED }
        val critical = topCriticalities(criticalities)
        val late = list.filter { isLate(it, today) && it.status != ObligationStatus.REJECTED }
        val dueSoFar = list.filter { it.dueDate <= today }
        val closed = dueSoFar.count { it.status.isClosed }
        val weekEnd = Dates.plusDays(today, 7)
        val perEstablishment = dueSoFar.groupBy { it.establishmentId ?: "COMPANY" }.map { (key, items) ->
            EstablishmentPerformance(
                key = key,
                name = items.first().establishmentName ?: "Company level",
                dueSoFar = items.size,
                closed = items.count { it.status.isClosed },
                late = items.count { isLate(it, today) && it.status != ObligationStatus.REJECTED },
            )
        }.sortedBy { it.name.lowercase() }
        return DashboardStats(
            total = list.size,
            byStatus = list.groupingBy { it.status }.eachCount(),
            dueToday = list.count { it.dueDate == today && !it.status.isFinal },
            dueThisWeek = list.count { it.dueDate in today..weekEnd && !it.status.isFinal },
            overdue = late.size,
            criticalOverdue = late.count { it.criticality in critical },
            dueSoFar = dueSoFar.size,
            closed = closed,
            compliancePercent = if (dueSoFar.isEmpty()) null else Math.round(closed * 100.0 / dueSoFar.size).toInt(),
            myOpenTasks = if (uid == null) 0 else list.count { isMyTask(it, uid) },
            establishments = perEstablishment,
        )
    }
}

/** Filters shared by the compliance list, calendar and reports. */
data class ObligationFilter(
    val query: String = "",
    val statuses: Set<ObligationStatus> = emptySet(),
    val establishmentId: String? = null,
    val criticality: String? = null,
    val complianceType: String? = null,
    val fromDate: String? = null,
    val toDate: String? = null,
    val onlyMine: Boolean = false,
    val onlyLate: Boolean = false,
) {
    val isActive: Boolean
        get() = query.isNotBlank() || statuses.isNotEmpty() || establishmentId != null || criticality != null ||
            complianceType != null || fromDate != null || toDate != null || onlyMine || onlyLate

    fun matches(o: Obligation, uid: String?, today: String): Boolean {
        if (statuses.isNotEmpty() && o.status !in statuses) return false
        if (establishmentId != null) {
            if (establishmentId == COMPANY_LEVEL) { if (o.establishmentId != null) return false }
            else if (o.establishmentId != establishmentId) return false
        }
        if (criticality != null && o.criticality != criticality) return false
        if (complianceType != null && o.complianceType != complianceType) return false
        if (fromDate != null && o.dueDate < fromDate) return false
        if (toDate != null && o.dueDate > toDate) return false
        if (onlyMine && (uid == null || !Analytics.isMyTask(o, uid))) return false
        if (onlyLate && !Analytics.isLate(o, today)) return false
        val q = query.trim().lowercase()
        if (q.isNotEmpty()) {
            val hay = listOf(o.code, o.title, o.establishmentName.orEmpty(), o.legalReference, o.periodKey, o.eventReference.orEmpty())
            if (hay.none { it.lowercase().contains(q) }) return false
        }
        return true
    }

    companion object {
        const val COMPANY_LEVEL = "__COMPANY__"
    }
}

/** Default ordering: late first, then by due date, then by criticality rank. */
fun List<Obligation>.sortedForWork(today: String, rankOf: (String) -> Int): List<Obligation> =
    sortedWith(
        compareBy<Obligation>({ if (it.status.isFinal) 1 else 0 }, { if (Analytics.isLate(it, today)) 0 else 1 })
            .thenBy { it.dueDate }
            .thenBy { rankOf(it.criticality) }
            .thenBy { it.title.lowercase() },
    )

object CalendarModel {
    /** Obligations keyed by due date (ISO) for the given month (yyyy-MM). */
    fun byDay(list: List<Obligation>, month: String): Map<String, List<Obligation>> =
        list.filter { it.dueDate.startsWith(month) }.groupBy { it.dueDate }

    /** Cells of a Monday-first month grid; null for padding. */
    fun monthGrid(month: java.time.YearMonth): List<java.time.LocalDate?> {
        val first = month.atDay(1)
        val lead = first.dayOfWeek.value - 1
        val days = (1..month.lengthOfMonth()).map { month.atDay(it) }
        val cells = List<java.time.LocalDate?>(lead) { null } + days
        val trail = (7 - cells.size % 7) % 7
        return cells + List(trail) { null }
    }
}

object ReportExport {
    val HEADER = listOf(
        "Code", "Title", "Establishment", "Compliance type", "Criticality", "Frequency", "Period", "Due date",
        "Status", "Late", "Maker", "Checker", "Approver", "Evidence files", "Submission version", "Legal reference",
    )

    fun csv(list: List<Obligation>, today: String, statusLabel: (ObligationStatus) -> String, label: (String, String) -> String): String {
        val sb = StringBuilder()
        sb.append(HEADER.joinToString(",") { escape(it) }).append("\r\n")
        for (o in list) {
            val row = listOf(
                o.code, o.title, o.establishmentName ?: "Company level", label("complianceTypes", o.complianceType),
                label("criticalities", o.criticality), label("frequencies", o.frequency), o.periodKey, o.dueDate,
                statusLabel(o.status), if (Analytics.isLate(o, today)) "Yes" else "No", o.makerName.orEmpty(),
                o.checkerName.orEmpty(), o.approverName.orEmpty(), o.evidenceCount.toString(), o.submissionVersion.toString(),
                o.legalReference,
            )
            sb.append(row.joinToString(",") { escape(it) }).append("\r\n")
        }
        return sb.toString()
    }

    /** RFC 4180 quoting, and neutralises spreadsheet formula injection. */
    fun escape(value: String): String {
        var v = value
        if (v.isNotEmpty() && v[0] in "=+-@\t\r") v = "'$v"
        return if (v.any { it == ',' || it == '"' || it == '\n' || it == '\r' }) "\"" + v.replace("\"", "\"\"") + "\"" else v
    }
}

/** Which local reminders are due today for one obligation (sent at most once each). */
object ReminderPlanner {
    data class Reminder(val key: String, val title: String, val body: String)

    fun remindersFor(o: Obligation, uid: String, today: String): List<Reminder> {
        if (o.status.isFinal || !Analytics.isMyTask(o, uid)) return emptyList()
        val days = Dates.daysBetween(today, o.dueDate) ?: return emptyList()
        val offsets = o.reminderOffsets.ifEmpty { listOf(7, 3, 1, 0) }
        return when {
            days < 0 -> listOf(Reminder("${o.id}|overdue|$today", "Overdue: ${o.title}", "${-days} day(s) past the due date of ${Dates.format(o.dueDate)}."))
            days.toInt() in offsets -> listOf(
                Reminder(
                    "${o.id}|due|${o.dueDate}|$days",
                    if (days == 0L) "Due today: ${o.title}" else "Due in $days day(s): ${o.title}",
                    listOfNotNull(o.establishmentName, "Due ${Dates.format(o.dueDate)}").joinToString(" · "),
                ),
            )
            else -> emptyList()
        }
    }
}
