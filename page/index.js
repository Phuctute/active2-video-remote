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

      this.createDomeCard(11, 11, 444, 215, 'menu_video_card.png', 'page/video')
      this.createDomeCard(11, 240, 444, 215, 'menu_cam_card.png', 'page/camera')
    },

    createDomeCard(x, y, w, h, src, url) {
      const img = hmUI.createWidget(hmUI.widget.IMG, { x, y, w, h, src })
      img.addEventListener(hmUI.event.CLICK_UP, () => {
        try {
          push({ url })
        } catch (e) {}
      })
    }
  })
)
