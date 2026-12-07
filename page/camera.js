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

      // Outer curved bezel ring (8 large arc buttons hugging the 466x466 round edge)
      this.photoBtn = this.makeArcBtn(94, 5, 136, 109, 'arc_photo_on.png', () => this.setMode('photo'))
      this.videoBtn = this.makeArcBtn(236, 5, 136, 109, 'arc_video_off.png', () => this.setMode('video'))

      this.makeArcBtn(5, 94, 109, 136, 'arc_zoom_in.png', () => this.runCmd('cam_zoom_in', 'Zoom +'))
      this.makeArcBtn(5, 236, 109, 136, 'arc_zoom_out.png', () => this.runCmd('cam_zoom_out', 'Zoom −'))

      this.makeArcBtn(352, 94, 109, 136, 'arc_flip.png', () => this.runCmd('cam_flip', 'Đổi camera'))
      this.makeArcBtn(352, 236, 109, 136, 'arc_open.png', () => this.runCmd('cam_open', 'Đang mở Cam'))

      this.makeArcBtn(94, 352, 136, 109, 'arc_gallery.png', () => this.runCmd('cam_gallery', 'Đang mở ảnh'))
      this.makeArcBtn(236, 352, 136, 109, 'arc_delete.png', () => this.runCmd('cam_delete', 'Đang xoá ảnh'))

      // Center status text above shutter
      this.statusText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 118,
        y: 112,
        w: 230,
        h: 28,
        text: 'Sẵn sàng',
        color: 0x94a3b8,
        text_size: 18,
        align_h: hmUI.align.CENTER_H
      })

      // Center large Shutter / Record ring
      const outer = hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 163,
        y: 146,
        w: 140,
        h: 140,
        radius: 70,
        color: 0x27272a
      })
      outer.addEventListener(hmUI.event.CLICK_UP, () => this.handleShutter())

      this.shutterCore = hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 177,
        y: 160,
        w: 112,
        h: 112,
        radius: 56,
        color: 0xf8fafc
      })
      this.shutterCore.addEventListener(hmUI.event.CLICK_UP, () => this.handleShutter())

      // Center-bottom Self-Timer pill (0s -> 3s -> 5s -> 10s)
      this.timerBtn = this.makePillBtn({
        x: 155,
        y: 296,
        w: 156,
        h: 48,
        radius: 24,
        bg: 0x161922,
        text: 'Hẹn 0s',
        textSize: 20,
        color: 0x94a3b8,
        onTap: () => this.toggleTimer()
      })
    },

    makeArcBtn(x, y, w, h, src, onTap) {
      const img = hmUI.createWidget(hmUI.widget.IMG, { x, y, w, h, src })
      img.addEventListener(hmUI.event.CLICK_UP, onTap)
      return img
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

      this.photoBtn.setProperty(hmUI.prop.SRC, isPhoto ? 'arc_photo_on.png' : 'arc_photo_off.png')
      this.videoBtn.setProperty(hmUI.prop.SRC, isPhoto ? 'arc_video_off.png' : 'arc_video_on.png')

      this.updateShutterVisual()
      this.runCmd(isPhoto ? 'cam_photo' : 'cam_video', isPhoto ? 'Chế độ Ảnh' : 'Chế độ Video')
    },

    updateShutterVisual() {
      if (!this.shutterCore) return
      if (this.state.mode === 'photo') {
        this.shutterCore.setProperty(hmUI.prop.MORE, {
          x: 177,
          y: 160,
          w: 112,
          h: 112,
          radius: 56,
          color: 0xf8fafc
        })
      } else if (this.state.recording) {
        this.shutterCore.setProperty(hmUI.prop.MORE, {
          x: 201,
          y: 184,
          w: 64,
          h: 64,
          radius: 14,
          color: 0xe11d48
        })
      } else {
        this.shutterCore.setProperty(hmUI.prop.MORE, {
          x: 177,
          y: 160,
          w: 112,
          h: 112,
          radius: 56,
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
            this.statusText.setProperty(hmUI.prop.MORE, { text: 'Sẵn sàng', color: 0x94a3b8 })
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
