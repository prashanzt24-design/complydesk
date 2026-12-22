package com.complydesk.app.data.local

import android.content.Context
import androidx.room.Database
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.room.TypeConverters

@Database(
    entities = [
        ObligationEntity::class, EstablishmentEntity::class, MemberEntity::class, LookupEntity::class,
        EventDefinitionEntity::class, EvidenceEntity::class, HistoryEntity::class, SubmissionEntity::class,
        NotificationEntity::class, DraftEntity::class, PendingOperationEntity::class, SentReminderEntity::class,
    ],
    version = 1,
    exportSchema = true,
)
@TypeConverters(Converters::class)
abstract class AppDatabase : RoomDatabase() {
    abstract fun obligations(): ObligationDao
    abstract fun company(): CompanyDao
    abstract fun lookups(): LookupDao
    abstract fun details(): DetailDao
    abstract fun notifications(): NotificationDao
    abstract fun drafts(): DraftDao
    abstract fun pending(): PendingOperationDao
    abstract fun reminders(): ReminderDao

    companion object {
        fun create(context: Context): AppDatabase =
            Room.databaseBuilder(context, AppDatabase::class.java, "complydesk.db")
                // The cache is rebuilt from Firestore, but pending operations and drafts are
                // user work: future schema changes must ship real migrations, not destructive ones.
                .build()
    }
}
