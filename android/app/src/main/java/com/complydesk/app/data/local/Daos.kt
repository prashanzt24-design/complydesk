package com.complydesk.app.data.local

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import androidx.room.Transaction
import androidx.room.Upsert
import kotlinx.coroutines.flow.Flow

@Dao
interface ObligationDao {
    @Query("SELECT * FROM obligations WHERE companyId = :companyId ORDER BY dueDate")
    fun observe(companyId: String): Flow<List<ObligationEntity>>

    @Query("SELECT * FROM obligations WHERE companyId = :companyId")
    suspend fun all(companyId: String): List<ObligationEntity>

    @Query("SELECT * FROM obligations WHERE companyId = :companyId AND id = :id")
    fun observeOne(companyId: String, id: String): Flow<ObligationEntity?>

    @Query("SELECT * FROM obligations WHERE companyId = :companyId AND id = :id")
    suspend fun get(companyId: String, id: String): ObligationEntity?

    @Upsert
    suspend fun upsert(items: List<ObligationEntity>)

    @Query("DELETE FROM obligations WHERE companyId = :companyId")
    suspend fun clear(companyId: String)

    /** Replace the company's cached obligations with the server's current set. */
    @Transaction
    suspend fun replaceAll(companyId: String, items: List<ObligationEntity>) {
        clear(companyId)
        upsert(items)
    }
}

@Dao
interface CompanyDao {
    @Query("SELECT * FROM establishments WHERE companyId = :companyId ORDER BY name")
    fun establishments(companyId: String): Flow<List<EstablishmentEntity>>

    @Query("SELECT * FROM members WHERE companyId = :companyId ORDER BY displayName")
    fun members(companyId: String): Flow<List<MemberEntity>>

    @Query("SELECT * FROM members WHERE companyId = :companyId AND uid = :uid")
    fun member(companyId: String, uid: String): Flow<MemberEntity?>

    @Query("SELECT * FROM event_definitions WHERE companyId = :companyId ORDER BY code")
    fun eventDefinitions(companyId: String): Flow<List<EventDefinitionEntity>>

    @Query("DELETE FROM establishments WHERE companyId = :companyId")
    suspend fun clearEstablishments(companyId: String)

    @Query("DELETE FROM members WHERE companyId = :companyId")
    suspend fun clearMembers(companyId: String)

    @Query("DELETE FROM event_definitions WHERE companyId = :companyId")
    suspend fun clearEventDefinitions(companyId: String)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertEstablishments(items: List<EstablishmentEntity>)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertMembers(items: List<MemberEntity>)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertEventDefinitions(items: List<EventDefinitionEntity>)

    @Transaction
    suspend fun replaceEstablishments(companyId: String, items: List<EstablishmentEntity>) {
        clearEstablishments(companyId); insertEstablishments(items)
    }

    @Transaction
    suspend fun replaceMembers(companyId: String, items: List<MemberEntity>) {
        clearMembers(companyId); insertMembers(items)
    }

    @Transaction
    suspend fun replaceEventDefinitions(companyId: String, items: List<EventDefinitionEntity>) {
        clearEventDefinitions(companyId); insertEventDefinitions(items)
    }
}

@Dao
interface LookupDao {
    @Query("SELECT * FROM lookups ORDER BY list, position")
    fun observe(): Flow<List<LookupEntity>>

    @Query("DELETE FROM lookups WHERE list != '_system'")
    suspend fun clear()

    @Query("DELETE FROM lookups WHERE list = '_system'")
    suspend fun clearSystem()

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insert(items: List<LookupEntity>)

    @Transaction
    suspend fun replace(items: List<LookupEntity>) {
        clear(); insert(items)
    }

    /** config/system values are kept as list "_system", code = setting name, label = value. */
    @Transaction
    suspend fun replaceSystem(items: List<LookupEntity>) {
        clearSystem(); insert(items)
    }
}

@Dao
interface DetailDao {
    @Query("SELECT * FROM evidence WHERE companyId = :c AND obligationId = :o ORDER BY uploadedAtMillis DESC")
    fun evidence(c: String, o: String): Flow<List<EvidenceEntity>>

    @Query("SELECT * FROM history WHERE companyId = :c AND obligationId = :o ORDER BY atMillis DESC")
    fun history(c: String, o: String): Flow<List<HistoryEntity>>

    @Query("SELECT * FROM submissions WHERE companyId = :c AND obligationId = :o ORDER BY version DESC")
    fun submissions(c: String, o: String): Flow<List<SubmissionEntity>>

    @Query("DELETE FROM evidence WHERE companyId = :c AND obligationId = :o")
    suspend fun clearEvidence(c: String, o: String)

