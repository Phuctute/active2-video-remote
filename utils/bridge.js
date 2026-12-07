export function sendBridgeCmd(page, action) {
  try {
    page.call({
      method: 'CMD',
      params: { action }
    })
  } catch (e) {}
}
