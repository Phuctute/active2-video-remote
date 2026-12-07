export function sendBridgeCmd(page, action, onResult) {
  page
    .request({
      method: 'CMD',
      params: { action }
    })
    .then((res) => {
      if (onResult) onResult(Boolean(res && res.ok), false)
    })
    .catch(() => {
      if (onResult) onResult(false, true)
    })
}
