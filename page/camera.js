import * as hmUI from '@zos/ui'
import { BasePage } from '@zeppos/zml/base-page'
import { sendBridgeCmd } from '../utils/bridge'

const TIMER_STEPS = [0, 3, 5, 10]

Page(
  BasePage({
    state: {
      mode: 'photo',
      recording: false,
      timerIdx: 0,
      countdownTimer: null,
      clearTimer: null
    },

    onCall(req) {
      if (req && req.method === 'BRIDGE_ERR') {
        this.setStatus('Lỗi Bridge', 0xf87171, true)
      }
    },

    build() {
      hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 0,
        y: 0,
        w: 466,
        h: 466,
        color: 0x000000
      })

      // Top: Open phone camera
      this.makePillBtn({
        x: 148,
        y: 22,
        w: 170,
        h: 46,
        radius: 23,
        bg: 0x161922,
        text: 'Mở Cam',
        textSize: 20,
        color: 0xe2e8f0,
        onTap: () => this.runCmd('cam_open', 'Đang mở Cam')
      })

      // Mode switcher: Ảnh | Video (using FILL_RECT + TEXT so dynamic updates always work)
      this.photoBtn = this.makePillBtn({
        x: 96,
        y: 78,
        w: 132,
        h: 52,
        radius: 26,
        bg: 0x262b38,
        text: 'Ảnh',
        textSize: 22,
        color: 0xf8fafc,
        onTap: () => this.setMode('photo')
      })

      this.videoBtn = this.makePillBtn({
        x: 238,
        y: 78,
        w: 132,
        h: 52,
        radius: 26,
        bg: 0x11131a,
        text: 'Video',
        textSize: 22,
        color: 0x64748b,
        onTap: () => this.setMode('video')
      })

      // Left vertical Zoom capsule (larger ergonomics)
      const zoomPill = hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 20,
        y: 142,
        w: 68,
        h: 182,
        radius: 34,
        color: 0x161922
      })
      zoomPill.addEventListener(hmUI.event.CLICK_UP, (info) => {
        this.runCmd(info.y < 233 ? 'cam_zoom_in' : 'cam_zoom_out', info.y < 233 ? 'Zoom +' : 'Zoom −')
      })

      hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 34,
        y: 233,
        w: 40,
        h: 1,
        color: 0x2a3040
      })

      const zoomInImg = hmUI.createWidget(hmUI.widget.IMG, {
        x: 28,
        y: 150,
        w: 52,
        h: 74,
        src: 'cam_zoom_in.png'
      })
      zoomInImg.addEventListener(hmUI.event.CLICK_UP, () => {
        this.runCmd('cam_zoom_in', 'Zoom +')
      })

      const zoomOutImg = hmUI.createWidget(hmUI.widget.IMG, {
        x: 28,
        y: 242,
        w: 52,
        h: 74,
        src: 'cam_zoom_out.png'
      })
      zoomOutImg.addEventListener(hmUI.event.CLICK_UP, () => {
        this.runCmd('cam_zoom_out', 'Zoom −')
      })

      // Center large Shutter / Record ring
      const outer = hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 161,
        y: 148,
        w: 144,
        h: 144,
        radius: 72,
        color: 0x27272a
      })
      outer.addEventListener(hmUI.event.CLICK_UP, () => this.handleShutter())

      this.shutterCore = hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 176,
        y: 163,
        w: 114,
        h: 114,
        radius: 57,
        color: 0xf8fafc
      })
      this.shutterCore.addEventListener(hmUI.event.CLICK_UP, () => this.handleShutter())

      // Right Flip Camera button (larger ergonomics)
      const flipBg = hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 378,
        y: 172,
        w: 68,
        h: 122,
        radius: 34,
        color: 0x161922
      })
      flipBg.addEventListener(hmUI.event.CLICK_UP, () => {
        this.runCmd('cam_flip', 'Đổi camera')
      })

      const flipImg = hmUI.createWidget(hmUI.widget.IMG, {
        x: 390,
        y: 211,
        w: 44,
        h: 44,
        src: 'cam_flip.png'
      })
      flipImg.addEventListener(hmUI.event.CLICK_UP, () => {
        this.runCmd('cam_flip', 'Đổi camera')
      })

      // Status text
      this.statusText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 96,
        y: 304,
        w: 274,
        h: 36,
        text: 'Sẵn sàng',
        color: 0x64748b,
        text_size: 20,
        align_h: hmUI.align.CENTER_H
      })

      // Bottom Self-Timer toggle (0s -> 3s -> 5s -> 10s) using FILL_RECT + TEXT
      this.timerBtn = this.makePillBtn({
        x: 148,
        y: 354,
        w: 170,
        h: 54,
        radius: 27,
        bg: 0x161922,
        text: 'Hẹn 0s',
        textSize: 21,
        color: 0x94a3b8,
        onTap: () => this.toggleTimer()
      })
    },

    makePillBtn({ x, y, w, h, radius, bg, text, textSize, color, onTap }) {
      const rect = hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x,
        y,
        w,
        h,
        radius,
        color: bg
      })
      rect.addEventListener(hmUI.event.CLICK_UP, onTap)

      const labelH = Math.min(h, textSize + 14)
      const labelY = y + Math.floor((h - labelH) / 2)
      const label = hmUI.createWidget(hmUI.widget.TEXT, {
        x,
        y: labelY,
        w,
        h: labelH,
        text,
        color,
        text_size: textSize,
        align_h: hmUI.align.CENTER_H
      })
      label.addEventListener(hmUI.event.CLICK_UP, onTap)
      return { rect, label }
    },

    setMode(mode) {
      this.clearCountdown()
      this.state.mode = mode
      this.state.recording = false
      const isPhoto = mode === 'photo'

      this.photoBtn.rect.setProperty(hmUI.prop.MORE, { color: isPhoto ? 0x262b38 : 0x11131a })
      this.photoBtn.label.setProperty(hmUI.prop.MORE, { color: isPhoto ? 0xf8fafc : 0x64748b })
      this.videoBtn.rect.setProperty(hmUI.prop.MORE, { color: isPhoto ? 0x11131a : 0x262b38 })
      this.videoBtn.label.setProperty(hmUI.prop.MORE, { color: isPhoto ? 0x64748b : 0xf8fafc })

      this.updateShutterVisual()
      this.runCmd(isPhoto ? 'cam_photo' : 'cam_video', isPhoto ? 'Chế độ Ảnh' : 'Chế độ Video')
    },

    updateShutterVisual() {
      if (!this.shutterCore) return
      if (this.state.mode === 'photo') {
        this.shutterCore.setProperty(hmUI.prop.MORE, {
          x: 176,
          y: 163,
          w: 114,
          h: 114,
          radius: 57,
          color: 0xf8fafc
        })
      } else if (this.state.recording) {
        this.shutterCore.setProperty(hmUI.prop.MORE, {
          x: 201,
          y: 188,
          w: 64,
          h: 64,
          radius: 14,
          color: 0xe11d48
        })
      } else {
        this.shutterCore.setProperty(hmUI.prop.MORE, {
          x: 176,
          y: 163,
          w: 114,
          h: 114,
          radius: 57,
          color: 0xe11d48
        })
      }
    },

    toggleTimer() {
      this.state.timerIdx = (this.state.timerIdx + 1) % TIMER_STEPS.length
      const sec = TIMER_STEPS[this.state.timerIdx]
      this.timerBtn.rect.setProperty(hmUI.prop.MORE, {
        color: sec === 0 ? 0x161922 : 0x1e293b
      })
      this.timerBtn.label.setProperty(hmUI.prop.MORE, {
        text: `Hẹn ${sec}s`,
        color: sec === 0 ? 0x94a3b8 : 0x38bdf8
      })
      this.setStatus(sec === 0 ? 'Tắt hẹn giờ' : `Đã chọn hẹn ${sec}s`, sec === 0 ? 0x94a3b8 : 0x38bdf8, true)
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
        this.setStatus('Đã hủy hẹn giờ', 0x94a3b8, true)
        return
      }

      const sec = TIMER_STEPS[this.state.timerIdx]
      if (sec > 0 && !this.state.recording) {
        let left = sec
        this.setStatus(`Chụp sau ${left}s...`, 0xfacc15, false)
        this.state.countdownTimer = setInterval(() => {
          left -= 1
          if (left > 0) {
            this.setStatus(`Chụp sau ${left}s...`, 0xfacc15, false)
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
          if (this.statusText && !this.state.recording && !this.state.countdownTimer) {
            this.statusText.setProperty(hmUI.prop.MORE, { text: 'Sẵn sàng', color: 0x64748b })
          }
        }, 1200)
      }
    },

    runCmd(action, label, autoClear = true) {
      const color = action === 'cam_shutter' && this.state.recording ? 0xf43f5e : 0x38bdf8
      this.setStatus(label, color, autoClear)
      sendBridgeCmd(this, action)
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
