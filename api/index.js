const { createApp } = require('../task-manager-api/app')

let appPromise = null

module.exports = async (req, res) => {
  try {
    if (!appPromise) {
      appPromise = createApp().then(({ app }) => app)
    }
    const app = await appPromise
    return app(req, res)
  } catch (error) {
    appPromise = null
    res.statusCode = 500
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify({ error: error.message || 'Unable to start SecureVault.' }))
  }
}
