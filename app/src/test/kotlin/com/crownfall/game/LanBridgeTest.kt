package com.crownfall.game

import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Test

/** Two bridges on one computer, talking over a real socket. */
class LanBridgeTest {
    private val host = LanBridge {}
    private val guest = LanBridge {}
    private val port = 47999

    @After
    fun closeBoth() {
        host.close()
        guest.close()
    }

    /** poll() until something other than "" comes back, like the page does. */
    private fun LanBridge.next(): String {
        repeat(2000) { poll().let { if (it.isNotEmpty()) return it } }
        return ""
    }

    @Test
    fun connectsAndSendsBothWays() {
        assertEquals("ok", host.host(port))
        assertEquals("", host.poll())
        assertEquals("ok", guest.join("127.0.0.1", port))
        assertEquals(LanBridge.JOINED, host.next())
        guest.send("{\"t\":\"hi\"}\n")
        assertEquals("{\"t\":\"hi\"}\n", host.next())
        host.send("yo\n")
        assertEquals("yo\n", guest.next())
    }

    @Test
    fun noticesWhenTheOtherSideLeaves() {
        host.host(port)
        guest.join("127.0.0.1", port)
        host.next()
        guest.close()
        assertEquals(LanBridge.GONE, host.next())
        assertEquals("", host.poll())
    }

    @Test
    fun saysWhenNobodyIsHosting() {
        assertEquals("err", guest.join("127.0.0.1", 47998))
    }
}
