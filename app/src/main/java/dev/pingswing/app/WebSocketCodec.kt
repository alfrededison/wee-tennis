package dev.pingswing.app

import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.security.MessageDigest
import java.util.Base64

/** The small part of RFC 6455 the game needs: the handshake key and unfragmented frames. */
internal object WebSocketCodec {
    const val TEXT = 0x1
    const val CLOSE = 0x8
    const val PING = 0x9
    const val PONG = 0xA

    /** Messages from the page are a hundred bytes or so; anything much larger is not ours. */
    const val MAX_PAYLOAD = 4 * 1024
    private const val GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"

    class Frame(val opcode: Int, val payload: ByteArray)

    fun acceptKey(key: String): String {
        val digest = MessageDigest.getInstance("SHA-1").digest((key + GUID).toByteArray(Charsets.ISO_8859_1))
        return Base64.getEncoder().encodeToString(digest)
    }

    fun text(message: String): ByteArray = encode(TEXT, message.toByteArray(Charsets.UTF_8))

    /** A complete, unmasked frame, as a server sends them. */
    fun encode(opcode: Int, payload: ByteArray): ByteArray {
        val out = ByteArrayOutputStream(payload.size + 10)
        out.write(0x80 or opcode)
        when {
            payload.size < 126 -> out.write(payload.size)
            payload.size < 65536 -> {
                out.write(126)
                out.write(payload.size shr 8)
                out.write(payload.size and 0xFF)
            }
            else -> {
                out.write(127)
                for (shift in 56 downTo 0 step 8) out.write((payload.size.toLong() shr shift).toInt() and 0xFF)
            }
        }
        out.write(payload)
        return out.toByteArray()
    }

    /**
     * Reads one frame from a client. Returns null when the stream ends, or for a frame this server
     * does not accept (unmasked, fragmented or oversized); the caller then drops the connection.
     */
    fun readFrame(input: InputStream): Frame? {
        val b0 = input.read()
        val b1 = input.read()
        if (b0 < 0 || b1 < 0) return null
        val opcode = b0 and 0x0F
        val masked = b1 and 0x80 != 0
        if (b0 and 0x80 == 0 || opcode == 0 || !masked) return null

        var length = (b1 and 0x7F).toLong()
        if (length == 126L) {
            length = readNumber(input, 2) ?: return null
        } else if (length == 127L) {
            length = readNumber(input, 8) ?: return null
        }
        if (length < 0 || length > MAX_PAYLOAD) return null

        val mask = readFully(input, 4) ?: return null
        val payload = readFully(input, length.toInt()) ?: return null
        for (i in payload.indices) payload[i] = (payload[i].toInt() xor mask[i and 3].toInt()).toByte()
        return Frame(opcode, payload)
    }

    private fun readNumber(input: InputStream, bytes: Int): Long? {
        val raw = readFully(input, bytes) ?: return null
        var value = 0L
        for (b in raw) value = (value shl 8) or (b.toLong() and 0xFF)
        return value
    }

    private fun readFully(input: InputStream, count: Int): ByteArray? {
        val out = ByteArray(count)
        var done = 0
        while (done < count) {
            val n = input.read(out, done, count - done)
            if (n < 0) return null
            done += n
        }
        return out
    }
}
