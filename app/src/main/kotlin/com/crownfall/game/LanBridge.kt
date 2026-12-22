/*
 * Sockets for LAN games. One phone hosts, the other joins, and they exchange lines of JSON.
 *
 * The page sees this as window.AndroidLan and drives it from src/net.js. It can only call in, not be
 * called back, so poll() is asked for news every few milliseconds. The 1 ms socket timeouts keep
 * those calls short. All calls come from the WebView's own bridge thread, never the main thread.
 */
package com.crownfall.game

import android.webkit.JavascriptInterface
import java.net.Inet4Address
import java.net.InetSocketAddress
import java.net.NetworkInterface
import java.net.ServerSocket
import java.net.Socket
import java.net.SocketTimeoutException

class LanBridge(private val quit: () -> Unit) {
    private var server: ServerSocket? = null
    private var socket: Socket? = null
    private val buffer = ByteArray(8192)

    /** Starts waiting for a player. Returns "ok" or "err". */
    @JavascriptInterface
    fun host(port: Int): String = attempt {
        close()
        server = ServerSocket().apply {
            reuseAddress = true
            bind(InetSocketAddress(port))
            soTimeout = POLL_MS
        }
    }

    /** Connects to a host. Returns "ok" or "err". */
    @JavascriptInterface
    fun join(ip: String, port: Int): String = attempt {
        close()
        use(Socket().apply { connect(InetSocketAddress(ip, port), CONNECT_MS) })
    }

    /**
     * Whatever has arrived since the last call: text from the other phone, "" for nothing yet,
     * [JOINED] when a player connects to us, or [GONE] when the connection has ended.
     */
    @JavascriptInterface
    fun poll(): String = try {
        val open = socket
        val waiting = server
        when {
            open != null -> {
                val n = open.getInputStream().read(buffer)
                if (n < 0) { close(); GONE } else String(buffer, 0, n, Charsets.UTF_8)
            }
            waiting != null -> { use(waiting.accept()); JOINED }
            else -> ""
        }
    } catch (e: SocketTimeoutException) {
        ""
    } catch (e: Exception) {
        close()
        GONE
    }

    /** Sends text. The page ends every message with a newline and keeps it plain ASCII. */
    @JavascriptInterface
    fun send(text: String) {
        runCatching { socket?.getOutputStream()?.apply { write(text.toByteArray()); flush() } }
    }

    @JavascriptInterface
    fun close() {
        runCatching { socket?.close() }
        runCatching { server?.close() }
        socket = null
        server = null
    }

    /** This phone's IPv4 addresses, separated by commas. */
    @JavascriptInterface
    fun ips(): String = runCatching {
        NetworkInterface.getNetworkInterfaces().toList()
            .flatMap { it.inetAddresses.toList() }
            .filter { it is Inet4Address && !it.isLoopbackAddress }
            .joinToString(",") { it.hostAddress.orEmpty() }
    }.getOrDefault("")

    /** Closes the app, from the "Quit Crownfall?" dialog. */
    @JavascriptInterface
    fun quit() = quit.invoke()

    private fun use(s: Socket) {
        s.tcpNoDelay = true // commands are tiny and need to go out at once
        s.soTimeout = POLL_MS
        socket = s
    }

    private fun attempt(block: () -> Unit): String = if (runCatching(block).isSuccess) "ok" else "err"

    companion object {
        const val JOINED = "\u0001"
        const val GONE = "\u0002"
        private const val POLL_MS = 1
        private const val CONNECT_MS = 4000
    }
}
