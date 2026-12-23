package dev.pingswing.app

import java.net.Inet4Address
import java.net.InetAddress
import java.net.NetworkInterface
import java.net.SocketException

/** Which of the phone's addresses are on the home network: Wi-Fi, its own hotspot, Ethernet. */
internal object Lan {
    // Mobile data and VPN interfaces. Carriers often hand out private (10.x) addresses, so the
    // address alone does not tell a home network from the mobile one; the interface does.
    private val OUTSIDE_PREFIXES = listOf("rmnet", "ccmni", "pdp", "ppp", "tun", "clat", "v4-", "dummy")

    private fun isOutside(interfaceName: String) = OUTSIDE_PREFIXES.any { interfaceName.startsWith(it) }

    /** Whether the game may be served to a connection that arrived on this local address. */
    fun serves(local: InetAddress): Boolean {
        if (local.isLoopbackAddress) return true          // adb forward, tests
        if (!local.isSiteLocalAddress) return false
        val nif = try {
            NetworkInterface.getByInetAddress(local)
        } catch (e: SocketException) {
            null
        }
        return nif != null && !isOutside(nif.name)
    }

    /** The address a TV on the same network can reach this phone at, or null if there is none. */
    fun findAddress(): String? {
        val interfaces = try {
            NetworkInterface.getNetworkInterfaces()?.toList().orEmpty()
        } catch (e: SocketException) {
            return null
        }
        var best: String? = null
        var bestRank = Int.MAX_VALUE
        for (nif in interfaces) {
            val name = nif.name
            val rank = when {
                isOutside(name) -> continue
                name.startsWith("wlan") || name.startsWith("swlan") || name.startsWith("ap") -> 0
                name.startsWith("eth") -> 1
                else -> 2
            }
            val usable = try {
                nif.isUp && !nif.isLoopback
            } catch (e: SocketException) {
                false
            }
            if (!usable || rank >= bestRank) continue
            val local = nif.inetAddresses.toList().firstOrNull { it is Inet4Address && it.isSiteLocalAddress }
            if (local != null) {
                best = local.hostAddress
                bestRank = rank
            }
        }
        return best
    }
}
