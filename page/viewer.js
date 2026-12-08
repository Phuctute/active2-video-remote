import * as hmUI from '@zos/ui'
import { rmSync } from '@zos/fs'
import { BasePage } from '@zeppos/zml/base-page'

const TRACK_X = 73
const TRACK_Y = 204
const TRACK_W = 320
const TRACK_H = 60
const THUMB_SIZE = 52
const THUMB_MIN_X = TRACK_X + 4
const THUMB_MAX_X = TRACK_X + TRACK_W - THUMB_SIZE - 4
const SLIDE_SPAN = THUMB_MAX_X - THUMB_MIN_X

Page(
  BasePage({
    state: {
      offset: 0,
      total: 0,
      mediaId: '',
      mediaType: 'photo',
      loading: false,
      deleting: false,
      confirmOpen: false,
      openedOnPhone: false,
      activeReqId: 0,
      lastFilePath: '',
      downX: 0,
      sliding: false,
      slideStartX: 0,
      sliderThumbX: THUMB_MAX_X,
      transferTimer: null
    },

    onInit() {
      this.state.offset = 0
      this.state.total = 0
      this.state.mediaId = ''
      this.state.mediaType = 'photo'
      this.state.loading = false
      this.state.deleting = false
      this.state.confirmOpen = false
      this.state.sliding = false
      this.state.openedOnPhone = false
      this.state.activeReqId = Date.now()
      this.state.lastFilePath = ''
      this.state.downX = 0
      this.state.slideStartX = 0
      this.state.sliderThumbX = THUMB_MAX_X
      this.state.transferTimer = null
    },

    build() {
      hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 0,
        y: 0,
        w: 466,
        h: 466,
        color: 0x000000
      })

      // Top crescent (y: 6..66): counter text
      this.headerText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 113,
        y: 24,
        w: 240,
        h: 34,
        text: 'Đang tải...',
        color: 0x94a3b8,
        text_size: 20,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V
      })

      // Left (<) = newer (-1), Right (>) = older (+1)
      this.makeArcBtn(4, 120, 64, 226, 'viewer_prev.png', () => {
        if (!this.state.confirmOpen) this.stepOffset(-1)
      })
      this.makeArcBtn(398, 120, 64, 226, 'viewer_next.png', () => {
        if (!this.state.confirmOpen) this.stepOffset(1)
      })

      // Bottom crescent bezel buttons (y: 398..462)
      this.makeArcBtn(82, 398, 148, 64, 'viewer_open_phone.png', () => {
        if (!this.state.confirmOpen) this.openOnPhone()
      })
      this.makeArcBtn(236, 398, 148, 64, 'viewer_delete.png', () => {
        if (!this.state.confirmOpen) this.showDeleteConfirm()
      })

      // Center maximum inscribed square: 324x324 (x: 71..395, y: 71..395)
      const frame = hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 71,
        y: 71,
        w: 324,
        h: 324,
        radius: 16,
        color: 0x11141d
      })

      this.photoImg = hmUI.createWidget(hmUI.widget.IMG, {
        x: 71,
        y: 71,
        w: 324,
        h: 324,
        auto_scale: true,
        src: ''
      })

      this.emptyText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 93,
        y: 196,
        w: 280,
        h: 74,
        text: 'Đang tải...',
        color: 0x64748b,
        text_size: 18,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text_style: hmUI.text_style.WRAP
      })

      const bindMediaTouch = (w) => {
        w.addEventListener(hmUI.event.CLICK_DOWN, (info) => {
          if (this.state.confirmOpen) return
          this.state.downX = info.x
        })
        w.addEventListener(hmUI.event.CLICK_UP, (info) => {
          if (this.state.confirmOpen) return
          const dx = info.x - this.state.downX
          if (dx <= -42) {
            this.stepOffset(1)
          } else if (dx >= 42) {
            this.stepOffset(-1)
          } else if (!this.state.loading && !this.state.deleting) {
            this.loadMedia(this.state.offset)
          }
        })
      }
      bindMediaTouch(frame)
      bindMediaTouch(this.photoImg)
      bindMediaTouch(this.emptyText)

      this.deleteOverlayWidgets = []
      try {
        const gd = getApp()._options.globalData
        if (gd) {
          gd.onViewerFile = (f) => this.handleIncomingFile(f)
          if (gd.fileTransferLib && typeof gd.fileTransferLib.getFile === 'function') {
            const pending = gd.fileTransferLib.getFile()
            if (pending) this.handleIncomingFile(pending)
          }
        }
      } catch (e) {}
      this.loadMedia(0)
    },

    onDestroy() {
      try {
        const gd = getApp()._options.globalData
        if (gd) gd.onViewerFile = null
      } catch (e) {}
      this.clearTransferTimer()
      this.hideDeleteConfirm()
      if (this.state.lastFilePath) {
        this.removeWatchFile(this.state.lastFilePath)
        this.state.lastFilePath = ''
      }
    },

    clearTransferTimer() {
      if (this.state.transferTimer) {
        try {
          clearTimeout(this.state.transferTimer)
        } catch (e) {}
        this.state.transferTimer = null
      }
    },

    startTransferTimer(reqId) {
      this.clearTransferTimer()
      this.state.transferTimer = setTimeout(() => {
        this.state.transferTimer = null
        if (reqId !== this.state.activeReqId) return
        this.state.loading = false
        this.setHeader('Hết giờ tải, chạm thử lại', 0xf87171)
      }, 12000)
    },

    makeArcBtn(x, y, w, h, src, onTap) {
      const img = hmUI.createWidget(hmUI.widget.IMG, { x, y, w, h, src })
      img.addEventListener(hmUI.event.CLICK_UP, onTap)
      return img
    },

    showDeleteConfirm() {
      if (this.state.deleting || this.state.confirmOpen) return
      if (!this.state.mediaId && this.state.total <= 0) return
      this.state.confirmOpen = true
      this.state.sliding = false
      this.state.sliderThumbX = THUMB_MAX_X

      const widgets = []
      const add = (w) => {
        widgets.push(w)
        return w
      }

      // Dynamically created scrim so zero hidden widgets exist when closed
      const scrim = add(
        hmUI.createWidget(hmUI.widget.FILL_RECT, {
          x: 0,
          y: 0,
          w: 466,
          h: 466,
          color: 0x05070d,
          alpha: 225
        })
      )

      // Modal card
      const modalCard = add(
        hmUI.createWidget(hmUI.widget.FILL_RECT, {
          x: 53,
          y: 112,
          w: 360,
          h: 242,
          radius: 28,
          color: 0x161b26
        })
      )
      add(
        hmUI.createWidget(hmUI.widget.STROKE_RECT, {
          x: 53,
          y: 112,
          w: 360,
          h: 242,
          radius: 28,
          line_width: 2,
          color: 0x334155
        })
      )

      add(
        hmUI.createWidget(hmUI.widget.TEXT, {
          x: 73,
          y: 128,
          w: 320,
          h: 34,
          text: 'Xoá mục này?',
          color: 0xf8fafc,
          text_size: 24,
          align_h: hmUI.align.CENTER_H,
          align_v: hmUI.align.CENTER_V
        })
      )

      const idx = (this.state.offset || 0) + 1
      const tot = this.state.total || idx
      const tag = this.state.mediaType === 'video' ? 'Video' : 'Ảnh'

      this.delSubText = add(
        hmUI.createWidget(hmUI.widget.TEXT, {
          x: 73,
          y: 162,
          w: 320,
          h: 28,
          text: `${tag} ${idx}/${tot}`,
          color: 0x94a3b8,
          text_size: 18,
          align_h: hmUI.align.CENTER_H,
          align_v: hmUI.align.CENTER_V
        })
      )

      // Slide-LEFT-to-Delete track
      add(
        hmUI.createWidget(hmUI.widget.FILL_RECT, {
          x: TRACK_X,
          y: TRACK_Y,
          w: TRACK_W,
          h: TRACK_H,
          radius: 30,
          color: 0x2a1419
        })
      )
      this.sliderFill = add(
        hmUI.createWidget(hmUI.widget.FILL_RECT, {
          x: THUMB_MAX_X - 4,
          y: TRACK_Y,
          w: THUMB_SIZE + 8,
          h: TRACK_H,
          radius: 30,
          color: 0x7f1d1d
        })
      )
      add(
        hmUI.createWidget(hmUI.widget.STROKE_RECT, {
          x: TRACK_X,
          y: TRACK_Y,
          w: TRACK_W,
          h: TRACK_H,
          radius: 30,
          line_width: 2,
          color: 0x7f1d1d
        })
      )

      this.sliderLabel = add(
        hmUI.createWidget(hmUI.widget.TEXT, {
          x: TRACK_X + 12,
          y: TRACK_Y + 10,
          w: TRACK_W - 64,
          h: 40,
          text: '<< Trượt trái để Xoá',
          color: 0xfca5a5,
          text_size: 17,
          align_h: hmUI.align.CENTER_H,
          align_v: hmUI.align.CENTER_V
        })
      )

      this.sliderThumb = add(
        hmUI.createWidget(hmUI.widget.FILL_RECT, {
          x: THUMB_MAX_X,
          y: TRACK_Y + 4,
          w: THUMB_SIZE,
          h: THUMB_SIZE,
          radius: 26,
          color: 0xef4444
        })
      )
      this.sliderThumbText = add(
        hmUI.createWidget(hmUI.widget.TEXT, {
          x: THUMB_MAX_X,
          y: TRACK_Y + 4,
          w: THUMB_SIZE,
          h: THUMB_SIZE,
          text: '<<',
          color: 0xffffff,
          text_size: 20,
          align_h: hmUI.align.CENTER_H,
          align_v: hmUI.align.CENTER_V
        })
      )

      // Expanded touch-capture layer over the track for smooth left dragging
      const touchZone = add(
        hmUI.createWidget(hmUI.widget.TEXT, {
          x: 20,
          y: TRACK_Y - 24,
          w: 426,
          h: TRACK_H + 48,
          text: ''
        })
      )

      const finishSlide = () => {
        if (!this.state.sliding) return
        this.state.sliding = false
        const progress = (THUMB_MAX_X - this.state.sliderThumbX) / SLIDE_SPAN
        if (progress >= 0.7) {
          this.hideDeleteConfirm()
          this.deleteCurrent()
        } else {
          this.resetSlider()
        }
      }

      const handleMove = (info) => {
        if (!this.state.sliding || !this.state.confirmOpen) return
        const dx = info.x - this.state.slideStartX
        const nx = Math.max(THUMB_MIN_X, Math.min(THUMB_MAX_X, Math.round(THUMB_MAX_X + dx)))
        this.updateSliderPos(nx)
        const progress = (THUMB_MAX_X - nx) / SLIDE_SPAN
        if (progress >= 0.92) {
          this.state.sliding = false
          this.hideDeleteConfirm()
          this.deleteCurrent()
        }
      }

      touchZone.addEventListener(hmUI.event.CLICK_DOWN, (info) => {
        if (!this.state.confirmOpen) return
        if (info.x >= this.state.sliderThumbX - 30) {
          this.state.sliding = true
          this.state.slideStartX = info.x
        }
      })
      touchZone.addEventListener(hmUI.event.MOVE, handleMove)
      touchZone.addEventListener(hmUI.event.CLICK_UP, finishSlide)
      touchZone.addEventListener(hmUI.event.MOVE_OUT, finishSlide)

      // Also catch move & finger-lift anywhere on scrim or modalCard
      scrim.addEventListener(hmUI.event.MOVE, handleMove)
      scrim.addEventListener(hmUI.event.CLICK_UP, finishSlide)
      modalCard.addEventListener(hmUI.event.MOVE, handleMove)
      modalCard.addEventListener(hmUI.event.CLICK_UP, finishSlide)

      // Safe Cancel button
      add(
        hmUI.createWidget(hmUI.widget.BUTTON, {
          x: 133,
          y: 284,
          w: 200,
          h: 52,
          radius: 26,
          normal_color: 0x334155,
          press_color: 0x475569,
          text: 'Hủy',
          text_size: 20,
          color: 0xf8fafc,
          click_func: () => this.hideDeleteConfirm()
        })
      )

      this.deleteOverlayWidgets = widgets
    },

    updateSliderPos(nx) {
      this.state.sliderThumbX = nx
      const progress = (THUMB_MAX_X - nx) / SLIDE_SPAN
      const fillX = Math.max(TRACK_X, nx - 4)
      const fillW = Math.min(TRACK_W, Math.max(THUMB_SIZE + 8, TRACK_X + TRACK_W - fillX))
      if (this.sliderThumb) {
        this.sliderThumb.setProperty(hmUI.prop.X, nx)
        this.sliderThumb.setProperty(hmUI.prop.COLOR, progress >= 0.7 ? 0xdc2626 : 0xef4444)
      }
      if (this.sliderThumbText) {
        this.sliderThumbText.setProperty(hmUI.prop.X, nx)
      }
      if (this.sliderFill) {
        this.sliderFill.setProperty(hmUI.prop.X, fillX)
        this.sliderFill.setProperty(hmUI.prop.W, fillW)
      }
      if (this.sliderLabel) {
        this.sliderLabel.setProperty(hmUI.prop.MORE, {
          text: progress >= 0.7 ? 'Thả tay để Xoá' : '<< Trượt trái để Xoá',
          color: progress >= 0.7 ? 0xffffff : 0xfca5a5
        })
      }
    },

    resetSlider() {
      this.state.sliding = false
      this.updateSliderPos(THUMB_MAX_X)
    },

    hideDeleteConfirm() {
      this.state.confirmOpen = false
      this.state.sliding = false
      if (this.deleteOverlayWidgets && this.deleteOverlayWidgets.length > 0) {
        for (let i = this.deleteOverlayWidgets.length - 1; i >= 0; i--) {
          try {
            hmUI.deleteWidget(this.deleteOverlayWidgets[i])
          } catch (e) {}
        }
        this.deleteOverlayWidgets = []
        try {
          hmUI.redraw()
        } catch (e) {}
      }
      this.delSubText = null
      this.sliderFill = null
      this.sliderLabel = null
      this.sliderThumb = null
      this.sliderThumbText = null
    },

    removeWatchFile(filePath) {
      if (!filePath) return
      try {
        const rel = String(filePath).replace(/^data:\/\//, '')
        rmSync({ path: rel })
      } catch (e) {}
    },

    handleIncomingFile(fileObj) {
      if (!fileObj) return
      const params = fileObj.params || {}
      const fileReqId = params.reqId !== undefined ? Number(params.reqId) : null

      const applyFile = () => {
        if (!fileObj.filePath) return
        if (fileReqId !== null && fileReqId !== this.state.activeReqId) {
          this.removeWatchFile(fileObj.filePath)
          return
        }
        this.clearTransferTimer()
        if (!this.photoImg) return
        const prevPath = this.state.lastFilePath
        this.photoImg.setProperty(hmUI.prop.SRC, fileObj.filePath)
        this.state.lastFilePath = fileObj.filePath
        if (prevPath && prevPath !== fileObj.filePath) {
          this.removeWatchFile(prevPath)
        }
        if (this.emptyText) {
          this.emptyText.setProperty(hmUI.prop.MORE, { text: '' })
        }
        const idx = (this.state.offset || 0) + 1
        const tot = this.state.total || idx
        const tag = this.state.mediaType === 'video' ? 'Video' : 'Ảnh'
        this.setHeader(`${tag} ${idx}/${tot}`, 0xe2e8f0)
      }

      if (fileObj.readyState === 'transferred') {
        applyFile()
        return
      }
      fileObj.on('change', (ev) => {
        const st = (ev && ev.data && ev.data.readyState) || fileObj.readyState
        if (st === 'transferred') {
          applyFile()
        } else if (st === 'error' || st === 'canceled') {
          if (fileReqId === null || fileReqId === this.state.activeReqId) {
            this.clearTransferTimer()
            this.state.loading = false
            this.setHeader('Lỗi truyền ảnh', 0xf87171)
          }
        }
      })
    },

    setHeader(text, color = 0x94a3b8) {
      if (this.headerText) {
        this.headerText.setProperty(hmUI.prop.MORE, { text, color })
      }
    },

    stepOffset(delta) {
      if (this.state.deleting) return
      const next = this.state.offset + delta
      if (next < 0) return
      if (this.state.total > 0 && next >= this.state.total) return
      this.loadMedia(next)
    },

    async loadMedia(offset) {
      const reqId = ++this.state.activeReqId
      this.state.loading = true
      this.state.offset = offset
      this.startTransferTimer(reqId)
      this.setHeader('Đang tải...', 0x38bdf8)
      if (this.emptyText && !this.state.lastFilePath) {
        this.emptyText.setProperty(hmUI.prop.MORE, { text: 'Đang tải...' })
      }
      try {
        const res = await this.request({
          method: 'FETCH_PHOTO',
          params: { offset, reqId }
        })
        if (reqId !== this.state.activeReqId) return
        if (res && res.ok) {
          this.state.mediaId = res.id || ''
          this.state.mediaType = res.mediaType || 'photo'
          this.state.total = res.count || 0
          this.state.offset = typeof res.offset === 'number' ? res.offset : offset
          const tag = this.state.mediaType === 'video' ? 'Video' : 'Ảnh'
          this.setHeader(`${tag} ${this.state.offset + 1}/${this.state.total || 1}`, 0x38bdf8)
          if (this.state.openedOnPhone && res.id) {
            this.request({
              method: 'CMD',
              params: { action: `cam_open_media?id=${res.id}&type=${res.mediaType || 'photo'}` }
            }).catch(() => {})
          }
        } else if (res && res.stale) {
          return
        } else {
          this.clearTransferTimer()
          const msg = (res && res.error) || 'Chưa có ảnh/video'
          this.setHeader('Chưa mở quyền', 0xf87171)
          if (this.emptyText) {
            this.emptyText.setProperty(hmUI.prop.MORE, { text: msg })
          }
        }
      } catch (e) {
        if (reqId === this.state.activeReqId) {
          this.clearTransferTimer()
          this.setHeader('Lỗi Bridge', 0xf87171)
          if (this.emptyText) {
            this.emptyText.setProperty(hmUI.prop.MORE, { text: 'Kiểm tra app Bridge\ntrên điện thoại' })
          }
        }
      } finally {
        if (reqId === this.state.activeReqId) {
          this.state.loading = false
        }
      }
    },

    async openOnPhone() {
      if (!this.state.mediaId || this.state.deleting) return
      this.state.openedOnPhone = true
      this.setHeader('Đang mở trên ĐT...', 0x38bdf8)
      try {
        await this.request({
          method: 'CMD',
          params: { action: `cam_open_media?id=${this.state.mediaId}&type=${this.state.mediaType}` }
        })
        const idx = (this.state.offset || 0) + 1
        const tot = this.state.total || idx
        const tag = this.state.mediaType === 'video' ? 'Video' : 'Ảnh'
        this.setHeader(`${tag} ${idx}/${tot}`, 0xe2e8f0)
      } catch (e) {
        this.setHeader('Lỗi Bridge', 0xf87171)
      }
    },

    async deleteCurrent() {
      if (this.state.deleting) return
      this.state.deleting = true
      this.state.loading = true
      this.setHeader('Đang xoá...', 0xfacc15)
      try {
        const action = this.state.mediaId
          ? `cam_delete?id=${this.state.mediaId}&type=${this.state.mediaType}`
          : 'cam_delete'
        const res = await this.request({ method: 'CMD', params: { action } })
        if (res && res.ok) {
          this.setHeader('Đã xoá', 0x4ade80)
          const nextOffset = this.state.total > 1 ? Math.min(this.state.offset, this.state.total - 2) : 0
          this.state.deleting = false
          this.state.loading = false
          this.loadMedia(Math.max(0, nextOffset))
          return
        }
        this.setHeader((res && res.error) || 'Cần quyền xoá', 0xf87171)
      } catch (e) {
        this.setHeader('Lỗi Bridge', 0xf87171)
      }
      this.state.deleting = false
      this.state.loading = false
    }
  })
)
