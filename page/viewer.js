import * as hmUI from '@zos/ui'
import { BasePage } from '@zeppos/zml/base-page'
import { back } from '@zos/router'

Page(
  BasePage({
    state: {
      offset: 0,
      total: 0,
      photoId: '',
      loading: false,
      activeReqId: 0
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
        x: 133,
        y: 24,
        w: 200,
        h: 30,
        text: 'Đang tải ảnh...',
        color: 0x94a3b8,
        text_size: 18,
        align_h: hmUI.align.CENTER_H
      })

      // Photo frame 280x280 centered safely inside 466x466 round screen
      hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 91,
        y: 62,
        w: 284,
        h: 284,
        radius: 18,
        color: 0x11131a
      })

      this.photoImg = hmUI.createWidget(hmUI.widget.IMG, {
        x: 93,
        y: 64,
        w: 280,
        h: 280,
        src: ''
      })
      this.photoImg.addEventListener(hmUI.event.CLICK_UP, () => {
        if (!this.state.loading) this.loadPhoto(this.state.offset)
      })

      this.emptyText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 103,
        y: 184,
        w: 260,
        h: 40,
        text: 'Đang tải...',
        color: 0x64748b,
        text_size: 20,
        align_h: hmUI.align.CENTER_H
      })

      // Bottom controls: ‹ Older | Xoá | › Newer (or Đóng)
      this.makePillBtn({
        x: 102,
        y: 356,
        w: 72,
        h: 58,
        radius: 29,
        bg: 0x161922,
        text: '‹',
        textSize: 28,
        color: 0xe2e8f0,
        onTap: () => this.stepOffset(1)
      })

      this.makePillBtn({
        x: 182,
        y: 356,
        w: 102,
        h: 58,
        radius: 29,
        bg: 0x2d1219,
        text: 'Xoá',
        textSize: 21,
        color: 0xfca5a5,
        onTap: () => this.deleteCurrent()
      })

      this.nextBtn = this.makePillBtn({
        x: 292,
        y: 356,
        w: 72,
        h: 58,
        radius: 29,
        bg: 0x161922,
        text: '✕',
        textSize: 22,
        color: 0xe2e8f0,
        onTap: () => {
          if (this.state.offset > 0) {
            this.stepOffset(-1)
          } else {
            try {
              back()
            } catch (e) {}
          }
        }
      })

      this.loadPhoto(0)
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

    onReceivedFile(fileObj) {
      if (!fileObj) return
      const applyFile = () => {
        if (!this.photoImg || !fileObj.filePath) return
        const path = fileObj.filePath
        this.photoImg.setProperty(hmUI.prop.SRC, path)
        if (this.emptyText) {
          this.emptyText.setProperty(hmUI.prop.MORE, { text: '' })
        }
        const idx = (this.state.offset || 0) + 1
        const tot = this.state.total || idx
        this.setHeader(`Ảnh ${idx}/${tot}`, 0xe2e8f0)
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

    updateNextBtn() {
      if (!this.nextBtn) return
      this.nextBtn.label.setProperty(hmUI.prop.MORE, {
        text: this.state.offset > 0 ? '›' : '✕',
        text_size: this.state.offset > 0 ? 28 : 22
      })
    },

    stepOffset(delta) {
      if (this.state.loading) return
      const next = this.state.offset + delta
      if (next < 0) return
      if (this.state.total > 0 && next >= this.state.total) return
      this.loadPhoto(next)
    },

    async loadPhoto(offset) {
      const reqId = ++this.state.activeReqId
      this.state.loading = true
      this.state.offset = offset
      this.updateNextBtn()
      this.setHeader('Đang tải ảnh...', 0x38bdf8)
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
          this.state.photoId = res.id || ''
          this.state.total = res.count || 0
          this.state.offset = typeof res.offset === 'number' ? res.offset : offset
          this.updateNextBtn()
          this.setHeader(`Đang nhận ${this.state.offset + 1}/${this.state.total || 1}...`, 0x38bdf8)
        } else {
          const msg = (res && res.error) || 'Không có ảnh'
          this.setHeader(msg, 0xf87171)
          if (this.emptyText) {
            this.emptyText.setProperty(hmUI.prop.MORE, { text: msg })
          }
        }
      } catch (e) {
        if (reqId === this.state.activeReqId) {
          this.setHeader('Lỗi Bridge', 0xf87171)
          if (this.emptyText) {
            this.emptyText.setProperty(hmUI.prop.MORE, { text: 'Lỗi kết nối' })
          }
        }
      } finally {
        if (reqId === this.state.activeReqId) {
          this.state.loading = false
        }
      }
    },

    async deleteCurrent() {
      if (this.state.loading) return
      this.state.loading = true
      this.setHeader('Đang xoá ảnh...', 0xfacc15)
      try {
        const action = this.state.photoId ? `cam_delete?id=${this.state.photoId}` : 'cam_delete'
        const res = await this.request({ method: 'CMD', params: { action } })
        if (res && res.ok) {
          this.setHeader('Đã xoá ảnh', 0x4ade80)
          const nextOffset = this.state.total > 1 ? Math.min(this.state.offset, this.state.total - 2) : 0
          this.state.loading = false
          this.loadPhoto(Math.max(0, nextOffset))
          return
        }
        this.setHeader((res && res.error) || 'Chưa xoá được', 0xf87171)
      } catch (e) {
        this.setHeader('Lỗi Bridge', 0xf87171)
      }
      this.state.loading = false
    }
  })
)
