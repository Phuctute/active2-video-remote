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

    async onRequest(req, res) {
      if (req.method !== 'CMD') {
        res(null, { ok: false, error: 'Unknown method' })
        return
      }

      const action = req.params && req.params.action
      if (!action) {
        res(null, { ok: false, error: 'Missing action' })
        return
      }

      const targetUrl = `${this.getBaseUrl()}/${action}`
      try {
        const resp = await this.fetch({
          url: targetUrl,
          method: 'GET',
          timeout: 3000
        })
        const ok = resp && resp.status >= 200 && resp.status < 400
        res(null, { ok, status: resp ? resp.status : 0 })
      } catch (err) {
        res(null, { ok: false, error: String(err && err.message ? err.message : err) })
      }
    }
  })
)
