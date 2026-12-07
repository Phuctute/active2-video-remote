import * as hmUI from '@zos/ui'
import { BasePage } from '@zeppos/zml/base-page'
import { Vibrator, VIBRATOR_SCENE_SHORT_LIGHT } from '@zos/sensor'
import { onGesture, offGesture, GESTURE_UP, GESTURE_DOWN, GESTURE_LEFT } from '@zos/interaction'

const LABELS = {
  next: 'Video tiếp',
  prev: 'Video trước',
  like: 'Thả tim',
  pause: 'Phát / Dừng',
  vol_up: 'Tăng âm',
  vol_down: 'Giảm âm'
}

Page(
  BasePage({
    state: {
      busy: false
    },

    onInit() {
      try {
        this.vibrator = new Vibrator()
      } catch (e) {
        this.vibrator = null
      }
      this.gestureCallback = (ev) => {
        if (ev === GESTURE_UP) {
          this.sendCmd('next')
          return true
        }
        if (ev === GESTURE_DOWN) {
          this.sendCmd('prev')
          return true
        }
        if (ev === GESTURE_LEFT) {
          this.sendCmd('like')
          return true
        }
        return false
      }
    },

    build() {
      onGesture({ callback: this.gestureCallback })

      hmUI.createWidget(hmUI.widget.TEXT, {
        x: 63,
        y: 26,
        w: 340,
        h: 34,
        text: 'VIDEO REMOTE',
        color: 0x38bdf8,
        text_size: 22,
        align_h: hmUI.align.CENTER_H
      })

      this.statusText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 53,
        y: 62,
        w: 360,
        h: 30,
        text: 'Vuốt hoặc bấm nút',
        color: 0x94a3b8,
        text_size: 20,
        align_h: hmUI.align.CENTER_H
      })

      // Next video (primary top)
      hmUI.createWidget(hmUI.widget.BUTTON, {
        x: 113,
        y: 104,
        w: 240,
        h: 74,
        radius: 37,
        normal_color: 0x2563eb,
        press_color: 0x1d4ed8,
        text: '▲  TIẾP',
        text_size: 28,
        color: 0xffffff,
        click_func: () => this.sendCmd('next')
      })

      // Like & Pause row
      hmUI.createWidget(hmUI.widget.BUTTON, {
        x: 48,
        y: 192,
        w: 176,
        h: 72,
        radius: 36,
        normal_color: 0xe11d48,
        press_color: 0xbe123c,
        text: '♥  TIM',
        text_size: 26,
        color: 0xffffff,
        click_func: () => this.sendCmd('like')
      })

      hmUI.createWidget(hmUI.widget.BUTTON, {
        x: 242,
        y: 192,
        w: 176,
        h: 72,
        radius: 36,
        normal_color: 0x334155,
        press_color: 0x475569,
        text: '⏯  DỪNG',
        text_size: 24,
        color: 0xffffff,
        click_func: () => this.sendCmd('pause')
      })

      // Volume row
      hmUI.createWidget(hmUI.widget.BUTTON, {
        x: 73,
        y: 278,
        w: 150,
        h: 64,
        radius: 32,
        normal_color: 0x1e293b,
        press_color: 0x334155,
        text: '🔉  -',
        text_size: 26,
        color: 0xe2e8f0,
        click_func: () => this.sendCmd('vol_down')
      })

      hmUI.createWidget(hmUI.widget.BUTTON, {
        x: 243,
        y: 278,
        w: 150,
        h: 64,
        radius: 32,
        normal_color: 0x1e293b,
        press_color: 0x334155,
        text: '🔊  +',
        text_size: 26,
        color: 0xe2e8f0,
        click_func: () => this.sendCmd('vol_up')
      })

      // Prev video (bottom)
      hmUI.createWidget(hmUI.widget.BUTTON, {
        x: 113,
        y: 356,
        w: 240,
        h: 72,
        radius: 36,
        normal_color: 0x1e293b,
        press_color: 0x334155,
        text: '▼  TRƯỚC',
        text_size: 26,
        color: 0xe2e8f0,
        click_func: () => this.sendCmd('prev')
      })
    },

    buzz() {
      if (!this.vibrator) return
      try {
        this.vibrator.stop()
        this.vibrator.setMode(VIBRATOR_SCENE_SHORT_LIGHT)
        this.vibrator.start()
      } catch (e) {}
    },

    setStatus(text, color) {
      if (!this.statusText) return
      this.statusText.setProperty(hmUI.prop.MORE, { text, color })
    },

    sendCmd(action) {
      if (this.state.busy) return
      this.state.busy = true
      this.buzz()
      const label = LABELS[action] || action
      this.setStatus('Đang gửi: ' + label, 0xfacc15)

      this.request({
        method: 'CMD',
        params: { action }
      })
        .then((res) => {
          if (res && res.ok) {
            this.setStatus('✓ ' + label, 0x4ade80)
          } else {
            this.setStatus('✗ Lỗi MacroDroid', 0xf87171)
          }
        })
        .catch(() => {
          this.setStatus('✗ Mất kết nối Zepp', 0xf87171)
        })
        .finally(() => {
          this.state.busy = false
        })
    },

    onDestroy() {
      try {
        offGesture()
      } catch (e) {}
    }
  })
)
