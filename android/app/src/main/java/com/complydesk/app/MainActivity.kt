package com.complydesk.app

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.runtime.mutableStateOf
import com.complydesk.app.ui.ComplyDeskRoot
import com.complydesk.app.ui.theme.ComplyDeskTheme

class MainActivity : ComponentActivity() {
    /** Obligation to open, from a tapped notification. */
    private val deepLink = mutableStateOf<DeepLink?>(null)

    data class DeepLink(val companyId: String?, val obligationId: String)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        handle(intent)
        val container = (application as ComplyDeskApp).container
        setContent {
            ComplyDeskTheme {
                ComplyDeskRoot(container, deepLink.value, onDeepLinkHandled = { deepLink.value = null })
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handle(intent)
    }

    private fun handle(intent: Intent?) {
        val obligationId = intent?.getStringExtra(EXTRA_OBLIGATION_ID) ?: return
        deepLink.value = DeepLink(intent.getStringExtra(EXTRA_COMPANY_ID), obligationId)
    }

    companion object {
        const val EXTRA_COMPANY_ID = "companyId"
        const val EXTRA_OBLIGATION_ID = "obligationId"
    }
}
