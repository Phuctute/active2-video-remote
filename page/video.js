import * as hmUI from '@zos/ui'
import { BasePage } from '@zeppos/zml/base-page'
import { onGesture, offGesture, GESTURE_UP, GESTURE_DOWN, GESTURE_LEFT } from '@zos/interaction'
import { sendBridgeCmd } from '../utils/bridge'

const LABELS = {
  next: 'Tiếp ↑',
  prev: 'Trước ↓',
  back: '← Back ĐT',
  like: '♥ Tim',
  pause: 'Phát / Dừng',
  vol_up: 'Âm +',
  vol_down: 'Âm −'
}

const TAP_DELAY_MS = 175
const HOLD_DELAY_MS = 420
const HOLD_PING_MS = 1200
const HOLD_MAX_MS = 16000
const MOVE_JITTER_PX = 24
const TAP_JITTER_PX = 28
const SWIPE_DEBOUNCE_MS = 280

Page(
  BasePage({
    state: {
      downActive: false,
      downX: 0,
      downY: 0,
      moved: false,
      holding2x: false,
      tapTimer: null,
      holdTimer: null,
      holdPingTimer: null,
      holdMaxTimer: null,
      holdEndRetryTimer: null,
      clearTimer: null,
      lastSwipeTs: 0
    },

    onInit() {
      this.gestureCallback = (ev) => {
        if (ev === GESTURE_UP) {
          this.cancelPendingTouch()
          this.triggerSwipe('next')
          return true
        }
        if (ev === GESTURE_DOWN) {
          this.cancelPendingTouch()
          this.triggerSwipe('prev')
          return true
        }
        if (ev === GESTURE_LEFT) {
          this.cancelPendingTouch()
          this.triggerSwipe('back')
          return true
        }
        return false
      }
    },

    onCall(req) {
      if (req && req.method === 'BRIDGE_ERR') {
        this.setStatus('Lỗi Bridge', 0xf87171, true)
      }
    },

    build() {
      onGesture({ callback: this.gestureCallback })

      const isVolZone = (x, y) => x >= 14 && x <= 98 && y >= 134 && y <= 332

      const bindTouch = (widget) => {
        widget.addEventListener(hmUI.event.CLICK_DOWN, (info) => {
          const x = info ? info.x : 0
          const y = info ? info.y : 0
          this.state.downActive = true
          this.state.downX = x
          this.state.downY = y
          this.state.moved = false
          this.clearHoldTimer()
          if (!isVolZone(x, y)) {
            this.state.holdTimer = setTimeout(() => {
              this.state.holdTimer = null
              if (this.state.downActive && !this.state.moved) {
                this.clearTapTimer()
                this.clearHoldEndRetryTimer()
                this.state.holding2x = true
                this.setStatus('Tua x2 >>', 0xfacc15, false)
                sendBridgeCmd(this, 'hold_start')
                this.startHoldPing()
                this.startHoldMaxTimer()
              }
            }, HOLD_DELAY_MS)
          }
        })

        widget.addEventListener(hmUI.event.MOVE, (info) => {
          if (!this.state.downActive || !info) return
          if (
            Math.abs(info.x - this.state.downX) >= MOVE_JITTER_PX ||
            Math.abs(info.y - this.state.downY) >= MOVE_JITTER_PX
          ) {
            this.state.moved = true
            if (!this.state.holding2x) {
              this.clearHoldTimer()
            }
          }
        })

        widget.addEventListener(hmUI.event.CLICK_UP, (info) => {
          const x = info ? info.x : this.state.downX
          const y = info ? info.y : this.state.downY
          const hadDown = this.state.downActive
          this.state.downActive = false
          this.clearHoldTimer()

          if (this.state.holding2x) {
            this.endHold2x()
            return
          }

          if (Date.now() - this.state.lastSwipeTs < SWIPE_DEBOUNCE_MS) {
            return
          }

          if (!hadDown) {
            if (!isVolZone(x, y)) {
              this.handleTap()
            }
            return
          }

          if (isVolZone(this.state.downX, this.state.downY)) {
            return
          }

          const dx = x - this.state.downX
          const dy = y - this.state.downY
          const absX = Math.abs(dx)
          const absY = Math.abs(dy)

          if (absY >= 40 && absY >= absX * 1.1) {
            this.clearTapTimer()
            this.triggerSwipe(dy < 0 ? 'next' : 'prev')
            return
          }

          if (absX >= 45 && absX > absY * 1.2) {
            this.clearTapTimer()
            if (dx < 0) {
              this.triggerSwipe('back')
            }
            return
          }

          if (!this.state.moved || (absX < TAP_JITTER_PX && absY < TAP_JITTER_PX) || (absX < 45 && absY < 40)) {
            this.handleTap()
          }
        })
      }

      hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 0,
        y: 0,
        w: 466,
        h: 466,
        color: 0x000000
      })

      hmUI.createWidget(hmUI.widget.TEXT, {
        x: 113,
        y: 44,
        w: 240,
        h: 24,
        text: 'VIDEO',
        color: 0x3f3f46,
        text_size: 16,
        align_h: hmUI.align.CENTER_H
      })

      this.statusText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 106,
        y: 198,
        w: 316,
        h: 42,
        text: '',
        color: 0xf8fafc,
        text_size: 28,
        align_h: hmUI.align.CENTER_H
      })

      hmUI.createWidget(hmUI.widget.TEXT, {
        x: 96,
        y: 246,
        w: 336,
        h: 26,
        text: 'Vuốt ↑↓ · ← Back · Giữ x2 · Chạm 1/2',
        color: 0x52525b,
        text_size: 14,
        align_h: hmUI.align.CENTER_H
      })

      const touchLayer = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 0,
        y: 0,
        w: 466,
        h: 466,
        text: ''
      })
      bindTouch(touchLayer)
      touchLayer.addEventListener(hmUI.event.MOVE_OUT, () => {
        this.state.downActive = false
        this.clearHoldTimer()
        if (this.state.holding2x) {
          this.endHold2x()
        }
      })

      const volPill = hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 20,
        y: 142,
        w: 68,
        h: 182,
        radius: 34,
        color: 0x161922
      })
      volPill.addEventListener(hmUI.event.CLICK_UP, (info) => {
        if (this.state.holding2x) {
          this.state.downActive = false
          this.clearHoldTimer()
          this.endHold2x()
          return
        }
        this.runCmd(info.y < 233 ? 'vol_up' : 'vol_down')
      })

      hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 34,
        y: 233,
        w: 40,
        h: 1,
        color: 0x2a3040
      })

      const volUpImg = hmUI.createWidget(hmUI.widget.IMG, {
        x: 28,
        y: 150,
        w: 52,
        h: 74,
        src: 'vol_up.png'
      })
      volUpImg.addEventListener(hmUI.event.CLICK_UP, () => {
        if (this.state.holding2x) {
          this.state.downActive = false
          this.clearHoldTimer()
          this.endHold2x()
          return
        }
        this.runCmd('vol_up')
      })

      const volDownImg = hmUI.createWidget(hmUI.widget.IMG, {
        x: 28,
        y: 242,
        w: 52,
        h: 74,
        src: 'vol_down.png'
      })
      volDownImg.addEventListener(hmUI.event.CLICK_UP, () => {
        if (this.state.holding2x) {
          this.state.downActive = false
          this.clearHoldTimer()
          this.endHold2x()
          return
        }
        this.runCmd('vol_down')
      })
    },

    clearTapTimer() {
      if (this.state.tapTimer) {
        clearTimeout(this.state.tapTimer)
        this.state.tapTimer = null
      }
    },

    clearHoldTimer() {
      if (this.state.holdTimer) {
        clearTimeout(this.state.holdTimer)
        this.state.holdTimer = null
      }
    },

    clearHoldPingTimer() {
      if (this.state.holdPingTimer) {
        clearTimeout(this.state.holdPingTimer)
        this.state.holdPingTimer = null
      }
    },

    clearHoldMaxTimer() {
      if (this.state.holdMaxTimer) {
        clearTimeout(this.state.holdMaxTimer)
        this.state.holdMaxTimer = null
      }
    },

    clearHoldEndRetryTimer() {
      if (this.state.holdEndRetryTimer) {
        clearTimeout(this.state.holdEndRetryTimer)
        this.state.holdEndRetryTimer = null
      }
    },

    startHoldPing() {
      this.clearHoldPingTimer()
      const ping = () => {
        this.state.holdPingTimer = null
        if (!this.state.holding2x) return
        sendBridgeCmd(this, 'hold_ping')
        this.state.holdPingTimer = setTimeout(ping, HOLD_PING_MS)
      }
      this.state.holdPingTimer = setTimeout(ping, HOLD_PING_MS)
    },

    startHoldMaxTimer() {
      this.clearHoldMaxTimer()
      this.state.holdMaxTimer = setTimeout(() => {
        this.state.holdMaxTimer = null
        this.state.downActive = false
        if (this.state.holding2x) {
          this.endHold2x()
        }
      }, HOLD_MAX_MS)
    },

    scheduleHoldEndRetry() {
      this.clearHoldEndRetryTimer()
      this.state.holdEndRetryTimer = setTimeout(() => {
        this.state.holdEndRetryTimer = null
        if (!this.state.holding2x) {
          sendBridgeCmd(this, 'hold_end')
        }
      }, 200)
    },

    endHold2x() {
      this.clearHoldPingTimer()
      this.clearHoldMaxTimer()
      this.clearHoldEndRetryTimer()
      if (!this.state.holding2x) return
      this.state.holding2x = false
      this.setStatus('Tốc độ 1x', 0x94a3b8, true)
      sendBridgeCmd(this, 'hold_end')
      try {
        this.request({ method: 'CMD', params: { action: 'hold_end' } })
          .then((res) => {
            if ((!res || res.ok === false) && !this.state.holding2x) {
              this.scheduleHoldEndRetry()
            }
          })
          .catch(() => {
            if (!this.state.holding2x) {
              this.scheduleHoldEndRetry()
            }
          })
      } catch (e) {
        if (!this.state.holding2x) {
          this.scheduleHoldEndRetry()
        }
      }
    },

    cancelPendingTouch() {
      this.state.downActive = false
      this.clearHoldTimer()
      this.clearTapTimer()
      if (this.state.holding2x) {
        this.endHold2x()
      }
    },

    handleTap() {
      if (this.state.tapTimer) {
        this.clearTapTimer()
        this.runCmd('like')
      } else {
        this.state.tapTimer = setTimeout(() => {
          this.state.tapTimer = null
          this.runCmd('pause')
        }, TAP_DELAY_MS)
      }
    },

    triggerSwipe(action) {
      const now = Date.now()
      if (now - this.state.lastSwipeTs < SWIPE_DEBOUNCE_MS) return
      this.state.lastSwipeTs = now
      this.runCmd(action)
    },

    setStatus(text, color, autoClear = false) {
      if (!this.statusText) return
      if (this.state.clearTimer) {
        clearTimeout(this.state.clearTimer)
        this.state.clearTimer = null
      }
      this.statusText.setProperty(hmUI.prop.MORE, { text, color })
      if (autoClear) {
        this.state.clearTimer = setTimeout(() => {
          this.state.clearTimer = null
          if (this.statusText && !this.state.holding2x) {
            this.statusText.setProperty(hmUI.prop.MORE, { text: '', color: 0xf8fafc })
          }
        }, 900)
      }
    },

    runCmd(action) {
      const label = LABELS[action] || action
      const color = action === 'like' ? 0xf43f5e : 0x38bdf8
      this.setStatus(label, color, true)
      sendBridgeCmd(this, action)
    },

    onPause() {
      this.state.downActive = false
      this.clearHoldTimer()
      this.endHold2x()
    },

    onDestroy() {
      this.state.downActive = false
      this.clearTapTimer()
      this.clearHoldTimer()
      this.endHold2x()
      this.clearHoldMaxTimer()
      this.clearHoldEndRetryTimer()
      if (this.state.clearTimer) {
        clearTimeout(this.state.clearTimer)
        this.state.clearTimer = null
      }
      try {
        offGesture()
      } catch (e) {}
    }
  })
)
