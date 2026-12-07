import * as hmUI from '@zos/ui'
import { BasePage } from '@zeppos/zml/base-page'

Page(
  BasePage({
    state: {
      offset: 0,
      total: 0,
      mediaId: '',
      mediaType: 'photo',
      loading: false,
      activeReqId: 0,
      downX: 0
    },

    build() {
      hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 0,
        y: 0,
        w: 466,
        h: 466,
        color: 0x000000
      })

      this.headerText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 113,
        y: 22,
        w: 240,
        h: 32,
        text: 'Đang tải...',
        color: 0x94a3b8,
        text_size: 18,
        align_h: hmUI.align.CENTER_H
      })

      // Circular bezel navigation buttons
      this.makeArcBtn(5, 124, 87, 218, 'viewer_prev.png', () => this.stepOffset(1))
      this.makeArcBtn(374, 124, 87, 218, 'viewer_next.png', () => this.stepOffset(-1))
      this.makeArcBtn(94, 353, 136, 108, 'viewer_open_phone.png', () => this.openOnPhone())
      this.makeArcBtn(236, 353, 136, 108, 'viewer_delete.png', () => this.deleteCurrent())

      // Center 280x280 media frame
      const frame = hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 91,
        y: 66,
        w: 284,
        h: 284,
        radius: 24,
        color: 0x11141d
      })

      this.photoImg = hmUI.createWidget(hmUI.widget.IMG, {
        x: 93,
        y: 68,
        w: 280,
        h: 280,
        src: ''
      })

      this.emptyText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 103,
        y: 176,
        w: 260,
        h: 68,
        text: 'Đang tải...',
        color: 0x64748b,
        text_size: 18,
        align_h: hmUI.align.CENTER_H,
        text_style: hmUI.text_style.WRAP
      })

      const bindMediaTouch = (w) => {
        w.addEventListener(hmUI.event.CLICK_DOWN, (info) => {
          this.state.downX = info.x
        })
        w.addEventListener(hmUI.event.CLICK_UP, (info) => {
          const dx = info.x - this.state.downX
          if (dx <= -42) {
            this.stepOffset(1)
          } else if (dx >= 42) {
            this.stepOffset(-1)
          } else if (!this.state.loading) {
            this.loadMedia(this.state.offset)
          }
        })
      }
      bindMediaTouch(frame)
      bindMediaTouch(this.photoImg)
      bindMediaTouch(this.emptyText)

      this.loadMedia(0)
    },

    makeArcBtn(x, y, w, h, src, onTap) {
      const img = hmUI.createWidget(hmUI.widget.IMG, { x, y, w, h, src })
      img.addEventListener(hmUI.event.CLICK_UP, onTap)
      return img
    },

    onReceivedFile(fileObj) {
      if (!fileObj) return
      const applyFile = () => {
        if (!this.photoImg || !fileObj.filePath) return
        this.photoImg.setProperty(hmUI.prop.SRC, fileObj.filePath)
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
          this.setHeader('Lỗi truyền ảnh', 0xf87171)
        }
      })
    },

    setHeader(text, color = 0x94a3b8) {
      if (this.headerText) {
        this.headerText.setProperty(hmUI.prop.MORE, { text, color })
      }
    },

    stepOffset(delta) {
      if (this.state.loading) return
      const next = this.state.offset + delta
      if (next < 0) return
      if (this.state.total > 0 && next >= this.state.total) return
      this.loadMedia(next)
    },

    async loadMedia(offset) {
      const reqId = ++this.state.activeReqId
      this.state.loading = true
      this.state.offset = offset
      this.setHeader('Đang tải...', 0x38bdf8)
      if (this.emptyText) {
        this.emptyText.setProperty(hmUI.prop.MORE, { text: 'Đang tải...' })
      }
      try {
        const res = await this.request({
          method: 'FETCH_PHOTO',
          params: { offset }
        })
        if (reqId !== this.state.activeReqId) return
        if (res && res.ok) {
          this.state.mediaId = res.id || ''
          this.state.mediaType = res.mediaType || 'photo'
          this.state.total = res.count || 0
          this.state.offset = typeof res.offset === 'number' ? res.offset : offset
          const tag = this.state.mediaType === 'video' ? 'Video' : 'Ảnh'
          this.setHeader(`Đang nhận ${tag} ${this.state.offset + 1}/${this.state.total || 1}...`, 0x38bdf8)
        } else {
          const msg = (res && res.error) || 'Chưa có ảnh/video'
          this.setHeader('Chưa mở quyền', 0xf87171)
          if (this.emptyText) {
            this.emptyText.setProperty(hmUI.prop.MORE, { text: msg })
          }
        }
      } catch (e) {
        if (reqId === this.state.activeReqId) {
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
      if (!this.state.mediaId) return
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
      if (this.state.loading) return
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
          this.state.loading = false
          this.loadMedia(Math.max(0, nextOffset))
          return
        }
        this.setHeader((res && res.error) || 'Cần quyền xoá', 0xf87171)
      } catch (e) {
        this.setHeader('Lỗi Bridge', 0xf87171)
      }
      this.state.loading = false
    }
  })
)
