import * as hmUI from '@zos/ui'
import { BasePage } from '@zeppos/zml/base-page'
import { push } from '@zos/router'

Page(
  BasePage({
    build() {
      hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 0,
        y: 0,
        w: 466,
        h: 466,
        color: 0x000000
      })

      hmUI.createWidget(hmUI.widget.TEXT, {
        x: 113,
        y: 42,
        w: 240,
        h: 30,
        text: 'REMOTE',
        color: 0x94a3b8,
        text_size: 20,
        align_h: hmUI.align.CENTER_H
      })

      this.createMenuCard({
        y: 98,
        icon: 'menu_video.png',
        title: 'Lướt Video',
        sub: 'TikTok · Reels · Shorts',
        url: 'page/video'
      })

      this.createMenuCard({
        y: 224,
        icon: 'menu_cam.png',
        title: 'Camera',
        sub: 'Chụp · Quay · Lật · Zoom',
        url: 'page/camera'
      })

      hmUI.createWidget(hmUI.widget.TEXT, {
        x: 113,
        y: 372,
        w: 240,
        h: 24,
        text: 'Amazfit Active 2',
        color: 0x3f3f46,
        text_size: 15,
        align_h: hmUI.align.CENTER_H
      })
    },

    createMenuCard({ y, icon, title, sub, url }) {
      const open = () => {
        try {
          push({ url })
        } catch (e) {}
      }

      const bg = hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 53,
        y,
        w: 360,
        h: 108,
        radius: 28,
        color: 0x141720
      })
      bg.addEventListener(hmUI.event.CLICK_UP, open)

      const img = hmUI.createWidget(hmUI.widget.IMG, {
        x: 78,
        y: y + 34,
        w: 40,
        h: 40,
        src: icon
      })
      img.addEventListener(hmUI.event.CLICK_UP, open)

      const t = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 134,
        y: y + 22,
        w: 256,
        h: 34,
        text: title,
        color: 0xf8fafc,
        text_size: 25,
        align_h: hmUI.align.LEFT
      })
      t.addEventListener(hmUI.event.CLICK_UP, open)

      const s = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 134,
        y: y + 60,
        w: 256,
        h: 24,
        text: sub,
        color: 0x64748b,
        text_size: 16,
        align_h: hmUI.align.LEFT
      })
      s.addEventListener(hmUI.event.CLICK_UP, open)
    }
  })
)
