import * as hmUI from '@zos/ui'
import { BasePage } from '@zeppos/zml/base-page'
import { sendBridgeCmd } from '../utils/bridge'

Page(
  BasePage({
    state: {
      mode: 'photo',
      recording: false,
      timerSec: 0,
      countdownTimer: null,
      clearTimer: null
    },

    build() {
      hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 0,
        y: 0,
        w: 466,
        h: 466,
        color: 0x000000
      })

      // Open phone camera shortcut
      hmUI.createWidget(hmUI.widget.BUTTON, {
        x: 163,
        y: 34,
        w: 140,
        h: 38,
        radius: 19,
        normal_color: 0x161922,
        press_color: 0x262b38,
        text: 'Mở Cam',
        text_size: 17,
        color: 0xcbd5e1,
        click_func: () => this.runCmd('cam_open', 'Đang mở Cam')
      })

      // Mode switcher: Photo / Video
      this.photoBtn = hmUI.createWidget(hmUI.widget.BUTTON, {
        x: 118,
        y: 88,
        w: 108,
        h: 42,
        radius: 21,
        normal_color: 0x262b38,
        press_color: 0x334155,
        text: 'Ảnh',
        text_size: 18,
        color: 0xf8fafc,
        click_func: () => this.setMode('photo')
      })

      this.videoBtn = hmUI.createWidget(hmUI.widget.BUTTON, {
        x: 240,
        y: 88,
        w: 108,
        h: 42,
        radius: 21,
        normal_color: 0x11131a,
        press_color: 0x262b38,
        text: 'Video',
        text_size: 18,
        color: 0x64748b,
        click_func: () => this.setMode('video')
      })

      // Left vertical Zoom capsule
      const zoomPill = hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 28,
        y: 156,
        w: 54,
        h: 152,
        radius: 27,
        color: 0x161922
      })
      zoomPill.addEventListener(hmUI.event.CLICK_UP, (info) => {
        this.runCmd(info.y < 232 ? 'cam_zoom_in' : 'cam_zoom_out', info.y < 232 ? 'Zoom +' : 'Zoom −')
      })

      hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 39,
        y: 232,
        w: 32,
        h: 1,
        color: 0x2a3040
      })

      const zoomInImg = hmUI.createWidget(hmUI.widget.IMG, {
        x: 29,
        y: 158,
        w: 52,
        h: 74,
        src: 'cam_zoom_in.png'
      })
      zoomInImg.addEventListener(hmUI.event.CLICK_UP, () => {
        this.runCmd('cam_zoom_in', 'Zoom +')
      })

      const zoomOutImg = hmUI.createWidget(hmUI.widget.IMG, {
        x: 29,
        y: 234,
        w: 52,
        h: 74,
        src: 'cam_zoom_out.png'
      })
      zoomOutImg.addEventListener(hmUI.event.CLICK_UP, () => {
        this.runCmd('cam_zoom_out', 'Zoom −')
      })

      // Center shutter / record ring
      const outer = hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 171,
        y: 162,
        w: 124,
        h: 124,
        radius: 62,
        color: 0x27272a
      })
      outer.addEventListener(hmUI.event.CLICK_UP, () => this.handleShutter())

      this.shutterCore = hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 184,
        y: 175,
        w: 98,
        h: 98,
        radius: 49,
        color: 0xf8fafc
      })
      this.shutterCore.addEventListener(hmUI.event.CLICK_UP, () => this.handleShutter())

      // Right Flip Camera button
      const flipBg = hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 380,
        y: 186,
        w: 58,
        h: 92,
        radius: 29,
        color: 0x161922
      })
      flipBg.addEventListener(hmUI.event.CLICK_UP, () => {
        this.runCmd('cam_flip', 'Đổi camera')
      })

      const flipImg = hmUI.createWidget(hmUI.widget.IMG, {
        x: 387,
        y: 210,
        w: 44,
        h: 44,
        src: 'cam_flip.png'
      })
      flipImg.addEventListener(hmUI.event.CLICK_UP, () => {
        this.runCmd('cam_flip', 'Đổi camera')
      })

      // Status text
      this.statusText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 100,
        y: 300,
        w: 266,
        h: 32,
        text: 'Sẵn sàng',
        color: 0x64748b,
        text_size: 18,
        align_h: hmUI.align.CENTER_H
      })

      // Bottom 3s self-timer toggle
      this.timerBtn = hmUI.createWidget(hmUI.widget.BUTTON, {
        x: 173,
        y: 356,
        w: 120,
        h: 42,
        radius: 21,
        normal_color: 0x161922,
        press_color: 0x262b38,
        text: 'Hẹn 0s',
        text_size: 17,
        color: 0x94a3b8,
        click_func: () => this.toggleTimer()
      })
    },

    setMode(mode) {
      this.state.mode = mode
      this.state.recording = false
      const isPhoto = mode === 'photo'

      this.photoBtn.setProperty(hmUI.prop.MORE, {
        normal_color: isPhoto ? 0x262b38 : 0x11131a,
        color: isPhoto ? 0xf8fafc : 0x64748b
      })
      this.videoBtn.setProperty(hmUI.prop.MORE, {
        normal_color: isPhoto ? 0x11131a : 0x262b38,
        color: isPhoto ? 0x64748b : 0xf8fafc
      })
      this.updateShutterVisual()
      this.runCmd(isPhoto ? 'cam_photo' : 'cam_video', isPhoto ? 'Chế độ Ảnh' : 'Chế độ Video')
    },

    updateShutterVisual() {
      if (!this.shutterCore) return
      if (this.state.mode === 'photo') {
        this.shutterCore.setProperty(hmUI.prop.MORE, {
          x: 184,
          y: 175,
          w: 98,
          h: 98,
          radius: 49,
          color: 0xf8fafc
        })
      } else if (this.state.recording) {
        this.shutterCore.setProperty(hmUI.prop.MORE, {
          x: 205,
          y: 196,
          w: 56,
          h: 56,
          radius: 12,
          color: 0xe11d48
        })
      } else {
        this.shutterCore.setProperty(hmUI.prop.MORE, {
          x: 184,
          y: 175,
          w: 98,
          h: 98,
          radius: 49,
          color: 0xe11d48
        })
      }
    },

    toggleTimer() {
      this.state.timerSec = this.state.timerSec === 0 ? 3 : 0
      this.timerBtn.setProperty(hmUI.prop.MORE, {
        text: this.state.timerSec === 0 ? 'Hẹn 0s' : 'Hẹn 3s',
        color: this.state.timerSec === 0 ? 0x94a3b8 : 0x38bdf8
      })
    },

    clearCountdown() {
      if (this.state.countdownTimer) {
        clearInterval(this.state.countdownTimer)
        this.state.countdownTimer = null
      }
    },

    handleShutter() {
      if (this.state.countdownTimer) {
        this.clearCountdown()
        this.setStatus('Đã hủy', 0x94a3b8, true)
        return
      }

      if (this.state.timerSec > 0 && !this.state.recording) {
        let left = this.state.timerSec
        this.setStatus(`Chụp sau ${left}s`, 0xfacc15, false)
        this.state.countdownTimer = setInterval(() => {
          left -= 1
          if (left > 0) {
            this.setStatus(`Chụp sau ${left}s`, 0xfacc15, false)
          } else {
            this.clearCountdown()
            this.fireShutter()
          }
        }, 1000)
      } else {
        this.fireShutter()
      }
    },

    fireShutter() {
      if (this.state.mode === 'video') {
        this.state.recording = !this.state.recording
        this.updateShutterVisual()
        this.runCmd('cam_shutter', this.state.recording ? 'Đang quay...' : 'Đã dừng quay', !this.state.recording)
      } else {
        this.runCmd('cam_shutter', 'Đã chụp', true)
      }
    },

    setStatus(text, color, autoClear = true) {
      if (!this.statusText) return
      if (this.state.clearTimer) {
        clearTimeout(this.state.clearTimer)
        this.state.clearTimer = null
      }
      this.statusText.setProperty(hmUI.prop.MORE, { text, color })
      if (autoClear) {
        this.state.clearTimer = setTimeout(() => {
          this.state.clearTimer = null
          if (this.statusText && !this.state.recording) {
            this.statusText.setProperty(hmUI.prop.MORE, { text: 'Sẵn sàng', color: 0x64748b })
          }
        }, 1200)
      }
    },

    runCmd(action, label, autoClear = true) {
      const color = action === 'cam_shutter' && this.state.recording ? 0xf43f5e : 0x38bdf8
      this.setStatus(label, color, autoClear)
      sendBridgeCmd(this, action, (ok, netErr) => {
        if (!ok) {
          this.setStatus(netErr ? 'Mất kết nối' : 'Lỗi Bridge', 0xf87171, true)
        }
      })
    },

    onDestroy() {
      this.clearCountdown()
      if (this.state.clearTimer) {
        clearTimeout(this.state.clearTimer)
        this.state.clearTimer = null
      }
    }
  })
)
