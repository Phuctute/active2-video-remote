import * as hmUI from '@zos/ui'
import { BasePage } from '@zeppos/zml/base-page'
import { back } from '@zos/router'
import { onGesture, offGesture, GESTURE_UP, GESTURE_DOWN, GESTURE_LEFT } from '@zos/interaction'

const LABELS = {
  next: 'Tiếp ↑',
  prev: 'Trước ↓',
  like: '♥ Tim',
  pause: 'Phát / Dừng',
  vol_up: 'Âm +',
  vol_down: 'Âm −'
}

const TAP_DELAY_MS = 260
const SWIPE_DEBOUNCE_MS = 320

Page(
  BasePage({
    state: {
      downX: 0,
      downY: 0,
      moved: false,
      tapTimer: null,
      clearTimer: null,
      lastSwipeTs: 0
    },

    onInit() {
      this.gestureCallback = (ev) => {
        if (ev === GESTURE_UP) {
          this.triggerSwipe('next')
          return true
        }
        if (ev === GESTURE_DOWN) {
          this.triggerSwipe('prev')
          return true
        }
        if (ev === GESTURE_LEFT) {
          this.exitPage()
          return true
        }
        return false
      }
    },

    build() {
      onGesture({ callback: this.gestureCallback })

      // Full-screen gesture & tap canvas
      const pad = hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 0,
        y: 0,
        w: 466,
        h: 466,
        color: 0x000000
      })

      pad.addEventListener(hmUI.event.CLICK_DOWN, (info) => {
        this.state.downX = info.x
        this.state.downY = info.y
        this.state.moved = false
      })

      pad.addEventListener(hmUI.event.MOVE, (info) => {
        if (
          Math.abs(info.x - this.state.downX) > 16 ||
          Math.abs(info.y - this.state.downY) > 16
        ) {
          this.state.moved = true
        }
      })

      pad.addEventListener(hmUI.event.CLICK_UP, (info) => {
        // Ignore if touch started on the left volume capsule
        if (
          this.state.downX >= 18 &&
          this.state.downX <= 92 &&
          this.state.downY >= 140 &&
          this.state.downY <= 326
        ) {
          return
        }

        const dx = info.x - this.state.downX
        const dy = info.y - this.state.downY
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
            this.exitPage()
          }
          return
        }

        if (!this.state.moved || (absX < 25 && absY < 25)) {
          this.handleTap()
        }
      })

      // Subtle header
      hmUI.createWidget(hmUI.widget.TEXT, {
        x: 113,
        y: 44,
        w: 240,
        h: 24,
        text: 'REMOTE',
        color: 0x3f3f46,
        text_size: 16,
        align_h: hmUI.align.CENTER_H
      })

      // Center feedback text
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

      // Minimal gesture hint
      hmUI.createWidget(hmUI.widget.TEXT, {
        x: 106,
        y: 246,
        w: 316,
        h: 26,
        text: 'Vuốt ↑↓ · Chạm 1/2',
        color: 0x52525b,
        text_size: 16,
        align_h: hmUI.align.CENTER_H
      })

      // Left vertical minimalist volume capsule
      const volPill = hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 26,
        y: 148,
        w: 56,
        h: 170,
        radius: 28,
        color: 0x161922
      })
      volPill.addEventListener(hmUI.event.CLICK_UP, (info) => {
        this.sendCmd(info.y < 233 ? 'vol_up' : 'vol_down')
      })

      hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 38,
        y: 233,
        w: 32,
        h: 1,
        color: 0x2a3040
      })

      const volUpImg = hmUI.createWidget(hmUI.widget.IMG, {
        x: 28,
        y: 154,
        w: 52,
        h: 74,
        src: 'vol_up.png'
      })
      volUpImg.addEventListener(hmUI.event.CLICK_UP, () => {
        this.sendCmd('vol_up')
      })

      const volDownImg = hmUI.createWidget(hmUI.widget.IMG, {
        x: 28,
        y: 238,
        w: 52,
        h: 74,
        src: 'vol_down.png'
      })
      volDownImg.addEventListener(hmUI.event.CLICK_UP, () => {
        this.sendCmd('vol_down')
      })
    },

    clearTapTimer() {
      if (this.state.tapTimer) {
        clearTimeout(this.state.tapTimer)
        this.state.tapTimer = null
      }
    },

    handleTap() {
      if (this.state.tapTimer) {
        this.clearTapTimer()
        this.sendCmd('like')
      } else {
        this.state.tapTimer = setTimeout(() => {
          this.state.tapTimer = null
          this.sendCmd('pause')
        }, TAP_DELAY_MS)
      }
    },

    triggerSwipe(action) {
      const now = Date.now()
      if (now - this.state.lastSwipeTs < SWIPE_DEBOUNCE_MS) return
      this.state.lastSwipeTs = now
      this.sendCmd(action)
    },

    exitPage() {
      this.clearTapTimer()
      try {
        back()
      } catch (e) {}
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
          if (this.statusText) {
            this.statusText.setProperty(hmUI.prop.MORE, { text: '', color: 0xf8fafc })
          }
        }, 1100)
      }
    },

    sendCmd(action) {
      const label = LABELS[action] || action
      const color = action === 'like' ? 0xf43f5e : 0x38bdf8
      this.setStatus(label, color, true)

      this.request({
        method: 'CMD',
        params: { action }
      })
        .then((res) => {
          if (!res || !res.ok) {
            this.setStatus('Lỗi Bridge', 0xf87171, true)
          }
        })
        .catch(() => {
          this.setStatus('Mất kết nối', 0xf87171, true)
        })
    },

    onDestroy() {
      this.clearTapTimer()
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
