package dev.pingswing.app

/** What the phone's motion and its buttons go out by: to the pages of its own server, or to a room. */
interface Link {
    /**
     * Sends a text message to every game page there is. Of the [droppable] messages (motion) only the
     * last [MAX_MOTION] wait for a link that has stalled, and go out when it is back: a jump is a quarter
     * of a second of samples, and is not seen in the first and the last of them.
     */
    fun broadcast(text: String, droppable: Boolean = false)

    fun stop()

    companion object {
        /** Samples of a phone: a second of them. */
        const val MAX_MOTION = 100
    }
}
