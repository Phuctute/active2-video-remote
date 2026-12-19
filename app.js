import { BaseApp } from '@zeppos/zml/base-app'

App(
  BaseApp({
    globalData: {},
    onCreate() {},
    onReceivedFile(fileObj) {
      if (this.globalData && this.globalData.onViewerFile) {
        this.globalData.onViewerFile(fileObj)
      }
    },
    onDestroy() {}
  })
)
