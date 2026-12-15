package com.complydesk.app.data.repo

import android.content.Context
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import com.complydesk.app.core.FirebaseProvider
import com.complydesk.app.data.remote.FirestoreMappers
import com.complydesk.app.data.remote.FunctionsApi
import com.complydesk.app.domain.CompanyRole
import com.complydesk.app.domain.Membership
import com.complydesk.app.domain.UserProfile
import com.complydesk.app.push.PushRegistration
import com.google.firebase.auth.FirebaseAuth
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.onStart
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import kotlinx.coroutines.tasks.await
import org.json.JSONArray
import org.json.JSONObject

private val Context.sessionStore by preferencesDataStore(name = "session")

data class AuthUser(val uid: String, val email: String)

/** Everything the screens need to know about who is signed in and where. */
data class AppSession(
    val uid: String,
    val email: String,
    val displayName: String,
    val superAdmin: Boolean,
    val companyId: String,
    val companyName: String,
    val roles: Set<CompanyRole>,
) {
    val label: String get() = displayName.ifBlank { email }
    fun has(role: CompanyRole) = role in roles
    val canManage: Boolean get() = superAdmin || has(CompanyRole.COMPANY_ADMIN) || has(CompanyRole.COMPLIANCE_MANAGER)
}

sealed interface SessionState {
    data object Loading : SessionState
    data object SignedOut : SessionState
    data class NoAccess(val user: AuthUser, val reason: String) : SessionState
    data class ChooseCompany(val profile: UserProfile) : SessionState
    data class Ready(val session: AppSession, val profile: UserProfile) : SessionState
}