    @Query("DELETE FROM history WHERE companyId = :c AND obligationId = :o")
    suspend fun clearHistory(c: String, o: String)

    @Query("DELETE FROM submissions WHERE companyId = :c AND obligationId = :o")
    suspend fun clearSubmissions(c: String, o: String)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertEvidence(items: List<EvidenceEntity>)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertHistory(items: List<HistoryEntity>)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertSubmissions(items: List<SubmissionEntity>)

    @Transaction
    suspend fun replaceEvidence(c: String, o: String, items: List<EvidenceEntity>) {
        clearEvidence(c, o); insertEvidence(items)
    }

    @Transaction
    suspend fun replaceHistory(c: String, o: String, items: List<HistoryEntity>) {
        clearHistory(c, o); insertHistory(items)
    }

    @Transaction
    suspend fun replaceSubmissions(c: String, o: String, items: List<SubmissionEntity>) {
        clearSubmissions(c, o); insertSubmissions(items)
    }
}

@Dao
interface NotificationDao {
    @Query("SELECT * FROM notifications WHERE uid = :uid ORDER BY createdAtMillis DESC")
    fun observe(uid: String): Flow<List<NotificationEntity>>

    @Query("SELECT * FROM notifications WHERE uid = :uid")
    suspend fun snapshot(uid: String): List<NotificationEntity>

    @Query("SELECT COUNT(*) FROM notifications WHERE uid = :uid AND read = 0")
    fun unreadCount(uid: String): Flow<Int>

    @Query("SELECT id FROM notifications WHERE uid = :uid AND posted = 1")
    suspend fun postedIds(uid: String): List<String>

    @Query("UPDATE notifications SET posted = 1 WHERE uid = :uid AND id IN (:ids)")
    suspend fun markPosted(uid: String, ids: List<String>)

    @Query("UPDATE notifications SET read = 1 WHERE uid = :uid AND id = :id")
    suspend fun markReadLocally(uid: String, id: String)

    @Query("DELETE FROM notifications WHERE uid = :uid")
    suspend fun clear(uid: String)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insert(items: List<NotificationEntity>)

    /** Replace with the server's latest entries, keeping the local "posted" flags. */
    @Transaction
    suspend fun replace(uid: String, items: List<NotificationEntity>) {
        val posted = postedIds(uid).toSet()
        clear(uid)
        insert(items.map { if (it.id in posted) it.copy(posted = true) else it })
    }
}

@Dao
interface DraftDao {
    @Query("SELECT * FROM drafts WHERE companyId = :c AND obligationId = :o")
    fun observe(c: String, o: String): Flow<DraftEntity?>

    @Query("SELECT * FROM drafts WHERE companyId = :c AND obligationId = :o")
    suspend fun find(c: String, o: String): DraftEntity?

    @Upsert
    suspend fun upsert(d: DraftEntity)

    @Query("DELETE FROM drafts WHERE companyId = :c AND obligationId = :o")
    suspend fun delete(c: String, o: String)
}

@Dao
interface PendingOperationDao {
    @Query("SELECT * FROM pending_operations ORDER BY createdAtMillis")
    fun observeAll(): Flow<List<PendingOperationEntity>>

    @Query("SELECT * FROM pending_operations WHERE companyId = :c AND obligationId = :o ORDER BY createdAtMillis")
    fun observeFor(c: String, o: String): Flow<List<PendingOperationEntity>>

    @Query("SELECT * FROM pending_operations WHERE companyId = :c AND obligationId = :o ORDER BY createdAtMillis")
    suspend fun listFor(c: String, o: String): List<PendingOperationEntity>

    @Query("SELECT * FROM pending_operations ORDER BY createdAtMillis")
    suspend fun all(): List<PendingOperationEntity>

    @Query("SELECT * FROM pending_operations WHERE id = :id")
    suspend fun byId(id: String): PendingOperationEntity?

    @Insert
    suspend fun insert(op: PendingOperationEntity)

    @Upsert
    suspend fun update(op: PendingOperationEntity)

    @Query("DELETE FROM pending_operations WHERE id = :id")
    suspend fun delete(id: String)

    @Query("DELETE FROM pending_operations WHERE uid != :uid")
    suspend fun deleteForOtherUsers(uid: String)
}

@Dao
interface ReminderDao {
    @Query("SELECT EXISTS(SELECT 1 FROM sent_reminders WHERE `key` = :key)")
    suspend fun wasSent(key: String): Boolean

    @Insert(onConflict = OnConflictStrategy.IGNORE)
    suspend fun markSent(r: SentReminderEntity)

    @Query("DELETE FROM sent_reminders WHERE sentAtMillis < :before")
    suspend fun prune(before: Long)
}
