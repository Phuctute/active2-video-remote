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

    async forwardAction(action) {
      if (!action) return { ok: false, error: 'Missing action' }
      const targetUrl = `${this.getBaseUrl()}/${action}`
      try {
        const resp = await this.fetch({
          url: targetUrl,
          method: 'GET',
          timeout: 2000
        })
        const ok = resp && resp.status >= 200 && resp.status < 400
        return { ok, status: resp ? resp.status : 0 }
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
