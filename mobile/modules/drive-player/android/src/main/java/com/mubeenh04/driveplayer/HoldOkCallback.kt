package com.mubeenh04.driveplayer

import android.view.KeyEvent
import android.view.Window

/**
 * Turns holding the remote's OK button into one onHold call. React Native only reports a normal
 * press for the D-pad, so this looks at the keys first. The release is passed on as cancelled, so
 * the button underneath lets go without being pressed.
 */
class HoldOkCallback(
  private val base: Window.Callback,
  private val enabled: () -> Boolean,
  private val onHold: () -> Unit
) : Window.Callback by base {
  private var held = false

  override fun dispatchKeyEvent(event: KeyEvent): Boolean {
    if (event.keyCode !in OK_KEYS) return base.dispatchKeyEvent(event)
    if (event.action == KeyEvent.ACTION_DOWN) {
      if (event.repeatCount == 0) held = false
      if (held) return true
      if (enabled() && (event.isLongPress || event.repeatCount >= 3)) {
        held = true
        onHold()
        return true
      }
    } else if (event.action == KeyEvent.ACTION_UP && held) {
      held = false
      return base.dispatchKeyEvent(KeyEvent.changeFlags(event, event.flags or KeyEvent.FLAG_CANCELED))
    }
    return base.dispatchKeyEvent(event)
  }

  private companion object {
    val OK_KEYS = setOf(
      KeyEvent.KEYCODE_DPAD_CENTER,
      KeyEvent.KEYCODE_ENTER,
      KeyEvent.KEYCODE_NUMPAD_ENTER,
      KeyEvent.KEYCODE_BUTTON_A
    )
  }
}
