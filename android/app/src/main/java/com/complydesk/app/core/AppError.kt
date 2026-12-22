package com.complydesk.app.core

import com.google.firebase.FirebaseNetworkException
import com.google.firebase.auth.FirebaseAuthException
import com.google.firebase.auth.FirebaseAuthInvalidCredentialsException
import com.google.firebase.auth.FirebaseAuthInvalidUserException
import com.google.firebase.firestore.FirebaseFirestoreException
import com.google.firebase.functions.FirebaseFunctionsException
import com.google.firebase.storage.StorageException
import java.io.IOException

/**
 * Classifies failures so synchronisation knows whether to retry, and the UI
 * can show the backend's own explanation.
 */
data class AppError(val message: String, val retryable: Boolean, val conflict: Boolean = false)

object Errors {
    fun classify(t: Throwable): AppError = when (t) {
        is FirebaseFunctionsException -> when (t.code) {
            FirebaseFunctionsException.Code.UNAVAILABLE,
            FirebaseFunctionsException.Code.DEADLINE_EXCEEDED,
            FirebaseFunctionsException.Code.INTERNAL,
            FirebaseFunctionsException.Code.RESOURCE_EXHAUSTED,
            FirebaseFunctionsException.Code.ABORTED,
            FirebaseFunctionsException.Code.UNKNOWN -> AppError(t.message ?: "The server is not reachable", retryable = true)
            FirebaseFunctionsException.Code.UNAUTHENTICATED -> AppError("Your session has expired. Sign in again.", retryable = true)
            FirebaseFunctionsException.Code.FAILED_PRECONDITION,
            FirebaseFunctionsException.Code.ALREADY_EXISTS -> AppError(t.message ?: "This record changed", retryable = false, conflict = true)
            else -> AppError(t.message ?: "The request was refused", retryable = false)
        }
        is FirebaseNetworkException -> AppError("No network connection", retryable = true)
        is FirebaseAuthInvalidCredentialsException, is FirebaseAuthInvalidUserException ->
            AppError("The email or password is incorrect, or the account is disabled", retryable = false)
        is FirebaseAuthException -> AppError(t.message ?: "Sign-in failed", retryable = false)
        is FirebaseFirestoreException -> when (t.code) {
            FirebaseFirestoreException.Code.UNAVAILABLE, FirebaseFirestoreException.Code.DEADLINE_EXCEEDED ->
                AppError("Working offline. Showing saved data.", retryable = true)
            FirebaseFirestoreException.Code.PERMISSION_DENIED ->
                AppError("You do not have access to this information", retryable = false)
            else -> AppError(t.message ?: "Could not load data", retryable = true)
        }
        is StorageException -> when (t.errorCode) {
            StorageException.ERROR_RETRY_LIMIT_EXCEEDED, StorageException.ERROR_UNKNOWN -> AppError("File transfer interrupted", retryable = true)
            StorageException.ERROR_NOT_AUTHORIZED -> AppError("Not allowed to upload or open this file", retryable = false)
            StorageException.ERROR_OBJECT_NOT_FOUND -> AppError("The file was not found", retryable = false)
            else -> AppError(t.message ?: "File transfer failed", retryable = true)
        }
        is IOException -> AppError(t.message ?: "Could not read the file", retryable = false)
        else -> AppError(t.message ?: t.javaClass.simpleName, retryable = false)
    }
}