@OptIn(ExperimentalCoroutinesApi::class)
class SessionRepository(
    private val context: Context,
    private val firebase: FirebaseProvider,
    private val api: FunctionsApi,
    private val scope: CoroutineScope,
) {
    private val companyKey = stringPreferencesKey("selectedCompanyId")
    private fun profileKey(uid: String) = stringPreferencesKey("profile_$uid")

    val authUser: StateFlow<AuthUser?> = callbackFlow {
        val listener = FirebaseAuth.AuthStateListener { a ->
            trySend(a.currentUser?.let { AuthUser(it.uid, it.email.orEmpty()) })
        }
        firebase.auth.addAuthStateListener(listener)
        awaitClose { firebase.auth.removeAuthStateListener(listener) }
    }.distinctUntilChanged().stateIn(scope, SharingStarted.Eagerly, firebase.auth.currentUser?.let { AuthUser(it.uid, it.email.orEmpty()) })

    val currentUid: String? get() = firebase.auth.currentUser?.uid

    /** users/{uid} live, falling back to the copy saved on the device when offline. */
    private fun profileFlow(uid: String): Flow<UserProfile?> = callbackFlow {
        cachedProfile(uid)?.let { trySend(it) }
        val reg = firebase.firestore.document("users/$uid").addSnapshotListener { snap, err ->
            if (err != null || snap == null || snap.metadata.isFromCache) return@addSnapshotListener
            if (!snap.exists()) {
                trySend(null)
                return@addSnapshotListener
            }
            val p = FirestoreMappers.user(snap)
            trySend(p)
            scope.launch { saveProfile(p) }
        }
        awaitClose { reg.remove() }
    }

    private val selectedCompanyId: Flow<String?> = context.sessionStore.data.map { it[companyKey] }

    val state: StateFlow<SessionState> = authUser.flatMapLatest { user ->
        if (user == null) flowOf(SessionState.SignedOut)
        else combine(profileFlow(user.uid).onStart { emit(LOADING) }, selectedCompanyId) { profile, companyId ->
            resolve(user, profile, companyId)
        }
    }.distinctUntilChanged().stateIn(scope, SharingStarted.Eagerly, SessionState.Loading)

    private fun resolve(user: AuthUser, profile: UserProfile?, companyId: String?): SessionState {
        if (profile === LOADING) return SessionState.Loading
        if (profile == null) return SessionState.NoAccess(user, "Your account has not been set up in ComplyDesk yet. Ask your Company Admin to add you.")
        if (!profile.active) return SessionState.NoAccess(user, "Your account is disabled. Contact your Company Admin.")
        val active = profile.memberships.filter { it.active }
        if (active.isEmpty()) return SessionState.NoAccess(user, "You are not an active member of any company yet.")
        val chosen: Membership = active.firstOrNull { it.companyId == companyId }
            ?: active.singleOrNull()
            ?: return SessionState.ChooseCompany(profile)
        return SessionState.Ready(
            AppSession(
                uid = user.uid,
                email = profile.email.ifBlank { user.email },
                displayName = profile.displayName,
                superAdmin = profile.superAdmin,
                companyId = chosen.companyId,
                companyName = chosen.companyName,
                roles = chosen.roles,
            ),
            profile,
        )
    }

    /** The ready session, waiting briefly for the first profile read (used by background work). */
    suspend fun readySession(): AppSession? = kotlinx.coroutines.withTimeoutOrNull(20_000) {
        state.first { it !is SessionState.Loading }
    }.let { (it as? SessionState.Ready)?.session }

    suspend fun signIn(email: String, password: String) {
        firebase.auth.signInWithEmailAndPassword(email.trim(), password).await()
    }

    suspend fun sendPasswordReset(email: String) {
        firebase.auth.sendPasswordResetEmail(email.trim()).await()
    }

    suspend fun selectCompany(companyId: String?) {
        context.sessionStore.edit { if (companyId == null) it.remove(companyKey) else it[companyKey] = companyId }
    }

    suspend fun updateDisplayName(name: String) {
        api.updateMyProfile(name.trim())
    }

    fun signOut() {
        firebase.auth.signOut()
        // This device should stop receiving the signed-out user's notifications.
        if (firebase.pushEnabled) scope.launch { PushRegistration.unregister(context) }
    }

    suspend fun clearDeviceData() {
        context.sessionStore.edit { it.clear() }
    }

    // ---- offline copy of the profile -------------------------------------------------

    private suspend fun cachedProfile(uid: String): UserProfile? = try {
        context.sessionStore.data.first()[profileKey(uid)]?.let { decode(uid, it) }
    } catch (_: Exception) {
        null
    }

    private suspend fun saveProfile(p: UserProfile) {
        context.sessionStore.edit { it[profileKey(p.uid)] = encode(p) }
    }

    private fun encode(p: UserProfile): String = JSONObject()
        .put("email", p.email).put("displayName", p.displayName).put("superAdmin", p.superAdmin).put("active", p.active)
        .put("memberships", JSONArray(p.memberships.map { m ->
            JSONObject().put("companyId", m.companyId).put("companyName", m.companyName).put("active", m.active)
                .put("roles", JSONArray(m.roles.map { it.name }))
        })).toString()

    private fun decode(uid: String, s: String): UserProfile {
        val o = JSONObject(s)
        val ms = o.getJSONArray("memberships")
        return UserProfile(
            uid = uid,
            email = o.optString("email"),
            displayName = o.optString("displayName"),
            superAdmin = o.optBoolean("superAdmin"),
            active = o.optBoolean("active", true),
            memberships = (0 until ms.length()).map { i ->
                val m = ms.getJSONObject(i)
                val roles = m.getJSONArray("roles")
                Membership(
                    companyId = m.getString("companyId"),
                    companyName = m.optString("companyName"),
                    roles = CompanyRole.parseAll((0 until roles.length()).map { roles.getString(it) }),
                    active = m.optBoolean("active"),
                )
            },
        )
    }

    private companion object {
        /** Marker while the first profile read is in flight. */
        val LOADING = UserProfile("", "", "", superAdmin = false, active = false, memberships = emptyList())
    }
}
