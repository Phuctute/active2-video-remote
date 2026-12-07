import { BaseSideService } from '@zeppos/zml/base-side'

const DEFAULT_BASE_URL = 'http://127.0.0.1:8080'

AppSideService(
  BaseSideService({
    onInit() {},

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

    async fetchPhotoAndSend(offset = 0) {
      const base = this.getBaseUrl()
      try {
        const metaResp = await this.fetch({
          url: `${base}/cam_latest_meta?offset=${offset}`,
          method: 'GET',
          timeout: 3000
        })
        const meta = this.parseBody(metaResp && metaResp.body)
        if (!metaResp || metaResp.status >= 400 || meta.ok === false) {
          return { ok: false, error: meta.error || 'Chưa có ảnh/video' }
        }

        const rawPath = 'data://latest_photo.png'
        const dl = await this.downloadToFile(
          `${base}/cam_latest_photo?offset=${meta.offset || 0}&t=${Date.now()}`,
          rawPath
        )
        const srcPath = (dl && dl.filePath) || rawPath
        const conv = await this.convert({
          filePath: srcPath,
          targetFilePath: 'data://latest_photo_watch.png'
        })
        const sendPath = (conv && conv.targetFilePath) || 'data://latest_photo_watch.png'
        this.sendFile(sendPath, {
          type: meta.mediaType || 'photo',
          offset: meta.offset || 0,
          mediaId: meta.id || ''
        })
        return {
          ok: true,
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
        const result = await this.fetchPhotoAndSend(offset)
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
