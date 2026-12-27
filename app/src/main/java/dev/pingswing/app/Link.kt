package dev.pingswing.app

/** What the phone's motion and its buttons go out by: to the pages of its own server, or to a room. */
interface Link {
    /**
     * Sends a text message to every game page there is. A [droppable] message (motion) is worth nothing
     * late: on a slow link it makes way for the next one.
     */
    fun broadcast(text: String, droppable: Boolean = false)

    fun stop()
}
