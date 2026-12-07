AppSettingsPage({
  build(props) {
    const { settingsStorage } = props
    const baseUrl = settingsStorage.getItem('webhook_base_url') || 'http://127.0.0.1:8080'

    return View(
      {
        style: {
          padding: '16px',
          backgroundColor: '#f8fafc',
          color: '#0f172a',
          minHeight: '100vh'
        }
      },
      [
        Section(
          {
            title: 'Video Remote — MacroDroid Webhook'
          },
          [
            TextInput({
              label: 'URL gốc MacroDroid (mặc định http://127.0.0.1:8080)',
              settingsKey: 'webhook_base_url',
              value: baseUrl
            }),
            Text(
              {
                paragraph: true,
                style: { color: '#475569', fontSize: '13px', marginTop: '10px' }
              },
              'Các đường dẫn được gọi: /next, /prev, /like, /pause, /vol_up, /vol_down'
            )
          ]
        )
      ]
    )
  }
})
