import { BaseApp } from '@zeppos/zml/base-app'

App(
  BaseApp({
    globalData: {},
    onCreate() {
      const gd = this.globalData
      if (gd && gd.fileTransferLib) {
        gd.fileTransferLib.offFile = () => gd.fileTransferLib
      }
    },
    onReceivedFile(fileObj) {
      if (this.globalData && this.globalData.onViewerFile) {
        this.globalData.onViewerFile(fileObj)
      }
    },
    onDestroy() {}
  })
)
