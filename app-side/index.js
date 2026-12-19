import { BaseSideService } from '@zeppos/zml/base-side'

const DEFAULT_BASE_URL = 'http://127.0.0.1:8080'

AppSideService(
  BaseSideService({
    onInit() {
      this.latestReqId = 0
      this._reqToken = 0
      this._activeOutFile = null
      this._outFileTimer = null
      this._slot = 0
    },

    cancelActiveOutFile() {
      if (this._outFileTimer) {
        clearTimeout(this._outFileTimer)
        this._outFileTimer = null
      }
      if (this._activeOutFile && typeof this._activeOutFile.cancel === 'function') {
        try {
          this._activeOutFile.cancel()
        } catch (e) {}
      }
      this._activeOutFile = null
    },

    onDestroy() {
      this.cancelActiveOutFile()
    },

    getBaseUrl() {
      const saved = this.settings.getItem('webhook_base_url')
      const url = typeof saved === 'string' && saved.trim() ? saved.trim() : DEFAULT_BASE_URL
      return url.replace(/\/+$/, '')
    },

    parseBody(body) {
      if (!body) return {}
      if (typeof body === 'string') {
        try {
          return JSON.parse(body)
        } catch (e) {
          return {}
        }
      }
      return body
    },

    async forwardAction(action) {
      if (!action) return { ok: false, error: 'Missing action' }
      const targetUrl = `${this.getBaseUrl()}/${action}`
      try {
        const resp = await this.fetch({
          url: targetUrl,
          method: 'GET',
          timeout: 4500
        })
        const ok = resp && resp.status >= 200 && resp.status < 400
        const data = this.parseBody(resp && resp.body)
        return {
          ok: ok && data.ok !== false,
          status: resp ? resp.status : 0,
          ...data
        }
      } catch (err) {
        return { ok: false, error: String(err && err.message ? err.message : err) }
      }
    },

    downloadToFile(url, filePath) {
      return new Promise((resolve, reject) => {
        const task = this.download(url, { filePath, timeout: 8000 })
        task.onSuccess = (ev) => resolve(ev)
        task.onFail = (err) => reject(err || new Error('Download failed'))
      })
    },

    async fetchPhotoAndSend(offset = 0, reqId = Date.now()) {
      const base = this.getBaseUrl()
      this.latestReqId = reqId
      const token = ++this._reqToken
      try {
        const metaResp = await this.fetch({
          url: `${base}/cam_latest_meta?offset=${offset}`,
          method: 'GET',
          timeout: 3000
        })
        if (token !== this._reqToken) return { ok: false, stale: true }
        const meta = this.parseBody(metaResp && metaResp.body)
        if (!metaResp || metaResp.status >= 400 || meta.ok === false) {
          return { ok: false, error: meta.error || 'Chưa có ảnh/video' }
        }

        const rawPath = 'data://raw_dl.png'
        let dl
        try {
          dl = await this.downloadToFile(
            `${base}/cam_latest_photo?offset=${meta.offset || 0}&t=${Date.now()}`,
            rawPath
          )
        } catch (dlErr) {
          if (token !== this._reqToken) return { ok: false, stale: true }
          return { ok: false, error: 'Lỗi tải ảnh từ Bridge' }
        }
        if (token !== this._reqToken) return { ok: false, stale: true }
        const srcPath = (dl && dl.filePath) || rawPath
        this._slot = (this._slot + 1) % 2
        const targetPath = `data://v_${this._slot}.png`
        let conv
        try {
          conv = await this.convert({
            filePath: srcPath,
            targetFilePath: targetPath
          })
        } catch (convErr) {
          if (token !== this._reqToken) return { ok: false, stale: true }
          return { ok: false, error: 'Lỗi chuyển đổi ảnh' }
        }
        if (token !== this._reqToken) return { ok: false, stale: true }
        const sendPath = (conv && conv.targetFilePath) || targetPath
        this.cancelActiveOutFile()
        const outFile = this.sendFile(sendPath, {
          reqId: String(reqId),
          type: String(meta.mediaType || 'photo'),
          offset: String(meta.offset || 0),
          mediaId: String(meta.id || '')
        })
        this._activeOutFile = outFile
        this._outFileTimer = setTimeout(() => {
          if (this._activeOutFile === outFile) {
            this.cancelActiveOutFile()
          }
        }, 18000)
        return {
          ok: true,
          reqId,
          id: meta.id || '',
          mediaType: meta.mediaType || 'photo',
          count: meta.count || 0,
          offset: meta.offset || 0
        }
      } catch (err) {
        return { ok: false, error: String(err && err.message ? err.message : err) }
      }
    },

    onCall(req) {
      if (!req || req.method !== 'CMD') return
      const action = req.params && req.params.action
      this.forwardAction(action).then((result) => {
        if (!result.ok) {
          try {
            this.call({ method: 'BRIDGE_ERR', params: { action } })
          } catch (e) {}
        }
      })
    },

    async onRequest(req, res) {
      if (req.method === 'FETCH_PHOTO') {
        const offset = (req.params && Number(req.params.offset)) || 0
        const reqId = (req.params && Number(req.params.reqId)) || Date.now()
        const result = await this.fetchPhotoAndSend(offset, reqId)
        res(null, result)
        return
      }
      if (req.method !== 'CMD') {
        res(null, { ok: false, error: 'Unknown method' })
        return
      }
      const action = req.params && req.params.action
      const result = await this.forwardAction(action)
      res(null, result)
    }
  })
)
