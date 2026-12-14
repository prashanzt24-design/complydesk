package com.complydesk.app.data.repo

import com.complydesk.app.core.Errors
import com.complydesk.app.core.FirebaseProvider
import com.complydesk.app.data.local.AppDatabase
import com.complydesk.app.data.local.ObligationEntity
import com.complydesk.app.data.remote.FirestoreMappers
import com.complydesk.app.domain.Dates
import com.google.firebase.firestore.ListenerRegistration
import com.google.firebase.firestore.Query
import com.google.firebase.firestore.QuerySnapshot
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.tasks.await

/** What the app knows about its connection to the server. */
data class SyncStatus(val online: Boolean = false, val lastSyncMillis: Long? = null, val error: String? = null)

/**
 * Keeps Room in step with Firestore for the selected company while the app is
 * open. Only server-confirmed snapshots are written, so an offline start never
 * wipes the device copy. Background workers use [fetchOnce] instead.
 */
class LiveSync(
    private val firebase: FirebaseProvider,
    private val db: AppDatabase,
    private val scope: CoroutineScope,
) {
    private val registrations = mutableListOf<ListenerRegistration>()
    private var obligationRegs = mutableListOf<ListenerRegistration>()
    private var key: String? = null
    private var accessKey: String? = null
    private val mutex = Mutex()

    private val _status = MutableStateFlow(SyncStatus())
    val status: StateFlow<SyncStatus> = _status.asStateFlow()

    /** Start (or keep) listeners for this user and company. */
    fun start(uid: String, companyId: String, superAdmin: Boolean) {
        val k = "$uid/$companyId"
        if (k == key) return
        stop()
        key = k
        val fs = firebase.firestore
        val company = fs.collection("companies").document(companyId)

        registrations += fs.document("config/lookups").addSnapshotListener { s, e ->
            if (e != null) return@addSnapshotListener onError(e)
            if (s == null || s.metadata.isFromCache || !s.exists()) return@addSnapshotListener
            scope.launch { db.lookups().replace(FirestoreMappers.lookups(s)) }
        }
        registrations += fs.document("config/system").addSnapshotListener { s, e ->
            if (e != null) return@addSnapshotListener onError(e)
            if (s == null || s.metadata.isFromCache || !s.exists()) return@addSnapshotListener
            val items = s.data.orEmpty().filterValues { it is Number || it is String || it is Boolean }.map { (k, v) ->
                com.complydesk.app.data.local.LookupEntity("_system", k, v.toString(), null, null, emptyList(), emptyList(), true, 0)
            }
            scope.launch { db.lookups().replaceSystem(items) }
        }
        registrations += company.collection("establishments").addSnapshotListener { s, e ->
            if (e != null) return@addSnapshotListener onError(e)
            if (s == null || s.metadata.isFromCache) return@addSnapshotListener
            scope.launch { db.company().replaceEstablishments(companyId, s.documents.map { FirestoreMappers.establishment(companyId, it) }) }
        }
        registrations += company.collection("definitions").whereEqualTo("eventBased", true).addSnapshotListener { s, e ->
            if (e != null) return@addSnapshotListener onError(e)
            if (s == null || s.metadata.isFromCache) return@addSnapshotListener
            val active = s.documents.filter { it.getString("status") == "ACTIVE" }
            scope.launch { db.company().replaceEventDefinitions(companyId, active.map { FirestoreMappers.eventDefinition(companyId, it) }) }
        }
        registrations += company.collection("members").addSnapshotListener { s, e ->
            if (e != null) return@addSnapshotListener onError(e)
            if (s == null || s.metadata.isFromCache) return@addSnapshotListener
            val members = s.documents.map { FirestoreMappers.member(companyId, it) }
            scope.launch { db.company().replaceMembers(companyId, members) }
            // The obligation query depends on which establishments this user may see.
            val me = members.firstOrNull { it.uid == uid }
            val ids = if (superAdmin || me == null || me.establishmentIds.isEmpty()) null else me.establishmentIds.sorted()
            listenObligations(companyId, ids)
        }
        registrations += fs.collection("users/$uid/notifications")
            .orderBy("createdAt", Query.Direction.DESCENDING).limit(NOTIFICATION_LIMIT)
            .addSnapshotListener { s, e ->
                if (e != null) return@addSnapshotListener onError(e)
                if (s == null || s.metadata.isFromCache) return@addSnapshotListener
                scope.launch { db.notifications().replace(uid, s.documents.map { FirestoreMappers.notification(uid, it) }) }
            }
    }

    /** All-access users get one query; restricted users one per chunk of 30 establishments (Firestore `in` limit). */
    private fun listenObligations(companyId: String, establishmentIds: List<String>?) {
        val ak = "$companyId:${establishmentIds?.joinToString(",") ?: "*"}"
        if (ak == accessKey) return
        accessKey = ak
        obligationRegs.forEach { it.remove() }
        obligationRegs = mutableListOf()
        val queries = obligationQueries(companyId, establishmentIds)
        val parts = arrayOfNulls<List<ObligationEntity>>(queries.size)
        if (queries.isEmpty()) {
            scope.launch { db.obligations().replaceAll(companyId, emptyList()) }
            return
        }
        queries.forEachIndexed { i, q ->
            obligationRegs += q.addSnapshotListener { s, e ->
                if (e != null) return@addSnapshotListener onError(e)
                if (s == null || s.metadata.isFromCache) return@addSnapshotListener
                parts[i] = s.documents.map { FirestoreMappers.obligation(companyId, it) }
                if (parts.all { it != null }) {
                    val all = parts.flatMap { it!! }
                    scope.launch {
                        mutex.withLock { db.obligations().replaceAll(companyId, all) }
                        _status.value = SyncStatus(online = true, lastSyncMillis = System.currentTimeMillis())
                    }
                }
            }
        }
    }

    private fun obligationQueries(companyId: String, establishmentIds: List<String>?): List<Query> {
        val col = firebase.firestore.collection("companies/$companyId/obligations")
        val since = Dates.plusDays(Dates.today(), -HISTORY_DAYS)
        if (establishmentIds == null) return listOf(col.whereGreaterThanOrEqualTo("dueDate", since))
        return establishmentIds.chunked(30).map { chunk ->
            col.whereIn("establishmentId", chunk).whereGreaterThanOrEqualTo("dueDate", since)
        }
    }

    /** Listen to an obligation's evidence, history and submissions while its screen is open. */
    fun listenDetail(companyId: String, obligationId: String): ListenerRegistration {
        val ref = firebase.firestore.document("companies/$companyId/obligations/$obligationId")
        val regs = listOf(
            ref.collection("evidence").addSnapshotListener { s, e ->
                if (e != null || s == null || s.metadata.isFromCache) return@addSnapshotListener
                scope.launch { db.details().replaceEvidence(companyId, obligationId, s.documents.map { FirestoreMappers.evidence(companyId, obligationId, it) }) }
            },
            ref.collection("history").addSnapshotListener { s, e ->
                if (e != null || s == null || s.metadata.isFromCache) return@addSnapshotListener
                scope.launch { db.details().replaceHistory(companyId, obligationId, s.documents.map { FirestoreMappers.history(companyId, obligationId, it) }) }
            },
            ref.collection("submissions").addSnapshotListener { s, e ->
                if (e != null || s == null || s.metadata.isFromCache) return@addSnapshotListener
                scope.launch { db.details().replaceSubmissions(companyId, obligationId, s.documents.map { FirestoreMappers.submission(companyId, obligationId, it) }) }
            },
            // Obligations older than the listened window are fetched on demand.
            ref.addSnapshotListener { s, e ->
                if (e != null || s == null || s.metadata.isFromCache || !s.exists()) return@addSnapshotListener
                scope.launch { db.obligations().upsert(listOf(FirestoreMappers.obligation(companyId, s))) }
            },
        )
        return ListenerRegistration { regs.forEach { it.remove() } }
    }

    fun stop() {
        registrations.forEach { it.remove() }
        registrations.clear()
        obligationRegs.forEach { it.remove() }
        obligationRegs = mutableListOf()
        key = null
        accessKey = null
    }

    private fun onError(e: Exception) {
        _status.value = _status.value.copy(online = false, error = Errors.classify(e).message)
    }

    /**
     * One-shot refresh for background work: obligations (respecting the user's
     * establishment access) and notifications.
     */
    suspend fun fetchOnce(uid: String, companyId: String, superAdmin: Boolean) {
        val fs = firebase.firestore
        val me = fs.document("companies/$companyId/members/$uid").get().await()
        val ids = (me.get("establishmentIds") as? List<*>)?.mapNotNull { it as? String }.orEmpty()
        val restricted = if (superAdmin || ids.isEmpty()) null else ids.sorted()
        val all = obligationQueries(companyId, restricted).flatMap { q ->
            q.get().await().documents.map { FirestoreMappers.obligation(companyId, it) }
        }
        mutex.withLock { db.obligations().replaceAll(companyId, all) }
        val notes: QuerySnapshot = fs.collection("users/$uid/notifications")
            .orderBy("createdAt", Query.Direction.DESCENDING).limit(NOTIFICATION_LIMIT).get().await()
        db.notifications().replace(uid, notes.documents.map { FirestoreMappers.notification(uid, it) })
    }

    companion object {
        /** Closed items due longer ago than this are not kept on the device. */
        const val HISTORY_DAYS = 400L
        const val NOTIFICATION_LIMIT = 100L
    }
}
