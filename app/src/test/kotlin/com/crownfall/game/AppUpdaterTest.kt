package com.crownfall.game

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class AppUpdaterTest {
    @Test
    fun comparesVersionsNumberByNumber() {
        assertTrue(AppUpdater.isNewer("1.10.0", "1.9.2"))
        assertTrue(AppUpdater.isNewer("v1.8.1", "1.8.0"))
        assertTrue(AppUpdater.isNewer("2.0", "1.9.9"))
        assertFalse(AppUpdater.isNewer("1.8.0", "1.8.0"))
        assertFalse(AppUpdater.isNewer("1.8", "1.8.0"))
        assertFalse(AppUpdater.isNewer("1.7.9", "1.8.0"))
    }

    @Test
    fun readsAReleaseAndPicksItsApk() {
        val r = AppUpdater.parse(
            """{"tag_name":"v1.9.0","body":"- New","assets":[
               {"name":"Crownfall-1.9.0.html","browser_download_url":"https://x/a.html","size":5},
               {"name":"Crownfall-1.9.0.apk","browser_download_url":"https://x/a.apk","size":9}]}""",
        )!!
        assertEquals(AppUpdater.Release("1.9.0", "• New", "https://x/a.apk", 9), r)
        assertNull(AppUpdater.parse("""{"tag_name":"v1.9.0","assets":[]}"""))
    }

    @Test
    fun turnsReleaseNotesIntoPlainText() {
        val notes = AppUpdater.cleanNotes("## News\n\n- **Bridges.** Units cross\n  them [now](https://x).\n- `Fixes`\n\n**Install:** download it")
        assertEquals("News\n\n• Bridges. Units cross them now.\n• Fixes", notes)
    }
}
